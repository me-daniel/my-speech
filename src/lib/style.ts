// Fixed language rules shared by every prompt that writes or checks Spanish (planner, role-play, QA).
// Spelled out with reasons, because models over-apply shorthand like "use ustedes, never vosotros".
// Learned adjustments go into prompt notes (see review.ts); these core rules are only changed by hand.

export const LANGUAGE_RULES = `Language rules (Mexican Spanish, young people in Guadalajara):
- Plural "you": always "ustedes" — Mexico never uses "vosotros" or its verb forms (sois, tenéis…).
- One person: "tú" for friends and young people; "usted" only when the speaker is older or in a service role (waiter, driver, vendor) or talking to someone older. Stay consistent within a conversation.
- Mexican vocabulary, not Spain's: camión (bus), carro, chela, ¿mande?, padre/chido; never vale, coger, guay, tío (as "dude"), ordenador, móvil.
- Colombian expressions only when an item is tagged Colombian or the speaker is the Colombian girlfriend.
- What Daniel himself is expected to say (practice sentences, warm-up phrases, correct replies, suggestions): neutral everyday words first (cerveza, not chela; amigo, not güey). Slang is for understanding others, unless the item itself is slang.
- Short, natural sentences a beginner can follow; no rare words.`;

// Vocabulary context: what he has practised or already knew, so generated Spanish stays within reach.
export function vocabularyBlock(knownWords: string[], focusWords: string[] = [], who = "Daniel"): string {
  const lines = [`Words ${who} knows (build mainly from these): ${knownWords.join(", ")}`];
  if (focusWords.length) lines.push(`Focus words (weak or recent — work them in naturally): ${focusWords.join(", ")}`);
  return lines.join("\n");
}

export function notesBlock(notes: string[]): string {
  return notes.length ? `Notes from earlier sessions:\n${notes.map((n) => `- ${n}`).join("\n")}` : "";
}
