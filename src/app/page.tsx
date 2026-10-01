import Link from "next/link";
import { connection } from "next/server";
import { azureConfigured } from "@/lib/azure";
import { overview } from "@/lib/lesson";

export default async function Home() {
  await connection(); // SQLite reads are synchronous; keep this page out of prerendering.
  const o = overview();

  return (
    <div className="flex flex-1 flex-col gap-5">
      <header className="flex items-baseline justify-between">
        <h1 className="text-2xl font-bold">¡Hola, Daniel!</h1>
        <span className="text-sm text-muted">🇲🇽 {o.daysToTrip} days to Guadalajara</span>
      </header>

      {!azureConfigured && (
        <p className="rounded-xl border border-warn/40 bg-warn/10 p-3 text-sm">
          Azure Speech isn’t configured, so audio uses your browser’s voice and there’s no pronunciation scoring. Add
          keys to <code>.env.local</code>.
        </p>
      )}

      <section className="card space-y-4">
        <div>
          <p className="text-sm text-muted">Unit {o.currentUnit.number}</p>
          <h2 className="text-xl font-semibold">{o.currentUnit.title}</h2>
          {o.currentUnit.goal && <p className="mt-1 text-sm text-muted">Goal: {o.currentUnit.goal}</p>}
        </div>
        <div className="flex gap-6 text-sm">
          <span>
            <strong className="text-lg">{o.due}</strong> due for review
          </span>
          <span>
            <strong className="text-lg">{o.lessonsToday}</strong>/10 lessons today
          </span>
        </div>
        <Link href="/lesson" className="btn-primary block text-center">
          Start lesson
        </Link>
      </section>

      {(o.weakSounds.length > 0 || o.weakItems.length > 0) && (
        <section className="card space-y-3">
          <h2 className="font-semibold">Focus areas</h2>
          {o.weakSounds.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {o.weakSounds.map((s) => (
                <span key={s.phoneme} className="rounded-md border border-line px-2 py-1 font-mono text-sm">
                  /{s.phoneme}/ {s.score}
                </span>
              ))}
            </div>
          )}
          {o.weakItems.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {o.weakItems.map((w) => (
                <span key={w.es} className="rounded-md border border-line px-2 py-1 text-sm">
                  {w.es} <span className="text-bad">{w.score}</span>
                </span>
              ))}
            </div>
          )}
        </section>
      )}

      <section className="card space-y-3">
        <h2 className="font-semibold">Course</h2>
        <ol className="space-y-2.5">
          {o.units.map((u) => (
            <li key={u.number} className={u.number === o.currentUnit.number ? "" : "opacity-70"}>
              <div className="flex justify-between text-sm">
                <span>
                  {u.number}. {u.title}
                </span>
                <span className="text-muted">
                  {u.learned}/{u.total}
                </span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-line">
                <div className="h-full rounded-full bg-accent" style={{ width: `${(u.learned / u.total) * 100}%` }} />
              </div>
            </li>
          ))}
        </ol>
            </section>

      <Link href="/me" className="card block text-center font-medium">
        🙋 About me – your own small-talk phrases
      </Link>

      <Link href="/notes" className="text-center text-sm text-muted underline">
        Prompt notes &amp; quality checks
      </Link>
    </div>
  );
}
