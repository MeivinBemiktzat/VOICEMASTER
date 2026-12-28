import { useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2, X, type LucideIcon } from "lucide-react";
import type { SpeechProgress } from "../lib/gemini";

export function PageHeader({ title, text, actions }: { title: string; text?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="font-display text-2xl text-ink sm:text-3xl">{title}</h1>
        {text && <p className="mt-1.5 max-w-2xl text-sm leading-6 text-mute">{text}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Empty({ icon: Icon, title, text, action }: { icon: LucideIcon; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-line bg-surface/70 px-6 py-12 text-center">
      <Icon size={26} className="text-mute" />
      <p className="font-bold text-ink">{title}</p>
      {text && <p className="max-w-sm text-sm leading-6 text-mute">{text}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/** מצב הפקה: מה קורה עכשיו, כמה הושלם, ואפשרות לעצור. */
export function Working({ progress, onCancel, label = "מפיק" }: { progress?: SpeechProgress | null; onCancel: () => void; label?: string }) {
  const percent = progress && progress.total > 1 ? Math.round((progress.done / progress.total) * 100) : null;
  return (
    <div className="rounded-lg border border-line bg-soft p-3" role="status">
      <div className="flex items-center gap-3">
        <Loader2 size={18} className="shrink-0 animate-spin text-brand" />
        <span className="min-w-0 flex-1 text-sm font-medium text-ink">{progress?.message || label}</span>
        <button type="button" onClick={onCancel} className="btn-icon !size-8" aria-label="עצירה" title="עצירה"><X size={16} /></button>
      </div>
      {percent !== null && <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-line"><div className="h-full rounded-full bg-brand transition-all" style={{ width: `${Math.max(4, percent)}%` }} /></div>}
    </div>
  );
}

/** תפריט נפתח שנסגר בלחיצה בחוץ, ב-Escape ובבחירה. */
export function Menu({ button, children, align = "start", up = false, className = "" }: { button: (props: { onClick: () => void; "aria-expanded": boolean }) => ReactNode; children: ReactNode; align?: "start" | "end"; up?: boolean; className?: string }) {
  const [open, setOpen] = useState(false), ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node) && !(e.target as Element).closest?.("[role=alertdialog]")) setOpen(false); };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", outside); document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);
  return (
    <div className="relative" ref={ref}>
      {button({ onClick: () => setOpen((o) => !o), "aria-expanded": open })}
      {open && <div className={`menu ${align === "start" ? "start-0" : "end-0"} ${up ? "bottom-full mb-1.5" : "top-full mt-1.5"} ${className}`} onClick={(e) => { if ((e.target as HTMLElement).closest("[data-close],.menu-item")) setOpen(false); }}>{children}</div>}
    </div>
  );
}

export function formatTime(seconds: number, precise = false): string {
  const value = Math.max(0, seconds), m = Math.floor(value / 60), s = value - m * 60;
  return precise ? `${String(m).padStart(2, "0")}:${(Math.floor(s * 100) / 100).toFixed(2).padStart(5, "0")}` : `${m}:${String(Math.floor(s)).padStart(2, "0")}`;
}
