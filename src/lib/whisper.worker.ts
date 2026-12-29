/**
 * תמלול במכשיר עצמו, בעזרת Transformers.js. האודיו אינו יוצא מהמחשב.
 * זה המקום היחיד שמכיר את הספרייה: להחלפתה די לשמור על ההודעות load/progress/result.
 */
import { env, pipeline, WhisperTextStreamer, type AutomaticSpeechRecognitionPipeline } from "@huggingface/transformers";
import wasm from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";
import wasmModule from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url";

// קובצי המנוע מוגשים מהאתר עצמו ולא משרת חיצוני. רק משקלי המודל מגיעים מ-Hugging Face, ונשמרים בדפדפן.
env.allowLocalModels = false;
if (env.backends.onnx.wasm) env.backends.onnx.wasm.wasmPaths = { wasm, mjs: wasmModule };

const scope = self as unknown as { postMessage: (message: unknown) => void; onmessage: ((event: MessageEvent) => void) | null };
let loaded: { id: string; run: AutomaticSpeechRecognitionPipeline } | null = null;

async function load(id: string, gpu: boolean) {
  if (loaded?.id === id) return loaded.run;
  await loaded?.run.dispose(); loaded = null;
  const files = new Map<string, { loaded: number; total: number }>();
  const options = {
    progress_callback: (e: any) => {
      if (e.status !== "progress" || !e.total) return;
      files.set(e.file, { loaded: e.loaded, total: e.total });
      const all = [...files.values()];
      scope.postMessage({ type: "download", loaded: all.reduce((n, f) => n + f.loaded, 0), total: all.reduce((n, f) => n + f.total, 0) });
    },
  };
  const create = (extra: object) => pipeline("automatic-speech-recognition", id, { ...options, ...extra } as any) as unknown as Promise<AutomaticSpeechRecognitionPipeline>;
  const run = gpu ? await create({ device: "webgpu", dtype: "q4f16" }) : await create({ dtype: "q8" });
  loaded = { id, run };
  return run;
}

scope.onmessage = async ({ data }) => {
  const { audio, model, language, gpu, rate } = data as { audio: Float32Array; model: string; language?: string; gpu: boolean; rate: number };
  try {
    const run = await load(model, gpu), total = audio.length / rate;
    scope.postMessage({ type: "start" });
    let text = "", offset = 0;
    const streamer = new WhisperTextStreamer(run.tokenizer as any, {
      callback_function: (piece: string) => { text += piece; scope.postMessage({ type: "text", text }); },
      on_chunk_end: (time: number) => { scope.postMessage({ type: "progress", fraction: Math.min(0.99, (offset + time) / total) }); },
      on_finalize: () => { offset = Math.min(total, offset + 25); },
    } as any);
    const output: any = await run(audio, { chunk_length_s: 30, stride_length_s: 5, return_timestamps: true, ...(language ? { language, task: "transcribe" } : {}), streamer } as any);
    const chunks = (output.chunks ?? []) as Array<{ timestamp: [number, number | null]; text: string }>;
    scope.postMessage({ type: "result", text: String(output.text || "").trim(), segments: chunks.map((c) => ({ start: c.timestamp[0], end: c.timestamp[1] ?? total, text: c.text.trim() })).filter((s) => s.text) });
  } catch (error) { scope.postMessage({ type: "error", message: String((error as Error)?.message || error) }); }
};
