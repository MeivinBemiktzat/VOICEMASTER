import { useEffect, useRef, useState } from "react";
import { Pause, Play, RotateCcw, RotateCw, Volume2, VolumeX } from "lucide-react";
import { getPlayhead, onAutoplay, onSeek, setPlayhead, takeAutoplay } from "../lib/playhead";
import { formatTime } from "./ui";

const BARS = 72, SPEEDS = [1, 1.25, 1.5, 2, 0.75];
const cache = new Map<string, number[]>();
/** מנגנים הקלטה אחת בכל רגע. */
let active: HTMLAudioElement | null = null;
let queue: Promise<unknown> = Promise.resolve();
const shape = (id: string) => { let seed = [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7); return Array.from({ length: BARS }, (_, i) => { seed = (seed * 1103515245 + 12345) >>> 0; return 0.25 + 0.3 * Math.abs(Math.sin(i * 0.45)) + (seed % 100) / 400; }); };

/** מחשב את צורת הגל בקצב דגימה נמוך, קובץ אחד בכל פעם, כדי לא להעמיס על המכשיר. */
function loadPeaks(id: string, blob: Blob): Promise<number[]> {
  const known = cache.get(id);
  if (known) return Promise.resolve(known);
  const next = queue.then(async () => {
    if (blob.size > 6_000_000) { const { audioPeaks } = await import("../lib/studio/longAudio"), { peaks: fine } = await audioPeaks(blob, 10), step = fine.length / BARS, bars = Array.from({ length: BARS }, (_, i) => { let sum = 0, n = 0; for (let j = Math.floor(i * step); j < (i + 1) * step && j < fine.length; j++) { sum += fine[j]; n++; } return n ? sum / n : 0; }), most = Math.max(...bars, 1e-4), long = bars.map((v) => Math.max(0.06, (v / most) ** 0.7)); cache.set(id, long); return long; }
    const buffer = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(await blob.arrayBuffer()), data = buffer.getChannelData(0), size = Math.max(1, Math.floor(data.length / BARS));
    const raw = Array.from({ length: BARS }, (_, i) => { let sum = 0; for (let j = i * size; j < (i + 1) * size; j += 4) sum += Math.abs(data[j] || 0); return sum / (size / 4); }), top = Math.max(...raw, 1e-4), peaks = raw.map((v) => Math.max(0.06, (v / top) ** 0.7));
    cache.set(id, peaks);
    return peaks;
  });
  queue = next.catch(() => undefined);
  return next;
}

/** הנגן של האתר. compact מיועד לצ'אט ולרשימות צפופות. */
export default function AudioPlayer({ id, src, blob, duration = 0, title, compact = false }: { id: string; src: string; blob?: Blob; duration?: number; title: string; compact?: boolean }) {
  const audio = useRef<HTMLAudioElement>(null), root = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false), [time, setTime] = useState(0), [length, setLength] = useState(duration), [speed, setSpeed] = useState(1), [muted, setMuted] = useState(false), [failed, setFailed] = useState(false), [peaks, setPeaks] = useState<number[] | null>(() => cache.get(id) ?? null);

  useEffect(() => { setLength(duration); setTime(0); setFailed(false); }, [src, duration]);
  useEffect(() => () => { if (active === audio.current) active = null; }, []);
  useEffect(() => {
    if (peaks || !blob || blob.size > 600_000_000 || !root.current) return;
    const watch = new IntersectionObserver(([entry]) => { if (!entry.isIntersecting) return; watch.disconnect(); loadPeaks(id, blob).then(setPeaks, () => undefined); });
    watch.observe(root.current);
    return () => watch.disconnect();
  }, [blob, id, peaks]);
  // התקדמות חלקה בזמן נגינה.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const step = () => { if (audio.current) { setTime(audio.current.currentTime); setPlayhead({ id, time: audio.current.currentTime, playing: true }); } raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [id, playing]);
  useEffect(() => onSeek(id, (to) => { const el = audio.current; if (el) { el.currentTime = to; setTime(to); if (el.paused) void toggle(); } }));
  useEffect(() => () => { if (getPlayhead()?.id === id) setPlayhead(null); }, [id]);
  // השמעה אוטומטית של תוצר חדש. הדפדפן רשאי לחסום אותה, ואז פשוט ממתינים ללחיצה.
  useEffect(() => { const start = () => { const el = audio.current; if (!el || (active && !active.paused) || !takeAutoplay(id)) return; active = el; el.play().catch(() => undefined); }; start(); return onAutoplay(start); }, [id]);

  const toggle = async () => {
    const el = audio.current;
    if (!el) return;
    if (!el.paused) return el.pause();
    if (active && active !== el) active.pause();
    active = el; el.playbackRate = speed;
    try { await el.play(); setFailed(false); } catch (error) { if ((error as DOMException).name !== "AbortError") setFailed(true); }
  };
  const seek = (to: number) => { const el = audio.current; if (!el) return; const next = Math.min(length || 0, Math.max(0, to)); el.currentTime = next; setTime(next); if (getPlayhead()?.id === id) setPlayhead({ id, time: next, playing: !el.paused }); };
  const nextSpeed = () => { const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]; setSpeed(next); if (audio.current) audio.current.playbackRate = next; };
  const done = length ? Math.min(1, time / length) : 0, bars = peaks ?? shape(id), small = compact ? "!size-8" : "!size-9";

  return (
    <div ref={root} role="group" aria-label={`נגן: ${title}`} data-testid="player" className={`flex items-center gap-2 rounded-xl border border-line bg-soft/70 ${compact ? "p-1.5" : "p-2"}`}>
      <audio ref={audio} src={src} preload="metadata" className="hidden" muted={muted} onPlay={() => setPlaying(true)} onPause={(e) => { setPlaying(false); setPlayhead({ id, time: e.currentTarget.currentTime, playing: false }); }} onEnded={() => { setPlaying(false); setTime(0); setPlayhead(null); if (audio.current) audio.current.currentTime = 0; }}
        onLoadedMetadata={(e) => { const d = e.currentTarget.duration; if (Number.isFinite(d) && d > 0) setLength(d); }} onTimeUpdate={(e) => { if (e.currentTarget.paused) setTime(e.currentTarget.currentTime); }} />
      <button type="button" onClick={() => void toggle()} className={`flex shrink-0 items-center justify-center rounded-full bg-brand text-onbrand transition-transform hover:scale-105 active:scale-95 ${compact ? "size-10" : "size-11"}`} aria-label={playing ? "השהיה" : "נגינה"} title={playing ? "השהיה" : "נגינה"}>{playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" className="-scale-x-100" />}</button>
      {!compact && <button type="button" className={`btn-icon ${small} hidden sm:inline-flex`} onClick={() => seek(time - 10)} title="10 שניות אחורה" aria-label="10 שניות אחורה"><RotateCw size={16} /></button>}
      <div className="min-w-0 flex-1">
        {failed ? <p role="alert" className="text-xs text-danger">לא ניתן לנגן את הקובץ.</p> : (
          <div className="relative h-9">
            <svg viewBox={`0 0 ${BARS * 4} 36`} preserveAspectRatio="none" className={`absolute inset-0 size-full ${peaks ? "" : "opacity-60"}`} aria-hidden="true">
              {bars.map((v, i) => <rect key={i} x={(BARS - 1 - i) * 4 + 0.6} y={18 - v * 16} width={2.6} height={v * 32} rx={1.2} className={(i + 0.5) / BARS <= done ? "fill-brand" : "fill-mute/40"} />)}
            </svg>
            <input type="range" dir="rtl" min={0} max={length || 1} step={0.1} value={Math.min(time, length || 1)} onChange={(e) => seek(+e.target.value)} disabled={!length} className="player-seek absolute inset-0 size-full cursor-pointer" aria-label="מיקום בהקלטה" aria-valuetext={`${formatTime(time)} מתוך ${formatTime(length)}`} />
          </div>
        )}
        <div className="flex justify-between text-[11px] tabular-nums text-mute"><span>{formatTime(time)}</span><span>{length ? formatTime(length) : ""}</span></div>
      </div>
      {!compact && <button type="button" className={`btn-icon ${small} hidden sm:inline-flex`} onClick={() => seek(time + 10)} title="10 שניות קדימה" aria-label="10 שניות קדימה"><RotateCcw size={16} /></button>}
      <button type="button" className={`btn-icon ${small} text-xs font-bold tabular-nums`} onClick={nextSpeed} title="מהירות" aria-label={`מהירות ${speed}`}><span dir="ltr">{speed}×</span></button>
      {!compact && <button type="button" className={`btn-icon ${small}`} aria-pressed={muted} onClick={() => setMuted((m) => !m)} title={muted ? "ביטול השתקה" : "השתקה"} aria-label="השתקה">{muted ? <VolumeX size={16} /> : <Volume2 size={16} />}</button>}
    </div>
  );
}
