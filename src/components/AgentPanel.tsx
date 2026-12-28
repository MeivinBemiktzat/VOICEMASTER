import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowUp, Bot, Check, CircleSlash, Loader2, Mic, RotateCcw, Square, TriangleAlert, Wrench, X } from "lucide-react";
import { useAppStore } from "../lib/AppStore";
import { useAuth } from "../lib/AuthContext";
import { useToast } from "../lib/ToastContext";
import { useVoices } from "../hooks/useVoices";
import { answerAgent, clearAgent, sendToAgent, stopAgent, useAgent, type AgentStep } from "../lib/agent/agent";
import { customTools, deleteCustomTool } from "../lib/agent/customTools";
import type { AgentHost } from "../lib/agent/types";
import { getSelectedTextModel, transcribeAudio } from "../lib/gemini";
import { errorMessage } from "../lib/useAiAction";
import { openStudio } from "../lib/studio/store";
import { startRecording, type Recording } from "../lib/studio/recorder";
import { readText, writeText } from "../lib/storage";
import { Menu, formatTime } from "./ui";

const IDEAS = [
  "כתוב והפק קריינות של חצי דקה לפתיחת קו מידע טלפוני, עם מוזיקת רקע רגועה",
  "הסר שקטים מהקריינות באולפן, אזן את העוצמה והנמך את המוזיקה",
  "הדרך אותי עם חיצים איך מוסיפים מקצב לקריינות באולפן",
  "עבור למצב בהיר, צבע הדגשה טורקיז וטקסט גדול יותר",
];
const AUTO_SEND = "voicemaster_agent_autosend";

function StepLine({ step }: { step: AgentStep }) {
  const icon = step.status === "running" ? <Loader2 size={14} className="animate-spin text-brand" /> : step.status === "done" ? <Check size={14} className="text-ok" />
    : step.status === "cancelled" ? <CircleSlash size={14} className="text-mute" /> : <TriangleAlert size={14} className="text-danger" />;
  return (
    <li className="flex items-start gap-2 text-xs leading-5">
      <span className="mt-0.5 shrink-0">{icon}</span>
      <span className="min-w-0 text-mute"><span className="font-bold text-ink">{step.label}</span>{step.detail && <span className="block break-words">{step.detail}</span>}</span>
    </li>
  );
}

export default function AgentPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const store = useAppStore(), { user, canCreate } = useAuth(), showToast = useToast();
  const navigate = useNavigate(), location = useLocation(), { voices } = useVoices();
  const { messages, running, question } = useAgent();
  const [input, setInput] = useState(""), [autoSend, setAutoSend] = useState(() => readText(AUTO_SEND, "true") === "true");
  const [mic, setMic] = useState<"idle" | "recording" | "transcribing">("idle"), [seconds, setSeconds] = useState(0), [level, setLevel] = useState(0);
  const recording = useRef<Recording | null>(null), end = useRef<HTMLDivElement>(null), area = useRef<HTMLTextAreaElement>(null), alive = useRef(true);

  const host = useRef<AgentHost>(null as unknown as AgentHost);
  host.current = {
    ...store, voices, canCreate, page: location.pathname,
    navigate: (path) => navigate(path),
  };

  useEffect(() => { alive.current = true; return () => { alive.current = false; recording.current?.cancel(); }; }, []);
  useEffect(() => {
    if (open) { if (window.matchMedia("(pointer: fine)").matches) area.current?.focus(); }
    else if (recording.current) { recording.current.cancel(); recording.current = null; setMic("idle"); }
  }, [open]);
  useEffect(() => { if (open) end.current?.scrollIntoView({ block: "end" }); }, [messages, running, open, question]);
  useEffect(() => { const el = area.current; if (el) { el.style.height = "auto"; el.style.height = `${Math.min(180, el.scrollHeight)}px`; } }, [input]);

  const send = async (text: string) => {
    if (!text.trim() || running) return;
    if (!store.currentApiKey) return showToast("כדי להפעיל את הסוכן יש להוסיף מפתח Gemini בהגדרות");
    setInput("");
    if (store.ownerId) await openStudio(store.ownerId);
    await sendToAgent(text, () => host.current);
  };

  useEffect(() => {
    if (mic !== "recording") return;
    const started = Date.now();
    const timer = window.setInterval(() => {
      const elapsed = (Date.now() - started) / 1000;
      setSeconds(elapsed); setLevel(recording.current?.level() ?? 0);
      if (elapsed > 180) void finishRecording();
    }, 100);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mic]);

  const beginRecording = async () => {
    if (!store.currentApiKey) return showToast("כדי לתמלל דיבור יש להוסיף מפתח Gemini בהגדרות");
    try {
      const started = await startRecording({ voice: true, rate: 16000 });
      if (!alive.current) return started.cancel();
      recording.current = started; setSeconds(0); setMic("recording");
    } catch (error) { showToast(errorMessage(error)); }
  };
  const finishRecording = async () => {
    const active = recording.current;
    if (!active) return;
    recording.current = null; setMic("transcribing");
    try {
      const { blob, duration } = await active.stop();
      const text = duration < 0.4 ? "" : await transcribeAudio(blob, store.apiOpts);
      if (!alive.current) return;
      if (!text) showToast("לא נקלט דיבור. נסו שוב קרוב יותר למיקרופון.");
      else if (autoSend && !input.trim() && !running) void send(text);
      else setInput((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text));
    } catch (error) { showToast(errorMessage(error)); }
    finally { if (alive.current) { setMic("idle"); area.current?.focus(); } }
  };

  const tools = customTools();
  return (
    <section className="flex h-full flex-col bg-surface/95" aria-label="הסוכן האישי">
      <header className="flex items-center gap-2 border-b border-line px-4 py-3">
        <Bot size={20} className="shrink-0 text-brand" />
        <div className="min-w-0 flex-1">
          <h2 className="font-bold leading-tight text-ink">הסוכן האישי</h2>
          <p className="truncate text-xs text-mute" dir="ltr" style={{ textAlign: "right" }}>{getSelectedTextModel()}</p>
        </div>
        {tools.length > 0 && (
          <Menu align="end" button={(p) => <button {...p} className="btn-icon" title="הכלים שהסוכן בנה" aria-label="הכלים שהסוכן בנה"><Wrench size={17} /></button>} className="w-72">
            <p className="px-3 py-1.5 text-xs font-bold text-mute">הכלים שהסוכן בנה</p>
            {tools.map((t) => (
              <div key={t.name} className="flex items-start gap-1">
                <button className="menu-item flex-1 !block" onClick={() => setInput(`הפעל את הכלי "${t.title}" `)}><span className="block font-bold">{t.title}</span><span className="block text-xs leading-5 text-mute">{t.description}</span></button>
                <button data-close className="btn-icon !size-8" aria-label={`מחיקת הכלי ${t.title}`} onClick={() => { if (window.confirm(`למחוק את הכלי "${t.title}"?`)) deleteCustomTool(t.name); }}><X size={14} /></button>
              </div>
            ))}
          </Menu>
        )}
        {messages.length > 0 && <button className="btn-icon" onClick={clearAgent} title="שיחה חדשה" aria-label="שיחה חדשה"><RotateCcw size={17} /></button>}
        <button className="btn-icon" onClick={onClose} title="סגירה" aria-label="סגירת הסוכן"><X size={18} /></button>
      </header>

      <div className="scroll-thin flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {messages.length === 0 && (
          <div>
            <p className="text-sm leading-6 text-ink">כתבו או אמרו מה להפיק. הסוכן כותב, מקריא, עורך ומלחין באולפן, משנה הגדרות ועיצוב, ומדריך אתכם עם חיצים על המסך.</p>
            <ul className="mt-4 space-y-2">
              {IDEAS.map((idea) => <li key={idea}><button className="w-full rounded-lg border border-line px-3 py-2.5 text-start text-sm leading-6 text-ink hover:border-brand hover:bg-soft" onClick={() => { setInput(idea); area.current?.focus(); }}>{idea}</button></li>)}
            </ul>
          </div>
        )}
        {messages.map((m, i) => m.role === "user" ? (
          <div key={m.id} className="ms-8 w-fit max-w-full whitespace-pre-wrap break-words rounded-xl rounded-ss-sm bg-brand/15 px-3.5 py-2.5 text-sm leading-6 text-ink">{m.text}</div>
        ) : (
          <div key={m.id} className="space-y-2.5">
            {m.steps.length > 0 && <ul className="space-y-1.5 rounded-lg border border-line px-3 py-2.5">{m.steps.map((s) => <StepLine key={s.id} step={s} />)}</ul>}
            {m.text && <p className="whitespace-pre-wrap break-words text-sm leading-6 text-ink">{m.text}</p>}
            {m.error && <p className="flex items-start gap-2 text-sm leading-6 text-danger"><TriangleAlert size={16} className="mt-1 shrink-0" />{m.error}</p>}
            {running && i === messages.length - 1 && !m.steps.some((s) => s.status === "running") && <p className="flex items-center gap-2 text-sm text-mute"><Loader2 size={15} className="animate-spin" />חושב</p>}
          </div>
        ))}
        {question && (
          <div role="alertdialog" aria-label="אישור פעולה" className="rounded-lg border-2 border-sun p-3.5">
            <p className="whitespace-pre-wrap text-sm font-bold leading-6 text-ink">{question}</p>
            <div className="mt-3 flex gap-2"><button className="btn btn-primary !min-h-9" onClick={() => answerAgent(true)}>אישור</button><button className="btn btn-quiet !min-h-9" onClick={() => answerAgent(false)}>ביטול</button></div>
          </div>
        )}
        <div ref={end} />
      </div>

      <footer className="border-t border-line p-3">
        {!store.currentApiKey && <p className="mb-2 text-xs leading-5 text-mute">הסוכן פועל עם מפתח Gemini שלכם. <Link to="/settings" className="font-bold text-brand underline">הוספת מפתח</Link></p>}
        {store.currentApiKey && !canCreate && !user && <p className="mb-2 text-xs leading-5 text-mute">להפקת קריינות יש <Link to="/login" className="font-bold text-brand underline">להתחבר</Link>. עריכה ומוזיקה זמינות גם בלי חשבון.</p>}
        <div className="rounded-xl border border-line bg-bg focus-within:border-brand">
          {mic === "idle" ? (
            <textarea ref={area} rows={2} value={input} onChange={(e) => setInput(e.target.value)} aria-label="הודעה לסוכן" placeholder="מה לעשות?"
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(input); } }}
              className="scroll-thin block w-full resize-none bg-transparent px-3.5 pt-3 text-sm leading-6 text-ink placeholder:text-mute focus:outline-none" />
          ) : (
            <div className="flex h-[72px] items-center gap-3 px-3.5" role="status">
              {mic === "recording" ? <><span className="size-3 rounded-full bg-danger" style={{ transform: `scale(${1 + level * 1.6})` }} /><span className="text-sm text-ink">מקשיב <span dir="ltr" className="tabular-nums">{formatTime(seconds)}</span></span></>
                : <><Loader2 size={16} className="animate-spin text-brand" /><span className="text-sm text-ink">מתמלל</span></>}
            </div>
          )}
          <div className="flex items-center gap-1 p-1.5">
            {mic === "recording" ? <button className="btn btn-primary !min-h-9 !px-3" onClick={() => void finishRecording()}><Square size={14} />סיום הקלטה</button>
              : <button className="btn-icon" disabled={mic === "transcribing"} onClick={() => void beginRecording()} title="דיבור לסוכן" aria-label="דיבור לסוכן"><Mic size={18} /></button>}
            {mic === "recording" ? <button className="btn btn-quiet !min-h-9 !px-3" onClick={() => { recording.current?.cancel(); recording.current = null; setMic("idle"); }}>ביטול</button>
              : <label className="flex cursor-pointer items-center gap-1.5 text-xs text-mute"><input type="checkbox" checked={autoSend} onChange={(e) => { setAutoSend(e.target.checked); writeText(AUTO_SEND, String(e.target.checked)); }} className="size-3.5 accent-brand" />שליחה מיד אחרי תמלול</label>}
            <span className="flex-1" />
            {running ? <button className="btn btn-quiet !min-h-9 !px-3" onClick={stopAgent}><Square size={14} />עצירה</button>
              : <button className="inline-flex size-9 items-center justify-center rounded-lg bg-brand text-onbrand disabled:opacity-40" disabled={!input.trim() || mic !== "idle"} onClick={() => void send(input)} aria-label="שליחה" title="שליחה"><ArrowUp size={18} /></button>}
          </div>
        </div>
      </footer>
    </section>
  );
}
