"use client";
import { useState } from "react";
import type { Gloss } from "@/lib/glossPrompt";

// ❓ on Spanish: sentence by sentence, each word with its meaning underneath, then the sentence in English.
export function TranslateButton({ text, align = "center" }: { text: string; align?: "center" | "start" }) {
  const [gloss, setGloss] = useState<Gloss | "loading" | "error" | null>(null);
  if (gloss && gloss !== "loading") {
    return gloss === "error" ? <p className="text-sm text-muted">(translation unavailable)</p> : <GlossView gloss={gloss} align={align} />;
  }
  return (
    <button
      type="button"
      className="text-sm text-muted underline"
      disabled={gloss === "loading"}
      onClick={async () => {
        setGloss("loading");
        const res = await fetch("/api/translate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text }),
        }).catch(() => null);
        setGloss(res?.ok ? ((await res.json()) as Gloss) : "error");
      }}
    >
      {gloss === "loading" ? "Translating…" : "❓ What does it mean?"}
    </button>
  );
}

export function GlossView({ gloss, align = "center" }: { gloss: Gloss; align?: "center" | "start" }) {
  const center = align === "center";
  return (
    <div className={`space-y-3 ${center ? "text-center" : ""}`}>
      {gloss.sentences.map((s, i) => (
        <div key={i} className="space-y-1">
          <div className={`flex flex-wrap gap-x-2.5 gap-y-1 ${center ? "justify-center" : ""}`}>
            {s.words.map((w, j) => (
              <span key={j} className="inline-flex flex-col items-center leading-tight">
                <span className="font-medium">{w.es}</span>
                <span className="text-xs text-muted">{w.en}</span>
              </span>
            ))}
          </div>
          <p className="text-sm italic text-muted">{s.translation}</p>
        </div>
      ))}
    </div>
  );
}
