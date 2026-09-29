import { glossLine, type Gloss } from "@/lib/gloss";

// POST { text } → Gloss (word-by-word meaning + literal English). Cached per server.
const g = globalThis as unknown as { __glosses2?: Map<string, Gloss> };
const cache = (g.__glosses2 ??= new Map()); // v2: sentence-by-sentence format

export async function POST(req: Request) {
  const { text } = (await req.json()) as { text?: string };
  const t = text?.trim().slice(0, 400);
  if (!t) return Response.json({ error: "text required" }, { status: 400 });
  try {
    if (!cache.has(t)) cache.set(t, await glossLine(t));
    return Response.json(cache.get(t));
  } catch (e) {
    console.error("[translate]", e);
    return Response.json({ error: "Translation isn't available right now" }, { status: 502 });
  }
}
