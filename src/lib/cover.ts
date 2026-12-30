/** הטמעת עטיפה ופרטים ב-MP3, כולה בדפדפן. */
export interface CoverInfo { title?: string; artist?: string }
export const isMp3 = async (blob: Blob) => { const b = new Uint8Array(await blob.slice(0, 3).arrayBuffer()); return (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) || (b[0] === 0xff && (b[1] & 0xe6) === 0xe2); };

/** התג הישן נמחק בכתיבה, ולכן שדות שלא מולאו כאן נקראים ממנו קודם. גרסאות 2.3 ו-2.4. */
export function readInfo(bytes: Uint8Array): CoverInfo {
  if (bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33 || bytes[3] < 3 || bytes[3] > 4) return {};
  const safe = (i: number) => (bytes[i] << 21) | (bytes[i + 1] << 14) | (bytes[i + 2] << 7) | bytes[i + 3], plain = (i: number) => ((bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3]) >>> 0;
  const end = Math.min(bytes.length, 10 + safe(6)), out: CoverInfo = {};
  for (let at = 10; at + 10 < end;) {
    const id = String.fromCharCode(...bytes.subarray(at, at + 4)), size = bytes[3] === 4 ? safe(at + 4) : plain(at + 4);
    if (!/^[A-Z0-9]{4}$/.test(id) || size <= 0 || at + 10 + size > end) break;
    if (id === "TIT2" || id === "TPE1") { const kind = bytes[at + 10], text = new TextDecoder(["windows-1255", "utf-16", "utf-16be", "utf-8"][kind] ?? "utf-8").decode(bytes.subarray(at + 11, at + 10 + size)).replace(/\0[\s\S]*$/, "").trim(); if (text) out[id === "TIT2" ? "title" : "artist"] = text.slice(0, 200); }
    at += 10 + size;
  }
  return out;
}
/** ריבוע של 1000 פיקסלים ב-JPEG, הפורמט שכל נגן מציג. */
export async function squareCover(image: Blob, fit: "crop" | "whole"): Promise<Blob> {
  const url = URL.createObjectURL(image);
  try {
    const img = new Image(); img.src = url;
    await img.decode().catch(() => { throw new Error("הדפדפן לא הצליח לפתוח את התמונה. נסו JPG או PNG."); });
    const w = img.naturalWidth, h = img.naturalHeight, side = Math.min(1000, Math.max(300, fit === "crop" ? Math.min(w, h) : Math.max(w, h))), canvas = document.createElement("canvas"), ctx = canvas.getContext("2d")!;
    canvas.width = canvas.height = side; ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, side, side); ctx.imageSmoothingQuality = "high";
    const draw = (scale: number) => ctx.drawImage(img, (side - w * scale) / 2, (side - h * scale) / 2, w * scale, h * scale);
    if (fit === "whole") { ctx.filter = "blur(24px)"; draw(Math.max(side / w, side / h) * 1.15); ctx.filter = "none"; draw(Math.min(side / w, side / h)); } else draw(Math.max(side / w, side / h));
    return await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("עיבוד התמונה נכשל."))), "image/jpeg", 0.9));
  } finally { URL.revokeObjectURL(url); }
}
export async function writeCover(mp3: ArrayBuffer, cover: ArrayBuffer | null, info: CoverInfo): Promise<Blob> {
  const { ID3Writer } = await import("browser-id3-writer"), writer = new ID3Writer(mp3);
  if (info.title?.trim()) writer.setFrame("TIT2", info.title.trim());
  if (info.artist?.trim()) writer.setFrame("TPE1", [info.artist.trim()]);
  if (cover) writer.setFrame("APIC", { type: 3, data: cover, description: "" });
  writer.addTag();
  return new Blob([(writer as unknown as { arrayBuffer: ArrayBuffer }).arrayBuffer], { type: "audio/mpeg" });
}
