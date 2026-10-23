// Benchmarks text-to-speech voices for the personas and flashcards: time to first audio byte, full clip,
// and saves every clip to data/bench-tts/ so they can be compared by ear.
// Run: npm run bench:tts [repeats=2] [label,label,...]
import { mkdirSync, writeFileSync } from "node:fs";

const { OPENROUTER_API_KEY: KEY, AZURE_SPEECH_KEY: AZ_KEY, AZURE_SPEECH_REGION: AZ_REGION } = process.env;
if (!KEY || !AZ_KEY || !AZ_REGION) {
  console.error("OPENROUTER_API_KEY, AZURE_SPEECH_KEY and AZURE_SPEECH_REGION needed in .env.local");
  process.exit(1);
}

// A friend, a waiter (usted), Mexican expressions to understand, and a single flashcard word.
const LINES = [
  "¡Hola! Mucho gusto, me llamo Memo. ¿Y tú, cómo te llamas?",
  "Buenas noches, joven. ¿Qué le sirvo? Los de pastor están muy buenos.",
  "¿Neta? ¡Qué padre! Ahorita vamos por unos tacos.",
  "¿Pica?",
];
const MEXICAN = "Speak Spanish with a natural Mexican accent from Guadalajara, warm and friendly, at a relaxed pace.";

// pcm: raw 16-bit mono at 24 kHz (Gemini TTS returns nothing else); saved with a WAV header.
type Candidate = { label: string; azure?: string; model?: string; voice?: string; instructions?: string; pcm?: boolean };
const ALL: Candidate[] = [
  { label: "azure jorge (current)", azure: "es-MX-JorgeNeural" },
  { label: "azure dalia (current)", azure: "es-MX-DaliaNeural" },
  { label: "mai-voice-2.1-flash alejo", model: "microsoft/mai-voice-2.1-flash", voice: "es-MX-Alejo:MAI-Voice-2.1-Flash" },
  { label: "mai-voice-2.1-flash valeria", model: "microsoft/mai-voice-2.1-flash", voice: "es-MX-Valeria:MAI-Voice-2.1-Flash" },
  { label: "mai-voice-2.1 alejo", model: "microsoft/mai-voice-2.1", voice: "es-MX-Alejo:MAI-Voice-2.1" },
  { label: "eleven-v4-turbo liam", model: "elevenlabs/eleven-v4-turbo", voice: "liam" },
  { label: "eleven-v4-turbo jessica", model: "elevenlabs/eleven-v4-turbo", voice: "jessica" },
  { label: "eleven-v3-conversational liam", model: "elevenlabs/eleven-v3-conversational", voice: "liam" },
  { label: "gemini-3.8-flash-tts puck", model: "google/gemini-3.8-flash-tts", voice: "Puck", instructions: MEXICAN, pcm: true },
  { label: "gemini-3.8-flash-tts kore", model: "google/gemini-3.8-flash-tts", voice: "Kore", instructions: MEXICAN, pcm: true },
];
const REPEATS = Number(process.argv[2] ?? 2);
const PICK = process.argv[3]?.split(",");
const CANDIDATES = PICK ? ALL.filter((c) => PICK.includes(c.label)) : ALL;

function request(c: Candidate, text: string): Promise<Response> {
  if (c.azure) {
    // Same request as synthesize() in src/lib/azure.ts.
    const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${c.azure.slice(0, 5)}"><voice name="${c.azure}"><prosody rate="-5%">${text}</prosody></voice></speak>`;
    return fetch(`https://${AZ_REGION}.tts.speech.microsoft.com/cognitiveservices/v1`, {
      method: "POST",
      headers: { "Ocp-Apim-Subscription-Key": AZ_KEY!, "Content-Type": "application/ssml+xml", "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3", "User-Agent": "my-speech" },
      body: ssml,
    });
  }
  return fetch("https://openrouter.ai/api/v1/audio/speech", {
    method: "POST",
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: c.model, input: text, voice: c.voice, response_format: c.pcm ? "pcm" : "mp3", ...(c.instructions && { instructions: c.instructions }) }),
  });
}

async function speak(c: Candidate, text: string) {
  const t0 = performance.now();
  try {
    const res = await request(c, text);
    if (!res.ok) return { ok: false as const, error: `HTTP ${res.status} ${(await res.text()).slice(0, 150)}` };
    const reader = res.body!.getReader();
    const chunks: Uint8Array[] = [];
    let first: number | null = null;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      first ??= performance.now() - t0;
      chunks.push(value);
    }
    const audio = Buffer.concat(chunks);
    if (!audio.length) return { ok: false as const, error: "empty audio" };
    return { ok: true as const, firstMs: Math.round(first!), totalMs: Math.round(performance.now() - t0), audio };
  } catch (e) {
    return { ok: false as const, error: String(e).slice(0, 150) };
  }
}

function wav(pcm: Buffer, rate = 24_000): Buffer {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

const OUT = new URL(`../data/bench-tts/`, import.meta.url);
mkdirSync(OUT, { recursive: true });
const slug = (s: string) => s.replace(/\s*\(.*\)/, "").replace(/[^a-z0-9.]+/gi, "-");
const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s[Math.min(s.length - 1, Math.floor(p * s.length))] / 1000).toFixed(2).padStart(5) : "  –  ";
};

const results = await Promise.all(
  CANDIDATES.map(async (c) => {
    const calls = [];
    for (let r = 0; r < REPEATS; r++) {
      for (const [i, text] of LINES.entries()) {
        const res = await speak(c, text);
        calls.push({ line: i, ...res });
        if (res.ok && r === 0) writeFileSync(new URL(`${slug(c.label)}-${i + 1}.${c.pcm ? "wav" : "mp3"}`, OUT), c.pcm ? wav(res.audio) : res.audio);
      }
    }
    return { c, calls };
  }),
);

console.log(`\n${REPEATS}× ${LINES.length} lines per voice (mp3, Gemini pcm; time includes the full download)\n`);
console.log("voice                            ok    first audio p50/p90   full clip p50/p90   one word (¿Pica?) p50");
for (const { c, calls } of results) {
  const ok = calls.filter((x) => x.ok);
  const first = ok.map((x) => x.firstMs);
  const total = ok.map((x) => x.totalMs);
  const word = ok.filter((x) => x.line === LINES.length - 1).map((x) => x.totalMs);
  console.log(
    [c.label.padEnd(32), `${ok.length}/${calls.length}`.padEnd(5), `${pct(first, 0.5)} / ${pct(first, 0.9)}`.padEnd(21), `${pct(total, 0.5)} / ${pct(total, 0.9)}`.padEnd(19), pct(word, 0.5)].join(" "),
  );
  for (const x of calls.filter((x) => !x.ok)) console.log(`    ✗ ${"error" in x ? x.error : ""}`);
}
console.log(`\nClips: ${OUT.pathname}`);
