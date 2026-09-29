"use client";
import { useEffect, useRef, useState } from "react";
import { playSpanish, stopAudio } from "@/lib/audio";
import { startRecording, type Recording } from "@/lib/recorder";
import { speakable } from "@/lib/text";
import type { Exercise, Grade, PronunciationResult, WordScore } from "@/lib/types";
import { FlagButton } from "./FlagButton";
import { RegionTag } from "./ItemBadges";
import { TranslateButton } from "./TranslateButton";
import { PlayButtons } from "./PlayButton";

type Phase = "idle" | "recording" | "scoring" | "scored" | "selfgrade";

export function gradeFromScore(score: number): Grade {
  if (score < 50) return "again";
  if (score < 70) return "hard";
  if (score < 90) return "good";
  return "easy";
}

export const scoreColor = (s: number) =>
  s >= 80 ? "text-good" : s >= 60 ? "text-warn" : "text-bad";

export function ListenRepeat({
  exercise,
  azure,
  autoStart = false,
  sessionId,
  onDone,
  onSkip,
}: {
  exercise: Exercise;
  azure: boolean;
  // Right after the word's intro card: don't make him tap again. Bare word → record at once
  // (he just heard it); a sentence → play it, then record as soon as it ends.
  autoStart?: boolean;
  sessionId?: number;
  onDone: (g: Grade, pron: PronunciationResult | null) => void;
  onSkip: () => void;
}) {
  const { item } = exercise;
  const word = speakable(item.es);
  const sentence = exercise.sayText || (exercise.useExample && item.example_es ? item.example_es : null);
  // A new word is said on its own first; its practice sentence follows as a second step.
  const twoStep = exercise.isNew && azure && !!sentence && sentence !== word;
  const [stage, setStage] = useState<"word" | "sentence">(twoStep ? "word" : "sentence");
  const text = stage === "word" ? word : (sentence ?? word);
  const isSentence = text !== word;
  // For a sentence, remind him which item it practises; for the bare item, show its meaning.
  const translation = isSentence ? `${item.es} = ${item.en}` : item.en;
  const wordResult = useRef<PronunciationResult | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [result, setResult] = useState<PronunciationResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openWord, setOpenWord] = useState<WordScore | null>(null);
  const rec = useRef<Recording | null>(null);

  const stop = async () => {
    const r = rec.current;
    rec.current = null;
    if (!r) return;
    const wav = await r.stop();
    if (!azure) {
      setPhase("selfgrade");
      return;
    }
    setPhase("scoring");
    const form = new FormData();
    form.append("audio", wav, "speech.wav");
    form.append("reference", text);
    const res = await fetch("/api/pronunciation", { method: "POST", body: form });
    if (!res.ok) {
      setError("Scoring failed – rate yourself this time.");
      setPhase("selfgrade");
      return;
    }
    setResult(await res.json());
    setPhase("scored");
  };

  // Only sets state once the mic is open, so it can also run from the mount effect.
  const start = async (isCancelled: () => boolean = () => false) => {
    stopAudio();
    try {
      const r = await startRecording({ onSilence: () => void stop() });
      if (isCancelled()) return r.cancel();
      rec.current = r;
      setPhase("recording");
    } catch {
      setError("Microphone not available. Allow mic access (and use localhost or HTTPS).");
    }
  };

  // Word done → the same word in its practice sentence (he taps to speak; the sentence plays first).
  const toSentence = () => {
    wordResult.current = result;
    setStage("sentence");
    setResult(null);
    setOpenWord(null);
    setPhase("idle");
    void playSpanish(sentence!, item.region);
  };

  // One attempt for the item: graded on the word; both recordings feed the sound stats.
  const finish = (sentenceResult: PronunciationResult | null) => {
    const w = wordResult.current;
    if (!w) return onDone(gradeFromScore(sentenceResult!.pronScore), sentenceResult);
    onDone(gradeFromScore(w.pronScore), sentenceResult ? { ...w, words: [...w.words, ...sentenceResult.words] } : w);
  };

  const retry = () => {
    setError(null);
    setOpenWord(null);
    void start();
  };

  useEffect(() => {
    let cancelled = false;
    const isCancelled = () => cancelled;
    const bareWord = text === speakable(item.es);
    const listened = autoStart && bareWord ? Promise.resolve(true) : playSpanish(text, item.region, false, autoStart);
    void listened.then((finished) => {
      if (autoStart && finished && !cancelled) void start(isCancelled);
    });
    return () => {
      cancelled = true;
      stopAudio();
      rec.current?.cancel();
    };
    // Runs once per exercise (the component is keyed by exercise).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="flex flex-1 flex-col gap-6">
      <p className="text-center text-sm font-medium uppercase tracking-wide text-muted">
        {twoStep && stage === "sentence" ? "Now in a sentence" : "Listen and repeat"}
      </p>
      <div className="card flex flex-col items-center gap-4 py-8">
        {phase === "scored" && result ? (
          <p className="text-center text-3xl font-semibold leading-snug">
            {result.words.length
              ? result.words.map((w, i) => (
                  <button
                    key={i}
                    onClick={() => setOpenWord(w)}
                    className={`mx-1 underline decoration-dotted underline-offset-4 ${scoreColor(w.score)}`}
                  >
                    {w.word}
                  </button>
                ))
              : text}
          </p>
        ) : (
          <p className="text-center text-3xl font-semibold leading-snug">{text}</p>
        )}
        {translation && <p className="text-center text-muted">{translation}</p>}
        {isSentence && <TranslateButton key={text} text={text} />}
        {isSentence && exercise.sayText === text && (
          <FlagButton source="planner" text={text} context={`practice sentence for ${item.es}`} sessionId={sessionId} />
        )}
        {exercise.hint && (
          <p className="text-center text-sm text-muted">
            💡 {exercise.hint} <FlagButton source="hint" text={exercise.hint} context={`hint for ${item.es}`} sessionId={sessionId} />
          </p>
        )}
        <RegionTag item={item} />
        <PlayButtons text={text} region={item.region} />
      </div>

      {phase === "scored" && result && <ScorePanel result={result} openWord={openWord} />}
      {error && <p className="text-center text-sm text-bad">{error}</p>}

      <div className="mt-auto space-y-3">
        {phase === "idle" && (
          <button className="btn-primary w-full" onClick={retry}>
            🎙️ Tap to speak
          </button>
        )}
        {phase === "recording" && (
          <button className="btn-recording w-full" onClick={stop}>
            ⏹ Stop
          </button>
        )}
        {phase === "scoring" && <p className="text-center text-muted">Scoring…</p>}
        {phase === "scored" && result && (
          <div className="grid grid-cols-2 gap-2">
            <button className="btn-secondary" onClick={retry}>
              Try again
            </button>
            <button
              className="btn-primary"
              onClick={() => (twoStep && stage === "word" ? toSentence() : twoStep ? finish(result) : onDone(gradeFromScore(result.pronScore), result))}
            >
              {twoStep && stage === "word" ? "Now in a sentence →" : "Continue"}
            </button>
          </div>
        )}
        {phase === "selfgrade" && (
          <div className="space-y-2">
            <p className="text-center text-sm text-muted">
              {azure ? "" : "Azure isn't set up, so there's no automatic scoring yet. "}How did it go?
            </p>
            <div className="grid grid-cols-3 gap-2">
              <button className="btn-grade-again" onClick={() => onDone("again", null)}>Off</button>
              <button className="btn-grade-hard" onClick={() => onDone("hard", null)}>Close</button>
              <button className="btn-grade-good" onClick={() => onDone("good", null)}>Nailed it</button>
            </div>
          </div>
        )}
        {twoStep && stage === "sentence" && phase === "idle" && (
          <button className="w-full text-sm text-muted underline" onClick={() => finish(null)}>
            Skip the sentence
          </button>
        )}
        {(phase === "idle" || phase === "recording") && !(twoStep && stage === "sentence") && (
          <button className="w-full text-sm text-muted underline" onClick={onSkip}>
            Can’t speak right now – skip
          </button>
        )}
      </div>
    </div>
  );
}

function ScorePanel({ result, openWord }: { result: PronunciationResult; openWord: WordScore | null }) {
  const weak = result.words.filter((w) => w.score < 70 || w.errorType !== "None");
  return (
    <div className="card space-y-3">
      <div className="grid grid-cols-4 gap-2 text-center">
        {[
          ["Overall", result.pronScore],
          ["Accuracy", result.accuracy],
          ["Fluency", result.fluency],
          ["Complete", result.completeness],
        ].map(([label, v]) => (
          <div key={label as string}>
            <div className={`text-2xl font-bold ${scoreColor(v as number)}`}>{v}</div>
            <div className="text-xs text-muted">{label}</div>
          </div>
        ))}
      </div>
      {result.recognized && <p className="text-center text-sm text-muted">Heard: “{result.recognized}”</p>}
      {openWord ? (
        <WordDetail word={openWord} />
      ) : weak.length ? (
        <p className="text-center text-sm text-muted">Tap a word to see which sounds were off.</p>
      ) : (
        <p className="text-center text-sm text-good">¡Muy bien! Every word was clear.</p>
      )}
    </div>
  );
}

function WordDetail({ word }: { word: WordScore }) {
  return (
    <div className="space-y-2">
      <p className="text-center">
        <span className="font-semibold">{word.word}</span>{" "}
        <span className={scoreColor(word.score)}>{word.score}</span>
        {word.errorType !== "None" && <span className="text-sm text-muted"> · {word.errorType}</span>}
      </p>
      {word.phonemes.length > 0 && (
        <div className="flex flex-wrap justify-center gap-1.5">
          {word.phonemes.map((p, i) => (
            <span key={i} className={`rounded-md border border-line px-2 py-1 font-mono text-sm ${scoreColor(p.score)}`}>
              {p.letters && <span className="font-sans font-semibold">{p.letters} </span>}/{p.phoneme}/ {p.score}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
