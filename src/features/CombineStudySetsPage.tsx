import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { canCombineNote, combineStudySets, type CombineKind } from '../data/combineStudySets';
import { listDecks } from '../data/flashcards';
import { listNotes, noteLabel } from '../data/notes';
import { listPracticeSets } from '../data/practice';
import { listAllCourses } from '../data/store';
import { useLive } from '../data/useLive';
import './CombineStudySetsPage.css';

const kinds = {
  cards: { label: 'flashcard decks', output: 'deck', back: '/cards', navigation: 'Flashcards' },
  practice: { label: 'practice sets', output: 'practice set', back: '/practice', navigation: 'Practice' },
  notes: { label: 'notes', output: 'note', back: '/notes', navigation: 'Notes' },
} as const;

export function CombineStudySetsPage({ kind }: { kind: CombineKind }) {
  const config = kinds[kind];
  const [params] = useSearchParams();
  const [selected, setSelected] = useState<string[]>(() => { const source = params.get('source'); return source ? [source] : []; });
  const [title, setTitle] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const navigate = useNavigate();
  const { data, error } = useLive(async () => {
    const [courses, items] = await Promise.all([listAllCourses(),
      kind === 'cards' ? listDecks() : kind === 'practice' ? listPracticeSets() : listNotes()]);
    return items.flatMap(item => {
      if ('body' in item && !canCombineNote(item)) return [];
      return [{ id: item.id, title: 'body' in item ? noteLabel(item) : item.name,
        course: courses.find(course => course.id === item.courseId)?.name ?? 'No course' }];
    });
  }, [kind]);

  const visible = (data ?? []).filter(item => selected.includes(item.id) ||
    (item.title + ' ' + item.course).toLowerCase().includes(search.trim().toLowerCase()));
  const chosen = selected.filter(id => data?.some(item => item.id === id));
  async function save() {
    if (chosen.length < 2 || !title.trim() || busy) return;
    setFailure('');
    setBusy(true);
    try {
      navigate(await combineStudySets(kind, chosen, title));
    } catch (problem) {
      setFailure(problem instanceof Error ? problem.message : 'Couldn’t combine these originals.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page combine-study">
      <header className="workspace-page-head"><div><h1>Combine {config.label}</h1>
        <p>Copy items into one new {config.output}. Your originals stay as they are.</p>
      </div></header>
      <p className="muted">The copy stays in the same course if all originals share one. Otherwise, it goes under No course.</p>
      {kind !== 'notes' && <p className="muted">The combined copy starts with fresh study progress. History stays with the originals.</p>}
      <form className="combine-study-form" onSubmit={event => { event.preventDefault(); void save(); }}>
        <label>New {config.output} name<input required maxLength={180} value={title} onChange={event => setTitle(event.target.value)} /></label>
        <fieldset disabled={busy}>
          <legend>Choose at least two {config.label}</legend>
          <label>Find {config.label}<input type="search" value={search} onChange={event => setSearch(event.target.value)} /></label>
          {error ? <p role="alert">Couldn’t load your saved items.</p> : !data ? <p>Loading your saved items…</p>
            : visible.length === 0 ? <p>{data.length ? 'No items match.' : 'No saved items yet.'}</p>
            : <ul className="plain-list combine-study-options">{visible.map(item => <li key={item.id}>
              <label><input type="checkbox" aria-label={item.title} aria-describedby={`combine-course-${item.id}`} checked={chosen.includes(item.id)}
                onChange={event => { const checked = event.target.checked; setSelected(previous => checked ? [...previous, item.id] : previous.filter(id => id !== item.id)); }} />
                <span>{item.title}<small className="muted" id={`combine-course-${item.id}`}>{item.course}</small></span>
              </label>
            </li>)}</ul>}
          <p role="status">{chosen.length} selected</p>
        </fieldset>
        {failure && <p className="error" role="alert">{failure}</p>}
        <div className="row-actions">
          <button className="button primary" type="submit" disabled={!title.trim() || chosen.length < 2 || busy}>
            {busy ? 'Combining…' : 'Create combined ' + config.output}
          </button>
          <Link className="button" to={config.back}>Back to {config.navigation}</Link>
        </div>
      </form>
    </div>
  );
}
