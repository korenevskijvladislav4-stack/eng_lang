import { useEffect, useMemo, useState } from "react";
import { KeyRound, CheckCircle2, FolderOpen, Cpu, Search, FileText, Loader2, LogOut, UserRound, Lock, Users, ShieldCheck } from "lucide-react";
import { api } from "../api.js";
import { useApp, initials } from "../App.jsx";
import { timeAgo } from "../components/ui.jsx";

const PICKS = ["anthropic/claude-opus-5.5", "anthropic/claude-sonnet-5.5", "anthropic/claude-haiku-5.5", "google/gemini-3.8-flash", "openai/gpt-5.6-terra"];
const price = (m) => `$${+m.prompt.toFixed(2)} / $${+m.completion.toFixed(2)}`;

export default function Settings() {
  const { settings, refreshSettings, notify, logout } = useApp();
  if (!settings) return <div className="page"><Loader2 className="spin" /></div>;

  async function save(patch, msg = "Сохранено") {
    try {
      await api.put("/api/settings", patch);
      await refreshSettings();
      notify(msg);
    } catch (e) {
      notify(e.message);
    }
  }

  return (
    <div className="page narrow">
      <div className="page-head">
        <div>
          <div className="eyebrow">{settings.isAdmin ? "Профиль и администрирование" : "Профиль"}</div>
          <h1>Настройки</h1>
        </div>
      </div>
      <Profile settings={settings} save={save} logout={logout} notify={notify} />
      {settings.isAdmin ? <AdminAI settings={settings} save={save} /> : (
        <Card icon={Cpu} title="Модель ИИ" right={<span className="chip primary">{settings.model}</span>}>
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>ИИ подключает и настраивает администратор.</p>
        </Card>
      )}
      {settings.isAdmin && <AdminUsers settings={settings} save={save} />}
      {settings.isAdmin && (
        <Card icon={FolderOpen} title="Общая библиотека тем">
          <p className="muted" style={{ fontSize: 14, margin: 0 }}>
            Подпапки в <code style={{ wordBreak: "break-all" }}>{settings.contentDir}</code> — общие темы для всех пользователей
            (<code>topic.json</code> + файлы .md / .pdf / .jpg). Прогресс по ним у каждого свой. Подхватываются при запуске и по кнопке «Синхронизировать» на странице тем.
          </p>
        </Card>
      )}
    </div>
  );
}

function Card({ icon: Icon, title, right, children }) {
  return (
    <div className="card pad" style={{ marginBottom: 16 }}>
      <div className="row" style={{ marginBottom: 14 }}>
        <Icon size={20} color="var(--primary)" />
        <h3 className="grow" style={{ fontSize: 17 }}>{title}</h3>
        {right}
      </div>
      {children}
    </div>
  );
}

function Profile({ settings, save, logout, notify }) {
  const u = settings.user;
  const [name, setName] = useState(u.name);
  const [nativeLang, setNativeLang] = useState(settings.nativeLang);
  const [pw, setPw] = useState({ current: "", next: "" });
  const [pwOpen, setPwOpen] = useState(false);

  async function changePassword(e) {
    e.preventDefault();
    try {
      await api.post("/api/auth/password", pw);
      setPw({ current: "", next: "" });
      setPwOpen(false);
      notify("Пароль изменён");
    } catch (e) {
      notify(e.message);
    }
  }

  return (
    <Card icon={UserRound} title="Профиль" right={u.role === "admin" && <span className="chip good"><ShieldCheck size={13} /> админ</span>}>
      <div className="row" style={{ marginBottom: 18 }}>
        <div className="avatar lg">{initials(u.name)}</div>
        <div style={{ minWidth: 0 }}>
          <b style={{ fontSize: 17 }}>{u.name}</b>
          <div className="faint" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{u.email}</div>
        </div>
      </div>
      <div className="grid g2" style={{ gap: 12 }}>
        <div>
          <label className="label">Имя</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label className="label">Язык объяснений ИИ</label>
          <input className="input" value={nativeLang} onChange={(e) => setNativeLang(e.target.value)} />
        </div>
      </div>
      <div className="row wrap" style={{ marginTop: 14 }}>
        <button className="btn primary" onClick={() => save({ name, nativeLang })} disabled={!name.trim()}>Сохранить</button>
        <button className="btn" onClick={() => setPwOpen(!pwOpen)}><Lock size={16} /> Сменить пароль</button>
        <span className="grow" />
        <button className="btn danger" onClick={logout}><LogOut size={16} /> Выйти</button>
      </div>
      {pwOpen && (
        <form onSubmit={changePassword} className="grid g2" style={{ gap: 12, marginTop: 16 }}>
          <input className="input" type="password" autoComplete="current-password" placeholder="Текущий пароль" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
          <input className="input" type="password" autoComplete="new-password" placeholder="Новый пароль (от 6 символов)" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />
          <button className="btn primary" disabled={!pw.current || pw.next.length < 6}>Обновить пароль</button>
        </form>
      )}
    </Card>
  );
}

function AdminAI({ settings, save }) {
  const [key, setKey] = useState("");
  const [models, setModels] = useState(null);
  const [modelsErr, setModelsErr] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    api.get("/api/models").then(setModels).catch((e) => setModelsErr(e.message));
  }, []);
  const shown = useMemo(() => {
    if (!models) return [];
    const s = q.trim().toLowerCase();
    if (!s) return PICKS.map((id) => models.find((m) => m.id === id)).filter(Boolean);
    return models.filter((m) => m.id.toLowerCase().includes(s) || m.name.toLowerCase().includes(s)).slice(0, 30);
  }, [models, q]);
  const current = models?.find((m) => m.id === settings.model);

  return (
    <>
      <Card
        icon={KeyRound}
        title="API-ключ OpenRouter"
        right={settings.apiKeySet ? <span className="chip good"><CheckCircle2 size={13} /> подключён{settings.apiKeySource === "env" ? " (.env)" : ""}</span> : <span className="chip warn">не задан</span>}
      >
        <p className="muted" style={{ marginTop: 0, fontSize: 14 }}>
          Один ключ на всех пользователей. Создайте его на <a href="https://openrouter.ai/keys" target="_blank" rel="noreferrer" style={{ color: "var(--primary)", fontWeight: 700 }}>openrouter.ai/keys</a> — хранится только на этом сервере.
        </p>
        <div className="row stack-sm">
          <input className="input" type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={settings.apiKeySet ? "•••••••• (новый ключ, чтобы заменить)" : "sk-or-v1-..."} />
          <button className="btn primary" disabled={!key.trim()} onClick={() => save({ apiKey: key }).then(() => setKey(""))}>Сохранить</button>
        </div>
      </Card>

      <Card icon={Cpu} title="Модель" right={<span className="chip primary hide-sm">{settings.model}</span>}>
        <p className="faint" style={{ marginTop: 0 }}>
          Цена за 1 млн токенов (вход / выход). {current && <>Текущая: <b>{price(current)}</b>.</>} Значок <FileText size={12} style={{ verticalAlign: -1 }} /> — модель читает PDF.
        </p>
        <div className="row" style={{ marginBottom: 10, position: "relative" }}>
          <Search size={16} style={{ position: "absolute", left: 14, color: "var(--ink-3)" }} />
          <input className="input" style={{ paddingLeft: 38 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск: claude, gpt, gemini, deepseek…" />
        </div>
        {modelsErr && <div className="error-box">{modelsErr}</div>}
        {!models && !modelsErr && <Loader2 className="spin" />}
        <div style={{ display: "grid", gap: 6 }}>
          {shown.map((m) => (
            <button key={m.id} className={`option ${settings.model === m.id ? "sel" : ""}`} style={{ padding: "10px 14px", fontSize: 14 }} onClick={() => save({ model: m.id }, `Модель: ${m.name}`)}>
              <span className="grow" style={{ minWidth: 0 }}>
                <b style={{ display: "block" }}>{m.name}</b>
                <span className="faint" style={{ wordBreak: "break-all" }}>{m.id}</span>
              </span>
              {m.files && <FileText size={15} color="var(--ink-3)" />}
              <span className="chip">{price(m)}</span>
            </button>
          ))}
          {models && !shown.length && <div className="faint">Ничего не найдено</div>}
        </div>
      </Card>
    </>
  );
}

function AdminUsers({ settings, save }) {
  const [users, setUsers] = useState(null);
  useEffect(() => {
    api.get("/api/users").then(setUsers).catch(() => setUsers([]));
  }, []);
  return (
    <Card
      icon={Users}
      title="Пользователи"
      right={
        <label className="switch" title="Разрешить регистрацию">
          <span className="faint hide-sm">Регистрация</span>
          <input type="checkbox" checked={settings.allowRegistration} onChange={(e) => save({ allowRegistration: e.target.checked }, e.target.checked ? "Регистрация открыта" : "Регистрация закрыта")} />
          <i />
        </label>
      }
    >
      <p className="faint" style={{ marginTop: 0 }}>
        {settings.allowRegistration ? "Любой, у кого есть ссылка на приложение, может зарегистрироваться." : "Регистрация закрыта — новые пользователи не смогут создать аккаунт."}
      </p>
      {!users ? <Loader2 className="spin" /> : users.map((u) => (
        <div key={u.id} className="user-row">
          <div className="avatar">{initials(u.name)}</div>
          <div className="grow" style={{ minWidth: 0 }}>
            <b>{u.name}</b> {u.role === "admin" && <span className="chip good" style={{ height: 20 }}>админ</span>}
            <div className="faint" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{u.email}</div>
          </div>
          <div className="faint" style={{ textAlign: "right", whiteSpace: "nowrap" }}>
            {u.answers} отв.<br />{timeAgo(u.createdAt)}
          </div>
        </div>
      ))}
    </Card>
  );
}
