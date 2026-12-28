import { useEffect, useRef, useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { useAppStore } from "../lib/AppStore";
import { useToast } from "../lib/ToastContext";
import { useVoices } from "../hooks/useVoices";
import { remember, updateMemory, useAgent } from "../lib/agent/agent";
import { MAX_MEMORIES, MAX_MEMORY_TEXT } from "../lib/agent/chatDb";
import { pastSummary, refreshPast } from "../lib/agent/past";
import { errorMessage } from "../lib/useAiAction";

export default function AgentMemory({ onClose }: { onClose: () => void }) {
  const { memory, chats } = useAgent(), store = useAppStore(), { voices } = useVoices(), toast = useToast();
  const dialog = useRef<HTMLDialogElement>(null), [text, setText] = useState(""), [instructions, setInstructions] = useState(memory.instructions), [, redraw] = useState(0);
  useEffect(() => { dialog.current?.showModal(); void refreshPast().then(() => redraw((n) => n + 1)); }, []);
  const add = () => { if (!text.trim()) return; try { remember(text, "user"); setText(""); } catch (error) { toast(errorMessage(error)); } };
  const saveInstructions = () => { if (instructions !== memory.instructions) updateMemory({ instructions: instructions.trim() }); };
  const close = () => { saveInstructions(); onClose(); };
  return (
    <dialog ref={dialog} data-agent-panel onCancel={(e) => { e.preventDefault(); close(); }} aria-labelledby="memory-title" className="scroll-thin max-h-[min(44rem,calc(100dvh-2rem))] w-[min(38rem,calc(100vw-2rem))] rounded-xl border border-line bg-surface p-5 text-ink backdrop:bg-black/60">
      <div className="flex items-center justify-between gap-3"><h2 id="memory-title" className="font-display text-xl">הזיכרון של הסוכן</h2><button className="btn-icon" onClick={close} aria-label="סגירה"><X size={18} /></button></div>
      <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-sm leading-6"><input type="checkbox" checked={memory.enabled} onChange={(e) => updateMemory({ enabled: e.target.checked })} className="mt-1 size-4 accent-brand" /><span><b>להשתמש בזיכרון ובעבר שלי באתר</b><span className="block text-xs leading-5 text-mute">הנתונים נשמרים בדפדפן הזה ונשלחים ל-Google עם כל פנייה לסוכן. בכיבוי שום דבר לא נמחק.</span></span></label>

      <div className={memory.enabled ? "" : "opacity-50"}>
        <h3 className="mt-5 text-sm font-bold">מה הסוכן זוכר <span className="font-normal text-mute">{memory.items.length} מתוך {MAX_MEMORIES}</span></h3>
        <div className="mt-2 flex gap-2"><input className="field" value={text} maxLength={MAX_MEMORY_TEXT} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") add(); }} aria-label="פריט חדש לזיכרון" placeholder="למשל: תמיד קריין גברי רגוע, וקצב איטי" /><button className="btn btn-primary shrink-0" onClick={add}><Plus size={16} />הוספה</button></div>
        {memory.items.length > 0 ? (
          <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
            {[...memory.items].reverse().map((item) => (
              <li key={item.id} className="flex items-center gap-1 py-1 pe-1 ps-2">
                <input key={item.text} defaultValue={item.text} maxLength={MAX_MEMORY_TEXT} aria-label="עריכת פריט בזיכרון" className="min-w-0 flex-1 rounded bg-transparent px-1.5 py-1.5 text-sm focus:bg-soft focus:outline-none"
                  onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                  onBlur={(e) => { const value = e.target.value.trim(); if (value && value !== item.text) updateMemory({ items: memory.items.map((m) => (m.id === item.id ? { ...m, text: value, by: "user" } : m)) }); else e.target.value = item.text; }} />
                <button className="btn-icon !size-8 hover:!text-danger" onClick={() => updateMemory({ items: memory.items.filter((m) => m.id !== item.id) })} aria-label={`מחיקה מהזיכרון: ${item.text}`} title="מחיקה"><Trash2 size={14} /></button>
              </li>
            ))}
          </ul>
        ) : <p className="mt-2 text-sm leading-6 text-mute">עדיין ריק. הסוכן שומר כאן העדפות שעולות בשיחה, ואפשר גם לבקש ממנו "תזכור ש...".</p>}
        {memory.items.length > 1 && <button className="mt-2 text-xs font-bold text-danger hover:underline" onClick={() => { if (window.confirm("למחוק את כל מה שהסוכן זוכר?")) updateMemory({ items: [] }); }}>מחיקת כל הזיכרון</button>}

        <h3 className="mt-5 text-sm font-bold">מה הסוכן יודע מהפעילות שלכם</h3>
        <p className="mt-1.5 whitespace-pre-line rounded-lg bg-soft px-3 py-2.5 text-sm leading-6 text-mute">{pastSummary({ ...store, voices }, chats.filter((c) => !c.temporary))}</p>
      </div>
      <label className="mt-5 block"><span className="text-sm font-bold">הנחיות קבועות</span><span className="block text-xs leading-5 text-mute">יחולו בכל שיחה, גם כשהזיכרון כבוי.</span>
        <textarea className="field mt-2" rows={3} maxLength={1500} value={instructions} onChange={(e) => setInstructions(e.target.value)} onBlur={saveInstructions} placeholder="למשל: ענה תמיד בקצרה, והצג לי את הטקסט לאישור לפני ההפקה" /></label>
    </dialog>
  );
}
