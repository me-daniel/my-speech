"use client";
import { useMemo, useState } from "react";
import { playSpanish } from "@/lib/audio";
import type { Exercise, Grade } from "@/lib/types";
import { FlagButton } from "./FlagButton";

// "Build the sentence": the English is shown, Spanish word tiles (plus two decoys) go in order.
const strip = (w: string) => w.replace(/^[¿¡"“(]+|[?!.,;:"”)…]+$/g, "");
const fold = (w: string) => strip(w).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

export function BuildSentence({
  exercise,
  sessionId,
  onDone,
}: {
  exercise: Exercise;
  sessionId?: number;
  onDone: (g: Grade) => void;
}) {
  const sentence = exercise.sayText!;
  const words = useMemo(() => sentence.split(/\s+/).map(strip).filter(Boolean), [sentence]);
  // Shuffled once per exercise; the component is keyed by exercise.
  const [tiles] = useState(() =>
    [...words, ...(exercise.distractors ?? [])].map((t, id) => ({ id, t })).sort(() => Math.random() - 0.5),
  );
  const [picked, setPicked] = useState<number[]>([]);
  const [tries, setTries] = useState(0);
  const [outcome, setOutcome] = useState<"right" | "retry" | "wrong" | null>(null);

  const answer = picked.map((id) => tiles.find((x) => x.id === id)!.t);
  const check = () => {
    const ok = answer.map(fold).join(" ") === words.map(fold).join(" ");
    const n = tries + 1;
    setTries(n);
    if (ok) {
      setOutcome("right");
      void playSpanish(sentence, exercise.item.region);
    } else if (n < 2) {
      setOutcome("retry");
    } else {
      setOutcome("wrong");
      void playSpanish(sentence, exercise.item.region);
    }
  };
  const done = outcome === "right" || outcome === "wrong";

  return (
    <div className="flex flex-1 flex-col gap-6">
      <p className="text-center text-sm font-medium uppercase tracking-wide text-muted">Build the sentence</p>
      <div className="card flex flex-col items-center gap-4 py-8">
        <p className="text-center text-2xl font-semibold">{exercise.sayTextEn}</p>
        <div className="flex min-h-12 w-full flex-wrap justify-center gap-2 border-b border-line pb-3">
          {picked.map((id) => (
            <button
              key={id}
              disabled={done}
              onClick={() => {
                setPicked(picked.filter((p) => p !== id));
                if (outcome === "retry") setOutcome(null);
              }}
              className="rounded-lg border border-accent bg-accent/10 px-3 py-1.5 text-lg"
            >
              {tiles.find((x) => x.id === id)!.t}
            </button>
          ))}
        </div>
        {done && (
          <div className="space-y-1 text-center">
            <p className={`font-semibold ${outcome === "right" ? "text-good" : "text-bad"}`}>
              {outcome === "right" ? (tries > 1 ? "✓ Right on the second try" : "✓ Correct!") : "Not quite – it's:"}
            </p>
            <p className="text-xl">{sentence}</p>
            <button onClick={() => void playSpanish(sentence, exercise.item.region)} aria-label="Play">
              🔊
            </button>
            <FlagButton source="planner" text={sentence} context={`build-the-sentence for ${exercise.item.es}`} sessionId={sessionId} />
          </div>
        )}
        {outcome === "retry" && <p className="text-center font-semibold text-warn">Not quite – try once more.</p>}
      </div>

      {!done && (
        <div className="flex flex-wrap justify-center gap-2">
          {tiles.map(({ id, t }) => {
            const used = picked.includes(id);
            return (
              <button
                key={id}
                disabled={used}
                onClick={() => {
                  setPicked([...picked, id]);
                  if (outcome === "retry") setOutcome(null);
                }}
                className={`rounded-lg border px-3 py-1.5 text-lg ${used ? "border-line text-transparent" : "border-line bg-surface"}`}
              >
                {t}
              </button>
            );
          })}
        </div>
      )}

      <div className="mt-auto">
        {done ? (
          <button
            className="btn-primary w-full"
            onClick={() => onDone(outcome === "right" ? (tries > 1 ? "hard" : "good") : "again")}
          >
            Continue
          </button>
        ) : (
          <button className="btn-primary w-full" onClick={check} disabled={picked.length === 0 || outcome === "retry"}>
            Check
          </button>
        )}
      </div>
    </div>
  );
}
