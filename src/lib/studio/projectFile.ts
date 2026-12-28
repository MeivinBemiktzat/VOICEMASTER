import { createZip, readZip } from "../zip";
import { decodeBlob, peaksOf } from "./engine";
import { getStudio, importProject, loadSample } from "./store";
import { patternIdOf, type Project, type Source } from "./types";

/** גיבוי של פרויקט שלם לקובץ אחד: העריכה וכל קובצי השמע. */
export async function exportProjectFile(): Promise<Blob> {
  const { project, sources } = getStudio();
  const ids = new Set([...project.clips.filter((c) => !patternIdOf(c)).map((c) => c.sourceId), ...project.patterns.flatMap((p) => p.channels.flatMap((c) => c.sampleId ?? []))]);
  const used = (await Promise.all([...ids].map(async (id) => sources.get(id) ?? loadSample(id)))).filter((s): s is Source => !!s);
  const meta = used.map(({ blob, peaks: _peaks, ...rest }, i) => ({ ...rest, file: `audio/${i}`, type: blob.type }));
  return createZip([{ name: "project.json", data: JSON.stringify({ format: "voicemaster-project", version: 1, project, sources: meta }) }, ...used.map((s, i) => ({ name: `audio/${i}`, data: s.blob }))]);
}

export async function importProjectFile(file: Blob) {
  const files = await readZip(file), json = files.get("project.json");
  let data: any;
  try { data = JSON.parse(await json!.text()); } catch { throw new Error("הקובץ אינו גיבוי תקין של VoiceMaster."); }
  if (data?.format !== "voicemaster-project" || !Array.isArray(data.project?.clips) || !Array.isArray(data.project?.tracks) || !Array.isArray(data.sources)) throw new Error("הקובץ אינו גיבוי תקין של VoiceMaster.");
  const sources: Source[] = [];
  for (const { file: name, type, ...meta } of data.sources) {
    const part = files.get(name);
    if (!part) throw new Error("חסר קובץ שמע בתוך הגיבוי.");
    const blob = new Blob([await part.arrayBuffer()], { type }), buffer = await decodeBlob(blob);
    sources.push({ ...meta, blob, duration: buffer.duration, peaks: peaksOf(buffer), createdAt: Date.now() });
  }
  await importProject(data.project as Project, sources);
}
