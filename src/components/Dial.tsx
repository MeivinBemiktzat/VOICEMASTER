import type { ReactNode } from "react";

const TICKS = 60, clock = (ms: number) => { const s = Math.max(ms > 0 ? 1 : 0, Math.round(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return `${h ? `${h}:` : ""}${String(m).padStart(h ? 2 : 1, "0")}:${String(s % 60).padStart(2, "0")}`; };
export const spoken = (ms: number) => { const s = Math.max(1, Math.round(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60; return [h && (h === 1 ? "שעה" : `${h} שעות`), m && (m === 1 ? "דקה" : `${m} דקות`), !h && r && `${r} שניות`].filter(Boolean).join(" ו-"); };
/** שעון עצר: כל שנתה היא שנייה, וכל דקה מלאה מוסיפה נקודה במרכז. */
export default function Dial({ ms, label, icon, small = false }: { ms: number; label: string; icon: ReactNode; small?: boolean }) {
  const seconds = Math.round(ms / 1000), lit = seconds === 0 ? 0 : seconds % 60 || 60, minutes = Math.floor((seconds - 1) / 60);
  return (
    <div className={`relative shrink-0 ${small ? "size-28" : "size-40"}`} role="img" aria-label={`${label}: ${spoken(ms)}`}>
      <svg viewBox="0 0 160 160" className="size-full" aria-hidden="true">
        <circle cx="80" cy="80" r="78" className="fill-surface stroke-line" strokeWidth="1.5" />
        <circle cx="80" cy="80" r="56" className="fill-none stroke-brand/15" strokeWidth="10" />
        {Array.from({ length: TICKS }, (_, i) => { const big = i % 5 === 0, on = i < lit; return <line key={i} x1="80" x2="80" y1={big ? 8 : 11} y2={big ? 21 : 19} transform={`rotate(${i * 6} 80 80)`} strokeLinecap="round" strokeWidth={big ? 3 : 2} className={`transition-colors duration-300 ${on ? "stroke-brand" : "stroke-mute/30"}`} style={{ transitionDelay: `${i * 4}ms` }} />; })}
        <circle cx="80" cy="80" r="56" pathLength="60" strokeDasharray={`${lit} 60`} transform="rotate(-90 80 80)" className="fill-none stroke-brand transition-[stroke-dasharray] duration-500" strokeWidth="4" strokeLinecap={lit ? "round" : "butt"} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        {!small && <span className="mb-0.5 text-brand">{icon}</span>}
        <b dir="ltr" className={`font-display leading-none tabular-nums text-ink ${small ? seconds >= 3600 ? "text-base" : "text-xl" : seconds >= 3600 ? "text-2xl" : "text-3xl"}`}>{clock(ms)}</b>
        {!small && <span className="mt-1.5 flex h-1.5 gap-1" aria-hidden="true">{Array.from({ length: Math.min(5, Math.max(0, minutes)) }, (_, i) => <i key={i} className="size-1.5 rounded-full bg-brand" />)}</span>}
      </div>
    </div>
  );
}
