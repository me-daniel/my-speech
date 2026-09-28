"use client";
import { useEffect, useState } from "react";
import { playSpanish } from "@/lib/audio";
import { speakable } from "@/lib/text";
import type { Exercise, Grade } from "@/lib/types";
import { ItemDetails, RegionTag } from "./ItemBadges";
import { PlayButtons } from "./PlayButton";

const GRADES: { grade: Grade; label: string; cls: string }[] = [
  { grade: "again", label: "Again", cls: "btn-grade-again" },
  { grade: "hard", label: "Hard", cls: "btn-grade-hard" },
  { grade: "good", label: "Good", cls: "btn-grade-good" },
  { grade: "easy", label: "Easy", cls: "btn-grade-easy" },
];

export function Flashcard({ exercise, onDone }: { exercise: Exercise; onDone: (g: Grade) => void }) {
  const { item, type, isNew } = exercise;
  const esFirst = type === "flashcard_es_en";
  // New words are introduced with the answer visible; reviews hide it until tapped.
  const [revealed, setRevealed] = useState(isNew);
  const say = speakable(item.es);

  useEffect(() => {
    if (esFirst) void playSpanish(say, item.region);
  }, [esFirst, say, item.region]);

  const reveal = () => {
    setRevealed(true);
    if (!esFirst) void playSpanish(say, item.region);
  };

  return (
    <div className="flex flex-1 flex-col gap-6">
      <p className="text-center text-sm font-medium uppercase tracking-wide text-muted">
        {isNew ? "New" : esFirst ? "What does this mean?" : "How do you say…"}
      </p>
      <div className="card flex flex-col items-center gap-4 py-10">
        <p className="text-center text-3xl font-semibold">{esFirst ? item.es : item.en}</p>
        <RegionTag item={item} />
        {esFirst && <PlayButtons text={say} region={item.region} />}
        {revealed && (
          <>
            <hr className="w-full border-line" />
            <p className="text-center text-2xl">{esFirst ? item.en : item.es}</p>
            {!esFirst && <PlayButtons text={say} region={item.region} />}
            <ItemDetails item={item} />
            {exercise.hint && <p className="text-center text-sm text-muted">💡 {exercise.hint}</p>}
          </>
        )}
      </div>
      <div className="mt-auto">
        {!revealed ? (
          <button className="btn-primary w-full" onClick={reveal}>
            Show answer
          </button>
        ) : isNew ? (
          <button className="btn-primary w-full" onClick={() => onDone("good")}>
            Got it – let me say it
          </button>
        ) : (
          <div className="grid grid-cols-4 gap-2">
            {GRADES.map((g) => (
              <button key={g.grade} className={g.cls} onClick={() => onDone(g.grade)}>
                {g.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
