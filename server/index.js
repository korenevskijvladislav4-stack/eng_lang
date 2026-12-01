import "dotenv/config";
import express from "express";
import multer from "multer";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { db, save, id, now, getConfig, setConfig, UPLOAD_DIR } from "./db.js";
import * as ai from "./ai.js";
import { syncContent, CONTENT_DIR } from "./content.js";
import { mountAuth, requireAuth, publicUser, allowRegistration } from "./auth.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.set("trust proxy", "loopback");
app.use(express.json({ limit: "5mb" }));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 32 * 1024 * 1024 } });

const MASTER_STREAK = 2; // correct answers in a row needed to retire a question

const wrap = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) res.status(e.status || (e instanceof ai.AIError ? 502 : 500)).json({ error: e.message || String(e) });
  }
};
const httpErr = (status, message) => Object.assign(new Error(message), { status });
const isAdmin = (u) => u.role === "admin";
const lang = (u) => u.nativeLang || getConfig().nativeLang || "русский";
const norm = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[’`´]/g, "'")
    .replace(/[^\p{L}\p{N}' ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

/* ---------- Visibility rules ----------
 * Topics: own (userId) or shared library from content/ (shared: true) unless the user hid it.
 * Materials: own, or shared ones (no userId) in a visible topic.
 * Questions, answers, chats: always strictly per user. */
const hidden = (u) => (u.hidden ??= []);
const canSeeTopic = (u, t) => t.userId === u.id || (t.shared && !hidden(u).includes(t.id));
const userTopics = (u) => db.topics.filter((t) => canSeeTopic(u, t));
const findTopic = (u, tid) => {
  const t = db.topics.find((t) => t.id === tid);
  if (!t || !canSeeTopic(u, t)) throw httpErr(404, "Тема не найдена");
  return t;
};
const canSeeMaterial = (u, m) => (m.userId ? m.userId === u.id : !hidden(u).includes(m.id));
const topicMaterials = (u, tid, ids) =>
  db.materials.filter((m) => m.topicId === tid && canSeeMaterial(u, m) && m.status === "ready" && (!ids?.length || ids.includes(m.id)));
const myQuestions = (u) => db.questions.filter((q) => q.userId === u.id);
const findQuestion = (u, qid) => {
  const q = db.questions.find((q) => q.id === qid && q.userId === u.id);
  if (!q) throw httpErr(404, "Вопрос не найден");
  return q;
};
const findChat = (u, cid) => {
  const c = db.chats.find((c) => c.id === cid && c.userId === u.id);
  if (!c) throw httpErr(404, "Диалог не найден");
  return c;
};

function topicStats(u, tid) {
  const qs = myQuestions(u).filter((q) => q.topicId === tid);
  const answered = qs.filter((q) => q.history.length);
  const tries = answered.flatMap((q) => q.history);
  return {
    questions: qs.length,
    mastered: qs.filter((q) => q.mastered).length,
    learning: answered.filter((q) => !q.mastered).length,
    accuracy: tries.length ? Math.round((tries.filter((h) => h.correct).length / tries.length) * 100) : null,
    materials: db.materials.filter((m) => m.topicId === tid && canSeeMaterial(u, m)).length,
    lastActivity: tries.reduce((a, h) => (h.at > a ? h.at : a), ""),
  };
}
const topicOut = (u, t) => ({ ...t, stats: topicStats(u, t.id), editable: t.userId === u.id || (t.shared && isAdmin(u)) });

/* ---------------- Auth ---------------- */

mountAuth(app);
app.use("/api", (req, res, next) => (req.path.startsWith("/auth/") ? next() : requireAuth(req, res, next)));

/* ---------------- Settings ---------------- */

app.get("/api/settings", (req, res) => {
  const c = getConfig();
  res.json({
    user: publicUser(req.user),
    isAdmin: isAdmin(req.user),
    apiKeySet: !!ai.apiKey(),
    apiKeySource: c.apiKey ? "settings" : process.env.OPENROUTER_API_KEY ? "env" : null,
    defaultModel: ai.DEFAULT_MODEL,
    model: ai.model(),
    nativeLang: lang(req.user),
    allowRegistration: allowRegistration(),
    contentDir: isAdmin(req.user) ? CONTENT_DIR : null,
  });
});
app.put("/api/settings", wrap(async (req, res) => {
  const u = req.user;
  if (typeof req.body.nativeLang === "string" && req.body.nativeLang.trim()) u.nativeLang = req.body.nativeLang.trim();
  if (typeof req.body.name === "string" && req.body.name.trim()) u.name = req.body.name.trim().slice(0, 60);
  const adminKeys = ["apiKey", "model", "allowRegistration"].filter((k) => req.body[k] !== undefined);
  if (adminKeys.length) {
    if (!isAdmin(u)) throw httpErr(403, "Эти настройки может менять только администратор");
    const patch = {};
    if (typeof req.body.apiKey === "string") patch.apiKey = req.body.apiKey.trim();
    if (typeof req.body.model === "string" && req.body.model.trim()) patch.model = req.body.model.trim();
    if (typeof req.body.allowRegistration === "boolean") patch.allowRegistration = req.body.allowRegistration;
    setConfig(patch);
  }
  save();
  res.json({ ok: true });
}));

app.get("/api/models", wrap(async (req, res) => {
  res.json(await ai.listModels());
}));

app.get("/api/users", wrap(async (req, res) => {
  if (!isAdmin(req.user)) throw httpErr(403, "Только для администратора");
  res.json(
    db.users.map((u) => ({
      ...publicUser(u),
      createdAt: u.createdAt,
      answers: db.answers.filter((a) => a.userId === u.id).length,
      topics: db.topics.filter((t) => t.userId === u.id).length,
    }))
  );
}));

/* ---------------- Topics ---------------- */

app.get("/api/topics", (req, res) => {
  res.json(userTopics(req.user).map((t) => topicOut(req.user, t)).sort((a, b) => (a.createdAt > b.createdAt ? 1 : -1)));
});
app.post("/api/topics", wrap(async (req, res) => {
  const { title, description = "", level = "B1", emoji = "📘", color = "violet" } = req.body;
  if (!title?.trim()) throw httpErr(400, "Укажите название темы");
  const t = { id: id(), userId: req.user.id, title: title.trim(), description, level, emoji, color, createdAt: now() };
  db.topics.push(t);
  save();
  res.json(t);
}));
app.get("/api/topics/:id", wrap(async (req, res) => {
  const u = req.user;
  const t = findTopic(u, req.params.id);
  res.json({
    ...topicOut(u, t),
    materials: db.materials
      .filter((m) => m.topicId === t.id && canSeeMaterial(u, m))
      .map((m) => ({ ...m, own: m.userId === u.id }))
      .sort((a, b) => (a.createdAt > b.createdAt ? 1 : -1)),
  });
}));
app.patch("/api/topics/:id", wrap(async (req, res) => {
  const u = req.user;
  const t = findTopic(u, req.params.id);
  if (!topicOut(u, t).editable) throw httpErr(403, "Общую тему из библиотеки может менять только администратор");
  for (const k of ["title", "description", "level", "emoji", "color"]) if (req.body[k] !== undefined) t[k] = req.body[k];
  save();
  res.json(t);
}));
app.delete("/api/topics/:id", wrap(async (req, res) => {
  const u = req.user;
  const t = findTopic(u, req.params.id);
  const mine = (x) => x.topicId === t.id && x.userId === u.id;
  // the user's own progress in this topic goes away in every case
  db.questions = db.questions.filter((q) => !mine(q));
  db.chats = db.chats.filter((c) => !mine(c));
  db.materials = db.materials.filter((m) => !mine(m));
  if (t.shared && !isAdmin(u)) {
    hidden(u).push(t.id); // shared library topic: just hide it for this user
  } else {
    if (t.sourceDir) (db.ignoredSources ??= []).push(t.sourceDir);
    db.topics = db.topics.filter((x) => x.id !== t.id);
    db.materials = db.materials.filter((m) => m.topicId !== t.id);
    db.questions = db.questions.filter((q) => q.topicId !== t.id);
    db.chats = db.chats.filter((c) => c.topicId !== t.id);
  }
  save();
  res.json({ ok: true });
}));

/* ---------------- Materials ---------------- */

async function processMaterial(m, file) {
  try {
    m.content = await ai.extractMaterial(file);
    const meta = await ai.describeMaterial(m.content);
    Object.assign(m, { title: m.title || meta.title, summary: meta.summary, level: meta.level, keyPoints: meta.key_points, status: "ready" });
  } catch (e) {
    Object.assign(m, { status: "error", error: e.message });
  }
  save();
}

app.post("/api/topics/:id/materials", upload.array("files", 10), wrap(async (req, res) => {
  const u = req.user;
  const t = findTopic(u, req.params.id);
  const created = [];
  for (const file of req.files || []) {
    file.originalname = Buffer.from(file.originalname, "latin1").toString("utf8");
    const m = { id: id(), userId: u.id, topicId: t.id, kind: "file", fileName: file.originalname, mime: file.mimetype, title: "", content: "", status: "processing", createdAt: now() };
    fs.writeFileSync(path.join(UPLOAD_DIR, m.id + path.extname(file.originalname)), file.buffer);
    db.materials.push(m);
    created.push(m);
    processMaterial(m, file); // background
  }
  if (req.body.text?.trim()) {
    const m = { id: id(), userId: u.id, topicId: t.id, kind: "text", title: req.body.title?.trim() || "", content: req.body.text.trim(), status: "processing", createdAt: now() };
    db.materials.push(m);
    created.push(m);
    ai.describeMaterial(m.content)
      .then((meta) => Object.assign(m, { title: m.title || meta.title, summary: meta.summary, level: meta.level, keyPoints: meta.key_points, status: "ready" }))
      .catch((e) => Object.assign(m, { title: m.title || "Заметка", status: "ready", summary: "", keyPoints: [], warn: e.message }))
      .finally(save);
  }
  save();
  res.json(created);
}));
app.post("/api/topics/:id/lesson", wrap(async (req, res) => {
  const u = req.user;
  const t = findTopic(u, req.params.id);
  const content = await ai.generateLesson(t, lang(u));
  const title = (content.match(/^#\s+(.+)$/m)?.[1] || `Урок: ${t.title}`).slice(0, 80);
  const m = { id: id(), userId: u.id, topicId: t.id, kind: "ai", title, content, status: "processing", createdAt: now() };
  db.materials.push(m);
  try {
    const meta = await ai.describeMaterial(content);
    Object.assign(m, { summary: meta.summary, level: meta.level, keyPoints: meta.key_points });
  } catch {}
  m.status = "ready";
  save();
  res.json(m);
}));
app.delete("/api/materials/:id", wrap(async (req, res) => {
  const u = req.user;
  const m = db.materials.find((m) => m.id === req.params.id && canSeeMaterial(u, m));
  if (!m) throw httpErr(404, "Материал не найден");
  if (m.userId === u.id) {
    db.materials = db.materials.filter((x) => x.id !== m.id);
  } else if (isAdmin(u)) {
    if (m.sourcePath) (db.ignoredSources ??= []).push(m.sourcePath); // don't re-import on next sync
    db.materials = db.materials.filter((x) => x.id !== m.id);
  } else {
    hidden(u).push(m.id);
  }
  save();
  res.json({ ok: true });
}));
app.get("/api/materials/:id/file", (req, res) => {
  const m = db.materials.find((m) => m.id === req.params.id && canSeeMaterial(req.user, m));
  const f = m && (m.sourcePath || path.join(UPLOAD_DIR, m.id + path.extname(m.fileName || "")));
  if (!f || !fs.existsSync(f)) return res.status(404).end();
  res.sendFile(path.resolve(f));
});
app.post("/api/content/sync", wrap(async (req, res) => {
  if (!isAdmin(req.user)) throw httpErr(403, "Синхронизацию библиотеки запускает администратор");
  res.json(await syncContent());
}));

/* ---------------- Questions & quizzes ---------------- */

const publicQ = (q, review = false) => ({
  id: q.id,
  type: q.type,
  typeLabel: ai.QUESTION_TYPES[q.type],
  instruction: q.instruction,
  prompt: q.prompt,
  options: q.type === "multiple_choice" ? [...q.options].sort(() => Math.random() - 0.5) : [],
  skill: q.skill,
  streak: q.streak,
  review,
});

app.post("/api/topics/:id/quiz", wrap(async (req, res) => {
  const u = req.user;
  const t = findTopic(u, req.params.id);
  const count = Math.min(Math.max(+req.body.count || 10, 3), 25);
  const types = req.body.types?.length ? req.body.types.filter((x) => ai.QUESTION_TYPES[x]) : Object.keys(ai.QUESTION_TYPES);
  const difficulty = req.body.difficulty || "соответствует уровню темы";
  const materialIds = req.body.materialIds || [];
  const reviewShare = req.body.mode === "new" ? 0 : req.body.mode === "review" ? 1 : 0.4;

  const asked = myQuestions(u).filter((q) => q.topicId === t.id);
  const pool = asked.filter((q) => !q.mastered && (!materialIds.length || materialIds.includes(q.materialId)));
  // Review: questions answered wrong / not yet mastered — weakest first.
  const review = pool
    .filter((q) => q.history.length)
    .sort((a, b) => a.streak - b.streak || (a.lastAt > b.lastAt ? 1 : -1))
    .slice(0, Math.round(count * reviewShare));

  const newCount = count - review.length;
  const fresh = [];
  if (newCount > 0) {
    const weak = {};
    for (const q of asked) if (q.history.some((h) => !h.correct)) weak[q.skill] = (weak[q.skill] || 0) + 1;
    const generated = await ai.generateQuestions({
      topic: t,
      materials: topicMaterials(u, t.id, materialIds),
      count: newCount,
      types,
      difficulty,
      avoid: asked.slice(-200).map((q) => q.prompt),
      weakSkills: Object.entries(weak).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([s]) => s),
      nativeLang: lang(u),
    });
    const seen = new Set(asked.map((q) => norm(q.prompt)));
    for (const g of generated) {
      const key = norm(g.prompt);
      if (seen.has(key)) continue;
      seen.add(key);
      if (g.type === "multiple_choice" && !g.options.some((o) => norm(o) === norm(g.answer))) g.options = [...g.options.slice(0, 3), g.answer];
      const q = {
        id: id(),
        userId: u.id,
        topicId: t.id,
        materialId: materialIds.length === 1 ? materialIds[0] : null,
        ...g,
        history: [],
        streak: 0,
        mastered: false,
        createdAt: now(),
        lastAt: "",
      };
      db.questions.push(q);
      fresh.push(q);
    }
    save();
  }
  const questions = [...fresh.map((q) => publicQ(q)), ...review.map((q) => publicQ(q, true))].sort(() => Math.random() - 0.5);
  if (!questions.length) throw httpErr(400, "Нет вопросов для повторения — все освоены! Выберите режим «Только новые».");
  res.json({ topicId: t.id, questions });
}));

app.post("/api/questions/:id/answer", wrap(async (req, res) => {
  const u = req.user;
  const q = findQuestion(u, req.params.id);
  const given = String(req.body.answer ?? "").trim();
  let correct, feedback = "", corrected = "";
  const accepted = [q.answer, ...(q.acceptable_answers || [])].map(norm);
  if (q.type === "multiple_choice") {
    correct = norm(given) === norm(q.answer);
  } else if (!given) {
    correct = false;
    feedback = "Ответ пустой.";
  } else if (accepted.includes(norm(given)) || (q.type === "fill_blank" && accepted.some((a) => norm(q.prompt.replace(/_{2,}/, a)) === norm(given)))) {
    correct = true;
  } else {
    ({ correct, feedback, corrected } = await ai.gradeAnswer(q, given));
  }
  q.history.push({ correct, at: now(), given });
  q.streak = correct ? q.streak + 1 : 0;
  q.mastered = q.streak >= MASTER_STREAK;
  q.lastAt = now();
  db.answers.push({ userId: u.id, qid: q.id, topicId: q.topicId, correct, at: now() });
  save();
  res.json({ correct, feedback, corrected, answer: q.answer, acceptable: q.acceptable_answers, explanation: q.explanation, streak: q.streak, mastered: q.mastered, needed: MASTER_STREAK });
}));

app.get("/api/topics/:id/questions", wrap(async (req, res) => {
  const u = req.user;
  findTopic(u, req.params.id);
  res.json(
    myQuestions(u)
      .filter((q) => q.topicId === req.params.id)
      .map((q) => ({ ...q, typeLabel: ai.QUESTION_TYPES[q.type], tries: q.history.length, wrong: q.history.filter((h) => !h.correct).length }))
      .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1))
  );
}));
app.post("/api/questions/:id/reset", wrap(async (req, res) => {
  Object.assign(findQuestion(req.user, req.params.id), { streak: 0, mastered: false });
  save();
  res.json({ ok: true });
}));
app.delete("/api/questions/:id", wrap(async (req, res) => {
  const q = findQuestion(req.user, req.params.id);
  db.questions = db.questions.filter((x) => x !== q);
  save();
  res.json({ ok: true });
}));

/* ---------------- Stats ---------------- */

app.get("/api/stats", (req, res) => {
  const u = req.user;
  const answers = db.answers.filter((a) => a.userId === u.id);
  const qs = myQuestions(u);
  const dayKey = (d) => new Date(d).toLocaleDateString("sv-SE"); // local YYYY-MM-DD
  const days = [];
  const today = new Date();
  for (let i = 13; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const key = dayKey(d);
    const list = answers.filter((a) => dayKey(a.at) === key);
    days.push({ date: key, total: list.length, correct: list.filter((a) => a.correct).length });
  }
  const activeDays = new Set(answers.map((a) => dayKey(a.at)));
  let streak = 0;
  for (let d = new Date(today); ; d.setDate(d.getDate() - 1)) {
    const key = dayKey(d);
    if (activeDays.has(key)) streak++;
    else if (key !== dayKey(today)) break;
  }
  const mistakes = qs
    .filter((q) => !q.mastered && q.history.length && !q.history.at(-1).correct)
    .sort((a, b) => (b.lastAt > a.lastAt ? 1 : -1))
    .slice(0, 6)
    .map((q) => ({ id: q.id, topicId: q.topicId, prompt: q.prompt, answer: q.answer, skill: q.skill, topic: db.topics.find((t) => t.id === q.topicId)?.title }));
  res.json({
    topics: userTopics(u).length,
    questions: qs.length,
    mastered: qs.filter((q) => q.mastered).length,
    answers: answers.length,
    accuracy: answers.length ? Math.round((answers.filter((a) => a.correct).length / answers.length) * 100) : null,
    streak,
    days,
    mistakes,
  });
});

/* ---------------- Chat ---------------- */

app.get("/api/chats", (req, res) => {
  res.json(
    db.chats
      .filter((c) => c.userId === req.user.id)
      .map(({ messages, ...c }) => ({ ...c, count: messages.length, topic: db.topics.find((t) => t.id === c.topicId)?.title }))
      .sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1))
  );
});
app.post("/api/chats", wrap(async (req, res) => {
  const topicId = req.body.topicId || null;
  if (topicId) findTopic(req.user, topicId);
  const c = { id: id(), userId: req.user.id, topicId, title: "Новый диалог", messages: [], createdAt: now(), updatedAt: now() };
  db.chats.push(c);
  save();
  res.json(c);
}));
app.get("/api/chats/:id", wrap(async (req, res) => {
  const c = findChat(req.user, req.params.id);
  res.json({ ...c, topic: db.topics.find((t) => t.id === c.topicId) || null });
}));
app.delete("/api/chats/:id", wrap(async (req, res) => {
  const c = findChat(req.user, req.params.id);
  db.chats = db.chats.filter((x) => x !== c);
  save();
  res.json({ ok: true });
}));

app.post("/api/chats/:id/messages", wrap(async (req, res) => {
  const u = req.user;
  const c = findChat(u, req.params.id);
  const content = String(req.body.content || "").trim();
  if (!content) throw httpErr(400, "Пустое сообщение");

  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive", "X-Accel-Buffering": "no" });
  const send = (o) => res.write(`data: ${JSON.stringify(o)}\n\n`);

  const isFirst = c.messages.length === 0;
  c.messages.push({ role: "user", content, at: now() });
  const topic = db.topics.find((t) => t.id === c.topicId);
  const mistakes = myQuestions(u)
    .filter((q) => (!topic || q.topicId === topic.id) && q.history.length && !q.history.at(-1).correct)
    .slice(-10)
    .map((q) => ({ prompt: q.prompt, given: q.history.at(-1).given, answer: q.answer }));
  try {
    const text = await ai.streamChat({
      system: ai.tutorSystem({ nativeLang: lang(u), topic, materials: topic ? topicMaterials(u, topic.id) : [], mistakes }),
      messages: c.messages.map((m) => ({ role: m.role, content: m.content })),
      onText: (t) => send({ type: "delta", text: t }),
    });
    c.messages.push({ role: "assistant", content: text, at: now() });
    c.updatedAt = now();
    if (isFirst) {
      c.title = await ai.chatTitle(content);
      send({ type: "title", title: c.title });
    }
    send({ type: "done" });
  } catch (e) {
    c.messages.pop(); // let the user retry
    send({ type: "error", error: e.message });
  }
  save();
  res.end();
}));

/* ---------------- Static (production) ---------------- */

const dist = path.join(__dirname, "..", "dist");
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (req, res) => res.sendFile(path.join(dist, "index.html")));
}

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`Lingvo → http://localhost:${PORT}`);
  syncContent()
    .then((r) => (r.topics + r.materials ? console.log(`content/: +${r.topics} тем, +${r.materials} материалов`) : null))
    .catch((e) => console.error("content sync:", e.message));
});
