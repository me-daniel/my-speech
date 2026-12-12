import Link from "next/link";
import { connection } from "next/server";
import { getDb } from "@/lib/db";
import { listNotes } from "@/lib/review";
import { NoteToggle } from "./NoteToggle";

type Row = Record<string, unknown>;

// What the session reviews changed in the prompts, and why. Everything can be undone.
export default async function NotesPage() {
  await connection();
  const notes = listNotes();
  const active = notes.filter((n) => !n.removed_at);
  const removed = notes.filter((n) => n.removed_at).slice(0, 10);
  const db = getDb();
  const reviews = db
    .prepare("SELECT created_at, problems, cost FROM planner_runs WHERE kind = 'review' ORDER BY id DESC LIMIT 5")
    .all() as Row[];
  const qa = db.prepare("SELECT source, text, issue, fix FROM qa_flags ORDER BY id DESC LIMIT 8").all() as Row[];
  const { pitfalls } = db.prepare("SELECT COUNT(*) AS pitfalls FROM pitfalls").get() as { pitfalls: number };
  const date = (s: unknown) => new Date(String(s)).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  return (
    <div className="flex flex-1 flex-col gap-5">
      <header className="flex items-center gap-3">
        <Link href="/" className="icon-link" aria-label="Home">←</Link>
        <h1 className="page-title">Prompt notes</h1>
      </header>
      <p className="text-[0.9375rem] leading-relaxed text-muted">
        After role-plays and lessons with a problem, Opus reviews the session and may change up to 2 of these notes. The fixed
        language rules aren&rsquo;t touched.
      </p>

      <section className="card space-y-3">
        <h2 className="font-semibold">Active ({active.length}/8)</h2>
        {active.length === 0 && <p className="text-sm text-muted">No notes yet.</p>}
        {active.map((n) => (
          <div key={n.id} className="space-y-1 border-t border-line pt-3 first-of-type:border-0 first-of-type:pt-0">
            <p>
              <span className="mr-2 rounded-md bg-tint px-2 py-1 text-xs font-semibold text-accent">{n.target}</span>
              {n.text}
            </p>
            <p className="text-sm text-muted">Why: {n.reason}</p>
            {n.evidence && <p className="text-sm italic text-muted">“{n.evidence}”</p>}
            <div className="flex items-center justify-between text-xs tabular-nums text-muted">
              <span>{date(n.created_at)}</span>
              <NoteToggle id={n.id} removed={false} />
            </div>
          </div>
        ))}
      </section>

      {removed.length > 0 && (
        <section className="card space-y-2">
          <h2 className="font-semibold">Removed</h2>
          {removed.map((n) => (
            <div key={n.id} className="flex items-start justify-between gap-3 text-sm text-muted">
              <p className="line-through">{n.text}</p>
              <NoteToggle id={n.id} removed />
            </div>
          ))}
        </section>
      )}

      <section className="card space-y-2">
        <h2 className="font-semibold">Recent reviews</h2>
        {reviews.length === 0 && <p className="text-sm text-muted">None yet.</p>}
        {reviews.map((r, i) => (
          <p key={i} className="text-sm">
            <span className="text-muted">{date(r.created_at)} · </span>
            {String(r.problems ?? "")}
          </p>
        ))}
      </section>

      <section className="card space-y-2">
        <h2 className="font-semibold">Latest quality flags</h2>
        {qa.length === 0 && <p className="text-sm text-muted">None yet.</p>}
        {qa.map((r, i) => (
          <p key={i} className="text-sm">
            <span className="text-muted">[{String(r.source)}]</span> “{String(r.text)}” – {String(r.issue)}
            {r.fix ? <> → <span className="font-semibold">{String(r.fix)}</span></> : null}
          </p>
        ))}
        <p className="text-xs text-muted">{pitfalls} pitfall test cases collected from real sessions.</p>
      </section>
    </div>
  );
}
