import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import { addMomentNote, listNotes } from '../data/notes';
import { byMoment, exportMoments, formatStamp, isMomentNote, headingLabel, inLectureSection, lectureSections, lectureSectionStudyText, overlapsLectureSection, segmentAt, segmentForNote, matchingLectureNotes, LECTURE_MARKS, type LectureFilter, type MomentNote } from '../data/momentRules';
import { correctTranscriptPassage, getTranscript } from '../data/transcripts';
import type { Material } from '../data/types';
import { useLive } from '../data/useLive';
import { LectureSlideReview } from './LectureSlideTimeline';
import { materialStudyPath } from '../data/materialStudySource';
import { lectureSectionSource } from '../data/readingCards';
import { podcastTimestampResolver } from '../data/podcastTimestamps';
import { StudyAudioLecture } from './StudyAudioLecture';
import { CitedSourcePassage } from './CitedSourcePassage';
import { LectureOutline } from './LectureOutline';
import { MomentNoteCard, TranscriptView } from './MomentNotes';
import './RecordingNotes.css';

/**
 * Reviewing a recording: notes pinned to moments beside the timed transcript. Clicking a note plays
 * from that moment and shows its passage; clicking a passage shows its note. The recording file
 * itself is never changed.
 */
export function RecordingNotes({ material, media, initialSection, citation }: { material: Material; media: RefObject<HTMLMediaElement | null>; initialSection?: string; citation?: string }) {
  const { data, error } = useLive(async () => {
    const [notes, transcript] = await Promise.all([listNotes(), getTranscript(material.id)]);
    return { notes: notes.filter((note) => note.materialId === material.id), transcript };
  }, [material.id]);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [activeNotes, setActiveNotes] = useState<string[]>([]);
  const [fresh, setFresh] = useState<string | null>(null);
  const [following, setFollowing] = useState(true);
  const [filter, setFilter] = useState<LectureFilter>('all');
  const [speed, setSpeed] = useState(1);
  const [selectedHeading, setSelectedHeading] = useState(initialSection ?? '');
  const [mode, setMode] = useState<'once' | 'repeat' | null>(null);
  const [displaySecond, setDisplaySecond] = useState(0);
  const [pinProblem, setPinProblem] = useState('');
  const [pinning, setPinning] = useState(false);
  const listeningId = useId();
  const transcriptId = useId();
  const notesId = useId();
  const studyId = useId();
  const transcriptPanel = useRef<HTMLDivElement>(null);
  const notesPanel = useRef<HTMLDivElement>(null);
  const studyPanel = useRef<HTMLDivElement>(null);
  const playingRange = useRef<{ start: number; end: number | null; mode: 'once' | 'repeat' } | null>(null);
  const segments = data?.transcript?.segments ?? [];
  const timeline = byMoment((data?.notes ?? []).filter(isMomentNote));
  const moments = timeline.filter(note => !note.lectureSlide);
  const sections = lectureSections(moments);
  const section = sections.find(entry => entry.heading.id === selectedHeading);
  const missingOriginal = Boolean(data && initialSection && initialSection === selectedHeading && !section);
  const sectionNotes = section ? moments.filter(note => inLectureSection(note.atMs, section)) : moments;
  const sectionSegments = section ? segments.filter(segment => overlapsLectureSection(segment, section)) : segments;
  const study = section ? lectureSectionStudyText(section, sectionNotes, sectionSegments) : null;
  const visible = matchingLectureNotes(sectionNotes, filter);
  const remaining = matchingLectureNotes(sectionNotes, 'unreviewed').length;

  const clearRange = () => {
    playingRange.current = null;
    setMode(null);
  };

  // Leave the ordinary player untouched unless section playback was explicitly requested.
  useEffect(() => {
    const element = media.current;
    if (!element) return;
    const atBoundary = (ended = false) => {
      const range = playingRange.current;
      if (!range || (!ended && (element.seeking || range.end === null || element.currentTime < range.end))) return;
      if (range.mode === 'repeat') {
        const wasPlaying = ended || !element.paused;
        element.currentTime = range.start;
        if (wasPlaying) void element.play().catch(clearRange);
      } else {
        clearRange();
        element.pause();
        if (range.end !== null && !ended) element.currentTime = range.end;
      }
    };
    const onUpdate = () => atBoundary();
    const onEnded = () => atBoundary(true);
    const onSeek = () => {
      const range = playingRange.current;
      if (range && (element.currentTime < range.start - 0.05 || (range.end !== null && element.currentTime >= range.end))) clearRange();
    };
    element.addEventListener('timeupdate', onUpdate);
    element.addEventListener('ended', onEnded);
    element.addEventListener('seeking', onSeek);
    return () => {
      element.removeEventListener('timeupdate', onUpdate);
      element.removeEventListener('ended', onEnded);
      element.removeEventListener('seeking', onSeek);
    };
  }, [media, material.id, mode]);

  useEffect(() => {
    clearRange();
  }, [section?.heading.id, section?.startMs, section?.endMs]);

  const playSection = (nextMode: 'once' | 'repeat') => {
    const element = media.current;
    if (!element || !section) return;
    const start = section.startMs / 1000;
    const end = section.endMs === null ? null : section.endMs / 1000;
    if (Number.isFinite(element.duration) && start >= element.duration) return;
    playingRange.current = { start, end, mode: nextMode };
    setMode(nextMode);
    setFollowing(true);
    element.currentTime = start;
    void element.play().catch(clearRange);
  };

  // While it plays, the passage being spoken is marked, so transcript and sound stay together.
  useEffect(() => {
    const element = media.current;
    if (!element || segments.length === 0) return;
    const follow = () => { if (following) setHighlight(segmentAt(segments, element.currentTime * 1000)?.id ?? null); };
    element.addEventListener('timeupdate', follow);
    return () => element.removeEventListener('timeupdate', follow);
  }, [media, segments, following]);

  useEffect(() => {
    const element = media.current;
    if (element) element.playbackRate = speed;
  }, [media, material.id, speed]);

  // Viewer can mount this panel before its audio/video element is ready. Observe the
  // current ref after every commit so the same ref can gain its element when the preview loads.
  useEffect(() => {
    const element = media.current;
    if (!element) return;
    // Only state changes once per displayed second, while pinning still reads the exact playhead.
    const updateClock = () => setDisplaySecond(Math.floor(element.currentTime || 0));
    updateClock();
    element.addEventListener('timeupdate', updateClock);
    element.addEventListener('seeked', updateClock);
    return () => {
      element.removeEventListener('timeupdate', updateClock);
      element.removeEventListener('seeked', updateClock);
    };
  });

  const revealPanel = (panel: RefObject<HTMLDivElement | null>) => {
    // When somebody jumps to a reading or writing area, don't move the page back to the
    // playing passage under their fingers. Explicit playback resumes following.
    setFollowing(false);
    panel.current?.focus({ preventScroll: true });
    panel.current?.scrollIntoView({ block: 'start' });
  };

  const playFrom = (ms: number) => {
    const element = media.current;
    if (!element) return;
    clearRange();
    element.currentTime = ms / 1000;
    void element.play().catch(() => undefined);
  };

  const jump = (note: MomentNote) => {
    playFrom(note.atMs);
    setHighlight(segmentForNote(note, segments)?.id ?? null);
    setActiveNotes([note.id]);
    setFollowing(true);
  };

  const pin = async (atMs: number, quote = '', segmentId: string | null = null) => {
    if (pinning) return;
    setPinning(true);
    setPinProblem('');
    try {
      const note = await addMomentNote({ materialId: material.id, courseId: material.courseId, topicId: material.topicId }, atMs, quote, segmentId);
      // A newly pinned ordinary note is not eligible for the marked-note filters.
      setFilter('all');
      if (section && !inLectureSection(note.atMs ?? atMs, section)) setSelectedHeading('');
      setFresh(note.id);
    } catch {
      setPinProblem('This note was not saved. Try pinning it again.');
    } finally {
      setPinning(false);
    }
  };

  const download = (format: 'md' | 'txt') => {
    const text = exportMoments(material.name, timeline, segments, format);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type: format === 'md' ? 'text/markdown' : 'text/plain' }));
    link.download = `${material.name.replace(/\.[^.]+$/, '')} notes.${format}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };

  return (
    <section className="file-notes recording-notes" aria-labelledby="moments-heading" data-testid="recording-notes">
      <h2 id="moments-heading">Notes at moments</h2>
      <section className="lecture-listening" aria-labelledby={listeningId}>
        <h3 className="small-heading" id={listeningId}>Listen and review</h3>
        {missingOriginal && <p className="notice">The saved section heading is no longer here. The recording still opens at the original source time.</p>}
        {sections.length > 0 && <div className="lecture-section-picker" data-testid="lecture-section-review">
          <label>Review lecture section
            <select value={section?.heading.id ?? ''} onChange={event => {
              setSelectedHeading(event.target.value); setHighlight(null); setActiveNotes([]);
            }}>
              <option value="">Whole lecture</option>
              {sections.map(entry => <option key={entry.heading.id} value={entry.heading.id}>
                {formatStamp(entry.startMs)} · {headingLabel(entry.heading)}
              </option>)}
            </select>
          </label>
          {section ? <>
            <p className="muted small">{formatStamp(section.startMs)} to {section.endMs === null ? 'end of recording' : formatStamp(section.endMs)}. Notes and transcript below are scoped to this section.</p>
            <div className="row-actions lecture-section-actions">
              <button type="button" className="button primary" onClick={() => playSection('once')}>Play section</button>
              <button type="button" className="button quiet" aria-pressed={mode === 'repeat'}
                onClick={() => mode === 'repeat' ? clearRange() : playSection('repeat')}>
                {mode === 'repeat' ? 'Stop repeating' : 'Repeat section'}
              </button>
            </div>
            <span className="sr-only" role="status">{mode === 'repeat' ? 'Repeating this section.' : mode === 'once' ? 'Playing this section once.' : ''}</span>
          </> : <p className="muted small">Choose a heading to listen to that part and see its notes.</p>}
        </div>}
        <div className="row-actions lecture-player-tools">
          <button type="button" className={`button ${section ? '' : 'primary'}`} data-testid="note-current" disabled={pinning} onClick={() => void pin((media.current?.currentTime ?? 0) * 1000)}>Note at {formatStamp(displaySecond * 1000)}</button>
          <button type="button" className="button quiet" onClick={() => {
            const element = media.current;
            if (element) element.currentTime = Math.max(playingRange.current?.start ?? 0, element.currentTime - 10);
          }}>Back 10 seconds</button>
          <label>Playback speed
            <select value={speed} onChange={event => setSpeed(Number(event.target.value))}>
              {[.75, 1, 1.25, 1.5, 2].map(rate => <option key={rate} value={rate}>{rate}×</option>)}
            </select>
          </label>
        </div>
        {pinProblem && <p className="error small" role="alert">{pinProblem}</p>}
      </section>
      <nav className="row-actions lecture-review-shortcuts" aria-label="Lecture review shortcuts">
        {sectionSegments.length > 0 && <button type="button" className="button quiet" onClick={() => revealPanel(transcriptPanel)}>Transcript and search</button>}
        <button type="button" className="button quiet" onClick={() => revealPanel(notesPanel)}>Pinned notes</button>
        {section && material.status !== 'trashed' && <button type="button" className="button quiet" onClick={() => revealPanel(studyPanel)}>Study this section</button>}
      </nav>
      <LectureSlideReview notes={timeline} media={media} onJump={jump} />
      <LectureOutline notes={moments} onJump={note => {
        setSelectedHeading(''); setFilter('all'); jump(note);
      }} />
      <div className="review-layout">
        <div className="lecture-review-panel lecture-transcript-panel" ref={transcriptPanel} tabIndex={-1} role="region" aria-labelledby={transcriptId}
          onFocusCapture={event => {
            if (event.target instanceof HTMLTextAreaElement || (event.target instanceof HTMLInputElement && event.target.type === 'search')) setFollowing(false);
          }}>
          <h3 className="small-heading" id={transcriptId}>Transcript</h3>
          {!data ? <p className="muted small">{error ? "Couldn't load the saved transcript." : "Loading the saved transcript…"}</p> : sectionSegments.length > 0 ? <>
            <button type="button" className="button quiet lecture-follow-toggle" aria-pressed={following}
              onClick={() => setFollowing(current => !current)}>Follow playback</button>
            <TranscriptView
              key={section?.heading.id ?? 'whole-lecture'}
              segments={sectionSegments}
              notes={sectionNotes}
              highlightId={highlight}
              onCorrect={(segment, text) => correctTranscriptPassage(material.id, segment, text)}
              onAddNote={(atMs, quote, segmentId) => void pin(section
                ? Math.max(section.startMs, Math.min(atMs, section.endMs === null ? Infinity : section.endMs - 1))
                : atMs, quote, segmentId)}
              onSegment={(segment) => {
                playFrom(section ? Math.max(section.startMs, segment.startMs) : segment.startMs);
                setHighlight(segment.id);
                setFollowing(true);
                setActiveNotes(sectionNotes.filter((note) => segmentForNote(note, segments)?.id === segment.id).map((note) => note.id));
              }}
              emptyText=""
            />
            <p className="muted small">Select words, then Add note, or tap + Note. Tap a time to play from there and see its notes.{section && ' Passages may include a few words from either side of the section.'}</p>
          </> : (
            <p className="muted small">{section && segments.length > 0 ? 'No transcript passages in this section.' : 'No timed transcript yet. You can still pin notes to the moment the player is at. Making a transcript lets you attach notes to exact words.'}</p>
          )}
        </div>
        <div className="lecture-review-panel" ref={notesPanel} tabIndex={-1} role="region" aria-labelledby={notesId}
          onFocusCapture={event => { if (event.target instanceof HTMLTextAreaElement) setFollowing(false); }}>
          <h3 className="small-heading" id={notesId}>Pinned notes</h3>
          {moments.some(note => note.lectureMark) && <div className="lecture-review-filters">
            <label>Show lecture notes
              <select value={filter} onChange={event => setFilter(event.target.value as LectureFilter)}>
                <option value="all">All notes</option>
                <option value="unreviewed">Needs attention ({remaining})</option>
                {Object.entries(LECTURE_MARKS).map(([kind, name]) => <option value={kind} key={kind}>{name}</option>)}
              </select>
            </label>
            <p className="muted small">Mark questions and review flags as reviewed after you have worked through them.</p>
          </div>}
          <p className="muted small">{!data ? (error ? "Couldn't load the saved notes." : 'Loading saved notes…') : visible.length === 0 ? (filter === 'all' ? 'No notes at moments yet' : 'No matching notes') : `${visible.length} ${visible.length === 1 ? 'note' : 'notes'}, in lecture order`}</p>
          <ul className="plain-list moment-list" data-testid="moment-notes">
            {visible.map((note) => (
              <MomentNoteCard key={note.id} note={note} segments={segments} active={activeNotes.includes(note.id)} focus={note.id === fresh} onJump={jump} reviewActions />
            ))}
          </ul>
        </div>
      </div>
      {section && material.status !== 'trashed' && <div className="lecture-section-review lecture-review-panel lecture-study-panel" ref={studyPanel} tabIndex={-1} role="region" aria-labelledby={studyId}>
        <h3 className="small-heading" id={studyId}>Study this section</h3>
        {study?.text ? <>
          <p className="muted small">{study.notice}</p>
          {citation && initialSection === section.heading.id && (
            <CitedSourcePassage token={citation} text={study.text} autoFocus={false} />
          )}
          <Link className="button" to={materialStudyPath(material.id, true, section.heading.id)}>Make study materials from this section</Link>
          <StudyAudioLecture key={`${section.heading.id}:${data?.transcript?.updatedAt ?? 0}`} title={headingLabel(section.heading)} text={study.text}
            resolveTimestamp={podcastTimestampResolver(study.text, sectionSegments, material.id, new URL(window.location.pathname, window.location.origin).href, section.heading.id)}
            sourcePath={lectureSectionSource(material.id, section.heading.id, section.startMs) || `/files/${encodeURIComponent(material.id)}`} />
        </> : <p className="muted small">Add a written note or make a timed transcript to study this section.</p>}
      </div>}
      {timeline.length > 0 && <section className="lecture-export" aria-label="Export lecture notes">
        <h3 className="small-heading">Export lecture notes</h3>
        <p className="muted small">Downloads include all saved notes. Printing uses the notes currently shown.</p>
        <div className="row-actions">
          <button type="button" className="button quiet" onClick={() => download('md')}>Download notes (.md)</button>
          <button type="button" className="button quiet" onClick={() => download('txt')}>Download notes (.txt)</button>
          <button type="button" className="button quiet" onClick={() => { document.documentElement.classList.add('printing-notes'); window.print(); document.documentElement.classList.remove('printing-notes'); }}>Print or save as PDF</button>
        </div>
      </section>}
    </section>
  );
}
