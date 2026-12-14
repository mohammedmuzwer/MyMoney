// Asking Ask My Money by voice and hearing the answer, with the browser's own
// speech tools. Answers are read out only by voices on the device itself, so
// what's said about your money never leaves it. Turning speech into text is
// the browser's: on the device where it can be (newer Chrome, once its
// language pack is in), otherwise by its speech service (Apple's or Google's).

import type { Answer } from "./ask";

/** Indian English: understands lakh, crore and rupees. */
export const VOICE_LANG = "en-IN";

type Alternative = { transcript: string };
type RecognitionResult = { isFinal: boolean; length: number; [i: number]: Alternative };
type RecognitionEvent = { results: { length: number; [i: number]: RecognitionResult } };
interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  processLocally?: boolean;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
interface RecognitionClass {
  new (): Recognition;
  available?: (o: { langs: string[]; processLocally: boolean }) => Promise<string>;
}

const recognitionClass = (): RecognitionClass | undefined => {
  if (typeof window === "undefined") return undefined;
  const w = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};

/** Whether this browser can listen at all. */
export const canListen = () => !!recognitionClass();

/** Whether this browser can turn speech into text without sending it anywhere. */
export async function listensOnDevice(): Promise<boolean> {
  const C = recognitionClass();
  if (typeof C?.available !== "function") return false;
  try {
    return (await C.available({ langs: [VOICE_LANG], processLocally: true })) === "available";
  } catch {
    return false;
  }
}

export type Listening = { stop: () => void; cancel: () => void };

/**
 * Listens for one question. `onText` gets the words as they come; `onEnd` the
 * whole of it once you stop talking, or why it didn't work. Null when the
 * browser can't listen or won't start.
 */
export function listen(o: { onDevice: boolean; onText: (text: string) => void; onEnd: (text: string, error?: string) => void }): Listening | null {
  const C = recognitionClass();
  if (!C) return null;
  const r = new C();
  r.lang = VOICE_LANG;
  r.interimResults = true;
  r.continuous = false;
  r.maxAlternatives = 1;
  if (o.onDevice) r.processLocally = true;
  let text = "";
  let error: string | undefined;
  let done = false;
  r.onresult = (e) => {
    let s = "";
    for (let i = 0; i < e.results.length; i++) s += e.results[i][0]?.transcript ?? "";
    text = s.replace(/\s+/g, " ").trim();
    o.onText(text);
  };
  r.onerror = (e) => {
    error = e.error;
  };
  r.onend = () => {
    if (done) return;
    done = true;
    o.onEnd(text, error);
  };
  try {
    r.start();
  } catch {
    return null;
  }
  return {
    stop: () => r.stop(),
    cancel: () => {
      done = true;
      r.abort();
    },
  };
}

/** What to tell you when listening didn't work. Null when you stopped it yourself. */
export function voiceTrouble(error: string | undefined, heard: string): string | null {
  if (!error) return heard ? null : "Didn't catch that. Tap the mic and try again.";
  switch (error) {
    case "aborted":
      return null;
    case "no-speech":
      return "Didn't catch that. Tap the mic and try again.";
    case "not-allowed":
    case "service-not-allowed":
      return "The microphone isn't allowed for My Money. Allow it in your browser's settings, or use your keyboard's mic.";
    case "audio-capture":
      return "No microphone found.";
    case "network":
      return "Asking by voice needs the internet here. Type it, or use your keyboard's mic.";
    case "language-not-supported":
      return "Voice in English (India) isn't available on this device. Use your keyboard's mic instead.";
    default:
      return "Voice didn't work just then. Try again, or type it.";
  }
}

// ─── Reading answers out ───

const synth = () => (typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null);

/** A voice on the device itself, Indian English first. Never one that sends the words away. */
export function localVoice(): SpeechSynthesisVoice | null {
  const s = synth();
  if (!s) return null;
  const local = s.getVoices().filter((v) => v.localService);
  const lang = (v: SpeechSynthesisVoice) => v.lang.replace("_", "-").toLowerCase();
  return local.find((v) => lang(v) === "en-in") ?? local.find((v) => lang(v).startsWith("en")) ?? null;
}

/** Calls back when the device's voices are in (they load late in some browsers). Returns the unsubscribe. */
export function onVoices(cb: () => void): () => void {
  const s = synth();
  if (!s) return () => {};
  s.addEventListener("voiceschanged", cb);
  return () => s.removeEventListener("voiceschanged", cb);
}

/** Reads `text` out with a voice on the device. False when there's none to use. */
export function speak(text: string, onEnd?: () => void): boolean {
  const s = synth();
  const voice = localVoice();
  if (!s || !voice) return false;
  s.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.voice = voice;
  u.lang = voice.lang;
  u.onend = () => onEnd?.();
  u.onerror = () => onEnd?.();
  s.speak(u);
  return true;
}

export function stopSpeaking() {
  synth()?.cancel();
}

/** iPhones only talk after a tap: a silent word spoken from the tap lets the answer be read out once it's ready. */
export function wakeSpeech() {
  const s = synth();
  if (!s || !localVoice()) return;
  const u = new SpeechSynthesisUtterance(" ");
  u.volume = 0;
  s.speak(u);
}

const trimmed = (n: number) => String(Math.round(n * 100) / 100);

/** An amount as it's said: "1.5 lakh rupees", "12500 rupees". */
const spokenRupees = (n: number) => (n >= 1e7 ? `${trimmed(n / 1e7)} crore rupees` : n >= 1e5 ? `${trimmed(n / 1e5)} lakh rupees` : `${Math.round(n)} rupees`);

/** Text put the way it reads aloud: amounts in lakh and rupees, "Oct–Nov" as "Oct to Nov", no symbols. */
export function forSpeech(s: string): string {
  return s
    .replace(/[−-]₹\s?([\d,]+(?:\.\d+)?)/g, (_, n: string) => `minus ${spokenRupees(Number(n.replace(/,/g, "")))}`)
    .replace(/₹\s?([\d,]+(?:\.\d+)?)/g, (_, n: string) => spokenRupees(Number(n.replace(/,/g, ""))))
    .replace(/(\w)\s?–\s?(\w)/g, "$1 to $2")
    .replace(/[“”"]/g, "")
    .replace(/\s·\s/g, ", ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The answer as it's read out: what it says, the first line under it and up to three points. */
export function spokenAnswer(a: Answer): string {
  const parts = [a.text];
  const first = a.note?.split(/(?<=[.!?])\s+/)[0];
  if (first) parts.push(first);
  for (const p of (a.points ?? []).slice(0, 3)) parts.push(p.text);
  return forSpeech(parts.join(" "));
}
