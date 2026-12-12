"use client";
import { useEffect, useRef, useState } from "react";
import { playSpanish, stopAudio } from "@/lib/audio";
import { startRecording, type Recording } from "@/lib/recorder";
import type { ScenePrep } from "@/lib/scenePrep";
import type { LessonRoleplay, PronunciationResult } from "@/lib/types";
import { scoreColor } from "./ListenRepeat";

// Before a scene: the phrases he'll need, to hear and (optionally) say once. Then "I'm ready".
export function SceneWarmup({
  sessionId,
  spec,
  azure,
  onReady,
}: {
  sessionId: number;
  spec: LessonRoleplay;
  azure: boolean;
  onReady: (prep: ScenePrep | null) => void;
}) {
  const [prep, setPrep] = useState<ScenePrep | null | "loading">("loading");
  const [scores, setScores] = useState<Record<number, number | "recording" | "scoring">>({});
  const rec = useRef<Recording | null>(null);
  const loaded = useRef(false);

  useEffect(() => {
    if (loaded.current) return;
    loaded.current = true;
    void fetch("/api/roleplay/prep", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, sceneId: spec.sceneId }),
    })
      .then((r) => (r.ok ? (r.json() as Promise<ScenePrep>) : null))
      .catch(() => null)
      .then((p) => {
        // Nothing to warm up with: go straight to the scene.
        if (!p?.phrases.length) onReady(p ?? null);
        else setPrep(p);
      });
    return () => {
      stopAudio();
      rec.current?.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sayIt = async (i: number, text: string) => {
    stopAudio();
    rec.current?.cancel();
    const finish = async () => {
      const r = rec.current;
      rec.current = null;
      if (!r) return;
      const wav = await r.stop();
      setScores((s) => ({ ...s, [i]: "scoring" }));
      const form = new FormData();
      form.append("audio", wav, "phrase.wav");
      form.append("reference", text);
      const res = await fetch("/api/pronunciation", { method: "POST", body: form }).catch(() => null);
      const pron = res?.ok ? ((await res.json()) as PronunciationResult) : null;
      setScores((s) => ({ ...s, [i]: pron?.pronScore ?? 0 }));
    };
    try {
      rec.current = await startRecording({ onSilence: () => void finish() });
      setScores((s) => ({ ...s, [i]: "recording" }));
    } catch {
      /* no mic: listening is enough for a warm-up */
    }
  };

  if (prep === "loading") return <p className="flex flex-1 items-center justify-center text-muted">Getting the scene ready…</p>;
  if (!prep) return null;

  return (
    <div className="flex flex-1 flex-col gap-5">
      <header className="text-center">
        <p className="eyebrow">
          🔥 Warm-up · {spec.title}
        </p>
        <p className="mt-1 text-sm">🎯 {spec.goal}</p>
      </header>
      <p className="text-center text-sm text-muted">
        Phrases you&rsquo;ll need{prep.mode === "guided" ? " – then you pick the right replies in a guided scene" : ""}. Listen, and say each once if you like.
      </p>
      <ul className="card divide-y divide-line">
        {prep.phrases.map((p, i) => {
          const s = scores[i];
          return (
            <li key={i} className="flex items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
              <div>
                <p className="text-lg font-medium">{p.es}</p>
                <p className="text-sm text-muted">{p.en}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1 *:rounded-full *:bg-tint">
                <button onClick={() => void playSpanish(p.es, spec.persona.region === "CO" ? "CO" : "MX")} aria-label="Play">🔊</button>
                {azure &&
                  (s === "recording" ? (
                    <span className="animate-pulse text-bad">●</span>
                  ) : s === "scoring" ? (
                    <span className="text-muted">…</span>
                  ) : typeof s === "number" ? (
                    <button onClick={() => void sayIt(i, p.es)} className={`font-semibold ${scoreColor(s)}`} aria-label="Say it again">
                      {s}
                    </button>
                  ) : (
                    <button onClick={() => void sayIt(i, p.es)} aria-label="Say it">🎙️</button>
                  ))}
              </div>
            </li>
          );
        })}
      </ul>
      <button className="btn-primary mt-auto w-full" onClick={() => onReady(prep)}>
        I&rsquo;m ready →
      </button>
    </div>
  );
}
