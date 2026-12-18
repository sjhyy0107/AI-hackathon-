"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, FlashBox, post, useFlash } from "./client";

type Brief = { id: string; classId: string; number: number; name: string };
type AuthInfo = { student: Brief | null; quick: Brief[]; info: { ai: boolean } };

export default function StudentLogin() {
  const router = useRouter();
  const [auth, setAuth] = useState<AuthInfo | null>(null);
  const [classId, setClassId] = useState("2-1");
  const [number, setNumber] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [flash, showFlash] = useFlash();

  useEffect(() => {
    api<AuthInfo>("/api/auth")
      .then(setAuth)
      .catch((e: Error) => showFlash(e.message, true));
  }, [showFlash]);

  async function login(payload: Record<string, unknown>) {
    setBusy(true);
    try {
      await post("/api/auth", { role: "student", ...payload });
      router.push("/student/units");
    } catch (e) {
      showFlash((e as Error).message, true);
      setBusy(false);
    }
  }

  async function logout() {
    await api("/api/auth?role=student", { method: "DELETE" });
    setAuth((a) => (a ? { ...a, student: null } : a));
  }

  return (
    <>
      <div className="card">
        <div className="row" style={{ marginBottom: "0.8rem" }}>
          <span className="avatar">E</span>
          <div>
            <h1 style={{ margin: 0, fontSize: "1.35rem" }}>Ellis 선생님과 글쓰기</h1>
            <div className="muted small">반, 번호, 이름을 입력하고 들어오세요.</div>
          </div>
        </div>

        {auth?.student && (
          <div className="notice good row">
            <span>
              {auth.student.classId}반 {auth.student.number}번 <b>{auth.student.name}</b> 학생으로 로그인되어 있어요.
            </span>
            <span style={{ flex: 1 }} />
            <button className="btn primary small" onClick={() => router.push("/student/units")}>
              계속하기 →
            </button>
            <button className="btn small" onClick={logout}>
              로그아웃
            </button>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void login({ classId, number, name });
          }}
        >
          <div className="row" style={{ alignItems: "flex-start" }}>
            <label className="field" style={{ flex: 1 }}>
              <span>반</span>
              <input type="text" value={classId} onChange={(e) => setClassId(e.target.value)} placeholder="예: 2-1" required />
            </label>
            <label className="field" style={{ width: "6rem" }}>
              <span>번호</span>
              <input type="number" min={1} value={number} onChange={(e) => setNumber(e.target.value)} required />
            </label>
          </div>
          <label className="field">
            <span>이름</span>
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 김하늘" required />
          </label>
          <button className="btn primary big" style={{ width: "100%" }} disabled={busy}>
            들어가기
          </button>
        </form>
      </div>

      {auth && auth.quick.length > 0 && (
        <div className="card soft">
          <h3>⚡ 시연용 빠른 로그인</h3>
          <p className="muted small">교사 암호(TEACHER_PASSCODE)가 없는 데모 모드에서만 보여요.</p>
          <div className="row">
            {auth.quick.map((s) => (
              <button key={s.id} className="btn small" disabled={busy} onClick={() => void login({ studentId: s.id })}>
                {s.number}. {s.name}
              </button>
            ))}
          </div>
        </div>
      )}
      <FlashBox flash={flash} />
    </>
  );
}
