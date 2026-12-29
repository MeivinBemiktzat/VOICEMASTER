import type { Track } from "../types";

/** מאתר הקלטה לפי תחילת המזהה או לפי שם. */
export function findRecording(tracks: Track[], ref: unknown): Track {
  const value = String(ref ?? "").trim(), byId = value.length >= 4 ? tracks.find((t) => t.id.startsWith(value)) : undefined, named = tracks.filter((t) => t.title === value);
  if (byId) return byId;
  if (!named.length) throw new Error("ההקלטה לא נמצאה בספרייה. קרא ל-get_state כדי לראות את המזהים.");
  return named[0];
}
