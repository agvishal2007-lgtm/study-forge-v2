import { useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import { kindOf } from '../data/format';
import type { RenderTask } from 'pdfjs-dist';
import type { Material } from '../data/types';
import { isLectureDeck, openLectureSlidePreview, readLectureSlideDeck, type LectureSlideDeck, type LectureSlidePreviewData } from '../data/lectureSlideDeck';
import { lectureSlideAt, lectureSlideLink, slideMarkers, type LectureSlide } from '../data/lectureSlides';
import { formatStamp, type MomentNote } from '../data/momentRules';
import { getMaterial, listMaterials, materialsForCourse } from '../data/store';
import { useLive } from '../data/useLive';

function InlineLectureSlide({ material, page }: { material: Material; page: number }) {
  const [preview, setPreview] = useState<LectureSlidePreviewData | null>(null);
  const [failure, setFailure] = useState('');
  const [pageError, setPageError] = useState('');
  const [painted, setPainted] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let active = true;
    let opened: LectureSlidePreviewData | undefined;
    setPreview(null);
    setFailure('');
    void openLectureSlidePreview(material).then(result => {
      if (!active) { void result.close().catch(() => undefined); return; }
      opened = result;
      setPreview(result);
    }, problem => { if (active) setFailure((problem as Error).message); });
    return () => {
      active = false;
      void opened?.close().catch(() => undefined);
    };
  }, [material.id, material.hash]);

  useEffect(() => {
    let active = true;
    let draw: RenderTask | undefined;
    setPainted(0);
    setPageError('');
    if (preview?.kind !== 'pdf') return;
    void (async () => {
      try {
        const document = preview.document;
        if (page > document.numPages) throw new Error('This page is no longer in the saved version of the deck.');
        const pdfPage = await document.getPage(page);
        if (!active || !canvas.current) return;
        const natural = pdfPage.getViewport({ scale: 1 });
        const viewport = pdfPage.getViewport({ scale: Math.min(1.5, 650 / natural.width, 730 / natural.height) });
        const target = canvas.current;
        const context = target.getContext('2d');
        if (!context) throw new Error('This browser cannot draw the page.');
        target.width = Math.max(1, Math.round(viewport.width));
        target.height = Math.max(1, Math.round(viewport.height));
        draw = pdfPage.render({ canvas: target, canvasContext: context, viewport });
        await draw.promise;
        if (active) setPainted(page);
      } catch (problem) { if (active) setPageError((problem as Error).message); }
    })();
    return () => { active = false; draw?.cancel(); };
  }, [preview, page]);

  const slide = preview?.kind === 'slides' ? preview.slides[page - 1] : undefined;
  const href = lectureSlideLink({ materialId: material.id, page });
  return <div data-testid="lecture-inline-slide">
    {!preview && !failure && <p className="muted small">Opening the saved preview…</p>}
    {(failure || pageError) && <p className="muted small">{failure || pageError}</p>}
    {preview?.kind === 'pdf' && <canvas key={page} ref={canvas} data-page={painted || undefined} data-testid="lecture-slide-canvas"
      aria-label={`PDF page ${page} preview`} role="img" hidden={!painted}
      style={{ display: painted ? 'block' : 'none', maxWidth: '100%', height: 'auto', border: '1px solid var(--line)' }} />}
    {preview?.kind === 'slides' && (slide ? <div>
      <p className="muted small">PowerPoint text preview. Open the original for pictures and layout.</p>
      <strong>{slide.title || `Slide ${page}`}</strong>
      {slide.paragraphs.slice(0, 8).map((paragraph, index) => <p key={index}>{paragraph.slice(0, 400)}</p>)}
      {!slide.paragraphs.length && <p className="muted small">No slide body text to preview.</p>}
      {slide.notes.length > 0 && <details><summary>Speaker notes excerpt</summary>
        {slide.notes.slice(0, 5).map((note, index) => <p key={index}>{note.slice(0, 400)}</p>)}
      </details>}
    </div> : <p className="muted small">This slide is no longer in the saved version of the deck.</p>)}
    <Link to={href} target="_blank" rel="noreferrer" className="text-button">Open original in a new tab</Link>
  </div>;
}

/** Selecting and browsing a course deck never records a mark until the user presses Mark. */
export function LectureSlideCapture({ courseId, onMark }: {
  courseId: string | null;
  onMark: (slide: LectureSlide) => Promise<void>;
}) {
  const heading = useId();
  const { data: materials, error } = useLive(() => courseId ? materialsForCourse(courseId) : listMaterials(), [courseId]);
  const decks = (materials ?? []).filter(isLectureDeck);
  const [selectedId, setSelectedId] = useState('');
  const [preview, setPreview] = useState<{ id: string; deck: LectureSlideDeck } | null>(null);
  const [page, setPage] = useState(1);
  const [failure, setFailure] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const busy = useRef(false);
  const loadId = useRef(0);
  const selected = decks.find(item => item.id === selectedId);
  const deck = selected && preview?.id === selectedId ? preview.deck : null;

  async function select(id: string) {
    const token = ++loadId.current;
    setSelectedId(id);
    setPage(1);
    setPreview(null);
    setShowPreview(false);
    setFailure('');
    setNotice('');
    if (!id) return;
    const material = decks.find(item => item.id === id);
    if (!material) return;
    try {
      const loaded = await readLectureSlideDeck(material);
      if (loadId.current === token) setPreview({ id, deck: loaded });
    } catch (problem) {
      if (loadId.current === token) setFailure((problem as Error).message);
    }
  }

  async function mark() {
    if (!deck || !selected || busy.current) return;
    busy.current = true;
    setSaving(true);
    setFailure('');
    setNotice('');
    const kind = deck.kind === 'pdf' ? 'Page' : 'Slide';
    try {
      await onMark({ materialId: selected.id, page });
      setNotice(`${kind} ${page} pinned to the recording.`);
    } catch (problem) {
      setFailure(problem instanceof Error ? problem.message : 'This slide marker could not be saved.');
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  const label = deck?.kind === 'pdf' ? 'Page' : 'Slide';
  return <section className="lecture-notes" aria-labelledby={heading} data-testid="lecture-slide-capture">
    <h2 id={heading}>Slides for this lecture</h2>
    <p className="muted small">Choose a saved deck. Browse without changing the recording, then mark the page the instructor is on.</p>
    {error && <p className="error" role="alert">Could not list your saved slides.</p>}
    {materials && decks.length === 0 && <p className="muted small">{courseId ? 'This class' : 'Your Library'} has no saved PDF or PowerPoint deck.</p>}
    {decks.length > 0 && <label>Lecture slide deck
      <select value={selected ? selectedId : ''} disabled={saving} onChange={event => void select(event.target.value)}>
        <option value="">Choose a PDF or PowerPoint</option>
        {decks.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>}
    {selected && !deck && !failure && <p className="muted small" role="status">Reading the saved deck…</p>}
    {deck && <div>
      <p><strong>{label} {page} of {deck.pageCount}</strong>{deck.labels[page - 1] ? ` · ${deck.labels[page - 1]}` : ''}</p>
      <div className="row-actions" role="group" aria-label="Choose the lecture slide or page">
        <button type="button" className="button" onClick={() => setPage(current => current - 1)} disabled={saving || page <= 1}>Previous {label.toLowerCase()}</button>
        <button type="button" className="button" onClick={() => setPage(current => current + 1)} disabled={saving || page >= deck.pageCount}>Next {label.toLowerCase()}</button>
        <button type="button" className="button primary" onClick={() => void mark()} disabled={saving}>Mark {label.toLowerCase()} {page} now</button>
      </div>
      <button type="button" className="text-button" aria-expanded={showPreview}
        onClick={() => setShowPreview(value => !value)}>{showPreview ? 'Hide inline preview' : 'Show inline preview'}</button>
      {showPreview && selected && <InlineLectureSlide key={selected.id} material={selected} page={page} />}
    </div>}
    {notice && <p className="muted small" role="status">{notice}</p>}
    {failure && <p className="error small" role="alert">{failure}{!deck && selected && <> <Link target="_blank" rel="noreferrer"
      to={lectureSlideLink({ materialId: selected.id, page: 1 })}>Open original in a new tab</Link></>}</p>}
  </section>;
}

/** Playback follows an explicit marker, never guessing which slide the lecturer showed. */
export function LectureSlideReview({ notes, media, onJump }: {
  notes: MomentNote[];
  media: RefObject<HTMLMediaElement | null>;
  onJump: (note: MomentNote) => void;
}) {
  const heading = useId();
  const markers = useMemo(() => slideMarkers(notes), [notes]);
  const ids = [...new Set(markers.map(note => note.lectureSlide.materialId))].sort().join(',');
  const { data: materials } = useLive(async () => {
    const records = await Promise.all((ids ? ids.split(',') : []).map(id => getMaterial(id)));
    return new Map(records.flatMap(record => record && record.status !== 'trashed' && record.kind === 'upload'
      ? [[record.id, record] as const] : []));
  }, [ids]);
  const [at, setAt] = useState(0);
  const [showPreview, setShowPreview] = useState(false);
  useEffect(() => {
    const element = media.current;
    if (!element || !ids) return;
    const update = () => {
      const played = Math.round(element.currentTime * 1000);
      const duration = Math.round(element.duration * 1000);
      const lastMark = markers.at(-1)?.atMs;
      // File encoders may end slightly before the last captured mark. At the true end keep
      // that final slide discoverable, without affecting ordinary positions or marker times.
      setAt(Number.isFinite(duration) && played >= duration - 30 && lastMark !== undefined
        && lastMark > duration && lastMark <= duration + 250 ? lastMark : played);
    };
    update();
    for (const event of ['timeupdate', 'seeked', 'loadedmetadata']) element.addEventListener(event, update);
    return () => { for (const event of ['timeupdate', 'seeked', 'loadedmetadata']) element.removeEventListener(event, update); };
  }, [media, ids, markers]);
  if (markers.length === 0) return null;
  const current = lectureSlideAt(markers, at);
  const currentDeck = current ? materials?.get(current.lectureSlide.materialId) : undefined;
  function caption(slide: LectureSlide) {
    const record = materials?.get(slide.materialId);
    return `${record?.name ?? 'Saved deck'} · ${record && kindOf(record) === 'pdf' ? 'Page' : 'Slide'} ${slide.page}`;
  }
  return <section className="lecture-notes" aria-labelledby={heading} data-testid="lecture-slide-review">
    <h3 id={heading}>Slide timeline</h3>
    <p data-testid="current-lecture-slide">{current ? `Current marker: ${caption(current.lectureSlide)}` : 'No slide is marked at this time.'}</p>
    {current && currentDeck && <>
      <button type="button" className="text-button" aria-expanded={showPreview}
        onClick={() => setShowPreview(value => !value)}>{showPreview ? 'Hide synced slide preview' : 'Show synced slide preview'}</button>
      {showPreview && <InlineLectureSlide key={currentDeck.id} material={currentDeck} page={current.lectureSlide.page} />}
    </>}
    <ol className="plain-list">
      {markers.map(note => <li className="row-actions" key={note.id}>
        <button type="button" className={note.id === current?.id ? 'button primary' : 'button'}
          aria-current={note.id === current?.id ? 'time' : undefined} onClick={() => { setAt(note.atMs); onJump(note); }}>
          {formatStamp(note.atMs)} · {caption(note.lectureSlide)}
        </button>
        {materials?.has(note.lectureSlide.materialId)
          ? <Link className="text-button" to={lectureSlideLink(note.lectureSlide)}>{`Open ${caption(note.lectureSlide)}`}</Link>
          : materials && <span className="muted small">Original deck unavailable</span>}
      </li>)}
    </ol>
  </section>;
}
