// Records the microphone as 16 kHz mono 16-bit WAV (the format Azure's short-audio REST API accepts).
// MediaRecorder isn't used because browsers emit webm/mp4, which Azure REST doesn't take.

const TARGET_RATE = 16000;
// Auto-stop: after speech, this much silence ends the recording.
const SILENCE_MS = 1200;
const NO_SPEECH_MS = 7000;
const MAX_MS = 15000;
const SPEECH_RMS = 0.015;

const WORKLET = `
class Capture extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) this.port.postMessage(ch.slice(0));
    return true;
  }
}
registerProcessor("capture", Capture);
`;

export interface Recording {
  stop: () => Promise<Blob>;
  cancel: () => void;
}

// onSilence fires once when he has stopped talking (or never started, or talked too long).
export async function startRecording(opts: { onSilence?: () => void } = {}): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
  });
  const ctx = new AudioContext();
  await ctx.resume(); // may start suspended when not created directly in a tap handler
  const url = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }));
  await ctx.audioWorklet.addModule(url);
  URL.revokeObjectURL(url);
  const source = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, "capture");
  const chunks: Float32Array[] = [];
  const started = performance.now();
  let lastVoice = 0;
  let fired = false;
  node.port.onmessage = (e) => {
    const chunk = e.data as Float32Array;
    chunks.push(chunk);
    if (!opts.onSilence || fired) return;
    let sum = 0;
    for (let i = 0; i < chunk.length; i++) sum += chunk[i] * chunk[i];
    const now = performance.now();
    if (Math.sqrt(sum / chunk.length) > SPEECH_RMS) lastVoice = now;
    const done = lastVoice
      ? now - lastVoice > SILENCE_MS
      : now - started > NO_SPEECH_MS;
    if (done || now - started > MAX_MS) {
      fired = true;
      opts.onSilence();
    }
  };
  source.connect(node);

  const teardown = () => {
    source.disconnect();
    node.disconnect();
    stream.getTracks().forEach((t) => t.stop());
    void ctx.close();
  };

  return {
    async stop() {
      const rate = ctx.sampleRate;
      teardown();
      return encodeWav(downsample(concat(chunks), rate, TARGET_RATE), TARGET_RATE);
    },
    cancel: teardown,
  };
}

function concat(chunks: Float32Array[]): Float32Array {
  const out = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

// Box-filter downsampling: average the source samples that fall into each output sample.
function downsample(input: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return input;
  const ratio = from / to;
  const out = new Float32Array(Math.floor(input.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j];
    out[i] = sum / Math.max(1, end - start);
  }
  return out;
}

function encodeWav(samples: Float32Array, rate: number): Blob {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + samples.length * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buf], { type: "audio/wav" });
}
