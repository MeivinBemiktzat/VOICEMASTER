import { useEffect, useMemo, useState } from "react";
import { useAppStore } from "../lib/AppStore";
import { getVoicesForTtsModel, localizeVoiceOptions } from "../lib/catalogs";
import { fetchGeminiVoiceLibrary, getSelectedTtsModel, isModernTts } from "../lib/gemini";
import type { VoiceOption } from "../lib/types";
import { designedOptions, useDesignedVoices } from "../lib/designedVoices";
import { listElevenVoices } from "../lib/elevenlabs";
import type { SpeechProvider } from "../lib/speech";
import { errorMessage } from "../lib/useAiAction";

/** הקולות של הספק: ב-Gemini הקטלוג המובנה מיד והספרייה המורחבת כשהיא נטענת, וב-ElevenLabs הקולות שבחשבון. */
export function useVoices(wanted?: SpeechProvider): { voices: VoiceOption[]; loading: boolean; error: string } {
  const { apiOpts, provider: chosen } = useAppStore(), provider = wanted ?? chosen, { elevenKey } = apiOpts;
  const [eleven, setEleven] = useState<VoiceOption[]>([]), [error, setError] = useState(""), [elevenLoading, setElevenLoading] = useState(false);
  useEffect(() => {
    setError("");
    if (provider !== "elevenlabs") return;
    if (!elevenKey) return setEleven([]);
    let active = true;
    setElevenLoading(true);
    listElevenVoices({ currentApiKey: "", savedApiKeys: [], elevenKey }).then((v) => { if (active) setEleven(v); }, (e) => { if (active) { setEleven([]); setError(errorMessage(e)); } }).finally(() => { if (active) setElevenLoading(false); });
    return () => { active = false; };
  }, [provider, elevenKey]);
  const [, refresh] = useState(0), model = getSelectedTtsModel();
  useEffect(() => { const sync = () => refresh((n) => n + 1); window.addEventListener("voicemaster:models", sync); return () => window.removeEventListener("voicemaster:models", sync); }, []);
  const [voices, setVoices] = useState(() => localizeVoiceOptions(getVoicesForTtsModel(model)));
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const builtIn = getVoicesForTtsModel(model);
    setVoices(localizeVoiceOptions(builtIn));
    if (provider !== "gemini" || !apiOpts.currentApiKey || !isModernTts(model)) return;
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
  }, [apiOpts, model, provider]);
  const designed = useDesignedVoices(), own = useMemo(() => designedOptions(apiOpts), [designed, apiOpts]), all = useMemo(() => (isModernTts(model) && own.length ? [...own, ...voices] : voices), [model, own, voices]);
  return provider === "elevenlabs" ? { voices: eleven, loading: elevenLoading, error } : { voices: all, loading, error: "" };
}
