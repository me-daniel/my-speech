import "server-only";
import { LESSON, SRS, TRIP_DATE } from "@/config/app";
import { getDb, getDoc, rowToItem, setDoc } from "@/lib/db";
import { initialState, schedule, type SrsState } from "@/lib/srs";
import type { AttemptInput, CoursePlan, Exercise, Item, Lesson, PronunciationResult, Unit } from "@/lib/types";

type Row = Record<string, unknown>;

export function coursePlan(): CoursePlan {
  const plan = getDoc<CoursePlan>("course_plan");
  if (!plan) throw new Error("course_plan missing");
  return plan;
}

// Items of the course that were never practiced (no srs_state yet).
export function unseenIds(): Set<string> {
  const rows = getDb().prepare("SELECT id FROM items WHERE id NOT IN (SELECT item_id FROM srs_state)").all() as Row[];
  return new Set(rows.map((r) => r.id as string));
}

// The current unit is the first one (from plan.current_unit on) that still has new items.
export function currentUnit(plan = coursePlan(), unseen = unseenIds()): Unit {
  const units = plan.units.filter((u) => u.number >= plan.current_unit);
  return units.find((u) => u.item_ids.some((id) => unseen.has(id))) ?? plan.units[plan.units.length - 1];
}

export function itemsByIds(ids: string[]): Item[] {
  if (!ids.length) return [];
  const rows = getDb()
    .prepare(`SELECT * FROM items WHERE id IN (${ids.map(() => "?").join(",")})`)
    .all(...ids) as Row[];
  const byId = new Map(rows.map((r) => [r.id as string, rowToItem(r)]));
  return ids.map((id) => byId.get(id)).filter((x): x is Item => !!x);
}

type LessonDraft = Omit<Lesson, "sessionId">;

// Rule-based lesson: used when the AI planner has no valid plan ready.
export function ruleBasedLesson(now = new Date()): LessonDraft {
  const db = getDb();
  const plan = coursePlan();
  const unseen = unseenIds();
  const unit = currentUnit(plan, unseen);
  const nowIso = now.toISOString();

  // Due reviews: weak pronunciation first, then most overdue.
  const due = db
    .prepare(
      `SELECT item_id, pron_score_avg, times_seen FROM srs_state WHERE due <= ?
       ORDER BY (pron_score_avg IS NOT NULL AND pron_score_avg < ?) DESC, due ASC LIMIT ?`,
    )
    .all(nowIso, SRS.pronRequeueBelow, LESSON.items) as Row[];

  const newIds = unit.item_ids.filter((id) => unseen.has(id));
  const met = metQueue();
  const newItems = [...met, ...itemsByIds(newIds).filter((i) => !i.known && !met.some((m) => m.id === i.id))];

  const wantReview = Math.round(LESSON.items * LESSON.reviewShare);
  let nNew = Math.min(LESSON.newPerLessonMax, newItems.length, LESSON.items - Math.min(due.length, wantReview));
  if (due.length === 0) nNew = Math.min(LESSON.newPerLessonMax, newItems.length);
  const nReview = Math.min(due.length, LESSON.items - nNew);

  const reviewRows = due.slice(0, nReview);
  const reviewItems = itemsByIds(reviewRows.map((r) => r.item_id as string));
  const seenCount = new Map(reviewRows.map((r) => [r.item_id as string, Number(r.times_seen)]));
  const weakPron = new Set(
    reviewRows.filter((r) => r.pron_score_avg !== null && Number(r.pron_score_avg) < SRS.pronRequeueBelow).map((r) => r.item_id as string),
  );

  // Fill spare slots with already-known words (review only) that haven't been touched yet.
  const spare = LESSON.items - nNew - reviewItems.length;
  const known = spare > 0
    ? (db
        .prepare(
          `SELECT * FROM items WHERE known = 1 AND id NOT IN (SELECT item_id FROM srs_state) ORDER BY rowid LIMIT ?`,
        )
        .all(Math.min(spare, LESSON.knownPerLessonMax)) as Row[]).map(rowToItem)
    : [];

  const exercises: Exercise[] = [];
  // Reviews are mostly production ("say it in Spanish"); repeating only for weak pronunciation.
  const reviewExercises: Exercise[] = reviewItems.map((item) => ({
    type: weakPron.has(item.id) ? "listen_repeat" : "speak_en_es",
    item,
    isNew: false,
    useExample: (seenCount.get(item.id) ?? 0) >= 2 && !!item.example_es,
  }));
  const knownExercises: Exercise[] = known.map((item) => ({ type: "flashcard_es_en", item, isNew: false }));
  const newExercises: Exercise[] = newItems.slice(0, nNew).flatMap((item) => [
    { type: "flashcard_es_en", item, isNew: true },
    { type: "listen_repeat", item, isNew: true },
  ]);

  // Warm up with reviews, then alternate new material with the remaining reviews.
  const reviews = [...knownExercises, ...reviewExercises];
  const warmup = reviews.splice(0, Math.ceil(reviews.length / 2));
  exercises.push(...warmup);
  for (let i = 0; i < newExercises.length; i += 2) {
    exercises.push(newExercises[i], newExercises[i + 1]);
    if (reviews.length) exercises.push(reviews.shift()!);
  }
  exercises.push(...reviews);

  return {
    unit: { number: unit.number, title: unit.title, goal: unit.goal },
    counts: { review: reviewItems.length + known.length, new: nNew },
    exercises,
    focus: null,
    plannedBy: "rules",
  };
}

// Slang and strongly regional words are for understanding: whatever exercise was planned, he meets them as a
// "what does this mean?" card (once per lesson), never as something to say or repeat.
function forUnderstanding(exercises: Exercise[]): Exercise[] {
  const shown = new Set<string>();
  return exercises.flatMap((e): Exercise[] => {
    if (!e.item.understand_only) return [e];
    if (shown.has(e.item.id)) return [];
    shown.add(e.item.id);
    return [{ type: "flashcard_es_en", item: e.item, isNew: e.isNew }];
  });
}

export function createSession(draft: LessonDraft, now = new Date()): Lesson {
  draft = { ...draft, exercises: forUnderstanding(draft.exercises) };
  const { lastInsertRowid } = getDb()
    .prepare("INSERT INTO sessions (started_at, lesson) VALUES (?, ?)")
    .run(
      now.toISOString(),
      JSON.stringify({
        ...draft,
        exercises: draft.exercises.map((e) => ({ type: e.type, item_id: e.item.id, isNew: e.isNew, sayText: e.sayText })),
      }),
    );
  return { sessionId: Number(lastInsertRowid), ...draft };
}

export function recordAttempt(a: AttemptInput & { isNew?: boolean }, now = new Date()) {
  const db = getDb();
  const nowIso = now.toISOString();
  const item = db.prepare("SELECT known, understand_only FROM items WHERE id = ?").get(a.itemId) as Row | undefined;
  if (!item) throw new Error(`unknown item ${a.itemId}`);
  const correct = a.grade !== "again";
  const pronScore = a.pron?.pronScore ?? null;

  db.exec("BEGIN");
  try {
    db.prepare(
      `INSERT INTO attempts (session_id, item_id, exercise, correct, grade, pron_score, details, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(a.sessionId, a.itemId, a.exercise, correct ? 1 : 0, a.grade, pronScore, a.pron ? JSON.stringify(a.pron) : null, nowIso);

    const row = db.prepare("SELECT * FROM srs_state WHERE item_id = ?").get(a.itemId) as Row | undefined;
    const prev: SrsState = row
      ? { ease: Number(row.ease), interval_min: Number(row.interval_min), step: Number(row.step), due: String(row.due) }
      : initialState(!!item.known, now);
    // The intro flashcard of a new word only introduces it; the spoken exercise right after schedules it.
    // Words he only needs to understand have no spoken exercise, so their intro card schedules them.
    const introOnly = a.isNew && a.exercise === "flashcard_es_en" && !item.understand_only;
    const next = introOnly ? { ...prev, due: nowIso } : schedule(prev, a.grade, pronScore, now);

    const pronCount = Number(row?.pron_count ?? 0) + (pronScore !== null ? 1 : 0);
    const pronAvg =
      pronScore === null
        ? (row?.pron_score_avg as number | null) ?? null
        : ((Number(row?.pron_score_avg ?? 0) * (pronCount - 1)) + pronScore) / pronCount;

    db.prepare(
      `INSERT INTO srs_state (item_id, ease, interval_min, due, step, last_correct, pron_score_avg, pron_count, times_seen, times_wrong)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
       ON CONFLICT(item_id) DO UPDATE SET ease = excluded.ease, interval_min = excluded.interval_min, due = excluded.due,
         step = excluded.step, last_correct = COALESCE(excluded.last_correct, srs_state.last_correct),
         pron_score_avg = excluded.pron_score_avg, pron_count = excluded.pron_count,
         times_seen = srs_state.times_seen + 1, times_wrong = srs_state.times_wrong + excluded.times_wrong`,
    ).run(a.itemId, next.ease, next.interval_min, next.due, next.step, correct ? nowIso : null, pronAvg, pronCount, correct ? 0 : 1);

    if (a.pron) updateSoundStats(a.pron);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

function updateSoundStats(pron: PronunciationResult) {
  const upsert = getDb().prepare(
    `INSERT INTO sound_stats (phoneme, score_avg, count) VALUES (?, ?, 1)
     ON CONFLICT(phoneme) DO UPDATE SET score_avg = (sound_stats.score_avg * sound_stats.count + excluded.score_avg) / (sound_stats.count + 1),
       count = sound_stats.count + 1`,
  );
  for (const w of pron.words) for (const p of w.phonemes) upsert.run(p.phoneme, p.score);
}

export interface LessonSummary {
  attempts: number;
  correct: number;
  avgPron: number | null;
  weakWords: { word: string; score: number; itemEs: string }[];
  weakSounds: { phoneme: string; score: number; example: string }[];
}

export function finishLesson(sessionId: number, feedback: string | null): LessonSummary {
  getDb().prepare("UPDATE sessions SET finished_at = ?, feedback = ? WHERE id = ?").run(new Date().toISOString(), feedback, sessionId);
  return summarizeSession(sessionId);
}

export function summarizeSession(sessionId: number): LessonSummary {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT a.correct, a.pron_score, a.details, i.es FROM attempts a JOIN items i ON i.id = a.item_id WHERE a.session_id = ?`,
    )
    .all(sessionId) as Row[];
  const pronScores = rows.map((r) => r.pron_score).filter((x): x is number => x !== null);

  const weakWords: LessonSummary["weakWords"] = [];
  const sounds = new Map<string, { total: number; n: number; example: string }>();
  for (const r of rows) {
    if (!r.details) continue;
    const pron = JSON.parse(r.details as string) as PronunciationResult;
    for (const w of pron.words) {
      if (w.score < SRS.pronRequeueBelow) weakWords.push({ word: w.word, score: w.score, itemEs: r.es as string });
      for (const p of w.phonemes) {
        const s = sounds.get(p.phoneme) ?? { total: 0, n: 0, example: w.word };
        s.total += p.score;
        s.n += 1;
        if (p.score < SRS.pronRequeueBelow) s.example = w.word;
        sounds.set(p.phoneme, s);
      }
    }
  }
  const weakSounds = [...sounds.entries()]
    .map(([phoneme, s]) => ({ phoneme, score: Math.round(s.total / s.n), example: s.example }))
    .filter((s) => s.score < SRS.pronRequeueBelow)
    .sort((a, b) => a.score - b.score);

  return {
    attempts: rows.length,
    correct: rows.filter((r) => r.correct).length,
    avgPron: pronScores.length ? Math.round(pronScores.reduce((a, b) => a + b, 0) / pronScores.length) : null,
    weakWords: weakWords.sort((a, b) => a.score - b.score),
    weakSounds,
  };
}

export function overview(now = new Date()) {
  const db = getDb();
  const plan = coursePlan();
  const unseen = unseenIds();
  const unit = currentUnit(plan, unseen);
  const { due } = db.prepare("SELECT COUNT(*) AS due FROM srs_state WHERE due <= ?").get(now.toISOString()) as { due: number };
  const { lessonsToday } = db
    .prepare("SELECT COUNT(*) AS lessonsToday FROM sessions WHERE finished_at IS NOT NULL AND date(started_at, 'localtime') = date('now', 'localtime')")
    .get() as { lessonsToday: number };
  const units = plan.units.map((u) => ({
    number: u.number,
    title: u.title,
    week: u.week,
    total: u.item_ids.length,
    learned: u.item_ids.filter((id) => !unseen.has(id)).length,
  }));
  const weakSounds = db
    .prepare("SELECT phoneme, ROUND(score_avg) AS score, count FROM sound_stats WHERE count >= 3 ORDER BY score_avg ASC LIMIT 6")
    .all() as { phoneme: string; score: number; count: number }[];
  const weakItems = db
    .prepare(
      `SELECT i.es, ROUND(s.pron_score_avg) AS score FROM srs_state s JOIN items i ON i.id = s.item_id
       WHERE s.pron_score_avg IS NOT NULL AND s.pron_score_avg < ? ORDER BY s.pron_score_avg ASC LIMIT 8`,
    )
    .all(SRS.pronRequeueBelow) as { es: string; score: number }[];
  const daysToTrip = Math.max(0, Math.ceil((new Date(TRIP_DATE).getTime() - now.getTime()) / 86_400_000));
  return { currentUnit: { number: unit.number, title: unit.title, goal: unit.goal }, due, lessonsToday, units, weakSounds, weakItems, daysToTrip };
}

// Everything he has practised or already knew, as Spanish display text (for prompts).
export function knownWords(): string[] {
  const rows = getDb()
    .prepare("SELECT es FROM items WHERE known = 1 OR id IN (SELECT item_id FROM srs_state) ORDER BY rowid")
    .all() as Row[];
  return rows.map((r) => r.es as string);
}

// Weak or recently learned items to weave into generated Spanish.
export function focusItems(limit = 6): Item[] {
  const rows = getDb()
    .prepare(
      `SELECT i.* FROM srs_state s JOIN items i ON i.id = s.item_id
       ORDER BY (s.pron_score_avg IS NOT NULL AND s.pron_score_avg < ?) DESC, s.times_wrong DESC, s.last_correct DESC
       LIMIT ?`,
    )
    .all(SRS.pronRequeueBelow, limit) as Row[];
  return rows.map(rowToItem);
}

// Bank items that came up in a role-play get introduced as new words soon, even from later units.
export function queueMetItems(text: string): Item[] {
  const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[¿?¡!.,…]/g, " ");
  const words = ` ${fold(text).replace(/\s+/g, " ")} `;
  const unseen = getDb()
    .prepare("SELECT * FROM items WHERE known = 0 AND region != 'CO' AND id NOT IN (SELECT item_id FROM srs_state)")
    .all() as Row[];
  const met: Item[] = [];
  for (const it of unseen.map(rowToItem)) {
    if (it.es.includes("/") || it.es.includes("(")) continue; // combined entries: too ambiguous to match
    const form = fold(it.es).replace(/\s+/g, " ").trim();
    if (form.length >= 3 && words.includes(` ${form} `)) met.push(it);
  }
  const queue = new Set([...(getDoc<string[]>("met_queue") ?? []), ...met.map((i) => i.id)]);
  setDoc("met_queue", [...queue]);
  return met;
}

// Queued met items that are still unseen (seen ones drop out by themselves).
export function metQueue(): Item[] {
  const unseen = unseenIds();
  return itemsByIds((getDoc<string[]>("met_queue") ?? []).filter((id) => unseen.has(id)));
}
