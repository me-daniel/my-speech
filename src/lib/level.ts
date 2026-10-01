// Level check for persona lines, done in code because models don't reliably keep to "mostly known words".
// Pure, so it can be tested and benchmarked without the app.

// Grammar words a beginner meets from day one, counted as known even if not in the bank.
const BASICS = "el la los las un una unos unas de del al a en y o que con por para se no sí si mi mis tu tus su sus me te le lo les nos es son está están estoy estás muy más pero también ya hay yo tú él ella".split(" ");
const PLACES = ["guadalajara", "mexico", "alemania", "chapultepec", "jalisco", "colombia", "tlaquepaque"];

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const words = (s: string) => fold(s).replace(/[¿?¡!.,;:…"“”'’()]/g, " ").split(/\s+/).filter(Boolean);

export interface KnownVocabulary {
  exact: Set<string>;
  stems: Set<string>; // first 4 letters of known words, so conjugations (quiero → quieres) count as known
}

export function knownVocabulary(knownWords: string[]): KnownVocabulary {
  const exact = new Set([...BASICS, ...PLACES].map(fold));
  for (const entry of knownWords) for (const w of words(entry.replace(/[/(),+]/g, " "))) exact.add(w);
  const stems = new Set([...exact].filter((w) => w.length >= 4).map((w) => w.slice(0, 4)));
  return { exact, stems };
}

export interface LevelResult {
  unknown: string[];
  longestSentence: number;
  totalWords: number;
  tooHard: boolean;
}

export const LEVEL_LIMITS = { unknownWords: 2, sentenceWords: 12, totalWords: 24 };

export function checkLevel(line: string, vocab: KnownVocabulary, names: string[] = []): LevelResult {
  const nameSet = new Set(names.map(fold));
  // Capitalised words inside a sentence are names (Memo, Daniel, Don Chuy…).
  const inlineNames = [...line.matchAll(/(?<![.!?¿¡]\s*)(?<=\s)([A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)/g)].map((m) => fold(m[1]));
  for (const n of inlineNames) nameSet.add(n);
  const all = words(line);
  const unknown = [
    ...new Set(all.filter((w) => !vocab.exact.has(w) && !nameSet.has(w) && !(w.length >= 4 && vocab.stems.has(w.slice(0, 4))))),
  ];
  const sentences = line.split(/(?<=[.!?])\s+/).map((s) => words(s).length);
  const longestSentence = Math.max(0, ...sentences);
  return {
    unknown,
    longestSentence,
    totalWords: all.length,
    tooHard:
      unknown.length > LEVEL_LIMITS.unknownWords ||
      longestSentence > LEVEL_LIMITS.sentenceWords ||
      all.length > LEVEL_LIMITS.totalWords,
  };
}
