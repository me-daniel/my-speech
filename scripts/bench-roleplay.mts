// Benchmarks role-play persona models with the app's real prompt: speed (first words, full reply),
// reliability (errors, >20 s), and quality (name leaks, QA flags, overlong replies).
// Run: npm run bench:roleplay [repeats=2] [label,label,...]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { MODELS as APP_MODELS } from "../src/config/app.ts";
import { sceneById } from "../src/data/scenes.ts";
import { QA_SCHEMA, qaMessages, type QaResult } from "../src/lib/qa.ts";
import { personaPrompt } from "../src/lib/roleplayPrompt.ts";

const KEY = process.env.OPENROUTER_API_KEY;
if (!KEY) {
  console.error("OPENROUTER_API_KEY missing – add it to .env.local");
  process.exit(1);
}

type Candidate = { label: string; slug: string; reasoning?: object; provider?: object };
const ALL: Candidate[] = [
  { label: "inkling@together", slug: "thinkingmachines/inkling", reasoning: { effort: "low" }, provider: { only: ["together"], allow_fallbacks: false } },
  { label: "sonnet-5.5 low", slug: "anthropic/claude-sonnet-5.5", reasoning: { effort: "low" } },
  { label: "gemini-3.8-flash low", slug: "google/gemini-3.8-flash", reasoning: { effort: "low" } },
  { label: "gemini-3.8-flash minimal", slug: "google/gemini-3.8-flash", reasoning: { effort: "minimal" } },
  { label: "haiku-4.5", slug: "anthropic/claude-haiku-4.5" },
  { label: "gpt-5.6-luna low", slug: "openai/gpt-5.6-luna", reasoning: { effort: "low" } },
  { label: "mimo-v2.6-flash low", slug: "xiaomi/mimo-v2.6-flash", reasoning: { effort: "low" } },
  { label: "deepseek-v4.1-flash", slug: "deepseek/deepseek-v4.1-flash", reasoning: { effort: "low" } },
  // DeepSeek V4.1 Flash pinned to single providers, with reasoning off and on (low).
  ...["makora", "coreweave", "wafer"].flatMap((p) => [
    { label: `ds-flash@${p} off`, slug: "deepseek/deepseek-v4.1-flash", reasoning: { enabled: false }, provider: { only: [p], allow_fallbacks: false } },
    { label: `ds-flash@${p} low`, slug: "deepseek/deepseek-v4.1-flash", reasoning: { effort: "low" }, provider: { only: [p], allow_fallbacks: false } },
  ]),
];
const REPEATS = Number(process.argv[2] ?? 2);
const PICK = process.argv[3]?.split(",");
const CANDIDATES = PICK ? ALL.filter((c) => PICK.includes(c.label)) : ALL;
const TIMEOUT_MS = 20_000;

// Realistic vocabulary for a learner in unit 2: everything from unit 1, the first half of unit 2, known words.
const seed = JSON.parse(readFileSync(new URL("../src/data/seed.json", import.meta.url), "utf8"));
const byId = new Map(seed.items.map((i: { id: string; es: string }) => [i.id, i.es]));
const units = seed.course_plan.units;
const knownWords: string[] = [
  ...seed.items.filter((i: { known: boolean }) => i.known).map((i: { es: string }) => i.es),
  ...units[0].item_ids.map((id: string) => byId.get(id)),
  ...units[1].item_ids.slice(0, 10).map((id: string) => byId.get(id)),
];
const focus = ["me llamo", "estoy / estás", "¿y tú?", "dónde", "¡qué padre!"];

const SCRIPTS: { sceneId: string; turns: string[] }[] = [
  { sceneId: "meet-memo", turns: ["Hola. Me llamo Daniel. ¿Y tú?", "Soy de Alemania. ¿De dónde eres?", "¡Qué padre! Mucho gusto, Memo."] },
  { sceneId: "taqueria", turns: ["Hola. Quiero dos tacos, por favor.", "¿Pica la salsa?", "Una cerveza, por favor. Y la cuenta."] },
];

interface Call { ttftMs: number | null; totalMs: number; ok: boolean; error?: string; text: string }

async function stream(c: Candidate, messages: { role: string; content: string }[]): Promise<Call> {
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

async function conversation(c: Candidate, s: (typeof SCRIPTS)[number]) {
  const scene = sceneById(s.sceneId)!;
  const messages = [
    { role: "system", content: personaPrompt(scene, 4, knownWords, focus, []) },
    { role: "user", content: "(The scene starts. Say your first line.)" },
  ];
  const calls: Call[] = [];
  const say = async () => {
    const call = await stream(c, messages);
    calls.push(call);
    messages.push({ role: "assistant", content: call.ok ? call.text : "…" });
    return call;
  };
  await say();
  for (const [i, t] of s.turns.entries()) {
    messages.push({ role: "user", content: t + (i === s.turns.length - 1 ? "\n\n(This is your last line: wrap up the scene warmly in 1–2 sentences, no question.)" : "") });
    await say();
  }
  return { scene, calls, transcript: messages.slice(1) };
}

async function qa(lines: { text: string; context: string }[]): Promise<QaResult[]> {
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: APP_MODELS.qa.slug,
      reasoning: APP_MODELS.qa.reasoning,
      messages: qaMessages(lines),
      response_format: { type: "json_schema", json_schema: QA_SCHEMA },
      provider: { require_parameters: true },
    }),
  });
  const d = await res.json();
  return d.choices ? JSON.parse(d.choices[0].message.content).results : [];
}

const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN;
};
const sec = (ms: number) => (Number.isNaN(ms) ? "  –  " : (ms / 1000).toFixed(1).padStart(5));

const results = await Promise.all(
  CANDIDATES.map(async (c) => {
    const convs = [];
    for (let r = 0; r < REPEATS; r++) for (const s of SCRIPTS) convs.push(await conversation(c, s));
    const personaLines = convs.flatMap((cv) =>
      cv.transcript
        .filter((m) => m.role === "assistant" && m.content !== "…")
        .map((m) => ({ text: m.content, context: `${cv.scene.persona.name} (${cv.scene.persona.role}) to him, addressing him with ${cv.scene.persona.register}` })),
    );
    const flags = (await qa(personaLines)).filter((r) => !r.ok);
    // Name leak: the persona says "Daniel" in its opening line although it doesn't know him yet.
    const leaks = convs.filter((cv) => !cv.scene.knowsHim.name && /daniel/i.test(cv.calls[0]?.text ?? "")).length;
    const long = personaLines.filter((l) => l.text.split(/(?<=[.!?])\s+/).length > 3).length;
    return { c, convs, personaLines, flags, leaks, long };
  }),
);

console.log(`\n${REPEATS}× 2 scenes × 4 persona turns per model (streamed; timeout ${TIMEOUT_MS / 1000} s)\n`);
console.log("model                      ok     first words p50/p90   full reply p50/p90   >5s  QA flags  name leaks  long");
for (const r of results) {
  const calls = r.convs.flatMap((cv) => cv.calls);
  const ok = calls.filter((x) => x.ok);
  const ttft = ok.map((x) => x.ttftMs!).filter((x) => x !== null);
  const total = ok.map((x) => x.totalMs);
  console.log(
    [
      r.c.label.padEnd(26),
      `${ok.length}/${calls.length}`.padEnd(6),
      `${sec(pct(ttft, 0.5))} / ${sec(pct(ttft, 0.9))}`.padEnd(21),
      `${sec(pct(total, 0.5))} / ${sec(pct(total, 0.9))}`.padEnd(20),
      String(calls.filter((x) => !x.ok || x.totalMs > 5000).length).padStart(3),
      `${r.flags.length}/${r.personaLines.length}`.padStart(9),
      `${r.leaks}/${REPEATS}`.padStart(11),
      String(r.long).padStart(5),
    ].join(" "),
  );
  for (const x of calls.filter((x) => !x.ok)) console.log(`    ✗ ${x.error}`);
}

mkdirSync(new URL("../data/", import.meta.url), { recursive: true });
const out = new URL(`../data/bench-roleplay-${new Date().toISOString().replace(/[:.]/g, "-")}.json`, import.meta.url);
writeFileSync(
  out,
  JSON.stringify(
    results.map((r) => ({
      model: r.c.label,
      conversations: r.convs.map((cv) => ({ scene: cv.scene.id, calls: cv.calls, transcript: cv.transcript })),
      qaFlags: r.flags.map((f) => ({ ...f, text: r.personaLines[f.index]?.text })),
    })),
    null,
    2,
  ),
);
console.log(`\nTranscripts: ${out.pathname}`);
