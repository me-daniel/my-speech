"use client";
import { useState } from "react";
import type { ScenePrep } from "@/lib/scenePrep";
import type { LessonRoleplay } from "@/lib/types";
import { GuidedScene } from "./GuidedScene";
import { Roleplay } from "./Roleplay";
import { SceneWarmup } from "./SceneWarmup";

// Scene ladder at the end of a lesson: warm-up → guided dialogue (first time) or free conversation.
export function SceneFlow({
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
  const [prep, setPrep] = useState<ScenePrep | null | undefined>(undefined); // undefined: still warming up

  if (prep === undefined) return <SceneWarmup sessionId={sessionId} spec={spec} azure={azure} onReady={setPrep} />;
  if (prep?.mode === "guided" && prep.guided) return <GuidedScene sessionId={sessionId} spec={spec} guided={prep.guided} onDone={onDone} />;
  return <Roleplay sessionId={sessionId} spec={spec} azure={azure} onDone={onDone} />;
}
