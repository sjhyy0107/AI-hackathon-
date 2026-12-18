import Link from "next/link";

const FEATURES = [
  {
    icon: "🧱",
    title: "① 글의 구조 피드백",
    text: "서론 · 본론1 · 본론2 · 결론이 잘 갖춰졌는지, 조언에 근거가 있는지 질문 → 체크리스트 → 문장 틀 순서로 힌트를 줘요.",
  },
  {
    icon: "🎯",
    title: "② target form 문법 피드백",
    text: "should / must / have to 오류를 Ellis 선생님이 단계별 힌트로 알려 줘요. 정답을 바로 알려 주지 않고, 스스로 고쳐 쓰도록 도와줘요.",
  },
  {
    icon: "📝",
    title: "③ 마무리 미니 복습 퀴즈",
    text: "내가 받은 피드백을 바탕으로 만든 3~5문항 퀴즈로 오늘 배운 내용을 복습해요.",
  },
];

const FLOW = [
  { t: "1차시", d: "기후변화·SDGs 도입, 핵심 어휘와 should / must / have to 배우기" },
  { t: "2차시", d: "1980년대로 타임머신 여행! 기후변화 대응을 조언하는 편지 초고 쓰기" },
  { t: "3차시", d: "Ellis 선생님과 구조·문법 단계별 힌트로 고쳐 쓰기 → 복습 퀴즈" },
  { t: "4차시", d: "모둠에서 ‘피드백 여정’ 공유하고 발표하기" },
];

export default function Home() {
  return (
    <main className="container">
      <section className="hero">
        <div className="row" style={{ gap: "0.9rem", marginBottom: "0.6rem" }}>
          <span className="avatar" style={{ width: "3.2rem", height: "3.2rem", fontSize: "1.5rem" }}>
            E
          </span>
          <div>
            <h1 style={{ margin: 0 }}>AI 보조교사 Ellis</h1>
            <div style={{ opacity: 0.85 }}>기후변화 대응 편지 쓰기 · 중학교 2학년 영어 수행평가</div>
          </div>
        </div>
        <p>
          타임머신을 타고 1980년대로! 과거 사람들에게 기후변화 대응을 조언하는 편지를 쓰고, Ellis 선생님의 단계별 힌트를 따라 스스로
          고쳐 써 봐요. (SDG 13 기후변화 대응 · SDG 10 불평등 감소)
        </p>
        <div className="row" style={{ marginTop: "1rem" }}>
          <Link href="/student" className="btn big" style={{ background: "#fff", color: "#14532d", borderColor: "#fff" }}>
            🎒 학생으로 시작하기
          </Link>
          <Link href="/teacher" className="btn big" style={{ background: "transparent", color: "#fff", borderColor: "#d1fae5" }}>
            🧑‍🏫 교사 화면
          </Link>
        </div>
      </section>

      <section className="grid3">
        {FEATURES.map((f) => (
          <div key={f.title} className="card feature">
            <span className="icon">{f.icon}</span>
            <div>
              <h3>{f.title}</h3>
              <p className="muted small" style={{ margin: 0 }}>
                {f.text}
              </p>
            </div>
          </div>
        ))}
      </section>

      <section className="card">
        <h2>4차시 수업 흐름</h2>
        <div className="grid2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
          {FLOW.map((f) => (
            <div key={f.t} className="card soft" style={{ margin: 0 }}>
              <b>{f.t}</b>
              <div className="small">{f.d}</div>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
