import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Loader2, Podcast as PodcastIcon, Sparkles } from "lucide-react";
import { useAppStore } from "../lib/AppStore";
import { useAuth } from "../lib/AuthContext";
import { useToast } from "../lib/ToastContext";
import { useAiAction } from "../lib/useAiAction";
import { styleInstruction } from "../lib/catalogs";
import { podcastLength, prompts } from "../lib/prompts";
import { geminiTextCall } from "../lib/gemini";
import { hasSpeechKey, narrateDialogue, providerOf, speechModel, type QuotaNotice, type SpeechProvider } from "../lib/speech";
import { readText, writeText } from "../lib/storage";
import { maleVoice } from "../lib/voiceMemory";
import { useVoices } from "../hooks/useVoices";
import VoicePicker from "../components/VoicePicker";
import ScriptField from "../components/ScriptField";
import { useTiming } from "../components/Captions";
import StylePicker from "../components/StylePicker";
import TrackCard from "../components/TrackCard";
import { DirectionsBar, ProviderSwitch, SpeechForecast } from "../components/SpeechTools";
import { Empty, PageHeader, Working } from "../components/ui";

const MINUTES = [1, 2, 3, 5, 8, 10, 15, 20], VOICES: Record<SpeechProvider, [string, string]> = { gemini: ["Charon", "Achird"], elevenlabs: ["", ""] };
const savedVoices = (provider: SpeechProvider): [string, string] => { const [a, b] = readText(`voicemaster_podcast_${provider}`, "").split("|"); return a && b ? [a, b] : VOICES[provider]; };

export default function Podcast() {
  const store = useAppStore(), { canCreate } = useAuth(), navigate = useNavigate(), showToast = useToast();
  const { loadingKey, progress, setProgress, run, cancel } = useAiAction("podcast"), [provider, setProvider] = useState<SpeechProvider>(() => (readText("voicemaster_podcast_provider") === "elevenlabs" ? "elevenlabs" : "gemini")), { voices, loading, error: voicesError } = useVoices(provider);
  const [topic, setTopic] = useState(""), [minutes, setMinutes] = useState(0), [script, setScript] = useState(() => readText("voicemaster_podcast_script", "")), [notice, setNotice] = useState<QuotaNotice | null>(null), field = useRef<HTMLTextAreaElement>(null);
  const [nameA, setNameA] = useState("יוני"), [nameB, setNameB] = useState("דני"), [[voiceA, voiceB], setVoicePair] = useState(() => savedVoices(provider));
  const setVoicesFor = (a: string, b: string) => { setVoicePair([a, b]); writeText(`voicemaster_podcast_${provider}`, `${a}|${b}`); }, setVoiceA = (v: string) => setVoicesFor(v, voiceB), setVoiceB = (v: string) => setVoicesFor(voiceA, v);
  const switchProvider = (next: SpeechProvider) => { setProvider(next); writeText("voicemaster_podcast_provider", next); setVoicePair(savedVoices(next)); };
  // בספק שהקולות שלו נטענים מהחשבון, בוחרים שני קולות שונים כברירת מחדל.
  useEffect(() => {
    if (loading || !voices.length || (voiceA && voiceB && providerOf(voiceA) === provider)) return;
    const first = maleVoice(voices)!.id;
    setVoicePair([first, maleVoice(voices, first)?.id ?? first]);
  }, [loading, provider, voiceA, voiceB, voices]);
  useEffect(() => { writeText("voicemaster_podcast_script", script); }, [script]);
  const { apiOpts } = store, tracks = store.tracks.filter((t) => t.kind === "podcast"), a = nameA.trim(), b = nameB.trim();

  const current = tracks.find((t) => t.sourceText === script), timing = useTiming(current), spoken = useMemo(() => (current && timing ? { id: current.id, times: timing, speakers: true } : null), [current, timing]);

  const namesReady = () => { if (a && b && a !== b) return true; showToast(a && a === b ? "תנו שם שונה לכל דובר" : "הזינו שם לכל דובר"); return false; };
  const writeScript = () => {
    if (!topic.trim()) return showToast("הזינו נושא לפודקאסט");
    if (namesReady()) void run("script", (signal) => geminiTextCall(prompts.podcastScript(topic.trim(), a, b, podcastLength(minutes || undefined)), { ...apiOpts, signal }), setScript);
  };
  const generate = () => {
    if (!script.trim()) return showToast("כתבו תסריט או צרו אותו אוטומטית");
    if (!namesReady()) return;
    if (!canCreate) return navigate("/login", { state: { from: "/podcast" } });
    if (!hasSpeechKey(provider, apiOpts)) { showToast(`כדי להפיק אודיו יש להוסיף מפתח ${provider === "gemini" ? "Gemini" : "ElevenLabs"}`); return navigate("/settings/keys"); }
    if (!voiceA || !voiceB) return showToast("בחרו קול לכל דובר");
    if (notice?.level === "blocked" && !window.confirm(`${notice.text}\n\nלנסות להפיק בכל זאת?`)) return;
    const { style } = store, model = speechModel(provider);
    void run("audio", (signal) => narrateDialogue(script, styleInstruction(store.allStyles, style), [{ name: a, voice: voiceA }, { name: b, voice: voiceB }], { ...apiOpts, signal, onProgress: setProgress }), async (result) => {
      await store.addTrack({ blob: result.blob, duration: result.duration, timing: result.timing, title: `פודקאסט: ${topic.trim().slice(0, 40) || `${a} ו${b}`}`, voice: `${voiceA} / ${voiceB}`, style, kind: "podcast", sourceText: script, model });
      showToast(result.notice ?? "הפודקאסט מוכן ונשמר בספרייה", "success");
    });
  };

  return (
    <>
      <PageHeader title="פודקאסט" text="דו-שיח בשני קולות. כתבו תסריט בעצמכם או תנו נושא, וכל דובר יקבל קול משלו." />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <section className="card space-y-5" aria-label="תסריט והפקה">
          <ProviderSwitch value={provider} onChange={switchProvider} />
          {voicesError && <p role="alert" className="text-sm text-danger">{voicesError}</p>}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-3"><div><label className="label" htmlFor="name-a">דובר ראשון</label><input id="name-a" value={nameA} onChange={(e) => setNameA(e.target.value)} className="field" /></div><VoicePicker label="קול" voices={voices} loading={loading} value={voiceA} onChange={setVoiceA} /></div>
            <div className="space-y-3"><div><label className="label" htmlFor="name-b">דובר שני</label><input id="name-b" value={nameB} onChange={(e) => setNameB(e.target.value)} className="field" /></div><VoicePicker label="קול" voices={voices} loading={loading} value={voiceB} onChange={setVoiceB} /></div>
          </div>
          <div className="border-t border-line pt-5">
            <label className="label" htmlFor="topic">נושא</label>
            <div className="flex flex-wrap gap-2">
              <input id="topic" value={topic} onChange={(e) => setTopic(e.target.value)} className="field min-w-52 flex-1" placeholder="למשל: איך בוחרים מיקרופון להקלטה ביתית" />
              <select className="field !w-auto" aria-label="אורך הפודקאסט, לא חובה" title="לא חובה" value={minutes} onChange={(e) => setMinutes(+e.target.value)} data-guide="podcast.minutes"><option value={0}>אורך חופשי</option>{MINUTES.map((m) => <option key={m} value={m}>{m === 1 ? "כדקה" : m === 2 ? "כ-2 דקות" : `כ-${m} דקות`}</option>)}</select>
              <button onClick={writeScript} disabled={loadingKey !== null} className="btn btn-quiet">{loadingKey === "script" ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}כתיבת תסריט</button>
            </div>
            <ScriptField ref={field} spoken={spoken} data-guide="podcast.script" value={script} onChange={(e) => setScript(e.target.value)} rows={12} className="mt-3" aria-label="תסריט" placeholder={`${a || "דובר"}: שלום וברוכים הבאים\n${b || "דובר"}: תודה, שמח להיות כאן`} />
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1"><DirectionsBar text={script} onChange={setScript} field={field} provider={provider} /></div>
          </div>
          <StylePicker />
          <SpeechForecast text={script} provider={provider} onNotice={setNotice} />
          {loadingKey === "audio" ? <Working progress={progress} onCancel={cancel} label="מפיק פודקאסט" /> : <button data-guide="podcast.create" onClick={generate} disabled={loadingKey !== null} className="btn btn-primary !min-h-12 w-full !text-base"><PodcastIcon size={18} />הפקת פודקאסט</button>}
        </section>
        <section aria-label="הפודקאסטים שלי">
          <h2 className="mb-3 font-bold text-ink">הפודקאסטים שלי</h2>
          <div className="space-y-3">{tracks.length ? tracks.map((t) => <TrackCard key={t.id} track={t} captions={t.id !== current?.id} />) : <Empty icon={PodcastIcon} title="עדיין אין פודקאסטים" text="כל פרק שתפיקו יופיע כאן ובספרייה." />}</div>
        </section>
      </div>
    </>
  );
}
