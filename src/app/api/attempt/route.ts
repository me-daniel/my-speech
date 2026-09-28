import { recordAttempt } from "@/lib/lesson";
import type { AttemptInput } from "@/lib/types";

const GRADES = ["again", "hard", "good", "easy"];

export async function POST(req: Request) {
  const body = (await req.json()) as AttemptInput & { isNew?: boolean };
  if (!Number.isInteger(body.sessionId) || !body.itemId || !GRADES.includes(body.grade)) {
    return Response.json({ error: "invalid attempt" }, { status: 400 });
  }
  recordAttempt(body);
  return Response.json({ ok: true });
}
