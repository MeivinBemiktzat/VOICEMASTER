import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUp, Bot, Brain, Check, CircleSlash, Copy, Download, EllipsisVertical, Files, Loader2, MessageSquareDashed, Mic, PanelRight, Pencil, Pin, PinOff, Plus, RefreshCw, Search, Square, Trash2, TriangleAlert, Wrench, X } from "lucide-react";
import { useAppStore } from "../lib/AppStore";
import { useAuth } from "../lib/AuthContext";
import { useToast } from "../lib/ToastContext";
import { duplicateChat, exportChat, newChat, openChat, pinChat, removeChats, renameChat, resend, searchChats, sendToAgent, stopAgent, useAgent, type AgentStep } from "../lib/agent/agent";
import type { Chat } from "../lib/agent/chatDb";
import { customTools, deleteCustomTool } from "../lib/agent/customTools";
import { getSelectedTextModel, transcribeAudio } from "../lib/gemini";
import { errorMessage } from "../lib/useAiAction";
import { downloadBlob } from "../lib/studio/exporter";
import { openStudio } from "../lib/studio/store";
import { startRecording, type Recording } from "../lib/studio/recorder";
import { readText, writeText } from "../lib/storage";
import { Menu, formatTime } from "../components/ui";
import AgentMemory from "../components/AgentMemory";
import { AgentQuestion } from "../components/AgentStatus";

const IDEAS = [
  "כתוב והפק קריינות של חצי דקה לפתיחת קו מידע טלפוני, עם מוזיקת רקע רגועה",
  "הסר שקטים מהקריינות באולפן, אזן את העוצמה והנמך את המוזיקה",
  "הדרך אותי עם חיצים איך מוסיפים מקצב לקריינות באולפן",
  "על מה עבדנו לאחרונה? הצע איך להמשיך",
  "עבור למצב בהיר, צבע הדגשה טורקיז וטקסט גדול יותר",
];
const AUTO_SEND = "voicemaster_agent_autosend";
/** טיוטה שנשמרת כשיוצאים מהעמוד וחוזרים. */
let draft = "";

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

export default function AgentPage() {
  const store = useAppStore(), { user, canCreate } = useAuth(), showToast = useToast();
  const { activeId, runningId, question, memory, temporary, chats } = useAgent();
  const chat = chats.find((c) => c.id === activeId), messages = chat?.messages ?? [], running = !!chat && runningId === chat.id, isTemporary = chat ? !!chat.temporary : temporary;
  const [input, setInputState] = useState(draft), setInput = (next: string | ((prev: string) => string)) => setInputState((prev) => (draft = typeof next === "function" ? next(prev) : next));
  const [autoSend, setAutoSend] = useState(() => readText(AUTO_SEND, "true") === "true");
  const [mic, setMic] = useState<"idle" | "recording" | "transcribing">("idle"), [seconds, setSeconds] = useState(0), [level, setLevel] = useState(0);
  const [drawer, setDrawer] = useState(false), [memoryOpen, setMemoryOpen] = useState(false), [renaming, setRenaming] = useState(false), [editing, setEditing] = useState<{ id: string; text: string } | null>(null), [, redraw] = useState(0);
  const recording = useRef<Recording | null>(null), list = useRef<HTMLDivElement>(null), stick = useRef(true), area = useRef<HTMLTextAreaElement>(null), alive = useRef(true);

  useEffect(() => { alive.current = true; return () => { alive.current = false; recording.current?.cancel(); }; }, []);
  useEffect(() => { stick.current = true; setRenaming(false); setEditing(null); if (window.matchMedia("(pointer: fine)").matches) area.current?.focus(); }, [activeId]);
  // נצמד לסוף השיחה, אלא אם המשתמש גלל למעלה כדי לקרוא.
  useEffect(() => { const el = list.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [messages, running, question, activeId]);
  useEffect(() => { const el = area.current; if (el) { el.style.height = "auto"; el.style.height = `${Math.min(200, el.scrollHeight)}px`; } }, [input, mic]);
  useEffect(() => { if (!drawer) return; const close = (e: KeyboardEvent) => { if (e.key === "Escape") setDrawer(false); }; window.addEventListener("keydown", close); return () => window.removeEventListener("keydown", close); }, [drawer]);

  const send = async (text: string) => {
    if (!text.trim()) return;
    if (runningId) return showToast(running ? "הסוכן עדיין עובד. אפשר לעצור אותו קודם." : "הסוכן עובד עכשיו בשיחה אחרת. אפשר לשלוח כשיסיים.");
    if (!store.currentApiKey) return showToast("כדי להפעיל את הסוכן יש להוסיף מפתח Gemini בהגדרות");
    setInput(""); stick.current = true;
    if (store.ownerId) await openStudio(store.ownerId);
    await sendToAgent(text);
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
      else if (autoSend && !input.trim() && !runningId) void send(text);
      else setInput((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text));
    } catch (error) { showToast(errorMessage(error)); }
    finally { if (alive.current) { setMic("idle"); area.current?.focus(); } }
  };

  const tools = customTools();
  const time = (at?: number) => (at ? new Date(at).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" }) : "");
  return (
    <div className="flex min-h-0 flex-1" data-agent-panel>
      {drawer && <div className="fixed inset-0 z-50 bg-black/60 lg:hidden" onClick={() => setDrawer(false)} aria-hidden="true" />}
      <aside className={`${drawer ? "fixed inset-y-0 start-0 z-50 w-[min(20rem,85vw)] bg-surface shadow-2xl" : "hidden"} shrink-0 border-e border-line lg:static lg:z-auto lg:block lg:w-64 lg:bg-surface/85 lg:shadow-none xl:w-72`} aria-label="היסטוריית השיחות"><ChatList onPick={() => setDrawer(false)} /></aside>
      <section className="flex min-w-0 flex-1 flex-col bg-bg/80" aria-label="השיחה עם הסוכן">
      <header className="flex items-center gap-1 border-b border-line bg-surface/85 px-3 py-2 sm:px-4">
        <button className="btn-icon lg:hidden" onClick={() => setDrawer(true)} title="השיחות" aria-label="השיחות"><PanelRight size={18} /></button>
        <div className="min-w-0 flex-1 px-1">
          {renaming && chat ? <RenameField chat={chat} onDone={() => setRenaming(false)} className="w-full" /> : <h1 className="truncate font-bold leading-tight text-ink" onDoubleClick={() => chat && setRenaming(true)}>{chat?.title ?? (temporary ? "שיחה זמנית" : "הסוכן האישי")}</h1>}
          <p className="truncate text-xs text-mute"><Link to="/settings" className="hover:underline" dir="ltr">{getSelectedTextModel()}</Link></p>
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

      <div ref={list} className="scroll-thin min-h-0 flex-1 overflow-y-auto px-4 py-6" onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>
        <div className="mx-auto max-w-3xl space-y-6">
        {messages.length === 0 && (
          <div className="pt-[6vh]">
            <Bot size={34} className="text-brand" />
            <h2 className="mt-3 font-display text-2xl text-ink sm:text-3xl">{temporary ? "שיחה זמנית" : "מה נפיק היום?"}</h2>
            <p className="mt-2 max-w-xl text-sm leading-7 text-mute">{temporary ? "השיחה לא תישמר בהיסטוריה, והסוכן לא ישתמש בזיכרון. " : ""}כתבו או אמרו מה להפיק. הסוכן כותב, מקריא, עורך ומלחין באולפן, משנה הגדרות ועיצוב, ומדריך אתכם עם חיצים על המסך.</p>
            <ul className="mt-6 grid gap-2.5 sm:grid-cols-2">
              {IDEAS.map((idea) => <li key={idea}><button className="h-full w-full rounded-lg border border-line bg-surface/85 px-4 py-3 text-start text-sm leading-6 text-ink hover:border-brand hover:bg-soft" onClick={() => { setInput(idea); area.current?.focus(); }}>{idea}</button></li>)}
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
            ) : <div className="whitespace-pre-wrap break-words rounded-xl rounded-ee-sm bg-brand/20 px-4 py-2.5 text-[15px] leading-7 text-ink">{m.text}</div>}
            {editing?.id !== m.id && <div className="mt-1 flex items-center gap-0.5 text-xs text-mute lg:opacity-0 lg:focus-within:opacity-100 lg:group-hover:opacity-100"><span className="px-1 tabular-nums">{time(m.at)}</span><button className="btn-icon !size-7" onClick={() => void copy(m.text)} title="העתקה" aria-label="העתקת ההודעה"><Copy size={13} /></button><button className="btn-icon !size-7" disabled={!!runningId} onClick={() => setEditing({ id: m.id, text: m.text })} title="עריכה ושליחה מחדש" aria-label="עריכת ההודעה"><Pencil size={13} /></button></div>}
          </div>
        ) : (
          <div key={m.id} className="space-y-2.5">
            {m.steps.length > 0 && <ul className="space-y-1.5 rounded-lg border border-line bg-surface/85 px-3.5 py-3">{m.steps.map((s) => <StepLine key={s.id} step={s} />)}</ul>}
            {m.text && <p className="whitespace-pre-wrap break-words text-[15px] leading-7 text-ink">{m.text}</p>}
            {m.error && <p className="flex items-start gap-2 text-sm leading-6 text-danger"><TriangleAlert size={16} className="mt-1 shrink-0" />{m.error}</p>}
            {running && i === messages.length - 1 && !m.steps.some((s) => s.status === "running") && <p className="flex items-center gap-2 text-sm text-mute"><Loader2 size={15} className="animate-spin" />חושב</p>}
            {!(running && i === messages.length - 1) && <div className="flex items-center gap-0.5 text-xs text-mute">{m.text && <button className="btn-icon !size-7" onClick={() => void copy(m.text)} title="העתקה" aria-label="העתקת התשובה"><Copy size={13} /></button>}{i === messages.length - 1 && messages[i - 1]?.role === "user" && <button className="btn-icon !size-7" disabled={!!runningId} onClick={() => { if (!m.steps.length || window.confirm("הסוכן יבצע את הבקשה מחדש. מה שכבר נוצר לא יימחק. להמשיך?")) void again(messages[i - 1].id); }} title="תשובה מחדש" aria-label="תשובה מחדש"><RefreshCw size={13} /></button>}</div>}
          </div>
        ))}
        {question && running && <AgentQuestion question={question} />}
        </div>
      </div>

      <footer className="px-3 pb-3 pt-1 sm:px-4"><div className="mx-auto max-w-3xl">
        {!store.currentApiKey && <p className="mb-2 text-xs leading-5 text-mute">הסוכן פועל עם מפתח Gemini שלכם. <Link to="/settings" className="font-bold text-brand underline">הוספת מפתח</Link></p>}
        {store.currentApiKey && !canCreate && !user && <p className="mb-2 text-xs leading-5 text-mute">להפקת קריינות יש <Link to="/login" className="font-bold text-brand underline">להתחבר</Link>. עריכה ומוזיקה זמינות גם בלי חשבון.</p>}
        <div className="rounded-xl border border-line bg-surface shadow-lg focus-within:border-brand">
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
      </div></footer>
      </section>
      {memoryOpen && <AgentMemory onClose={() => setMemoryOpen(false)} />}
    </div>
  );
}
