import { after } from "next/server";
import { azureConfigured } from "@/lib/azure";
import { startLesson } from "@/lib/planner/quick";
import { prepareScene } from "@/lib/scenePrep";

// Starts a new lesson session (the AI-planned one if ready, otherwise rule-based).
export async function POST() {
  const lesson = await startLesson();
  // The scene's warm-up phrases (and guided dialogue) are prepared while he does the exercises.
  if (lesson.roleplay) {
    const prep = prepareScene(lesson.sessionId, lesson.roleplay.sceneId);
    after(() => prep);
  }
  return Response.json({ ...lesson, azure: azureConfigured });
}
