import { after } from "next/server";
import { finishLesson } from "@/lib/lesson";
import { planAfterLesson, shouldReplanNext } from "@/lib/planner/quick";
import { scheduleReview } from "@/lib/review";

// Called once when the lesson ends and again if feedback is added.
export async function POST(req: Request) {
  const { sessionId, feedback } = (await req.json()) as { sessionId: number; feedback?: string };
  if (!Number.isInteger(sessionId)) return Response.json({ error: "sessionId required" }, { status: 400 });
  const fb = feedback?.trim() || null;
  const summary = finishLesson(sessionId, fb);
  // Plans the lesson after next in the background; re-plans the next one right away after feedback or a bad lesson.
  const planning = planAfterLesson(sessionId, shouldReplanNext(summary, fb));
  after(() => planning);
  // Opus looks at the lesson afterwards if anything happened (QA flag, 🚩, feedback, role-play).
  scheduleReview(sessionId);
  return Response.json(summary);
}
