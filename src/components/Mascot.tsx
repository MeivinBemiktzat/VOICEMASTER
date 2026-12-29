import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useNavigate } from "react-router-dom";
import { lessMotion, useA11y } from "../lib/a11y";
import { ACT_MS, SHOWS, fallHeight, fallSpeed, nextShow, type Act } from "../lib/mascot";
import { markRead, useNotices, type Notice } from "../lib/notify";
import "./mascot.css";

export type MascotMood = "idle" | "listening" | "thinking" | "working" | "asking" | "sad";
/** rest: עומדת במקומה. held: נגררת. fall: יורדת עם מצנח. glide: חוזרת בלי מצנח. */
type Phase = "rest" | "held" | "fall" | "glide";
const POKES: Act[] = ["wave", "nod", "giggle", "bow"], SLEEP_AFTER = 120_000, TYPING = 5000;
const SMILE = "M31 36.500q5 4.500 10 0", MOUTH: Record<string, string> = {
  celebrate: "M31 35.500q5 8.500 10 0z", wave: "M31 35.500q5 7 10 0z", giggle: "M31 35.500q5 7 10 0z", held: "M33.500 37.500a2.500 3 0 1 0 5 0a2.500 3 0 1 0-5 0z", yawn: "M32.500 37a3.500 4.500 0 1 0 7 0a3.500 4.500 0 1 0-7 0z",
  sing: "M32.500 36.500a3.500 3.800 0 1 0 7 0a3.500 3.800 0 1 0-7 0z", working: "M32.500 36q3.500 5 7 0z", listening: "M34 37.500q2 1.500 4 0", thinking: "M33 38h5", asking: "M34 37.500q2 1.500 4 0", sleep: "M34 38h4", sad: "M32 39.500q4-3.500 8 0", worry: "M32 39.500q4-3.500 8 0", dizzy: "M31 38q2.500-3 5 0t5 0", read: "M34 38h4", tea: "M33.500 37.500q2.500 2 5 0",
};
const CLOSED = new Set(["sleep", "yawn", "stretch", "nod", "bow"]), JOYFUL = new Set(["celebrate", "giggle", "music", "wave"]), BLUSH = new Set(["celebrate", "giggle", "wave", "sing", "music", "tea"]);

/**
 * דמות המיקרופון שעומדת על קצה תיבת ההודעה.
 * joy: מספר שעולה כשיצירה חדשה מוכנה. level: עוצמת הדיבור בזמן האזנה, 0 עד 1.
 */
export default function Mascot({ mood, joy, level = 0 }: { mood: MascotMood; joy: number; level?: number }) {
  const { mascot, mascotMotion, motion } = useA11y(), { list } = useNotices(), navigate = useNavigate();
  const mail = list.find((n) => !n.read && (n.type === "admin" || n.type === "update")), still = mascotMotion === "still" || motion === "reduce" || lessMotion();
  const [act, setAct] = useState<Act | "">(""), [asleep, setAsleep] = useState(false), [phase, setPhase] = useState<Phase>("rest"), [offline, setOffline] = useState(() => !navigator.onLine);
  const root = useRef<HTMLButtonElement>(null), eyes = useRef<SVGGElement>(null), timer = useRef(0), raf = useRef(0), pokes = useRef<number[]>([]), typed = useRef(0), recent = useRef<Act[]>([]);
  const press = useRef<{ x: number; y: number; moved: boolean } | null>(null), at = useRef({ x: 0, y: 0, tilt: 0 }), aim = useRef({ x: 0, y: 0 });
  const live = useRef({ mood, still, phase, mail: !!mail, act }); live.current = { mood, still, phase, mail: !!mail, act };

  const play = useCallback((next: Act) => {
    clearTimeout(timer.current); setAsleep(false);
    if (live.current.still) return setAct("");
    setAct(next); timer.current = window.setTimeout(() => setAct(""), ACT_MS[next]);
  }, []);
  useEffect(() => () => { clearTimeout(timer.current); cancelAnimationFrame(raf.current); }, []);

  // ───── תגובות למה שקורה באתר ─────
  const seen = useRef(joy), before = useRef(mood);
  useEffect(() => { if (joy > seen.current) play("celebrate"); seen.current = joy; }, [joy, play]);
  useEffect(() => {
    // תשובה הסתיימה: הנהון קטן, אלא אם כבר חוגגים הקלטה.
    if (mood === "idle" && ["thinking", "working"].includes(before.current) && !live.current.act) play("nod");
    before.current = mood;
  }, [mood, play]);
  useEffect(() => {
    const hear = (e: Event) => { const { type } = (e as CustomEvent<Notice>).detail; play(type === "quota" ? "worry" : type === "speech" ? "celebrate" : "wave"); };
    const fail = () => play("worry"), line = () => { setOffline(!navigator.onLine); if (navigator.onLine) play("nod"); };
    window.addEventListener("voicemaster:notice", hear); window.addEventListener("voicemaster:error", fail); window.addEventListener("online", line); window.addEventListener("offline", line);
    return () => { window.removeEventListener("voicemaster:notice", hear); window.removeEventListener("voicemaster:error", fail); window.removeEventListener("online", line); window.removeEventListener("offline", line); };
  }, [play]);

  // ───── מבט אחרי העכבר, ושינה כשאין פעילות ─────
  useEffect(() => {
    if (!mascot) return;
    let sleep = 0, frame = 0;
    const wake = () => { setAsleep(false); clearTimeout(sleep); sleep = window.setTimeout(() => setAsleep(true), SLEEP_AFTER); };
    const key = () => { typed.current = Date.now(); wake(); };
    const look = (e: PointerEvent) => {
      wake();
      if (frame || live.current.still) return;
      frame = requestAnimationFrame(() => {
        frame = 0; const box = root.current?.getBoundingClientRect();
        if (!box) return;
        const dx = e.clientX - box.left - box.width / 2, dy = e.clientY - box.top - box.height / 3, far = Math.hypot(dx, dy) || 1, reach = Math.min(1, far / 180) * 1.9;
        eyes.current?.style.setProperty("transform", `translate(${((dx / far) * reach).toFixed(2)}px, ${((dy / far) * reach).toFixed(2)}px)`);
      });
    };
    wake(); window.addEventListener("pointermove", look, { passive: true }); window.addEventListener("keydown", key);
    return () => { clearTimeout(sleep); cancelAnimationFrame(frame); window.removeEventListener("pointermove", look); window.removeEventListener("keydown", key); };
  }, [mascot]);

  // ───── הפתעות קטנות, רק כשלא מפריעות ─────
  useEffect(() => {
    if (!mascot || mascotMotion !== "full" || still) return;
    let wait = 0;
    const plan = (first = false) => { wait = window.setTimeout(() => {
      const now = live.current;
      if (now.mood === "idle" && now.phase === "rest" && !now.mail && !now.act && !asleep && !offline && !document.hidden && Date.now() - typed.current > TYPING) {
        const show = nextShow(recent.current); recent.current = [show, ...recent.current].slice(0, 3); play(show);
      }
      plan();
    }, first ? 7000 : 15_000 + Math.random() * 20_000); };
    plan(true);
    return () => clearTimeout(wait);
  }, [asleep, mascot, mascotMotion, offline, play, still]);

  // ───── גרירה וחזרה ─────
  const paint = () => { const el = root.current, p = at.current; if (el) el.style.transform = p.x || p.y || p.tilt ? `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0) rotate(${p.tilt.toFixed(2)}deg)` : ""; };
  const animate = (step: (dt: number) => boolean) => {
    cancelAnimationFrame(raf.current); let last = performance.now();
    const tick = (now: number) => { const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000)); last = now; const more = step(dt); paint(); if (more) raf.current = requestAnimationFrame(tick); };
    raf.current = requestAnimationFrame(tick);
  };
  const follow = () => animate((dt) => {
    const p = at.current, k = still ? 1 : 1 - Math.exp(-dt * 8), dx = (aim.current.x - p.x) * k;
    p.x += dx; p.y += (aim.current.y - p.y) * k;
    p.tilt += ((still ? 0 : Math.max(-14, Math.min(14, (dx / dt) * 0.02))) - p.tilt) * (1 - Math.exp(-dt * 6));
    return !!press.current;
  });
  const home = () => { at.current = { x: 0, y: 0, tilt: 0 }; setPhase("rest"); };
  const letGo = () => {
    if (still) { cancelAnimationFrame(raf.current); home(); paint(); return; }
    const start = { ...at.current }, height = -start.y;
    if (height < 26) {
      setPhase("glide");
      return animate((dt) => { const p = at.current, k = 1 - Math.exp(-dt * 3.2); p.x -= p.x * k; p.y -= p.y * k; p.tilt -= p.tilt * k; if (Math.hypot(p.x, p.y) > 0.6) return true; home(); return false; });
    }
    setPhase("fall");
    let time = 0;
    animate((dt) => {
      const p = at.current; time += dt;
      p.y = Math.min(0, p.y + fallSpeed(-p.y, height, time) * dt);
      const { x, sway } = fallHeight(-p.y / height, time);
      p.x = start.x * x + sway * Math.min(12, height / 14); p.tilt += (sway * 7 - p.tilt) * (1 - Math.exp(-dt * 4));
      if (p.y < -0.4) return true;
      home(); play("land"); return false;
    });
  };
  const down = (e: ReactPointerEvent<HTMLButtonElement>) => { if (e.button) return; press.current = { x: e.clientX - at.current.x, y: e.clientY - at.current.y, moved: false }; e.currentTarget.setPointerCapture(e.pointerId); };
  const slide = (e: ReactPointerEvent) => {
    const p = press.current, el = root.current;
    if (!p || !el) return;
    let x = e.clientX - p.x, y = e.clientY - p.y;
    if (!p.moved) {
      if (Math.hypot(x - at.current.x, y - at.current.y) < 5) return;
      p.moved = true; clearTimeout(timer.current); setAct(""); setAsleep(false); setPhase("held"); follow();
    }
    // נשארת בתוך אזור השיחה.
    const box = el.offsetParent?.getBoundingClientRect(), area = el.closest("section")?.getBoundingClientRect();
    if (box && area) { const left = box.left + el.offsetLeft, top = box.top + el.offsetTop; x = Math.min(area.right - el.offsetWidth - left, Math.max(area.left - left, x)); y = Math.min(area.bottom - el.offsetHeight - top, Math.max(area.top + 34 - top, y)); }
    aim.current = { x, y };
  };
  const poke = () => {
    if (mail) { markRead(mail.id); play("wave"); if (mail.href) navigate(mail.href); return; }
    const now = Date.now(); pokes.current = [...pokes.current.filter((t) => now - t < 3000), now];
    if (pokes.current.length >= 6) { pokes.current = []; return play("dizzy"); }
    // כל לחיצה שלישית מוציאה הפתעה.
    play(asleep ? "stretch" : pokes.current.length % 3 === 0 ? SHOWS[Math.floor(Math.random() * SHOWS.length)].act : POKES[Math.floor(Math.random() * POKES.length)]);
  };
  const drop = (cancelled = false) => { const p = press.current; press.current = null; if (p?.moved) letGo(); else if (p && !cancelled) poke(); };
  if (!mascot) return null;

  const state = phase === "held" || phase === "fall" ? "held" : act || (offline ? "sad" : asleep && mood === "idle" ? "sleep" : mood);
  const worried = ["sad", "worry"].includes(state), shut = CLOSED.has(state), joyful = JOYFUL.has(state), mouth = phase === "fall" ? SMILE : MOUTH[state] ?? SMILE;
  const label = mail ? `${mail.title}. פתיחת ההודעה` : offline ? "אין חיבור לאינטרנט" : "דמות המיקרופון";
  return (
    <button ref={root} type="button" dir="ltr" data-testid="mascot" data-state={state} data-phase={phase} data-mail={mail ? "" : undefined} data-still={still ? "" : undefined}
      className="mascot" title={mail || offline ? label : undefined} aria-label={label}
      onPointerDown={down} onPointerMove={slide} onPointerUp={() => drop()} onPointerCancel={() => drop(true)} onClick={(e) => { if (e.detail === 0) poke(); }}>
      <svg width={36} height={45} viewBox="0 0 72 90" aria-hidden="true">
        <defs>
          <radialGradient id="mc-head" cx="0.36" cy="0.26" r="0.82"><stop offset="0" stopColor="#ffffff" /><stop offset="0.45" stopColor="#d9ddec" /><stop offset="0.82" stopColor="#a4abc8" /><stop offset="1" stopColor="#7f87aa" /></radialGradient>
          <linearGradient id="mc-body" x1="0" x2="1"><stop offset="0" stopColor="#2b3056" /><stop offset="0.38" stopColor="#5d66a6" /><stop offset="1" stopColor="#23274a" /></linearGradient>
          <linearGradient id="mc-gold" x1="0" x2="1"><stop offset="0" stopColor="#b87d12" /><stop offset="0.38" stopColor="#ffd978" /><stop offset="1" stopColor="#b97c10" /></linearGradient>
          <pattern id="mc-mesh" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0H5M0 0V5" stroke="#59618c" strokeWidth="0.9" opacity="0.38" /></pattern>
          <linearGradient id="mc-chute" x1="0" x2="1"><stop offset="0" stopColor="rgb(var(--brand))" /><stop offset="1" stopColor="rgb(var(--brand))" stopOpacity="0.72" /></linearGradient>
        </defs>
        <ellipse className="mc-shadow" cx="36" cy="87.500" rx="15" ry="2" />
        <g className="mc-chute"><path d="M8-20L26 44M64-20L46 44M36-22v30" stroke="rgb(var(--mute))" strokeWidth="1.300" fill="none" /><path d="M4-19C5-45 22-56 36-56S67-45 68-19Q60-26 52-19Q44-26 36-19Q28-26 20-19Q12-26 4-19z" fill="url(#mc-chute)" /><path d="M20-19Q22-46 36-56Q50-46 52-19Q44-26 36-19Q28-26 20-19z" fill="#fff" opacity="0.32" /></g>
        <g className="mc-figure">
          <g stroke="#2b3056" strokeWidth="5" strokeLinecap="round" fill="none"><path className="mc-leg" d="M31 76v8h-3" /><path className="mc-leg mc-leg-r" d="M41 76v8h3" /></g>
          <path d="M25 50h22l-2.600 24a5 5 0 0 1-5 4.500h-6.800a5 5 0 0 1-5-4.500z" fill="url(#mc-body)" />
          <rect x="32.500" y="58" width="7" height="11" rx="3.500" fill="#191c36" /><circle className="mc-lamp" cx="36" cy={state === "listening" ? 61.500 : 65.500} r="2.300" />
          <g className="mc-head">
            <circle cx="36" cy="28" r="24" fill="url(#mc-head)" /><circle cx="36" cy="28" r="24" fill="url(#mc-mesh)" /><circle cx="36" cy="28" r="23.300" fill="none" stroke="#6d759b" strokeWidth="1.400" opacity="0.55" />
            <path d="M18.500 17Q24 8.500 33 7.500" fill="none" stroke="#fff" strokeWidth="2.600" strokeLinecap="round" opacity="0.85" />
            <path d="M15.500 41.500Q36 51 56.500 41.500Q54.500 47 50 50.500Q36 55 22 50.500Q17.500 47 15.500 41.500z" fill="url(#mc-gold)" />
            {state === "dizzy" ? <g className="mc-line"><path d="M23.500 23l6 6M29.500 23l-6 6M42.500 23l6 6M48.500 23l-6 6" /></g>
              : joyful ? <g className="mc-line"><path d="M22 28.500q4.500-6 9 0M41 28.500q4.500-6 9 0" /></g>
              : shut ? <g className="mc-line"><path d="M22 27q4.500 3.500 9 0M41 27q4.500 3.500 9 0" /></g>
              : <g className="mc-eyes"><ellipse cx="26.500" cy="26" rx="6" ry="7" fill="#fff" /><ellipse cx="45.500" cy="26" rx="6" ry="7" fill="#fff" /><g className="mc-gaze"><g ref={eyes} className="mc-follow">{[26.5, 45.5].map((x) => <g key={x}><circle cx={x} cy="26.800" r="3.900" fill="#1a1d38" /><circle cx={x + 1.4} cy="25.300" r="1.400" fill="#fff" /></g>)}</g></g></g>}
            {worried && <path className="mc-line" d="M21 18.500l8-3M51 18.500l-8-3" />}
            {BLUSH.has(state) && <g fill="#ff93a5" opacity="0.6"><ellipse cx="19.500" cy="34" rx="3.500" ry="2.200" /><ellipse cx="52.500" cy="34" rx="3.500" ry="2.200" /></g>}
            <path className="mc-mouth" d={mouth} fill={mouth.endsWith("z") ? "#6d2740" : "none"} />
            {state === "music" && <g className="mc-pop"><path d="M12 27C12 11 22 2.500 36 2.500S60 11 60 27" fill="none" stroke="#23274a" strokeWidth="4" /><rect x="6.500" y="22" width="9" height="15" rx="4.500" fill="rgb(var(--brand))" /><rect x="56.500" y="22" width="9" height="15" rx="4.500" fill="rgb(var(--brand))" /></g>}
          </g>
          <g className="mc-arm mc-arm-l"><path d="M24 56q-6 4-7 11" /><circle cx="17" cy="68" r="3.300" /></g>
          <g className="mc-arm mc-arm-r"><path d="M48 56q6 4 7 11" /><circle cx="55" cy="68" r="3.300" />
            {state === "sing" && <g className="mc-pop" stroke="none"><path d="M53 68l4.200-1.200 3 10-3.600 1z" fill="#23274a" /><circle cx="59.600" cy="80" r="4.600" fill="url(#mc-head)" stroke="#6d759b" strokeWidth="1" /><path d="M55.800 77.600l6-1.700" stroke="#e0a020" strokeWidth="2" /></g>}
            {state === "tea" && <g className="mc-pop" transform="rotate(-128 55 68)"><path d="M50 62h11v7a4 4 0 0 1-4 4h-3a4 4 0 0 1-4-4z" fill="#fff" stroke="#8f96b8" strokeWidth="1.200" /><path d="M61 64q4 0 3 3t-4 2" fill="none" stroke="#8f96b8" strokeWidth="1.600" /></g>}
          </g>
          {state === "read" && <g className="mc-pop"><path d="M22 57l14 2 14-2v17l-14 2-14-2z" fill="#fffdf6" stroke="#a9915a" strokeWidth="1.300" /><path d="M36 59v17M25.500 62.500l7 1M25.500 66.500l7 1M39.500 63.500l7-1M39.500 67.500l7-1" stroke="#b9a67a" strokeWidth="1.300" fill="none" /></g>}
          {mail && <g className="mc-mail"><rect x="19" y="56" width="34" height="21" rx="3" fill="#fffaf0" stroke="#c08a1c" strokeWidth="1.600" /><path d="M20 58.500l16 10 16-10" fill="none" stroke="#c08a1c" strokeWidth="1.600" /><circle cx="52.500" cy="57" r="4.200" fill="#d8444a" /></g>}
        </g>
        {["sing", "music", "celebrate", "hum"].includes(state) && <g className="mc-notes" fill="rgb(var(--brand))"><path d="M65 14v-13l7-2v3.200l-4.800 1.400v11.400a3.200 2.700 0 1 1-2.200-2.700z" /><path d="M3 18v-12l6-1.600v3l-4 1.100v10.500a3 2.500 0 1 1-2-2.500z" /></g>}
        {state === "listening" && <g className="mc-waves" style={{ opacity: 0.3 + Math.min(0.7, level * 2) }}><path d="M7 19q-5 9 0 18M65 19q5 9 0 18" /></g>}
        {state === "sleep" && <g className="mc-zzz"><path d="M58 10h7l-7 8h7" /><path d="M67-2h5l-5 6h5" /></g>}
        {state === "thinking" && <g className="mc-dots" fill="rgb(var(--brand))"><circle cx="60" cy="8" r="2.400" /><circle cx="66" cy="1" r="3.200" /><circle cx="74" cy="-8" r="4.200" /></g>}
        {state === "asking" && <g className="mc-ask"><circle cx="65" cy="4" r="9.500" fill="rgb(var(--brand))" /><path d="M62 2.200q0-3.200 3-3.200t3 2.800q0 1.900-3 3v1.400M65 9v0.200" stroke="rgb(var(--onbrand))" strokeWidth="2.200" fill="none" strokeLinecap="round" /></g>}
        {state === "worry" && <path className="mc-drop" d="M60 9q4.500 6 0 8.500q-4.500-2.500 0-8.500z" fill="#6fb6f2" />}
        {state === "tea" && <path className="mc-steam" d="M50 28q-3-4 0-8t0-8" fill="none" stroke="rgb(var(--mute))" strokeWidth="1.800" strokeLinecap="round" />}
      </svg>
    </button>
  );
}
