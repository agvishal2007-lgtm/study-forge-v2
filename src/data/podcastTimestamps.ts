import { formatStamp } from './momentRules.ts';
import { lectureSectionSource, recordingSourceTime, savedFileSource } from './readingCards.ts';
import type { TranscriptSegment } from './types';

export type PodcastTimestampResolver = (sourceStart: number) => { href: string; label: string } | null;
type Span = { start: number; end: number; atMs: number | null };

function transcriptLayout(segments: readonly TranscriptSegment[], layout: 'plain' | 'normalized' | 'paragraphs') {
  let text = '';
  const spans: Span[] = [];
  for (const segment of segments) {
    const words = layout === 'plain' ? segment.text
      : layout === 'normalized' ? segment.text.replace(/\s+/gu, ' ').trim()
      : segment.text.trim();
    if (!words && layout !== 'plain') continue;
    if (spans.length) text += layout === 'paragraphs' ? '\n\n' : ' ';
    const start = text.length;
    text += words;
    // The saved passage start is the smallest reliable time unit. Never estimate where in
    // the passage an excerpt was said, never assign the preceding time to a gap.
    const atMs = recordingSourceTime(segment.startMs);
    spans.push({ start, end: text.length, atMs: Number.isSafeInteger(segment.endMs) && atMs !== null && segment.endMs > atMs ? atMs : null });
  }
  return { text, spans };
}

/** Only attach times if the lesson text exactly reconstructs from its saved timed passages. */
export function podcastTimestampResolver(
  text: string,
  segments: readonly TranscriptSegment[],
  materialId: string,
  baseUrl: string,
  sectionId?: string,
): PodcastTimestampResolver | undefined {
  if (!text.trim() || !segments.length || !savedFileSource(`/files/${materialId}`)) return undefined;
  const formats = sectionId ? (['paragraphs'] as const) : (['plain', 'normalized'] as const);
  for (const format of formats) {
    const layout = transcriptLayout(segments, format);
    if (layout.text !== text || !layout.spans.some(span => span.atMs !== null)) continue;
    return sourceStart => {
      if (!Number.isSafeInteger(sourceStart) || sourceStart < 0) return null;
      const span = layout.spans.find(candidate => candidate.start <= sourceStart && sourceStart < candidate.end);
      if (span?.atMs === null || !span) return null;
      const route = sectionId ? lectureSectionSource(materialId, sectionId, span.atMs) : `/files/${materialId}?atMs=${span.atMs}`;
      if (!route) return null;
      const url = new URL(baseUrl);
      url.hash = route;
      return { href: url.href, label: `Open recording at ${formatStamp(span.atMs)} (passage start)` };
    };
  }
  return undefined;
}
