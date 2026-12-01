import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { X, Check, ArrowRight, MessageCircle, Trophy, RotateCcw, Sparkles, Repeat2 } from "lucide-react";
import { api } from "../api.js";
import ChatView from "../components/ChatView.jsx";
import { Drawer, StreakDots } from "../components/ui.jsx";

const TIPS = [
  "Подбираю новые предложения, которых вы ещё не видели…",
  "Смотрю, где вы ошибались раньше, — добавлю туда заданий…",
  "Сверяюсь с материалами репетитора…",
  "Верно 2 раза подряд — и вопрос считается освоенным 🎯",
  "Проверяю, чтобы у каждого вопроса был ровно один правильный ответ…",
];

export default function Quiz() {
  const { id } = useParams();
  const { state } = useLocation();
  const nav = useNavigate();
  const [topic, setTopic] = useState(null);
  const [questions, setQuestions] = useState(null);
  const [err, setErr] = useState("");
  const [idx, setIdx] = useState(0);
  const [answer, setAnswer] = useState("");
  const [checking, setChecking] = useState(false);
  const [results, setResults] = useState({}); // qid -> result
  const [tip, setTip] = useState(0);
  const [explain, setExplain] = useState(null); // chat id
  const [explainPrompt, setExplainPrompt] = useState("");
  const inputRef = useRef();

  const start = useCallback(async () => {
    setQuestions(null);
    setErr("");
    setIdx(0);
    setResults({});
    setAnswer("");
    try {
      const q = await api.post(`/api/topics/${id}/quiz`, state || {});
      setQuestions(q.questions);
    } catch (e) {
      setErr(e.message);
    }
  }, [id, state]);

  useEffect(() => {
    api.get(`/api/topics/${id}`).then(setTopic).catch(() => {});
    start();
  }, [id, start]);
  useEffect(() => {
    if (questions) return;
    const t = setInterval(() => setTip((x) => (x + 1) % TIPS.length), 2600);
    return () => clearInterval(t);
  }, [questions]);

  const q = questions?.[idx];
  const res = q && results[q.id];
  const done = questions && idx >= questions.length;

  useEffect(() => {
    setAnswer("");
    setTimeout(() => inputRef.current?.focus(), 50);
  }, [idx]);

  async function check(value = answer, skip = false) {
    if (!q || res || checking) return;
    if (!skip && !String(value).trim()) return;
    setChecking(true);
    setAnswer(value);
    try {
      const r = await api.post(`/api/questions/${q.id}/answer`, { answer: value });
      setResults((rs) => ({ ...rs, [q.id]: { ...r, given: value } }));
    } catch (e) {
      setErr(e.message);
    } finally {
      setChecking(false);
    }
  }
  const next = () => setIdx((i) => i + 1);

  // keyboard: 1-4 choose, Enter check/next
  useEffect(() => {
    const onKey = (e) => {
      if (explain || !q) return;
      if (q.type === "multiple_choice" && !res && /^[1-4]$/.test(e.key)) {
        const opt = q.options[+e.key - 1];
        if (opt) check(opt);
      }
      if (e.key === "Enter" && res) {
        e.preventDefault();
        next();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  async function openExplain() {
    const prompt =
      `Разжуй мне этот вопрос из теста.\n\nЗадание: ${q.instruction}\nВопрос: ${q.prompt}\n` +
      (q.options.length ? `Варианты: ${q.options.join(" / ")}\n` : "") +
      `Мой ответ: ${res.given || "(пусто)"}\nПравильный ответ: ${res.answer}\n\n` +
      `Объясни подробно и простыми словами, почему верно именно так${res.correct ? "" : " и в чём моя ошибка"}, какое правило за этим стоит, и дай ещё 3 похожих примера.`;
    const c = await api.post("/api/chats", { topicId: id });
    setExplainPrompt(prompt);
    setExplain(c.id);
  }

  const color = topic?.color || "violet";

  if (err && !questions)
    return (
      <div className="quiz-wrap">
        <div className="loader-wrap">
          <div>
            <div style={{ fontSize: 56 }}>😕</div>
            <h2 style={{ fontFamily: "var(--serif)", margin: "10px 0" }}>Не получилось составить тест</h2>
            <div className="error-box" style={{ maxWidth: 520, margin: "0 auto 18px" }}>{err}</div>
            <div className="row" style={{ justifyContent: "center" }}>
              <button className="btn" onClick={() => nav(`/topics/${id}`)}>Назад к теме</button>
              <button className="btn primary" onClick={start}><RotateCcw size={16} /> Попробовать снова</button>
            </div>
          </div>
        </div>
      </div>
    );

  if (!questions)
    return (
      <div className="quiz-wrap">
        <div className="loader-wrap">
          <div>
            <div className="orb" />
            <h2>ИИ составляет тест</h2>
            <div className="loader-tip" key={tip}>{TIPS[tip]}</div>
          </div>
        </div>
      </div>
    );

  if (done) return <Results questions={questions} results={results} topicId={id} color={color} onRestart={start} />;

  const pct = (idx / questions.length) * 100;
  const optState = (o) => {
    if (!res) return answer === o && checking ? "sel" : "";
    if (o === res.answer) return "right";
    if (o === res.given) return "wrong";
    return "";
  };

  return (
    <div className={`quiz-wrap c-${color}`}>
      <div className="quiz-top">
        <button className="btn icon ghost" onClick={() => nav(`/topics/${id}`)} title="Выйти">
          <X size={20} />
        </button>
        <div className="progress"><div style={{ width: pct + "%" }} /></div>
        <b style={{ fontSize: 14, minWidth: 48, textAlign: "right" }}>{idx + 1} / {questions.length}</b>
      </div>

      <div className="card quiz-card" key={q.id}>
        <div className="row wrap" style={{ gap: 6, marginBottom: 14 }}>
          <span className="chip">{q.typeLabel}</span>
          <span className="chip primary">{q.skill}</span>
          {q.review && <span className="chip warn"><Repeat2 size={12} /> повторение</span>}
          <span className="grow" />
          <StreakDots streak={res ? res.streak : q.streak} />
        </div>
        <div className="q-instr">{q.instruction}</div>
        <div className="q-prompt">
          {q.type === "fill_blank"
            ? q.prompt.split(/_{2,}/).map((part, i, a) => (
                <span key={i}>
                  {part}
                  {i < a.length - 1 && <span className="gap">{res ? res.answer : "?"}</span>}
                </span>
              ))
            : q.prompt}
        </div>

        {q.type === "multiple_choice" ? (
          <div className="options">
            {q.options.map((o, i) => (
              <button key={o} className={`option ${optState(o)}`} disabled={!!res || checking} onClick={() => check(o)}>
                <span className="key">{optState(o) === "right" ? <Check size={16} /> : optState(o) === "wrong" ? <X size={16} /> : i + 1}</span>
                {o}
              </button>
            ))}
          </div>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); check(); }}>
            <input
              ref={inputRef}
              className="input answer-input"
              value={answer}
              disabled={!!res || checking}
              onChange={(e) => setAnswer(e.target.value)}
              placeholder={q.type === "translate_from_en" ? "Ваш перевод…" : "Ваш ответ на английском…"}
              autoComplete="off"
              spellCheck={false}
              style={res ? { borderColor: res.correct ? "var(--good)" : "var(--bad)" } : undefined}
            />
          </form>
        )}

        {res && (
          <div className={`feedback ${res.correct ? "ok" : "no"}`}>
            <h3>
              {res.correct ? <><Check size={22} /> Верно!</> : <><X size={22} /> Не совсем</>}
              {res.mastered && <span className="mastered-badge" style={{ marginLeft: "auto" }}><Trophy size={15} /> Освоено — больше не появится</span>}
            </h3>
            {res.feedback && <p>{res.feedback}</p>}
            {!res.correct && (
              <p>Правильный ответ: <b>{res.answer}</b>{res.corrected && res.corrected !== res.answer && <> · ваш вариант исправленный: <b>{res.corrected}</b></>}</p>
            )}
            {res.correct && res.acceptable?.length > 0 && <p className="faint">Также верно: {res.acceptable.join(" · ")}</p>}
            <p style={{ color: "var(--ink-2)" }}>💡 {res.explanation}</p>
          </div>
        )}

        <div className="quiz-actions">
          {res ? (
            <button className="btn" onClick={openExplain}>
              <MessageCircle size={17} /> Разжевать с ИИ
            </button>
          ) : (
            <button className="btn ghost" onClick={() => check("", true)} disabled={checking}>
              Не знаю
            </button>
          )}
          {res ? (
            <button className="btn primary" onClick={next}>
              {idx + 1 < questions.length ? "Дальше" : "Результаты"} <ArrowRight size={17} /> <span className="kbd" style={{ color: "#fff", borderColor: "rgba(255,255,255,.4)" }}>Enter</span>
            </button>
          ) : (
            q.type !== "multiple_choice" && (
              <button className="btn primary" disabled={!answer.trim() || checking} onClick={() => check()}>
                {checking ? "ИИ проверяет…" : "Проверить"}
              </button>
            )
          )}
        </div>
        {err && <div className="error-box" style={{ marginTop: 12 }}>{err}</div>}
      </div>
      {q.type === "multiple_choice" && !res && <p className="faint" style={{ textAlign: "center", marginTop: 14 }}>Подсказка: нажимайте <span className="kbd">1</span>–<span className="kbd">4</span> для выбора</p>}

      {explain && (
        <Drawer onClose={() => setExplain(null)}>
          <ChatView
            chatId={explain}
            autoSend={explainPrompt}
            header={() => (
              <div className="chat-head">
                <div className="av" style={{ fontSize: 22 }}>🦉</div>
                <div className="grow"><h2>Разбор вопроса</h2><div className="faint">Можно задавать уточняющие вопросы</div></div>
                <button className="btn icon ghost" onClick={() => setExplain(null)}><X size={19} /></button>
              </div>
            )}
          />
        </Drawer>
      )}
    </div>
  );
}

function Results({ questions, results, topicId, color, onRestart }) {
  const nav = useNavigate();
  const list = questions.map((q) => ({ q, r: results[q.id] }));
  const correct = list.filter((x) => x.r?.correct).length;
  const pct = Math.round((correct / questions.length) * 100);
  const mastered = list.filter((x) => x.r?.mastered).length;
  const msg = pct >= 90 ? "Блестяще! 🏆" : pct >= 70 ? "Отличный результат! 💪" : pct >= 50 ? "Хорошая работа, есть над чем поработать" : "Ничего страшного — ошибки и есть обучение";
  const confetti = useMemo(
    () => pct >= 70 ? Array.from({ length: 70 }, (_, i) => ({ left: Math.random() * 100, delay: Math.random() * 0.8, dur: 2.2 + Math.random() * 1.8, color: ["#7c6cff", "#ff7a59", "#ffd166", "#10b48a", "#ec4e8a"][i % 5] })) : [],
    [pct]
  );
  const r = 74, c = 2 * Math.PI * r;

  return (
    <div className={`quiz-wrap c-${color}`}>
      {confetti.length > 0 && (
        <div className="confetti">
          {confetti.map((p, i) => <i key={i} style={{ left: p.left + "%", background: p.color, animationDuration: p.dur + "s", animationDelay: p.delay + "s" }} />)}
        </div>
      )}
      <div className="card result-hero">
        <div className="score-ring">
          <svg width="170" height="170">
            <circle cx="85" cy="85" r={r} fill="none" stroke="var(--line)" strokeWidth="12" />
            <circle cx="85" cy="85" r={r} fill="none" stroke="url(#g)" strokeWidth="12" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} style={{ transition: "stroke-dashoffset 1.2s cubic-bezier(.2,.8,.2,1)" }} />
            <defs><linearGradient id="g"><stop offset="0" stopColor="var(--g1)" /><stop offset="1" stopColor="var(--g2)" /></linearGradient></defs>
          </svg>
          <b>{pct}%</b>
        </div>
        <h2 style={{ fontFamily: "var(--serif)", fontSize: 28 }}>{msg}</h2>
        <p className="muted">Верно {correct} из {questions.length}{mastered ? ` · освоено вопросов: ${mastered}` : ""}</p>
        <div className="row" style={{ justifyContent: "center", marginTop: 18 }}>
          <button className="btn" onClick={() => nav(`/topics/${topicId}`)}>К теме</button>
          <button className="btn primary" onClick={onRestart}><Sparkles size={17} /> Новый тест</button>
        </div>
      </div>
      <div className="section-title"><h2>Разбор ответов</h2></div>
      <div className="card">
        {list.map(({ q, r }) => (
          <div className="qrow" key={q.id}>
            <div style={{ minWidth: 0 }}>
              <div className="qp">{q.prompt}</div>
              <div className="faint">
                {r?.correct ? <>✅ {r.given}</> : <>❌ {r?.given || "—"} → <b style={{ color: "var(--good)" }}>{r?.answer}</b></>}
              </div>
            </div>
            <div className="row" style={{ gap: 8 }}>
              {r?.mastered && <span className="chip good">освоен</span>}
              <StreakDots streak={r?.streak ?? 0} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
