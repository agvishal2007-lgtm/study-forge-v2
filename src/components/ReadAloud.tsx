import { useEffect, useRef, useState } from 'react';

function speechChunks(text: string): string[] {
  const chunks: string[] = [];
  let current = '';
  for (const word of text.trim().split(/\s+/)) {
    if (current.length + word.length > 220 && current) { chunks.push(current.trim()); current = ''; }
    current += `${word} `;
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

export function ReadAloud({ text, startLabel = 'Read aloud', stopLabel = 'Stop reading', showUnavailable = false, onStart }: {
  text: string; startLabel?: string; stopLabel?: string; showUnavailable?: boolean; onStart?: () => void;
}) {
  const speech = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
  const token = useRef(0);
  const own = useRef(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    speech?.getVoices();
    setReading(false);
    setError('');
    return () => {
      token.current++;
      if (own.current) { own.current = false; speech?.cancel(); }
    };
  }, [speech, text]);

  if (!text.trim()) return null;
  if (!speech || typeof SpeechSynthesisUtterance === 'undefined') {
    return showUnavailable ? <span className="muted small">This browser does not support playback. You can still download the text.</span> : null;
  }
  const start = () => {
    const local = speech.getVoices().filter((voice) => voice.localService);
    const voiceChoice = local.find((voice) => voice.default) ?? local.find((voice) => voice.lang.toLowerCase().startsWith('en')) ?? local[0];
    if (!voiceChoice) {
      setError('Read aloud needs an installed browser voice.');
      return;
    }
    onStart?.();
    const run = ++token.current;
    const chunks = speechChunks(text);
    speech.cancel();
    own.current = true;
    setReading(true);
    setError('');
    const say = (index: number) => {
      if (token.current !== run) return;
      if (index >= chunks.length) { own.current = false; setReading(false); return; }
      const voice = new SpeechSynthesisUtterance(chunks[index]);
      voice.voice = voiceChoice;
      voice.onend = () => say(index + 1);
      voice.onerror = (event) => {
        if (token.current !== run) return;
        own.current = false;
        setReading(false);
        if (event.error !== 'canceled' && event.error !== 'interrupted') setError('Read aloud is unavailable for this browser voice.');
      };
      speech.speak(voice);
    };
    say(0);
  };
  return (
    <>
      <button type="button" className="button quiet" onClick={reading ? () => {
        token.current++;
        own.current = false;
        speech.cancel();
        setReading(false);
      } : start}>{reading ? stopLabel : startLabel}</button>
      {error && <span role="status" className="error">{error}</span>}
    </>
  );
}
