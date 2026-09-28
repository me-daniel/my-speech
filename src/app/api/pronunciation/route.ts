import { assessPronunciation, azureConfigured } from "@/lib/azure";

// POST multipart: audio (16 kHz mono WAV) + reference (expected text).
export async function POST(req: Request) {
  if (!azureConfigured) return Response.json({ error: "Azure Speech not configured" }, { status: 503 });
  const form = await req.formData();
  const audio = form.get("audio");
  const reference = form.get("reference");
  if (!(audio instanceof Blob) || typeof reference !== "string" || !reference.trim()) {
    return Response.json({ error: "audio and reference required" }, { status: 400 });
  }
  try {
    return Response.json(await assessPronunciation(await audio.arrayBuffer(), reference));
  } catch (e) {
    console.error(e);
    return Response.json({ error: "Pronunciation assessment failed" }, { status: 502 });
  }
}
