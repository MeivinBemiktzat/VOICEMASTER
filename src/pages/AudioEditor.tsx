import { useCallback, useEffect, useRef, useState } from "react";
import { AudioWaveform, Bot, Check, ChevronDown, ChevronUp, Drum, Download, Loader2, PanelLeft, PanelRight, Piano, Redo2, SlidersHorizontal, SlidersVertical, TriangleAlert, Undo2, X } from "lucide-react";
import * as studio from "../lib/studio/store";
import { useStudio, type Dock } from "../lib/studio/store";
import { barSeconds, projectEnd, type Project, type TrackRole } from "../lib/studio/types";
import { insertTime, keepRange } from "../lib/studio/edits";
import * as player from "../lib/studio/player";
import { stopPattern } from "../lib/studio/patternPlayer";
import { stopPreview } from "../lib/studio/browser";
import { exportProjectFile, importProjectFile } from "../lib/studio/projectFile";
import { downloadBlob } from "../lib/studio/exporter";
import { startRecording, type Recording } from "../lib/studio/recorder";
import { startGuide, STUDIO_TOUR } from "../lib/guide";
import { useToast } from "../lib/ToastContext";
import { errorMessage } from "../lib/useAiAction";
import Timeline, { clampZoom, ROLE } from "../components/studio/Timeline";
import Inspector from "../components/studio/Inspector";
import Browser from "../components/studio/Browser";
import Mixer from "../components/studio/Mixer";
import Rack from "../components/studio/Rack";
import PianoRoll from "../components/studio/PianoRoll";
import SoundPanel from "../components/studio/SoundPanel";
import Overview from "../components/studio/Overview";
import Transport from "../components/studio/Transport";
import MenuBar, { type MenuEntry } from "../components/studio/MenuBar";
import Shortcuts from "../components/studio/Shortcuts";
import ExportDialog from "../components/studio/ExportDialog";
import { formatTime } from "../components/ui";

const DOCKS: Array<{ id: Dock; label: string; icon: typeof Drum; key: string }> = [
  { id: "mixer", label: "מיקסר", icon: SlidersVertical, key: "F9" }, { id: "rack", label: "מקצבים", icon: Drum, key: "F6" }, { id: "piano", label: "תווים", icon: Piano, key: "F7" }, { id: "sound", label: "עיצוב צליל", icon: AudioWaveform, key: "F8" },
];
const wide = () => window.innerWidth >= 1024;
const DOCK_HEIGHT = "voicemaster_dock_height";

export default function AudioEditor() {
  const { ready, project, snap, canUndo, canRedo, save, busy, selection, range, view, clipboard, selectedTrack } = useStudio(), showToast = useToast();
  // במסך צר הדפדפן והעריכה נפתחים כמגירה אחת, ובמסך רחב הם שני פאנלים קבועים.
  const [sheet, setSheet] = useState<"add" | "edit" | null>(null), [help, setHelp] = useState(false), [height, setHeight] = useState(() => { try { return Number(localStorage.getItem(DOCK_HEIGHT)) || 320; } catch { return 320; } });
  const [exporting, setExporting] = useState(false), [recording, setRecording] = useState(false), [loading, setLoading] = useState<string | null>(null);
  const [projects, setProjects] = useState<Project[] | null>(null);
  const importer = useRef<HTMLInputElement>(null), mic = useRef<{ recorder: Recording; at: number; lead: number; trackId?: string } | null>(null), workspace = useRef<HTMLDivElement>(null);

  const attempt = useCallback(async (action: () => unknown) => { try { return await action(); } catch (error) { showToast(errorMessage(error)); } }, [showToast]);

  useEffect(() => {
    const onSheet = (e: Event) => { if (!wide()) setSheet((e as CustomEvent).detail); };
    window.addEventListener("voicemaster:studio-sheet", onSheet);
    return () => window.removeEventListener("voicemaster:studio-sheet", onSheet);
  }, []);
  // יציאה מהעמוד באמצע הקלטה משחררת את המיקרופון; ההשמעה עצמה יכולה להימשך.
  useEffect(() => () => { if (mic.current) { mic.current.recorder.cancel(); mic.current = null; player.stop(); } stopPattern(); stopPreview(); }, []);

  const addFiles = useCallback(async (files: File[], at?: { start?: number; trackId?: string; ownTracks?: boolean }) => {
    let start = at?.start;
    for (const file of files) {
      setLoading(file.name);
      await attempt(async () => {
        const name = file.name.replace(/\.[^.]+$/, "");
        // קבצים שנבחרו מתפריט הערוצים מקבלים ערוץ משלהם, וכולם מתחילים מאותה נקודה.
        const clip = await studio.addAudio({ blob: file, name, kind: "upload" }, at?.ownTracks ? { start, newTrack: name } : { start, trackId: at?.trackId });
        if (start !== undefined && !at?.ownTracks) start = clip.start + clip.length;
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
  const counting = useRef(false);
  const record = useCallback(async () => {
    if (mic.current) return finishRecording();
    if (counting.current) return;
    await attempt(async () => {
      player.stop(); stopPattern(); stopPreview();
      const { project: p, selectedTrack } = studio.getStudio(), at = player.playhead(), target = p.tracks.find((t) => t.id === selectedTrack && t.role === "voice");
      const recorder = await startRecording(), began = performance.now();
      if (studio.getStudio().view.countIn) { counting.current = true; try { await player.countIn(); } finally { counting.current = false; } }
      try { await player.play(at, { openEnded: true }); } catch (error) { recorder.cancel(); throw error; }
      // מה שנקלט לפני שההשמעה התחילה (כולל הספירה) מדולג, כדי שההקלטה תשב בדיוק במקומה.
      mic.current = { recorder, at, lead: (performance.now() - began) / 1000 + 0.06, trackId: target?.id };
      setRecording(true);
    });
  }, [attempt, finishRecording]);

  const togglePlay = useCallback(() => { stopPattern(); stopPreview(); if (mic.current) void finishRecording(); else void attempt(() => player.toggle()); }, [attempt, finishRecording]);
  const fit = useCallback(() => { const end = projectEnd(studio.getStudio().project), width = (workspace.current?.querySelector('[data-guide="studio.timeline"]')?.clientWidth ?? 900) - 180; if (end) studio.setStudio({ zoom: clampZoom(width / (end * 1.04)) }); }, []);
  const toggleDock = useCallback((dock: Dock | null) => studio.setView({ dock: studio.getStudio().view.dock === dock ? null : dock }), []);
  const toggleLoop = useCallback(() => {
    const s = studio.getStudio(), end = projectEnd(s.project), area = s.range ?? (s.selection.length ? { start: Math.min(...studio.selectedClips().map((c) => c.start)), end: Math.max(...studio.selectedClips().map((c) => c.start + c.length / c.speed)) } : { start: 0, end });
    if (s.project.loop || area.end - area.start > 0.05) studio.commit("לולאה", (p) => ({ ...p, loop: p.loop ? null : { start: area.start, end: area.end } }));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement, typing = target.closest("textarea, select, [contenteditable=true]") || (target instanceof HTMLInputElement && target.type !== "range");
      if (typing || e.defaultPrevented || document.querySelector("dialog[open]")) return;
      const s = studio.getStudio(), mod = e.ctrlKey || e.metaKey, done = () => e.preventDefault();
      // לחיצה ממושכת לא חוזרת על פעולות עריכה, אחרת שכפול אחד הופך לעשרות עותקים.
      if (e.repeat && !/^(Arrow|Equal|Minus|Numpad)/.test(e.code) && !(mod && /^Key[ZY]$/.test(e.code))) { if (mod || e.code === "Space") done(); return; }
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
        case "KeyP": studio.setStudio({ tool: "draw" }); break;
        case "KeyE": studio.setStudio({ tool: "erase" }); break;
        case "KeyT": studio.setStudio({ tool: "mute" }); break;
        case "KeyY": studio.setStudio({ tool: "slip" }); break;
        case "KeyK": studio.setView({ metronome: !s.view.metronome }); break;
        case "KeyN": studio.addMarker(player.playhead()); break;
        case "KeyF": fit(); break;
        case "F5": done(); toggleDock(null); break;
        case "F6": done(); toggleDock("rack"); break;
        case "F7": done(); toggleDock("piano"); break;
        case "F8": done(); toggleDock("sound"); break;
        case "F9": done(); toggleDock("mixer"); break;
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
  }, [attempt, togglePlay, toggleLoop, record, fit, toggleDock]);

  const loadProjects = () => void attempt(async () => setProjects(await studio.listProjects()));
  const rename = () => { const name = window.prompt("שם הפרויקט", project.name); if (name) studio.renameProject(name); };
  if (!ready) return <div className="flex flex-1 items-center justify-center"><Loader2 className="animate-spin text-brand" /></div>;
  const hasClips = project.clips.length > 0, chosen = selection.length > 0, track = project.tracks.find((t) => t.id === selectedTrack);
  const backup = () => void attempt(async () => { downloadBlob(await studio.busy("אורז את הפרויקט", exportProjectFile), `${project.name}.vmproject`); });
  const restore = (file: File) => void attempt(async () => { player.stop(); await studio.busy("פותח את הגיבוי", () => importProjectFile(file)); showToast("הפרויקט יובא כעותק חדש", "success"); });
  const select = (ids: string[]) => studio.select(ids);
  const cut = () => { if (!range) return; studio.commit("חיתוך לטווח", (p) => keepRange(p, range.start, range.end)); studio.setStudio({ range: null }); player.seek(0); };
  const fileMenu: MenuEntry[] = [
    { label: "פרויקט חדש", run: () => { player.stop(); return attempt(() => studio.createProject()); } }, { label: "שינוי שם", run: rename }, { label: "שכפול הפרויקט", run: () => attempt(studio.duplicateProject) }, "line",
    { label: "ייצוא", keys: "WAV, MP3", disabled: !hasClips, run: () => { player.stop(); setExporting(true); } }, { label: "גיבוי הפרויקט לקובץ", disabled: !hasClips && !project.patterns.length, run: backup }, { label: "פתיחת גיבוי", run: () => importer.current?.click() }, "line",
    ...(projects?.some((p) => p.id !== project.id) ? [{ title: "פרויקטים אחרונים" }, ...projects.filter((p) => p.id !== project.id).slice(0, 8).map((p) => ({ label: p.name, keys: formatTime(projectEnd(p)), run: () => { player.stop(); return attempt(() => studio.openProject(p.id)); } })), "line" as const] : []),
    { label: "מחיקת הפרויקט", danger: true, run: () => { if (window.confirm(`למחוק את הפרויקט "${project.name}"? אי אפשר לבטל את המחיקה.`)) { player.stop(); void attempt(() => studio.removeProject(project.id)); } } },
  ];
  const editMenu: MenuEntry[] = [
    { label: canUndo ? `ביטול: ${canUndo}` : "ביטול", keys: "Ctrl+Z", disabled: !canUndo, run: studio.undo }, { label: "ביצוע חוזר", keys: "Ctrl+Y", disabled: !canRedo, run: studio.redo }, "line",
    { label: "גזירה", keys: "Ctrl+X", disabled: !chosen, run: () => { studio.copy(); studio.removeSelected(); } }, { label: "העתקה", keys: "Ctrl+C", disabled: !chosen, run: studio.copy }, { label: "הדבקה בסמן", keys: "Ctrl+V", disabled: !clipboard.length, run: () => attempt(() => studio.paste(player.playhead())) }, { label: "שכפול", keys: "Ctrl+D", disabled: !chosen, run: () => attempt(() => studio.duplicate()) }, "line",
    { label: "פיצול בסמן", keys: "S", disabled: !hasClips, run: () => { if (!studio.split(player.playhead())) showToast("הסמן אינו נמצא על קליפ"); } }, { label: "השארת הטווח בלבד", disabled: !range, run: cut }, { label: "מחיקה וצמצום הרווח", keys: "Shift+Del", disabled: !chosen && !range, run: () => studio.removeSelected(true) },
    { label: "הוספת תיבה ריקה בסמן", disabled: !hasClips, run: () => studio.commit("הוספת זמן", (p) => insertTime(p, player.playhead(), barSeconds(p))) }, "line", { label: "בחירת הכול", keys: "Ctrl+A", run: () => select(project.clips.map((c) => c.id)) },
  ];
  const addMenu: MenuEntry[] = [
    { title: "ערוץ" }, ...(Object.keys(ROLE) as TrackRole[]).map((r) => ({ label: `ערוץ ${ROLE[r].label}`, run: () => studio.addTrack(r) })), "line", { label: "תבנית נגינה חדשה", run: () => { studio.addPattern(); studio.setView({ dock: "rack" }); } }, { label: "סמן במקום הנוכחי", keys: "N", run: () => studio.addMarker(player.playhead()) }, { label: "הקלטה מהמיקרופון", keys: "R", run: record }, { label: "קבצים, מקצבים ואפקטים", run: () => (wide() ? studio.setView({ browser: true }) : setSheet("add")) },
  ];
  const trackMenu: MenuEntry[] = track ? [
    { title: track.name }, { label: "השתקה", checked: track.mute, run: () => studio.updateTrack(track.id, { mute: !track.mute }, "השתקה") }, { label: "סולו", checked: track.solo, run: () => studio.updateTrack(track.id, { solo: !track.solo }, "סולו") }, { label: "הנמכה אוטומטית בזמן דיבור", checked: track.duck > 0, run: () => studio.updateTrack(track.id, { duck: track.duck ? 0 : 10 }, "הנמכה בזמן דיבור") }, "line",
    { label: "הזזה למעלה", run: () => studio.moveTrack(track.id, -1) }, { label: "הזזה למטה", run: () => studio.moveTrack(track.id, 1) }, { label: "בחירת כל הקליפים", run: () => select(project.clips.filter((c) => c.trackId === track.id).map((c) => c.id)) }, { label: "מחיקת הערוץ", danger: true, run: () => attempt(() => studio.removeTrack(track.id)) }, "line",
    { label: "ביטול כל ההשתקות", run: () => studio.commit("ביטול השתקות", (p) => ({ ...p, tracks: p.tracks.map((t) => ({ ...t, mute: false, solo: false })) })) },
  ] : [{ title: "בחרו ערוץ בציר או במיקסר" }, { label: "ביטול כל ההשתקות", run: () => studio.commit("ביטול השתקות", (p) => ({ ...p, tracks: p.tracks.map((t) => ({ ...t, mute: false, solo: false })) })) }];
  const viewMenu: MenuEntry[] = [
    { label: "דפדפן", checked: view.browser, run: () => studio.setView({ browser: !view.browser }) }, { label: "פאנל עריכה", checked: view.inspector, run: () => studio.setView({ inspector: !view.inspector }) }, { label: "מבט על", checked: view.overview, run: () => studio.setView({ overview: !view.overview }) }, { label: "אוטומציית עוצמה", checked: view.automation, run: () => studio.setView({ automation: !view.automation }) }, "line",
    ...DOCKS.map((d) => ({ label: d.label, keys: d.key, checked: view.dock === d.id, run: () => toggleDock(d.id) })), "line",
    { title: "סרגל" }, { label: "דקות ושניות", checked: view.ruler === "time", run: () => studio.setView({ ruler: "time" }) }, { label: "תיבות ופעימות", checked: view.ruler === "bars", run: () => studio.setView({ ruler: "bars" }) }, "line",
    { title: "גובה הערוצים" }, ...([["נמוך", 56], ["רגיל", 72], ["גבוה", 108]] as const).map(([label, lane]) => ({ label, checked: view.lane === lane, run: () => studio.setView({ lane }) })),
  ];
  const needClips = () => { const ids = selection.length ? selection : project.clips.filter((c) => ["narration", "podcast", "recording", "upload"].includes(c.kind)).map((c) => c.id); if (!ids.length) throw new Error("אין קריינות או הקלטה בפרויקט."); return ids; };
  const toolMenu: MenuEntry[] = [
    { title: chosen ? "על הקליפים שנבחרו" : "על כל הדיבור בפרויקט" }, { label: "איזון עוצמה", disabled: !hasClips || busy !== null, run: () => attempt(async () => { await studio.normalize(needClips()); showToast("העוצמה אוזנה", "success"); }) }, { label: "הסרת שקטים", disabled: !hasClips, run: () => attempt(() => { const saved = studio.removeSilence(needClips()); showToast(saved > 0.05 ? `קוצרו ${saved.toFixed(1)} שניות של שקט` : "לא נמצאו שקטים ארוכים", "success"); }) },
    { label: "מיזוג לקליפ אחד", disabled: !chosen || busy !== null, run: () => attempt(() => studio.merge()) }, { label: "מעבר הדרגתי בין קליפים", disabled: selection.length < 2, run: () => attempt(() => studio.crossfadeClips()) }, "line",
    { label: "לולאה", keys: "L", checked: !!project.loop, run: toggleLoop }, { label: "מטרונום", keys: "K", checked: view.metronome, run: () => studio.setView({ metronome: !view.metronome }) }, { label: "ספירה לפני הקלטה", checked: view.countIn, run: () => studio.setView({ countIn: !view.countIn }) }, { label: "הצמדה לרשת", checked: snap, run: () => studio.setStudio({ snap: !snap }) }, "line",
    { label: "הסוכן האישי", keys: "Ctrl+J", run: () => window.dispatchEvent(new Event("voicemaster:agent")) },
  ];
  const helpMenu: MenuEntry[] = [{ label: "סיור מודרך באולפן", run: () => startGuide(STUDIO_TOUR) }, { label: "קיצורי מקלדת", run: () => setHelp(true) }];
  const drag = (e: React.PointerEvent) => {
    const y = e.clientY, from = height; let last = from;
    const move = (ev: PointerEvent) => { last = Math.max(170, Math.min(window.innerHeight * 0.65, from + y - ev.clientY)); setHeight(last); };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); try { localStorage.setItem(DOCK_HEIGHT, String(Math.round(last))); } catch { /* אחסון חסום */ } };
    e.preventDefault(); window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
  };

  return (
    <div ref={workspace} className="flex min-h-0 flex-1 flex-col">
      <div className="scroll-thin flex shrink-0 items-center gap-1 overflow-x-auto border-b border-line bg-surface/95 px-2 py-1">
        <button onClick={rename} title="שינוי שם הפרויקט" className="max-w-44 shrink-0 truncate rounded-md px-2 py-1.5 text-sm font-bold text-ink hover:bg-soft">{project.name}</button>
        <span className={`flex shrink-0 items-center gap-1 pe-1 text-xs ${save === "error" ? "text-danger" : "text-mute"}`} role="status">{save === "saving" ? <Loader2 size={13} className="animate-spin" /> : save === "saved" ? <Check size={13} /> : <TriangleAlert size={13} />}<span className="hidden xl:inline">{save === "saving" ? "שומר" : save === "saved" ? "נשמר" : "השמירה נכשלה"}</span></span>
        <MenuBar menus={[{ id: "file", label: "קובץ", entries: fileMenu, onOpen: loadProjects }, { id: "edit", label: "עריכה", entries: editMenu }, { id: "add", label: "הוספה", entries: addMenu }, { id: "track", label: "ערוץ", entries: trackMenu }, { id: "view", label: "תצוגה", entries: viewMenu }, { id: "tools", label: "כלים", entries: toolMenu }, { id: "help", label: "עזרה", entries: helpMenu }]} />
        <span className="min-w-4 flex-1 truncate px-2 text-center text-xs text-mute">{busy ?? (loading && `טוען ${loading}`)}</span>
        <button className="btn-icon" disabled={!canUndo} onClick={() => studio.undo()} title={canUndo ? `ביטול: ${canUndo} (Ctrl+Z)` : "ביטול"} aria-label="ביטול פעולה"><Undo2 size={18} /></button>
        <button className="btn-icon" disabled={!canRedo} onClick={() => studio.redo()} title={canRedo ? `ביצוע חוזר: ${canRedo}` : "ביצוע חוזר"} aria-label="ביצוע חוזר"><Redo2 size={18} /></button>
        <button className="btn-icon hidden lg:inline-flex" aria-pressed={view.browser} onClick={() => studio.setView({ browser: !view.browser })} title="דפדפן" aria-label="דפדפן"><PanelRight size={18} /></button>
        <button className="btn-icon hidden lg:inline-flex" aria-pressed={view.inspector} onClick={() => studio.setView({ inspector: !view.inspector })} title="פאנל עריכה" aria-label="פאנל עריכה"><PanelLeft size={18} /></button>
        <button className="btn-icon lg:hidden" aria-pressed={sheet !== null} onClick={() => setSheet(sheet ? null : hasClips && chosen ? "edit" : "add")} title="הוספה ועריכה" aria-label="פאנל הוספה ועריכה"><SlidersHorizontal size={18} /></button>
        <button className="btn btn-primary !min-h-9 shrink-0 !px-3" disabled={!hasClips} onClick={() => { player.stop(); setExporting(true); }} data-guide="studio.export"><Download size={16} />ייצוא</button>
        <input ref={importer} type="file" accept=".vmproject,.zip" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) restore(file); }} />
      </div>
      <Transport recording={recording} onToggle={togglePlay} onRecord={() => void record()} onLoop={toggleLoop} onFit={fit} />

      <div className="flex min-h-0 flex-1">
        {view.browser && <aside className="pane hidden w-64 shrink-0 border-e border-line lg:block" aria-label="דפדפן"><Browser onFiles={(files) => void addFiles(files)} /></aside>}
        <div className="flex min-w-0 flex-1 flex-col">
          {view.overview && hasClips && <Overview />}
          {range && <div className="flex shrink-0 items-center gap-2 border-b border-line bg-brand/15 px-3 py-1 text-xs text-ink"><span className="flex-1 truncate">נבחר טווח של <b className="tabular-nums">{(range.end - range.start).toFixed(2)}</b> שניות</span><button className="btn btn-quiet !min-h-7 !px-2.5 text-xs" onClick={toggleLoop}>לולאה</button><button className="btn btn-quiet !min-h-7 !px-2.5 text-xs" onClick={cut}>השארת הטווח בלבד</button><button className="btn btn-quiet !min-h-7 !px-2.5 text-xs" onClick={() => studio.removeSelected(true)}>מחיקה וצמצום</button><button className="btn-icon !size-7" onClick={() => studio.setStudio({ range: null })} aria-label="ביטול הטווח"><X size={14} /></button></div>}
          <Timeline onPick={() => { if (!wide() && sheet) setSheet("edit"); }} onFiles={(files, at) => void addFiles(files, at)} />
        </div>
        {view.inspector && <aside className="pane scroll-thin hidden w-64 shrink-0 overflow-y-auto border-s border-line p-4 lg:block" aria-label="עריכה" data-guide="studio.inspector"><Inspector /></aside>}
      </div>

      <section className="shrink-0 border-t border-line bg-surface/95" aria-label="חלונות העבודה">
        {view.dock && <div onPointerDown={drag} className="h-1.5 cursor-row-resize touch-none hover:bg-brand/40" title="גרירה משנה את הגובה" />}
        <div className="scroll-thin flex items-center gap-1 overflow-x-auto px-2 py-1" data-guide="studio.docks">
          {DOCKS.map(({ id, label, icon: Icon, key }) => <button key={id} data-guide={`studio.dock.${id}`} aria-pressed={view.dock === id} title={`${label} (${key})`} onClick={() => toggleDock(id)} className={`flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] font-bold ${view.dock === id ? "bg-brand/15 text-brand" : "text-mute hover:bg-soft hover:text-ink"}`}><Icon size={16} />{label}</button>)}
          <button aria-pressed={view.automation} onClick={() => studio.setView({ automation: !view.automation })} data-guide="studio.automation" title="עקומות עוצמה על הערוצים" className={`flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] font-bold ${view.automation ? "bg-brand/15 text-brand" : "text-mute hover:bg-soft hover:text-ink"}`}><SlidersHorizontal size={16} />אוטומציה</button>
          <span className="flex-1" />
          <button className="hidden shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] font-bold text-mute hover:bg-soft hover:text-ink lg:flex" onClick={() => window.dispatchEvent(new Event("voicemaster:agent"))}><Bot size={16} />בקשה מהסוכן</button>
          <button className="btn-icon !size-8" onClick={() => studio.setView({ dock: view.dock ? null : "rack" })} aria-label={view.dock ? "סגירת החלון התחתון" : "פתיחת החלון התחתון"}>{view.dock ? <ChevronDown size={17} /> : <ChevronUp size={17} />}</button>
        </div>
        {view.dock && <div className="border-t border-line" style={{ height: `min(${height}px, 48dvh)` }}>{view.dock === "mixer" ? <Mixer /> : view.dock === "rack" ? <Rack /> : view.dock === "piano" ? <PianoRoll /> : <SoundPanel />}</div>}
      </section>

      {sheet && (
        <aside className="fixed inset-x-0 bottom-[60px] z-30 flex h-[60dvh] flex-col rounded-t-2xl border-t border-line bg-surface shadow-2xl lg:hidden" aria-label="הוספה ועריכה">
          <div className="flex items-center gap-2 border-b border-line p-2"><div className="segmented flex-1"><button className="flex-1" aria-pressed={sheet === "add"} onClick={() => setSheet("add")}>הוספה</button><button className="flex-1" aria-pressed={sheet === "edit"} onClick={() => setSheet("edit")}>עריכה</button></div><button className="btn-icon" onClick={() => setSheet(null)} aria-label="סגירת הפאנל"><X size={18} /></button></div>
          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">{sheet === "add" ? <Browser onFiles={(files) => void addFiles(files)} /> : <div className="p-4" data-guide="studio.inspector"><Inspector /></div>}</div>
        </aside>
      )}
      {exporting && <ExportDialog onClose={() => setExporting(false)} />}
      {help && <Shortcuts onClose={() => setHelp(false)} />}
    </div>
  );
}
