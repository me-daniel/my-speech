import "server-only";
// "About me": the learner describes himself in English; a model writes short Spanish sentences he can say in small talk
// (plus questions to ask back). They become items and are introduced as new words in his next lessons.
import { MODELS } from "@/config/app";
import { getDb, getDoc, rowToItem, setDoc } from "@/lib/db";
import { chat } from "@/lib/openrouter";
import { runQa } from "@/lib/review";
import { LANGUAGE_RULES } from "@/lib/style";
import type { Item } from "@/lib/types";
import { LEARNER_NAME } from "@/config/learner";

type Row = Record<string, unknown>;

export const DEFAULT_FACTS = `My name is ${LEARNER_NAME}, I'm from Germany.
I'm a developer in Hamburg, and I love cooking and hiking.
Next year I'm travelling around Mexico for a few weeks.
I'm learning Spanish and still speak only a little.`;

const SCHEMA = {
  name: "about_me",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["phrases"],
    properties: {
      phrases: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["es", "en"],
          properties: { es: { type: "string" }, en: { type: "string" } },
        },
      },
    },
  },
} as const;

const SYSTEM = `Write the Spanish a beginner (A1) needs to talk about himself in small talk with young people in Guadalajara.
From his notes, write 10–14 short sentences he would say about himself (max 8 words each, first person, simple present tense, common words), and 3–4 short questions to ask back (e.g. "¿Y tú, qué estudias?"). Neutral everyday Spanish as said in Mexico, no slang.
Each with its English meaning. Don't invent facts that aren't in his notes.

${LANGUAGE_RULES}`;

export function aboutMeFacts(): string {
  return getDoc<string>("about_me_facts") ?? DEFAULT_FACTS;
}

export function aboutMeItems(): (Item & { learned: boolean })[] {
  const rows = getDb()
    .prepare(
      `SELECT i.*, (s.item_id IS NOT NULL) AS learned FROM items i LEFT JOIN srs_state s ON s.item_id = i.id
       WHERE i.topic = 'about_me' ORDER BY i.rowid`,
    )
    .all() as Row[];
  return rows.map((r) => ({ ...rowToItem(r), learned: !!r.learned }));
}

const slug = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50);

// Replaces the not-yet-learned personal phrases with new ones; learned ones stay.
export async function generateAboutMe(facts: string): Promise<(Item & { learned: boolean })[]> {
  setDoc("about_me_facts", facts);
  const res = await chat(MODELS.aboutMe, [
    { role: "system", content: SYSTEM },
    { role: "user", content: facts },
  ], { jsonSchema: SCHEMA, timeoutMs: 30_000 });
  let phrases = (JSON.parse(res.content) as { phrases: { es: string; en: string }[] }).phrases;

  // A beginner learns these by heart, so they get the same quality check as other generated Spanish.
  const qa = await runQa(phrases.map((p) => ({ text: p.es, context: `a sentence ${LEARNER_NAME} says about himself in small talk` })), {
    source: "planner",
  });
  phrases = phrases
    .map((p, i) => {
      const r = qa.find((x) => x.index === i);
      return r && !r.ok ? (r.fix ? { ...p, es: r.fix } : null) : p;
    })
    .filter((p): p is { es: string; en: string } => !!p);

  const db = getDb();
  db.exec("BEGIN");
  try {
    db.prepare("DELETE FROM items WHERE topic = 'about_me' AND id NOT IN (SELECT item_id FROM srs_state)").run();
    const insert = db.prepare(
      `INSERT OR IGNORE INTO items (id, es, en, example_es, topic, known, is_chunk, region, mx_equivalent, notes, verified)
       VALUES (?, ?, ?, NULL, 'about_me', 0, 1, 'neutral', NULL, NULL, 1)`,
    );
    const ids: string[] = [];
    for (const p of phrases) {
      const id = `me-${slug(p.es)}`;
      insert.run(id, p.es.trim(), p.en.trim());
      ids.push(id);
    }
    // Personal phrases come first among new words in the next lessons.
    const queue = (getDoc<string[]>("met_queue") ?? []).filter((id) => !id.startsWith("me-"));
    setDoc("met_queue", [...ids, ...queue]);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return aboutMeItems();
}

export function removeAboutMeItem(id: string) {
  if (!id.startsWith("me-")) return;
  const db = getDb();
  db.prepare("DELETE FROM items WHERE id = ? AND id NOT IN (SELECT item_id FROM srs_state)").run(id);
  setDoc("met_queue", (getDoc<string[]>("met_queue") ?? []).filter((x) => x !== id));
}
