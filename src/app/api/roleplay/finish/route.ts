import { getDb } from "@/lib/db";
import { scheduleReview } from "@/lib/review";
import { finishRoleplay } from "@/lib/roleplay";

// POST { roleplayId } → feedback card; the session review runs a little later.
export async function POST(req: Request) {
  const { roleplayId } = (await req.json()) as { roleplayId: number };
  const rp = getDb().prepare("SELECT session_id FROM roleplays WHERE id = ?").get(roleplayId) as { session_id: number } | undefined;
  if (!rp) return Response.json({ error: "unknown role-play" }, { status: 404 });
  const feedback = await finishRoleplay(roleplayId);
  scheduleReview(Number(rp.session_id));
  return Response.json(feedback);
}
