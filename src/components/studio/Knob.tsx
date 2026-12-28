import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { beginGesture, endGesture } from "../../lib/studio/store";

/** כפתור סיבובי: גרירה למעלה ולמטה, גלגלת, חיצים, ולחיצה כפולה לאיפוס. Shift לכוונון עדין. */
export default function Knob({ label, value, min, max, step = 0.01, reset, log, format, onChange, size = 40, hideLabel }: { label: string; value: number; min: number; max: number; step?: number; reset: number; log?: boolean; format?: (value: number) => string; onChange: (value: number) => void; size?: number; hideLabel?: boolean }) {
  const drag = useRef<{ y: number; at: number } | null>(null);
  const toUnit = (v: number) => (log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min));
  const fromUnit = (u: number) => { const c = Math.min(1, Math.max(0, u)), raw = log ? min * (max / min) ** c : min + c * (max - min); return Math.min(max, Math.max(min, Math.round(raw / step) * step)); };
  const unit = toUnit(value), text = format ? format(value) : String(Math.round(value * 100) / 100);
  const set = (u: number) => { beginGesture(label); onChange(fromUnit(u)); };
  const angle = -135 + unit * 270, zero = min < 0 && max > 0 ? toUnit(0) : 0, r = 15.5, point = (a: number) => { const t = ((a - 90) * Math.PI) / 180; return `${20 + r * Math.cos(t)} ${20 + r * Math.sin(t)}`; };
  const from = -135 + Math.min(unit, zero) * 270, to = -135 + Math.max(unit, zero) * 270;
  const down = (e: PointerEvent) => { if (e.button) return; e.preventDefault(); (e.currentTarget as HTMLElement).focus({ preventScroll: true }); e.currentTarget.setPointerCapture(e.pointerId); drag.current = { y: e.clientY, at: unit }; };
  const move = (e: PointerEvent) => { if (!drag.current) return; const delta = (drag.current.y - e.clientY) / (e.shiftKey ? 700 : 150); if (Math.abs(delta) > 0.004) set(drag.current.at + delta); };
  const up = () => { if (drag.current) { drag.current = null; endGesture(); } };
  const key = (e: KeyboardEvent) => { const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5 }[e.key]; if (!by) return; e.preventDefault(); e.stopPropagation(); set(unit + by * 0.02); endGesture(); };
  return (
    <div className="flex flex-col items-center gap-0.5" style={{ width: Math.max(size + 8, hideLabel ? 0 : 56) }}>
      <div role="slider" tabIndex={0} aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} aria-valuetext={text} title={`${label}: ${text}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}
        onDoubleClick={() => { beginGesture(label); onChange(reset); endGesture(); }} className="cursor-ns-resize rounded-full" style={{ width: size, height: size, touchAction: "none" }}>
        <svg viewBox="0 0 40 40" className="size-full" aria-hidden="true">
          <path d={`M ${point(-135)} A ${r} ${r} 0 1 1 ${point(135)}`} fill="none" stroke="rgb(var(--line))" strokeWidth="3.5" strokeLinecap="round" />
          {to - from > 0.5 && <path d={`M ${point(from)} A ${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${point(to)}`} fill="none" stroke="rgb(var(--brand))" strokeWidth="3.5" strokeLinecap="round" />}
          <circle cx="20" cy="20" r="11" fill="rgb(var(--soft))" stroke="rgb(var(--line))" />
          <line x1="20" y1="18" x2="20" y2="10.5" stroke="rgb(var(--ink))" strokeWidth="2.4" strokeLinecap="round" transform={`rotate(${angle} 20 20)`} />
        </svg>
      </div>
      {!hideLabel && <><span className="max-w-full truncate text-[11px] leading-4 text-mute">{label}</span><span dir="ltr" className="text-[11px] font-bold leading-3 tabular-nums text-ink">{text}</span></>}
    </div>
  );
}
