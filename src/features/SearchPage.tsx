import './SearchPage.css';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigationType, useSearchParams } from 'react-router-dom';
import { listCards, listDecks } from '../data/flashcards';
import { listFileText, readNewFiles } from '../data/fileText';
import { listTranscripts } from '../data/transcripts';
import { listCheckpoints, listLessons } from '../data/guided';
import { listNotes } from '../data/notes';
import { plainNote } from '../data/noteFormat';
import { listCalendarEvents } from '../data/calendar';
import { listPlannerItems } from '../data/planner';
import { listPracticeQuestions, listPracticeSets } from '../data/practice';
import { didYouMean, highlight, matches, runSearch, SEARCH_GROUPS, searchTerms, suggestSearches, type Searchable, type SearchGroup, type SearchHit } from '../data/searchRules';
import { listAllCourses, listMaterials } from '../data/store';
import { formatDay } from '../data/dateFormat';
import { KIND_LABEL, kindOf } from '../data/format';
import { useLive } from '../data/useLive';

const GROUP_PREVIEW = 5;
const RESULT_STEP = 15;
type SearchRow = SearchHit & { context?: string };
type SearchEntry = Searchable & { context?: string };
const contextLine = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(' · ');
const readableDate = (day: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return day;
  return formatDay(day, { month: 'short', day: 'numeric', year: 'numeric' });
};

function visibleFileHits(hits: SearchRow[], terms: string[]): SearchRow[] {
  const titles = new Set(hits.filter(hit => !hit.detail && matches(hit.title, terms)).map(hit => hit.to));
  const byDestination = new Map<string, SearchRow>();
  for (const hit of hits) {
    const original = hit.to.split('?')[0];
    if (hit.detail && titles.has(original) && !terms.some(term => matches(hit.body, [term]))) continue;
    // Single-page text otherwise duplicates the filename row; keep its useful excerpt in the one row.
    const key = hit.detail === 'Transcript' ? `${hit.to}#transcript` : hit.to;
    const prior = byDestination.get(key);
    if (!prior || (!prior.snippet && hit.snippet)) byDestination.set(key, hit);
  }
  return [...byDestination.values()];
}

async function loadSearchable(): Promise<{ items: SearchEntry[]; scanned: number; materials: Awaited<ReturnType<typeof listMaterials>> }> {
  const [notes, materials, fileText, decks, cards, sets, questions, planner, lessons, checkpoints, courses, calendar, transcripts] = await Promise.all([
    listNotes(), listMaterials(), listFileText(), listDecks(), listCards(), listPracticeSets(), listPracticeQuestions(), listPlannerItems(), listLessons(), listCheckpoints(), listAllCourses(), listCalendarEvents(), listTranscripts(),
  ]);
  const items: SearchEntry[] = [];
  const courseNames = new Map(courses.map(course => [course.id, course.name]));
  const courseName = (id?: string | null) => (id ? courseNames.get(id) : undefined);
  for (const note of notes) items.push({ group: 'Notes', title: note.title || 'Untitled note', body: plainNote(note.body), to: `/notes/${note.id}`, context: courseName(note.courseId) });
  const read = new Map(fileText.map((entry) => [entry.materialId, entry]));
  for (const material of materials) {
    // A saved link is findable by its address as well as its name.
    const context = contextLine(material.kind === 'link' ? 'Saved link' : KIND_LABEL[kindOf(material)], courseName(material.courseId));
    items.push({ group: 'Files', title: material.name, body: material.kind === 'link' ? material.url : '', to: `/files/${material.id}`, context });
    read.get(material.id)?.pages.forEach((page, index, pages) => {
      if (page.trim()) items.push({ group: 'Files', title: material.name, body: page, to: `/files/${material.id}${pages.length > 1 ? `?page=${index + 1}` : ''}`, detail: pages.length > 1 ? `Page ${index + 1}` : undefined, context });
    });
  }
  const materialIndex = new Map(materials.map((material) => [material.id, material]));
  for (const transcript of transcripts) {
    const material = materialIndex.get(transcript.materialId);
    if (material && transcript.text.trim()) items.push({ group: 'Files', title: material.name, body: transcript.text, to: `/files/${transcript.materialId}`, detail: 'Transcript', context: courseName(material.courseId) });
  }
  const deckNames = new Map(decks.map((deck) => [deck.id, deck.name]));
  for (const deck of decks) items.push({ group: 'Flashcards', title: deck.name, body: '', to: `/cards/${deck.id}`, detail: 'Deck' });
  for (const card of cards) items.push({ group: 'Flashcards', title: card.front, body: card.back, to: `/cards/${card.deckId}`, detail: deckNames.get(card.deckId) });
  const setNames = new Map(sets.map((set) => [set.id, set.name]));
  for (const set of sets) items.push({ group: 'Practice', title: set.name, body: '', to: `/practice/${set.id}`, detail: 'Set' });
  for (const question of questions) {
    items.push({ group: 'Practice', title: question.prompt, body: [question.topic, question.modelAnswer, question.explanation, question.source, ...question.options].filter(Boolean).join(' '), to: `/practice/${question.setId}`, detail: setNames.get(question.setId) });
  }
  for (const item of planner) items.push({ group: 'Planner', title: item.title, body: item.details, to: `/planner/${item.id}`, detail: item.type, context: contextLine(courseName(item.courseId), item.dueDate ? `Due ${readableDate(item.dueDate)}` : undefined) });
  // A class that meets 45 times shows up once.
  const shownSeries = new Set<string>();
  for (const event of calendar.filter((entry) => !entry.hidden && (!entry.seriesId || !shownSeries.has(entry.seriesId) && shownSeries.add(entry.seriesId)))) items.push({ group: 'Calendar', title: event.title, body: [event.details?.place ?? event.location, event.whatToDo, event.details?.notes].filter(Boolean).join(' '), to: `/calendar/event/${event.id}`, detail: readableDate(event.date), context: courseName(event.courseId) });
  for (const lesson of lessons) items.push({ group: 'Lessons', title: lesson.title, body: '', to: `/study/lessons/${lesson.id}`, detail: 'Lesson' });
  for (const checkpoint of checkpoints) {
    const teaching = checkpoint.teaching;
    items.push({ group: 'Lessons', title: checkpoint.title, body: [teaching.intro, teaching.meaning, teaching.why, teaching.example, teaching.keyIdea, ...checkpoint.keyPoints].filter(Boolean).join(' '), to: `/study/checkpoints/${checkpoint.id}` });
  }
  for (const course of courses) items.push({ group: 'Courses', title: course.name, body: course.code, to: `/courses/${course.id}` });
  return { items, materials, scanned: fileText.filter((entry) => entry.status === 'no-text' && materialIndex.has(entry.materialId)).length };
}

function Marked({ text, terms }: { text: string; terms: string[] }) {
  return <>{highlight(text, terms).map((piece, index) => (piece.match ? <mark key={index}>{piece.text}</mark> : <span key={index}>{piece.text}</span>))}</>;
}

export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const query = params.get('q') ?? '';
  const deferredQuery = useDeferredValue(query);
  const rawScope = params.get('scope');
  const scope = SEARCH_GROUPS.find(group => group === rawScope) ?? 'All';
  const updateSearch = (nextQuery: string, nextScope = scope) => {
    const next = new URLSearchParams(params);
    if (nextQuery) next.set('q', nextQuery);
    else next.delete('q');
    if (nextScope === 'All') next.delete('scope');
    else next.set('scope', nextScope);
    setParams(next, { replace: true, preventScrollReset: true });
  };
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [version, setVersion] = useState(0);
  const { data, error } = useLive(loadSearchable, [version]);
  const reading = useRef(Promise.resolve());
  const scopePicker = useRef<HTMLSelectElement>(null);
  // Ready to type as soon as it opens. Coming back to results with Back leaves them where they were.
  const navigation = useNavigationType();
  useEffect(() => {
    if (navigation === 'POP' && query) return;
    // On a touch screen the cursor would bring the keyboard up over the page, so it waits for a tap.
    if (matchMedia('(pointer: coarse)').matches) return;
    if (!document.querySelector('[data-testid="tour-card"]')) input.current?.focus({ preventScroll: true });
    // Only as the page opens, never again while typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const materialIds = data?.materials.map((material) => material.id).join();

  // Reads any new files the first time they're needed, without stopping the student from searching.
  useEffect(() => {
    if (!data) return undefined;
    let active = true;
    const materials = data.materials;
    // If files change during indexing, queue the new list instead of dropping it while busy.
    reading.current = reading.current.then(async () => {
      if (!active) return;
      setProgress(null);
      await readNewFiles(materials, () => active, (done, total) => { if (active) setProgress({ done, total }); });
      if (active) setVersion((value) => value + 1);
    }).catch(() => undefined);
    return () => { active = false; };
    // Only runs again when the list of files changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [materialIds]);

  const groups = useMemo(() => {
    const terms = searchTerms(deferredQuery);
    return runSearch(data?.items ?? [], deferredQuery).map(({ group, hits }) => ({
      group, hits: group === 'Files' ? visibleFileHits(hits, terms) : hits as SearchRow[],
    })).filter(({ hits }) => hits.length > 0);
  }, [data, deferredQuery]);
  const suggestions = useMemo(() => suggestSearches(
    (data?.items ?? []).filter(item => scope === 'All' || item.group === scope), deferredQuery,
  ), [data, deferredQuery, scope]);
  const shownGroups = scope === 'All' ? groups : groups.filter(({ group }) => group === scope);
  const terms = searchTerms(deferredQuery);
  const total = shownGroups.reduce((sum, group) => sum + group.hits.length, 0);
  const allTotal = groups.reduce((sum, group) => sum + group.hits.length, 0);
  // Only worked out when nothing matched, since it reads every saved word.
  const meant = useMemo(() => total === 0 && data ? didYouMean(data.items, deferredQuery) : null, [total, data, deferredQuery]);
  const indexing = progress && progress.done < progress.total;
  const clearSearch = () => {
    updateSearch('');
    input.current?.focus();
  };

  return (
    <div className="page search-page search-workspace">
      <header className="search-intro">
        <h1>Search</h1>
        <p className="muted">Find the things you’ve saved, from handouts to deadlines. Search happens on this device.</p>
      </header>
      <div className="search-controls" role="search" aria-label="Find saved Study Forge items">
        <label className="search" data-tour="search-box">Search everything
          <input id="study-forge-search-input" ref={input} type="search" value={query} onChange={(event) => updateSearch(event.target.value)} placeholder="Notes, files, deadlines, chapter 3…" />
        </label>
        <label className="search-scope">Search in
          <select ref={scopePicker} value={scope} onChange={event => updateSearch(query, event.target.value as SearchGroup | 'All')}>
            <option value="All">All categories</option>
            {SEARCH_GROUPS.map(group => <option key={group} value={group}>{group === 'Planner' ? 'Planner & assignments' : group}</option>)}
          </select>
        </label>
      </div>
      {error && <p className="error" role="alert">Search couldn't load. {error.message} <button className="text-button" onClick={() => setVersion(version + 1)}>Try again</button></p>}
      {indexing && <p className="file-meta muted" role="status" data-testid="search-reading">Reading your files so they can be searched: {progress.done} of {progress.total}. You can search while this finishes.</p>}
      {!error && terms.length === 0 && (
        <section className="search-state">
          <h2>What are you looking for?</h2>
          <p>Try a file name, a phrase from your notes, a course code, or words from an assignment. You can also search inside saved documents and readable scans.</p>
          <p className="search-shortcuts"><Link className="button" to="/library">Browse Library</Link><Link className="button" to="/notes">Browse Notes</Link><Link className="button" to="/planner">Open Planner</Link></p>
        </section>
      )}
      {!error && terms.length > 0 && !data && <p className="muted" role="status">Loading your search…</p>}
      {!error && terms.length > 0 && data && total === 0 && (
        <section className="search-state" data-testid="search-empty">
          <h2>{indexing ? 'No matches yet' : 'No matches found'}</h2>
          <p>Nothing found for “{deferredQuery.trim()}”{scope !== 'All' ? ` in ${scope}` : ''}. {indexing ? 'More results may appear as your files are read.' : 'Try a shorter phrase or different words.'}</p>
          {meant && <p className="search-meant">Did you mean <button className="text-button inline-action" type="button" onClick={() => { updateSearch(meant, 'All'); input.current?.focus(); }}>{meant}</button>?</p>}
          <div className="row-actions">
            {scope !== 'All' && <button className="button" type="button" onClick={() => updateSearch(query, 'All')}>Search all categories{allTotal > 0 ? ` (${allTotal})` : ''}</button>}
            <button className="button" type="button" onClick={clearSearch}>Clear search</button>
          </div>
        </section>
      )}
      {!error && total > 0 && <p className="search-result-count" data-testid="search-count" role="status">{total} {total === 1 ? 'result' : 'results'}{scope !== 'All' && ` in ${scope}`}</p>}
      {!error && shownGroups.length > 1 && (
        <div className="search-group-jumps" role="group" aria-label="Filter by matching category">
          {shownGroups.map(({ group, hits }) => (
            <button type="button" key={group} className="button quiet" onClick={() => {
              updateSearch(query, group);
              scopePicker.current?.focus({ preventScroll: true });
            }}>{group} <span className="muted">{hits.length}</span></button>
          ))}
        </div>
      )}
      {!error && shownGroups.map(({ group, hits }) => (
        <Results key={JSON.stringify([terms, scope, group])} group={group} hits={hits} terms={terms} limit={scope === 'All' && shownGroups.length > 1 ? GROUP_PREVIEW : RESULT_STEP} />
      ))}
      {!error && suggestions.length > 0 && (
        <section className="search-suggestions" aria-labelledby="search-suggestions-heading">
          <h2 id="search-suggestions-heading" className="small muted">Suggested searches</h2>
          <ul>
            {suggestions.map((title) => (
              <li key={title}>
                <button className="button quiet" type="button" onClick={() => updateSearch(title)}>{title}</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {(data?.scanned ?? 0) > 0 && <p className="muted file-meta" data-testid="search-scanned">{data?.scanned} {data?.scanned === 1 ? 'file has' : 'files have'} no readable words, such as a blurry scan or a photo of a diagram, so only {data?.scanned === 1 ? 'its name' : 'their names'} can be searched.</p>}
    </div>
  );
}

function Results({ group, hits, terms, limit }: { group: SearchGroup; hits: SearchRow[]; terms: string[]; limit: number }) {
  const [added, setAdded] = useState(0);
  const focusRow = useRef<number | null>(null);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (focusRow.current === null) return;
    list.current?.children[focusRow.current]?.querySelector('a')?.focus();
    focusRow.current = null;
  }, [added]);
  const rows = hits.slice(0, limit + added);
  const remaining = hits.length - rows.length;
  return (
    <section className="search-group" aria-label={group} data-testid={`search-${group}`}>
      <h2>{group} <span className="search-category-count" aria-label={`${hits.length} ${hits.length === 1 ? 'result' : 'results'}`}>{hits.length}</span></h2>
      <ul className="search-results" ref={list}>
        {rows.map((hit, index) => (
          <li key={`${hit.to}-${index}`} className="search-result">
            <Link className="search-result-title" to={hit.to}><Marked text={hit.title} terms={terms} /></Link>
            {(hit.detail || hit.context) && <p className="search-result-meta">
              {hit.detail && <span className="search-result-detail">{hit.detail}</span>}{hit.context && <span>{hit.context}</span>}
            </p>}
            {hit.snippet && <p className="search-snippet"><Marked text={hit.snippet} terms={terms} /></p>}
          </li>
        ))}
      </ul>
      <div className="search-more">
        {remaining > 0 && <button className="button" type="button" aria-label={`Show more ${group} results`} onClick={() => { focusRow.current = rows.length; setAdded(added + RESULT_STEP); }}>Show more ({remaining} left)</button>}
      </div>
    </section>
  );
}
