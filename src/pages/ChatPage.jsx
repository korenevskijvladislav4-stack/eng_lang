import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { Plus, Trash2, BookOpen, ArrowLeft } from "lucide-react";
import { api } from "../api.js";
import { useApp } from "../App.jsx";
import ChatView from "../components/ChatView.jsx";
import { KeyBanner, timeAgo } from "../components/ui.jsx";

export default function ChatPage() {
  const { chatId } = useParams();
  const loc = useLocation();
  const nav = useNavigate();
  const { topics } = useApp();
  const [chats, setChats] = useState([]);
  const [topicId, setTopicId] = useState("");

  const load = useCallback(() => api.get("/api/chats").then(setChats), []);
  useEffect(() => {
    load();
  }, [load, chatId]);

  async function newChat() {
    const c = await api.post("/api/chats", { topicId: topicId || null });
    nav(`/chat/${c.id}`);
  }
  async function del(e, id) {
    e.stopPropagation();
    if (!confirm("Удалить диалог?")) return;
    await api.del(`/api/chats/${id}`);
    if (id === chatId) nav("/chat");
    load();
  }

  return (
    <div className={`chat-layout ${chatId ? "has-chat" : ""}`}>
      <div className="chat-list">
        <div className="chat-list-head">
          <h2 style={{ fontFamily: "var(--serif)", fontSize: 24, marginBottom: 12 }}>ИИ-репетитор</h2>
          <select className="select" value={topicId} onChange={(e) => setTopicId(e.target.value)} style={{ marginBottom: 8 }}>
            <option value="">Без темы (общий)</option>
            {topics.map((t) => (
              <option key={t.id} value={t.id}>{t.emoji} {t.title}</option>
            ))}
          </select>
          <button className="btn primary" style={{ width: "100%" }} onClick={newChat}>
            <Plus size={17} /> Новый диалог
          </button>
        </div>
        <div className="chat-list-items">
          {chats.map((c) => (
            <div key={c.id} className={`chat-item ${c.id === chatId ? "on" : ""}`} onClick={() => nav(`/chat/${c.id}`)}>
              <b>{c.title}</b>
              <small>{c.topic ? `${c.topic} · ` : ""}{timeAgo(c.updatedAt)}</small>
              <button className="btn sm icon ghost del" onClick={(e) => del(e, c.id)}><Trash2 size={14} /></button>
            </div>
          ))}
          {!chats.length && <div className="faint" style={{ padding: 12 }}>Диалогов пока нет</div>}
        </div>
      </div>
      {chatId ? (
        <ChatView
          key={chatId}
          chatId={chatId}
          autoSend={loc.state?.autoSend}
          onTitle={load}
          header={(chat) => (
            <div className="chat-head">
              <button className="btn icon ghost show-sm" onClick={() => nav("/chat")} aria-label="Назад"><ArrowLeft size={20} /></button>
              <div className="av hide-sm" style={{ fontSize: 22 }}>🦉</div>
              <div className="grow" style={{ minWidth: 0 }}>
                <h2 className="ellipsis">{chat.title}</h2>
                <div className="faint">
                  {chat.topic ? <><BookOpen size={12} style={{ verticalAlign: -1 }} /> Контекст: {chat.topic.title}</> : "Общий диалог"}
                </div>
              </div>
            </div>
          )}
        />
      ) : (
        <div className="chat-placeholder">
          <div className="page">
            <KeyBanner />
            <div className="chat-empty">
              <div className="big-owl">🦉</div>
              <h2>Ваш личный репетитор</h2>
              <p className="muted" style={{ maxWidth: 480, margin: "0 auto 20px" }}>
                Разжую любое правило, проверю перевод, устрою мини-тренировку. Выберите тему слева — тогда я буду опираться на ваши материалы и ошибки.
              </p>
              <button className="btn primary lg" onClick={newChat}>
                <Plus size={18} /> Начать диалог
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
