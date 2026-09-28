import "server-only";
// Mini role-plays (plan §4.7): a persona (Inkling) talks with Daniel for a few turns, built from the words he
// knows; feedback, a QA check of the persona's lines and pronunciation come afterwards, never mid-scene.
import { MODELS } from "@/config/app";
import { SCENES, sceneById, type Scene } from "@/data/scenes";
import { assessPronunciation } from "@/lib/azure";
import { getDb } from "@/lib/db";
import { coursePlan, focusItems, knownWords, queueMetItems, unseenIds } from "@/lib/lesson";
import { chat } from "@/lib/openrouter";
import { activeNotes, runQa } from "@/lib/review";
import { LANGUAGE_RULES, notesBlock, vocabularyBlock } from "@/lib/style";
import type { PronunciationResult } from "@/lib/types";

type Row = Record<string, unknown>;

export interface RoleplayPlan {
  sceneId: string;
  kind: "short" | "milestone";
  maxTurns: number; // persona lines
}

export interface Turn {
  who: "persona" | "daniel";
  text: string;
}

export interface RoleplayFeedback {
  well: string;
  fixes: { said: string; better: string; why: string }[];
  takeaway: string;
  personaNotes: { text: string; issue: string; fix: string | null }[]; // QA flags on the persona's lines
  weakWords: { word: string; score: number }[];
  pronScore: number | null;
  newWords: string[];
}

const SHORT_EVERY = 3; // a short scene every 3rd lesson
const TURNS = { short: 4, milestone: 6 };

// --- When --------------------------------------------------------------------------------------------

// A milestone scene once a unit is complete; otherwise a short scene every 3rd lesson.
export function pickRoleplay(sessionId: number): RoleplayPlan | null {
  if (!process.env.OPENROUTER_API_KEY) return null;
  const db = getDb();
  const unseen = unseenIds();
  const done = new Set(
    (db.prepare("SELECT scene_id FROM roleplays WHERE kind = 'milestone' AND finished_at IS NOT NULL").all() as Row[]).map(
      (r) => r.scene_id as string,
    ),
  );
  for (const unit of coursePlan().units) {
    const complete = unit.item_ids.every((id) => !unseen.has(id));
    const scene = SCENES.find((s) => s.unit === unit.number);
    if (complete && scene && !done.has(scene.id)) return { sceneId: scene.id, kind: "milestone", maxTurns: TURNS.milestone };
  }
  if (sessionId % SHORT_EVERY !== 0) return null;
  // Short scene: from the units he has started, the one used least recently.
  const reached = coursePlan().units.filter((u) => u.item_ids.some((id) => !unseen.has(id))).map((u) => u.number);
  const candidates = SCENES.filter((s) => reached.includes(s.unit));
  if (!candidates.length) return null;
  const lastUsed = new Map(
    (db.prepare("SELECT scene_id, MAX(id) AS last FROM roleplays GROUP BY scene_id").all() as Row[]).map((r) => [r.scene_id as string, Number(r.last)]),
  );
  candidates.sort((a, b) => (lastUsed.get(a.id) ?? 0) - (lastUsed.get(b.id) ?? 0) || b.unit - a.unit);
  return { sceneId: candidates[0].id, kind: "short", maxTurns: TURNS.short };
}

// --- Prompt ------------------------------------------------------------------------------------------

function systemPrompt(scene: Scene, maxTurns: number, focus: string[]): string {
  const p = scene.persona;
  const address =
    p.register === "usted"
      ? `Address Daniel as "usted" (you are ${p.role}), consistently.`
      : `Address Daniel as "tú" (you're friends), consistently. "Ustedes" only when you mean Daniel and others together.`;
  const colombian =
    p.region === "CO"
      ? "\nYou are Colombian: you may use Colombian expressions from Daniel's word list (e.g. chévere, paila, ¿qué más?). It's a text chat, so write short casual messages."
      : "";
  return [
    `You are ${p.name}, ${p.role}. Scene: ${scene.setting}
You're talking with Daniel, a German beginner in Spanish (level A1). ${address}${colombian}
Daniel's goal in this scene: ${scene.goal}`,
    LANGUAGE_RULES,
    `How to talk:
- Coherence comes first: react to what Daniel just said and remember the whole conversation. Don't ask for what you already know, don't introduce yourself twice, don't answer questions he didn't ask.
- 1–2 short sentences per turn, mostly present tense; end most turns with a question or prompt so Daniel knows what to answer.
- Prefer words Daniel knows, but a natural sentence beats a forced one. At most 1 new word per turn, and only if the scene needs it.
- Use focus words only where they fit the conversation; never force them in.
- Stay in character and in Spanish. Don't correct his mistakes; just continue naturally (you may echo his idea correctly, like a friendly native would).
- If he says he doesn't understand or seems stuck, say it again more simply.
- The scene has about ${maxTurns} of your turns; steer it so he can reach his goal.
- Output only what ${p.name} says: no translations, no stage directions, no emoji.`,
    vocabularyBlock(knownWords(), focus),
    notesBlock(activeNotes("roleplay")),
  ]
    .filter(Boolean)
    .join("\n\n");
}

function turns(roleplayId: number): (Turn & { id: number; pron: string | null })[] {
  return getDb().prepare("SELECT id, who, text, pron FROM roleplay_turns WHERE roleplay_id = ? ORDER BY id").all(roleplayId) as unknown as (Turn & {
    id: number;
    pron: string | null;
  })[];
}

function addTurn(roleplayId: number, who: Turn["who"], text: string): number {
  const r = getDb()
    .prepare("INSERT INTO roleplay_turns (roleplay_id, who, text, created_at) VALUES (?, ?, ?, ?)")
    .run(roleplayId, who, text, new Date().toISOString());
  return Number(r.lastInsertRowid);
}

// Models sometimes add a name label, quotes or stage directions; keep only the spoken line.
function cleanLine(text: string, name: string): string {
  return text
    .replace(new RegExp(`^\\s*${name}\\s*:\\s*`, "i"), "")
    .replace(/\*[^*]+\*|\([^)]*\)|\[[^\]]*\]/g, "")
    .replace(/^["“]|["”]$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

async function personaSays(roleplayId: number): Promise<string> {
  const rp = getDb().prepare("SELECT * FROM roleplays WHERE id = ?").get(roleplayId) as Row;
  const scene = sceneById(rp.scene_id as string)!;
  const history = turns(roleplayId);
  const personaTurns = history.filter((t) => t.who === "persona").length;
  const last = personaTurns + 1 >= Number(rp.max_turns);
  const messages: { role: "system" | "user" | "assistant"; content: string }[] = [
    { role: "system", content: systemPrompt(scene, Number(rp.max_turns), JSON.parse(rp.focus_words as string)) },
  ];
  if (!history.length) messages.push({ role: "user", content: "(The scene starts. Say your first line.)" });
  for (const t of history) messages.push({ role: t.who === "persona" ? "assistant" : "user", content: t.text });
  if (last) {
    const lastMsg = messages[messages.length - 1];
    lastMsg.content += "\n\n(This is your last line: wrap up the scene warmly in 1–2 sentences, no question.)";
  }
  const res = await chat(MODELS.conversation, messages, { timeoutMs: 45_000 });
  const line = cleanLine(res.content, scene.persona.name);
  addTurn(roleplayId, "persona", line);
  return line;
}

// --- Flow --------------------------------------------------------------------------------------------

export async function startRoleplay(sessionId: number, plan: RoleplayPlan) {
  const scene = sceneById(plan.sceneId);
  if (!scene) throw new Error(`unknown scene ${plan.sceneId}`);
  const focus = focusItems(6).map((i) => i.es);
  const r = getDb()
    .prepare("INSERT INTO roleplays (session_id, scene_id, kind, max_turns, focus_words, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(sessionId, scene.id, plan.kind, plan.maxTurns, JSON.stringify(focus), new Date().toISOString());
  const roleplayId = Number(r.lastInsertRowid);
  const line = await personaSays(roleplayId);
  return { roleplayId, line };
}

// Daniel's turn → the persona's reply. Pronunciation of his turn is scored afterwards (not blocking).
export async function danielSays(roleplayId: number, text: string) {
  const turnId = addTurn(roleplayId, "daniel", text);
  const rp = getDb().prepare("SELECT max_turns FROM roleplays WHERE id = ?").get(roleplayId) as Row;
  const line = await personaSays(roleplayId);
  const done = turns(roleplayId).filter((t) => t.who === "persona").length >= Number(rp.max_turns);
  return { turnId, line, done };
}

// Background pronunciation scoring per role-play, so the feedback can wait briefly for the last turn.
const g = globalThis as unknown as { __rpScoring?: Map<number, Set<Promise<void>>> };
const scoring = (g.__rpScoring ??= new Map());

export function scoreTurn(roleplayId: number, turnId: number, wav: ArrayBuffer, text: string): Promise<void> {
  const p = assessPronunciation(wav, text)
    .then((pron) => {
      getDb().prepare("UPDATE roleplay_turns SET pron = ? WHERE id = ?").run(JSON.stringify(pron), turnId);
    })
    .catch((e) => console.error("[roleplay pron]", e))
    .finally(() => scoring.get(roleplayId)?.delete(p));
  if (!scoring.has(roleplayId)) scoring.set(roleplayId, new Set());
  scoring.get(roleplayId)!.add(p);
  return p;
}

// --- Help buttons ------------------------------------------------------------------------------------

export async function translateLine(text: string): Promise<string> {
  const res = await chat(MODELS.helper, [
    { role: "system", content: "Translate the Mexican Spanish line into natural, simple English. Reply with the translation only." },
    { role: "user", content: text },
  ], { timeoutMs: 15_000 });
  return res.content.trim();
}

const HINT_SCHEMA = {
  name: "hint",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["es", "en"],
    properties: { es: { type: "string" }, en: { type: "string" } },
  },
} as const;

export async function suggestAnswer(roleplayId: number): Promise<{ es: string; en: string }> {
  const rp = getDb().prepare("SELECT scene_id FROM roleplays WHERE id = ?").get(roleplayId) as Row;
  const scene = sceneById(rp.scene_id as string)!;
  const history = turns(roleplayId).map((t) => `${t.who === "persona" ? scene.persona.name : "Daniel"}: ${t.text}`).join("\n");
  const res = await chat(MODELS.helper, [
    {
      role: "system",
      content: `Suggest what Daniel (A1 beginner) could answer next in this Mexican Spanish conversation: one short, natural reply (max 8 words) built from the words he knows, moving towards his goal: ${scene.goal}\n\n${LANGUAGE_RULES}\n\n${vocabularyBlock(knownWords())}`,
    },
    { role: "user", content: history },
  ], { jsonSchema: HINT_SCHEMA, timeoutMs: 15_000 });
  return JSON.parse(res.content);
}

// --- Feedback ----------------------------------------------------------------------------------------

function parseFeedback(text: string): Pick<RoleplayFeedback, "well" | "fixes" | "takeaway"> {
  const line = (key: string) => text.match(new RegExp(`^\\s*\\**${key}\\**\\s*:\\s*(.+)$`, "im"))?.[1]?.trim() ?? "";
  const fixes = [...text.matchAll(/^\s*\**FIX\**\s*:\s*(.+?)\s*(?:→|->)\s*(.+?)\s*\|\s*(.+)$/gim)]
    .slice(0, 2)
    .map((m) => ({ said: m[1].replace(/^["“]|["”]$/g, ""), better: m[2].replace(/^["“]|["”]$/g, ""), why: m[3] }));
  return { well: line("WELL"), fixes, takeaway: line("TAKEAWAY") };
}

export async function finishRoleplay(roleplayId: number): Promise<RoleplayFeedback> {
  const db = getDb();
  const rp = db.prepare("SELECT * FROM roleplays WHERE id = ?").get(roleplayId) as Row;
  if (rp.feedback) return JSON.parse(rp.feedback as string);
  const scene = sceneById(rp.scene_id as string)!;
  const pending = [...(scoring.get(roleplayId) ?? [])];
  if (pending.length) await Promise.race([Promise.all(pending), new Promise((r) => setTimeout(r, 5000))]);
  const all = turns(roleplayId);
  const transcript = all.map((t) => `${t.who === "persona" ? scene.persona.name : "Daniel"}: ${t.text}`).join("\n");
  const personaLines = all.filter((t) => t.who === "persona");

  const [feedbackText, qa] = await Promise.all([
    chat(MODELS.conversation, [
      {
        role: "system",
        content: `You are a friendly Spanish tutor. Daniel (German, A1 beginner, learning Mexican Spanish) just finished this role-play. His goal: ${scene.goal}
Give short feedback in English, in exactly this format. FIX lines (at most 2) are only for real Spanish mistakes in Daniel's own lines (grammar, word choice, unnatural phrasing), never for what he chose to say; leave them out if there were none.
WELL: one specific thing he did well
FIX: what he said → a more correct or natural version | why, in a few words
TAKEAWAY: one useful Mexican phrase from this scene — its meaning`,
      },
      { role: "user", content: transcript },
    ], { timeoutMs: 45_000 })
      .then((r) => r.content)
      .catch((e) => (console.error("[roleplay feedback]", e), "")),
    runQa(
      personaLines.map((t) => ({ text: t.text, context: `${scene.persona.name} (${scene.persona.role}) to Daniel, addressing him with ${scene.persona.register}` })),
      { source: "roleplay", sessionId: Number(rp.session_id), roleplayId },
    ),
  ]);

  // Pronunciation of his turns (scored in the background while he was talking).
  const prons = all.filter((t) => t.who === "daniel" && t.pron).map((t) => JSON.parse(t.pron!) as PronunciationResult);
  const words = prons.flatMap((p) => p.words).filter((w) => w.score < 70);
  const met = queueMetItems(personaLines.map((t) => t.text).join(" "));

  const feedback: RoleplayFeedback = {
    ...parseFeedback(feedbackText),
    personaNotes: qa.filter((r) => !r.ok).map((r) => ({ text: personaLines[r.index].text, issue: r.issue ?? "", fix: r.fix })),
    weakWords: words.sort((a, b) => a.score - b.score).slice(0, 6).map((w) => ({ word: w.word, score: w.score })),
    pronScore: prons.length ? Math.round(prons.reduce((a, p) => a + p.pronScore, 0) / prons.length) : null,
    newWords: met.map((i) => i.es),
  };
  db.prepare("UPDATE roleplays SET feedback = ?, finished_at = ? WHERE id = ?").run(JSON.stringify(feedback), new Date().toISOString(), roleplayId);
  return feedback;
}
