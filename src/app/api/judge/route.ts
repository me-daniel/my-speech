import { MODELS } from "@/config/app";
import { getDb } from "@/lib/db";
import { judgeMessages, parseJudge, type JudgeCase } from "@/lib/judge";
import { chat } from "@/lib/openrouter";

// POST JudgeCase → { verdict, why } — second opinion on an answer the rules marked wrong.
export async function POST(req: Request) {
  if (!process.env.OPENROUTER_API_KEY) return Response.json({ error: "no model configured" }, { status: 503 });
  const c = (await req.json()) as JudgeCase;
  if (!c.answer?.trim() || !c.expected || !["es_en", "en_es"].includes(c.direction)) {
    return Response.json({ error: "invalid case" }, { status: 400 });
  }
  try {
    const res = await chat(MODELS.answerJudge, judgeMessages(c), { timeoutMs: 10_000 });
    const judged = parseJudge(res.content);
    getDb()
      .prepare(
        "INSERT INTO planner_runs (kind, session_id, model, created_at, ms, cost, ok, problems) VALUES ('judge', NULL, ?, ?, ?, ?, ?, ?)",
      )
      .run(MODELS.answerJudge.slug, new Date().toISOString(), res.ms, res.cost, judged ? 1 : 0,
        `${c.expected} ← "${c.answer}": ${judged ? `${judged.verdict}: ${judged.why}` : res.content.slice(0, 200)}`);
    if (!judged) return Response.json({ error: "unparsed" }, { status: 502 });
    return Response.json(judged);
  } catch (e) {
    console.error("[judge]", e);
    return Response.json({ error: "judge failed" }, { status: 502 });
  }
}
