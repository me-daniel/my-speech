"use client";
import { useState } from "react";

// 🚩 on generated Spanish: "this looks odd". Logged for the session review.
export function FlagButton(props: { source: string; text: string; context?: string; sessionId?: number; roleplayId?: number }) {
  const [flagged, setFlagged] = useState(false);
  return (
    <button
      type="button"
      disabled={flagged}
      title="This looks wrong or unnatural"
      aria-label="Flag as wrong or unnatural"
      className={`text-sm ${flagged ? "text-muted" : "opacity-60 hover:opacity-100"}`}
      onClick={async () => {
        setFlagged(true);
        await fetch("/api/flag", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(props) });
      }}
    >
      {flagged ? "🚩 flagged" : "🚩"}
    </button>
  );
}
