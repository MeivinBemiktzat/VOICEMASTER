import { useId } from "react";
import { beginGesture, endGesture } from "../../lib/studio/store";

/** מחוון שכל גרירה שלו היא צעד ביטול אחד. לחיצה כפולה מחזירה לברירת המחדל. */
export default function Slider({ label, value, min, max, step = 1, reset, format, onChange }: { label: string; value: number; min: number; max: number; step?: number; reset?: number; format?: (value: number) => string; onChange: (value: number) => void }) {
  const id = useId();
  const change = (next: number) => { beginGesture(label); onChange(next); };
  return (
    <div>
      <label htmlFor={id} className="flex items-baseline justify-between text-xs"><span className="font-medium text-mute">{label}</span><span dir="ltr" className="font-bold tabular-nums text-ink">{format ? format(value) : value}</span></label>
      <input id={id} dir="ltr" type="range" min={min} max={max} step={step} value={value} className="mt-1 block w-full"
        onChange={(e) => change(+e.target.value)} onPointerDown={() => window.addEventListener("pointerup", endGesture, { once: true })} onKeyUp={endGesture} onBlur={endGesture}
        onDoubleClick={() => { if (reset !== undefined) { change(reset); endGesture(); } }} />
    </div>
  );
}
