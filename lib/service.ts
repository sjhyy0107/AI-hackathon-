import {
  FEEDBACK_TYPES,
  GROUP_BANDS,
  GROUP_ORDER,
  GROUPS,
  HINT_RUSH,
  LETTER_STRUCTURE,
  REGROUP,
  RUBRIC,
  RUBRIC_KEYS,
  RUBRIC_MAX,
  STRUCTURE_ITEMS,
  UNIT_TEMPLATES,
  UPTAKE,
  type FeedbackTypeId,
  type GroupId,
  type Lang,
  type UptakeId,
} from "./ellis-config";
import { aiConfirmFix, aiEnabled, aiModel, aiProvider, aiProviderLabel, analyzeText } from "./ai";
import { teacherPasscodeRequired, usingDemoSecret } from "./auth";
import {
  activateNext,
  applyAttempt,
  buildItems,
  canLeaveStructure,
  classifyAttempt,
  grammarComplete,
  joinSegments,
  pick,
  resubmitBlock,
  reviseStructure,
  rushedToExplicit,
  startStructure,
  structureView,
} from "./feedback";
import { buildJourney, itemLabel, makeTeams, phaseLabel, regroupInfo, studentJourney, workHistory } from "./grouping";
import { buildQuiz, gradeQuiz, publicQuiz } from "./quiz";
import { analyzeDraftRules, bandFor, rubricTotal } from "./rubric";
import { DEMO_DRAFT, SAMPLE_CLASS, unit2SampleDraft } from "./samples";
import { defaultProfile, SAMPLE_PROFILES, simulateWork } from "./simulate";
import { getStore, type StoreKind } from "./store";
import { STRUCTURE_IDS } from "./structure";
import type { AiProvider, DB, DraftAnalysis, FeedbackItem, RubricScores, Student, Unit, Work } from "./types";

export class ServiceError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const fail = (status: number, message: string): never => {
  throw new ServiceError(status, message);
};
const nowIso = () => new Date().toISOString();
const MAX_TEXT = 4000;
const DEMO_STUDENT_NAME = "체험학생";

/* ============================== 공통 ============================== */

function getStudent(db: DB, id: string): Student {
  return db.students.find((s) => s.id === id) ?? fail(404, "학생을 찾을 수 없어요.");
}
function getUnit(db: DB, id: string): Unit {
  return db.units.find((u) => u.id === id) ?? fail(404, "과제를 찾을 수 없어요.");
}
function findWork(db: DB, unitId: string, studentId: string): Work | undefined {
  return db.works.find((w) => w.unitId === unitId && w.studentId === studentId);
}
function ensureWork(db: DB, unitId: string, studentId: string): Work {
  let w = findWork(db, unitId, studentId);
  if (!w) {
    w = { id: `w-${unitId}-${studentId}`, unitId, studentId, draft: "" };
    db.works.push(w);
  }
  return w;
}
function workOf(db: DB, unitId: string, studentId: string): Work {
  return findWork(db, unitId, studentId) ?? fail(404, "아직 이 과제의 글이 없어요.");
}
const langOf = (w: Work): Lang => GROUPS[w.group ?? "B"].language;
const sortedStudents = (db: DB) =>
  [...db.students].sort((a, b) => a.classId.localeCompare(b.classId) || a.number - b.number);
const sortedUnits = (db: DB) => [...db.units].sort((a, b) => a.order - b.order);

function cleanText(text: unknown): string {
  const t = String(text ?? "").replace(/\r\n/g, "\n").trim();
  if (!t) fail(400, "글을 입력해 주세요.");
  if (t.length > MAX_TEXT) fail(400, `글이 너무 길어요. (${MAX_TEXT}자 이하)`);
  return t;
}

async function ensureAnalysis(text: string, cached?: { text: string; analysis: DraftAnalysis }): Promise<DraftAnalysis> {
  if (cached && cached.text === text) return cached.analysis;
  return analyzeText(text);
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}

/* ============================ 상태 정보 ============================ */

export interface AppInfo {
  ai: boolean;
  provider: AiProvider | null;
  providerLabel: string | null;
  model: string | null;
  storage: StoreKind;
  passcodeRequired: boolean;
  warnings: string[];
}

export function appInfo(): AppInfo {
  const store = getStore();
  const provider = aiProvider();
  const warnings: string[] = [];
  if (!provider) warnings.push("ANTHROPIC_API_KEY 또는 GEMINI_API_KEY가 없어 데모 모드(규칙 기반 피드백)로 동작합니다.");
  if (provider === "claude" && process.env.GEMINI_API_KEY?.trim())
    warnings.push("ANTHROPIC_API_KEY와 GEMINI_API_KEY가 모두 있어 Claude를 사용합니다. Gemini를 쓰려면 ANTHROPIC_API_KEY를 비워 주세요.");
  if (provider === "gemini")
    warnings.push(
      "Gemini 무료 등급은 입력 내용이 Google 서비스 개선에 쓰일 수 있어요. 학생 실명·개인정보를 글에 넣지 않도록 안내해 주세요. 무료 한도 초과(429)나 오류가 나면 자동으로 규칙 기반 피드백으로 바뀝니다.",
    );
  if (store.kind === "tmp")
    warnings.push("DATABASE_URL이 없어 서버 임시 저장소(/tmp)를 사용합니다. 배포 환경에서는 데이터가 사라질 수 있어요.");
  if (!teacherPasscodeRequired()) warnings.push("TEACHER_PASSCODE가 없어 누구나 교사 화면에 들어올 수 있는 데모 모드입니다.");
  else if (usingDemoSecret()) warnings.push("SESSION_SECRET 환경변수를 설정해 주세요.");
  return {
    ai: provider !== null,
    provider,
    providerLabel: aiProviderLabel(provider),
    model: provider ? aiModel(provider) : null,
    storage: store.kind,
    passcodeRequired: teacherPasscodeRequired(),
    warnings,
  };
}

/* ============================ 학생 로그인 ============================ */

const normClass = (s: string) =>
  s
    .replace(/\s+/g, "")
    .replace(/학년/, "-")
    .replace(/반$/, "")
    .replace(/[–—_.]/g, "-");
const normName = (s: string) => s.replace(/\s+/g, "").toLowerCase();

export async function loginStudent(input: {
  classId?: unknown;
  number?: unknown;
  name?: unknown;
  studentId?: unknown;
}): Promise<Student> {
  const db = await getStore().read();
  if (input.studentId) {
    if (teacherPasscodeRequired()) fail(403, "빠른 로그인은 데모 모드에서만 쓸 수 있어요.");
    return getStudent(db, String(input.studentId));
  }
  const cls = normClass(String(input.classId ?? ""));
  const num = Number(input.number);
  const name = normName(String(input.name ?? ""));
  const s = db.students.find((x) => normClass(x.classId) === cls && x.number === num && normName(x.name) === name);
  return s ?? fail(401, "명단에 없어요. 선생님께 확인하세요.");
}

export async function quickLoginList() {
  if (teacherPasscodeRequired()) return [];
  const db = await getStore().read();
  return sortedStudents(db).map(({ id, classId, number, name }) => ({ id, classId, number, name }));
}

export async function studentBrief(studentId: string | null) {
  if (!studentId) return null;
  const s = (await getStore().read()).students.find((x) => x.id === studentId);
  return s ? { id: s.id, classId: s.classId, number: s.number, name: s.name } : null;
}

/* ============================ 학생 화면 ============================ */

function studentStatus(unit: Unit, w?: Work): string {
  if (!w || !w.draft) return "초고 쓰기";
  if (w.phase === "done") return w.homework ? "숙제 완료 🎉" : "완료 🎉";
  if (w.phase) return w.homework ? "숙제: Ellis와 이어서 고쳐 쓰기" : "Ellis와 고쳐 쓰는 중";
  if (!w.group) return "초고 제출 완료";
  return unit.ellisOpen ? "Ellis 선생님과 시작하기" : "초고 제출 완료 · 다음 시간에 Ellis와 만나요";
}

export async function studentHome(studentId: string) {
  const db = await getStore().read();
  const student = getStudent(db, studentId);
  return {
    student: { name: student.name, number: student.number, classId: student.classId },
    units: sortedUnits(db).map((u) => {
      const w = findWork(db, u.id, studentId);
      return {
        id: u.id,
        order: u.order,
        title: u.title,
        status: studentStatus(u, w),
        homework: Boolean(w?.homework && w.phase !== "done"),
        done: w?.phase === "done",
      };
    }),
  };
}

function grammarView(w: Work) {
  const items = w.items ?? [];
  return {
    prefix: w.prefix ?? "",
    sentences: (w.segments ?? []).map((s) => ({ text: s.text, sep: s.sep })),
    items: items.map((it) => ({
      id: it.id,
      kind: it.kind,
      status: it.status,
      sentenceIndex: it.segmentIndex,
      label: it.status === "fixed" ? itemLabel(it) : null,
      original: it.status === "fixed" || it.status === "needs_help" ? it.original : null,
      // 학생에게는 유형 이름을 보내지 않습니다 ("힌트 1", "힌트 2"만 표시). 유형은 교사 화면에서만.
      hints: it.shown.map((h, k) => ({
        n: k + 1,
        message: h.message,
        focus: h.focus ?? null,
        explicit: h.type === "recast" || h.type === "translation",
      })),
      attempts: it.attempts.length,
      // 이미 확인받은 문장(처음 문장 포함) — 같은 문장 재제출을 화면에서 미리 막는 데 사용
      tried: it.status === "active" || it.status === "needs_help" ? [it.originalSentence, ...it.attempts.map((a) => a.text)] : [],
      mustRewrite: it.status === "active" && it.shown[it.shown.length - 1]?.type === "recast",
    })),
    activeId: items.find((i) => i.status === "active")?.id ?? null,
    complete: grammarComplete(items),
    fixed: items.filter((i) => i.status === "fixed").length,
    total: items.length,
  };
}

function quizView(w: Work) {
  const q = w.quiz;
  if (!q) return null;
  const graded = q.answers ? gradeQuiz(q.items, q.answers) : null;
  return {
    items: publicQuiz(q.items),
    submitted: Boolean(q.answers),
    score: q.score ?? null,
    total: q.items.length,
    results: graded?.results ?? null,
  };
}

/** 학생에게 보내는 화면 데이터 — 집단/수준 정보는 절대 포함하지 않습니다 */
export function buildStudentView(student: Student, unit: Unit, w?: Work) {
  const isDemoStudent = student.name === DEMO_STUDENT_NAME && !teacherPasscodeRequired();
  const base = {
    unit: { id: unit.id, title: unit.title, promptKo: unit.promptKo, promptEn: unit.promptEn },
    student: { name: student.name, number: student.number, classId: student.classId },
    guide: LETTER_STRUCTURE,
    homework: Boolean(w?.homework),
  };
  if (!w || !w.draft || (!w.group && !w.phase)) {
    return {
      ...base,
      stage: "write" as const,
      draft: w?.draft ?? "",
      submitted: Boolean(w?.draftSubmittedAt),
      demoDraft: isDemoStudent ? DEMO_DRAFT : null,
    };
  }
  if (!w.phase) {
    return { ...base, stage: "waiting" as const, draft: w.draft, ellisOpen: unit.ellisOpen };
  }
  const lang = langOf(w);
  const st = w.structure!;
  return {
    ...base,
    stage: w.phase,
    draft: w.draft,
    text: w.text ?? w.draft,
    structure: {
      ...structureView(st, lang),
      attempts: st.attempts,
      comment: w.latest?.analysis.structure.commentKo ?? null,
    },
    grammar: w.phase === "structure" ? null : grammarView(w),
    quiz: w.phase === "quiz" || w.phase === "done" ? quizView(w) : null,
    journey: w.phase === "done" ? studentJourney(student, w) : null,
  };
}

export type StudentView = ReturnType<typeof buildStudentView>;

function shouldStart(unit: Unit, w?: Work): w is Work {
  return Boolean(w && unit.ellisOpen && w.group && w.draft && !w.phase);
}

function startEllis(w: Work, analysis: DraftAnalysis, t: string) {
  w.text = w.draft;
  w.latest = { text: w.draft, analysis };
  w.structure = startStructure(analysis.structure);
  w.phase = "structure";
  w.startedAt = t;
  w.lastActivityAt = t;
}

function enterGrammar(w: Work, analysis: DraftAnalysis, t: string) {
  const { prefix, segments, items } = buildItems(w.text!, analysis.targetErrors, analysis.holes, w.group!);
  w.prefix = prefix;
  w.segments = segments;
  w.items = items;
  w.phase = "grammar";
  activateNext(items, segments, langOf(w), t);
}

export async function studentUnit(studentId: string, unitId: string) {
  const store = getStore();
  const db = await store.read();
  const unit = getUnit(db, unitId);
  const student = getStudent(db, studentId);
  const work = findWork(db, unitId, studentId);
  if (shouldStart(unit, work)) {
    const analysis = work.suggested ?? (await analyzeText(work.draft));
    return store.transact((db2) => {
      const u = getUnit(db2, unitId);
      const w = findWork(db2, unitId, studentId);
      if (shouldStart(u, w)) startEllis(w, analysis, nowIso());
      return buildStudentView(getStudent(db2, studentId), u, w);
    });
  }
  return buildStudentView(student, unit, work);
}

/* ============================ 학생 동작 ============================ */

type ActionResult = { view: StudentView; message?: string; ok?: boolean };

export async function studentAction(studentId: string, unitId: string, body: Record<string, unknown>): Promise<ActionResult> {
  switch (body.action) {
    case "submitDraft":
      return submitDraft(studentId, unitId, body.text);
    case "structureRevise":
      return structureRevise(studentId, unitId, body.text);
    case "structureNext":
      return structureNext(studentId, unitId);
    case "grammarAttempt":
      return grammarAttempt(studentId, unitId, String(body.itemId ?? ""), body.sentence);
    case "grammarFinish":
      return grammarFinish(studentId, unitId);
    case "quizSubmit":
      return quizSubmit(studentId, unitId, Array.isArray(body.answers) ? body.answers.map((a) => Number(a)) : []);
    default:
      return fail(400, "알 수 없는 요청이에요.");
  }
}

async function submitDraft(studentId: string, unitId: string, raw: unknown): Promise<ActionResult> {
  const text = cleanText(raw);
  return getStore().transact((db) => {
    const unit = getUnit(db, unitId);
    const student = getStudent(db, studentId);
    const w = ensureWork(db, unitId, studentId);
    if (w.rubric || w.phase) fail(409, "선생님이 이미 확인한 초고는 고칠 수 없어요.");
    w.draft = text;
    w.draftSubmittedAt = nowIso();
    w.suggested = undefined;
    return { view: buildStudentView(student, unit, w), message: "초고를 제출했어요! 선생님이 확인할 거예요." };
  });
}

async function structureRevise(studentId: string, unitId: string, raw: unknown): Promise<ActionResult> {
  const text = cleanText(raw);
  const store = getStore();
  const before = workOf(await store.read(), unitId, studentId);
  if (before.phase !== "structure") fail(409, "지금은 구조 피드백 단계가 아니에요.");
  const analysis = await ensureAnalysis(text, before.latest);
  return store.transact((db) => {
    const unit = getUnit(db, unitId);
    const student = getStudent(db, studentId);
    const w = workOf(db, unitId, studentId);
    if (w.phase !== "structure" || !w.structure) fail(409, "지금은 구조 피드백 단계가 아니에요.");
    if (w.structure!.done) fail(409, "이미 구조 확인을 마쳤어요. 다음 단계로 넘어가세요.");
    const t = nowIso();
    w.structure = reviseStructure(w.structure!, analysis.structure);
    w.text = text;
    w.latest = { text, analysis };
    w.lastActivityAt = t;
    const lang = langOf(w);
    const message = w.structure.done
      ? pick(lang, "구조가 잘 갖춰졌어요! 👏 이제 문법을 살펴봐요.", "Great! Your letter has a clear structure. 👏")
      : w.structure.stage >= 3
        ? pick(lang, "아래 위치와 문장 틀을 참고해 보세요. 다 고치지 못해도 다음 단계로 갈 수 있어요.", "Use the sentence frames below. You can move on when you are ready.")
        : pick(lang, "조금 더 다듬어 볼까요? 새 힌트를 확인해 보세요.", "Almost there! Check the new hint.");
    return { view: buildStudentView(student, unit, w), message, ok: w.structure.done };
  });
}

async function structureNext(studentId: string, unitId: string): Promise<ActionResult> {
  const store = getStore();
  const before = workOf(await store.read(), unitId, studentId);
  if (before.phase !== "structure" || !before.structure) fail(409, "지금은 구조 피드백 단계가 아니에요.");
  if (!canLeaveStructure(before.structure!)) fail(409, "구조 힌트를 확인하고 한 번 더 고쳐 써 보세요.");
  const text = before.text ?? before.draft;
  const analysis = await ensureAnalysis(text, before.latest);
  return store.transact((db) => {
    const unit = getUnit(db, unitId);
    const student = getStudent(db, studentId);
    const w = workOf(db, unitId, studentId);
    if (w.phase !== "structure") return { view: buildStudentView(student, unit, w) };
    const t = nowIso();
    w.latest = { text: w.text ?? w.draft, analysis };
    enterGrammar(w, analysis, t);
    w.lastActivityAt = t;
    return { view: buildStudentView(student, unit, w) };
  });
}

const RESUBMIT_MESSAGES = {
  unchanged: "문장을 바꾼 뒤 확인받을 수 있어요. 힌트를 보고 고쳐 써 보세요.",
  repeated: "이미 확인받았던 문장이에요. 힌트를 보고 다르게 고쳐 써 보세요.",
} as const;

/** 문장을 그대로(또는 이미 확인받은 문장으로) 다시 내면 시도로 기록하지 않고 힌트도 넘기지 않습니다 (409) */
function checkResubmit(item: FeedbackItem, currentSentence: string, sentence: string) {
  const block = resubmitBlock(item, currentSentence, sentence);
  if (block) fail(409, RESUBMIT_MESSAGES[block]);
}

async function grammarAttempt(studentId: string, unitId: string, itemId: string, raw: unknown): Promise<ActionResult> {
  const sentence = cleanText(raw).replace(/\s*\n\s*/g, " ");
  if (sentence.length > 400) fail(400, "한 문장만 고쳐 써 주세요.");
  const store = getStore();
  const before = workOf(await store.read(), unitId, studentId);
  if (before.phase !== "grammar") fail(409, "지금은 문법 피드백 단계가 아니에요.");
  const item = before.items?.find((i) => i.id === itemId) ?? fail(404, "고칠 문장을 찾을 수 없어요.");
  if (item.status !== "active" && item.status !== "needs_help") fail(409, "이 문장은 지금 고칠 차례가 아니에요.");
  checkResubmit(item, before.segments![item.segmentIndex].text, sentence);

  // 규칙상 고쳐졌다고 판단될 때만 AI에게 한 번 더 확인 (AI 모드)
  // AI는 '고쳐짐'을 '아직'으로 바꿀 수만 있고, 규칙이 실패로 본 문장을 통과시킬 수는 없습니다 (프롬프트 인젝션 방어)
  let aiFixed: boolean | undefined;
  if (aiEnabled()) {
    const prev = before.segments![item.segmentIndex].text;
    const others = before.items!
      .filter((o) => o.id !== item.id && o.segmentIndex === item.segmentIndex && o.status !== "fixed")
      .map((o) => o.original);
    if (classifyAttempt(item, prev, sentence, others).fixed) {
      aiFixed = await aiConfirmFix({
        code: item.code,
        original: item.original,
        correction: item.correction,
        before: prev,
        after: sentence,
      });
    }
  }
  return store.transact((db) => {
    const unit = getUnit(db, unitId);
    const student = getStudent(db, studentId);
    const w = workOf(db, unitId, studentId);
    if (w.phase !== "grammar") fail(409, "지금은 문법 피드백 단계가 아니에요.");
    const it = w.items!.find((i) => i.id === itemId) ?? fail(404, "고칠 문장을 찾을 수 없어요.");
    checkResubmit(it, w.segments![it.segmentIndex].text, sentence);
    const t = nowIso();
    const outcome = applyAttempt({ segments: w.segments!, items: w.items! }, itemId, sentence, langOf(w), t, aiFixed);
    w.text = joinSegments(w.prefix ?? "", w.segments!);
    w.lastActivityAt = t;
    return { view: buildStudentView(student, unit, w), message: outcome.message, ok: outcome.verdict.fixed };
  });
}

async function grammarFinish(studentId: string, unitId: string): Promise<ActionResult> {
  return getStore().transact((db) => {
    const unit = getUnit(db, unitId);
    const student = getStudent(db, studentId);
    const w = workOf(db, unitId, studentId);
    if (w.phase !== "grammar") fail(409, "지금은 문법 피드백 단계가 아니에요.");
    if (!grammarComplete(w.items ?? [])) fail(409, "아직 고칠 문장이 남아 있어요.");
    w.quiz = { items: buildQuiz(w.id, w.items ?? [], w.structure) };
    w.phase = "quiz";
    w.lastActivityAt = nowIso();
    return { view: buildStudentView(student, unit, w) };
  });
}

async function quizSubmit(studentId: string, unitId: string, answers: number[]): Promise<ActionResult> {
  return getStore().transact((db) => {
    const unit = getUnit(db, unitId);
    const student = getStudent(db, studentId);
    const w = workOf(db, unitId, studentId);
    if (w.phase !== "quiz" || !w.quiz) fail(409, "지금은 퀴즈 단계가 아니에요.");
    if (answers.length !== w.quiz!.items.length || answers.some((a) => !Number.isInteger(a) || a < 0))
      fail(400, "모든 문제에 답해 주세요.");
    const g = gradeQuiz(w.quiz!.items, answers);
    const t = nowIso();
    w.quiz = { ...w.quiz!, answers, score: g.score, submittedAt: t };
    w.phase = "done";
    w.completedAt = t;
    w.lastActivityAt = t;
    return { view: buildStudentView(student, unit, w), message: `${g.total}문제 중 ${g.score}문제를 맞혔어요!` };
  });
}

/* ============================ 교사: 개요 ============================ */

function unitCounts(db: DB, unit: Unit) {
  const works = db.works.filter((w) => w.unitId === unit.id);
  return {
    students: db.students.length,
    drafts: works.filter((w) => w.draft).length,
    scored: works.filter((w) => w.rubric).length,
    grouped: works.filter((w) => w.group).length,
    started: works.filter((w) => w.phase).length,
    done: works.filter((w) => w.phase === "done").length,
    needHelp: works.filter((w) => (w.items ?? []).some((i) => i.status === "needs_help")).length,
    homework: works.filter((w) => w.homework && w.phase !== "done").length,
  };
}

export async function teacherOverview() {
  const db = await getStore().read();
  return {
    info: appInfo(),
    students: sortedStudents(db),
    units: sortedUnits(db).map((u) => ({ id: u.id, order: u.order, title: u.title, ellisOpen: u.ellisOpen, counts: unitCounts(db, u) })),
    templates: UNIT_TEMPLATES.map((t, i) => ({ index: i, title: t.title })),
  };
}

function parseRoster(lines: string): { number: number; name: string }[] {
  return lines
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => /^(\d{1,3})\s*[,.\t ]\s*(.+)$/.exec(l))
    .filter((m): m is RegExpExecArray => Boolean(m))
    .map((m) => ({ number: Number(m[1]), name: m[2].trim() }));
}

export async function teacherAction(body: Record<string, unknown>) {
  const store = getStore();
  switch (body.action) {
    case "addStudents": {
      const classId = String(body.classId ?? "").trim() || SAMPLE_CLASS;
      const rows = parseRoster(String(body.lines ?? ""));
      if (!rows.length) fail(400, "‘번호 이름’ 형식으로 한 줄에 한 명씩 입력해 주세요.");
      const added = await store.transact((db) => {
        let n = 0;
        for (const r of rows) {
          const existing = db.students.find((s) => s.classId === classId && s.number === r.number);
          if (existing) existing.name = r.name;
          else {
            db.students.push({ id: `s-${classId}-${r.number}-${Date.now().toString(36)}${n}`, classId, number: r.number, name: r.name });
            n++;
          }
        }
        return n;
      });
      return { message: `${added}명을 추가했어요.` };
    }
    case "removeStudent": {
      const id = String(body.studentId ?? "");
      await store.transact((db) => {
        db.students = db.students.filter((s) => s.id !== id);
        db.works = db.works.filter((w) => w.studentId !== id);
        for (const u of db.units) {
          if (!u.teams) continue;
          u.teams = u.teams
            .map((t) => ({ ...t, members: t.members.filter((m) => m !== id), presenterId: t.presenterId === id ? "" : t.presenterId }))
            .filter((t) => t.members.length);
          for (const t of u.teams) if (!t.presenterId) t.presenterId = t.members[0];
        }
      });
      return { message: "삭제했어요." };
    }
    case "createUnit": {
      const idx = Number(body.template ?? 0);
      const tpl = UNIT_TEMPLATES[idx] ?? UNIT_TEMPLATES[0];
      const title = String(body.title ?? "").trim() || tpl.title;
      const fillSamples = Boolean(body.fillSamples);
      const unitId = await store.transact((db) => {
        const order = Math.max(0, ...db.units.map((u) => u.order)) + 1;
        const id = `unit-${order}-${Date.now().toString(36)}`;
        const t = nowIso();
        db.units.push({
          id,
          order,
          title,
          promptKo: String(body.promptKo ?? "").trim() || tpl.promptKo,
          promptEn: String(body.promptEn ?? "").trim() || tpl.promptEn,
          createdAt: t,
          ellisOpen: false,
        });
        if (fillSamples) {
          for (const s of db.students) {
            const d = s.classId === SAMPLE_CLASS ? unit2SampleDraft(s.number) : undefined;
            if (d) db.works.push({ id: `w-${id}-${s.id}`, unitId: id, studentId: s.id, draft: d, draftSubmittedAt: t });
          }
        }
        return id;
      });
      return { unitId, message: "새 과제를 만들었어요." };
    }
    case "reset":
      await store.reset();
      return { message: "시연용 처음 상태로 되돌렸어요." };
    default:
      return fail(400, "알 수 없는 요청이에요.");
  }
}

/* ======================== 교사: 과제별 화면 ======================== */

function zeroCounts<K extends string>(keys: readonly K[]): Record<K, number> {
  return Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;
}
const FEEDBACK_IDS = Object.keys(FEEDBACK_TYPES) as FeedbackTypeId[];
const UPTAKE_IDS = Object.keys(UPTAKE) as UptakeId[];

function scoringRow(db: DB, unit: Unit, s: Student) {
  const w = findWork(db, unit.id, s.id);
  const sug = w?.suggested;
  const regroup = regroupInfo(db.units, db.works, unit, s.id);
  return {
    studentId: s.id,
    number: s.number,
    name: s.name,
    classId: s.classId,
    draft: w?.draft ?? "",
    submittedAt: w?.draftSubmittedAt ?? null,
    suggested: sug
      ? {
          rubric: sug.rubric,
          total: rubricTotal(sug.rubric),
          band: bandFor(rubricTotal(sug.rubric)),
          source: sug.source,
          aiLabel: sug.source === "ai" ? (aiProviderLabel(sug.aiProvider ?? null) ?? "AI") : null,
          structure: sug.structure.checks,
          comment: sug.structure.commentKo ?? null,
          targetErrors: sug.targetErrors.map((e) => ({ code: e.code, label: itemLabel({ kind: "target", code: e.code }), original: e.original, correction: e.correction })),
          holes: sug.holes.map((h) => ({ korean: h.korean, english: h.english })),
          otherErrors: sug.otherErrors.map((e) => ({ code: e.code, original: e.original, correction: e.correction })),
          wordCount: sug.wordCount,
        }
      : null,
    rubric: w?.rubric ?? null,
    total: w?.rubric ? rubricTotal(w.rubric) : null,
    group: w?.group ?? null,
    groupSource: w?.groupSource ?? null,
    regroup,
    started: Boolean(w?.phase),
  };
}

function dashboardRow(db: DB, s: Student, w?: Work) {
  const items = w?.items ?? [];
  const active = items.find((i) => i.status === "active");
  const hintCounts = zeroCounts(FEEDBACK_IDS);
  const uptakeCounts = zeroCounts(UPTAKE_IDS);
  for (const it of items) {
    for (const h of it.shown) hintCounts[h.type]++;
    for (const a of it.attempts) uptakeCounts[a.uptake]++;
  }
  const lastHint = active?.shown[active.shown.length - 1];
  return {
    studentId: s.id,
    number: s.number,
    name: s.name,
    group: w?.group ?? null,
    phase: w?.phase ?? null,
    phaseLabel: phaseLabel(w),
    structure: w?.structure
      ? { stage: w.structure.stage, done: w.structure.done, attempts: w.structure.attempts, failing: Object.entries(w.structure.checks).filter(([, ok]) => !ok).length }
      : null,
    current: active
      ? {
          label: itemLabel(active),
          hintNo: active.shown.length,
          ladderLen: active.ladder.length,
          typeKo: lastHint ? FEEDBACK_TYPES[lastHint.type].ko : null,
          typeEn: lastHint ? FEEDBACK_TYPES[lastHint.type].label : null,
          sentence: w?.segments?.[active.segmentIndex]?.text ?? active.originalSentence,
          lastMessage: lastHint?.message ?? null,
        }
      : null,
    fixed: items.filter((i) => i.status === "fixed").length,
    total: items.length,
    hintCounts,
    uptakeCounts,
    needHelp: items
      .filter((i) => i.status === "needs_help")
      .map((i) => ({ label: itemLabel(i), original: i.original, sentence: w?.segments?.[i.segmentIndex]?.text ?? i.originalSentence })),
    // ⚡ 힌트 빠르게 넘김 (교사 화면 전용)
    rushed: items.filter((i) => rushedToExplicit(i)).map((i) => ({ label: itemLabel(i), original: i.original })),
    quiz: w?.quiz?.score !== undefined ? { score: w.quiz.score, total: w.quiz.items.length } : null,
    homework: Boolean(w?.homework),
    lastActivityAt: w?.lastActivityAt ?? null,
  };
}

function dashboard(db: DB, unit: Unit) {
  const rows = sortedStudents(db)
    .map((s) => dashboardRow(db, s, findWork(db, unit.id, s.id)))
    .filter((r) => r.group);
  const uptake = zeroCounts(UPTAKE_IDS);
  const hints = zeroCounts(FEEDBACK_IDS);
  for (const r of rows) {
    for (const k of UPTAKE_IDS) uptake[k] += r.uptakeCounts[k];
    for (const k of FEEDBACK_IDS) hints[k] += r.hintCounts[k];
  }
  const byGroup = GROUP_ORDER.map((g) => {
    const ws = db.works.filter((w) => w.unitId === unit.id && w.group === g);
    const items = ws.flatMap((w) => w.items ?? []).filter((i) => i.kind === "target");
    const fixed = items.filter((i) => i.status === "fixed");
    const fullRepair = fixed.filter((i) => i.uptake === "full_repair").length;
    return {
      group: g,
      name: GROUPS[g].name,
      ladder: GROUPS[g].ladder.map((t) => FEEDBACK_TYPES[t].label),
      language: GROUPS[g].language,
      students: ws.length,
      done: ws.filter((w) => w.phase === "done").length,
      items: items.length,
      fixed: fixed.length,
      avgHintsToFix: fixed.length ? Math.round((fixed.reduce((a, i) => a + (i.hintsUsedAtFix ?? 0), 0) / fixed.length) * 10) / 10 : null,
      selfRepairRate: fixed.length ? Math.round((fullRepair / fixed.length) * 100) : null,
      needHelp: items.filter((i) => i.neededHelp).length,
    };
  });
  return {
    rows,
    summary: {
      started: rows.filter((r) => r.phase).length,
      structure: rows.filter((r) => r.phase === "structure").length,
      grammar: rows.filter((r) => r.phase === "grammar").length,
      quiz: rows.filter((r) => r.phase === "quiz").length,
      done: rows.filter((r) => r.phase === "done").length,
      needHelp: rows.filter((r) => r.needHelp.length).length,
      rushed: rows.filter((r) => r.rushed.length).length,
      uptake,
      hints,
    },
    byGroup,
  };
}

function teamsView(db: DB, unit: Unit) {
  const journeys = sortedStudents(db)
    .map((s) => ({ s, w: findWork(db, unit.id, s.id) }))
    .filter(({ w }) => w?.group)
    .map(({ s, w }) => ({ ...buildJourney(s, w), group: w!.group! }));
  const teams = (unit.teams ?? []).map((t, i) => ({
    id: t.id,
    name: `${i + 1}모둠`,
    presenterId: t.presenterId,
    members: t.members
      .map((id) => journeys.find((j) => j.studentId === id))
      .filter((j): j is (typeof journeys)[number] => Boolean(j)),
  }));
  return { teams, journeys };
}

/** 교사 화면용 설계 요약 (교사 API에서만 전달) */
function teacherMeta() {
  const LANG_KO: Record<Lang, string> = { ko: "한국어 위주", en: "영어 위주", bilingual: "한국어+영어 병행" };
  return {
    groups: GROUP_ORDER.map((g) => ({
      id: g,
      name: GROUPS[g].name,
      ko: GROUPS[g].ko,
      language: LANG_KO[GROUPS[g].language],
      ladder: GROUPS[g].ladder.map((t) => ({ id: t, ko: FEEDBACK_TYPES[t].ko, en: FEEDBACK_TYPES[t].label })),
    })),
    bands: GROUP_BANDS,
    rubric: RUBRIC_KEYS.map((k) => ({ key: k, label: RUBRIC[k].label, description: RUBRIC[k].description })),
    rubricMax: RUBRIC_MAX,
    uptake: UPTAKE_IDS.map((id) => ({ id, label: UPTAKE[id].label, ko: UPTAKE[id].ko })),
    feedbackTypes: FEEDBACK_IDS.map((id) => ({ id, ko: FEEDBACK_TYPES[id].ko, en: FEEDBACK_TYPES[id].label })),
    structureItems: STRUCTURE_IDS.map((id) => ({ id, ko: STRUCTURE_ITEMS[id].ko })),
    hintRush: HINT_RUSH,
  };
}

export async function teacherUnit(unitId: string) {
  const db = await getStore().read();
  const unit = getUnit(db, unitId);
  return {
    unit: { id: unit.id, title: unit.title, order: unit.order, promptKo: unit.promptKo, promptEn: unit.promptEn, ellisOpen: unit.ellisOpen },
    info: appInfo(),
    meta: teacherMeta(),
    hasHistory: db.units.some((u) => u.order < unit.order),
    regroupWeights: REGROUP,
    scoring: sortedStudents(db).map((s) => scoringRow(db, unit, s)),
    dashboard: dashboard(db, unit),
    ...teamsView(db, unit),
  };
}

function validRubric(raw: unknown): RubricScores {
  const r = (raw ?? {}) as Record<string, unknown>;
  const out = {} as RubricScores;
  for (const k of RUBRIC_KEYS) {
    const v = Number(r[k]);
    if (!Number.isInteger(v) || v < 0 || v > RUBRIC_MAX) fail(400, `점수는 0~${RUBRIC_MAX} 사이 정수로 입력해 주세요.`);
    out[k] = v;
  }
  return out;
}

function applyAutoGroup(db: DB, unit: Unit, w: Work) {
  const info = regroupInfo(db.units, db.works, unit, w.studentId);
  if (info.suggestedGroup) {
    w.group = info.suggestedGroup;
    w.groupSource = "auto";
  }
}

function changeGroup(w: Work, group: GroupId) {
  w.group = group;
  // 이미 Ellis를 시작했다면 아직 시작하지 않은 오류의 사다리만 새 집단에 맞춥니다
  for (const it of w.items ?? []) {
    if (it.status === "pending") it.ladder = it.kind === "hole" ? [...GROUPS[group].holeLadder] : [...GROUPS[group].ladder];
  }
}

export async function teacherUnitAction(unitId: string, body: Record<string, unknown>) {
  const store = getStore();
  const studentId = String(body.studentId ?? "");
  switch (body.action) {
    case "saveDraft": {
      const text = cleanText(body.text);
      await store.transact((db) => {
        getUnit(db, unitId);
        getStudent(db, studentId);
        const w = ensureWork(db, unitId, studentId);
        if (w.phase) fail(409, "이미 Ellis 피드백을 시작한 학생의 초고는 바꿀 수 없어요.");
        w.draft = text;
        w.draftSubmittedAt = w.draftSubmittedAt ?? nowIso();
        w.suggested = undefined;
      });
      return { message: "초고를 저장했어요." };
    }
    case "suggest": {
      const db = await store.read();
      getUnit(db, unitId);
      const targets = db.works.filter(
        (w) => w.unitId === unitId && w.draft && (studentId ? w.studentId === studentId : !w.suggested),
      );
      const results = await mapLimit(targets, 4, async (w) => ({ id: w.id, draft: w.draft, analysis: await analyzeText(w.draft) }));
      await store.transact((db2) => {
        for (const r of results) {
          const w = db2.works.find((x) => x.id === r.id);
          if (w && w.draft === r.draft) w.suggested = r.analysis;
        }
      });
      return { message: `${results.length}명의 초고를 분석했어요.`, count: results.length };
    }
    case "saveRubric": {
      const rubric = validRubric(body.rubric);
      await store.transact((db) => {
        const unit = getUnit(db, unitId);
        const w = workOf(db, unitId, studentId);
        if (!w.draft) fail(409, "초고가 없어요.");
        w.rubric = rubric;
        if (w.groupSource !== "manual" && !w.phase) applyAutoGroup(db, unit, w);
        else if (!w.group) applyAutoGroup(db, unit, w);
      });
      return { message: "점수를 저장했어요." };
    }
    case "setGroup": {
      const g = body.group as GroupId | null;
      if (g !== null && !GROUP_ORDER.includes(g)) fail(400, "집단 값이 올바르지 않아요.");
      await store.transact((db) => {
        const unit = getUnit(db, unitId);
        const w = workOf(db, unitId, studentId);
        if (!w.rubric) fail(409, "먼저 루브릭 점수를 확정해 주세요.");
        if (g === null) {
          const info = regroupInfo(db.units, db.works, unit, studentId);
          if (info.suggestedGroup) changeGroup(w, info.suggestedGroup);
          w.groupSource = "auto";
        } else {
          changeGroup(w, g);
          w.groupSource = "manual";
        }
      });
      return { message: "집단을 바꿨어요." };
    }
    case "applySuggestions": {
      const count = await store.transact((db) => {
        const unit = getUnit(db, unitId);
        let n = 0;
        for (const w of db.works) {
          if (w.unitId !== unitId || !w.draft || !w.suggested || w.rubric) continue;
          w.rubric = { ...w.suggested.rubric };
          applyAutoGroup(db, unit, w);
          n++;
        }
        return n;
      });
      return { message: `${count}명의 점수와 집단을 확정했어요.` };
    }
    case "setEllisOpen": {
      await store.transact((db) => {
        getUnit(db, unitId).ellisOpen = Boolean(body.open);
      });
      return { message: body.open ? "학생 화면에 Ellis 피드백을 열었어요." : "Ellis 피드백을 닫았어요." };
    }
    case "assignHomework": {
      const count = await store.transact((db) => {
        let n = 0;
        for (const w of db.works) {
          if (w.unitId !== unitId || !w.group || !w.draft || w.phase === "done") continue;
          w.homework = true;
          n++;
        }
        return n;
      });
      return { message: `${count}명에게 숙제(남은 수정 + 미니 퀴즈)를 부여했어요.` };
    }
    case "makeTeams": {
      await store.transact((db) => {
        const unit = getUnit(db, unitId);
        unit.teams = makeTeams(sortedStudents(db), db.works, unitId);
        if (!unit.teams.length) fail(409, "집단이 정해진 학생이 없어요.");
      });
      return { message: "이질 모둠을 편성했어요." };
    }
    case "setPresenter": {
      await store.transact((db) => {
        const team = getUnit(db, unitId).teams?.find((t) => t.id === body.teamId) ?? fail(404, "모둠을 찾을 수 없어요.");
        if (!team.members.includes(studentId)) fail(400, "모둠원이 아니에요.");
        team.presenterId = studentId;
      });
      return { message: "발표자를 바꿨어요." };
    }
    case "simulate": {
      const count = await store.transact((db) => {
        const unit = getUnit(db, unitId);
        const now = Date.now();
        let n = 0;
        for (const s of sortedStudents(db)) {
          if (s.name === DEMO_STUDENT_NAME) continue;
          const w = findWork(db, unitId, s.id);
          if (!w || !w.draft || w.phase) continue;
          if (!w.rubric) {
            const a = w.suggested ?? analyzeDraftRules(w.draft);
            w.suggested = a;
            w.rubric = { ...a.rubric };
            applyAutoGroup(db, unit, w);
          }
          if (!w.group) continue;
          const profile = (s.classId === SAMPLE_CLASS && SAMPLE_PROFILES[s.number]) || defaultProfile(w.group);
          const t = new Date(now - profile.minutesAgo * 60_000).toISOString();
          simulateWork(w, profile, t, `${w.id}-sim`);
          w.lastActivityAt = t;
          n++;
        }
        unit.ellisOpen = true;
        return n;
      });
      return { message: `${count}명의 3차시 진행을 시뮬레이션했어요.` };
    }
    default:
      return fail(400, "알 수 없는 요청이에요.");
  }
}

/* ============================ 교사: 이력 ============================ */

export async function teacherHistory() {
  const db = await getStore().read();
  const units = sortedUnits(db);
  const latest = units[units.length - 1];
  return {
    meta: teacherMeta(),
    units: units.map((u) => ({ id: u.id, title: u.title, order: u.order })),
    weights: REGROUP,
    rows: sortedStudents(db).map((s) => ({
      studentId: s.id,
      number: s.number,
      name: s.name,
      perUnit: units.map((u) => {
        const w = findWork(db, u.id, s.id);
        return {
          unitId: u.id,
          group: w?.group ?? null,
          rubricTotal: w?.rubric ? rubricTotal(w.rubric) : null,
          history: w ? workHistory(w) : null,
          status: phaseLabel(w),
        };
      }),
      next: latest ? regroupInfo(db.units, db.works, latest, s.id) : null,
    })),
  };
}
