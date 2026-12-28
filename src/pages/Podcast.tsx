import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Loader2, Podcast as PodcastIcon, Sparkles } from "lucide-react";
import { useAppStore } from "../lib/AppStore";
import { useAuth } from "../lib/AuthContext";
import { useToast } from "../lib/ToastContext";
import { useAiAction } from "../lib/useAiAction";
import { styleInstruction } from "../lib/catalogs";
import { prompts } from "../lib/prompts";
import { geminiPodcastAudioCall, geminiTextCall, type SpeechProgress } from "../lib/gemini";
import { useVoices } from "../hooks/useVoices";
import VoicePicker from "../components/VoicePicker";
import StylePicker from "../components/StylePicker";
import TrackCard from "../components/TrackCard";
import { Empty, PageHeader, Working } from "../components/ui";

const LENGTHS = [{ value: "קצר (כ-6 שורות)", label: "קצר" }, { value: "בינוני (כ-12 שורות)", label: "בינוני" }, { value: "ארוך (כ-20 שורות)", label: "ארוך" }];

export default function Podcast() {
  const store = useAppStore(), { canCreate } = useAuth(), navigate = useNavigate(), showToast = useToast();
  const { loadingKey, run, cancel } = useAiAction(), { voices, loading } = useVoices();
  const [topic, setTopic] = useState(""), [length, setLength] = useState(LENGTHS[1].value), [script, setScript] = useState(""), [progress, setProgress] = useState<SpeechProgress | null>(null);
  const [nameA, setNameA] = useState("יוני"), [nameB, setNameB] = useState("דני"), [voiceA, setVoiceA] = useState("Charon"), [voiceB, setVoiceB] = useState("Achird");
  const { apiOpts } = store, tracks = store.tracks.filter((t) => t.kind === "podcast"), a = nameA.trim(), b = nameB.trim();

  const namesReady = () => { if (a && b && a !== b) return true; showToast(a && a === b ? "תנו שם שונה לכל דובר" : "הזינו שם לכל דובר"); return false; };
  const writeScript = () => {
    if (!topic.trim()) return showToast("הזינו נושא לפודקאסט");
    if (namesReady()) void run("script", (signal) => geminiTextCall(prompts.podcastScript(topic.trim(), a, b, length), { ...apiOpts, signal }), setScript);
  };
  const generate = () => {
    if (!script.trim()) return showToast("כתבו תסריט או צרו אותו אוטומטית");
    if (!namesReady()) return;
    if (!canCreate) return navigate("/login", { state: { from: "/podcast" } });
    if (!store.currentApiKey) { showToast("כדי להפיק אודיו יש להוסיף מפתח Gemini"); return navigate("/settings"); }
    const { style } = store;
    setProgress(null);
    void run("audio", (signal) => geminiPodcastAudioCall(script, styleInstruction(store.allStyles, style), [{ name: a, voice: voiceA }, { name: b, voice: voiceB }], { ...apiOpts, signal, onProgress: setProgress }), async (result) => {
      await store.addTrack({ blob: result.blob, duration: result.duration, title: `פודקאסט: ${topic.trim().slice(0, 40) || `${a} ו${b}`}`, voice: `${voiceA} / ${voiceB}`, style, kind: "podcast", sourceText: script });
      showToast(result.notice ?? "הפודקאסט מוכן ונשמר בספרייה", "success");
    });
  };

  return (
    <>
      <PageHeader title="פודקאסט" text="דו-שיח בשני קולות. כתבו תסריט בעצמכם או תנו נושא, וכל דובר יקבל קול משלו." />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <section className="card space-y-5" aria-label="תסריט והפקה">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-3"><div><label className="label" htmlFor="name-a">דובר ראשון</label><input id="name-a" value={nameA} onChange={(e) => setNameA(e.target.value)} className="field" /></div><VoicePicker label="קול" voices={voices} loading={loading} value={voiceA} onChange={setVoiceA} /></div>
            <div className="space-y-3"><div><label className="label" htmlFor="name-b">דובר שני</label><input id="name-b" value={nameB} onChange={(e) => setNameB(e.target.value)} className="field" /></div><VoicePicker label="קול" voices={voices} loading={loading} value={voiceB} onChange={setVoiceB} /></div>
          </div>
          <div className="border-t border-line pt-5">
            <label className="label" htmlFor="topic">נושא</label>
            <div className="flex flex-wrap gap-2">
              <input id="topic" value={topic} onChange={(e) => setTopic(e.target.value)} className="field min-w-52 flex-1" placeholder="למשל: איך בוחרים מיקרופון להקלטה ביתית" />
              <div className="segmented" role="group" aria-label="אורך התסריט">{LENGTHS.map((o) => <button key={o.value} type="button" aria-pressed={length === o.value} onClick={() => setLength(o.value)}>{o.label}</button>)}</div>
              <button onClick={writeScript} disabled={loadingKey !== null} className="btn btn-quiet">{loadingKey === "script" ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}כתיבת תסריט</button>
            </div>
            <textarea value={script} onChange={(e) => setScript(e.target.value)} rows={12} className="field mt-3 resize-y !leading-7" aria-label="תסריט" placeholder={`${a || "דובר"}: שלום וברוכים הבאים\n${b || "דובר"}: תודה, שמח להיות כאן`} />
          </div>
          <StylePicker />
          {loadingKey === "audio" ? <Working progress={progress} onCancel={cancel} label="מפיק פודקאסט" /> : <button onClick={generate} disabled={loadingKey !== null} className="btn btn-primary !min-h-12 w-full !text-base"><PodcastIcon size={18} />הפקת פודקאסט</button>}
        </section>
        <section aria-label="הפודקאסטים שלי">
          <h2 className="mb-3 font-bold text-ink">הפודקאסטים שלי</h2>
          <div className="space-y-3">{tracks.length ? tracks.map((t) => <TrackCard key={t.id} track={t} />) : <Empty icon={PodcastIcon} title="עדיין אין פודקאסטים" text="כל פרק שתפיקו יופיע כאן ובספרייה." />}</div>
        </section>
      </div>
    </>
  );
}
