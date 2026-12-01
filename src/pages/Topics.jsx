import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, FolderSync, FileText } from "lucide-react";
import { api } from "../api.js";
import { useApp } from "../App.jsx";
import { Modal, COLORS, EMOJIS, LEVELS, KeyBanner } from "../components/ui.jsx";

export function TopicCard({ t }) {
  const nav = useNavigate();
  const s = t.stats;
  const pct = s.questions ? Math.round((s.mastered / s.questions) * 100) : 0;
  return (
    <div className={`card topic-card c-${t.color}`} onClick={() => nav(`/topics/${t.id}`)}>
      <div className="topic-cover">
        <span className="topic-emoji">{t.emoji}</span>
        <span className="chip">{t.level}</span>
      </div>
      <div className="topic-body">
        <h3>{t.title}</h3>
        <p>{t.description || "Без описания"}</p>
        <div style={{ marginTop: "auto", paddingTop: 8 }}>
          <div className="row" style={{ justifyContent: "space-between", fontSize: 12.5, marginBottom: 6 }}>
            <span className="faint">
              <FileText size={12} style={{ verticalAlign: -1 }} /> {s.materials} мат. · {s.questions} вопр.
            </span>
            <b>{pct}% освоено</b>
          </div>
          <div className="progress">
            <div style={{ width: pct + "%" }} />
          </div>
        </div>
      </div>
    </div>
  );
}

export function NewTopicModal({ onClose, initial }) {
  const { refreshTopics, notify } = useApp();
  const nav = useNavigate();
  const [f, setF] = useState(initial || { title: "", description: "", level: "B1", emoji: "📘", color: "violet" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      if (initial?.id) {
        await api.patch(`/api/topics/${initial.id}`, f);
        notify("Тема обновлена");
      } else {
        const t = await api.post("/api/topics", f);
        nav(`/topics/${t.id}`);
        notify("Тема создана");
      }
      refreshTopics();
      onClose(true);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal onClose={() => onClose(false)}>
      <h2>{initial?.id ? "Редактировать тему" : "Новая тема"}</h2>
      <form onSubmit={submit}>
        <div className="field">
          <label className="label">Название</label>
          <input className="input" autoFocus value={f.title} onChange={set("title")} placeholder="Например: Present Perfect vs Past Simple" />
        </div>
        <div className="field">
          <label className="label">Описание (необязательно)</label>
          <textarea className="textarea" style={{ minHeight: 80 }} value={f.description} onChange={set("description")} placeholder="Что именно изучаем, на что обратить внимание" />
        </div>
        <div className="field">
          <label className="label">Уровень</label>
          <div className="seg">
            {LEVELS.map((l) => (
              <button type="button" key={l} className={f.level === l ? "on" : ""} onClick={() => setF({ ...f, level: l })}>
                {l}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <label className="label">Иконка</label>
          <div className="emoji-pick">
            {EMOJIS.map((e) => (
              <button type="button" key={e} className={f.emoji === e ? "on" : ""} onClick={() => setF({ ...f, emoji: e })}>
                {e}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <label className="label">Цвет</label>
          <div className="color-pick">
            {COLORS.map((c) => (
              <button type="button" key={c} className={`c-${c} ${f.color === c ? "on" : ""}`} onClick={() => setF({ ...f, color: c })} />
            ))}
          </div>
        </div>
        {err && <div className="error-box">{err}</div>}
        <div className="row" style={{ justifyContent: "flex-end", marginTop: 20 }}>
          <button type="button" className="btn ghost" onClick={() => onClose(false)}>
            Отмена
          </button>
          <button className="btn primary" disabled={!f.title.trim() || busy}>
            {initial?.id ? "Сохранить" : "Создать тему"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function Topics() {
  const { topics, refreshTopics, notify, settings } = useApp();
  const [creating, setCreating] = useState(false);
  const [syncing, setSyncing] = useState(false);

  async function sync() {
    setSyncing(true);
    try {
      const r = await api.post("/api/content/sync");
      if (r.errors.length) notify("Ошибки импорта: " + r.errors.join("; "));
      else notify(r.topics + r.materials + r.updated ? `Импортировано: тем ${r.topics}, материалов ${r.materials + r.updated}` : "Новых материалов нет");
      refreshTopics();
    } catch (e) {
      notify(e.message);
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="page">
      <KeyBanner />
      <div className="page-head">
        <div>
          <div className="eyebrow">Библиотека</div>
          <h1>Темы</h1>
          <p>Каждая тема — материалы, тесты и свой контекст для ИИ-репетитора.</p>
        </div>
        <div className="row">
          {settings?.isAdmin && (
            <button className="btn" onClick={sync} disabled={syncing} title="Подхватить темы из папки content/">
              <FolderSync size={17} className={syncing ? "spin" : ""} /> <span className="hide-sm">Синхронизировать</span>
            </button>
          )}
          <button className="btn primary" onClick={() => setCreating(true)}>
            <Plus size={18} /> Новая тема
          </button>
        </div>
      </div>
      {topics.length ? (
        <div className="grid g3">
          {topics.map((t) => (
            <TopicCard key={t.id} t={t} />
          ))}
          <button className="card add-card topic-card" onClick={() => setCreating(true)}>
            <div>
              <Plus size={28} />
              <div>Новая тема</div>
            </div>
          </button>
        </div>
      ) : (
        <div className="card empty">
          <div className="em">📚</div>
          <h3>Здесь пока пусто</h3>
          <p>
            Создайте тему вручную или положите материалы в папку <code>content/</code> и нажмите «Синхронизировать».
          </p>
          <button className="btn primary" onClick={() => setCreating(true)}>
            <Plus size={18} /> Создать тему
          </button>
        </div>
      )}
      {creating && <NewTopicModal onClose={() => setCreating(false)} />}
    </div>
  );
}
