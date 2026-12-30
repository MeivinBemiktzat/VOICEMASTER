import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState, type TextareaHTMLAttributes } from "react";
import { spokenWords, wordAt } from "../lib/audio/captions";
import { listDirections } from "../lib/audio/directions";
import { useMyDirections } from "../lib/myDirections";
import { usePlayhead } from "../lib/playhead";
import { usePrefs } from "../lib/prefs";

export interface Spoken { id: string; times: number[]; speakers?: boolean }
/**
 * תיבת טקסט שמדגישה הנחיות קוליות, ובזמן השמעה גם את המילה הנשמעת.
 * הטקסט הצבעוני מוצג בשכבה שמאחורי התיבה, ולכן ההקלדה, הבחירה והעתקה נשארות של הדפדפן.
 */
const ScriptField = forwardRef<HTMLTextAreaElement, Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value"> & { value: string; spoken?: Spoken | null }>(function ScriptField({ value, spoken, className = "", ...props }, ref) {
  const area = useRef<HTMLTextAreaElement>(null), layer = useRef<HTMLDivElement>(null), mark = useRef<HTMLSpanElement>(null), [box, setBox] = useState({ width: 0, height: 0 }), mine = useMyDirections(), { captions } = usePrefs();
  useImperativeHandle(ref, () => area.current!);
  const words = useMemo(() => (spoken && captions ? spokenWords(value, spoken.speakers) : []), [captions, spoken, value]);
  const now = usePlayhead((h) => (words.length && h?.id === spoken?.id && (h!.playing || h!.time > 0) ? wordAt(spoken!.times, h!.time, words.length) : -1)), word = words[now];
  const parts = useMemo(() => {
    const cuts = listDirections(value).map((d) => ({ start: d.start, end: d.end, kind: "direction" }));
    if (word) cuts.push({ ...word, kind: "spoken-now" });
    cuts.sort((a, b) => a.start - b.start);
    const out: Array<{ text: string; kind?: string }> = []; let at = 0;
    for (const c of cuts) { if (c.start < at) continue; out.push({ text: value.slice(at, c.start) }, { text: value.slice(c.start, c.end), kind: c.kind }); at = c.end; }
    out.push({ text: value.slice(at) });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, word, mine]);
  const sync = () => { if (layer.current && area.current) layer.current.style.transform = `translateY(${-area.current.scrollTop}px)`; };
  useEffect(() => {
    const el = area.current!, watch = new ResizeObserver(() => setBox({ width: el.clientWidth, height: el.clientHeight }));
    watch.observe(el); return () => watch.disconnect();
  }, []);
  useEffect(sync, [value, box]);
  useEffect(() => {
    const el = area.current, m = mark.current;
    if (!el || !m || !word) return;
    // offsetTop אינו מושפע מהזזת השכבה, ולכן הוא המיקום בתוך הטקסט המלא.
    if (m.offsetTop < el.scrollTop + 8 || m.offsetTop + m.offsetHeight > el.scrollTop + el.clientHeight - 8) el.scrollTop = Math.max(0, m.offsetTop - el.clientHeight * 0.35);
  }, [word]);
  return (
    <div className={`script relative ${className}`}>
      <div className="pointer-events-none absolute overflow-hidden" style={{ insetInlineStart: 1, top: 1, width: box.width, height: box.height }} aria-hidden="true">
        <div ref={layer} dir="auto" className="script-text relative text-ink" style={{ direction: "rtl" }}>{parts.map((p, i) => (p.kind ? <span key={i} ref={p.kind === "spoken-now" ? mark : undefined} className={p.kind}>{p.text}</span> : p.text))}{"\n"}</div>
      </div>
      <textarea ref={area} dir="rtl" value={value} onScroll={sync} className="field script-area scroll-thin relative resize-y" {...props} />
    </div>
  );
});
export default ScriptField;
