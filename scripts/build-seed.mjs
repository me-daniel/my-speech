// Builds src/data/seed.json (vocab bank + initial course plan) from section 8 of the course brief.
// The brief is personal and not in git: put it at spanish-app-plan.md or point COURSE_BRIEF at it.
// Run: LEARNER_NAME=<your name> node scripts/build-seed.mjs  (the name is written to seed.json as {name})
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";

const briefPath = process.env.COURSE_BRIEF ?? new URL("../spanish-app-plan.md", import.meta.url);
if (!existsSync(briefPath)) {
  console.error("No course brief found: set COURSE_BRIEF or add spanish-app-plan.md (git-ignored). src/data/seed.json is committed, so the app runs without it.");
  process.exit(1);
}
const md = readFileSync(briefPath, "utf8");
const lines = md.split("\n");

// Normalised key used to match the same word/chunk across sections.
const key = (s) =>
  s
    .toLowerCase()
    .replace(/[¿?¡!.,…*]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const slug = (s) =>
  key(s)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

// English for entries the plan lists without a translation.
const EN = {
  // 8.1 known words
  de: "of / from", la: "the (fem.)", que: "that / which", el: "the (masc.)", en: "in / on",
  y: "and", a: "to / at", los: "the (masc. plural)", se: "oneself (reflexive)", no: "no / not",
  un: "a / an (masc.)", por: "for / by / through", con: "with", una: "a / an (fem.)",
  para: "for / in order to", es: "he/she/it is (identity: who or what)", lo: "it / the (neuter)", como: "like / as", pero: "but",
  más: "more", hola: "hi", "por favor": "please", quiero: "I want", té: "tea",
  quieres: "you want / do you want?", gracias: "thanks", agua: "water",
  "con hielo / con leche": "with ice / with milk", "buenos días": "good morning",
  "bienvenido / bienvenida": "welcome", "soy de": "I'm from", "buenas tardes": "good afternoon",
  "encantado / encantada": "nice to meet you (lit. delighted)", "de dónde eres": "where are you from?",
  "eres de": "you're from", mamá: "mom", "es de": "he/she is from",
  "compañero de cuarto": "roommate", solamente: "only", hermana: "sister", hijo: "son",
  tengo: "I have", uno: "one", quiere: "he/she wants", "compañero de trabajo": "coworker",
  amiga: "friend (fem.)", tío: "uncle", "en realidad": "actually", "vaso de": "glass of",
  chao: "bye", perfecto: "perfect", "qué tal": "how's it going?", "hasta luego": "see you later",
  "mi mejor amigo": "my best friend", él: "he", jugo: "juice", soy: "I am (identity: who or what)", pan: "bread",
  "con azúcar": "with sugar", sándwich: "sandwich", taco: "taco", helado: "ice cream",
  // bank items without a dash
  tortilla: "tortilla", salsa: "salsa / sauce", cilantro: "cilantro / coriander",
  tequila: "tequila", mezcal: "mezcal", café: "coffee", hotel: "hotel", taxi: "taxi",
  "mamá / papá": "mom / dad",
  // conversation chunks + unit lists
  "me llamo": "my name is", "cómo te llamas": "what's your name?", "y tú": "and you?",
  "me gusta / te gusta": "I like it / do you like it?", claro: "of course / sure",
  "hablo poco español": "I speak a little Spanish", "no entiendo": "I don't understand",
  "más despacio por favor": "slower, please", "cómo se dice": "how do you say…?",
  "vamos a": "let's… / we're going to…", "voy a + verb": "I'm going to + verb",
  "nos vemos": "see you", "hay": "is there…? / are there…?", "cuánto cuesta": "how much is it?",
  "para aquí": "for here (eat in)",
  // ser vs estar: both are "I am / you are" in English, so the cards must say which one they mean.
  "soy / eres / es": "I am / you are / he/she is (identity: who or what, where from)",
  "estoy / estás": "I am / you are (state or place: how, where)", "tengo / tienes": "I have / you have",
  "neta": "seriously? / really?", "hablo": "I speak", "entiendo": "I understand",
  "qué bien": "how nice! / great!", "en serio": "seriously? / really?", "perdón": "sorry? (didn't catch that) / sorry",
  "más despacio": "slower", "pica": "is it spicy?", "para llevar / para aquí": "to go / for here",
  "trabajo / en qué trabajas": "work / what do you do?", estudiar: "to study", "salud": "cheers!",
  nosotros: "we", ella: "she",
};

// Extra notes from the plan's content notes.
const NOTES = {
  sí: "sí (accent) = yes; si (no accent) = if.",
  si: "si (no accent) = if; sí (accent) = yes.",
  chao: "Understood in Mexico, but adiós / nos vemos / bye are more common.",
};

const items = new Map(); // key -> item
function addItem(it) {
  const k = key(it.es);
  if (items.has(k)) {
    const prev = items.get(k);
    // Merge: fill gaps, keep the first topic.
    for (const f of ["en", "example_es", "notes", "mx_equivalent"]) if (!prev[f] && it[f]) prev[f] = it[f];
    if (it.known) prev.known = true;
    return prev;
  }
  let id = slug(it.es) || "item";
  while ([...items.values()].some((x) => x.id === id)) id += "-2";
  const full = {
    id,
    es: it.es,
    en: it.en ?? EN[k] ?? null,
    example_es: it.example_es ?? null,
    topic: it.topic,
    known: !!it.known,
    is_chunk: it.is_chunk ?? /\s/.test(it.es.replace(/\s*\/\s*/g, "/").replace(/\s*\(.*?\)/g, "")),
    region: it.region ?? "neutral",
    mx_equivalent: it.mx_equivalent ?? null,
    notes: it.notes ?? NOTES[k] ?? null,
    // Slang is for understanding: he hears it and says what it means, but isn't drilled to say it.
    understand_only: it.topic === "slang",
  };
  items.set(k, full);
  return full;
}

function parseEntry(raw, topic) {
  let s = raw.replace(/\*\*[^*]+:\*\*\s*/g, "").trim(); // drop inline sub-labels like **Guadalajara specials:**
  if (!s) return null;
  let example = null;
  const notes = [];
  // Fully-italic parenthetical = example sentence; other parentheticals after the dash = notes.
  s = s.replace(/\(\*([^)]*?)\*\)/g, (_, ex) => ((example = ex.trim()), "")).trim();
  const dash = s.indexOf(" – ");
  let es, en;
  if (dash === -1) {
    es = s;
    en = null;
  } else {
    es = s.slice(0, dash).trim();
    en = s.slice(dash + 3).trim();
    en = en.replace(/\s*\(([^)]*)\)/g, (_, n) => (notes.push(n.replace(/\*/g, "")), "")).trim();
    en = en.replace(/\*/g, "");
  }
  return { es, en: en || null, example_es: example, notes: notes.join("; ") || null, topic };
}

// --- 8.3 vocab bank -------------------------------------------------------
const TOPICS = {
  "People and core verbs": "core_verbs",
  "Questions and connectors": "connectors",
  "Time, place, amount": "time_place",
  "Everyday essentials": "essentials",
  "More verbs": "verbs",
  Adjectives: "adjectives",
  "Numbers and time": "numbers",
  Food: "food",
  "Meeting friends": "friends",
  Relationship: "relationship",
  Travel: "travel",
  "Mexican slang (to understand, not to say)": "slang",
  "Conversation chunks (from the reordered plan)": "chunks",
};
const NUMBERS = ["uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez"];
for (const line of lines) {
  const m = line.match(/^\*\*(.+?):\*\*\s*(.*)$/);
  if (!m || !TOPICS[m[1]]) continue;
  const topic = TOPICS[m[1]];
  for (const part of m[2].split(" · ")) {
    if (part.startsWith("uno … diez")) {
      NUMBERS.forEach((n, i) => addItem({ es: n, en: String(i + 1), topic }));
      continue;
    }
    const e = parseEntry(part, topic);
    if (e) addItem(e);
  }
}

// --- 8.1 already known ----------------------------------------------------
for (const line of lines) {
  const m = line.match(/^\*\*(Day 1 frequency words|From Duolingo):\*\*\s*(.*)$/);
  if (!m) continue;
  const parts = m[1].startsWith("Day") ? m[2].split(", ") : m[2].split(" · ");
  for (const p of parts) addItem({ es: p.trim(), topic: "known", known: true });
}

// --- 8.4 Colombian track (hand-transcribed; the prose format doesn't parse cleanly) ----
const CO = [
  { es: "chévere", en: "cool, great", mx: "chido / padre", notes: "Mexicans understand it.", unit: 2 },
  { es: "paila", en: "too bad / tough luck / we're screwed", example: "¡Paila!", unit: 2 },
  { es: "¿qué más?", en: "how's it going?", unit: 2 },
  { es: "parce / parcero", en: "buddy", mx: "güey / cuate", unit: 11 },
  { es: "bacano", en: "cool", unit: 11 },
  { es: "de una", en: "sure, let's do it right away", mx: "sale / órale", unit: 11 },
  { es: "listo", en: "OK, deal", notes: "In Mexico listo usually means 'ready'.", unit: 11 },
  { es: "qué pena", en: "sorry / excuse me", notes: "In Colombia this is politeness, not 'what a shame'.", unit: 7 },
  { es: "tinto", en: "black coffee", notes: "In Mexico, tinto means red wine.", unit: 11 },
  { es: "rumbear", en: "to go out partying", unit: 11 },
  { es: "guayabo", en: "hangover", mx: "cruda / crudo", unit: 11 },
  { es: "mono / mona", en: "blond; also 'cute'", unit: 11 },
  { es: "¡qué chimba!", en: "awesome", notes: "Very informal – understand only, don't use it with her family.", unit: 11, understandOnly: true },
];
const coUnits = {};
for (const c of CO) {
  // Colombian items are separate entries even if the word exists in the MX bank (e.g. listo).
  const k = key(c.es) + " (co)";
  const it = {
    id: slug(c.es) + "-co",
    es: c.es,
    en: c.en,
    example_es: c.example ?? null,
    topic: "colombian",
    known: false,
    is_chunk: /\s/.test(c.es.replace(/\s*\/\s*/g, "/")),
    region: "CO",
    mx_equivalent: c.mx ?? null,
    notes: c.notes ?? null,
    understand_only: !!c.understandOnly,
  };
  items.set(k, it);
  (coUnits[c.unit] ??= []).push(it.id);
}

// --- 8.2 course plan ------------------------------------------------------
const units = [];
let cur = null;
for (const line of lines) {
  const u = line.match(/^- \*\*Unit (\d+):?\s*(.*?)\*\*:?\s*(.*)$/);
  if (u) {
    cur = { number: +u[1], title: u[2] || u[3], goal: null, item_ids: [] };
    if (!u[2]) cur.title = u[3];
    units.push(cur);
    continue;
  }
  if (!cur) continue;
  if (/^\*\*Week 3/.test(line) || /^### 8\.3/.test(line)) cur = null;
  if (!cur) continue;
  const g = line.match(/^\s+- Goal:\s*(.*)$/);
  if (g) {
    cur.goal = g[1].replace(/\*/g, "").trim();
    continue;
  }
  const l = line.match(/^\s+- (.+)$/);
  if (l) {
    for (const p of l[1].split(" · ")) {
      const es = p.trim().replace(/…$/, "…");
      const k = key(es);
      // A unit entry may be a bank entry, a pair of bank entries ("me llamo / ¿cómo te llamas?"), or new.
      const halves = es.split(" / ").map(key);
      const partOf = [...items.values()].find((i) => i.region !== "CO" && i.es.split(" / ").map(key).includes(k));
      const found = items.has(k)
        ? [items.get(k)]
        : partOf
          ? [partOf]
        : halves.length > 1 && halves.every((h) => items.has(h))
          ? halves.map((h) => items.get(h))
          : [addItem({ es, topic: "unit_" + cur.number })];
      for (const it of found) if (!cur.item_ids.includes(it.id)) cur.item_ids.push(it.id);
    }
  }
}
// Week-2 units only have descriptions: fill them by topic with items not yet placed.
const UNIT_TOPICS = {
  4: ["friends"],
  2: ["chunks"],
  6: ["food", "adjectives"],
  7: ["relationship"],
  8: ["core_verbs", "essentials", "verbs"],
  9: ["numbers", "connectors", "time_place"],
  10: ["travel"],
  11: ["slang"],
};
const placed = new Set(units.flatMap((u) => u.item_ids));
for (const [n, topics] of Object.entries(UNIT_TOPICS)) {
  const unit = units.find((u) => u.number === +n);
  for (const it of items.values())
    if (topics.includes(it.topic) && !placed.has(it.id) && !it.known && it.region !== "CO") {
      unit.item_ids.push(it.id);
      placed.add(it.id);
    }
}
for (const [n, ids] of Object.entries(coUnits)) units.find((u) => u.number === +n).item_ids.push(...ids);

const WEEK2_TITLES = {
  6: "More food + adjectives",
  7: "Relationship words",
  8: "Core verbs",
  9: "Numbers + small connectors",
  10: "Travel",
  11: "Slang (Mexican + Colombian)",
};
for (const u of units) if (WEEK2_TITLES[u.number]) u.title = WEEK2_TITLES[u.number];
const week = (n) => (n <= 5 ? 1 : 2);
const course_plan = {
  version: 1,
  current_unit: 1,
  units: units.map((u) => ({
    ...u,
    week: week(u.number),
    milestone_roleplay: u.number === 5 ? "Dinner with the friends" : null,
  })),
  week3_roleplays: ["Party", "Market", "Uber / taxi", "Meeting her family", "Texting your girlfriend (Colombian)"],
};

const all = [...items.values()];
const missing = all.filter((i) => !i.en);
if (missing.length) console.warn("Missing English:", missing.map((i) => i.es).join(" | "));
mkdirSync(new URL("../src/data/", import.meta.url), { recursive: true });
let json = JSON.stringify({ items: all, course_plan }, null, 2);
const name = process.env.LEARNER_NAME?.trim();
if (!name) {
  console.error("Set LEARNER_NAME so your name is written to seed.json as {name}, not in plain text.");
  process.exit(1);
}
json = json.replaceAll(name, () => "{name}");
writeFileSync(new URL("../src/data/seed.json", import.meta.url), json);
console.log(`items: ${all.length} (known ${all.filter((i) => i.known).length}, CO ${all.filter((i) => i.region === "CO").length})`);
for (const u of course_plan.units) console.log(`unit ${u.number} (${u.item_ids.length}): ${u.title}`);
console.log("unplaced non-known:", all.filter((i) => !i.known && !placed.has(i.id) && i.region !== "CO").map((i) => i.es).join(" | "));
