import "server-only";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { LEARNER_NAME } from "@/config/learner";
import rawSeed from "@/data/seed.json";
import type { CoursePlan, Item } from "@/lib/types";

// MY_SPEECH_DATA_DIR lets a test server use its own database instead of the real one.
export const DATA_DIR = process.env.MY_SPEECH_DATA_DIR ?? path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "my-speech.db");

// seed.json writes the learner's name as {name}; it's filled in from LEARNER_NAME (.env.local).
const seed = JSON.parse(JSON.stringify(rawSeed).replaceAll("{name}", () => JSON.stringify(LEARNER_NAME).slice(1, -1))) as typeof rawSeed;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY,
  es TEXT NOT NULL,
  en TEXT,
  example_es TEXT,
  topic TEXT,
  known INTEGER NOT NULL DEFAULT 0,
  is_chunk INTEGER NOT NULL DEFAULT 0,
  region TEXT NOT NULL DEFAULT 'neutral',
  mx_equivalent TEXT,
  notes TEXT,
  verified INTEGER NOT NULL DEFAULT 1,
  understand_only INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS srs_state (
  item_id TEXT PRIMARY KEY REFERENCES items(id),
  ease REAL NOT NULL,
  interval_min REAL NOT NULL,
  due TEXT NOT NULL,
  step INTEGER NOT NULL DEFAULT 0,
  last_correct TEXT,
  pron_score_avg REAL,
  pron_count INTEGER NOT NULL DEFAULT 0,
  times_seen INTEGER NOT NULL DEFAULT 0,
  times_wrong INTEGER NOT NULL DEFAULT 0
);
-- Per-sound pronunciation stats from Azure (app-owned; the planners read it).
CREATE TABLE IF NOT EXISTS sound_stats (
  phoneme TEXT PRIMARY KEY,
  score_avg REAL NOT NULL,
  count INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  lesson TEXT NOT NULL,
  feedback TEXT
);
CREATE TABLE IF NOT EXISTS attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sessions(id),
  item_id TEXT NOT NULL REFERENCES items(id),
  exercise TEXT NOT NULL,
  correct INTEGER NOT NULL,
  grade TEXT,
  pron_score REAL,
  details TEXT,
  created_at TEXT NOT NULL
);
-- Every planner call, to compare models and spot failures.
CREATE TABLE IF NOT EXISTS planner_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  session_id INTEGER,
  model TEXT NOT NULL,
  created_at TEXT NOT NULL,
  ms INTEGER,
  cost REAL,
  ok INTEGER NOT NULL,
  problems TEXT
);
-- AI lesson plans, keyed by the session id they're for (planned one or two lessons ahead).
CREATE TABLE IF NOT EXISTS planned_lessons (
  for_lesson INTEGER PRIMARY KEY,
  based_on_session INTEGER NOT NULL,
  kind TEXT NOT NULL,
  model TEXT NOT NULL,
  created_at TEXT NOT NULL,
  plan TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0
);
-- Speech-to-text results for typed-answer exercises (to debug misrecognitions).
CREATE TABLE IF NOT EXISTS stt_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  lang TEXT NOT NULL,
  expected TEXT,
  text TEXT NOT NULL
);
-- Problems the QA model found in generated Spanish.
CREATE TABLE IF NOT EXISTS qa_flags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  source TEXT NOT NULL, -- planner | roleplay
  session_id INTEGER,
  roleplay_id INTEGER,
  text TEXT NOT NULL,
  issue TEXT NOT NULL,
  fix TEXT
);
-- Spanish the learner flagged as odd with the 🚩 button.
CREATE TABLE IF NOT EXISTS user_flags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  source TEXT NOT NULL,
  session_id INTEGER,
  roleplay_id INTEGER,
  text TEXT NOT NULL,
  context TEXT
);
CREATE TABLE IF NOT EXISTS roleplays (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sessions(id),
  scene_id TEXT NOT NULL,
  kind TEXT NOT NULL, -- short | milestone
  max_turns INTEGER NOT NULL,
  focus_words TEXT NOT NULL,
  feedback TEXT,
  created_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE TABLE IF NOT EXISTS roleplay_turns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  roleplay_id INTEGER NOT NULL REFERENCES roleplays(id),
  who TEXT NOT NULL, -- persona | learner
  text TEXT NOT NULL,
  pron TEXT, -- the learner's turns: pronunciation result (scored against his own transcript)
  spoken INTEGER NOT NULL DEFAULT 0, -- the learner's turns: transcribed speech (punctuation/accents come from the recognizer)
  created_at TEXT NOT NULL
);
-- Small learned prompt adjustments (Opus review). Core rules live in style.ts and aren't touched.
CREATE TABLE IF NOT EXISTS prompt_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target TEXT NOT NULL, -- planner | roleplay | all
  text TEXT NOT NULL,
  reason TEXT NOT NULL,
  evidence TEXT,
  created_at TEXT NOT NULL,
  removed_at TEXT,
  removed_by TEXT -- review | learner
);
-- Known pitfalls in generated Spanish, used as a regression test for the QA check.
CREATE TABLE IF NOT EXISTS pitfalls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  context TEXT NOT NULL,
  bad TEXT NOT NULL,
  better TEXT NOT NULL,
  why TEXT NOT NULL
);
-- JSON documents: learner_profile [Opus], course_plan [Opus], next_lesson [Astra].
CREATE TABLE IF NOT EXISTS docs (
  name TEXT PRIMARY KEY,
  json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

const INITIAL_PROFILE = {
  level: "A0–A1 (beginner, basics only)",
  weak_sounds: [] as string[],
  weak_grammar: [] as string[],
  strong_topics: [] as string[],
  weak_topics: [] as string[],
  preferences: [] as string[],
  pace_new_items_per_lesson: 4,
  notes: "German native speaker; explanations in English. Target: everyday Spanish in Mexico (Guadalajara); he speaks neutral Spanish himself and learns to understand Mexican slang.",
};

let db: DatabaseSync | undefined;

export function getDb(): DatabaseSync {
  if (db) return db;
  mkdirSync(DATA_DIR, { recursive: true });
  db = new DatabaseSync(DB_PATH);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  db.exec(SCHEMA);
  migrate(db);
  seedIfEmpty(db);
  syncSeedContent(db);
  return db;
}

// Columns added after a table first shipped (CREATE TABLE IF NOT EXISTS doesn't add them).
function migrate(d: DatabaseSync) {
  const has = (table: string, column: string) =>
    (d.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === column);
  if (!has("roleplay_turns", "spoken")) d.exec("ALTER TABLE roleplay_turns ADD COLUMN spoken INTEGER NOT NULL DEFAULT 0");
  if (!has("items", "understand_only")) d.exec("ALTER TABLE items ADD COLUMN understand_only INTEGER NOT NULL DEFAULT 0");
  // The learner's role was stored under his first name before LEARNER_NAME existed.
  d.exec(`UPDATE roleplay_turns SET who = 'learner' WHERE who NOT IN ('persona', 'learner')`);
  d.exec(`UPDATE prompt_notes SET removed_by = 'learner' WHERE removed_by NOT IN ('review', 'learner')`);
}

// Content fixes in seed.json (English wording, examples, notes, understand-only) reach an existing database, and
// items added to seed.json are added to it (and to their unit in the stored course plan); progress is untouched.
function syncSeedContent(d: DatabaseSync) {
  const update = d.prepare(
    `UPDATE items SET en = ?, example_es = ?, notes = ?, understand_only = ?
     WHERE id = ? AND (en IS NOT ? OR example_es IS NOT ? OR notes IS NOT ? OR understand_only IS NOT ?)`,
  );
  const insert = d.prepare(
    `INSERT OR IGNORE INTO items (id, es, en, example_es, topic, known, is_chunk, region, mx_equivalent, notes, verified, understand_only)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  let changed = 0;
  const added = new Set<string>();
  d.exec("BEGIN");
  for (const it of seed.items as Item[]) {
    const only = it.understand_only ? 1 : 0;
    changed += Number(update.run(it.en, it.example_es, it.notes, only, it.id, it.en, it.example_es, it.notes, only).changes);
    if (insert.run(...itemValues(it)).changes) added.add(it.id);
  }
  const plan = added.size ? (d.prepare("SELECT json FROM docs WHERE name = 'course_plan'").get() as { json: string } | undefined) : undefined;
  if (plan) {
    const stored = JSON.parse(plan.json) as CoursePlan;
    for (const unit of (seed.course_plan as CoursePlan).units) {
      const target = stored.units.find((u) => u.number === unit.number);
      for (const id of unit.item_ids) if (added.has(id) && target && !target.item_ids.includes(id)) target.item_ids.push(id);
    }
    setDoc("course_plan", stored, d);
  }
  d.exec("COMMIT");
  if (changed) console.log(`[db] updated ${changed} items from seed.json`);
  if (added.size) console.log(`[db] added ${added.size} new items from seed.json: ${[...added].join(", ")}`);
}

const itemValues = (it: Item) =>
  [
    it.id, it.es, it.en, it.example_es, it.topic, it.known ? 1 : 0, it.is_chunk ? 1 : 0,
    it.region, it.mx_equivalent, it.notes, it.notes?.startsWith("unverified") ? 0 : 1, it.understand_only ? 1 : 0,
  ] as const;

function seedIfEmpty(d: DatabaseSync) {
  const { n } = d.prepare("SELECT COUNT(*) AS n FROM items").get() as { n: number };
  if (n > 0) return;
  const now = new Date().toISOString();
  const insert = d.prepare(
    `INSERT INTO items (id, es, en, example_es, topic, known, is_chunk, region, mx_equivalent, notes, verified, understand_only)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  d.exec("BEGIN");
  for (const it of seed.items as Item[]) insert.run(...itemValues(it));
  setDoc("course_plan", seed.course_plan as CoursePlan, d);
  setDoc("learner_profile", INITIAL_PROFILE, d);
  d.exec("COMMIT");
  console.log(`[db] seeded ${seed.items.length} items at ${now}`);
}

export function getDoc<T>(name: string): T | null {
  const row = getDb().prepare("SELECT json FROM docs WHERE name = ?").get(name) as { json: string } | undefined;
  return row ? (JSON.parse(row.json) as T) : null;
}

export function setDoc(name: string, value: unknown, d: DatabaseSync = getDb()) {
  d.prepare(
    `INSERT INTO docs (name, json, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(name) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at`,
  ).run(name, JSON.stringify(value), new Date().toISOString());
}

export function rowToItem(r: Record<string, unknown>): Item {
  return {
    id: r.id as string,
    es: r.es as string,
    en: r.en as string | null,
    example_es: r.example_es as string | null,
    topic: r.topic as string,
    known: !!r.known,
    is_chunk: !!r.is_chunk,
    region: r.region as Item["region"],
    mx_equivalent: r.mx_equivalent as string | null,
    notes: r.notes as string | null,
    understand_only: !!r.understand_only,
  };
}
