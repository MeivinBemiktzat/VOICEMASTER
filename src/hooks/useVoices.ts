import { useEffect, useState } from "react";
import { useAppStore } from "../lib/AppStore";
import { getVoicesForTtsModel, localizeVoiceOptions } from "../lib/catalogs";
import { fetchGeminiVoiceLibrary, getSelectedTtsModel, isModernTts } from "../lib/gemini";
import type { VoiceOption } from "../lib/types";

/** הקולות הזמינים למודל שנבחר: הקטלוג המובנה מיד, והספרייה המורחבת של Google כשהיא נטענת. */
export function useVoices(): { voices: VoiceOption[]; loading: boolean } {
  const { apiOpts } = useAppStore();
  const model = getSelectedTtsModel();
  const [voices, setVoices] = useState(() => localizeVoiceOptions(getVoicesForTtsModel(model)));
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const builtIn = getVoicesForTtsModel(model);
    setVoices(localizeVoiceOptions(builtIn));
    if (!apiOpts.currentApiKey || !isModernTts(model)) return;
    let active = true;
    setLoading(true);
    fetchGeminiVoiceLibrary(apiOpts)
      .then((loaded) => {
        if (!active || !loaded.length) return;
        const ids = new Set(loaded.map((v) => v.id));
        setVoices(localizeVoiceOptions([...builtIn.filter((v) => !ids.has(v.id)), ...loaded]));
      })
      .catch((error) => console.warn("[VoiceMaster] Voice library fallback:", error))
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [apiOpts, model]);
  return { voices, loading };
}
