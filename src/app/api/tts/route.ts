import type { NextRequest } from "next/server";
import { azureConfigured, synthesize } from "@/lib/azure";
import type { Region } from "@/lib/types";

// GET /api/tts?text=...&region=MX|CO|neutral&slow=1&voice=es-MX-JorgeNeural
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const text = q.get("text")?.slice(0, 300);
  if (!text) return new Response("text required", { status: 400 });
  if (!azureConfigured) return new Response("Azure Speech not configured", { status: 503 });
  try {
    const audio = await synthesize(text, (q.get("region") as Region) ?? "neutral", q.get("slow") === "1", q.get("voice"));
    return new Response(new Uint8Array(audio), {
      headers: { "Content-Type": "audio/mpeg", "Cache-Control": "private, max-age=604800" },
    });
  } catch (e) {
    console.error(e);
    return new Response("TTS failed", { status: 502 });
  }
}
