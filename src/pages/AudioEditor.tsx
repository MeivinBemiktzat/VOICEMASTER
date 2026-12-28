import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Circle, TriangleAlert, Copy, Download, FolderOpen, Loader2, Magnet, Maximize2, MousePointer2, Pause, PanelLeft, Pencil, Play, Plus, Redo2, Repeat, Scissors, SkipBack, SplitSquareHorizontal, Square, Trash2, Undo2, X, ZoomIn, ZoomOut } from "lucide-react";
import * as studio from "../lib/studio/store";
import { useStudio } from "../lib/studio/store";
import { projectEnd, type Project } from "../lib/studio/types";
import { keepRange } from "../lib/studio/edits";
import * as player from "../lib/studio/player";
import { startRecording, type Recording } from "../lib/studio/recorder";
import { useToast } from "../lib/ToastContext";
import { errorMessage } from "../lib/useAiAction";
import Timeline, { clampZoom } from "../components/studio/Timeline";
import Inspector from "../components/studio/Inspector";
import AddPanel from "../components/studio/AddPanel";
import ExportDialog from "../components/studio/ExportDialog";
import { Menu, formatTime } from "../components/ui";

const Divider = () => <span className="mx-0.5 h-6 w-px shrink-0 bg-line" />;

export default function AudioEditor() {
  const { ready, project, tool, snap, zoom, canUndo, canRedo, save, busy, selection, range } = useStudio(), status = player.usePlayback(), showToast = useToast();
  const [panel, setPanel] = useState<"add" | "edit" | null>(() => (window.innerWidth >= 1024 ? (studio.getStudio().project.clips.length ? "edit" : "add") : null));
  const [exporting, setExporting] = useState(false), [recording, setRecording] = useState(false), [loading, setLoading] = useState<string | null>(null);
  const [projects, setProjects] = useState<Project[] | null>(null);
  const clock = useRef<HTMLSpanElement>(null), meter = useRef<HTMLDivElement>(null), mic = useRef<{ recorder: Recording; at: number; lead: number; trackId?: string } | null>(null), workspace = useRef<HTMLDivElement>(null);

  const attempt = useCallback(async (action: () => unknown) => { try { return await action(); } catch (error) { showToast(errorMessage(error)); } }, [showToast]);

  useEffect(() => {
    const data = new Float32Array(1024);
    return player.onPlayhead((time) => {
      if (clock.current) clock.current.textContent = formatTime(time, true);
      const node = player.meters()?.meter;
      let peak = 0;
      if (node) { node.getFloatTimeDomainData(data); for (const v of data) peak = Math.max(peak, Math.abs(v)); }
      if (meter.current) meter.current.style.transform = `scaleX(${peak > 0 ? Math.min(1, Math.max(0, (20 * Math.log10(peak) + 48) / 48)) : 0})`;
    });
  }, []);
  // יציאה מהעמוד באמצע הקלטה משחררת את המיקרופון; ההשמעה עצמה יכולה להימשך.
  useEffect(() => () => { if (mic.current) { mic.current.recorder.cancel(); mic.current = null; player.stop(); } }, []);

  const addFiles = useCallback(async (files: File[], at?: { start: number; trackId?: string }) => {
    let start = at?.start;
    for (const file of files) {
      setLoading(file.name);
      await attempt(async () => {
        const clip = await studio.addAudio({ blob: file, name: file.name.replace(/\.[^.]+$/, ""), kind: "upload" }, { start, trackId: at?.trackId });
        if (start !== undefined) start = clip.start + clip.length;
      });
    }
    setLoading(null);
  }, [attempt]);

  const finishRecording = useCallback(async () => {
    const active = mic.current;
    if (!active) return;
    mic.current = null; setRecording(false); player.stop();
    await attempt(async () => {
      const { blob, duration } = await active.recorder.stop();
      if (duration - active.lead < 0.15) throw new Error("ההקלטה קצרה מדי.");
      await studio.addAudio({ blob, name: `הקלטה ${new Date().toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" })}`, kind: "recording" }, { start: active.at, offset: active.lead, trackId: active.trackId, label: "הקלטה" });
      player.seek(active.at);
    });
  }, [attempt]);
  const record = useCallback(async () => {
    if (mic.current) return finishRecording();
    await attempt(async () => {
      player.stop();
      const { project: p, selectedTrack } = studio.getStudio(), at = player.playhead(), target = p.tracks.find((t) => t.id === selectedTrack && t.role === "voice");
      const recorder = await startRecording(), began = performance.now();
      try { await player.play(at, { openEnded: true }); } catch (error) { recorder.cancel(); throw error; }
      // מה שנקלט לפני שההשמעה התחילה מדולג, כדי שההקלטה תשב בדיוק במקומה.
      mic.current = { recorder, at, lead: (performance.now() - began) / 1000 + 0.06, trackId: target?.id };
      setRecording(true);
    });
  }, [attempt, finishRecording]);

  const togglePlay = useCallback(() => { if (mic.current) void finishRecording(); else void attempt(() => player.toggle()); }, [attempt, finishRecording]);
  const fit = () => { const end = projectEnd(project), width = (workspace.current?.querySelector(".overflow-auto")?.clientWidth ?? 900) - 180; if (end) studio.setStudio({ zoom: clampZoom(width / (end * 1.04)) }); };
  const toggleLoop = useCallback(() => {
    const s = studio.getStudio(), end = projectEnd(s.project), area = s.range ?? (s.selection.length ? { start: Math.min(...studio.selectedClips().map((c) => c.start)), end: Math.max(...studio.selectedClips().map((c) => c.start + c.length / c.speed)) } : { start: 0, end });
    if (s.project.loop || area.end - area.start > 0.05) studio.commit("לולאה", (p) => ({ ...p, loop: p.loop ? null : { start: area.start, end: area.end } }));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement, typing = target.closest("textarea, select, [contenteditable=true]") || (target instanceof HTMLInputElement && target.type !== "range");
      if (typing || document.querySelector("dialog[open]")) return;
      const s = studio.getStudio(), mod = e.ctrlKey || e.metaKey, done = () => e.preventDefault();
      if (mod) {
        if (e.code === "KeyZ") { done(); if (e.shiftKey) studio.redo(); else studio.undo(); }
        else if (e.code === "KeyY") { done(); studio.redo(); }
        else if (e.code === "KeyC" && s.selection.length) { done(); studio.copy(); }
        else if (e.code === "KeyX" && s.selection.length) { done(); studio.copy(); studio.removeSelected(); }
        else if (e.code === "KeyV" && s.clipboard.length) { done(); void attempt(() => studio.paste(player.playhead())); }
        else if (e.code === "KeyD" && s.selection.length) { done(); void attempt(() => studio.duplicate()); }
        else if (e.code === "KeyA") { done(); studio.select(s.project.clips.map((c) => c.id)); }
        return;
      }
      if (e.altKey) return;
      switch (e.code) {
        case "Space": if (target instanceof HTMLButtonElement && target.matches(":focus-visible")) return; done(); togglePlay(); break;
        case "KeyV": studio.setStudio({ tool: "select" }); break;
        case "KeyC": studio.setStudio({ tool: "razor" }); break;
        case "KeyS": studio.split(player.playhead()); break;
        case "KeyL": toggleLoop(); break;
        case "KeyR": void record(); break;
        case "KeyM": if (s.selection.length) studio.updateClips(s.selection, (c) => ({ muted: !c.muted }), "השתקת קליפ"); break;
        case "Delete": case "Backspace": done(); studio.removeSelected(e.shiftKey); break;
        case "Home": done(); player.seek(0); break;
        case "End": done(); player.seek(projectEnd(s.project)); break;
        case "ArrowLeft": case "ArrowRight": if (target instanceof HTMLInputElement) return; done(); player.seek(player.playhead() + (e.code === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 5 : 0.5)); break;
        case "Equal": case "NumpadAdd": studio.setStudio({ zoom: clampZoom(s.zoom * 1.4) }); break;
        case "Minus": case "NumpadSubtract": studio.setStudio({ zoom: clampZoom(s.zoom / 1.4) }); break;
        case "Escape": studio.setStudio({ selection: [], range: null, tool: "select" }); break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [attempt, togglePlay, toggleLoop, record]);

  const loadProjects = () => void attempt(async () => setProjects(await studio.listProjects()));
  const rename = () => { const name = window.prompt("שם הפרויקט", project.name); if (name) studio.renameProject(name); };
  if (!ready) return <div className="flex flex-1 items-center justify-center"><Loader2 className="animate-spin text-brand" /></div>;
  const playing = status !== "stopped", hasClips = project.clips.length > 0;

  return (
    <div ref={workspace} className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-1 border-b border-line bg-surface px-2 py-1.5">
        <Menu className="w-72" button={(p) => <button {...p} onClick={() => { loadProjects(); p.onClick(); }} className="flex min-w-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-bold text-ink hover:bg-soft"><span className="max-w-44 truncate">{project.name}</span><ChevronDown size={15} className="shrink-0 text-mute" /></button>}>
          <button className="menu-item" onClick={() => void attempt(() => studio.createProject())}><Plus size={16} />פרויקט חדש</button>
          <button className="menu-item" onClick={rename}><Pencil size={16} />שינוי שם</button>
          <button className="menu-item" onClick={() => void attempt(studio.duplicateProject)}><Copy size={16} />שכפול</button>
          <button className="menu-item !text-danger" onClick={() => { if (window.confirm(`למחוק את הפרויקט "${project.name}"? אי אפשר לבטל את המחיקה.`)) { player.stop(); void attempt(() => studio.removeProject(project.id)); } }}><Trash2 size={16} />מחיקה</button>
          {projects && projects.some((p) => p.id !== project.id) && <div className="scroll-thin mt-1 max-h-60 overflow-y-auto border-t border-line pt-1">{projects.filter((p) => p.id !== project.id).map((p) => <button key={p.id} className="menu-item" onClick={() => { player.stop(); void attempt(() => studio.openProject(p.id)); }}><FolderOpen size={16} className="shrink-0 text-mute" /><span className="min-w-0 flex-1 truncate">{p.name}</span><span className="text-xs tabular-nums text-mute">{formatTime(projectEnd(p))}</span></button>)}</div>}
        </Menu>
        <span className={`flex items-center gap-1 text-xs ${save === "error" ? "text-danger" : "text-mute"}`} role="status">{save === "saving" ? <Loader2 size={13} className="animate-spin" /> : save === "saved" ? <Check size={13} /> : <TriangleAlert size={13} />}<span className="hidden sm:inline">{save === "saving" ? "שומר" : save === "saved" ? "נשמר" : "השמירה נכשלה"}</span></span>
        <span className="flex-1 truncate px-2 text-center text-xs text-mute">{busy ?? (loading && `טוען ${loading}`)}</span>
        <button className="btn-icon" disabled={!canUndo} onClick={() => studio.undo()} title={canUndo ? `ביטול: ${canUndo} (Ctrl+Z)` : "ביטול"} aria-label="ביטול פעולה"><Undo2 size={18} /></button>
        <button className="btn-icon" disabled={!canRedo} onClick={() => studio.redo()} title={canRedo ? `ביצוע חוזר: ${canRedo}` : "ביצוע חוזר"} aria-label="ביצוע חוזר"><Redo2 size={18} /></button>
        <button className="btn btn-primary !min-h-9 !px-3" disabled={!hasClips} onClick={() => { player.stop(); setExporting(true); }}><Download size={16} />ייצוא</button>
        <button className="btn-icon" aria-pressed={panel !== null} onClick={() => setPanel(panel ? null : hasClips ? "edit" : "add")} title="פאנל הוספה ועריכה" aria-label="פאנל הוספה ועריכה"><PanelLeft size={18} /></button>
      </div>

      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <Timeline onPick={() => setPanel((p) => (p === null || window.innerWidth < 1024 ? p : "edit"))} onFiles={(files, at) => void addFiles(files, at)} />
          <div dir="ltr" className="scroll-thin flex shrink-0 items-center gap-1 overflow-x-auto border-t border-line bg-surface px-2 py-2">
            <button className="btn-icon" onClick={() => player.seek(0)} title="להתחלה (Home)" aria-label="להתחלה"><SkipBack size={18} /></button>
            <button className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-brand text-onbrand hover:bg-brand/90 disabled:opacity-40" disabled={!hasClips && !recording} onClick={togglePlay} title="נגינה ועצירה (רווח)" aria-label={playing ? "עצירה" : "נגינה"}>{status === "loading" ? <Loader2 size={20} className="animate-spin" /> : playing ? <Pause size={20} /> : <Play size={20} className="ml-0.5" />}</button>
            <button className={`btn-icon ${recording ? "!bg-danger !text-bg" : "!text-danger"}`} onClick={() => void record()} title="הקלטה מהמיקרופון (R)" aria-label={recording ? "סיום הקלטה" : "הקלטה"}>{recording ? <Square size={16} /> : <Circle size={17} fill="currentColor" />}</button>
            <button className="btn-icon" aria-pressed={!!project.loop} onClick={toggleLoop} title="לולאה על הטווח או הבחירה (L)" aria-label="לולאה"><Repeat size={17} /></button>
            <div className="mx-2 shrink-0"><span ref={clock} className="block w-[84px] text-lg font-bold leading-5 tabular-nums text-ink" data-testid="clock">00:00.00</span><div className="mt-1 h-1 overflow-hidden rounded-full bg-line" title="עוצמת המאסטר"><div ref={meter} className="h-full origin-left bg-ok" style={{ transform: "scaleX(0)" }} /></div></div>
            <Divider />
            <button className="btn-icon" aria-pressed={tool === "select"} onClick={() => studio.setStudio({ tool: "select" })} title="בחירה והזזה (V)" aria-label="כלי בחירה"><MousePointer2 size={17} /></button>
            <button className="btn-icon" aria-pressed={tool === "razor"} onClick={() => studio.setStudio({ tool: "razor" })} title="חיתוך בלחיצה (C)" aria-label="כלי חיתוך"><Scissors size={17} /></button>
            <button className="btn-icon" disabled={!hasClips} onClick={() => { if (!studio.split(player.playhead())) showToast("הסמן אינו נמצא על קליפ"); }} title="פיצול בסמן (S)" aria-label="פיצול בסמן"><SplitSquareHorizontal size={17} /></button>
            <button className="btn-icon" disabled={!selection.length && !range} onClick={(e) => studio.removeSelected(e.shiftKey)} title="מחיקה (Delete). עם Shift: גם צמצום הרווח" aria-label="מחיקה"><Trash2 size={17} /></button>
            {range && <><button dir="rtl" className="btn btn-quiet !min-h-9 shrink-0 !px-2.5 text-xs" onClick={() => studio.removeSelected(true)}>מחיקה וצמצום</button><button dir="rtl" className="btn btn-quiet !min-h-9 shrink-0 !px-2.5 text-xs" onClick={() => { studio.commit("חיתוך לטווח", (p) => keepRange(p, range.start, range.end)); studio.setStudio({ range: null }); player.seek(0); }}>השארת הטווח בלבד</button></>}
            <Divider />
            <button className="btn-icon" aria-pressed={snap} onClick={() => studio.setStudio({ snap: !snap })} title="הצמדה לקצוות ולרשת" aria-label="הצמדה"><Magnet size={17} /></button>
            <button className="btn-icon" onClick={() => studio.setStudio({ zoom: clampZoom(zoom / 1.4) })} title="התרחקות (-)" aria-label="התרחקות"><ZoomOut size={17} /></button>
            <button className="btn-icon" onClick={() => studio.setStudio({ zoom: clampZoom(zoom * 1.4) })} title="התקרבות (+)" aria-label="התקרבות"><ZoomIn size={17} /></button>
            <button className="btn-icon" disabled={!hasClips} onClick={fit} title="הצגת כל הפרויקט" aria-label="הצגת כל הפרויקט"><Maximize2 size={16} /></button>
          </div>
        </div>
        {panel && (
          <aside className="fixed inset-x-0 bottom-[60px] z-30 flex max-h-[60dvh] flex-col rounded-t-2xl border-t border-line bg-surface shadow-2xl lg:static lg:max-h-none lg:w-72 lg:rounded-none lg:border-s lg:border-t-0 lg:shadow-none" aria-label="הוספה ועריכה">
            <div className="flex items-center gap-2 border-b border-line p-2"><div className="segmented flex-1"><button className="flex-1" aria-pressed={panel === "add"} onClick={() => setPanel("add")}>הוספה</button><button className="flex-1" aria-pressed={panel === "edit"} onClick={() => setPanel("edit")}>עריכה</button></div><button className="btn-icon lg:hidden" onClick={() => setPanel(null)} aria-label="סגירת הפאנל"><X size={18} /></button></div>
            <div className="scroll-thin flex-1 overflow-y-auto p-4">{panel === "add" ? <AddPanel onFiles={(files) => void addFiles(files)} /> : <Inspector />}</div>
          </aside>
        )}
      </div>
      {exporting && <ExportDialog onClose={() => setExporting(false)} />}
    </div>
  );
}
