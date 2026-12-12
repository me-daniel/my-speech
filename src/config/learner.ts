// Who the app is for. Personal values live in .env.local (git-ignored); the defaults are a neutral example learner.
// Pure (no server imports), so the scripts in scripts/ can import it too.
export const LEARNER_NAME = process.env.LEARNER_NAME?.trim() || "Daniel";
// Optional trip date (YYYY-MM-DD) for the countdown on the home page and the planner's urgency; empty = no trip.
export const TRIP_DATE = process.env.TRIP_DATE?.trim() || "";

export function daysUntilTrip(now = new Date()): number {
  if (!TRIP_DATE) return 0;
  const t = new Date(TRIP_DATE).getTime();
  return Number.isNaN(t) ? 0 : Math.max(0, Math.ceil((t - now.getTime()) / 86_400_000));
}
