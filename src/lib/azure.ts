import "server-only";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { AZURE } from "@/config/app";
import { DATA_DIR } from "@/lib/db";
import { labelPhonemes } from "@/lib/phonemes";
import type { PhonemeScore, PronunciationResult, Region } from "@/lib/types";

const key = process.env.AZURE_SPEECH_KEY;
const region = process.env.AZURE_SPEECH_REGION;
export const azureConfigured = !!(key && region);

const TTS_CACHE = path.join(DATA_DIR, "tts");

const escapeXml = (s: string) =>
  s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!);

// Returns MP3 bytes; cached on disk so each phrase is synthesized once.
// A persona may pick its own Mexican or Colombian voice (e.g. es-MX-JorgeNeural).
const VOICE_NAME = /^es-(MX|CO)-[A-Za-z]+Neural$/;

export async function synthesize(text: string, itemRegion: Region, slow: boolean, voiceName?: string | null): Promise<Buffer> {
  if (!azureConfigured) throw new Error("Azure Speech is not configured");
  const voice = voiceName && VOICE_NAME.test(voiceName) ? voiceName : (itemRegion === "CO" ? AZURE.voices.CO : AZURE.voices.MX)[0];
  const lang = voice.slice(0, 5);
  const rate = slow ? "-30%" : "-5%";
  const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${lang}"><voice name="${voice}"><prosody rate="${rate}">${escapeXml(text)}</prosody></voice></speak>`;

  const file = path.join(TTS_CACHE, createHash("sha1").update(ssml).digest("hex") + ".mp3");
  try {
    return await readFile(file);
  } catch {}

  const res = await fetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: "POST",
    headers: {
      "Ocp-Apim-Subscription-Key": key!,
      "Content-Type": "application/ssml+xml",
      "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3",
      "User-Agent": "my-speech",
    },
    body: ssml,
  });
  if (!res.ok) throw new Error(`Azure TTS ${res.status}: ${await res.text()}`);
  const audio = Buffer.from(await res.arrayBuffer());
  await mkdir(TTS_CACHE, { recursive: true });
  await writeFile(file, audio);
  return audio;
}

// Scripted pronunciation assessment via the short-audio REST API (WAV, 16 kHz mono PCM, < 60 s).
export async function assessPronunciation(wav: ArrayBuffer, referenceText: string): Promise<PronunciationResult> {
  if (!azureConfigured) throw new Error("Azure Speech is not configured");
  const config = {
    ReferenceText: referenceText,
    GradingSystem: "HundredMark",
    Granularity: "Phoneme",
    Dimension: "Comprehensive",
    EnableMiscue: true,
  };
  const url = `https://${region}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=${AZURE.pronunciationLocale}&format=detailed`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Ocp-Apim-Subscription-Key": key!,
      "Content-Type": "audio/wav; codecs=audio/pcm; samplerate=16000",
      "Pronunciation-Assessment": Buffer.from(JSON.stringify(config)).toString("base64"),
      Accept: "application/json",
    },
    body: wav,
  });
  if (!res.ok) throw new Error(`Azure pronunciation ${res.status}: ${await res.text()}`);
  const data = await res.json();
  if (data.RecognitionStatus !== "Success" || !data.NBest?.length) {
    return { recognized: "", pronScore: 0, accuracy: 0, fluency: 0, completeness: 0, words: [] };
  }
  const best = data.NBest[0];
  // Scores sit directly on NBest in the REST response, or under PronunciationAssessment in SDK-style JSON.
  const pa = (x: Record<string, unknown>) => (x.PronunciationAssessment as Record<string, unknown> | undefined) ?? x;
  const num = (v: unknown) => Math.round(Number(v ?? 0));
  return {
    recognized: data.DisplayText ?? best.Display ?? "",
    pronScore: num(pa(best).PronScore),
    accuracy: num(pa(best).AccuracyScore),
    fluency: num(pa(best).FluencyScore),
    completeness: num(pa(best).CompletenessScore),
    words: (best.Words ?? []).map((w: Record<string, unknown>) => ({
      word: String(w.Word),
      score: num(pa(w).AccuracyScore),
      errorType: String(pa(w).ErrorType ?? "None"),
      phonemes: phonemesOf(w, pa, num),
    })),
  };
}

// Azure names phonemes only for English; for es-MX the labels are empty, so derive them from the spelling.
function phonemesOf(
  w: Record<string, unknown>,
  pa: (x: Record<string, unknown>) => Record<string, unknown>,
  num: (v: unknown) => number,
): PhonemeScore[] {
  const raw = (w.Phonemes as Record<string, unknown>[]) ?? [];
  if (raw.every((p) => p.Phoneme)) return raw.map((p) => ({ phoneme: String(p.Phoneme), score: num(pa(p).AccuracyScore) }));
  return labelPhonemes(String(w.Word), raw.map((p) => num(pa(p).AccuracyScore)));
}

// Plain speech-to-text (short-audio REST API) for typed-answer exercises answered by voice.
export async function transcribe(wav: ArrayBuffer, language: "es-MX" | "en-US"): Promise<string> {
  if (!azureConfigured) throw new Error("Azure Speech is not configured");
  const url = `https://${region}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=${language}&format=simple`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Ocp-Apim-Subscription-Key": key!,
      "Content-Type": "audio/wav; codecs=audio/pcm; samplerate=16000",
      Accept: "application/json",
    },
    body: wav,
  });
  if (!res.ok) throw new Error(`Azure STT ${res.status}: ${await res.text()}`);
  const data = await res.json();
  return data.RecognitionStatus === "Success" ? String(data.DisplayText ?? "") : "";
}
