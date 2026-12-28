/** ZIP ללא דחיסה: כתיבה וקריאה. מספיק לקובצי אודיו, ובלי ספרייה חיצונית. */
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
export function crc32(data: Uint8Array): number { let c = 0xffffffff; for (let i = 0; i < data.length; i++) c = TABLE[(c ^ data[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

export async function createZip(files: Array<{ name: string; data: Blob | string }>): Promise<Blob> {
  const parts: BlobPart[] = [], central: BlobPart[] = [];
  let offset = 0, centralSize = 0;
  for (const file of files) {
    const name = new TextEncoder().encode(file.name), blob = typeof file.data === "string" ? new Blob([file.data]) : file.data;
    const crc = crc32(new Uint8Array(await blob.arrayBuffer()));
    const header = (centralEntry: boolean) => {
      const view = new DataView(new ArrayBuffer(centralEntry ? 46 : 30)), at = centralEntry ? 2 : 0;
      view.setUint32(0, centralEntry ? 0x02014b50 : 0x04034b50, true);
      if (centralEntry) view.setUint16(4, 20, true);
      view.setUint16(4 + at, 20, true); view.setUint16(6 + at, 0x0800, true); view.setUint32(10 + at, 0x00210000, true);
      view.setUint32(14 + at, crc, true); view.setUint32(18 + at, blob.size, true); view.setUint32(22 + at, blob.size, true); view.setUint16(26 + at, name.length, true);
      if (centralEntry) view.setUint32(42, offset, true);
      return view.buffer as ArrayBuffer;
    };
    central.push(header(true), name); centralSize += 46 + name.length;
    parts.push(header(false), name, blob); offset += 30 + name.length + blob.size;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, centralSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer as ArrayBuffer], { type: "application/zip" });
}

export async function readZip(blob: Blob): Promise<Map<string, Blob>> {
  const bytes = new Uint8Array(await blob.arrayBuffer()), view = new DataView(bytes.buffer), files = new Map<string, Blob>();
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("הקובץ אינו גיבוי תקין של VoiceMaster.");
  let at = view.getUint32(end + 16, true);
  for (let i = 0; i < view.getUint16(end + 10, true); i++) {
    if (view.getUint32(at, true) !== 0x02014b50) break;
    const method = view.getUint16(at + 10, true), size = view.getUint32(at + 20, true), nameLength = view.getUint16(at + 28, true), local = view.getUint32(at + 42, true);
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    if (method !== 0 || start + size > bytes.length) throw new Error("הקובץ פגום או נדחס מחדש בתוכנה אחרת.");
    files.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)), blob.slice(start, start + size));
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return files;
}
