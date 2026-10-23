export type Region = "neutral" | "MX" | "CO";

export interface Item {
  id: string;
  es: string;
  en: string | null;
  example_es: string | null;
  topic: string;
  known: boolean;
  is_chunk: boolean;
  region: Region;
  mx_equivalent: string | null;
  notes: string | null;
  // Slang and strongly regional expressions: he learns to understand them, never has to say them.
  understand_only: boolean;
}

export interface Unit {
  number: number;
  title: string;
  goal: string | null;
  week: number;
  item_ids: string[];
  milestone_roleplay: string | null;
}

export interface CoursePlan {
  version: number;
  current_unit: number;
  units: Unit[];
  week3_roleplays: string[];
}

export type ExerciseType = "flashcard_es_en" | "flashcard_en_es" | "listen_repeat" | "speak_en_es" | "build_sentence";

export interface Exercise {
  type: ExerciseType;
  item: Item;
  isNew: boolean;
  useExample?: boolean; // speak the example sentence instead of the bare word
  sayText?: string | null; // planner-written Spanish to speak instead of the item
  sayTextEn?: string | null; // its English (for "say it in Spanish" and "build the sentence")
  distractors?: string[]; // extra word tiles for "build the sentence"
  hint?: string | null;
}

export interface Lesson {
  sessionId: number;
  unit: { number: number; title: string; goal: string | null };
  exercises: Exercise[];
  counts: { review: number; new: number };
  focus: string | null;
  plannedBy: "ai" | "rules";
  roleplay?: LessonRoleplay | null;
}

// A role-play at the end of the lesson (what the client needs to show it).
export interface LessonRoleplay {
  sceneId: string;
  kind: "short" | "milestone";
  mode: "guided" | "free"; // first meeting of a scene is guided (pick replies), later ones free
  maxTurns: number;
  title: string;
  goal: string;
  persona: { name: string; voice: string; region: "MX" | "CO" };
}

export type Grade = "again" | "hard" | "good" | "easy";

export interface PhonemeScore {
  phoneme: string; // IPA
  letters?: string; // spelling that produced it, e.g. "ll"
  score: number;
}

export interface WordScore {
  word: string;
  score: number;
  errorType: string; // None | Mispronunciation | Omission | Insertion | ...
  phonemes: PhonemeScore[];
}

export interface PronunciationResult {
  recognized: string;
  pronScore: number;
  accuracy: number;
  fluency: number;
  completeness: number;
  words: WordScore[];
}

export interface AttemptInput {
  sessionId: number;
  itemId: string;
  exercise: ExerciseType;
  grade: Grade;
  pron?: PronunciationResult | null;
}
