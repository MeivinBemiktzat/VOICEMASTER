import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Loader2, Mic, Sparkles } from "lucide-react";
import { useAppStore } from "../lib/AppStore";
import { useAuth } from "../lib/AuthContext";
import { useToast } from "../lib/ToastContext";
import { useAiAction } from "../lib/useAiAction";
import { styleInstruction } from "../lib/catalogs";
import { prompts } from "../lib/prompts";
import { geminiAudioCall, geminiTextCall } from "../lib/gemini";
import { expectedDuration, spokenLength } from "../lib/audio/speechText";
import { useVoices } from "../hooks/useVoices";
import VoicePicker from "../components/VoicePicker";
import StylePicker from "../components/StylePicker";
import TrackCard from "../components/TrackCard";
import { Empty, PageHeader, Working, formatTime } from "../components/ui";

const EDITS: Array<{ key: string; label: string; prompt: (text: string) => string }> = [
  { key: "soften", label: "ריכוך", prompt: (t) => prompts.smartEdit("הפוך את הטקסט ליותר רגוע ונעים", t) },
  { key: "marketing", label: "שיווקי", prompt: (t) => prompts.smartEdit("הפוך את הטקסט ליותר שיווקי ואנרגטי", t) },
  { key: "shorten", label: "קיצור", prompt: (t) => prompts.smartEdit("קצר את הטקסט ב-30% מבלי לאבד משמעות", t) },
  { key: "translate", label: "תרגום לעברית", prompt: prompts.translate },
  { key: "summarize", label: "סיכום", prompt: prompts.summarize },
  { key: "vocalize", label: "ניקוד", prompt: prompts.vocalize },
];

export default function Narration() {
  const store = useAppStore(), { canCreate } = useAuth(), navigate = useNavigate(), showToast = useToast();
  const { loadingKey, progress, setProgress, run, cancel } = useAiAction("narration"), { voices, loading } = useVoices();
  const [topic, setTopic] = useState(""), [previous, setPrevious] = useState<string | null>(null);
  const { draftText: draft, setDraftText, apiOpts } = store, text = draft.trim(), working = loadingKey !== null;
  const tracks = store.tracks.filter((t) => t.kind === "narration"), letters = spokenLength(draft), estimate = letters ? expectedDuration(draft) : null;

  const replaceDraft = (next: string) => { setPrevious(draft); setDraftText(next); };
  const write = () => run("write", (signal) => geminiTextCall(prompts.magicWrite(topic.trim() || "קריינות כללית"), { ...apiOpts, signal }), replaceDraft);
  const edit = (item: (typeof EDITS)[number]) => {
    if (!text) return showToast("אין עדיין טקסט לעריכה");
    void run(item.key, (signal) => geminiTextCall(item.prompt(text), { ...apiOpts, signal }), replaceDraft);
  };
  const matchStyle = () => {
    if (!text) return showToast("כתבו טקסט, והסגנון יותאם אליו");
    void run("tone", async (signal): Promise<string[]> => (await geminiTextCall(prompts.analyzeTone(text), { ...apiOpts, signal })).toLowerCase().match(/[a-z]+/g) ?? [], (words) => {
      const match = store.allStyles.find((s) => words.includes(s.value));
      if (!match) return showToast("לא זוהה סגנון מתאים");
      store.setStyle(match.value); showToast(`נבחר סגנון: ${match.label}`, "success");
    });
  };
  const generate = () => {
    if (!text) return showToast("כתבו טקסט לקריינות");
    if (!canCreate) return navigate("/login", { state: { from: "/narration" } });
    if (!store.currentApiKey) { showToast("כדי להפיק קריינות יש להוסיף מפתח Gemini"); return navigate("/settings"); }
    const { voice, style } = store;
    void run("generate", (signal) => geminiAudioCall(text, styleInstruction(store.allStyles, style), voice, { ...apiOpts, signal, onProgress: setProgress }), async (result) => {
      await store.addTrack({ blob: result.blob, duration: result.duration, title: text.replace(/\s+/g, " ").slice(0, 50), voice, style, kind: "narration", sourceText: text });
      showToast(result.notice ?? "הקריינות מוכנה ונשמרה בספרייה", "success");
    });
  };

  return (
    <>
      <PageHeader title="קריינות" text="כתבו או הדביקו טקסט, בחרו קול והפיקו הקלטה. טקסט ארוך מופק בחלקים ומתחבר לקובץ אחד." />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <section className="card" aria-label="טקסט והפקה">
          <div className="flex gap-2">
            <input value={topic} onChange={(e) => setTopic(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !working && write()} className="field" placeholder="נושא לכתיבה, למשל: הודעת פתיחה לקו מידע" aria-label="נושא לכתיבה אוטומטית" />
            <button onClick={write} disabled={working} className="btn btn-quiet shrink-0">{loadingKey === "write" ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}כתיבה</button>
          </div>
          <textarea data-guide="narration.text" value={draft} onChange={(e) => { setDraftText(e.target.value); setPrevious(null); }} rows={11} className="field mt-3 resize-y !text-base !leading-8" placeholder="הטקסט לקריינות" aria-label="הטקסט לקריינות" />
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {EDITS.map((item) => <button key={item.key} onClick={() => edit(item)} disabled={working} className="btn btn-quiet !min-h-9 !px-3 !py-1.5 text-xs">{loadingKey === item.key && <Loader2 size={13} className="animate-spin" />}{item.label}</button>)}
            {previous !== null && <button className="btn !min-h-9 !px-3 !py-1.5 text-xs text-brand hover:bg-soft" onClick={() => { setDraftText(previous); setPrevious(null); }}>חזרה לנוסח הקודם</button>}
            <span className="ms-auto text-xs tabular-nums text-mute">{draft.length.toLocaleString("he-IL")} תווים{estimate && ` · כ-${formatTime(letters / 13)} דק׳`}</span>
          </div>
          <div className="mt-5 grid gap-4 border-t border-line pt-5 sm:grid-cols-2">
            <div data-guide="narration.voice"><VoicePicker label="קול" voices={voices} loading={loading} value={store.voice} onChange={store.setVoice} /></div>
            <div data-guide="narration.style"><StylePicker onAuto={matchStyle} autoLoading={loadingKey === "tone"} /></div>
          </div>
          <div className="mt-5">{loadingKey === "generate" ? <Working progress={progress} onCancel={cancel} label="מפיק קריינות" /> : <button data-guide="narration.create" onClick={generate} disabled={working} className="btn btn-primary !min-h-12 w-full !text-base"><Mic size={18} />הפקת קריינות</button>}</div>
        </section>
        <section aria-label="הקלטות אחרונות">
          <h2 className="mb-3 font-bold text-ink">הקלטות אחרונות</h2>
          <div className="space-y-3">{tracks.length ? tracks.slice(0, 8).map((t) => <TrackCard key={t.id} track={t} />) : <Empty icon={Mic} title="עדיין אין הקלטות" text="ההקלטות נשמרות בדפדפן הזה ונשארות גם אחרי רענון." />}</div>
        </section>
      </div>
    </>
  );
}
