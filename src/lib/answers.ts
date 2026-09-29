// Checks a typed or spoken answer against an item. Lenient on purpose: accents only earn a note
// (plan §4: flag diacritics, but be lenient early on), and any listed alternative counts.
export type Verdict = "correct" | "accent" | "wrong";

const unaccent = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
const clean = (s: string) =>
  s
    .toLowerCase()
    .replace(/[¿?¡!.,;:…"“”'’]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// "ser (soy, eres)" → ["ser", "soy", "eres", "ser soy eres"]; "me gusta / ¿te gusta?" → ["me gusta", "te gusta", ...]
function spanishForms(es: string): string[] {
  const parts = es.replace(/\+\s*verb/gi, "").split(/[/(),]/).map(clean).filter(Boolean);
  return [...parts, clean(es.replace(/[/(),]/g, " "))];
}

const EN_FILLER = /^(to|a|an|the|i'm|it's)\s+/;
// "to be, identity" / "good; "well…"; hello on the phone" → each meaning on its own, without filler words.
function englishForms(en: string): string[] {
  return en
    .replace(/\([^)]*\)/g, " ")
    .split(/[/;,]| or /)
    .map((p) => clean(p).replace(EN_FILLER, ""))
    .filter((p) => p.length > 0);
}

// Subject pronouns are optional in Spanish: "yo estoy, tú estás" counts as "estoy / estás".
const PRONOUNS = new Set(["yo", "tu", "tú", "el", "él", "ella", "usted", "nosotros", "nosotras", "ustedes", "ellos", "ellas"]);
function withoutPronouns(s: string): string {
  const words = clean(s).split(" ");
  const kept = words.filter((w) => !PRONOUNS.has(w));
  return (kept.length ? kept : words).join(" "); // "ella" alone stays "ella"
}

function checkSpanish(given: string, expected: string): Verdict {
  const forms = spanishForms(expected).map(withoutPronouns);
  const whole = withoutPronouns(given);
  // The answer may name one or several of the listed forms: "estoy, estás".
  const parts = given.split(/[,/;]| y | o /).map(withoutPronouns).filter(Boolean);
  if (forms.includes(whole) || parts.every((p) => forms.includes(p))) return "correct";
  const plain = forms.map(unaccent);
  if (plain.includes(unaccent(whole)) || parts.every((p) => plain.includes(unaccent(p)))) return "accent";
  return "wrong";
}

export function checkAnswer(given: string, expected: string, lang: "es" | "en"): Verdict {
  const g = clean(given);
  if (!g) return "wrong";
  if (lang === "es") return checkSpanish(given, expected);
  const gi = g.replace(EN_FILLER, "");
  const forms = englishForms(expected);
  // Accept an exact meaning, or an answer that contains a whole meaning ("my name is Daniel" for "my name is").
  return forms.some((f) => gi === f || (f.length >= 3 && ` ${gi} `.includes(` ${f} `))) ? "correct" : "wrong";
}

function editDistance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

// For a spoken answer that didn't match: the listed Spanish form he most likely tried to say.
export function closestSpanishForm(given: string, expected: string): string {
  const g = unaccent(withoutPronouns(given));
  const forms = spanishForms(expected).filter((f) => f.length > 0);
  return forms.reduce((best, f) => (editDistance(g, unaccent(f)) < editDistance(g, unaccent(best)) ? f : best), forms[0]);
}
