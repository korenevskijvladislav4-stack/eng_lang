import { useState } from "react";
import { Eye, EyeOff, Loader2, Sparkles, Target, MessageCircle, FileText } from "lucide-react";
import { api } from "../api.js";

export default function AuthPage({ status, onDone }) {
  const canRegister = status.allowRegistration;
  const [mode, setMode] = useState(status.firstUser ? "register" : "login");
  const [f, setF] = useState({ name: "", email: "", password: "" });
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      await api.post(`/api/auth/${mode}`, f);
      onDone();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <section className="auth-hero">
        <div className="brand" style={{ padding: 0 }}>
          <div className="brand-logo">🦉</div>
          <div>
            <b>Lingvo</b>
            <small>English AI Tutor</small>
          </div>
        </div>
        <div className="auth-pitch">
          <h1>Английский, который подстраивается под вас</h1>
          <ul>
            <li><Target size={18} /> Тесты с ИИ — каждый раз новые вопросы, освоенные больше не повторяются</li>
            <li><FileText size={18} /> Материалы от репетитора превращаются в тренировки</li>
            <li><MessageCircle size={18} /> Репетитор, который разжуёт любое правило</li>
          </ul>
        </div>
        <div className="auth-owl">🦉</div>
      </section>

      <section className="auth-form-wrap">
        <form className="auth-form" onSubmit={submit}>
          <div className="auth-mobile-brand">
            <div className="brand-logo">🦉</div>
            <b>Lingvo</b>
          </div>
          {status.firstUser ? (
            <>
              <div className="eyebrow"><Sparkles size={14} /> Первый запуск</div>
              <h2>Создайте аккаунт</h2>
              <p className="muted">Первый пользователь станет администратором: он настраивает ИИ и общую библиотеку тем.</p>
            </>
          ) : (
            <>
              <h2>{mode === "login" ? "С возвращением!" : "Создать аккаунт"}</h2>
              <p className="muted">{mode === "login" ? "Войдите, чтобы продолжить обучение." : "У каждого свой прогресс, тесты и диалоги."}</p>
              {canRegister && (
                <div className="seg" style={{ width: "100%", marginBottom: 18 }}>
                  <button type="button" className={mode === "login" ? "on" : ""} style={{ flex: 1 }} onClick={() => setMode("login")}>Вход</button>
                  <button type="button" className={mode === "register" ? "on" : ""} style={{ flex: 1 }} onClick={() => setMode("register")}>Регистрация</button>
                </div>
              )}
            </>
          )}

          {mode === "register" && (
            <div className="field">
              <label className="label">Имя</label>
              <input className="input" autoComplete="name" value={f.name} onChange={set("name")} placeholder="Как к вам обращаться" autoFocus />
            </div>
          )}
          <div className="field">
            <label className="label">Email</label>
            <input className="input" type="email" inputMode="email" autoComplete="email" value={f.email} onChange={set("email")} placeholder="you@example.com" autoFocus={mode === "login"} />
          </div>
          <div className="field">
            <label className="label">Пароль</label>
            <div style={{ position: "relative" }}>
              <input
                className="input"
                type={show ? "text" : "password"}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                value={f.password}
                onChange={set("password")}
                placeholder={mode === "register" ? "Минимум 6 символов" : ""}
                style={{ paddingRight: 46 }}
              />
              <button type="button" className="btn icon ghost" style={{ position: "absolute", right: 4, top: 4 }} onClick={() => setShow(!show)} aria-label="Показать пароль">
                {show ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
          </div>
          {err && <div className="error-box" style={{ marginBottom: 14 }}>{err}</div>}
          <button className="btn primary lg" style={{ width: "100%" }} disabled={busy || !f.email || !f.password || (mode === "register" && !f.name)}>
            {busy && <Loader2 size={18} className="spin" />}
            {mode === "login" ? "Войти" : "Зарегистрироваться"}
          </button>
          {!canRegister && mode === "login" && <p className="faint" style={{ textAlign: "center" }}>Регистрация новых пользователей закрыта администратором.</p>}
        </form>
      </section>
    </div>
  );
}
