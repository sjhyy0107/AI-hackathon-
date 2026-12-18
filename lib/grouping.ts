import {
  FEEDBACK_TYPES,
  GROUP_ORDER,
  REGROUP,
  STRUCTURE_ITEMS,
  TARGET_FORMS,
  TEAM_SIZE,
  UPTAKE,
  type GroupId,
  type TargetCode,
  type UptakeId,
} from "./ellis-config";
import { rushedToExplicit } from "./feedback";
import { bandFor, rubricTotal } from "./rubric";
import { STRUCTURE_IDS } from "./structure";
import type { FeedbackItem, Student, Team, Unit, Work } from "./types";

/* ========================== 이력 (재그룹용) ========================== */

export interface WorkHistory {
  items: number;
  fixed: number;
  successRate: number;
  independence: number;
  /** 20점 환산 이력 점수 */
  score20: number;
  needHelp: number;
  quizScore?: number;
  quizTotal?: number;
}

/**
 * 수정 성공률 = 고친 오류 / 전체 오류
 * 힌트 독립성 = 1 - (고칠 때까지 본 힌트 수 - 1) / 사다리 길이  (도움 필요 = 0)
 * 이력 점수(20점) = 20 × (0.5 × 성공률 + 0.5 × 독립성)
 */
export function workHistory(work: Work): WorkHistory | null {
  if (!work.phase || work.phase === "structure") return null;
  const items = work.items ?? [];
  const fixed = items.filter((i) => i.status === "fixed");
  const successRate = items.length ? fixed.length / items.length : 1;
  const indep = items.length
    ? items.reduce((sum, i) => {
        if (i.status !== "fixed") return sum;
        const used = Math.max(1, i.hintsUsedAtFix ?? 1);
        return sum + Math.max(0, 1 - (used - 1) / Math.max(1, i.ladder.length));
      }, 0) / items.length
    : 1;
  const score20 = 20 * (REGROUP.successWeight * successRate + REGROUP.independenceWeight * indep);
  return {
    items: items.length,
    fixed: fixed.length,
    successRate,
    independence: indep,
    score20: Math.round(score20 * 10) / 10,
    needHelp: items.filter((i) => i.neededHelp).length,
    quizScore: work.quiz?.score,
    quizTotal: work.quiz?.items.length,
  };
}

export interface RegroupInfo {
  rubricTotal: number | null;
  historyScore: number | null;
  composite: number | null;
  suggestedGroup: GroupId | null;
  previousGroups: { unitTitle: string; group?: GroupId }[];
}

/** 다음 과제 집단 제안: 새 초고 루브릭(70%) + 이전 과제 이력(30%) → 같은 절대 기준 */
export function regroupInfo(units: Unit[], works: Work[], unit: Unit, studentId: string): RegroupInfo {
  const current = works.find((w) => w.unitId === unit.id && w.studentId === studentId);
  const total = current?.rubric ? rubricTotal(current.rubric) : current?.suggested ? rubricTotal(current.suggested.rubric) : null;
  const prevUnits = units.filter((u) => u.order < unit.order).sort((a, b) => b.order - a.order);
  const histories: number[] = [];
  const previousGroups: RegroupInfo["previousGroups"] = [];
  for (const u of prevUnits) {
    const w = works.find((x) => x.unitId === u.id && x.studentId === studentId);
    previousGroups.push({ unitTitle: u.title, group: w?.group });
    const h = w ? workHistory(w) : null;
    if (h && histories.length < REGROUP.window) histories.push(h.score20);
  }
  const historyScore = histories.length ? histories.reduce((a, b) => a + b, 0) / histories.length : null;
  let composite: number | null = null;
  if (total !== null) {
    composite =
      historyScore === null ? total : REGROUP.rubricWeight * total + REGROUP.historyWeight * historyScore;
    composite = Math.round(composite * 10) / 10;
  }
  return {
    rubricTotal: total,
    historyScore: historyScore === null ? null : Math.round(historyScore * 10) / 10,
    composite,
    suggestedGroup: composite === null ? null : bandFor(composite),
    previousGroups,
  };
}

/* ======================= 4차시 이질 모둠 편성 ======================= */

export function presenterFor(memberWorks: { studentId: string; work?: Work; number: number }[]): string {
  const scored = memberWorks.map((m) => ({
    id: m.studentId,
    number: m.number,
    fixed: (m.work?.items ?? []).filter((i) => i.status === "fixed").length,
  }));
  scored.sort((a, b) => b.fixed - a.fixed || a.number - b.number);
  return scored[0]?.id ?? "";
}

/** A·B·C가 섞이도록 수준·점수 순으로 줄 세운 뒤 차례로 한 명씩 모둠에 배치 (각 집단이 모든 모둠에 고르게 퍼짐) */
export function makeTeams(students: Student[], works: Work[], unitId: string, size = TEAM_SIZE): Team[] {
  const rows = students
    .map((s) => ({ s, w: works.find((w) => w.unitId === unitId && w.studentId === s.id) }))
    .filter((r) => r.w?.group);
  rows.sort(
    (a, b) =>
      GROUP_ORDER.indexOf(a.w!.group!) - GROUP_ORDER.indexOf(b.w!.group!) ||
      rubricTotal(b.w!.rubric) - rubricTotal(a.w!.rubric) ||
      a.s.number - b.s.number,
  );
  const n = Math.max(1, Math.ceil(rows.length / size));
  const buckets: typeof rows[] = Array.from({ length: n }, () => []);
  rows.forEach((r, i) => buckets[i % n].push(r));
  return buckets
    .filter((b) => b.length)
    .map((b, i) => {
      b.sort((x, y) => x.s.number - y.s.number);
      return {
        id: `team-${i + 1}`,
        members: b.map((r) => r.s.id),
        presenterId: presenterFor(b.map((r) => ({ studentId: r.s.id, work: r.w, number: r.s.number }))),
      };
    });
}

/* ====================== 피드백 여정 (4차시 공유) ====================== */

export interface JourneyStep {
  itemId: string;
  kind: FeedbackItem["kind"];
  label: string;
  original: string;
  originalSentence: string;
  /** 교사용 여정에만 유형 이름이 들어 있습니다 (학생용 studentJourney에서는 제거) */
  hints: { typeKo?: string; typeEn?: string; message: string }[];
  finalSentence: string;
  status: FeedbackItem["status"];
  uptake?: UptakeId;
  uptakeKo?: string;
  /** ⚡ 힌트 빠르게 넘김 — 교사용 여정에만 (학생용 studentJourney에서는 제거) */
  rushed?: boolean;
}

export interface Journey {
  studentId: string;
  name: string;
  number: number;
  structure: { initiallyMissing: string[]; fixed: string[]; stillMissing: string[] };
  steps: JourneyStep[];
  /** 문법 피드백 단계에 들어갔는지 (아니면 steps가 비어 있어도 ‘오류 없음’이 아님) */
  grammarReached: boolean;
  summary: string;
  quiz?: { score: number; total: number };
  status: string;
}

export function itemLabel(item: Pick<FeedbackItem, "kind" | "code">): string {
  if (item.kind === "hole") return "영어 표현(한국어로 쓴 부분)";
  return TARGET_FORMS[item.code as TargetCode]?.label ?? item.code;
}

export function phaseLabel(work?: Work): string {
  if (!work || !work.draft) return "초고 미제출";
  if (!work.phase) return work.group ? "Ellis 시작 전" : "채점 대기";
  return { structure: "① 구조 피드백", grammar: "② 문법 피드백", quiz: "③ 미니 퀴즈", done: "완료" }[work.phase];
}

export function buildJourney(student: Student, work?: Work): Journey {
  const items = work?.items ?? [];
  const segs = work?.segments ?? [];
  const steps: JourneyStep[] = items.map((i) => ({
    itemId: i.id,
    kind: i.kind,
    label: itemLabel(i),
    original: i.original,
    originalSentence: i.originalSentence,
    hints: i.shown.map((h) => ({ typeKo: FEEDBACK_TYPES[h.type].ko, typeEn: FEEDBACK_TYPES[h.type].label, message: h.message })),
    finalSentence: segs[i.segmentIndex]?.text ?? i.originalSentence,
    status: i.status,
    uptake: i.uptake,
    uptakeKo: i.uptake ? `${UPTAKE[i.uptake].label} (${UPTAKE[i.uptake].ko})` : undefined,
    rushed: rushedToExplicit(i) || undefined,
  }));
  const st = work?.structure;
  const initiallyMissing = st ? STRUCTURE_IDS.filter((id) => !st.initialChecks[id]) : [];
  const structure = {
    initiallyMissing: initiallyMissing.map((id) => STRUCTURE_ITEMS[id].ko),
    fixed: initiallyMissing.filter((id) => st!.checks[id]).map((id) => STRUCTURE_ITEMS[id].ko),
    stillMissing: initiallyMissing.filter((id) => !st!.checks[id]).map((id) => STRUCTURE_ITEMS[id].ko),
  };
  const grammarReached = !!work?.phase && work.phase !== "structure";
  return {
    studentId: student.id,
    name: student.name,
    number: student.number,
    structure,
    steps,
    grammarReached,
    summary: grammarReached
      ? journeySentence(student.name, steps)
      : `${student.name}은(는) 아직 문법 피드백 단계 전이다(현재: ${phaseLabel(work)}).`,
    quiz: work?.quiz?.score !== undefined ? { score: work.quiz.score, total: work.quiz.items.length } : undefined,
    status: phaseLabel(work),
  };
}

/** 학생 화면용 여정 — 피드백 유형 이름·uptake 용어 없이 실제 힌트 내용으로만 보여 줍니다 */
export function studentJourney(student: Student, work?: Work): Journey {
  const j = buildJourney(student, work);
  const steps: JourneyStep[] = j.steps.map((s) => ({
    ...s,
    hints: s.hints.map((h) => ({ message: h.message })),
    uptake: undefined,
    uptakeKo: s.uptake ? UPTAKE[s.uptake].student : undefined,
    rushed: undefined,
  }));
  return { ...j, steps, summary: j.grammarReached ? journeySentence(student.name, steps, { withTypes: false }) : j.summary };
}

/** 힌트 문장을 발표 문장 안에 인용할 수 있게 한 줄로 줄입니다 */
function hintQuote(message: string, max = 60): string {
  const line = (message.split("\n").find((l) => l.trim()) ?? "")
    .trim()
    .replace(/"([^"]*)"/g, "‘$1’")
    .replace(/“/g, "‘")
    .replace(/”/g, "’");
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

/**
 * 발표용 문장: "○○는 ~한 문법적 오류를 범했는데, AI Ellis 선생님한테 ~한 피드백을 받아서 ~하게 고쳤다."
 * withTypes=false(학생 화면)이면 유형 이름 대신 실제 힌트 내용을 인용합니다.
 */
export function journeySentence(subject: string, steps: JourneyStep[], { withTypes = true }: { withTypes?: boolean } = {}): string {
  const fixed = steps.filter((s) => s.status === "fixed");
  const best = fixed.find((s) => s.kind === "target") ?? fixed[0] ?? steps[0];
  if (!best) return `${subject}은(는) target form(should / must / have to)을 정확하게 사용해서 고칠 오류가 없었다.`;
  const head = `${subject}은(는) ‘${best.original}’처럼 ${best.label} 오류를 범했는데,`;
  if (!best.hints.length && best.status === "fixed") {
    return `${head} AI Ellis 선생님의 힌트를 보기 전에 스스로 “${best.finalSentence}”(으)로 고쳤다.`;
  }
  if (!withTypes) {
    const n = best.hints.length;
    if (best.status !== "fixed") {
      return n
        ? `${head} AI Ellis 선생님한테 힌트 ${n}개를 받았고 선생님과 함께 고치는 중이다.`
        : `${head} AI Ellis 선생님과 함께 고치는 중이다.`;
    }
    const q = hintQuote(best.hints[n - 1].message);
    const got = n === 1 ? `“${q}”라는 힌트를 받아서` : `힌트 ${n}개를 받았고, 마지막 힌트 “${q}”를 보고`;
    return `${head} AI Ellis 선생님한테 ${got} “${best.finalSentence}”(으)로 고쳤다.`;
  }
  // "메타언어적 피드백 피드백"처럼 겹치지 않도록 마지막 '피드백'은 한 번만 씁니다.
  const types = best.hints.map((h) => h.typeKo).join(" → ").replace(/\s*피드백$/, "");
  if (best.status !== "fixed") return `${head} AI Ellis 선생님한테 ${types || "힌트"} 피드백을 받았고 선생님과 함께 고치는 중이다.`;
  return `${head} AI Ellis 선생님한테 ${types} 피드백을 받아서 “${best.finalSentence}”(으)로 고쳤다.`;
}
