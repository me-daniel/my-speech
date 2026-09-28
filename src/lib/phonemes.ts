// Azure returns unnamed phonemes for es-MX (named ones are English-only), but one score per phoneme in order.
// Spanish spelling is close to phonemic, so we derive the sequence from the word and align by count.

export interface Phone {
  ipa: string;
  letters: string;
}

const VOWELS = "aeiouáéíóúü";
const FRONT = "eiéí";
const strip = (c: string) => c.normalize("NFD").replace(/[̀-́]/g, "");

export function spanishPhones(word: string): Phone[] {
  const w = word.toLowerCase().replace(/[^a-záéíóúüñ]/g, "");
  if (w === "méxico" || w === "mexico") return spanishPhones("méjico").map((p) => (p.letters === "j" ? { ...p, letters: "x" } : p));
  if (w === "y") return [{ ipa: "i", letters: "y" }];
  const out: Phone[] = [];
  for (let i = 0; i < w.length; i++) {
    const c = w[i];
    const next = w[i + 1] ?? "";
    const two = c + next;
    const push = (ipa: string, letters: string, skip = 0) => {
      out.push({ ipa, letters });
      i += skip;
    };
    if (two === "ch") push("tʃ", "ch", 1);
    else if (two === "ll") push("ʝ", "ll", 1);
    else if (two === "rr") push("r", "rr", 1);
    else if (two === "qu" && FRONT.includes(w[i + 2] ?? "")) push("k", "qu", 1);
    else if (two === "gu" && FRONT.includes(w[i + 2] ?? "")) push("g", "gu", 1);
    else if (two === "gü") {
      push("g", "g");
      push("w", "ü", 1);
    } else if (c === "c") push(FRONT.includes(next) ? "s" : "k", "c");
    else if (c === "g") push(FRONT.includes(next) ? "x" : "g", "g");
    else if (c === "j") push("x", "j");
    else if (c === "z") push("s", "z");
    else if (c === "h") continue; // silent
    else if (c === "ñ") push("ɲ", "ñ");
    else if (c === "v") push("b", "v");
    else if (c === "x") {
      push("k", "x");
      out.push({ ipa: "s", letters: "x" });
    } else if (c === "y") push(i === w.length - 1 || !VOWELS.includes(next) ? "i" : "ʝ", "y");
    else if (c === "r") push(i === 0 || "lns".includes(w[i - 1]) ? "r" : "ɾ", "r");
    else if (VOWELS.includes(c)) push(strip(c) === "ü" ? "u" : strip(c), c);
    else push(c, c);
  }
  return out;
}

// Label Azure's phoneme scores with IPA; returns [] when the counts don't line up.
export function labelPhonemes(word: string, scores: number[]): { phoneme: string; letters: string; score: number }[] {
  const phones = spanishPhones(word);
  if (phones.length !== scores.length) return [];
  return phones.map((p, i) => ({ phoneme: p.ipa, letters: p.letters, score: scores[i] }));
}
