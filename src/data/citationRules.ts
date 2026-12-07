import { isValidDate } from './plannerRules.ts';

export type CitationStyle = 'apa' | 'mla' | 'chicago';
export type CitationSource = 'book' | 'web';

export const CITATION_STYLE_NAMES = {
  apa: 'APA 7',
  mla: 'MLA 9',
  chicago: 'Chicago 18 (bibliography)',
} satisfies Record<CitationStyle, string>;

export interface CitationFields {
  title: string;
  authors: string;
  publication: string;
  edition: string;
  publisher: string;
  site: string;
  url: string;
  accessed: string;
}

export interface CitationPart { text: string; italic?: boolean }
type CitationResult = { parts: CitationPart[] } | { problem: string };
const textPart = (text: string): CitationPart => ({ text });
const italic = (text: string): CitationPart => ({ text, italic: true });

const sentence = (text: string): string => text ? `${text}${/[.!?]$/.test(text) ? '' : '.'} ` : '';
const sameName = (first: string, second: string) => first.toLowerCase() === second.toLowerCase();
const months = 'January February March April May June July August September October November December'.split(' ');
const mlaMonths = ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.'];

function validPublication(date: string) {
  if (!/^[1-9]\d{3}(?:-\d{2}(?:-\d{2})?)?$/.test(date)) return false;
  return isValidDate(date.length === 4 ? `${date}-01-01` : date.length === 7 ? `${date}-01` : date);
}

function formatDate(date: string, style: CitationStyle): string {
  const [year, month, day] = date.split('-');
  if (!month) return year;
  const name = months[Number(month) - 1];
  if (style === 'apa') return `${year}, ${name}${day ? ` ${Number(day)}` : ''}`;
  if (style === 'mla') return `${day ? `${Number(day)} ` : ''}${mlaMonths[Number(month) - 1]} ${year}`;
  return `${name}${day ? ` ${Number(day)},` : ''} ${year}`;
}

function formatAuthors(input: string, style: CitationStyle): string {
  const entries = input.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const authors = entries.map((entry, index) => {
    const comma = entry.indexOf(',');
    if (comma < 0) return entry;
    const family = entry.slice(0, comma).trim();
    const given = entry.slice(comma + 1).trim();
    if (!given || !family) return given || family;
    if (style === 'apa') {
      const initials = given.split(/\s+/).map((word) => word.split('-').map((name) => name ? `${[...name][0]}.` : '').join('-')).join(' ');
      return `${family}, ${initials}`;
    }
    return index === 0 ? `${family}, ${given}` : `${given} ${family}`;
  }).filter(Boolean);
  if (authors.length <= 1) return authors[0] ?? '';
  if (style === 'mla' && authors.length > 2) return `${authors[0]}, et al.`;
  if (style === 'chicago' && authors.length > 6) return `${authors.slice(0, 3).join(', ')}, et al.`;
  if (style === 'apa' && authors.length > 20) return `${authors.slice(0, 19).join(', ')}, … ${authors.at(-1)}`;
  const and = style === 'apa' ? '&' : 'and';
  return `${authors.slice(0, -1).join(', ')}, ${and} ${authors.at(-1)}`;
}

export function buildCitation(style: CitationStyle, source: CitationSource, fields: CitationFields): CitationResult {
  const title = fields.title.trim();
  const isBook = source === 'book';
  const publication = fields.publication.trim();
  const publisher = fields.publisher.trim();
  const site = isBook ? '' : fields.site.trim();
  const edition = isBook ? fields.edition.trim() : '';
  const accessed = isBook ? '' : fields.accessed.trim();
  const url = fields.url.trim();

  if (!title) return { problem: 'Enter the title of the source.' };
  if (publication && (!validPublication(publication) || (isBook && publication.length !== 4))) {
    return { problem: isBook ? 'Enter a four-digit publication year.' : 'Enter the publication date as YYYY, YYYY-MM, or YYYY-MM-DD.' };
  }
  if (!isBook && (!site || !url)) return { problem: 'Enter the website name and the link to the specific page.' };
  if (url && (!/^https?:\/\//i.test(url) || !URL.canParse(url) || /\s/.test(url))) {
    return { problem: 'Enter a full link beginning with https:// or http://.' };
  }
  if (accessed && !isValidDate(accessed)) return { problem: 'Enter the date you accessed the page.' };
  if (style === 'chicago' && !isBook && !publication && !accessed) {
    return { problem: 'Enter the date you accessed this undated web page for Chicago style.' };
  }
  if (isBook && !publisher) return { problem: 'Enter the publisher as it appears in the book.' };

  const author = formatAuthors(fields.authors, style);
  const date = publication ? formatDate(publication, style) : '';
  const access = accessed ? formatDate(accessed, style === 'apa' ? 'chicago' : style) : '';
  const quotedTitle = `“${sentence(title).trim()}” `;
  if (style === 'apa') {
    const when = `(${date || 'n.d.'}). `;
    const imprint = isBook ? publisher : site;
    const titleEnd = edition ? ` (${edition}). ` : /[.!?]$/.test(title) ? ' ' : '. ';
    return { parts: [
      textPart(author ? sentence(author) + when : ''),
      italic(title),
      textPart(titleEnd + (author ? '' : when) + (sameName(author, imprint) ? '' : sentence(imprint))
        + (access ? `Retrieved ${access}, from ` : '') + url),
    ] };
  }
  if (style === 'mla') {
    const location = url.replace(/^https?:\/\/(?!doi\.org\/)/i, '');
    const creditedAuthor = sameName(author, publisher || site) ? '' : author;
    const details = [edition, publisher && !sameName(publisher, site) ? publisher : '', date, location].filter(Boolean).join(', ');
    return { parts: [
      textPart(sentence(creditedAuthor)),
      isBook ? italic(title) : textPart(quotedTitle),
      ...(isBook ? [textPart(/[.!?]$/.test(title) ? ' ' : '. ')] : [italic(site), textPart(details ? ', ' : '. ')]),
      textPart(sentence(details) + (access ? `Accessed ${access}.` : '')),
    ] };
  }
  const imprint = isBook
    ? sentence([publisher, date || 'n.d.'].join(', '))
    : sentence(sameName(author, site) ? '' : site) + sentence(publisher && !sameName(publisher, site) ? publisher : '')
      + sentence(date || `Accessed ${access}`);
  return { parts: [
    textPart(sentence(author)),
    isBook ? italic(title) : textPart(quotedTitle),
    textPart((isBook ? (/[.!?]$/.test(title) ? ' ' : '. ') : '') + sentence(edition) + imprint + (url ? sentence(url) : '')),
  ] };
}
