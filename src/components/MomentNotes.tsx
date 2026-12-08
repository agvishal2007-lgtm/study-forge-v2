import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { deleteNote, saveMomentNoteBody, setLectureNoteReviewed } from '../data/notes';
import { formatStamp, LECTURE_MARKS, momentOfSelection, segmentForNote, type MomentNote } from '../data/momentRules';
import type { TranscriptSegment } from '../data/types';
import { continueList } from '../data/noteFormat';
import { applyToBox } from './NoteToolbar';

/** One note pinned to a moment. It saves by itself while the student types. */
export function MomentNoteCard({ note, segments, active, focus, onJump, reviewActions, liveActions }: {
  note: MomentNote;
  segments: TranscriptSegment[];
  active?: boolean;
  focus?: boolean;
  onJump?: (note: MomentNote) => void;
  reviewActions?: boolean;
  liveActions?: ReactNode;
}) {
  const [text, setText] = useState(note.body);
  const [state, setState] = useState<'saved' | 'saving' | 'failed'>('saved');
  const [confirming, setConfirming] = useState(false);
  const [reviewProblem, setReviewProblem] = useState('');
  const [markPending, setMarkPending] = useState(false);
  const revision = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (focus) box.current?.focus(); }, [focus]);
  // Saves whatever is typed when the card goes away, so leaving mid-sentence loses nothing.
  const pending = useRef<string | null>(null);
  const flush = () => {
    clearTimeout(timer.current);
    const body = pending.current;
    if (body === null) return;
    pending.current = null;
    const writing = revision.current;
    setState('saving');
    void saveMomentNoteBody(note.id, body).then(() => {
      if (revision.current === writing) setState('saved');
    }, () => {
      if (revision.current === writing) {
        pending.current = body;
        setState('failed');
      }
    });
  };
  useEffect(() => () => {
    flush();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const change = (body: string) => {
    setText(body);
    pending.current = body;
    revision.current++;
    setState('saving');
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 500);
  };
  const quote = note.quote || segmentForNote(note, segments)?.text || '';
  return (
    <li id={`lecture-moment-${note.id}`} className="moment-card" data-mark={note.lectureMark} data-testid="moment-note" data-active={active ? 'true' : undefined} data-at={note.atMs}>
      <div className="moment-head">
        {onJump
          ? <button type="button" className="moment-stamp" onClick={() => onJump(note)} aria-label={`Play from ${formatStamp(note.atMs)}`}>▶ {formatStamp(note.atMs)}</button>
          : <span className="moment-stamp">{formatStamp(note.atMs)}</span>}
        {note.lectureMark && <strong className="lecture-mark">{LECTURE_MARKS[note.lectureMark]}{note.lectureReviewed ? ' · Reviewed' : ''}</strong>}
        <span className="muted small" role="status">{state === 'saving' ? 'Saving…' : state === 'failed' ? 'Not saved yet, will retry as you type' : 'Saved'}</span>
      </div>
      {quote && <blockquote className="moment-quote">{quote}</blockquote>}
      <label className="sr-only" htmlFor={`moment-${note.id}`}>Note at {formatStamp(note.atMs)}</label>
      <textarea onBlur={flush} id={`moment-${note.id}`} ref={box} rows={3} value={text} placeholder={note.lectureMark === 'heading' ? 'Name this section' : 'Your note about this moment'} onChange={(event) => change(event.target.value)} onKeyDown={(event) => {
        if (event.key !== 'Enter' || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey || event.nativeEvent.isComposing) return;
        const next = continueList(event.currentTarget.value, event.currentTarget.selectionStart, event.currentTarget.selectionEnd);
        if (next) { event.preventDefault(); applyToBox(event.currentTarget, next, change); }
      }} />
      {liveActions && <div className="row-actions lecture-note-switch">{liveActions}</div>}
      {reviewProblem && <p role="alert" className="error small">{reviewProblem}</p>}
      <div className="row-actions">
        {reviewActions && (note.lectureMark === 'question' || note.lectureMark === 'review') && <button
          type="button" className="button quiet" disabled={markPending}
          onClick={() => {
            setReviewProblem(''); setMarkPending(true);
            void setLectureNoteReviewed(note.id, !note.lectureReviewed).catch((problem: Error) => setReviewProblem(problem.message))
              .finally(() => setMarkPending(false));
          }}
        >{note.lectureReviewed ? 'Review again' : 'Mark reviewed'}</button>}
        {reviewActions && note.materialId && (note.lectureMark === 'question' || note.lectureMark === 'review') && <Link
          to={`/planner/new?lectureNote=${encodeURIComponent(note.id)}`}>Draft a follow-up task</Link>}
        {confirming ? (
          <>
            <span className="small">Move this note to Trash?</span>
            <button type="button" className="button danger" onClick={() => void deleteNote(note.id)}>Delete</button>
            <button type="button" className="button" onClick={() => setConfirming(false)}>Keep</button>
          </>
        ) : <button type="button" className="text-button danger-text" onClick={() => setConfirming(true)}>Delete note</button>}
      </div>
    </li>
  );
}

/**
 * A transcript a student can read and pin notes to. While live, it follows the newest words unless
 * the student scrolls back or picks something, and new words never disturb what they're doing.
 */
export function TranscriptView({ segments, notes, live, highlightId, onAddNote, onSegment, onCorrect, emptyText }: {
  segments: TranscriptSegment[];
  notes: MomentNote[];
  live?: boolean;
  highlightId?: string | null;
  onAddNote: (atMs: number, quote: string, segmentId: string) => void;
  onSegment?: (segment: TranscriptSegment) => void;
  onCorrect?: (segment: TranscriptSegment, text: string) => Promise<void>;
  emptyText: string;
}) {
  const list = useRef<HTMLDivElement>(null);
  const [following, setFollowing] = useState(true);
  const [picked, setPicked] = useState<{ segment: TranscriptSegment; text: string } | null>(null);
  const [correction, setCorrection] = useState<{ segment: TranscriptSegment; text: string } | null>(null);
  const [correcting, setCorrecting] = useState(false);
  const [correctionStatus, setCorrectionStatus] = useState('');
  const [search, setSearch] = useState('');
  const [searchPosition, setSearchPosition] = useState(0);
  const term = search.trim().toLocaleLowerCase();
  const matching = useMemo(() => term ? segments.filter(segment => segment.text.toLocaleLowerCase().includes(term)) : [], [segments, term]);
  const position = Math.min(searchPosition, Math.max(0, matching.length - 1));
  const currentHit = matching[position];
  const hitIds = useMemo(() => new Set(matching.map(segment => segment.id)), [matching]);

  const annotated = new Set(notes.map((note) => segmentForNote(note, segments)?.id).filter(Boolean));

  useEffect(() => {
    if (live && following && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [segments.length, live, following]);

  useEffect(() => {
    if (!highlightId || !list.current) return;
    list.current.querySelector(`[data-segment-id="${CSS.escape(highlightId)}"]`)?.scrollIntoView({ block: 'center' });
  }, [highlightId]);

  useEffect(() => {
    if (!currentHit || !list.current) return;
    const container = list.current;
    const target = container.querySelector(`[data-segment-id="${CSS.escape(currentHit.id)}"]`);
    if (!target) return;
    const delta = target.getBoundingClientRect().top - container.getBoundingClientRect().top;
    container.scrollTop += delta - Math.max(0, container.clientHeight / 3);
  }, [currentHit?.id]);
  const moveHit = (direction: number) => {
    if (matching.length > 0) setSearchPosition((position + direction + matching.length) % matching.length);
  };

  /** Reading back pauses following; the transcript itself keeps growing. */
  const scrolled = () => {
    const el = list.current;
    if (!el || !live) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
    if (!atBottom && following) setFollowing(false);
  };

  const choose = () => {
    const selection = window.getSelection();
    const text = selection?.toString().trim() ?? '';
    if (!text || !selection?.anchorNode) return;
    const element = (selection.anchorNode instanceof Element ? selection.anchorNode : selection.anchorNode.parentElement)?.closest('[data-segment-id]');
    const segment = segments.find((entry) => entry.id === element?.getAttribute('data-segment-id'));
    if (!segment) return;
    setPicked({ segment, text });
    if (live) setFollowing(false);
  };

  const add = (segment: TranscriptSegment, text: string) => {
    // A note on a whole passage keeps that passage's words, so it never loses its context.
    onAddNote(momentOfSelection(segment, segment.text, text), text || segment.text, segment.id);
    setPicked(null);
    window.getSelection()?.removeAllRanges();
  };

  return (
    <div className="transcript-live">
      {segments.length > 0 && <div className="transcript-search">
        <label>Find in transcript<input type="search" value={search} onChange={event => {
          const value = event.target.value;
          setSearch(value); setSearchPosition(0);
          if (value.trim() && live) setFollowing(false);
        }} onKeyDown={event => {
          if (event.key === 'Enter' && term) { event.preventDefault(); moveHit(event.shiftKey ? -1 : 1); }
        }} /></label>
        {term && <div className="row-actions">
          <span role="status" className="muted small">{matching.length ? `${position + 1} of ${matching.length} passages` : 'No matching passages'}</span>
          <button type="button" className="button quiet" disabled={matching.length < 2} onClick={() => moveHit(-1)}>Previous match</button>
          <button type="button" className="button quiet" disabled={matching.length < 2} onClick={() => moveHit(1)}>Next match</button>
          {onSegment && currentHit && <button type="button" className="button" onClick={() => onSegment(currentHit)}>Play matching passage</button>}
        </div>}
      </div>}
      <div className="transcript-scroll" ref={list} onScroll={scrolled} onMouseUp={choose} onTouchEnd={() => setTimeout(choose, 50)} onKeyUp={choose} data-testid="transcript-view" tabIndex={0} aria-label="Transcript">
        {segments.length === 0 && <p className="muted">{emptyText}</p>}
        {segments.map((segment) => (
          <p key={segment.id} className="transcript-segment" data-segment-id={segment.id} data-match={currentHit?.id === segment.id ? 'current' : hitIds.has(segment.id) ? 'true' : undefined} data-annotated={annotated.has(segment.id) ? 'true' : undefined} data-highlight={highlightId === segment.id ? 'true' : undefined}>
            <button type="button" className="segment-stamp" onClick={() => onSegment?.(segment)} aria-label={`${formatStamp(segment.startMs)}${annotated.has(segment.id) ? ', has a note' : ''}`}>{formatStamp(segment.startMs)}</button>{' '}
            <span className="segment-text">{segment.text}</span>{' '}
            {segment.originalText !== undefined && <span className="muted small">Corrected text </span>}
            {onCorrect && <button type="button" className="text-button segment-note" disabled={correcting}
              aria-label={`Correct passage at ${formatStamp(segment.startMs)}`}
              onClick={() => { setCorrection({ segment, text: segment.text }); setCorrectionStatus(''); }}>Correct</button>}
            <button type="button" className="text-button segment-note" onClick={() => add(segment, '')} aria-label={`Add a note at ${formatStamp(segment.startMs)}`}>+ Note</button>
          </p>
        ))}
      </div>
      {correction && onCorrect && <form className="transcript-correction" onSubmit={event => {
        event.preventDefault();
        if (correcting) return;
        setCorrecting(true); setCorrectionStatus('');
        void onCorrect(correction.segment, correction.text).then(() => {
          setCorrection(null); setCorrectionStatus('Passage corrected. Timing and existing note quotes did not change.');
        }, (error: Error) => setCorrectionStatus(error.message)).finally(() => setCorrecting(false));
      }}>
        <label>Correct passage at {formatStamp(correction.segment.startMs)}
          <textarea rows={3} maxLength={4000} value={correction.text} onChange={event => {
            const text = event.target.value;
            setCorrection(current => current ? { ...current, text } : null);
          }} />
        </label>
        {correction.segment.originalText !== undefined && <details><summary>Original machine transcription</summary><p>{correction.segment.originalText}</p></details>}
        <div className="row-actions">
          <button type="submit" className="button primary" disabled={correcting || !correction.text.trim()}>Save correction</button>
          <button type="button" className="button quiet" disabled={correcting}
            onClick={() => { setCorrection(null); setCorrectionStatus(''); }}>Cancel correction</button>
        </div>
      </form>}
      {correctionStatus && <p role="status" className="muted small">{correctionStatus}</p>}
      {picked && (
        <div className="picked-bar" role="status" data-testid="picked-bar">
          <span className="small">“{picked.text.length > 80 ? `${picked.text.slice(0, 80)}…` : picked.text}”</span>
          <button type="button" className="button primary" onClick={() => add(picked.segment, picked.text)}>Add note</button>
          <button type="button" className="text-button" onClick={() => setPicked(null)}>Cancel</button>
        </div>
      )}
      {live && !following && (
        <button type="button" className="button return-live" onClick={() => { setFollowing(true); setPicked(null); setSearch(''); setSearchPosition(0); }} data-testid="return-live">Return to live ↓</button>
      )}
    </div>
  );
}
