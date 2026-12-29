import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Loader2, RefreshCw } from "lucide-react";
import { useAppStore } from "../../lib/AppStore";
import { errorMessage } from "../../lib/useAiAction";
import { getSelectedTextModel, getSelectedTtsModel, listModels, MODEL_AUDIO, MODEL_TEXT } from "../../lib/gemini";
import { DEFAULT_TUNING, ELEVEN_MODEL, forgetEleven, getElevenModel, getTuning, listElevenModels, setElevenModel, setTuning, supportsTags, type ElevenModel, type ElevenTuning } from "../../lib/elevenlabs";
import { DEVICE_MODELS, ENGINES, getDeviceModel, getEngine, getGroqModel, GROQ_MODELS, setDeviceModel, setEngine, setGroqModel, type TranscribeEngine } from "../../lib/transcribe";
import { Section, Toggle } from "./parts";

type Model = { name: string; displayName: string };
function classify(raw: any[]): { text: Model[]; tts: Model[] } {
  const models = raw.map((m) => ({ name: String(m.name || "").replace(/^models\//, ""), displayName: String(m.displayName || m.name || ""), methods: Array.isArray(m.supportedGenerationMethods) ? m.supportedGenerationMethods : [] }))
    .filter((m) => /^(gemini-|gemma-)/i.test(m.name));
  const id = (m: Model) => `${m.name} ${m.displayName}`;
  const isTts = (m: Model) => /tts|text.?to.?speech|speech.?generation/i.test(id(m));
  const notText = (m: Model) => /nano.?banana|imagen|image|embedding|embed|veo|lyria|music|robot|computer.?use|antigravity|aqa|transcribe|live|audio/i.test(id(m));
  return { tts: models.filter(isTts), text: models.filter((m) => !isTts(m) && !notText(m) && m.methods.includes("generateContent")) };
}

export default function ModelsSettings() {
  const { apiOpts } = useAppStore(), { currentApiKey, elevenKey } = apiOpts;
  const [models, setModels] = useState<{ text: Model[]; tts: Model[] }>({ text: [], tts: [] }), [loading, setLoading] = useState(false), [error, setError] = useState("");
  const [textModel, setTextModel] = useState(getSelectedTextModel), [ttsModel, setTtsModel] = useState(getSelectedTtsModel);
  const [eleven, setEleven] = useState<ElevenModel[]>([]), [elevenModel, chooseEleven] = useState(getElevenModel), [elevenError, setElevenError] = useState(""), [elevenLoading, setElevenLoading] = useState(false), [tuning, changeTuning] = useState<ElevenTuning>(getTuning);
  const [file, setFile] = useState(() => getEngine("file")), [mic, setMic] = useState(() => getEngine("mic")), [device, setDevice] = useState(getDeviceModel().id), [groq, setGroq] = useState(getGroqModel);

  useEffect(() => {
    const sync = () => { setTextModel(getSelectedTextModel()); setTtsModel(getSelectedTtsModel()); chooseEleven(getElevenModel()); };
    window.addEventListener("voicemaster:models", sync);
    return () => window.removeEventListener("voicemaster:models", sync);
  }, []);
  const load = useCallback(async () => {
    if (!currentApiKey) { setModels({ text: [], tts: [] }); return; }
    setLoading(true); setError("");
    try { setModels(classify(await listModels(apiOpts))); } catch (e) { setError(errorMessage(e)); } finally { setLoading(false); }
  }, [apiOpts, currentApiKey]);
  const loadEleven = useCallback(async () => {
    if (!elevenKey) return setEleven([]);
    setElevenLoading(true); setElevenError("");
    try { setEleven((await listElevenModels(apiOpts)).filter((m) => m.tts)); } catch (e) { setElevenError(errorMessage(e)); } finally { setElevenLoading(false); }
  }, [apiOpts, elevenKey]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void loadEleven(); }, [loadEleven]);

  const choose = (key: string, value: string) => { localStorage.setItem(key, value); window.dispatchEvent(new Event("voicemaster:models")); };
  const picker = (id: string, label: string, hint: string, list: Model[], value: string, fallback: string, onChange: (value: string) => void) => (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <select id={id} className="field" value={value} onChange={(e) => onChange(e.target.value)}>
        {[...new Map([...list.map((m) => [m.name, m.displayName] as const), ...(list.some((m) => m.name === value) ? [] : [[value, value] as const]), ...(list.some((m) => m.name === fallback) || value === fallback ? [] : [[fallback, fallback] as const])])]
          .map(([name, title]) => <option key={name} value={name}>{name === fallback ? "מומלץ: " : ""}{title}</option>)}
      </select>
      <p className="mt-1.5 text-xs leading-5 text-mute">{hint}</p>
    </div>
  );
  const refresh = (busy: boolean, action: () => void, disabled: boolean) => <button onClick={action} disabled={busy || disabled} className="btn-icon" title="רענון הרשימה" aria-label="רענון הרשימה">{busy ? <Loader2 size={17} className="animate-spin" /> : <RefreshCw size={17} />}</button>;
  const tune = (patch: Partial<ElevenTuning>) => { const next = { ...tuning, ...patch }; changeTuning(next); setTuning(next); };
  const slider = (key: "stability" | "similarity" | "style" | "speed", label: string, hint: string, min = 0, max = 1) => <label className="block"><span className="label flex justify-between"><span>{label}</span><span className="tabular-nums">{key === "speed" ? `${tuning[key].toFixed(2)}×` : `${Math.round(tuning[key] * 100)}%`}</span></span><input type="range" className="w-full" min={min} max={max} step={0.05} value={tuning[key]} onChange={(e) => tune({ [key]: +e.target.value })} /><span className="mt-1 block text-xs leading-5 text-mute">{hint}</span></label>;
  const current = eleven.find((m) => m.id === elevenModel), tags = supportsTags(elevenModel), engines = (id: string, label: string, hint: string, value: TranscribeEngine, change: (e: TranscribeEngine) => void) => <div><label className="label" htmlFor={id}>{label}</label><select id={id} className="field" value={value} onChange={(e) => change(e.target.value as TranscribeEngine)}>{ENGINES.map((e) => <option key={e.value} value={e.value}>{e.label}</option>)}</select><p className="mt-1.5 text-xs leading-5 text-mute">{hint}</p></div>;

  return (
    <>
      <Section title="Gemini" guide="settings.models" action={refresh(loading, () => void load(), !currentApiKey)}>
        <div className="grid gap-5 sm:grid-cols-2">
          {picker("text-model", "מודל שפה", "משמש לכתיבה, לעריכה ולסוכן האישי. הסוכן צריך מודל שתומך בהפעלת כלים, כמו מודלי Gemini.", models.text, textModel, MODEL_TEXT, (v) => choose("voicemaster_text_model", v))}
          {picker("tts-model", "מודל קריינות", "מודלי 3.8 הם העדכניים והיציבים ביותר. אם המודל חסום למפתח שלכם, המערכת תעבור לחלופה ותודיע.", models.tts, ttsModel, MODEL_AUDIO, (v) => choose("voicemaster_tts_model", v))}
        </div>
        {!currentApiKey && <p className="mt-3 text-sm text-mute">הרשימה המלאה נטענת מ-Google אחרי <Link to="/settings/keys" className="font-bold text-brand underline">הוספת מפתח</Link>.</p>}
        {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
      </Section>
      <Section title="ElevenLabs" guide="settings.eleven" action={refresh(elevenLoading, () => { forgetEleven(); void loadEleven(); }, !elevenKey)}>
        {!elevenKey ? <p className="text-sm text-mute">המודלים והקולות נטענים אוטומטית אחרי <Link to="/settings/keys" className="font-bold text-brand underline">הוספת מפתח</Link>.</p> : <>
          <label className="label" htmlFor="eleven-model">מודל קריינות</label>
          <select id="eleven-model" className="field" value={elevenModel} onChange={(e) => setElevenModel(e.target.value)}>{[...eleven, ...(current ? [] : [{ id: elevenModel, name: elevenModel, hebrew: true, rate: 1 } as ElevenModel])].map((m) => <option key={m.id} value={m.id}>{m.id === ELEVEN_MODEL ? "מומלץ: " : ""}{m.name}{m.hebrew ? "" : " (ללא עברית)"}{m.rate !== 1 ? `, ${m.rate} קרדיט לתו` : ""}</option>)}</select>
          <p className="mt-1.5 text-xs leading-5 text-mute">{tags ? "מבין הנחיות קוליות בסוגריים מרובעים." : "ההנחיות הקוליות מתורגמות לכוונון של הקול, בקירוב."}{current && !current.hebrew && " המודל אינו תומך רשמית בעברית."}</p>
          {elevenError && <p role="alert" className="mt-2 text-sm text-danger">{elevenError}</p>}
          <div className="mt-5 grid gap-5 sm:grid-cols-2">
            {slider("stability", "יציבות", "נמוך: יותר הבעה. גבוה: הגשה אחידה.")}
            {!/_v3/.test(elevenModel) && slider("similarity", "דמיון לקול המקורי", "כמה להיצמד לקול שנבחר.")}
            {!tags && <>{slider("style", "הדגשת הסגנון", "מחזק את האופי של הקול.")}{slider("speed", "מהירות", "קצב הדיבור.", 0.7, 1.2)}</>}
          </div>
          {!tags && <Toggle label="חיזוק הדמיון לדובר" checked={tuning.boost} onChange={(boost) => tune({ boost })} />}
          <button className="btn btn-quiet mt-3" onClick={() => tune(DEFAULT_TUNING)}>איפוס הכוונון</button>
        </>}
      </Section>
      <Section title="תמלול" guide="settings.transcribe">
        <div className="grid gap-5 sm:grid-cols-2">
          {engines("engine-file", "תמלול קבצים", "במכשיר: פרטי וללא עלות. הקובץ אינו נשלח לשום מקום.", file, (e) => { setFile(e); setEngine("file", e); })}
          {engines("engine-mic", "דיבור לסוכן", "איך הדיבור שלכם בצ'אט הופך לטקסט.", mic, (e) => { setMic(e); setEngine("mic", e); })}
          <div><label className="label" htmlFor="device-model">המודל במכשיר</label><select id="device-model" className="field" value={device} onChange={(e) => { setDevice(e.target.value); setDeviceModel(e.target.value); }}>{DEVICE_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}, הורדה של {m.size} מ״ב</option>)}</select><p className="mt-1.5 text-xs leading-5 text-mute">{DEVICE_MODELS.find((m) => m.id === device)?.hint}</p></div>
          <div><label className="label" htmlFor="groq-model">המודל ב-Groq</label><select id="groq-model" className="field" value={groq} onChange={(e) => { setGroq(e.target.value); setGroqModel(e.target.value); }}>{GROQ_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select><p className="mt-1.5 text-xs leading-5 text-mute">{GROQ_MODELS.find((m) => m.id === groq)?.hint}</p></div>
        </div>
      </Section>
    </>
  );
}
