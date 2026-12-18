import { AI, TARGET_FORMS, type TargetCode } from "./ellis-config";
import { analyzeDraftRules, suggestRubric } from "./rubric";
import { STRUCTURE_IDS } from "./structure";
import type { DraftAnalysis, RubricScores, StructureChecks, TargetError } from "./types";

/**
 * Anthropic Claude 연동. ANTHROPIC_API_KEY가 없거나 호출이 실패하면 규칙 기반(데모 모드)으로 동작합니다.
 * 모델은 ANTHROPIC_MODEL 환경변수로 바꿀 수 있습니다.
 */

export function aiEnabled(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

export function aiModel(): string {
  return process.env.ANTHROPIC_MODEL || AI.defaultModel;
}

type FetchLike = typeof fetch;

export async function callClaude(system: string, user: string, fetchImpl: FetchLike = fetch): Promise<string> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY not set");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), AI.timeoutMs);
  try {
    const res = await fetchImpl(AI.endpoint, {
      method: "POST",
      signal: ctrl.signal,
      headers: {
        "content-type": "application/json",
        "x-api-key": key,
        "anthropic-version": AI.apiVersion,
      },
      body: JSON.stringify({
        model: aiModel(),
        max_tokens: AI.maxTokens,
        temperature: 0,
        system,
        messages: [{ role: "user", content: user }],
      }),
    });
    if (!res.ok) throw new Error(`Claude API ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = (await res.json()) as { content?: { type: string; text?: string }[] };
    return (data.content ?? []).map((c) => c.text ?? "").join("");
  } finally {
    clearTimeout(timer);
  }
}

export function extractJson<T>(text: string): T {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("no JSON in response");
  return JSON.parse(text.slice(start, end + 1)) as T;
}

const SYSTEM = `You are "Ellis", an AI assistant teacher for Korean 8th-grade EFL students (CEFR A2).
Students wrote a short letter in English to people in the 1980s giving advice on responding to climate change.
Letter structure taught in class: Introduction (self-introduction + reason for writing), Body1 (advice 1 + reason), Body2 (advice 2 + reason), Conclusion (closing greeting + final message).
The grammar TARGET FORMS are ONLY: should / shouldn't, must / must not, have to / don't have to.
Target error codes:
${Object.entries(TARGET_FORMS)
  .map(([code, t]) => `- ${code}: ${t.en}`)
  .join("\n")}
Never report errors that are not about these target forms as targetErrors.
Respond with JSON only. No markdown.`;

interface AiAnalysis {
  targetErrors?: {
    code?: string;
    original?: string;
    correction?: string;
    elicitationKo?: string;
    elicitationEn?: string;
    metalinguisticKo?: string;
    metalinguisticEn?: string;
  }[];
  holes?: { korean?: string; english?: string }[];
  structure?: Partial<StructureChecks> & { commentKo?: string };
  rubric?: Partial<RubricScores>;
}

export function analysisPrompt(text: string): string {
  return `Analyze this student letter.

LETTER:
"""
${text}
"""

Return JSON with this exact shape:
{
  "targetErrors": [{"code": "TF-VERB|TF-AGREE|TF-NEG|TF-MEANING|TF-MODAL", "original": "exact substring copied from the letter (2-5 words)", "correction": "corrected version of that substring", "elicitationKo": "Korean question that helps the student find the right form WITHOUT giving the answer", "elicitationEn": "same in simple English", "metalinguisticKo": "Korean explanation of the rule WITHOUT giving the answer", "metalinguisticEn": "same in simple English"}],
  "holes": [{"korean": "Korean words the student wrote inside the English letter", "english": "natural English word/phrase"}],
  "structure": {"intro": true, "body1": true, "body2": true, "conclusion": true, "topic": true, "flow": true, "commentKo": "one short Korean sentence about the structure"},
  "rubric": {"task": 0-5, "structure": 0-5, "grammar": 0-5, "vocab": 0-5}
}
Rubric: task = two pieces of advice each with a reason; structure = intro/body1/body2/conclusion/flow; grammar = accuracy of the target forms only; vocab = use of climate vocabulary and spelling (Korean words lower it).
structure.topic = the letter is about responding to climate change. structure.flow = linking words (First, Second, Also...) and logical order.`;
}

function clampScore(n: unknown): number | null {
  const v = typeof n === "number" ? Math.round(n) : NaN;
  return Number.isFinite(v) ? Math.max(0, Math.min(5, v)) : null;
}

function locate(text: string, needle: string, taken: { start: number; end: number }[]): number {
  let from = 0;
  const lower = text.toLowerCase();
  const n = needle.toLowerCase();
  while (from <= lower.length) {
    const i = lower.indexOf(n, from);
    if (i < 0) return -1;
    if (!taken.some((t) => i < t.end && t.start < i + needle.length)) return i;
    from = i + 1;
  }
  return -1;
}

/** 규칙 결과와 Claude 결과를 합칩니다. (규칙이 찾은 오류는 유지하고, AI가 추가로 찾은 오류·힌트·구조·점수를 더함) */
export function mergeAnalysis(text: string, rules: DraftAnalysis, ai: AiAnalysis): DraftAnalysis {
  const targetErrors: TargetError[] = rules.targetErrors.map((e) => ({ ...e }));
  for (const a of ai.targetErrors ?? []) {
    if (!a.original || !a.correction || a.original.trim().toLowerCase() === a.correction.trim().toLowerCase()) continue;
    const code = (a.code && a.code in TARGET_FORMS ? a.code : "TF-VERB") as TargetCode;
    const hints = {
      elicitationKo: a.elicitationKo,
      elicitationEn: a.elicitationEn,
      metalinguisticKo: a.metalinguisticKo,
      metalinguisticEn: a.metalinguisticEn,
    };
    const lower = text.toLowerCase();
    const at = lower.indexOf(a.original.toLowerCase());
    const overlapping = at >= 0 ? targetErrors.find((t) => at < t.end && t.start < at + a.original!.length) : undefined;
    if (overlapping) {
      overlapping.aiHints = hints;
      continue;
    }
    const pos = locate(text, a.original, [...targetErrors, ...rules.holes]);
    if (pos < 0) continue;
    targetErrors.push({
      code,
      start: pos,
      end: pos + a.original.length,
      original: text.slice(pos, pos + a.original.length),
      correction: a.correction,
      source: "ai",
      aiHints: hints,
    });
  }
  targetErrors.sort((x, y) => x.start - y.start);

  const holes = rules.holes.map((h) => {
    if (h.english) return h;
    const m = (ai.holes ?? []).find((x) => x.korean && (x.korean.includes(h.korean) || h.korean.includes(x.korean)));
    return m?.english ? { ...h, english: m.english } : h;
  });

  const structure = { ...rules.structure, checks: { ...rules.structure.checks } };
  if (ai.structure) {
    let complete = true;
    for (const id of STRUCTURE_IDS) if (typeof ai.structure[id] !== "boolean") complete = false;
    if (complete) {
      for (const id of STRUCTURE_IDS) structure.checks[id] = ai.structure[id] as boolean;
      structure.source = "ai";
    }
    if (ai.structure.commentKo) structure.commentKo = ai.structure.commentKo;
  }

  let rubric = suggestRubric({ text, structure, targetErrors, holes, otherErrors: rules.otherErrors, modalUses: rules.modalUses });
  if (ai.rubric) {
    const r = {
      task: clampScore(ai.rubric.task),
      structure: clampScore(ai.rubric.structure),
      grammar: clampScore(ai.rubric.grammar),
      vocab: clampScore(ai.rubric.vocab),
    };
    if (Object.values(r).every((v) => v !== null)) rubric = r as RubricScores;
  }
  return { ...rules, targetErrors, holes, structure, rubric, source: "ai" };
}

/** 초고/수정글 분석: 데모 모드는 규칙만, AI 모드는 Claude + 규칙 병합 (실패 시 규칙) */
export async function analyzeText(text: string, fetchImpl?: FetchLike): Promise<DraftAnalysis> {
  const rules = analyzeDraftRules(text);
  if (!aiEnabled()) return rules;
  try {
    const raw = await callClaude(SYSTEM, analysisPrompt(text), fetchImpl);
    return mergeAnalysis(text, rules, extractJson<AiAnalysis>(raw));
  } catch (err) {
    console.warn("[Ellis] Claude analysis failed, falling back to rules:", (err as Error).message);
    return rules;
  }
}

/** 규칙상 고쳐졌을 때 Claude에게 한 번 더 확인 (실패하면 undefined → 규칙 판단 사용) */
export async function aiConfirmFix(
  input: { code: string; original: string; correction: string | null; before: string; after: string },
  fetchImpl?: FetchLike,
): Promise<boolean | undefined> {
  if (!aiEnabled()) return undefined;
  try {
    const raw = await callClaude(
      SYSTEM,
      `A student revised one sentence to fix a target-form error (${input.code}: "${input.original}"${
        input.correction ? ` → expected like "${input.correction}"` : ""
      }).
Before: "${input.before}"
After: "${input.after}"
Is the target-form error now fixed, with should/must/have to (or the English word) used correctly and the meaning kept? Ignore other small mistakes.
Return JSON: {"fixed": true|false}`,
      fetchImpl,
    );
    const j = extractJson<{ fixed?: boolean }>(raw);
    return typeof j.fixed === "boolean" ? j.fixed : undefined;
  } catch (err) {
    console.warn("[Ellis] Claude check failed:", (err as Error).message);
    return undefined;
  }
}
