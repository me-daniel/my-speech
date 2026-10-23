import { getDb } from "@/lib/db";
import { sttConfigured, transcribe } from "@/lib/speech";

// POST multipart: audio (16 kHz mono WAV) + lang (es-MX | en-US) [+ expected, for the log] → { text }
export async function POST(req: Request) {
  if (!sttConfigured) return Response.json({ error: "Speech recognition not configured" }, { status: 503 });
  const form = await req.formData();
  const audio = form.get("audio");
  const lang = form.get("lang") === "en-US" ? "en-US" : "es-MX";
  if (!(audio instanceof Blob)) return Response.json({ error: "audio required" }, { status: 400 });
  try {
    const text = await transcribe(await audio.arrayBuffer(), lang);
    const expected = form.get("expected");
    getDb()
      .prepare("INSERT INTO stt_log (created_at, lang, expected, text) VALUES (?, ?, ?, ?)")
      .run(new Date().toISOString(), lang, typeof expected === "string" ? expected : null, text);
    return Response.json({ text });
  } catch (e) {
    console.error(e);
    return Response.json({ error: "Speech recognition failed" }, { status: 502 });
  }
}
