"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { FlashBox, post, useFlash } from "./client";

export default function TeacherGate() {
  const router = useRouter();
  const [passcode, setPasscode] = useState("");
  const [busy, setBusy] = useState(false);
  const [flash, showFlash] = useFlash();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await post("/api/auth", { role: "teacher", passcode });
      router.refresh();
    } catch (err) {
      showFlash((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card narrow" style={{ margin: "2rem auto" }}>
      <h1 style={{ fontSize: "1.3rem" }}>🧑‍🏫 교사 로그인</h1>
      <p className="muted small">교사 암호(TEACHER_PASSCODE)를 입력하세요.</p>
      <form onSubmit={submit}>
        <label className="field">
          <span>교사 암호</span>
          <input type="password" value={passcode} onChange={(e) => setPasscode(e.target.value)} autoFocus required />
        </label>
        <button className="btn primary" disabled={busy} style={{ width: "100%" }}>
          들어가기
        </button>
      </form>
      <FlashBox flash={flash} />
    </div>
  );
}
