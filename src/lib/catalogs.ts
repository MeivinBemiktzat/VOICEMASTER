import type { VoiceOption, StyleOption } from "./types";

/**
 * הקולות המובנים של Gemini TTS לפי התיעוד הרשמי של Google.
 * שני מודלי Gemini 3.8 TTS חולקים את אותה ספריית קולות.
 * המגדר מאומת מול התיעוד הרשמי של Google Cloud (Chirp 3 HD).
 * הערך id נשלח ל-API; name ו-description מיועדים לתצוגה בעברית.
 */
export const voiceCatalog: VoiceOption[] = [
  { id: "Zephyr", name: "רחל", description: "בהיר", gender: "female" },
  { id: "Puck", name: "אהרון", description: "נמרץ", gender: "male" },
  { id: "Charon", name: "דן", description: "אינפורמטיבי", gender: "male" },
  { id: "Kore", name: "מרים", description: "תקיף", gender: "female" },
  { id: "Fenrir", name: "איתן", description: "נלהב", gender: "male" },
  { id: "Leda", name: "נועה", description: "צעיר", gender: "female" },
  { id: "Orus", name: "אורי", description: "תקיף", gender: "male" },
  { id: "Aoede", name: "מיכל", description: "קליל", gender: "female" },
  { id: "Callirrhoe", name: "יעל", description: "נינוח", gender: "female" },
  { id: "Autonoe", name: "תמר", description: "בהיר", gender: "female" },
  { id: "Enceladus", name: "אליהו", description: "נושם", gender: "male" },
  { id: "Iapetus", name: "שמואל", description: "ברור", gender: "male" },
  { id: "Umbriel", name: "משה", description: "נינוח", gender: "male" },
  { id: "Algieba", name: "דוד", description: "חלק", gender: "male" },
  { id: "Despina", name: "שרה", description: "חלק", gender: "female" },
  { id: "Erinome", name: "אביגיל", description: "ברור", gender: "female" },
  { id: "Algenib", name: "יצחק", description: "מחוספס", gender: "male" },
  { id: "Rasalgethi", name: "בנימין", description: "אינפורמטיבי", gender: "male" },
  { id: "Laomedeia", name: "שירה", description: "נמרץ", gender: "female" },
  { id: "Achernar", name: "לאה", description: "רך", gender: "female" },
  { id: "Alnilam", name: "שלמה", description: "תקיף", gender: "male" },
  { id: "Schedar", name: "יוסף", description: "מאוזן", gender: "male" },
  { id: "Gacrux", name: "רבקה", description: "בוגר", gender: "female" },
  { id: "Pulcherrima", name: "אסתר", description: "החלטי", gender: "female" },
  { id: "Achird", name: "נחום", description: "ידידותי", gender: "male" },
  { id: "Zubenelgenubi", name: "יהודה", description: "אגבי", gender: "male" },
  { id: "Vindemiatrix", name: "חנה", description: "עדין", gender: "female" },
  { id: "Sadachbia", name: "יונתן", description: "תוסס", gender: "male" },
  { id: "Sadaltager", name: "גדעון", description: "מלומד", gender: "male" },
  { id: "Sulafat", name: "דבורה", description: "חמים", gender: "female" },
];

/** הקטלוג הרשמי זהה לשני מודלי Gemini 3.8 TTS ולמודלי TTS קודמים המתועדים. */
export const voicesByTtsModel: Record<string, VoiceOption[]> = {
  "gemini-3.8-flash-tts": voiceCatalog,
  "gemini-3.8-flash-lite-tts": voiceCatalog,
  "gemini-3.1-flash-tts-preview": voiceCatalog,
  "gemini-2.5-pro-preview-tts": voiceCatalog,
};

export const styleCatalog: StyleOption[] = [

  { value: "natural", label: "טבעי", instruction: "natural, conversational" },
  { value: "broadcast", label: "שידור", instruction: "polished radio broadcast announcer" },
  { value: "cheerful", label: "שמח", instruction: "cheerful and friendly" },
  { value: "serious", label: "רציני", instruction: "serious and composed" },
  { value: "whisper", label: "לחישה", instruction: "whispering" },
  { value: "excited", label: "נרגש", instruction: "excited, high energy" },
  { value: "calm", label: "רגוע", instruction: "calm and relaxed, unhurried" },
  { value: "authoritative", label: "סמכותי", instruction: "authoritative and firm" },
  { value: "friendly", label: "ידידותי", instruction: "warm and friendly" },
  { value: "professional", label: "מקצועי", instruction: "professional and clear" },
  { value: "storytelling", label: "מספר סיפורים", instruction: "engaging storyteller, expressive pacing" },
  { value: "documentary", label: "דוקומנטרי", instruction: "measured documentary narration" },
  { value: "podcast", label: "פודקאסט", instruction: "casual podcast host" },
  { value: "commercial", label: "פרסומת", instruction: "upbeat commercial read" },
  { value: "dramatic", label: "דרמטי", instruction: "dramatic and intense" },
  { value: "warm", label: "חם", instruction: "warm and intimate" },
  { value: "confident", label: "ביטחון", instruction: "confident and assured" },
  { value: "gentle", label: "עדין", instruction: "gentle and soft" },
  { value: "energetic", label: "אנרגטי", instruction: "energetic and lively" },
  { value: "luxury", label: "יוקרתי", instruction: "elegant, refined, slow" },
  { value: "inspiring", label: "מעורר השראה", instruction: "inspiring and uplifting" },
  { value: "technical", label: "טכני", instruction: "precise and instructional" },
  { value: "shouting", label: "צעקה", instruction: "shouting" },
  { value: "terrified", label: "מבועת", instruction: "terrified, trembling" },
  { value: "sad", label: "עצוב", instruction: "sad and subdued" },
  { value: "angry", label: "כועס", instruction: "angry tone" },
  { value: "hopeful", label: "מלא תקווה", instruction: "hopeful and bright" },
  { value: "cinematic", label: "קולנועי", instruction: "epic cinematic trailer" },
  { value: "royal", label: "מלכותי", instruction: "stately and dignified" },
  { value: "motivational", label: "מוטיבציוני", instruction: "motivational and driving" },
];

/** הסגנונות שמותר ל"התאמת סגנון אוטומטית" לבחור מהם (כמו באתר המקורי) */
export const toneChoices =
  "natural, cheerful, serious, whisper, excited, calm, authoritative, friendly, professional, storytelling, shouting, terrified, sad, angry, hopeful";


export function getVoicesForTtsModel(model: string): VoiceOption[] {
  return voicesByTtsModel[model] || voiceCatalog;
}


/** מספר הקולות הייחודיים בקטלוג. */
export const uniqueVoiceCount = voiceCatalog.length;

/** חיפוש קולות לפי שם עברי, מזהה מקורי, סגנון, מגדר וגובה קול. */
export function searchVoices(voices: VoiceOption[], query: string, gender: "male" | "female" | "all" = "all"): VoiceOption[] {
  const q = query.trim().toLocaleLowerCase("he");
  return voices.filter((voice) => {
    // קולות ללא מגדר מאומת לא נכנסים לקבוצות הגבריות/נשיות.
    const genderMatches = gender === "all" || voice.gender === gender;
    if (!genderMatches) return false;
    if (!q) return true;
    return [voice.name, voice.description, voice.pitch || "", voice.id, voice.gender === "male" ? "גברי" : voice.gender === "female" ? "נשי" : "ניטרלי"]
      .join(" ").toLocaleLowerCase("he").includes(q);
  });
}


/** שמות עבריים יציבים וייחודיים. המזהה של Google נשמר לבקשת ה-TTS בלבד. */
export function localizeVoiceOptions(voices: VoiceOption[]): VoiceOption[] {
  const pools = {
    male: ["אברהם", "אפרים", "ברוך", "חיים", "יעקב", "ישראל", "מאיר", "מנחם", "נתן", "עמרם", "פנחס", "צבי", "ראובן", "שמעון", "שמחה", "אלעזר"],
    female: ["ברכה", "גילה", "הדס", "חיה", "טובה", "יהודית", "יוכבד", "מלכה", "נחמה", "עטרה", "פנינה", "ציפורה", "רות", "שושנה", "שפרה", "איילת"],
    neutral: ["קול ניטרלי"],
  };
  const counters = { male: 0, female: 0, neutral: 0 };
  const presets = new Map(voiceCatalog.map((voice) => [voice.id.toLowerCase(), voice]));
  return voices.map((voice) => {
    const preset = presets.get(voice.id.toLowerCase());
    if (preset) return { ...voice, name: preset.name, description: preset.description, gender: preset.gender };
    const gender = voice.gender || "neutral";
    const pool = pools[gender], index = counters[gender]++;
    const round = Math.floor(index / pool.length);
    return { ...voice, gender, name: pool[index % pool.length] + (round ? ` ${round + 1}` : "") };
  });
}

export const styleInstruction = (styles: StyleOption[], value: string): string => {
  const style = styles.find((item) => item.value === value);
  return style?.instruction || style?.label || value;
};
