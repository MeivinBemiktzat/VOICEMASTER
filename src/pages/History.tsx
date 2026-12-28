import { useState } from "react";
import { Link } from "react-router-dom";
import { Library, Search } from "lucide-react";
import { useAppStore } from "../lib/AppStore";
import type { TrackKind } from "../lib/types";
import TrackCard, { KINDS } from "../components/TrackCard";
import { Empty, PageHeader } from "../components/ui";

export default function History() {
  const store = useAppStore(), [kind, setKind] = useState<TrackKind | "all">("all"), [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = store.tracks.filter((t) => (kind === "all" || t.kind === kind) && (!q || `${t.title} ${t.sourceText ?? ""}`.toLowerCase().includes(q)));
  return (
    <>
      <PageHeader title="ספרייה" text="כל ההקלטות, הפודקאסטים, המוזיקה והמיקסים. הם נשמרים בדפדפן הזה בלבד, לכן הורידו עותק של מה שחשוב לכם." actions={store.tracks.length > 0 &&
        <button onClick={() => { if (window.confirm(`למחוק את כל ${store.tracks.length} הפריטים בספרייה? אי אפשר לבטל את המחיקה.`)) void store.clearTracks(); }} className="btn btn-outline !text-danger">מחיקת הספרייה</button>} />
      {store.tracks.length > 0 && (
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <div className="relative min-w-52 flex-1"><Search size={16} className="absolute start-3 top-1/2 -translate-y-1/2 text-mute" /><input value={query} onChange={(e) => setQuery(e.target.value)} className="field !ps-9" placeholder="חיפוש בשם או בטקסט" aria-label="חיפוש בספרייה" /></div>
          <div className="segmented overflow-x-auto" role="group" aria-label="סינון לפי סוג"><button aria-pressed={kind === "all"} onClick={() => setKind("all")}>הכול</button>{(Object.keys(KINDS) as TrackKind[]).map((k) => <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{KINDS[k].label}</button>)}</div>
        </div>
      )}
      {shown.length ? <div data-guide="library.list" className="grid gap-3 md:grid-cols-2">{shown.map((t) => <TrackCard key={t.id} track={t} />)}</div>
        : store.tracks.length ? <Empty icon={Search} title="לא נמצאו הקלטות מתאימות" /> : <Empty icon={Library} title="הספרייה ריקה" text="הקריינות הראשונה שתפיקו תופיע כאן." action={<Link to="/narration" className="btn btn-primary">להפקת קריינות</Link>} />}
    </>
  );
}
