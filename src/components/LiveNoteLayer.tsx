import { memo, useEffect, useRef, type ReactNode, type RefObject } from 'react';
import './LiveNoteLayer.css';

/*
 * Bold looks bold while you type. The textarea stays a plain textarea, so undo, spelling, the
 * phone keyboard and screen readers all work as before; its letters are clear and this layer
 * behind it draws the same text in the same spot. Only looks that don't change a letter's width
 * are used, or the cursor would drift away from the words.
 */
const INLINE = /\$(?=\S)([^$\n]+?)(?<=\S)\$|\*\*(?=\S)(.+?)(?<=\S)\*\*|\*(?=[^\s*])([^*]+?)(?<=\S)\*/g;
const Mark = ({ children }: { children: string }) => <span className="ln-mark">{children}</span>;

function inline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const match of text.matchAll(INLINE)) {
    if (match.index > at) parts.push(text.slice(at, match.index));
    const [mark, kind, words] = match[1] !== undefined ? ['$', 'ln-math', match[1]] : match[2] !== undefined ? ['**', 'ln-bold', match[2]] : ['*', 'ln-italic', match[3]];
    parts.push(<Mark key={`${at}a`}>{mark}</Mark>, <span key={`${at}b`} className={kind}>{words}</span>, <Mark key={`${at}c`}>{mark}</Mark>);
    at = match.index + match[0].length;
  }
  if (at < text.length) parts.push(text.slice(at));
  return parts;
}

const Line = memo(function Line({ text }: { text: string }) {
  const heading = /^(#{1,3} +)(.+)$/.exec(text);
  if (heading) return <><Mark>{heading[1]}</Mark><span className="ln-heading">{inline(heading[2])}</span></>;
  const item = /^(\s*(?:- \[[ xX]\]|[-•]|\d+\.) +)(.*)$/.exec(text);
  if (item) return <><span className="ln-list">{item[1]}</span><span className={/\[[xX]\]/.test(item[1]) ? 'ln-done' : undefined}>{inline(item[2])}</span></>;
  return <>{inline(text)}</>;
});

export function LiveNoteLayer({ text, box }: { text: string; box: RefObject<HTMLTextAreaElement | null> }) {
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const area = box.current;
    const back = layer.current;
    if (!area || !back) return;
    // The layer takes its size and lettering from the box itself, whatever the reading settings.
    const match = () => {
      const style = getComputedStyle(area);
      for (const name of ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'wordSpacing', 'textAlign', 'paddingTop', 'paddingLeft', 'paddingBottom', 'tabSize', 'direction'] as const) back.style[name] = style[name];
      back.style.top = `${area.offsetTop + area.clientTop}px`;
      back.style.left = `${area.offsetLeft + area.clientLeft}px`;
      // clientWidth leaves out the scrollbar, so lines break in the same places with or without one.
      back.style.width = `${area.clientWidth}px`;
      back.style.paddingRight = style.paddingRight;
      back.style.height = `${area.clientHeight}px`;
      back.scrollTop = area.scrollTop;
    };
    const scroll = () => { back.scrollTop = area.scrollTop; };
    match();
    const watch = new ResizeObserver(match);
    watch.observe(area);
    const looks = new MutationObserver(match);
    looks.observe(document.documentElement, { attributes: true });
    void document.fonts?.ready.then(match);
    area.addEventListener('scroll', scroll);
    return () => { watch.disconnect(); looks.disconnect(); area.removeEventListener('scroll', scroll); };
  }, [box]);
  useEffect(() => {
    // A scrollbar that has just appeared narrows the lines, and the box may have scrolled itself.
    if (!box.current || !layer.current) return;
    layer.current.style.width = `${box.current.clientWidth}px`;
    layer.current.scrollTop = box.current.scrollTop;
  }, [text, box]);
  const lines = text.split('\n');
  return <div className="live-note-layer" ref={layer} aria-hidden="true">
    {lines.map((line, index) => <span key={index}><Line text={line} />{index < lines.length - 1 && '\n'}</span>)}{'\u200b'}
  </div>;
}
