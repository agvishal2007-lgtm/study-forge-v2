import { useEffect, useRef, useState } from 'react';
import type { NewClass } from '../data/calendar';
import { prepareGoogle } from '../data/googleCalendar';
import { googleScheduleBatch, validScheduleZone } from '../data/googleScheduleRules';
import { addScheduleToGoogle, askToAddSchedule, type GoogleScheduleGrant } from '../data/googleScheduleWrite';

export function GoogleScheduleExport({ classes }: { classes: NewClass[] }) {
  const [ready, setReady] = useState(false);
  const [grant, setGrant] = useState<GoogleScheduleGrant>();
  const [zone, setZone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [includeStartMarkers, setIncludeStartMarkers] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const cancellation = useRef<AbortController | null>(null);
  const { included, withoutTimeRange } = googleScheduleBatch(classes, includeStartMarkers);
  const exportable = googleScheduleBatch(classes, true).included.length;
  const startMarkers = exportable - googleScheduleBatch(classes).included.length;

  useEffect(() => {
    let active = true;
    if (exportable > 0 && exportable <= 400) void prepareGoogle().then(() => {
      if (active) setReady(true);
    }).catch(() => {
      if (active) setStatus('Google permissions couldn’t load. You can still download the calendar file.');
    });
    return () => { active = false; cancellation.current?.abort(); };
  }, [exportable]);

  if (!exportable || exportable > 400) return <p className="muted small">{exportable ? 'Use the calendar file instead for more than 400 meetings.' : 'Direct import needs at least a start time. Untimed meetings are included in the calendar file instead.'}</p>;

  const connect = () => {
    setBusy(true);
    setStatus('');
    void askToAddSchedule().then(setGrant).catch((error: Error) => setStatus(error.message)).finally(() => setBusy(false));
  };
  const send = async () => {
    if (!grant || !included.length || !validScheduleZone(zone) || busy) return;
    setBusy(true);
    setStatus('Adding the reviewed meetings…');
    const controller = new AbortController();
    cancellation.current = controller;
    try {
      const { added, existing, unconfirmed } = await addScheduleToGoogle(grant, classes, zone, controller.signal, includeStartMarkers);
      setStatus(`Google Calendar: ${added} added, ${existing} already added from Study Forge.${unconfirmed ? ` ${unconfirmed} couldn’t be confirmed. Check your calendar before trying again.` : ''}`);
    } catch {
      setStatus('Couldn’t add the meetings. Check your time zone or use the calendar file.');
    } finally { setBusy(false); setGrant(undefined); cancellation.current = null; }
  };

  return <div className="google-schedule-export">
    {startMarkers > 0 && <label className="check-line">
      <input type="checkbox" checked={includeStartMarkers} disabled={busy}
        onChange={event => setIncludeStartMarkers(event.target.checked)} />
      Include {startMarkers} meetings with no end time as start-only markers
    </label>}
    {includeStartMarkers && <p className="muted small">These markers don’t reserve class time. Google may show a one-minute placeholder, not a class duration.</p>}
    <p>Add {included.length} reviewed {included.length === 1 ? 'meeting' : 'meetings'} to the main Google calendar of the account you choose. This won’t invite anyone or keep calendars in sync.</p>
    {withoutTimeRange > 0 && <p className="muted small">{withoutTimeRange} without a complete time range aren’t selected for Google. They’re included in the calendar file.</p>}
    {grant ? <>
      <p>Google account: <strong>{grant.email}</strong></p>
      <label>Meeting time zone
        <input value={zone} onChange={event => setZone(event.target.value.trim())} placeholder="America/New_York" spellCheck={false} />
      </label>
      <p className="muted small">Check the account and zone before sending dates, names, times, and rooms to Google.</p>
      <div className="row-actions">
        <button type="button" className="button primary" disabled={busy || !included.length || !validScheduleZone(zone)} onClick={() => void send()}>Confirm and add to Google Calendar</button>
        <button type="button" className="button" disabled={busy} onClick={() => setGrant(undefined)}>Cancel</button>
      </div>
    </> : <div className="session-actions"><button type="button" className="button" onClick={connect} disabled={!ready || busy || !included.length}>Choose Google account</button></div>}
    {status && <p role="status">{status}</p>}
  </div>;
}
