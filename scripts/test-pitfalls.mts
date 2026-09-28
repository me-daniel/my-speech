// Regression test for the QA check: every known pitfall must be flagged, and its corrected version must pass.
// Hand-written cases (src/data/pitfalls.json) + cases the session reviews collected (pitfalls table).
// Run: npm run test:pitfalls
import { existsSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { MODELS } from "../src/config/app.ts";
import { QA_SCHEMA, qaMessages, type QaLine, type QaResult } from "../src/lib/qa.ts";

interface Pitfall { context: string; bad: string; better: string; why: string }

const KEY = process.env.OPENROUTER_API_KEY;
if (!KEY) {
  console.error("OPENROUTER_API_KEY missing – add it to .env.local");
  process.exit(1);
}
const seeded: Pitfall[] = JSON.parse(readFileSync(new URL("../src/data/pitfalls.json", import.meta.url), "utf8"));
const dbPath = new URL("../data/my-speech.db", import.meta.url);
function learnedPitfalls(): Pitfall[] {
  if (!existsSync(dbPath)) return [];
  const db = new DatabaseSync(dbPath.pathname, { readOnly: true });
  const hasTable = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'pitfalls'").get();
  return hasTable ? (db.prepare("SELECT context, bad, better, why FROM pitfalls").all() as unknown as Pitfall[]) : [];
}
const learned = learnedPitfalls();
const cases = [...seeded, ...learned];

async function qa(lines: QaLine[]): Promise<QaResult[]> {
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODELS.qa.slug,
      reasoning: MODELS.qa.reasoning,
      messages: qaMessages(lines),
      response_format: { type: "json_schema", json_schema: QA_SCHEMA },
      provider: { require_parameters: true },
    }),
  });
  const d = await res.json();
  if (!res.ok || d.error) throw new Error(d.error?.message ?? res.status);
  return JSON.parse(d.choices[0].message.content).results;
}

// Bad and corrected lines are checked in separate batches, like real sessions where they don't sit side by side.
const [bad, good] = await Promise.all([
  qa(cases.map((c) => ({ text: c.bad, context: c.context }))),
  qa(cases.map((c) => ({ text: c.better, context: c.context }))),
]);
const byIndex = (rs: QaResult[]) => new Map(rs.map((r) => [r.index, r]));
const badR = byIndex(bad);
const goodR = byIndex(good);

let failed = 0;
cases.forEach((c, i) => {
  const flagged = badR.get(i)?.ok === false;
  const passed = goodR.get(i)?.ok === true;
  if (!flagged || !passed) failed++;
  console.log(
    `${flagged && passed ? "✓" : "✗"} ${c.bad.padEnd(38)} ${flagged ? "flagged" : "MISSED "}  |  ${c.better.padEnd(36)} ${passed ? "ok" : "FLAGGED: " + (goodR.get(i)?.issue ?? "?")}`,
  );
});
console.log(`\n${cases.length - failed}/${cases.length} pitfalls handled (${seeded.length} hand-written, ${learned.length} from sessions)`);
process.exit(failed ? 1 : 0);
