import "server-only";
// Scene ladder: before a role-play he warms up with the scene's key phrases; the first time he meets a scene it's a
// guided dialogue (pick the right reply), after that the free conversation. Phrases and the guided dialogue are
// generated and quality-checked in the background while he does the lesson.
import { MODELS } from "@/config/app";
import { sceneById, type Scene } from "@/data/scenes";
import { getDb, getDoc, setDoc } from "@/lib/db";
import { knownWords } from "@/lib/lesson";
import { chat } from "@/lib/openrouter";
import { runQa } from "@/lib/review";
import { LANGUAGE_RULES, vocabularyBlock } from "@/lib/style";
import { LEARNER_NAME } from "@/config/learner";

export interface Phrase {
  es: string;
  en: string;
}

export interface GuidedTurn {
  persona: string;
  options: { es: string; en: string; correct: boolean; why: string }[];
}

export interface ScenePrep {
  sceneId: string;
  mode: "guided" | "free";
  phrases: Phrase[];
  guided: { turns: GuidedTurn[]; closing: string } | null;
}

const PHRASE = {
  type: "object",
  additionalProperties: false,
  required: ["es", "en"],
  properties: { es: { type: "string" }, en: { type: "string" } },
} as const;

const SCHEMA = {
  name: "scene_prep",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["phrases", "turns", "closing"],
    properties: {
      phrases: { type: "array", items: PHRASE },
      turns: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["persona", "options"],
          properties: {
            persona: { type: "string" },
            options: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["es", "en", "correct", "why"],
                properties: {
                  es: { type: "string" },
                  en: { type: "string" },
                  correct: { type: "boolean" },
                  why: { type: "string" },
                },
              },
            },
          },
        },
      },
      closing: { type: "string" },
    },
  },
} as const;

function prompt(scene: Scene, mode: "guided" | "free") {
  const p = scene.persona;
  return `You prepare a short role-play for ${LEARNER_NAME}, a German A1 beginner learning Spanish in Mexico.
Scene: ${p.name} (${p.role}) — ${scene.setting} ${p.name} addresses him with "${p.register}"${scene.knowsHim.name ? "" : " and doesn't know his name yet"}.
His goal: ${scene.goal}

1. "phrases": the 4–5 short phrases (max 7 words) ${LEARNER_NAME} needs most to reach his goal in this scene, each with its English. Build them from words he knows; at most 1 new word per phrase.
${
  mode === "guided"
    ? `2. "turns": a guided dialogue of 4 exchanges. "persona" is what ${p.name} says (1–2 short sentences, mostly words he knows or the phrases above, at most 1 new word). "options" are 3 possible replies for ${LEARNER_NAME}: exactly one correct, natural reply that fits; two wrong ones — one that doesn't fit what was said, and one with a typical beginner mistake (e.g. ser/estar, tú/usted, wrong form). "why" explains in a few English words why an option is right or wrong.
3. "closing": ${p.name}'s short last line ending the scene warmly.`
    : `2. "turns": empty array. 3. "closing": empty string.`
}

${LANGUAGE_RULES}

${vocabularyBlock(knownWords())}`;
}

const g = globalThis as unknown as { __scenePrep?: Map<number, Promise<ScenePrep | null>> };
const inflight = (g.__scenePrep ??= new Map());

export function sceneMode(sceneId: string): "guided" | "free" {
  // The guided version comes first; once he has done it, the scene is free conversation.
  const row = getDb()
    .prepare("SELECT COUNT(*) AS n FROM roleplays WHERE scene_id = ? AND finished_at IS NOT NULL")
    .get(sceneId) as { n: number };
  return Number(row.n) === 0 ? "guided" : "free";
}

async function generate(sessionId: number, sceneId: string, mode: "guided" | "free"): Promise<ScenePrep | null> {
  const scene = sceneById(sceneId);
  if (!scene) return null;
  const res = await chat(MODELS.scenePrep, [
    { role: "system", content: prompt(scene, mode) },
    { role: "user", content: "Prepare the scene." },
  ], { jsonSchema: SCHEMA, timeoutMs: 45_000 });
  const out = JSON.parse(res.content) as { phrases: Phrase[]; turns: GuidedTurn[]; closing: string };
  // A guided turn needs exactly one correct reply.
  out.turns = out.turns.filter((t) => t.persona && t.options.filter((o) => o.correct && o.es).length === 1);

  // Everything he'll learn from gets the usual quality check; flagged lines are fixed or dropped.
  const who = `${scene.persona.name} (${scene.persona.role}) to ${LEARNER_NAME}, addressing him with ${scene.persona.register}`;
  const lines = [
    ...out.phrases.map((p) => ({ text: p.es, context: `a phrase ${LEARNER_NAME} says in the scene "${scene.title}"` })),
    ...out.turns.map((t) => ({ text: t.persona, context: who })),
    ...out.turns.map((t) => ({ text: t.options.find((o) => o.correct)!.es, context: `${LEARNER_NAME}'s correct reply in "${scene.title}"` })),
  ];
  const qa = await runQa(lines, { source: "roleplay", sessionId });
  const fix = (i: number, text: string) => {
    const r = qa.find((x) => x.index === i);
    return r && !r.ok ? r.fix : text;
  };
  const nP = out.phrases.length;
  const nT = out.turns.length;
  const phrases = out.phrases.map((p, i) => ({ ...p, es: fix(i, p.es) })).filter((p): p is Phrase => !!p.es);
  const turns = out.turns
    .map((t, i) => {
      const persona = fix(nP + i, t.persona);
      const correct = fix(nP + nT + i, t.options.find((o) => o.correct)!.es);
      const options = t.options.map((o) => (o.correct ? { ...o, es: correct ?? "" } : o));
      return persona && correct ? { persona, options } : null;
    })
    .filter((t): t is GuidedTurn => !!t);

  const prep: ScenePrep = {
    sceneId,
    mode: mode === "guided" && turns.length >= 2 ? "guided" : "free",
    phrases,
    guided: mode === "guided" && turns.length >= 2 ? { turns, closing: out.closing } : null,
  };
  setDoc(`scene_prep:${sessionId}`, prep);
  return prep;
}

// Started when a lesson with a role-play begins.
export function prepareScene(sessionId: number, sceneId: string): Promise<ScenePrep | null> {
  if (!process.env.OPENROUTER_API_KEY) return Promise.resolve(null);
  if (!inflight.has(sessionId)) {
    const p = generate(sessionId, sceneId, sceneMode(sceneId))
      .catch((e) => (console.error("[scene prep]", e), null))
      .finally(() => setTimeout(() => inflight.delete(sessionId), 60_000));
    inflight.set(sessionId, p);
  }
  return inflight.get(sessionId)!;
}

export async function getScenePrep(sessionId: number, sceneId: string): Promise<ScenePrep | null> {
  const stored = getDoc<ScenePrep>(`scene_prep:${sessionId}`);
  if (stored?.sceneId === sceneId) return stored;
  return prepareScene(sessionId, sceneId); // not started or still running: wait for it
}
