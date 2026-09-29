import "server-only";
// Word-by-word meaning of a Spanish sentence, so the English stays connected to the Spanish words
// (a natural translation like "Do you have a table?" for "¿Hay mesa?" hides what "hay" means).
import { MODELS } from "@/config/app";
import { chat } from "@/lib/openrouter";

export interface Gloss {
  words: { es: string; en: string }[];
  literal: string; // English that follows the Spanish structure
}

const GLOSS_SCHEMA = {
  name: "gloss",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["words", "literal"],
    properties: {
      words: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["es", "en"],
          properties: { es: { type: "string" }, en: { type: "string" } },
        },
      },
      literal: { type: "string" },
    },
  },
} as const;

const SYSTEM = `Explain a Mexican Spanish sentence to a beginner, word by word.
- "words": the sentence split into words in order (keep fixed chunks together, e.g. "me llamo", "por favor", "¿qué onda?"), each with its meaning in this sentence in 1–3 English words. Keep the Spanish exactly as written, punctuation removed.
- "literal": readable English that keeps the Spanish order and structure, so each part maps to the Spanish; add only the small words English needs (a, the, do). E.g. "¿Hay mesa?" → "Is there a table?", not "Do you have a table?".`;

export async function glossLine(text: string): Promise<Gloss> {
  const res = await chat(MODELS.helper, [
    { role: "system", content: SYSTEM },
    { role: "user", content: text },
  ], { jsonSchema: GLOSS_SCHEMA, timeoutMs: 15_000 });
  return JSON.parse(res.content) as Gloss;
}
