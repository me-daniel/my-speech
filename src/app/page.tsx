import Link from "next/link";
import { connection } from "next/server";
import { Guadalajara } from "@/components/Guadalajara";
import { LEARNER_NAME } from "@/config/learner";
import { azureConfigured } from "@/lib/azure";
import { overview } from "@/lib/lesson";

export default async function Home() {
  await connection(); // SQLite reads are synchronous; keep this page out of prerendering.
  const o = overview();

  return (
    <div className="home">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title flex items-center gap-3">
          <svg aria-hidden="true" viewBox="0 0 40 40" className="size-[1em] text-clay" fill="currentColor">
            <path d="m20 0 3.1 8.4L30 2.7l-1.5 8.8 8.8-1.5-5.7 6.9L40 20l-8.4 3.1 5.7 6.9-8.8-1.5 1.5 8.8-6.9-5.7L20 40l-3.1-8.4-6.9 5.7 1.5-8.8L2.7 30l5.7-6.9L0 20l8.4-3.1L2.7 10l8.8 1.5L10 2.7l6.9 5.7Z" />
            <circle cx="20" cy="20" r="7" fill="#ffca64" />
          </svg>
          ¡Hola, {LEARNER_NAME}!
        </h1>
        {o.daysToTrip > 0 && (
          <span className="rounded-full bg-tint px-3 py-1.5 text-sm font-medium text-accent">
            🇲🇽 {o.daysToTrip} days to Guadalajara
          </span>
        )}
      </header>

      <div className="space-y-5">
        <section className="unit-card">
          <div className="unit-heading">
            <Guadalajara />
            <div className="relative">
              <p className="eyebrow flex items-center gap-2 text-gold">
                <span className="h-0.5 w-6 bg-current" />
                Unit {o.currentUnit.number}
              </p>
              <h2 className="mt-2 text-balance">{o.currentUnit.title}</h2>
            </div>
          </div>
          {o.currentUnit.goal && <p className="unit-goal">Goal: {o.currentUnit.goal}</p>}
          <div className="unit-stats">
            <div>
              <svg aria-hidden="true" className="line-icon" viewBox="0 0 24 24">
                <path d="M3 5v5h5M3.5 10a9 9 0 1 1 .7 6M12 7v5l3 2" />
              </svg>
              <p>
                <strong>{o.due}</strong> due for review
              </p>
            </div>
            <div>
              <svg aria-hidden="true" className="line-icon -rotate-90" viewBox="0 0 24 24">
                <circle cx="12" cy="12" r="9" stroke="white" strokeOpacity=".24" />
                <circle cx="12" cy="12" r="9" pathLength="10" strokeDasharray={`${o.lessonsToday} 10`} strokeLinecap="butt" />
              </svg>
              <p>
                <strong>
                  {o.lessonsToday}<span>/10</span>
                </strong>{" "}
                lessons today
              </p>
            </div>
          </div>
          <Link href="/lesson" className="btn-primary w-full">
            Start lesson
            <svg aria-hidden="true" className="line-icon" viewBox="0 0 24 24">
              <path d="M4 12h16m-7-7 7 7-7 7" />
            </svg>
          </Link>
        </section>

        {!azureConfigured && (
          <p className="rounded-2xl border border-warn/30 bg-warn/5 px-4 py-3 text-sm leading-relaxed">
            Azure Speech isn’t configured, so audio uses your browser’s voice and there’s no pronunciation scoring. Add
            keys to <code>.env.local</code>.
          </p>
        )}

        {(o.weakSounds.length > 0 || o.weakItems.length > 0) && (
          <section className="card space-y-3">
            <h2 className="section-title">
              <svg aria-hidden="true" className="line-icon" viewBox="0 0 24 24">
                <circle cx="12" cy="12" r="9" />
                <circle cx="12" cy="12" r="5" />
                <circle cx="12" cy="12" r="1" />
              </svg>
              Focus areas
            </h2>
            {o.weakSounds.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {o.weakSounds.map((s) => (
                  <span key={s.phoneme} className="score-chip">
                    <span className="font-mono">/{s.phoneme}/</span> <strong>{s.score}</strong>
                  </span>
                ))}
              </div>
            )}
            {o.weakItems.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {o.weakItems.map((w) => (
                  <span key={w.es} className="score-chip">
                    {w.es} <strong className="text-clay">{w.score}</strong>
                  </span>
                ))}
              </div>
            )}
          </section>
        )}
      </div>

      <section className="card course">
        <h2 className="section-title">
          <svg aria-hidden="true" className="line-icon" viewBox="0 0 24 24">
            <path d="M12 6c-3-2-6-2-10-1v14c4-1 7-1 10 1 3-2 6-2 10-1V5c-4-1-7-1-10 1Zm0 0v14" />
          </svg>
          Course
        </h2>
        <ol>
          {o.units.map((u) => (
            <li key={u.number} className={u.number === o.currentUnit.number ? "current-unit" : ""}>
              <span className="unit-number">{u.number}</span>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-semibold">{u.title}</span>
                  <span className="shrink-0 text-sm tabular-nums text-muted">
                    {u.learned}/{u.total}
                  </span>
                </div>
                <div className="progress-track mt-2">
                  <div style={{ width: `${(u.learned / u.total) * 100}%` }} />
                </div>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <nav className="home-links">
        <Link href="/me">
          <svg aria-hidden="true" className="line-icon" viewBox="0 0 24 24">
            <circle cx="12" cy="7" r="4" />
            <path d="M4 21v-1a8 6 0 0 1 16 0v1" />
          </svg>
          About me – your own small-talk phrases
        </Link>
        <Link href="/notes">
          <svg aria-hidden="true" className="line-icon" viewBox="0 0 24 24">
            <rect x="5" y="3" width="15" height="18" rx="2" />
            <path d="M3 8h4m-4 8h4m3-8h6m-6 4h4" />
          </svg>
          Prompt notes &amp; quality checks
        </Link>
      </nav>
    </div>
  );
}
