import { getLevel } from './schoolLevel';

/** The browser's own speech in and out. Nothing here is stored or sent by Study Forge itself. */
type Recognition = {
  lang: string; interimResults: boolean; maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void; abort(): void;
};
type RecognitionWindow = { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };

const recognition = () => {
  const host = globalThis as RecognitionWindow;
  return host.SpeechRecognition ?? host.webkitSpeechRecognition;
};
export const canListen = () => Boolean(recognition());

let speaking = 0;

export function hush() {
  speaking++;
  globalThis.speechSynthesis?.cancel();
}

/** Calls `done` once the words have been spoken, unless something newer interrupts. */
export function say(text: string, done?: () => void) {
  hush();
  const turn = speaking;
  const speech = globalThis.speechSynthesis;
  let finished = false;
  const finish = () => {
    if (finished || turn !== speaking) return;
    finished = true;
    done?.();
  };
  if (!speech || typeof SpeechSynthesisUtterance === 'undefined') { finish(); return; }
  const words = new SpeechSynthesisUtterance(text.replace(/_{3,}/gu, 'blank'));
  words.lang = 'en-US';
  // Younger students get a slower voice.
  const level = getLevel();
  words.rate = level === 'elementary' ? 0.8 : level === 'middle' ? 0.9 : 1;
  words.onend = finish;
  words.onerror = finish;
  speech.speak(words);
  // Some browsers never report the end; don't leave the conversation waiting forever.
  setTimeout(finish, 4000 + text.length * 120);
}

/** Listens for one spoken turn. Returns a function that cancels it silently. */
export function listen(heard: (text: string) => void, failed: (message: string) => void): () => void {
  const Engine = recognition();
  if (!Engine) { failed('This browser can’t turn speech into text. Type your answer instead.'); return () => {}; }
  let over = false;
  const engine = new Engine();
  engine.lang = 'en-US';
  engine.interimResults = false;
  engine.maxAlternatives = 1;
  const end = (message: string) => { if (!over) { over = true; failed(message); } };
  engine.onresult = event => {
    const text = event.results[0]?.[0]?.transcript.trim();
    if (!over && text) { over = true; heard(text); }
  };
  engine.onerror = event => end(event.error === 'not-allowed' || event.error === 'service-not-allowed'
    ? 'The microphone isn’t allowed. Allow it in your browser, or type instead.'
    : 'I didn’t catch that. Tap the mic to try again, or type instead.');
  engine.onend = () => end('I didn’t catch that. Tap the mic to try again, or type instead.');
  try { engine.start(); } catch { end('The microphone couldn’t start. Type instead.'); }
  return () => { over = true; engine.abort(); };
}

export const micNotice = 'The mic is optional. Your browser may send your voice to its maker (such as Apple or Google) to turn it into text.';
