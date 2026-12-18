import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { FEEDBACK_TYPES, GROUPS, HINT_RUSH, REGROUP, TARGET_FORMS, type GroupId } from "@/lib/ellis-config";
import {
  activateNext,
  applyAttempt,
  buildItems,
  canLeaveStructure,
  grammarComplete,
  hintFor,
  resubmitBlock,
  reviseStructure,
  rushedToExplicit,
  startStructure,
  structureView,
} from "@/lib/feedback";
import { makeTeams, regroupInfo, workHistory } from "@/lib/grouping";
import { buildQuiz, gradeQuiz, publicQuiz } from "@/lib/quiz";
import { analyzeDraftRules, bandFor, rubricTotal } from "@/lib/rubric";
import { createSeed, unit2SampleDraft } from "@/lib/samples";
import { editDistance, sentenceKey } from "@/lib/sentence-key";
import { appInfo, studentAction, studentHome, studentUnit, teacherAction, teacherHistory, teacherUnit, teacherUnitAction } from "@/lib/service";
import { createFileStore, getStore, setStore } from "@/lib/store";
import { checkStructure } from "@/lib/structure";
import { correctTargetForms, detectHoles, detectTargetErrors } from "@/lib/target-forms";
import type { FeedbackItem, Work } from "@/lib/types";

delete process.env.TEACHER_PASSCODE;

const NOW = "2025-01-01T00:00:00.000Z";
const HANGUL = /[가-힣]/;

function itemsFor(text: string, group: GroupId) {
  const a = analyzeDraftRules(text);
  const state = buildItems(text, a.targetErrors, a.holes, group);
  activateNext(state.items, state.segments, GROUPS[group].language, NOW);
  return state;
}

/* ---------------------------- 오류 탐지 · 루브릭 ---------------------------- */

describe("target form 탐지", () => {
  test.each([
    ["You should uses less plastic.", "TF-VERB", "should use"],
    ["We must not to waste water.", "TF-VERB", "must not waste"],
    ["My dad have to drive less.", "TF-AGREE", "has to"],
    ["People must don't cut trees.", "TF-NEG", "must not"],
  ])("%s → %s", (sentence, code, correction) => {
    const errs = detectTargetErrors(sentence);
    expect(errs).toHaveLength(1);
    expect(errs[0].code).toBe(code);
    expect(errs[0].correction).toContain(correction);
    expect(detectTargetErrors(correctTargetForms(sentence))).toHaveLength(0);
  });

  test("바르게 쓴 조동사는 오류로 잡지 않음", () => {
    expect(detectTargetErrors("We should use less plastic. He has to walk to school. You must not waste water.")).toHaveLength(0);
  });

  test("한국어로 쓴 어휘 공백(hole) 탐지", () => {
    const holes = detectHoles("We should plant more 나무 to protect the earth.");
    expect(holes.map((h) => h.korean)).toEqual(["나무"]);
    expect(holes[0].english).toBe("tree");
  });

  test("샘플 초고는 의도한 집단으로 나뉨 (A 16~20 / B 10~15 / C ~9)", () => {
    const db = createSeed(NOW);
    const bands = Object.fromEntries(db.works.map((w) => [w.studentId, bandFor(rubricTotal(analyzeDraftRules(w.draft).rubric))]));
    expect(bands).toEqual({ s1: "A", s2: "A", s3: "A", s4: "A", s5: "B", s6: "B", s7: "B", s8: "B", s9: "C", s10: "C", s11: "C" });
    expect(bandFor(16)).toBe("A");
    expect(bandFor(15)).toBe("B");
    expect(bandFor(10)).toBe("B");
    expect(bandFor(9)).toBe("C");
  });

  test("주제에서 벗어난 글은 topic 체크 실패", () => {
    const s11 = createSeed(NOW).works.find((w) => w.studentId === "s11")!;
    expect(checkStructure(s11.draft).checks.topic).toBe(false);
  });
});

/* ------------------------------- 구조 피드백 ------------------------------- */

describe("구조 피드백 단계 힌트", () => {
  const weak = "Hi. You should save energy.";

  test("질문 → 체크리스트 → 위치·문장 틀 순으로 공개", () => {
    let st = startStructure(checkStructure(weak));
    expect(st.stage).toBe(1);
    let v = structureView(st, "ko");
    expect(v.questions.length).toBeGreaterThan(0);
    expect(v.checklist).toBeNull();
    expect(v.frames).toBeNull();
    expect(canLeaveStructure(st)).toBe(false);

    st = reviseStructure(st, checkStructure(weak));
    v = structureView(st, "ko");
    expect(st.stage).toBe(2);
    expect(v.checklist).not.toBeNull();
    expect(v.frames).toBeNull();

    st = reviseStructure(st, checkStructure(weak));
    v = structureView(st, "en");
    expect(st.stage).toBe(3);
    expect(v.frames!.length).toBeGreaterThan(0);
    expect(canLeaveStructure(st)).toBe(true);
    expect(st.attempts).toBe(2);
  });

  test("본론1·본론2 모두 근거가 없을 때 같은 질문·문장 틀은 한 번만", () => {
    const t = "Hello. I am Mina from 2025. I am writing because the earth is hot. You should save energy. You must plant trees. Bye.";
    let st = startStructure(checkStructure(t));
    st = reviseStructure(reviseStructure(st, checkStructure(t)), checkStructure(t));
    const v = structureView(st, "ko");
    const qs = v.questions.map((q) => q.text);
    expect(new Set(qs).size).toBe(qs.length);
    const fs = v.frames!.map((f) => f.where + f.frame);
    expect(new Set(fs).size).toBe(fs.length);
  });

  test("구조가 갖춰지면 바로 완료", () => {
    const good = createSeed(NOW).works.find((w) => w.studentId === "s1")!.draft;
    const st = startStructure(checkStructure(good));
    expect(st.done).toBe(true);
    expect(canLeaveStructure(st)).toBe(true);
  });
});

/* ------------------------- 문법 단계 힌트 · uptake ------------------------- */

describe("집단별 힌트 사다리", () => {
  const text = "Dear friends, you should uses less plastic bags.";

  test.each([
    ["A", ["clarification", "repetition", "elicitation", "metalinguistic", "recast"]],
    ["B", ["repetition", "elicitation", "metalinguistic", "recast"]],
    ["C", ["elicitation", "metalinguistic", "recast"]],
  ] as const)("%s 집단: 암시 → 명시, 마지막은 recast", (group, ladder) => {
    const { items } = itemsFor(text, group);
    expect(items[0].ladder).toEqual(ladder);
    expect(items[0].status).toBe("active");
    expect(items[0].shown.map((h) => h.type)).toEqual([ladder[0]]);
  });

  test("피드백 언어: C 한국어 / A 영어 / B 병행", () => {
    const c = itemsFor(text, "C").items[0].shown[0].message;
    const a = itemsFor(text, "A").items[0].shown[0].message;
    const b = itemsFor(text, "B").items[0].shown[0].message;
    expect(c).toMatch(HANGUL);
    expect(a).not.toMatch(HANGUL);
    expect(b).toMatch(HANGUL);
    expect(b).toMatch(/[A-Za-z]{4,}/);
  });

  test("한국어 어휘 공백은 translation (A는 clarification 먼저)", () => {
    const t = "Please plant more 나무 in your town.";
    expect(itemsFor(t, "A").items[0].ladder).toEqual(["clarification", "translation"]);
    expect(itemsFor(t, "C").items[0].ladder).toEqual(["translation"]);
  });
});

describe("고쳐 쓰기 시도와 uptake", () => {
  const text = "Dear friends, you should uses less plastic bags.";
  const wrong = "Dear friends, you should uses less plastic bags.";
  const right = "Dear friends, you should use less plastic bags.";

  test("recast 전에 스스로 고치면 Full repair", () => {
    const st = itemsFor(text, "A");
    const out = applyAttempt(st, st.items[0].id, right, "en", NOW);
    expect(out.verdict).toMatchObject({ fixed: true, uptake: "full_repair" });
    expect(st.items[0].status).toBe("fixed");
    expect(st.items[0].hintsUsedAtFix).toBe(1);
    expect(grammarComplete(st.items)).toBe(true);
  });

  test("그대로 → No uptake, 바꿨지만 틀림 → Partial repair, 조동사 삭제 → 회피(partial)", () => {
    const st = itemsFor(text, "B");
    const id = st.items[0].id;
    expect(applyAttempt(st, id, wrong, "ko", NOW).verdict.uptake).toBe("no_uptake");
    expect(st.items[0].shown.map((h) => h.type)).toEqual(["repetition", "elicitation"]);
    const partial = applyAttempt(st, id, "Dear friends, you should using less plastic bags.", "ko", NOW);
    expect(partial.verdict.uptake).toBe("partial_repair");
    const avoid = applyAttempt(st, id, "Dear friends, use less plastic bags.", "ko", NOW);
    expect(avoid.verdict).toMatchObject({ fixed: false, uptake: "partial_repair", avoidance: true });
    expect(st.items[0].shown.at(-1)!.type).toBe("recast");
  });

  test("recast를 본 뒤 고치면 Repetition, 끝까지 못 고치면 도움 필요", () => {
    const st = itemsFor(text, "C");
    const id = st.items[0].id;
    applyAttempt(st, id, wrong, "ko", NOW);
    applyAttempt(st, id, wrong, "ko", NOW);
    expect(st.items[0].shown.at(-1)!.type).toBe("recast");
    const last = applyAttempt(st, id, wrong, "ko", NOW);
    expect(last.status).toBe("needs_help");
    expect(st.items[0].neededHelp).toBe(true);
    expect(grammarComplete(st.items)).toBe(true);
    const retry = applyAttempt(st, id, right, "ko", NOW);
    expect(retry.verdict).toMatchObject({ fixed: true, uptake: "repetition" });
    expect(st.items[0].neededHelp).toBe(true);
  });

  test("같은 문장의 다른 오류를 함께 고치면 자동 해결", () => {
    const st = itemsFor("You should uses less plastic and he have to walk.", "B");
    expect(st.items).toHaveLength(2);
    const out = applyAttempt(st, st.items[0].id, "You should use less plastic and he has to walk.", "ko", NOW);
    expect(out.autoFixed).toEqual([st.items[1].id]);
    expect(st.items.every((i) => i.status === "fixed")).toBe(true);
  });
});

describe("정답 우회 방지", () => {
  const text = "Dear friends, you should uses less plastic bags.";
  const right = "Dear friends, you should use less plastic bags.";
  const tiny1 = "Dear friends, you should uses less plastic bags so.";
  const tiny2 = "Dear friends, you should uses less plastic bags ok.";
  const big = "I think dear friends, you should uses less plastic bags.";
  const at = (sec: number) => new Date(Date.parse(NOW) + sec * 1000).toISOString();

  test("문장 비교 키: 공백·대소문자·문장부호·곡선 따옴표 차이는 같은 문장", () => {
    expect(sentenceKey("  You SHOULD uses   less plastic! ")).toBe(sentenceKey("you should uses less plastic."));
    expect(sentenceKey("We don’t have to")).toBe(sentenceKey("we don't have to"));
    expect(sentenceKey("You should use")).not.toBe(sentenceKey("You should uses"));
    expect(editDistance("kitten", "sitting")).toBe(3);
  });

  test("(가) 안 고친 문장·이미 확인받은 문장은 막고, 새로 고친 문장은 허용", () => {
    const st = itemsFor(text, "C");
    const it = st.items[0];
    const cur = () => st.segments[it.segmentIndex].text;
    expect(resubmitBlock(it, cur(), text)).toBe("unchanged");
    expect(resubmitBlock(it, cur(), "dear friends   you should USES less plastic bags")).toBe("unchanged");
    expect(resubmitBlock(it, cur(), big)).toBeNull();
    applyAttempt(st, it.id, big, "ko", NOW);
    expect(resubmitBlock(it, cur(), `${big} `)).toBe("unchanged");
    expect(resubmitBlock(it, cur(), text)).toBe("repeated");
    expect(resubmitBlock(it, cur(), right)).toBeNull();
  });

  test("(다) 시도마다 바뀐 글자 수를 기록", () => {
    const st = itemsFor(text, "B");
    applyAttempt(st, st.items[0].id, tiny1, "ko", NOW);
    expect(st.items[0].attempts[0].change).toBe(3);
  });

  test("(다) ⚡ 힌트 빠르게 넘김: 빠르고 거의 안 바꾼 연속 실패로 Recast에 도달했을 때만", () => {
    const fast = itemsFor(text, "C");
    applyAttempt(fast, fast.items[0].id, tiny1, "ko", at(5));
    applyAttempt(fast, fast.items[0].id, tiny2, "ko", at(10));
    expect(fast.items[0].shown.at(-1)!.type).toBe("recast");
    expect(rushedToExplicit(fast.items[0])).toBe(true);

    // 힌트를 읽고 시간을 들였다면 아님
    const slow = itemsFor(text, "C");
    applyAttempt(slow, slow.items[0].id, tiny1, "ko", at(5));
    applyAttempt(slow, slow.items[0].id, tiny2, "ko", at(5 + HINT_RUSH.fastSeconds + 1));
    expect(slow.items[0].shown.at(-1)!.type).toBe("recast");
    expect(rushedToExplicit(slow.items[0])).toBe(false);

    // 실질적으로 다시 써 본 시도가 끼어 있으면 아님
    const effort = itemsFor(text, "C");
    applyAttempt(effort, effort.items[0].id, big, "ko", at(5));
    applyAttempt(effort, effort.items[0].id, big.replace(/\.$/, " so."), "ko", at(8));
    expect(effort.items[0].shown.at(-1)!.type).toBe("recast");
    expect(rushedToExplicit(effort.items[0])).toBe(false);

    // Recast 전에 고쳤거나, 아직 Recast에 도달하지 않았다면 아님
    const early = itemsFor(text, "C");
    applyAttempt(early, early.items[0].id, right, "ko", at(2));
    expect(rushedToExplicit(early.items[0])).toBe(false);
    const midway = itemsFor(text, "A");
    applyAttempt(midway, midway.items[0].id, tiny1, "ko", at(2));
    applyAttempt(midway, midway.items[0].id, tiny2, "ko", at(4));
    expect(rushedToExplicit(midway.items[0])).toBe(false);
  });
});

/* -------------------------------- 미니 퀴즈 -------------------------------- */

describe("미니 복습 퀴즈", () => {
  test("받은 피드백 기반 3~5문항, 학생에게는 정답 미전송", () => {
    const draft = createSeed(NOW).works.find((w) => w.studentId === "s10")!.draft;
    const { items } = itemsFor(draft, "C");
    const quiz = buildQuiz("seed", items);
    expect(quiz.length).toBeGreaterThanOrEqual(3);
    expect(quiz.length).toBeLessThanOrEqual(5);
    expect(quiz.some((q) => q.source === "mine")).toBe(true);
    for (const q of quiz) expect(q.options).toContain(q.options[q.answer]);
    expect(JSON.stringify(publicQuiz(quiz))).not.toContain('"answer"');
    expect(gradeQuiz(quiz, quiz.map((q) => q.answer)).score).toBe(quiz.length);
    expect(buildQuiz("seed", items)).toEqual(quiz);
  });

  test("한국어가 섞인 문장도 target form 문항에서는 영어로만 제시", () => {
    const { items } = itemsFor("You must planting 나무.", "C");
    const q = buildQuiz("seed", items).find((x) => x.source === "mine" && x.code !== "HOLE")!;
    expect(q.prompt).toBe("You must ___ tree.");
  });
});

/* ------------------------------ 재그룹 · 모둠 ------------------------------ */

function fakeWork(studentId: string, unitId: string, group: GroupId, total: number, items: Partial<FeedbackItem>[] = []): Work {
  const per = Math.floor(total / 4);
  return {
    id: `w-${unitId}-${studentId}`,
    unitId,
    studentId,
    draft: "x",
    group,
    rubric: { task: per + (total % 4), structure: per, grammar: per, vocab: per },
    phase: items.length ? "done" : undefined,
    items: items.map((i, k) => ({
      id: `it${k}`,
      kind: "target",
      code: "TF-VERB",
      original: "a",
      correction: "b",
      segmentIndex: 0,
      originalSentence: "",
      ladder: ["elicitation", "metalinguistic", "recast"],
      shown: [],
      attempts: [],
      status: "fixed",
      neededHelp: false,
      ...i,
    })) as FeedbackItem[],
  };
}

describe("이력 기반 재그룹", () => {
  test("이력 점수와 종합 점수 공식", () => {
    const w = fakeWork("s1", "u1", "C", 9, [
      { status: "fixed", hintsUsedAtFix: 1 },
      { status: "fixed", hintsUsedAtFix: 3 },
      { status: "needs_help", neededHelp: true },
    ]);
    const h = workHistory(w)!;
    expect(h.successRate).toBeCloseTo(2 / 3);
    expect(h.independence).toBeCloseTo((1 + (1 - 2 / 3)) / 3);
    expect(h.score20).toBeCloseTo(20 * (REGROUP.successWeight * h.successRate + REGROUP.independenceWeight * h.independence), 1);

    const units = [
      { id: "u1", order: 1, title: "1", promptKo: "", promptEn: "", createdAt: NOW, ellisOpen: true },
      { id: "u2", order: 2, title: "2", promptKo: "", promptEn: "", createdAt: NOW, ellisOpen: false },
    ];
    const w2 = fakeWork("s1", "u2", "C", 14);
    const info = regroupInfo(units, [w, w2], units[1], "s1");
    expect(info.historyScore).toBeCloseTo(h.score20, 1);
    expect(info.composite).toBeCloseTo(REGROUP.rubricWeight * 14 + REGROUP.historyWeight * h.score20, 1);
    expect(info.previousGroups).toEqual([{ unitTitle: "1", group: "C" }]);
  });

  test("이력이 없으면 루브릭 점수 그대로", () => {
    const units = [{ id: "u1", order: 1, title: "1", promptKo: "", promptEn: "", createdAt: NOW, ellisOpen: false }];
    const info = regroupInfo(units, [fakeWork("s1", "u1", "B", 12)], units[0], "s1");
    expect(info).toMatchObject({ composite: 12, suggestedGroup: "B", historyScore: null });
  });
});

describe("4차시 이질 모둠", () => {
  test("모든 모둠에 A·B·C가 섞이고 4명 이하", () => {
    const groups: GroupId[] = ["A", "A", "A", "A", "B", "B", "B", "B", "C", "C", "C"];
    const students = groups.map((_, i) => ({ id: `s${i + 1}`, classId: "2-1", number: i + 1, name: `학생${i + 1}` }));
    const works = groups.map((g, i) => fakeWork(`s${i + 1}`, "u1", g, 20 - i));
    const teams = makeTeams(students, works, "u1");
    expect(teams).toHaveLength(3);
    expect(teams.flatMap((t) => t.members).sort()).toEqual(students.map((s) => s.id).sort());
    for (const t of teams) {
      expect(t.members.length).toBeLessThanOrEqual(4);
      expect(t.members).toContain(t.presenterId);
      const gs = new Set(t.members.map((m) => works.find((w) => w.studentId === m)!.group));
      expect([...gs].sort()).toEqual(["A", "B", "C"]);
    }
  });
});

/* --------------------------------- 전체 흐름 --------------------------------- */

describe("전체 흐름: 채점 → 집단 → 구조 → 문법 힌트 → uptake → 퀴즈 → 모둠/여정 → 재그룹", () => {
  const U = "unit-1";
  let dir = "";

  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), "ellis-test-"));
    setStore(createFileStore(path.join(dir, "db.json")));
  });
  afterAll(() => {
    setStore(undefined);
    rmSync(dir, { recursive: true, force: true });
  });

  const leaksGroup = (v: unknown) => /Advanced|Intermediate|Beginner|"group"|"ladder"/.test(JSON.stringify(v));
  const TYPE_NAMES: string[] = Object.values(FEEDBACK_TYPES).flatMap((t) => [t.label, t.ko]);
  /** 학생 화면 데이터에 피드백 유형 이름(한국어·영어)이 들어 있는지 */
  const leaksFeedbackType = (v: unknown) => {
    const s = JSON.stringify(v);
    return /"type(Ko|En)?"/.test(s) || TYPE_NAMES.some((n) => s.includes(n));
  };

  function fix(sentence: string, item: FeedbackItem): string {
    if (item.kind === "hole") return sentence.replace(item.original, item.correction ?? "it");
    return correctTargetForms(sentence.replace(item.original, item.correction ?? item.original));
  }

  async function work(studentId: string, unitId = U) {
    return (await getStore().read()).works.find((w) => w.unitId === unitId && w.studentId === studentId)!;
  }

  test("1) 2차시 후: 점수 초안 → 확정 → 자동 집단, 교사 조정", async () => {
    expect((await teacherUnitAction(U, { action: "suggest" })).message).toContain("11명");
    await teacherUnitAction(U, { action: "applySuggestions" });
    const t = await teacherUnit(U);
    const g = Object.fromEntries(t.scoring.map((r) => [r.studentId, r.group]));
    expect(g).toMatchObject({ s1: "A", s4: "A", s5: "B", s8: "B", s9: "C", s11: "C", s12: null });

    await teacherUnitAction(U, { action: "setGroup", studentId: "s8", group: "C" });
    expect((await work("s8")).group).toBe("C");
    expect((await work("s8")).groupSource).toBe("manual");
    await teacherUnitAction(U, { action: "setGroup", studentId: "s8", group: null });
    expect((await work("s8")).group).toBe("B");
    await expect(teacherUnitAction(U, { action: "saveRubric", studentId: "s1", rubric: { task: 6, structure: 1, grammar: 1, vocab: 1 } })).rejects.toThrow();
  });

  test("2) Ellis가 열리기 전에는 대기, 학생 화면에 집단 정보 없음", async () => {
    const v = await studentUnit("s9", U);
    expect(v.stage).toBe("waiting");
    expect(leaksGroup(v)).toBe(false);
    expect(leaksGroup(await studentHome("s9"))).toBe(false);
  });

  test("3) 하위(C) 학생: 구조 3단계 힌트 → 문법 단계 힌트 → 도움 필요 → 퀴즈 → 여정", async () => {
    await teacherUnitAction(U, { action: "setEllisOpen", open: true });
    let v = await studentUnit("s9", U);
    expect(v.stage).toBe("structure");
    if (v.stage === "write" || v.stage === "waiting") throw new Error("unexpected");
    expect(v.structure.stage).toBe(1);
    expect(v.structure.questions[0].text).toMatch(HANGUL);

    const draft = v.text;
    v = (await studentAction("s9", U, { action: "structureRevise", text: draft })).view as typeof v;
    expect(v.structure.stage).toBe(2);
    await expect(studentAction("s9", U, { action: "structureNext" })).rejects.toThrow();
    v = (await studentAction("s9", U, { action: "structureRevise", text: draft })).view as typeof v;
    expect(v.structure.frames?.length).toBeGreaterThan(0);
    v = (await studentAction("s9", U, { action: "structureNext" })).view as typeof v;
    expect(v.stage).toBe("grammar");
    expect(leaksGroup(v)).toBe(false);
    const g = v.grammar!;
    const firstHint = g.items.find((i) => i.id === g.activeId)!.hints[0];
    const storedFirst = (await work("s9")).items!.find((i) => i.status === "active")!.shown[0];
    expect(firstHint).toEqual({
      n: 1,
      message: storedFirst.message,
      focus: storedFirst.focus ?? null,
      explicit: storedFirst.type === "recast" || storedFirst.type === "translation",
    });
    expect(leaksFeedbackType(v)).toBe(false);

    // 오류마다: 먼저 다른 곳만 바꿔 제출(No uptake) → 다음 힌트 → 고쳐 쓰기
    // 안 고친 문장(대소문자·띄어쓰기만 다른 것 포함)은 시도로 기록되지 않음 (409)
    {
      const w0 = await work("s9");
      const it = w0.items!.find((i) => i.status === "active")!;
      const sentence = w0.segments![it.segmentIndex].text;
      for (const same of [sentence, `  ${sentence.toUpperCase().replace(/ /g, "   ")} `]) {
        await expect(studentAction("s9", U, { action: "grammarAttempt", itemId: it.id, sentence: same })).rejects.toMatchObject({
          status: 409,
          message: expect.stringContaining("문장을 바꾼 뒤"),
        });
      }
      const after = (await work("s9")).items!.find((i) => i.id === it.id)!;
      expect(after.attempts).toHaveLength(0);
      expect(after.shown).toHaveLength(it.shown.length);
    }
    let repeatedChecked = false;
    for (let guard = 0; guard < 40; guard++) {
      const w = await work("s9");
      const it = w.items!.find((i) => i.status === "active");
      if (!it) break;
      const sentence = w.segments![it.segmentIndex].text;
      const text = it.attempts.length === 0 ? `I think ${sentence}` : fix(sentence, it);
      const r = await studentAction("s9", U, { action: "grammarAttempt", itemId: it.id, sentence: text });
      expect(leaksFeedbackType(r)).toBe(false);
      const now = (await work("s9")).items!.find((i) => i.id === it.id)!;
      if (!repeatedChecked && it.attempts.length === 0 && now.status === "active") {
        repeatedChecked = true;
        // 이미 확인받았던 문장(원래 문장)으로 되돌려 내도 힌트가 넘어가지 않음
        await expect(studentAction("s9", U, { action: "grammarAttempt", itemId: it.id, sentence: it.originalSentence })).rejects.toMatchObject({
          status: 409,
          message: expect.stringContaining("이미 확인받았던"),
        });
        const kept = (await work("s9")).items!.find((i) => i.id === it.id)!;
        expect(kept.attempts).toHaveLength(1);
        expect(kept.shown).toHaveLength(now.shown.length);
      }
    }
    expect(repeatedChecked).toBe(true);
    let w = await work("s9");
    const help = w.items!.filter((i) => i.status === "needs_help");
    expect(help.length).toBeGreaterThan(0);
    expect(help.every((i) => i.kind === "hole")).toBe(true);
    const dash = (await teacherUnit(U)).dashboard.rows.find((r) => r.studentId === "s9")!;
    expect(dash.needHelp.length).toBe(help.length);
    expect(dash.uptakeCounts.no_uptake).toBeGreaterThan(0);

    // 선생님 도움 후 다시 고쳐 쓰기 → Repetition
    for (const h of help) {
      const seg = w.segments![h.segmentIndex].text;
      const r = await studentAction("s9", U, { action: "grammarAttempt", itemId: h.id, sentence: fix(seg, h) });
      expect(r.ok).toBe(true);
      w = await work("s9");
    }
    expect(w.items!.every((i) => i.status === "fixed")).toBe(true);
    expect(w.items!.filter((i) => i.kind === "target").every((i) => i.uptake === "full_repair")).toBe(true);
    expect(w.items!.filter((i) => i.kind === "hole").every((i) => i.uptake === "repetition")).toBe(true);

    v = (await studentAction("s9", U, { action: "grammarFinish" })).view as typeof v;
    expect(v.stage).toBe("quiz");
    expect(JSON.stringify(v.quiz)).not.toContain('"answer"');
    const n = v.quiz!.items.length;
    const done = await studentAction("s9", U, { action: "quizSubmit", answers: Array(n).fill(0) });
    expect(done.view.stage).toBe("done");
    const dv = done.view as typeof v;
    expect(dv.journey!.steps.length).toBe(w.items!.length);
    expect(dv.journey!.summary).toContain("AI Ellis 선생님한테");
    expect(dv.journey!.summary).toMatch(/힌트/);
    expect(dv.journey!.summary).not.toContain("피드백 피드백");
    expect(leaksGroup(dv)).toBe(false);
    expect(leaksFeedbackType(dv)).toBe(false);

    // 교사 화면의 여정에는 유형 이름이 그대로 남아 있음
    const tj = (await teacherUnit(U)).journeys.find((j) => j.studentId === "s9")!;
    expect(tj.steps.some((s) => s.hints.some((h) => h.typeKo && TYPE_NAMES.includes(h.typeKo)))).toBe(true);
    expect(TYPE_NAMES.some((n) => tj.summary.includes(n))).toBe(true);
  });

  test("4) 상위(A) 학생: 구조 통과, 영어 clarification부터", async () => {
    let v = await studentUnit("s1", U);
    if (v.stage === "write" || v.stage === "waiting") throw new Error("unexpected");
    expect(v.structure.done).toBe(true);
    v = (await studentAction("s1", U, { action: "structureNext" })).view as typeof v;
    const active = v.grammar!.items.find((i) => i.id === v.grammar!.activeId)!;
    const stored = (await work("s1")).items!.find((i) => i.id === active.id)!;
    expect(stored.shown.map((h) => h.type)).toEqual(["clarification"]);
    expect(active.hints.map((h) => h.n)).toEqual([1]);
    expect(active.hints[0].message).not.toMatch(HANGUL);
    expect(leaksGroup(v)).toBe(false);
    expect(leaksFeedbackType(v)).toBe(false);
  });

  test("4-1) 외부 AI 없이 즉시 판정: API 키 환경변수가 남아 있어도 외부 호출 없음", async () => {
    const fetchSpy = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy as unknown as typeof fetch);
    Object.assign(process.env, { GEMINI_API_KEY: "AQ.Ab-test-key", ANTHROPIC_API_KEY: "sk-ant-test" });
    try {
      expect(Object.keys(appInfo())).toEqual(["storage", "passcodeRequired", "warnings"]);
      await teacherUnitAction(U, { action: "suggest", studentId: "s1" });
      const w = await work("s1");
      const it = w.items!.find((i) => i.status === "active")!;
      const seg = w.segments![it.segmentIndex].text;
      const r = await studentAction("s1", U, { action: "grammarAttempt", itemId: it.id, sentence: fix(seg, it) });
      expect(r.ok).toBe(true);
      expect((await work("s1")).items!.find((i) => i.id === it.id)!.uptake).toBe("full_repair");
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      delete process.env.GEMINI_API_KEY;
      delete process.env.ANTHROPIC_API_KEY;
      vi.unstubAllGlobals();
    }
  });

  test("5) 순회지도: 시뮬레이션 → 대시보드 · 숙제 · ⚡ 힌트 빠르게 넘김(교사만)", async () => {
    expect((await teacherUnitAction(U, { action: "simulate" })).message).toContain("9명");
    const t = await teacherUnit(U);
    expect(t.dashboard.summary.started).toBe(11);
    expect(t.dashboard.summary.done).toBeGreaterThan(0);
    expect(t.dashboard.summary.needHelp).toBeGreaterThan(0);
    expect(Object.values(t.dashboard.summary.uptake).reduce((a, b) => a + b, 0)).toBeGreaterThan(10);
    const c = t.dashboard.byGroup.find((g) => g.group === "C")!;
    expect(c.ladder).toEqual(["Elicitation", "Metalinguistic feedback", "Recast"].map((x) => expect.stringContaining(x.split(" ")[0])));

    // 시뮬레이션의 오시우(s11)는 거의 안 바꾸고 빠르게 넘겨 Recast까지 감 → 교사 화면에만 ⚡
    const rushedRows = t.dashboard.rows.filter((r) => r.rushed.length > 0);
    expect(rushedRows.map((r) => r.studentId)).toEqual(["s11"]);
    expect(t.dashboard.summary.rushed).toBe(1);
    expect(t.journeys.find((j) => j.studentId === "s11")!.steps.some((s) => s.rushed)).toBe(true);
    const s11 = await studentUnit("s11", U);
    expect(JSON.stringify(s11)).not.toMatch(/rushed|⚡|빠르게 넘김/);

    await teacherUnitAction(U, { action: "assignHomework" });
    const home = await studentHome("s6");
    expect(home.units[0].homework).toBe(true);
    expect((await studentHome("s9")).units[0].homework).toBe(false);
  });

  test("6) 4차시: 이질 모둠 · 피드백 여정 · 발표자", async () => {
    await teacherUnitAction(U, { action: "makeTeams" });
    const t = await teacherUnit(U);
    expect(t.teams).toHaveLength(3);
    for (const team of t.teams) {
      expect(new Set(team.members.map((m) => m.group)).size).toBe(3);
      expect(team.members.map((m) => m.studentId)).toContain(team.presenterId);
    }
    const other = t.teams[0].members.find((m) => m.studentId !== t.teams[0].presenterId)!;
    await teacherUnitAction(U, { action: "setPresenter", teamId: t.teams[0].id, studentId: other.studentId });
    expect((await teacherUnit(U)).teams[0].presenterId).toBe(other.studentId);
    expect(t.journeys).toHaveLength(11);
  });

  test("7) 다음 과제: 새 초고 + 이력으로 재그룹 제안", async () => {
    const { unitId } = (await teacherAction({ action: "createUnit", template: 1, fillSamples: true })) as { unitId: string };
    await teacherUnitAction(unitId, { action: "suggest" });
    await teacherUnitAction(unitId, { action: "applySuggestions" });
    const t = await teacherUnit(unitId);
    expect(t.hasHistory).toBe(true);

    const db = await getStore().read();
    for (const id of ["s1", "s5", "s9"]) {
      const row = t.scoring.find((r) => r.studentId === id)!;
      const prev = workHistory(db.works.find((w) => w.unitId === U && w.studentId === id)!)!;
      const rubric = rubricTotal(analyzeDraftRules(unit2SampleDraft(Number(id.slice(1)))!).rubric);
      expect(row.regroup.historyScore).toBeCloseTo(prev.score20, 1);
      expect(Math.abs(row.regroup.composite! - (REGROUP.rubricWeight * rubric + REGROUP.historyWeight * prev.score20))).toBeLessThanOrEqual(0.1);
      expect(row.group).toBe(row.regroup.suggestedGroup);
      expect(row.regroup.previousGroups[0].group).toBe(id === "s1" ? "A" : id === "s5" ? "B" : "C");
    }
    const h = await teacherHistory();
    expect(h.units).toHaveLength(2);
    expect(h.rows.find((r) => r.studentId === "s9")!.next!.suggestedGroup).toBeTruthy();
  });
});
