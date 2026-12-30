import { useEffect, useMemo, useRef, useState } from "react";
import type { Track } from "../lib/types";
import { spokenWords, timeOfWord, unitWords, wordAt, wordTimes } from "../lib/audio/captions";
import { seekPlayer, usePlayhead } from "../lib/playhead";
import { usePrefs } from "../lib/prefs";
import Directed from "./Directed";

const estimated = new Map<string, number[]>(), MAX_SECONDS = 45 * 60;
export const hasSpeakers = (track: Pick<Track, "kind">) => track.kind === "podcast" || track.kind === "story";
/** זמני המילים של ההקלטה. להקלטות מלפני התכונה הזו הם מחושבים בהשמעה הראשונה. */
export function useTiming(track?: Track): number[] | null {
  const { captions } = usePrefs(), playing = usePlayhead((h) => !!track && h?.id === track.id), [, redraw] = useState(0), able = captions && !!track?.sourceText && ["narration", "podcast", "story"].includes(track!.kind);
  useEffect(() => {
    if (!able || !playing || !track || track.timing?.length || estimated.has(track.id) || (track.duration ?? 0) > MAX_SECONDS) return;
    let on = true;
    (async () => {
      const buffer = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(await track.blob.arrayBuffer()), text = track.sourceText!;
      estimated.set(track.id, wordTimes({ samples: buffer.getChannelData(0), sampleRate: buffer.sampleRate }, spokenWords(text, hasSpeakers(track)).flatMap((w) => unitWords(text.slice(w.start, w.end)))));
      if (on) redraw((n) => n + 1);
    })().catch(() => undefined);
    return () => { on = false; };
  }, [able, playing, track]);
  if (!able) return null;
  return track!.timing?.length ? track!.timing : estimated.get(track!.id) ?? null;
}

/** הטקסט של ההקלטה, עם הדגשה של המילה שנשמעת. לחיצה על מילה מעבירה את הנגן אליה. */
export function Captions({ track, always = false }: { track: Track; always?: boolean }) {
  const times = useTiming(track), text = track.sourceText ?? "", words = useMemo(() => spokenWords(text, hasSpeakers(track)), [text, track]);
  const live = usePlayhead((h) => h?.id === track.id && (h.playing || h.time > 0)), now = usePlayhead((h) => (times && h?.id === track.id ? wordAt(times, h.time, words.length) : -1)), box = useRef<HTMLDivElement>(null), mark = useRef<HTMLSpanElement>(null), word = words[now];
  useEffect(() => { const el = box.current, m = mark.current; if (el && m && (m.offsetTop < el.scrollTop || m.offsetTop + m.offsetHeight > el.scrollTop + el.clientHeight)) el.scrollTo({ top: Math.max(0, m.offsetTop - el.clientHeight * 0.3), behavior: "smooth" }); }, [now]);
  if (!text || !(always || (live && times))) return null;
  const jump = (e: React.MouseEvent) => {
    if (!times || getSelection()?.toString()) return;
    const at = (document as any).caretRangeFromPoint?.(e.clientX, e.clientY) as Range | null | undefined;
    if (!at || !box.current?.contains(at.startContainer)) return;
    const before = document.createRange(); before.selectNodeContents(box.current); before.setEnd(at.startContainer, at.startOffset);
    const offset = before.toString().length, index = words.findIndex((w) => w.end >= offset);
    if (index >= 0) seekPlayer(track.id, timeOfWord(times, index, words.length));
  };
  return (
    <div ref={box} data-testid="captions" onClick={jump} title={times ? "לחיצה על מילה מעבירה אליה את ההשמעה" : undefined} className={`scroll-thin relative mt-2 overflow-y-auto whitespace-pre-wrap rounded-lg bg-soft/80 p-3 text-ink ${always ? "max-h-56 text-sm leading-6" : "max-h-32 text-[15px] leading-7"} ${times ? "cursor-pointer" : ""}`}>
      {word ? <><Directed text={text.slice(0, word.start)} /><span ref={mark} className="spoken-now">{text.slice(word.start, word.end)}</span><Directed text={text.slice(word.end)} /></> : <Directed text={text} />}
    </div>
  );
}
