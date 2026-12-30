/** נקודת הכניסה לקריינות. הספק נקבע לפי הקול: קולות של ElevenLabs מסומנים בקידומת el: */
import { ApiCallError } from "./geminiClient";
import { geminiAudioCall, geminiChunk, geminiPodcastAudioCall, getSelectedTtsModel } from "./gemini";
import { elevenAudioCall, elevenChunk, elevenPlan, elevenPodcastCall, getElevenModel, isElevenVoice, listElevenModels } from "./elevenlabs";
import { forecast, type SpeechOptions, type SpeechResult } from "./speechPipeline";
import { permit, type Feature } from "./permit";
import type { ApiCallOptions, SpeakerConfig } from "./types";
import { quotaResetIn, quotaState, speechCost } from "./usage";

export type SpeechProvider = "gemini" | "elevenlabs";
export const PROVIDERS: Array<{ value: SpeechProvider; label: string }> = [{ value: "gemini", label: "Gemini" }, { value: "elevenlabs", label: "ElevenLabs" }];
export const providerOf = (voice: string): SpeechProvider => (isElevenVoice(voice) ? "elevenlabs" : "gemini");
export const speechModel = (provider: SpeechProvider) => (provider === "elevenlabs" ? getElevenModel() : getSelectedTtsModel());
export const hasSpeechKey = (provider: SpeechProvider, opts: ApiCallOptions) => !!(provider === "elevenlabs" ? opts.elevenKey : opts.currentApiKey);

export const narrate = async (text: string, style: string, voice: string, opts: SpeechOptions, feature: Feature = "narration"): Promise<SpeechResult> => {
  await permit(feature);
  return (isElevenVoice(voice) ? elevenAudioCall : geminiAudioCall)(text, style, voice, opts);
};
export async function narrateDialogue(script: string, style: string, speakers: [SpeakerConfig, SpeakerConfig], opts: SpeechOptions): Promise<SpeechResult> {
  await permit("podcast");
  const kinds = speakers.map((s) => providerOf(s.voice));
  if (kinds[0] !== kinds[1]) throw new ApiCallError("Mixed providers", "שני הדוברים צריכים קולות של אותו ספק.");
  return (kinds[0] === "elevenlabs" ? elevenPodcastCall : geminiPodcastAudioCall)(script, style, speakers, opts);
}

export interface Plan { letters: number; seconds: number; ms: number; requests: number; cost?: number }
/** אורך, זמן יצירה ועלות משוערים, לפני שמפיקים. */
export function planSpeech(provider: SpeechProvider, text: string): Plan {
  const model = speechModel(provider), f = forecast(provider, model, text, provider === "elevenlabs" ? elevenChunk(model) : geminiChunk(model));
  return { ...f, cost: provider === "gemini" ? speechCost(model, f.letters, f.seconds) : undefined };
}

export interface QuotaNotice { level: "low" | "blocked"; text: string }
const hours = (ms: number) => { const h = Math.round(ms / 3_600_000); return h < 1 ? "בתוך פחות משעה" : h === 1 ? "בעוד כשעה" : h === 2 ? "בעוד כשעתיים" : `בעוד כ-${h} שעות`; };
/** התראה מראש: לפני שהמכסה נגמרת, ולפני הפקה שגדולה ממה שנותר. null: אין סיבה להתריע. */
export async function quotaNotice(provider: SpeechProvider, plan: Pick<Plan, "requests" | "letters"> & { chars?: number }, opts: ApiCallOptions): Promise<QuotaNotice | null> {
  if (provider === "elevenlabs") {
    if (!opts.elevenKey) return null;
    const [account, models] = await Promise.all([elevenPlan(opts), listElevenModels(opts).catch(() => [])]), needed = Math.ceil((plan.chars ?? plan.letters * 1.3) * (models.find((m) => m.id === getElevenModel())?.rate ?? 1));
    if (!account.limit) return null;
    const left = account.remaining.toLocaleString("he-IL"), renews = account.resetsAt ? ` היתרה מתחדשת ב-${new Date(account.resetsAt).toLocaleDateString("he-IL")}.` : "";
    if (needed > account.remaining) return { level: "blocked", text: `ההפקה דורשת כ-${needed.toLocaleString("he-IL")} קרדיטים, ונותרו ${left} בחשבון ElevenLabs.${renews}` };
    return account.remaining < account.limit * 0.15 ? { level: "low", text: `נותרו ${left} קרדיטים מתוך ${account.limit.toLocaleString("he-IL")} בחשבון ElevenLabs.${renews}` } : null;
  }
  const state = quotaState(speechModel("gemini"), [opts.currentApiKey, ...opts.savedApiKeys]);
  if (!state) return null;
  const renew = `המכסה מתחדשת ${hours(quotaResetIn())}.`, about = state.source === "budget" ? "לפי המכסה שהגדרתם" : "לפי המכסה ש-Google דיווחה";
  if (state.exhausted) return { level: "blocked", text: `נוצלה המכסה היומית של מודל הקריינות (${state.limit} בקשות). ${renew}` };
  if (plan.requests > state.remaining) return { level: "blocked", text: `ההפקה דורשת ${plan.requests} בקשות, ונותרו היום כ-${state.remaining} מתוך ${state.limit}, ${about}. ${renew}` };
  return state.remaining <= Math.max(2, state.limit * 0.2) ? { level: "low", text: `המכסה עומדת להסתיים: נותרו היום כ-${state.remaining} בקשות מתוך ${state.limit}, ${about}. ${renew}` } : null;
}
