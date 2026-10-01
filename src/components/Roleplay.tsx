"use client";
import { useEffect, useRef, useState } from "react";
import { playSpanish, stopAudio } from "@/lib/audio";
import { startRecording, type Recording } from "@/lib/recorder";
import type { RoleplayFeedback, Suggestion } from "@/lib/roleplay";
import type { LessonRoleplay } from "@/lib/types";
import { FlagButton } from "./FlagButton";
import { GlossView } from "./TranslateButton";
import type { Gloss } from "@/lib/glossPrompt";
import { scoreColor } from "./ListenRepeat";

interface Bubble {
  who: "persona" | "daniel";
  text: string;
  gloss?: Gloss | null; // word-by-word meaning, once asked for (null = unavailable)
}

type Phase = "starting" | "yourTurn" | "recording" | "sending" | "done" | "loadingFeedback" | "feedback";

export function Roleplay({
  sessionId,
  spec,
  azure,
  onDone,
}: {
  sessionId: number;
  spec: LessonRoleplay;
  azure: boolean;
  onDone: () => void;
}) {
  const [roleplayId, setRoleplayId] = useState<number | null>(null);
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [phase, setPhase] = useState<Phase>("starting");
  const [typing, setTyping] = useState(!azure);
  const [draft, setDraft] = useState("");
  // Answer suggestions: fetched as soon as the persona's line arrives, shown after 5 s of silence (or on 💡).
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>(null);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const turn = useRef(0); // bumps with every persona line, so late fetches/timers for old lines are ignored
  const acted = useRef(false); // he started answering (recording or typing) for the current line
  const pauseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<RoleplayFeedback | null>(null);
  const rec = useRef<Recording | null>(null);
  const started = useRef(false);
  const bottom = useRef<HTMLDivElement>(null);
  const { persona } = spec;
  const say = (text: string, slow = false) => void playSpanish(text, persona.region, slow, false, persona.voice);

  const SUGGEST_AFTER_MS = 5000;

  // A new persona line: play it, prefetch suggestions, and show them if he hasn't started 5 s after it ends.
  const personaSpoke = (line: string, id: number, done: boolean) => {
    const t = ++turn.current;
    acted.current = false;
    setSuggestions(null);
    setShowSuggestions(false);
    if (pauseTimer.current) clearTimeout(pauseTimer.current);
    if (!done) {
      void fetch("/api/roleplay/help", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "hint", roleplayId: id }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { suggestions: Suggestion[] } | null) => {
          if (turn.current === t) setSuggestions(d?.suggestions ?? []);
        })
        .catch(() => turn.current === t && setSuggestions([]));
    }
    void playSpanish(line, persona.region, false, true, persona.voice).then(() => {
      if (done || turn.current !== t) return;
      pauseTimer.current = setTimeout(() => {
        if (turn.current === t && !acted.current) setShowSuggestions(true);
      }, SUGGEST_AFTER_MS);
    });
  };

  const startedAnswering = () => {
    acted.current = true;
    if (pauseTimer.current) clearTimeout(pauseTimer.current);
  };

  const start = () => {
    setError(null);
    setPhase("starting");
    void fetch("/api/roleplay/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, sceneId: spec.sceneId, kind: spec.kind, maxTurns: spec.maxTurns }),
    })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(({ roleplayId, line }: { roleplayId: number; line: string }) => {
        setRoleplayId(roleplayId);
        setBubbles([{ who: "persona", text: line }]);
        setPhase("yourTurn");
        personaSpoke(line, roleplayId, false);
      })
      .catch(() => setError("Couldn't start the scene."));
  };

  useEffect(() => {
    if (started.current) return; // the scene is created once, even if the effect runs twice in dev
    started.current = true;
    start();
    return () => {
      stopAudio();
      rec.current?.cancel();
      if (pauseTimer.current) clearTimeout(pauseTimer.current);
    };
    // Runs once per role-play.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [bubbles, phase, showSuggestions, suggestions]);

  const send = async (body: FormData) => {
    setPhase("sending");
    setShowSuggestions(false);
    setError(null);
    body.append("roleplayId", String(roleplayId));
    const res = await fetch("/api/roleplay/turn", { method: "POST", body });
    if (!res.ok) {
      setError(res.status === 422 ? "Didn't catch that – try again or type it." : "No reply – try again.");
      setPhase("yourTurn");
      return;
    }
    const { you, line, done } = (await res.json()) as { you: string; line: string; done: boolean };
    setBubbles((b) => [...b, { who: "daniel", text: you }, { who: "persona", text: line }]);
    setPhase(done ? "done" : "yourTurn");
    personaSpoke(line, roleplayId!, done);
  };

  const record = async () => {
    startedAnswering();
    stopAudio();
    setError(null);
    try {
      rec.current = await startRecording({ onSilence: () => void stopAndSend() });
      setPhase("recording");
    } catch {
      setError("Microphone not available – type your answer instead.");
      setTyping(true);
    }
  };

  const stopAndSend = async () => {
    const r = rec.current;
    rec.current = null;
    if (!r) return;
    const wav = await r.stop();
    const form = new FormData();
    form.append("audio", wav, "turn.wav");
    await send(form);
  };

  const sendText = async () => {
    if (!draft.trim()) return;
    const form = new FormData();
    form.append("text", draft.trim());
    setDraft("");
    await send(form);
  };

  const translate = async (i: number) => {
    const res = await fetch("/api/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: bubbles[i].text }),
    }).catch(() => null);
    const gloss = res?.ok ? ((await res.json()) as Gloss) : null;
    setBubbles((b) => b.map((x, j) => (j === i ? { ...x, gloss } : x)));
  };

  // 💡: show the (already requested) suggestions right away.
  const askHint = () => {
    if (pauseTimer.current) clearTimeout(pauseTimer.current);
    setShowSuggestions(true);
  };

  const showFeedback = async () => {
    setPhase("loadingFeedback");
    const res = await fetch("/api/roleplay/finish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roleplayId }),
    });
    if (res.ok) {
      setFeedback(await res.json());
      setPhase("feedback");
    } else onDone();
  };

  if (phase === "feedback" && feedback) return <FeedbackCard feedback={feedback} persona={persona.name} onDone={onDone} />;

  return (
    <div className="flex flex-1 flex-col gap-4">
      <header className="text-center">
        <p className="text-sm font-medium uppercase tracking-wide text-muted">
          {spec.kind === "milestone" ? "🏁 Milestone scene" : "🎭 Role-play"} · {spec.title}
        </p>
        <p className="mt-1 text-sm">🎯 {spec.goal}</p>
        <button className="mt-1 text-xs text-muted underline" onClick={onDone}>
          Skip scene
        </button>
      </header>

      <div className="flex flex-1 flex-col gap-3">
        {bubbles.map((b, i) =>
          b.who === "persona" ? (
            <div key={i} className="card max-w-[85%] self-start space-y-2 p-4">
              <p className="text-xs font-semibold text-muted">{persona.name}</p>
              <p className="text-lg">{b.text}</p>
              {b.gloss && <GlossView gloss={b.gloss} align="start" />}
              {b.gloss === null && <p className="text-sm text-muted">(translation unavailable)</p>}
              <div className="flex items-center gap-3 text-sm">
                <button onClick={() => say(b.text)} aria-label="Play again">🔊</button>
                <button onClick={() => say(b.text, true)} aria-label="Play slowly">🐢</button>
                {b.gloss === undefined && (
                  <button onClick={() => translate(i)} aria-label="What does it mean?">
                    ❓
                  </button>
                )}
                <FlagButton source="roleplay" text={b.text} context={`${persona.name} in "${spec.title}"`} sessionId={sessionId} roleplayId={roleplayId ?? undefined} />
              </div>
            </div>
          ) : (
            <div key={i} className="max-w-[85%] self-end rounded-2xl bg-accent px-4 py-3 text-lg text-on-accent">
              {b.text}
            </div>
          ),
        )}
        {phase === "starting" && !error && <p className="animate-pulse text-muted">{persona.name} is coming over…</p>}
        {phase === "sending" && <p className="animate-pulse text-muted">{persona.name} is answering…</p>}
        {showSuggestions && phase === "yourTurn" && (
          <div className="space-y-2 rounded-xl border border-dashed border-line p-3 text-sm">
            <p className="text-xs text-muted">💡 You could say…</p>
            {suggestions === null ? (
              <p className="animate-pulse text-muted">Thinking of something you could say…</p>
            ) : suggestions.length === 0 ? (
              <p className="text-muted">No suggestion right now – try anything simple!</p>
            ) : (
              suggestions.map((sg, i) => (
                <div key={i}>
                  <p>
                    <span className="font-semibold">{sg.es}</span>{" "}
                    <button onClick={() => void playSpanish(sg.es, "MX")} aria-label="Play suggestion">🔊</button>
                  </p>
                  <p className="text-muted">{sg.en}</p>
                </div>
              ))
            )}
          </div>
        )}
        {error && <p className="text-center text-sm text-bad">{error}</p>}
        {error && phase === "starting" && (
          <div className="grid grid-cols-2 gap-2">
            <button className="btn-secondary" onClick={start}>
              Try again
            </button>
            <button className="btn-secondary" onClick={onDone}>
              Skip scene
            </button>
          </div>
        )}
        <div ref={bottom} />
      </div>

      <div className="sticky bottom-0 space-y-2 bg-background pt-2">
        {phase === "done" || phase === "loadingFeedback" ? (
          <button className="btn-primary w-full" onClick={showFeedback} disabled={phase === "loadingFeedback"}>
            {phase === "loadingFeedback" ? "Preparing feedback…" : "See feedback"}
          </button>
        ) : typing ? (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void sendText();
            }}
          >
            <input
              value={draft}
              onChange={(e) => {
                startedAnswering();
                setDraft(e.target.value);
              }}
              placeholder="Escribe tu respuesta…"
              lang="es"
              autoCapitalize="off"
              autoCorrect="off"
              disabled={phase !== "yourTurn"}
              className="min-w-0 flex-1 rounded-xl border border-line bg-surface px-4 py-3 text-lg"
            />
            <button className="btn-primary px-4 py-2.5 text-base" disabled={phase !== "yourTurn" || !draft.trim()}>
              Send
            </button>
          </form>
        ) : phase === "recording" ? (
          <button className="btn-recording w-full" onClick={stopAndSend}>
            ⏹ Listening… (stops when you pause)
          </button>
        ) : (
          <button className="btn-primary w-full" onClick={record} disabled={phase !== "yourTurn"}>
            🎙️ Answer
          </button>
        )}
        {phase !== "done" && phase !== "loadingFeedback" && (
          <div className="flex justify-between text-sm">
            <button className="text-muted underline" onClick={askHint} disabled={phase !== "yourTurn" || showSuggestions}>
              💡 What could I say?
            </button>
            {azure && (
              <button className="text-muted underline" onClick={() => setTyping(!typing)}>
                {typing ? "🎙️ Speak instead" : "⌨️ Type instead"}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function FeedbackCard({ feedback: f, persona, onDone }: { feedback: RoleplayFeedback; persona: string; onDone: () => void }) {
  return (
    <div className="flex flex-1 flex-col gap-4">
      <h1 className="text-center text-2xl font-bold">¡Bien hecho!</h1>
      {f.well && <section className="card"><p>👍 {f.well}</p></section>}
      {f.fixes.length > 0 && (
        <section className="card space-y-3">
          <h2 className="font-semibold">Say it even better</h2>
          {f.fixes.map((x, i) => (
            <div key={i} className="space-y-0.5">
              <p className="text-bad line-through decoration-1">{x.said}</p>
              <p className="font-semibold text-good">{x.better}</p>
              <p className="text-sm text-muted">{x.why}</p>
            </div>
          ))}
        </section>
      )}
      {f.takeaway && <section className="card"><p>⭐ {f.takeaway}</p></section>}
      {(f.pronScore !== null || f.weakWords.length > 0) && (
        <section className="card space-y-2">
          <h2 className="font-semibold">
            Pronunciation {f.pronScore !== null && <span className={scoreColor(f.pronScore)}>{f.pronScore}</span>}
          </h2>
          {f.weakWords.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {f.weakWords.map((w, i) => (
                <li key={i} className="rounded-md border border-line px-2 py-1 text-sm">
                  {w.word} <span className={scoreColor(w.score)}>{w.score}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {f.personaNotes.length > 0 && (
        <section className="card space-y-2 text-sm">
          <h2 className="font-semibold">Note on {persona}&rsquo;s Spanish</h2>
          {f.personaNotes.map((n, i) => (
            <p key={i}>
              “{n.text}” – {n.issue}
              {n.fix && <> Better: <span className="font-semibold">{n.fix}</span></>}
            </p>
          ))}
        </section>
      )}
      {f.newWords.length > 0 && (
        <p className="text-center text-sm text-muted">New words from this scene coming up in your lessons: {f.newWords.join(", ")}</p>
      )}
      <button className="btn-primary mt-auto w-full" onClick={onDone}>
        Continue
      </button>
    </div>
  );
}
