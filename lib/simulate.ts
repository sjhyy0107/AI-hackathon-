import { GROUPS, STRUCTURE_PATTERNS, type GroupId, type TargetCode } from "./ellis-config";
import { splitSentences } from "./errors";
import {
  activateNext,
  applyAttempt,
  buildItems,
  canLeaveStructure,
  classifyAttempt,
  currentSpan,
  diffMiddle,
  grammarComplete,
  joinSegments,
  recastSentence,
  reviseStructure,
  startStructure,
} from "./feedback";
import { buildQuiz, distractors, gradeQuiz, seededRandom } from "./quiz";
import { analyzeDraftRules } from "./rubric";
import type { DraftAnalysis, FeedbackItem, StructureChecks, Work } from "./types";

/**
 * 해커톤 시연용 '3차시 진행 시뮬레이션'.
 * 실제 학생 흐름과 같은 함수(구조 수정 → 단계별 힌트 → uptake → 퀴즈)를 그대로 사용해서
 * 교사 대시보드·피드백 여정·재그룹 이력을 바로 보여 줄 수 있게 합니다. (AI 호출 없음)
 */

export interface SimProfile {
  /** 어디까지 진행할지 */
  stop: "structure" | "grammar" | "quiz" | "done";
  /** 오류별로 고치기 전에 실패할 횟수 (순환 사용). 사다리 길이 이상이면 '도움 필요' */
  fails: number[];
  /** grammar에서 멈출 때 처리할 오류 수 */
  itemsToDo?: number;
  structureFix: boolean;
  quizWrong: number;
  minutesAgo: number;
  /** 문장을 거의 바꾸지 않고 연타해 정답 힌트까지 넘어가는 학생 (⚡ 힌트 빠르게 넘김 시연) */
  rush?: boolean;
}

/** 샘플 반(2-1) 학생 번호별 시연 시나리오 */
export const SAMPLE_PROFILES: Record<number, SimProfile> = {
  1: { stop: "done", fails: [0, 1], structureFix: true, quizWrong: 0, minutesAgo: 2 },
  2: { stop: "done", fails: [1, 0, 1], structureFix: true, quizWrong: 0, minutesAgo: 1 },
  3: { stop: "quiz", fails: [1], structureFix: true, quizWrong: 0, minutesAgo: 1 },
  4: { stop: "done", fails: [2, 1], structureFix: true, quizWrong: 1, minutesAgo: 3 },
  5: { stop: "done", fails: [1, 2, 0], structureFix: true, quizWrong: 1, minutesAgo: 2 },
  6: { stop: "grammar", fails: [2, 1, 4, 0], itemsToDo: 2, structureFix: true, quizWrong: 1, minutesAgo: 1 },
  7: { stop: "done", fails: [2, 0, 1], structureFix: true, quizWrong: 1, minutesAgo: 4 },
  8: { stop: "quiz", fails: [1, 0], structureFix: true, quizWrong: 0, minutesAgo: 2 },
  9: { stop: "grammar", fails: [2, 3, 0, 1], itemsToDo: 3, structureFix: true, quizWrong: 2, minutesAgo: 1 },
  10: { stop: "structure", fails: [3], structureFix: false, quizWrong: 2, minutesAgo: 6 },
  11: { stop: "grammar", fails: [3, 2], itemsToDo: 1, structureFix: true, quizWrong: 2, minutesAgo: 2, rush: true },
};

export function defaultProfile(group: GroupId): SimProfile {
  if (group === "A") return { stop: "done", fails: [0, 1], structureFix: true, quizWrong: 0, minutesAgo: 2 };
  if (group === "B") return { stop: "done", fails: [1, 2], structureFix: true, quizWrong: 1, minutesAgo: 3 };
  return { stop: "grammar", fails: [2, 3], itemsToDo: 2, structureFix: true, quizWrong: 2, minutesAgo: 1 };
}

const lowerFirst = (s: string) => (/^I\b/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));

/** 시연용: 빠진 구조 요소를 간단한 문장으로 채운 '학생 수정본'을 만듭니다 */
export function autoFixStructure(text: string, checks: StructureChecks): string {
  const P = STRUCTURE_PATTERNS;
  const isAdvice = (s: string) => P.advice.test(s);
  const isClosing = (s: string) => P.closing.test(s);
  const sents = splitSentences(text);
  const adviceIdx = sents.map((s, i) => (isAdvice(s.text) ? i : -1)).filter((i) => i >= 0);
  const edits: { at: number; remove?: number; insert: string }[] = [];

  if (!checks.body1 || !checks.body2) {
    for (const i of adviceIdx) {
      const s = sents[i];
      const next = sents[i + 1];
      const hasReason = P.reasonMarker.test(s.text) || (next && !isAdvice(next.text) && !isClosing(next.text));
      if (!hasReason) edits.push({ at: s.end, insert: " This will help the earth because it reduces carbon dioxide." });
    }
  }
  if (!checks.flow) {
    const labels = ["First, ", "Second, ", "Also, "];
    let k = 0;
    for (const i of adviceIdx) {
      if (k >= labels.length) break;
      const s = sents[i];
      if (/^\s*(first|second|also|finally|third|next)\b/i.test(s.text)) {
        k++;
        continue;
      }
      edits.push({ at: s.start, remove: 1, insert: labels[k] + lowerFirst(s.text.charAt(0)) });
      k++;
    }
  }
  let out = text;
  for (const e of edits.sort((a, b) => b.at - a.at)) {
    out = out.slice(0, e.at) + e.insert + out.slice(e.at + (e.remove ?? 0));
  }
  const lines = out.split("\n");
  if (!checks.intro) {
    const add = "I am a student from 2026. I am writing this letter because climate change is a big problem.";
    if (/^(dear|hello|hi)\b/i.test(lines[0] ?? "")) lines.splice(1, 0, add);
    else lines.unshift(add);
  }
  if (!checks.conclusion) lines.push("Thank you for reading my letter. Please protect the earth for us!");
  return lines.join("\n");
}

const FILLERS = ["I think ", "Also, I believe ", "And really, "];

/** 오류는 그대로 둔 채 앞부분만 바꾼 문장 (학생이 엉뚱한 곳을 고친 경우 — 같은 문장 재제출은 앱이 막으므로) */
function sideEdit(sentence: string, k: number): string {
  const f = FILLERS.find((x) => sentence.startsWith(x));
  const base = f ? sentence.slice(f.length) : sentence;
  const next = FILLERS.filter((x) => x !== f)[Math.floor(k / 2) % (FILLERS.length - 1)];
  return next + lowerFirst(base);
}

/** 거의 그대로 다시 내기 (문장 끝에 짧은 낱말 하나만 덧붙임) */
function tinyEdit(sentence: string, k: number): string {
  const w = ["so", "ok", "um"][k % 3];
  return sentence.replace(/\s*([.!?]*)\s*$/, ` ${w}$1`);
}

function failingSentence(item: FeedbackItem, sentence: string, k: number, others: string[], rush = false): string {
  if (rush) return tinyEdit(sentence, k);
  if (k % 2 === 0 || item.kind === "hole" || !item.correction) return sideEdit(sentence, k);
  const span = currentSpan(item, sentence);
  if (!span.corr) return sideEdit(sentence, k);
  const d = diffMiddle(span.orig, span.corr);
  for (const v of distractors(item.code as TargetCode, d.right, d.wrong)) {
    const variant = [d.prefix, v, d.suffix].filter(Boolean).join(" ");
    const candidate = sentence.replace(span.orig, variant);
    if (candidate === sentence) continue;
    const verdict = classifyAttempt(item, sentence, candidate, others);
    if (!verdict.fixed && verdict.uptake === "partial_repair") return candidate;
  }
  return sideEdit(sentence, k);
}

function enterGrammarSim(work: Work, analysis: DraftAnalysis, now: string) {
  const group = work.group!;
  const { prefix, segments, items } = buildItems(work.text!, analysis.targetErrors, analysis.holes, group);
  work.prefix = prefix;
  work.segments = segments;
  work.items = items;
  work.phase = "grammar";
  activateNext(items, segments, GROUPS[group].language, now);
}

/** 한 학생의 3차시 진행을 시뮬레이션합니다 (work.group 필요) */
export function simulateWork(work: Work, profile: SimProfile, now: string, seed: string) {
  const group = work.group!;
  const lang = GROUPS[group].language;
  const draftAnalysis = work.suggested ?? analyzeDraftRules(work.draft);
  work.text = work.draft;
  work.structure = startStructure(draftAnalysis.structure);
  work.startedAt = now;
  work.phase = "structure";
  work.latest = { text: work.draft, analysis: draftAnalysis };

  // ① 구조
  let text = work.draft;
  let guard = 0;
  while (!work.structure.done && guard++ < 4) {
    if (profile.stop === "structure" && work.structure.stage >= 2) break;
    if (profile.stop !== "structure" && canLeaveStructure(work.structure)) break;
    const revised = profile.structureFix ? autoFixStructure(text, work.structure.checks) : text;
    const a = analyzeDraftRules(revised);
    work.structure = reviseStructure(work.structure, a.structure);
    text = revised;
    work.latest = { text, analysis: a };
  }
  work.text = text;
  if (profile.stop === "structure") return;

  // ② 문법
  const analysis = work.latest.text === text ? work.latest.analysis : analyzeDraftRules(text);
  enterGrammarSim(work, analysis, now);
  const items = work.items!;
  const segments = work.segments!;
  let handled = 0;
  const failsUsed = new Map<string, number>();
  for (let step = 0; step < 60; step++) {
    const item = items.find((i) => i.status === "active");
    if (!item) break;
    if (profile.stop === "grammar" && handled >= (profile.itemsToDo ?? 1)) break;
    const idx = items.indexOf(item);
    const target = profile.fails[idx % profile.fails.length];
    const used = failsUsed.get(item.id) ?? 0;
    const sentence = segments[item.segmentIndex].text;
    const others = items
      .filter((o) => o.id !== item.id && o.segmentIndex === item.segmentIndex && o.status !== "fixed")
      .map((o) => o.original);
    const attempt = used < target ? failingSentence(item, sentence, used, others, profile.rush) : recastSentence(item, sentence);
    failsUsed.set(item.id, used + 1);
    applyAttempt({ segments, items }, item.id, attempt, lang, now);
    if (item.status !== "active") handled++;
  }
  work.text = joinSegments(work.prefix ?? "", segments);
  if (profile.stop === "grammar" || !grammarComplete(items)) return;

  // ③ 퀴즈
  work.quiz = { items: buildQuiz(work.id, items, work.structure) };
  work.phase = "quiz";
  if (profile.stop === "quiz") return;
  const rnd = seededRandom(seed);
  const answers = work.quiz.items.map((q, i) =>
    i < profile.quizWrong ? (q.answer + 1 + Math.floor(rnd() * (q.options.length - 1))) % q.options.length : q.answer,
  );
  const g = gradeQuiz(work.quiz.items, answers);
  work.quiz.answers = answers;
  work.quiz.score = g.score;
  work.quiz.submittedAt = now;
  work.phase = "done";
  work.completedAt = now;
}
