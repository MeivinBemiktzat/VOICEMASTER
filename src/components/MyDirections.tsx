import { useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, Pencil, Plus, Sparkles, Trash2, X } from "lucide-react";
import { deleteDirection, saveDirection, useMyDirections } from "../lib/myDirections";
import { geminiTextCall } from "../lib/gemini";
import { prompts } from "../lib/prompts";
import { useAppStore } from "../lib/AppStore";
import { useAiAction } from "../lib/useAiAction";
import { useToast } from "../lib/ToastContext";

const EMPTY = { id: undefined as string | undefined, name: "", style: "" };
/** יצירה, עריכה ומחיקה של הנחיות קוליות אישיות. */
export default function MyDirections({ onClose, onInsert }: { onClose: () => void; onInsert?: (name: string) => void }) {
  const list = useMyDirections(), { apiOpts } = useAppStore(), toast = useToast(), { loadingKey, run } = useAiAction(), [form, setForm] = useState<typeof EMPTY | null>(list.length ? null : EMPTY);
  const save = (e: React.FormEvent) => { e.preventDefault(); if (!form) return; try { const saved = saveDirection(form); setForm(null); toast(`ההנחיה [${saved.name}] נשמרה`, "success"); } catch (error) { toast(error instanceof Error ? error.message : "ההנחיה לא נשמרה"); } };
  const improve = () => form && void run("improve", (signal) => geminiTextCall(prompts.direction(form.name, form.style), { ...apiOpts, signal }), (style) => setForm((f) => f && { ...f, style: style.trim().slice(0, 400) }));
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/55 p-0 sm:items-center sm:p-4" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }} onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
      <section role="dialog" aria-modal="true" aria-label="ההנחיות שלי" className="scroll-thin max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-line bg-surface p-5 shadow-2xl sm:rounded-2xl">
        <header className="mb-3 flex items-center justify-between gap-3"><h2 className="text-lg font-bold text-ink">ההנחיות שלי</h2><button autoFocus className="btn-icon" onClick={onClose} aria-label="סגירה"><X size={18} /></button></header>
        <p className="text-sm leading-6 text-mute">תנו שם קצר ותיאור מלא של ההגשה. בטקסט כותבים רק את השם בסוגריים מרובעים, והקול מקבל את התיאור כולו.</p>
        {list.length > 0 && <ul className="mt-4 divide-y divide-line">{list.map((d) => <li key={d.id} className="flex items-start gap-2 py-3"><div className="min-w-0 flex-1"><button type="button" className="direction px-1 text-sm" disabled={!onInsert} onClick={() => { onInsert?.(d.name); onClose(); }} title={onInsert ? "הוספה לטקסט" : undefined}>[{d.name}]</button><p className="mt-1 text-xs leading-5 text-mute">{d.style}</p></div><button className="btn-icon !size-8" onClick={() => setForm({ id: d.id, name: d.name, style: d.style })} aria-label={`עריכת ${d.name}`} title="עריכה"><Pencil size={14} /></button><button className="btn-icon !size-8 hover:!text-danger" onClick={() => { if (window.confirm(`למחוק את ההנחיה [${d.name}]?`)) deleteDirection(d.id); }} aria-label={`מחיקת ${d.name}`} title="מחיקה"><Trash2 size={14} /></button></li>)}</ul>}
        {form ? (
          <form className="mt-4 space-y-3 rounded-xl bg-soft/60 p-3.5" onSubmit={save}>
            <label className="block"><span className="label">שם</span><input className="field" value={form.name} maxLength={40} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="למשל: סבא מספר" /></label>
            <label className="block"><span className="label">איך זה צריך להישמע</span><textarea className="field resize-y" rows={3} maxLength={400} value={form.style} onChange={(e) => setForm({ ...form, style: e.target.value })} placeholder="למשל: איטי וחם, קול נמוך, הפסקות קצרות לפני מילים חשובות" /></label>
            <div className="flex flex-wrap gap-2"><button className="btn btn-primary !min-h-10">שמירה</button><button type="button" className="btn btn-quiet !min-h-10" disabled={loadingKey !== null || (!form.style.trim() && !form.name.trim())} onClick={improve}>{loadingKey ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}ניסוח בעזרת AI</button>{list.length > 0 && <button type="button" className="btn btn-quiet !min-h-10" onClick={() => setForm(null)}>ביטול</button>}</div>
          </form>
        ) : <button className="btn btn-outline mt-4 w-full" onClick={() => setForm(EMPTY)}><Plus size={16} />הנחיה חדשה</button>}
      </section>
    </div>, document.body);
}
