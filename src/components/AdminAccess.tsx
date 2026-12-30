import { useEffect, useRef, useState } from "react";
import { Ban, Loader2, X } from "lucide-react";
import { FEATURE_LABELS, untilText, type Feature } from "../lib/permit";

export interface Rule { reason: string; at: string; by: string; until?: string }
export interface UserAccess { blocked?: Rule; features?: Partial<Record<Feature, Rule>> }
export interface AccessAction { at: string; by: string; user: string; action: "block" | "unblock" | "restrict" | "allow"; feature?: Feature; reason?: string; until?: string }
export type AccessChange = { on: boolean; feature?: Feature; reason?: string; until?: string };
const TERMS: Array<[string, number]> = [["ללא הגבלת זמן", 0], ["יום", 1], ["שבוע", 7], ["חודש", 30], ["שלושה חודשים", 90]];
export const actionText = (a: AccessAction) => ({ block: `${a.by} חסם את ${a.user}`, unblock: `${a.by} הסיר את החסימה של ${a.user}`, restrict: `${a.by} הגביל ל${a.user}: ${a.feature ? FEATURE_LABELS[a.feature] : ""}`, allow: `${a.by} החזיר ל${a.user}: ${a.feature ? FEATURE_LABELS[a.feature] : ""}` })[a.action];

/** חסימה מלאה או הגבלה של פעולה אחת, עם סיבה ותוקף. */
export default function AdminAccess({ user, busy, onChange, onClose }: { user: { userId: string; username: string; access?: UserAccess }; busy: boolean; onChange: (change: AccessChange) => Promise<unknown>; onClose: () => void }) {
  const [target, setTarget] = useState<Feature | "all">("all"), [reason, setReason] = useState(""), [days, setDays] = useState(0), box = useRef<HTMLDivElement>(null);
  const access = user.access ?? {}, limits = Object.entries(access.features ?? {}) as Array<[Feature, Rule]>, open = (Object.keys(FEATURE_LABELS) as Feature[]).filter((f) => !access.features?.[f]);
  useEffect(() => { box.current?.focus(); const close = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", close); return () => window.removeEventListener("keydown", close); }, [onClose]);
  const apply = async () => { await onChange({ on: true, ...(target === "all" ? {} : { feature: target }), reason: reason.trim(), ...(days ? { until: new Date(Date.now() + days * 86_400_000).toISOString() } : {}) }); setReason(""); setTarget("all"); };
  const line = (key: string, title: string, rule: Rule, change: AccessChange, label: string) => (
    <li key={key} className="flex items-start gap-3 rounded-lg bg-soft p-3"><Ban size={16} className="mt-1 shrink-0 text-danger" /><div className="min-w-0 flex-1 text-sm leading-6 text-ink"><b>{title}</b><p>{rule.reason}</p><p className="text-xs text-mute">{rule.by}, {new Date(rule.at).toLocaleDateString("he-IL")} · {untilText(rule.until)}</p></div><button className="btn btn-outline !min-h-9 shrink-0" disabled={busy} onClick={() => void onChange(change)}>{label}</button></li>
  );
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="access-title" data-testid="access-dialog" className="card scroll-thin max-h-[90vh] w-full max-w-lg space-y-5 overflow-y-auto !bg-surface outline-none" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2"><h2 id="access-title" className="flex-1 text-lg font-bold text-ink">חסימות והגבלות: {user.username}</h2><button className="btn-icon" onClick={onClose} aria-label="סגירה"><X size={18} /></button></div>
        {(access.blocked || limits.length > 0) && <ul className="space-y-2">{access.blocked && line("all", "חסימה מלאה מהאתר", access.blocked, { on: false }, "הסרת החסימה")}{limits.map(([f, rule]) => line(f, FEATURE_LABELS[f], rule, { on: false, feature: f }, "הסרה"))}</ul>}
        <div className="space-y-4">
          <h3 className="text-sm font-bold text-ink">הגבלה חדשה</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <div><label className="label" htmlFor="access-what">מה להגביל</label><select id="access-what" className="field" value={target} onChange={(e) => setTarget(e.target.value as Feature | "all")}><option value="all">חסימה מלאה מהאתר</option>{open.map((f) => <option key={f} value={f}>{FEATURE_LABELS[f]}</option>)}</select></div>
            <div><label className="label" htmlFor="access-term">תוקף</label><select id="access-term" className="field" value={days} onChange={(e) => setDays(+e.target.value)}>{TERMS.map(([label, v]) => <option key={v} value={v}>{label}</option>)}</select></div>
          </div>
          <div><label className="label" htmlFor="access-why">הסיבה, כפי שתוצג למשתמש</label><textarea id="access-why" className="field resize-y" rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
          <button className="btn btn-primary !bg-danger" disabled={busy || reason.trim().length < 2} onClick={() => void apply()}>{busy ? <Loader2 size={15} className="animate-spin" /> : <Ban size={15} />}{target === "all" ? "חסימת החשבון" : `הגבלת ${FEATURE_LABELS[target]}`}</button>
          <p className="text-xs leading-5 text-mute">החסימה חלה מיד בכל המכשירים. ההקלטות נשמרות בדפדפן של המשתמש ואינן נמחקות.</p>
        </div>
      </div>
    </div>
  );
}
