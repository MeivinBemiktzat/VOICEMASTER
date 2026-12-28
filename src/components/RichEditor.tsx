import { useRef } from "react";
import { Bold, Code, Italic, Link as LinkIcon, List, Quote, Underline } from "lucide-react";

const TOOLS = [
  { icon: Bold, label: "מודגש", before: "**", after: "**" }, { icon: Italic, label: "נטוי", before: "*", after: "*" }, { icon: Underline, label: "קו תחתון", before: "__", after: "__" },
  { icon: Code, label: "קוד", before: "`", after: "`" }, { icon: Quote, label: "ציטוט", before: "> ", after: "" }, { icon: List, label: "רשימה", before: "- ", after: "" }, { icon: LinkIcon, label: "קישור", before: "[", after: "](https://)" },
];

export default function RichEditor({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const wrap = (before: string, after: string) => {
    const el = area.current;
    if (!el) return;
    const { selectionStart: start, selectionEnd: end } = el;
    onChange(value.slice(0, start) + before + value.slice(start, end) + after + value.slice(end));
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(start + before.length, end + before.length); });
  };
  return (
    <div className="overflow-hidden rounded-lg border border-line focus-within:border-brand">
      <div className="flex flex-wrap gap-0.5 border-b border-line bg-soft p-1">{TOOLS.map(({ icon: Icon, label, before, after }) => <button key={label} type="button" onClick={() => wrap(before, after)} className="btn-icon" title={label} aria-label={label}><Icon size={16} /></button>)}</div>
      <textarea ref={area} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} rows={5} className="block w-full resize-y bg-surface p-3 text-sm leading-7 text-ink placeholder:text-mute focus:outline-none" />
    </div>
  );
}
