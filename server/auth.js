// Accounts and sessions: scrypt-hashed passwords, random session tokens in an httpOnly cookie.
import crypto from "node:crypto";
import { db, save, id, now, getConfig } from "./db.js";

const COOKIE = "lingvo_sid";
const SESSION_DAYS = 60;

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return { salt, hash };
}
function verifyPassword(password, user) {
  const { hash } = hashPassword(password, user.salt);
  return crypto.timingSafeEqual(Buffer.from(hash, "hex"), Buffer.from(user.passHash, "hex"));
}

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function startSession(req, res, user) {
  const token = crypto.randomBytes(32).toString("hex");
  (db.sessions ??= []).push({ hash: sha256(token), userId: user.id, createdAt: now() });
  save();
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: req.secure,
    maxAge: SESSION_DAYS * 86400_000,
    path: "/",
  });
}

export const publicUser = (u) => u && { id: u.id, name: u.name, email: u.email, role: u.role, nativeLang: u.nativeLang || "" };

export function currentUser(req) {
  const token = parseCookies(req)[COOKIE];
  if (!token) return null;
  const h = sha256(token);
  const s = db.sessions?.find((s) => s.hash === h);
  if (!s) return null;
  if (Date.now() - new Date(s.createdAt) > SESSION_DAYS * 86400_000) return null;
  return db.users.find((u) => u.id === s.userId) || null;
}

/** Middleware: every /api route except /api/auth/* needs a logged-in user. */
export function requireAuth(req, res, next) {
  const u = currentUser(req);
  if (!u) return res.status(401).json({ error: "Нужно войти в аккаунт", code: "auth" });
  req.user = u;
  next();
}

export const allowRegistration = () => getConfig().allowRegistration !== false;

// naive in-memory brute-force protection
const failures = new Map();
function tooMany(key) {
  const f = failures.get(key);
  return f && f.count >= 8 && Date.now() - f.at < 15 * 60_000;
}
function fail(key) {
  const f = failures.get(key);
  failures.set(key, { count: f && Date.now() - f.at < 15 * 60_000 ? f.count + 1 : 1, at: Date.now() });
}

/** Records created before accounts existed belong to the first registered user. */
function adoptOrphans(user) {
  for (const t of db.topics) {
    if (t.sourceDir) t.shared = true;
    else if (!t.userId) t.userId = user.id;
  }
  for (const m of db.materials) if (!m.sourcePath && !m.userId) m.userId = user.id;
  for (const list of [db.questions, db.answers, db.chats]) for (const x of list) x.userId ??= user.id;
}

export function mountAuth(app) {
  db.users ??= [];
  db.sessions ??= [];

  app.get("/api/auth/status", (req, res) => {
    res.json({ user: publicUser(currentUser(req)), allowRegistration: allowRegistration() || db.users.length === 0, firstUser: db.users.length === 0 });
  });

  app.post("/api/auth/register", (req, res) => {
    const name = String(req.body.name || "").trim().slice(0, 60);
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    if (db.users.length && !allowRegistration()) return res.status(403).json({ error: "Регистрация закрыта администратором" });
    if (!name) return res.status(400).json({ error: "Укажите имя" });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: "Некорректный email" });
    if (password.length < 6) return res.status(400).json({ error: "Пароль должен быть не короче 6 символов" });
    if (db.users.some((u) => u.email === email)) return res.status(409).json({ error: "Пользователь с таким email уже есть" });

    const { salt, hash } = hashPassword(password);
    const first = db.users.length === 0;
    const user = { id: id(), name, email, salt, passHash: hash, role: first ? "admin" : "user", hidden: [], createdAt: now() };
    db.users.push(user);
    if (first) adoptOrphans(user);
    startSession(req, res, user);
    res.json({ user: publicUser(user) });
  });

  app.post("/api/auth/login", (req, res) => {
    const email = String(req.body.email || "").trim().toLowerCase();
    const key = `${req.ip}|${email}`;
    if (tooMany(key)) return res.status(429).json({ error: "Слишком много попыток. Попробуйте через 15 минут." });
    const user = db.users.find((u) => u.email === email);
    if (!user || !verifyPassword(String(req.body.password || ""), user)) {
      fail(key);
      return res.status(401).json({ error: "Неверный email или пароль" });
    }
    failures.delete(key);
    startSession(req, res, user);
    res.json({ user: publicUser(user) });
  });

  app.post("/api/auth/logout", (req, res) => {
    const token = parseCookies(req)[COOKIE];
    if (token) {
      const h = sha256(token);
      db.sessions = db.sessions.filter((s) => s.hash !== h);
      save();
    }
    res.clearCookie(COOKIE, { path: "/" });
    res.json({ ok: true });
  });

  app.post("/api/auth/password", requireAuth, (req, res) => {
    const { current = "", next = "" } = req.body;
    if (!verifyPassword(String(current), req.user)) return res.status(400).json({ error: "Текущий пароль неверный" });
    if (String(next).length < 6) return res.status(400).json({ error: "Новый пароль должен быть не короче 6 символов" });
    const { salt, hash } = hashPassword(String(next));
    Object.assign(req.user, { salt, passHash: hash });
    save();
    res.json({ ok: true });
  });
}
