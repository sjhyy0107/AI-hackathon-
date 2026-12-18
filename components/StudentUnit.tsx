"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { StudentView } from "@/lib/service";
import { sentenceKey } from "@/lib/sentence-key";
import { api, ApiError, countWords, FlashBox, Highlight, post, useFlash } from "./client";
import JourneyCard from "./JourneyCard";

type WriteView = Extract<StudentView, { stage: "write" }>;
type WaitView = Extract<StudentView, { stage: "waiting" }>;
type EllisView = Exclude<StudentView, WriteView | WaitView>;
type Grammar = NonNullable<EllisView["grammar"]>;
type GItem = Grammar["items"][number];
type Hint = GItem["hints"][number];
type ActionResult = { view: StudentView; message?: string; ok?: boolean };
type Act = (body: Record<string, unknown>, opts?: { flash?: boolean }) => Promise<ActionResult | null>;
type Note = { text: string; ok: boolean } | null;

const STEPS = ["✏️ 초고", "① 글의 구조", "② 문법", "③ 복습 퀴즈", "🎉 완료"];
const STEP_INDEX: Record<StudentView["stage"], number> = { write: 0, waiting: 0, structure: 1, grammar: 2, quiz: 3, done: 4 };

export default function StudentUnit({ unitId }: { unitId: string }) {
  const router = useRouter();
  const url = `/api/student/units/${encodeURIComponent(unitId)}`;
  const [view, setView] = useState<StudentView | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const [flash, showFlash, clearFlash] = useFlash();

  const load = useCallback(
    async (quiet = false) => {
      try {
        setView(await api<StudentView>(url));
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) router.replace("/student");
        else if (!quiet) showFlash((e as Error).message, true);
      }
    },
    [url, router, showFlash],
  );

  useEffect(() => {
    void load();
  }, [load]);

  // 선생님이 채점·Ellis 열기를 하면 자동으로 다음 화면으로 넘어가도록 가볍게 확인
  const waiting = view?.stage === "waiting" || (view?.stage === "write" && view.submitted);
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => void load(true), 5000);
    return () => clearInterval(t);
  }, [waiting, load]);

  const stage = view?.stage;
  useEffect(() => {
    setNote(null);
    clearFlash();
  }, [stage, clearFlash]);

  const act: Act = useCallback(
    async (body, opts) => {
      setBusy(true);
      try {
        const r = await post<ActionResult>(url, body);
        setView(r.view);
        if (r.message) {
          if (opts?.flash === false) setNote({ text: r.message, ok: Boolean(r.ok) });
          else showFlash(r.message);
        }
        return r;
      } catch (e) {
        showFlash((e as Error).message, true);
        return null;
      } finally {
        setBusy(false);
      }
    },
    [url, showFlash],
  );

  if (!view) return <p className="muted">불러오는 중…</p>;

  return (
    <>
      <div className="card-head no-print">
        <Link href="/student/units" className="btn small ghost">
          ← 과제 목록
        </Link>
        <h1 style={{ margin: 0, fontSize: "1.25rem" }}>{view.unit.title}</h1>
        <span className="spacer" />
        <span className="chip green">
          {view.student.classId}반 {view.student.number}번 {view.student.name}
        </span>
      </div>

      <div className="stepper">
        {STEPS.map((s, i) => (
          <div key={s} className={`step${i < STEP_INDEX[view.stage] ? " done" : ""}${i === STEP_INDEX[view.stage] ? " current" : ""}`}>
            {s}
          </div>
        ))}
      </div>

      {view.homework && view.stage !== "done" && (
        <div className="notice">📚 숙제예요! 남은 문장을 Ellis 선생님과 고쳐 쓰고, 마지막에 미니 복습 퀴즈까지 풀어 주세요.</div>
      )}

      {view.stage === "write" && <WriteStage key="write" view={view} act={act} busy={busy} />}
      {view.stage === "waiting" && <WaitingStage view={view} />}
      {view.stage === "structure" && <StructureStage view={view} act={act} busy={busy} />}
      {view.stage === "grammar" && <GrammarStage view={view} act={act} busy={busy} note={note} />}
      {view.stage === "quiz" && <QuizStage view={view} act={act} busy={busy} />}
      {view.stage === "done" && <DoneStage view={view} />}

      <FlashBox flash={flash} />
    </>
  );
}

/* ------------------------------ 공통 ------------------------------ */

function Ellis({ children, tone, latest, noCopy, title, titleEn }: {
  children: React.ReactNode;
  tone?: "good" | "warn";
  latest?: boolean;
  noCopy?: boolean;
  title?: string;
  titleEn?: string;
}) {
  return (
    <div className="bubble-row">
      <span className="avatar">E</span>
      <div className={`bubble${tone ? ` ${tone}` : ""}${latest ? " latest" : ""}${noCopy ? " no-copy" : ""}`}>
        {title && (
          <div className="bubble-title">
            {title}
            {titleEn && <span className="en">{titleEn}</span>}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

function Guide({ guide }: { guide: StudentView["guide"] }) {
  return (
    <div className="guide">
      {guide.map((g) => (
        <div key={g.part}>
          <b>{g.part}</b>
          <span className="muted">{g.sentences}</span>
          <div>{g.ko}</div>
        </div>
      ))}
    </div>
  );
}

function Prompt({ view }: { view: StudentView }) {
  return (
    <div className="card soft">
      <h3>📮 {view.unit.title}</h3>
      <p style={{ margin: 0 }}>{view.unit.promptKo}</p>
      <p className="muted small" style={{ margin: "0.2rem 0 0.7rem" }}>
        {view.unit.promptEn}
      </p>
      <Guide guide={view.guide} />
    </div>
  );
}

/* ------------------------------ 초고 ------------------------------ */

function WriteStage({ view, act, busy }: { view: WriteView; act: Act; busy: boolean }) {
  const [text, setText] = useState(view.draft);
  const words = countWords(text);
  return (
    <div className="grid2">
      <div className="card">
        <div className="card-head">
          <h2>✏️ 편지 초고 쓰기</h2>
          <span className="spacer" />
          <span className="chip">{words} words</span>
        </div>
        <textarea
          className="letter-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={"Dear people of the 1980s,\n\nHello! My name is ..."}
          spellCheck={false}
        />
        <div className="row" style={{ marginTop: "0.6rem" }}>
          {view.demoDraft && (
            <button className="btn small" onClick={() => setText(view.demoDraft ?? "")}>
              📄 예시 초고 불러오기 (시연용)
            </button>
          )}
          <span style={{ flex: 1 }} />
          <button
            className="btn primary"
            disabled={busy || words < 10}
            onClick={() => void act({ action: "submitDraft", text })}
          >
            {view.submitted ? "다시 제출하기" : "제출하기"}
          </button>
        </div>
        {view.submitted && (
          <div className="notice good" style={{ marginTop: "0.7rem" }}>
            ✅ 초고를 제출했어요. 선생님이 확인하기 전까지는 고쳐서 다시 낼 수 있어요.
          </div>
        )}
      </div>
      <div>
        <Prompt view={view} />
        <div className="card">
          <h3>💡 쓰기 도움말</h3>
          <ul className="small" style={{ margin: 0, paddingLeft: "1.2rem" }}>
            <li>
              조언할 때 <b>should / must / have to</b>를 사용해 보세요.
            </li>
            <li>조언마다 이유(because …)를 함께 써 주세요.</li>
            <li>모르는 단어는 한국어로 써도 괜찮아요. Ellis 선생님이 도와줄 거예요.</li>
          </ul>
        </div>
      </div>
    </div>
  );
}

function WaitingStage({ view }: { view: WaitView }) {
  return (
    <div className="grid2">
      <div className="card">
        <h2>📬 제출한 초고</h2>
        <div className="letter">{view.draft}</div>
      </div>
      <div className="ellis-col">
        <Ellis title="Ellis 선생님">
          초고를 잘 받았어요! 😊{"\n"}선생님이 Ellis 피드백을 열어 주시면 여기에서 함께 고쳐 써요.{"\n"}
          <span className="muted small">이 화면은 자동으로 새로고침돼요.</span>
        </Ellis>
        <Prompt view={view} />
      </div>
    </div>
  );
}

/* ------------------------------ ① 구조 ------------------------------ */

function StructureStage({ view, act, busy }: { view: EllisView; act: Act; busy: boolean }) {
  const s = view.structure;
  const [text, setText] = useState(view.text);
  const changed = text.trim() !== view.text.trim();

  async function next() {
    if (changed && !s.done) {
      const r = await act({ action: "structureRevise", text });
      if (!r || r.view.stage !== "structure" || !("structure" in r.view) || !r.view.structure.canProceed) return;
    }
    await act({ action: "structureNext" });
  }

  const bubbles: { key: string; node: React.ReactNode }[] = [];
  if (s.questions.length) {
    bubbles.push({
      key: "q",
      node: (
        <Ellis title="힌트 1 · 생각해 볼 질문" titleEn="Questions">
          <ul>
            {s.questions.map((q) => (
              <li key={q.id}>{q.text}</li>
            ))}
          </ul>
        </Ellis>
      ),
    });
  }
  if (s.checklist && (!s.done || s.stage > 0)) {
    bubbles.push({
      key: "c",
      node: (
        <Ellis title="힌트 2 · 구조 체크리스트" titleEn="Checklist">
          <ul style={{ listStyle: "none", paddingLeft: 0 }}>
            {s.checklist.map((c) => (
              <li key={c.id}>
                <span className={c.ok ? "check-ok" : "check-no"}>{c.ok ? "✔" : "✘"}</span> {c.label}
              </li>
            ))}
          </ul>
        </Ellis>
      ),
    });
  }
  if (s.frames && s.frames.length) {
    bubbles.push({
      key: "f",
      node: (
        <Ellis title="힌트 3 · 위치와 문장 틀" titleEn="Where & sentence frames">
          <ul>
            {s.frames.map((f) => (
              <li key={f.id}>
                {f.where}
                <span className="frame">{f.frame}</span>
              </li>
            ))}
          </ul>
        </Ellis>
      ),
    });
  }

  return (
    <div className="grid2">
      <div className="card">
        <div className="card-head">
          <h2>① 글의 구조 살펴보기</h2>
          <span className="spacer" />
          {s.attempts > 0 && <span className="chip">고쳐 쓴 횟수 {s.attempts}</span>}
        </div>
        <Guide guide={view.guide} />
        <textarea
          className="letter-input"
          style={{ marginTop: "0.7rem" }}
          value={text}
          onChange={(e) => setText(e.target.value)}
          readOnly={s.done}
          spellCheck={false}
        />
        <div className="row" style={{ marginTop: "0.6rem" }}>
          {!s.done && (
            <button className="btn sky" disabled={busy || !changed} onClick={() => void act({ action: "structureRevise", text })}>
              🔁 고친 글 확인받기
            </button>
          )}
          <span style={{ flex: 1 }} />
          <button className="btn primary" disabled={busy || !(s.canProceed || (changed && s.stage >= 2))} onClick={() => void next()}>
            ② 문법 피드백으로 →
          </button>
        </div>
        {!s.canProceed && (
          <p className="muted small" style={{ marginTop: "0.5rem" }}>
            오른쪽 힌트를 보고 글을 고친 뒤 <b>‘고친 글 확인받기’</b>를 눌러 보세요.
          </p>
        )}
      </div>

      <div className="ellis-col">
        <Ellis title="Ellis 선생님" titleEn="Structure check">
          먼저 편지의 구조(서론 · 본론1 · 본론2 · 결론)와 조언의 근거를 함께 살펴봐요.
        </Ellis>
        {bubbles.map((b) => (
          <div key={b.key}>{b.node}</div>
        ))}
        {s.comment && <Ellis title="Ellis의 한마디">{s.comment}</Ellis>}
        {s.done && (
          <Ellis tone="good" title="구조 완성! 👏" titleEn="Great structure">
            서론 · 본론1 · 본론2 · 결론이 잘 갖춰졌어요. 이제 문법(should / must / have to)을 살펴봐요!
          </Ellis>
        )}
      </div>
    </div>
  );
}

/* ------------------------------ ② 문법 ------------------------------ */

function sentenceClass(g: Grammar, i: number, current: GItem | null): string {
  if (current && current.sentenceIndex === i) return "active";
  const its = g.items.filter((it) => it.sentenceIndex === i);
  if (its.some((it) => it.status === "needs_help")) return "help";
  if (its.length && its.every((it) => it.status === "fixed")) return "fixed";
  return "";
}

function LetterView({ g, current }: { g: Grammar; current: GItem | null }) {
  const focus = current?.hints[current.hints.length - 1]?.focus ?? null;
  return (
    <div className="letter">
      {g.prefix}
      {g.sentences.map((s, i) => {
        const cls = sentenceClass(g, i, current);
        return (
          <span key={i}>
            <span className={`sent ${cls}`}>{cls === "active" ? <Highlight text={s.text} focus={focus} /> : s.text}</span>
            {s.sep}
          </span>
        );
      })}
    </div>
  );
}

function HintBubble({ h, latest }: { h: Hint; latest: boolean }) {
  return (
    <Ellis title={`힌트 ${h.n}`} latest={latest} noCopy={h.explicit}>
      {h.message}
    </Ellis>
  );
}

function RewriteBox({ item, sentence, busy, onSubmit }: { item: GItem; sentence: string; busy: boolean; onSubmit: (s: string) => void }) {
  const [val, setVal] = useState(sentence);
  // 문장을 바꾸지 않았거나 이미 확인받은 문장이면 다시 낼 수 없어요 (서버에서도 같은 검사)
  const key = sentenceKey(val);
  const block = !val.trim()
    ? null
    : key === sentenceKey(sentence)
      ? "문장을 바꾼 뒤 확인받을 수 있어요. 힌트를 보고 고쳐 써 보세요."
      : item.tried.some((s) => sentenceKey(s) === key)
        ? "이미 확인받았던 문장이에요. 힌트를 보고 다르게 고쳐 써 보세요."
        : null;
  return (
    <div className="rewrite">
      <div className="bubble-title">✍️ 이 문장을 고쳐 써 보세요</div>
      {item.mustRewrite && (
        <p className="small" style={{ color: "var(--amber)", margin: "0 0 0.4rem" }}>
          Ellis 선생님이 보여 준 문장을 잘 보고, 아래 칸에 <b>직접</b> 고쳐 써 보세요. (복사·붙여넣기는 할 수 없어요)
        </p>
      )}
      <textarea
        rows={3}
        value={val}
        onChange={(e) => setVal(e.target.value)}
        onPaste={item.mustRewrite ? (e) => e.preventDefault() : undefined}
        onDrop={item.mustRewrite ? (e) => e.preventDefault() : undefined}
        spellCheck={false}
      />
      {block && (
        <p className="small" role="status" style={{ color: "var(--amber)", margin: "0.35rem 0 0" }}>
          ✋ {block}
        </p>
      )}
      <div className="row" style={{ marginTop: "0.5rem" }}>
        <span className="muted small">{item.attempts > 0 ? `고쳐 쓴 횟수 ${item.attempts}회` : "처음 고쳐 쓰기"}</span>
        <span style={{ flex: 1 }} />
        <button className="btn primary" disabled={busy || !val.trim() || !!block} onClick={() => onSubmit(val)}>
          고친 문장 확인받기
        </button>
      </div>
    </div>
  );
}

function GrammarStage({ view, act, busy, note }: { view: EllisView; act: Act; busy: boolean; note: Note }) {
  const g = view.grammar!;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const active = g.items.find((i) => i.id === g.activeId) ?? null;
  const selected = selectedId ? g.items.find((i) => i.id === selectedId && i.status === "needs_help") : undefined;
  const current = selected ?? active;
  const helpItems = g.items.filter((i) => i.status === "needs_help");
  const fixedItems = g.items.filter((i) => i.status === "fixed");
  const pct = g.total ? Math.round(((g.fixed + helpItems.length) / g.total) * 100) : 100;

  return (
    <div className="grid2">
      <div className="card">
        <div className="card-head">
          <h2>📄 나의 편지</h2>
          <span className="spacer" />
          <span className="small muted">
            <span className="sent active">노란색</span> 지금 볼 문장 · <span className="sent fixed">초록색</span> 고친 문장
          </span>
        </div>
        <LetterView g={g} current={current} />
        {fixedItems.length > 0 && (
          <div style={{ marginTop: "0.8rem" }}>
            <h3>✅ 내가 고친 곳</h3>
            <ul className="small" style={{ margin: 0, paddingLeft: "1.2rem" }}>
              {fixedItems.map((it) => (
                <li key={it.id}>
                  <b>{it.label}</b> · <s className="muted">{it.original}</s>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="ellis-col">
        <div className="card" style={{ marginBottom: 0 }}>
          <div className="card-head" style={{ marginBottom: "0.4rem" }}>
            <h2>② 문법 고쳐 쓰기</h2>
            <span className="spacer" />
            <span className="chip green">
              {g.fixed} / {g.total} 고침
            </span>
          </div>
          <div className="progress">
            <div style={{ width: `${pct}%` }} />
          </div>
          <p className="muted small" style={{ margin: "0.4rem 0 0" }}>
            should / must / have to를 중심으로 살펴봐요. 힌트를 보고 스스로 고쳐 쓸 때마다 다음 힌트가 열려요.
          </p>
        </div>

        {note && <div className={`notice ${note.ok ? "good" : ""}`}>{note.text}</div>}

        {current && (
          <>
            {current.status === "needs_help" && (
              <div className="notice">🙋 선생님께 도움을 요청한 문장이에요. 선생님 설명을 듣고 다시 고쳐 볼 수 있어요.</div>
            )}
            {current.hints.map((h, k) => (
              <HintBubble key={h.n} h={h} latest={k === current.hints.length - 1} />
            ))}
            <RewriteBox
              key={`${current.id}-${current.hints.length}-${current.attempts}`}
              item={current}
              sentence={g.sentences[current.sentenceIndex]?.text ?? ""}
              busy={busy}
              onSubmit={(sentence) => void act({ action: "grammarAttempt", itemId: current.id, sentence }, { flash: false })}
            />
            {selected && (
              <button className="btn small ghost" onClick={() => setSelectedId(null)}>
                ← 다른 문장으로 돌아가기
              </button>
            )}
          </>
        )}

        {!current && g.complete && (
          <Ellis tone="good" title={g.total === 0 ? "완벽해요! 👏" : "모두 살펴봤어요! 👏"}>
            {g.total === 0
              ? "should / must / have to를 정확하게 사용했어요. 이제 복습 퀴즈로 마무리해요!"
              : "Ellis 선생님과 함께 문장을 고쳐 썼어요. 이제 복습 퀴즈로 오늘 배운 내용을 정리해요!"}
            <div style={{ marginTop: "0.6rem" }}>
              <button className="btn primary" disabled={busy} onClick={() => void act({ action: "grammarFinish" })}>
                ③ 복습 퀴즈 풀기 →
              </button>
            </div>
          </Ellis>
        )}

        {helpItems.length > 0 && (
          <div className="card" style={{ marginBottom: 0 }}>
            <h3>🙋 선생님께 도움을 요청한 문장</h3>
            {helpItems.map((it) => (
              <div key={it.id} className="row small" style={{ marginBottom: "0.3rem" }}>
                <span>
                  <Highlight text={g.sentences[it.sentenceIndex]?.text ?? ""} focus={it.original} />
                </span>
                <span style={{ flex: 1 }} />
                {current?.id !== it.id && (
                  <button className="btn small" onClick={() => setSelectedId(it.id)}>
                    다시 고쳐 보기
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ------------------------------ ③ 퀴즈 ------------------------------ */

function QuizStage({ view, act, busy }: { view: EllisView; act: Act; busy: boolean }) {
  const q = view.quiz!;
  const [answers, setAnswers] = useState<(number | null)[]>(() => q.items.map(() => null));
  const ready = answers.every((a) => a !== null);
  return (
    <div className="card" style={{ maxWidth: 820, margin: "0 auto" }}>
      <div className="card-head">
        <span className="avatar">E</span>
        <div>
          <h2 style={{ margin: 0 }}>③ 마무리 미니 복습 퀴즈</h2>
          <div className="muted small">Ellis 선생님이 오늘 준 피드백으로 만든 문제예요.</div>
        </div>
      </div>
      {q.items.map((it, i) => (
        <div key={it.id} className="quiz-q">
          <div className="row" style={{ marginBottom: "0.3rem" }}>
            <b>Q{i + 1}.</b>
            {it.mine && <span className="chip violet">📝 내 글에서 나온 문제</span>}
          </div>
          <p className="pre">{it.prompt}</p>
          {it.options.map((o, k) => (
            <label key={k} className="option">
              <input
                type="radio"
                name={it.id}
                checked={answers[i] === k}
                onChange={() => setAnswers((a) => a.map((v, j) => (j === i ? k : v)))}
              />
              <span>{o}</span>
            </label>
          ))}
        </div>
      ))}
      <div className="row">
        <span className="muted small">
          {answers.filter((a) => a !== null).length} / {q.items.length} 문항 선택
        </span>
        <span style={{ flex: 1 }} />
        <button className="btn primary" disabled={busy || !ready} onClick={() => void act({ action: "quizSubmit", answers })}>
          제출하기
        </button>
      </div>
    </div>
  );
}

/* ------------------------------ 완료 ------------------------------ */

function DoneStage({ view }: { view: EllisView }) {
  const q = view.quiz;
  return (
    <>
      <div className="card soft center">
        <div style={{ fontSize: "2.4rem" }}>🎉</div>
        <h2>오늘의 글쓰기 완료!</h2>
        {q?.score !== null && q && (
          <p>
            복습 퀴즈 <b>{q.total}문제 중 {q.score}문제</b>를 맞혔어요.
          </p>
        )}
        <p className="muted small" style={{ margin: 0 }}>
          4차시에는 모둠 친구들과 아래 ‘나의 피드백 여정’을 함께 나눠요.
        </p>
      </div>

      <div className="grid2">
        <div>
          {q?.results && (
            <div className="card">
              <h2>📝 퀴즈 풀이</h2>
              {q.items.map((it, i) => {
                const r = q.results![i];
                return (
                  <div key={it.id} className={`quiz-q ${r?.correct ? "right" : "wrong"}`}>
                    <div className="row" style={{ marginBottom: "0.3rem" }}>
                      <b>
                        Q{i + 1}. {r?.correct ? "⭕" : "❌"}
                      </b>
                      {it.mine && <span className="chip violet">📝 내 글에서 나온 문제</span>}
                    </div>
                    <p className="pre">{it.prompt}</p>
                    {!r?.correct && r && r.chosen >= 0 && (
                      <div className="small">
                        내가 고른 답: <s>{it.options[r.chosen]}</s>
                      </div>
                    )}
                    {r && (
                      <div className="small">
                        정답: <b>{it.options[r.answer]}</b>
                      </div>
                    )}
                    {r?.explainKo && <div className="small muted pre">{r.explainKo}</div>}
                  </div>
                );
              })}
            </div>
          )}
          <div className="card">
            <h2>📄 완성한 편지</h2>
            <div className="letter">{view.text}</div>
          </div>
        </div>
        <div>
          {view.journey && (
            <>
              <h2>🧭 나의 피드백 여정</h2>
              <JourneyCard journey={view.journey} showMessages hideFeedbackTypes title={`${view.student.name}의 피드백 여정`} />
            </>
          )}
        </div>
      </div>
    </>
  );
}
