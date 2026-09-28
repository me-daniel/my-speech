"use client";
import { useRouter } from "next/navigation";

export function NoteToggle({ id, removed }: { id: number; removed: boolean }) {
  const router = useRouter();
  return (
    <button
      className="text-sm text-muted underline"
      onClick={async () => {
        await fetch("/api/notes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, removed: !removed }) });
        router.refresh();
      }}
    >
      {removed ? "Restore" : "Undo"}
    </button>
  );
}
