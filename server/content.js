// Imports topics and materials from the content/ folder.
// Layout:  content/<topic-folder>/topic.json   (optional: title, description, level, emoji, color)
//          content/<topic-folder>/*.md | *.txt | *.pdf | *.png | *.jpg   → materials
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { db, save, id, now } from "./db.js";
import * as ai from "./ai.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const CONTENT_DIR = path.join(__dirname, "..", "content");

const MIME = { ".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".md": "text/markdown", ".txt": "text/plain" };

let running = null;
export function syncContent() {
  running ??= doSync().finally(() => (running = null));
  return running;
}

async function doSync() {
  const result = { topics: 0, materials: 0, updated: 0, errors: [] };
  if (!fs.existsSync(CONTENT_DIR)) return result;
  for (const dir of fs.readdirSync(CONTENT_DIR, { withFileTypes: true })) {
    if (!dir.isDirectory() || dir.name.startsWith(".") || dir.name.startsWith("_")) continue;
    const full = path.join(CONTENT_DIR, dir.name);
    let meta = {};
    try {
      meta = JSON.parse(fs.readFileSync(path.join(full, "topic.json"), "utf8"));
    } catch {}
    if (db.ignoredSources?.includes(dir.name)) continue;
    let topic = db.topics.find((t) => t.sourceDir === dir.name);
    if (!topic) {
      topic = { id: id(), sourceDir: dir.name, title: dir.name, description: "", level: "B1", emoji: "📘", color: "violet", createdAt: now() };
      db.topics.push(topic);
      result.topics++;
    }
    topic.shared = true; // library topics are visible to every user; progress stays per user
    for (const k of ["title", "description", "level", "emoji", "color"]) if (meta[k]) topic[k] = meta[k];

    for (const f of fs.readdirSync(full)) {
      const ext = path.extname(f).toLowerCase();
      if (!MIME[ext] || f.toLowerCase() === "readme.md") continue;
      const fp = path.join(full, f);
      if (db.ignoredSources?.includes(fp)) continue;
      const mtime = fs.statSync(fp).mtimeMs;
      let m = db.materials.find((m) => m.sourcePath === fp);
      // skip unchanged files (but describe text materials once an API key becomes available)
      if (m && m.sourceMtime === mtime && m.status !== "error" && (m.summary || !ai.apiKey())) continue;
      if (!m) {
        m = { id: id(), topicId: topic.id, kind: "content", fileName: f, mime: MIME[ext], sourcePath: fp, title: "", createdAt: now() };
        db.materials.push(m);
        result.materials++;
      } else result.updated++;
      Object.assign(m, { status: "processing", sourceMtime: mtime, error: undefined });
      save();
      try {
        const buffer = fs.readFileSync(fp);
        const isText = ext === ".md" || ext === ".txt";
        m.content = isText ? buffer.toString("utf8") : await ai.extractMaterial({ buffer, mimetype: MIME[ext], originalname: f });
        m.title = m.content.match(/^#\s+(.+)$/m)?.[1]?.trim() || path.basename(f, ext);
        try {
          const d = await ai.describeMaterial(m.content);
          Object.assign(m, { summary: d.summary, level: d.level, keyPoints: d.key_points });
        } catch (e) {
          if (!isText) throw e;
          m.summary ??= "";
          m.keyPoints ??= [];
        }
        m.status = "ready";
      } catch (e) {
        Object.assign(m, { status: "error", error: e.message });
        result.errors.push(`${f}: ${e.message}`);
      }
      save();
    }
  }
  save();
  return result;
}
