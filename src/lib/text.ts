// Turns a display entry like "ser (soy, eres)" or "cuchara / tenedor / cuchillo"
// into text for TTS and pronunciation assessment.
export function speakable(es: string): string {
  return es
    .replace(/\s*\+\s*verb\b/gi, "")
    .replace(/\s*\(([^)]*)\)/g, ", $1")
    .replace(/\s*\/\s*/g, ", ")
    .replace(/…/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
