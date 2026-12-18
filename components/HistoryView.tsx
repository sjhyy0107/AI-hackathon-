"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { teacherHistory } from "@/lib/service";
import { api } from "./client";

type History = Awaited<ReturnType<typeof teacherHistory>>;

const pct = (n: number) => `${Math.round(n * 100)}%`;

export default function HistoryView() {
  const [data, setData] = useState<History | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<History>("/api/teacher/history")
      .then(setData)
      .catch((e: Error) => setError(e.message));
  }, []);

  if (error) return <div className="flash error">{error}</div>;
  if (!data) return <p className="muted">불러오는 중…</p>;

  const w = data.weights;
  const latest = data.units[data.units.length - 1];
  const hasPrev = data.units.length > 1;

  return (
    <>
      <div className="card-head">
        <Link href="/teacher" className="btn small ghost">
          ← 교사 화면
        </Link>
        <h1 style={{ margin: 0, fontSize: "1.3rem" }}>📈 학생 이력 · 다음 과제 재그룹</h1>
      </div>

      <div className="card soft small">
        <b>순환 구조</b>: 과제마다 초고 루브릭으로 집단을 정하고, Ellis와의 상호작용 이력(수정 성공률·힌트 독립성)을 다음 과제 집단 구성에 반영합니다.
        <ul style={{ margin: "0.4rem 0 0", paddingLeft: "1.2rem" }}>
          <li>
            이력 점수(20점) = 20 × ({w.successWeight} × 수정 성공률 + {w.independenceWeight} × 힌트 독립성)
          </li>
          <li>힌트 독립성 = 1 − (고칠 때까지 본 힌트 수 − 1) ÷ 사다리 길이 (도움 필요 = 0)</li>
          <li>
            종합 = 새 초고 루브릭 × {w.rubricWeight} + 최근 {w.window}개 과제 이력 평균 × {w.historyWeight} → 같은 절대 기준(
            {data.meta.bands.map((b) => `${b.group} ≥ ${b.min}`).join(", ")})으로 제안
          </li>
          <li>제안은 참고용이며, 과제의 ‘채점 · 집단 구성’ 탭에서 교사가 최종 확정·조정합니다.</li>
        </ul>
      </div>

      {!hasPrev && (
        <div className="notice info">
          아직 과제가 하나뿐이에요. 교사 화면에서 <b>새 과제</b>를 만들면, 새 초고 점수와 이번 과제의 Ellis 이력을 합쳐 다음 집단을 제안해요.
        </div>
      )}

      <div className="card table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>번호</th>
              <th>이름</th>
              {data.units.map((u) => (
                <th key={u.id}>
                  <Link href={`/teacher/units/${u.id}?tab=scoring`}>과제 {u.order}</Link>
                  <div className="tiny muted" style={{ fontWeight: 400 }}>
                    {u.title}
                  </div>
                </th>
              ))}
              {latest && (
                <th>
                  과제 {latest.order} 집단 제안
                  <div className="tiny muted" style={{ fontWeight: 400 }}>
                    루브릭 + 이전 이력
                  </div>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r) => (
              <tr key={r.studentId}>
                <td>{r.number}</td>
                <td className="nowrap">
                  <b>{r.name}</b>
                </td>
                {r.perUnit.map((p) => (
                  <td key={p.unitId} className="small">
                    <div className="row" style={{ gap: "0.3rem" }}>
                      <span className={`grp ${p.group ?? "none"}`}>{p.group ?? "-"}</span>
                      {p.rubricTotal !== null && <span>루브릭 {p.rubricTotal}</span>}
                    </div>
                    {p.history ? (
                      <div className="tiny muted" style={{ marginTop: "0.2rem" }}>
                        이력 <b style={{ color: "var(--ink)" }}>{p.history.score20}</b> · 고침 {p.history.fixed}/{p.history.items} ({pct(p.history.successRate)}) · 독립성{" "}
                        {pct(p.history.independence)}
                        {p.history.needHelp > 0 && ` · 도움 ${p.history.needHelp}`}
                        {p.history.quizTotal
                          ? p.history.quizScore != null
                            ? ` · 퀴즈 ${p.history.quizScore}/${p.history.quizTotal}`
                            : " · 퀴즈 미제출"
                          : ""}
                      </div>
                    ) : (
                      <div className="tiny muted">{p.status}</div>
                    )}
                  </td>
                ))}
                {latest && (
                  <td className="small nowrap">
                    {r.next?.suggestedGroup ? (
                      <>
                        <span className={`grp ${r.next.suggestedGroup}`}>{r.next.suggestedGroup}</span> <b>{r.next.composite}</b>
                        <div className="tiny muted">
                          루브릭 {r.next.rubricTotal ?? "-"} · 이력 {r.next.historyScore ?? "없음"}
                        </div>
                      </>
                    ) : (
                      <span className="muted">초고 채점 전</span>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
