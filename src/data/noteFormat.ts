/**
 * Notes stay plain text with a few simple marks, such as **bold** and "- " for a list. That keeps
 * them readable anywhere, keeps saving online simple, and leaves every existing note as it is.
 * Nothing here produces HTML, so a note can never run code on the site. This file only calculates.
 */
export type Inline = { text: string; bold?: boolean; italic?: boolean; math?: boolean };
export type Block =
  | { type: 'heading'; level: 1 | 2 | 3; inline: Inline[] }
  /** How far in each item sits, kept only when at least one is moved in. */
  | { type: 'bullets'; items: Inline[][]; depths?: number[] }
  | { type: 'numbers'; items: Inline[][]; depths?: number[] }
  | { type: 'checks'; items: { done: boolean; inline: Inline[] }[] }
  | { type: 'paragraph'; lines: Inline[][] };

export function parseInline(text: string): Inline[] {
  const parts: Inline[] = [];
  // $...$ is an equation, written the usual LaTeX way. A lone $ (like a price) stays as text.
  const pattern = /\$(?=\S)([^$\n]+?)(?<=\S)\$|\*\*(?=\S)(.+?)(?<=\S)\*\*|\*(?=[^\s*])([^*]+?)(?<=\S)\*/g;
  let at = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > at) parts.push({ text: text.slice(at, match.index) });
    if (match[1] !== undefined) parts.push({ text: match[1], math: true });
    else if (match[2] !== undefined) parts.push({ text: match[2], bold: true });
    else parts.push({ text: match[3], italic: true });
    at = match.index + match[0].length;
  }
  if (at < text.length) parts.push({ text: text.slice(at) });
  return parts;
}

const INDENT = '  ';
/** Two spaces, or one tab, is one step in. */
const depthOf = (line: string) => Math.min(4, Math.floor((/^\s*/.exec(line)?.[0] ?? '').replace(/\t/g, INDENT).length / INDENT.length));

export function parseNote(text: string): Block[] {
  const blocks: Block[] = [];
  const last = () => blocks[blocks.length - 1];
  const addItem = (type: 'bullets' | 'numbers', line: string, words: string) => {
    const previous = last();
    const list = previous?.type === type ? previous : { type, items: [] as Inline[][] } as Extract<Block, { type: 'bullets' | 'numbers' }>;
    if (list !== previous) blocks.push(list);
    const depth = depthOf(line);
    if (depth || list.depths) list.depths = [...(list.depths ?? list.items.map(() => 0)), depth];
    list.items.push(parseInline(words));
  };
  for (const line of text.split('\n')) {
    const heading = line.match(/^(#{1,3}) +(.+)$/);
    const check = line.match(/^\s*- \[( |x|X)\] +(.*)$/);
    const bullet = line.match(/^\s*[-•] +(.*)$/);
    const number = line.match(/^\s*\d+\. +(.*)$/);
    if (heading) blocks.push({ type: 'heading', level: heading[1].length as 1 | 2 | 3, inline: parseInline(heading[2]) });
    else if (check) {
      const item = { done: check[1] !== ' ', inline: parseInline(check[2]) };
      const previous = last();
      if (previous?.type === 'checks') previous.items.push(item);
      else blocks.push({ type: 'checks', items: [item] });
    } else if (bullet) {
      addItem('bullets', line, bullet[1]);
    } else if (number) {
      addItem('numbers', line, number[1]);
    } else if (!line.trim()) {
      blocks.push({ type: 'paragraph', lines: [] });
    } else {
      const previous = last();
      if (previous?.type === 'paragraph' && previous.lines.length > 0) previous.lines.push(parseInline(line));
      else blocks.push({ type: 'paragraph', lines: [parseInline(line)] });
    }
  }
  return blocks.filter((block) => block.type !== 'paragraph' || block.lines.length > 0);
}

/** A note's words without its marks, for showing in search results. */
export const plainNote = (text: string) => text.split('\n')
  .map((line) => parseInline(line.replace(/^(#{1,3} +|\s*- \[[ xX]\] +|\s*[-•] +|\s*\d+\. +)/, '')).map((part) => part.text).join(''))
  .join('\n');

export type FormatKind = 'bold' | 'italic' | 'math' | 'heading' | 'bullet' | 'number' | 'check';

export interface FormatEdit {
  from: number;
  to: number;
  insert: string;
  selectionStart: number;
  selectionEnd: number;
}

const LINE_MARK: Record<'heading' | 'bullet' | 'number' | 'check', RegExp> = {
  heading: /^## /,
  bullet: /^(- (?!\[)|• )/,
  number: /^\d+\. /,
  check: /^- \[[ xX]\] /,
};

/** Says what to change for a toolbar press. Pressing it again on marked text takes the mark off. */
export function formatEdit(text: string, start: number, end: number, kind: FormatKind): FormatEdit {
  if (kind === 'math') {
    // Wraps the chosen text as an equation, or starts an empty one with the cursor inside.
    const chosen = text.slice(start, end);
    if (text[start - 1] === '$' && text[end] === '$') return { from: start - 1, to: end + 1, insert: chosen, selectionStart: start - 1, selectionEnd: end - 1 };
    const body = chosen || 'x^2';
    return { from: start, to: end, insert: `$${body}$`, selectionStart: start + 1, selectionEnd: start + 1 + body.length };
  }
  if (kind === 'bold' || kind === 'italic') {
    const mark = kind === 'bold' ? '**' : '*';
    const chosen = text.slice(start, end);
    const size = mark.length;
    const wrapped = text.slice(start - size, start) === mark && text.slice(end, end + size) === mark
      && (kind === 'bold' || text[start - size - 1] !== '*');
    if (wrapped) return { from: start - size, to: end + size, insert: chosen, selectionStart: start - size, selectionEnd: end - size };
    return { from: start, to: end, insert: `${mark}${chosen}${mark}`, selectionStart: start + size, selectionEnd: end + size };
  }
  const from = text.lastIndexOf('\n', start - 1) + 1;
  const after = text.indexOf('\n', Math.max(start, end - (end > start && text[end - 1] === '\n' ? 1 : 0)));
  const to = after === -1 ? text.length : after;
  const lines = text.slice(from, to).split('\n');
  // Pressing a list button again takes the marks off, but on a blank line it starts the list.
  const removing = lines.some((line) => line.trim()) && lines.every((line) => !line.trim() || LINE_MARK[kind].test(line));
  let counter = 0;
  const insert = lines.map((line) => {
    const bare = line.replace(/^(## |- \[[ xX]\] |- |• |\d+\. )/, '');
    if (removing) return bare;
    if (!line.trim() && lines.length > 1) return line;
    counter += 1;
    const mark = kind === 'heading' ? '## ' : kind === 'bullet' ? '• ' : kind === 'check' ? '- [ ] ' : `${counter}. `;
    return `${mark}${bare}`;
  }).join('\n');
  return { from, to, insert, selectionStart: from + insert.length, selectionEnd: from + insert.length };
}

export const applyEdit = (text: string, edit: FormatEdit) => `${text.slice(0, edit.from)}${edit.insert}${text.slice(edit.to)}`;

/**
 * Enter inside a list starts the next item: the next number, another bullet, or another box to
 * tick. Enter on an empty item ends the list instead. Anything else is left to the textarea.
 */
export function continueList(text: string, start: number, end: number): FormatEdit | null {
  if (start !== end) return null;
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const lineEnd = text.indexOf('\n', start) === -1 ? text.length : text.indexOf('\n', start);
  const line = text.slice(lineStart, lineEnd);
  const found = /^(\s*)(- \[[ xX]\] |• |- |(\d+)\. )/.exec(line);
  if (!found) return null;
  const [mark, indent, symbol, number] = found;
  if (start < lineStart + mark.length) return null;
  // An item with nothing in it ends the list.
  if (!line.slice(mark.length).trim() && lineEnd === start) {
    return { from: lineStart, to: lineEnd, insert: '', selectionStart: lineStart, selectionEnd: lineStart };
  }
  const next = number ? `${Number(number) + 1}. ` : symbol.startsWith('- [') ? '- [ ] ' : symbol;
  const insert = `\n${indent}${next}`;
  return { from: start, to: start, insert, selectionStart: start + insert.length, selectionEnd: start + insert.length };
}

/**
 * Tab on a list line moves it in a step and Shift+Tab moves it back, for every line chosen.
 * Nothing happens outside a list, so Tab still moves through the page as usual there.
 */
export function indentList(text: string, start: number, end: number, back = false): FormatEdit | null {
  const from = text.lastIndexOf('\n', start - 1) + 1;
  const after = text.indexOf('\n', Math.max(start, end - (end > start && text[end - 1] === '\n' ? 1 : 0)));
  const to = after === -1 ? text.length : after;
  const lines = text.slice(from, to).split('\n');
  if (!lines.every((line) => /^\s*(- \[[ xX]\] |• |- |\d+\. )/.test(line))) return null;
  const moved = lines.map((line) => (back ? line.replace(/^(\t| {1,2})/, '') : depthOf(line) < 4 ? INDENT + line : line));
  const insert = moved.join('\n');
  const first = moved[0].length - lines[0].length;
  return {
    from, to, insert,
    selectionStart: Math.max(from, start + first),
    selectionEnd: start === end ? Math.max(from, start + first) : from + insert.length,
  };
}
