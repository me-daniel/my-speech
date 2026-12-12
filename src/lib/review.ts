import "server-only";
// Quality loop for generated Spanish:
// 1. QA: a fast model checks sentences before (planner) or after (role-play) he sees them; problems are logged.
// 2. Review: after a role-play, or a lesson with any signal (QA flag, his 🚩, feedback), Opus looks at the
//    session and makes at most 2 small changes to the prompt notes. Core rules (style.ts) are off-limits.
import { MODELS } from "@/config/app";
import { getDb } from "@/lib/db";
import { chat } from "@/lib/openrouter";
import { sayTextUsesItem, type NextLesson, type PlannerInput } from "@/lib/planner/nextLesson";
import { QA_SCHEMA, qaMessages, type QaLine, type QaResult } from "@/lib/qa";
import { LEARNER_NAME } from "@/config/learner";

type Row = Record<string, unknown>;
type Target = "planner" | "roleplay";

const MAX_NOTES = 8;
const MAX_CHANGES = 2;

function logRun(kind: string, sessionId: number | null, model: string, ms: number, cost: number | null, ok: boolean, note: string | null) {
  getDb()
    .prepare("INSERT INTO planner_runs (kind, session_id, model, created_at, ms, cost, ok, problems) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(kind, sessionId, model, new Date().toISOString(), ms, cost, ok ? 1 : 0, note);
}

// --- QA -------------------------------------------------------------------------------------------

export async function runQa(
  lines: QaLine[],
  meta: { source: Target; sessionId?: number | null; roleplayId?: number | null },
): Promise<QaResult[]> {
  if (!lines.length || !process.env.OPENROUTER_API_KEY) return [];
  try {
    const res = await chat(MODELS.qa, qaMessages(lines), { jsonSchema: QA_SCHEMA, timeoutMs: 20_000 });
    const results = (JSON.parse(res.content) as { results: QaResult[] }).results.filter(
      (r) => Number.isInteger(r.index) && r.index >= 0 && r.index < lines.length,
    );
    const flagged = results.filter((r) => !r.ok);
    const insert = getDb().prepare(
      "INSERT INTO qa_flags (created_at, source, session_id, roleplay_id, text, issue, fix) VALUES (?, ?, ?, ?, ?, ?, ?)",
    );
    for (const r of flagged) {
      insert.run(new Date().toISOString(), meta.source, meta.sessionId ?? null, meta.roleplayId ?? null, lines[r.index].text, r.issue ?? "", r.fix);
    }
    logRun("qa", meta.sessionId ?? null, MODELS.qa.slug, res.ms, res.cost, true, `${lines.length} lines, ${flagged.length} flagged`);
    return results;
  } catch (e) {
    console.error("[qa]", e);
    logRun("qa", meta.sessionId ?? null, MODELS.qa.slug, 0, null, false, String(e));
    return [];
  }
}

// Colombian items are part of the course on purpose (his girlfriend is Colombian), so the QA must know.
function itemLabel(item: { es: string; en: string | null; region?: string; mx_equivalent?: string | null } | undefined): string {
  if (!item) return "an item";
  if (item.region === "CO") {
    return `the Colombian item "${item.es}" (${item.en}; Mexican equivalent: ${item.mx_equivalent ?? "–"}) — Colombian words are expected here`;
  }
  return `"${item.es}" (${item.en})`;
}

// Planner output: practice sentences and English hints. A flagged sentence is replaced by its fix if that
// still practises the item, else dropped; a flagged hint is replaced by its corrected version or dropped.
export async function reviewPlanSentences(plan: NextLesson, input: PlannerInput, forSession: number): Promise<NextLesson> {
  const byId = new Map([...input.unseenUnitItems, ...input.dueItems].map((i) => [i.id, i]));
  const targets: { i: number; field: "say_text" | "hint_en" }[] = [];
  const lines: QaLine[] = [];
  plan.exercises.forEach((e, i) => {
    const item = byId.get(e.item_id);
    if (e.say_text) {
      targets.push({ i, field: "say_text" });
      lines.push({ text: e.say_text, context: `practice sentence for ${itemLabel(item)}, said by ${LEARNER_NAME}` });
    }
    if (e.hint_en) {
      targets.push({ i, field: "hint_en" });
      lines.push({ text: e.hint_en, context: `hint for ${itemLabel(item)}, in English, shown to a German learner` });
    }
  });
  const results = await runQa(lines, { source: "planner", sessionId: forSession });
  const exercises = plan.exercises.map((e) => ({ ...e }));
  for (const r of results) {
    if (r.ok) continue;
    const { i, field } = targets[r.index];
    const e = exercises[i];
    const item = byId.get(e.item_id);
    if (field === "say_text") {
      e.say_text = r.fix && item && sayTextUsesItem(r.fix, item.es) ? r.fix : null;
      if (!e.say_text) {
        e.say_text_en = null;
        if (e.type === "build_sentence") e.type = "speak_en_es"; // nothing left to build
      }
    } else e.hint_en = r.fix?.trim() || null;
  }
  return { ...plan, exercises };
}

// --- Prompt notes -----------------------------------------------------------------------------------

export interface PromptNote {
  id: number;
  target: Target | "all";
  text: string;
  reason: string;
  evidence: string | null;
  created_at: string;
  removed_at: string | null;
  removed_by: string | null;
}

export function listNotes(): PromptNote[] {
  return getDb().prepare("SELECT * FROM prompt_notes ORDER BY id DESC").all() as unknown as PromptNote[];
}

export function activeNotes(target: Target): string[] {
  const rows = getDb()
    .prepare("SELECT text FROM prompt_notes WHERE removed_at IS NULL AND target IN (?, 'all') ORDER BY id")
    .all(target) as Row[];
  return rows.map((r) => r.text as string);
}

export function setNoteRemoved(id: number, removed: boolean) {
  getDb()
    .prepare("UPDATE prompt_notes SET removed_at = ?, removed_by = ? WHERE id = ?")
    .run(removed ? new Date().toISOString() : null, removed ? "learner" : null, id);
}

// --- Opus review --------------------------------------------------------------------------------------

const REVIEW_SCHEMA = {
  name: "prompt_review",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["summary", "changes", "pitfalls"],
    properties: {
      summary: { type: "string", description: "One sentence: what you noticed in this session." },
      changes: {
        type: "array",
        description: `At most ${MAX_CHANGES}. Empty if nothing needs changing — that is the normal case.`,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["op", "note_id", "target", "text", "reason", "evidence"],
          properties: {
            op: { type: "string", enum: ["add", "edit", "remove"] },
            note_id: { type: ["integer", "null"] },
            target: { type: "string", enum: ["planner", "roleplay", "all"] },
            text: { type: ["string", "null"], description: "The note: one instruction, max 200 characters." },
            reason: { type: "string" },
            evidence: { type: "string", description: "Quote from the session that shows the problem." },
          },
        },
      },
      pitfalls: {
        type: "array",
        description: "At most 2 concrete mistakes from this session, as regression test cases.",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["context", "bad", "better", "why"],
          properties: {
            context: { type: "string" },
            bad: { type: "string" },
            better: { type: "string" },
            why: { type: "string" },
          },
        },
      },
    },
  },
} as const;

const REVIEW_SYSTEM = `You maintain a short list of prompt notes for a Spanish practice app used by one learner, ${LEARNER_NAME} (German beginner, learning Mexican Spanish of young people in Guadalajara).
Models in the app write practice sentences (planner) and play conversation partners (roleplay).
Items tagged Colombian (region CO, e.g. chévere, paila, ¿qué más?, parce) are part of the course on purpose — his girlfriend is Colombian. Sentences for those items must use them; never add notes against them, even if a QA flag complained. Fixed core rules already cover register (tú/usted/ustedes, never vosotros), Mexican vs Spain/Colombian vocabulary and beginner level; you cannot change those.
Look at the session evidence and decide whether a SMALL adjustment to the notes would prevent a real, recurring problem.
- Make at most ${MAX_CHANGES} changes; usually zero. Never change notes for one-off slips that the QA check already caught and fixed.
- A note is one concrete instruction (max 200 characters) for the model that caused the problem, with the evidence quoted.
- Prefer editing or removing an existing note over adding a new one. There may be at most ${MAX_NOTES} notes.
- Remove a note if the evidence shows it causes problems.
- Also list up to 2 concrete mistakes from this session as pitfall test cases (bad line, better line, why), only if there were real mistakes. A pitfall must be wrong on its own, without the surrounding conversation, because it tests a check that sees single lines; the context must say who says it and, for Colombian items, that they are Colombian.`;

export function lessonHasSignals(sessionId: number): boolean {
  const db = getDb();
  const q = (sql: string) => Number((db.prepare(sql).get(sessionId) as { n: number }).n);
  return (
    q("SELECT COUNT(*) AS n FROM qa_flags WHERE session_id = ?") > 0 ||
    q("SELECT COUNT(*) AS n FROM user_flags WHERE session_id = ?") > 0 ||
    q("SELECT COUNT(*) AS n FROM sessions WHERE id = ? AND feedback IS NOT NULL") > 0
  );
}

function evidence(sessionId: number, roleplayId: number | null): string {
  const db = getDb();
  const parts: string[] = [];
  const session = db.prepare("SELECT lesson, feedback FROM sessions WHERE id = ?").get(sessionId) as Row | undefined;
  if (session) {
    const lesson = JSON.parse(session.lesson as string);
    const sentences = (lesson.exercises ?? [])
      .filter((e: { sayText?: string }) => e.sayText)
      .map((e: { item_id: string; sayText: string }) => `${e.item_id}: ${e.sayText}`);
    parts.push(`Lesson ${sessionId} (${lesson.plannedBy}), focus: ${lesson.focus ?? "–"}`);
    if (sentences.length) parts.push(`Practice sentences shown:\n${sentences.join("\n")}`);
    if (session.feedback) parts.push(`${LEARNER_NAME}'s feedback: ${session.feedback}`);
  }
  if (roleplayId) {
    const rp = db.prepare("SELECT scene_id, feedback FROM roleplays WHERE id = ?").get(roleplayId) as Row | undefined;
    if (rp) {
      const turns = db.prepare("SELECT who, text FROM roleplay_turns WHERE roleplay_id = ? ORDER BY id").all(roleplayId) as { who: string; text: string }[];
      parts.push(`Role-play "${rp.scene_id}" transcript:\n${turns.map((t) => `${t.who}: ${t.text}`).join("\n")}`);
      if (rp.feedback) parts.push(`Feedback given to ${LEARNER_NAME}: ${rp.feedback}`);
    }
  }
  const qa = db
    .prepare("SELECT source, text, issue, fix FROM qa_flags WHERE session_id = ? OR (roleplay_id IS NOT NULL AND roleplay_id = ?)")
    .all(sessionId, roleplayId ?? -1) as Row[];
  if (qa.length) parts.push(`QA flags:\n${qa.map((r) => `[${r.source}] "${r.text}" → ${r.issue} (fix: ${r.fix ?? "–"})`).join("\n")}`);
  const flags = db
    .prepare("SELECT source, text, context FROM user_flags WHERE session_id = ? OR (roleplay_id IS NOT NULL AND roleplay_id = ?)")
    .all(sessionId, roleplayId ?? -1) as Row[];
  if (flags.length) parts.push(`${LEARNER_NAME} flagged as odd:\n${flags.map((r) => `[${r.source}] "${r.text}"${r.context ? ` (${r.context})` : ""}`).join("\n")}`);
  return parts.join("\n\n");
}

// Review once per lesson, 30 s after the last trigger (lesson end, feedback, role-play end).
const g = globalThis as unknown as { __reviewTimers?: Map<number, ReturnType<typeof setTimeout>> };
const timers = (g.__reviewTimers ??= new Map());
const REVIEW_DELAY_MS = 30_000;

export function scheduleReview(sessionId: number) {
  clearTimeout(timers.get(sessionId));
  timers.set(
    sessionId,
    setTimeout(() => {
      timers.delete(sessionId);
      const rp = getDb().prepare("SELECT id FROM roleplays WHERE session_id = ? AND finished_at IS NOT NULL ORDER BY id DESC LIMIT 1").get(sessionId) as Row | undefined;
      if (rp || lessonHasSignals(sessionId)) void reviewSession(sessionId, rp ? Number(rp.id) : null).catch((e) => console.error("[review]", e));
    }, REVIEW_DELAY_MS),
  );
}

export async function reviewSession(sessionId: number, roleplayId: number | null = null) {
  if (!process.env.OPENROUTER_API_KEY) return;
  const db = getDb();
  const notes = listNotes().filter((n) => !n.removed_at);
  const user = [
    `Current notes (${notes.length}/${MAX_NOTES}):`,
    notes.length ? notes.map((n) => `#${n.id} [${n.target}] ${n.text}`).join("\n") : "(none)",
    "",
    evidence(sessionId, roleplayId),
  ].join("\n");
  let res;
  try {
    res = await chat(MODELS.reviewer, [
      { role: "system", content: REVIEW_SYSTEM },
      { role: "user", content: user },
    ], { jsonSchema: REVIEW_SCHEMA, timeoutMs: 120_000 });
  } catch (e) {
    logRun("review", sessionId, MODELS.reviewer.slug, 0, null, false, String(e));
    return;
  }
  const out = JSON.parse(res.content) as {
    summary: string;
    changes: { op: string; note_id: number | null; target: string; text: string | null; reason: string; evidence: string }[];
    pitfalls: { context: string; bad: string; better: string; why: string }[];
  };

  // Guardrails: few, short, well-formed changes only.
  const applied: string[] = [];
  const now = new Date().toISOString();
  const activeIds = new Set(notes.map((n) => n.id));
  let activeCount = notes.length;
  for (const c of out.changes.slice(0, MAX_CHANGES)) {
    const text = c.text?.trim() ?? "";
    if (c.op === "add" && text && text.length <= 220 && activeCount < MAX_NOTES) {
      db.prepare("INSERT INTO prompt_notes (target, text, reason, evidence, created_at) VALUES (?, ?, ?, ?, ?)")
        .run(c.target, text, c.reason, c.evidence, now);
      activeCount++;
      applied.push(`add: ${text}`);
    } else if (c.op === "edit" && c.note_id && activeIds.has(c.note_id) && text && text.length <= 220) {
      // Edits keep history: the old note is retired, the new wording added.
      db.prepare("UPDATE prompt_notes SET removed_at = ?, removed_by = 'review' WHERE id = ?").run(now, c.note_id);
      db.prepare("INSERT INTO prompt_notes (target, text, reason, evidence, created_at) VALUES (?, ?, ?, ?, ?)")
        .run(c.target, text, `${c.reason} (replaces #${c.note_id})`, c.evidence, now);
      applied.push(`edit #${c.note_id}: ${text}`);
    } else if (c.op === "remove" && c.note_id && activeIds.has(c.note_id)) {
      db.prepare("UPDATE prompt_notes SET removed_at = ?, removed_by = 'review' WHERE id = ?").run(now, c.note_id);
      activeCount--;
      applied.push(`remove #${c.note_id}`);
    }
  }
  for (const p of out.pitfalls.slice(0, 2)) {
    db.prepare("INSERT INTO pitfalls (created_at, context, bad, better, why) VALUES (?, ?, ?, ?, ?)").run(now, p.context, p.bad, p.better, p.why);
  }
  logRun("review", sessionId, MODELS.reviewer.slug, res.ms, res.cost, true,
    `${out.summary} | ${applied.length ? applied.join(" | ") : "no changes"} | ${out.pitfalls.length} pitfalls`);
}
