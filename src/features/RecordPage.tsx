import { courseMeetingNow } from '../data/classNow';
import { schoolWords } from '../data/schoolLevel';
import { MomentNoteCard, TranscriptView } from '../components/MomentNotes';
import { byMoment, formatStamp, isMomentNote, LECTURE_MARKS } from '../data/momentRules';
import { addMomentNote, attachMomentNotes, listNotes } from '../data/notes';
import { NoteEditor } from './NoteEditorPage';
import { formatWhen } from '../data/dateFormat';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AddFiles } from '../components/AddFiles';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { canRecordScreen, Meter, useElapsed, useRecorder, type RecordingSource } from '../components/Recorder';
import { formatBytes, formatDate, formatDuration } from '../data/format';
import { discardSession, finishSession, listUnfinished } from '../data/recordings';
import { LectureSlideCapture } from '../components/LectureSlideTimeline';
import { LectureOutline } from '../components/LectureOutline';
import { listAllMaterials, listCourses, listTopics } from '../data/store';
import { nextCourseRecordingTitle } from '../data/courseRecordingTitle';
import type { LectureMark, RecordingSession } from '../data/types';
import { setDisplayPref, useDisplayPrefs } from '../data/displayPrefs';
import { useLive } from '../data/useLive';

const defaultName = () => `Lecture ${formatWhen(new Date(), { month: 'short', day: 'numeric', year: 'numeric' })}`;

function Interrupted() {
  const { data } = useLive(listUnfinished);
  const [busy, setBusy] = useState('');
  const [failure, setFailure] = useState('');
  const [discarding, setDiscarding] = useState<RecordingSession | null>(null);
  if (!data || data.length === 0) return null;
  return (
    <section aria-labelledby="interrupted-heading">
      <h2 id="interrupted-heading">Interrupted recordings</h2>
      <p>These stopped before they were finished, and what was captured is safe. The last few seconds may be missing.</p>
      {failure && <p className="error" role="alert">{failure}</p>}
      <ul className="files">
        {data.map((session) => (
          <li key={session.id}>
            <strong>{session.name}</strong>
            <span className="muted file-meta">
              {formatDate(session.startedAt)}, about {formatDuration(session.elapsedMs)}, {formatBytes(session.bytes)}
            </span>
            <div className="row-actions">
              <button
                className="button"
                disabled={busy === session.id}
                onClick={async () => {
                  setBusy(session.id);
                  setFailure('');
                  try {
                    const material = await finishSession(session.id);
                    // Notes pinned to its moments before the crash come with it.
                    if (material) await attachMomentNotes(session.id, material.id);
                  } catch (error) {
                    setFailure(`The recording wasn't saved, but it's still here. ${(error as Error).message}`);
                  } finally {
                    setBusy('');
                  }
                }}
              >
                Save recording
              </button>
              <button className="text-button danger-text" onClick={() => setDiscarding(session)}>Discard</button>
            </div>
          </li>
        ))}
      </ul>
      {discarding && (
        <ConfirmDialog
          title={`Discard ${discarding.name}?`}
          confirmLabel="Discard recording"
          onCancel={() => setDiscarding(null)}
          onConfirm={async () => {
            const { id } = discarding;
            setDiscarding(null);
            await discardSession(id).catch((error: Error) => setFailure(`The recording wasn't discarded. ${error.message}`));
          }}
        >
          <p>This permanently removes the captured audio from this device. It can't be undone.</p>
        </ConfirmDialog>
      )}
    </section>
  );
}

function Recording() {
  const { phase, name, bytes, muted, source, hasAudio, micIncluded, silent, warning, pause, resume, stop } = useRecorder();
  const elapsed = useElapsed();
  const [hiddenWhileRecording, setHidden] = useState(false);
  useEffect(() => {
    const check = () => { if (document.visibilityState === 'hidden') setHidden(true); };
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, []);
  return (
    <div className="studio">
      <p className="studio-state">
        <span className={phase === 'recording' ? 'dot live' : 'dot'} aria-hidden="true" />
        {phase === 'recording' ? 'Recording' : 'Paused'}{source === 'screen' ? ' your screen' : ''}: {name}
      </p>
      <p className="studio-clock" data-testid="clock" role="timer">{formatDuration(elapsed)}</p>
      {!hasAudio && (
        <div className="error-box" role="alert" data-testid="no-audio">
          <strong>{micIncluded ? "The lecture's sound isn't being recorded, only your microphone." : 'No sound is being recorded.'}</strong> Stop, start again, and turn on the option to share audio when your browser asks what to share. If you shared a whole window, try sharing a browser tab instead, because that's where audio sharing is most reliable.
        </div>
      )}
      {(hasAudio || micIncluded) && <Meter />}
      {(hasAudio || micIncluded) && silent && phase === 'recording' && (
        <p className="notice" role="status" data-testid="silent">No sound has reached this recording for a while. If the lecture is already talking, stop and check what you shared.</p>
      )}
      {warning && <p className="notice" role="status">{warning}</p>}
      <p className="muted">
        {formatBytes(bytes)} saved to this device so far.{' '}
        {source === 'screen'
          ? "Use the browser's Stop sharing button or the one below to finish."
          : 'You can open your slides and notes while this runs.'}
      </p>
      {muted && <p className="error" role="alert">Your device has silenced the microphone, possibly for a call. Recording will pick up again when it's released.</p>}
      {hiddenWhileRecording && source === 'microphone' && <p className="notice">You left this page during recording. Some phones stop the microphone when you do, so check that the sound bar still moves.</p>}
      <div className="row-actions">
        {phase === 'recording'
          ? <button className="button" onClick={pause}>Pause</button>
          : <button className="button" onClick={resume}>Resume</button>}
        <button className="button primary" onClick={stop}>Stop and save</button>
      </div>
    </div>
  );
}

/** While recording: the live transcript, notes pinned to moments, and general notes, all at once. */
function LectureWorkspace({ lectureNote }: { lectureNote: { id: string; courseId: string | null; topicId: string | null } }) {
  const { name, recordingId, liveSegments, liveStatus, liveMessage, getElapsed } = useRecorder();
  const { data: allNotes } = useLive(listNotes);
  const [focusRequest, setFocusRequest] = useState<{ id: string } | null>(null);
  const handledFocus = useRef<typeof focusRequest>(null);
  const focusSequence = useRef(0);
  const [returnTo, setReturnTo] = useState<Record<string, string>>({});
  const [focusNotes, setFocusNotes] = useState(false);
  const [noteError, setNoteError] = useState('');
  const [captureStatus, setCaptureStatus] = useState('');
  const moments = byMoment((allNotes ?? []).filter(isMomentNote).filter((note) => note.recordingId === recordingId && !note.lectureSlide));
  const momentById = new Map(moments.map(note => [note.id, note]));
  // The existing editors stay mounted. Switching notes only changes focus, not their text,
  // cursor position, transcript scroll position, or the recorder.
  const focusMoment = (id: string) => {
    const box = document.getElementById('lecture-moment-' + id)?.querySelector('textarea');
    if (!box) return false;
    box.scrollIntoView?.({ block: 'nearest' });
    box.focus({ preventScroll: true });
    return true;
  };
  useEffect(() => {
    if (focusRequest && focusRequest !== handledFocus.current && focusMoment(focusRequest.id)) {
      handledFocus.current = focusRequest;
    }
  }, [focusRequest, allNotes]);
  const openMoment = (id: string) => {
    focusSequence.current++;
    setFocusRequest(null);
    // Do this directly on the click, so a phone can reopen its keyboard on return.
    focusMoment(id);
  };
  const pin = async (atMs: number, quote = '', segmentId: string | null = null, mark?: LectureMark, fromNoteId?: string) => {
    if (!recordingId) return;
    const request = ++focusSequence.current;
    setNoteError('');
    try {
      const note = await addMomentNote({ recordingId, courseId: lectureNote.courseId, topicId: lectureNote.topicId }, atMs, quote, segmentId, mark);
      if (fromNoteId) setReturnTo(previous => ({ ...previous, [note.id]: fromNoteId }));
      if (request !== focusSequence.current) return;
      if (!mark || mark === 'heading') setFocusRequest({ id: note.id });
      setCaptureStatus(mark ? LECTURE_MARKS[mark] + ' pinned. You can add its text now or later.'
        : fromNoteId ? 'New live note pinned. Your earlier note is still there.' : '');
    } catch (error) {
      setNoteError(error instanceof Error ? error.message : 'Couldn’t save this marker.');
    }
  };
  const statusText = liveStatus === 'listening' ? 'Listening. Words appear about half a minute behind, made on this device.'
    : liveStatus === 'downloading' || liveStatus === 'starting' ? (liveMessage || 'Getting the live transcript ready…')
      : liveStatus === 'unavailable' ? liveMessage : '';
  return (
    <div className="lecture-layout" data-focus-notes={focusNotes} data-testid="lecture-workspace">
      <div className="lecture-workspace-heading">
        <div><h2>Take notes while recording</h2><p className="muted small">Pin moments as they happen. Your recording keeps going.</p></div>
        <button type="button" className="button quiet" aria-pressed={focusNotes} aria-controls="live-lecture-transcript"
          onClick={() => setFocusNotes(previous => !previous)}>Focus on notes</button>
      </div>
      <section className="lecture-notes" id="live-lecture-transcript" aria-labelledby="live-heading" data-testid="live-transcript" hidden={focusNotes}>
        <h2 id="live-heading">Live transcript</h2>
        {statusText && <p className={liveStatus === 'unavailable' ? 'notice small' : 'muted small'} role="status" data-testid="live-status" data-status={liveStatus}>{statusText}</p>}
        {liveStatus !== 'off' && liveStatus !== 'unavailable' && (
          <TranscriptView
            live
            segments={liveSegments}
            notes={moments}
            onAddNote={(atMs, quote, segmentId) => void pin(atMs, quote, segmentId)}
            emptyText="The first words appear here shortly after the lecture starts."
          />
        )}
        <p className="muted small">Select any words, then Add note, or tap + Note beside a passage. The recording and transcript keep going while you write.</p>
      </section>
      <section className="lecture-notes" aria-labelledby="lecture-notes-heading" data-testid="lecture-notes">
        <h2 id="lecture-notes-heading">Lecture notes</h2>
        <p className="muted small">Write during the lecture or mark a moment in one tap. If the lecturer moves on before you finish a note, tap New live note on that note, then use Back to return. Recording keeps going.</p>
        <div className="row-actions lecture-capture" role="group" aria-label="Capture a lecture moment">
          <button type="button" className="button primary" onClick={() => void pin(getElapsed())} data-testid="note-now">Note this moment</button>
          {(Object.keys(LECTURE_MARKS) as LectureMark[]).map(mark => <button type="button" key={mark} className="button quiet"
            onClick={() => void pin(getElapsed(), '', null, mark)}>{LECTURE_MARKS[mark]}</button>)}
        </div>
        {captureStatus && <p className="muted small" role="status">{captureStatus}</p>}
        {noteError && <p className="error" role="alert">{noteError}</p>}
        <LectureOutline notes={moments} onJump={note => openMoment(note.id)} />
        <ul className="plain-list moment-list" data-testid="moment-notes">
          {moments.map(note => {
            const earlier = momentById.get(returnTo[note.id]);
            return <MomentNoteCard key={note.id} note={note} segments={liveSegments} liveActions={<>
              <button type="button" className="button quiet" onClick={() => void pin(getElapsed(), '', null, undefined, note.id)}>New live note</button>
              {earlier && <button type="button" className="button quiet" onClick={() => openMoment(earlier.id)}>Back to note at {formatStamp(earlier.atMs)}</button>}
            </>} />;
          })}
        </ul>
        <details className="general-notes" open={moments.length === 0}>
          <summary>General notes for this lecture</summary>
          <p className="muted small">Anything not tied to one moment. It saves as you type and is attached to the recording when you stop.</p>
          <NoteEditor id={lectureNote.id} recordingName={name} start={{ courseId: lectureNote.courseId, topicId: lectureNote.topicId, materialId: null }} panel onDeleted={() => undefined} />
        </details>
      </section>
      <LectureSlideCapture courseId={lectureNote.courseId} onMark={async slide => {
        if (!recordingId) throw new Error('Start a recording to mark a slide.');
        await addMomentNote({ recordingId, courseId: lectureNote.courseId, topicId: lectureNote.topicId },
          getElapsed(), '', null, undefined, slide);
      }} />
    </div>
  );
}

/** Start first, sort it out after: the name and course can be changed while the lecture records. */
function FileWhileRecording() {
  const { name, lectureNote, refile } = useRecorder();
  const { data: courses } = useLive(listCourses);
  const courseId = lectureNote?.courseId ?? '';
  const { data: topics } = useLive(() => (courseId ? listTopics(courseId) : Promise.resolve([])), [courseId]);
  const [typed, setTyped] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const save = async (next: { name?: string; courseId?: string; topicId?: string }) => {
    try {
      await refile({
        name: (next.name ?? name).trim() || name,
        courseId: (next.courseId ?? courseId) || null,
        topicId: next.courseId !== undefined ? null : (next.topicId ?? lectureNote?.topicId) || null,
      });
      setStatus('Saved.');
    } catch { setStatus('That wasn’t saved. The recording is still going.'); }
  };
  return <section className="studio record-filing" aria-labelledby="record-filing">
    <h2 id="record-filing">Name and file it</h2>
    <p className="muted small">Do this whenever you like. The recording keeps going.</p>
    <div className="inline-form">
      <label>Recording name<input value={typed ?? name} maxLength={200} onChange={(event) => setTyped(event.target.value)}
        onBlur={() => { if (typed !== null && typed.trim() !== name) void save({ name: typed }); setTyped(null); }} /></label>
      <label>{schoolWords().Course}<select value={courseId} onChange={(event) => void save({ courseId: event.target.value })}>
        <option value="">No {schoolWords().course}</option>
        {courses?.map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
      </select></label>
      {courseId && Boolean(topics?.length) && <label>Topic<select value={lectureNote?.topicId ?? ''} onChange={(event) => void save({ topicId: event.target.value })}>
        <option value="">No topic</option>
        {topics?.map((topic) => <option key={topic.id} value={topic.id}>{topic.name}</option>)}
      </select></label>}
    </div>
    <p className="muted small" role="status">{status}</p>
  </section>;
}

export function RecordPage() {
  const [params] = useSearchParams();
  const course = params.get('course') ?? '';
  const topic = params.get('topic') ?? '';
  return <RecordSetup key={JSON.stringify([course, topic])} initialCourse={course} initialTopic={topic} />;
}

function RecordSetup({ initialCourse, initialTopic }: { initialCourse: string; initialTopic: string }) {
  const { phase, error, notice, saved, savedNoteId, lectureNote, start, clearResult } = useRecorder();
  const [customTitle, setCustomTitle] = useState<string | null>(null);
  const [dateTitle] = useState(defaultName);
  const savedId = saved?.id;
  useEffect(() => {
    // A finished recording starts a fresh draft; keep edits if recording was cancelled or failed.
    if (savedId) setCustomTitle(null);
  }, [savedId]);
  const [pickedCourse, setCourseId] = useState<string | null>(initialCourse || null);
  // In class right now? Then this is almost surely that class. The student can still change it.
  const { data: classNow } = useLive(() => courseMeetingNow().catch(() => null));
  const courseId = pickedCourse ?? classNow ?? '';
  // Smart Add can arrive here already knowing where the recording belongs.
  const [topicId, setTopicId] = useState(initialTopic);
  const [source, setSource] = useState<RecordingSource>('microphone');
  const [withMicrophone, setWithMicrophone] = useState(false);
  // Kept with the other preferences, so it follows the student to their other devices.
  const liveTranscript = useDisplayPrefs().liveTranscript === 'on';
  const setLiveTranscript = (on: boolean) => setDisplayPref('liveTranscript', on ? 'on' : 'off');
  const screenAvailable = canRecordScreen();
  const { data: courses, loading: coursesLoading } = useLive(listCourses);
  const { data: savedMedia, loading: mediaLoading } = useLive(listAllMaterials);
  const selectedCourse = courses?.find((course) => course.id === courseId);
  const { data: topics, loading: topicsLoading } = useLive(() => (courseId ? listTopics(courseId) : Promise.resolve([])), [courseId]);
  const running = phase === 'recording' || phase === 'paused';
  const loadingTitle = Boolean(courseId && (coursesLoading || mediaLoading));
  const suggestedTitle = selectedCourse && savedMedia ? nextCourseRecordingTitle(selectedCourse, savedMedia) : dateTitle;
  const title = customTitle ?? (loadingTitle ? '' : suggestedTitle);
  const filedCourseId = selectedCourse?.id ?? null;
  const filedTopicId = filedCourseId && topics?.some((topic) => topic.courseId === filedCourseId && topic.id === topicId) ? topicId : null;

  return (
    <div className="page">
      <header className="workspace-page-head">
        <div><span className="workspace-eyebrow">Learn and capture</span><h1>Record a lecture</h1>
          <p className="muted">Capture the audio and take notes without stopping the recording.</p></div>
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="notice" role="status">{notice}</p>}
      {saved && (
        <div className="notice">
          <div role="status">Saved “{saved.name}”.{savedNoteId ? ' Your notes are attached to it.' : ''}</div>
          <div className="session-actions">
            <Link className="button primary" to={savedNoteId ? `/files/${saved.id}?note=${savedNoteId}` : `/files/${saved.id}`} onClick={clearResult}>
              {savedNoteId ? 'Open it with your notes' : 'Play it'}
            </Link>
          </div>
        </div>
      )}

      {running ? (
        <div className="recording-workspace">
          <Recording />
          <FileWhileRecording />
          {lectureNote && <LectureWorkspace lectureNote={lectureNote} />}
        </div>
      ) : (
        <section className="studio" aria-label="Set up a recording">
          <fieldset className="source-choice" data-tour="record-source">
            <legend>Where is the lecture?</legend>
            <label className={source === 'microphone' ? 'source chosen' : 'source'}>
              <input type="radio" name="source" checked={source === 'microphone'} onChange={() => setSource('microphone')} />
              <span><strong>In person</strong><br /><span className="muted">Records the room with your microphone.</span></span>
            </label>
            <label className={source === 'screen' ? 'source chosen' : 'source'}>
              <input type="radio" name="source" checked={source === 'screen'} disabled={!screenAvailable} onChange={() => setSource('screen')} />
              <span><strong>Virtual</strong><br /><span className="muted">{screenAvailable ? 'Records your screen and the lecture audio.' : "Needs a Chrome-based browser on a computer (Chrome, Edge, Arc, Brave or Opera). This browser or device can't record its screen."}</span></span>
            </label>
          </fieldset>
          {source === 'screen' && (
            <div className="screen-help">
              <label className="check">
                <input type="checkbox" checked={withMicrophone} onChange={(event) => setWithMicrophone(event.target.checked)} />
                Also record my microphone, for my own questions
              </label>
              <p>Your browser will ask what to share:</p>
              <ol>
                <li>If the lecture is in a browser tab, choose that tab. This is the most reliable way to capture its sound.</li>
                <li>Turn on the option to share audio. Without it, the recording will have no lecture sound.</li>
                <li>If the lecture is in the Zoom or Teams app, audio capture depends on your computer. On Windows, share your entire screen with system audio. On a Mac, join in a browser tab if you can.</li>
              </ol>
              <p className="muted">For the lecture's sound, use a Chrome-based browser: Chrome, Edge, Arc, Brave, Opera or Vivaldi. Safari and Firefox may record only the picture. Uses about 500 MB per hour of this device's space.</p>
            </div>
          )}
          {/* Start comes before the name and filing, so on a phone it's on the screen when class begins. */}
          <button
            data-tour="record-start"
            className="button primary record-button"
            disabled={phase !== 'idle' || loadingTitle || Boolean(topicId && topicsLoading)}
            onClick={() => void start({ source, withMicrophone, liveTranscript, name: title.trim() || suggestedTitle, courseId: filedCourseId, topicId: filedTopicId })}
          >
            {phase === 'starting' ? (source === 'screen' ? 'Waiting for you to choose what to share…' : 'Waiting for microphone…') : phase === 'saving' ? 'Saving recording…' : source === 'screen' ? 'Choose screen and start' : 'Start recording'}
          </button>
          <p className="muted">
            Saved to this device every 5 seconds.
            {source === 'microphone' && ' On a phone, keep this page open and the screen unlocked, because locking it can stop the microphone.'}
          </p>
          <h2 className="record-details-heading">Name and file it</h2>
          <p className="muted small">Optional. It already has a name, and you can change this while it records.</p>
          {pickedCourse === null && selectedCourse && <p className="muted small" role="status" data-testid="course-guess">{selectedCourse.name} is meeting now, so this is filed there.</p>}
          <div className="inline-form">
            <label>Recording name<input value={title} placeholder={loadingTitle ? 'Finding the next lecture…' : suggestedTitle} onChange={(event) => setCustomTitle(event.target.value)} /></label>
            <label><span id="record-course-label">{schoolWords().Course}</span>
              <select aria-labelledby="record-course-label" value={courseId} onChange={(event) => { setCourseId(event.target.value); setTopicId(''); }}>
                <option value="">No {schoolWords().course}</option>
                {courses?.map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
              </select>
            </label>
            {courseId && (
              <label><span id="record-topic-label">Topic</span>
                <select aria-labelledby="record-topic-label" value={topicId} onChange={(event) => setTopicId(event.target.value)}>
                  <option value="">No topic</option>
                  {topics?.map((topic) => <option key={topic.id} value={topic.id}>{topic.name}</option>)}
                </select>
              </label>
            )}
          </div>
          {courseId && !coursesLoading && !selectedCourse && (
            <p className="notice" role="status">That {schoolWords().course} is unavailable. Choose another, or record without filing it.</p>
          )}
          <label className="check live-choice">
            <input type="checkbox" checked={liveTranscript} onChange={(event) => setLiveTranscript(event.target.checked)} />
            <span>Live transcript while it records <span className="muted">(made on this device, not sent to a speech service; the first time downloads a speech model. If you sign in, saved text can sync across devices.)</span></span>
          </label>
        </section>
      )}

      <Interrupted />

      {!running && (
        <section aria-labelledby="other-recorder" className="record-elsewhere">
          <h2 id="other-recorder">Recorded somewhere else?</h2>
          <p className="muted">Add audio or video from your phone's recorder app or anywhere else.</p>
          <AddFiles courseId={filedCourseId} topicId={filedTopicId} />
        </section>
      )}
    </div>
  );
}
