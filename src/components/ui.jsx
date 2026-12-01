import { useEffect } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { AlertTriangle } from "lucide-react";
import { Link } from "react-router-dom";
import { useApp } from "../App.jsx";

export function Markdown({ children }) {
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{children || ""}</ReactMarkdown>
    </div>
  );
}

export function Modal({ onClose, children, wide }) {
  useEffect(() => {
    const k = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={wide ? { width: "min(860px, 100%)" } : undefined}>
        {children}
      </div>
    </div>
  );
}

export function Drawer({ onClose, children }) {
  useEffect(() => {
    const k = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <>
      <div className="overlay" onClick={onClose} />
      <div className="drawer">{children}</div>
    </>
  );
}

export function Ring({ value, size = 56, stroke = 6, color = "var(--primary)", children }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div style={{ width: size, height: size, position: "relative", flex: "none" }}>
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - Math.min(1, value || 0))}
          style={{ transition: "stroke-dashoffset .8s cubic-bezier(.2,.8,.2,1)" }}
        />
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", fontSize: 12.5, fontWeight: 800 }}>
        {children}
      </div>
    </div>
  );
}

export function KeyBanner() {
  const { settings } = useApp();
  if (!settings || settings.apiKeySet) return null;
  return (
    <div className="banner">
      <AlertTriangle size={22} />
      <div className="grow">
        <b>ИИ не подключён.</b>{" "}
        <span className="muted">
          {settings.isAdmin ? "Чтобы генерировать тесты и общаться с репетитором, добавьте API-ключ OpenRouter." : "Попросите администратора добавить ключ OpenRouter."}
        </span>
      </div>
      {settings.isAdmin && <Link to="/settings" className="btn sm primary">Настроить</Link>}
    </div>
  );
}

export function StreakDots({ streak, needed = 2 }) {
  return (
    <span className="streak-dots" title={`Верно подряд: ${streak} из ${needed}`}>
      {Array.from({ length: needed }, (_, i) => (
        <i key={i} className={i < streak ? "on" : ""} />
      ))}
    </span>
  );
}

export const COLORS = ["violet", "coral", "mint", "sky", "sun", "rose"];
export const EMOJIS = ["📘", "⏰", "🗣️", "✈️", "🍔", "💼", "🏠", "🎬", "🧠", "📝", "🔤", "🌍", "💬", "🎯", "🧩", "❤️"];
export const LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"];

export function timeAgo(iso) {
  if (!iso) return "";
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < 60) return "только что";
  if (s < 3600) return `${Math.floor(s / 60)} мин назад`;
  if (s < 86400) return `${Math.floor(s / 3600)} ч назад`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} дн назад`;
  return new Date(iso).toLocaleDateString("ru-RU");
}
