import { useMemo, useState, type ReactNode } from "react";
import { ExternalLink, Star } from "lucide-react";
import { searchSounds, SOUND_CATEGORIES, toggleFavorite, useFavorites, useSounds, type Sound, type SoundCategory } from "../lib/soundLibrary";
import { Empty, formatTime } from "./ui";
import { Library } from "lucide-react";

export const soundLength = (s: number) => (s < 10 ? `${s.toFixed(1)} שנ׳` : formatTime(s));
export function FavoriteButton({ sound }: { sound: Pick<Sound, "id" | "name"> }) {
  const on = useFavorites().has(sound.id);
  return <button type="button" className={`btn-icon !size-8 ${on ? "!text-sun" : ""}`} aria-pressed={on} onClick={() => toggleFavorite(sound.id)} title={on ? "הסרה מהמועדפים" : "הוספה למועדפים"} aria-label={`${on ? "הסרה מהמועדפים" : "הוספה למועדפים"}: ${sound.name}`}><Star size={14} fill={on ? "currentColor" : "none"} /></button>;
}
const PAGE = 60;
/** קטגוריות, מועדפים ורשימה. row מצייר את השורה עצמה, לפי המקום שבו המאגר מוצג. */
export default function SoundLibrary({ query, row, only }: { query: string; row: (sound: Sound) => ReactNode; only?: SoundCategory[] }) {
  const { sounds, failed } = useSounds(), favorites = useFavorites(), [cat, setCat] = useState<SoundCategory | "all" | "favorites">(only?.[0] ?? "all"), [shown, setShown] = useState(PAGE);
  const cats = only ?? (Object.keys(SOUND_CATEGORIES) as SoundCategory[]);
  const found = useMemo(() => {
    const pool = only ? sounds.filter((s) => only.includes(s.cat)) : sounds, hits = searchSounds(pool, query, cat === "all" || cat === "favorites" ? undefined : cat);
    return cat === "favorites" ? hits.filter((s) => favorites.has(s.id)) : hits;
  }, [sounds, query, cat, favorites, only]);
  const chip = (id: typeof cat, label: string) => <button key={id} type="button" aria-pressed={cat === id} onClick={() => { setCat(id); setShown(PAGE); }} className={`rounded-md px-2 py-1 text-xs font-medium transition-colors ${cat === id ? "bg-brand text-onbrand" : "bg-soft text-ink hover:bg-line"}`}>{label}</button>;
  if (failed) return <p role="alert" className="p-2 text-xs text-danger">המאגר לא נטען. רעננו את העמוד.</p>;
  return (
    <div data-testid="sound-library">
      <div className="mb-2 flex flex-wrap gap-1 px-1 pt-1" role="group" aria-label="קטגוריות צלילים">{chip("all", "הכול")}{chip("favorites", `מועדפים${favorites.size ? ` (${favorites.size})` : ""}`)}{cats.map((c) => chip(c, SOUND_CATEGORIES[c]))}</div>
      {found.length ? <ul>{found.slice(0, shown).map(row)}</ul> : sounds.length > 0 && (cat === "favorites" ? <p className="px-2 py-1.5 text-xs leading-5 text-mute">לחצו על הכוכב שליד צליל כדי לשמור אותו כאן.</p> : <Empty icon={Library} title="לא נמצאו צלילים" text="נסו מילה אחרת או קטגוריה אחרת." />)}
      {found.length > shown && <button className="btn btn-quiet mt-2 w-full !min-h-9 text-xs" onClick={() => setShown((n) => n + PAGE)}>עוד צלילים ({found.length - shown})</button>}
    </div>
  );
}
/** מקור ורישיון של צליל. */
export const SoundSource = ({ sound }: { sound: Sound }) => <a href={sound.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand hover:underline"><span dir="auto">{sound.title}, {sound.by}</span><ExternalLink size={11} /></a>;
