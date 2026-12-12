import { after } from "next/server";
import { azureConfigured } from "@/lib/azure";
import { learnerSays, scoreTurn } from "@/lib/roleplay";
import { sttConfigured, transcribe } from "@/lib/speech";

// POST multipart { roleplayId, text? | audio? } → { you, line, done }
// Spoken answers are transcribed first; their pronunciation is scored in the background.
export async function POST(req: Request) {
  const form = await req.formData();
  const roleplayId = Number(form.get("roleplayId"));
  const audio = form.get("audio");
  let text = String(form.get("text") ?? "").trim();
  if (!Number.isInteger(roleplayId)) return Response.json({ error: "roleplayId required" }, { status: 400 });
  let wav: ArrayBuffer | null = null;
  if (audio instanceof Blob && sttConfigured) {
    wav = await audio.arrayBuffer();
    text = await transcribe(wav, "es-MX").catch(() => "");
  }
  if (!text) return Response.json({ error: "Didn't catch that" }, { status: 422 });
  try {
    const { turnId, line, done } = await learnerSays(roleplayId, text.slice(0, 400), !!wav);
    if (wav && azureConfigured) {
      const scoring = scoreTurn(roleplayId, turnId, wav, text);
      after(() => scoring);
    }
    return Response.json({ you: text, line, done });
  } catch (e) {
    console.error("[roleplay turn]", e);
    return Response.json({ error: "No reply – try again" }, { status: 502 });
  }
}
