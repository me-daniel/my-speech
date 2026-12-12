// Quick planner (plan §7): after each lesson, pick and tweak the next lesson within the current unit.
// Shared by the app and scripts/bench-planner.ts, so it has no runtime imports.
import { LANGUAGE_RULES, notesBlock, vocabularyBlock } from "../style.ts";
import type { Item } from "../types";
import { LEARNER_NAME } from "../../config/learner.ts";

export const EXERCISE_TYPES = ["flashcard_es_en", "flashcard_en_es", "listen_repeat", "speak_en_es", "build_sentence"] as const;

export interface PlannedExercise {
  type: (typeof EXERCISE_TYPES)[number];
  item_id: string;
  is_new: boolean;
  say_text: string | null; // Spanish to speak/show instead of the bare item, e.g. a short sentence using it
  say_text_en: string | null; // English of say_text
  hint_en: string | null;
}

export interface NextLesson {
  focus: string;
  review_ratio: number;
  exercises: PlannedExercise[];
}

export const NEXT_LESSON_SCHEMA = {
  name: "next_lesson",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["focus", "review_ratio", "exercises"],
    properties: {
      focus: { type: "string", description: "Shown to the learner: max 15 words, addressed to him." },
      review_ratio: { type: "number", description: "Share of review items, 0–1." },
      exercises: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["type", "item_id", "is_new", "say_text", "say_text_en", "hint_en"],
          properties: {
            type: { type: "string", enum: [...EXERCISE_TYPES] },
            item_id: { type: "string" },
            is_new: { type: "boolean" },
            say_text: { type: ["string", "null"] },
            say_text_en: { type: ["string", "null"] },
            hint_en: { type: ["string", "null"] },
          },
        },
      },
    },
  },
} as const;

export interface PlannerInput {
  learnerProfile: unknown;
  unit: { number: number; title: string; goal: string | null };
  unseenUnitItems: Item[];
  dueItems: (Item & { pron_score_avg: number | null; times_wrong: number })[];
  lastSession: unknown;
  feedback: string | null;
  // When planning two ahead: the already-planned lesson that happens first.
  lessonBefore?: { item_ids: string[]; new_item_ids: string[] } | null;
  daysToTrip: number;
  lesson: { items: number; newMax: number; reviewShare: number };
  knownWords?: string[]; // everything he has practised or already knew
  promptNotes?: string[]; // small learned adjustments (review.ts)
}

export const SYSTEM_PROMPT = `You plan the next 5–8 minute Spanish lesson for one learner, ${LEARNER_NAME} (German, beginner, explanations in English).
He is learning everyday Spanish for Mexico (Guadalajara): he speaks general, neutral Spanish himself and learns to understand Mexican slang. Colombian items (region "CO") are a small side track.

{languageRules}

Rules:
- Use only item_ids from the lists you are given. New items may only come from "unseen_unit_items".
- About {items} distinct items; at most {newMax} new. Default review share {reviewShare}; shift it if the last session or his feedback calls for it.
Exercise types:
- "flashcard_es_en": he sees the Spanish and says what it means (recognition). Every new item starts with this.
- "listen_repeat": he hears the Spanish and repeats it. Only right after a new item's flashcard, and for due items with weak pronunciation (pron_score_avg < 80).
- "speak_en_es": he sees the English and says the Spanish from memory. The main review exercise: use it for most due items. With say_text + say_text_en he says a whole sentence.
- "build_sentence": he puts word tiles of say_text in order, seeing say_text_en. Needs say_text (3–8 words, only words he knows) and say_text_en. Good for due chunks and grammar (word order, ser/estar).
- "flashcard_en_es": typed recall; use rarely.
- A new item gets a "flashcard_es_en" followed by a "listen_repeat".
- Items with "understand_only": true (slang, strongly regional expressions) are for understanding only: always "flashcard_es_en" (also when new, with no "listen_repeat"), never in another exercise type or in any say_text. They don't count towards "mostly production".
- Prioritise due items with weak pronunciation or many mistakes.
- Mostly production for reviews: about two thirds "speak_en_es" or "build_sentence".
- Respect his latest feedback when choosing new items and exercises.
- If last_session went badly (under 60% correct or average pronunciation under 50), that outweighs earlier feedback like "too easy": at most 1 new item, mostly review of what he just missed.
- "say_text": a short, natural everyday phrase or sentence as said in Mexico (2–8 words), with no slang, that contains the item and gives it context, e.g. "¿De dónde eres?" for dónde; "say_text_en" is its English, close to the Spanish wording. Use null for both rather than repeating the bare item. Only use words from "Words ${LEARNER_NAME} knows" or from this lesson.
- "hint_en": optional short English hint for ${LEARNER_NAME}, else null. Pronunciation tips only when you're sure, and they may compare to German: h is always silent ("hay" sounds like German "Ei"), b and v sound the same, ll and y sound like German "j", j sounds like German "ch" in "Bach", r is a single tap and rr is rolled.
- "focus": what this lesson works on, addressed to ${LEARNER_NAME} ("Today: …"), max 15 words. Never mention these rules, item lists or what isn't available.
- If "lesson_before_this" is given, that lesson happens first and its new items are already in due_items. Don't repeat its exercises one-to-one: vary exercise types and sentences.
- Never change the unit order or the learner profile.
Return only the JSON object.`;

export function buildMessages(input: PlannerInput) {
  const slim = (i: Item) => ({ id: i.id, es: i.es, en: i.en, region: i.region, is_chunk: i.is_chunk, ...(i.understand_only && { understand_only: true }) });
  const system = SYSTEM_PROMPT.replace("{items}", String(input.lesson.items))
    .replace("{newMax}", String(input.lesson.newMax))
    .replace("{reviewShare}", String(input.lesson.reviewShare))
    .replace("{languageRules}", LANGUAGE_RULES);
  const context = [
    input.knownWords?.length ? vocabularyBlock(input.knownWords) : "",
    notesBlock(input.promptNotes ?? []),
  ].filter(Boolean);
  const user = JSON.stringify(
    {
      days_to_trip: input.daysToTrip,
      learner_profile: input.learnerProfile,
      current_unit: input.unit,
      unseen_unit_items: input.unseenUnitItems.map(slim),
      due_items: input.dueItems.map((i) => ({ ...slim(i), pron_score_avg: i.pron_score_avg, times_wrong: i.times_wrong })),
      last_session: input.lastSession,
      latest_feedback: input.feedback,
      ...(input.lessonBefore && { lesson_before_this: input.lessonBefore }),
    },
    null,
    1,
  );
  return [
    { role: "system" as const, content: [system, ...context].join("\n\n") },
    { role: "user" as const, content: user },
  ];
}

const fold = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[¿?¡!.,…]/g, " ").replace(/\s+/g, " ").trim();

// "ser (soy, eres)" / "me gusta / ¿te gusta?" / "voy a + verb" → the forms that count as using the item.
function itemForms(es: string): string[] {
  return es
    .replace(/\+\s*verb/gi, "")
    .split(/[/(),]/)
    .map(fold)
    .filter(Boolean);
}

export function sayTextUsesItem(sayText: string, es: string): boolean {
  const text = ` ${fold(sayText)} `;
  return itemForms(es).some(
    (f) =>
      text.includes(` ${f} `) ||
      // Regular verb infinitive (hablar, comer, vivir): accept any form built on the stem.
      (/^[a-z]{3,}(ar|er|ir)$/.test(f) && text.includes(` ${f.slice(0, -2)}`)),
  );
}

// Non-fatal issues: sentences that don't practise their item. The app drops those sentences.
export function sayTextWarnings(plan: NextLesson, input: PlannerInput): string[] {
  const esById = new Map([...input.unseenUnitItems, ...input.dueItems].map((i) => [i.id, i.es]));
  return plan.exercises
    .filter((e) => e.say_text && esById.has(e.item_id) && !sayTextUsesItem(e.say_text, esById.get(e.item_id)!))
    .map((e) => `say_text lacks ${e.item_id}: "${e.say_text}"`);
}

// Structural + rule checks. Returns problems; empty means the plan is usable.
export function checkNextLesson(plan: unknown, input: PlannerInput): string[] {
  const problems: string[] = [];
  const p = plan as NextLesson;
  if (!p || typeof p !== "object" || !Array.isArray(p.exercises)) return ["not a next_lesson object"];
  if (typeof p.focus !== "string") problems.push("focus missing");
  else if (p.focus.split(/\s+/).length > 20) problems.push("focus too long");
  if (typeof p.review_ratio !== "number" || p.review_ratio < 0 || p.review_ratio > 1) problems.push("bad review_ratio");

  const unseen = new Set(input.unseenUnitItems.map((i) => i.id));
  const due = new Set(input.dueItems.map((i) => i.id));
  const newIds = new Set<string>();
  const distinct = new Set<string>();
  for (const e of p.exercises) {
    if (!EXERCISE_TYPES.includes(e.type)) problems.push(`bad type ${e.type}`);
    if (!unseen.has(e.item_id) && !due.has(e.item_id)) problems.push(`unknown item ${e.item_id}`);
    if (e.is_new && !unseen.has(e.item_id)) problems.push(`"new" item not from unit: ${e.item_id}`);
    if (e.is_new) newIds.add(e.item_id);
    if (e.type === "build_sentence" && (!e.say_text || !e.say_text_en)) problems.push(`build_sentence without say_text/say_text_en: ${e.item_id}`);
    if (e.say_text && !e.say_text_en) problems.push(`say_text without say_text_en: ${e.item_id}`);
    distinct.add(e.item_id);
    if (e.say_text && /\b(vosotros|vosotras|vuestr[oa]s?|sois|habéis|tenéis|queréis)\b/i.test(e.say_text))
      problems.push(`vosotros form: "${e.say_text}"`);
    if (e.say_text && e.say_text.split(/\s+/).length > 8) problems.push(`say_text too long: "${e.say_text}"`);
  }
  if (newIds.size > input.lesson.newMax) problems.push(`${newIds.size} new items (max ${input.lesson.newMax})`);
  if (distinct.size < 5 || distinct.size > 10) problems.push(`${distinct.size} distinct items`);
  const understandOnly = new Set(input.unseenUnitItems.filter((i) => i.understand_only).map((i) => i.id));
  for (const id of newIds) {
    const types = p.exercises.filter((e) => e.item_id === id).map((e) => e.type);
    if (!types.includes("flashcard_es_en")) problems.push(`new ${id} lacks intro`);
    else if (!types.includes("listen_repeat") && !understandOnly.has(id)) problems.push(`new ${id} lacks intro+repeat`);
  }
  return problems;
}
