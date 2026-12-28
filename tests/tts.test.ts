import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { analyzeSpeech, decodeWav, encodeWav, joinSpeech, trimSilence, type PcmAudio } from "../src/lib/audio/wav";
import { halve, parseDialogue, spokenLength, splitForSpeech } from "../src/lib/audio/speechText";
import { geminiAudioCall, geminiPodcastAudioCall, geminiTextCall, transcribeAudio } from "../src/lib/gemini";
import { resetCooldowns } from "../src/lib/geminiClient";

const RATE = 24000;
/** דמוי דיבור: צליל עם הפסקות קצרות, שמסתיים בדעיכה */
function speech(seconds: number, amp = 0.4): PcmAudio {
  const samples = new Float32Array(Math.round(seconds * RATE));
  for (let i = 0; i < samples.length; i++) {
    const t = i / RATE, tail = Math.min(1, (seconds - t) / 0.15);
    samples[i] = Math.sin(t * 1200) * amp * tail * (t % 0.5 < 0.42 ? 1 : 0);
  }
  return { samples, sampleRate: RATE };
}
const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());
const b64 = async (audio: PcmAudio) => Buffer.from(await bytesOf(encodeWav(audio))).toString("base64");
const secondsFor = (text: string) => spokenLength(text) / 12;
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const audioReply = async (...parts: PcmAudio[]) => reply({
  id: "x", status: "completed",
  steps: [{ type: "thought" }, { type: "model_output", content: await Promise.all(parts.map(async (p) => ({ type: "audio", mime_type: "audio/wav", data: await b64(p) }))) }],
});
const opts = { currentApiKey: "A", savedApiKeys: ["A", "B"] };
const TEXT = "שלום וברוכים הבאים לתוכנית היומית שלנו. היום נדבר על קריינות מקצועית, ועל הדרך להפיק אודיו נקי וברור. נתחיל מיד לאחר ההפסקה הקצרה.";
const textIn = (init: any) => JSON.parse(init.body).input[0].content.map((c: any) => c.text).join(" ");

let store: Record<string, string>;
beforeEach(() => {
  store = {};
  vi.stubGlobal("localStorage", { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; } });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  resetCooldowns();
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });
const mockFetch = (fn: (url: string, init: any) => Promise<Response> | Response) => { const f = vi.fn(fn as any); vi.stubGlobal("fetch", f); return f; };

describe("wav", () => {
  it("קורא WAV עם chunk נוסף ועם אורך data שגוי", async () => {
    const wav = await bytesOf(encodeWav(speech(1)));
    const withList = new Uint8Array(wav.length + 12);
    withList.set(wav.subarray(0, 36)); withList.set([76, 73, 83, 84, 4, 0, 0, 0, 1, 2, 3, 4], 36); withList.set(wav.subarray(36), 48);
    new DataView(withList.buffer).setUint32(52, 0xffffffff, true);
    expect(decodeWav(withList).samples.length).toBe(RATE);
  });
  it("מזהה שקט וקיטוע, וגוזם קצוות", () => {
    expect(analyzeSpeech({ samples: new Float32Array(RATE), sampleRate: RATE }).voiced).toBe(0);
    const cut = speech(2.2).samples.slice(0, RATE * 0.3);
    expect(analyzeSpeech({ samples: cut, sampleRate: RATE }).abruptEnd).toBe(true);
    const padded = new Float32Array(RATE * 5); padded.set(speech(1).samples, RATE * 2);
    expect(trimSilence({ samples: padded, sampleRate: RATE }).samples.length / RATE).toBeLessThan(1.4);
  });
  it("מחבר קטעים בקצבי דגימה שונים", () => {
    const low = { samples: speech(1).samples.slice(0, 16000), sampleRate: 16000 };
    const out = joinSpeech([{ audio: speech(1), gapAfter: 0.5 }, { audio: low, gapAfter: 9 }]);
    expect(out.samples.length / RATE).toBeCloseTo(2.5, 1);
  });
});

describe("חלוקת טקסט", () => {
  it("לא מאבדת אף אות", () => {
    const long = `${TEXT} מחיר: 1,250.50 ש״ח ב-3.8.2026! `.repeat(30) + "\n\n" + "מילה ".repeat(600);
    const chunks = splitForSpeech(long, 300);
    const letters = (v: string) => v.replace(/[^\p{L}\p{N}]/gu, "");
    expect(chunks.map((c) => letters(c.text)).join("")).toBe(letters(long));
    expect(Math.max(...chunks.map((c) => spokenLength(c.text)))).toBeLessThanOrEqual(300);
  });
  it("ניקוד אינו נספר, וחצייה שומרת על הטקסט", () => {
    expect(spokenLength("שָׁלוֹם <short pause>")).toBe(4);
    expect(halve(TEXT)!.join(" ")).toBe(TEXT);
  });
  it("תסריט: שורה ללא דובר ושעה עם נקודתיים", () => {
    expect(parseDialogue("**דני**: שלום\nבשעה 10: מתחילים\nיוסי: מצוין", ["דני", "יוסי"]))
      .toEqual([{ speaker: "דני", text: "שלום בשעה 10: מתחילים" }, { speaker: "יוסי", text: "מצוין" }]);
  });
});

describe("Gemini TTS", () => {
  it("מפיק קובץ מלא במבנה הבקשה שבתיעוד", async () => {
    const f = mockFetch(() => audioReply(speech(secondsFor(TEXT))));
    const result = await geminiAudioCall(TEXT, "calm", "Charon", opts);
    expect(result.duration).toBeGreaterThan(8);
    expect(decodeWav(await bytesOf(result.blob)).sampleRate).toBe(RATE);
    const body = JSON.parse(f.mock.calls[0][1].body);
    expect(body).toMatchObject({ model: "gemini-3.8-flash-tts", generation_config: { speech_config: [{ voice: "Charon" }] } });
    expect(body.input[0].content[0].annotations[0]).toEqual({ type: "speech_metadata", style: "calm" });
  });
  it("קובץ קטוע, שקט או ריק אינו מתקבל", async () => {
    let n = 0;
    mockFetch(async (_u, init) => {
      n++;
      if (n === 1) return audioReply(speech(0.6));
      if (n === 2) return reply({ status: "completed", steps: [] });
      return audioReply(speech(secondsFor(textIn(init))));
    });
    const result = await geminiAudioCall(TEXT, "", "Charon", opts);
    expect(result.duration).toBeGreaterThan(8);
    expect(n).toBe(4); // שני כישלונות, ואז שני חצאים
  });
  it("שקט מתמשך מסתיים בשגיאה ולא בקובץ", async () => {
    mockFetch(() => audioReply({ samples: new Float32Array(RATE * 10), sampleRate: RATE }));
    await expect(geminiAudioCall("שלום לכולם", "", "Charon", opts)).rejects.toMatchObject({ kind: "output" });
  }, 15000);
  it("בלוק אחרון חלקי: משתמש באיחוד הבלוקים", async () => {
    const whole = speech(secondsFor(TEXT)), middle = Math.round(whole.samples.length * 0.62);
    const part = (from: number, to: number) => ({ samples: whole.samples.slice(from, to), sampleRate: RATE });
    const f = mockFetch(() => audioReply(part(0, middle), part(middle, whole.samples.length)));
    expect((await geminiAudioCall(TEXT, "", "Charon", opts)).duration).toBeGreaterThan(8);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("אותו אודיו בשני בלוקים אינו מוכפל", async () => {
    const full = speech(secondsFor(TEXT) * 0.7), partial = { samples: full.samples.slice(0, full.samples.length >> 1), sampleRate: RATE };
    for (const blocks of [[full, full], [partial, full]]) {
      mockFetch((_u, init) => JSON.parse(init.body).model === "gemini-transcribe-1" ? reply({ steps: [{ type: "model_output", content: [{ type: "text", text: "נתחיל מייד לאחר ההפסקה הקצרה" }] }] }) : audioReply(...blocks));
      const result = await geminiAudioCall(TEXT, "", "Charon", opts);
      expect(result.duration).toBeLessThan(secondsFor(TEXT) * 0.8);
    }
  });
  it("טקסט שהוקרא פעמיים מזוהה ומופק מחדש", async () => {
    let tts = 0;
    mockFetch((_u, init) => JSON.parse(init.body).model === "gemini-transcribe-1"
      ? reply({ steps: [{ type: "model_output", content: [{ type: "text", text: `${TEXT} ${TEXT}` }] }] }) : audioReply(speech(secondsFor(TEXT) * (tts++ ? 1 : 2.1))));
    expect((await geminiAudioCall(TEXT, "", "Charon", opts)).duration).toBeLessThan(secondsFor(TEXT) * 1.2);
    expect(tts).toBe(2);
  });
  it("סוף חסר בקצב סביר: מתגלה בתמלול ומופק מחדש", async () => {
    let tts = 0, heard = 0;
    mockFetch((_u, init) => {
      const body = JSON.parse(init.body);
      if (body.model === "gemini-transcribe-1") { heard++; return reply({ status: "completed", steps: [{ type: "model_output", content: [{ type: "text", text: "היום נדבר על קריינות מקצועית" }] }] }); }
      return audioReply(speech(secondsFor(TEXT) * (tts++ ? 1 : 0.6)));
    });
    expect((await geminiAudioCall(TEXT, "", "Charon", opts)).duration).toBeGreaterThan(8);
    expect([tts, heard]).toEqual([2, 1]);
  });
  it("קריין מהיר שהשלים את הטקסט מתקבל בלי ניסיון חוזר", async () => {
    let tts = 0;
    mockFetch((_u, init) => JSON.parse(init.body).model === "gemini-transcribe-1"
      ? reply({ steps: [{ type: "model_output", content: [{ type: "text", text: "נתחיל מייד לאחר ההפסקה הקצרה" }] }] })
      : (tts++, audioReply(speech(secondsFor(TEXT) * 0.7))));
    await geminiAudioCall(TEXT, "", "Charon", opts); expect(tts).toBe(1);
  });
  it("עובר למפתח הבא כשהמפתח שגוי (400) או מוגבל", async () => {
    const f = mockFetch((_u, init) => init.headers["x-goog-api-key"] === "A"
      ? reply({ error: { message: "API key not valid. Please pass a valid API key." } }, 400) : audioReply(speech(secondsFor(TEXT))));
    await geminiAudioCall(TEXT, "", "Charon", opts);
    expect(f.mock.calls.map((c) => c[1].headers["x-goog-api-key"])).toEqual(["A", "B"]);
  });
  it("ממתין לחידוש מכסה לפי הוראת השרת", async () => {
    vi.useFakeTimers();
    let n = 0; const waits: string[] = [];
    mockFetch(() => n++ < 2 ? reply({ error: { message: "quota", details: [{ retryDelay: "12s" }] } }, 429) : audioReply(speech(secondsFor(TEXT))));
    const p = geminiAudioCall(TEXT, "", "Charon", { ...opts, onProgress: (x) => waits.push(x.message) });
    await vi.advanceTimersByTimeAsync(13000);
    expect((await p).duration).toBeGreaterThan(8);
    expect(waits.some((w) => w.includes("ממתין"))).toBe(true);
  });
  it("מודל חסום: עובר למודל אחר ומדווח", async () => {
    store.voicemaster_tts_model = "gemini-9-tts";
    mockFetch((_u, init) => JSON.parse(init.body).model === "gemini-9-tts" ? reply({ error: { message: "not found" } }, 404) : audioReply(speech(secondsFor(TEXT))));
    const r = await geminiAudioCall(TEXT, "", "Charon", opts);
    expect(r.model).toBe("gemini-3.8-flash-tts"); expect(r.notice).toContain("gemini-9-tts");
  });
  it("מודל ותיק: PCM גולמי, וניסיון חוזר ב-finishReason חריג", async () => {
    store.voicemaster_tts_model = "gemini-3.1-flash-tts-preview";
    const pcm = (await bytesOf(encodeWav(speech(secondsFor(TEXT))))).subarray(44); let n = 0;
    const f = mockFetch(() => reply({ candidates: [n++ ? { finishReason: "STOP", content: { parts: [{ inlineData: { mimeType: "audio/L16;codec=pcm;rate=24000", data: Buffer.from(pcm).toString("base64") } }] } } : { finishReason: "OTHER" }] }));
    expect((await geminiAudioCall(TEXT, "", "Charon", opts)).duration).toBeGreaterThan(8);
    expect(f.mock.calls[0][0]).toContain(":generateContent");
  });
  it("טקסט ארוך מופק במלואו ולפי הסדר", async () => {
    const long = `${TEXT} `.repeat(40).trim(); const seen: string[] = [];
    mockFetch((_u, init) => { const t = textIn(init); seen.push(t); return audioReply(speech(secondsFor(t))); });
    const r = await geminiAudioCall(long, "", "Charon", opts);
    expect(seen.length).toBeGreaterThan(3);
    expect(spokenLength(seen.join(" "))).toBe(spokenLength(long));
    expect(r.duration).toBeGreaterThan(secondsFor(long) * 0.95);
  });
  it("פודקאסט: תור נפרד לכל דובר וללא שדות שאינם בתיעוד", async () => {
    const f = mockFetch((_u, init) => audioReply(speech(secondsFor(textIn(init)))));
    await geminiPodcastAudioCall("דני: שלום לכולם וברוכים הבאים\nיוסי: תודה רבה, שמח להיות כאן", "warm", [{ name: "דני", voice: "Charon" }, { name: "יוסי", voice: "Puck" }], opts);
    const body = JSON.parse(f.mock.calls[0][1].body);
    expect(body.generation_config.speech_config).toEqual({ speakers: [{ speaker: "דני", voice: "Charon" }, { speaker: "יוסי", voice: "Puck" }] });
    expect(body.input[0].content[1].annotations[0].speaker).toBe("יוסי");
  });
  it("ביטול עוצר מיד", async () => {
    const c = new AbortController(); mockFetch(() => { c.abort(); return reply({}, 500); });
    await expect(geminiAudioCall(TEXT, "", "Charon", { ...opts, signal: c.signal })).rejects.toMatchObject({ kind: "aborted" });
  });
});

it("טקסט: מאחד חלקים ומתעלם ממחשבות", async () => {
  mockFetch(() => reply({ candidates: [{ content: { parts: [{ text: "x", thought: true }, { text: "שלום " }, { text: "עולם" }] } }] }));
  expect(await geminiTextCall("p", opts)).toBe("שלום עולם");
});
it("תמלול: נסיגה למודל השפה כשמודל התמלול חסום", async () => {
  mockFetch((u) => u.includes("interactions") ? reply({ error: { message: "nf" } }, 404) : reply({ candidates: [{ content: { parts: [{ text: "בדיקה" }] } }] }));
  expect(await transcribeAudio(encodeWav(speech(1)), opts)).toBe("בדיקה");
});
