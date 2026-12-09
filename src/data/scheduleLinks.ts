import { EMPTY_DETAILS, meetingProvider, type EventDetails } from './eventDetails.ts';

/** A pasted join link only. Don't infer a URL from a meeting ID or accept credentials in a URL. */
export function cleanMeetingUrl(raw: string): string {
  const value = raw.trim();
  if (!value || value.length > 2500 || /\s/.test(value)) return '';
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password ? parsed.href : '';
  } catch { return ''; }
}

/** Syllabi can contain many unrelated links. Offer known joins or links explicitly labeled online. */
export function meetingLinksIn(text: string): string[] {
  const links = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const labeled = /\b(?:meeting link|join link|online class|virtual classroom|zoom link|google meet|teams meeting)\s*[:;–—-]/i.test(line);
    for (const match of line.matchAll(/https:\/\/[^\s<>"')\]]+/gi)) {
      const url = cleanMeetingUrl(match[0].replace(/[.,;]+$/, ''));
      if (url && (meetingProvider(url) || labeled)) links.add(url);
      if (links.size >= 20) return [...links];
    }
  }
  return [...links];
}

export function withMeetingLink(details: EventDetails | undefined, place: string, raw: string): EventDetails {
  const url = cleanMeetingUrl(raw);
  return {
    ...(details ?? EMPTY_DETAILS),
    place,
    meeting: url ? { url, provider: meetingProvider(url) ?? 'other', extras: [] } : null,
  };
}

const LINK_ROW = /^StudyForge meeting link: https:\/\/\S+$/;
export function withGoogleMeetingLink(description: string, url: string): string {
  const link = cleanMeetingUrl(url);
  const lines = description.split(/\r?\n/);
  const index = lines.findIndex(line => LINK_ROW.test(line));
  if (index < 0) return !link ? description : description + (description ? '\n\n' : '') + 'StudyForge meeting link: ' + link;
  if (link) lines[index] = 'StudyForge meeting link: ' + link;
  else {
    lines.splice(index, 1);
    if (index === lines.length && lines.at(-1) === '') lines.pop();
  }
  return lines.join('\n');
}
