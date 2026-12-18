import {
  FEEDBACK_TYPES,
  GROUP_BANDS,
  GROUP_ORDER,
  GROUPS,
  LESSON_PLAN,
  REGROUP,
  REMOVED_FEEDBACK_TYPES,
  RUBRIC,
  RUBRIC_KEYS,
  RUBRIC_MAX,
  TARGET_FORMS,
  UPTAKE,
  type FeedbackTypeId,
  type GroupId,
  type TargetCode,
  type UptakeId,
} from "@/lib/ellis-config";

const LANG_KO = { ko: "한국어 위주", en: "영어 위주", bilingual: "한국어 + 영어 병행" } as const;

function bandText(g: GroupId): string {
  const i = GROUP_BANDS.findIndex((b) => b.group === g);
  const min = GROUP_BANDS[i].min;
  const max = i === 0 ? RUBRIC_KEYS.length * RUBRIC_MAX : GROUP_BANDS[i - 1].min - 1;
  return `${min}~${max}점`;
}

function Ladder({ ids }: { ids: readonly FeedbackTypeId[] }) {
  return (
    <span className="ladder">
      {ids.map((t, i) => (
        <span key={t} style={{ display: "contents" }}>
          {i > 0 && <span className="arrow">→</span>}
          <span className="rung" title={FEEDBACK_TYPES[t].description}>
            {FEEDBACK_TYPES[t].label}
          </span>
        </span>
      ))}
    </span>
  );
}

/** 교사 화면 전용: 설정 파일(lib/ellis-config.ts)에 정의된 피드백 설계 요약 */
export default function FeedbackDesign() {
  return (
    <details className="card" open={false}>
      <summary style={{ cursor: "pointer" }}>
        <b>📐 Ellis 피드백 설계 보기</b> <span className="muted small">— 유형 · 집단별 힌트 사다리 · uptake · target form · 루브릭 (lib/ellis-config.ts에서 수정)</span>
      </summary>

      <div className="stack" style={{ marginTop: "1rem" }}>
        <section>
          <h3>4차시 수업 흐름</h3>
          <ol className="small" style={{ margin: 0, paddingLeft: "1.2rem" }}>
            {LESSON_PLAN.map((l) => (
              <li key={l.lesson}>
                <b>{l.title}</b> — {l.detail}
              </li>
            ))}
          </ol>
        </section>

        <section>
          <h3>교정 피드백 유형 (6종, 암시 → 명시)</h3>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>유형</th>
                  <th>명시성</th>
                  <th>설명</th>
                </tr>
              </thead>
              <tbody>
                {(Object.keys(FEEDBACK_TYPES) as FeedbackTypeId[]).map((id) => (
                  <tr key={id}>
                    <td className="nowrap">
                      <b>{FEEDBACK_TYPES[id].label}</b>
                      <div className="muted tiny">{FEEDBACK_TYPES[id].ko}</div>
                    </td>
                    <td>{"●".repeat(FEEDBACK_TYPES[id].explicitness)}</td>
                    <td className="small">{FEEDBACK_TYPES[id].description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">앱 특성상 제외: {REMOVED_FEEDBACK_TYPES.join(", ")}</p>
        </section>

        <section>
          <h3>집단별 단계 힌트 사다리 (학생이 고쳐 쓸 때마다 다음 단계 공개)</h3>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>집단</th>
                  <th>루브릭</th>
                  <th>피드백 언어</th>
                  <th>target form 오류</th>
                  <th>한국어로 쓴 부분(hole)</th>
                </tr>
              </thead>
              <tbody>
                {GROUP_ORDER.map((g) => (
                  <tr key={g}>
                    <td className="nowrap">
                      <span className={`grp ${g}`}>{g}</span> {GROUPS[g].name}
                    </td>
                    <td className="nowrap">{bandText(g)}</td>
                    <td className="nowrap">{LANG_KO[GROUPS[g].language]}</td>
                    <td>
                      <Ladder ids={GROUPS[g].ladder} />
                    </td>
                    <td>
                      <Ladder ids={GROUPS[g].holeLadder} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">
            마지막 Recast 뒤에도 학생이 직접 고쳐 써야 하며(self-repair), 그래도 고치지 못하면 대시보드에 ‘🙋 도움 필요’로 표시됩니다.
          </p>
        </section>

        <section className="grid2">
          <div>
            <h3>Uptake 분류</h3>
            <ul className="small" style={{ margin: 0, paddingLeft: "1.2rem" }}>
              {(Object.keys(UPTAKE) as UptakeId[]).map((u) => (
                <li key={u}>
                  <i className={`u-${u}`} style={{ display: "inline-block", width: 10, height: 10, borderRadius: 3, marginRight: 4 }} />
                  <b>{UPTAKE[u].label}</b> ({UPTAKE[u].ko}) — {UPTAKE[u].description}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3>Target form (focused)</h3>
            <ul className="small" style={{ margin: 0, paddingLeft: "1.2rem" }}>
              {(Object.keys(TARGET_FORMS) as TargetCode[]).map((c) => (
                <li key={c}>
                  <b>{TARGET_FORMS[c].label}</b> — {TARGET_FORMS[c].ruleKo}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="grid2">
          <div>
            <h3>루브릭 (4영역 × {RUBRIC_MAX}점 = {RUBRIC_KEYS.length * RUBRIC_MAX}점)</h3>
            <ul className="small" style={{ margin: 0, paddingLeft: "1.2rem" }}>
              {RUBRIC_KEYS.map((k) => (
                <li key={k}>
                  <b>{RUBRIC[k].label}</b> — {RUBRIC[k].description}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3>다음 과제 재그룹</h3>
            <p className="small" style={{ margin: 0 }}>
              종합 점수 = 새 초고 루브릭 × {REGROUP.rubricWeight} + 이전 과제 이력 점수 × {REGROUP.historyWeight}
              <br />
              이력 점수(20점) = 20 × ({REGROUP.successWeight} × 수정 성공률 + {REGROUP.independenceWeight} × 힌트 독립성), 최근 {REGROUP.window}개 과제 평균
              <br />
              <span className="muted">힌트 독립성: 적은 힌트로 고칠수록 높음(도움 필요 = 0). 같은 절대 기준으로 A/B/C를 제안하고 교사가 확정합니다.</span>
            </p>
          </div>
        </section>
      </div>
    </details>
  );
}
