import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.join(__dirname, "..", "data");
export const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
const DB_FILE = path.join(DATA_DIR, "db.json");
const CONFIG_FILE = path.join(DATA_DIR, "config.json");

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const empty = () => ({ users: [], sessions: [], topics: [], materials: [], questions: [], chats: [], answers: [] });

function load(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

export const db = Object.assign(empty(), load(DB_FILE, {}));
let config = load(CONFIG_FILE, {});

let saveTimer = null;
export function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 150);
}
export function flush() {
  const tmp = DB_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
  fs.renameSync(tmp, DB_FILE);
}
process.on("exit", () => {
  clearTimeout(saveTimer);
  try { flush(); } catch {}
});

export function getConfig() {
  return config;
}
export function setConfig(patch) {
  config = { ...config, ...patch };
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2));
  return config;
}

export const id = () => crypto.randomUUID().slice(0, 12);
export const now = () => new Date().toISOString();
