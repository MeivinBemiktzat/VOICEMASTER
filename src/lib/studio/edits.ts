import { clipDuration, clipEnd, MIN_CLIP, projectEnd, type Clip, type Project, type StudioTrack, type TrackRole } from "./types";

/** פעולות עריכה טהורות על פרויקט. כל פעולה מחזירה פרויקט חדש, ולכן קל לבטל ולבדוק אותן. */

export const newId = () => crypto.randomUUID();
const ROLE_NAMES: Record<TrackRole, string> = { voice: "קריינות", music: "מוזיקה", effect: "אפקטים", audio: "אודיו" };

export function makeTrack(role: TrackRole, project?: Project, name?: string): StudioTrack {
  const same = project?.tracks.filter((t) => t.role === role).length ?? 0;
  return {
    id: newId(), role, name: name || ROLE_NAMES[role] + (same ? ` ${same + 1}` : ""),
    volume: role === "music" ? 0.6 : 1, pan: 0, mute: false, solo: false, low: 0, mid: 0, high: 0, compress: 0, reverb: 0,
    duck: role === "music" ? 10 : 0, lowCut: 0, effects: [], automation: [],
  };
}

export const makeProject = (ownerId: string, name = "פרויקט חדש"): Project => ({
  id: newId(), ownerId, name, tracks: [makeTrack("voice"), makeTrack("music")], clips: [],
  master: { volume: 1, limiter: true, effects: [] }, bpm: 100, beats: 4, markers: [], patterns: [], loop: null, createdAt: Date.now(), updatedAt: Date.now(),
});

/** פרויקט שנשמר בגרסה קודמת מקבל את השדות החדשים, בלי לגעת במה שכבר יש בו. */
export function upgradeProject(raw: Project): Project {
  const base = makeProject(raw.ownerId, raw.name);
  return {
    ...base, ...raw, master: { ...base.master, ...raw.master },
    tracks: (raw.tracks ?? []).map((t) => ({ ...makeTrack(t.role), ...t })),
    clips: raw.clips ?? [], markers: raw.markers ?? [], patterns: raw.patterns ?? [], loop: raw.loop ?? null,
  };
}

export const mapClips = (project: Project, ids: Iterable<string>, fn: (clip: Clip) => Clip): Project => {
  const set = new Set(ids);
  return { ...project, clips: project.clips.map((c) => (set.has(c.id) ? fn(c) : c)) };
};
export const mapTrack = (project: Project, id: string, patch: Partial<StudioTrack>): Project =>
  ({ ...project, tracks: project.tracks.map((t) => (t.id === id ? { ...t, ...patch } : t)) });

/** חותך קליפ בנקודת זמן על הציר. מחזיר null אם הנקודה אינה בתוכו. */
export function splitClip(clip: Clip, time: number): [Clip, Clip] | null {
  const local = (time - clip.start) * clip.speed;
  if (local < MIN_CLIP || clip.length - local < MIN_CLIP) return null;
  return [
    { ...clip, length: local, fadeOut: 0, fadeIn: Math.min(clip.fadeIn, local / clip.speed) },
    { ...clip, id: newId(), start: time, offset: clip.offset + local, length: clip.length - local, fadeIn: 0, fadeOut: Math.min(clip.fadeOut, (clip.length - local) / clip.speed) },
  ];
}

export function splitAt(project: Project, time: number, only?: Iterable<string>): { project: Project; right: string[] } {
  const filter = only ? new Set(only) : null, right: string[] = [];
  const clips = project.clips.flatMap((clip) => {
    const pieces = !filter || filter.has(clip.id) ? splitClip(clip, time) : null;
    if (!pieces) return [clip];
    right.push(pieces[1].id);
    return pieces;
  });
  return { project: { ...project, clips }, right };
}

export function trimClip(clip: Clip, edge: "start" | "end", time: number, sourceDuration: number): Clip {
  if (edge === "start") {
    const earliest = clip.start - clip.offset / clip.speed, latest = clipEnd(clip) - MIN_CLIP;
    const start = Math.max(0, earliest, Math.min(latest, time)), delta = (start - clip.start) * clip.speed;
    return { ...clip, start, offset: Math.max(0, clip.offset + delta), length: clip.length - delta };
  }
  const end = Math.max(clip.start + MIN_CLIP, Math.min(clip.start + (sourceDuration - clip.offset) / clip.speed, time));
  return { ...clip, length: (end - clip.start) * clip.speed };
}

/** מוחק טווח זמן. ripple מקרב את כל מה שאחריו. */
export function deleteRange(project: Project, start: number, end: number, trackId: string | null, ripple: boolean): Project {
  const inScope = (c: Clip) => !trackId || c.trackId === trackId;
  const clips = project.clips.flatMap((clip) => {
    if (!inScope(clip)) return [clip];
    const pieces: Clip[] = [];
    if (clip.start < start - MIN_CLIP) pieces.push(clipEnd(clip) > start ? splitClip(clip, start)?.[0] ?? clip : clip);
    if (clipEnd(clip) > end + MIN_CLIP) {
      const tail = clip.start < end ? splitClip(clip, end)?.[1] ?? clip : clip;
      if (tail !== pieces[0]) pieces.push({ ...tail, id: pieces.length ? newId() : clip.id, start: tail.start - (ripple ? end - start : 0) });
    }
    return pieces;
  });
  return { ...project, clips };
}

/** מוסיף זמן ריק בנקודה: קליפים נחתכים בה, וכל מה שאחריה זז קדימה. */
export function insertTime(project: Project, at: number, seconds: number): Project {
  const cut = splitAt(project, at).project, move = (t: number) => (t >= at - 0.001 ? t + seconds : t);
  return { ...cut, clips: cut.clips.map((c) => ({ ...c, start: move(c.start) })), markers: cut.markers.map((m) => ({ ...m, time: move(m.time) })),
    tracks: cut.tracks.map((t) => ({ ...t, automation: t.automation.map((p) => ({ ...p, time: move(p.time) })) })) };
}

/** משאיר רק את הטווח ומזיז אותו לתחילת הציר. */
export function keepRange(project: Project, start: number, end: number): Project {
  const cut = deleteRange(deleteRange(project, end, Math.max(end, projectEnd(project)) + 1, null, false), 0, start, null, true);
  return { ...cut, loop: null };
}

export function removeClips(project: Project, ids: Iterable<string>, ripple = false): Project {
  const set = new Set(ids), removed = project.clips.filter((c) => set.has(c.id));
  const clips = project.clips.filter((c) => !set.has(c.id));
  if (!ripple) return { ...project, clips };
  return {
    ...project,
    clips: clips.map((c) => ({
      ...c, start: Math.max(0, c.start - removed.filter((r) => r.trackId === c.trackId && r.start < c.start).reduce((sum, r) => sum + clipDuration(r), 0)),
    })),
  };
}

/** מחליף קליפ ברצף הקטעים שיש בהם צליל, ומצמיד אותם זה לזה. */
export function replaceWithRegions(project: Project, clipId: string, regions: Array<[number, number]>): Project {
  const clip = project.clips.find((c) => c.id === clipId);
  if (!clip || !regions.length) return project;
  let at = clip.start;
  const pieces = regions.map(([from, to], i): Clip => {
    const piece = { ...clip, id: i ? newId() : clip.id, start: at, offset: clip.offset + from, length: to - from, fadeIn: i ? 0.008 : clip.fadeIn, fadeOut: i < regions.length - 1 ? 0.008 : clip.fadeOut };
    at += clipDuration(piece);
    return piece;
  });
  const saved = clipEnd(clip) - at;
  return {
    ...project,
    clips: project.clips.flatMap((c) => c.id === clipId ? pieces : [c.trackId === clip.trackId && c.start >= clipEnd(clip) - 0.001 ? { ...c, start: c.start - saved } : c]),
  };
}

/** יוצר חפיפה עם דעיכה הדדית בין קליפים סמוכים באותו ערוץ. */
export function crossfade(project: Project, ids: string[], seconds: number): Project {
  const chosen = project.clips.filter((c) => ids.includes(c.id)).sort((a, b) => a.start - b.start);
  let next = project;
  for (let i = 1; i < chosen.length; i++) {
    const left = next.clips.find((c) => c.id === chosen[i - 1].id)!, right = next.clips.find((c) => c.id === chosen[i].id)!;
    if (left.trackId !== right.trackId) continue;
    const overlap = Math.min(seconds, clipDuration(left) / 2, clipDuration(right) / 2);
    const start = Math.max(0, clipEnd(left) - overlap), shift = start - right.start;
    next = {
      ...next,
      clips: next.clips.map((c) => c.id === left.id ? { ...c, fadeOut: overlap } : c.id === right.id ? { ...c, start, fadeIn: overlap }
        : c.trackId === right.trackId && c.start > right.start ? { ...c, start: Math.max(0, c.start + shift) } : c),
    };
  }
  return next;
}

/** מתאים מוזיקה לאורך היעד: חוזר עליה בלולאה עם חפיפה או מקצר אותה, ומוסיף דעיכה בסוף. */
export function fitClip(project: Project, clipId: string, end: number, sourceDuration: number): Project {
  const clip = project.clips.find((c) => c.id === clipId);
  if (!clip || end - clip.start < 0.5) return project;
  const fade = Math.min(3, (end - clip.start) / 4), overlap = Math.min(1.2, clipDuration(clip) / 5), pieces: Clip[] = [];
  let at = clip.start;
  while (at < end - 0.05 && pieces.length < 200) {
    const length = Math.min(pieces.length ? clip.length : Math.max(clip.length, Math.min(sourceDuration - clip.offset, (end - at) * clip.speed)), (end - at) * clip.speed);
    const piece: Clip = { ...clip, id: pieces.length ? newId() : clip.id, start: at, length, fadeIn: pieces.length ? overlap : clip.fadeIn, fadeOut: 0 };
    const last = clipEnd(piece) >= end - 0.05;
    piece.fadeOut = last ? Math.min(fade, clipDuration(piece)) : overlap;
    pieces.push(piece);
    if (last) break;
    at = clipEnd(piece) - overlap;
  }
  return { ...project, clips: project.clips.flatMap((c) => (c.id === clipId ? pieces : [c])) };
}

export function snapTime(project: Project, time: number, options: { exclude?: Set<string>; tolerance: number; grid?: number; extra?: number[] }): number {
  let best = time, distance = options.tolerance;
  const test = (point: number) => { const d = Math.abs(point - time); if (d < distance) { distance = d; best = point; } };
  test(0);
  options.extra?.forEach(test);
  for (const clip of project.clips) if (!options.exclude?.has(clip.id)) { test(clip.start); test(clipEnd(clip)); }
  if (best === time && options.grid) test(Math.round(time / options.grid) * options.grid);
  return best;
}
