import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AudioLines, Captions, Copy, Download, FileAudio, Mic, Sparkles, Upload, UserRound, Wand2, X } from "lucide-react";
import { useAppStore } from "../lib/AppStore";
import { useToast } from "../lib/ToastContext";
import { useAiAction } from "../lib/useAiAction";
import { useVoices } from "../hooks/useVoices";
import { DEVICE_MODELS, ENGINES, engineReady, getDeviceModel, getEngine, GROQ_MODELS, getGroqModel, hasWebGpu, LANGUAGES, setDeviceModel, setEngine, setGroqModel, toSpeechPcm, toSrt, toVtt, transcribe, type TimedText, type TranscribeEngine } from "../lib/transcribe";
import { elevenChangeVoice, elevenIsolate, elevenSound } from "../lib/elevenlabs";
import { audioDuration } from "../lib/studio/longAudio";
import { openInStudio } from "../lib/studio/store";
import { downloadBlob } from "../lib/studio/exporter";
import { notify } from "../lib/notify";
import AudioPlayer from "../components/AudioPlayer";
import VoicePicker from "../components/VoicePicker";
import TrackCard from "../components/TrackCard";
import { PageHeader, Working, formatTime } from "../components/ui";

const SAVED = "voicemaster_transcript";
interface Transcript extends TimedText { name: string }
const loadTranscript = (): Transcript | null => { try { const t = JSON.parse(localStorage.getItem(SAVED) || "null"); return t && typeof t.text === "string" && Array.isArray(t.segments) ? t : null; } catch { return null; } };
const NeedKey = ({ name }: { name: string }) => <p className="text-sm leading-6 text-mute">נדרש מפתח {name}. <Link to="/settings/keys" className="font-bold text-brand underline">הוספת מפתח</Link> או <Link to="/guide/keys" className="font-bold text-brand underline">מדריך להוצאת מפתח</Link></p>;

/** תמלול, ניקוי רעש, החלפת קול ואפקטים לפי תיאור. */
export default function Tools() {
  const store = useAppStore(), { apiOpts } = store, toast = useToast(), navigate = useNavigate(), [params] = useSearchParams();
  const text = useAiAction("transcribe"), audio = useAiAction("audio-tools"), sound = useAiAction("ai-sound"), { voices, loading } = useVoices("elevenlabs");
  const [file, setFile] = useState<{ blob: Blob; name: string; duration?: number } | null>(null), [engine, chooseEngine] = useState<TranscribeEngine>(() => getEngine("file")), [language, setLanguage] = useState("he"), [device, setDevice] = useState(getDeviceModel().id), [groq, setGroq] = useState(getGroqModel()), [gpu, setGpu] = useState(true);
  const [result, setResult] = useState<Transcript | null>(loadTranscript), [voice, setVoice] = useState(""), [prompt, setPrompt] = useState(""), [seconds, setSeconds] = useState(0), [loop, setLoop] = useState(false);
  const url = useMemo(() => (file ? URL.createObjectURL(file.blob) : ""), [file]), chosen = params.get("track"), made = store.tracks.filter((t) => t.kind === "audio");
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  useEffect(() => { void hasWebGpu().then(setGpu); }, []);
  useEffect(() => { const t = store.tracks.find((x) => x.id === chosen); if (t) setFile({ blob: t.blob, name: t.title, duration: t.duration }); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [chosen, store.storageReady]);
  useEffect(() => { try { if (result) localStorage.setItem(SAVED, JSON.stringify(result)); else localStorage.removeItem(SAVED); } catch { /* תמלול ארוך מהמקום שנותר: נשאר על המסך */ } }, [result]);
  useEffect(() => { if (!voice && voices.length) setVoice((voices.find((v) => v.gender === "male") ?? voices[0]).id); }, [voice, voices]);

  const pick = (f?: File | null) => { if (!f) return; if (!/^(audio|video)\//.test(f.type) && !/\.(mp3|wav|m4a|ogg|opus|flac|aac|webm|mp4|mov)$/i.test(f.name)) return toast("בחרו קובץ שמע או וידאו"); setFile({ blob: f, name: f.name.replace(/\.[^.]+$/, "") }); };
  const start = () => { if (!file) return; void text.run("transcribe", async (signal) => {
    text.setProgress({ done: 0, total: 0, message: "פותח את הקובץ" });
    const samples = await toSpeechPcm(file.blob);
    return transcribe(engine, samples, { ...apiOpts, signal, language: language || undefined, onProgress: (p) => { text.setProgress({ done: 0, total: 0, message: p.message, fraction: p.fraction }); } });
  }, (r) => { if (!r.text) return toast("לא זוהה דיבור בהקלטה"); setResult({ ...r, name: file.name }); notify({ type: "speech", title: "התמלול מוכן", body: file.name, href: "/tools" }); }); };
  const save = async (blob: Blob, title: string, voiceId: string, model: string) => { const duration = await audioDuration(blob); await store.addTrack({ blob, duration, title, voice: voiceId, style: "", kind: "audio", model }); toast("הקובץ מוכן ונשמר בספרייה", "success"); };
  const isolate = () => file && void audio.run("isolate", (signal) => elevenIsolate(file.blob, { ...apiOpts, signal }), (b) => save(b, `${file.name} (נקי מרעש)`, "", "audio-isolation"));
  const change = () => file && voice && void audio.run("voice", (signal) => elevenChangeVoice(file.blob, voice, { ...apiOpts, signal }), (b) => save(b, `${file.name} (קול אחר)`, voice, "eleven_voice_changer_v2"));
  const createSound = () => void sound.run("sound", (signal) => elevenSound(prompt.trim(), seconds || undefined, { ...apiOpts, signal }, loop), (b) => save(b, prompt.trim().slice(0, 50), "", "eleven_text_to_sound_v3"));
  const copy = async () => { try { await navigator.clipboard.writeText(result!.text); toast("הטקסט הועתק", "success"); } catch { toast("לא ניתן להעתיק"); } };
  const download = (body: string, extension: string) => downloadBlob(new Blob(["\uFEFF", body], { type: "text/plain;charset=utf-8" }), `${result!.name}.${extension}`);
  const current = ENGINES.find((e) => e.value === engine)!, model = DEVICE_MODELS.find((m) => m.id === device)!, blocked = engine === "device" && !!model.gpu && !gpu;

  return (
    <>
      <PageHeader title="תמלול וכלי שמע" text="העלו הקלטה כדי לתמלל אותה, לנקות ממנה רעש או להחליף בה את הקול." />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          <section className="card space-y-4" aria-label="תמלול" data-guide="tools.transcribe">
            {file ? (
              <div><div className="mb-2 flex items-center gap-2"><FileAudio size={18} className="text-brand" /><b className="min-w-0 flex-1 truncate text-ink">{file.name}</b><button className="btn-icon !size-8" onClick={() => setFile(null)} aria-label="הסרת הקובץ" title="הסרת הקובץ"><X size={16} /></button></div>
                <AudioPlayer id={`file-${file.name}-${file.blob.size}`} src={url} blob={file.blob} duration={file.duration} title={file.name} /></div>
            ) : (
              <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-line px-6 py-9 text-center transition-colors hover:border-brand focus-within:border-brand" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files[0]); }}>
                <Upload size={26} className="text-brand" /><b className="text-ink">בחירת קובץ, או גרירה לכאן</b><span className="text-sm text-mute">MP3, WAV, M4A, OGG או MP4</span>
                <input type="file" accept="audio/*,video/*" className="sr-only" data-testid="tools-file" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
              </label>
            )}
            {!file && store.tracks.length > 0 && <select className="field" aria-label="בחירה מהספרייה" value="" onChange={(e) => { const t = store.tracks.find((x) => x.id === e.target.value); if (t) setFile({ blob: t.blob, name: t.title, duration: t.duration }); }}><option value="">או בחירה מהספרייה</option>{store.tracks.slice(0, 100).map((t) => <option key={t.id} value={t.id}>{t.title}{t.duration ? ` (${formatTime(t.duration)})` : ""}</option>)}</select>}
            <div>
              <div className="segmented flex-wrap" role="group" aria-label="מנוע התמלול">{ENGINES.map((e) => <button key={e.value} type="button" aria-pressed={engine === e.value} onClick={() => { chooseEngine(e.value); setEngine("file", e.value); }}>{e.label}</button>)}</div>
              <p className="mt-1.5 text-xs leading-5 text-mute">{current.hint}</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label className="label" htmlFor="stt-language">שפת ההקלטה</label><select id="stt-language" className="field" value={language} onChange={(e) => setLanguage(e.target.value)}>{LANGUAGES.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}</select></div>
              {engine === "device" && <div><label className="label" htmlFor="stt-model">מודל</label><select id="stt-model" className="field" value={device} onChange={(e) => { setDevice(e.target.value); setDeviceModel(e.target.value); }}>{DEVICE_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}, הורדה של {m.size} מ״ב</option>)}</select><p className="mt-1 text-xs text-mute">{model.hint}</p></div>}
              {engine === "groq" && <div><label className="label" htmlFor="stt-groq">מודל</label><select id="stt-groq" className="field" value={groq} onChange={(e) => { setGroq(e.target.value); setGroqModel(e.target.value); }}>{GROQ_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}, {m.hint}</option>)}</select></div>}
            </div>
            {blocked && <p role="alert" className="text-sm text-danger">הדפדפן הזה אינו תומך ב-WebGPU. בחרו במודל המאוזן או המהיר.</p>}
            {text.loadingKey ? <Working progress={text.progress} onCancel={text.cancel} label="מתמלל" /> : !engineReady(engine, apiOpts) ? <NeedKey name={current.label} /> : <button className="btn btn-primary !min-h-12 w-full !text-base" disabled={!file || blocked} onClick={start}><Captions size={18} />תמלול</button>}
          </section>
          {result && (
            <section className="card space-y-3" aria-label="התמלול">
              <div className="flex items-center gap-2"><h2 className="min-w-0 flex-1 truncate font-bold text-ink">{result.name}</h2><button className="btn-icon" onClick={() => { if (window.confirm("למחוק את התמלול?")) setResult(null); }} aria-label="מחיקת התמלול" title="מחיקת התמלול"><X size={16} /></button></div>
              <textarea className="field resize-y !leading-7" rows={12} aria-label="הטקסט שתומלל" value={result.text} onChange={(e) => setResult({ ...result, text: e.target.value })} />
              <div className="flex flex-wrap gap-2">
                <button className="btn btn-quiet" onClick={() => void copy()}><Copy size={16} />העתקה</button>
                <button className="btn btn-quiet" onClick={() => { store.setDraftText(result.text); navigate("/narration"); }}><Mic size={16} />לקריינות</button>
                <button className="btn btn-quiet" onClick={() => download(result.text, "txt")}><Download size={16} />טקסט</button>
                {result.segments.length > 0 && <><button className="btn btn-quiet" title="הכתוביות לפי התמלול המקורי" onClick={() => download(toSrt(result.segments), "srt")}><Download size={16} />כתוביות SRT</button><button className="btn btn-quiet" onClick={() => download(toVtt(result.segments), "vtt")}><Download size={16} />VTT</button></>}
              </div>
            </section>
          )}
        </div>
        <div className="space-y-5">
          <section className="card space-y-4" aria-label="עיבוד ההקלטה" data-guide="tools.voice">
            <div><h2 className="font-bold text-ink">ניקוי והחלפת קול</h2><p className="mt-1 text-sm leading-6 text-mute">בעזרת ElevenLabs. ההקלטה המקורית נשארת כפי שהיא, והתוצאה נשמרת בספרייה.</p></div>
            {!apiOpts.elevenKey ? <NeedKey name="ElevenLabs" /> : audio.loadingKey ? <Working onCancel={audio.cancel} label={audio.loadingKey === "voice" ? "מחליף את הקול" : "מנקה רעשים"} /> : <>
              <button className="btn btn-outline w-full" disabled={!file} onClick={isolate}><Wand2 size={16} />ניקוי רעשי רקע</button>
              <VoicePicker label="הקול החדש" voices={voices} loading={loading} value={voice} onChange={setVoice} />
              <button className="btn btn-outline w-full" disabled={!file || !voice} onClick={change}><UserRound size={16} />החלפת הקול</button>
              {!file && <p className="text-xs text-mute">בחרו קודם קובץ או הקלטה.</p>}
            </>}
          </section>
          <section className="card space-y-3" aria-label="אפקט לפי תיאור" data-guide="tools.sound">
            <div><h2 className="font-bold text-ink">אפקט קולי לפי תיאור</h2><p className="mt-1 text-sm text-mute">תארו צליל, והוא ייווצר ב-ElevenLabs.</p></div>
            {!apiOpts.elevenKey ? <NeedKey name="ElevenLabs" /> : <>
              <input className="field" value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="למשל: דלת עץ כבדה נטרקת" aria-label="תיאור הצליל" />
              <div className="flex flex-wrap items-center gap-4"><label className="flex items-center gap-2 text-sm text-ink">אורך<select className="field !w-auto !py-1.5" value={seconds} onChange={(e) => setSeconds(+e.target.value)}><option value={0}>אוטומטי</option>{[1, 2, 3, 5, 10, 20, 30].map((s) => <option key={s} value={s}>{s} שנ׳</option>)}</select></label><label className="flex items-center gap-2 text-sm text-ink"><input type="checkbox" className="size-4 accent-brand" checked={loop} onChange={(e) => setLoop(e.target.checked)} />מתאים ללולאה</label></div>
              {sound.loadingKey ? <Working onCancel={sound.cancel} label="יוצר את הצליל" /> : <button className="btn btn-primary w-full" disabled={!prompt.trim()} onClick={createSound}><Sparkles size={16} />יצירת הצליל</button>}
            </>}
          </section>
          {made.length > 0 && <section aria-label="קבצים שנוצרו"><h2 className="mb-3 font-bold text-ink">נוצרו כאן</h2><div className="space-y-3">{made.slice(0, 6).map((t) => <TrackCard key={t.id} track={t} />)}</div></section>}
          {file && <button className="btn btn-quiet w-full" onClick={() => { const t = store.tracks.find((x) => x.blob === file.blob); void (t ? openInStudio(t) : store.addTrack({ blob: file.blob, title: file.name, voice: "קובץ מהמחשב", style: "", kind: "audio", duration: file.duration, quiet: true }).then(openInStudio)).then(() => navigate("/editor")).catch((e) => toast(String(e?.message || e))); }}><AudioLines size={16} />פתיחת הקובץ באולפן</button>}
        </div>
      </div>
    </>
  );
}
