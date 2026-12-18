import type {
  FeedbackTypeId,
  GroupId,
  OtherErrorCode,
  RubricKey,
  StructureItemId,
  TargetCode,
  UptakeId,
} from "./ellis-config";

export type RubricScores = Record<RubricKey, number>;
export type StructureChecks = Record<StructureItemId, boolean>;

export interface Student {
  id: string;
  classId: string;
  number: number;
  name: string;
}

export interface Team {
  id: string;
  members: string[];
  presenterId: string;
}

export interface Unit {
  id: string;
  order: number;
  title: string;
  promptKo: string;
  promptEn: string;
  createdAt: string;
  /** 3차시: 학생에게 Ellis 피드백을 연다 */
  ellisOpen: boolean;
  teams?: Team[];
}

/** 원문 속 target form 오류 (규칙 또는 AI가 찾음) */
export interface TargetError {
  code: TargetCode;
  start: number;
  end: number;
  original: string;
  correction: string;
  source: "rule" | "ai";
  /** AI가 만든 맞춤 힌트(정답 미포함) */
  aiHints?: { elicitationKo?: string; elicitationEn?: string; metalinguisticKo?: string; metalinguisticEn?: string };
}

/** 한국어로 쓴 어휘 공백(hole) → Translation 대상 */
export interface Hole {
  start: number;
  end: number;
  korean: string;
  english: string | null;
}

export interface OtherError {
  code: OtherErrorCode;
  start: number;
  end: number;
  original: string;
  correction: string;
}

export interface StructureResult {
  checks: StructureChecks;
  adviceCount: number;
  reasonedCount: number;
  climateKeywords: string[];
  connectors: string[];
  source: "rule" | "ai";
  commentKo?: string;
}

export type AiProvider = "claude" | "gemini";

export interface DraftAnalysis {
  targetErrors: TargetError[];
  holes: Hole[];
  otherErrors: OtherError[];
  structure: StructureResult;
  rubric: RubricScores;
  source: "rule" | "ai";
  /** source가 "ai"일 때 분석한 AI 제공자 */
  aiProvider?: AiProvider;
  modalUses: number;
  wordCount: number;
}

export interface Segment {
  text: string;
  sep: string;
}

export interface ShownHint {
  type: FeedbackTypeId;
  message: string;
  /** 학생 문장에서 강조 표시할 부분 (Repetition 등) */
  focus?: string;
  at: string;
}

export interface Attempt {
  text: string;
  uptake: UptakeId;
  afterType: FeedbackTypeId;
  at: string;
  /** 직전 문장과 비교해 바뀐 글자 수 (sentenceKey 기준) — ⚡ 힌트 빠르게 넘김 판단용 */
  change?: number;
}

export interface FeedbackItem {
  id: string;
  kind: "target" | "hole";
  code: TargetCode | "HOLE";
  original: string;
  correction: string | null;
  segmentIndex: number;
  /** 처음 오류가 있던 문장 */
  originalSentence: string;
  ladder: FeedbackTypeId[];
  shown: ShownHint[];
  attempts: Attempt[];
  status: "pending" | "active" | "fixed" | "needs_help";
  uptake?: UptakeId;
  neededHelp: boolean;
  hintsUsedAtFix?: number;
  aiHints?: TargetError["aiHints"];
}

export interface StructureState {
  stage: 0 | 1 | 2 | 3;
  checks: StructureChecks;
  initialChecks: StructureChecks;
  attempts: number;
  done: boolean;
  details?: { adviceCount: number; reasonedCount: number };
}

export interface QuizItem {
  id: string;
  prompt: string;
  options: string[];
  answer: number;
  explainKo: string;
  source: "mine" | "bank";
  code?: TargetCode | "HOLE" | "STRUCTURE";
}

export interface QuizState {
  items: QuizItem[];
  answers?: number[];
  score?: number;
  submittedAt?: string;
}

export type WorkPhase = "structure" | "grammar" | "quiz" | "done";

export interface Work {
  id: string;
  unitId: string;
  studentId: string;
  draft: string;
  draftSubmittedAt?: string;
  suggested?: DraftAnalysis;
  rubric?: RubricScores;
  group?: GroupId;
  groupSource?: "auto" | "manual";
  phase?: WorkPhase;
  text?: string;
  /** 현재 글(text)에 대한 최근 분석 결과 (같은 글을 다시 분석하지 않도록 저장) */
  latest?: { text: string; analysis: DraftAnalysis };
  segments?: Segment[];
  prefix?: string;
  structure?: StructureState;
  items?: FeedbackItem[];
  quiz?: QuizState;
  homework?: boolean;
  startedAt?: string;
  completedAt?: string;
  lastActivityAt?: string;
}

export interface DB {
  version: number;
  students: Student[];
  units: Unit[];
  works: Work[];
}
