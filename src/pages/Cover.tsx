import { useEffect, useMemo, useState } from "react";
import { Disc3, Download, ImagePlus, Loader2, X } from "lucide-react";
import { useToast } from "../lib/ToastContext";
import { useAiAction } from "../lib/useAiAction";
import { isMp3, readInfo, squareCover, writeCover } from "../lib/cover";
import { toMp3 } from "../lib/mix";
import { downloadBlob } from "../lib/studio/exporter";
import FilePick, { type PickedFile } from "../components/FilePick";
import { PageHeader, Working } from "../components/ui";

const MAX_AUDIO = 500_000_000, MAX_IMAGE = 30_000_000;
/** קובץ MP3 עם עטיפה ופרטים. הכול נעשה בדפדפן, ושום קובץ אינו נשלח לשרת. */
export default function Cover() {
  const toast = useToast(), { loadingKey, progress, setProgress, run, cancel } = useAiAction();
  const [audio, setAudio] = useState<PickedFile | null>(null), [image, setImage] = useState<File | null>(null), [fit, setFit] = useState<"crop" | "whole">("crop"), [cover, setCover] = useState<Blob | null>(null), [title, setTitle] = useState(""), [artist, setArtist] = useState("");
  const url = useMemo(() => (cover ? URL.createObjectURL(cover) : ""), [cover]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  useEffect(() => {
    if (!image) return setCover(null);
    let on = true;
    squareCover(image, fit).then((b) => { if (on) setCover(b); }, (e) => { if (on) { setImage(null); toast(e.message); } });
    return () => { on = false; };
  }, [image, fit, toast]);
  const pickAudio = (f: PickedFile | null) => {
    if (f && f.blob.size > MAX_AUDIO) return toast("הקובץ גדול מ-500MB. בחרו קובץ קטן יותר");
    setAudio(f);
    if (!f) return;
    void f.blob.slice(0, 2_000_000).arrayBuffer().then((b) => { const old = readInfo(new Uint8Array(b)); setTitle((t) => t || old.title || f.name); setArtist((a) => a || old.artist || ""); });
  };
  const pickImage = (f?: File | null) => { if (!f) return; if (!f.type.startsWith("image/")) return toast("בחרו קובץ תמונה"); if (f.size > MAX_IMAGE) return toast("התמונה גדולה מ-30MB"); setImage(f); };
  const create = () => {
    if (!audio) return toast("בחרו קובץ שמע");
    if (!cover) return toast("בחרו תמונה לעטיפה");
    void run("cover", async (signal) => {
      const mp3 = await isMp3(audio.blob) ? audio.blob : await toMp3(audio, (message, fraction) => setProgress({ done: 0, total: 0, message, fraction }), signal);
      return writeCover(await mp3.arrayBuffer(), await cover.arrayBuffer(), { title, artist });
    }, (blob) => { downloadBlob(blob, `${(title.trim() || audio.name).replace(/[\\/:*?"<>|]+/g, " ")}.mp3`); toast("הקובץ עם העטיפה ירד למחשב", "success"); });
  };
  return (
    <>
      <PageHeader title="MP3 עם עטיפה" text="מצרפים תמונה, שם ומבצע לקובץ שמע, והם יוצגו בנגן ובטלפון. העיבוד נעשה בדפדפן, והקבצים אינם נשלחים לשום מקום." />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <section className="card space-y-5" aria-label="קובץ ופרטים" data-guide="cover.create">
          <FilePick label="קובץ השמע" hint="MP3. קובץ בפורמט אחר יומר" value={audio} onPick={pickAudio} testId="cover-audio" />
          <label className="block"><span className="label">שם השיר או ההקלטה (לא חובה)</span><input className="field" dir="auto" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="למשל: שיעור בפרשת השבוע" /></label>
          <label className="block"><span className="label">שם המבצע או המרצה (לא חובה)</span><input className="field" dir="auto" maxLength={200} value={artist} onChange={(e) => setArtist(e.target.value)} /></label>
          {loadingKey ? <Working progress={progress} onCancel={cancel} label="יוצר את הקובץ" /> : <button className="btn btn-primary w-full !min-h-12 !text-base" onClick={create}><Download size={18} />צור והורד</button>}
        </section>
        <section className="card" aria-label="עטיפה">
          <span className="label">עטיפה</span>
          <label className="group relative mx-auto flex aspect-square w-full max-w-sm cursor-pointer items-center justify-center overflow-hidden rounded-2xl border-2 border-dashed border-line bg-soft transition-colors hover:border-brand focus-within:border-brand" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); pickImage(e.dataTransfer.files[0]); }}>
            {url ? <img src={url} alt="תצוגה מקדימה של העטיפה" className="size-full object-cover" data-testid="cover-preview" /> : image ? <Loader2 className="animate-spin text-brand" /> : <span className="flex flex-col items-center gap-2 p-6 text-center"><ImagePlus size={30} className="text-brand" /><b className="text-ink">בחירת תמונה, או גרירה לכאן</b><span className="text-sm text-mute">JPG, PNG או WebP</span></span>}
            <input type="file" accept="image/*" className="sr-only" data-testid="cover-image" onChange={(e) => { pickImage(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
          {image && <div className="mt-3 flex flex-wrap items-center justify-center gap-2"><div className="segmented" role="group" aria-label="התאמה לריבוע"><button type="button" aria-pressed={fit === "crop"} onClick={() => setFit("crop")}>חיתוך לריבוע</button><button type="button" aria-pressed={fit === "whole"} onClick={() => setFit("whole")}>תמונה מלאה</button></div><button type="button" className="btn-icon" onClick={() => setImage(null)} aria-label="הסרת התמונה" title="הסרת התמונה"><X size={16} /></button></div>}
          <div className="mt-4 flex items-center gap-3 rounded-xl border border-line p-3"><div className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-lg bg-soft">{url ? <img src={url} alt="" className="size-full" /> : <Disc3 size={20} className="text-mute" />}</div><div className="min-w-0"><b className="block truncate text-ink" dir="auto">{title || audio?.name || "שם ההקלטה"}</b><span className="block truncate text-sm text-mute" dir="auto">{artist || "שם המבצע"}</span></div></div>
        </section>
      </div>
    </>
  );
}
