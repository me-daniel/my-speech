import { getDb } from "@/lib/db";

// POST { source, text, context?, sessionId?, roleplayId? } — the learner flags generated Spanish as odd.
export async function POST(req: Request) {
  const b = (await req.json()) as { source?: string; text?: string; context?: string; sessionId?: number; roleplayId?: number };
  if (!b.source || !b.text?.trim()) return Response.json({ error: "source and text required" }, { status: 400 });
  getDb()
    .prepare("INSERT INTO user_flags (created_at, source, session_id, roleplay_id, text, context) VALUES (?, ?, ?, ?, ?, ?)")
    .run(new Date().toISOString(), b.source, b.sessionId ?? null, b.roleplayId ?? null, b.text.slice(0, 500), b.context?.slice(0, 300) ?? null);
  return Response.json({ ok: true });
}
