import { audioContext } from "./engine";
import { encodeWavChannels } from "../audio/wav";
import { resample } from "./dsp";

const WORKLET = `registerProcessor("vm-capture", class extends AudioWorkletProcessor {
  process(inputs) { const ch = inputs[0] && inputs[0][0]; if (ch) this.port.postMessage(ch.slice(0)); return true; }
});`;
let workletReady: Promise<void> | null = null;

export interface Recording { stop: () => Promise<{ blob: Blob; duration: number }>; cancel: () => void; level: () => number }

export function microphoneError(error: unknown): Error {
  const name = (error as DOMException)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") return new Error("הדפדפן חסם את המיקרופון. אשרו גישה למיקרופון בהגדרות האתר ונסו שוב.");
  if (name === "NotFoundError") return new Error("לא נמצא מיקרופון מחובר.");
  if (name === "NotReadableError") return new Error("המיקרופון בשימוש של תוכנה אחרת.");
  return new Error("לא ניתן להפעיל את המיקרופון.");
}

/** מקליט WAV מונו ישירות מהמיקרופון, בלי דחיסה. voice מפעיל סינון רעש לזיהוי דיבור. */
export async function startRecording(options: { voice?: boolean; rate?: number } = {}): Promise<Recording> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("הדפדפן אינו תומך בהקלטה.");
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: !!options.voice, noiseSuppression: !!options.voice, autoGainControl: !!options.voice } });
  } catch (error) { throw microphoneError(error); }
  const ctx = audioContext(), chunks: Float32Array[] = [];
  let level = 0, source: MediaStreamAudioSourceNode | undefined, node: AudioWorkletNode | undefined;
  const release = () => { source?.disconnect(); node?.disconnect(); stream.getTracks().forEach((t) => t.stop()); };
  try {
    if (ctx.state !== "running") await ctx.resume();
    workletReady ??= (async () => {
      const url = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }));
      try { await ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
    })();
    try { await workletReady; } catch (error) { workletReady = null; throw error; }
    source = ctx.createMediaStreamSource(stream);
    node = new AudioWorkletNode(ctx, "vm-capture", { numberOfInputs: 1, numberOfOutputs: 1 });
    node.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
      chunks.push(data);
      let peak = 0;
      for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
      level = Math.max(peak, level * 0.92);
    };
    const silent = ctx.createGain();
    silent.gain.value = 0;
    source.connect(node); node.connect(silent); silent.connect(ctx.destination);
  } catch (error) { release(); throw error instanceof Error ? error : microphoneError(error); }
  return {
    level: () => level,
    cancel: release,
    stop: async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
      release();
      const total = chunks.reduce((sum, c) => sum + c.length, 0);
      let samples: Float32Array = new Float32Array(total), at = 0;
      for (const chunk of chunks) { samples.set(chunk, at); at += chunk.length; }
      const rate = options.rate ?? ctx.sampleRate;
      if (rate !== ctx.sampleRate) [samples] = resample([samples], ctx.sampleRate / rate);
      return { blob: encodeWavChannels([samples], rate), duration: samples.length / rate };
    },
  };
}
