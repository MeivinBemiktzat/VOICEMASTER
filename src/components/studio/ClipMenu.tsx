import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AudioLines, ClipboardPaste, Combine, Copy, CopyPlus, Scissors, SlidersHorizontal, SplitSquareHorizontal, SquarePen, Trash2, Undo, VolumeX } from "lucide-react";
import * as studio from "../../lib/studio/store";
import { useStudio } from "../../lib/studio/store";
import { patternIdOf, type Clip } from "../../lib/studio/types";
import { useToast } from "../../lib/ToastContext";
import { errorMessage } from "../../lib/useAiAction";

/** תפריט לחצן ימני על קליפ. */
export default function ClipMenu({ x, y, clip, time, onClose, onEdit }: { x: number; y: number; clip: Clip; time: number; onClose: () => void; onEdit: () => void }) {
  const ref = useRef<HTMLDivElement>(null), [at, setAt] = useState({ left: x, top: y }), { clipboard, selection, busy } = useStudio(), showToast = useToast();
  useLayoutEffect(() => { const r = ref.current!.getBoundingClientRect(); setAt({ left: Math.max(8, Math.min(x, innerWidth - r.width - 8)), top: Math.max(8, Math.min(y, innerHeight - r.height - 8)) }); ref.current!.querySelector("button")?.focus({ preventScroll: true }); }, [x, y]);
  useEffect(() => {
    const outside = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("pointerdown", outside, true); window.addEventListener("keydown", key, true);
    return () => { window.removeEventListener("pointerdown", outside, true); window.removeEventListener("keydown", key, true); };
  }, [onClose]);
  const item = (icon: React.ReactNode, label: string, action: () => unknown, disabled = false, danger = false) => (
    <button className={`menu-item !py-1.5 ${danger ? "!text-danger" : ""}`} disabled={disabled} onClick={async () => { onClose(); try { await action(); } catch (error) { showToast(errorMessage(error)); } }}>{icon}{label}</button>
  );
  const pattern = patternIdOf(clip), ids = selection.includes(clip.id) ? selection : [clip.id], working = busy !== null;
  return createPortal(
    <div ref={ref} dir="rtl" role="menu" className="menu !fixed w-60" style={at}>
      {item(<SlidersHorizontal size={16} />, "עריכת הקליפ", () => { studio.setView({ inspector: true }); onEdit(); })}
      {pattern && item(<SquarePen size={16} />, "עריכת התבנית", () => { studio.setStudio({ activePattern: pattern }); studio.setView({ dock: "rack" }); })}
      {pattern && item(<CopyPlus size={16} />, "הפיכה לוריאציה נפרדת", () => studio.makeUnique(clip.id))}
      <div className="my-1 border-t border-line" />
      {item(<SplitSquareHorizontal size={16} />, "פיצול כאן", () => studio.split(time, [clip.id]))}
      {item(<Scissors size={16} />, "גזירה", () => { studio.copy(); studio.removeSelected(); })}
      {item(<Copy size={16} />, "העתקה", () => studio.copy())}
      {item(<ClipboardPaste size={16} />, "הדבקה כאן", () => studio.paste(time), !clipboard.length)}
      {item(<CopyPlus size={16} />, "שכפול", () => studio.duplicate(ids))}
      <div className="my-1 border-t border-line" />
      {item(<VolumeX size={16} />, clip.muted ? "ביטול השתקה" : "השתקה", () => studio.updateClips(ids, { muted: !clip.muted }, "השתקת קליפ"))}
      {item(<Undo size={16} />, "ניגון לאחור", () => studio.updateClips(ids, (c) => ({ effects: c.effects.some((e) => e.type === "reverse") ? c.effects.filter((e) => e.type !== "reverse") : [...c.effects, { type: "reverse", amount: 1 }] }), "ניגון לאחור"))}
      {item(<AudioLines size={16} />, "איזון עוצמה", () => studio.normalize(ids), working || !!pattern)}
      {item(<Combine size={16} />, ids.length > 1 ? "מיזוג לקליפ אחד" : "המרה לאודיו קבוע", () => studio.merge(ids), working)}
      <div className="my-1 border-t border-line" />
      {item(<Trash2 size={16} />, "מחיקה", () => studio.removeSelected(), false, true)}
    </div>, document.body);
}
