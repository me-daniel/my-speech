// Sentence-by-sentence gloss of Spanish for a beginner. Pure, so benchmarks use the real prompt and schema.

export interface GlossSentence {
  words: { es: string; en: string }[]; // in order, punctuation kept on the Spanish
  translation: string; // readable English that stays close to the Spanish wording
}

export interface Gloss {
  sentences: GlossSentence[];
}

export const GLOSS_SCHEMA = {
  name: "gloss",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["sentences"],
    properties: {
      sentences: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["words", "translation"],
          properties: {
            words: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["es", "en"],
                properties: { es: { type: "string" }, en: { type: "string" } },
              },
            },
            translation: { type: "string" },
          },
        },
      },
    },
  },
} as const;

export const GLOSS_SYSTEM = `Explain Mexican Spanish to a beginner, sentence by sentence.
For each sentence, in order:
- "words": the sentence split into its words in order, keeping fixed chunks together (e.g. "me llamo", "por favor", "claro que", "¿qué onda?"). Copy the Spanish exactly as written INCLUDING its punctuation (¿ ¡ , . ? !), so joining the "es" parts with spaces gives back the original sentence. Each gets its meaning here in 1–3 English words; for Mexican slang add "(Mexican slang)", e.g. "how cool! (Mexican slang)".
- "translation": correct, natural English that stays as close as possible to the Spanish words and order, so each part still maps to the Spanish (e.g. "¿Hay mesa?" → "Is there a table?", not "Do you have a table?"; "¡Claro que te ayudo!" → "Of course I'll help you!").`;

export function glossMessages(text: string) {
  return [
    { role: "system" as const, content: GLOSS_SYSTEM },
    { role: "user" as const, content: text },
  ];
}
