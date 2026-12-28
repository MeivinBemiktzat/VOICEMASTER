export interface StorageTarget { endpoint: string; namespace: string; bucket: string }

const clean = (value: string | undefined) => String(value || "").trim().replace(/^["']|["']$/g, "").trim();
/** מסיר קידומות של כתובת מלאה ומחזיר את החלקים שנשארו: "https://huggingface.co/buckets/me/data" ← ["me","data"] */
function parts(value: string): string[] {
  return value.replace(/^(s3|hf):\/\//i, "").replace(/^https?:\/\/(www\.)?(huggingface\.co|hf\.co)\/?/i, "").split(/[?#]/)[0].split("/").map((p) => p.trim().replace(/^@/, "")).filter((p, i) => p && !(i === 0 && p.toLowerCase() === "buckets"));
}

/**
 * Hugging Face מציגים את הכתובת בכמה צורות (עם שם החשבון בתוכה או בלעדיו), וקל להדביק את השם פעמיים.
 * מחזיר את כל הפירושים הסבירים של מה שהוגדר, לפי הסדר. השם שהוגדר במפורש קודם.
 */
export function storageTargets(env: Record<string, string | undefined>): StorageTarget[] {
  const namespaceParts = parts(clean(env.HF_STORAGE_NAMESPACE)), bucketParts = parts(clean(env.HF_STORAGE_BUCKET));
  const raw = clean(env.HF_S3_ENDPOINT) || "https://s3.hf.co", url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  const path = url.pathname.split("/").filter(Boolean), hosted = /^(?:([a-z0-9_-]+)\.)?s3\.hf\.co$/i.exec(url.hostname);
  const bucket = bucketParts[bucketParts.length - 1] ?? "";
  const targets: StorageTarget[] = [], seen = new Set<string>();
  const add = (namespace: string | undefined) => {
    if (!namespace || !bucket || seen.has(namespace.toLowerCase())) return;
    seen.add(namespace.toLowerCase());
    targets.push({ namespace, bucket, endpoint: hosted ? `https://s3.hf.co/${namespace}` : `${url.origin}/${[...path.filter((p) => p !== namespace), namespace].join("/")}` });
  };
  add(namespaceParts[0]);
  if (bucketParts.length > 1) add(bucketParts[0]);
  if (hosted) { add(path[0]); add(hosted[1]); }
  return targets;
}
