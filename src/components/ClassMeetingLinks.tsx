import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { listCalendarEvents, saveClassMeetingLinks, saveCourseMeetingLink } from '../data/calendar';
import { compareEvents, describeTime } from '../data/calendarRules';
import { formatDay } from '../data/dateFormat';
import { prepareGoogle } from '../data/googleCalendar';
import { askToAddSchedule, updateGoogleScheduleLinks, type GoogleScheduleGrant } from '../data/googleScheduleWrite';
import { localNow } from '../data/plannerRules';
import { cleanMeetingUrl } from '../data/scheduleLinks';
import { allowsAccounts, useSchool, useSchoolWords } from '../data/schoolLevel';
import { listCourses } from '../data/store';
import type { CalendarEvent } from '../data/types';
import { useLive } from '../data/useLive';

type GoogleLinkResult = Awaited<ReturnType<typeof updateGoogleScheduleLinks>>;
const googleResultMessage = (result: GoogleLinkResult) =>
  `Google Calendar: ${result.updated} updated, ${result.unchanged} unchanged, ${result.notFound} had no matching copy there.${result.unconfirmed ? ` ${result.unconfirmed} couldn’t be confirmed; check your calendar before retrying.` : ''}`;

function SendLinkToGoogle({ meetings, link }: { meetings: CalendarEvent[]; link: string }) {
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [grant, setGrant] = useState<GoogleScheduleGrant>();
  const [status, setStatus] = useState('');
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    let active = true;
    void prepareGoogle().then(() => { if (active) setReady(true); })
      .catch(() => { if (active) setStatus('Couldn’t open Google permissions. Your Study Forge links are saved.'); });
    return () => { active = false; controller.current?.abort(); };
  }, []);

  async function confirm() {
    if (!grant || busy) return;
    const request = new AbortController();
    controller.current = request;
    setBusy(true); setStatus('Updating the selected Google Calendar copies…');
    try {
      const result = await updateGoogleScheduleLinks(grant, meetings, link, request.signal);
      setStatus(googleResultMessage(result));
    } catch { setStatus('Couldn’t update Google Calendar. Your Study Forge links are still saved.'); }
    finally { setGrant(undefined); setBusy(false); controller.current = null; }
  }

  return <div className="studio">
    <h3>Also update Google Calendar</h3>
    <p>Only updates copies previously sent from Study Forge to the main calendar of the account you choose. No new events or invitations.</p>
    {grant ? <>
      <p>Google account: <strong>{grant.email}</strong></p>
      <div className="row-actions">
        <button type="button" className="button primary" disabled={busy} onClick={() => void confirm()}>Confirm Google Calendar link update</button>
        <button type="button" className="button" disabled={busy} onClick={() => setGrant(undefined)}>Cancel Google update</button>
      </div>
    </> : <button type="button" className="button" disabled={!ready || busy} onClick={() => {
      setBusy(true); setStatus('');
      void askToAddSchedule().then(setGrant).catch((error: Error) => setStatus(error.message)).finally(() => setBusy(false));
    }}>Choose Google account to update</button>}
    {status && <p role="status">{status}</p>}
  </div>;
}

export function ClassMeetingLinks({ courseId = '', eventId = '', suggested = [] }: { courseId?: string; eventId?: string; suggested?: string[] }) {
  const words = useSchoolWords();
  const googleAllowed = allowsAccounts(useSchool().level);
  const { data: events, error } = useLive(listCalendarEvents);
  const { data: courses } = useLive(listCourses);
  const [fullyOnline, setFullyOnline] = useState(false);
  const [chosenCourse, setChosenCourse] = useState('');
  const [googleReady, setGoogleReady] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [preGrant, setPreGrant] = useState<GoogleScheduleGrant>();
  const [googleStatus, setGoogleStatus] = useState('');
  const [googleFinished, setGoogleFinished] = useState(false);
  const [wantsGoogle, setWantsGoogle] = useState(false);
  const request = useRef<AbortController | null>(null);
  const [url, setUrl] = useState('');
  const [initialized, setInitialized] = useState(!eventId);
  const [selected, setSelected] = useState<string[]>(eventId ? [eventId] : []);
  const [onlyFuture, setOnlyFuture] = useState(true);
  const [message, setMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<{ events: CalendarEvent[]; link: string }>();
  const [google, setGoogle] = useState(false);
  const current = events?.find(event => event.id === eventId && !event.hidden);
  const courseScope = courseId || current?.courseId;
  const recurringCourse = courses?.find(course => course.id === (courseScope || chosenCourse));
  const today = localNow().date;
  const available = (events ?? []).filter(event => !event.hidden && event.kind === 'Class' && event.source !== 'google'
    && (event.id === eventId || (!onlyFuture || event.date >= today)
      && (!courseScope || event.courseId === courseScope)
      && (!eventId || Boolean(courseScope) || Boolean(current?.seriesId && event.seriesId === current.seriesId)))).sort(compareEvents);
  const ids = available.filter(event => selected.includes(event.id)).map(event => event.id);
  const clean = cleanMeetingUrl(url);
  const clearResult = () => { setSaved(undefined); setGoogle(false); setMessage(''); setErrorMessage(''); setGoogleStatus(''); setGoogleFinished(false); };

  useEffect(() => () => request.current?.abort(), []);
  const wantGoogle = () => {
    setWantsGoogle(true);
    setGoogleStatus('');
    void prepareGoogle().then(() => setGoogleReady(true)).catch(() => setGoogleStatus('Google isn’t available right now. You can still save in Study Forge.'));
  };
  const chooseGoogle = () => {
    setGoogleStatus(''); setGoogleBusy(true);
    void askToAddSchedule().then(setPreGrant).catch((error: Error) => setGoogleStatus(error.message)).finally(() => setGoogleBusy(false));
  };

  useEffect(() => {
    if (current && !initialized) {
      setUrl(cleanMeetingUrl(current.details?.meeting?.url ?? ''));
      setInitialized(true);
    }
  }, [current, initialized]);

  const save = async (remove = false) => {
    const course = fullyOnline ? recurringCourse : undefined;
    if ((fullyOnline && !course) || (!fullyOnline && !ids.length) || saving || googleBusy || (!remove && !clean)) return;
    const grant = wantsGoogle && googleAllowed ? preGrant : undefined;
    const controller = new AbortController();
    request.current = controller;
    setSaving(true); setErrorMessage(''); setMessage(''); setGoogle(false); setSaved(undefined); setGoogleStatus(''); setGoogleFinished(false);
    try {
      const link = remove ? '' : clean;
      const outcome = course
        ? await saveCourseMeetingLink(course.id, link, today)
        : { events: await saveClassMeetingLinks(ids, link), overrides: 0 };
      const savedEvents = outcome.events;
      if (savedEvents.length) setSaved({ events: savedEvents, link });
      if (remove) setUrl('');
      const count = `${savedEvents.length} ${savedEvents.length === 1 ? 'meeting' : 'meetings'}`;
      setMessage(course
        ? `${remove ? 'Removed the course default from' : 'Saved the course default for'} ${count} in Study Forge.${!remove ? ' Future meetings added to this course will use this link.' : ''}${outcome.overrides ? ` Kept ${outcome.overrides} individually edited.` : ''}`
        : `${remove ? 'Removed the link from' : 'Saved the link on'} ${count} in Study Forge.`);
      if (grant && savedEvents.length) {
        setGoogleStatus('Updating matching copies in Google Calendar…');
        try {
          const result = await updateGoogleScheduleLinks(grant, savedEvents, link, controller.signal);
          setGoogleStatus(googleResultMessage(result));
          setGoogleFinished(result.unconfirmed === 0);
        } catch {
          setGoogleStatus('Couldn’t update Google Calendar. Your Study Forge links are still saved.');
        } finally { setPreGrant(undefined); setWantsGoogle(false); }
      } else if (grant) {
        setGoogleStatus('No meetings needed a Google Calendar update.');
        setPreGrant(undefined); setWantsGoogle(false);
      }
    } catch (failure) { setErrorMessage((failure as Error).message); }
    finally { setSaving(false); request.current = null; }
  };

  return <div className="meeting-link-editor">
    <p>Paste the link from your instructor. Use a course default only if every meeting is online. For a hybrid course or a different link each time, choose the individual online meetings.</p>
    {suggested.length > 0 && <label>Links found in the syllabus
      <select disabled={saving || googleBusy} value={suggested.includes(url) ? url : ''} onChange={event => { clearResult(); setUrl(event.target.value); }}>
        <option value="">Choose a link or paste your own</option>
        {suggested.map(link => <option value={link} key={link}>{link}</option>)}
      </select>
    </label>}
    <label>Online meeting link<input type="url" disabled={saving || googleBusy} value={url} placeholder="https://…" onChange={event => { clearResult(); setUrl(event.target.value); }} /></label>
    {url.trim() && !clean && <p className="error">Paste a complete HTTPS meeting link.</p>}
    <label className="check-line"><input type="checkbox" checked={fullyOnline} disabled={saving || googleBusy} onChange={event => {
      clearResult(); setFullyOnline(event.target.checked); setPreGrant(undefined); setWantsGoogle(false);
      if (event.target.checked && recurringCourse?.defaultMeetingUrl) setUrl(recurringCourse.defaultMeetingUrl);
    }} /> <span>This course meets online every time</span></label>
    {fullyOnline ? <div>
      {!courseScope && <label>Choose the online course
        <select value={chosenCourse} disabled={saving || googleBusy} onChange={event => {
          clearResult(); setChosenCourse(event.target.value); setPreGrant(undefined); setWantsGoogle(false);
          const value = courses?.find(course => course.id === event.target.value)?.defaultMeetingUrl;
          if (value) setUrl(value);
        }}><option value="">Choose a course</option>
          {courses?.map(course => <option key={course.id} value={course.id}>{[course.code, course.name].filter(Boolean).join(' · ')}</option>)}
        </select>
      </label>}
      {courseScope && !recurringCourse && <p>Only active courses can use a default link. For an individual meeting, turn off the course-wide option.</p>}
      {recurringCourse && <p>This updates upcoming Study Forge meetings for <strong>{recurringCourse.name}</strong> and sets the link for future meetings. Individually edited links stay as they are.</p>}
    </div> : <>
    <label className="check-line"><input type="checkbox" disabled={saving} checked={onlyFuture} onChange={event => {
      clearResult(); setSelected(eventId ? [eventId] : []); setOnlyFuture(event.target.checked);
    }} /> <span>Show upcoming meetings only</span></label>
    {error && <p role="alert" className="error">Couldn’t load class meetings. {error.message}</p>}
    {!events && !error && <p role="status">Loading class meetings…</p>}
    {events && !available.length && <p>No editable {words.course} meetings here yet. <Link to="/schedule/add">Add class schedule</Link>. Meetings originally imported from Google are edited in Google.</p>}
    {available.length > 0 && <fieldset className="meeting-link-picker" disabled={saving}>
      <legend>Choose class meetings</legend>
      {courseScope && available.length > 1 && <button type="button" className="button" onClick={() => { clearResult(); setSelected(ids.length === available.length ? [] : available.map(event => event.id)); }}>{ids.length === available.length ? 'Clear selection' : 'Select displayed meetings'}</button>}
      {available.map(event => <label key={event.id} className="check-line">
        <input type="checkbox" checked={selected.includes(event.id)} onChange={change => {
          clearResult();
          const checked = change.target.checked;
          setSelected(old => checked ? [...old, event.id] : old.filter(id => id !== event.id));
        }} />
        <span>{event.title} · {formatDay(event.date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })} · {event.startTime ? describeTime(event) : 'No start time'}{event.details?.meeting && ' · has a link'}</span>
      </label>)}
    </fieldset>}
    </>}
    {fullyOnline && recurringCourse && googleAllowed && <div className="studio">
      <h3>Also update Google Calendar</h3>
      <p>Connect Google before saving to update the matching copies in one step. There are no new events and no background sync.</p>
      {!wantsGoogle ? <button type="button" className="button" disabled={saving} onClick={wantGoogle}>Connect Google Calendar for this save</button>
        : preGrant ? <>
          <p>Saving will also update <strong>{preGrant.email}</strong>.</p>
          <button type="button" className="button" disabled={saving} onClick={() => { setPreGrant(undefined); setWantsGoogle(false); }}>Save to Study Forge only instead</button>
        </> : <div className="row-actions">
          <button type="button" className="button" disabled={!googleReady || saving || googleBusy} onClick={chooseGoogle}>Choose Google account for this save</button>
          <button type="button" className="button" disabled={saving || googleBusy} onClick={() => { setWantsGoogle(false); setGoogleStatus(''); }}>Continue without Google</button>
        </div>}
    </div>}
    <div className="row-actions">
      <button type="button" className="button primary" disabled={saving || googleBusy || (fullyOnline ? !recurringCourse : !ids.length) || !clean}
        onClick={() => void save()}>{fullyOnline ? (preGrant ? 'Save course link and update Google Calendar' : 'Save course link') : 'Save meeting link'}</button>
      {fullyOnline ? recurringCourse?.defaultMeetingUrl && <button type="button" className="button" disabled={saving || googleBusy} onClick={() => void save(true)}>{preGrant ? 'Remove course link and update Google Calendar' : 'Remove course link'}</button>
        : available.some(event => ids.includes(event.id) && event.details?.meeting) && <button type="button" className="button" disabled={saving} onClick={() => void save(true)}>Remove link from selected meetings</button>}
    </div>
    {googleStatus && <p role="status">{googleStatus}</p>}
    {errorMessage && <p role="alert" className="error">{errorMessage}</p>}
    {message && <p role="status" className="success-note">{message}</p>}
    {saved && googleAllowed && !saving && !googleFinished && (google ? <SendLinkToGoogle meetings={saved.events} link={saved.link} /> :
      <button type="button" className="button" onClick={() => setGoogle(true)}>Update links in Google Calendar</button>)}
  </div>;
}
