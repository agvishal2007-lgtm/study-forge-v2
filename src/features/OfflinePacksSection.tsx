import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { formatBytes } from '../data/format';
import { packCatalog, deleteOfflinePack, localPackItems, packKey, readOfflinePacks, resolvePack, saveOfflinePack, type OfflinePack, type PackItem, type PackKind } from '../data/offlinePacks';
import { useSchoolWords } from '../data/schoolLevel';
import { useLive } from '../data/useLive';
import styles from './OfflinePacksSection.module.css';

const groups: { kind: PackKind; label: string }[] = [
  { kind: 'note', label: 'Notes' }, { kind: 'deck', label: 'Flashcard decks' }, { kind: 'file', label: 'Files and audio' },
];
const groupName = (item: PackItem) => item.kind === 'note' ? 'Note' : item.kind === 'deck' ? 'Flashcard deck' : item.audio ? 'Audio' : 'File';
const partReady = (items: PackItem[]) => items.filter(item => item.link);
const totalBytes = (items: PackItem[]) => partReady(items).reduce((bytes, item) => bytes + item.bytes, 0);
const inCourse = (item: PackItem, courseId: string) => !courseId || item.courseIds.includes(courseId);
type Draft = Pick<OfflinePack, 'id' | 'name' | 'items' | 'courseId'>;

export function OfflinePacksSection({ appReady, appSupported }: { appReady: boolean; appSupported: boolean }) {
  const [params] = useSearchParams();
  const course = params.get('course') || '';
  const [open, setOpen] = useState(params.get('go') === 'offline-packs');
  useEffect(() => {
    if (params.get('go') === 'offline-packs') setOpen(true);
  }, [params]);
  return (
    <section aria-labelledby="offline-packs">
      <h2 id="offline-packs" tabIndex={-1}>Offline study packs</h2>
      <p>Put the notes, decks, and files for a unit in one place before you go offline.</p>
      {open
        ? <PackWorkspace appReady={appReady} appSupported={appSupported} initialCourse={course} />
        : <button type="button" className="button" onClick={() => setOpen(true)}>Open offline study packs</button>}
    </section>
  );
}

function PackWorkspace({ appReady, appSupported, initialCourse }: { appReady: boolean; appSupported: boolean; initialCourse: string }) {
  const words = useSchoolWords();
  const [course, setCourse] = useState(initialCourse);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [query, setQuery] = useState('');
  const [showing, setShowing] = useState(20);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
  const [remove, setRemove] = useState<OfflinePack | null>(null);

  useEffect(() => { setCourse(initialCourse); }, [initialCourse]);
  const editing = Boolean(draft);
  const { data, error, loading } = useLive(async () => {
    const [saved, catalog] = await Promise.all([readOfflinePacks(), packCatalog()]);
    const registered = new Set(saved.flatMap(pack => pack.items.map(packKey)));
    draft?.items.forEach(item => registered.add(packKey(item)));
    const needed = catalog.items.filter(item => (editing && inCourse(item, course)) || registered.has(packKey(item)));
    const verified = await localPackItems(needed);
    return { saved, courses: catalog.courses, items: verified, byKey: new Map(verified.map(item => [packKey(item), item])) };
  }, [course, editing]);

  const begin = (pack?: OfflinePack) => {
    setDraft(pack ?? { id: crypto.randomUUID(), name: '', courseId: course, items: [] });
    if (pack) setCourse(pack.courseId);
    setMessage('');
    setProblem('');
    setQuery('');
    setShowing(20);
  };
  const toggle = (item: PackItem, checked: boolean) => {
    setDraft(current => current && {
      ...current, items: checked
        ? [...current.items, { id: item.id, kind: item.kind, label: item.label }]
        : current.items.filter(existing => packKey(existing) !== packKey(item)),
    });
    setProblem('');
  };
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft || busy) return;
    setProblem('');
    if (!draft.name.trim() || !draft.items.length) {
      setProblem('Name your pack and choose something to study.');
      return;
    }
    setBusy(true);
    try {
      const catalog = await packCatalog();
      const wanted = new Set(draft.items.map(packKey));
      const selected = await localPackItems(catalog.items.filter(item => wanted.has(packKey(item))));
      if (selected.filter(item => item.link).length !== wanted.size) {
        setProblem('Some selected items are not on this device. Uncheck them or import a local copy, then try again.');
        return;
      }
      await saveOfflinePack({ ...draft, updatedAt: Date.now() });
      setDraft(null);
      setMessage('Study pack saved on this device.');
    } catch (cause) {
      setProblem('Could not save this study pack. ' + (cause as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const pickedItems = draft ? resolvePack(draft.items, data?.byKey ?? new Map()) : [];
  const picked = new Set(pickedItems.map(packKey));
  const picker = (item: PackItem) => (
    <div className={styles.row} key={packKey(item)}>
      <label className={styles.option}>
      <input type="checkbox" checked={picked.has(packKey(item))}
        disabled={busy || (!item.link && !picked.has(packKey(item)))}
        onChange={event => toggle(item, event.target.checked)} />
      <span>{item.label}<small>{item.problem ?? formatBytes(item.bytes)}</small></span>
      </label>
      {!item.link && item.drivePath && <Link to={item.drivePath}>Open to save from Google Drive while online</Link>}
    </div>
  );
  const shownPacks = data?.saved.filter(pack => !course || pack.courseId === course) ?? [];
  const setup = appSupported ? 'Wait for Study Forge to finish its offline setup' : 'This browser cannot reopen Study Forge offline';
  const queryToken = query.trim().toLocaleLowerCase();

  return (
    <>
      <p className="muted">Packs use the copies you already have in this browser, without storing them twice. Packs stay on this device and are not included in backups. Clearing this browser’s data can remove them and any work that isn’t backed up.</p>
      <p className="muted">For a study podcast, download its WAV first, then <Link to="/import-from-files">import the WAV from Files</Link> and choose it as audio. That copy plays offline; it doesn’t include the live question feature.</p>
      <p className="muted">Some formats may need another app. You can still download the local original from its file page.</p>
      {error && <p role="alert">Could not read your study packs. Reopen this page and try again.</p>}
      {!data && !error && <p role="status">Loading study packs…</p>}
      {data && <>
        <div className={styles.controls}>
          <label>Show packs and materials for
            <select value={course} disabled={busy} onChange={event => {
              const selected = event.target.value;
              setCourse(selected);
              setShowing(20);
              if (draft) setDraft({ ...draft, courseId: selected });
            }}>
              <option value="">All {words.courses}</option>
              {course && !data.courses.some(entry => entry.id === course) && <option value={course}>Unavailable {words.course}</option>}
              {data.courses.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
            </select>
          </label>
          {!editing && <button type="button" className="button primary" onClick={() => begin()}>New study pack</button>}
        </div>
        {message && <p role="status">{message}</p>}
        {problem && <p className="error" role="alert">{problem}</p>}
        {draft && <form className={styles.editor} onSubmit={event => void save(event)}>
          <h3>{data.saved.some(pack => pack.id === draft.id) ? 'Edit study pack' : 'New study pack'}</h3>
          <label>Pack name
            <input required value={draft.name} maxLength={100} disabled={busy} onChange={event => setDraft({ ...draft, name: event.target.value })} placeholder="Unit 3 review" />
          </label>
          <label>Find material
            <input type="search" value={query} onChange={event => { setQuery(event.target.value); setShowing(20); }} />
          </label>
          <p role="status">{pickedItems.length} selected · {formatBytes(totalBytes(pickedItems))} on this device</p>
          {pickedItems.length > 0 && <fieldset className={styles.group}>
            <legend>Selected</legend>
            {pickedItems.map(picker)}
          </fieldset>}
          {loading ? <p role="status">Checking which items are on this device…</p> : groups.map(group => {
            const found = data.items.filter(item => item.kind === group.kind && inCourse(item, course)
              && !picked.has(packKey(item)) && (!queryToken || item.label.toLocaleLowerCase().includes(queryToken)));
            return <fieldset className={styles.group} key={group.kind}>
              <legend>{group.label}</legend>
              {found.length ? found.slice(0, showing).map(picker) : <p className="muted">Nothing else matches here.</p>}
              {found.length > showing && <button type="button" className="button" onClick={() => setShowing(count => count + 20)}>Show more {group.label.toLowerCase()}</button>}
            </fieldset>;
          })}
          <div className={styles.actions}>
            <button className="button primary" disabled={loading || busy} type="submit">{busy ? 'Saving…' : 'Save study pack'}</button>
            <button className="button" type="button" disabled={busy} onClick={() => { setDraft(null); setProblem(''); }}>Cancel</button>
          </div>
        </form>}
        {shownPacks.length === 0 && !draft && <p className="muted">No study packs here yet.</p>}
        {shownPacks.map(pack => {
          const items = resolvePack(pack.items, data.byKey);
          const ready = partReady(items).length;
          return <details key={pack.id} className={styles.pack} open={shownPacks.length === 1 ? true : undefined}>
            <summary>{pack.name}</summary>
            <p className="muted" data-testid="pack-readiness">
              {ready === items.length && appReady ? 'Ready offline' : ready === items.length ? `Materials saved. ${setup}` : 'Some materials are not available on this device'} · {ready} of {items.length} items available · {formatBytes(totalBytes(items))}
            </p>
            <ul className={styles.list}>
              {items.map(item => <li key={packKey(item)}>
                {item.link ? <Link to={item.link}>{item.label}</Link> : <span>{item.label}</span>}
                <small>{item.problem ?? `${groupName(item)} · ${formatBytes(item.bytes)}`}</small>
                {!item.link && item.drivePath && <Link to={item.drivePath}>Open to save from Google Drive while online</Link>}
              </li>)}
            </ul>
            <div className={styles.actions}>
              <button type="button" className="button" onClick={() => begin(pack)}>Edit pack</button>
              <button type="button" className="text-button danger-text" onClick={() => setRemove(pack)}>Remove pack</button>
            </div>
          </details>;
        })}
      </>}
      {remove && <ConfirmDialog title={`Remove ${remove.name}?`} confirmLabel="Remove pack" onCancel={() => setRemove(null)} onConfirm={async () => {
        try {
          await deleteOfflinePack(remove.id);
          if (draft?.id === remove.id) setDraft(null);
          setMessage('Pack removed. Your original materials are unchanged.');
          setProblem('');
        } catch (cause) {
          setProblem('Could not remove that pack. ' + (cause as Error).message);
        }
        setRemove(null);
      }}><p>Only this grouping will be removed. Your notes, flashcards, and files will stay where they are.</p></ConfirmDialog>}
    </>
  );
}
