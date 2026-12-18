import { KOREAN_GLOSSARY, QUIZ, TARGET_FORMS, type TargetCode } from "./ellis-config";
import { diffMiddle } from "./feedback";
import { STRUCTURE_IDS } from "./structure";
import { correctTargetForms, TO_BASE, translateKorean, verbForms } from "./target-forms";
import type { FeedbackItem, QuizItem, StructureState } from "./types";

/** 결정적 의사난수 (같은 학생은 같은 퀴즈) */
export function seededRandom(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

function shuffleWithAnswer(options: string[], answer: number, rnd: () => number) {
  const idx = options.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return { options: idx.map((i) => options[i]), answer: idx.indexOf(answer) };
}

function uniqueOptions(list: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const o of list) {
    const k = o.trim().toLowerCase();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(o.trim());
  }
  return out;
}

export function distractors(code: TargetCode, right: string, wrong: string): string[] {
  const r = right.toLowerCase();
  switch (code) {
    case "TF-VERB": {
      const last = r.split(" ").pop() ?? r;
      const base = TO_BASE[last] ?? last;
      return verbForms(base).map((f) => r.replace(new RegExp(`${last}$`), f));
    }
    case "TF-AGREE":
      if (/\bhas\b/.test(r)) return [r.replace(/\bhas\b/, "have"), r.replace(/\bhas\b/, "having")];
      if (/\bhave\b/.test(r)) return [r.replace(/\bhave\b/, "has"), r.replace(/\bhave\b/, "having")];
      if (/doesn't/.test(r)) return [r.replace("doesn't", "don't"), r.replace("doesn't", "not")];
      if (/don't/.test(r)) return [r.replace("don't", "doesn't"), r.replace("don't", "not")];
      return [wrong];
    case "TF-NEG":
      if (/should/.test(r)) return ["shouldn't", "don't should", "should don't", "not should"];
      if (/must/.test(r)) return ["must not", "must don't", "don't must", "not must"];
      return ["don't have to", "haven't to", "not have to"];
    case "TF-MEANING":
      return /must/.test(r) ? ["don't have to", "must"] : ["must not", "mustn't"];
    case "TF-MODAL":
      return ["will must", "will should", "will has to"];
  }
}

function personalItem(item: FeedbackItem, rnd: () => number): QuizItem | null {
  if (!item.correction) return null;
  if (item.kind === "hole") {
    const others = Object.values(KOREAN_GLOSSARY).filter((v) => v !== item.correction);
    const picks = [others[Math.floor(rnd() * others.length)], others[Math.floor(rnd() * others.length)]];
    const opts = uniqueOptions([item.correction, ...picks]);
    const { options, answer } = shuffleWithAnswer(opts, 0, rnd);
    return {
      id: `q-${item.id}`,
      prompt: `내 글에서 한국어로 썼던 ‘${item.original}’을(를) 영어로 하면?`,
      options,
      answer,
      explainKo: `‘${item.original}’ → ${item.correction}`,
      source: "mine",
      code: "HOLE",
    };
  }
  const code = item.code as TargetCode;
  // 같은 문장에 한국어로 쓴 부분(hole)이 있으면 퀴즈 문장에서는 영어로 바꿔 보여 줍니다.
  const sentence = correctTargetForms(item.originalSentence.replace(item.original, item.correction)).replace(
    /[가-힣]+(?:\s+[가-힣]+)*/g,
    (k) => translateKorean(k) ?? k,
  );
  const d =
    code === "TF-NEG" || code === "TF-MODAL"
      ? { prefix: "", suffix: "", right: item.correction, wrong: item.original }
      : diffMiddle(item.original, item.correction);
  if (!d.right) return null;
  const blankPart = [d.prefix, "___", d.suffix].filter(Boolean).join(" ");
  const corrected = item.correction;
  const prompt = sentence.includes(corrected) ? sentence.replace(corrected, blankPart) : `${blankPart}`;
  const opts = uniqueOptions([d.right, d.wrong, ...distractors(code, d.right, d.wrong)]).slice(0, 4);
  if (opts.length < 2) return null;
  const { options, answer } = shuffleWithAnswer(opts, 0, rnd);
  return {
    id: `q-${item.id}`,
    prompt,
    options,
    answer,
    explainKo: `${TARGET_FORMS[code].ruleKo} (내 글: ‘${item.original}’ → ‘${item.correction}’)`,
    source: "mine",
    code,
  };
}

/** Ellis가 준 피드백(오류·구조)을 바탕으로 3~5문항 미니 복습 퀴즈 생성 */
export function buildQuiz(seed: string, items: FeedbackItem[], structure?: StructureState): QuizItem[] {
  const rnd = seededRandom(seed);
  const out: QuizItem[] = [];
  const usedCodes = new Set<string>();

  // 1) 내 target form 오류 (코드가 다양하도록 우선 선택, 최대 3문항)
  const targets = items.filter((i) => i.kind === "target");
  const ordered = [
    ...targets.filter((t, i) => targets.findIndex((x) => x.code === t.code) === i),
    ...targets.filter((t, i) => targets.findIndex((x) => x.code === t.code) !== i),
  ];
  for (const it of ordered) {
    if (out.length >= 3) break;
    const q = personalItem(it, rnd);
    if (q) {
      out.push(q);
      usedCodes.add(it.code);
    }
  }
  // 2) 내 한국어 어휘 공백 1문항
  const hole = items.find((i) => i.kind === "hole" && i.correction);
  if (hole && out.length < QUIZ.max) {
    const q = personalItem(hole, rnd);
    if (q) out.push(q);
  }
  // 3) must not ↔ don't have to 의미 구분 (내 오류에 없었다면)
  if (!usedCodes.has("TF-MEANING") && out.length < QUIZ.max) {
    const b = QUIZ.bank[Math.floor(rnd() * 2)];
    const s = shuffleWithAnswer([...b.options], b.answer, rnd);
    out.push({ id: "q-bank-meaning", prompt: b.prompt, ...s, explainKo: b.explainKo, source: "bank", code: b.code });
    usedCodes.add("TF-MEANING");
  }
  // 4) 구조 피드백을 받았다면 구조 문항
  const hadStructureIssue = structure && STRUCTURE_IDS.some((id) => !structure.initialChecks[id]);
  if (hadStructureIssue && out.length < QUIZ.max) {
    const b = QUIZ.structureItem;
    const s = shuffleWithAnswer([...b.options], b.answer, rnd);
    out.push({ id: "q-structure", prompt: b.prompt, ...s, explainKo: b.explainKo, source: "bank", code: "STRUCTURE" });
  }
  // 5) 최소 문항 수 채우기
  for (const [i, b] of QUIZ.bank.entries()) {
    if (out.length >= QUIZ.min) break;
    if (usedCodes.has(b.code)) continue;
    const s = shuffleWithAnswer([...b.options], b.answer, rnd);
    out.push({ id: `q-bank-${i}`, prompt: b.prompt, ...s, explainKo: b.explainKo, source: "bank", code: b.code });
    usedCodes.add(b.code);
  }
  return out.slice(0, QUIZ.max);
}

export function gradeQuiz(items: QuizItem[], answers: number[]) {
  const results = items.map((q, i) => ({
    id: q.id,
    chosen: answers[i] ?? -1,
    correct: answers[i] === q.answer,
    answer: q.answer,
    explainKo: q.explainKo,
  }));
  return { score: results.filter((r) => r.correct).length, total: items.length, results };
}

/** 학생에게 보낼 때는 정답을 뺍니다 */
export function publicQuiz(items: QuizItem[]) {
  return items.map(({ id, prompt, options, source }) => ({ id, prompt, options, mine: source === "mine" }));
}
