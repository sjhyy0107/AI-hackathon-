import type { Journey } from "@/lib/grouping";
import { Highlight } from "./client";

const STATUS_ICON: Record<string, string> = { fixed: "✅", needs_help: "🙋", active: "✏️", pending: "⏳" };

/** 학생별 ‘피드백 여정’ — 원래 오류 → 받은 피드백 → 수정 결과 (집단/수준 정보 없음) */
export default function JourneyCard({
  journey,
  presenter = false,
  showMessages = false,
  title,
}: {
  journey: Journey;
  presenter?: boolean;
  showMessages?: boolean;
  title?: string;
}) {
  const st = journey.structure;
  return (
    <div className="student-card">
      <div className="row">
        <span className="name">{title ?? `${journey.number}. ${journey.name}`}</span>
        {presenter && <span className="chip amber">🎤 발표자</span>}
        <span style={{ flex: 1 }} />
        <span className="chip">{journey.status}</span>
        {journey.quiz && (
          <span className="chip violet">
            퀴즈 {journey.quiz.score}/{journey.quiz.total}
          </span>
        )}
      </div>

      {st.initiallyMissing.length > 0 && (
        <div className="journey-step small">
          <b>🧱 글의 구조</b>
          <div>처음에 부족했던 점: {st.initiallyMissing.join(", ")}</div>
          {st.fixed.length > 0 && <div>✅ 보완: {st.fixed.join(", ")}</div>}
          {st.stillMissing.length > 0 && <div className="muted">더 다듬을 점: {st.stillMissing.join(", ")}</div>}
        </div>
      )}

      {journey.steps.length === 0 && (
        <div className="small muted" style={{ marginTop: "0.5rem" }}>
          {journey.grammarReached ? "should / must / have to를 정확하게 써서 고칠 오류가 없었어요." : "아직 문법 피드백 단계 전이에요."}
        </div>
      )}

      {journey.steps.map((s) => (
        <div key={s.itemId} className="journey-step small">
          <div className="row" style={{ gap: "0.4rem" }}>
            <b>
              {STATUS_ICON[s.status] ?? "•"} {s.label}
            </b>
            {s.uptakeKo && <span className="chip green">{s.uptakeKo}</span>}
          </div>
          <div>
            ✍️ 처음 쓴 문장: <Highlight text={s.originalSentence} focus={s.original} />
          </div>
          <div>
            💬 받은 피드백: <b>{s.hints.map((h) => h.typeKo).join(" → ") || "힌트 없이 스스로"}</b>
          </div>
          {showMessages && s.hints.length > 0 && (
            <ol className="muted" style={{ margin: "0.2rem 0", paddingLeft: "1.2rem" }}>
              {s.hints.map((h, i) => (
                <li key={i} className="pre">
                  <span className="chip">{h.typeKo}</span> {h.message}
                </li>
              ))}
            </ol>
          )}
          {s.status === "fixed" ? (
            <div>
              ✅ 고친 문장: <b>{s.finalSentence}</b>
            </div>
          ) : s.status === "needs_help" ? (
            <div style={{ color: "var(--red)" }}>🙋 선생님과 함께 고치는 중</div>
          ) : (
            <div className="muted">아직 고치는 중</div>
          )}
        </div>
      ))}

      <div className="notice info small" style={{ margin: "0.6rem 0 0" }}>
        🎤 {journey.summary}
      </div>
    </div>
  );
}
