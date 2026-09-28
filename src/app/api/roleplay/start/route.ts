import { sceneById } from "@/data/scenes";
import { startRoleplay, type RoleplayPlan } from "@/lib/roleplay";

// POST { sessionId, sceneId, kind, maxTurns } → { roleplayId, line } (the persona's opening line)
export async function POST(req: Request) {
  const b = (await req.json()) as { sessionId: number } & RoleplayPlan;
  if (!Number.isInteger(b.sessionId) || !sceneById(b.sceneId) || !["short", "milestone"].includes(b.kind)) {
    return Response.json({ error: "invalid role-play" }, { status: 400 });
  }
  const maxTurns = Math.min(Math.max(Number(b.maxTurns) || 4, 2), 8);
  try {
    return Response.json(await startRoleplay(b.sessionId, { sceneId: b.sceneId, kind: b.kind, maxTurns }));
  } catch (e) {
    console.error("[roleplay start]", e);
    return Response.json({ error: "Couldn't start the scene" }, { status: 502 });
  }
}
