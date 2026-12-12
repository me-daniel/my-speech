// Benchmarks role-play persona models with the app's real prompt: speed (first words, full reply),
// reliability (errors, >20 s), and quality (name leaks, QA flags, overlong replies).
// Run: npm run bench:roleplay [repeats=2] [label,label,...] [--audio[=mx]] [--stt=azure,<openrouter-stt-slug>,...]
// --audio: his turns are spoken. Models marked `audio` hear the recording directly; the others get a transcript
// (Azure as in the app, or each speech-to-text model in --stt), and the recognition time counts towards their
// reply time. A judge flags replies that show the persona misheard him. His own recordings come from data/bench-audio/<scene>-<turn>.wav (or .m4a);
// missing ones are synthesized: a German voice reading the Spanish (a heavy accent), or a Mexican one with --audio=mx.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { MODELS as APP_MODELS } from "../src/config/app.ts";
import { LEARNER_NAME } from "../src/config/learner.ts";
import { sceneById } from "../src/data/scenes.ts";
import { QA_SCHEMA, qaMessages, type QaLine, type QaResult } from "../src/lib/qa.ts";
import { personaPrompt } from "../src/lib/roleplayPrompt.ts";

const KEY = process.env.OPENROUTER_API_KEY;
if (!KEY) {
  console.error("OPENROUTER_API_KEY missing – add it to .env.local");
  process.exit(1);
}

type Candidate = { label: string; slug: string; reasoning?: object; provider?: object; audio?: boolean };
const ALL: Candidate[] = [
  { label: "inkling@together", slug: "thinkingmachines/inkling", reasoning: { effort: "low" }, provider: { only: ["together"], allow_fallbacks: false }, audio: true },
  { label: "sonnet-5.5 low", slug: "anthropic/claude-sonnet-5.5", reasoning: { effort: "low" } },
  { label: "gemini-3.8-flash low", slug: "google/gemini-3.8-flash", reasoning: { effort: "low" }, audio: true },
  { label: "gemini-3.8-flash minimal", slug: "google/gemini-3.8-flash", reasoning: { effort: "minimal" }, audio: true },
  { label: "haiku-4.5", slug: "anthropic/claude-haiku-4.5" },
  { label: "gpt-6-luna none", slug: "openai/gpt-6-luna", reasoning: { effort: "none" } },
  { label: "mimo-v2.6-flash low", slug: "xiaomi/mimo-v2.6-flash", reasoning: { effort: "low" }, audio: true },
  { label: "deepseek-v4.1-flash", slug: "deepseek/deepseek-v4.1-flash", reasoning: { effort: "low" } },
  // Open weights with audio input on the model card, but no OpenRouter endpoint accepts audio yet (2026-10-16);
  // reasoning can't be turned off, minimal is the lowest.
  { label: "muse-open@baseten minimal", slug: "meta/muse-spark-open", reasoning: { effort: "minimal" }, provider: { only: ["baseten"], allow_fallbacks: false }, audio: true },
  // DeepSeek V4.1 Flash pinned to single providers, with reasoning off and on (low).
  ...["makora", "coreweave", "wafer"].flatMap((p) => [
    { label: `ds-flash@${p} off`, slug: "deepseek/deepseek-v4.1-flash", reasoning: { enabled: false }, provider: { only: [p], allow_fallbacks: false } },
    { label: `ds-flash@${p} low`, slug: "deepseek/deepseek-v4.1-flash", reasoning: { effort: "low" }, provider: { only: [p], allow_fallbacks: false } },
  ]),
  // The 2026-10-17 snapshot (no Makora endpoint); Together and Wafer had the lowest latency on OpenRouter's stats (2026-11-03).
  { label: "ds-flash-1017 off", slug: "deepseek/deepseek-v4.1-flash-1017", reasoning: { enabled: false } },
  ...["together", "wafer"].map((p) => ({
    label: `ds-flash-1017@${p} off`,
    slug: "deepseek/deepseek-v4.1-flash-1017",
    reasoning: { enabled: false },
    provider: { only: [p], allow_fallbacks: false },
  })),
  // Diffusion LLM (Inception only): writes the whole reply in parallel steps instead of token by token.
  { label: "mercury-3 off", slug: "inception/mercury-3", reasoning: { enabled: false } },
  { label: "mercury-3 low", slug: "inception/mercury-3", reasoning: { effort: "low" } },
];
const args = process.argv.slice(2);
const AUDIO = args.find((a) => a.startsWith("--audio"));
const VOICE = AUDIO === "--audio=mx" ? "es-MX-JorgeNeural" : "de-DE-ConradNeural";
const STTS = args.find((a) => a.startsWith("--stt="))?.slice(6).split(",") ?? ["azure"];
const [repeatsArg, pickArg] = args.filter((a) => !a.startsWith("--"));
const REPEATS = Number(repeatsArg ?? 2);
const PICK = pickArg?.split(",");
const CANDIDATES = PICK ? ALL.filter((c) => PICK.includes(c.label)) : ALL;
const TIMEOUT_MS = 20_000;

const { AZURE_SPEECH_KEY: AZ_KEY, AZURE_SPEECH_REGION: AZ_REGION } = process.env;
if (AUDIO && !(AZ_KEY && AZ_REGION)) {
  console.error("--audio needs AZURE_SPEECH_KEY and AZURE_SPEECH_REGION in .env.local");
  process.exit(1);
}

// Realistic vocabulary for a learner in unit 2: everything from unit 1, the first half of unit 2, known words.
const seed = JSON.parse(readFileSync(new URL("../src/data/seed.json", import.meta.url), "utf8"));
const byId = new Map(seed.items.map((i: { id: string; es: string }) => [i.id, i.es]));
const units = seed.course_plan.units;
const knownWords: string[] = [
  ...seed.items.filter((i: { known: boolean }) => i.known).map((i: { es: string }) => i.es),
  ...units[0].item_ids.map((id: string) => byId.get(id)),
  ...units[1].item_ids.slice(0, 10).map((id: string) => byId.get(id)),
];
const focus = ["me llamo", "estoy / estás", "¿y tú?", "dónde", "¡qué bien!"];

const SCRIPTS: { sceneId: string; turns: string[] }[] = [
  { sceneId: "meet-memo", turns: [`Hola. Me llamo ${LEARNER_NAME}. ¿Y tú?`, "Soy de Alemania. ¿De dónde eres?", "¡Qué bien! Mucho gusto, Memo."] },
  { sceneId: "taqueria", turns: ["Hola. Quiero dos tacos, por favor.", "¿Pica la salsa?", "Una cerveza, por favor. Y la cuenta."] },
];

// --- His spoken turns (--audio) ----------------------------------------------------------------------

async function synthesize(text: string): Promise<Buffer> {
  // A German voice reads the Spanish with German sounds (ll, qu, z); a lone "y" would come out as "Ypsilon".
  const say = VOICE.startsWith("de") ? text.replace(/\by\b/gi, "i") : text;
  const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${VOICE.slice(0, 5)}"><voice name="${VOICE}">${say}</voice></speak>`;
  const res = await fetch(`https://${AZ_REGION}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: "POST",
    headers: {
      "Ocp-Apim-Subscription-Key": AZ_KEY!,
      "Content-Type": "application/ssml+xml",
      "X-Microsoft-OutputFormat": "riff-16khz-16bit-mono-pcm",
      "User-Agent": "my-speech",
    },
    body: ssml,
  });
  if (!res.ok) throw new Error(`Azure TTS ${res.status}: ${await res.text()}`);
  return Buffer.from(await res.arrayBuffer());
}

async function transcribe(wav: Buffer, stt: string): Promise<string> {
  if (stt !== "azure") {
    const res = await fetch("https://openrouter.ai/api/v1/audio/transcriptions", {
      method: "POST",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: stt, language: "es", input_audio: { data: wav.toString("base64"), format: "wav" } }),
    });
    const d = await res.json();
    if (!res.ok || d.error) throw new Error(`${stt} ${res.status}: ${JSON.stringify(d.error ?? d).slice(0, 150)}`);
    return String(d.text ?? "").trim();
  }
  // Same request as transcribe() in src/lib/azure.ts (which can't be imported outside Next).
  const res = await fetch(`https://${AZ_REGION}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=es-MX&format=simple`, {
    method: "POST",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { "Ocp-Apim-Subscription-Key": AZ_KEY!, "Content-Type": "audio/wav; codecs=audio/pcm; samplerate=16000", Accept: "application/json" },
    body: new Uint8Array(wav),
  });
  const d = await res.json();
  return d.RecognitionStatus === "Success" ? String(d.DisplayText ?? "") : "";
}

// Prepared once: his own recording if there is one, else a synthesized one (cached).
const AUDIO_DIR = new URL("../data/bench-audio/", import.meta.url);
const spoken = new Map<string, { wav: Buffer; own: boolean }>();
if (AUDIO) {
  mkdirSync(new URL("tts/", AUDIO_DIR), { recursive: true });
  for (const s of SCRIPTS) {
    for (const [i, text] of s.turns.entries()) {
      const name = `${s.sceneId}-${i + 1}`;
      const own = new URL(`${name}.wav`, AUDIO_DIR);
      const m4a = new URL(`${name}.m4a`, AUDIO_DIR);
      // e.g. a Voice Memos recording → 16 kHz mono WAV, the format the app's recorder sends.
      if (!existsSync(own) && existsSync(m4a)) execFileSync("afconvert", ["-f", "WAVE", "-d", "LEI16@16000", "-c", "1", m4a.pathname, own.pathname]);
      if (existsSync(own)) {
        spoken.set(name, { wav: readFileSync(own), own: true });
        continue;
      }
      const tts = new URL(`tts/${createHash("sha1").update(VOICE + text).digest("hex").slice(0, 12)}.wav`, AUDIO_DIR);
      if (!existsSync(tts)) writeFileSync(tts, await synthesize(text));
      spoken.set(name, { wav: readFileSync(tts), own: false });
    }
  }
}
const AUDIO_NOTE = "\n\nHis turns are voice recordings: answer what he says, as in a normal spoken conversation, and never comment on his pronunciation.";

// --- Conversations -----------------------------------------------------------------------------------

type Part = { type: "text"; text: string } | { type: "input_audio"; input_audio: { data: string; format: "wav" } };
type Msg = { role: string; content: string | Part[] };
interface Call { ttftMs: number | null; totalMs: number; ok: boolean; error?: string; text: string; sttMs?: number }

async function stream(c: Candidate, messages: Msg[]): Promise<Call> {
  const t0 = performance.now();
  let first: number | null = null;
  let text = "";
  try {
    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: c.slug, messages, stream: true, ...(c.reasoning && { reasoning: c.reasoning }), ...(c.provider && { provider: c.provider }) }),
    });
    if (!res.ok) return { ttftMs: null, totalMs: Math.round(performance.now() - t0), ok: false, error: `HTTP ${res.status} ${(await res.text()).slice(0, 120)}`, text };
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop()!;
      for (const line of lines) {
        if (!line.startsWith("data: ") || line.includes("[DONE]")) continue;
        const j = JSON.parse(line.slice(6));
        if (j.error) throw new Error(JSON.stringify(j.error).slice(0, 150));
        const delta = j.choices?.[0]?.delta?.content;
        if (delta) {
          first ??= performance.now() - t0;
          text += delta;
        }
      }
    }
    if (!text.trim()) return { ttftMs: null, totalMs: Math.round(performance.now() - t0), ok: false, error: "empty reply", text };
    return { ttftMs: first && Math.round(first), totalMs: Math.round(performance.now() - t0), ok: true, text: text.trim() };
  } catch (e) {
    return { ttftMs: null, totalMs: Math.round(performance.now() - t0), ok: false, error: String(e).slice(0, 150), text };
  }
}

async function conversation(c: Candidate, stt: string | null, s: (typeof SCRIPTS)[number]) {
  const scene = sceneById(s.sceneId)!;
  const hears = !!AUDIO && !!c.audio;
  const messages: Msg[] = [
    { role: "system", content: personaPrompt(scene, 4, knownWords, focus, []) + (hears ? AUDIO_NOTE : "") },
    { role: "user", content: "(The scene starts. Say your first line.)" },
  ];
  // What was really said (no audio data), for the checks and the saved transcripts; `heard` is the transcript.
  const transcript: { role: string; content: string; heard?: string }[] = [];
  const calls: Call[] = [];
  const say = async (sttMs = 0) => {
    const call = await stream(c, messages);
    if (sttMs) Object.assign(call, { sttMs, totalMs: call.totalMs + sttMs, ttftMs: call.ttftMs && call.ttftMs + sttMs });
    calls.push(call);
    messages.push({ role: "assistant", content: call.ok ? call.text : "…" });
    transcript.push({ role: "assistant", content: call.ok ? call.text : "…" });
  };
  await say();
  for (const [i, t] of s.turns.entries()) {
    const wrapUp = i === s.turns.length - 1 ? "(This is your last line: wrap up the scene warmly in 1–2 sentences, no question.)" : "";
    const audio = spoken.get(`${s.sceneId}-${i + 1}`);
    transcript.push({ role: "user", content: t });
    if (audio && hears) {
      const parts: Part[] = [{ type: "input_audio", input_audio: { data: audio.wav.toString("base64"), format: "wav" } }];
      if (wrapUp) parts.push({ type: "text", text: wrapUp });
      messages.push({ role: "user", content: parts });
      await say();
    } else if (audio) {
      // As in the app: his turn is transcribed, then the model replies to the transcript.
      const t0 = performance.now();
      const heard = await transcribe(audio.wav, stt ?? "azure").catch((e) => (console.error(`    ✗ ${String(e).slice(0, 200)}`), ""));
      transcript[transcript.length - 1].heard = heard;
      messages.push({ role: "user", content: [heard || "…", wrapUp].filter(Boolean).join("\n\n") });
      await say(Math.round(performance.now() - t0));
    } else {
      messages.push({ role: "user", content: [t, wrapUp].filter(Boolean).join("\n\n") });
      await say();
    }
  }
  return { scene, calls, transcript };
}

// --- Checks ------------------------------------------------------------------------------------------

async function judge<T>(messages: Msg[], schema: object): Promise<T[]> {
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: APP_MODELS.qa.slug,
      reasoning: APP_MODELS.qa.reasoning,
      messages,
      response_format: { type: "json_schema", json_schema: schema },
      provider: { require_parameters: true },
    }),
  });
  const d = await res.json();
  return d.choices ? JSON.parse(d.choices[0].message.content).results : [];
}

const qa = (lines: QaLine[]) => judge<QaResult>(qaMessages(lines), QA_SCHEMA);

// --audio: did the persona understand him? Judged against what he really said, not what was recognized.
type FitResult = { index: number; ok: boolean; issue: string | null };
const FIT_SCHEMA = {
  name: "fit_results",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["results"],
    properties: {
      results: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["index", "ok", "issue"],
          properties: { index: { type: "integer" }, ok: { type: "boolean" }, issue: { type: ["string", "null"] } },
        },
      },
    },
  },
} as const;
const FIT_SYSTEM = `Each item is one exchange from a spoken Spanish role-play: the character's previous line, what a beginner really said, then the character's reply. Flag a reply (ok=false) only if it shows the character misheard or misunderstood him: it answers something he didn't say, gets a detail he gave wrong (name, country, order), ignores his question, or asks him to repeat. Don't judge the Spanish itself or whether the reply could be better. For a flagged reply give "issue" in one short English sentence; otherwise null.`;

const fit = (exchanges: { before: string; said: string; reply: string }[]) =>
  judge<FitResult>(
    [
      { role: "system", content: FIT_SYSTEM },
      { role: "user", content: exchanges.map((x, i) => `${i}. Before: "${x.before}" → He said: "${x.said}" → Reply: "${x.reply}"`).join("\n") },
    ],
    FIT_SCHEMA,
  );

// --- Run ---------------------------------------------------------------------------------------------

const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN;
};
const sec = (ms: number) => (Number.isNaN(ms) ? "  –  " : (ms / 1000).toFixed(1).padStart(5));

// With --audio, a text-only model runs once per speech-to-text model.
type Run = { c: Candidate; stt: string | null };
const RUNS = CANDIDATES.flatMap((c): Run[] => (AUDIO && !c.audio ? STTS.map((stt) => ({ c, stt })) : [{ c, stt: null }]));
const results = await Promise.all(
  RUNS.map(async ({ c, stt }) => {
    const label = stt ? `${c.label} + ${stt.split("/").pop()}` : c.label;
    const convs = [];
    for (let r = 0; r < REPEATS; r++) for (const s of SCRIPTS) convs.push(await conversation(c, stt, s));
    const personaLines = convs.flatMap((cv) =>
      cv.transcript
        .filter((m) => m.role === "assistant" && m.content !== "…")
        .map((m) => ({ text: m.content, context: `${cv.scene.persona.name} (${cv.scene.persona.role}) to him, addressing him with ${cv.scene.persona.register}` })),
    );
    const exchanges = convs.flatMap((cv) =>
      cv.transcript.flatMap((m, i) => {
        const reply = cv.transcript[i + 1]?.content;
        return m.role === "user" && reply && reply !== "…" ? [{ before: cv.transcript[i - 1].content, said: m.content, reply }] : [];
      }),
    );
    const [flags, misheard] = await Promise.all([
      qa(personaLines).then((rs) => rs.filter((r) => !r.ok)),
      AUDIO ? fit(exchanges).then((rs) => rs.filter((r) => !r.ok)) : [],
    ]);
    // Name leak: the persona says the learner's name in its opening line although it doesn't know him yet.
    const leaks = convs.filter((cv) => !cv.scene.knowsHim.name && new RegExp(`(^|[^\\p{L}])${LEARNER_NAME.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}])`, "iu").test(cv.calls[0]?.text ?? "")).length;
    const long = personaLines.filter((l) => l.text.split(/(?<=[.!?])\s+/).length > 3).length;
    return { c, stt, label, convs, personaLines, exchanges, flags, misheard, leaks, long };
  }),
);

const own = [...spoken.values()].filter((x) => x.own).length;
const spokenNote = AUDIO ? `; his turns spoken: ${own} own recordings, ${spoken.size - own} by ${VOICE}` : "";
console.log(`\n${REPEATS}× 2 scenes × 4 persona turns per model (streamed; timeout ${TIMEOUT_MS / 1000} s${spokenNote})\n`);
console.log(
  "model".padEnd(AUDIO ? 50 : 26) + " ok     first words p50/p90   full reply p50/p90   >5s  QA flags  name leaks  long" + (AUDIO ? "  misheard  speech recognition" : ""),
);
for (const r of results) {
  const calls = r.convs.flatMap((cv) => cv.calls);
  const ok = calls.filter((x) => x.ok);
  const ttft = ok.map((x) => x.ttftMs!).filter((x) => x !== null);
  const total = ok.map((x) => x.totalMs);
  const stt = calls.flatMap((x) => (x.sttMs ? [x.sttMs] : []));
  console.log(
    [
      r.label.padEnd(AUDIO ? 50 : 26),
      `${ok.length}/${calls.length}`.padEnd(6),
      `${sec(pct(ttft, 0.5))} / ${sec(pct(ttft, 0.9))}`.padEnd(21),
      `${sec(pct(total, 0.5))} / ${sec(pct(total, 0.9))}`.padEnd(20),
      String(calls.filter((x) => !x.ok || x.totalMs > 5000).length).padStart(3),
      `${r.flags.length}/${r.personaLines.length}`.padStart(9),
      `${r.leaks}/${REPEATS}`.padStart(11),
      String(r.long).padStart(5),
      ...(AUDIO
        ? [`${r.misheard.length}/${r.exchanges.length}`.padStart(9), " " + (r.stt ? `p50 ${sec(pct(stt, 0.5)).trim()} s` : "hears the audio")]
        : []),
    ].join(" "),
  );
  for (const x of calls.filter((x) => !x.ok)) console.log(`    ✗ ${x.error}`);
  for (const m of r.misheard) console.log(`    ? "${r.exchanges[m.index]?.said}" → "${r.exchanges[m.index]?.reply}": ${m.issue}`);
}

mkdirSync(new URL("../data/", import.meta.url), { recursive: true });
const out = new URL(`../data/bench-roleplay-${new Date().toISOString().replace(/[:.]/g, "-")}.json`, import.meta.url);
writeFileSync(
  out,
  JSON.stringify(
    results.map((r) => ({
      model: r.label,
      audio: AUDIO ? (r.stt ? `${r.stt} transcript` : "heard directly") : null,
      conversations: r.convs.map((cv) => ({ scene: cv.scene.id, calls: cv.calls, transcript: cv.transcript })),
      qaFlags: r.flags.map((f) => ({ ...f, text: r.personaLines[f.index]?.text })),
      misheard: r.misheard.map((m) => ({ ...m, ...r.exchanges[m.index] })),
    })),
    null,
    2,
  ),
);
console.log(`\nTranscripts: ${out.pathname}`);
