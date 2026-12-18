"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { teacherUnit } from "@/lib/service";
import { api } from "./client";
import JourneyCard from "./JourneyCard";

type UnitData = Awaited<ReturnType<typeof teacherUnit>>;

/** 4차시 모둠 공유·발표용 인쇄물 (집단 정보 없음) */
export default function PrintJourneys({ unitId }: { unitId: string }) {
  const [data, setData] = useState<UnitData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<UnitData>(`/api/teacher/units/${encodeURIComponent(unitId)}`)
      .then(setData)
      .catch((e: Error) => setError(e.message));
  }, [unitId]);

  if (error) return <div className="flash error">{error}</div>;
  if (!data) return <p className="muted">불러오는 중…</p>;

  const strip = <T extends { group?: unknown }>({ group: _g, ...rest }: T) => rest;
  const teams = data.teams.length
    ? data.teams.map((t) => ({ name: t.name, presenterId: t.presenterId, members: t.members.map(strip) }))
    : [{ name: "전체 학생", presenterId: "", members: data.journeys.map(strip) }];

  return (
    <>
      <div className="card-head no-print">
        <Link href={`/teacher/units/${unitId}?tab=teams`} className="btn small ghost">
          ← 모둠 화면
        </Link>
        <span className="spacer" />
        {!data.teams.length && <span className="small muted">모둠을 편성하지 않아 전체 학생을 출력합니다.</span>}
        <button className="btn primary" onClick={() => window.print()}>
          🖨️ 인쇄하기
        </button>
      </div>
      {teams.map((t) => (
        <section key={t.name} className="print-team">
          <h1 style={{ fontSize: "1.3rem", marginBottom: "0.2rem" }}>
            {t.name} · Ellis 피드백 여정 공유
          </h1>
          <p className="small muted" style={{ marginTop: 0 }}>
            {data.unit.title} — 내가 어떤 점이 부족했고, Ellis에게 어떤 피드백을 받아 어떻게 고쳤는지 모둠원과 나눠 보세요.
          </p>
          <div className="notice info small">
            <b>🎤 발표 문장 예시</b>
            <ol style={{ margin: "0.3rem 0 0", paddingLeft: "1.2rem" }}>
              {t.members.map((m, i) => (
                <li key={m.studentId}>{m.summary.startsWith(m.name) ? `${i + 1}번 모둠원(${m.name})${m.summary.slice(m.name.length)}` : m.summary}</li>
              ))}
            </ol>
          </div>
          <div className="cards">
            {t.members.map((m) => (
              <JourneyCard key={m.studentId} journey={m} presenter={m.studentId === t.presenterId} />
            ))}
          </div>
        </section>
      ))}
    </>
  );
}
