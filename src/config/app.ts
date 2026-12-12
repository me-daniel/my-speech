// Single place for model, provider and tuning choices (plan §2: swap models without code changes).

export const MODELS = {
  // Role-play personas. Benchmarks 2026-09-29 (npm run bench:roleplay, 16 calls each, full reply):
  //   DeepSeek V4.1 Flash @ Makora, reasoning off: 0.5 s / p90 1.0 s, 0 QA flags, natural ·
  //   Gemini 3.8 Flash low 2.0 / 2.4 s, warmest · GPT-Luna low 1.1 / 1.3 s, flatter ·
  //   Sonnet 5.5 low 1.7 / 4.2 s · Inkling@Together 0.7 / 1.7 s but 8/16 lines flagged (e.g. Memo "amiga").
  //   DeepSeek with reasoning (low) was 2–5× slower and no better.
  //   2026-11-03 (2 runs × 32 calls, reasoning off): DeepSeek V4.1 Flash 1017 @ Together 0.5 / 0.7–0.8 s, 1/64 flags ·
  //   @ Makora (V4.1 Flash, the previous choice) 0.8 / 1.1–1.4 s · Mercury 3 0.6 / 0.8 s but invents names (Memo's friend "Ana").
  conversation: {
    slug: "deepseek/deepseek-v4.1-flash-1017",
    reasoning: { enabled: false },
    provider: { only: ["together"], allow_fallbacks: false },
  },
  // Tried in order when the persona model fails or takes over 5 s: the same model on another provider
  // (the endpoint tag pins the regular endpoint, not the US in-region one; Wafer skipped: 6/32 rate-limited on 2026-11-03), then a different model on different infrastructure.
  conversationFallbacks: [
    { slug: "deepseek/deepseek-v4.1-flash-1017", reasoning: { enabled: false }, provider: { only: ["inference-net/fp8"], allow_fallbacks: false } },
    { slug: "inception/mercury-3", reasoning: { enabled: false } },
  ],
  // Feedback card after a scene: judgment matters more than speed; tested with Gemini.
  roleplayFeedback: { slug: "google/gemini-3.8-flash", reasoning: { effort: "low" } },
  // Small course adjustments after each lesson → writes next_lesson (JSON).
  // Benchmark 2026-09-28 (npm run bench:planner, full request→answer time, reasoning low):
  //   Gemini 3.8 Flash 6.3 s $0.005 · Opus 5.5 11.8 s $0.033 (richest sentences) · GPT-6 Astra 21.7 s $0.063 · MiMo-V2.6-Pro 73 s.
  // Gemini is the one reliably ready while he reads the results screen.
  // Re-plans the very next lesson on the spot, only after feedback or a bad lesson → must be fast.
  quickPlanner: { slug: "google/gemini-3.8-flash", reasoning: { effort: "low" } },
  // Plans the lesson after next in the background (a whole lesson's time) → speed doesn't matter.
  // Opus 5.5 low writes richer sentences (~$0.03/lesson vs ~$0.005) once the OpenRouter budget allows.
  aheadPlanner: { slug: "google/gemini-3.8-flash", reasoning: { effort: "low" } },
  // Second opinion when the rules mark a flashcard answer wrong (synonyms, slang, ser/estar near misses).
  // Test 2026-09-28, 8 cases: Gemini low 8/8, 2.2 s median; Inkling Small timed out on every request.
  answerJudge: { slug: "google/gemini-3.8-flash", reasoning: { effort: "low" } },
  // Checks generated Spanish (planner sentences, role-play lines) for errors a beginner can't spot.
  qa: { slug: "google/gemini-3.8-flash", reasoning: { effort: "low" } },
  // ❓ word-by-word translations. Test 2026-09-29 (4 sentences × 2): GPT-6 Luna, reasoning none: 1.8 s median,
  //   2.4 s max, $0.00009 (with reasoning low: 3.5 s) · Gemini 3.8 Flash low 2.8 s, $0.0012 ·
  //   Gemini 3.5 Flash-Lite 1.4 s but errors ("con ella" → "with it"). Use current model generations only.
  translator: { slug: "openai/gpt-6-luna", reasoning: { effort: "none" } },
  // Writes his personal "About me" phrases: quality matters, runs rarely.
  aboutMe: { slug: "google/gemini-3.8-flash", reasoning: { effort: "low" } },
  // Scene warm-up phrases + guided dialogue, generated in the background during the lesson.
  scenePrep: { slug: "google/gemini-3.8-flash", reasoning: { effort: "low" } },
  // Role-play helper (suggest an answer): must be quick.
  helper: { slug: "google/gemini-3.8-flash", reasoning: { effort: "low" } },
  // Speech-to-text for his spoken answers and role-play turns (Azure only as fallback; it still scores pronunciation).
  // Tests 2026-10-17: sentences (German-accented + Mexican voice) 0.5 s, 0/66 words wrong vs Azure 1.0 s, 16/66;
  //   single-word answers 0.43 s, 17/22 accented answers exact vs Azure 0.54 s, 13/22. ElevenLabs Scribe v2 was close.
  transcriber: { slug: "microsoft/mai-transcribe-2", reasoning: null },
  // Reviews a session afterwards and makes at most 2 small changes to the prompt notes.
  reviewer: { slug: "anthropic/claude-opus-5.5", reasoning: { effort: "medium" } },
  // Deep restructuring → owns learner_profile + course_plan (JSON).
  deepPlanner: { slug: "anthropic/claude-opus-5.5", reasoning: { effort: "medium" } },
} as const;

export const AZURE = {
  pronunciationLocale: "es-MX", // es-CO isn't offered for pronunciation assessment; CO items are scored as es-MX.
  voices: {
    MX: ["es-MX-DaliaNeural", "es-MX-JorgeNeural"],
    CO: ["es-CO-SalomeNeural", "es-CO-GonzaloNeural"],
  },
};

export const SRS = {
  pronRequeueBelow: 70, // a spoken item under this score is re-queued even if "correct"
  startEase: 2.5,
  minEase: 1.3,
  requeueMinutes: 10,
  // Learning steps in minutes; short because the course is a 2–3 week sprint.
  steps: [10, 60, 240, 24 * 60],
  knownFirstIntervalMinutes: 24 * 60,
};

export const LESSON = {
  items: 8, // distinct words/chunks per lesson (~5–8 minutes)
  reviewShare: 0.6, // 60% review, 40% new (Astra may shift this later)
  newPerLessonMax: 4,
  knownPerLessonMax: 2, // already-known words mixed in as light review
  // Re-plan the next lesson on the spot (instead of using the plan made ahead) when a lesson goes this badly.
  replanBelowAccuracy: 0.6,
  replanBelowPron: 50,
  missedToAddMax: 3, // items missed last lesson that get added to a plan made ahead
};

// Trip date for the countdown on the home screen.
export const TRIP_DATE = "2027-03-15";

// Plan §9. When true, OpenRouter only routes to providers that don't collect/train on data
// (some models then have no provider). Off for now; may become a switch in the app.
export const PRIVACY = { denyDataCollection: false };
