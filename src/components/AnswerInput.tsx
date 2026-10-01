"use client";
import { useEffect, useRef, useState } from "react";
import { stopAudio } from "@/lib/audio";
import { startRecording, type Recording } from "@/lib/recorder";

// Type the answer, or tap the mic and say it (Azure speech-to-text fills the field and submits).
export function AnswerInput({
  lang,
  azure,
  expected,
  voiceFirst = false,
  onSubmit,
  onGiveUp,
}: {
  lang: "es" | "en";
  azure: boolean;
  expected: string; // only logged, to debug recognition
  voiceFirst?: boolean; // "say it" exercises: a big mic button, typing as the alternative
  onSubmit: (answer: string, spoken: boolean, wav?: Blob) => void;
  onGiveUp: () => void;
}) {
  const [value, setValue] = useState("");
  const [phase, setPhase] = useState<"idle" | "recording" | "transcribing">("idle");
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<Recording | null>(null);

  useEffect(() => () => rec.current?.cancel(), []);

  const stop = async () => {
    const r = rec.current;
    rec.current = null;
    if (!r) return;
    const wav = await r.stop();
    setPhase("transcribing");
    const form = new FormData();
    form.append("audio", wav, "answer.wav");
    form.append("lang", lang === "es" ? "es-MX" : "en-US");
    form.append("expected", expected);
    const res = await fetch("/api/stt", { method: "POST", body: form });
    const text = res.ok ? ((await res.json()) as { text: string }).text : "";
    setPhase("idle");
    if (!text) return setError("Didn't catch that – try again or type it.");
    setValue(text);
    onSubmit(text, true, wav);
  };

  const record = async () => {
    setError(null);
    stopAudio();
    try {
      rec.current = await startRecording({ onSilence: () => void stop() });
      setPhase("recording");
    } catch {
      setError("Microphone not available.");
    }
  };

  const placeholder = lang === "es" ? "Type or say it in Spanish…" : "Type or say it in English…";
  return (
    <div className="space-y-2">
      {voiceFirst && azure && (
        <button
          type="button"
          className={`${phase === "recording" ? "btn-recording" : "btn-primary"} w-full`}
          onClick={phase === "recording" ? stop : record}
          disabled={phase === "transcribing"}
        >
          {phase === "recording" ? "⏹ Listening… (stops when you pause)" : phase === "transcribing" ? "…" : "🎙️ Say it"}
        </button>
      )}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim()) onSubmit(value, false);
        }}
      >
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={placeholder}
          lang={lang}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          disabled={phase !== "idle"}
          className="min-w-0 flex-1 rounded-xl border border-line bg-surface px-4 py-3 text-lg"
        />
        {azure &&
          !voiceFirst &&
          (phase === "recording" ? (
            <button type="button" onClick={stop} className="btn-recording px-4" aria-label="Stop recording">
              ⏹
            </button>
          ) : (
            <button type="button" onClick={record} disabled={phase !== "idle"} className="btn-secondary px-4" aria-label="Answer by voice">
              {phase === "transcribing" ? "…" : `🎙️ ${lang === "es" ? "ES" : "EN"}`}
            </button>
          ))}
      </form>
      {error && <p className="text-center text-sm text-bad">{error}</p>}
      <div className="grid grid-cols-2 gap-2">
        <button className="btn-secondary" onClick={onGiveUp}>
          Show me
        </button>
        <button className="btn-primary py-2.5 text-base" disabled={!value.trim()} onClick={() => onSubmit(value, false)}>
          Check
        </button>
      </div>
    </div>
  );
}
