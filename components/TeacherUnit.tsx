"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { teacherUnit } from "@/lib/service";
import { api, countWords, FlashBox, post, timeAgo, useFlash } from "./client";
import JourneyCard from "./JourneyCard";
import { InfoChips } from "./TeacherHome";

type UnitData = Awaited<ReturnType<typeof teacherUnit>>;
type Row = UnitData["scoring"][number];
type DashRow = UnitData["dashboard"]["rows"][number];
type Meta = UnitData["meta"];
type GroupId = Meta["groups"][number]["id"];
type RubricKey = Meta["rubric"][number]["key"];
type Scores = Partial<Record<RubricKey, number>>;
export type Tab = "scoring" | "dashboard" | "teams";
type Act = (body: Record<string, unknown>) => Promise<{ message?: string } | null>;

const TABS: { id: Tab; label: string }[] = [
  { id: "scoring", label: "📝 채점 · 집단 구성 (2차시 후)" },
  { id: "dashboard", label: "📊 순회지도 대시보드 (3차시)" },
  { id: "teams", label: "👥 모둠 · 피드백 여정 (4차시)" },
];

function bandOf(meta: Meta, total: number): GroupId {
  return (meta.bands.find((b) => total >= b.min) ?? meta.bands[meta.bands.length - 1]).group;
}

function bandRange(meta: Meta, g: GroupId): string {
  const i = meta.bands.findIndex((b) => b.group === g);
  const max = i === 0 ? meta.rubric.length * meta.rubricMax : meta.bands[i - 1].min - 1;
  return `${meta.bands[i].min}~${max}점`;
}

function Grp({ g }: { g: string | null | undefined }) {
  return <span className={`grp ${g ?? "none"}`}>{g ?? "-"}</span>;
}

export default function TeacherUnit({ unitId, initialTab }: { unitId: string; initialTab: Tab }) {
  const url = `/api/teacher/units/${encodeURIComponent(unitId)}`;
  const [tab, setTab] = useState<Tab>(initialTab);
  const [data, setData] = useState<UnitData | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<number>(0);
  const [flash, showFlash] = useFlash();

  const load = useCallback(
    async (quiet = false) => {
      try {
        setData(await api<UnitData>(url));
        setUpdatedAt(Date.now());
      } catch (e) {
        if (!quiet) showFlash((e as Error).message, true);
      }
    },
    [url, showFlash],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (tab !== "dashboard") return;
    const t = setInterval(() => void load(true), 4000);
    return () => clearInterval(t);
  }, [tab, load]);

  function switchTab(t: Tab) {
    setTab(t);
    window.history.replaceState(null, "", `?tab=${t}`);
  }

  const act: Act = useCallback(
    async (body) => {
      setBusy(true);
      try {
        const r = await post<{ message?: string }>(url, body);
        if (r.message) showFlash(r.message);
        await load(true);
        return r;
      } catch (e) {
        showFlash((e as Error).message, true);
        return null;
      } finally {
        setBusy(false);
      }
    },
    [url, load, showFlash],
  );

  async function suggestAll() {
    if (!data) return;
    if (!data.info.ai) {
      await act({ action: "suggest" });
      return;
    }
    // AI 모드: 학생별로 나눠 요청해 서버 시간 제한을 피하고 진행 상황을 보여 줍니다
    const targets = data.scoring.filter((r) => r.draft && !r.suggested);
    setBusy(true);
    try {
      for (let i = 0; i < targets.length; i++) {
        setProgress(`AI 분석 중… ${i + 1}/${targets.length} (${targets[i].name})`);
        await post(url, { action: "suggest", studentId: targets[i].studentId });
      }
      showFlash(`${targets.length}명의 초고를 분석했어요.`);
    } catch (e) {
      showFlash((e as Error).message, true);
    } finally {
      setProgress(null);
      setBusy(false);
      await load(true);
    }
  }

  if (!data) return <p className="muted">불러오는 중…</p>;
  const u = data.unit;

  return (
    <>
      <div className="card-head no-print">
        <Link href="/teacher" className="btn small ghost">
          ← 교사 화면
        </Link>
        <h1 style={{ margin: 0, fontSize: "1.3rem" }}>
          과제 {u.order}. {u.title}
        </h1>
        <span className="spacer" />
        <button
          className={`btn small ${u.ellisOpen ? "danger" : "primary"}`}
          disabled={busy}
          onClick={() => void act({ action: "setEllisOpen", open: !u.ellisOpen })}
          title="학생 화면에서 Ellis 피드백(3차시)을 시작할 수 있게 합니다"
        >
          {u.ellisOpen ? "⏸ Ellis 닫기" : "▶ 학생에게 Ellis 열기"}
        </button>
      </div>
      <div className="card soft no-print" style={{ padding: "0.6rem 0.9rem" }}>
        <InfoChips info={data.info} />
      </div>

      <div className="tabs no-print">
        {TABS.map((t) => (
          <button key={t.id} className={`tab${tab === t.id ? " on" : ""}`} onClick={() => switchTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>

      {progress && <div className="notice info">{progress}</div>}

      {tab === "scoring" && <ScoringTab data={data} act={act} busy={busy} suggestAll={suggestAll} />}
      {tab === "dashboard" && <DashboardTab data={data} act={act} busy={busy} updatedAt={updatedAt} />}
      {tab === "teams" && <TeamsTab data={data} act={act} busy={busy} unitId={unitId} />}

      <FlashBox flash={flash} />
    </>
  );
}

/* ============================ 채점 · 집단 ============================ */

function ScoringTab({ data, act, busy, suggestAll }: { data: UnitData; act: Act; busy: boolean; suggestAll: () => Promise<void> }) {
  const meta = data.meta;
  const [open, setOpen] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<string, Scores>>({});
  const rows = data.scoring;
  const withDraft = rows.filter((r) => r.draft);
  const unsuggested = withDraft.filter((r) => !r.suggested).length;
  const pendingApply = withDraft.filter((r) => r.suggested && !r.rubric).length;
  const counts = Object.fromEntries(meta.groups.map((g) => [g.id, rows.filter((r) => r.group === g.id).length])) as Record<GroupId, number>;
  const ungrouped = withDraft.filter((r) => !r.group).length;
  const cols = 9 + (data.hasHistory ? 1 : 0);

  async function save(r: Row) {
    const scores = edits[r.studentId] ?? r.rubric ?? r.suggested?.rubric;
    if (!scores || meta.rubric.some((k) => scores[k.key] === undefined)) return;
    const res = await act({ action: "saveRubric", studentId: r.studentId, rubric: scores });
    if (res) setEdits(({ [r.studentId]: _drop, ...rest }) => rest);
  }

  return (
    <>
      <div className="card">
        <div className="card-head">
          <h2>2차시 초고 채점 → A/B/C 집단 구성</h2>
        </div>
        <p className="small muted">
          루브릭(4영역 × {meta.rubricMax}점 = {meta.rubric.length * meta.rubricMax}점)으로 채점하면 절대 기준으로 집단이 자동 제안되고, 교사가 최종
          조정합니다. <b>학생 화면에는 집단·수준이 표시되지 않아요.</b>
        </p>
        <div className="row" style={{ marginBottom: "0.7rem" }}>
          <button className="btn sky" disabled={busy || unsuggested === 0} onClick={() => void suggestAll()}>
            {data.info.ai ? `🤖 ${data.info.providerLabel ?? "AI"} 점수 초안` : "📏 점수 초안 (규칙 기반)"} {unsuggested > 0 && `(${unsuggested}명)`}
          </button>
          <button className="btn primary" disabled={busy || pendingApply === 0} onClick={() => void act({ action: "applySuggestions" })}>
            ✅ 초안 일괄 확정 {pendingApply > 0 && `(${pendingApply}명)`}
          </button>
          <span style={{ flex: 1 }} />
          <button
            className="btn"
            disabled={busy}
            onClick={() => {
              if (confirm("체험학생을 제외한 샘플 학생들이 3차시 활동을 한 것처럼 기록을 만들어요. (아직 시작하지 않은 학생만) 계속할까요?"))
                void act({ action: "simulate" });
            }}
            title="시연용: 채점되지 않은 학생은 초안으로 확정하고, 학생들의 Ellis 활동 기록을 만들어 대시보드를 채웁니다"
          >
            🎬 3차시 시뮬레이션 (시연용)
          </button>
        </div>
        <div className="row">
          {meta.groups.map((g) => (
            <span key={g.id} className="chip" style={{ padding: "0.3rem 0.7rem" }}>
              <Grp g={g.id} /> {g.name} · {bandRange(meta, g.id)} · <b>{counts[g.id]}명</b>
            </span>
          ))}
          {ungrouped > 0 && <span className="chip amber">미정 {ungrouped}명</span>}
        </div>
      </div>

      <div className="card table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>번호</th>
              <th>이름</th>
              <th>초고</th>
              {meta.rubric.map((k) => (
                <th key={k.key} title={k.description}>
                  {k.label}
                </th>
              ))}
              <th>합계</th>
              <th>집단</th>
              {data.hasHistory && <th title="새 초고 루브릭과 이전 과제 이력을 합친 종합 점수">재그룹 종합</th>}
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const scores: Scores | null = edits[r.studentId] ?? r.rubric ?? r.suggested?.rubric ?? null;
              const complete = scores && meta.rubric.every((k) => scores[k.key] !== undefined);
              const total = complete ? meta.rubric.reduce((a, k) => a + (scores![k.key] ?? 0), 0) : null;
              const dirty = Boolean(edits[r.studentId]) || (!r.rubric && Boolean(r.suggested));
              const isOpen = open === r.studentId;
              return (
                <RowFragment key={r.studentId}>
                  <tr>
                    <td>{r.number}</td>
                    <td className="nowrap">
                      <b>{r.name}</b>
                      {r.started && <div className="tiny muted">Ellis 진행 중</div>}
                    </td>
                    <td className="nowrap">
                      {r.draft ? (
                        <span className="small">{r.suggested?.wordCount ?? countWords(r.draft)} words</span>
                      ) : (
                        <span className="small muted">미제출</span>
                      )}{" "}
                      <button className="btn small ghost" onClick={() => setOpen(isOpen ? null : r.studentId)}>
                        {isOpen ? "닫기" : r.draft ? "보기" : "입력"}
                      </button>
                      {r.suggested && !r.rubric && (
                        <div className="tiny muted">
                          {r.suggested.source === "ai" ? "🤖" : "📏"} 초안 {r.suggested.total}점 → {r.suggested.band}
                        </div>
                      )}
                    </td>
                    {meta.rubric.map((k) => (
                      <td key={k.key}>
                        <select
                          className="compact"
                          value={scores?.[k.key] ?? ""}
                          disabled={!r.draft || busy}
                          onChange={(e) =>
                            setEdits((ed) => ({
                              ...ed,
                              [r.studentId]: { ...(scores ?? {}), [k.key]: Number(e.target.value) },
                            }))
                          }
                          style={!r.rubric && scores ? { borderStyle: "dashed", color: "var(--muted)" } : undefined}
                        >
                          <option value="">-</option>
                          {Array.from({ length: meta.rubricMax + 1 }, (_, n) => (
                            <option key={n} value={n}>
                              {n}
                            </option>
                          ))}
                        </select>
                      </td>
                    ))}
                    <td className="nowrap">
                      {total !== null ? (
                        <>
                          <b>{total}</b>
                          <span className="muted small"> → {bandOf(meta, total)}</span>
                        </>
                      ) : (
                        "-"
                      )}
                    </td>
                    <td className="nowrap">
                      <Grp g={r.group} />{" "}
                      <select
                        className="compact"
                        value={r.groupSource === "manual" && r.group ? r.group : "auto"}
                        disabled={!r.rubric || busy}
                        onChange={(e) => void act({ action: "setGroup", studentId: r.studentId, group: e.target.value === "auto" ? null : e.target.value })}
                        title="자동: 점수 기준으로 집단 결정 / A·B·C: 교사가 직접 조정"
                      >
                        <option value="auto">자동{r.regroup.suggestedGroup ? ` (${r.regroup.suggestedGroup})` : ""}</option>
                        {meta.groups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.id} 직접 지정
                          </option>
                        ))}
                      </select>
                      {r.groupSource === "manual" && <div className="tiny muted">교사 조정</div>}
                    </td>
                    {data.hasHistory && (
                      <td className="small nowrap">
                        {r.regroup.composite !== null ? (
                          <>
                            <b>{r.regroup.composite}</b> → {r.regroup.suggestedGroup}
                            <div className="tiny muted">
                              이전 {r.regroup.previousGroups.map((p) => p.group ?? "-").join("·")} · 이력 {r.regroup.historyScore ?? "-"}
                            </div>
                          </>
                        ) : (
                          "-"
                        )}
                      </td>
                    )}
                    <td className="nowrap">
                      {dirty && complete ? (
                        <button className="btn small primary" disabled={busy} onClick={() => void save(r)}>
                          확정
                        </button>
                      ) : r.rubric ? (
                        <span className="chip green">확정</span>
                      ) : null}
                    </td>
                  </tr>
                  {isOpen && (
                    <tr className="expanded">
                      <td colSpan={cols}>
                        <DraftDetail row={r} meta={meta} act={act} busy={busy} />
                      </td>
                    </tr>
                  )}
                </RowFragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

function RowFragment({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

/** 초고 안의 오류(빨강)·한국어 부분(보라) 표시 */
function Marked({ text, spans }: { text: string; spans: { s: string; cls: string; title?: string }[] }) {
  const ranges: { start: number; end: number; cls: string; title?: string }[] = [];
  const lower = text.toLowerCase();
  for (const sp of spans) {
    if (!sp.s) continue;
    let from = 0;
    while (from < lower.length) {
      const i = lower.indexOf(sp.s.toLowerCase(), from);
      if (i < 0) break;
      const end = i + sp.s.length;
      if (!ranges.some((r) => i < r.end && end > r.start)) {
        ranges.push({ start: i, end, cls: sp.cls, title: sp.title });
        break;
      }
      from = i + 1;
    }
  }
  ranges.sort((a, b) => a.start - b.start);
  const out: React.ReactNode[] = [];
  let pos = 0;
  ranges.forEach((r, k) => {
    out.push(text.slice(pos, r.start));
    out.push(
      <span key={k} className={r.cls} title={r.title}>
        {text.slice(r.start, r.end)}
      </span>,
    );
    pos = r.end;
  });
  out.push(text.slice(pos));
  return <>{out}</>;
}

function DraftDetail({ row, meta, act, busy }: { row: Row; meta: Meta; act: Act; busy: boolean }) {
  const [text, setText] = useState(row.draft);
  const sug = row.suggested;
  const spans = [
    ...(sug?.targetErrors ?? []).map((e) => ({ s: e.original, cls: "hl-err", title: `${e.label} → ${e.correction}` })),
    ...(sug?.holes ?? []).map((h) => ({ s: h.korean, cls: "hl-hole", title: h.english ?? undefined })),
  ];
  return (
    <div className="grid2">
      <div>
        {row.draft && (
          <div className="letter" style={{ fontSize: "0.95rem" }}>
            <Marked text={row.draft} spans={spans} />
          </div>
        )}
        {!row.started && (
          <details style={{ marginTop: "0.6rem" }} open={!row.draft}>
            <summary className="small" style={{ cursor: "pointer" }}>
              ✏️ 초고 직접 입력·수정 (종이에 쓴 초고 옮기기)
            </summary>
            <textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} style={{ marginTop: "0.4rem" }} />
            <button className="btn small primary" disabled={busy || !text.trim() || text === row.draft} onClick={() => void act({ action: "saveDraft", studentId: row.studentId, text })}>
              초고 저장
            </button>
          </details>
        )}
      </div>
      <div className="small">
        {!sug ? (
          <div className="row">
            <span className="muted">아직 분석하지 않았어요.</span>
            {row.draft && (
              <button className="btn small sky" disabled={busy} onClick={() => void act({ action: "suggest", studentId: row.studentId })}>
                이 학생 분석
              </button>
            )}
          </div>
        ) : (
          <div className="stack">
            <div className="row">
              <span className="chip">{sug.source === "ai" ? `🤖 ${sug.aiLabel ?? "AI"} 분석` : "📏 규칙 기반 분석"}</span>
              <span className="chip">
                초안 {sug.total}점 → {sug.band}
              </span>
              <button className="btn small ghost" disabled={busy} onClick={() => void act({ action: "suggest", studentId: row.studentId })}>
                다시 분석
              </button>
            </div>
            <div>
              <b>글의 구조</b>
              <ul style={{ margin: "0.2rem 0", paddingLeft: 0, listStyle: "none" }}>
                {meta.structureItems.map((s) => (
                  <li key={s.id}>
                    <span className={sug.structure[s.id as keyof typeof sug.structure] ? "check-ok" : "check-no"}>
                      {sug.structure[s.id as keyof typeof sug.structure] ? "✔" : "✘"}
                    </span>{" "}
                    {s.ko}
                  </li>
                ))}
              </ul>
              {sug.comment && <div className="muted">{sug.comment}</div>}
            </div>
            <div>
              <b>
                <span className="hl-err">target form 오류</span> (Ellis 문법 피드백 대상) {sug.targetErrors.length}개
              </b>
              <ul style={{ margin: "0.2rem 0", paddingLeft: "1.1rem" }}>
                {sug.targetErrors.map((e, i) => (
                  <li key={i}>
                    {e.label}: <s>{e.original}</s> → <b>{e.correction}</b>
                  </li>
                ))}
              </ul>
            </div>
            {sug.holes.length > 0 && (
              <div>
                <b>
                  <span className="hl-hole">한국어로 쓴 부분</span> (Translation 대상)
                </b>
                <ul style={{ margin: "0.2rem 0", paddingLeft: "1.1rem" }}>
                  {sug.holes.map((h, i) => (
                    <li key={i}>
                      {h.korean} → {h.english}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {sug.otherErrors.length > 0 && (
              <div>
                <b>기타 오류</b> <span className="muted">(교사 참고용 · 학생 피드백 대상 아님)</span>
                <ul style={{ margin: "0.2rem 0", paddingLeft: "1.1rem" }}>
                  {sug.otherErrors.map((e, i) => (
                    <li key={i}>
                      <span className="tiny muted">{e.code}</span> <s>{e.original}</s> → {e.correction}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* ============================ 순회지도 대시보드 ============================ */

type Filter = "all" | "help" | "rushed" | "active" | "done" | GroupId;

function LadderView({ ladder, at }: { ladder: Meta["groups"][number]["ladder"]; at: number }) {
  return (
    <span className="ladder">
      {ladder.map((t, i) => (
        <span key={t.id} style={{ display: "contents" }}>
          {i > 0 && <span className="arrow">→</span>}
          <span className={`rung${i < at ? " on" : ""}`} title={t.ko}>
            {t.en.replace(" feedback", "").replace(" request", "")}
          </span>
        </span>
      ))}
    </span>
  );
}

function StudentCard({ r, meta, now }: { r: DashRow; meta: Meta; now: number }) {
  const g = meta.groups.find((x) => x.id === r.group);
  const uptakeTotal = Object.values(r.uptakeCounts).reduce((a, b) => a + b, 0);
  return (
    <div className={`student-card${r.needHelp.length ? " help" : ""}`}>
      <div className="row" style={{ gap: "0.4rem" }}>
        <Grp g={r.group} />
        <span className="name">
          {r.number}. {r.name}
        </span>
        <span style={{ flex: 1 }} />
        <span className={`chip${r.phase === "done" ? " green" : r.phase ? " sky" : ""}`}>{r.phaseLabel}</span>
      </div>

      {r.needHelp.length > 0 && (
        <div className="small" style={{ color: "var(--red)", marginTop: "0.4rem" }}>
          🙋 <b>도움 필요</b>
          {r.needHelp.map((h, i) => (
            <div key={i} className="tiny">
              {h.label}: “{h.sentence}”
            </div>
          ))}
        </div>
      )}

      {r.rushed.length > 0 && (
        <div
          className="small"
          style={{ color: "var(--amber)", marginTop: "0.4rem" }}
          title={`정답 힌트 바로 앞의 고쳐 쓰기 ${meta.hintRush.minStreak}번이 모두 힌트를 받은 뒤 ${meta.hintRush.fastSeconds}초 안에, 글자 ${meta.hintRush.maxChange}개 이하만 바꿔 제출됨`}
        >
          ⚡ <b>힌트 빠르게 넘김</b>
          {r.rushed.map((h, i) => (
            <div key={i} className="tiny">
              {h.label}: “{h.original}”
            </div>
          ))}
        </div>
      )}

      {r.phase === "structure" && r.structure && (
        <div className="small" style={{ marginTop: "0.4rem" }}>
          🧱 구조 힌트 {r.structure.stage}단계 · 부족 {r.structure.failing}개 · 고쳐 쓰기 {r.structure.attempts}회
        </div>
      )}

      {r.current && (
        <div className="small" style={{ marginTop: "0.4rem" }}>
          <div>
            ✏️ <b>{r.current.label}</b> · 힌트 {r.current.hintNo}/{r.current.ladderLen} {r.current.typeKo && `(${r.current.typeKo})`}
          </div>
          {g && r.current.ladderLen === g.ladder.length && <LadderView ladder={g.ladder} at={r.current.hintNo} />}
          <div className="tiny muted" style={{ marginTop: "0.2rem" }}>
            “{r.current.sentence}”
          </div>
        </div>
      )}

      {r.total > 0 && (
        <div style={{ marginTop: "0.45rem" }}>
          <div className="row tiny muted" style={{ justifyContent: "space-between" }}>
            <span>
              문법 {r.fixed}/{r.total} 고침
            </span>
            <span>
              {meta.uptake
                .filter((u) => r.uptakeCounts[u.id] > 0)
                .map((u) => `${u.label} ${r.uptakeCounts[u.id]}`)
                .join(" · ")}
            </span>
          </div>
          {uptakeTotal > 0 && (
            <div className="stackbar" style={{ height: 8, marginTop: 3 }}>
              {meta.uptake.map((u) => (
                <div key={u.id} className={`u-${u.id}`} style={{ width: `${(r.uptakeCounts[u.id] / uptakeTotal) * 100}%` }} />
              ))}
            </div>
          )}
        </div>
      )}

      <div className="row tiny muted" style={{ marginTop: "0.45rem", gap: "0.35rem" }}>
        {r.quiz && <span className="chip violet">퀴즈 {r.quiz.score}/{r.quiz.total}</span>}
        {r.homework && r.phase !== "done" && <span className="chip amber">📚 숙제</span>}
        <span style={{ flex: 1 }} />
        <span>{timeAgo(r.lastActivityAt, now)}</span>
      </div>
    </div>
  );
}

function DashboardTab({ data, act, busy, updatedAt }: { data: UnitData; act: Act; busy: boolean; updatedAt: number }) {
  const { rows, summary, byGroup } = data.dashboard;
  const meta = data.meta;
  const [filter, setFilter] = useState<Filter>("all");
  const uptakeTotal = Object.values(summary.uptake).reduce((a, b) => a + b, 0);
  const maxHint = Math.max(1, ...Object.values(summary.hints));
  const shown = rows.filter((r) => {
    if (filter === "all") return true;
    if (filter === "help") return r.needHelp.length > 0;
    if (filter === "rushed") return r.rushed.length > 0;
    if (filter === "active") return r.phase && r.phase !== "done";
    if (filter === "done") return r.phase === "done";
    return r.group === filter;
  });
  const unfinished = rows.filter((r) => r.phase !== "done").length;

  if (!rows.length) {
    return <div className="card muted">집단이 정해진 학생이 없어요. 먼저 ‘채점 · 집단 구성’ 탭에서 점수를 확정해 주세요.</div>;
  }

  return (
    <>
      {!data.unit.ellisOpen && (
        <div className="notice">Ellis가 아직 닫혀 있어요. 위의 ‘▶ 학생에게 Ellis 열기’를 누르면 학생 화면에서 3차시 피드백이 시작돼요.</div>
      )}
      <div className="row" style={{ marginBottom: "0.8rem", alignItems: "stretch" }}>
        <div className="stat">
          <b>
            {summary.started}/{rows.length}
          </b>
          <span>Ellis 시작</span>
        </div>
        <div className="stat">
          <b>{summary.structure}</b>
          <span>① 구조</span>
        </div>
        <div className="stat">
          <b>{summary.grammar}</b>
          <span>② 문법</span>
        </div>
        <div className="stat">
          <b>{summary.quiz}</b>
          <span>③ 퀴즈</span>
        </div>
        <div className="stat">
          <b>{summary.done}</b>
          <span>완료</span>
        </div>
        <div className={`stat${summary.needHelp ? " alert" : ""}`}>
          <b>{summary.needHelp}</b>
          <span>🙋 도움 필요</span>
        </div>
        <div
          className={`stat${summary.rushed ? " warn" : ""}`}
          title="문장을 거의 바꾸지 않고 빠르게 연속 제출해 정답(Recast) 힌트까지 넘어간 학생 수"
        >
          <b>{summary.rushed}</b>
          <span>⚡ 힌트 빠르게 넘김</span>
        </div>
      </div>

      <div className="grid2">
        <div className="card">
          <h3>Uptake 분포 (학생의 수정 응답)</h3>
          {uptakeTotal === 0 ? (
            <p className="muted small">아직 수정 시도가 없어요.</p>
          ) : (
            <>
              <div className="stackbar">
                {meta.uptake.map((u) => (
                  <div
                    key={u.id}
                    className={`u-${u.id}`}
                    style={{ width: `${(summary.uptake[u.id] / uptakeTotal) * 100}%` }}
                    title={`${u.label} ${summary.uptake[u.id]}`}
                  />
                ))}
              </div>
              <div className="legend">
                {meta.uptake.map((u) => (
                  <span key={u.id}>
                    <i className={`u-${u.id}`} />
                    {u.label} ({u.ko}) <b>{summary.uptake[u.id]}</b>
                  </span>
                ))}
              </div>
            </>
          )}
          <h3 style={{ marginTop: "1rem" }}>제공한 힌트 유형</h3>
          {meta.feedbackTypes.map((t) => (
            <div key={t.id} className="row small" style={{ gap: "0.5rem", marginBottom: "0.2rem" }}>
              <span style={{ width: 150 }}>
                {t.en} <span className="muted tiny">{t.ko}</span>
              </span>
              <div className="progress" style={{ flex: 1, height: 8 }}>
                <div style={{ width: `${(summary.hints[t.id] / maxHint) * 100}%` }} />
              </div>
              <b style={{ width: 28, textAlign: "right" }}>{summary.hints[t.id]}</b>
            </div>
          ))}
        </div>

        <div className="card table-wrap">
          <h3>집단별 맞춤 힌트 효과</h3>
          <table className="table">
            <thead>
              <tr>
                <th>집단</th>
                <th>완료</th>
                <th>고침/오류</th>
                <th title="오류를 고칠 때까지 본 힌트 수 평균">평균 힌트</th>
                <th title="Recast 전 단계에서 스스로 고친 비율 (Full repair)">스스로 고침</th>
                <th>도움</th>
              </tr>
            </thead>
            <tbody>
              {byGroup.map((g) => (
                <tr key={g.group}>
                  <td className="nowrap">
                    <Grp g={g.group} /> {g.name}
                  </td>
                  <td>
                    {g.done}/{g.students}
                  </td>
                  <td>
                    {g.fixed}/{g.items}
                  </td>
                  <td>{g.avgHintsToFix ?? "-"}</td>
                  <td>{g.selfRepairRate === null ? "-" : `${g.selfRepairRate}%`}</td>
                  <td>{g.needHelp}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="small muted" style={{ marginTop: "0.5rem" }}>
            {meta.groups.map((g) => (
              <div key={g.id} className="row" style={{ gap: "0.4rem", marginBottom: "0.25rem" }}>
                <Grp g={g.id} />
                <LadderView ladder={g.ladder} at={0} />
                <span className="tiny">{g.language}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="card-head">
        <h2>학생별 진행 상황</h2>
        <span className="tiny muted">4초마다 자동 새로고침 · {timeAgo(new Date(updatedAt).toISOString())}</span>
        <span className="spacer" />
        <select className="compact" value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
          <option value="all">전체</option>
          <option value="help">🙋 도움 필요</option>
          <option value="rushed">⚡ 힌트 빠르게 넘김</option>
          <option value="active">진행 중</option>
          <option value="done">완료</option>
          {meta.groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.id} {g.name}
            </option>
          ))}
        </select>
        <button
          className="btn small"
          disabled={busy || unfinished === 0}
          onClick={() => {
            if (confirm(`아직 끝내지 못한 ${unfinished}명에게 숙제(남은 수정 + 미니 퀴즈)를 부여할까요?`)) void act({ action: "assignHomework" });
          }}
        >
          📚 미완료 학생 숙제 부여 ({unfinished})
        </button>
      </div>
      <div className="cards">
        {shown.map((r) => (
          <StudentCard key={r.studentId} r={r} meta={meta} now={updatedAt || Date.now()} />
        ))}
      </div>
    </>
  );
}

/* ============================ 모둠 · 여정 ============================ */

function TeamsTab({ data, act, busy, unitId }: { data: UnitData; act: Act; busy: boolean; unitId: string }) {
  const { teams, journeys } = data;
  return (
    <>
      <div className="card">
        <div className="card-head">
          <h2>4차시 이질 모둠 · 피드백 여정 공유</h2>
          <span className="spacer" />
          <button
            className="btn primary"
            disabled={busy || journeys.length === 0}
            onClick={() => {
              if (!teams.length || confirm("모둠을 다시 편성할까요?")) void act({ action: "makeTeams" });
            }}
          >
            👥 {teams.length ? "모둠 다시 편성" : "이질 모둠 자동 편성"}
          </button>
          <Link className="btn" href={`/teacher/units/${unitId}/print`} target="_blank">
            🖨️ 발표용 여정 인쇄
          </Link>
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          A·B·C 학생이 고르게 섞이도록 {journeys.length}명을 모둠으로 나눕니다. 각 학생의 ‘원래 오류 → Ellis에게 받은 피드백 → 고친 결과’를 모둠에서 공유하고, 대표
          학생이 발표해요. 인쇄물에는 집단 정보가 나오지 않아요.
        </p>
      </div>

      {teams.length === 0 && <div className="card muted">아직 모둠이 없어요. ‘이질 모둠 자동 편성’을 눌러 주세요.</div>}

      {teams.map((t) => (
        <div key={t.id} className="card">
          <div className="card-head">
            <h2>{t.name}</h2>
            <div className="row" style={{ gap: "0.3rem" }}>
              {t.members.map((m) => (
                <Grp key={m.studentId} g={m.group} />
              ))}
            </div>
            <span className="spacer" />
            <label className="small row" style={{ gap: "0.3rem" }}>
              🎤 발표자
              <select
                className="compact"
                value={t.presenterId}
                disabled={busy}
                onChange={(e) => void act({ action: "setPresenter", teamId: t.id, studentId: e.target.value })}
              >
                {t.members.map((m) => (
                  <option key={m.studentId} value={m.studentId}>
                    {m.number}. {m.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="notice info small">
            <b>🎤 발표 대본</b>
            <ol style={{ margin: "0.3rem 0 0", paddingLeft: "1.2rem" }}>
              {t.members.map((m, i) => (
                <li key={m.studentId}>{m.summary.startsWith(m.name) ? `${i + 1}번 모둠원(${m.name})${m.summary.slice(m.name.length)}` : m.summary}</li>
              ))}
            </ol>
          </div>
          <div className="cards">
            {t.members.map((m) => (
              <JourneyCard key={m.studentId} journey={m} presenter={m.studentId === t.presenterId} showRush />
            ))}
          </div>
        </div>
      ))}
    </>
  );
}
