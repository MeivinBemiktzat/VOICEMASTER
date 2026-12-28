import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Eraser, MousePointer2, Pencil } from "lucide-react";
import * as studio from "../../lib/studio/store";
import { useStudio } from "../../lib/studio/store";
import { cleanNotes, isBlackKey, keyName, mapChannel } from "../../lib/studio/patterns";
import { onStep, previewNote } from "../../lib/studio/patternPlayer";
import { patternSteps, type Note } from "../../lib/studio/types";
import PatternBar from "./PatternBar";

const LOW = 24, HIGH = 96, ROW = 16, KEYS = 56, VELOCITY = 64;
const CHORDS: Array<{ id: string; label: string; offsets: number[] }> = [
  { id: "single", label: "תו בודד", offsets: [0] }, { id: "major", label: "אקורד מז׳ור", offsets: [0, 4, 7] }, { id: "minor", label: "אקורד מינור", offsets: [0, 3, 7] },
  { id: "seventh", label: "אקורד שביעית", offsets: [0, 4, 7, 10] }, { id: "octave", label: "אוקטבה", offsets: [0, 12] },
];
const SCALES: Array<{ id: string; label: string; steps: number[] | null }> = [
  { id: "none", label: "ללא סולם", steps: null }, { id: "major", label: "מז׳ור", steps: [0, 2, 4, 5, 7, 9, 11] }, { id: "minor", label: "מינור", steps: [0, 2, 3, 5, 7, 8, 10] }, { id: "harmonic", label: "מינור הרמוני", steps: [0, 2, 3, 5, 7, 8, 11] }, { id: "freygish", label: "אהבה רבה", steps: [0, 1, 4, 5, 7, 8, 10] }, { id: "penta", label: "פנטטוני", steps: [0, 2, 4, 7, 9] },
];
const TONICS = ["דו", "דו♯", "רה", "רה♯", "מי", "פה", "פה♯", "סול", "סול♯", "לה", "לה♯", "סי"];

export default function PianoRoll() {
  const { project, activeChannel } = useStudio(), pattern = studio.activePattern(), channel = pattern?.channels.find((c) => c.id === activeChannel) ?? pattern?.channels[0];
  const scroller = useRef<HTMLDivElement>(null), grid = useRef<HTMLDivElement>(null), cursor = useRef<HTMLDivElement>(null), last = useRef(4);
  const [tool, setTool] = useState<"draw" | "select" | "erase">("draw"), [chord, setChord] = useState("single"), [scale, setScale] = useState("none"), [tonic, setTonic] = useState(0), [snap, setSnap] = useState(1), [wide, setWide] = useState(26), [picked, setPicked] = useState<Set<number>>(new Set()), [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const steps = pattern ? patternSteps(pattern, project.beats) : 16, inScale = SCALES.find((s) => s.id === scale)!.steps, height = (HIGH - LOW + 1) * ROW;
  useLayoutEffect(() => { const el = scroller.current; if (!el || !channel) return; const keys = channel.notes.map((n) => n.key), mid = keys.length ? (Math.min(...keys) + Math.max(...keys)) / 2 : channel.root; el.scrollTop = (HIGH - mid) * ROW - el.clientHeight / 2 + 30; setPicked(new Set()); /* רק במעבר לכלי אחר */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel?.id]);
  useEffect(() => onStep((step) => { const el = cursor.current; if (el) { el.style.display = step < 0 ? "none" : "block"; el.style.transform = `translateX(${step * wide}px)`; } }), [wide]);
  if (!pattern || !channel) return <div className="h-full"><PatternBar /><p className="p-6 text-center text-sm text-mute">הוסיפו כלי לתבנית כדי לכתוב תווים.</p></div>;

  const { notes } = channel, live = (next: Note[]) => studio.gestureUpdate((p) => mapChannel(p, pattern.id, channel.id, (c) => ({ ...c, notes: next })));
  const commit = (label: string, next: Note[]) => studio.commit(label, (p) => mapChannel(p, pattern.id, channel.id, (c) => ({ ...c, notes: next })));
  const at = (e: { clientX: number; clientY: number }) => { const r = grid.current!.getBoundingClientRect(); return { step: (e.clientX - r.left) / wide, key: HIGH - Math.floor((e.clientY - r.top) / ROW) }; };
  const follow = (move: (e: PointerEvent) => void, done: () => void) => { const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); done(); }; window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up); };
  const hear = (key: number, velocity = 0.8) => void previewNote(channel, key, 0.3, velocity).catch(() => undefined);
  const down = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.currentTarget.closest<HTMLElement>("[data-own-keys]")?.focus({ preventScroll: true });
    const from = at(e);
    if (tool === "erase") { const hit = (ev: { clientX: number; clientY: number }) => { const p = at(ev); return (n: Note) => !(n.key === p.key && p.step >= n.step && p.step < n.step + n.length); }; let left = notes.filter(hit(e)); studio.beginGesture("מחיקת תווים"); live(left); setPicked(new Set()); return follow((ev) => { left = left.filter(hit(ev)); live(left); }, studio.endGesture); }
    if (tool === "select") {
      const r = grid.current!.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      setPicked(new Set());
      return follow((ev) => { const x2 = ev.clientX - r.left, y2 = ev.clientY - r.top, a = { x: Math.min(x, x2), y: Math.min(y, y2), w: Math.abs(x2 - x), h: Math.abs(y2 - y) }; setBox(a); setPicked(new Set(notes.flatMap((n, i) => { const nx = n.step * wide, ny = (HIGH - n.key) * ROW; return nx < a.x + a.w && nx + n.length * wide > a.x && ny < a.y + a.h && ny + ROW > a.y ? [i] : []; }))); }, () => setBox(null));
    }
    const step = Math.max(0, Math.floor(from.step / snap) * snap);
    if (step >= steps || from.key < LOW || from.key > HIGH) return;
    const made = CHORDS.find((c) => c.id === chord)!.offsets.map((o): Note => ({ step, length: Math.min(last.current, steps - step), key: from.key + o, velocity: 0.8 })).filter((n) => n.key <= HIGH);
    studio.beginGesture("תו חדש"); live([...notes, ...made]); setPicked(new Set(made.map((_, i) => notes.length + i))); made.forEach((n) => hear(n.key));
    const x = e.clientX;
    follow((ev) => { const length = Math.max(snap, Math.round(((ev.clientX - x) / wide + made[0].length) / snap) * snap); if (Math.abs(ev.clientX - x) > 5) { last.current = Math.min(length, steps - step); live([...notes, ...made.map((n) => ({ ...n, length: last.current }))]); } }, studio.endGesture);
  };
  const downNote = (e: ReactPointerEvent, index: number, resize: boolean) => {
    if (e.button !== 0 || tool === "erase") return;
    e.stopPropagation(); e.currentTarget.closest<HTMLElement>("[data-own-keys]")?.focus({ preventScroll: true });
    const many = e.shiftKey || e.ctrlKey, group = picked.has(index) ? picked : many ? new Set([...picked, index]) : new Set([index]);
    setPicked(group); hear(notes[index].key, notes[index].velocity);
    const from = at(e); let key = notes[index].key;
    studio.beginGesture(resize ? "אורך תו" : "הזזת תו");
    follow((ev) => {
      const now = at(ev), ds = Math.round((now.step - from.step) / snap) * snap, dk = now.key - from.key, chosen = [...group].map((i) => notes[i]);
      if (resize) { last.current = Math.max(snap, notes[index].length + ds); return live(notes.map((n, i) => (group.has(i) ? { ...n, length: Math.max(Math.min(snap, n.length), Math.min(steps - n.step, n.length + ds)) } : n))); }
      const s = Math.max(-Math.min(...chosen.map((n) => n.step)), Math.min(ds, steps - Math.max(...chosen.map((n) => n.step + n.length)))), k = Math.max(LOW - Math.min(...chosen.map((n) => n.key)), Math.min(dk, HIGH - Math.max(...chosen.map((n) => n.key))));
      live(notes.map((n, i) => (group.has(i) ? { ...n, step: n.step + s, key: n.key + k } : n)));
      if (notes[index].key + k !== key) { key = notes[index].key + k; hear(key); }
    }, studio.endGesture);
  };
  const remove = (index: number) => { commit("מחיקת תו", notes.filter((_, i) => i !== index)); setPicked(new Set()); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement) return;
    const chosen = (fn: (n: Note) => Note) => commit("עריכת תווים", cleanNotes(notes.map((n, i) => (picked.has(i) ? fn(n) : n)), steps, channel.root));
    const mod = e.ctrlKey || e.metaKey;
    let handled = true;
    if (mod && e.code === "KeyA") setPicked(new Set(notes.map((_, i) => i)));
    else if (mod && e.code === "KeyD" && picked.size && !e.repeat) { const mine = [...picked].map((i) => notes[i]), span = Math.max(...mine.map((n) => n.step + n.length)) - Math.min(...mine.map((n) => n.step)), copy = mine.map((n) => ({ ...n, step: n.step + span })).filter((n) => n.step + n.length <= steps); if (copy.length) { commit("שכפול תווים", [...notes, ...copy]); setPicked(new Set(copy.map((_, i) => notes.length + i))); } }
    else if (mod || e.altKey) return;
    else if ((e.code === "Delete" || e.code === "Backspace") && picked.size) { commit("מחיקת תווים", notes.filter((_, i) => !picked.has(i))); setPicked(new Set()); }
    else if (/^Arrow/.test(e.code) && picked.size) { const mine = [...picked].map((i) => notes[i]), by = e.shiftKey ? 12 : 1; if (e.code === "ArrowUp" && Math.max(...mine.map((n) => n.key)) + by <= HIGH) chosen((n) => ({ ...n, key: n.key + by })); else if (e.code === "ArrowDown" && Math.min(...mine.map((n) => n.key)) - by >= LOW) chosen((n) => ({ ...n, key: n.key - by })); else if (e.code === "ArrowLeft" && Math.min(...mine.map((n) => n.step)) >= snap) chosen((n) => ({ ...n, step: n.step - snap })); else if (e.code === "ArrowRight" && Math.max(...mine.map((n) => n.step + n.length)) + snap <= steps) chosen((n) => ({ ...n, step: n.step + snap })); }
    else handled = false;
    if (handled) { e.preventDefault(); e.stopPropagation(); }
  };
  const velocity = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    const r = e.currentTarget.getBoundingClientRect(); let next = notes;
    const set = (ev: { clientX: number; clientY: number }) => { const step = (ev.clientX - r.left) / wide, v = Math.min(1, Math.max(0.05, 1 - (ev.clientY - r.top) / VELOCITY)); let best = Infinity; next.forEach((n) => { best = Math.min(best, Math.abs(n.step + 0.3 - step)); }); if (best < 1) { next = next.map((n) => (Math.abs(Math.abs(n.step + 0.3 - step) - best) < 1e-6 ? { ...n, velocity: v } : n)); live(next); } };
    studio.beginGesture("עוצמת תווים"); set(e); follow(set, studio.endGesture);
  };
  const lines = `linear-gradient(to right, rgb(var(--mute) / 0.55) 1px, transparent 1px), linear-gradient(to right, rgb(var(--line)) 1px, transparent 1px), linear-gradient(to right, rgb(var(--line) / 0.45) 1px, transparent 1px)`, sizes = [project.beats * 4, 4, 1].map((n) => `${n * wide}px 100%`).join(", ");
  const mode = (id: typeof tool, Icon: typeof Pencil, label: string) => <button key={id} className="btn-icon !size-8" aria-pressed={tool === id} title={label} aria-label={label} onClick={() => setTool(id)}><Icon size={15} /></button>;
  return (
    <div className="flex h-full min-h-0 flex-col outline-none" data-own-keys tabIndex={-1} onKeyDown={onKey} data-guide="studio.piano">
      <PatternBar />
      <div className="scroll-thin flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-line px-2 py-1">
        <select className="field !w-36 shrink-0 !py-1 text-xs" value={channel.id} aria-label="הכלי לעריכה" onChange={(e) => studio.setStudio({ activeChannel: e.target.value })}>{pattern.channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        {mode("draw", Pencil, "ציור תווים")}{mode("select", MousePointer2, "בחירת תווים")}{mode("erase", Eraser, "מחיקת תווים")}
        <select className="field !w-32 shrink-0 !py-1 text-xs" value={chord} onChange={(e) => setChord(e.target.value)} aria-label="מה לצייר">{CHORDS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
        <select className="field !w-28 shrink-0 !py-1 text-xs" value={scale} onChange={(e) => setScale(e.target.value)} aria-label="הדגשת סולם">{SCALES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
        {inScale && <select className="field !w-20 shrink-0 !py-1 text-xs" value={tonic} onChange={(e) => setTonic(+e.target.value)} aria-label="צליל הבסיס">{TONICS.map((t, i) => <option key={t} value={i}>{t}</option>)}</select>}
        <select className="field !w-28 shrink-0 !py-1 text-xs" value={snap} onChange={(e) => setSnap(+e.target.value)} aria-label="דיוק הרשת"><option value={4}>פעימה</option><option value={2}>שמינית</option><option value={1}>שש-עשרית</option><option value={0.5}>1/32</option></select>
        <button className="btn btn-quiet !min-h-8 shrink-0 !px-2.5 text-xs" onClick={() => commit("יישור לרשת", cleanNotes(notes.map((n, i) => (!picked.size || picked.has(i) ? { ...n, step: Math.round(n.step / snap) * snap } : n)), steps, channel.root))}>יישור לרשת</button>
        <label className="flex shrink-0 items-center gap-1.5 text-xs text-mute">רוחב<input type="range" dir="ltr" min={12} max={60} value={wide} onChange={(e) => setWide(+e.target.value)} className="w-20" /></label>
      </div>
      <div ref={scroller} dir="ltr" className="scroll-thin relative min-h-0 flex-1 overflow-auto">
        <div className="relative flex" style={{ width: KEYS + steps * wide, minHeight: height + VELOCITY }}>
          <div className="sticky left-0 z-20 shrink-0 bg-surface" style={{ width: KEYS, height }}>
            {Array.from({ length: HIGH - LOW + 1 }, (_, i) => { const key = HIGH - i, black = isBlackKey(key); return <button key={key} tabIndex={-1} aria-label={keyName(key)} onPointerDown={() => hear(key)} className={`block w-full border-b border-r border-line text-right text-[10px] leading-[15px] active:!bg-brand ${black ? "bg-[#23253a] text-white/60" : "bg-[#f4f5fb] text-[#23253a]"} ${key === channel.root ? "font-bold" : ""}`} style={{ height: ROW }}><span className="pr-1">{key % 12 === 0 || key === channel.root ? keyName(key) : ""}</span></button>; })}
          </div>
          <div ref={grid} data-testid="piano-grid" className="absolute overflow-hidden" onPointerDown={down} style={{ left: KEYS, width: steps * wide, height, cursor: tool === "draw" ? "crosshair" : tool === "erase" ? "not-allowed" : "default", touchAction: tool === "select" ? "auto" : "none" }}>
            {Array.from({ length: HIGH - LOW + 1 }, (_, i) => { const key = HIGH - i, off = inScale ? !inScale.includes((key - tonic + 120) % 12) : isBlackKey(key); return <div key={key} className="border-b border-line/50" style={{ height: ROW, background: off ? "rgb(var(--soft) / 0.9)" : "rgb(var(--surface) / 0.55)" }} />; })}
            <div className="pointer-events-none absolute inset-0" style={{ backgroundImage: lines, backgroundSize: sizes }} />
            {notes.map((n, i) => n.step < steps && (
              <div key={i} data-note={n.key} title={keyName(n.key)} onPointerDown={(e) => downNote(e, i, false)} onDoubleClick={() => remove(i)} onContextMenu={(e) => { e.preventDefault(); remove(i); }}
                className={`absolute truncate rounded-[3px] border px-1 text-[10px] font-bold leading-[13px] text-onbrand ${picked.has(i) ? "border-ink bg-sun !text-sunink" : "border-surface/60 bg-brand"}`} style={{ left: n.step * wide, top: (HIGH - n.key) * ROW + 0.5, width: Math.max(5, n.length * wide - 1), height: ROW - 1, opacity: 0.5 + n.velocity * 0.5, cursor: "grab" }}>
                {n.length * wide > 34 && keyName(n.key)}<span onPointerDown={(e) => downNote(e, i, true)} className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize" />
              </div>
            ))}
            {box && <div className="pointer-events-none absolute border border-brand bg-brand/15" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} />}
            <div ref={cursor} className="pointer-events-none absolute inset-y-0 hidden w-0.5 bg-danger" />
          </div>
          <div className="sticky bottom-0 z-10 self-end border-t border-line bg-surface" style={{ width: steps * wide, height: VELOCITY, touchAction: "none", cursor: "ns-resize" }} onPointerDown={velocity} aria-label="עוצמת התווים" title="גרירה משנה את עוצמת התווים">
            {notes.map((n, i) => <span key={i} className={`pointer-events-none absolute bottom-0 w-1.5 rounded-t ${picked.has(i) ? "bg-sun" : "bg-brand"}`} style={{ left: n.step * wide + 2, height: n.velocity * (VELOCITY - 6) }} />)}
          </div>
        </div>
      </div>
    </div>
  );
}
