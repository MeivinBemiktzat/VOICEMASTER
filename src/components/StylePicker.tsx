import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useAppStore } from "../lib/AppStore";

export default function StylePicker({ onAuto, autoLoading }: { onAuto?: () => void; autoLoading?: boolean }) {
  const store = useAppStore();
  const [adding, setAdding] = useState(false), [text, setText] = useState("");
  const isCustom = store.customStyles.some((s) => s.value === store.style);
  const save = () => { if (!text.trim()) return; store.setStyle(store.addCustomStyle(text.trim())); setText(""); setAdding(false); };
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <label htmlFor="style" className="text-xs font-bold text-mute">סגנון הגשה</label>
        {onAuto && <button type="button" onClick={onAuto} disabled={autoLoading} className="text-xs font-bold text-brand hover:underline disabled:opacity-50">{autoLoading ? "בודק את הטקסט" : "התאמה לפי הטקסט"}</button>}
      </div>
      <div className="flex gap-1">
        <select id="style" value={store.style} onChange={(e) => store.setStyle(e.target.value)} className="field cursor-pointer font-bold">
          {!store.allStyles.some((s) => s.value === store.style) && <option value={store.style}>{store.style}</option>}
          {store.allStyles.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
        {isCustom && <button type="button" className="btn-icon !size-[42px]" title="מחיקת הסגנון" aria-label="מחיקת הסגנון" onClick={() => { store.removeCustomStyle(store.style); store.setStyle("professional"); }}><Trash2 size={16} /></button>}
        <button type="button" className="btn-icon !size-[42px]" aria-pressed={adding} title="סגנון מותאם אישית" aria-label="סגנון מותאם אישית" onClick={() => setAdding((a) => !a)}><Plus size={18} /></button>
      </div>
      {adding && (
        <div className="mt-2 flex gap-2">
          <input autoFocus value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} className="field" placeholder="למשל: יוקרתי, איטי, חם ומדויק" aria-label="תיאור הסגנון" />
          <button type="button" onClick={save} className="btn btn-quiet">שמירה</button>
        </div>
      )}
    </div>
  );
}
