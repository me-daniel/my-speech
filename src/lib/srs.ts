// SM-2 variant with short learning steps (plan §5).
import { SRS } from "@/config/app";
import type { Grade } from "@/lib/types";

export interface SrsState {
  ease: number;
  interval_min: number;
  step: number; // index into SRS.steps; >= steps.length means "graduated"
  due: string;
}

const addMinutes = (now: Date, min: number) => new Date(now.getTime() + min * 60_000).toISOString();

export function initialState(known: boolean, now = new Date()): SrsState {
  // Already-known words start near the end of the learning steps.
  const step = known ? SRS.steps.length - 1 : 0;
  return { ease: SRS.startEase, interval_min: 0, step, due: now.toISOString() };
}

export function schedule(prev: SrsState, grade: Grade, pronScore: number | null, now = new Date()): SrsState {
  let { ease, interval_min, step } = prev;
  const graduated = step >= SRS.steps.length;

  switch (grade) {
    case "again":
      ease = Math.max(SRS.minEase, ease - 0.2);
      step = 0;
      interval_min = 1;
      break;
    case "hard":
      ease = Math.max(SRS.minEase, ease - 0.15);
      interval_min = graduated ? interval_min * 1.2 : SRS.steps[Math.max(0, step - 1)] ?? SRS.steps[0];
      break;
    case "good":
      if (graduated) interval_min = interval_min * ease;
      else interval_min = SRS.steps[step++];
      break;
    case "easy":
      ease += 0.15;
      if (graduated) interval_min = interval_min * ease * 1.3;
      else {
        step = Math.min(step + 2, SRS.steps.length);
        interval_min = SRS.steps[step - 1];
      }
      break;
  }

  // A weak pronunciation re-queues the item even when the answer was right.
  let dueIn = interval_min;
  if (pronScore !== null && pronScore < SRS.pronRequeueBelow) dueIn = Math.min(dueIn, SRS.requeueMinutes);

  return { ease, interval_min, step, due: addMinutes(now, dueIn) };
}
