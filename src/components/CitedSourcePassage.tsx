import { useEffect, useId, useRef, type ReactNode } from 'react';
import { resolveSourcePassage } from '../data/sourcePassage';
import './CitedSourcePassage.css';

export function CitedSourcePassage({ token, text, autoFocus = true, actions }: {
  token: string; text: string; autoFocus?: boolean; actions?: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const range = resolveSourcePassage(text, token);
  const found = !!range;
  useEffect(() => {
    if (!autoFocus || !heading.current) return;
    heading.current.focus({ preventScroll: true });
    heading.current.scrollIntoView({ block: 'start' });
  }, [autoFocus, token, found]);
  return <section className="file-notes cited-source" aria-labelledby={id} data-testid="cited-source">
    <h2 id={id} tabIndex={-1} ref={heading}>Cited passage</h2>
    {range ? <>
      <div className="cited-source-context">
        {range.start > 150 ? '…' : ''}{text.slice(Math.max(0, range.start - 150), range.start)}
        <mark>{text.slice(range.start, range.end)}</mark>
        {text.slice(range.end, range.end + 150)}{range.end + 150 < text.length ? '…' : ''}
      </div>
      {actions}
    </> : <p>This passage couldn’t be matched to the current source. It may have changed. Open the material below or run the question again.</p>}
  </section>;
}
