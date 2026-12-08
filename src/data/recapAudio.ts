interface Part {
  audio: Float32Array;
  sampling_rate: number;
}

export function splitRecapForVoice(text: string): string[] {
  // Keep individual calls well beneath the voice model's token limit.
  const chunks: string[] = [];
  let part = '';
  for (const word of text.trim().split(/\s+/u)) {
    if (!word) continue;
    if (part && part.length + word.length + 1 > 170) { chunks.push(part); part = ''; }
    part += part ? ` ${word}` : word;
  }
  if (part) chunks.push(part);
  return chunks;
}

/** A normal mono PCM WAV, with source attribution in an optional INFO comment. */
export function recapWav(parts: Part[], source: string): Blob {
  const rate = parts[0]?.sampling_rate;
  if (!rate || !parts.length || parts.some(part => part.sampling_rate !== rate)) throw new Error('The voice did not return compatible audio.');
  const pause = Math.round(rate * 0.22);
  const samples = parts.reduce((count, part) => count + part.audio.length + pause, 0) - pause;
  if (samples <= 0 || samples > rate * 6 * 60) throw new Error('The audio was empty or too long. Try fewer excerpts.');
  const comment = new TextEncoder().encode(`Source in Study Forge: ${source}\0`);
  const padded = comment.length + (comment.length % 2);
  const infoSize = 4 + 8 + padded;
  const bytes = new ArrayBuffer(44 + samples * 2 + 8 + infoSize);
  const data = new DataView(bytes);
  const ascii = (start: number, text: string) => Array.from(text).forEach((letter, i) => data.setUint8(start + i, letter.charCodeAt(0)));
  ascii(0, 'RIFF'); data.setUint32(4, bytes.byteLength - 8, true); ascii(8, 'WAVE');
  ascii(12, 'fmt '); data.setUint32(16, 16, true); data.setUint16(20, 1, true); data.setUint16(22, 1, true);
  data.setUint32(24, rate, true); data.setUint32(28, rate * 2, true); data.setUint16(32, 2, true); data.setUint16(34, 16, true);
  ascii(36, 'data'); data.setUint32(40, samples * 2, true);
  let place = 44;
  for (const part of parts) {
    for (const sample of part.audio) {
      data.setInt16(place, Math.min(32767, Math.max(-32768, Math.round(sample * 32768))), true);
      place += 2;
    }
    place += pause * 2;
  }
  const info = 44 + samples * 2;
  ascii(info, 'LIST'); data.setUint32(info + 4, infoSize, true); ascii(info + 8, 'INFO'); ascii(info + 12, 'ICMT');
  data.setUint32(info + 16, comment.length, true); new Uint8Array(bytes, info + 20).set(comment);
  return new Blob([bytes], { type: 'audio/wav' });
}
