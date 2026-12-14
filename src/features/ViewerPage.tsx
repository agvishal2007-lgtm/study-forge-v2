import './ViewerPage.css';
import { useSchoolWords, schoolWords } from '../data/schoolLevel';
import { rtfToText } from '../data/rtfText';
import { readZipEntries } from '../data/zipReader';
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type RefObject, type SyntheticEvent } from 'react';
import { RecordingNotes } from '../components/RecordingNotes';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { NewNoteButton, NoteList } from '../components/NoteList';
import { NoteEditor } from './NoteEditorPage';
import { RecordingExport } from '../components/RecordingExport';
import { listNotes } from '../data/notes';
import { useStillHere } from '../components/useStillHere';
import { readBlob } from '../data/blobs';
import { addPageNote } from '../data/reading';
import { RelatedAssignments } from '../components/RelatedWork';
import { OnlineBookTools } from '../components/OnlineBookTools';
import { formatBytes, KIND_LABEL, kindOf, olderOfficeAdvice } from '../data/format';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { categorize, LINK_CATEGORIES, LINK_CATEGORY_LABEL, siteOf, type LinkCategory } from '../data/linkRules';
import { addResourceLink, fileMaterial, getCourse, getMaterial, listAllCourses, listResourceLinks, listTopics, removeResourceLink, setMaterialStatus, setPinned, updateLink } from '../data/store';
import type { Material } from '../data/types';
import { TranscriptPanel } from './TranscriptPanel';
import { useLive } from '../data/useLive';
import { getActiveAccount } from '../data/account';
import { FromDrive } from '../components/FromDrive';
import { CitedSourcePassage } from '../components/CitedSourcePassage';
import { citationPdfPage, parseSourcePassage, resolveSourcePassage } from '../data/sourcePassage';
import { readPdfStudyPages } from '../data/pasteFiles';
import { PassageReader } from '../components/PassageReader';
import { StudyRecap } from '../components/StudyRecap';
import { canReadStudyFile, materialStudyPath, readStudyFile, readIndexedStudyPages } from '../data/materialStudySource';
import { lectureSectionSource, recordingSourceTime } from '../data/readingCards';

const PdfViewer = lazy(() => import('./PdfViewer').then((module) => ({ default: module.PdfViewer })));
const OfficeViewer = lazy(() => import('./OfficeViewer').then((module) => ({ default: module.OfficeViewer })));
const OpenDocViewer = lazy(() => import('./OpenDocViewer').then((module) => ({ default: module.OpenDocViewer })));
const TEXT_LIMIT = 2 * 1024 * 1024;

/** What's inside a zip, listed by name. Nothing is unpacked or opened, so nothing in it can run. */
function ArchiveView({ blob }: { blob: Blob }) {
  const [names, setNames] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    readZipEntries(blob).then((entries) => active && setNames([...entries.keys()].filter((name) => !name.endsWith('/')).sort()), () => active && setFailed(true));
    return () => { active = false; };
  }, [blob]);
  if (failed) return <p className="notice">This zip couldn't be read. The original is safe, and you can download it.</p>;
  if (names === null) return <p className="muted">Opening file…</p>;
  return (
    <div data-testid="archive-view">
      <p className="muted">{names.length} {names.length === 1 ? 'file' : 'files'} inside. Nothing is unpacked or opened here; download the zip to use them.</p>
      <ul className="archive-list">{names.slice(0, 500).map((name) => <li key={name}>{name}</li>)}</ul>
      {names.length > 500 && <p className="muted">And {names.length - 500} more.</p>}
    </div>
  );
}

function TextView({ blob, rtf = false }: { blob: Blob; rtf?: boolean }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    // An RTF document shows its words, not its formatting codes.
    void blob.slice(0, TEXT_LIMIT).text().then((value) => active && setText(rtf ? rtfToText(value) : value));
    return () => { active = false; };
  }, [blob, rtf]);
  if (text === null) return <p className="muted">Opening file…</p>;
  return (
    <>
      {blob.size > TEXT_LIMIT && <p className="notice">Showing the first 2 MB. Download the file to see all of it.</p>}
      <pre className="text-view" tabIndex={0}>{text}</pre>
    </>
  );
}

function ImageView({ url, name }: { url: string; name: string }) {
  const [zoom, setZoom] = useState(1);
  return (
    <>
      <div className="tools" role="group" aria-label="Image controls">
        <button className="button" disabled={zoom <= 0.5} onClick={() => setZoom(zoom - 0.25)} aria-label="Zoom out">−</button>
        <span>{Math.round(zoom * 100)}%</span>
        <button className="button" disabled={zoom >= 3} onClick={() => setZoom(zoom + 0.25)} aria-label="Zoom in">+</button>
      </div>
      <div className="pdf-stage"><img src={url} alt={name} style={{ width: `${zoom * 100}%` }} /></div>
    </>
  );
}

/** Browser recordings often don't state their length, which breaks the seek bar until it's measured. */
function measureLength(event: SyntheticEvent<HTMLMediaElement>, startAt = 0) {
  const media = event.currentTarget;
  const seek = () => {
    media.currentTime = Number.isFinite(media.duration) ? Math.min(startAt, media.duration) : startAt;
  };
  if (Number.isFinite(media.duration)) { if (startAt > 0) seek(); return; }
  media.addEventListener('timeupdate', () => {
    // Don't undo a real seek if the student chose a timestamp while the duration was measured.
    if (!Number.isFinite(media.duration) || media.currentTime >= media.duration - 0.05) seek();
  }, { once: true });
  media.currentTime = 1e101;
}

function Filing({ material }: { material: Material }) {
  const { data } = useLive(async () => ({
    courses: await listAllCourses(),
    topics: material.courseId ? await listTopics(material.courseId) : [],
    links: await listResourceLinks(material.id),
  }), [material.courseId, material.id]);
  const [failure, setFailure] = useState('');
  const [alsoCourse, setAlsoCourse] = useState('');
  const { data: alsoTopics } = useLive(() => (alsoCourse ? listTopics(alsoCourse) : Promise.resolve([])), [alsoCourse]);
  const move = (courseId: string | null, topicId: string | null) => {
    setFailure('');
    fileMaterial(material.id, courseId, topicId).catch((error: Error) => setFailure(`The file wasn't moved. ${error.message}`));
  };
  if (!data) return null;
  const nameOf = (courseId: string) => data.courses.find((course) => course.id === courseId)?.name ?? 'a course';
  return (
    <div className="filing">
      <label>{schoolWords().Course}
        <select value={material.courseId ?? ''} onChange={(event) => move(event.target.value || null, null)}>
          <option value="">No {schoolWords().course}</option>
          {data.courses.filter((course) => course.status !== 'trashed').map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
        </select>
      </label>
      {material.courseId && (
        <label>Topic
          <select value={material.topicId ?? ''} onChange={(event) => move(material.courseId, event.target.value || null)}>
            <option value="">No topic</option>
            {data.topics.map((topic) => <option key={topic.id} value={topic.id}>{topic.name}</option>)}
          </select>
        </label>
      )}

      <div className="also-in" data-testid="also-in">
        <h2>Also in</h2>
        <p className="muted small">
          The same file or link can belong to more than one course or topic. Nothing is copied, and taking it out of
          one place never removes it from the others or deletes it.
        </p>
        {data.links.length > 0
          ? (
            <ul className="plain-list">
              {data.links.map((link) => (
                <li key={link.id}>
                  <span>{nameOf(link.courseId)}<TopicName courseId={link.courseId} topicId={link.topicId} /></span>
                  <button
                    className="text-button danger-text"
                    onClick={() => void removeResourceLink(link.id)}
                    aria-label={`Take it out of ${nameOf(link.courseId)}`}
                  >
                    Take it out
                  </button>
                </li>
              ))}
            </ul>
          )
          : <p className="muted">Only where it is filed above.</p>}
        <div className="also-add">
          <label>Add it to
            <select value={alsoCourse} onChange={(event) => setAlsoCourse(event.target.value)}>
              <option value="">Choose a course</option>
              {data.courses.filter((course) => course.status !== 'trashed').map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
            </select>
          </label>
          {alsoCourse && (
            <label>Topic (optional)
              <select
                onChange={(event) => {
                  const chosen = event.target.value;
                  if (!chosen) return;
                  void addResourceLink(material.id, alsoCourse, chosen === '__course__' ? null : chosen);
                  setAlsoCourse('');
                }}
                defaultValue=""
              >
                <option value="" disabled>Choose, or add to the whole course</option>
                <option value="__course__">The whole course</option>
                {(alsoTopics ?? []).map((topic) => <option key={topic.id} value={topic.id}>{topic.name}</option>)}
              </select>
            </label>
          )}
        </div>
      </div>
      {failure && <p className="error" role="alert">{failure}</p>}
    </div>
  );
}

/** The name of a topic inside another course, looked up on its own so the list stays simple. */
function TopicName({ courseId, topicId }: { courseId: string; topicId: string | null }) {
  const { data } = useLive(() => (topicId ? listTopics(courseId) : Promise.resolve([])), [courseId, topicId]);
  if (!topicId) return null;
  const topic = data?.find((candidate) => candidate.id === topicId);
  return <span className="muted"> · {topic?.name ?? 'a topic'}</span>;
}

export default function ViewerPage() {
  const { id = '' } = useParams();
  return <FileResourceView id={id} key={id} />;
}

function FileResourceView({ id }: { id: string }) {
  const words = useSchoolWords();
  const [params, setParams] = useSearchParams();
  const citation = params.getAll('cite').length === 1 ? params.get('cite') ?? '' : '';
  const timestamp = params.getAll('atMs');
  const sectionKeys = params.getAll('section');
  const requestedMoment = timestamp.length === 1 ? recordingSourceTime(timestamp[0]) : null;
  const selectedSection = sectionKeys.length === 1 && lectureSectionSource(id, sectionKeys[0], requestedMoment) ? sectionKeys[0] : undefined;
  const startAt = (sectionKeys.length === 0 || selectedSection ? requestedMoment ?? 0 : 0) / 1000;
  const startPage = Number(params.get('page')) || null;
  // The note open beside the file. It lives in the address, so reloading keeps the same pair open.
  const beside = params.get('note');
  // On a phone the two can't both fit, so one shows at a time. Both stay open underneath, so
  // switching keeps the place in each.
  const [pane, setPane] = useState<'file' | 'note'>('file');
  const fileTab = useRef<HTMLButtonElement>(null);
  const openBeside = (noteId: string | null) => {
    const next = new URLSearchParams(params);
    if (noteId) next.set('note', noteId);
    else next.delete('note');
    setParams(next, { replace: true });
    setPane(noteId ? 'note' : 'file');
  };
  const navigate = useNavigate();
  const stage = useRef<HTMLDivElement>(null);
  const enterFull = useRef<HTMLButtonElement>(null);
  const exitFull = useRef<HTMLButtonElement>(null);
  const restoreFullFocus = useRef(false);
  const media = useRef<HTMLMediaElement | null>(null);
  const stillHere = useStillHere();
  const [failure, setFailure] = useState('');
  const [viewFailure, setViewFailure] = useState('');
  const [full, setFull] = useState(false);
  const { data: material, loading } = useLive(() => getMaterial(id), [id]);
  const { data: loadedBlob, error: blobError, loading: blobLoading } = useLive(() => readBlob(id), [id]);
  // Storage reissues File objects on every database notification. Treat the same verified
  // snapshot as one blob so that saving a note or pin does not reset recording playback.
  const blobIdentity = loadedBlob && material?.id === id
    ? JSON.stringify([id, material.hash, loadedBlob.size, loadedBlob.type, loadedBlob instanceof File ? loadedBlob.lastModified : null])
    : null;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const blob = useMemo(() => blobIdentity ? loadedBlob : null, [blobIdentity]);
  const [url, setUrl] = useState<string | null>(null);
  const [citedFile, setCitedFile] = useState<{ token: string; source: Blob; text: string; page: number | null } | null>(null);
  const currentCitation = citedFile?.token === citation && citedFile?.source === blob ? citedFile : null;
  const citedPage = currentCitation?.page ?? null;
  useEffect(() => {
    setCitedFile(null);
    if (!citation || !blob || !material || !canReadStudyFile(material)) return;
    let active = true;
    void (async () => {
      let text = '';
      let page: number | null = null;
      const range = parseSourcePassage(citation);
      if (range) {
        try {
          if (kindOf(material) === 'pdf' || material.mimeType === 'application/pdf') {
            let pages = await readPdfStudyPages(blob, range.end + 151);
            text = pages.join('\n\n');
            if (!resolveSourcePassage(text, citation) && !pages.some(part => part.trim())) {
              const indexed = await readIndexedStudyPages(material.id);
              if (indexed.length) { pages = indexed; text = pages.join('\n\n'); }
            }
            if (resolveSourcePassage(text, citation)) page = citationPdfPage(pages, range);
          } else text = await readStudyFile(blob, material);
        } catch { /* Keep viewing the original if its citation can’t be checked. */ }
      }
      if (active) setCitedFile({ token: citation, source: blob, text, page });
    })();
    return () => { active = false; };
  }, [citation, blob, material?.name, material?.mimeType]);

  const { data: notes } = useLive(async () => (await listNotes()).filter((note) => note.materialId === id), [id]);

  // Files read back from storage lose their type, and some browsers need it to play them.
  const mimeType = material?.mimeType;
  useEffect(() => {
    if (!blob) return;
    const created = URL.createObjectURL(blob.type || !mimeType ? blob : blob.slice(0, blob.size, mimeType));
    setUrl(created);
    return () => URL.revokeObjectURL(created);
  }, [blob, mimeType]);

  useEffect(() => {
    const sync = () => setFull(document.fullscreenElement === stage.current);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  useEffect(() => {
    if (full) exitFull.current?.focus({ preventScroll: true });
    else if (restoreFullFocus.current) {
      enterFull.current?.focus({ preventScroll: true });
      restoreFullFocus.current = false;
    }
  }, [full]);

  useEffect(() => {
    if (!beside) return;
    const showFileAtPage = () => {
      setPane('file');
      if (fileTab.current?.getClientRects().length) fileTab.current.focus({ preventScroll: true });
    };
    window.addEventListener('study-forge-goto-page', showFileAtPage);
    return () => window.removeEventListener('study-forge-goto-page', showFileAtPage);
  }, [beside]);

  // The trail back up: through its course when it has one, otherwise through the Library.
  const { data: owner } = useLive(
    async () => (material?.courseId ? (await getCourse(material.courseId)) ?? null : null),
    [material?.courseId],
  );

  if (loading && !material) return <p className="page muted">Loading…</p>;
  if (!material) return <div className="page"><h1>This file isn't here</h1><p>It may have been deleted.</p><Link className="button" to="/library">Go to Library</Link></div>;

  const trailFor = (name: string) => (owner
    ? [{ label: words.Courses, to: '/courses' }, { label: owner.name, to: `/courses/${owner.id}` }, { label: name }]
    : [{ label: 'Library', to: '/library' }, { label: name }]);

  if (material.kind === 'link') {
    const leaveForBin = async () => {
      try {
        const destination = material.courseId ? `/courses/${material.courseId}` : '/library';
        await setMaterialStatus(material.id, 'trashed');
        if (stillHere.current) navigate(destination, { replace: true });
      } catch (error) {
        setFailure(`The link wasn't moved. ${(error as Error).message}`);
      }
    };
    return (
      <div className="page viewer file-viewer">
        <Breadcrumbs trail={trailFor(material.name)} />
        <header className="viewer-head">
          <div>
            <h1>{material.name}</h1>
            <p className="muted">{LINK_CATEGORY_LABEL[material.category]}{siteOf(material.url) && ` · ${siteOf(material.url)}`}</p>
          </div>
          <a className="button primary" href={material.url} target="_blank" rel="noopener noreferrer">Open in a new tab</a>
        </header>
        {failure && <p className="error" role="alert">{failure}</p>}
        <p className="link-address"><a href={material.url} target="_blank" rel="noopener noreferrer">{material.url}</a></p>
        <p className="notice" data-testid="link-notice">
          This is a saved address, not a copy of the page. Study Forge has not downloaded or imported anything behind
          it, a site that needs your login will still ask for it, and removing this link never changes or deletes the
          original.
        </p>
        {(material.category === 'textbook' || (material.category === 'other' && categorize(material.url) === 'textbook')) && <OnlineBookTools materialId={material.id} url={material.url} />}
        <section className="file-notes" aria-labelledby="file-notes-heading">
          <h2 id="file-notes-heading">Notes on this link</h2>
          <NewNoteButton courseId={material.courseId} topicId={material.topicId} materialId={material.id} />
          {notes && notes.length > 0 && <NoteList notes={notes} />}
        </section>
        <RelatedAssignments materialId={material.id} courseId={material.courseId} />
        <section className="file-viewer-manage" aria-labelledby="manage-link-heading">
          <h2 id="manage-link-heading">Manage saved link</h2>
          <label className="link-kind">Kind
            <select value={material.category} onChange={(event) => { void updateLink(material.id, { category: event.target.value as LinkCategory }).catch((error: Error) => setFailure(`That wasn't saved. ${error.message}`)); }}>
              {LINK_CATEGORIES.map((option) => <option key={option} value={option}>{LINK_CATEGORY_LABEL[option]}</option>)}
            </select>
          </label>
          <Filing material={material} />
          <button className="text-button danger-text" onClick={() => void leaveForBin()}>Move to Trash</button>
        </section>
      </div>
    );
  }

  const kind = kindOf(material);
  const fallback = (reason: string) => (
    <div className="notice" data-testid="viewer-fallback">
      <p>{reason}</p>
      {url && <a className="button" href={url} download={material.name}>Download {material.name}</a>}
    </div>
  );
  const fail = (what: string) => setViewFailure(what);

  const toggleFull = async () => {
    if (full) {
      if (document.fullscreenElement === stage.current) {
        try { await document.exitFullscreen(); } catch { return; }
      } else setFull(false);
      return;
    }
    restoreFullFocus.current = true;
    if (beside && pane === 'note') {
      setPane('file');
      setFull(true);
      return;
    }
    try {
      if (!stage.current?.requestFullscreen) throw new Error('Fullscreen is unavailable');
      await stage.current.requestFullscreen();
    } catch {
      // Some phones don't allow full screen for page content, so use the whole window.
      setFull((value) => !value);
    }
  };

  let body;
  if (blobLoading && !blob) body = <p className="muted">Opening file…</p>;
  else if (blobError) body = <p className="error" role="alert">This file couldn't be read. {blobError.message}</p>;
  else if (!blob && getActiveAccount() && material) body = <FromDrive material={material} email={getActiveAccount()?.email} />;
  else if (!blob) body = <p className="error" role="alert">This file is no longer on this device. The browser may have cleared it, or it was deleted in another tab.</p>;
  else if (viewFailure) body = fallback(`Study Forge couldn't display this ${KIND_LABEL[kind].toLowerCase()} file, but the original is safe. You can download it and open it in another app.`);
  else if (kind === 'pdf') body = <Suspense fallback={<p className="muted">Opening PDF…</p>}><PdfViewer key={citedPage ?? startPage ?? 'saved'} initialPage={citedPage ?? startPage} blob={blob} onFail={fail} materialId={material.id} onNotePage={(page) => { void addPageNote({ materialId: material.id, courseId: material.courseId, topicId: material.topicId }, page).then((note) => openBeside(note.id)); }} /></Suspense>;
  else if (kind === 'word' || kind === 'sheet' || kind === 'slides') body = <Suspense fallback={<p className="muted">Opening file…</p>}><OfficeViewer kind={kind} blob={blob} onFail={fail} initialSlide={startPage} /></Suspense>;
  else if (kind === 'opendoc' || kind === 'ebook') body = <Suspense fallback={<p className="muted">Opening file…</p>}><OpenDocViewer blob={blob} name={material.name} materialId={material.id} onFail={fail} /></Suspense>;
  else if (kind === 'code') body = <TextView blob={blob} />;
  else if (!url) body = kind === 'text' ? <TextView blob={blob} rtf={/\.rtf$/i.test(material.name)} /> : <p className="muted">Opening file…</p>;
  else if (kind === 'image') body = <ImageView url={url} name={material.name} />;
  else if (kind === 'audio') body = <audio key={startAt} ref={media as RefObject<HTMLAudioElement>} controls src={url} data-testid="audio-player" onLoadedMetadata={event => measureLength(event, startAt)} onError={() => fail('audio')} />;
  else if (kind === 'video') body = <video key={startAt} ref={media as RefObject<HTMLVideoElement>} controls playsInline src={url} data-testid="video-player" onLoadedMetadata={event => measureLength(event, startAt)} onError={() => fail('video')} />;
  else if (kind === 'text') body = <TextView blob={blob} rtf={/\.rtf$/i.test(material.name)} />;
  else if (kind === 'archive') body = <ArchiveView blob={blob} />;
  else if (olderOfficeAdvice(material.name)) body = fallback(olderOfficeAdvice(material.name));
  else body = fallback("Study Forge can't display this file type yet, but the original is safe. You can download it and open it in another app.");

  return (
    <div className="page viewer file-viewer">
      <Breadcrumbs trail={trailFor(material.name)} />
      <header className="viewer-head">
        <div>
          <h1>{material.name}</h1>
          <p className="muted">{KIND_LABEL[kind]}, {formatBytes(material.size)}</p>
        </div>
        <div className="row-actions file-viewer-actions" role="group" aria-label="File actions">
          {url && <a className="button" href={url} download={material.name}>Download</a>}
          {blob && !full && <button className="button" ref={enterFull} onClick={() => void toggleFull()}>Full screen</button>}
          {!beside && <button className="button" aria-label="Write notes beside this" onClick={() => openBeside(crypto.randomUUID())}>Notes</button>}
        </div>
      </header>
      {currentCitation && <CitedSourcePassage token={citation} text={currentCitation.text} actions={citedPage && (
        <a className="button" href="#pdf-cited-page" onClick={event => {
          event.preventDefault();
          setPane('file');
          window.dispatchEvent(new CustomEvent('study-forge-goto-page', { detail: citedPage }));
          requestAnimationFrame(() => { stage.current?.focus({ preventScroll: true }); stage.current?.scrollIntoView({ block: 'start' }); });
        }}>View PDF page {citedPage}</a>
      )} />}
      {beside && (
        <div className="pane-switch" role="group" aria-label="Show">
          <button ref={fileTab} type="button" className="button" aria-pressed={pane === 'file'} onClick={() => setPane('file')}>File</button>
          <button type="button" className="button" aria-pressed={pane === 'note'} onClick={() => setPane('note')}>Notes</button>
        </div>
      )}
      <div className={beside ? `workspace-split showing-${pane}` : undefined}>
        <div id={citedPage ? 'pdf-cited-page' : undefined} ref={stage} className={full ? 'stage full' : 'stage'} role={citedPage ? 'region' : undefined} aria-label={citedPage ? 'PDF reader' : undefined} tabIndex={citedPage ? -1 : undefined}>
          {blob && full && <div className="file-viewer-exit"><button className="button" ref={exitFull} onClick={() => void toggleFull()}>Exit full screen</button></div>}
          {body}
        </div>
        {beside && (
          <aside className="beside" aria-label="Notes beside this file">
            <div className="beside-head">
              <h2>Notes beside this file</h2>
              <button className="text-button" onClick={() => openBeside(null)}>Close notes</button>
            </div>
            {notes && notes.length > 1 && (
              <label className="beside-pick">Open note
                <select value={beside} onChange={(event) => openBeside(event.target.value)}>
                  {notes.map((note) => <option key={note.id} value={note.id}>{note.title || 'Untitled note'}</option>)}
                  {!notes.some((note) => note.id === beside) && <option value={beside}>New note</option>}
                </select>
              </label>
            )}
            <NoteEditor
              key={beside}
              id={beside}
              panel
              start={{ courseId: material.courseId, topicId: material.topicId, materialId: material.id }}
              onDeleted={() => openBeside(null)}
            />
          </aside>
        )}
      </div>
      {failure && <p className="error" role="alert">{failure}</p>}
      {(kind === 'audio' || kind === 'video') && requestedMoment !== null && (!sectionKeys.length || selectedSection) && !blob && !blobLoading && (
        <p className="notice">Restore this recording to this device to play the source passage at its saved time.</p>
      )}
      {(kind === 'audio' || kind === 'video') && blob && <RecordingNotes key={`recording-notes-${selectedSection ?? material.id}`} material={material} media={media} initialSection={selectedSection} citation={selectedSection ? citation : undefined} />}
      {(kind === 'audio' || kind === 'video') && <TranscriptPanel key={material.id} material={material} blob={blob ?? null} show={params.get('transcript') === 'show'} citation={sectionKeys.length ? undefined : citation} />}
      {material.status !== 'trashed' && (canReadStudyFile(material) || kind === 'audio' || kind === 'video') && <p className="session-actions">
        <Link className="button" to={`/study/create?material=${encodeURIComponent(material.id)}`}>Combine with other sources</Link>
      </p>}
      {blob && canReadStudyFile(material) && material.status !== 'trashed' && (
        <>
          <section className="file-notes" aria-labelledby="file-study-heading">
            <h2 id="file-study-heading">Study this file</h2>
            <p className="muted small">Use the text in this file to draft study notes, flashcards, or a practice set.</p>
            <Link className="button" to={materialStudyPath(material.id)}>Make study materials</Link>
          </section>
          <PassageReader key={blobIdentity} sourcePath={`/files/${encodeURIComponent(material.id)}`} selectionRoot={stage} read={() => readStudyFile(blob, material)} />
          <StudyRecap key={material.id} title={material.name} sourcePath={`/files/${encodeURIComponent(material.id)}`} readSource={() => readStudyFile(blob, material)} />
        </>
      )}
      <section className="file-notes" aria-labelledby="file-notes-heading">
        <h2 id="file-notes-heading">Notes on this file</h2>
        <div className="row-actions">
          {beside && <button className="button" onClick={() => openBeside(crypto.randomUUID())}>Write notes beside this</button>}
          {notes && notes.length > 0 && !beside && (
            <button className="button" onClick={() => openBeside(notes[0].id)}>Open the latest beside it</button>
          )}
          <NewNoteButton courseId={material.courseId} topicId={material.topicId} materialId={material.id} label="New note on its own page" />
        </div>
        {notes && notes.length > 0 && <NoteList notes={notes} />}
      </section>
      <RelatedAssignments materialId={material.id} courseId={material.courseId} />
      {blob && (kind === 'audio' || kind === 'video') && <RecordingExport blob={blob} name={material.name} isVideo={kind === 'video'} />}
      <section className="file-viewer-manage" aria-labelledby="manage-file-heading">
        <h2 id="manage-file-heading">Manage file</h2>
        <Filing material={material} />
        <div className="row-actions">
          <button className="button" aria-pressed={Boolean(material.pinnedAt)} onClick={() => void setPinned(material.id, !material.pinnedAt)}>
            {material.pinnedAt ? 'Unpin' : 'Pin'}
          </button>
          <button
            className="text-button danger-text"
            onClick={async () => {
              try {
                const destination = material.courseId ? `/courses/${material.courseId}` : '/library';
                await setMaterialStatus(material.id, 'trashed');
                if (stillHere.current) navigate(destination, { replace: true });
              } catch (error) {
                setFailure(`The file wasn't moved. ${(error as Error).message}`);
              }
            }}
          >
            Move to Trash
          </button>
        </div>
      </section>
    </div>
  );
}
