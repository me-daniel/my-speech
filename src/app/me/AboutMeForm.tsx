"use client";
import { useState } from "react";
import { playSpanish } from "@/lib/audio";
import type { Item } from "@/lib/types";

type Phrase = Item & { learned: boolean };

export function AboutMeForm({ initialFacts, initialItems }: { initialFacts: string; initialItems: Phrase[] }) {
  const [facts, setFacts] = useState(initialFacts);
  const [items, setItems] = useState(initialItems);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const generate = async () => {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/about-me", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ facts }) });
    setBusy(false);
    if (!res.ok) return setError("Couldn't create your phrases – try again.");
    setItems(((await res.json()) as { items: Phrase[] }).items);
  };

  const remove = async (id: string) => {
    setItems(items.filter((i) => i.id !== id));
    await fetch("/api/about-me", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
  };

  return (
    <>
      <section className="card space-y-3">
        <textarea
          value={facts}
          onChange={(e) => setFacts(e.target.value)}
          rows={7}
          className="field w-full"
          placeholder="I study…, I like…, I'm visiting…"
        />
        <button className="btn-primary w-full" onClick={generate} disabled={busy || !facts.trim()}>
          {busy ? "Writing your phrases…" : items.length ? "Update my phrases" : "Create my phrases"}
        </button>
        {error && <p className="text-center text-sm text-bad">{error}</p>}
        {items.length > 0 && (
          <p className="text-xs text-muted">Updating replaces the phrases you haven&rsquo;t learned yet; learned ones stay.</p>
        )}
      </section>

      {items.length > 0 && (
        <section className="card space-y-3">
          <h2 className="font-semibold">Your phrases</h2>
          <ul className="divide-y divide-line">
            {items.map((i) => (
              <li key={i.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                <button className="shrink-0 rounded-full bg-tint" onClick={() => void playSpanish(i.es, "MX")} aria-label="Play">🔊</button>
                <div className="flex-1">
                  <p className="font-semibold">{i.es}</p>
                  <p className="text-sm text-muted">{i.en}</p>
                </div>
                {i.learned ? (
                  <span className="shrink-0 text-xs font-semibold text-good">learned</span>
                ) : (
                  <button className="shrink-0 rounded-full text-muted hover:bg-bad/10 hover:text-bad" onClick={() => remove(i.id)} aria-label="Remove phrase">
                    ✕
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
