import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { useNavigate } from "react-router-dom";
import { getA11y, lessMotion, useA11y } from "../lib/a11y";
import { markRead, useNotices, type Notice } from "../lib/notify";
import { readText, writeText } from "../lib/storage";

export type MascotMood = "idle" | "listening" | "thinking" | "working" | "asking" | "sad";
type Act = "" | "jump" | "wave" | "spin" | "giggle" | "nod" | "dizzy" | "land";
const PLACE = "voicemaster_mascot_x", LENGTH: Record<Exclude<Act, "">, number> = { jump: 1500, wave: 1300, spin: 800, giggle: 900, nod: 900, dizzy: 1900, land: 450 };
const POKES: Act[] = ["wave", "giggle", "nod", "spin"], WIDTH = 66;
const MOUTH = { smile: "M41 45q7 6 14 0", open: "M42 44q6 11 12 0z", talk: "M43 45q5 7 10 0z", flat: "M43 47h10", small: "M46 46q2 2 4 0", sad: "M42 49q6-5 12 0" };

/**
 * בובת המיקרופון שיושבת על תיבת ההודעה.
 * joy: מספר שעולה כשיצירה חדשה מוכנה. level: עוצמת הדיבור בזמן האזנה, 0 עד 1.
 */
export default function Mascot({ mood, joy, level = 0 }: { mood: MascotMood; joy: number; level?: number }) {
  const { mascot } = useA11y(), { list } = useNotices(), navigate = useNavigate();
  const mail = list.find((n) => !n.read && (n.type === "admin" || n.type === "update"));
  const [act, setAct] = useState<Act>(""), [asleep, setAsleep] = useState(false), [x, setX] = useState(() => Math.min(1, Math.max(0, Number(readText(PLACE, "0.94")) || 0))), [drag, setDrag] = useState<{ dx: number; dy: number } | null>(null);
  const root = useRef<HTMLButtonElement>(null), eyes = useRef<SVGGElement>(null), timer = useRef(0), pokes = useRef<number[]>([]), press = useRef<{ px: number; py: number; moved: boolean } | null>(null), seen = useRef(joy);

  const play = useCallback((next: Exclude<Act, "">) => {
    clearTimeout(timer.current); setAsleep(false); setAct("");
    // מסגרת אחת בלי אנימציה, כדי שאותה תנועה תוכל להתחיל שוב.
    requestAnimationFrame(() => setAct(next));
    timer.current = window.setTimeout(() => setAct(""), LENGTH[next]);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => { if (joy > seen.current) play("jump"); seen.current = joy; }, [joy, play]);
  useEffect(() => {
    const hear = (e: Event) => { const { type } = (e as CustomEvent<Notice>).detail; play(type === "quota" ? "nod" : type === "speech" ? "jump" : "wave"); };
    window.addEventListener("voicemaster:notice", hear);
    return () => window.removeEventListener("voicemaster:notice", hear);
  }, [play]);
  // נרדמת אחרי דקה וחצי בלי פעילות, ומתעוררת בכל תנועה.
  useEffect(() => {
    if (!mascot) return;
    let sleep = 0, raf = 0;
    const wake = () => { setAsleep(false); clearTimeout(sleep); sleep = window.setTimeout(() => setAsleep(true), 90_000); };
    const look = (e: PointerEvent) => {
      wake();
      if (raf || lessMotion()) return;
      raf = requestAnimationFrame(() => { raf = 0; const box = root.current?.getBoundingClientRect(); if (!box) return; const dx = e.clientX - box.left - box.width / 2, dy = e.clientY - box.top - box.height / 3, far = Math.hypot(dx, dy) || 1, reach = Math.min(1, far / 160) * 2.6; eyes.current?.style.setProperty("transform", `translate(${((dx / far) * reach).toFixed(2)}px, ${((dy / far) * reach).toFixed(2)}px)`); });
    };
    wake(); window.addEventListener("pointermove", look, { passive: true }); window.addEventListener("keydown", wake);
    return () => { clearTimeout(sleep); cancelAnimationFrame(raf); window.removeEventListener("pointermove", look); window.removeEventListener("keydown", wake); };
  }, [mascot]);
  if (!mascot) return null;

  const room = () => Math.max(1, (root.current?.parentElement?.clientWidth ?? 320) - WIDTH);
  const move = (to: number) => { const next = Math.min(1, Math.max(0, to)); setX(next); writeText(PLACE, next.toFixed(3)); };
  const poke = () => {
    if (mail) { markRead(mail.id); play("wave"); if (mail.href) navigate(mail.href); return; }
    const now = Date.now();
    pokes.current = [...pokes.current.filter((t) => now - t < 2500), now];
    if (pokes.current.length >= 5) { pokes.current = []; return play("dizzy"); }
    play(asleep ? "nod" : POKES[Math.floor(Math.random() * POKES.length)] as Exclude<Act, "">);
  };
  const down = (e: ReactPointerEvent<HTMLButtonElement>) => { if (e.button) return; press.current = { px: e.clientX, py: e.clientY, moved: false }; e.currentTarget.setPointerCapture(e.pointerId); };
  const slide = (e: ReactPointerEvent) => {
    const p = press.current;
    if (!p) return;
    const dx = e.clientX - p.px, dy = e.clientY - p.py;
    if (!p.moved && Math.hypot(dx, dy) < 5) return;
    p.moved = true; setAsleep(false); setDrag({ dx, dy: Math.min(20, dy) });
  };
  const drop = (cancelled = false) => {
    const p = press.current; press.current = null;
    if (!p?.moved) { if (p && !cancelled) poke(); return; }
    if (drag) move(x + drag.dx / room());
    setDrag(null); play("land");
  };

  const state = drag ? "held" : act || (asleep && mood === "idle" ? "sleep" : mood), happy = ["jump", "giggle", "wave", "land"].includes(state), shut = state === "sleep" || state === "giggle" || state === "nod";
  const mouth = state === "held" || state === "jump" ? MOUTH.open : state === "listening" ? MOUTH.small : state === "working" ? MOUTH.talk : state === "sleep" || state === "thinking" ? MOUTH.flat : state === "sad" || state === "dizzy" ? MOUTH.sad : MOUTH.smile;
  const left: CSSProperties = { left: `calc(${x} * (100% - ${WIDTH}px))`, transform: drag ? `translate(${drag.dx}px, ${drag.dy}px) rotate(${Math.max(-18, Math.min(18, drag.dx / 9))}deg)` : undefined, transition: drag || getA11y().motion === "reduce" ? "none" : "transform 0.35s cubic-bezier(0.3, 1.5, 0.6, 1)" };
  return (
    <button ref={root} type="button" dir="ltr" data-testid="mascot" data-state={state} data-mail={mail ? "" : undefined} style={left}
      className={`mascot absolute bottom-full z-10 -mb-[15px] touch-none select-none rounded-xl ${drag ? "cursor-grabbing" : "cursor-grab"}`}
      title={mail ? mail.title : undefined} aria-label={mail ? `${mail.title}. פתיחת ההודעה` : "בובת המיקרופון. אפשר ללחוץ או לגרור"}
      onPointerDown={down} onPointerMove={slide} onPointerUp={() => drop()} onPointerCancel={() => drop(true)}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); poke(); } if (e.key === "ArrowLeft") { e.preventDefault(); move(x - 0.06); } if (e.key === "ArrowRight") { e.preventDefault(); move(x + 0.06); } }}>
      <svg width={WIDTH} height={81} viewBox="0 0 96 118" aria-hidden="true" className="overflow-visible">
        <defs>
          <radialGradient id="mic-head" cx="0.35" cy="0.28" r="0.85"><stop offset="0" stopColor="#f4f5fb" /><stop offset="0.6" stopColor="#c3c8de" /><stop offset="1" stopColor="#8b91b3" /></radialGradient>
          <pattern id="mic-mesh" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0H6M0 0V6" stroke="#5a6088" strokeWidth="1" opacity="0.45" /></pattern>
          <linearGradient id="mic-body" x1="0" x2="1"><stop offset="0" stopColor="#3b4068" /><stop offset="0.45" stopColor="#555c90" /><stop offset="1" stopColor="#272b4a" /></linearGradient>
        </defs>
        {state === "listening" && <g className="mascot-waves" style={{ opacity: 0.35 + Math.min(0.65, level * 2) }} fill="none" stroke="rgb(var(--brand))" strokeWidth="3" strokeLinecap="round"><path d="M12 22q-7 13 0 26M4 16q-10 19 0 38M84 22q7 13 0 26M92 16q10 19 0 38" /></g>}
        {state === "jump" && <g className="mascot-notes" fill="rgb(var(--brand))"><path d="M8 20v-16l11-3v15a4 3.4 0 1 1-2.6-3.200v-7.500l-5.8 1.600v13a4 3.4 0 1 1-2.6-3z" /><path d="M80 14v-12l10-2v11a3.6 3 0 1 1-2.2-2.800v-5l-5.4 1.200v9.600a3.6 3 0 1 1-2.4-2.800z" /></g>}
        {state === "sleep" && <g className="mascot-zzz" fill="none" stroke="rgb(var(--mute))" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M76 16h8l-8 9h8" /><path d="M88 2h6l-6 7h6" /></g>}
        {state === "thinking" && <g className="mascot-dots" fill="rgb(var(--brand))"><circle cx="78" cy="14" r="3" /><circle cx="86" cy="6" r="4" /><circle cx="97" cy="-4" r="5" /></g>}
        {(state === "asking") && <text x="80" y="16" fontSize="26" fontWeight="800" fill="rgb(var(--brand))">?</text>}
        <g className="mascot-figure">
          <g className="mascot-legs" stroke="#272b4a" strokeWidth="6" strokeLinecap="round"><path className="mascot-leg" d="M41 94v13" /><path className="mascot-leg mascot-leg-2" d="M55 94v13" /><path className="mascot-leg" d="M41 109h-5" stroke="#e0a020" strokeWidth="7" /><path className="mascot-leg mascot-leg-2" d="M55 109h5" stroke="#e0a020" strokeWidth="7" /></g>
          <path d="M33 62h30l-4 30a5 5 0 0 1-5 4.500H42a5 5 0 0 1-5-4.500z" fill="url(#mic-body)" />
          <rect x="44" y="72" width="8" height="13" rx="4" fill="#1b1e35" /><circle cx="48" cy={mood === "listening" ? 76 : 81} r="3" fill={mood === "listening" ? "#ff7a78" : "#8a90b8"} />
          <path className="mascot-arm mascot-arm-l" d={mail ? "M34 70q-12 6-6 14" : "M34 70q-10 5-11 15"} fill="none" stroke="#3b4068" strokeWidth="6" strokeLinecap="round" />
          <path className="mascot-arm mascot-arm-r" d={mail ? "M62 70q12 6 6 14" : "M62 70q10 5 11 15"} fill="none" stroke="#3b4068" strokeWidth="6" strokeLinecap="round" />
          <circle cx="48" cy="34" r="29" fill="url(#mic-head)" /><circle cx="48" cy="34" r="29" fill="url(#mic-mesh)" />
          <path d="M20 57q28 14 56 0l-3 7q-25 11-50 0z" fill="#e0a020" />
          {shut ? <g fill="none" stroke="#1b1e35" strokeWidth="3" strokeLinecap="round">{state === "sleep" ? <path d="M31 33q6 4 12 0M53 33q6 4 12 0" /> : <path d="M31 34q6-7 12 0M53 34q6-7 12 0" />}</g>
            : state === "dizzy" ? <g fill="none" stroke="#1b1e35" strokeWidth="3" strokeLinecap="round"><path d="M32 28l9 9M41 28l-9 9M55 28l9 9M64 28l-9 9" /></g>
            : <g className="mascot-eyes"><ellipse cx="37" cy="31" rx="8" ry={state === "held" ? 10.5 : 9} fill="#fff" /><ellipse cx="59" cy="31" rx="8" ry={state === "held" ? 10.5 : 9} fill="#fff" /><g ref={eyes}><g transform={state === "thinking" ? "translate(2 -4)" : undefined}><circle cx="37" cy="32" r="4.6" fill="#1b1e35" /><circle cx="59" cy="32" r="4.6" fill="#1b1e35" /><circle cx="38.7" cy="30.2" r="1.6" fill="#fff" /><circle cx="60.7" cy="30.2" r="1.6" fill="#fff" /></g></g></g>}
          {happy && <g fill="#ff9aa8" opacity="0.7"><ellipse cx="28" cy="43" rx="4.5" ry="2.8" /><ellipse cx="68" cy="43" rx="4.5" ry="2.8" /></g>}
          <path d={mouth} fill={mouth.endsWith("z") ? "#6b2338" : "none"} stroke="#1b1e35" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          {mail && <g className="mascot-mail"><rect x="24" y="70" width="48" height="29" rx="3.5" fill="#fffaf0" stroke="#c98a12" strokeWidth="2" /><path d="M25 73l23 15 23-15" fill="none" stroke="#c98a12" strokeWidth="2" /><circle cx="71" cy="71" r="6" fill="#d8444a" /></g>}
        </g>
      </svg>
    </button>
  );
}
