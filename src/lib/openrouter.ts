import "server-only";
import { PRIVACY } from "@/config/app";

export interface ModelConfig {
  slug: string;
  reasoning: { effort: string } | { enabled: false } | null;
  // Pin to specific OpenRouter providers, e.g. { only: ["together"], allow_fallbacks: false }.
  provider?: { only?: readonly string[]; allow_fallbacks?: boolean };
}

export interface ChatResult {
  content: string;
  ms: number;
  cost: number | null;
  provider: string | null;
}

type Message = { role: "system" | "user" | "assistant"; content: string };

// Speech-to-text; wav is 16 kHz mono PCM, as the recorder sends it.
export async function transcribeAudio(model: ModelConfig, wav: ArrayBuffer, language: "es" | "en", timeoutMs = 15_000): Promise<string> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error("OPENROUTER_API_KEY missing");
  const res = await fetch("https://openrouter.ai/api/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "X-Title": "my-speech" },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      model: model.slug,
      language,
      input_audio: { data: Buffer.from(wav).toString("base64"), format: "wav" },
      ...(PRIVACY.denyDataCollection && { provider: { data_collection: "deny" } }),
    }),
  });
  const data = await res.json();
  if (!res.ok || data.error) throw new Error(`OpenRouter STT ${res.status}: ${data.error?.message ?? "unknown error"}`);
  return String(data.text ?? "").trim();
}

export async function chat(
  model: ModelConfig,
  messages: Message[],
  opts: { jsonSchema?: object; timeoutMs?: number } = {},
): Promise<ChatResult> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error("OPENROUTER_API_KEY missing");
  const t0 = performance.now();
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "X-Title": "my-speech" },
    signal: AbortSignal.timeout(opts.timeoutMs ?? 60_000),
    body: JSON.stringify({
      model: model.slug,
      messages,
      ...(model.reasoning && { reasoning: model.reasoning }),
      ...(opts.jsonSchema && { response_format: { type: "json_schema", json_schema: opts.jsonSchema } }),
      provider: {
        ...model.provider,
        // Structured calls must land on a provider that enforces the schema.
        ...(opts.jsonSchema && { require_parameters: true }),
        ...(PRIVACY.denyDataCollection && { data_collection: "deny" }),
      },
      usage: { include: true },
    }),
  });
  const data = await res.json();
  if (!res.ok || data.error) throw new Error(`OpenRouter ${res.status}: ${data.error?.message ?? "unknown error"}`);
  return {
    content: data.choices?.[0]?.message?.content ?? "",
    ms: Math.round(performance.now() - t0),
    cost: data.usage?.cost ?? null,
    provider: data.provider ?? null,
  };
}
