import "server-only";
// Speech-to-text for his answers and role-play turns: MAI-Transcribe 2 via OpenRouter, Azure if that fails.
// Pronunciation scoring stays on Azure (azure.ts).
import { MODELS } from "@/config/app";
import { azureConfigured, transcribe as azureTranscribe } from "@/lib/azure";
import { transcribeAudio } from "@/lib/openrouter";

export const sttConfigured = !!process.env.OPENROUTER_API_KEY || azureConfigured;

export async function transcribe(wav: ArrayBuffer, lang: "es-MX" | "en-US"): Promise<string> {
  if (process.env.OPENROUTER_API_KEY) {
    try {
      return await transcribeAudio(MODELS.transcriber, wav, lang === "en-US" ? "en" : "es");
    } catch (e) {
      if (!azureConfigured) throw e;
      console.error("[stt] falling back to Azure:", String(e).slice(0, 200));
    }
  }
  return azureTranscribe(wav, lang);
}
