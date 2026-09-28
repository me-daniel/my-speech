import { azureConfigured } from "@/lib/azure";
import { startLesson } from "@/lib/planner/quick";

// Starts a new lesson session (the AI-planned one if ready, otherwise rule-based).
export async function POST() {
  return Response.json({ ...(await startLesson()), azure: azureConfigured });
}
