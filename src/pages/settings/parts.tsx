import type { ReactNode } from "react";
import { setA11y, useA11y } from "../../lib/a11y";

/** שורת הגדרה עם מתג. */
export function Toggle({ label, hint, checked, onChange, disabled = false }: { label: string; hint?: string; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return (
    <label className={`flex items-center gap-4 py-3 ${disabled ? "opacity-50" : "cursor-pointer"}`}>
      <span className="min-w-0 flex-1"><b className="block text-sm text-ink">{label}</b>{hint && <span className="mt-0.5 block text-xs leading-5 text-mute">{hint}</span>}</span>
      <input type="checkbox" role="switch" className="toggle" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}
export function Section({ title, text, children, guide, action, secret = false }: { title?: string; text?: ReactNode; children: ReactNode; guide?: string; action?: ReactNode; secret?: boolean }) {
  return (
    <section className="card" aria-label={title} data-guide={guide} {...(secret ? { "data-secret": "" } : {})}>
      {title && <div className="flex items-center justify-between gap-3"><h2 className="font-bold text-ink">{title}</h2>{action}</div>}
      {text && <p className="mt-1 text-sm leading-6 text-mute">{text}</p>}
      <div className={title ? "mt-4" : ""}>{children}</div>
    </section>
  );
}
export function Choice<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: Array<{ value: T; label: string }>; onChange: (value: T) => void }) {
  return <div className="flex flex-wrap items-center justify-between gap-3 py-3"><b className="text-sm text-ink">{label}</b><div className="segmented flex-wrap" role="group" aria-label={label}>{options.map((o) => <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>{o.label}</button>)}</div></div>;
}

/** דמות המיקרופון בצ'אט: הצגה ורמת התנועה. */
export function MascotSettings() {
  const a = useA11y();
  return (
    <Section title="דמות המיקרופון" text="עומדת מעל תיבת ההודעה בסוכן ומגיבה למה שקורה באתר." guide="settings.mascot"><div className="-my-3 divide-y divide-line">
      <Toggle label="הצגת הדמות" checked={a.mascot} onChange={(mascot) => setA11y({ mascot })} />
      {a.mascot && <Choice label="תנועה" value={a.mascotMotion} onChange={(mascotMotion) => setA11y({ mascotMotion })} options={[{ value: "full", label: "עם הפתעות" }, { value: "calm", label: "תגובות בלבד" }, { value: "still", label: "בלי תנועה" }]} />}
      {a.mascot && a.motion === "reduce" && a.mascotMotion !== "still" && <p className="py-3 text-xs leading-5 text-mute">האנימציות באתר כבויות בהגדרות הנגישות, ולכן גם הדמות לא זזה.</p>}
    </div></Section>
  );
}
