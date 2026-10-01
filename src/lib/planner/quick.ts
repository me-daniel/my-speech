import "server-only";
// Lesson planning pipeline:
// - When lesson N ends, the lesson after next (N+2) is planned in the background ("ahead"), so it's ready long
//   before it's needed. Lesson N+1 was planned the same way while N was running.
// - If he gave feedback or N went badly, N+1 is re-planned on the spot ("quick") so it reacts immediately.
// - When a lesson starts, its plan is corrected against what happened since it was made.
import { LESSON, MODELS, SRS, TRIP_DATE } from "@/config/app";
import { getDb, getDoc, rowToItem } from "@/lib/db";
import {
  coursePlan,
  createSession,
  currentUnit,
  itemsByIds,
  knownWords,
  metQueue,
  ruleBasedLesson,
  summarizeSession,
  unseenIds,
  type LessonSummary,
} from "@/lib/lesson";
import { chat, type ModelConfig } from "@/lib/openrouter";
import { activeNotes, reviewPlanSentences } from "@/lib/review";
import { pickRoleplay } from "@/lib/roleplay";
import { sceneMode } from "@/lib/scenePrep";
import { sceneById } from "@/data/scenes";
import type { Exercise, Item, Lesson, LessonRoleplay } from "@/lib/types";
import {
  NEXT_LESSON_SCHEMA,
  buildMessages,
  checkNextLesson,
  sayTextUsesItem,
  sayTextWarnings,
  type NextLesson,
  type PlannerInput,
} from "./nextLesson";

type Row = Record<string, unknown>;
type Kind = "ahead" | "quick";

interface StoredPlan {
  forLesson: number;
  basedOnSession: number;
  kind: Kind;
  model: string;
  plan: NextLesson;
}

// In-flight planning per target lesson; survives dev-server hot reloads.
const g = globalThis as unknown as { __planner?: { generation: Map<number, number>; inflight: Map<number, Promise<void>> } };
const planner = (g.__planner ??= { generation: new Map(), inflight: new Map() });

const WAIT_FOR_PLAN_MS = 15_000; // a quick re-plan takes ~8 s plus ~4 s for the quality check
// How far ahead "due" reaches: the next lesson starts in ~1 minute, the one after in ~10.
const LOOKAHEAD_MIN: Record<Kind, number> = { quick: 5, ahead: 20 };

export function gatherPlannerInput(
  afterSession: number,
  opts: { lessonBefore?: NextLesson | null; lookaheadMin?: number } = {},
  now = new Date(),
): PlannerInput {
  const db = getDb();
  const plan = coursePlan();
  const before = opts.lessonBefore ?? null;
  const beforeNew = new Set(before?.exercises.filter((e) => e.is_new).map((e) => e.item_id) ?? []);
  // Items the in-between lesson introduces count as seen for this plan.
  const unseen = unseenIds();
  for (const id of beforeNew) unseen.delete(id);
  const unit = currentUnit(plan, unseen);
  const profile = getDoc<{ pace_new_items_per_lesson?: number }>("learner_profile") ?? {};

  const dueRows = db
    .prepare(
      `SELECT s.item_id, s.pron_score_avg, s.times_wrong FROM srs_state s WHERE s.due <= ?
       ORDER BY (s.pron_score_avg IS NOT NULL AND s.pron_score_avg < ?) DESC, s.due ASC LIMIT 15`,
    )
    .all(new Date(now.getTime() + (opts.lookaheadMin ?? 5) * 60_000).toISOString(), SRS.pronRequeueBelow) as Row[];
  const dueItems: PlannerInput["dueItems"] = itemsByIds(dueRows.map((r) => r.item_id as string)).map((item, i) => ({
    ...item,
    pron_score_avg: dueRows[i].pron_score_avg === null ? null : Math.round(Number(dueRows[i].pron_score_avg)),
    times_wrong: Number(dueRows[i].times_wrong),
  }));
  const dueIds = new Set(dueItems.map((i) => i.id));
  for (const item of itemsByIds([...beforeNew].filter((id) => !dueIds.has(id)))) {
    dueItems.push({ ...item, pron_score_avg: null, times_wrong: 0 });
  }
  // A couple of already-known words he hasn't reviewed yet count as review material too.
  const known = (db
    .prepare("SELECT * FROM items WHERE known = 1 AND id NOT IN (SELECT item_id FROM srs_state) ORDER BY rowid LIMIT ?")
    .all(LESSON.knownPerLessonMax) as Row[]).map(rowToItem);
  for (const k of known) if (!dueIds.has(k.id)) dueItems.push({ ...k, pron_score_avg: null, times_wrong: 0 });

  const feedbackRows = db
    .prepare("SELECT feedback FROM sessions WHERE feedback IS NOT NULL ORDER BY id DESC LIMIT 3")
    .all() as Row[];
  const [latest, ...earlier] = feedbackRows.map((r) => r.feedback as string);

  return {
    learnerProfile: profile,
    unit: { number: unit.number, title: unit.title, goal: unit.goal },
    // Words met in a role-play come first, then the unit's own new items.
    unseenUnitItems: [
      ...metQueue().filter((i) => !beforeNew.has(i.id)),
      ...itemsByIds(unit.item_ids.filter((id) => unseen.has(id))).filter((i) => !i.known),
    ].filter((i, idx, arr) => arr.findIndex((x) => x.id === i.id) === idx),
    dueItems,
    lastSession: summarizeSession(afterSession),
    feedback: latest ? (earlier.length ? `${latest} (earlier: ${earlier.join(" / ")})` : latest) : null,
    lessonBefore: before && {
      item_ids: [...new Set(before.exercises.map((e) => e.item_id))],
      new_item_ids: [...beforeNew],
    },
    daysToTrip: Math.max(0, Math.ceil((new Date(TRIP_DATE).getTime() - now.getTime()) / 86_400_000)),
    knownWords: [...knownWords(), ...itemsByIds([...beforeNew]).map((i) => i.es)],
    promptNotes: activeNotes("planner"),
    lesson: {
      items: LESSON.items,
      newMax: profile.pace_new_items_per_lesson ?? LESSON.newPerLessonMax,
      reviewShare: LESSON.reviewShare,
    },
  };
}

function logRun(kind: Kind, sessionId: number, model: string, ms: number, cost: number | null, ok: boolean, problems: string[]) {
  getDb()
    .prepare(
      "INSERT INTO planner_runs (kind, session_id, model, created_at, ms, cost, ok, problems) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .run(kind, sessionId, model, new Date().toISOString(), ms, cost, ok ? 1 : 0, problems.length ? problems.join("; ") : null);
}

function storedPlan(forLesson: number): StoredPlan | null {
  const r = getDb().prepare("SELECT * FROM planned_lessons WHERE for_lesson = ? AND used = 0").get(forLesson) as Row | undefined;
  return r
    ? {
        forLesson,
        basedOnSession: Number(r.based_on_session),
        kind: r.kind as Kind,
        model: r.model as string,
        plan: JSON.parse(r.plan as string),
      }
    : null;
}

function savePlan(p: StoredPlan) {
  getDb()
    .prepare(
      `INSERT INTO planned_lessons (for_lesson, based_on_session, kind, model, created_at, plan) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(for_lesson) DO UPDATE SET based_on_session = excluded.based_on_session, kind = excluded.kind,
         model = excluded.model, created_at = excluded.created_at, plan = excluded.plan, used = 0`,
    )
    .run(p.forLesson, p.basedOnSession, p.kind, p.model, new Date().toISOString(), JSON.stringify(p.plan));
}

// One planner call for one target lesson; retries once on an invalid plan. Newer runs for the same target win.
async function planLesson(forLesson: number, afterSession: number, kind: Kind, model: ModelConfig, generation: number) {
  const lessonBefore = kind === "ahead" ? (storedPlan(forLesson - 1)?.plan ?? null) : null;
  const input = gatherPlannerInput(afterSession, { lessonBefore, lookaheadMin: LOOKAHEAD_MIN[kind] });
  for (let attempt = 1; attempt <= 2; attempt++) {
    let problems: string[];
    let warnings: string[] = [];
    let plan: NextLesson | null = null;
    let ms = 0;
    let cost: number | null = null;
    try {
      const res = await chat(model, buildMessages(input), { jsonSchema: NEXT_LESSON_SCHEMA, timeoutMs: 60_000 });
      ({ ms, cost } = res);
      plan = JSON.parse(res.content) as NextLesson;
      problems = checkNextLesson(plan, input);
      if (!problems.length) warnings = sayTextWarnings(plan, input);
    } catch (e) {
      problems = [e instanceof Error ? e.message : String(e)];
    }
    logRun(kind, afterSession, model.slug, ms, cost, problems.length === 0, [...problems, ...warnings]);
    if (planner.generation.get(forLesson) !== generation) return; // superseded
    if (plan && problems.length === 0) {
      // A beginner can't spot a bad sentence, so a second model checks them before they're used.
      plan = await reviewPlanSentences(plan, input, forLesson);
      if (planner.generation.get(forLesson) !== generation) return;
      savePlan({ forLesson, basedOnSession: afterSession, kind, model: model.slug, plan });
      return;
    }
  }
}

function schedule(forLesson: number, run: (generation: number) => Promise<void>): Promise<void> {
  const generation = (planner.generation.get(forLesson) ?? 0) + 1;
  planner.generation.set(forLesson, generation);
  const p = run(generation)
    .catch((e) => console.error("[planner]", e))
    .finally(() => {
      if (planner.generation.get(forLesson) === generation) planner.inflight.delete(forLesson);
    });
  planner.inflight.set(forLesson, p);
  return p;
}

export function shouldReplanNext(summary: LessonSummary, feedback: string | null): boolean {
  if (feedback) return true;
  if (summary.attempts < 4) return false;
  return summary.correct / summary.attempts < LESSON.replanBelowAccuracy || (summary.avgPron ?? 100) < LESSON.replanBelowPron;
}

// Called when lesson `sessionId` ends (and again if feedback is added afterwards).
export function planAfterLesson(sessionId: number, replanNext: boolean): Promise<void> {
  if (!process.env.OPENROUTER_API_KEY) return Promise.resolve();
  const next = sessionId + 1;
  const quick = replanNext
    ? schedule(next, (gen) => planLesson(next, sessionId, "quick", MODELS.quickPlanner, gen))
    : Promise.resolve();
  // The lesson after next is planned once the next one is settled, so it can build on it.
  const ahead = schedule(next + 1, (gen) => quick.then(() => planLesson(next + 1, sessionId, "ahead", MODELS.aheadPlanner, gen)));
  return Promise.all([quick, ahead]).then(() => undefined);
}

// Two known single words that aren't in the sentence, as extra tiles.
function pickDistractors(sentence: string, known: string[]): string[] {
  const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const inSentence = new Set(fold(sentence).replace(/[¿?¡!.,;:…]/g, " ").split(/\s+/));
  const pool = known.filter((w) => /^[a-záéíóúñü]+$/i.test(w) && w.length > 1 && !inSentence.has(fold(w)));
  return pool.sort(() => Math.random() - 0.5).slice(0, 2);
}

function nextLessonId(): number {
  const r = getDb().prepare("SELECT COALESCE(MAX(id), 0) + 1 AS n FROM sessions").get() as { n: number };
  return Number(r.n);
}

// Items he got wrong (or mispronounced) in his latest finished lesson.
function missedInLastLesson(): string[] {
  const rows = getDb()
    .prepare(
      `SELECT DISTINCT item_id FROM attempts
       WHERE session_id = (SELECT MAX(id) FROM sessions WHERE finished_at IS NOT NULL)
         AND (correct = 0 OR (pron_score IS NOT NULL AND pron_score < ?))`,
    )
    .all(SRS.pronRequeueBelow) as Row[];
  return rows.map((r) => r.item_id as string);
}

// Turn a stored plan into a playable lesson, corrected for what happened since it was made.
function lessonFromPlan(stored: StoredPlan): Omit<Lesson, "sessionId"> | null {
  const unseen = unseenIds();
  const items = new Map(itemsByIds([...new Set(stored.plan.exercises.map((e) => e.item_id))]).map((i) => [i.id, i]));
  const exercises: Exercise[] = [];
  const known = knownWords();
  for (const e of stored.plan.exercises) {
    const item = items.get(e.item_id) as Item | undefined;
    if (!item) continue;
    // A "new" item he has met since the plan was made becomes a review.
    const isNew = e.is_new && unseen.has(item.id);
    if (e.is_new && !isNew && e.type === "flashcard_es_en") continue;
    const sayText = e.say_text && sayTextUsesItem(e.say_text, item.es) ? e.say_text : null;
    const sayTextEn = sayText ? e.say_text_en : null;
    // "Build the sentence" needs a sentence and its English; otherwise he says the item from memory.
    const type = e.type === "build_sentence" && !(sayText && sayTextEn) ? "speak_en_es" : e.type;
    exercises.push({
      type,
      item,
      isNew,
      sayText,
      sayTextEn,
      hint: e.hint_en,
      ...(type === "build_sentence" && { distractors: pickDistractors(sayText!, known) }),
    });
  }
  if (exercises.length < 3) return null;

  if (stored.kind === "ahead") {
    // Items missed in the lesson in between come back first.
    const planned = new Set(exercises.map((e) => e.item.id));
    const missed = itemsByIds(missedInLastLesson().filter((id) => !planned.has(id))).slice(0, LESSON.missedToAddMax);
    exercises.unshift(...missed.map((item): Exercise => ({ type: "listen_repeat", item, isNew: false })));

    // If everything new was already covered, top up with the next new items of the unit.
    if (!exercises.some((e) => e.isNew)) {
      const unit = currentUnit(coursePlan(), unseen);
      const fresh = itemsByIds(unit.item_ids.filter((id) => unseen.has(id) && !planned.has(id)))
        .filter((i) => !i.known)
        .slice(0, 2);
      for (const item of fresh) {
        exercises.push({ type: "flashcard_es_en", item, isNew: true }, { type: "listen_repeat", item, isNew: true });
      }
    }
  }

  const unit = currentUnit();
  const newIds = new Set(exercises.filter((e) => e.isNew).map((e) => e.item.id));
  return {
    unit: { number: unit.number, title: unit.title, goal: unit.goal },
    counts: { new: newIds.size, review: new Set(exercises.map((e) => e.item.id)).size - newIds.size },
    exercises,
    focus: stored.plan.focus,
    plannedBy: "ai",
  };
}

export async function startLesson(): Promise<Lesson> {
  const id = nextLessonId();
  const inflight = planner.inflight.get(id);
  if (inflight) await Promise.race([inflight, new Promise((r) => setTimeout(r, WAIT_FOR_PLAN_MS))]);

  const roleplay = roleplayFor(id);
  const stored = storedPlan(id);
  if (stored) {
    getDb().prepare("UPDATE planned_lessons SET used = 1 WHERE for_lesson = ?").run(id);
    const draft = lessonFromPlan(stored);
    if (draft) return createSession({ ...draft, roleplay });
  }
  return createSession({ ...ruleBasedLesson(), roleplay });
}

function roleplayFor(sessionId: number): LessonRoleplay | null {
  const plan = pickRoleplay(sessionId);
  const scene = plan && sceneById(plan.sceneId);
  if (!plan || !scene) return null;
  return {
    ...plan,
    mode: sceneMode(scene.id),
    title: scene.title,
    goal: scene.goal,
    persona: { name: scene.persona.name, voice: scene.persona.voice, region: scene.persona.region },
  };
}
