import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { PodcastQuestionPanel, type PodcastSource } from '../components/PodcastQuestionPanel';
import { QuizDisclosure } from '../components/PodcastQuiz';
import { buildQuizQuestions } from '../data/podcastQuiz';
import { RecapAudioExport } from '../components/RecapAudioExport';
import { getDeck, listDeckCards, listDecks } from '../data/flashcards';
import { getPracticeSet, listPracticeQuestions, listPracticeSets } from '../data/practice';
import { kindOf } from '../data/format';
import { getUnifiedMaterialSource } from '../data/materialStudySource';
import { findStudyQuote, type QuoteHit } from '../data/multiQuoteLookup';
import { citationSourceUrl } from '../data/sourcePassage';
import { buildMixedStudyPodcast, buildStudyQuestionSources, MAX_MIXED_SOURCES } from '../data/mixedStudyPodcast';
import { NAV_ICONS } from '../components/NavIcons';
import { buildMultiStudyDraft, saveMultiStudyDraft, type MultiStudyDraft, type MultiStudyRow } from '../data/multiStudyOutputs';
import { plainNote } from '../data/noteFormat';
import { getNote, listNotes } from '../data/notes';
import { podcastTimestampResolver } from '../data/podcastTimestamps';
import { safeReadingSource, savedDeckStudySource, savedFileSource, savedNoteSource, savedQuizStudySource } from '../data/readingCards';
import { listAllCourses, listMaterials } from '../data/store';
import { useLive } from '../data/useLive';
import { showsExamTools, useSchool, schoolWords } from '../data/schoolLevel';
import { videoStudyText } from '../data/videoNotes';
import './MultiStudyPage.css';

const OPTIONS = { notes:'Study notes', summary:'Summary', cards:'Flashcards', learn:'Guided Learn', recall:'Typed recall', quiz:'Practice quiz', exam:'Timed practice test', podcast:'Podcast' } as const;
type Output = keyof typeof OPTIONS;
const MAKE_HINT: Record<Output, string> = { notes:'Key points in order', summary:'The short version', cards:'Cards to review', learn:'Read, then recall',
  recall:'Type the answer', quiz:'Questions with answers', exam:'Against the clock', podcast:'Listen to it' };
const MAKE_ICONS: Record<Output, ReactElement> = { notes:NAV_ICONS['/notes'], summary:NAV_ICONS['/library'], cards:NAV_ICONS['/cards'], learn:NAV_ICONS['/study'],
  recall:NAV_ICONS['/planner'], quiz:NAV_ICONS['/practice'], exam:NAV_ICONS['/exams'], podcast:NAV_ICONS['/record'] };
const EXTRA_OUTPUTS = ['notes', 'summary', 'cards', 'quiz'] as const;
type ExtraOutput = (typeof EXTRA_OUTPUTS)[number];
const isExtraOutput = (output: Output): output is ExtraOutput => EXTRA_OUTPUTS.some(kind => kind === output);
type Source = { id: string; title: string; body: string; sourcePath: string; notice?: string;
  resolveTimestamp?: (offset: number) => { href: string; label: string } | null };
const oneLine = (value: string) => value.replace(/\s+/gu, ' ').trim();
const appBase = () => new URL(window.location.pathname, window.location.origin).href;

export function MultiStudyPage() {
  const [params] = useSearchParams();
  if (params.get('output') === 'matching') return <Navigate to="/review/matching" replace />;
  return <MultiStudyPageBody key={params.toString()} />;
}

function MultiStudyPageBody() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const examAvailable = showsExamTools(useSchool().level);
  const startCourse = params.get('course') ?? '';
  const initial = [...new Set([
    ...params.getAll('note').filter(id => savedNoteSource(`/notes/${id}`)).map(id => `note:${id}`),
    ...params.getAll('deck').filter(id => savedDeckStudySource(`/cards/${id}`)).map(id => `deck:${id}`),
    ...params.getAll('quiz').filter(id => savedQuizStudySource(`/practice/${id}`)).map(id => `quiz:${id}`),
    ...params.getAll('material').filter(id => savedFileSource(`/files/${id}`)).map(id => `file:${id}`),
  ])].slice(0, MAX_MIXED_SOURCES);
  const requested = params.get('output');
  const [requestedOutput, setOutput] = useState<Output>(requested && Object.hasOwn(OPTIONS, requested) ? requested as Output : 'notes');
  const output = requestedOutput === 'exam' && !examAvailable ? 'notes' : requestedOutput;
  const [extras, setExtras] = useState<ExtraOutput[]>([]);
  const [savedOutputs, setSavedOutputs] = useState<Partial<Record<ExtraOutput, string>>>({});
  const [selected, setSelected] = useState(initial);
  const [title, setTitle] = useState('');
  const [courseOverride, setCourse] = useState<string | null>(startCourse || null);
  const [selectionCourse, setSelectionCourse] = useState(startCourse);
  const [query, setQuery] = useState('');
  const [publicLink, setPublicLink] = useState('');
  const [pasted, setPasted] = useState('');
  const [minutes, setMinutes] = useState(30);
  const [snapshot, setSnapshot] = useState<Source[] | null>(null);
  const previewBox = useRef<HTMLElement>(null);
  // The preview appears below the form, often past the screen's edge, so bring it into view.
  useEffect(() => { if (snapshot) previewBox.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, [snapshot]);
  const [problems, setProblems] = useState<string[]>([]);
  const [failedSources, setFailedSources] = useState<string[]>([]);
  const pasteDetails = useRef<HTMLDetailsElement>(null);
  const pasteInput = useRef<HTMLTextAreaElement>(null);
  const [busy, setBusy] = useState(false);
  const active = useRef(0);
  useEffect(() => () => { active.current++; }, []);
  const { data, error } = useLive(async () => {
    const [notes, files, courses, decks, quizzes] = await Promise.all([listNotes(), listMaterials(), listAllCourses(), listDecks(), listPracticeSets()]);
    const entries = [
      ...notes.filter(note => !note.lectureSlide && note.lectureMark !== 'heading').map(note => ({
        key: `note:${note.id}`, title: note.title || 'Untitled note', type: 'Note', courseId: note.courseId,
      })),
      ...decks.map(deck => ({ key:`deck:${deck.id}`,title:deck.name,type:'Flashcard deck',courseId:deck.courseId })),
      ...quizzes.map(set => ({ key:`quiz:${set.id}`,title:set.name,type:'Practice set',courseId:set.courseId })),
      ...files.filter(file => file.kind !== 'link').map(file => ({
        key: `file:${file.id}`, title: file.name, type: ['audio','video'].includes(kindOf(file)) ? 'Recording / saved transcript' : 'Library file',
        courseId: file.courseId,
      })),
    ];
    return { entries, courses };
  });
  const base = appBase();
  /* What the student unticked, and cards they fixed, before anything is saved. Kept by kind and row. */
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [fixes, setFixes] = useState<Record<string, { front: string; back: string }>>({});
  const keptRows = (kind: Output, made: MultiStudyDraft): MultiStudyDraft => ({ ...made, rows: made.rows.flatMap((row, index) => {
    const key = `${kind}:${index}`;
    if (left.has(key)) return [];
    const fix = fixes[key];
    return [row.output === 'cards' && fix ? { ...row, item: { ...row.item, ...fix }, label: `${fix.front} → ${fix.back}` } : row];
  }) });
  const draft = useMemo(() => {
    if (!snapshot || output === 'podcast') return null;
    return buildMultiStudyDraft(snapshot, output === 'learn' || output === 'recall' ? 'cards' : output);
  }, [output, snapshot]);
  const additional = useMemo(() => snapshot && isExtraOutput(output)
    ? extras.filter(kind => kind !== output).map(kind => ({ kind, draft: buildMultiStudyDraft(snapshot, kind) })) : [], [extras, output, snapshot]);
  const studyAnswers = useMemo(() => snapshot ? buildStudyQuestionSources(snapshot, base) : null, [base, snapshot]);
  const podcast = useMemo(() => snapshot && output === 'podcast' ? buildMixedStudyPodcast(snapshot, base) : null, [output, snapshot, base]);

  function reset() {
    setProblems([]);
    setFailedSources([]);
    setSnapshot(null);
    setSavedOutputs({});
    setLeft(new Set());
    setFixes({});
  }

  const hasPaste = !!pasted.trim();
  const chosen = selected.length + Number(hasPaste);
  const cap = MAX_MIXED_SOURCES;
  const search = query.trim().toLowerCase();
  const matches = (data?.entries ?? []).filter(item =>
    (!selectionCourse || item.courseId === selectionCourse) && (!search || `${item.title} ${item.type}`.toLowerCase().includes(search)),
  );
  const visible = matches.slice(0, 40);
  const selectedEntries = (data?.entries ?? []).filter(item => selected.includes(item.key));
  const commonCourse = selectedEntries[0]?.courseId;
  const suggestedCourse = !hasPaste && selected.length > 0 && selectedEntries.length === selected.length && commonCourse &&
    selectedEntries.every(item => item.courseId === commonCourse) && data?.courses.some(item => item.id === commonCourse && item.status === 'active')
    ? commonCourse : '';
  const course = courseOverride ?? suggestedCourse;
  const existingDeck = (output === 'learn' || output === 'recall') && !hasPaste && selectedEntries.length === 1 &&
    selected.length === 1 && selectedEntries[0].key.startsWith('deck:')
    ? encodeURIComponent(selectedEntries[0].key.slice(5)) : null;
  const existingGame = existingDeck ? (output === 'learn' ? '/study/learn?deck=' + existingDeck : '/review/games?mode=recall&deck=' + existingDeck) : null;
  const promptTitle = snapshot?.length === 1 ? `${snapshot[0].title} · ${OPTIONS[output]}` : `Combined ${OPTIONS[output].toLowerCase()}`;
  const finalTitle = (title.trim() || promptTitle).slice(0, 180);

  async function readChoice(key: string): Promise<Source> {
    const id = key.slice(5);
    if (key.startsWith('note:')) {
      const path = savedNoteSource(`/notes/${id}`);
      const note = path && await getNote(id);
      if (!note) throw new Error('This note is no longer available.');
      const body = plainNote(videoStudyText(note.body));
      if (!body.trim()) throw new Error('This note has no readable text.');
      return { id:key, title:note.title.trim() || 'Untitled note', body, sourcePath:path };
    }
    if (key.startsWith('deck:')) {
      const path = savedDeckStudySource(`/cards/${id}`);
      const deck = path && await getDeck(id);
      if (!deck) throw new Error('This flashcard deck is no longer available.');
      const cards = (await listDeckCards(id)).filter(card => card.front.trim() && card.back.trim());
      if (!cards.length) throw new Error('This deck has no complete flashcards.');
      return { id:key, title:deck.name, body:cards.map(card => `Q: ${oneLine(card.front)}\nA: ${oneLine(card.back)}`).join('\n\n'),sourcePath:path };
    }
    if (key.startsWith('quiz:')) {
      const path = savedQuizStudySource(`/practice/${id}`);
      const set = path && await getPracticeSet(id);
      if (!set) throw new Error('This practice set is no longer available.');
      const rows = (await listPracticeQuestions()).filter(row => row.setId === id).map(row => ({
        question:oneLine(row.prompt),
        answer:oneLine(row.correctOption === null ? row.modelAnswer || row.accepted.join(' / ') : row.options[row.correctOption] ?? ''),
      })).filter(row => row.question && row.answer);
      if (!rows.length) throw new Error('This practice set has no questions with saved answers.');
      return { id:key, title:set.name, body:rows.map(row => `Q: ${row.question}\nA: ${row.answer}`).join('\n\n'),sourcePath:path };
    }
    if (!key.startsWith('file:') || !savedFileSource(`/files/${id}`)) throw new Error('This file link is invalid.');
    const file = await getUnifiedMaterialSource(id);
    return { ...file, id:key, sourcePath:file.sourcePath || `/files/${id}`,
      resolveTimestamp: file.transcriptSegments ? podcastTimestampResolver(file.body, file.transcriptSegments, id, base) : undefined };
  }

  async function loadSources() {
    const errors: string[] = [];
    const failed: string[] = [];
    const sources: Source[] = [];
    // One at a time, to avoid spinning up several document readers on a phone.
    for (const id of selected) {
      try { sources.push(await readChoice(id)); }
      catch (failure) {
        failed.push(id);
        errors.push(`${selectedEntries.find(item => item.key === id)?.title ?? 'Selected source'}: ${failure instanceof Error ? failure.message : 'could not be read.'}`);
      }
    }
    if (hasPaste) {
      const link = output === 'learn' ? '' : safeReadingSource(publicLink);
      if (output !== 'learn' && publicLink.trim() && !link) errors.push('Pasted passage: enter a valid HTTPS source link or leave the link blank.');
      else sources.push({ id:'paste:1', title:'Pasted passage', body:pasted, sourcePath:link });
    }
    return { errors, failed, sources };
  }

  async function preview() {
    if (!chosen || chosen > cap || busy) return;
    const token = ++active.current;
    setBusy(true);
    reset();
    try {
      const result = await loadSources();
      if (token !== active.current) return;
      if (result.errors.length) { setProblems(result.errors); setFailedSources(result.failed); }
      // Never silently omit a selected file. The user can remove it and deliberately try again.
      else setSnapshot(result.sources);
    } finally { if (token === active.current) setBusy(false); }
  }

  async function save(kind: Output = output) {
    const made = kind === output ? draft : additional.find(extra => extra.kind === kind)?.draft;
    const selectedDraft = made && keptRows(kind, made);
    const multiple = additional.length > 0;
    if (busy || !selectedDraft?.rows.length || !snapshot || (isExtraOutput(kind) && savedOutputs[kind])) return;
    const token = ++active.current;
    setBusy(true);
    try {
      const latest = await loadSources();
      if (token !== active.current) return;
      if (latest.errors.length || latest.sources.length !== snapshot.length || latest.sources.some((entry, index) => entry.id !== snapshot[index]?.id ||
          entry.title !== snapshot[index]?.title || entry.body !== snapshot[index]?.body || entry.sourcePath !== snapshot[index]?.sourcePath)) {
        setSnapshot(null);
        throw new Error('A source changed or is no longer available. Preview the current sources before saving.');
      }
      if (kind === 'learn') {
        const learnCards = selectedDraft.rows.flatMap((row, index) => row.output === 'cards'
          ? [{ id: String(index), ...row.item, sourceUrl: row.source.sourcePath }] : []);
        navigate('/study/learn', { state: { learn: { title: finalTitle, cards: learnCards } } });
        return;
      }
      const outputTitle = kind === output ? finalTitle : (title.trim() ? title.trim() + ' · ' + OPTIONS[kind]
        : snapshot.length === 1 ? snapshot[0].title + ' · ' + OPTIONS[kind] : 'Combined ' + OPTIONS[kind].toLowerCase()).slice(0, 180);
      const route = await saveMultiStudyDraft(outputTitle, data?.courses.some(item => item.id === course) ? course : null, selectedDraft, minutes);
      if (token === active.current && multiple && isExtraOutput(kind)) setSavedOutputs(before => ({ ...before, [kind]: route }));
      else if (token === active.current) navigate(kind === 'recall' ? '/review/games?mode=recall&deck=' + encodeURIComponent(route.split('/').at(-1)!) : route,
        kind === 'cards' ? { state: { cardsSaved: selectedDraft.rows.filter(row => row.output === 'cards').length } } : undefined);
    } catch (failure) {
      if (token === active.current) setProblems([failure instanceof Error ? failure.message : 'The result couldn’t be saved.']);
    } finally { if (token === active.current) setBusy(false); }
  }

  return <div className="page multi-study">
    <header className="workspace-page-head"><div>
      <span className="workspace-eyebrow">Learn and capture</span><h1>Create from study materials</h1>
      <p className="muted">Use one source or combine up to {cap}. The originals stay unchanged.</p>
      {output === 'learn' && <p>Preview a lesson made only from the material you choose. No web lookup or extra deck is needed.</p>}
    </div></header>
    {error && <p className="error" role="alert">Your Library couldn’t be read. Try opening this page again.</p>}
    <fieldset className="multi-study-card" disabled={busy}>
      <legend>1. Choose study sources</legend>
      <p className="muted small">Pick notes, files, lecture transcripts, decks or practice sets. A recording needs its transcript first.</p>
      <details className="multi-study-picker" data-testid="study-source-picker">
      <summary>Choose sources <span className="muted small">· {selected.length} selected</span></summary>
      <div className="multi-study-tools">
        <label>Find a source<input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>
        <label>Show materials from<select value={selectionCourse} onChange={event => setSelectionCourse(event.target.value)}>
          <option value="">All {schoolWords().courses} and unfiled</option>
          {data?.courses.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
      </div>
      {visible.length ? <ul className="multi-study-source-list">
        {visible.map(item => <li key={item.key}><label>
          <input type="checkbox" aria-label={item.title} checked={selected.includes(item.key)} disabled={!selected.includes(item.key) && chosen >= cap}
            onChange={event => { const checked = event.target.checked; reset(); setSelected(before => checked ? [...before, item.key] : before.filter(key => key !== item.key)); }} />
          <span>{item.title}<small className="muted">{item.type}</small></span>
        </label></li>)}
      </ul> : !error && <p className="muted small">{data
        ? (search || selectionCourse ? 'No sources match these filters.' : 'No sources yet. Open Library to add a file, or paste an excerpt below.')
        : 'Finding your study sources…'}</p>}
      {matches.length > visible.length && <p className="muted small">Showing {visible.length} results. Narrow the search to find others.</p>}
      </details>
      {selected.length > 0 && <div className="multi-study-selected"><strong>Selected</strong>
        {selected.map(key => <button className="button quiet" type="button" key={key}
          onClick={() => { reset(); setSelected(before => before.filter(id => id !== key)); }}>
          Remove {selectedEntries.find(item => item.key === key)?.title ?? 'unavailable source'}
        </button>)}
      </div>}
      <details ref={pasteDetails} className="multi-study-paste"><summary>{output === 'learn' ? 'Paste your notes' : 'Add pasted text or a web excerpt'}</summary>
        <label>Text to study<textarea ref={pasteInput} rows={4} maxLength={60000} value={pasted}
          disabled={!hasPaste && chosen >= cap} onChange={event => { reset(); setPasted(event.target.value); }} /></label>
        {output !== 'learn' && <label>Original website link (optional)<input type="url" maxLength={2048} value={publicLink} onChange={event => { reset(); setPublicLink(event.target.value); }} /></label>}
      </details>
      <p role="status" data-testid="study-source-selection">{chosen === 0 ? 'No sources selected' : `${chosen} ${chosen === 1 ? 'source' : 'sources'} selected`}</p>
      <p className="muted small">Choose up to {cap} sources. Pasted text counts as one source.</p>
      <div className="session-actions">
        <Link className="button multi-study-library" to="/library">Open Library</Link>
      </div>
    </fieldset>
    <fieldset className="multi-study-card" disabled={busy}>
      <legend>2. Choose what to make</legend>
      <div className="make-tiles" role="radiogroup" aria-label="What do you want to make?">
        {(Object.entries(OPTIONS) as [Output, string][]).filter(([id]) => id !== 'exam' || examAvailable).map(([id, label]) => <label key={id} className="make-tile">
          <input type="radio" name="make-output" value={id} checked={output === id} onChange={event => { if (publicLink.trim() && (output === 'learn' || event.target.value === 'learn')) reset(); else { setProblems([]); setFailedSources([]); } setOutput(event.target.value as Output); }} />
          {MAKE_ICONS[id]}<span>{label}</span><small className="muted">{MAKE_HINT[id]}</small>
        </label>)}
      </div>
      <div className="multi-study-tools">
        <label>Title (optional)<input value={title} maxLength={180} onChange={event => setTitle(event.target.value)} /></label>
        {output !== 'podcast' && output !== 'learn' && <label>Save under<select aria-label="Save under" value={course} onChange={event => setCourse(event.target.value)}>
          <option value="">No {schoolWords().course}</option>
          {data?.courses.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>}
        {output === 'exam' && <label>Time limit<select aria-label="Time limit" value={minutes} onChange={event => setMinutes(Number(event.target.value))}>
          <option value={0}>No time limit</option>
          {[15,30,45,60,90,120].map(value => <option key={value} value={value}>{value} minutes</option>)}
        </select></label>}
      </div>
      {courseOverride === null && suggestedCourse && output !== 'podcast' && output !== 'learn' && <p className="muted small">Your sources belong to the same course, so it’s selected for you. Change it above if you want.</p>}
      {isExtraOutput(output) && <details className="multi-study-picker">
        <summary>Add other outputs <span className="muted small">· {extras.filter(kind => kind !== output).length} selected</span></summary>
        <p className="muted small">Preview multiple results from the same sources. Save only the ones you want.</p>
        <div className="day-picks">{EXTRA_OUTPUTS.filter(kind => kind !== output).map(kind => <label className="check-row" key={kind}>
          <input type="checkbox" checked={extras.includes(kind)} onChange={event => {
            const checked = event.target.checked;
            setExtras(current => checked ? [...current, kind] : current.filter(item => item !== kind));
          }} /> {OPTIONS[kind]}
        </label>)}</div>
      </details>}
      <div className="session-actions">
        <button className="button primary" type="button" onClick={() => void preview()} disabled={!chosen || chosen > cap || busy}>
          {busy ? 'Reading sources…' : 'Preview from selected sources'}
        </button>
        {existingGame && !busy && <Link className="button" to={existingGame}>{output === 'learn' ? 'Learn this deck without making a copy' : 'Play this deck without making a copy'}</Link>}
      </div>
    </fieldset>
    {problems.length > 0 && <div className="error-box">
      <div role="alert"><p><strong>{failedSources.length ? 'Some sources couldn’t be read' : 'Check these details'}</strong></p>
        <ul>{problems.map((message, index) => <li key={index}>{message}</li>)}</ul>
      </div>
      {failedSources.length > 0 && <div className="session-actions">
        <button className="button" type="button" onClick={() => {
          setSelected(before => before.filter(key => !failedSources.includes(key)));
          reset();
          if (pasteDetails.current) pasteDetails.current.open = true;
          window.requestAnimationFrame(() => pasteInput.current?.focus());
        }}>Remove unreadable sources and paste text</button>
        <p className="muted small">This only changes this selection. Your original files and notes stay saved.</p>
      </div>}
    </div>}
    {snapshot && <section ref={previewBox} aria-labelledby="mixed-preview" className="multi-study-card">
      <h2 id="mixed-preview">{OPTIONS[output]} preview</h2>
      <p className="muted small">Review the preview first. It uses excerpts from your material, not an invented explanation.</p>
      <StudyQuoteCheck sources={snapshot} />
      {studyAnswers && studyAnswers.chapters.length > 0 && output !== 'podcast' && output !== 'learn' && <StudySourceQuestions source={base} podcast={studyAnswers} />}
      {snapshot.some(item => item.notice) && <ul>{snapshot.filter(item => item.notice).map(item => <li key={item.id}>{item.title}: {item.notice}</li>)}</ul>}
      {draft && <>
        {draft.missing.length > 0 && <ul className="notice">{draft.missing.map((message, index) => <li key={index}>{message}</li>)}</ul>}
        {draft.rows.length ? <><PreviewRows kind={output} rows={draft.rows} left={left} setLeft={setLeft} fixes={fixes} setFixes={setFixes} links />{isExtraOutput(output) && savedOutputs[output] ? <Link className="button" to={savedOutputs[output]!}>Open saved {OPTIONS[output].toLowerCase()}</Link>
          : <button className="button primary" type="button" onClick={() => void save()} disabled={busy || keptRows(output, draft).rows.length === 0}>
          {busy ? 'Working…' : output === 'learn' ? 'Start Guided Learn' : output === 'exam' ? 'Save and start test' : output === 'recall' ? 'Save and start typed recall' : `Save ${OPTIONS[output].toLowerCase()}`}
        </button>}</> : <p>No usable excerpts matched this output. Try study notes or remove sources with no readable text.</p>}
      </>}
      {additional.map(({ kind, draft: extra }) => <details className="multi-study-picker" key={kind}>
        <summary>{OPTIONS[kind]} preview · {extra.rows.length} {extra.rows.length === 1 ? 'result' : 'results'}</summary>
        {extra.missing.length > 0 && <ul className="notice">{extra.missing.map((message, i) => <li key={i}>{message}</li>)}</ul>}
        {extra.rows.length > 0 && <PreviewRows kind={kind} rows={extra.rows} left={left} setLeft={setLeft} fixes={fixes} setFixes={setFixes} />}
        {savedOutputs[kind] ? <Link className="button" to={savedOutputs[kind]!}>Open saved {OPTIONS[kind].toLowerCase()}</Link>
          : extra.rows.length > 0 && <button type="button" className="button" disabled={busy || keptRows(kind, extra).rows.length === 0} onClick={() => void save(kind)}>Save {OPTIONS[kind].toLowerCase()}</button>}
      </details>)}
      {podcast && <>
        <p className="muted small">One short episode with one excerpt per usable source. This is not a full read-through.</p>
        {podcast.missing.length > 0 && <ul className="notice">{podcast.missing.map((message, index) => <li key={index}>{message}</li>)}</ul>}
        {podcast.chapters.length > 0 && <>
          <details><summary>Read the episode script</summary>
            {podcast.turns.map((turn, index) => <p key={index}><strong>{turn.speaker === 'host' ? 'Host' : 'Reader'}: </strong>{turn.text}</p>)}
          </details>
          <QuizDisclosure key={podcast.turns.map(turn => turn.text).join('|')} label="Quiz me on this material (no audio needed)"
            questions={buildQuizQuestions(studyAnswers?.chapters ?? [], 10)} />
          <details><summary>Ask a question before making audio</summary>
            <PodcastQuestionPanel podcast={{ ...podcast, active:-1 }} source={base} />
          </details>
          <RecapAudioExport script={podcast.turns.map(turn => turn.text).join('\n\n')}
            source={`${base}#/study/create`} podcastTurns={podcast.turns} podcastSource={{ ...podcast, active:-1 }} mixedPodcast />
        </>}
      </>}
    </section>}
  </div>;
}


/** Every result starts ticked. Untick what isn't wanted, and fix a card right here before saving. */
function PreviewRows({ kind, rows, left, setLeft, fixes, setFixes, links = false }: {
  kind: Output; rows: MultiStudyRow[]; links?: boolean;
  left: ReadonlySet<string>; setLeft: (next: ReadonlySet<string>) => void;
  fixes: Record<string, { front: string; back: string }>; setFixes: (next: Record<string, { front: string; back: string }>) => void;
}) {
  const [editing, setEditing] = useState<{ key: string; front: string; back: string } | null>(null);
  const keys = rows.map((_, index) => `${kind}:${index}`);
  const kept = keys.filter(key => !left.has(key)).length;
  const setAll = (keep: boolean) => setLeft(new Set([...[...left].filter(key => !keys.includes(key)), ...(keep ? [] : keys)]));
  return <>
    <div className="multi-study-keep">
      <span role="status">{kept === rows.length ? `Saving all ${rows.length}` : `Saving ${kept} of ${rows.length}`}</span>
      <button className="text-button" type="button" onClick={() => setAll(kept < rows.length)}>{kept < rows.length ? 'Keep all' : 'Clear all'}</button>
    </div>
    <ol className="multi-study-result-list">{rows.map((row, index) => {
      const key = keys[index];
      const fix = fixes[key];
      const label = fix ? `${fix.front} → ${fix.back}` : row.label;
      const open = editing?.key === key;
      return <li key={key} data-left={left.has(key) ? '' : undefined}>
        {open ? <form className="multi-study-fix" onSubmit={event => {
          event.preventDefault();
          const front = editing.front.trim(); const back = editing.back.trim();
          if (!front || !back) return;
          setFixes({ ...fixes, [key]: { front, back } });
          setEditing(null);
        }}>
          <label>Front<textarea autoFocus rows={2} maxLength={2000} value={editing.front} onChange={event => setEditing({ ...editing, front: event.target.value })} /></label>
          <label>Back<textarea rows={2} maxLength={2000} value={editing.back} onChange={event => setEditing({ ...editing, back: event.target.value })} /></label>
          <div className="row-actions"><button className="button primary" disabled={!editing.front.trim() || !editing.back.trim()}>Keep changes</button>
            <button className="button" type="button" onClick={() => setEditing(null)}>Cancel</button></div>
        </form> : <label className="multi-study-row">
          <input type="checkbox" checked={!left.has(key)} onChange={event => {
            const next = new Set(left);
            if (event.target.checked) next.delete(key); else next.add(key);
            setLeft(next);
          }} /><span>{label}</span>
        </label>}
        {!open && <p className="multi-study-from muted small"><span>{row.source.title}</span>
          {links && (row.source.sourcePath.startsWith('/') ? <Link to={row.source.sourcePath}>Open original</Link>
            : safeReadingSource(row.source.sourcePath) && <a href={safeReadingSource(row.source.sourcePath)} target="_blank" rel="noopener noreferrer">Open original web page</a>)}
          {row.output === 'cards' && <button className="text-button" type="button" aria-label={`Edit the card ${label}`}
            onClick={() => setEditing({ key, front: fix?.front ?? row.item.front, back: fix?.back ?? row.item.back })}>Edit</button>}
        </p>}
      </li>;
    })}</ol>
  </>;
}

function StudyQuoteCheck({ sources }: { sources: Source[] }) {
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<QuoteHit[] | null>(null);
  return <details className="multi-study-quote">
    <summary>Find and verify a quote</summary>
    <p className="muted small">Paste a quote to check it against the first 60,000 characters of each selected source. Similar wording is not counted as a match.</p>
    <form onSubmit={event => { event.preventDefault(); setMatches(findStudyQuote(sources, query)); }}>
      <label>Quote to verify<input type="search" maxLength={300} value={query} onChange={event => { setQuery(event.target.value); setMatches(null); }} /></label>
      <button className="button" disabled={query.trim().length < 4}>Find exact matches</button>
    </form>
    <div aria-live="polite">
      {matches && (!matches.length ? <p>No match in the text checked. Try a shorter exact quote or open the original.</p> : <>
        <p>Showing {matches.length}{matches.length === 12 ? ' matches at most' : matches.length === 1 ? ' match' : ' matches'}.</p>
        <ol className="multi-study-result-list">{matches.map(match => {
          const original = sources.find(item => item.id === match.id);
          const sourceUrl = new URL(appBase());
          if (original?.sourcePath.startsWith('/')) sourceUrl.hash = original.sourcePath;
          const timed = original?.resolveTimestamp?.(match.offset);
          const href = original?.sourcePath.startsWith('/')
            ? citationSourceUrl(timed?.href ?? sourceUrl.href, match.offset, match.quote) ?? sourceUrl.href
            : safeReadingSource(original?.sourcePath);
          return <li key={match.id + ':' + match.offset}><strong>{match.title}</strong>
            <p>{match.before}<mark>{match.quote}</mark>{match.after}</p>
            {href && <a href={href} target="_blank" rel="noopener noreferrer">{timed?.label ?? (original?.sourcePath.startsWith('/cards/') || original?.sourcePath.startsWith('/practice/') ? 'Open original study set' : original?.sourcePath.startsWith('/') ? 'Open highlighted passage' : 'Open original web page')} (new tab)</a>}
          </li>;
        })}</ol>
      </>)}
    </div>
  </details>;
}

function StudySourceQuestions({ source, podcast }: { source: string; podcast: PodcastSource }) {
  const [open, setOpen] = useState(false);
  return <details className="multi-study-quote" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Ask about the selected materials</summary>
    <p className="muted small">Explain a term or check an idea against the selected sources. This works without making a podcast.</p>
    {open && <PodcastQuestionPanel podcast={podcast} source={source} />}
  </details>;
}
