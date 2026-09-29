import "server-only";
// Word-by-word meaning of Spanish, sentence by sentence, so the English stays connected to the Spanish words
// (a natural translation like "Do you have a table?" for "¿Hay mesa?" hides what "hay" means).
import { MODELS } from "@/config/app";
import { GLOSS_SCHEMA, glossMessages, type Gloss } from "@/lib/glossPrompt";
import { chat } from "@/lib/openrouter";

export type { Gloss } from "@/lib/glossPrompt";

export async function glossLine(text: string): Promise<Gloss> {
  const res = await chat(MODELS.translator, glossMessages(text), { jsonSchema: GLOSS_SCHEMA, timeoutMs: 15_000 });
  return JSON.parse(res.content) as Gloss;
}
