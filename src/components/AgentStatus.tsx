import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Bot, Loader2, Square, X } from "lucide-react";
import { useAppStore } from "../lib/AppStore";
import { useAuth } from "../lib/AuthContext";
import { useVoices } from "../hooks/useVoices";
import { answerAgent, chatById, loadAgent, openChat, setAgentHost, stopAgent, useAgent } from "../lib/agent/agent";
import { providerOf } from "../lib/speech";
import { isElevenVoice } from "../lib/elevenlabs";
import { maleVoice } from "../lib/voiceMemory";
import type { AgentHost } from "../lib/agent/types";

/** מחבר את הסוכן לנתוני האתר. נשאר טעון בכל העמודים, כדי שמשימה תמשיך גם כשעוברים ביניהם. */
export function AgentBridge() {
  const store = useAppStore(), { canCreate } = useAuth(), navigate = useNavigate(), { pathname } = useLocation(), { voices } = useVoices();
  // קול שנמחק מחשבון ElevenLabs לא יפיל את ההפקה הבאה.
  const { voice, setVoice } = store;
  useEffect(() => { if (providerOf(voice) === "elevenlabs" && voices.length && isElevenVoice(voices[0].id) && !voices.some((v) => v.id === voice)) setVoice(maleVoice(voices)!.id); }, [voice, voices, setVoice]);
  const host = useRef<AgentHost>(null as unknown as AgentHost);
  host.current = { ...store, voices, canCreate, page: pathname, navigate: (path) => navigate(path) };
  useEffect(() => setAgentHost(() => host.current), []);
  useEffect(() => { if (store.ownerId) void loadAgent(store.ownerId); }, [store.ownerId]);
  return null;
}

/** אישור פעולה, בתוך השיחה או בחלונית הקטנה. */
export function AgentQuestion({ question }: { question: string }) {
  return (
    <div role="alertdialog" aria-label="אישור פעולה" className="rounded-lg border-2 border-sun bg-surface p-3.5">
      <p className="whitespace-pre-wrap text-sm font-bold leading-6 text-ink">{question}</p>
      <div className="mt-3 flex gap-2"><button className="btn btn-primary !min-h-9" onClick={() => answerAgent(true)}>אישור</button><button className="btn btn-quiet !min-h-9" onClick={() => answerAgent(false)}>ביטול</button></div>
    </div>
  );
}

/** מה הסוכן עושה עכשיו, כשנמצאים בעמוד אחר. */
export function AgentStatus() {
  const { runningId, activeId, question } = useAgent(), navigate = useNavigate(), { pathname } = useLocation();
  const [finished, setFinished] = useState<string | null>(null), previous = useRef<string | null>(null);
  const inView = (id: string | null) => pathname === "/agent" && activeId === id;
  useEffect(() => {
    if (runningId) setFinished(null);
    else if (previous.current && !inView(previous.current)) setFinished(previous.current);
    previous.current = runningId;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runningId]);
  useEffect(() => { if (finished && inView(finished)) setFinished(null); });

  const id = runningId ?? finished, chat = chatById(id), last = chat?.messages[chat.messages.length - 1];
  if (!chat || inView(id) || last?.role !== "agent") return null;
  const step = [...last.steps].reverse().find((s) => s.status === "running");
  const back = () => { openChat(chat.id); navigate("/agent"); };
  return (
    <div className="fixed bottom-[72px] end-3 z-50 w-[min(21rem,calc(100vw-1.5rem))] rounded-xl border border-line bg-surface p-3 shadow-2xl lg:bottom-4 lg:end-4" data-agent-panel role="status">
      <div className="flex items-start gap-2.5">
        {runningId ? <Loader2 size={18} className="mt-1 shrink-0 animate-spin text-brand" /> : <Bot size={18} className="mt-1 shrink-0 text-brand" />}
        <button className="min-w-0 flex-1 text-start" onClick={back} title="מעבר לשיחה">
          <span className="block truncate text-xs font-bold text-mute">{chat.title}</span>
          <span className={`line-clamp-3 text-sm leading-6 ${last.error ? "text-danger" : "text-ink"}`}>{runningId ? step ? `${step.label}${step.detail ? `: ${step.detail}` : ""}` : "חושב" : last.error || last.text || "הסתיים"}</span>
        </button>
        {runningId ? <button className="btn-icon !size-8" onClick={stopAgent} title="עצירה" aria-label="עצירת הסוכן"><Square size={14} /></button>
          : <button className="btn-icon !size-8" onClick={() => setFinished(null)} title="סגירה" aria-label="סגירת ההודעה"><X size={15} /></button>}
      </div>
      {question && <div className="mt-2.5"><AgentQuestion question={question} /></div>}
    </div>
  );
}
