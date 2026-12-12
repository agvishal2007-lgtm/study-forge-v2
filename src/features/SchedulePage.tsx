import { SchoolPeriodImportReview } from '../components/SchoolPeriodImportReview';
import { hasCalendarTimes, readSchoolPeriodImport, type SchoolPeriodImportRow } from '../data/schoolScheduleImport';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { GoogleScheduleExport } from '../components/GoogleScheduleExport';
import { ClassMeetingPattern, RotationSetup, WeekdayChoices } from '../components/ClassMeetingPattern';
import { defaultMeetingPattern, manualMeetingDates, type ManualMeetings } from '../data/manualSchedule';
import { datesThatDontMoveTheCycle, listSpecialDays, specialOn } from '../data/specialDays';
import { courseForCode, listCalendarEvents, saveClasses, type NewClass } from '../data/calendar';
import { classClosures, matchCourse } from '../data/calendarRules';
import { readPlainText, TEXT_IMPORT_ACCEPT } from '../data/pasteFiles';
import { isValidDate, localNow } from '../data/plannerRules';
import { ScheduleImageError, readScheduleImage } from '../data/scheduleImage';
import { cleanReadText, findScheduleCourseDrafts, readSchedule, resolveAgendaDate, type AgendaDate, type ScheduleCourseDraft } from '../data/scheduleRules';
import { allowsAccounts, SCHOOL_WEEK, useSchool, useSchoolWords, type Rotation } from '../data/schoolLevel';
import { createCourse, listCourses } from '../data/store';
import { cleanMeetingUrl } from '../data/scheduleLinks';
import { downloadScheduleCalendar } from '../data/scheduleCalendar';
import { useLive } from '../data/useLive';
import { matchingSemesterCourses, normalizedSemesterName, printedSemesterName } from '../data/scheduleSemester';
import { ensureScheduleSemester, listTerms } from '../data/terms';
import { printedScheduleBounds, validScheduleBounds, type ScheduleBounds } from '../data/scheduleBounds';

const NEW_COURSE = 'new';

interface Row {
  key: string;
  code: string;
  title: string;
  days: number[];
  startTime: string;
  endTime: string;
  location: string;
  /** A course id, 'new' to add one, or empty for none. */
  course: string;
  manual?: Omit<ManualMeetings, 'days'>;
  agendaDate?: AgendaDate;
  dateOverride?: string;
  meetingUrl?: string;
  section?: string;
  bounds?: ScheduleBounds;
}

export function SchedulePage() {
  const today = localNow().date;
  const navigate = useNavigate();
  const school = useSchool();
  const words = useSchoolWords();
  const college = school.level === 'college';
  const example = { elementary: 'Reading M T W R F 9:00–9:30 AM', middle: 'Life Science MWF 9:00–9:45 AM', high: 'Algebra I MWF 10:00–10:50 AM', college: 'ACC 211 TR 9:30–10:50 AM Business 101' }[school.level];
  const younger = school.level === 'elementary' || school.level === 'middle';
  const manualName = { elementary: 'Subject', middle: 'Class name', high: 'Class name', college: 'Course name or code' }[school.level];
  const manualExample = { elementary: 'Reading', middle: 'Life Science', high: 'Algebra I', college: 'ACC 211 Financial Accounting' }[school.level];
  const manualPlace = { elementary: 'Room (optional)', middle: 'Classroom or room number (optional)', high: 'Room or building (optional)', college: 'Building, room, or online (optional)' }[school.level];
  const { data, error: scheduleLoadError } = useLive(async () => {
    const [courses, events, specialDays, terms] = await Promise.all([listCourses(), listCalendarEvents(), listSpecialDays(), college ? listTerms() : []]);
    return { courses, events, specialDays, terms };
  }, [college]);
  const courses = data?.courses;
  const [customRotation, setCustomRotation] = useState<Rotation>();
  const rotation = customRotation ?? school.rotation ?? { length: 3, anchor: '', weekdays: SCHOOL_WEEK };
  const [text, setText] = useState('');
  const [semesterChoice, setSemesterChoice] = useState('');
  const [semesterName, setSemesterName] = useState('');
  const [suggestedSemester, setSuggestedSemester] = useState('');
  const semesterOptions = [...new Set([
    ...(data?.terms ?? []).filter(term => term.status !== 'archived').map(term => term.name),
    ...(courses ?? []).filter(course => !course.allYear).map(course => course.term.trim())
      .filter(name => name && !data?.terms.some(term => term.name === name && term.status === 'archived')),
  ])].sort((a, b) => a.localeCompare(b));
  const enteredSemester = semesterName.trim().replace(/\s+/g, ' ');
  const sameNames = semesterOptions.filter(name => normalizedSemesterName(name) === normalizedSemesterName(enteredSemester));
  const chosenSemester = semesterChoice.startsWith('term:') ? semesterChoice.slice(5)
    : semesterChoice === 'new' ? (sameNames.find(name => name === enteredSemester) ?? (sameNames.length === 1 ? sameNames[0] : enteredSemester)) : '';
  const courseOptions = college ? (courses ?? []).filter(course => !course.allYear && course.term.trim() === chosenSemester) : courses ?? [];
  const courseForRow = (row: Row, options = courseOptions) => {
    if (!college || row.course !== NEW_COURSE) return row.course;
    const matches = matchingSemesterCourses(options, row.code, row.title);
    return matches.length === 1 ? matches[0].id : NEW_COURSE;
  };
  const changeSemester = (choice: string, name = '') => {
    setSemesterChoice(choice);
    setSemesterName(name);
    // Explicit folder choices from another term must not follow the batch into its new term.
    setRows(current => current.map(row => row.course && row.course !== NEW_COURSE
      ? { ...row, course: row.code || !row.manual ? NEW_COURSE : '' } : row));
  };
  const [extractedText, setExtractedText] = useState('');
  const [reviewVersion, setReviewVersion] = useState(0);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [periodReview, setPeriodReview] = useState<{key:string; rows:SchoolPeriodImportRow[]; bounds?: ScheduleBounds} | null>(null);
  const [courseDrafts, setCourseDrafts] = useState<ScheduleCourseDraft[]>([]);
  const [unread, setUnread] = useState<string[]>([]);
  const [agendaYear, setAgendaYear] = useState('');
  const [calendarExport, setCalendarExport] = useState<NewClass[]>([]);
  const [showCalendarExport, setShowCalendarExport] = useState(false);
  const [calendarDestination, setCalendarDestination] = useState<'google' | 'file' | null>(null);
  const [read, setRead] = useState(false);
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [problems, setProblems] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [report, setReport] = useState('');
  const [savedWeek, setSavedWeek] = useState(today);

  const [picture, setPicture] = useState('');
  const [reading, setReading] = useState<number | null>(null);
  const [pictureProblem, setPictureProblem] = useState('');
  const [readingDocument, setReadingDocument] = useState(false);
  const [documentName, setDocumentName] = useState('');
  const [documentProblem, setDocumentProblem] = useState('');
  const importInProgress = useRef(false);
  const documentInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const stillHere = useRef(true);
  useEffect(() => {
    stillHere.current = true;
    return () => { stillHere.current = false; };
  }, []);
  useEffect(() => () => { if (picture) URL.revokeObjectURL(picture); }, [picture]);
  useEffect(() => { if (reviewVersion) reviewHeading.current?.focus(); }, [reviewVersion]);

  const readPicture = async (file: Blob) => {
    if (importInProgress.current || saving) return;
    importInProgress.current = true;
    setPictureProblem('');
    setDocumentProblem('');
    setReading(0);
    try {
      const words = cleanReadText(await readScheduleImage(file, (percent) => { if (stillHere.current) setReading(percent); }));
      if (!stillHere.current) return;
      setDocumentName('');
      setPicture(URL.createObjectURL(file));
      setExtractedText(words);
      readIt(words);
    } catch (error) {
      if (stillHere.current) setPictureProblem(error instanceof ScheduleImageError ? error.message : `The picture couldn't be read. ${(error as Error).message}`);
    } finally {
      importInProgress.current = false;
      if (stillHere.current) setReading(null);
    }
  };

  const readDocument = async (file: File) => {
    if (importInProgress.current || saving) return;
    importInProgress.current = true;
    setReadingDocument(true);
    setDocumentProblem('');
    setPictureProblem('');
    try {
      const words = await readPlainText(file);
      if (!stillHere.current) return;
      if (!words.trim()) {
        const next = file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
          ? ' If it’s a scanned PDF, take a screenshot and choose a picture.'
          : ' Try a file that contains the schedule text, or paste it below.';
        setDocumentProblem(`No text could be read from ${file.name}.${next}`);
        return;
      }
      setPicture('');
      setDocumentName(file.name);
      setExtractedText(words);
      readIt(words);
    } catch (error) {
      if (stillHere.current) setDocumentProblem(`Couldn’t read ${file.name}. ${(error as Error).message}`);
    } finally {
      importInProgress.current = false;
      if (stillHere.current) setReadingDocument(false);
    }
  };

  // A screenshot on the clipboard can simply be pasted.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const file = [...(event.clipboardData?.files ?? [])].find((entry) => entry.type.startsWith('image/'));
      if (file) {
        event.preventDefault();
        void readPicture(file);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  const readIt = (source: string) => {
    setPictureProblem('');
    setDocumentProblem('');
    const found = readSchedule(source);
    const periods = college ? [] : readSchoolPeriodImport(source);
    const timedPeriods = periods.filter(hasCalendarTimes);
    const untimedPeriods = periods.filter(row => !hasCalendarTimes(row));
    const sharedBounds = printedScheduleBounds(source);
    const detectedSemester = college ? printedSemesterName(source) : '';
    const matchingTerms = detectedSemester
      ? semesterOptions.filter(name => normalizedSemesterName(name) === normalizedSemesterName(detectedSemester)) : [];
    const matchedTerm = matchingTerms.find(name => name === detectedSemester)
      ?? (matchingTerms.length === 1 ? matchingTerms[0] : undefined);
    setSuggestedSemester(detectedSemester);
    // Use a clear printed label in the editable review, never infer dates from its name.
    setSemesterChoice(matchedTerm ? 'term:' + matchedTerm : detectedSemester && !matchingTerms.length ? 'new' : '');
    setSemesterName(detectedSemester && !matchedTerm && !matchingTerms.length ? detectedSemester : '');
    setPeriodReview(untimedPeriods.some(row => !row.isBreak) ? {key:crypto.randomUUID(),rows:untimedPeriods,bounds:sharedBounds} : null);
    setRows(periods.length ? timedPeriods.map(row => ({
      key:crypto.randomUUID(), code:row.code, title:row.title, days:row.weekdays,
      startTime:row.startTime, endTime:row.endTime, location:row.room,
      course:matchCourse(row.code, courses ?? [])?.id
        ?? courses?.find(item => item.name.toLowerCase().trim() === row.title.toLowerCase().trim())?.id
        ?? NEW_COURSE,
      manual:{pattern:'weekly',cycleDays:[],datesText:''},
    })) : found.rows.map((row) => {
      const course = matchCourse(row.code, courses ?? []) ?? (row.name ? courses?.find(item => item.name.toLowerCase().trim() === row.name.toLowerCase().trim()) : undefined);
      return {
        key: crypto.randomUUID(),
        code: row.code,
        title: [row.code, row.name].filter(Boolean).join(' ') || row.name,
        days: row.days,
        startTime: row.startTime,
        endTime: row.endTime,
        location: row.location,
        agendaDate: row.agendaDate,
        bounds: row.startDate || row.endDate ? { first: row.startDate, last: row.endDate } : undefined,
        meetingUrl: row.meetingUrl,
        section:row.section,
        course: college ? (row.code ? NEW_COURSE : '') : course?.id ?? (row.code ? NEW_COURSE : ''),
      };
    }));
    setCourseDrafts(periods.length ? [] : findScheduleCourseDrafts(source, found.rows));
    setAgendaYear('');
    setCalendarExport([]);
    setShowCalendarExport(false);
    setCalendarDestination(null);
    setUnread(periods.length ? [] : found.unread);
    setRead(true);
    setReviewVersion(v => v + 1);
    setFirst(sharedBounds?.first ?? '');
    setLast(sharedBounds?.last ?? '');
    setProblems([]);
    setReport('');
  };

  const change = (key: string, next: Partial<Row>) => setRows((current) => current.map((row) => (row.key === key ? { ...row, ...next } : row)));

  const allSpecialDays = data?.specialDays ?? [];
  const specialDays = allSpecialDays.filter((day) => specialOn(allSpecialDays, day.date)?.id === day.id);
  const calendarClosures = classClosures(data?.events ?? []);
  const closed = [...calendarClosures, ...specialDays.filter((day) => day.effect === 'no-classes').map((day) => day.date)];
  const skipCycle = datesThatDontMoveTheCycle(specialDays, calendarClosures);
  const confirmedDate = (row: Row) => row.dateOverride === undefined
    ? resolveAgendaDate(row.agendaDate!, agendaYear)
    : isValidDate(row.dateOverride) ? { date: row.dateOverride } : { problem: 'Choose a meeting date.' };
  const previews = rows.map((row) => {
    if (row.agendaDate) {
      const result = confirmedDate(row);
      return { dates: result.date && !result.problem ? [result.date] : [], problem: result.problem };
    }
    const pattern = row.manual ?? { pattern: 'weekly' as const, cycleDays: [], datesText: '' };
    const range = row.bounds ?? { first, last };
    return manualMeetingDates({ ...pattern, days: row.days }, range, { rotation, closed, skipCycle });
  });
  const previousReviewHint = rows.length || periodReview || courseDrafts.length
    ? ' Your previous review is still below. Check which schedule you’re saving.' : '';
  const usesCycle = rows.some((row) => row.manual?.pattern === 'rotation');
  const usesSchoolDays = rows.some((row) => row.manual?.pattern === 'school-days');
  const usesRange = rows.some((row) => !row.agendaDate && !row.bounds && row.manual?.pattern !== 'dates');

  const addManualRow = () => {
    setPictureProblem('');
    setDocumentProblem('');
    const pattern = defaultMeetingPattern(school.level, Boolean(school.rotation));
    setRows((current) => [...current, {
      key: crypto.randomUUID(), code: '', title: '', days: [], startTime: '', endTime: '', location: '', course: '',
      manual: { pattern, cycleDays: [], datesText: '' },
    }]);
    setRead(true);
    setReport('');
  };

  const addDraftMeeting = (draft: ScheduleCourseDraft) => {
    const matched = matchCourse(draft.code || draft.title, courses ?? []);
    setRows(current => [...current, {
      key: crypto.randomUUID(), code: draft.code, title: draft.title, days: [], startTime: '', endTime: '', location: '',
      course: college ? NEW_COURSE : matched?.id ?? NEW_COURSE,
      manual: { pattern: 'weekly', cycleDays: [], datesText: '' },
    }]);
    setCourseDrafts(current => current.filter(entry => entry !== draft));
  };

  const save = async () => {
    const found: string[] = [];
    if (rows.length === 0) found.push('Add at least one class.');
    if (college && (!semesterChoice || (semesterChoice === 'new' && !chosenSemester))) {
      found.push('Choose which semester these courses are for, or choose No semester.');
    } else if (college && chosenSemester.length > 80) {
      found.push('Enter a semester name of up to 80 characters.');
    }
    if (usesRange && !validScheduleBounds({ first, last })) found.push('Choose a first day and a last day of classes, in that order.');
    rows.forEach((row, index) => {
      const name = row.title.trim() || `Class ${index + 1}`;
      if (!row.title.trim()) found.push(`${name} needs a name.`);
      if (college && row.course && row.course !== NEW_COURSE && !courseOptions.some(course => course.id === row.course)) {
        found.push(`${name} needs a course in the selected semester.`);
      }
      if (college && row.course === NEW_COURSE && matchingSemesterCourses(courseOptions, row.code, row.title).length > 1) {
        found.push(`${name}: choose the folder to use in this semester.`);
      }
      if (row.meetingUrl?.trim() && !cleanMeetingUrl(row.meetingUrl)) found.push(`${name} needs an HTTPS meeting link.`);
      const problem = previews[index].problem;
      if (problem && !(usesRange && !row.bounds && !row.agendaDate && row.manual?.pattern !== 'dates' && !validScheduleBounds({ first, last }))) {
        found.push(`${name}: ${problem}`);
      }
      const untimed = row.manual && younger && !row.startTime && !row.endTime;
      if (row.agendaDate) {
        if (!row.startTime) found.push(`${name} needs a start time.`);
        if (row.endTime && row.endTime <= row.startTime) found.push(`${name} needs an end time later than its start time.`);
      } else if (!untimed && (!row.startTime || !row.endTime || row.endTime <= row.startTime)) found.push(`${name} needs a start time and a later end time.`);
    });
    setProblems(found);
    if (!data || found.length > 0 || saving || importInProgress.current) return;
    setSaving(true);
    try {
      const semester = college && chosenSemester && rows.some(row => row.course)
        ? (await ensureScheduleSemester(chosenSemester)).name : college ? '' : undefined;
      const classes: NewClass[] = [];
      for (const [index, row] of rows.entries()) {
        const selectedCourse = courseForRow(row);
        let courseId = selectedCourse === NEW_COURSE ? null : selectedCourse || null;
        if (selectedCourse === NEW_COURSE) {
          const name = row.code ? row.title.replace(row.code, '').replace(/^[\s\-–—:]+/, '').trim() : row.title.trim();
          courseId = row.code || college
            ? (await courseForCode(row.code, name, semester)).id
            : (await createCourse(name, '')).id;
        }
        classes.push({ title: row.title.trim(), section:row.section, courseId, days: row.manual?.pattern === 'school-days' ? rotation.weekdays : row.days, startTime: row.startTime, endTime: row.endTime, location: row.location.trim(), meetingUrl: cleanMeetingUrl(row.meetingUrl ?? '') || undefined, dates: previews[index].dates, seriesPattern: row.agendaDate ? `agenda:${previews[index].dates[0]}` : row.manual?.pattern === 'rotation' ? `rotation:${row.manual.cycleDays.join()}` : row.manual?.pattern === 'dates' ? 'specific-dates' : undefined });
      }
      const result = await saveClasses(classes);
      const meetings = result.added + result.updated;
      setCalendarExport(result.exportClasses);
      setShowCalendarExport(false);
      setCalendarDestination(null);
      setSavedWeek(classes.flatMap(entry => entry.dates ?? []).sort()[0] ?? today);
      setReport(`Saved ${classes.length} ${classes.length === 1 ? 'class' : 'classes'} with ${meetings} ${meetings === 1 ? 'meeting' : 'meetings'}.${result.alreadyThere > 0 ? ` ${result.alreadyThere} were already there from Google Calendar.` : ''}`);
      setRows([]);
      setSemesterChoice('');
      setSemesterName('');
      setSuggestedSemester('');
      setFirst('');
      setLast('');
      setText('');
      setExtractedText('');
      setDocumentName('');
      setPicture('');
      setRead(false);
      setUnread([]);
    } catch (error) {
      setProblems([`Your schedule wasn't saved. ${(error as Error).message}`]);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page schedule-page">
      <h1>Add class schedule</h1>
      <p className="muted">Import your schedule or enter {college ? 'course meetings' : 'classes'} by hand. Review the dates before saving.</p>
      <div className="row-actions"><Link className="button" to="/calendar/my-schedule">Back to My Schedule</Link></div>
      {scheduleLoadError && <p className="error" role="alert">Couldn’t load your classes or calendar. {scheduleLoadError.message}</p>}
      {report && (
        <div className="notice" role="status" data-testid="schedule-saved">
          <p>{report} Your meetings are now in the Study Forge Calendar.</p>
          <div className="session-actions">
            {college && <Link className="button primary" to={`/calendar/my-schedule?day=${savedWeek}`}>See My Schedule</Link>}
            <button className="button" onClick={() => navigate('/calendar?view=plan')}>See Plan Calendar</button>
          </div>
          {calendarExport.length > 0 && <>
            <div className="session-actions">
              <button type="button" className="button" aria-expanded={showCalendarExport}
                aria-controls="schedule-calendar-destinations" onClick={() => {
                  setShowCalendarExport(!showCalendarExport);
                  setCalendarDestination(null);
                }}>Sync to another calendar</button>
            </div>
            <section id="schedule-calendar-destinations" aria-label="Choose a calendar" hidden={!showCalendarExport}>
              {showCalendarExport && <>
                <h2>Choose a calendar</h2>
                <p className="muted">Add these meetings to Google Calendar after you confirm. This does not sync later edits automatically.</p>
                <div className="session-actions">
                  {allowsAccounts(school.level) && <button type="button" className={calendarDestination === 'google' ? 'button primary' : 'button'} aria-pressed={calendarDestination === 'google'}
                    onClick={() => setCalendarDestination('google')}>Google Calendar</button>}
                  <button type="button" className={calendarDestination === 'file' ? 'button primary' : 'button'} aria-pressed={calendarDestination === 'file'}
                    onClick={() => setCalendarDestination('file')}>Download instead (.ics)</button>
                </div>
                {calendarDestination === 'google' && <GoogleScheduleExport classes={calendarExport} />}
                {calendarDestination === 'file' && <>
                  <p>Download the calendar file, then import it into your calendar app and choose where to put the meetings. You can also import it into Google Calendar on a computer if your school blocks the connection.</p>
                  <div className="session-actions">
                    <button type="button" className="button" onClick={() => downloadScheduleCalendar(calendarExport)}>Download calendar file (.ics)</button>
                  </div>
                </>}
              </>}
            </section>
          </>}
        </div>
      )}
      <div
        className="schedule-picture"
        data-testid="schedule-picture"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          const file = event.dataTransfer.files[0];
          if (file?.type.startsWith('image/')) void readPicture(file);
          else if (file) void readDocument(file);
        }}
      >
        <div>
          <h2>Use a picture or file</h2>
          <p className="muted">On your phone, choose a screenshot or photo from Photos. You can also choose a text-based PDF, Word document, spreadsheet, or text file. A list of meetings usually reads better than a weekly grid. Files are read on your device.</p>
        </div>
        <input
          ref={fileInput}
          className="sr-only"
          type="file"
          accept="image/*"
          aria-label="Choose a picture of your schedule"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void readPicture(file);
          }}
        />
        <input
          ref={documentInput}
          className="sr-only"
          type="file"
          accept={TEXT_IMPORT_ACCEPT}
          aria-label="Choose a schedule file"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void readDocument(file);
          }}
        />
        <div className="session-actions">
          <button className="button primary" onClick={() => fileInput.current?.click()} disabled={reading !== null || readingDocument || saving}>Choose a picture</button>
          <button className="button" onClick={() => documentInput.current?.click()} disabled={reading !== null || readingDocument || saving}>Choose a file</button>
        </div>
      </div>
      {reading !== null && (
        <div className="backup-progress" role="status" data-testid="schedule-reading">
          <p>Reading your picture{reading > 0 ? `, ${reading}%` : '. The first time can take a minute'}.</p>
          <div className="meter"><span style={{ width: `${reading}%` }} /></div>
        </div>
      )}
      {pictureProblem && <p className="error" role="alert" data-testid="schedule-picture-problem">{pictureProblem}{previousReviewHint}</p>}
      {readingDocument && <p role="status">Reading your schedule file…</p>}
      {documentProblem && <p className="error" role="alert">{documentProblem}{previousReviewHint}</p>}
      <label className="schedule-paste">Or paste your schedule as text
        <textarea
          value={text}
          disabled={reading !== null || readingDocument || saving}
          onChange={(event) => setText(event.target.value)}
          rows={8}
          placeholder={example}
        />
      </label>
      <div className="session-actions">
        <button className="button primary" onClick={() => {
          setDocumentName(''); setPicture(''); setExtractedText(''); readIt(text);
        }} disabled={!text.trim() || reading !== null || readingDocument || saving}>Read my schedule</button>
        <button className="button" disabled={reading !== null || readingDocument || saving} onClick={addManualRow}>Add a class by hand</button>
      </div>
      {(read || rows.length > 0 || periodReview) && <section className="dash-card schedule-import-review" aria-labelledby="schedule-review-heading" data-testid="schedule-import-review">
        <h2 id="schedule-review-heading" tabIndex={-1} ref={reviewHeading}>Review your schedule</h2>
        <p>Is this your schedule? Check the class names, dates, times, and rooms below. Edit anything that’s off before saving. Nothing is added until you confirm.</p>
        {documentName && <p className="muted">Source: {documentName}</p>}
        {picture && <details className="schedule-preview">
          <summary>See the original picture</summary>
          <img src={picture} alt="The schedule you added" />
        </details>}
        {extractedText && <details className="link-adder">
          <summary>See or correct the extracted text</summary>
          <label>Extracted text from your file<textarea rows={6} value={extractedText} onChange={event => setExtractedText(event.target.value)} /></label>
          <button type="button" className="button" onClick={() => readIt(extractedText)} disabled={!extractedText.trim() || saving || reading !== null || readingDocument}>Update review from text</button>
        </details>}
      {read && rows.length === 0 && !periodReview && courseDrafts.length === 0 && <p className="notice" data-testid="schedule-none">No classes were found. Try a list with a day or date, start time, and class name. If a picture is hard to read, crop it to the schedule, paste the text, or add classes by hand.</p>}
      {periodReview && <SchoolPeriodImportReview key={periodReview.key} input={periodReview.rows} rotation={school.rotation} initialBounds={periodReview.bounds} />}
      {courseDrafts.length > 0 && <section className="dash-card" aria-label="Courses without meeting times">
        <h2>Found courses without meeting details</h2>
        <p>Study Forge found these course titles but couldn’t pair them with meeting days and times. Nothing here has been saved to a calendar. Add the details below, or try the source’s schedule list view if you have it.</p>
        <ul className="plain-list">
          {courseDrafts.map((draft, index) => <li key={draft.title + ':' + draft.section}>
            <p><strong>{draft.title}</strong>{draft.section ? ` · Section ${draft.section}` : ''}</p>
            <button type="button" className="button" disabled={saving || reading !== null || readingDocument}
              aria-label={`Add meeting details for ${draft.title}${draft.section ? ` section ${draft.section}` : ''}`}
              data-testid={`schedule-course-draft-${index}`}
              onClick={() => addDraftMeeting(draft)}>Add meeting details</button>
          </li>)}
        </ul>
      </section>}
      {unread.length > 0 && (
        <div className="notice" data-testid="schedule-unread">
          <p>Study Forge couldn’t match these lines to a meeting. Check the days and times below, and add any missing meetings by hand.</p>
          <ul>{unread.map((line, index) => <li key={index}>{line}</li>)}</ul>
        </div>
      )}
      {rows.length > 0 && (
        <section aria-label="Check your classes" data-testid="schedule-rows">
          <h2>{rows.every((row) => row.manual) && school.level === 'elementary' ? 'Build the school day' : 'Check your classes'}</h2>
          {college && <div className="form-row schedule-semester">
            <label>Which semester are these courses for?
              <select value={semesterChoice} onChange={event => changeSemester(event.target.value)} disabled={saving}>
                <option value="">Choose a semester</option>
                {semesterOptions.map(name => <option key={name} value={'term:' + name}>{name}</option>)}
                <option value="new">Add another semester</option>
                <option value="none">No semester (optional)</option>
              </select>
            </label>
            {semesterChoice === 'new' && <label>Semester name<input maxLength={80} value={semesterName} placeholder="Spring 2027"
              onChange={event => changeSemester('new', event.target.value)} disabled={saving} /></label>}
            {suggestedSemester && <p className="muted small">Printed on your schedule: <strong>{suggestedSemester}</strong>. Check or change the semester before saving.</p>}
            <p className="muted small">Course folders are grouped by semester. The semester name never fills in meeting dates.</p>
          </div>}
          {rows.some((row) => row.manual) && <p className="muted small">{college ? 'Add one row for each meeting pattern. For example, if a lab and lecture meet at different times, enter them separately.' : 'Add a separate row when a class or subject meets at a different time.'}{younger ? ' You can leave both times blank for an untimed class.' : ''}</p>}
          {rows.some(row => row.agendaDate) && <p className="muted">Only the dates listed are added. Leave a room or end time blank if it wasn’t shown. Keep “To be announced” when the schedule says the room is pending.</p>}
          {rows.some(row => row.agendaDate && !row.agendaDate.year && row.dateOverride === undefined) && <label className="agenda-year">Schedule year
            <input type="text" inputMode="numeric" maxLength={4} value={agendaYear} placeholder="YYYY" onChange={event => setAgendaYear(event.target.value)} />
          </label>}
          {usesRange && <><p className="muted small">Enter the actual dates for the {college ? 'semester or session' : 'term or school year'}. These only apply to classes without their own dates.</p><div className="form-row schedule-dates">
            <label>First day of classes<input type="date" value={first} onChange={(event) => setFirst(event.target.value)} /></label>
            <label>Last day of classes<input type="date" value={last} onChange={(event) => setLast(event.target.value)} /></label>
          </div></>}
          {(usesCycle || usesSchoolDays) && <RotationSetup rotation={rotation} usesCycle={usesCycle} onChange={setCustomRotation} />}
          {rows.map((row, index) => (
            <fieldset className="schedule-row" key={row.key} data-testid="schedule-row">
              <legend>Class {index + 1}{row.section ? ` · Section ${row.section}` : ''}</legend>
              <label>{row.manual ? manualName : 'Name'}<input value={row.title} placeholder={row.manual ? manualExample : undefined} onChange={(event) => change(row.key, { title: event.target.value })} /></label>
              {row.manual && younger && <button className="text-button" type="button" onClick={() => {
                setCustomRotation({ ...rotation, weekdays: SCHOOL_WEEK });
                change(row.key, { manual: { ...row.manual!, pattern: 'school-days' } });
              }}>Select Monday through Friday</button>}
              {row.agendaDate ? <div className="form-row">
                <label>Meeting date
                  <input type="date" value={confirmedDate(row).date ?? ''} onChange={event => change(row.key, { dateOverride: event.target.value })} />
                </label>
                {confirmedDate(row).problem && <p className="muted small">{confirmedDate(row).problem}</p>}
              </div> : row.manual ? <ClassMeetingPattern id={row.key} index={index + 1} value={{ ...row.manual, days: row.days }} rotation={rotation} offerRotation={!college || Boolean(school.rotation)} onChange={({ days, ...manual }) => change(row.key, {
                days: days ?? row.days, manual: { ...row.manual!, ...manual },
              })} /> : <WeekdayChoices name={`Days for class ${index + 1}`} values={row.days} onChange={(days) => change(row.key, { days })} />}
              {!row.agendaDate && row.manual?.pattern !== 'dates' && (row.bounds ? <div className="form-row">
                <label>Class first date<input type="date" value={row.bounds.first} onChange={event => change(row.key, { bounds: { ...row.bounds!, first: event.target.value } })} /></label>
                <label>Class last date<input type="date" value={row.bounds.last} onChange={event => change(row.key, { bounds: { ...row.bounds!, last: event.target.value } })} /></label>
                <button type="button" className="button" onClick={() => change(row.key, { bounds: undefined })}>Use shared dates</button>
              </div> : <button type="button" className="button" onClick={() => change(row.key, { bounds: { first, last } })}>Set different dates for this class</button>)}
              {previews[index].dates.length > 0 && <details className="link-adder">
                <summary>Preview {previews[index].dates.length} {previews[index].dates.length === 1 ? 'meeting' : 'meetings'}</summary>
                <ul>{previews[index].dates.map((date) => <li key={date}>{date}</li>)}</ul>
              </details>}
              <div className="form-row">
                <label>Starts<input type="time" value={row.startTime} onChange={(event) => change(row.key, { startTime: event.target.value })} /></label>
                <label>{row.agendaDate ? 'Ends (optional)' : 'Ends'}<input type="time" value={row.endTime} onChange={(event) => change(row.key, { endTime: event.target.value })} /></label>
                <label>{row.agendaDate ? 'Room or location (optional)' : row.manual ? manualPlace : 'Place'}<input value={row.location} onChange={(event) => change(row.key, { location: event.target.value })} /></label>
                <label>{words.Course}
                  <select value={courseForRow(row)} onChange={(event) => change(row.key, { course: event.target.value })}>
                    <option value="">{row.manual ? `Schedule only (no ${words.course})` : `No ${words.course}`}</option>
                    {row.manual && <option value={NEW_COURSE}>Create a new {words.course}</option>}
                    {!row.manual && row.code && (college ? courseForRow(row) === NEW_COURSE : !matchCourse(row.code, courses ?? [])) && <option value={NEW_COURSE}>Add new {words.course}: {row.code}</option>}
                    {!row.manual && college && !row.code && <option value={NEW_COURSE}>Create a new {words.course}</option>}
                    {courseOptions.map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
                  </select>
                </label>
              </div>
              <label>Online meeting link (optional)
                <input type="url" value={row.meetingUrl ?? ''} onChange={event => change(row.key, { meetingUrl: event.target.value })} placeholder="https://…" />
              </label>
              {!row.meetingUrl && courses?.some(course => course.id === row.course && course.defaultMeetingUrl) &&
                <p className="muted small">This meeting will use the course’s saved online link.</p>}
              <button className="text-button danger-text" onClick={() => setRows((current) => current.filter((entry) => entry.key !== row.key))}>Remove this class</button>
            </fieldset>
          ))}
          {problems.length > 0 && (
            <div className="error-box" role="alert" data-testid="schedule-problems">
              <strong>This isn't saved yet.</strong>
              <ul>{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>
            </div>
          )}
          <div className="session-actions">
            {rows.some((row) => row.manual) && <button className="button" type="button" onClick={addManualRow} disabled={saving || reading !== null || readingDocument}>{school.level === 'elementary' ? 'Add another subject block' : 'Add another class block'}</button>}
            {rows.some(row => row.agendaDate) && <p className="muted small">Saving adds these meetings to your Study Forge Calendar. It won’t change Google Calendar.</p>}
            <button className="button primary" onClick={() => { void save(); }} disabled={!data || saving || reading !== null || readingDocument}>Save {rows.length} {rows.length === 1 ? 'class' : 'classes'}</button>
          </div>
        </section>
      )}
      </section>}
    </div>
  );
}
