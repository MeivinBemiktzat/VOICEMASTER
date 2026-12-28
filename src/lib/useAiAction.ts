import { useCallback, useEffect, useRef, useState } from "react";
import { useToast } from "./ToastContext";
import { ApiCallError } from "./geminiClient";

export const errorMessage = (error: unknown): string =>
  error instanceof ApiCallError ? error.userMessage : error instanceof Error && /[\u05D0-\u05EA]/.test(error.message) ? error.message : "אירעה שגיאה. נסו שוב.";

/** עוטף קריאת AI: מנהל מצב טעינה לפי מפתח, ביטול והודעות שגיאה בעברית. */
export function useAiAction() {
  const showToast = useToast();
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  const run = useCallback(async <T,>(key: string, task: (signal: AbortSignal) => Promise<T>, onDone?: (result: T) => void | Promise<void>) => {
    if (controller.current) return;
    const current = new AbortController();
    controller.current = current;
    setLoadingKey(key);
    try {
      const result = await task(current.signal);
      if (!current.signal.aborted) await onDone?.(result);
    } catch (error) {
      if (current.signal.aborted) return;
      console.error(`[VoiceMaster][${key}]`, error);
      showToast(errorMessage(error));
    } finally {
      controller.current = null;
      setLoadingKey(null);
    }
  }, [showToast]);

  const cancel = useCallback(() => controller.current?.abort(), []);
  return { loadingKey, run, cancel };
}
