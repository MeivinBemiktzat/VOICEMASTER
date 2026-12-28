import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useToast } from "./ToastContext";
import { ApiCallError } from "./geminiClient";
import type { SpeechProgress } from "./gemini";

export const errorMessage = (error: unknown): string =>
  error instanceof ApiCallError ? error.userMessage : error instanceof Error && /[\u05D0-\u05EA]/.test(error.message) ? error.message : "אירעה שגיאה. נסו שוב.";

/** עבודות בעלות שם ממשיכות לרוץ גם כשעוברים לעמוד אחר, והעמוד מציג אותן שוב כשחוזרים אליו. */
interface Job { key: string; controller: AbortController; progress: SpeechProgress | null }
const jobs = new Map<string, Job>(), listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());
if (typeof window !== "undefined") window.addEventListener("beforeunload", (event) => { if (jobs.size) event.preventDefault(); });

/** עוטף קריאת AI: מנהל מצב טעינה לפי מפתח, ביטול והודעות שגיאה בעברית. */
export function useAiAction(name?: string) {
  const showToast = useToast(), own = useRef<string | null>(null);
  const [id] = useState(() => name ?? `local-${crypto.randomUUID()}`);
  const job = useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => jobs.get(id) ?? null);
  own.current = name ? null : id;
  useEffect(() => () => { if (own.current) jobs.get(own.current)?.controller.abort(); }, []);

  const setProgress = useCallback((progress: SpeechProgress | null) => { const active = jobs.get(id); if (active) { jobs.set(id, { ...active, progress }); changed(); } }, [id]);
  const run = useCallback(async <T,>(key: string, task: (signal: AbortSignal) => Promise<T>, onDone?: (result: T) => void | Promise<void>) => {
    if (jobs.has(id)) return;
    const controller = new AbortController();
    jobs.set(id, { key, controller, progress: null }); changed();
    try {
      const result = await task(controller.signal);
      if (!controller.signal.aborted) await onDone?.(result);
    } catch (error) {
      if (controller.signal.aborted) return;
      console.error(`[VoiceMaster][${key}]`, error);
      showToast(errorMessage(error));
    } finally { jobs.delete(id); changed(); }
  }, [id, showToast]);

  const cancel = useCallback(() => jobs.get(id)?.controller.abort(), [id]);
  return { loadingKey: job?.key ?? null, progress: job?.progress ?? null, setProgress, run, cancel };
}
