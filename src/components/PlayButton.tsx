"use client";
import { useState } from "react";
import { playSpanish } from "@/lib/audio";
import type { Region } from "@/lib/types";

export function PlayButtons({ text, region }: { text: string; region: Region }) {
  const [busy, setBusy] = useState(false);
  const play = async (slow: boolean) => {
    setBusy(true);
    try {
      await playSpanish(text, region, slow);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex justify-center gap-2">
      <button onClick={() => play(false)} disabled={busy} className="btn-secondary" aria-label="Play audio">
        <svg aria-hidden="true" className="line-icon" viewBox="0 0 24 24">
          <path d="M3 9h4l5-5v16l-5-5H3Zm13-1a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14" />
        </svg>
        Play
      </button>
      <button onClick={() => play(true)} disabled={busy} className="btn-secondary" aria-label="Play slowly">
        <svg aria-hidden="true" className="line-icon" viewBox="0 0 24 24">
          <path d="M3 15a7 7 0 0 1 14 0H3Zm14 0h2a3 3 0 1 0-3-3M6 15l-1 3m9-3 1 3M3 15l-1-2" />
        </svg>
        Slow
      </button>
    </div>
  );
}
