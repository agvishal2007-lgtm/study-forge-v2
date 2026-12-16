import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { TRASH_KIND_LABEL, trashRows, type Kind, type Row } from '../data/trashRows';
import { useRetention } from '../data/trashPolicy';
import { prepareGoogle } from '../data/googleCalendar';
import { askToAddSchedule, removeGoogleSchedule } from '../data/googleScheduleWrite';
import { isDeviceOnly } from '../data/schoolLevel';
import type { CalendarEvent } from '../data/types';
import { retentionWords, timeLeftWords } from '../data/trashRules';

const when = (time: number) => (time > 0 ? new Date(time).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '');
import { useLive } from '../data/useLive';

/** Everything moved to Trash, from every part of Study Forge, subject to the retention setting. */
export function TrashPage() {
  const { data: rows, error } = useLive(trashRows);
  const [kind, setKind] = useState<'all' | Kind>('all');
  const [query, setQuery] = useState('');
  const [doomed, setDoomed] = useState<Row | 'all' | null>(null);
  const [message, setMessage] = useState('');
  // What's inside the course being deleted. Null until it has been counted.
  const [inside, setInside] = useState<string[] | null>(null);
  // The doomed course's class meetings, and whether to remove their Google Calendar copies too.
  const [classTimes, setClassTimes] = useState<CalendarEvent[]>([]);
  const [fromGoogle, setFromGoogle] = useState(true);
  const policy = useRetention();

  const kinds = useMemo(() => [...new Set((rows ?? []).map((row) => row.kind))], [rows]);
  const visibleKind = kind !== 'all' && !kinds.includes(kind) ? 'all' : kind;
  useEffect(() => {
    if (rows && kind !== visibleKind) setKind(visibleKind);
  }, [rows, kind, visibleKind]);
  const shown = useMemo(() => (rows ?? []).filter((row) => (visibleKind === 'all' || row.kind === visibleKind) && (!query.trim() || `${row.name} ${row.from}`.toLowerCase().includes(query.trim().toLowerCase()))), [rows, visibleKind, query]);

  const ask = async (row: Row) => {
    setMessage('');
    try {
      setInside(row.everything ? await row.everything.contents() : []);
      const times = row.classTimes && !isDeviceOnly() ? await row.classTimes() : [];
      // Loaded now, because Google's window is blocked if it opens late. A failure shows when it's asked for.
      if (times.length) void prepareGoogle().catch(() => undefined);
      setClassTimes(times);
      setFromGoogle(true);
      setDoomed(row);
    } catch (problem) {
      setMessage(`That didn’t work. ${(problem as Error).message}`);
    }
  };
  const holds = doomed && doomed !== 'all' && inside?.length ? doomed.everything : undefined;

  /** Google goes first: once the course is deleted there's nothing left to say which copies were its. */
  const remove = async (work: () => Promise<void>): Promise<string | void> => {
    if (!classTimes.length || !fromGoogle) return work();
    let grant;
    try {
      grant = await askToAddSchedule();
    } catch {
      throw new Error('Google Calendar wasn’t opened, so nothing was deleted. Try again, or untick the Google Calendar box.');
    }
    const found = await removeGoogleSchedule(grant, classTimes, new AbortController().signal);
    if (found.unconfirmed) throw new Error(`Google Calendar couldn’t be reached for ${found.unconfirmed} class ${found.unconfirmed === 1 ? 'time' : 'times'}, so the course was kept. Try again.`);
    await work();
    return found.removed
      ? `Removed ${found.removed} class ${found.removed === 1 ? 'time' : 'times'} from Google Calendar (${grant.email}).`
      : `No copies of its class times were found in Google Calendar (${grant.email}).`;
  };

  const attempt = async (work: () => Promise<string | void>, done: string) => {
    setMessage('');
    try {
      const note = await work();
      setMessage(note ? `${done} ${note}` : done);
    } catch (problem) {
      setMessage(`That didn’t work. ${(problem as Error).message}`);
    }
  };

  if (error) return <div className="page"><h1>Trash</h1><p className="error" role="alert">Trash couldn’t be loaded. {error.message}</p></div>;
  if (!rows) return <p className="page muted">Loading…</p>;

  return (
    <div className="page trash-page">
      <h1>Trash</h1>
      <p className="muted">Things you delete from anywhere in Study Forge wait here until you delete them permanently or your retention period ends. You can restore items while they’re here.</p>
      {/* The rule in force, where a student looking at their Trash will actually see it, with one tap to change it. */}
      <p className="muted small trash-policy" data-testid="trash-policy">
        {retentionWords(policy)} <Link to="/settings/storage?go=trash-keep">Change this</Link>
      </p>
      {message && <p className="notice" role="status" data-testid="trash-message">{message}</p>}
      {rows.length === 0
        ? <p className="muted" data-testid="trash-empty">Trash is empty.</p>
        : (
          <>
            <div className="trash-tools">
              <label>Show
                <select value={visibleKind} onChange={(event) => setKind(event.target.value as typeof kind)} data-testid="trash-filter">
                  <option value="all">Everything ({rows.length})</option>
                  {kinds.map((option) => <option key={option} value={option}>{TRASH_KIND_LABEL[option]} ({rows.filter((row) => row.kind === option).length})</option>)}
                </select>
              </label>
              <label>Search Trash<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name or place" /></label>
            </div>
            {shown.length === 0 && <p className="muted">Nothing in Trash matches.</p>}
            <ul className="plain-list trash-list" data-testid="trash-list">
              {shown.map((row) => (
                <li key={row.key} className="trash-row" data-testid="trash-row">
                  <span className="trash-what">
                    <b className="trash-name">{row.name}</b>
                    <span className="muted small">{TRASH_KIND_LABEL[row.kind]} · from {row.from}{row.deletedAt ? ` · deleted ${when(row.deletedAt)}` : ''}{(() => { const left = timeLeftWords(row.deletedAt, policy, Date.now()); return left ? ` · ${left}` : ''; })()}</span>
                  </span>
                  <span className="row-actions">
                    <button className="button" onClick={() => void attempt(row.restore, `Restored “${row.name}”.`)} aria-label={`Restore ${row.name}`}>Restore</button>
                    <button className="text-button danger-text" onClick={() => void ask(row)} aria-label={`Permanently delete ${row.name}`}>Permanently delete</button>
                  </span>
                </li>
              ))}
            </ul>
            <div className="page-end-actions"><button type="button" className="button danger" onClick={() => setDoomed('all')}>Empty Trash</button></div>
          </>
        )}
      <p className="muted small"><Link className="button quiet back-link" to="/">Back to Today</Link></p>

      {doomed && (
        <ConfirmDialog
          title={doomed === 'all' ? `Permanently delete all ${rows.length} ${rows.length === 1 ? 'item' : 'items'} in Trash?` : `Permanently delete “${doomed.name}”?`}
          confirmLabel={doomed === 'all' ? 'Empty Trash' : holds ? 'Delete everything' : 'Permanently delete'}
          other={holds && doomed !== 'all' ? { label: 'Delete course, keep the work', onClick: () => { setDoomed(null); void attempt(() => remove(doomed.remove), `Permanently deleted “${doomed.name}”. Its work was kept.`); } } : undefined}
          onCancel={() => setDoomed(null)}
          onConfirm={() => {
            const target = doomed;
            setDoomed(null);
            if (target === 'all') {
              void attempt(async () => { for (const row of rows) await row.remove(); }, 'Trash is empty.');
            } else if (holds) {
              void attempt(() => remove(holds.remove), `Permanently deleted “${target.name}” and everything in it.`);
            } else {
              void attempt(() => remove(target.remove), `Permanently deleted “${target.name}”.`);
            }
          }}
        >
          {doomed === 'all'
            ? <p>This can’t be undone. Files are deleted from this device for good. Courses and topics you delete this way don’t take their notes, files or other work with them; those stay where they are. Nothing is removed from Google Calendar.</p>
            : holds ? (
              <>
                <p>This course holds {inside!.join(', ')}.</p>
                <p><b>Delete everything</b> removes the course and all of that. A file you also added to another course stays, and so do events copied from Google Calendar.</p>
                <p><b>Delete course, keep the work</b> removes the course and its class times. Your files, notes and other work stay.</p>
                <p>Neither can be undone.</p>
              </>
            ) : <p>{doomed.warning}</p>}
          {doomed !== 'all' && classTimes.length > 0 && (
            <>
              <label className="check-line"><input type="checkbox" checked={fromGoogle} onChange={(event) => setFromGoogle(event.target.checked)} />Also remove its class times from Google Calendar</label>
              <p className="muted small">Only copies Study Forge sent there are removed. Google will ask you to choose the account. A downloaded calendar file can’t be taken back: remove those classes in that calendar yourself.</p>
            </>
          )}
        </ConfirmDialog>
      )}
    </div>
  );
}
