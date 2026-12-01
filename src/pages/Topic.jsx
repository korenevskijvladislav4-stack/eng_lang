import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Upload, FileText, Image as ImageIcon, Sparkles, Trash2, Loader2, Play, MessageCircle, Pencil, ClipboardPaste,
  AlertCircle, Eye, RotateCcw, CheckCircle2, Target, BookOpen, ListChecks,
} from "lucide-react";
import { api } from "../api.js";
import { useApp } from "../App.jsx";
import { Markdown, Modal, KeyBanner, StreakDots, timeAgo } from "../components/ui.jsx";
import { NewTopicModal } from "./Topics.jsx";

export const TYPE_LABELS = {
  multiple_choice: "Выбор ответа",
  fill_blank: "Вставить пропуск",
  translate_to_en: "Перевод на английский",
  translate_from_en: "Перевод на русский",
  error_correction: "Исправить ошибку",
  open: "Свободный ответ",
};

export async function openTopicChat(nav, topicId, prompt) {
  const c = await api.post("/api/chats", { topicId });
  nav(`/chat/${c.id}`, { state: prompt ? { autoSend: prompt } : undefined });
}

export default function Topic() {
  const { id } = useParams();
  const nav = useNavigate();
  const { notify, refreshTopics } = useApp();
  const [topic, setTopic] = useState(null);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState("materials");
  const [editing, setEditing] = useState(false);

  const load = useCallback(() => api.get(`/api/topics/${id}`).then(setTopic).catch((e) => setErr(e.message)), [id]);
  useEffect(() => {
    setTopic(null);
    load();
  }, [load]);
  // poll while materials are being processed by the AI
  useEffect(() => {
    if (!topic?.materials.some((m) => m.status === "processing")) return;
    const t = setInterval(load, 2500);
    return () => clearInterval(t);
  }, [topic, load]);

  if (err) return <div className="page"><div className="error-box">{err}</div></div>;
  if (!topic) return <div className="page"><Loader2 className="spin" /></div>;

  const s = topic.stats;
  async function remove() {
    const hideOnly = topic.shared && !topic.editable;
    if (!confirm(hideOnly ? `Скрыть общую тему «${topic.title}»? Ваши вопросы и прогресс по ней удалятся.` : `Удалить тему «${topic.title}» вместе с материалами и вопросами?`)) return;
    await api.del(`/api/topics/${id}`);
    refreshTopics();
    notify(hideOnly ? "Тема скрыта" : "Тема удалена");
    nav("/topics");
  }

  return (
    <div className="page">
      <KeyBanner />
      <div className={`topic-hero c-${topic.color}`}>
        <div className="row topic-hero-top" style={{ alignItems: "flex-start" }}>
          <div className="emoji">{topic.emoji}</div>
          <div className="grow">
            <div className="row wrap" style={{ marginBottom: 6 }}>
              <span className="chip">{topic.level}</span>
              {topic.shared && <span className="chip">📚 общая библиотека</span>}
            </div>
            <h1>{topic.title}</h1>
            {topic.description && <p>{topic.description}</p>}
          </div>
          <div className="row hero-tools">
            {topic.editable && (
              <button className="btn icon ghost" style={{ color: "#fff" }} title="Редактировать" onClick={() => setEditing(true)}>
                <Pencil size={17} />
              </button>
            )}
            <button className="btn icon ghost" style={{ color: "#fff" }} title={topic.shared && !topic.editable ? "Скрыть тему" : "Удалить тему"} onClick={remove}>
              <Trash2 size={17} />
            </button>
          </div>
        </div>
        <div className="row wrap" style={{ justifyContent: "space-between", marginTop: 8 }}>
          <div className="hero-stats">
            <div><b>{s.materials}</b><span>материалов</span></div>
            <div><b>{s.questions}</b><span>вопросов</span></div>
            <div><b>{s.mastered}</b><span>освоено</span></div>
            <div><b>{s.accuracy != null ? s.accuracy + "%" : "–"}</b><span>точность</span></div>
          </div>
          <div className="row">
            <button className="btn" style={{ background: "rgba(255,255,255,.18)", color: "#fff", border: 0 }} onClick={() => openTopicChat(nav, id)}>
              <MessageCircle size={17} /> Спросить ИИ
            </button>
            <button className="btn" style={{ background: "#fff", color: "#222", border: 0 }} onClick={() => setTab("quiz")}>
              <Play size={17} /> Пройти тест
            </button>
          </div>
        </div>
      </div>

      <div className="tabs">
        <button className={tab === "materials" ? "on" : ""} onClick={() => setTab("materials")}>
          <BookOpen size={16} /> Материалы <span className="count">{s.materials}</span>
        </button>
        <button className={tab === "quiz" ? "on" : ""} onClick={() => setTab("quiz")}>
          <Target size={16} /> Тест
        </button>
        <button className={tab === "questions" ? "on" : ""} onClick={() => setTab("questions")}>
          <ListChecks size={16} /> Банк вопросов <span className="count">{s.questions}</span>
        </button>
      </div>

      {tab === "materials" && <Materials topic={topic} reload={load} onQuiz={(mid) => nav(`/topics/${id}/quiz`, { state: { materialIds: [mid] } })} />}
      {tab === "quiz" && <QuizSetup topic={topic} />}
      {tab === "questions" && <QuestionBank topic={topic} reload={load} />}
      {editing && <NewTopicModal initial={topic} onClose={(ok) => { setEditing(false); ok && load(); }} />}
    </div>
  );
}

/* ---------------- Materials ---------------- */

function Materials({ topic, reload, onQuiz }) {
  const { notify } = useApp();
  const nav = useNavigate();
  const fileRef = useRef();
  const [over, setOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [lessonBusy, setLessonBusy] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [viewing, setViewing] = useState(null);
  const [err, setErr] = useState("");

  async function uploadFiles(files) {
    if (!files?.length) return;
    setErr("");
    setUploading(true);
    const fd = new FormData();
    [...files].forEach((f) => fd.append("files", f));
    try {
      await api.post(`/api/topics/${topic.id}/materials`, fd);
      notify("Файлы загружены — ИИ обрабатывает материал");
      reload();
    } catch (e) {
      setErr(e.message);
    } finally {
      setUploading(false);
    }
  }
  async function genLesson() {
    setErr("");
    setLessonBusy(true);
    try {
      await api.post(`/api/topics/${topic.id}/lesson`);
      notify("Урок готов ✨");
      reload();
    } catch (e) {
      setErr(e.message);
    } finally {
      setLessonBusy(false);
    }
  }
  async function del(m) {
    const hideOnly = !m.own && !topic.editable;
    if (!confirm(`${hideOnly ? "Скрыть" : "Удалить"} материал «${m.title || m.fileName}»?`)) return;
    await api.del(`/api/materials/${m.id}`);
    reload();
  }

  return (
    <>
      <div
        className={`dropzone ${over ? "over" : ""}`}
        onClick={() => fileRef.current.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); uploadFiles(e.dataTransfer.files); }}
      >
        <div className="big">{uploading ? <Loader2 className="spin" /> : <Upload />}</div>
        <b style={{ fontSize: 16 }}>Перетащите материалы от репетитора</b>
        <div className="faint" style={{ marginTop: 4 }}>PDF, фото страниц (JPG/PNG), TXT или Markdown · ИИ распознает текст и составит по нему тесты</div>
        <input ref={fileRef} type="file" multiple hidden accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.md" onChange={(e) => { uploadFiles(e.target.files); e.target.value = ""; }} />
      </div>
      <div className="row wrap" style={{ margin: "14px 0 22px" }}>
        <button className="btn" onClick={() => setPasting(true)}>
          <ClipboardPaste size={17} /> Вставить текст
        </button>
        <button className="btn" onClick={genLesson} disabled={lessonBusy}>
          {lessonBusy ? <Loader2 size={17} className="spin" /> : <Sparkles size={17} />}
          {lessonBusy ? "ИИ пишет урок…" : "Сгенерировать урок по теме"}
        </button>
      </div>
      {err && <div className="error-box" style={{ marginBottom: 16 }}>{err}</div>}

      {topic.materials.length ? (
        <div className="card">
          {topic.materials.map((m) => (
            <div className="material" key={m.id}>
              <MatIcon m={m} />
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="row wrap" style={{ gap: 8 }}>
                  <b style={{ fontSize: 15.5 }}>{m.title || m.fileName || "Материал"}</b>
                  {m.level && <span className="chip">{m.level}</span>}
                  {m.status === "processing" && <span className="chip warn"><Loader2 size={12} className="spin" /> ИИ читает материал…</span>}
                  {m.status === "error" && <span className="chip bad"><AlertCircle size={12} /> ошибка</span>}
                </div>
                <div className="faint">
                  {m.fileName && m.title !== m.fileName ? m.fileName + " · " : ""}
                  {m.kind === "ai" ? "Сгенерировано ИИ · " : m.kind === "content" ? "Общий материал · " : "Ваш материал · "}
                  {timeAgo(m.createdAt)}
                </div>
                {m.status === "error" && <div style={{ color: "var(--bad)", fontSize: 13.5, marginTop: 6 }}>{m.error}</div>}
                {m.summary && <p style={{ margin: "8px 0 0", color: "var(--ink-2)", fontSize: 14 }}>{m.summary}</p>}
                {m.keyPoints?.length > 0 && (
                  <div className="kp">{m.keyPoints.map((k, i) => <span className="chip" key={i}>{k}</span>)}</div>
                )}
              </div>
              <div className="row" style={{ gap: 6 }}>
                {m.status === "ready" && (
                  <>
                    <button className="btn sm" onClick={() => setViewing(m)}><Eye size={15} /> Открыть</button>
                    <button className="btn sm primary" onClick={() => onQuiz(m.id)}><Play size={15} /> Тест</button>
                  </>
                )}
                <button className="btn sm icon ghost" onClick={() => del(m)} title="Удалить"><Trash2 size={15} /></button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="card empty">
          <div className="em">📄</div>
          <h3>Материалов пока нет</h3>
          <p>Загрузите файл от репетитора, вставьте текст или попросите ИИ написать урок. Тесты можно проходить и без материалов — ИИ опирается на название темы.</p>
        </div>
      )}

      {pasting && <PasteModal topic={topic} onClose={() => { setPasting(false); reload(); }} />}
      {viewing && (
        <Modal wide onClose={() => setViewing(null)}>
          <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
            <div className="eyebrow" style={{ margin: 0 }}><BookOpen size={14} /> Материал</div>
            <div className="row">
              {viewing.fileName && (
                <a className="btn sm" href={`/api/materials/${viewing.id}/file`} target="_blank" rel="noreferrer">
                  <FileText size={15} /> Оригинал
                </a>
              )}
              <button className="btn sm" onClick={() => openTopicChat(nav, topic.id, `Разжуй мне, пожалуйста, материал «${viewing.title}»: объясни главное простыми словами с примерами.`)}>
                <MessageCircle size={15} /> Разобрать с ИИ
              </button>
            </div>
          </div>
          <Markdown>{viewing.content}</Markdown>
        </Modal>
      )}
    </>
  );
}

function MatIcon({ m }) {
  if (m.kind === "ai") return <div className="mat-icon ai"><Sparkles size={22} /></div>;
  if (m.mime === "application/pdf") return <div className="mat-icon pdf"><FileText size={22} /></div>;
  if (m.mime?.startsWith("image/")) return <div className="mat-icon img"><ImageIcon size={22} /></div>;
  return <div className="mat-icon txt"><FileText size={22} /></div>;
}

function PasteModal({ topic, onClose }) {
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    const fd = new FormData();
    fd.append("title", title);
    fd.append("text", text);
    await api.post(`/api/topics/${topic.id}/materials`, fd).catch(() => {});
    onClose();
  }
  return (
    <Modal onClose={onClose}>
      <h2>Вставить текст материала</h2>
      <div className="field">
        <label className="label">Название (необязательно)</label>
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Например: Урок 5 — неправильные глаголы" />
      </div>
      <div className="field">
        <label className="label">Текст</label>
        <textarea className="textarea" style={{ minHeight: 220 }} value={text} onChange={(e) => setText(e.target.value)} placeholder="Вставьте правила, слова, упражнения…" />
      </div>
      <div className="row" style={{ justifyContent: "flex-end" }}>
        <button className="btn ghost" onClick={onClose}>Отмена</button>
        <button className="btn primary" disabled={!text.trim() || busy} onClick={save}>Добавить</button>
      </div>
    </Modal>
  );
}

/* ---------------- Quiz setup ---------------- */

function QuizSetup({ topic }) {
  const nav = useNavigate();
  const ready = topic.materials.filter((m) => m.status === "ready");
  const [count, setCount] = useState(10);
  const [mode, setMode] = useState("mix");
  const [difficulty, setDifficulty] = useState("соответствует уровню темы");
  const [types, setTypes] = useState(["multiple_choice", "fill_blank", "translate_to_en", "error_correction"]);
  const [materialIds, setMaterialIds] = useState([]);
  const toggle = (arr, set, v) => set(arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

  return (
    <div className="grid quiz-setup">
      <div className="card pad">
        <div className="field">
          <label className="label">Количество вопросов</label>
          <div className="seg">
            {[5, 10, 15, 20].map((n) => (
              <button key={n} className={count === n ? "on" : ""} onClick={() => setCount(n)}>{n}</button>
            ))}
          </div>
        </div>
        <div className="field">
          <label className="label">Режим</label>
          <div className="seg">
            {[["mix", "Новые + повторение"], ["new", "Только новые"], ["review", "Работа над ошибками"]].map(([v, l]) => (
              <button key={v} className={mode === v ? "on" : ""} onClick={() => setMode(v)}>{l}</button>
            ))}
          </div>
        </div>
        <div className="field">
          <label className="label">Сложность</label>
          <div className="seg">
            {[["соответствует уровню темы", "По уровню"], ["лёгкая", "Легко"], ["средняя", "Средне"], ["сложная, с подвохами", "Сложно"]].map(([v, l]) => (
              <button key={v} className={difficulty === v ? "on" : ""} onClick={() => setDifficulty(v)}>{l}</button>
            ))}
          </div>
        </div>
        <div className="field">
          <label className="label">Типы заданий</label>
          <div className="row wrap" style={{ gap: 8 }}>
            {Object.entries(TYPE_LABELS).map(([k, l]) => (
              <span key={k} className={`chip toggle-chip ${types.includes(k) ? "on" : ""}`} onClick={() => toggle(types, setTypes, k)}>
                {types.includes(k) && <CheckCircle2 size={14} />} {l}
              </span>
            ))}
          </div>
        </div>
        {ready.length > 0 && (
          <div className="field">
            <label className="label">По каким материалам</label>
            <div className="row wrap" style={{ gap: 8 }}>
              <span className={`chip toggle-chip ${!materialIds.length ? "on" : ""}`} onClick={() => setMaterialIds([])}>Все материалы</span>
              {ready.map((m) => (
                <span key={m.id} className={`chip toggle-chip ${materialIds.includes(m.id) ? "on" : ""}`} onClick={() => toggle(materialIds, setMaterialIds, m.id)}>
                  {m.title}
                </span>
              ))}
            </div>
          </div>
        )}
        <button
          className="btn primary lg"
          style={{ width: "100%", marginTop: 8 }}
          disabled={!types.length}
          onClick={() => nav(`/topics/${topic.id}/quiz`, { state: { count, mode, difficulty, types, materialIds } })}
        >
          <Sparkles size={18} /> Сгенерировать тест
        </button>
      </div>
      <div className="card pad" style={{ background: "var(--primary-soft)", borderColor: "transparent" }}>
        <h3 style={{ fontSize: 16, marginBottom: 10 }}>Как это работает</h3>
        <ul style={{ paddingLeft: 18, margin: 0, color: "var(--ink-2)", fontSize: 14 }}>
          <li>ИИ каждый раз составляет <b>новые</b> вопросы и не повторяет уже заданные.</li>
          <li style={{ marginTop: 8 }}>Вопрос, на который вы ответили верно <b>2 раза подряд</b>, считается освоенным и больше не появляется. <StreakDots streak={2} /></li>
          <li style={{ marginTop: 8 }}>Ошибки возвращаются в режиме повторения, пока вы их не закрепите.</li>
          <li style={{ marginTop: 8 }}>Свободные ответы и переводы проверяет ИИ — синонимы и другие верные варианты засчитываются.</li>
          <li style={{ marginTop: 8 }}>Слабые места учитываются: ИИ даёт больше заданий на то, где вы ошибаетесь.</li>
        </ul>
      </div>
    </div>
  );
}

/* ---------------- Question bank ---------------- */

function QuestionBank({ topic, reload }) {
  const [qs, setQs] = useState(null);
  const [filter, setFilter] = useState("all");
  const load = useCallback(() => api.get(`/api/topics/${topic.id}/questions`).then(setQs), [topic.id]);
  useEffect(() => { load(); }, [load]);
  if (!qs) return <Loader2 className="spin" />;

  const list = qs.filter((q) =>
    filter === "all" ? true : filter === "mastered" ? q.mastered : filter === "learning" ? !q.mastered && q.tries : !q.tries
  );
  const act = async (fn) => { await fn; load(); reload(); };

  return (
    <>
      <div className="row" style={{ marginBottom: 16, justifyContent: "space-between" }}>
        <div className="seg">
          {[["all", `Все · ${qs.length}`], ["learning", `Изучаются · ${qs.filter((q) => !q.mastered && q.tries).length}`], ["mastered", `Освоены · ${qs.filter((q) => q.mastered).length}`], ["new", `Без ответа · ${qs.filter((q) => !q.tries).length}`]].map(([v, l]) => (
            <button key={v} className={filter === v ? "on" : ""} onClick={() => setFilter(v)}>{l}</button>
          ))}
        </div>
      </div>
      {list.length ? (
        <div className="card">
          {list.map((q) => (
            <div className="qrow" key={q.id}>
              <div style={{ minWidth: 0 }}>
                <div className="row wrap" style={{ gap: 6, marginBottom: 4 }}>
                  <span className="chip">{q.typeLabel}</span>
                  <span className="chip primary">{q.skill}</span>
                  {q.mastered ? <span className="chip good">✓ освоен</span> : q.wrong ? <span className="chip bad">ошибок: {q.wrong}</span> : null}
                </div>
                <div className="qp">{q.prompt}</div>
                <div className="faint">Ответ: <b style={{ color: "var(--good)" }}>{q.answer}</b></div>
              </div>
              <div className="row" style={{ gap: 6 }}>
                <StreakDots streak={q.streak} />
                {q.mastered && (
                  <button className="btn sm icon ghost" title="Вернуть в изучение" onClick={() => act(api.post(`/api/questions/${q.id}/reset`))}>
                    <RotateCcw size={15} />
                  </button>
                )}
                <button className="btn sm icon ghost" title="Удалить" onClick={() => act(api.del(`/api/questions/${q.id}`))}>
                  <Trash2 size={15} />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="card empty">
          <div className="em">🗂️</div>
          <h3>Вопросов нет</h3>
          <p>Пройдите тест — все сгенерированные вопросы и прогресс по ним появятся здесь.</p>
        </div>
      )}
    </>
  );
}
