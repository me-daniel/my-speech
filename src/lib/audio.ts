// Client-side playback: Azure neural voice via /api/tts, falling back to the browser's own voice.
import type { Region } from "@/lib/types";

let current: HTMLAudioElement | null = null;

export async function playSpanish(text: string, region: Region, slow = false): Promise<void> {
  current?.pause();
  const params = new URLSearchParams({ text, region, slow: slow ? "1" : "0" });
  const res = await fetch(`/api/tts?${params}`);
  if (res.ok) {
    const url = URL.createObjectURL(await res.blob());
    current = new Audio(url);
    current.onended = () => URL.revokeObjectURL(url);
    await current.play();
    return;
  }
  speakWithBrowser(text, region === "CO" ? "es-CO" : "es-MX", slow);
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
