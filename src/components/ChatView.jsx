import { useEffect, useRef, useState } from "react";
import { ArrowUp, Loader2 } from "lucide-react";
import { api, streamMessage } from "../api.js";
import { Markdown } from "./ui.jsx";

const SUGGESTIONS = [
  "Когда использовать Present Perfect, а когда Past Simple? Разжуй с примерами",
  "Объясни артикли a / an / the как для пятилетнего",
  "Дай мне 5 заданий на перевод по моей теме и проверь ответы",
  "Какие ошибки чаще всего делают русскоязычные в английском?",
];

export default function ChatView({ chatId, autoSend, onTitle, header }) {
  const [chat, setChat] = useState(null);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [err, setErr] = useState("");
  const scroller = useRef();
  const sentAuto = useRef(null);
  const ta = useRef();

  useEffect(() => {
    setChat(null);
    setErr("");
    api.get(`/api/chats/${chatId}`).then(setChat).catch((e) => setErr(e.message));
  }, [chatId]);

  useEffect(() => {
    if (chat && autoSend && sentAuto.current !== chatId && chat.messages.length === 0) {
      sentAuto.current = chatId;
      send(autoSend);
    }
  }, [chat, autoSend]); // eslint-disable-line

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat?.messages]);

  async function send(text) {
    text = (text ?? input).trim();
    if (!text || streaming) return;
    setInput("");
    setErr("");
    setStreaming(true);
    setChat((c) => ({ ...c, messages: [...c.messages, { role: "user", content: text }, { role: "assistant", content: "", pending: true }] }));
    const patchLast = (fn) =>
      setChat((c) => {
        const msgs = [...c.messages];
        msgs[msgs.length - 1] = fn(msgs[msgs.length - 1]);
        return { ...c, messages: msgs };
      });
    try {
      await streamMessage(chatId, text, {
        onDelta: (t) => patchLast((m) => ({ ...m, content: m.content + t })),
        onTitle: (title) => {
          setChat((c) => ({ ...c, title }));
          onTitle?.(title);
        },
      });
      patchLast((m) => ({ ...m, pending: false }));
    } catch (e) {
      setErr(e.message);
      setChat((c) => ({ ...c, messages: c.messages.slice(0, -2) }));
      setInput(text);
    } finally {
      setStreaming(false);
      ta.current?.focus();
    }
  }

  if (!chat) return <div className="chat" style={{ display: "grid", placeItems: "center" }}>{err ? <div className="error-box">{err}</div> : <Loader2 className="spin" />}</div>;

  return (
    <div className="chat">
      {header?.(chat)}
      <div className="messages" ref={scroller}>
        <div className="messages-inner">
          {chat.messages.length === 0 && (
            <div className="chat-empty">
              <div className="big-owl">🦉</div>
              <h2>Чем помочь?</h2>
              <p className="muted">
                {chat.topic ? <>Я знаю материалы темы «{chat.topic.title}» и ваши ошибки в тестах.</> : <>Спросите про любое правило, слово или попросите потренироваться.</>}
              </p>
              <div className="suggests">
                {SUGGESTIONS.map((s) => (
                  <button key={s} className="suggest" onClick={() => send(s)}>{s}</button>
                ))}
              </div>
            </div>
          )}
          {chat.messages.map((m, i) => (
            <div key={i} className={`msg ${m.role}`}>
              {m.role === "assistant" && <div className="av">🦉</div>}
              <div className="bubble">
                {m.role === "assistant" ? (
                  m.content ? <Markdown>{m.content}</Markdown> : <div className="typing"><span /><span /><span /></div>
                ) : (
                  m.content
                )}
              </div>
            </div>
          ))}
          {err && <div className="error-box">{err}</div>}
        </div>
      </div>
      <div className="composer">
        <div className="composer-box">
          <textarea
            ref={ta}
            rows={1}
            value={input}
            placeholder="Спросите что угодно… (Enter — отправить, Shift+Enter — новая строка)"
            onChange={(e) => {
              setInput(e.target.value);
              e.target.style.height = "auto";
              e.target.style.height = e.target.scrollHeight + "px";
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
          />
          <button className="btn primary icon" style={{ width: 40, height: 40, borderRadius: 12 }} disabled={!input.trim() || streaming} onClick={() => send()}>
            {streaming ? <Loader2 size={18} className="spin" /> : <ArrowUp size={19} />}
          </button>
        </div>
      </div>
    </div>
  );
}
