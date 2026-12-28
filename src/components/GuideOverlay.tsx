import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { X } from "lucide-react";
import { endGuide, goGuide, guideElement, targetInfo, useGuide } from "../lib/guide";
import * as studio from "../lib/studio/store";

type Box = { x: number; y: number; w: number; h: number };
/** מדריך על המסך: מחשיך את מה שמסביב, מצביע בחץ, ומתקדם כשלוחצים על הרכיב עצמו. */
export default function GuideOverlay() {
  const guide = useGuide(), navigate = useNavigate(), { pathname } = useLocation(), [box, setBox] = useState<Box | null>(null), [missing, setMissing] = useState(false), card = useRef<HTMLDivElement>(null), [size, setSize] = useState({ w: 320, h: 150 });
  const step = guide?.steps[guide.index], target = step?.target, info = target ? targetInfo(target) : undefined;

  useEffect(() => {
    if (!guide || !target) return;
    window.dispatchEvent(new Event("voicemaster:agent-tuck"));
    if (info && info.page !== "*" && info.page !== pathname) { navigate(info.page); return; }
    if (info?.needs) { const [kind, dock] = info.needs.split(":"); studio.setView(kind === "dock" ? { dock: dock as studio.Dock } : { [kind]: true }); if (kind !== "dock") window.dispatchEvent(new CustomEvent("voicemaster:studio-sheet", { detail: kind === "browser" ? "add" : "edit" })); }
    let raf = 0, last = "", scrolled = false, clicked = false;
    const began = performance.now(), index = guide.index;
    setBox(null); setMissing(false);
    const frame = () => {
      const el = guideElement(target);
      if (el) {
        if (!scrolled) { scrolled = true; el.scrollIntoView({ block: "nearest", inline: "nearest" }); }
        const r = el.getBoundingClientRect(), x = Math.max(4, r.left - 6), y = Math.max(4, r.top - 6), next = { x, y, w: Math.min(innerWidth - 4, r.right + 6) - x, h: Math.min(innerHeight - 4, r.bottom + 6) - y }, key = JSON.stringify(next);
        if (key !== last) { last = key; setBox(next); setMissing(false); }
      } else if (performance.now() - began > 2500 && last !== "missing") { last = "missing"; setBox(null); setMissing(true); }
      if (card.current) { const { offsetWidth: w, offsetHeight: h } = card.current; setSize((s) => (s.w === w && s.h === h ? s : { w, h })); }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    const onClick = (e: MouseEvent) => { const el = guideElement(target); if (!clicked && el && e.target instanceof Node && el.contains(e.target) && el.matches("button, a, label, select, input")) { clicked = true; setTimeout(() => goGuide(index + 1), 350); } };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); endGuide(); } };
    window.addEventListener("click", onClick, true); window.addEventListener("keydown", onKey, true);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("click", onClick, true); window.removeEventListener("keydown", onKey, true); };
  }, [guide, target, info, pathname, navigate]);

  if (!guide || !step) return null;
  const place = () => {
    if (!box) return { left: innerWidth / 2 - size.w / 2, top: innerHeight / 2 - size.h / 2, arrow: null };
    const gap = 62, midX = box.x + box.w / 2, midY = box.y + box.h / 2, cx = Math.max(10, Math.min(innerWidth - size.w - 10, midX - size.w / 2)), cy = Math.max(10, Math.min(innerHeight - size.h - 10, midY - size.h / 2));
    const spots = [
      { left: cx, top: box.y + box.h + gap, fits: innerHeight - box.y - box.h, need: size.h + gap + 10, to: [midX, box.y + box.h] }, { left: cx, top: box.y - gap - size.h, fits: box.y, need: size.h + gap + 10, to: [midX, box.y] },
      { left: box.x - gap - size.w, top: cy, fits: box.x, need: size.w + gap + 10, to: [box.x, midY] }, { left: box.x + box.w + gap, top: cy, fits: innerWidth - box.x - box.w, need: size.w + gap + 10, to: [box.x + box.w, midY] },
    ];
    const spot = spots.find((s) => s.fits >= s.need);
    // רכיב שממלא את המסך: הכרטיס יושב בתוכו והחץ מיותר.
    if (!spot) return { left: Math.max(10, Math.min(innerWidth - size.w - 10, midX - size.w / 2)), top: Math.max(10, Math.min(innerHeight - size.h - 10, midY - size.h / 2)), arrow: null };
    const [tx, ty] = spot.to, vertical = spot === spots[0] || spot === spots[1];
    const from = vertical ? [Math.max(spot.left + 24, Math.min(spot.left + size.w - 24, midX + (spot.left + size.w / 2 > midX ? 40 : -40))), spot === spots[0] ? spot.top : spot.top + size.h] : [spot === spots[2] ? spot.left + size.w : spot.left, Math.max(spot.top + 20, Math.min(spot.top + size.h - 20, midY + 30))];
    const control = vertical ? [from[0], (from[1] + ty) / 2] : [(from[0] + tx) / 2, from[1]];
    return { left: spot.left, top: spot.top, arrow: `M ${from[0]} ${from[1]} Q ${control[0]} ${control[1]} ${tx} ${ty}` };
  };
  const { left, top, arrow } = place();
  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-[80]" data-testid="guide">
      {box && <div className="absolute rounded-xl ring-[3px] ring-sun transition-all duration-200" style={{ left: box.x, top: box.y, width: box.w, height: box.h, boxShadow: "0 0 0 200vmax rgb(5 6 14 / 0.55)" }} />}
      {arrow && <svg className="absolute inset-0 size-full" aria-hidden="true"><defs><marker id="guide-head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" className="fill-sun" /></marker></defs><path d={arrow} fill="none" className="guide-arrow stroke-sun" strokeWidth="4" strokeLinecap="round" markerEnd="url(#guide-head)" /></svg>}
      <div ref={card} role="dialog" aria-label="הדרכה" className="pointer-events-auto absolute w-[min(20rem,calc(100vw-20px))] rounded-xl border border-line bg-surface p-4 shadow-2xl" style={{ left, top }}>
        <div className="flex items-start gap-2"><p className="flex-1 text-sm leading-6 text-ink" aria-live="polite">{step.text}{missing && <span className="mt-1 block text-xs text-mute">הרכיב אינו מוצג כרגע במסך הזה.</span>}</p><button className="btn-icon !size-7" onClick={endGuide} aria-label="סיום ההדרכה"><X size={15} /></button></div>
        <div className="mt-3 flex items-center gap-2">{guide.steps.length > 1 && <span className="text-xs tabular-nums text-mute">{guide.index + 1} מתוך {guide.steps.length}</span>}<span className="flex-1" />{guide.index > 0 && <button className="btn btn-quiet !min-h-8 !px-3 text-xs" onClick={() => goGuide(guide.index - 1)}>הקודם</button>}<button className="btn btn-primary !min-h-8 !px-3 text-xs" onClick={() => goGuide(guide.index + 1)}>{guide.index + 1 < guide.steps.length ? "הבא" : "הבנתי"}</button></div>
      </div>
    </div>, document.body);
}
