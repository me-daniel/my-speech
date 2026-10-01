"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { BuildSentence } from "@/components/BuildSentence";
import { Flashcard } from "@/components/Flashcard";
import { ListenRepeat, scoreColor } from "@/components/ListenRepeat";
import { SceneFlow } from "@/components/SceneFlow";
import type { LessonSummary } from "@/lib/lesson";
import type { Exercise, Grade, Lesson, PronunciationResult } from "@/lib/types";

type LessonResponse = Lesson & { azure: boolean };

const FEEDBACK_CHIPS = ["too easy", "too hard", "more slang", "more food words", "more speaking", "slower audio"];

export function LessonRunner() {
  const [lesson, setLesson] = useState<LessonResponse | null>(null);
  const [queue, setQueue] = useState<Exercise[]>([]);
  const [index, setIndex] = useState(0);
  const [requeued, setRequeued] = useState<Set<string>>(new Set());
  const [summary, setSummary] = useState<LessonSummary | null>(null);
  // Set while the end-of-lesson role-play runs; the summary shows after it.
  const [roleplaySummary, setRoleplaySummary] = useState<LessonSummary | null>(null);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLesson(null);
    setSummary(null);
    setRoleplaySummary(null);
    setIndex(0);
    setRequeued(new Set());
    setFeedback("");
    const res = await fetch("/api/lesson", { method: "POST" });
    if (!res.ok) return setError("Couldn't build a lesson.");
    const data = (await res.json()) as LessonResponse;
    setLesson(data);
    setQueue(data.exercises);
  }, []);

  // Lesson creation opens a session, so it must run once, even when React runs effects twice in dev.
  const loaded = useRef(false);
  useEffect(() => {
    if (loaded.current) return;
    loaded.current = true;
    void load();
  }, [load]);

  const finish = async (fb: string | null) => {
    const res = await fetch("/api/lesson/finish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: lesson!.sessionId, feedback: fb }),
    });
    return (await res.json()) as LessonSummary;
  };

  const advance = async (q = queue) => {
    if (index + 1 < q.length) return setIndex(index + 1);
    // Finishing now starts planning the next lessons while the role-play (if any) runs.
    const s = await finish(null);
    if (lesson!.roleplay) setRoleplaySummary(s);
    else setSummary(s);
  };

  const record = async (ex: Exercise, grade: Grade, pron: PronunciationResult | null = null) => {
    await fetch("/api/attempt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: lesson!.sessionId, itemId: ex.item.id, exercise: ex.type, grade, pron, isNew: ex.isNew }),
    });
    // Missed items come back once at the end of the lesson.
    const k = `${ex.type}:${ex.item.id}`;
    let q = queue;
    if (grade === "again" && !requeued.has(k)) {
      setRequeued(new Set(requeued).add(k));
      q = [...queue, { ...ex, isNew: false }];
      setQueue(q);
    }
    await advance(q);
  };

  if (error) return <Centered>{error}</Centered>;
  if (!lesson) return <Centered>Preparing your lesson…</Centered>;

  if (roleplaySummary && lesson.roleplay) {
    return (
      <SceneFlow
        sessionId={lesson.sessionId}
        spec={lesson.roleplay}
        azure={lesson.azure}
        onDone={() => {
          setSummary(roleplaySummary);
          setRoleplaySummary(null);
        }}
      />
    );
  }

  if (summary) {
    return (
      <Summary
        summary={summary}
        feedback={feedback}
        setFeedback={setFeedback}
        onNext={async () => {
          if (feedback.trim()) await finish(feedback);
          await load();
        }}
        onHome={async () => {
          if (feedback.trim()) await finish(feedback);
        }}
      />
    );
  }

  if (!queue.length) {
    return (
      <Centered>
        <p>Nothing due right now and no new words left in this unit. 🎉</p>
        <Link href="/" className="btn-secondary mt-4 inline-block">Home</Link>
      </Centered>
    );
  }

  const ex = queue[index];
  return (
    <div className="flex flex-1 flex-col gap-4">
      <header className="flex items-center gap-3">
        <Link href="/" className="text-muted" aria-label="Quit lesson">✕</Link>
        <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-line">
          <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${(index / queue.length) * 100}%` }} />
        </div>
        <span className="text-sm text-muted">Unit {lesson.unit.number}</span>
      </header>
      {index === 0 && lesson.focus && <p className="text-center text-sm text-muted">🎯 {lesson.focus}</p>}
      {ex.type === "listen_repeat" ? (
        <ListenRepeat
          key={`${index}-${ex.item.id}`}
          exercise={ex}
          azure={lesson.azure}
          autoStart={index > 0 && queue[index - 1].isNew && queue[index - 1].item.id === ex.item.id}
          sessionId={lesson.sessionId}
          onDone={(g, pron) => record(ex, g, pron)}
          onSkip={() => advance()}
        />
      ) : ex.type === "build_sentence" && ex.sayText && ex.sayTextEn ? (
        <BuildSentence key={`${index}-${ex.item.id}`} exercise={ex} sessionId={lesson.sessionId} onDone={(g) => record(ex, g)} />
      ) : (
        <Flashcard
          key={`${index}-${ex.item.id}`}
          exercise={ex}
          azure={lesson.azure}
          sessionId={lesson.sessionId}
          onDone={(g, pron) => record(ex, g, pron ?? null)}
        />
      )}
    </div>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-1 flex-col items-center justify-center text-center text-muted">{children}</div>;
}

function Summary({
  summary,
  feedback,
  setFeedback,
  onNext,
  onHome,
}: {
  summary: LessonSummary;
  feedback: string;
  setFeedback: (s: string) => void;
  onNext: () => void;
  onHome: () => void;
}) {
  const toggleChip = (c: string) =>
    setFeedback(feedback.includes(c) ? feedback.replace(c, "").replace(/^[,\s]+|[,\s]+$/g, "") : feedback ? `${feedback}, ${c}` : c);
  return (
    <div className="flex flex-1 flex-col gap-5">
      <h1 className="text-center text-2xl font-bold">¡Lección terminada!</h1>
      <div className="card grid grid-cols-2 gap-2 text-center">
        <div>
          <div className="text-3xl font-bold">
            {summary.correct}/{summary.attempts}
          </div>
          <div className="text-xs text-muted">answered</div>
        </div>
        <div>
          <div className={`text-3xl font-bold ${summary.avgPron !== null ? scoreColor(summary.avgPron) : ""}`}>
            {summary.avgPron ?? "–"}
          </div>
          <div className="text-xs text-muted">pronunciation</div>
        </div>
      </div>

      {summary.weakWords.length > 0 && (
        <section className="card space-y-2">
          <h2 className="font-semibold">Words to work on</h2>
          <ul className="flex flex-wrap gap-2">
            {summary.weakWords.slice(0, 10).map((w, i) => (
              <li key={i} className="rounded-md border border-line px-2 py-1 text-sm">
                {w.word} <span className={scoreColor(w.score)}>{w.score}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {summary.weakSounds.length > 0 && (
        <section className="card space-y-2">
          <h2 className="font-semibold">Sounds to work on</h2>
          <ul className="flex flex-wrap gap-2">
            {summary.weakSounds.slice(0, 8).map((s) => (
              <li key={s.phoneme} className="rounded-md border border-line px-2 py-1 font-mono text-sm">
                /{s.phoneme}/ <span className={scoreColor(s.score)}>{s.score}</span>{" "}
                <span className="font-sans text-muted">as in {s.example}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card space-y-3">
        <h2 className="font-semibold">How was it? (optional)</h2>
        <div className="flex flex-wrap gap-2">
          {FEEDBACK_CHIPS.map((c) => (
            <button
              key={c}
              onClick={() => toggleChip(c)}
              className={`rounded-full border px-3 py-1 text-sm ${feedback.includes(c) ? "border-accent bg-accent text-on-accent" : "border-line"}`}
            >
              {c}
            </button>
          ))}
        </div>
        <textarea
          value={feedback}
          onChange={(e) => setFeedback(e.target.value)}
          placeholder="Anything else? e.g. “I need words for meeting her parents”"
          className="w-full rounded-lg border border-line bg-transparent p-3 text-sm"
          rows={2}
        />
      </section>

      <div className="mt-auto grid grid-cols-2 gap-2">
        <Link href="/" className="btn-secondary text-center" onClick={onHome}>
          Home
        </Link>
        <button className="btn-primary" onClick={onNext}>
          Next lesson
        </button>
      </div>
    </div>
  );
}
