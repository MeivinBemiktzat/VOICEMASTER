import { useState } from "react";
import { FileMusic, Music as MusicIcon, Upload } from "lucide-react";
import { planToMidi, type MusicPlan } from "../lib/music";
import { useAppStore } from "../lib/AppStore";
import { useToast } from "../lib/ToastContext";
import { errorMessage } from "../lib/useAiAction";
import { decodeBlob } from "../lib/studio/engine";
import { downloadBlob } from "../lib/studio/exporter";
import MusicMaker from "../components/MusicMaker";
import TrackCard from "../components/TrackCard";
import { Empty, PageHeader } from "../components/ui";

export default function Music() {
  const store = useAppStore(), showToast = useToast();
  const [last, setLast] = useState<{ plan: MusicPlan; name: string } | null>(null);
  const tracks = store.tracks.filter((t) => t.kind === "music");
  const upload = async (files: FileList | null) => {
    for (const file of Array.from(files ?? [])) {
      if (store.tracks.some((t) => t.kind === "music" && t.title === file.name.replace(/\.[^.]+$/, "") && t.blob.size === file.size)) { showToast(`${file.name} כבר נמצא בספרייה`); continue; }
      try {
        const { duration } = await decodeBlob(file);
        await store.addTrack({ blob: file, duration, title: file.name.replace(/\.[^.]+$/, ""), voice: "קובץ מהמחשב", style: "", kind: "music", quiet: true });
      } catch (error) { showToast(`${file.name}: ${errorMessage(error)}`); }
    }
  };
  return (
    <>
      <PageHeader title="מוזיקת רקע" text="צרו מוזיקה אינסטרומנטלית לקריינות, או העלו מוזיקה משלכם. הכול זמין אחר כך באולפן." actions={
        <label className="btn btn-outline cursor-pointer"><Upload size={16} />העלאת קובץ<input type="file" accept="audio/*" multiple className="sr-only" onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} /></label>} />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <section className="card" aria-label="יצירת מוזיקה">
          <MusicMaker seconds={60} onReady={async (result, seconds) => {
            const { duration } = await decodeBlob(result.blob).catch(() => ({ duration: seconds }));
            await store.addTrack({ blob: result.blob, duration, title: result.name, voice: "מוזיקה", style: "", kind: "music" });
            setLast(result.plan && { plan: result.plan, name: result.name }); showToast("המוזיקה מוכנה ונשמרה בספרייה", "success");
          }} />
          {last && <button className="btn btn-outline mt-3 w-full" onClick={() => downloadBlob(planToMidi(last.plan), `${last.name}.mid`)}><FileMusic size={16} />הורדת MIDI של הקטע האחרון</button>}
        </section>
        <section className="space-y-3" aria-label="המוזיקה שלי">{tracks.length ? tracks.map((t) => <TrackCard key={t.id} track={t} />) : <Empty icon={MusicIcon} title="עדיין אין מוזיקה" text="בחרו מצב רוח ולחצו על יצירת מוזיקה." />}</section>
      </div>
    </>
  );
}
