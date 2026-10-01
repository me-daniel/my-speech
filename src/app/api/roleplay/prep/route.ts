import { getScenePrep } from "@/lib/scenePrep";

// POST { sessionId, sceneId } → ScenePrep (waits if it's still being prepared)
export async function POST(req: Request) {
  const { sessionId, sceneId } = (await req.json()) as { sessionId: number; sceneId: string };
  if (!Number.isInteger(sessionId) || !sceneId) return Response.json({ error: "sessionId and sceneId required" }, { status: 400 });
  const prep = await getScenePrep(sessionId, sceneId);
  return prep ? Response.json(prep) : Response.json({ error: "no preparation" }, { status: 502 });
}
