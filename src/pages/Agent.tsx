import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowUp, AudioLines, Brain, Copy, Download, EllipsisVertical, FileAudio, Files, History, Loader2, MessageSquareDashed, Mic, PanelRight, Paperclip, Pencil, PhoneOutgoing, Pin, PinOff, Plus, Podcast, RefreshCw, Search, Settings2, Square, Trash2, TriangleAlert, Volume2, VolumeX, Wrench, X } from "lucide-react";
import { useAppStore } from "../lib/AppStore";
import { useAuth } from "../lib/AuthContext";
import { useToast } from "../lib/ToastContext";
import { duplicateChat, exportChat, newChat, openChat, pinChat, removeChats, renameChat, resend, searchChats, sendToAgent, stopAgent, useAgent, type AgentMessage } from "../lib/agent/agent";
import type { Chat } from "../lib/agent/chatDb";
import { customTools, deleteCustomTool } from "../lib/agent/customTools";
import { getSelectedTextModel } from "../lib/gemini";
import { ENGINES, engineReady, getEngine, setEngine, toSpeechPcm, transcribe, type TranscribeEngine } from "../lib/transcribe";
import { audioDuration } from "../lib/studio/longAudio";
import { errorMessage } from "../lib/useAiAction";
import { downloadBlob } from "../lib/studio/exporter";
import { openStudio } from "../lib/studio/store";
import { startRecording, type Recording } from "../lib/studio/recorder";
import { readText, writeText } from "../lib/storage";
import { Menu, formatTime } from "../components/ui";
import { ChatAudio, ChatSteps, useReader } from "../components/ChatParts";
import Mascot, { type MascotMood } from "../components/Mascot";
import Markdown, { plainMarkdown } from "../components/Markdown";
import Directed from "../components/Directed";
import { useFeedback } from "../components/Feedback";
import AgentMemory from "../components/AgentMemory";
import { AgentQuestion } from "../components/AgentStatus";

const IDEAS = [
  { icon: Mic, title: "קריינות לקו טלפוני", text: "כתוב והפק קריינות של חצי דקה לפתיחת קו מידע טלפוני, עם מוזיקת רקע רגועה" },
  { icon: Podcast, title: "פודקאסט קצר", text: "הפק פודקאסט של כ-3 דקות בין שני דוברים על בחירת מיקרופון להקלטה ביתית" },
  { icon: AudioLines, title: "ליטוש הקלטה", text: "הסר שקטים מהקריינות באולפן, אזן את העוצמה והנמך את המוזיקה" },
  { icon: PhoneOutgoing, title: "המערכת הטלפונית", text: "הצג את השלוחות במערכת הטלפונית שלי והצע לאן להעלות את הקריינות האחרונה" },
  { icon: History, title: "המשך עבודה", text: "על מה עבדנו לאחרונה? הצע איך להמשיך" },
  { icon: Settings2, title: "התאמת האתר", text: "עבור למצב בהיר, צבע הדגשה טורקיז וטקסט גדול יותר" },
];
const AUTO_SEND = "voicemaster_agent_autosend";
/** טיוטה שנשמרת כשיוצאים מהעמוד וחוזרים. */
let draft = "";

function groupOf(chat: Chat): string {
  if (chat.pinned) return "מוצמדות";
  const midnight = new Date().setHours(0, 0, 0, 0), days = Math.ceil((midnight - chat.updatedAt) / 86_400_000);
  return days <= 0 ? "היום" : days === 1 ? "אתמול" : days <= 7 ? "השבוע האחרון" : days <= 30 ? "החודש האחרון" : "ישנות יותר";
}
const GROUPS = ["מוצמדות", "היום", "אתמול", "השבוע האחרון", "החודש האחרון", "ישנות יותר"];

const saveText = (chat: Chat) => downloadBlob(new Blob(["\uFEFF", exportChat(chat)], { type: "text/plain;charset=utf-8" }), `${chat.title}.txt`);
function ChatActions({ chat, onRename }: { chat: Chat; onRename: () => void }) {
  return (
    <>
      <button className="menu-item" onClick={onRename}><Pencil size={15} />שינוי שם</button>
      {!chat.temporary && <button className="menu-item" onClick={() => pinChat(chat.id, !chat.pinned)}>{chat.pinned ? <PinOff size={15} /> : <Pin size={15} />}{chat.pinned ? "ביטול הצמדה" : "הצמדה למעלה"}</button>}
      <button className="menu-item" onClick={() => duplicateChat(chat.id)}><Files size={15} />{chat.temporary ? "שמירה כשיחה רגילה" : "שכפול"}</button>
      <button className="menu-item" onClick={() => saveText(chat)}><Download size={15} />הורדה כקובץ טקסט</button>
      <button className="menu-item !text-danger" onClick={() => { if (window.confirm(`למחוק את השיחה "${chat.title}"?`)) void removeChats([chat.id]); }}><Trash2 size={15} />מחיקה</button>
    </>
  );
}
function RenameField({ chat, onDone, className = "" }: { chat: Chat; onDone: () => void; className?: string }) {
  const cancelled = useRef(false);
  return <input autoFocus defaultValue={chat.title} maxLength={80} aria-label="שם השיחה" className={`min-w-0 flex-1 rounded-md border border-brand bg-bg px-2 py-1.5 text-sm text-ink focus:outline-none ${className}`} onFocus={(e) => e.target.select()}
    onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { cancelled.current = true; e.currentTarget.blur(); } }} onBlur={(e) => { if (!cancelled.current) renameChat(chat.id, e.target.value); onDone(); }} />;
}

function ChatList({ onPick }: { onPick: () => void }) {
  const { chats, activeId, runningId, ready } = useAgent(), [query, setQuery] = useState(""), [renaming, setRenaming] = useState<string | null>(null);
  const saved = useMemo(() => chats.filter((c) => !c.temporary), [chats]), found = useMemo(() => (query.trim() ? searchChats(query, saved) : saved.map((chat) => ({ chat, excerpt: "" }))), [query, saved]);
  const sorted = [...found].sort((a, b) => b.chat.updatedAt - a.chat.updatedAt);
  return (
    <div className="flex h-full flex-col" data-guide="agent.chats">
      <div className="space-y-2 p-3">
        <button className="btn btn-primary w-full" onClick={() => { newChat(); onPick(); }}><Plus size={17} />שיחה חדשה</button>
        {saved.length > 0 && <label className="relative block"><Search size={15} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-mute" /><input type="search" className="field !min-h-9 !py-1.5 !ps-9 text-sm" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="חיפוש בשיחות" aria-label="חיפוש בשיחות" /></label>}
      </div>
      <nav className="scroll-thin min-h-0 flex-1 overflow-y-auto px-2 pb-3" aria-label="שיחות">
        {!ready ? <Loader2 size={18} className="mx-auto mt-6 animate-spin text-mute" /> : !sorted.length && <p className="px-3 py-4 text-sm leading-6 text-mute">{query ? "לא נמצאו שיחות מתאימות." : "השיחות יישמרו כאן."}</p>}
        {GROUPS.map((group) => {
          const items = sorted.filter(({ chat }) => groupOf(chat) === group);
          return items.length > 0 && (
            <section key={group} className="mt-2 first:mt-0"><h3 className="px-3 py-1.5 text-xs font-bold text-mute">{group}</h3>
              <ul>{items.map(({ chat, excerpt }) => (
                <li key={chat.id} className={`group flex items-center rounded-lg pe-1 ${chat.id === activeId ? "bg-brand/15" : "hover:bg-soft"}`}>
                  {renaming === chat.id ? <RenameField chat={chat} onDone={() => setRenaming(null)} className="m-1" /> : (
                    <button className="min-w-0 flex-1 px-3 py-2 text-start" aria-current={chat.id === activeId || undefined} onClick={() => { openChat(chat.id); onPick(); }} onDoubleClick={() => setRenaming(chat.id)}>
                      <span className={`flex items-center gap-1.5 text-sm ${chat.id === activeId ? "font-bold text-ink" : "text-ink"}`}>{chat.id === runningId && <Loader2 size={13} className="shrink-0 animate-spin text-brand" />}<span className="truncate">{chat.title}</span></span>
                      {excerpt && <span className="block truncate text-xs leading-5 text-mute">{excerpt}</span>}
                    </button>
                  )}
                  <Menu align="end" button={(p) => <button {...p} className={`btn-icon !size-8 focus-visible:opacity-100 lg:group-hover:opacity-100 ${p["aria-expanded"] || chat.id === activeId ? "" : "lg:opacity-0"}`} aria-label={`אפשרויות לשיחה ${chat.title}`}><EllipsisVertical size={16} /></button>}><ChatActions chat={chat} onRename={() => setRenaming(chat.id)} /></Menu>
                </li>
              ))}</ul>
            </section>
          );
        })}
      </nav>
      {saved.length > 1 && !query && <button className="border-t border-line px-4 py-2.5 text-start text-xs font-bold text-mute hover:text-danger" onClick={() => { if (window.confirm(`למחוק את כל ${saved.length} השיחות? אי אפשר לשחזר אותן.`)) void removeChats(saved.map((c) => c.id)); }}>מחיקת כל השיחות</button>}
    </div>
  );
}

/** תשובה אחת של הסוכן: מה ביצע, הטקסט, ההקלטות, והפעולות על התשובה. */
function AgentReply({ m, live, last, question, reader, busy, onCopy, onAgain }: { m: Extract<AgentMessage, { role: "agent" }>; live: boolean; last: boolean; question: string; reader: ReturnType<typeof useReader>; busy: boolean; onCopy: (text: string) => Promise<void>; onAgain?: () => void }) {
  const feedback = useFeedback({ id: m.id, question, answer: m.text || m.error, tools: [...new Set(m.steps.map((s) => s.name))].slice(0, 20), model: m.model });
  return (
    <div className="space-y-3">
      <ChatSteps steps={m.steps} live={live} />
      {m.text && <Markdown text={m.text} />}
      {[...new Set(m.steps.flatMap((s) => s.audio ?? []))].map((id) => <ChatAudio key={id} id={id} />)}
      {m.error && <p className="flex items-start gap-2 text-sm leading-6 text-danger"><TriangleAlert size={16} className="mt-1 shrink-0" />{m.error}</p>}
      {live && !m.steps.some((s) => s.status === "running") && <p className="flex items-center gap-1.5 text-sm text-mute" role="status"><span className="sr-only">חושב</span>{[0, 1, 2].map((n) => <span key={n} className="size-2 animate-pulse rounded-full bg-brand" style={{ animationDelay: `${n * 0.2}s` }} />)}</p>}
      {!live && <div className="flex items-center gap-0.5 text-xs text-mute">
        {m.text && <button className="btn-icon !size-7" onClick={() => void onCopy(plainMarkdown(m.text))} title="העתקה" aria-label="העתקת התשובה"><Copy size={13} /></button>}
        {m.text && reader.ready && <button className="btn-icon !size-7" aria-pressed={reader.reading === m.id} onClick={() => reader.read(m.id, plainMarkdown(m.text))} title={reader.reading === m.id ? "עצירת ההקראה" : "הקראה"} aria-label={reader.reading === m.id ? "עצירת ההקראה" : "הקראת התשובה"}>{reader.reading === m.id ? <VolumeX size={13} /> : <Volume2 size={13} />}</button>}
        {(m.text || m.error) && feedback.buttons}
        {last && onAgain && <button className="btn-icon !size-7" disabled={busy} onClick={onAgain} title="תשובה מחדש" aria-label="תשובה מחדש"><RefreshCw size={13} /></button>}
      </div>}
      {!live && feedback.form}
    </div>
  );
}

export default function AgentPage() {
  const store = useAppStore(), { user, canCreate } = useAuth(), showToast = useToast();
  const { activeId, runningId, question, memory, temporary, chats } = useAgent();
  const chat = chats.find((c) => c.id === activeId), messages = chat?.messages ?? [], running = !!chat && runningId === chat.id, isTemporary = chat ? !!chat.temporary : temporary;
  const [input, setInputState] = useState(draft), setInput = (next: string | ((prev: string) => string)) => setInputState((prev) => (draft = typeof next === "function" ? next(prev) : next));
  const [autoSend, setAutoSend] = useState(() => readText(AUTO_SEND, "true") === "true");
  const [mic, setMic] = useState<"idle" | "recording" | "transcribing">("idle"), [seconds, setSeconds] = useState(0), [level, setLevel] = useState(0);
  const [drawer, setDrawer] = useState(false), [memoryOpen, setMemoryOpen] = useState(false), [renaming, setRenaming] = useState(false), [editing, setEditing] = useState<{ id: string; text: string } | null>(null), [, redraw] = useState(0);
  const [file, setFile] = useState<{ id: string; title: string } | null>(null), [filing, setFiling] = useState(false), [over, setOver] = useState(false), [away, setAway] = useState(false), [wave, setWave] = useState<number[]>([]), [engine, setMicEngine] = useState<TranscribeEngine>(() => getEngine("mic"));
  const reader = useReader(), quiet = useRef({ spoke: false, since: 0 }), micRef = useRef(mic); micRef.current = mic;
  const recording = useRef<Recording | null>(null), list = useRef<HTMLDivElement>(null), stick = useRef(true), area = useRef<HTMLTextAreaElement>(null), alive = useRef(true);

  useEffect(() => { alive.current = true; return () => { alive.current = false; recording.current?.cancel(); }; }, []);
  useEffect(() => { stick.current = true; setRenaming(false); setEditing(null); if (window.matchMedia("(pointer: fine)").matches) area.current?.focus(); }, [activeId]);
  // נצמד לסוף השיחה, אלא אם המשתמש גלל למעלה כדי לקרוא.
  useEffect(() => { const el = list.current; if (el && stick.current) el.scrollTop = messages.length ? el.scrollHeight : 0; }, [messages, running, question, activeId]);
  useEffect(() => { const el = area.current; if (el) { el.style.height = "auto"; el.style.height = `${Math.min(200, el.scrollHeight)}px`; } }, [input, mic]);
  useEffect(() => { if (!drawer) return; const close = (e: KeyboardEvent) => { if (e.key === "Escape") setDrawer(false); }; window.addEventListener("keydown", close); return () => window.removeEventListener("keydown", close); }, [drawer]);

  const send = async (text: string) => {
    const message = text.trim() || (file ? "תמלל את הקובץ המצורף" : "");
    if (!message) return;
    if (runningId) return showToast(running ? "הסוכן עדיין עובד. אפשר לעצור אותו קודם." : "הסוכן עובד עכשיו בשיחה אחרת. אפשר לשלוח כשיסיים.");
    if (!store.currentApiKey) return showToast("כדי להפעיל את הסוכן יש להוסיף מפתח Gemini בהגדרות");
    const attachment = file ? { trackId: file.id, title: file.title } : undefined;
    setInput(""); setFile(null); stick.current = true;
    if (store.ownerId) await openStudio(store.ownerId);
    await sendToAgent(message, attachment);
  };
  const attach = async (picked?: File | null) => {
    if (!picked) return;
    if (!/^(audio|video)\//.test(picked.type) && !/\.(mp3|wav|m4a|ogg|opus|flac|aac|mp4|webm)$/i.test(picked.name)) return showToast("אפשר לצרף קובצי שמע או וידאו בלבד");
    if (picked.size > 1_000_000_000) return showToast("הקובץ גדול מ-1GB");
    setFiling(true);
    try {
      const duration = await audioDuration(picked).catch(() => { throw new Error("הדפדפן לא הצליח לפתוח את הקובץ. נסו MP3, WAV, M4A או MP4."); });
      const saved = await store.addTrack({ blob: picked, duration, title: picked.name.replace(/\.[^.]+$/, ""), voice: "קובץ שהועלה", style: "", kind: "audio", quiet: true });
      if (alive.current) { setFile({ id: saved.id, title: saved.title }); area.current?.focus(); }
    } catch (error) { showToast(errorMessage(error)); } finally { if (alive.current) setFiling(false); }
  };
  const again = async (id: string, text?: string) => {
    if (!store.currentApiKey) return showToast("כדי להפעיל את הסוכן יש להוסיף מפתח Gemini בהגדרות");
    if (runningId) return showToast("הסוכן עדיין עובד. נסו שוב כשיסיים.");
    setEditing(null); stick.current = true;
    if (store.ownerId) await openStudio(store.ownerId);
    await resend(id, text);
  };
  const copy = async (text: string) => { try { await navigator.clipboard.writeText(text); showToast("ההודעה הועתקה", "success"); } catch { showToast("לא ניתן להעתיק"); } };

  useEffect(() => {
    if (mic !== "recording") return;
    const started = Date.now();
    const timer = window.setInterval(() => {
      const elapsed = (Date.now() - started) / 1000;
      const now = recording.current?.level() ?? 0, q = quiet.current;
      setSeconds(elapsed); setLevel(now); setWave((w) => [...w.slice(-39), now]);
      if (now > 0.05) { q.spoke = true; q.since = Date.now(); }
      // סיום אוטומטי אחרי שתיקה, כדי שאפשר יהיה לדבר בלי לגעת במסך.
      if (elapsed > 180 || (autoSend && q.spoke && Date.now() - q.since > 2600)) void finishRecording();
    }, 100);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mic]);

  const beginRecording = async () => {
    if (micRef.current !== "idle") return;
    if (!engineReady(engine, store.apiOpts)) return showToast(`כדי לתמלל דיבור יש להוסיף מפתח ${ENGINES.find((e) => e.value === engine)?.label} בהגדרות, או לבחור תמלול במכשיר`);
    try {
      const started = await startRecording({ voice: true, rate: 16000 });
      if (!alive.current) return started.cancel();
      recording.current = started; quiet.current = { spoke: false, since: Date.now() }; setWave([]); setSeconds(0); setMic("recording");
    } catch (error) { showToast(errorMessage(error)); }
  };
  const finishRecording = async () => {
    const active = recording.current;
    if (!active) return;
    recording.current = null; setMic("transcribing");
    try {
      const { blob, duration } = await active.stop();
      const text = duration < 0.4 ? "" : (await transcribe(engine, await toSpeechPcm(blob), { ...store.apiOpts, kind: "transcribe", language: "he" })).text;
      if (!alive.current) return;
      if (!text) showToast("לא נקלט דיבור. נסו שוב קרוב יותר למיקרופון.");
      else if (autoSend && !input.trim() && !runningId) void send(text);
      else setInput((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text));
    } catch (error) { showToast(errorMessage(error)); }
    finally { if (alive.current) { setMic("idle"); area.current?.focus(); } }
  };

  // Alt+M מתחיל ומסיים דיבור מכל מקום בעמוד.
  const talk = useRef(() => undefined as void); talk.current = () => { if (mic === "recording") void finishRecording(); else if (mic === "idle") void beginRecording(); };
  useEffect(() => { const onKey = (e: KeyboardEvent) => { if (e.altKey && !e.ctrlKey && e.code === "KeyM") { e.preventDefault(); talk.current(); } }; window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey); }, []);
  const last = messages[messages.length - 1], busyStep = running && last?.role === "agent" && last.steps.some((s) => s.status === "running" && s.name !== "wait");
  const mood: MascotMood = mic !== "idle" ? mic === "recording" ? "listening" : "thinking" : question && running ? "asking" : running ? busyStep ? "working" : "thinking" : last?.role === "agent" && last.error ? "sad" : "idle";
  const tools = customTools();
  const time = (at?: number) => (at ? new Date(at).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" }) : "");
  return (
    <div className="flex min-h-0 flex-1" data-agent-panel>
      {drawer && <div className="fixed inset-0 z-50 bg-black/60 lg:hidden" onClick={() => setDrawer(false)} aria-hidden="true" />}
      <aside className={`${drawer ? "fixed inset-y-0 start-0 z-50 w-[min(20rem,85vw)] bg-surface shadow-2xl" : "hidden"} shrink-0 border-e border-line lg:static lg:z-auto lg:block lg:w-64 lg:bg-surface/85 lg:shadow-none xl:w-72`} aria-label="היסטוריית השיחות"><ChatList onPick={() => setDrawer(false)} /></aside>
      <section className="relative flex min-w-0 flex-1 flex-col bg-bg/80" aria-label="השיחה עם הסוכן" onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setOver(true); } }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }} onDrop={(e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); setOver(false); void attach(e.dataTransfer.files[0]); }}>
      {over && <div className="pointer-events-none absolute inset-2 z-30 flex items-center justify-center rounded-2xl border-2 border-dashed border-brand bg-bg/90 text-lg font-bold text-ink">שחררו כאן קובץ שמע</div>}
      <header className="flex items-center gap-1 border-b border-line bg-surface/85 px-3 py-2 sm:px-4">
        <button className="btn-icon lg:hidden" onClick={() => setDrawer(true)} title="השיחות" aria-label="השיחות"><PanelRight size={18} /></button>
        <div className="min-w-0 flex-1 px-1">
          {renaming && chat ? <RenameField chat={chat} onDone={() => setRenaming(false)} className="w-full" /> : <h1 className="truncate font-bold leading-tight text-ink" onDoubleClick={() => chat && setRenaming(true)}>{chat?.title ?? (temporary ? "שיחה זמנית" : "הסוכן האישי")}</h1>}
          <p className="truncate text-xs text-mute"><Link to="/settings/models" className="hover:underline" dir="ltr">{getSelectedTextModel()}</Link></p>
        </div>
        <button className={`btn-icon ${isTemporary ? "!text-brand" : ""}`} aria-pressed={isTemporary} onClick={() => newChat(!isTemporary)} title={isTemporary ? "חזרה לשיחה רגילה" : "שיחה זמנית: לא נשמרת ולא משתמשת בזיכרון"} aria-label="שיחה זמנית"><MessageSquareDashed size={18} /></button>
        <button className="btn-icon" data-guide="agent.memory" onClick={() => setMemoryOpen(true)} title={memory.enabled ? `זיכרון (${memory.items.length})` : "הזיכרון כבוי"} aria-label="הזיכרון של הסוכן"><Brain size={18} className={memory.enabled ? "" : "opacity-40"} /></button>
        {tools.length > 0 && (
          <Menu align="end" button={(p) => <button {...p} className="btn-icon" title="הכלים שהסוכן בנה" aria-label="הכלים שהסוכן בנה"><Wrench size={17} /></button>} className="w-72">
            <p className="px-3 py-1.5 text-xs font-bold text-mute">הכלים שהסוכן בנה</p>
            {tools.map((t) => (
              <div key={t.name} className="flex items-start gap-1">
                <button className="menu-item flex-1 !block" onClick={() => setInput(`הפעל את הכלי "${t.title}" `)}><span className="block font-bold">{t.title}</span><span className="block text-xs leading-5 text-mute">{t.description}</span></button>
                <button data-close className="btn-icon !size-8" aria-label={`מחיקת הכלי ${t.title}`} onClick={() => { if (window.confirm(`למחוק את הכלי "${t.title}"?`)) { deleteCustomTool(t.name); redraw((n) => n + 1); } }}><X size={14} /></button>
              </div>
            ))}
          </Menu>
        )}
        {chat && <Menu align="end" button={(p) => <button {...p} className="btn-icon" title="אפשרויות" aria-label="אפשרויות השיחה"><EllipsisVertical size={18} /></button>}><ChatActions chat={chat} onRename={() => setRenaming(true)} /></Menu>}
        <button className="btn-icon lg:hidden" onClick={() => newChat()} title="שיחה חדשה" aria-label="שיחה חדשה"><Plus size={19} /></button>
      </header>

      <div ref={list} className="scroll-thin min-h-0 flex-1 overflow-y-auto px-4 pb-24 pt-6" onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; setAway(!stick.current); }}>
        <div className="mx-auto max-w-3xl space-y-7" aria-live="polite" aria-relevant="additions">
        {messages.length === 0 && (
          <div className="pt-[7vh]">
            <h2 className="font-display text-2xl text-ink sm:text-3xl">{temporary ? "שיחה זמנית" : "מה נפיק היום?"}</h2>
            <p className="mt-2 max-w-xl text-sm leading-7 text-mute">{temporary ? "השיחה לא תישמר בהיסטוריה, והסוכן לא ישתמש בזיכרון. " : ""}כתבו, דברו או גררו לכאן קובץ שמע. הסוכן כותב, מקריא, מתמלל, עורך ומלחין, ומדריך אתכם על המסך.</p>
            <ul className="mt-6 grid gap-2.5 sm:grid-cols-2">
              {IDEAS.map(({ icon: Icon, title, text }) => <li key={title}><button className="flex h-full w-full items-start gap-3 rounded-2xl border border-line bg-surface/90 px-4 py-3.5 text-start transition-colors hover:border-brand" onClick={() => { setInput(text); area.current?.focus(); }}><Icon size={18} className="mt-0.5 shrink-0 text-brand" /><span><b className="block text-sm text-ink">{title}</b><span className="mt-0.5 line-clamp-2 text-xs leading-5 text-mute">{text}</span></span></button></li>)}
            </ul>
          </div>
        )}
        {messages.map((m, i) => m.role === "user" ? (
          <div key={m.id} className="group ms-auto flex w-fit max-w-[85%] flex-col items-end">
            {editing?.id === m.id ? (
              <div className="w-[min(36rem,80vw)] rounded-xl border border-brand bg-surface p-2.5">
                <textarea autoFocus rows={3} aria-label="עריכת ההודעה" className="scroll-thin block w-full resize-y bg-transparent p-1 text-sm leading-6 text-ink focus:outline-none" value={editing.text} onChange={(e) => setEditing({ id: m.id, text: e.target.value })} onKeyDown={(e) => { if (e.key === "Escape") setEditing(null); }} />
                <p className="px-1 text-xs leading-5 text-mute">השיחה תמשיך מכאן, וההודעות שאחרי ההודעה הזו יימחקו.</p>
                <div className="mt-2 flex justify-end gap-2"><button className="btn btn-quiet !min-h-9" onClick={() => setEditing(null)}>ביטול</button><button className="btn btn-primary !min-h-9" disabled={!editing.text.trim()} onClick={() => void again(m.id, editing.text)}>שליחה מחדש</button></div>
              </div>
            ) : <><div className="whitespace-pre-wrap break-words rounded-3xl rounded-ee-md bg-brand/20 px-4 py-2.5 text-[15px] leading-7 text-ink"><Directed text={m.text} /></div>{m.attachment && <div className="mt-2 w-[min(24rem,78vw)]"><ChatAudio id={m.attachment.trackId} /></div>}</>}
            {editing?.id !== m.id && <div className="mt-1 flex items-center gap-0.5 text-xs text-mute lg:opacity-0 lg:focus-within:opacity-100 lg:group-hover:opacity-100"><span className="px-1 tabular-nums">{time(m.at)}</span><button className="btn-icon !size-7" onClick={() => void copy(m.text)} title="העתקה" aria-label="העתקת ההודעה"><Copy size={13} /></button><button className="btn-icon !size-7" disabled={!!runningId} onClick={() => setEditing({ id: m.id, text: m.text })} title="עריכה ושליחה מחדש" aria-label="עריכת ההודעה"><Pencil size={13} /></button></div>}
          </div>
        ) : (
          <AgentReply key={m.id} m={m} live={running && i === messages.length - 1} last={i === messages.length - 1} question={messages[i - 1]?.role === "user" ? messages[i - 1].text : ""} reader={reader} busy={!!runningId} onCopy={copy} onAgain={messages[i - 1]?.role === "user" ? () => { if (!m.steps.length || window.confirm("הסוכן יבצע את הבקשה מחדש. מה שכבר נוצר לא יימחק. להמשיך?")) void again(messages[i - 1].id); } : undefined} />
        ))}
        {question && running && <AgentQuestion question={question} />}
        </div>
      </div>

      <footer className="px-3 pb-3 pt-1 sm:px-4"><div className="mx-auto max-w-3xl">
        <div className="relative rounded-3xl border border-line bg-surface shadow-lg transition-colors focus-within:border-brand">
          <Mascot mood={mood} joy={store.tracks.length} level={level} />
          {away && messages.length > 0 && <button className="btn-icon absolute -top-12 start-1/2 z-10 translate-x-1/2 rounded-full border border-line bg-surface shadow-lg" onClick={() => { const el = list.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" }); }} title="לסוף השיחה" aria-label="לסוף השיחה"><ArrowDown size={17} /></button>}
          {(file || filing) && <div className="flex px-3 pt-3"><span className="inline-flex max-w-full items-center gap-2 rounded-xl bg-soft py-1 pe-1 ps-3 text-sm text-ink" role="status">{filing ? <Loader2 size={15} className="animate-spin text-brand" /> : <FileAudio size={15} className="text-brand" />}<span className="truncate">{filing ? "פותח את הקובץ" : file!.title}</span>{file && !filing && <button className="btn-icon !size-7" onClick={() => setFile(null)} aria-label="הסרת הקובץ" title="הסרת הקובץ"><X size={14} /></button>}</span></div>}
          {mic === "idle" ? (
            <textarea ref={area} rows={1} value={input} onChange={(e) => setInput(e.target.value)} aria-label="הודעה לסוכן" placeholder={file ? "מה לעשות עם הקובץ?" : "מה להפיק?"}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(input); } }}
              className="scroll-thin block min-h-[52px] w-full resize-none bg-transparent px-5 pb-1 pt-4 text-[15px] leading-6 text-ink placeholder:text-mute focus:outline-none" />
          ) : (
            <div className="flex h-[60px] items-center gap-3 px-5" role="status">
              {mic === "recording" ? <><span dir="ltr" className="text-sm tabular-nums text-ink">{formatTime(seconds)}</span><span className="flex h-8 min-w-0 flex-1 items-center justify-end gap-[3px] overflow-hidden" aria-hidden="true">{wave.map((v, n) => <span key={n} className="w-[3px] shrink-0 rounded-full bg-brand" style={{ height: `${Math.max(10, Math.min(100, v * 170))}%` }} />)}</span><span className="sr-only">מקשיב</span></>
                : <><Loader2 size={16} className="animate-spin text-brand" /><span className="text-sm text-ink">מתמלל</span></>}
            </div>
          )}
          <div className="flex items-center gap-1 px-2.5 pb-2.5">
            {mic === "recording" ? <button className="btn btn-quiet !min-h-10 !rounded-full !px-4" onClick={() => { recording.current?.cancel(); recording.current = null; setMic("idle"); }}>ביטול</button> : <>
              <label className={`btn-icon !size-10 cursor-pointer !rounded-full focus-within:ring-2 focus-within:ring-brand ${filing ? "pointer-events-none opacity-40" : ""}`} title="צירוף קובץ שמע"><Paperclip size={18} /><span className="sr-only">צירוף קובץ שמע</span><input type="file" accept="audio/*,video/*" className="sr-only" onChange={(e) => { void attach(e.target.files?.[0]); e.target.value = ""; }} /></label>
              <Menu up className="w-72 !p-3" button={(p) => <button {...p} className="btn-icon !size-10 !rounded-full" title="הגדרות הדיבור" aria-label="הגדרות הדיבור"><Settings2 size={17} /></button>}>
                <label className="flex cursor-pointer items-start gap-2.5 text-sm text-ink"><input type="checkbox" checked={autoSend} onChange={(e) => { setAutoSend(e.target.checked); writeText(AUTO_SEND, String(e.target.checked)); }} className="mt-1 size-4 accent-brand" /><span>שליחה מיד אחרי תמלול<span className="block text-xs leading-5 text-mute">ההקלטה מסתיימת לבד אחרי שתיקה.</span></span></label>
                <label className="mt-3 block"><span className="label">תמלול הדיבור</span><select className="field" value={engine} onChange={(e) => { const next = e.target.value as TranscribeEngine; setMicEngine(next); setEngine("mic", next); }}>{ENGINES.map((e) => <option key={e.value} value={e.value} disabled={!engineReady(e.value, store.apiOpts)}>{e.label}{engineReady(e.value, store.apiOpts) ? "" : " (חסר מפתח)"}</option>)}</select></label>
                <p className="mt-2 text-xs text-mute">קיצור מקלדת לדיבור: Alt+M</p>
              </Menu></>}
            <span className="flex-1" />
            {mic === "recording" ? <button className="btn btn-primary !min-h-10 !rounded-full !px-4" onClick={() => void finishRecording()}><Square size={14} />סיום הקלטה</button>
              : <button className="btn-icon !size-10 !rounded-full bg-soft !text-ink hover:!bg-line" disabled={mic === "transcribing"} onClick={() => void beginRecording()} title="דיבור לסוכן (Alt+M)" aria-label="דיבור לסוכן"><Mic size={19} /></button>}
            {running ? <button className="inline-flex size-10 items-center justify-center rounded-full bg-ink text-bg" onClick={stopAgent} title="עצירה" aria-label="עצירה"><Square size={14} fill="currentColor" /></button>
              : mic !== "recording" && <button className="inline-flex size-10 items-center justify-center rounded-full bg-brand text-onbrand transition-opacity disabled:opacity-35" disabled={(!input.trim() && !file) || mic !== "idle" || filing} onClick={() => void send(input)} aria-label="שליחה" title="שליחה"><ArrowUp size={19} /></button>}
          </div>
        </div>
        {!store.currentApiKey && <p className="mt-2 px-2 text-xs leading-5 text-mute">הסוכן פועל עם מפתח Gemini שלכם. <Link to="/settings/keys" className="font-bold text-brand underline">הוספת מפתח</Link></p>}
        {store.currentApiKey && !canCreate && !user && <p className="mt-2 px-2 text-xs leading-5 text-mute">להפקת קריינות יש <Link to="/login" className="font-bold text-brand underline">להתחבר</Link>. עריכה ומוזיקה זמינות גם בלי חשבון.</p>}
      </div></footer>
      </section>
      {memoryOpen && <AgentMemory onClose={() => setMemoryOpen(false)} />}
    </div>
  );
}
