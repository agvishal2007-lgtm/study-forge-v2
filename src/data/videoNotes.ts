import { formatStamp } from './momentRules.ts';

export type VideoSource = { provider: 'YouTube' | 'Vimeo'; id: string; seconds: number };
const MAX_SECONDS = 24 * 60 * 60 - 1;
const youtubeId = /^[a-zA-Z0-9_-]{11}$/;
const vimeoId = /^\d{1,15}$/;

const acceptedSeconds = (value: number) => Number.isSafeInteger(value) && value >= 0 && value <= MAX_SECONDS ? value : null;

export function parseVideoTime(input: string): number | null {
  const value = input.trim().toLowerCase();
  if (/^\d{1,6}$/.test(value)) return acceptedSeconds(Number(value));
  if (/^\d{1,3}:\d{2}(?::\d{2})?$/.test(value)) {
    const parts = value.split(':').map(Number);
    if (parts.slice(1).some(part => part >= 60)) return null;
    return acceptedSeconds(parts.reduce((seconds, part) => seconds * 60 + part, 0));
  }
  if (!value) return null;
  const time = value.match(/^(?:(\d{1,3})h)?(?:(\d{1,4})m)?(?:(\d{1,5})s)?$/);
  return time ? acceptedSeconds(Number(time[1] || 0) * 3600 + Number(time[2] || 0) * 60 + Number(time[3] || 0)) : null;
}

/** Accept only known watch links. This never fetches, embeds, or checks access to the video. */
export function parseVideoSource(input: string): VideoSource | null {
  if (input.length > 2048) return null;
  try {
    const url = new URL(input.trim());
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    const host = url.hostname;
    const parts = url.pathname.split('/').filter(Boolean);
    const fragment = new URLSearchParams(url.hash.slice(1));
    const seconds = parseVideoTime(url.searchParams.get('t') ?? url.searchParams.get('start') ?? fragment.get('t') ?? '') ?? 0;
    if (host === 'youtu.be' || ['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(host)) {
      const id = host === 'youtu.be' && parts.length === 1 ? parts[0]
        : host !== 'youtu.be' && url.pathname === '/watch' ? url.searchParams.get('v') ?? ''
          : host !== 'youtu.be' && parts.length === 2 && ['live', 'shorts', 'embed'].includes(parts[0]) ? parts[1] : '';
      return youtubeId.test(id) ? { provider: 'YouTube', id, seconds } : null;
    }
    if (!['vimeo.com', 'www.vimeo.com', 'player.vimeo.com'].includes(host) || url.searchParams.has('h') || fragment.has('h')) return null;
    const id = host === 'player.vimeo.com' && parts.length === 2 && parts[0] === 'video' ? parts[1]
      : host !== 'player.vimeo.com' && parts.length === 1 ? parts[0] : '';
    return vimeoId.test(id) ? { provider: 'Vimeo', id, seconds } : null;
  } catch { return null; }
}

export function videoMomentUrl(source: VideoSource, seconds = source.seconds): string {
  const safeTime = acceptedSeconds(seconds) ?? 0;
  if (source.provider === 'YouTube') {
    const url = new URL('https://www.youtube.com/watch');
    url.searchParams.set('v', source.id);
    if (safeTime > 0) url.searchParams.set('t', `${safeTime}s`);
    return url.href;
  }
  return `https://vimeo.com/${source.id}${safeTime > 0 ? `#t=${safeTime}s` : ''}`;
}

const videoHeader = /^Lecture video: (https:\/\/[^\s]+)$/;
const momentLine = /^Video moment ([\d:]+):\s+(.+)$/i;
export const videoMomentLine = (seconds: number, text: string) => `Video moment ${formatStamp(seconds * 1000)}: ${text.trim().replace(/\s+/g, ' ')}`;
export const videoNoteBody = (source: VideoSource, seconds: number, text: string) =>
  `Lecture video: ${videoMomentUrl(source, 0)}\n\n${videoMomentLine(seconds, text)}`;

export function readVideoNote(body: string) {
  const lines = body.split(/\r?\n/);
  const source = parseVideoSource(videoHeader.exec(lines[0])?.[1] ?? '');
  if (!source) return null;
  const moments = lines.slice(1).flatMap((line, index) => {
    const match = momentLine.exec(line);
    const seconds = match ? parseVideoTime(match[1]) : null;
    return match && seconds !== null ? [{ seconds, text: match[2].trim(), index }] : [];
  }).sort((a, b) => a.seconds - b.seconds || a.index - b.index);
  return { source, moments };
}

/** Derived study materials use what the student wrote, not a URL or an invented transcript. */
export function videoStudyText(body: string): string {
  if (!readVideoNote(body)) return body;
  return body.split(/\r?\n/).slice(1).map(line => momentLine.exec(line)?.[2] ?? line).join('\n').trim();
}

/** Portable timestamps link directly to the video; no backup bundle or app sign-in required. */
export function videoNotesMarkdown(title: string, body: string): string {
  const video = readVideoNote(body);
  if (!video) return '';
  const other = body.split(/\r?\n/).slice(1).filter(line => !momentLine.test(line)).join('\n').trim();
  return [
    '# ' + (title.trim().replace(/\s+/g, ' ') || 'Video notes'),
    '',
    `[Open video on ${video.source.provider}](${videoMomentUrl(video.source, 0)})`,
    '',
    ...video.moments.map(mark => `- [${formatStamp(mark.seconds * 1000)}](${videoMomentUrl(video.source, mark.seconds)}): ${mark.text}`),
    ...(other ? ['', '## Other notes', '', other] : []),
    '',
  ].join('\n');
}
