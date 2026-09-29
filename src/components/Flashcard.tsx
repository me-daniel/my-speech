"use client";
import { useEffect, useRef, useState } from "react";
import { checkAnswer, closestSpanishForm, type Verdict } from "@/lib/answers";
import type { JudgeVerdict } from "@/lib/judge";
import { playSpanish } from "@/lib/audio";
import { speakable } from "@/lib/text";
import type { Exercise, Grade, PronunciationResult } from "@/lib/types";
import { AnswerInput } from "./AnswerInput";
import { FlagButton } from "./FlagButton";
import { ItemDetails, RegionTag } from "./ItemBadges";
import { PlayButtons } from "./PlayButton";

const GRADES: { grade: Grade; label: string; cls: string }[] = [
  { grade: "again", label: "Again", cls: "btn-grade-again" },
  { grade: "hard", label: "Hard", cls: "btn-grade-hard" },
  { grade: "good", label: "Good", cls: "btn-grade-good" },
  { grade: "easy", label: "Easy", cls: "btn-grade-easy" },
];

// What he answered: a verdict, or null when he tapped "Show me". `heard` is set when a spoken answer was
// transcribed as something else but scoring his recording against the expected word showed he said it.
type Result = { answer: string; verdict: Verdict; heard?: PronunciationResult } | null;

// Scoring a recording against the expected word: at or above this, he said the word (just imperfectly).
// Test 2026-09-29: "Nubia"→novia 76, "clago"→claro 78; a different word ("casa") → 0 / omitted.
const SAID_IT_MIN = 50;
// The model's second opinion when the rules said "wrong".
type Judged = { verdict: JudgeVerdict; why: string } | "pending" | null;

const GRADE_FOR: Record<JudgeVerdict, Grade> = { correct: "good", close: "hard", wrong: "again" };

export function Flashcard({
  exercise,
  azure,
  sessionId,
  onDone,
}: {
  exercise: Exercise;
  azure: boolean;
  sessionId?: number;
  onDone: (g: Grade, pron?: PronunciationResult | null) => void;
}) {
  const { item, type, isNew } = exercise;
  const esFirst = type === "flashcard_es_en";
  const [revealed, setRevealed] = useState(false);
  const [result, setResult] = useState<Result>(null);
  const [judged, setJudged] = useState<Judged>(null);
  // Reviews get one more try after a wrong answer (misheard, or just a slip) before the answer is shown.
  const [firstTry, setFirstTry] = useState<{ answer: string; spoken: boolean } | null>(null);
  const [checking, setChecking] = useState(false);
  const lastSpoken = useRef(false); // whether the answer being judged was spoken (told to the judge)
  const say = speakable(item.es);

  useEffect(() => {
    if (esFirst) void playSpanish(say, item.region);
  }, [esFirst, say, item.region]);

  const expected = esFirst ? item.en ?? "" : item.es;

  const reveal = (r: Result, alreadyJudged: Judged = null) => {
    setResult(r);
    setRevealed(true);
    if (!esFirst) void playSpanish(say, item.region);
    if (alreadyJudged) setJudged(alreadyJudged);
    else if (r?.verdict === "wrong") {
      setJudged("pending");
      void askJudge(r.answer).then(setJudged);
    }
  };

  // Speech recognition writes what it hears ("Nubia" for novia). Knowing the word counts, so score the
  // recording against the form he most likely meant; the sound-level result becomes pronunciation feedback.
  const saidExpected = async (answer: string, wav: Blob): Promise<PronunciationResult | null> => {
    const form = new FormData();
    form.append("audio", wav, "answer.wav");
    form.append("reference", closestSpanishForm(answer, item.es));
    const res = await fetch("/api/pronunciation", { method: "POST", body: form }).catch(() => null);
    if (!res?.ok) return null;
    const pron = (await res.json()) as PronunciationResult;
    const said = pron.words.length > 0 && pron.words.every((w) => w.errorType !== "Omission" && w.score >= SAID_IT_MIN);
    return said ? pron : null;
  };

  const submit = async (answer: string, spoken: boolean, wav?: Blob) => {
    const verdict = checkAnswer(answer, expected, esFirst ? "en" : "es");
    if (verdict === "wrong" && spoken && wav && !esFirst && azure) {
      setChecking(true);
      const heard = await saidExpected(answer, wav);
      setChecking(false);
      if (heard) return reveal({ answer, verdict: "correct", heard });
    }
    if (verdict !== "wrong" || isNew || firstTry) return reveal({ answer, verdict });
    // First wrong answer on a review: a synonym still counts; otherwise one more try, answer still hidden.
    setChecking(true);
    const j = await askJudge(answer);
    setChecking(false);
    if (j?.verdict === "correct") return reveal({ answer, verdict }, j);
    setFirstTry({ answer, spoken });
  };

  // The rules are literal; a model decides whether a "wrong" answer is really a synonym or a near miss.
  const askJudge = async (answer: string): Promise<{ verdict: JudgeVerdict; why: string } | null> => {
    const res = await fetch("/api/judge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        spoken: lastSpoken.current,
        direction: esFirst ? "es_en" : "en_es",
        prompt: esFirst ? item.es : item.en,
        expected,
        notes: [item.notes, item.mx_equivalent && `Mexican equivalent: ${item.mx_equivalent}`].filter(Boolean).join("; ") || null,
        answer,
      }),
    }).catch(() => null);
    return res?.ok ? await res.json() : null;
  };

  const base: Grade =
    judged && judged !== "pending" ? GRADE_FOR[judged.verdict] : !result || result.verdict === "wrong" ? "again" : "good";
  // Right only on the second try → suggest "Hard".
  const suggested: Grade = firstTry && base === "good" ? "hard" : base;

  return (
    <div className="flex flex-1 flex-col gap-6">
      <p className="text-center text-sm font-medium uppercase tracking-wide text-muted">
        {isNew ? "New word – what might it mean?" : esFirst ? "What does this mean?" : "How do you say…"}
      </p>
      <div className="card flex flex-col items-center gap-4 py-10">
        <p className="text-center text-3xl font-semibold">{esFirst ? item.es : item.en}</p>
        <RegionTag item={item} />
        {esFirst && <PlayButtons text={say} region={item.region} />}
        {revealed && (
          <>
            <hr className="w-full border-line" />
            {result && <VerdictLine result={result} judged={judged} expected={expected} isNew={isNew} />}
            {judged && judged !== "pending" && judged.why && (
              <FlagButton source="judge" text={judged.why} context={`answer "${result?.answer}" for ${expected}`} sessionId={sessionId} />
            )}
            <p className="text-center text-2xl">{esFirst ? item.en : item.es}</p>
            {!esFirst && <PlayButtons text={say} region={item.region} />}
            <ItemDetails item={item} />
            {exercise.hint && (
              <p className="text-center text-sm text-muted">
                💡 {exercise.hint} <FlagButton source="hint" text={exercise.hint} context={`hint for ${item.es}`} sessionId={sessionId} />
              </p>
            )}
          </>
        )}
      </div>
      <div className="mt-auto">
        {!revealed && checking ? (
          <p className="animate-pulse text-center text-muted">Checking your answer…</p>
        ) : !revealed ? (
          <div className="space-y-3">
            {firstTry && (
              <p className="text-center text-sm">
                <span className="font-semibold text-warn">Not quite – try once more.</span>{" "}
                <span className="text-muted">
                  {firstTry.spoken ? "I heard" : "You wrote"}: “{firstTry.answer}”
                </span>
              </p>
            )}
            <AnswerInput
              key={`${item.id}-${type}-${firstTry ? 2 : 1}`}
              lang={esFirst ? "en" : "es"}
              azure={azure}
              expected={expected}
              onSubmit={(answer, spoken, wav) => {
                lastSpoken.current = spoken;
                void submit(answer, spoken, wav);
              }}
              onGiveUp={() => reveal(firstTry ? { answer: firstTry.answer, verdict: "wrong" } : null)}
            />
          </div>
        ) : isNew ? (
          <button className="btn-primary w-full" onClick={() => onDone("good", result?.heard ?? null)}>
            🎙️ Say it
          </button>
        ) : (
          <div className="grid grid-cols-4 gap-2">
            {GRADES.map((g) => (
              <button
                key={g.grade}
                className={`${g.cls} ${g.grade === suggested ? "ring-2 ring-current ring-offset-2 ring-offset-background" : ""}`}
                onClick={() => onDone(g.grade, result?.heard ?? null)}
              >
                {g.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function VerdictLine({
  result,
  judged,
  expected,
  isNew,
}: {
  result: NonNullable<Result>;
  judged: Judged;
  expected: string;
  isNew: boolean;
}) {
  if (result.heard) return <HeardLine answer={result.answer} pron={result.heard} />;
  if (result.verdict === "correct") return <p className="font-semibold text-good">✓ {isNew ? "Good guess!" : "Correct!"}</p>;
  if (result.verdict === "accent")
    return (
      <p className="text-center font-semibold text-warn">
        ✓ Almost – mind the accents: <span className="font-bold">{expected}</span>
      </p>
    );
  const said = isNew ? "Your guess" : "You said";
  if (judged && judged !== "pending" && judged.verdict !== "wrong") {
    const correct = judged.verdict === "correct";
    return (
      <div className="space-y-1 text-center">
        <p className={`font-semibold ${correct ? "text-good" : "text-warn"}`}>
          {correct ? "✓ Also correct" : "≈ Close"}: {result.answer}
        </p>
        {judged.why && <p className="text-sm text-muted">{italics(judged.why)}</p>}
      </div>
    );
  }
  return (
    <div className="space-y-1 text-center">
      <p className="text-muted">
        {said}: <span className="text-bad line-through decoration-1">{result.answer}</span>
      </p>
      {judged === "pending" && <p className="animate-pulse text-sm text-muted">Checking your answer…</p>}
      {judged && judged !== "pending" && judged.why && <p className="text-sm text-muted">{italics(judged.why)}</p>}
    </div>
  );
}

// The model marks Spanish words as *word*; show those in italics.
function italics(text: string) {
  return text.split(/\*([^*]+)\*/g).map((part, i) => (i % 2 ? <em key={i}>{part}</em> : part));
}

// Correct word, but recognition heard something else: show which sounds made the difference.
function HeardLine({ answer, pron }: { answer: string; pron: PronunciationResult }) {
  const weak = pron.words.flatMap((w) => w.phonemes).filter((p) => p.score < 70);
  return (
    <div className="space-y-1 text-center">
      <p className="font-semibold text-good">✓ Correct – you said it</p>
      <p className="text-sm text-muted">
        …but I heard “{answer}”. Pronunciation {pron.pronScore}
        {weak.length > 0 && (
          <>
            {" "}– work on:{" "}
            {weak.map((p, i) => (
              <span key={i} className="mx-0.5 rounded border border-line px-1 font-mono text-warn">
                {p.letters ?? p.phoneme} /{p.phoneme}/ {p.score}
              </span>
            ))}
          </>
        )}
      </p>
    </div>
  );
}
