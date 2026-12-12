import "server-only";
// Mini role-plays (plan §4.7): a persona (Inkling) talks with the learner for a few turns, built from the words he
// knows; feedback, a QA check of the persona's lines and pronunciation come afterwards, never mid-scene.
import { MODELS } from "@/config/app";
import { SCENES, sceneById } from "@/data/scenes";
import { assessPronunciation } from "@/lib/azure";
import { getDb, getDoc } from "@/lib/db";
import { coursePlan, currentUnit, focusItems, knownWords, queueMetItems, unseenIds } from "@/lib/lesson";
import { checkLevel, knownVocabulary } from "@/lib/level";
import { chat } from "@/lib/openrouter";
import { activeNotes, runQa } from "@/lib/review";
import { personaPrompt } from "@/lib/roleplayPrompt";
import { LANGUAGE_RULES, vocabularyBlock } from "@/lib/style";
import type { PronunciationResult } from "@/lib/types";
import { LEARNER_NAME } from "@/config/learner";

type Row = Record<string, unknown>;

export interface RoleplayPlan {
  sceneId: string;
  kind: "short" | "milestone";
  maxTurns: number; // persona lines
}

export interface Turn {
  who: "persona" | "learner";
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
  // Short scene: from units up to the one he's working on (a word met early in a later unit doesn't count),
  // the one used least recently.
  const current = currentUnit(coursePlan(), unseen).number;
  const reached = coursePlan()
    .units.filter((u) => u.number <= current && u.item_ids.some((id) => !unseen.has(id)))
    .map((u) => u.number);
  const candidates = SCENES.filter((s) => reached.includes(s.unit));
  if (!candidates.length) return null;
  const lastUsed = new Map(
    (db.prepare("SELECT scene_id, MAX(id) AS last FROM roleplays GROUP BY scene_id").all() as Row[]).map((r) => [r.scene_id as string, Number(r.last)]),
  );
  candidates.sort((a, b) => (lastUsed.get(a.id) ?? 0) - (lastUsed.get(b.id) ?? 0) || b.unit - a.unit);
  return { sceneId: candidates[0].id, kind: "short", maxTurns: TURNS.short };
}

// --- Prompt ------------------------------------------------------------------------------------------

function turns(roleplayId: number): (Turn & { id: number; pron: string | null; spoken: number })[] {
  return getDb()
    .prepare("SELECT id, who, text, pron, spoken FROM roleplay_turns WHERE roleplay_id = ? ORDER BY id")
    .all(roleplayId) as unknown as (Turn & { id: number; pron: string | null; spoken: number })[];
}

// Punctuation, capitals and (for speech) accents come from the recognizer, not from him.
const foldText = (s: string, accents: boolean) => {
  const t = s.toLowerCase().replace(/[¿?¡!.,;:…"“”'’]/g, " ").replace(/\s+/g, " ").trim();
  return accents ? t : t.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
};

function addTurn(roleplayId: number, who: Turn["who"], text: string, spoken = false): number {
  const r = getDb()
    .prepare("INSERT INTO roleplay_turns (roleplay_id, who, text, spoken, created_at) VALUES (?, ?, ?, ?, ?)")
    .run(roleplayId, who, text, spoken ? 1 : 0, new Date().toISOString());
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
  // Phrases from the scene warm-up count as known and are what the scene should use.
  const warmup = (getDoc<{ sceneId: string; phrases: { es: string }[] }>(`scene_prep:${rp.session_id}`)?.phrases ?? []).map((p) => p.es);
  const known = [...knownWords(), ...warmup];
  const focus = [...warmup, ...(JSON.parse(rp.focus_words as string) as string[])];
  const messages: { role: "system" | "user" | "assistant"; content: string }[] = [
    { role: "system", content: personaPrompt(scene, Number(rp.max_turns), known, focus, activeNotes("roleplay")) },
  ];
  if (!history.length) messages.push({ role: "user", content: "(The scene starts. Say your first line.)" });
  for (const t of history) messages.push({ role: t.who === "persona" ? "assistant" : "user", content: t.text });
  if (last) {
    const lastMsg = messages[messages.length - 1];
    lastMsg.content += "\n\n(This is your last line: wrap up the scene warmly in 1–2 sentences, no question.)";
  }
  const sessionId = Number(rp.session_id);
  const res = await chatLogged(sessionId, messages);
  let line = cleanLine(res.content, scene.persona.name);

  // Models drift above his level; check in code and ask once for a simpler version if needed.
  const vocab = knownVocabulary(known);
  const names = [scene.persona.name, LEARNER_NAME];
  const level = checkLevel(line, vocab, names);
  if (level.tooHard) {
    const retry = [...messages];
    retry.push({ role: "assistant", content: line });
    retry.push({
      role: "user",
      content: `(Too hard for him — say the same thing again much more simply: 1–2 short sentences, max ${8} words each${
        level.unknown.length ? `, and avoid these words he doesn't know: ${level.unknown.join(", ")}` : ""
      }. Reply with the new line only.)`,
    });
    try {
      const simpler = cleanLine((await chatLogged(sessionId, retry)).content, scene.persona.name);
      const after = checkLevel(simpler, vocab, names);
      const better = after.unknown.length + (after.tooHard ? 10 : 0) <= level.unknown.length + 10;
      logPersona(sessionId, "level-check", 0, null, true, `too hard: [${level.unknown.join(", ")}], ${level.longestSentence} words → ${better ? "simplified" : "kept"}: [${after.unknown.join(", ")}]`);
      if (better) line = simpler;
    } catch {
      // keep the original line; the scene goes on
    }
  }
  addTurn(roleplayId, "persona", line);
  return line;
}

// Persona calls are logged (time or error); a failed or slow call is retried on each fallback in turn.
async function chatLogged(sessionId: number, messages: Parameters<typeof chat>[1]) {
  let lastError: unknown;
  for (const [i, model] of [MODELS.conversation, ...MODELS.conversationFallbacks].entries()) {
    const attempt = i + 1;
    const t0 = performance.now();
    try {
      const res = await chat(model, messages, { timeoutMs: 5_000 });
      if (!res.content.trim()) throw new Error("empty reply");
      logPersona(sessionId, model.slug, res.ms, res.cost, true, attempt > 1 ? `ok on fallback ${attempt - 1}` : null);
      return res;
    } catch (e) {
      lastError = e;
      logPersona(sessionId, model.slug, Math.round(performance.now() - t0), null, false, String(e).slice(0, 300));
    }
  }
  throw lastError;
}

function logPersona(sessionId: number, model: string, ms: number, cost: number | null, ok: boolean, note: string | null) {
  getDb()
    .prepare("INSERT INTO planner_runs (kind, session_id, model, created_at, ms, cost, ok, problems) VALUES ('persona', ?, ?, ?, ?, ?, ?, ?)")
    .run(sessionId, model, new Date().toISOString(), ms, cost, ok ? 1 : 0, note);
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

// The learner's turn → the persona's reply. Pronunciation of his turn is scored afterwards (not blocking).
export async function learnerSays(roleplayId: number, text: string, spoken = false) {
  const turnId = addTurn(roleplayId, "learner", text, spoken);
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

const HINT_SCHEMA = {
  name: "suggestions",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["suggestions"],
    properties: {
      suggestions: {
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

export type Suggestion = { es: string; en: string };

// Two different short answers he could give next (shown after a pause, or on 💡).
export async function suggestAnswers(roleplayId: number): Promise<Suggestion[]> {
  const rp = getDb().prepare("SELECT scene_id FROM roleplays WHERE id = ?").get(roleplayId) as Row;
  const scene = sceneById(rp.scene_id as string)!;
  const history = turns(roleplayId).map((t) => `${t.who === "persona" ? scene.persona.name : LEARNER_NAME}: ${t.text}`).join("\n");
  const res = await chat(MODELS.helper, [
    {
      role: "system",
      content: `Suggest what ${LEARNER_NAME} (A1 beginner) could answer next in this Mexican Spanish conversation: two different short, natural replies (max 8 words each) that answer what was just said, built from the words he knows, moving towards his goal: ${scene.goal}. Each with its English meaning.\n\n${LANGUAGE_RULES}\n\n${vocabularyBlock(knownWords())}`,
    },
    { role: "user", content: history },
  ], { jsonSchema: HINT_SCHEMA, timeoutMs: 15_000 });
  return (JSON.parse(res.content) as { suggestions: Suggestion[] }).suggestions.slice(0, 2);
}

// --- Feedback ----------------------------------------------------------------------------------------

function parseFeedback(text: string): Pick<RoleplayFeedback, "well" | "fixes" | "takeaway"> {
  const plain = (s: string) => s.replace(/\*+/g, "").trim(); // models add Markdown despite being asked not to
  const line = (key: string) => plain(text.match(new RegExp(`^\\s*\\**${key}\\**\\s*:\\s*(.+)$`, "im"))?.[1] ?? "");
  const fixes = [...text.matchAll(/^\s*\**FIX\**\s*:\s*(.+?)\s*(?:→|->)\s*(.+?)\s*\|\s*(.+)$/gim)]
    .slice(0, 2)
    .map((m) => ({ said: plain(m[1]).replace(/^["“]|["”]$/g, ""), better: plain(m[2]).replace(/^["“]|["”]$/g, ""), why: plain(m[3]) }))
    // A "fix" that doesn't change his words isn't a correction.
    .filter((f) => f.said.toLowerCase() !== f.better.toLowerCase());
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
  const transcript = all
    .map((t) => `${t.who === "persona" ? scene.persona.name : t.spoken ? `${LEARNER_NAME} (spoken)` : `${LEARNER_NAME} (typed)`}: ${t.text}`)
    .join("\n");
  const personaLines = all.filter((t) => t.who === "persona");

  const [feedbackText, qa] = await Promise.all([
    chat(MODELS.roleplayFeedback, [
      {
        role: "system",
        content: `You are a friendly Spanish tutor. ${LEARNER_NAME} (German, A1 beginner, learning Mexican Spanish) just finished this role-play. His goal: ${scene.goal}
Give short feedback in English, in exactly this format. FIX lines (at most 2) are only for real Spanish mistakes in ${LEARNER_NAME}'s own lines (grammar, word choice, unnatural phrasing). Lines marked "(spoken)" were transcribed by speech recognition: their punctuation, capital letters and accents come from the recognizer, so never correct those. If a line of his is correct Spanish, it gets no FIX line, even if he could have answered more or differently. No FIX lines at all if there were no mistakes. Plain text, no Markdown.
WELL: one specific thing he did well
FIX: what he said → a more correct or natural version | why, in a few words
TAKEAWAY: one useful phrase from this scene that he can say himself — its meaning`,
      },
      { role: "user", content: transcript },
    ], { timeoutMs: 45_000 })
      .then((r) => r.content)
      .catch((e) => (console.error("[roleplay feedback]", e), "")),
    runQa(
      personaLines.map((t) => ({ text: t.text, context: `${scene.persona.name} (${scene.persona.role}) to ${LEARNER_NAME}, addressing him with ${scene.persona.register}` })),
      { source: "roleplay", sessionId: Number(rp.session_id), roleplayId },
    ),
  ]);

  // Pronunciation of his turns (scored in the background while he was talking).
  const prons = all.filter((t) => t.who === "learner" && t.pron).map((t) => JSON.parse(t.pron!) as PronunciationResult);
  const words = prons.flatMap((p) => p.words).filter((w) => w.score < 70);
  const met = queueMetItems(personaLines.map((t) => t.text).join(" "));

  // Drop "fixes" that only change punctuation/capitals (always) or accents (in spoken turns).
  const parsed = parseFeedback(feedbackText);
  const learnerTurns = all.filter((t) => t.who === "learner");
  parsed.fixes = parsed.fixes.filter((f) => {
    const turn = learnerTurns.find((t) => foldText(t.text, false).includes(foldText(f.said, false)));
    const keepAccents = turn ? !turn.spoken : false;
    return foldText(f.said, keepAccents) !== foldText(f.better, keepAccents);
  });

  const feedback: RoleplayFeedback = {
    ...parsed,
    personaNotes: qa.filter((r) => !r.ok).map((r) => ({ text: personaLines[r.index].text, issue: r.issue ?? "", fix: r.fix })),
    weakWords: words.sort((a, b) => a.score - b.score).slice(0, 6).map((w) => ({ word: w.word, score: w.score })),
    pronScore: prons.length ? Math.round(prons.reduce((a, p) => a + p.pronScore, 0) / prons.length) : null,
    newWords: met.map((i) => i.es),
  };
  db.prepare("UPDATE roleplays SET feedback = ?, finished_at = ? WHERE id = ?").run(JSON.stringify(feedback), new Date().toISOString(), roleplayId);
  return feedback;
}
