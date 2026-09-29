import { suggestAnswer } from "@/lib/roleplay";

// POST { kind: "hint", roleplayId } → { es, en }   (translations: /api/translate)
export async function POST(req: Request) {
  const b = (await req.json()) as { kind: string; text?: string; roleplayId?: number };
  try {
    if (b.kind === "hint" && Number.isInteger(b.roleplayId)) return Response.json(await suggestAnswer(b.roleplayId!));
    return Response.json({ error: "invalid request" }, { status: 400 });
  } catch (e) {
    console.error("[roleplay help]", e);
    return Response.json({ error: "Help isn't available right now" }, { status: 502 });
  }
}
