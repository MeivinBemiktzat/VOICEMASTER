import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** תפריט שנפתח מעל הכול, גם מתוך אזור נגלל, ותמיד נשאר בתוך המסך. */
export default function FixedMenu({ button, children, className = "", active }: { button: (props: { onClick: () => void; onPointerEnter?: () => void; "aria-expanded": boolean }) => ReactNode; children: ReactNode; className?: string; active?: { open: boolean; set: (open: boolean) => void } }) {
  const [own, setOwn] = useState(false), open = active ? active.open : own, setOpen = active ? active.set : setOwn;
  const anchor = useRef<HTMLSpanElement>(null), menu = useRef<HTMLDivElement>(null), [at, setAt] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    if (!open) return setAt(null);
    const a = anchor.current!.firstElementChild!.getBoundingClientRect(), m = menu.current!.getBoundingClientRect();
    const below = a.bottom + 5 + m.height <= innerHeight - 6, top = below ? a.bottom + 5 : a.top - 5 - m.height;
    setAt({ left: Math.max(6, Math.min(innerWidth - m.width - 6, a.right - m.width)), top: Math.max(6, Math.min(innerHeight - m.height - 6, top)) });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { const t = e.target as Node; if (!menu.current?.contains(t) && !anchor.current?.contains(t) && !(t as Element).closest?.("[role=alertdialog]")) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } };
    document.addEventListener("pointerdown", outside, true); window.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("pointerdown", outside, true); window.removeEventListener("keydown", key, true); };
  }, [open, setOpen]);
  return (
    <span ref={anchor} className="contents">
      {button({ onClick: () => setOpen(!open), "aria-expanded": open })}
      {open && createPortal(<div ref={menu} dir="rtl" className={`menu scroll-thin !fixed !z-[60] max-h-[80dvh] overflow-y-auto ${className}`} style={at ?? { left: 0, top: 0, visibility: "hidden" }} onClick={(e) => { if ((e.target as HTMLElement).closest("[data-close],.menu-item")) setOpen(false); }}>{children}</div>, document.body)}
    </span>
  );
}
