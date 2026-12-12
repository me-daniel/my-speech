import { getDb } from "@/lib/db";
import { scheduleReview } from "@/lib/review";

// POST { sessionId, sceneId, turns: [{ persona, picked, firstTry }], closing } — a finished guided scene.
// Stored like a role-play (kind "guided"), so the scene moves on to free conversation and gets reviewed.
export async function POST(req: Request) {
  const b = (await req.json()) as {
    sessionId: number;
    sceneId: string;
    turns: { persona: string; picked: string; firstTry: boolean }[];
    closing: string;
  };
  if (!Number.isInteger(b.sessionId) || !b.sceneId || !Array.isArray(b.turns)) {
    return Response.json({ error: "invalid guided scene" }, { status: 400 });
  }
  const db = getDb();
  const now = new Date().toISOString();
  const firstTry = b.turns.filter((t) => t.firstTry).length;
  const r = db
    .prepare("INSERT INTO roleplays (session_id, scene_id, kind, max_turns, focus_words, feedback, created_at, finished_at) VALUES (?, ?, 'guided', ?, '[]', ?, ?, ?)")
    .run(b.sessionId, b.sceneId, b.turns.length, JSON.stringify({ guided: true, firstTry, of: b.turns.length }), now, now);
  const id = Number(r.lastInsertRowid);
  const insert = db.prepare("INSERT INTO roleplay_turns (roleplay_id, who, text, created_at) VALUES (?, ?, ?, ?)");
  for (const t of b.turns) {
    insert.run(id, "persona", t.persona, now);
    insert.run(id, "learner", t.picked, now);
  }
  if (b.closing) insert.run(id, "persona", b.closing, now);
  scheduleReview(b.sessionId);
  return Response.json({ ok: true, firstTry, of: b.turns.length });
}
