import {
  GROUPS,
  HINT_RUSH,
  STRUCTURE_ITEMS,
  STRUCTURE_REASON_HINT,
  TARGET_FORMS,
  type FeedbackTypeId,
  type GroupId,
  type Lang,
  type StructureItemId,
  type UptakeId,
} from "./ellis-config";
import { sentenceIndexAt, splitSentences } from "./errors";
import { editDistance, sentenceKey } from "./sentence-key";
import { STRUCTURE_IDS, structureAllOk } from "./structure";
import { correctTargetForms, detectTargetErrors, hasHangul, hasTargetModal, translateKorean } from "./target-forms";
import type { FeedbackItem, Hole, Segment, ShownHint, StructureResult, StructureState, TargetError } from "./types";

/* ============================== 공통 ============================== */

export function pick(lang: Lang, ko: string, en: string): string {
  if (lang === "ko") return ko;
  if (lang === "en") return en;
  return `${ko}\n${en}`;
}

export function toSegments(text: string): { prefix: string; segments: Segment[] } {
  const ranges = splitSentences(text);
  if (!ranges.length) return { prefix: text, segments: [] };
  const segments = ranges.map((r, i) => ({
    text: r.text,
    sep: text.slice(r.end, i + 1 < ranges.length ? ranges[i + 1].start : text.length),
  }));
  return { prefix: text.slice(0, ranges[0].start), segments };
}

export function joinSegments(prefix: string, segments: Segment[]): string {
  return prefix + segments.map((s) => s.text + s.sep).join("");
}

const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

/* ======================= ① 글의 구조 피드백 ======================= */

export function startStructure(result: StructureResult): StructureState {
  const ok = structureAllOk(result.checks);
  return {
    stage: ok ? 0 : 1,
    checks: result.checks,
    initialChecks: result.checks,
    attempts: 0,
    done: ok,
    details: { adviceCount: result.adviceCount, reasonedCount: result.reasonedCount },
  };
}

/** 학생이 고쳐 쓰고 다시 확인할 때마다: 통과하면 완료, 아니면 다음 단계(질문 → 체크리스트 → 위치·문장 틀) 공개 */
export function reviseStructure(state: StructureState, result: StructureResult): StructureState {
  const ok = structureAllOk(result.checks);
  const next: StructureState = {
    ...state,
    checks: result.checks,
    attempts: state.attempts + 1,
    details: { adviceCount: result.adviceCount, reasonedCount: result.reasonedCount },
  };
  if (ok) next.done = true;
  else if (state.stage < 3) next.stage = (state.stage + 1) as StructureState["stage"];
  return next;
}

export function canLeaveStructure(state: StructureState): boolean {
  return state.done || state.stage >= 3;
}

function bodyNeedsReason(id: StructureItemId, state: StructureState): boolean {
  if (id !== "body1" && id !== "body2") return false;
  const need = id === "body1" ? 1 : 2;
  return (state.details?.adviceCount ?? 0) >= need;
}

export interface StructureView {
  stage: number;
  done: boolean;
  canProceed: boolean;
  questions: { id: StructureItemId; text: string }[];
  checklist: { id: StructureItemId; label: string; ok: boolean }[] | null;
  frames: { id: StructureItemId; where: string; frame: string }[] | null;
}

export function structureView(state: StructureState, lang: Lang): StructureView {
  const failing = STRUCTURE_IDS.filter((id) => !state.checks[id]);
  // 본론1·본론2 모두 근거가 없으면 같은 안내가 두 번 나오지 않도록 한 번만 보여 줍니다.
  const uniq = <T extends object>(xs: T[], key: (x: T) => string) => xs.filter((x, i) => xs.findIndex((y) => key(y) === key(x)) === i);
  const questions =
    state.stage >= 1
      ? uniq(
          failing.map((id) => {
            const item = STRUCTURE_ITEMS[id];
            const reason = bodyNeedsReason(id, state);
            return {
              id,
              text: reason
                ? pick(lang, STRUCTURE_REASON_HINT.questionKo, STRUCTURE_REASON_HINT.questionEn)
                : pick(lang, item.questionKo, item.questionEn),
            };
          }),
          (q) => q.text,
        )
      : [];
  const checklist =
    state.stage >= 2 || state.done
      ? STRUCTURE_IDS.map((id) => ({ id, label: pick(lang, STRUCTURE_ITEMS[id].ko, STRUCTURE_ITEMS[id].en), ok: state.checks[id] }))
      : null;
  const frames =
    state.stage >= 3
      ? uniq(
          failing.map((id) => {
            const item = STRUCTURE_ITEMS[id];
            const reason = bodyNeedsReason(id, state);
            return {
              id,
              where: reason
                ? pick(lang, STRUCTURE_REASON_HINT.whereKo, STRUCTURE_REASON_HINT.whereEn)
                : pick(lang, item.whereKo, item.whereEn),
              frame: reason ? STRUCTURE_REASON_HINT.frame : item.frame,
            };
          }),
          (f) => f.where + f.frame,
        )
      : null;
  return { stage: state.stage, done: state.done, canProceed: canLeaveStructure(state), questions, checklist, frames };
}

/* ==================== ② Target form 문법 피드백 ==================== */

export function buildItems(
  text: string,
  targetErrors: TargetError[],
  holes: Hole[],
  group: GroupId,
): { prefix: string; segments: Segment[]; items: FeedbackItem[] } {
  const { prefix, segments } = toSegments(text);
  const ranges = splitSentences(text);
  const policy = GROUPS[group];
  const raw = [
    ...targetErrors.map((e) => ({
      kind: "target" as const,
      code: e.code as FeedbackItem["code"],
      start: e.start,
      original: e.original,
      correction: e.correction as string | null,
      aiHints: e.aiHints,
    })),
    ...holes.map((h) => ({
      kind: "hole" as const,
      code: "HOLE" as const,
      start: h.start,
      original: h.korean,
      correction: h.english,
      aiHints: undefined,
    })),
  ].sort((a, b) => a.start - b.start);
  const items: FeedbackItem[] = raw.map((r, i) => {
    const segmentIndex = sentenceIndexAt(ranges, r.start);
    return {
      id: `it${i + 1}`,
      kind: r.kind,
      code: r.code,
      original: r.original,
      correction: r.correction,
      segmentIndex,
      originalSentence: segments[segmentIndex]?.text ?? "",
      ladder: r.kind === "hole" ? [...policy.holeLadder] : [...policy.ladder],
      shown: [],
      attempts: [],
      status: "pending",
      neededHelp: false,
      aiHints: r.aiHints,
    };
  });
  return { prefix, segments, items };
}

function findCaseInsensitive(hay: string, needle: string): string | null {
  const i = hay.toLowerCase().indexOf(needle.toLowerCase());
  return i >= 0 ? hay.slice(i, i + needle.length) : null;
}

/** 현재 문장에서 이 오류에 해당하는 부분과 바른 형태 */
export function currentSpan(item: FeedbackItem, sentence: string): { orig: string; corr: string | null } {
  if (item.kind === "hole") {
    if (sentence.includes(item.original)) return { orig: item.original, corr: item.correction };
    const m = /[가-힣]+(?:[ \t]+[가-힣]+)*/.exec(sentence);
    if (m) return { orig: m[0], corr: translateKorean(m[0]) ?? item.correction };
    return { orig: item.original, corr: item.correction };
  }
  const same = findCaseInsensitive(sentence, item.original);
  if (same) return { orig: same, corr: item.correction };
  const errs = detectTargetErrors(sentence);
  const e = errs.find((x) => x.code === item.code) ?? errs[0];
  if (e) return { orig: e.original, corr: e.correction };
  return { orig: item.original, corr: item.correction };
}

export function recastSentence(item: FeedbackItem, sentence: string): string {
  let s = sentence;
  const same = findCaseInsensitive(s, item.original);
  if (same && item.correction) s = s.replace(same, item.correction);
  if (item.kind === "target") s = correctTargetForms(s);
  else {
    s = s.replace(/[가-힣]+(?:[ \t]+[가-힣]+)*/g, (k) => translateKorean(k) ?? k);
  }
  if (s === sentence && item.correction) {
    s = correctTargetForms(item.originalSentence.replace(item.original, item.correction));
  }
  return s;
}

/** 단어 단위로 틀린 부분과 바른 부분을 비교 (빈칸 만들기용) */
export function diffMiddle(orig: string, corr: string) {
  const a = orig.trim().split(/\s+/);
  const b = corr.trim().split(/\s+/);
  let p = 0;
  while (p < a.length && p < b.length && a[p].toLowerCase() === b[p].toLowerCase()) p++;
  let s = 0;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s].toLowerCase() === b[b.length - 1 - s].toLowerCase()) s++;
  if (b.length - p - s === 0 && s > 0) s--;
  if (a.length - p - s === 0 && s > 0) s--;
  return {
    prefix: b.slice(0, p).join(" "),
    suffix: b.slice(b.length - s).join(" "),
    wrong: a.slice(p, a.length - s).join(" "),
    right: b.slice(p, b.length - s).join(" "),
  };
}

export function clozeOf(sentence: string, orig: string, corr: string): string {
  const d = diffMiddle(orig, corr);
  const blank = [d.prefix, "___", d.suffix].filter(Boolean).join(" ");
  return sentence.includes(orig) ? sentence.replace(orig, blank) : blank;
}

/* ---------- AI 힌트의 정답 누출 검사 ---------- */

/** 정답 단어로 보지 않는 흔한 기능어 */
const ANSWER_STOPWORDS = new Set(
  "a an the to do does did not be is are am was were it i you we they he she and or of in on at for with".split(" "),
);

function answerNorm(s: string): string {
  return sentenceKey(s.replace(/n['’]t\b/gi, " not"))
    .replace(/([a-z0-9'])(?=[가-힣])/g, "$1 ")
    .replace(/([가-힣])(?=[a-z0-9'])/g, "$1 ")
    .replace(/(^| )'+|'+(?= |$)/g, "$1 ")
    .replace(/ +/g, " ")
    .trim();
}

export interface AnswerTerms {
  /** 바른 형태 전체와 바뀐 부분 (원문에 없던 구) */
  phrases: string[];
  /** 바른 형태에서 새로 생긴 핵심 단어 */
  words: string[];
}

/** 원래 오류 → 바른 형태에서 '정답'에 해당하는 표현들 */
export function answerTerms(original: string, correction: string | null | undefined): AnswerTerms {
  if (!correction) return { phrases: [], words: [] };
  const o = answerNorm(original);
  const c = answerNorm(correction);
  if (!c || c === o) return { phrases: [], words: [] };
  const d = diffMiddle(o, c);
  const oWords = new Set(o.split(" "));
  return {
    phrases: [...new Set([c, d.right])].filter((p) => p && !` ${o} `.includes(` ${p} `)),
    words: d.right.split(" ").filter((w) => w && !oWords.has(w) && !ANSWER_STOPWORDS.has(w)),
  };
}

/** 힌트(또는 코멘트) 문장에 정답 표현이 들어 있는지 */
export function revealsAnswer(text: string | undefined, terms: AnswerTerms[]): boolean {
  if (!text) return false;
  const t = ` ${answerNorm(text)} `;
  return terms.some((x) => x.phrases.some((p) => t.includes(` ${p} `)) || x.words.some((w) => t.includes(` ${w} `)));
}

/** AI 맞춤 힌트 중 정답을 드러내는 것은 버립니다 (한국어·영어 짝 단위) → 내장 규칙 힌트로 대체됨 */
export function withoutAnswerLeaks(
  hints: TargetError["aiHints"],
  terms: AnswerTerms[],
): TargetError["aiHints"] {
  if (!hints) return undefined;
  const out: NonNullable<TargetError["aiHints"]> = {};
  if (!revealsAnswer(hints.elicitationKo, terms) && !revealsAnswer(hints.elicitationEn, terms)) {
    if (hints.elicitationKo) out.elicitationKo = hints.elicitationKo;
    if (hints.elicitationEn) out.elicitationEn = hints.elicitationEn;
  }
  if (!revealsAnswer(hints.metalinguisticKo, terms) && !revealsAnswer(hints.metalinguisticEn, terms)) {
    if (hints.metalinguisticKo) out.metalinguisticKo = hints.metalinguisticKo;
    if (hints.metalinguisticEn) out.metalinguisticEn = hints.metalinguisticEn;
  }
  return Object.keys(out).length ? out : undefined;
}

export function hintFor(
  type: FeedbackTypeId,
  item: FeedbackItem,
  sentence: string,
  lang: Lang,
): { message: string; focus?: string } {
  const span = currentSpan(item, sentence);
  const tf = item.kind === "target" ? TARGET_FORMS[item.code as keyof typeof TARGET_FORMS] : null;
  // 이미 저장된 AI 힌트도 한 번 더 걸러 냅니다
  const ai = withoutAnswerLeaks(item.aiHints, [answerTerms(item.original, item.correction)]);
  switch (type) {
    case "clarification":
      if (item.kind === "hole") {
        return {
          message: pick(
            lang,
            `“${span.orig}”? 무슨 뜻인지 잘 모르겠어요. 영어로 다시 말해 줄래요?`,
            `Pardon? What do you mean by "${span.orig}"? Can you say it in English?`,
          ),
        };
      }
      return {
        message: pick(
          lang,
          "음… 이 문장이 잘 이해되지 않아요. 다시 한 번 써 줄래요?",
          "Sorry? I'm not sure I understand this sentence. Can you say it again?",
        ),
      };
    case "repetition":
      return {
        focus: span.orig,
        message: pick(lang, `“${span.orig}?” 🤔 이 부분을 다시 읽어 볼까요?`, `"${span.orig}?" 🤔 Read this part again.`),
      };
    case "elicitation": {
      const cloze = clozeOf(sentence, span.orig, span.corr ?? span.orig);
      const qKo = ai?.elicitationKo ?? tf?.elicitKo ?? "";
      const qEn = ai?.elicitationEn ?? tf?.elicitEn ?? "";
      return {
        focus: span.orig,
        message: pick(lang, `${qKo}\n빈칸을 채워 보세요 → “${cloze}”`, `${qEn}\nFill in the blank → "${cloze}"`),
      };
    }
    case "metalinguistic":
      return {
        focus: span.orig,
        message: pick(
          lang,
          `‘${span.orig}’ — 이렇게 쓰면 안 돼요. ${ai?.metalinguisticKo ?? tf?.ruleKo ?? ""}`,
          `Not "${span.orig}". ${ai?.metalinguisticEn ?? tf?.ruleEn ?? ""}`,
        ),
      };
    case "recast": {
      const r = recastSentence(item, sentence);
      return {
        message: pick(
          lang,
          `이렇게 쓸 수 있어요: “${r}”\n✍️ 이제 이 문장을 직접 고쳐 써 보세요.`,
          `Oh, you mean: "${r}"\n✍️ Now rewrite the sentence yourself.`,
        ),
      };
    }
    case "translation": {
      const en = span.corr ?? item.correction;
      return {
        focus: span.orig,
        message: en
          ? pick(lang, `‘${span.orig}’ → “${en}” 영어로 바꿔서 문장을 다시 써 보세요.`, `"${span.orig}" → "${en}". Rewrite the sentence in English.`)
          : pick(
              lang,
              `‘${span.orig}’을(를) 영어로 바꿔 써 볼까요? 사전을 찾아봐도 좋아요.`,
              `How do you say "${span.orig}" in English? You can use a dictionary.`,
            ),
      };
    }
  }
}

export function revealNext(item: FeedbackItem, sentence: string, lang: Lang, now: string): ShownHint | null {
  const type = item.ladder[item.shown.length];
  if (!type) return null;
  const hint: ShownHint = { type, ...hintFor(type, item, sentence, lang), at: now };
  item.shown.push(hint);
  return hint;
}

export function activateNext(items: FeedbackItem[], segments: Segment[], lang: Lang, now: string): FeedbackItem | null {
  if (items.some((i) => i.status === "active")) return items.find((i) => i.status === "active") ?? null;
  const next = items.find((i) => i.status === "pending");
  if (!next) return null;
  next.status = "active";
  revealNext(next, segments[next.segmentIndex]?.text ?? next.originalSentence, lang, now);
  return next;
}

export function explicitShown(item: FeedbackItem): boolean {
  return item.shown.some((h) => h.type === "recast" || h.type === "translation");
}

/**
 * 고쳐 쓰기 재제출 검사 (대소문자·띄어쓰기·문장부호만 다른 것도 같은 문장으로 봄)
 * - unchanged: 지금 문장 그대로 → 시도로 인정하지 않음 (그대로 연타해 정답 힌트까지 넘기는 것 방지)
 * - repeated: 이 오류에서 이미 확인받았던 문장이나 처음 문장으로 되돌림 → 같은 결과뿐이므로 인정하지 않음
 */
export function resubmitBlock(item: FeedbackItem, currentSentence: string, newSentence: string): "unchanged" | "repeated" | null {
  const k = sentenceKey(newSentence);
  if (k === sentenceKey(currentSentence)) return "unchanged";
  if ([item.originalSentence, ...item.attempts.map((a) => a.text)].some((s) => sentenceKey(s) === k)) return "repeated";
  return null;
}

/** ⚡ 힌트 빠르게 넘김: 명시적 힌트 바로 앞의 시도들이 빠르고 거의 바뀌지 않았는지 (기준: HINT_RUSH) */
export function rushedToExplicit(item: FeedbackItem, rule = HINT_RUSH): boolean {
  const e = item.shown.findIndex((h) => h.type === "recast" || h.type === "translation");
  if (e < rule.minStreak) return false;
  // 활성 상태에서는 실패한 시도 k마다 힌트 k+1이 열리므로, 시도 k는 힌트 k에 대한 응답입니다
  for (let k = e - rule.minStreak; k < e; k++) {
    const a = item.attempts[k];
    const h = item.shown[k];
    if (!a || !h) return false;
    const sec = (Date.parse(a.at) - Date.parse(h.at)) / 1000;
    const prev = k === 0 ? item.originalSentence : item.attempts[k - 1].text;
    const change = a.change ?? editDistance(sentenceKey(prev), sentenceKey(a.text));
    if (!(sec <= rule.fastSeconds) || change > rule.maxChange) return false;
  }
  return true;
}

export interface AttemptVerdict {
  fixed: boolean;
  uptake: UptakeId;
  avoidance?: boolean;
}

/**
 * 학생의 수정 응답 분류 (uptake)
 * - No uptake: 오류 부분이 그대로
 * - Partial repair: 바꿨지만 target form 오류가 남음 (또는 should/must/have to를 빼 버림)
 * - Full repair: 바른 형태가 제시되기 전(Recast/Translation 이전)에 스스로 고침
 * - Repetition: Recast/Translation으로 제시된 바른 형태를 보고 고침
 */
export function classifyAttempt(
  item: FeedbackItem,
  prevSentence: string,
  newSentence: string,
  otherOriginals: string[] = [],
  aiFixed?: boolean,
): AttemptVerdict {
  const fixedUptake: UptakeId = explicitShown(item) ? "repetition" : "full_repair";
  if (norm(newSentence) === norm(prevSentence)) return { fixed: false, uptake: "no_uptake" };
  if (item.kind === "hole") {
    if (newSentence.includes(item.original)) return { fixed: false, uptake: "no_uptake" };
    if (hasHangul(newSentence)) return { fixed: false, uptake: "partial_repair" };
    if (aiFixed === false) return { fixed: false, uptake: "partial_repair" };
    return { fixed: true, uptake: fixedUptake };
  }
  if (norm(newSentence).includes(norm(item.original)) && norm(item.original).length > 0) {
    return { fixed: false, uptake: "no_uptake" };
  }
  const others = otherOriginals.map(norm);
  const remaining = detectTargetErrors(newSentence).filter((e) => !others.includes(norm(e.original)));
  if (remaining.length) return { fixed: false, uptake: "partial_repair" };
  if (!hasTargetModal(newSentence)) return { fixed: false, uptake: "partial_repair", avoidance: true };
  if (aiFixed === false) return { fixed: false, uptake: "partial_repair" };
  return { fixed: true, uptake: fixedUptake };
}

export interface AttemptOutcome {
  verdict: AttemptVerdict;
  status: FeedbackItem["status"];
  newHint: ShownHint | null;
  autoFixed: string[];
  message: string;
}

const RESULT_MESSAGES: Record<string, { ko: string; en: string }> = {
  full_repair: { ko: "스스로 고쳤어요! 정말 잘했어요 🎉", en: "You fixed it yourself! Great job 🎉" },
  repetition: { ko: "잘 고쳐 썼어요! 👍", en: "Well done! 👍" },
  partial_repair: {
    ko: "조금 바뀌었지만 아직 고칠 부분이 남아 있어요. 다음 힌트를 확인해 보세요.",
    en: "Good try! Something still needs fixing. Check the next hint.",
  },
  no_uptake: { ko: "아직 그 부분이 그대로예요. 다음 힌트를 확인해 보세요.", en: "That part hasn't changed yet. Check the next hint." },
  avoidance: {
    ko: "should / must / have to를 빼지 말고 살려서 고쳐 보세요.",
    en: "Keep should / must / have to in your sentence and fix it.",
  },
  needs_help: {
    ko: "괜찮아요! 선생님께 도움을 요청했어요 🙋 다음 문장으로 넘어가도 돼요.",
    en: "It's okay! Your teacher will come to help you 🙋 You can move on.",
  },
  still_needs_help: { ko: "선생님이 곧 도와주실 거예요. 조금만 기다려 주세요 🙋", en: "Your teacher will help you soon 🙋" },
};

export function resultMessage(key: string, lang: Lang): string {
  const m = RESULT_MESSAGES[key];
  return m ? pick(lang, m.ko, m.en) : "";
}

/**
 * 학생의 고쳐 쓰기 시도 반영: uptake 기록 → 성공 시 다음 오류 활성화,
 * 실패 시 사다리의 다음 힌트 공개, 마지막 Recast 이후에도 실패하면 '도움 필요'.
 * (같은 문장 재제출 차단은 호출하는 쪽에서 resubmitBlock으로 먼저 검사합니다)
 */
export function applyAttempt(
  state: { segments: Segment[]; items: FeedbackItem[] },
  itemId: string,
  newSentence: string,
  lang: Lang,
  now: string,
  aiFixed?: boolean,
): AttemptOutcome {
  const item = state.items.find((i) => i.id === itemId);
  if (!item) throw new Error("item not found");
  if (item.status !== "active" && item.status !== "needs_help") throw new Error("item not open");
  const seg = state.segments[item.segmentIndex];
  const prev = seg.text;
  const cleaned = newSentence.replace(/\s*\n\s*/g, " ").trim();
  const sameSegOthers = state.items.filter(
    (i) => i.id !== item.id && i.segmentIndex === item.segmentIndex && i.status !== "fixed",
  );
  const verdict = classifyAttempt(item, prev, cleaned, sameSegOthers.map((i) => i.original), aiFixed);
  seg.text = cleaned || prev;
  const lastType = item.shown[item.shown.length - 1]?.type ?? item.ladder[0];
  item.attempts.push({
    text: cleaned,
    uptake: verdict.uptake,
    afterType: lastType,
    at: now,
    change: editDistance(sentenceKey(prev), sentenceKey(cleaned)),
  });
  item.uptake = verdict.uptake;

  const autoFixed: string[] = [];
  let newHint: ShownHint | null = null;
  let messageKey: string;

  if (verdict.fixed) {
    item.status = "fixed";
    item.hintsUsedAtFix = item.shown.length;
    messageKey = verdict.uptake;
    // 같은 문장 안의 다른 오류를 함께 고쳤다면 자동으로 해결 처리 (스스로 고친 것)
    for (const o of sameSegOthers) {
      const v = classifyAttempt(o, o.originalSentence, seg.text, [], undefined);
      if (v.fixed && !norm(seg.text).includes(norm(o.original))) {
        o.status = "fixed";
        o.uptake = explicitShown(o) ? "repetition" : "full_repair";
        o.hintsUsedAtFix = o.shown.length;
        o.attempts.push({ text: seg.text, uptake: o.uptake, afterType: o.shown[o.shown.length - 1]?.type ?? o.ladder[0], at: now });
        autoFixed.push(o.id);
      }
    }
    activateNext(state.items, state.segments, lang, now);
  } else if (item.status === "needs_help") {
    messageKey = "still_needs_help";
  } else {
    newHint = revealNext(item, seg.text, lang, now);
    if (newHint) {
      messageKey = verdict.avoidance ? "avoidance" : verdict.uptake;
    } else {
      item.status = "needs_help";
      item.neededHelp = true;
      messageKey = "needs_help";
      activateNext(state.items, state.segments, lang, now);
    }
  }
  return { verdict, status: item.status, newHint, autoFixed, message: resultMessage(messageKey, lang) };
}

export function grammarComplete(items: FeedbackItem[]): boolean {
  return items.every((i) => i.status === "fixed" || i.status === "needs_help");
}
