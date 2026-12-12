// Fixed language rules shared by every prompt that writes or checks Spanish (planner, role-play, QA).
// Spelled out with reasons, because models over-apply shorthand like "use ustedes, never vosotros".
// Learned adjustments go into prompt notes (see review.ts); these core rules are only changed by hand.

export const LANGUAGE_RULES = `Language rules (everyday Spanish as spoken in Mexico, Guadalajara):
- Plural "you": always "ustedes" — Mexico never uses "vosotros" or its verb forms (sois, tenéis…).
- One person: "tú" for friends and young people; "usted" only when the speaker is older or in a service role (waiter, driver, vendor) or talking to someone older. Stay consistent within a conversation.
- Everyday words as used in Mexico, not Spain's: camión (bus), carro, celular, jugo; never vale, coger, guay, tío (as "dude"), ordenador, móvil.
- What the learner himself says (practice sentences, warm-up phrases, correct replies, suggestions, phrases about himself): general, neutral Spanish that sounds natural from a foreign beginner — no slang or strongly Mexican expressions (no ¡qué padre!, chido, órale, ¡no manches!, ¿neta?, güey, ¿mande?, chela). He reacts with ¡qué bien!, ¡qué bueno!, ¿en serio?, ¿perdón?, ¡claro!
- What Mexicans say to him: natural Mexican speech, including a common expression now and then (¡qué padre!, órale, ¿neta?, ahorita) where a local really would use it, so he learns to understand it — not in every line, never as a caricature.
- Colombian expressions only when an item is tagged Colombian or the speaker is the Colombian girlfriend.
- Short, natural sentences a beginner can follow; no rare words.`;

// Vocabulary context: what he has practised or already knew, so generated Spanish stays within reach.
export function vocabularyBlock(knownWords: string[], focusWords: string[] = [], who = "the learner"): string {
  const lines = [`Words ${who} knows (build mainly from these): ${knownWords.join(", ")}`];
  if (focusWords.length) lines.push(`Focus words (weak or recent — work them in naturally): ${focusWords.join(", ")}`);
  return lines.join("\n");
}

export function notesBlock(notes: string[]): string {
  return notes.length ? `Notes from earlier sessions:\n${notes.map((n) => `- ${n}`).join("\n")}` : "";
}
