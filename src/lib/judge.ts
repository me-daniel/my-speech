// Second opinion on a flashcard answer the rules marked wrong: synonyms, slang, near misses (ser vs estar).
// Plain-text reply format, because the plan's in-lesson model (Inkling Small) has no JSON mode.
// Shared by the app and benchmarks, so no runtime imports.

export type JudgeVerdict = "correct" | "close" | "wrong";

export interface JudgeCase {
  direction: "es_en" | "en_es";
  prompt: string; // what the card showed
  expected: string;
  notes: string | null;
  answer: string;
  spoken?: boolean; // transcribed by speech recognition, so odd spellings may be mishearings
}

export const JUDGE_SYSTEM = `You check one answer in a flashcard app for a beginner learning Mexican Spanish (young people, Guadalajara). He is German; explain in English.
Reply in exactly two lines:
VERDICT: correct | close | wrong
WHY: one short sentence (max 25 words) addressed to him ("you"). For close/wrong, say what to use instead and why.

correct = an acceptable answer: a synonym, common Mexican slang, extra subject pronouns, or a different valid wording. If the expected answer lists several forms ("a / b / c"), any one of them is enough.
The English card may say which meaning it wants, e.g. "(identity…)" = ser, "(state or place…)" = estar; judge by that.
close = the right idea with one specific mistake: ser instead of estar (or the reverse), wrong verb form, wrong gender/article, a missing or extra word, a misspelling.
wrong = a different meaning.`;

export function judgeMessages(c: JudgeCase) {
  const dir = c.direction === "en_es" ? "English → Spanish" : "Spanish → English";
  const user = [
    `Direction: ${dir}`,
    `Card: ${c.prompt}`,
    `Expected: ${c.expected}`,
    c.notes ? `Notes: ${c.notes}` : null,
    `His answer: ${c.answer}`,
    c.spoken
      ? "(He said this aloud; speech recognition transcribed it. If it sounds like the expected answer, e.g. \"Nubia\" for novia, it's a pronunciation or recognition issue: start WHY with 'I likely misheard you,' and say which sound to make clearer; don't talk about spelling or speech recognition.)"
      : null,
  ]
    .filter(Boolean)
    .join("\n");
  return [
    { role: "system" as const, content: JUDGE_SYSTEM },
    { role: "user" as const, content: user },
  ];
}

export function parseJudge(text: string): { verdict: JudgeVerdict; why: string } | null {
  const v = text.match(/VERDICT:\s*\**\s*(correct|close|wrong)/i);
  const w = text.match(/WHY:\s*(.+)/i);
  if (!v) return null;
  return { verdict: v[1].toLowerCase() as JudgeVerdict, why: (w?.[1] ?? "").replace(/\*\*/g, "").trim() };
}
