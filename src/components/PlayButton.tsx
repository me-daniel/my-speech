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
        🔊 Play
      </button>
      <button onClick={() => play(true)} disabled={busy} className="btn-secondary" aria-label="Play slowly">
        🐢 Slow
      </button>
    </div>
  );
}
