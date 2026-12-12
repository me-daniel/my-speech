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
      className="inline-flex items-center justify-center gap-1.5 rounded-full align-middle text-sm text-clay hover:bg-clay/10"
      onClick={async () => {
        setFlagged(true);
        await fetch("/api/flag", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(props) });
      }}
    >
      <svg aria-hidden="true" className={`line-icon ${flagged ? "fill-current" : ""}`} viewBox="0 0 24 24">
        <path d="M5 21V4c5-4 9 4 15 0v10c-6 4-10-4-15 0" />
      </svg>
      {flagged && "flagged"}
    </button>
  );
}
