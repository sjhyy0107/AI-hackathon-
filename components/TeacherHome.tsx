"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { AppInfo, teacherOverview } from "@/lib/service";
import { api, FlashBox, post, useFlash } from "./client";

type Overview = Awaited<ReturnType<typeof teacherOverview>>;

export function InfoChips({ info }: { info: AppInfo }) {
  return (
    <>
      <div className="row">
        {info.ai ? (
          <span className="chip green">
            🤖 {info.providerLabel ?? "AI"} · {info.model}
          </span>
        ) : (
          <span className="chip amber">🧪 데모 모드 (규칙 기반)</span>
        )}
        <span className="chip sky">💾 {{ file: "로컬 파일", tmp: "임시 저장소", postgres: "Postgres" }[info.storage] ?? info.storage}</span>
        {info.passcodeRequired && <span className="chip">🔒 교사 암호 사용</span>}
      </div>
      {info.warnings.length > 0 && (
        <ul className="muted tiny" style={{ margin: "0.4rem 0 0", paddingLeft: "1.1rem" }}>
          {info.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function TeacherHome({ design }: { design: React.ReactNode }) {
  const router = useRouter();
  const [data, setData] = useState<Overview | null>(null);
  const [busy, setBusy] = useState(false);
  const [flash, showFlash] = useFlash();
  const [template, setTemplate] = useState(0);
  const [title, setTitle] = useState("");
  const [fillSamples, setFillSamples] = useState(true);
  const [classId, setClassId] = useState("2-1");
  const [lines, setLines] = useState("");

  const load = useCallback(async () => {
    try {
      setData(await api<Overview>("/api/teacher"));
    } catch (e) {
      showFlash((e as Error).message, true);
    }
  }, [showFlash]);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(body: Record<string, unknown>) {
    setBusy(true);
    try {
      const r = await post<{ message?: string; unitId?: string }>("/api/teacher", body);
      if (r.message) showFlash(r.message);
      await load();
      return r;
    } catch (e) {
      showFlash((e as Error).message, true);
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await api("/api/auth?role=teacher", { method: "DELETE" });
    router.refresh();
  }

  if (!data) return <p className="muted">불러오는 중…</p>;

  return (
    <>
      <div className="card-head">
        <h1 style={{ margin: 0 }}>🧑‍🏫 교사 화면</h1>
        <span className="spacer" />
        <Link href="/teacher/history" className="btn small">
          📈 이력 · 다음 과제 재그룹
        </Link>
        {data.info.passcodeRequired && (
          <button className="btn small" onClick={logout}>
            로그아웃
          </button>
        )}
      </div>
      <div className="card soft">
        <InfoChips info={data.info} />
      </div>

      <h2>과제</h2>
      <div className="cards" style={{ marginBottom: "1rem" }}>
        {data.units.map((u) => {
          const c = u.counts;
          return (
            <div key={u.id} className="card" style={{ margin: 0 }}>
              <div className="row">
                <span className="chip green">과제 {u.order}</span>
                {u.ellisOpen ? <span className="chip sky">Ellis 열림</span> : <span className="chip">Ellis 닫힘</span>}
                {c.needHelp > 0 && <span className="chip red">🙋 {c.needHelp}</span>}
              </div>
              <h3 style={{ margin: "0.5rem 0" }}>{u.title}</h3>
              <div className="small muted" style={{ marginBottom: "0.6rem" }}>
                초고 {c.drafts}/{c.students} · 채점 {c.scored} · 집단 {c.grouped} · 시작 {c.started} · 완료 {c.done}
                {c.homework > 0 && ` · 숙제 ${c.homework}`}
              </div>
              <div className="row">
                <Link className="btn small primary" href={`/teacher/units/${u.id}?tab=scoring`}>
                  📝 채점·집단
                </Link>
                <Link className="btn small" href={`/teacher/units/${u.id}?tab=dashboard`}>
                  📊 순회지도
                </Link>
                <Link className="btn small" href={`/teacher/units/${u.id}?tab=teams`}>
                  👥 모둠·여정
                </Link>
              </div>
            </div>
          );
        })}

        <form
          className="card"
          style={{ margin: 0, borderStyle: "dashed" }}
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await act({ action: "createUnit", template, title, fillSamples });
            if (r?.unitId) router.push(`/teacher/units/${r.unitId}?tab=scoring`);
          }}
        >
          <h3>➕ 새 과제 만들기</h3>
          <label className="field">
            <span>과제 틀</span>
            <select value={template} onChange={(e) => setTemplate(Number(e.target.value))}>
              {data.templates.map((t) => (
                <option key={t.index} value={t.index}>
                  {t.title}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>제목 (비우면 과제 틀 제목)</span>
            <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="row small" style={{ marginBottom: "0.6rem" }}>
            <input type="checkbox" checked={fillSamples} onChange={(e) => setFillSamples(e.target.checked)} style={{ width: "auto" }} />
            샘플 학생 초고 자동 입력 (시연용)
          </label>
          <button className="btn primary small" disabled={busy}>
            만들기
          </button>
        </form>
      </div>

      <div className="grid2">
        <div className="card">
          <div className="card-head">
            <h2>학생 명단</h2>
            <span className="chip">{data.students.length}명</span>
          </div>
          <div className="table-wrap" style={{ maxHeight: 360, overflowY: "auto" }}>
            <table className="table">
              <thead>
                <tr>
                  <th>반</th>
                  <th>번호</th>
                  <th>이름</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.students.map((s) => (
                  <tr key={s.id}>
                    <td>{s.classId}</td>
                    <td>{s.number}</td>
                    <td>{s.name}</td>
                    <td className="right">
                      <button
                        className="btn small danger"
                        disabled={busy}
                        onClick={() => {
                          if (confirm(`${s.name} 학생과 기록을 삭제할까요?`)) void act({ action: "removeStudent", studentId: s.id });
                        }}
                      >
                        삭제
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div>
          <form
            className="card"
            onSubmit={async (e) => {
              e.preventDefault();
              const r = await act({ action: "addStudents", classId, lines });
              if (r) setLines("");
            }}
          >
            <h3>학생 추가</h3>
            <label className="field">
              <span>반</span>
              <input type="text" value={classId} onChange={(e) => setClassId(e.target.value)} />
            </label>
            <label className="field">
              <span>번호 이름 (한 줄에 한 명)</span>
              <textarea rows={4} value={lines} onChange={(e) => setLines(e.target.value)} placeholder={"13 홍길동\n14 김철수"} />
            </label>
            <button className="btn primary small" disabled={busy || !lines.trim()}>
              추가
            </button>
          </form>
          <div className="card">
            <h3>시연 데이터</h3>
            <p className="muted small">샘플 반(2-1) 12명과 1980년대 편지 과제·초고로 되돌립니다. 모든 기록이 지워져요.</p>
            <button
              className="btn danger small"
              disabled={busy}
              onClick={() => {
                if (confirm("모든 기록을 지우고 시연용 처음 상태로 되돌릴까요?")) void act({ action: "reset" });
              }}
            >
              ↺ 처음 상태로 되돌리기
            </button>
          </div>
        </div>
      </div>

      {design}
      <FlashBox flash={flash} />
    </>
  );
}
