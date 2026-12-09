import { downloadZip } from 'client-zip';
import type { Transcript } from './types';

const compact = (text: string) => text.trim().replace(/\s+/gu, ' ');
export function completeTimedPassages(transcript: Pick<Transcript, 'text' | 'segments'>) {
  const groups = transcript.segments;
  if (!groups?.length || compact(groups.map(group => group.text).join(' ')) !== compact(transcript.text)) return null;
  return groups.every((group, at) => Number.isSafeInteger(group.startMs) && Number.isSafeInteger(group.endMs)
    && group.startMs >= 0 && group.endMs > group.startMs && (at === 0 || group.startMs >= groups[at - 1].startMs)
    && Boolean(group.text.trim())) ? groups : null;
}

const clock = (ms: number) => {
  const seconds = Math.floor(ms / 1000);
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
};
const vttTime = (ms: number) => `${clock(ms)}.${String(ms % 1000).padStart(3, '0')}`;
const xml = (value: string) => value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/gu, '').replace(/[&<>"']/gu, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]!));
const markdown = (value: string) => value.replace(/[\\`*_{}\[\]<>()#!+|~&]/gu, c => '\\' + c).replace(/^([-\d][.)]?)(?= )/gmu, '\\$1');
export type Format = 'txt' | 'md' | 'docx' | 'vtt' | 'pdf';

export function exportName(recording: string, format: Format) {
  const base = recording.replace(/\.[a-z\d]{1,8}$/iu, '').replace(/[\\/:*?"<>|\u0000-\u001F]/gu, '_').trim();
  return `${base || 'Lecture'} - Transcript.${format}`;
}

function lines(transcript: Pick<Transcript, 'text' | 'segments'>) {
  return completeTimedPassages(transcript)?.map(segment => `[${clock(segment.startMs)}] ${segment.text}`) ?? [transcript.text];
}
export async function transcriptFile(title: string, transcript: Pick<Transcript, 'text' | 'segments'>, format: Exclude<Format, 'pdf'>) {
  if (format === 'vtt') {
    const timed = completeTimedPassages(transcript);
    if (!timed) throw new Error('This transcript does not have complete timestamps.');
    const cues = timed.map(segment => `${vttTime(segment.startMs)} --> ${vttTime(segment.endMs)}\n${xml(segment.text).replace(/\r\n?|\n/g, ' ')}`);
    return new Blob(['WEBVTT\n\n', cues.join('\n\n'), '\n'], { type: 'text/vtt;charset=utf-8' });
  }
  const content = lines(transcript);
  if (format === 'txt') return new Blob([title, '\n\n', content.join('\n\n'), '\n'], { type: 'text/plain;charset=utf-8' });
  if (format === 'md') return new Blob(['# ', markdown(title.replace(/[\r\n]/g, ' ')), '\n\n', content.map(markdown).join('\n\n'), '\n'], { type: 'text/markdown;charset=utf-8' });
  const header = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const markup = [
    `<w:p><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${xml(title)}</w:t></w:r></w:p>`,
    ...content.flatMap(line => line.split(/\r\n?|\n/g).map(para => `<w:p><w:r><w:t xml:space="preserve">${xml(para)}</w:t></w:r></w:p>`)),
  ].join('');
  const zip = await downloadZip([
    { name: '[Content_Types].xml', input: header + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>' },
    { name: '_rels/.rels', input: header + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
    { name: 'word/document.xml', input: header + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + markup + '</w:body></w:document>' },
  ]).blob();
  return new Blob([zip], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

export function transcriptPrintText(transcript: Pick<Transcript, 'text' | 'segments'>) { return lines(transcript).join('\n\n'); }

export function downloadTranscript(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
