// AI layer: all model calls go through OpenRouter (OpenAI-compatible Chat Completions API).
import { z } from "zod";
import { getConfig } from "./db.js";

const BASE_URL = "https://openrouter.ai/api/v1";
export const DEFAULT_MODEL = "anthropic/claude-opus-5.5";

export function apiKey() {
  return getConfig().apiKey || process.env.OPENROUTER_API_KEY || "";
}
export function model() {
  return getConfig().model || process.env.OPENROUTER_MODEL || DEFAULT_MODEL;
}

export class AIError extends Error {}

function httpError(status, body) {
  const msg = body?.error?.message || body?.message || `HTTP ${status}`;
  if (status === 401) return new AIError("Неверный API-ключ OpenRouter. Проверьте его в Настройках.");
  if (status === 402) return new AIError("На балансе OpenRouter недостаточно кредитов. Пополните его на openrouter.ai/credits.");
  if (status === 403) return new AIError("Запрос отклонён модерацией OpenRouter: " + msg);
  if (status === 404) return new AIError(`Модель «${model()}» не найдена на OpenRouter (${msg}). Выберите другую в Настройках.`);
  if (status === 408) return new AIError("ИИ не успел ответить. Попробуйте ещё раз.");
  if (status === 429) return new AIError("Слишком много запросов к ИИ. Подождите немного и попробуйте снова.");
  if (status >= 500) return new AIError("Провайдер модели временно недоступен. Попробуйте позже или выберите другую модель.");
  return new AIError(`Ошибка OpenRouter (${status}): ${msg}`);
}

/**
 * One streamed chat completion. Returns the full text; calls onText for each chunk.
 * system: array of strings (the last one is marked cacheable for providers that support prompt caching).
 */
async function complete({ system = [], messages, maxTokens = 16000, effort, schema, onText }) {
  const key = apiKey();
  if (!key) throw new AIError("API-ключ OpenRouter не задан. Откройте Настройки и вставьте ключ.");
  const m = model();
  const cache = m.startsWith("anthropic/");
  const sys = system.length
    ? [{
        role: "system",
        content: system.map((text, i) => ({
          type: "text",
          text,
          ...(cache && i === system.length - 1 && text.length > 2000 ? { cache_control: { type: "ephemeral" } } : {}),
        })),
      }]
    : [];

  const body = {
    model: m,
    messages: [...sys, ...messages],
    max_tokens: maxTokens,
    stream: true,
    ...(effort ? { reasoning: { effort, exclude: true } } : {}),
    ...(schema
      ? {
          response_format: { type: "json_schema", json_schema: { name: "result", strict: true, schema: jsonSchema(schema) } },
          provider: { require_parameters: true },
        }
      : {}),
  };

  let res;
  try {
    res = await fetch(`${BASE_URL}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "X-Title": "Lingvo English Tutor" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new AIError("Нет соединения с OpenRouter. Проверьте интернет.");
  }
  if (!res.ok) throw httpError(res.status, await res.json().catch(() => ({})));

  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "", text = "", finish = null;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith("data:")) continue; // SSE comments like ": OPENROUTER PROCESSING"
      const data = line.slice(5).trim();
      if (data === "[DONE]") continue;
      let chunk;
      try {
        chunk = JSON.parse(data);
      } catch {
        continue;
      }
      if (chunk.error) throw httpError(chunk.error.code || 500, chunk);
      const choice = chunk.choices?.[0];
      const piece = choice?.delta?.content;
      if (piece) {
        text += piece;
        onText?.(piece);
      }
      if (choice?.finish_reason) finish = choice.finish_reason;
    }
  }
  if (finish === "content_filter") throw new AIError("ИИ отказался обрабатывать этот запрос.");
  if (finish === "length" && schema) throw new AIError("Ответ ИИ оказался слишком длинным — попробуйте меньше вопросов.");
  if (!text.trim()) throw new AIError("ИИ вернул пустой ответ. Попробуйте ещё раз.");
  return text;
}

/** zod → JSON Schema in the strict form structured outputs expect. */
function jsonSchema(schema) {
  const s = z.toJSONSchema(schema);
  delete s.$schema;
  (function strict(node) {
    if (!node || typeof node !== "object") return;
    if (node.type === "object" && node.properties) {
      node.additionalProperties = false;
      node.required = Object.keys(node.properties);
    }
    Object.values(node).forEach(strict);
  })(s);
  return s;
}

async function parse(schema, opts) {
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await complete({ ...opts, schema });
    try {
      const json = JSON.parse(text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ""));
      return schema.parse(json);
    } catch (e) {
      lastErr = e;
    }
  }
  console.error("Bad structured output:", lastErr?.message);
  throw new AIError("ИИ вернул ответ в неожиданном формате. Попробуйте ещё раз.");
}

/* ---------------- Models list (for settings) ---------------- */

let modelsCache = { at: 0, list: [] };
export async function listModels() {
  if (Date.now() - modelsCache.at < 3600_000 && modelsCache.list.length) return modelsCache.list;
  const res = await fetch(`${BASE_URL}/models`);
  if (!res.ok) throw new AIError("Не удалось загрузить список моделей OpenRouter");
  const { data } = await res.json();
  modelsCache = {
    at: Date.now(),
    list: data
      .filter((m) => m.supported_parameters?.includes("structured_outputs") && !m.id.endsWith(":batch"))
      .map((m) => ({
        id: m.id,
        name: m.name,
        prompt: +m.pricing?.prompt * 1e6,
        completion: +m.pricing?.completion * 1e6,
        files: m.architecture?.input_modalities?.includes("file") || false,
      })),
  };
  return modelsCache.list;
}

/* ---------------- Materials ---------------- */

function filePart(file) {
  const data = file.buffer.toString("base64");
  if (file.mimetype === "application/pdf")
    return { type: "file", file: { filename: file.originalname || "material.pdf", file_data: `data:application/pdf;base64,${data}` } };
  if (file.mimetype.startsWith("image/")) return { type: "image_url", image_url: { url: `data:${file.mimetype};base64,${data}` } };
  return { type: "text", text: `Содержимое файла «${file.originalname}»:\n\n${file.buffer.toString("utf8")}` };
}

export async function extractMaterial(file) {
  return complete({
    maxTokens: 32000,
    system: [
      "You convert English-learning materials (tutor handouts, worksheets, textbook pages, notes) into clean Markdown. " +
        "Transcribe ALL learning content faithfully: rules, explanations, tables, vocabulary lists, examples, exercises (keep numbering and blanks as ___). " +
        "Keep the original language of each fragment (English and Russian). Use headings, lists and tables. " +
        "Do not add commentary, do not solve exercises, do not invent content. Output only the Markdown.",
    ],
    messages: [{ role: "user", content: [filePart(file), { type: "text", text: "Преобразуй этот материал в Markdown." }] }],
  });
}

const MaterialMeta = z.object({
  title: z.string().describe("Short title of the material in Russian or English, max 60 chars"),
  summary: z.string().describe("2-3 sentence summary in Russian: what the learner will practice"),
  level: z.enum(["A1", "A2", "B1", "B2", "C1", "C2"]),
  key_points: z.array(z.string()).describe("4-8 key points / rules / vocabulary themes, in Russian, short"),
});

export async function describeMaterial(markdown) {
  return parse(MaterialMeta, {
    maxTokens: 4000,
    effort: "low",
    messages: [{ role: "user", content: `Опиши этот учебный материал по английскому:\n\n<material>\n${markdown.slice(0, 60000)}\n</material>` }],
  });
}

export async function generateLesson(topic, nativeLang) {
  return complete({
    maxTokens: 16000,
    system: [
      `You are an expert, warm English teacher. Write a compact but complete lesson in Markdown for a ${nativeLang}-speaking learner. ` +
        `Explanations in ${nativeLang}, all examples in English with translations. Structure: короткое введение, правила (с таблицами), ` +
        "типичные ошибки, 10+ примеров, полезная лексика, мини-упражнения в конце (без ответов). No preamble — start with a # heading.",
    ],
    messages: [{ role: "user", content: `Тема: ${topic.title}\nОписание: ${topic.description || "-"}\nУровень: ${topic.level || "B1"}` }],
  });
}

/* ---------------- Quiz generation ---------------- */

export const QUESTION_TYPES = {
  multiple_choice: "Выбор ответа",
  fill_blank: "Вставить пропуск",
  translate_to_en: "Перевод на английский",
  translate_from_en: "Перевод на русский",
  error_correction: "Исправить ошибку",
  open: "Свободный ответ",
};

const GeneratedQuestion = z.object({
  type: z.enum(Object.keys(QUESTION_TYPES)),
  instruction: z.string().describe("Short task instruction in Russian, e.g. 'Выберите правильную форму глагола'"),
  prompt: z.string().describe("The question itself. For fill_blank use ___ for the gap. For error_correction give the sentence containing exactly one error."),
  options: z.array(z.string()).describe("For multiple_choice: exactly 4 distinct options, one correct. Otherwise empty array."),
  answer: z.string().describe("The single best correct answer (for multiple_choice: copy the exact text of the correct option)"),
  acceptable_answers: z.array(z.string()).describe("Other fully correct variants (contractions, synonyms, word order). May be empty."),
  explanation: z.string().describe("Explanation in Russian, 1-3 sentences: why this is correct, the rule behind it"),
  skill: z.string().describe("What is tested, short, in Russian, e.g. 'Present Perfect', 'Лексика: еда'"),
});
const QuizSchema = z.object({ questions: z.array(GeneratedQuestion) });

export async function generateQuestions({ topic, materials, count, types, difficulty, avoid, weakSkills, nativeLang }) {
  const materialText = materials.length
    ? materials.map((m) => `<material title="${m.title}">\n${m.content}\n</material>`).join("\n\n").slice(0, 120000)
    : "(материалов нет — опирайся на название и описание темы)";
  const avoidText = avoid.length ? avoid.map((q) => `- ${q}`).join("\n") : "(пока нет)";

  const out = await parse(QuizSchema, {
    maxTokens: 20000,
    effort: "medium",
    system: [
      `You create English test questions for a ${nativeLang}-speaking learner. Questions must be grounded in the given topic and materials, ` +
        "unambiguous, with exactly one correct meaning, natural modern English. Mix sentence contexts (work, travel, daily life, culture) so every set feels fresh. " +
        "Never repeat or lightly paraphrase previously asked questions — use new sentences, new vocabulary, new angles on the rules.",
      `ТЕМА: ${topic.title}\nОПИСАНИЕ: ${topic.description || "-"}\nУРОВЕНЬ: ${topic.level || "B1"}\n\nМАТЕРИАЛЫ:\n${materialText}`,
    ],
    messages: [
      {
        role: "user",
        content:
          `Сгенерируй ровно ${count} новых вопросов.\n` +
          `Разрешённые типы: ${types.join(", ")} (распредели примерно поровну).\n` +
          `Сложность: ${difficulty}.\n` +
          (weakSkills.length ? `Слабые места ученика (удели им больше внимания): ${weakSkills.join(", ")}.\n` : "") +
          `\nУже заданные вопросы — НЕ повторяй их и не перефразируй:\n${avoidText}\n\n` +
          `Случайный seed для разнообразия: ${Math.random().toString(36).slice(2, 8)}`,
      },
    ],
  });
  return out.questions;
}

/* ---------------- Grading ---------------- */

const Grade = z.object({
  correct: z.boolean().describe("true if the learner's answer is correct in meaning AND grammar (ignore capitalization/punctuation, minor typos in non-target words)"),
  feedback: z.string().describe("Short friendly feedback in Russian (1-2 sentences). If wrong — what exactly is wrong."),
  corrected: z.string().describe("The learner's answer corrected into a fully correct version (or the same if correct)"),
});

export async function gradeAnswer(q, userAnswer) {
  return parse(Grade, {
    maxTokens: 2000,
    effort: "low",
    messages: [
      {
        role: "user",
        content:
          `Проверь ответ ученика.\nТип задания: ${q.type}\nИнструкция: ${q.instruction}\nВопрос: ${q.prompt}\n` +
          `Эталонный ответ: ${q.answer}\nДопустимые варианты: ${q.acceptable_answers.join(" | ") || "-"}\n\nОтвет ученика: ${userAnswer}`,
      },
    ],
  });
}

/* ---------------- Chat ---------------- */

export function tutorSystem({ nativeLang, topic, materials, mistakes }) {
  const parts = [
    `Ты — тёплый, терпеливый и очень понятный репетитор английского языка. Ученик говорит на языке: ${nativeLang}. ` +
      "Объясняй на родном языке ученика, примеры давай на английском с переводом. «Разжёвывай»: простыми словами, по шагам, с аналогиями, " +
      "таблицами и контрастными парами примеров (правильно ✅ / неправильно ❌). Используй Markdown. " +
      "Если ученик пишет по-английски — мягко исправляй ошибки. Если просят потренироваться — давай задания по одному и проверяй. " +
      "Будь кратким, если вопрос простой.",
  ];
  let ctx = "";
  if (topic) ctx += `Текущая тема ученика: «${topic.title}» (${topic.level || ""}). ${topic.description || ""}\n`;
  if (materials?.length)
    ctx += "\nМатериалы ученика по этой теме (от репетитора):\n" +
      materials.map((m) => `<material title="${m.title}">\n${m.content}\n</material>`).join("\n").slice(0, 100000);
  if (mistakes?.length)
    ctx += "\n\nНедавние ошибки ученика в тестах (учитывай при объяснениях):\n" +
      mistakes.map((m) => `- ${m.prompt} → ответил «${m.given}», верно «${m.answer}»`).join("\n");
  if (ctx) parts.push(ctx);
  return parts;
}

export async function streamChat({ system, messages, onText }) {
  return complete({ system, messages, maxTokens: 16000, onText });
}

export async function chatTitle(text) {
  try {
    const t = await parse(z.object({ title: z.string() }), {
      maxTokens: 1000,
      effort: "low",
      messages: [{ role: "user", content: `Придумай короткое название (2-5 слов, по-русски) для диалога, начинающегося так:\n${text.slice(0, 1000)}` }],
    });
    return t.title.slice(0, 60);
  } catch {
    return text.slice(0, 40);
  }
}
