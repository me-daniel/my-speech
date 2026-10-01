import { suggestAnswers } from "@/lib/roleplay";

// POST { kind: "hint", roleplayId } → { suggestions: [{ es, en }, …] }   (translations: /api/translate)
export async function POST(req: Request) {
  const b = (await req.json()) as { kind: string; text?: string; roleplayId?: number };
  try {
    if (b.kind === "hint" && Number.isInteger(b.roleplayId)) return Response.json({ suggestions: await suggestAnswers(b.roleplayId!) });
    return Response.json({ error: "invalid request" }, { status: 400 });
  } catch (e) {
    console.error("[roleplay help]", e);
    return Response.json({ error: "Help isn't available right now" }, { status: 502 });
  }
}
