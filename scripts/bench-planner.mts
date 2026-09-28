// Benchmarks candidate quick-planner models on the same next_lesson request.
// Run: npm run bench:planner [runsPerModel=3] [model,model,...]
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import {
  NEXT_LESSON_SCHEMA,
  buildMessages,
  checkNextLesson,
  sayTextWarnings,
  type NextLesson,
  type PlannerInput,
} from "../src/lib/planner/nextLesson.ts";
import { PRIVACY } from "../src/config/app.ts";
import type { Item } from "../src/lib/types";

const ALL_CANDIDATES = [
  "openai/gpt-6-astra",
  "anthropic/claude-opus-5.5",
  "meta/muse-spark-1.3",
  "xiaomi/mimo-v2.6-pro",
  "google/gemini-3.8-flash",
];
const RUNS = Number(process.argv[2] ?? 3);
const CANDIDATES = process.argv[3] ? process.argv[3].split(",") : ALL_CANDIDATES;
const KEY = process.env.OPENROUTER_API_KEY;
if (!KEY) {
  console.error("OPENROUTER_API_KEY missing – add it to .env.local");
  process.exit(1);
}

// --- Scenario: day 2, unit 1 done, starting unit 2; "ll" in llamo is weak; he asked for slang. ---
const seed = JSON.parse(readFileSync(new URL("../src/data/seed.json", import.meta.url), "utf8"));
const items: Record<string, Item> = Object.fromEntries(seed.items.map((i: Item) => [i.id, i]));
const unit2 = seed.course_plan.units[1];
const due: [string, number | null, number][] = [
  ["me-llamo", 52, 2],
  ["estoy-estas", 66, 1],
  ["soy-eres-es", 74, 1],
  ["como-te-llamas", 81, 0],
  ["por-que-porque", null, 1],
  ["tengo-tienes", 88, 0],
  ["ustedes", 90, 0],
];
const input: PlannerInput = {
  learnerProfile: {
    level: "A0–A1 (beginner, basics only)",
    weak_sounds: ["ʝ (ll/y as in llamo)", "r (single tap)"],
    weak_grammar: ["ser vs estar"],
    preferences: ["chunks over single words"],
    pace_new_items_per_lesson: 4,
  },
  unit: { number: unit2.number, title: unit2.title, goal: unit2.goal },
  unseenUnitItems: unit2.item_ids.map((id: string) => items[id]),
  dueItems: due.map(([id, pron, wrong]) => ({ ...items[id], pron_score_avg: pron, times_wrong: wrong })),
  lastSession: {
    unit: 1,
    attempts: 14,
    correct: 11,
    avg_pronunciation: 71,
    weak_words: [{ word: "llamo", score: 48 }, { word: "estás", score: 61 }],
    weak_sounds: [{ phoneme: "ʝ", score: 34 }],
  },
  feedback: "more slang please! and the ll in llamo is hard",
  daysToTrip: 30,
  lesson: { items: 8, newMax: 4, reviewShare: 0.6 },
};
const SLANG = new Set(["neta", "que-padre", "no-manches", "orale", "mande"]);

// Scenario-specific quality checks on top of the generic rule checks.
function scenarioChecks(plan: NextLesson) {
  const ex = plan.exercises;
  return {
    weakestSpoken: ex.some((e) => e.item_id === "me-llamo" && e.type === "listen_repeat"),
    slangAdded: ex.some((e) => e.is_new && SLANG.has(e.item_id)),
    estoyReviewed: ex.some((e) => e.item_id === "estoy-estas"),
  };
}

interface RunResult {
  model: string;
  ok: boolean;
  ms: number;
  headersMs?: number;
  cost: number | null;
  promptTokens: number | null;
  completionTokens: number | null;
  reasoningTokens: number | null;
  provider: string | null;
  error?: string;
  problems?: string[];
  scenario?: ReturnType<typeof scenarioChecks>;
  plan?: NextLesson;
}

async function runOnce(model: string): Promise<RunResult> {
  const t0 = performance.now();
  const base = { model, cost: null, promptTokens: null, completionTokens: null, reasoningTokens: null, provider: null };
  try {
    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json", "X-Title": "my-speech bench" },
      body: JSON.stringify({
        model,
        messages: buildMessages(input),
        response_format: { type: "json_schema", json_schema: NEXT_LESSON_SCHEMA },
        reasoning: { effort: "low" },
        // Same routing the app will use: only providers that honour the schema (+ privacy setting, plan §9).
        provider: { require_parameters: true, ...(PRIVACY.denyDataCollection && { data_collection: "deny" }) },
        usage: { include: true },
      }),
    });
    const headersMs = Math.round(performance.now() - t0);
    const data = await res.json();
    // Full time: request sent → complete answer received (OpenRouter sends headers long before the body).
    const ms = Math.round(performance.now() - t0);
    if (!res.ok || data.error) return { ...base, ok: false, ms, error: `${res.status} ${data.error?.message ?? ""}`.trim() };
    const u = data.usage ?? {};
    const common = {
      ...base,
      ms,
      headersMs,
      cost: u.cost ?? null,
      promptTokens: u.prompt_tokens ?? null,
      completionTokens: u.completion_tokens ?? null,
      reasoningTokens: u.completion_tokens_details?.reasoning_tokens ?? null,
      provider: data.provider ?? null,
    };
    let plan: NextLesson;
    try {
      plan = JSON.parse(data.choices[0].message.content);
    } catch {
      return { ...common, ok: false, error: "invalid JSON" };
    }
    const problems = checkNextLesson(plan, input);
    const warnings = problems.length ? [] : sayTextWarnings(plan, input);
    return { ...common, ok: problems.length === 0, problems: [...problems, ...warnings], scenario: scenarioChecks(plan), plan };
  } catch (e) {
    return { ...base, ok: false, ms: Math.round(performance.now() - t0), error: String(e) };
  }
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : NaN;
};

// Models run in parallel; runs for one model run one after another so they don't compete.
const all = await Promise.all(
  CANDIDATES.map(async (m) => {
    const runs: RunResult[] = [];
    for (let i = 0; i < RUNS; i++) runs.push(await runOnce(m));
    return runs;
  }),
);

mkdirSync(new URL("../data/", import.meta.url), { recursive: true });
const out = new URL(`../data/bench-planner-${new Date().toISOString().replace(/[:.]/g, "-")}.json`, import.meta.url);
writeFileSync(out, JSON.stringify({ input, results: all.flat() }, null, 2));

console.log(`\n${RUNS} runs per model, reasoning effort low\n`);
console.log("model                       valid  total s (median)  max s  headers s   $/call   out tok  reas tok  weak→spoken  slang  estoy");
for (const runs of all) {
  const done = runs.filter((r) => r.plan);
  const pct = (f: (r: RunResult) => boolean | undefined) => `${done.filter(f).length}/${runs.length}`;
  const avg = (f: (r: RunResult) => number | null) => {
    const xs = done.map(f).filter((x): x is number => x !== null);
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN;
  };
  console.log(
    [
      runs[0].model.padEnd(27),
      `${runs.filter((r) => r.ok).length}/${runs.length}`.padEnd(6),
      (median(done.map((r) => r.ms)) / 1000).toFixed(1).padStart(16),
      (Math.max(...done.map((r) => r.ms), 0) / 1000).toFixed(1).padStart(5),
      (median(done.map((r) => r.headersMs ?? NaN)) / 1000).toFixed(1).padStart(9),
      avg((r) => r.cost).toFixed(4).padStart(8),
      avg((r) => r.completionTokens).toFixed(0).padStart(8),
      avg((r) => r.reasoningTokens).toFixed(0).padStart(9),
      pct((r) => r.scenario?.weakestSpoken).padStart(11),
      pct((r) => r.scenario?.slangAdded).padStart(6),
      pct((r) => r.scenario?.estoyReviewed).padStart(6),
    ].join("  "),
  );
  for (const r of runs) {
    if (r.error) console.log(`    ✗ ${r.error}`);
    else if (r.problems?.length) console.log(`    ⚠ ${r.problems.join("; ")}`);
  }
}
console.log(`\nFull outputs: ${out.pathname}`);
