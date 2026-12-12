// Quality check for Spanish that models generate for the learner (planner sentences, role-play lines).
// A beginner can't spot a wrong or unnatural sentence and would just learn it, so a second model reviews it.
// Shared by the app and scripts/test-pitfalls.mts, so no runtime imports besides style.ts.
import { LANGUAGE_RULES } from "./style.ts";
import { LEARNER_NAME } from "../config/learner.ts";

export interface QaLine {
  text: string;
  context: string; // who says it to whom, e.g. "Memo (young friend) to the learner" or "practice sentence for 'dónde'"
}

export interface QaResult {
  index: number;
  ok: boolean;
  issue: string | null; // short English explanation
  fix: string | null; // corrected Spanish
}

export const QA_SCHEMA = {
  name: "qa_results",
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
          required: ["index", "ok", "issue", "fix"],
          properties: {
            index: { type: "integer" },
            ok: { type: "boolean" },
            issue: { type: ["string", "null"] },
            fix: { type: ["string", "null"] },
          },
        },
      },
    },
  },
} as const;

export const QA_SYSTEM = `You review Spanish lines shown to a beginner (German) who is learning everyday Spanish for Mexico (Guadalajara).
For each line decide if it is fine to learn from. Flag it (ok=false) only for real problems:
- a grammar mistake (ser/estar, gender, agreement, conjugation, word order)
- wrong register for the context (e.g. "ustedes" to one person, tú/usted mixed in one conversation, too formal for young friends)
- vocabulary that isn't Mexican (Spain-only or, outside Colombian contexts, Colombian)
- slang or a strongly Mexican expression in a line ${LEARNER_NAME} says himself (his practice sentences, phrases, replies), unless the context says that item is being practised: his own lines use neutral words (fix e.g. ¡qué padre! → ¡qué bien!, chela → cerveza, ¿mande? → ¿perdón?). Mexican expressions in what others say to him are fine.
- clearly unnatural phrasing that a Mexican wouldn't say, including a sentence whose parts don't make sense together as one thing a person would say
Lines whose context says "hint" are English tips about a Spanish word for a German speaker: flag them only if they are factually wrong (e.g. Spanish h is always silent, so "hay" sounds like German "Ei", not "Hai"; b and v sound the same). For a flagged hint, "fix" is the corrected hint in English.
If the context says an item is Colombian, the Colombian word is expected there: don't flag it for not being Mexican.
Don't flag style preferences or lines that are simply basic. For a flagged line give "issue" (one short English sentence) and "fix" (the corrected Spanish, as close to the original as possible). For fine lines, issue and fix are null.

${LANGUAGE_RULES}`;

export function qaMessages(lines: QaLine[]) {
  const user = lines.map((l, i) => `${i}. [${l.context}] ${l.text}`).join("\n");
  return [
    { role: "system" as const, content: QA_SYSTEM },
    { role: "user" as const, content: `Review these lines:\n${user}` },
  ];
}
