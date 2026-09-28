import "server-only";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";
import seed from "@/data/seed.json";
import type { CoursePlan, Item } from "@/lib/types";

const DATA_DIR = path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "my-speech.db");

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
  verified INTEGER NOT NULL DEFAULT 1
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
  notes: "German native speaker; explanations in English. Target: young Mexican Spanish (Guadalajara).",
};

let db: DatabaseSync | undefined;

export function getDb(): DatabaseSync {
  if (db) return db;
  mkdirSync(DATA_DIR, { recursive: true });
  db = new DatabaseSync(DB_PATH);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  db.exec(SCHEMA);
  seedIfEmpty(db);
  return db;
}

function seedIfEmpty(d: DatabaseSync) {
  const { n } = d.prepare("SELECT COUNT(*) AS n FROM items").get() as { n: number };
  if (n > 0) return;
  const now = new Date().toISOString();
  const insert = d.prepare(
    `INSERT INTO items (id, es, en, example_es, topic, known, is_chunk, region, mx_equivalent, notes, verified)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  d.exec("BEGIN");
  for (const it of seed.items as Item[]) {
    insert.run(
      it.id, it.es, it.en, it.example_es, it.topic, it.known ? 1 : 0, it.is_chunk ? 1 : 0,
      it.region, it.mx_equivalent, it.notes, it.notes?.startsWith("unverified") ? 0 : 1,
    );
  }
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
  };
}
