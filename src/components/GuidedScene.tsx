"use client";
import { useEffect, useRef, useState } from "react";
import { playSpanish, stopAudio } from "@/lib/audio";
import type { GuidedTurn, ScenePrep } from "@/lib/scenePrep";
import type { LessonRoleplay } from "@/lib/types";
import { TranslateButton } from "./TranslateButton";

// First meeting with a scene: the persona speaks, he picks the right reply of three (Duolingo "Stories" style).
export function GuidedScene({
  sessionId,
  spec,
  guided,
  onDone,
}: {
  sessionId: number;
  spec: LessonRoleplay;
  guided: NonNullable<ScenePrep["guided"]>;
  onDone: () => void;
}) {
  const { persona } = spec;
  // Options shuffled once, so the right answer isn't always in the same place.
  const [turns] = useState<GuidedTurn[]>(() =>
    guided.turns.map((t) => ({ ...t, options: [...t.options].sort(() => Math.random() - 0.5) })),
  );
  const [index, setIndex] = useState(0);
  const [wrong, setWrong] = useState<number[]>([]); // wrong options picked in the current turn
  const [solved, setSolved] = useState(false);
  const [history, setHistory] = useState<{ persona: string; picked: string; firstTry: boolean }[]>([]);
  const [finished, setFinished] = useState<{ firstTry: number; of: number } | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const say = (text: string) => void playSpanish(text, persona.region, false, false, persona.voice);
  const turn = turns[index];

  useEffect(() => {
    if (turn) say(turn.persona);
    else say(guided.closing);
    return () => stopAudio();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [index, wrong, solved, finished]);

  const pick = (i: number) => {
    const o = turn.options[i];
    if (o.correct) {
      setSolved(true);
      void playSpanish(o.es, "MX");
    } else if (!wrong.includes(i)) setWrong([...wrong, i]);
  };

  const next = async () => {
    const correct = turn.options.find((o) => o.correct)!;
    const h = [...history, { persona: turn.persona, picked: correct.es, firstTry: wrong.length === 0 }];
    setHistory(h);
    setWrong([]);
    setSolved(false);
    setIndex(index + 1);
    if (index + 1 >= turns.length) {
      const res = await fetch("/api/roleplay/guided", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, sceneId: spec.sceneId, turns: h, closing: guided.closing }),
      }).catch(() => null);
      setFinished(res?.ok ? await res.json() : { firstTry: h.filter((x) => x.firstTry).length, of: h.length });
    }
  };

  return (
    <div className="flex flex-1 flex-col gap-4">
      <header className="text-center">
        <p className="text-sm font-medium uppercase tracking-wide text-muted">📖 Guided scene · {spec.title}</p>
        <p className="mt-1 text-sm">Pick what you would answer. Next time you&rsquo;ll talk freely.</p>
      </header>

      <div className="flex flex-1 flex-col gap-3">
        {history.map((h, i) => (
          <div key={i} className="contents">
            <Bubble name={persona.name} text={h.persona} onPlay={() => say(h.persona)} />
            <div className="max-w-[85%] self-end rounded-2xl bg-accent px-4 py-3 text-lg text-on-accent">{h.picked}</div>
          </div>
        ))}
        {turn ? (
          <>
            <Bubble name={persona.name} text={turn.persona} onPlay={() => say(turn.persona)} />
            <div className="space-y-2">
              {turn.options.map((o, i) => {
                const isWrong = wrong.includes(i);
                const isRight = solved && o.correct;
                return (
                  <button
                    key={i}
                    disabled={solved || isWrong}
                    onClick={() => pick(i)}
                    className={`w-full rounded-xl border-2 px-4 py-3 text-left transition ${
                      isRight ? "border-good bg-good/10" : isWrong ? "border-bad/60 opacity-70" : "border-line bg-surface"
                    }`}
                  >
                    <span className="text-lg">{o.es}</span>
                    {(isWrong || isRight) && (
                      <span className={`mt-1 block text-sm ${isRight ? "text-good" : "text-bad"}`}>
                        {isRight ? "✓" : "✗"} {o.why}
                      </span>
                    )}
                    {isRight && <span className="block text-sm text-muted">{o.en}</span>}
                  </button>
                );
              })}
            </div>
          </>
        ) : (
          <Bubble name={persona.name} text={guided.closing} onPlay={() => say(guided.closing)} />
        )}
        <div ref={bottom} />
      </div>

      <div className="sticky bottom-0 bg-background pt-2">
        {turn && solved && (
          <button className="btn-primary w-full" onClick={next}>
            Next →
          </button>
        )}
        {!turn && finished && (
          <div className="space-y-2 text-center">
            <p className="font-semibold">
              {finished.firstTry}/{finished.of} right on the first try
            </p>
            <button className="btn-primary w-full" onClick={onDone}>
              Continue
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function Bubble({ name, text, onPlay }: { name: string; text: string; onPlay: () => void }) {
  return (
    <div className="card max-w-[85%] self-start space-y-2 p-4">
      <p className="text-xs font-semibold text-muted">{name}</p>
      <p className="text-lg">{text}</p>
      <div className="flex items-center gap-3 text-sm">
        <button onClick={onPlay} aria-label="Play again">🔊</button>
        <TranslateButton key={text} text={text} align="start" />
      </div>
    </div>
  );
}
