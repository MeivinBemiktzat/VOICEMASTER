import { useEffect, useRef, useState } from "react";
import { Download, Library, Loader2, X } from "lucide-react";
import * as studio from "../../lib/studio/store";
import { useStudio } from "../../lib/studio/store";
import { projectEnd } from "../../lib/studio/types";
import { createZip } from "../../lib/zip";
import { downloadBlob, encodeBuffer, EXPORT_FORMATS, type ExportFormat } from "../../lib/studio/exporter";
import { useAppStore } from "../../lib/AppStore";
import { useToast } from "../../lib/ToastContext";
import { errorMessage } from "../../lib/useAiAction";
import { formatTime } from "../ui";

export default function ExportDialog({ onClose }: { onClose: () => void }) {
  const { project, range } = useStudio(), { addTrack } = useAppStore(), showToast = useToast(), dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(project.name), [format, setFormat] = useState<ExportFormat>("wav"), [onlyRange, setOnlyRange] = useState(!!range), [stems, setStems] = useState(false), [step, setStep] = useState<string | null>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const chosen = onlyRange && range ? range : null, length = chosen ? chosen.end - chosen.start : projectEnd(project);
  const run = async (target: "download" | "library") => {
    const kind = EXPORT_FORMATS.find((f) => f.value === format)!, title = name.trim() || project.name;
    try {
      if (stems && target === "download") {
        const files: Array<{ name: string; data: Blob }> = [];
        for (const [i, stem] of (await studio.renderStems((track) => setStep(`מעבד את ${track}`))).entries()) { setStep(`מקודד את ${stem.name}`); files.push({ name: `${String(i + 1).padStart(2, "0")} ${stem.name.replace(/[\\/:*?"<>|]+/g, " ")}.${kind.extension}`, data: await encodeBuffer(stem.buffer, format) }); }
        downloadBlob(await createZip(files), `${title} - ערוצים.zip`);
        showToast(`${files.length} ערוצים ירדו למחשב`, "success");
        return onClose();
      }
      setStep("מעבד את המיקס");
      const buffer = await studio.renderMix(chosen);
      setStep("מקודד");
      const blob = await encodeBuffer(buffer, format, (v) => setStep(`מקודד ${Math.round(v * 100)}%`));
      if (target === "library") await addTrack({ blob, title, voice: "מיקס", style: "", kind: "mix", duration: buffer.duration }); else downloadBlob(blob, `${title}.${kind.extension}`);
      showToast(target === "library" ? "המיקס נשמר בספרייה" : "הקובץ מוכן וירד למחשב", "success");
      onClose();
    } catch (error) { showToast(errorMessage(error)); setStep(null); }
  };
  return (
    <dialog ref={dialog} onCancel={(e) => { e.preventDefault(); if (!step) onClose(); }} className="w-[min(26rem,calc(100vw-2rem))] rounded-xl border border-line bg-surface p-0 text-ink backdrop:bg-black/60">
      <div className="space-y-4 p-5">
        <div className="flex items-center justify-between"><h2 className="text-lg font-bold">ייצוא</h2><button className="btn-icon" disabled={!!step} onClick={onClose} aria-label="סגירה"><X size={18} /></button></div>
        <div><label className="label" htmlFor="export-name">שם הקובץ</label><input id="export-name" value={name} onChange={(e) => setName(e.target.value)} className="field" /></div>
        <fieldset className="space-y-1.5"><legend className="label">פורמט</legend>{EXPORT_FORMATS.map((f) => (
          <label key={f.value} className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 ${format === f.value ? "border-brand bg-brand/10" : "border-line hover:bg-soft"}`}><input type="radio" name="format" checked={format === f.value} onChange={() => setFormat(f.value)} className="accent-brand" /><span><b className="block text-sm">{f.label}</b><span className="text-xs text-mute">{f.hint}</span></span></label>))}</fieldset>
        {range && <label className="flex cursor-pointer items-center gap-2 text-sm"><input type="checkbox" checked={onlyRange} onChange={(e) => setOnlyRange(e.target.checked)} className="size-4 accent-brand" />רק הטווח המסומן</label>}
        <label className="flex cursor-pointer items-center gap-2 text-sm"><input type="checkbox" checked={stems} onChange={(e) => setStems(e.target.checked)} className="size-4 accent-brand" />כל ערוץ בקובץ נפרד (ZIP)</label>
        <p className="text-xs tabular-nums text-mute">אורך: {formatTime(length)}</p>
        {step ? <p role="status" className="flex min-h-10 items-center gap-2 text-sm"><Loader2 size={17} className="animate-spin text-brand" />{step}</p>
          : <div className="grid grid-cols-2 gap-2"><button className="btn btn-primary" onClick={() => void run("download")}><Download size={16} />הורדה</button><button className="btn btn-outline" disabled={stems} onClick={() => void run("library")}><Library size={16} />שמירה בספרייה</button></div>}
      </div>
    </dialog>
  );
}
