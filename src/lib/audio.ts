// Client-side playback: Azure neural voice via /api/tts, falling back to the browser's own voice.
import type { Region } from "@/lib/types";

let current: HTMLAudioElement | null = null;

let playId = 0; // bumps on every play/stop so a slow fetch can't start playing after being cancelled

export function stopAudio() {
  playId++;
  current?.pause();
  if ("speechSynthesis" in window) speechSynthesis.cancel();
}

// Resolves once playback starts, or with untilEnd once it has finished (false if it was cancelled).
export async function playSpanish(
  text: string,
  region: Region,
  slow = false,
  untilEnd = false,
  voice?: string,
): Promise<boolean> {
  const id = ++playId;
  current?.pause();
  const params = new URLSearchParams({ text, region, slow: slow ? "1" : "0", ...(voice && { voice }) });
  const res = await fetch(`/api/tts?${params}`);
  if (id !== playId) return false;
  if (res.ok) {
    const blob = await res.blob();
    if (id !== playId) return false;
    const url = URL.createObjectURL(blob);
    const audio = (current = new Audio(url));
    const ended = new Promise<boolean>((resolve) => {
      audio.onended = () => resolve(id === playId);
      audio.onpause = () => resolve(false);
      audio.onerror = () => resolve(false);
    });
    ended.finally(() => URL.revokeObjectURL(url));
    try {
      await audio.play();
    } catch {
      return false; // e.g. autoplay blocked before any tap
    }
    return untilEnd ? ended : true;
  }
  speakWithBrowser(text, region === "CO" ? "es-CO" : "es-MX", slow);
  return true;
}

function speakWithBrowser(text: string, lang: string, slow: boolean) {
  if (!("speechSynthesis" in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const voices = speechSynthesis.getVoices();
  u.voice = voices.find((v) => v.lang === lang) ?? voices.find((v) => v.lang.startsWith("es")) ?? null;
  u.lang = u.voice?.lang ?? lang;
  u.rate = slow ? 0.6 : 0.9;
  speechSynthesis.speak(u);
}
