import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { NavLink, Route, Routes, useLocation } from "react-router-dom";
import { Home, BookOpen, MessageCircle, Settings as SettingsIcon, LogOut, Loader2 } from "lucide-react";
import { api } from "./api.js";
import Dashboard from "./pages/Dashboard.jsx";
import Topics from "./pages/Topics.jsx";
import Topic from "./pages/Topic.jsx";
import Quiz from "./pages/Quiz.jsx";
import ChatPage from "./pages/ChatPage.jsx";
import Settings from "./pages/Settings.jsx";
import AuthPage from "./pages/AuthPage.jsx";

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

export const initials = (name = "") =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "?";

export default function App() {
  const [auth, setAuth] = useState(null); // null = loading; {user, allowRegistration, firstUser}
  const [toast, setToast] = useState(null);

  const notify = useCallback((text) => {
    setToast(text);
    setTimeout(() => setToast(null), 2600);
  }, []);
  const loadAuth = useCallback(() => api.get("/api/auth/status").then(setAuth).catch(() => setAuth({ user: null })), []);
  useEffect(() => {
    loadAuth();
    const onLogout = () => setAuth((a) => (a?.user ? { ...a, user: null } : a));
    window.addEventListener("lingvo:logout", onLogout);
    return () => window.removeEventListener("lingvo:logout", onLogout);
  }, [loadAuth]);

  if (!auth)
    return (
      <div className="splash">
        <div className="brand-logo">🦉</div>
        <Loader2 className="spin" />
      </div>
    );

  return (
    <>
      {auth.user ? (
        <Shell key={auth.user.id} user={auth.user} notify={notify} onAuthChange={loadAuth} />
      ) : (
        <AuthPage status={auth} onDone={loadAuth} />
      )}
      {toast && <div className="toast">{toast}</div>}
    </>
  );
}

function Shell({ user, notify, onAuthChange }) {
  const [topics, setTopics] = useState([]);
  const [settings, setSettings] = useState(null);
  const loc = useLocation();

  const refreshTopics = useCallback(() => api.get("/api/topics").then(setTopics).catch(() => {}), []);
  const refreshSettings = useCallback(() => api.get("/api/settings").then(setSettings).catch(() => {}), []);
  useEffect(() => {
    refreshSettings();
  }, [refreshSettings]);
  useEffect(() => {
    refreshTopics();
    document.querySelector(".main")?.scrollTo(0, 0);
  }, [loc.pathname, refreshTopics]);

  async function logout() {
    await api.post("/api/auth/logout").catch(() => {});
    onAuthChange();
  }

  const me = settings?.user || user;
  const nav = [
    { to: "/", icon: Home, label: "Главная", end: true },
    { to: "/topics", icon: BookOpen, label: "Темы" },
    { to: "/chat", icon: MessageCircle, label: "Репетитор" },
    { to: "/settings", icon: SettingsIcon, label: "Профиль" },
  ];
  // the quiz is a focused full-screen flow on phones: hide the tab bar there
  const focus = /\/quiz$/.test(loc.pathname) || /^\/chat\/.+/.test(loc.pathname);

  return (
    <Ctx.Provider value={{ user: me, topics, refreshTopics, settings, refreshSettings, notify, logout, onAuthChange }}>
      <div className={`app ${focus ? "focus" : ""}`}>
        <aside className="sidebar">
          <div className="brand">
            <div className="brand-logo">🦉</div>
            <div>
              <b>Lingvo</b>
              <small>English AI Tutor</small>
            </div>
          </div>
          <nav className="nav">
            {nav.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end}>
                <n.icon size={19} /> {n.to === "/settings" ? "Настройки" : n.to === "/chat" ? "ИИ-репетитор" : n.label}
              </NavLink>
            ))}
          </nav>
          <div className="side-label">Мои темы</div>
          <div className="side-topics">
            {topics.map((t) => (
              <NavLink key={t.id} to={`/topics/${t.id}`}>
                <span>{t.emoji}</span>
                <span>{t.title}</span>
              </NavLink>
            ))}
            {!topics.length && <div className="side-foot">Пока нет тем</div>}
          </div>
          <div className="me">
            <div className="avatar">{initials(me.name)}</div>
            <div className="grow" style={{ minWidth: 0 }}>
              <b>{me.name}</b>
              <small>{me.role === "admin" ? "Администратор" : me.email}</small>
            </div>
            <button className="btn icon ghost" title="Выйти" onClick={logout} style={{ color: "var(--side-ink)" }}>
              <LogOut size={17} />
            </button>
          </div>
        </aside>
        <main className="main">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/topics" element={<Topics />} />
            <Route path="/topics/:id" element={<Topic />} />
            <Route path="/topics/:id/quiz" element={<Quiz />} />
            <Route path="/chat" element={<ChatPage />} />
            <Route path="/chat/:chatId" element={<ChatPage />} />
            <Route path="/settings" element={<Settings />} />
          </Routes>
        </main>
        <nav className="tabbar">
          {nav.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end}>
              <n.icon size={22} />
              <span>{n.label}</span>
            </NavLink>
          ))}
        </nav>
      </div>
    </Ctx.Provider>
  );
}
