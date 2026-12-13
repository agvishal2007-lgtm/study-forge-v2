import { useRef, useState } from 'react';
import { CollegeSchedule } from './CollegeSchedule';
import { Link } from 'react-router-dom';
import { CalendarViewLinks } from '../components/WorkspaceViewLinks';
import { ScheduleActions } from '../components/ScheduleActions';
import { ScheduleDateFields } from '../components/ScheduleDateFields';
import { EMPTY_BOUNDS, validScheduleBounds, type ScheduleBounds } from '../data/scheduleBounds';
import { SpecialDays } from '../components/SpecialDays';
import { ScheduleRotation } from './ScheduleRotation';
import { dayLabel, useSchool, useSchoolWords } from '../data/schoolLevel';
import { listCourses } from '../data/store';
import { formatClockTime } from '../data/dateFormat';
import './TimetablePrint.css';
import {
  MAX_PERIODS, addPeriod, blankTimetable, blockLength, blockTime, daysForCourse, getTimetable,
  periodName, removePeriod, renamePeriod, resizeTimetable, roomAt, rotateDay, copyDay, saveTimetable,
  setBlockTime, setRoom, setSlot, type Timetable,
} from '../data/timetable';
import { useLive } from '../data/useLive';

/**
 * The student's own daily schedule, as an empty grid they fill in.
 *
 * Nothing here is a template. Schools arrange a day in ways no preset would survive — six blocks
 * with lunch in the middle, four then two, a class that moves one block along each day and drops
 * on the day it rotates off, an advisory nobody else has. So this asks only two things: what the
 * blocks of your day are called, and what is in each one on each day of your cycle.
 */
export function TimetablePage({ legacy = false }: { legacy?: boolean }) {
  const { level } = useSchool();
  return level === 'college' && !legacy ? <CollegeSchedule /> : <SchoolTimetable legacy={legacy} />;
}

function SchoolTimetable({ legacy }: { legacy: boolean }) {
  const { level, rotation } = useSchool();
  const elementary = level === 'elementary';
  const slot = elementary ? 'entry' : level === 'middle' || !rotation ? 'period' : 'block';
  const slotTitle = slot[0].toUpperCase() + slot.slice(1);
  const words = useSchoolWords();
  const cycle = rotation?.length ?? 1;
  const [saving, setSaving] = useState('');
  const [notice, setNotice] = useState('');
  const [saveState, setSaveState] = useState<'idle' | 'pending' | 'saved' | 'failed'>('idle');
  const latestSave = useRef(0);
  /*
   * What is on screen leads and the save follows. Every field here is driven by stored data, and
   * stored data arrives a moment after the write — so without this, a name being typed or a time
   * being set springs back mid-keystroke and the edit looks lost. The same rule the Planner's tick
   * follows.
   */
  const [local, setLocal] = useState<Timetable | null>(null);
  const [dateDraft, setDateDraft] = useState<ScheduleBounds | null>(null);
  // Saving fires the app's change signal, so this reloads itself; there is no manual refresh.
  const { data, error } = useLive(async () => {
    // Nothing is assumed about the shape of a day, so there is no starter grid: until the student
    // says how many blocks their day has, there is nothing to show them.
    const [courses, saved] = await Promise.all([listCourses(), getTimetable()]);
    return { courses, table: saved };
  });

  if (error) return <div className="page"><h1>My Schedule</h1><p className="error" role="alert">This couldn't be loaded. {error.message}</p></div>;
  if (!data) return <p className="page muted">Loading…</p>;
  const { courses, table: stored } = data;
  // A cycle that changed while this page was open reshapes what is on screen too, rather than
  // leaving a grid with the wrong number of columns.
  const working = local ?? stored;
  // Keep days that are masked when a rotation is shortened or turned off.
  const table = working && working.days.length < cycle ? resizeTimetable(working, working.periodNames.length, cycle) : working;

  const keep = (next: Timetable, message = '') => {
    setNotice(message);
    setLocal(next);
    setSaving('');
    const request = ++latestSave.current;
    setSaveState('pending');
    void saveTimetable(next).then(() => {
      if (request === latestSave.current) setSaveState('saved');
    }).catch((failure: Error) => {
      if (request !== latestSave.current) return;
      setSaveState('failed');
      // The screen keeps what was typed and says plainly that it isn't stored, rather than
      // throwing the edit away or pretending it saved.
      setSaving(`That wasn't saved, so it is only on this screen. ${failure.message}`);
    });
  };

  const dayName = (day: number) => (rotation ? `${dayLabel(rotation, day)} day` : 'School day');

  // Until the student says how long their day is, there is no grid: a starter grid would be a guess
  // about their school, and the whole point of this screen is that nothing is guessed.
  if (legacy && !table) return <div className="page">
    <h1>Saved timetable</h1>
    <div className="page-empty">
      <p className="muted">There isn’t a previously saved timetable on this device.</p>
      <Link className="button" to="/calendar/my-schedule">Back to My Schedule</Link>
    </div>
  </div>;

  if (!table) {
    return (
      <div className="page">
        <h1>My Schedule</h1>
        <CalendarViewLinks active="schedule" />
        <ScheduleActions />
        <p className="muted">{elementary ? "Build a daily routine with subjects, specials, and breaks." : "Use this timetable for the order of classes in your school day."}</p>
        {rotation ? <ScheduleRotation rotation={rotation} /> : <p className="muted small">If your school uses rotating days, turn on the switch in <Link to="/settings/school?go=school">Settings → School</Link>, then return here to set up the cycle.</p>}
        <form
          className="stack-form"
          data-testid="timetable-setup"
          onSubmit={(event) => {
            event.preventDefault();
            const count = elementary ? 1 : Number(new FormData(event.currentTarget).get('blocks'));
            if (!Number.isInteger(count) || count < 1 || count > MAX_PERIODS) {
              setSaving(`Choose how many ${slot}s your day has, from 1 to ${MAX_PERIODS}.`);
              return;
            }
            keep(blankTimetable(Array.from({ length: count }, () => ''), cycle));
          }}
        >
          {!elementary && <><label>
            How many {slot}s are in your day?
            <input name="blocks" type="number" min={1} max={MAX_PERIODS} data-testid="setup-blocks" required />
          </label>
          <p className="muted small">
            Count every slot you want to see, including lunch or an advisory if you want them on the
            list. You can add or remove {slot}s afterwards.
          </p></>}
          {saving && <p className="error" role="alert">{saving}</p>}
          <button className="button primary" type="submit">Start my schedule</button>
        </form>
      </div>
    );
  }

  const visibleTable = table.days.length > cycle
    ? { ...table, days: table.days.slice(0, cycle), times: table.times?.slice(0, cycle) }
    : table;

  return (
    <>
    <div className="page timetable-screen">
      <h1>{legacy ? "Saved timetable" : "My Schedule"}</h1>
      {legacy ? <Link className="button" to="/calendar/my-schedule">Back to My Schedule</Link> : <CalendarViewLinks active="schedule" />}
      {legacy ? <div className="row-actions">
        <button className="button" type="button" onClick={() => window.print()}>Print schedule</button>
      </div> : <ScheduleActions canPrint />}
      <p className="muted">{elementary ? "Build a daily routine with subjects, specials, and breaks." : "Use this timetable for the order of classes in your school day."}</p>
      {!elementary && <p className="muted small" data-testid="timetable-help">
        An empty slot is a real answer: a free period, lunch, or the day a class rotates off. If your
        classes move one block along each day, fill in the first day and then use <b>shifted one
        block</b> on the next — it is offered, never applied for you.
      </p>}
      {!legacy && <details className="link-adder">
        <summary>Set timetable dates</summary>
        {table.referenceOnly && !table.bounds && <p className="notice">Set the dates before this imported timetable appears on Today.</p>}
        <p>Use the actual dates of this term or school year. Outside those dates, the timetable stays available here but doesn’t show classes on Today.</p>
        <form onSubmit={event => {
          event.preventDefault();
          const dates = dateDraft ?? table.bounds ?? EMPTY_BOUNDS;
          if (!validScheduleBounds(dates)) {
            setSaving('Choose valid timetable dates in order.');
            return;
          }
          keep({ ...table, bounds: dates }, 'Timetable dates updated.');
          setDateDraft(null);
        }}>
          <ScheduleDateFields value={dateDraft ?? table.bounds ?? EMPTY_BOUNDS} onChange={setDateDraft} />
          <button type="submit" className="button">Save timetable dates</button>
        </form>
        {table.bounds && <p className="muted small">Active {table.bounds.first} through {table.bounds.last}.</p>}
      </details>}
      {rotation && <ScheduleRotation rotation={rotation} />}
      {!rotation && (
        <p className="muted small">
          The grid has one column. If your school uses rotating days, turn on the switch in <Link to="/settings/school?go=school">Settings → School</Link>, then return here to set up the cycle.
        </p>
      )}
      {saving && <p className="error" role="alert">{saving}</p>}
      {notice && <p className="muted small" role="status" data-testid="timetable-notice">{notice}</p>}
      <p className="muted small" role="status" data-testid="timetable-save-state">
        {saveState === 'pending' ? 'Saving schedule…' : saveState === 'saved' ? 'Schedule saved.' : ''}
      </p>

      <label className="check-line">
        <input
          type="checkbox"
          checked={table.sameTimes !== false}
          data-testid="same-times"
          onChange={(event) => keep({ ...table, sameTimes: event.target.checked })}
        />
        Every day runs at the same times
      </label>
      <p className="muted small">
        Times are optional and any length — thirty minutes, an hour, two hours. Leave them blank and
        the schedule still works. Untick the box above if one of your days runs on different times,
        which is what a late start or an assembly schedule does.
      </p>

      <div className="field-row">
        {!elementary && !legacy && <label>
          How many {slot}s are in your day?
          <input
            type="number"
            min={1}
            max={MAX_PERIODS}
            value={table.periodNames.length}
            data-testid="period-count"
            onChange={(event) => {
              const count = Number(event.target.value);
              if (!Number.isInteger(count) || count < 1 || count > MAX_PERIODS) return;
              keep(resizeTimetable(table, count, table.days.length));
            }}
          />
        </label>}
        <button className="button" type="button" data-testid="add-period" onClick={() => keep(addPeriod(table))}>
          {elementary ? 'Add another entry' : `Add a ${slot}`}
        </button>
      </div>

      {courses.length === 0 && !elementary ? (
        <p className="muted">Add a {words.course} first and it will be here to choose. <Link to="/courses">Go to {words.Courses}</Link></p>
      ) : (
        <div className="table-scroll">
          <table className="timetable" data-testid="timetable">
            <thead>
              <tr>
                <th scope="col">{slotTitle}</th>
                {Array.from({ length: cycle }, (_, day) => (
                  <th scope="col" key={day}>
                    {dayName(day)}
                    {day > 0 && (
                      <span className="day-tools">
                        <button
                          className="text-button"
                          type="button"
                          data-testid={`same-as-${day}`}
                          onClick={() => keep(copyDay(table, day - 1, day), `${dayName(day)} now matches ${dayName(day - 1)}.`)}
                        >
                          Same as {dayName(day - 1)}
                        </button>
                        <button
                          className="text-button"
                          type="button"
                          data-testid={`shift-${day}`}
                          onClick={() => keep(rotateDay(table, day - 1, day, 1), `${dayName(day)} is ${dayName(day - 1)} shifted one block along.`)}
                        >
                          Shifted one block
                        </button>
                      </span>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.periodNames.map((_, period) => (
                <tr key={period}>
                  <th scope="row">
                    <input
                      value={table.periodNames[period]}
                      placeholder={elementary ? (period === 0 ? 'e.g., Homeroom' : 'e.g., Reading or recess') : `${slotTitle} ${period + 1}`}
                      aria-label={`Name of ${slot} ${period + 1}`}
                      data-testid={`period-name-${period}`}
                      onChange={(event) => keep(renamePeriod(table, period, event.target.value))}
                    />
                    {table.sameTimes !== false && (
                      <span className="block-times">
                        <input
                          type="time"
                          value={blockTime(table, 0, period)?.start ?? ''}
                          aria-label={`${periodName(table, period)} starts at`}
                          data-testid={`start-${period}`}
                          onChange={(event) => keep(setBlockTime(table, 0, period, { start: event.target.value, end: blockTime(table, 0, period)?.end ?? '' }))}
                        />
                        <input
                          type="time"
                          value={blockTime(table, 0, period)?.end ?? ''}
                          aria-label={`${periodName(table, period)} ends at`}
                          data-testid={`end-${period}`}
                          onChange={(event) => keep(setBlockTime(table, 0, period, { start: blockTime(table, 0, period)?.start ?? '', end: event.target.value }))}
                        />
                        {blockLength(blockTime(table, 0, period)) && (
                          <span className="muted small" data-testid={`length-${period}`}>{blockLength(blockTime(table, 0, period))}</span>
                        )}
                      </span>
                    )}
                    {table.periodNames.length > 1 && (
                      <button
                        className="text-button danger-text"
                        type="button"
                        aria-label={`Remove ${periodName(table, period)}`}
                        onClick={() => keep(removePeriod(table, period))}
                      >
                        Remove
                      </button>
                    )}
                  </th>
                  {Array.from({ length: cycle }, (_, day) => (
                    <td key={day}>
                      <select
                        value={table.days[day]?.[period] ?? ''}
                        aria-label={`${periodName(table, period)} on ${dayName(day)}`}
                        onChange={(event) => {
                          const result = setSlot(table, day, period, event.target.value);
                          keep(
                            result.table,
                            result.repeated ? 'That class is now in two blocks on the same day. That is allowed — a lab or a double — but check it is what you meant.' : '',
                          );
                        }}
                      >
                        <option value="">— nothing —</option>
                        {courses.map((course) => (
                          <option key={course.id} value={course.id}>{course.name}</option>
                        ))}
                      </select>
                      {table.rooms && table.days[day]?.[period] && <label className="muted small">Room
                        <input aria-label={`Room for ${periodName(table, period)} on ${dayName(day)}`}
                          value={roomAt(table,day,period)} maxLength={120}
                          onChange={event => keep(setRoom(table,day,period,event.target.value))} />
                      </label>}
                      {table.sameTimes === false && (
                        <span className="block-times">
                          <input
                            type="time"
                            value={blockTime(table, day, period)?.start ?? ''}
                            aria-label={`${periodName(table, period)} on ${dayName(day)} starts at`}
                            onChange={(event) => keep(setBlockTime(table, day, period, { start: event.target.value, end: blockTime(table, day, period)?.end ?? '' }))}
                          />
                          <input
                            type="time"
                            value={blockTime(table, day, period)?.end ?? ''}
                            aria-label={`${periodName(table, period)} on ${dayName(day)} ends at`}
                            onChange={(event) => keep(setBlockTime(table, day, period, { start: blockTime(table, day, period)?.start ?? '', end: event.target.value }))}
                          />
                          {blockLength(blockTime(table, day, period)) && (
                            <span className="muted small">{blockLength(blockTime(table, day, period))}</span>
                          )}
                        </span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <SpecialDays blockNames={table.periodNames} rotating={Boolean(rotation)} />

      {courses.length > 0 && (
        <section aria-labelledby="which-days">
          <h2 id="which-days">Which days each class meets</h2>
          <p className="muted small">Worked out from the grid above, so there is nothing to keep in step by hand.</p>
          <ul className="plain-list" data-testid="course-days">
            {courses.map((course) => {
              const days = daysForCourse(visibleTable, course.id);
              return (
                <li key={course.id}>
                  <b>{course.name}</b>{' — '}
                  {days.length === 0
                    ? 'not in your schedule yet'
                    : rotation
                      ? days.map((day) => dayLabel(rotation, day)).join(', ')
                      : 'every day'}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
    <SchedulePrint table={visibleTable} dayName={dayName} slotTitle={slotTitle} courseNames={new Map(courses.map(({ id, name }) => [id, name]))} />
    </>
  );
}

/** The print view is the current grid, without any editor controls or unrelated calendar events. */
function SchedulePrint({ table, dayName, courseNames, slotTitle }: {
  slotTitle: string; table: Timetable; dayName: (day: number) => string; courseNames: ReadonlyMap<string, string>;
}) {
  const displayTime = (time = '') => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) ? formatClockTime(time) : time.trim();
  return <article className="timetable-print" data-testid="schedule-print">
    <h1>My Schedule</h1>
    {table.days.map((slots, day) => (
      <section key={day}>
        <table>
          <caption>{dayName(day)}</caption>
          <thead><tr><th scope="col">{slotTitle}</th><th scope="col">Time</th><th scope="col">Class</th></tr></thead>
          <tbody>{table.periodNames.map((_, block) => {
            const time = blockTime(table, day, block);
            const start = displayTime(time?.start);
            const end = displayTime(time?.end);
            const hours = start && end ? `${start} – ${end}` : start ? `From ${start}` : end ? `Until ${end}` : '—';
            const course = slots[block];
            return <tr key={block}>
              <th scope="row">{periodName(table, block)}</th><td>{hours}</td>
              <td>{course ? courseNames.get(course) ?? 'Class no longer available' : '—'}{roomAt(table,day,block) && <small> ({roomAt(table,day,block)})</small>}</td>
            </tr>;
          })}</tbody>
        </table>
      </section>
    ))}
  </article>;
}
