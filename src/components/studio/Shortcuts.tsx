import { useEffect, useRef } from "react";
import { X } from "lucide-react";

const LIST: Array<[string, Array<[string, string]>]> = [
  ["נגינה", [["רווח", "נגינה ועצירה"], ["R", "הקלטה"], ["L", "לולאה"], ["K", "מטרונום"], ["Home / End", "תחילת הפרויקט וסופו"], ["← →", "הזזת הסמן"]]],
  ["כלים", [["V", "בחירה"], ["C", "חיתוך"], ["P", "ציור תבנית"], ["E", "מחק"], ["T", "השתקת קליפים"], ["Y", "הסטת תוכן"]]],
  ["עריכה", [["S", "פיצול בסמן"], ["N", "הוספת סמן"], ["M", "השתקת קליפ"], ["Delete", "מחיקה"], ["Shift+Delete", "מחיקה וצמצום הרווח"], ["Ctrl+C / X / V", "העתקה, גזירה, הדבקה"], ["Ctrl+D", "שכפול"], ["Ctrl+Z / Y", "ביטול וביצוע חוזר"], ["Alt+גרירה", "הזזה בלי הצמדה"]]],
  ["תצוגה", [["F", "כל הפרויקט"], ["+ / −", "זום"], ["Ctrl+גלגלת", "זום סביב העכבר"], ["F5", "ציר הזמן"], ["F6", "מקצבים"], ["F7", "תווים"], ["F9", "מיקסר"], ["Ctrl+J", "הסוכן האישי"]]],
];
export default function Shortcuts({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return (
    <dialog ref={dialog} onCancel={onClose} className="w-[min(44rem,calc(100vw-2rem))] rounded-xl border border-line bg-surface p-5 text-ink backdrop:bg-black/60">
      <div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-bold">קיצורי מקלדת</h2><button className="btn-icon" onClick={onClose} aria-label="סגירה"><X size={18} /></button></div>
      <div className="grid gap-5 sm:grid-cols-2">{LIST.map(([title, rows]) => <section key={title}><h3 className="mb-1.5 text-sm font-bold text-brand">{title}</h3><dl className="space-y-1">{rows.map(([key, text]) => <div key={key} className="flex items-center justify-between gap-3 text-sm"><dt>{text}</dt><dd><kbd dir="ltr" className="rounded border border-line bg-soft px-1.5 py-0.5 font-body text-xs">{key}</kbd></dd></div>)}</dl></section>)}</div>
    </dialog>
  );
}
