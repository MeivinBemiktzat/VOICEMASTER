/**
 * הנחיות קוליות בסוגריים מרובעים, למשל [צוחק] או [דרמטי].
 * הנחיה חלה על כל הטקסט שאחריה, עד ההנחיה הבאה או סוף הטקסט, ולעולם אינה מוקראת.
 */
export interface Direction {
  /** השם שמוצג בבורר, ואחריו מילים נרדפות */
  names: string[];
  /** תיאור מתמשך באנגלית, כפי ש-Gemini ממליצה. ריק: צליל רגעי שאינו משנה את ההגשה */
  style: string;
  /** צליל רגעי של Gemini, בסוגריים משולשים */
  burst?: string;
  /** תג של ElevenLabs v3 ומעלה */
  eleven: string;
  /** כיוונון למודלים של ElevenLabs שאינם מכירים תגים */
  tune?: { stability?: number; style?: number; speed?: number };
  group: "הגשה" | "רגש" | "צליל" | "הפסקה";
}

export const DIRECTIONS: Direction[] = [
  { names: ["דרמטי", "דרמטית", "dramatic"], style: "dramatic and intense", eleven: "dramatic", tune: { stability: 0.3, style: 0.6 }, group: "הגשה" },
  { names: ["לוחש", "לוחשת", "לחישה", "בלחש", "whisper", "whispers", "whispering"], style: "whispering", eleven: "whispers", tune: { stability: 0.4, speed: 0.92 }, group: "הגשה" },
  { names: ["צועק", "צועקת", "צעקה", "בצעקה", "shouting", "shouts"], style: "shouting", eleven: "shouting", tune: { stability: 0.25, style: 0.7 }, group: "הגשה" },
  { names: ["איטי", "לאט", "באיטיות", "slow", "slowly"], style: "speaking slowly and deliberately", eleven: "slowly", tune: { speed: 0.8 }, group: "הגשה" },
  { names: ["מהיר", "מהר", "במהירות", "fast", "quickly"], style: "speaking rapidly", eleven: "quickly", tune: { speed: 1.2 }, group: "הגשה" },
  { names: ["רשמי", "רשמית", "formal"], style: "formal, measured announcement", eleven: "formal tone", tune: { stability: 0.8 }, group: "הגשה" },
  { names: ["סמכותי", "סמכותית", "תקיף", "authoritative"], style: "authoritative and firm", eleven: "authoritative", tune: { stability: 0.7, style: 0.3 }, group: "הגשה" },
  { names: ["מסתורי", "מסתורית", "mysterious"], style: "mysterious, hushed and suspenseful", eleven: "mysterious", tune: { stability: 0.4, style: 0.5 }, group: "הגשה" },
  { names: ["שר", "שרה", "מתנגן", "sings", "singing"], style: "sing-song, melodic delivery", eleven: "sings", tune: { stability: 0.3, style: 0.6 }, group: "הגשה" },
  { names: ["צוחק", "צוחקת", "בצחוק", "laughing", "laughs"], style: "laughing while speaking, amused", burst: "<laugh>", eleven: "laughing", tune: { stability: 0.25, style: 0.6 }, group: "רגש" },
  { names: ["מחייך", "מחייכת", "בחיוך", "smiling"], style: "smiling, bright and warm", eleven: "warmly, smiling", tune: { stability: 0.4, style: 0.4 }, group: "רגש" },
  { names: ["שמח", "שמחה", "בשמחה", "happy", "cheerful"], style: "cheerful and happy", eleven: "happy", tune: { stability: 0.35, style: 0.5 }, group: "רגש" },
  { names: ["נרגש", "נרגשת", "בהתרגשות", "נלהב", "excited"], style: "excited, high energy", eleven: "excited", tune: { stability: 0.3, style: 0.6 }, group: "רגש" },
  { names: ["עצוב", "עצובה", "בעצב", "sad"], style: "sad and subdued", eleven: "sad", tune: { stability: 0.45, style: 0.4, speed: 0.92 }, group: "רגש" },
  { names: ["בוכה", "בבכי", "crying"], style: "crying, voice breaking", burst: "<sob>", eleven: "crying", tune: { stability: 0.25, style: 0.6 }, group: "רגש" },
  { names: ["כועס", "כועסת", "בכעס", "angry"], style: "angry tone", eleven: "angry", tune: { stability: 0.3, style: 0.6 }, group: "רגש" },
  { names: ["מפחד", "מפוחד", "מבועת", "בפחד", "scared", "terrified"], style: "frightened, trembling", eleven: "scared", tune: { stability: 0.25, style: 0.5 }, group: "רגש" },
  { names: ["מופתע", "מופתעת", "בהפתעה", "surprised"], style: "surprised, astonished", burst: "<gasp>", eleven: "surprised", tune: { stability: 0.3, style: 0.5 }, group: "רגש" },
  { names: ["רגוע", "רגועה", "ברוגע", "calm"], style: "calm and relaxed, unhurried", eleven: "calm", tune: { stability: 0.8, speed: 0.94 }, group: "רגש" },
  { names: ["רציני", "רצינית", "ברצינות", "serious"], style: "serious and composed", eleven: "serious", tune: { stability: 0.7 }, group: "רגש" },
  { names: ["חם", "חמים", "בחום", "warm"], style: "warm and intimate", eleven: "warm", tune: { stability: 0.55 }, group: "רגש" },
  { names: ["סרקסטי", "בציניות", "ציני", "sarcastic"], style: "sarcastic", eleven: "sarcastic", tune: { stability: 0.4, style: 0.5 }, group: "רגש" },
  { names: ["סקרן", "סקרנית", "curious"], style: "curious and intrigued", eleven: "curious", tune: { stability: 0.4 }, group: "רגש" },
  { names: ["עייף", "עייפה", "tired"], style: "tired, low energy", eleven: "tired", tune: { stability: 0.5, speed: 0.9 }, group: "רגש" },
  { names: ["נאנח", "נאנחת", "אנחה", "sigh", "sighs"], style: "", burst: "<sigh>", eleven: "sighs", group: "צליל" },
  { names: ["נשימה", "נושם", "breath"], style: "", burst: "<breath>", eleven: "inhales deeply", group: "צליל" },
  { names: ["משתעל", "שיעול", "cough", "coughs"], style: "", burst: "<cough>", eleven: "coughs", group: "צליל" },
  { names: ["מכחכח", "כחכוח", "clears throat"], style: "", burst: "<throat-clearing>", eleven: "clears throat", group: "צליל" },
  { names: ["צחוק קצר", "מגחך", "chuckle", "chuckles"], style: "", burst: "<chuckle>", eleven: "chuckles", group: "צליל" },
  { names: ["הפסקה", "הפסקה קצרה", "שתיקה", "pause", "short pause"], style: "", burst: "<short pause>", eleven: "short pause", group: "הפסקה" },
  { names: ["הפסקה ארוכה", "שתיקה ארוכה", "long pause"], style: "", burst: "<long pause>", eleven: "long pause", group: "הפסקה" },
];
/** מחזיר לסגנון ההגשה הכללי שנבחר */
const RESET = new Set(["רגיל", "רגילה", "טבעי", "normal", "reset"]);
export const RESET_NAME = "רגיל";

/** תוכן בסוגריים נחשב הנחיה רק אם יש בו אות. מספרי הערות כמו [1] נשארים טקסט. */
const PATTERN = /\[([^\[\]\n]{1,60})\]/g;
const plain = (name: string) => name.replace(/[\u0591-\u05C7]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
const byName = new Map(DIRECTIONS.flatMap((d) => d.names.map((n) => [plain(n), d] as const)));
/** הנחיה אישית של המשתמש: שם, ותיאור חופשי של ההגשה */
export interface Personal { id: string; name: string; style: string }
let personal = new Map<string, Direction>();
export const setPersonal = (list: Personal[]) => { personal = new Map(list.map((p) => [plain(p.name), { names: [p.name], style: p.style, eleven: p.style.replace(/[\[\]\n]/g, " ").slice(0, 80), group: "הגשה" }])); };
export const byBuiltIn = (name: string) => byName.has(plain(name)) || RESET.has(plain(name));
const lookup = (name: string) => byName.get(plain(name)) ?? personal.get(plain(name));
const isDirection = (inner: string) => /\p{L}/u.test(inner);
export const findDirection = lookup;

/** מסיר את ההנחיות, לספירת אותיות, להערכת אורך ולהשוואה מול תמלול. */
export const stripDirections = (text: string) => text.replace(PATTERN, (all, inner: string) => (isDirection(inner) ? " " : all));

export interface DirectedSegment {
  /** הטקסט להקראה. צלילים רגעיים מסומנים בפורמט של הספק */
  text: string;
  /** תיאור ההגשה באנגלית, או מחרוזת ריקה לסגנון הכללי */
  style: string;
  /** ההנחיה כפי שנכתבה, לתצוגה */
  name: string;
  eleven: string;
  tune?: Direction["tune"];
}

export interface FoundDirection { name: string; known: boolean; start: number; end: number }
export function listDirections(text: string): FoundDirection[] {
  return [...text.matchAll(PATTERN)].filter((m) => isDirection(m[1])).map((m) => ({ name: m[1].trim(), known: RESET.has(plain(m[1])) || !!lookup(m[1]), start: m.index!, end: m.index! + m[0].length }));
}

/** מפרק טקסט לקטעים. bursts קובע איך מסומן צליל רגעי בתוך הטקסט. */
export function parseDirections(text: string, bursts: "gemini" | "eleven" | "none" = "gemini"): DirectedSegment[] {
  const segments: DirectedSegment[] = [];
  let current: DirectedSegment = { text: "", style: "", name: "", eleven: "" }, at = 0;
  const mark = (d: Direction) => (bursts === "gemini" ? d.burst ?? "" : bursts === "eleven" ? `[${d.eleven}]` : d.group === "הפסקה" ? "..." : "");
  for (const found of listDirections(text)) {
    current.text += text.slice(at, found.start);
    at = found.end;
    const known = lookup(found.name);
    if (known && !known.style) { current.text += ` ${mark(known)} `; continue; }
    segments.push(current);
    // הנחיה חופשית שאינה ברשימה נשלחת כלשונה: Gemini ו-ElevenLabs מבינים תיאור בשפה טבעית.
    current = RESET.has(plain(found.name)) ? { text: "", style: "", name: "", eleven: "" }
      : { text: known?.burst && bursts === "gemini" ? `${known.burst} ` : "", style: known?.style ?? `deliver in this manner: ${found.name}`, name: found.name, eleven: known?.eleven ?? found.name, tune: known?.tune };
  }
  current.text += text.slice(at);
  segments.push(current);
  const tidy = segments.map((s) => ({ ...s, text: s.text.replace(/[ \t]{2,}/g, " ").replace(/ +([.,!?;:…])/g, "$1").trim() }));
  const spoken = (s: string) => /[\p{L}\p{N}]/u.test(s.replace(/<[^<>\n]{1,30}>/g, "").replace(PATTERN, ""));
  // קטע בלי מילים (למשל צחוק בסוף הטקסט) מצטרף לקטע שלפניו כדי שהצליל לא יאבד.
  return tidy.reduce<DirectedSegment[]>((out, s) => {
    if (spoken(s.text)) out.push(s);
    else if (out.length && s.text) out[out.length - 1] = { ...out[out.length - 1], text: `${out[out.length - 1].text} ${s.text}` };
    return out;
  }, []);
}
