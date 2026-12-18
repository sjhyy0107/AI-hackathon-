import { GROUP_BANDS, RUBRIC_KEYS, RUBRIC_MAX, type GroupId } from "./ellis-config";
import { countWords, detectErrors } from "./errors";
import { coreVocabUsed, checkStructure } from "./structure";
import { countModalUses, detectHoles, detectTargetErrors } from "./target-forms";
import type { DraftAnalysis, Hole, OtherError, RubricScores, StructureResult, TargetError } from "./types";

const clamp = (n: number, lo = 0, hi = RUBRIC_MAX) => Math.max(lo, Math.min(hi, Math.round(n)));

export function rubricTotal(r?: RubricScores | null): number {
  if (!r) return 0;
  return RUBRIC_KEYS.reduce((sum, k) => sum + (r[k] ?? 0), 0);
}

export function bandFor(total: number): GroupId {
  for (const b of GROUP_BANDS) if (total >= b.min) return b.group;
  return "C";
}

/** 루브릭 점수 초안 (교사가 확인·수정 후 확정) */
export function suggestRubric(input: {
  text: string;
  structure: StructureResult;
  targetErrors: TargetError[];
  holes: Hole[];
  otherErrors: OtherError[];
  modalUses: number;
}): RubricScores {
  const { text, structure, targetErrors, holes, otherErrors, modalUses } = input;
  if (countWords(text) < 5) return { task: 0, structure: 0, grammar: 0, vocab: 0 };

  // 과제 수행: 조언 2개 + 각각의 근거
  const a = Math.min(2, structure.adviceCount);
  const r = Math.min(2, structure.reasonedCount);
  let task = a === 0 ? 1 : 1 + a + r;
  if (!structure.checks.topic) task = Math.min(task, 1);

  // 글의 구조: Intro / Body1 / Body2 / Conclusion / 흐름
  const c = structure.checks;
  const structureScore = [c.intro, c.body1, c.body2, c.conclusion, c.flow].filter(Boolean).length;

  // 문법(target form 정확성)
  let grammar = modalUses === 0 ? 1 : 5 - targetErrors.length;
  if (modalUses > 0 && modalUses < 2) grammar = Math.min(grammar, 3);

  // 어휘·철자: 핵심 어휘 사용 - 한국어 공백 - 철자 오류
  const vocabUsed = coreVocabUsed(text).length;
  const spelling = otherErrors.filter((e) => e.code === "SP").length;
  let vocab = 1 + Math.floor(vocabUsed / 2) - Math.min(2, holes.length) - (spelling >= 2 ? 1 : 0);
  vocab = Math.max(1, vocab);

  return { task: clamp(task, 1), structure: clamp(structureScore), grammar: clamp(grammar, 1), vocab: clamp(vocab, 1) };
}

function overlaps(a: { start: number; end: number }, list: { start: number; end: number }[]) {
  return list.some((b) => a.start < b.end && b.start < a.end);
}

/** 규칙 기반 초고 분석 (데모 모드 / AI 실패 시 사용) */
export function analyzeDraftRules(text: string): DraftAnalysis {
  const targetErrors = detectTargetErrors(text);
  const holes = detectHoles(text);
  const otherErrors = detectErrors(text).filter((e) => !overlaps(e, targetErrors) && !overlaps(e, holes));
  const structure = checkStructure(text);
  const modalUses = countModalUses(text);
  const rubric = suggestRubric({ text, structure, targetErrors, holes, otherErrors, modalUses });
  return { targetErrors, holes, otherErrors, structure, rubric, source: "rule", modalUses, wordCount: countWords(text) };
}
