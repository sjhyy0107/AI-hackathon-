"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, ApiError, FlashBox, useFlash } from "./client";

type Home = {
  student: { name: string; number: number; classId: string };
  units: { id: string; order: number; title: string; status: string; homework: boolean; done: boolean }[];
};

export default function StudentHome() {
  const router = useRouter();
  const [home, setHome] = useState<Home | null>(null);
  const [flash, showFlash] = useFlash();

  useEffect(() => {
    api<Home>("/api/student")
      .then(setHome)
      .catch((e: Error) => {
        if (e instanceof ApiError && e.status === 401) router.replace("/student");
        else showFlash(e.message, true);
      });
  }, [router, showFlash]);

  async function logout() {
    await api("/api/auth?role=student", { method: "DELETE" });
    router.replace("/student");
  }

  if (!home) return <p className="muted">불러오는 중…</p>;
  return (
    <>
      <div className="card-head">
        <span className="avatar">E</span>
        <div>
          <h1 style={{ margin: 0, fontSize: "1.3rem" }}>{home.student.name} 학생, 반가워요!</h1>
          <div className="muted small">
            {home.student.classId}반 {home.student.number}번
          </div>
        </div>
        <span className="spacer" />
        <button className="btn small" onClick={logout}>
          로그아웃
        </button>
      </div>

      {home.units.length === 0 && <div className="card muted">아직 과제가 없어요.</div>}
      {home.units.map((u) => (
        <Link key={u.id} href={`/student/units/${u.id}`} className="card" style={{ display: "block", color: "inherit" }}>
          <div className="row">
            <span className="chip green">과제 {u.order}</span>
            {u.homework && <span className="chip amber">📚 숙제</span>}
            {u.done && <span className="chip sky">완료</span>}
          </div>
          <h2 style={{ margin: "0.4rem 0 0.2rem" }}>{u.title}</h2>
          <div className="row">
            <span className="muted">{u.status}</span>
            <span style={{ flex: 1 }} />
            <span className="btn primary small">들어가기 →</span>
          </div>
        </Link>
      ))}
      <FlashBox flash={flash} />
    </>
  );
}
