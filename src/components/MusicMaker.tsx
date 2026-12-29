import { useState } from "react";
import { Link } from "react-router-dom";
import { Music } from "lucide-react";
import { createMusic, MOODS, type MusicEngine, type MusicResult } from "../lib/music";
import { useAppStore } from "../lib/AppStore";
import { useAiAction } from "../lib/useAiAction";
import { Working } from "./ui";

const ENGINES: Array<{ value: MusicEngine; label: string; hint: string }> = [
  { value: "mood", label: "מצב רוח", hint: "מיידי, בלי מפתח ובלי מכסה" },
  { value: "gemini", label: "לפי תיאור", hint: "Gemini מלחין לפי התיאור שלכם" },
  { value: "lyria", label: "Lyria", hint: "מודל המוזיקה של Google. דורש מפתח בתשלום" },
  { value: "eleven", label: "ElevenLabs", hint: "מודל המוזיקה של ElevenLabs. דורש מפתח בתוכנית בתשלום" },
];

/** טופס יצירת מוזיקה. משותף לעמוד המוזיקה ולאולפן. */
export default function MusicMaker({ seconds: initial, onReady, submitLabel = "יצירת מוזיקה" }: { seconds: number; onReady: (result: MusicResult, seconds: number) => Promise<void> | void; submitLabel?: string }) {
  const { apiOpts } = useAppStore(), { loadingKey, run, cancel } = useAiAction();
  const [engine, setEngine] = useState<MusicEngine>("mood"), [mood, setMood] = useState("calm"), [seconds, setSeconds] = useState(initial);
  const [brief, setBrief] = useState("מוזיקת רקע רגועה לקריינות, ללא מלודיה בולטת");
  const needsKey = engine !== "mood" && !(engine === "eleven" ? apiOpts.elevenKey : apiOpts.currentApiKey), current = ENGINES.find((e) => e.value === engine)!;
  const create = () => void run("music", (signal) => createMusic({ engine, mood, brief: brief.trim(), seconds }, { ...apiOpts, signal }), (result) => onReady(result, seconds));
  return (
    <div className="space-y-4" data-guide="music.maker">
      <div>
        <div className="segmented w-full" role="group" aria-label="אופן היצירה">{ENGINES.map((e) => <button key={e.value} type="button" className="flex-1" aria-pressed={engine === e.value} onClick={() => setEngine(e.value)}>{e.label}</button>)}</div>
        <p className="mt-1.5 text-xs text-mute">{current.hint}</p>
      </div>
      {engine === "mood"
        ? <div className="grid grid-cols-2 gap-1.5">{MOODS.map((m) => <button key={m.id} type="button" aria-pressed={mood === m.id} onClick={() => setMood(m.id)} className={`rounded-lg border px-3 py-2 text-sm font-bold ${mood === m.id ? "border-brand bg-brand/15 text-brand" : "border-line text-ink hover:bg-soft"}`}>{m.label}</button>)}</div>
        : <textarea value={brief} onChange={(e) => setBrief(e.target.value)} rows={3} className="field resize-y" aria-label="תיאור המוזיקה" />}
      <label className="block"><span className="label flex justify-between"><span>אורך</span><span className="tabular-nums">{seconds} שנ׳</span></span><input type="range" min={10} max={engine === "mood" ? 600 : 300} step={5} value={seconds} onChange={(e) => setSeconds(+e.target.value)} className="w-full" /></label>
      {needsKey ? <p className="text-sm text-mute">נדרש מפתח {engine === "eleven" ? "ElevenLabs" : "Gemini"}. <Link to="/settings/keys" className="font-bold text-brand underline">הוספת מפתח</Link></p>
        : loadingKey ? <Working onCancel={cancel} label="מלחין ומעבד" />
        : <button type="button" onClick={create} disabled={engine !== "mood" && !brief.trim()} className="btn btn-primary w-full"><Music size={17} />{submitLabel}</button>}
    </div>
  );
}
