import { useState } from 'react';
import { listCalendarEvents } from '../data/calendar';
import { formatTime } from '../data/calendarRules';
import { classesOnDate } from '../data/dayClasses';
import { getLeaveChoice, leaveDone, markLeaveDone } from '../data/leaveReminder';
import { timeToLeave, type Outing } from '../data/leaveRules';
import { localNow } from '../data/plannerRules';
import { getQuietHours, inQuietHours } from '../data/reminders';
import { useSchool } from '../data/schoolLevel';
import { listSpecialDays } from '../data/specialDays';
import { listCourses } from '../data/store';
import { travelMinutes } from '../data/studyPlanRules';
import { getTimetable } from '../data/timetable';
import { useLive } from '../data/useLive';
import { DirectionsLink } from './DirectionsLink';

const minutesWords = (value: number) => `${value} ${value === 1 ? 'minute' : 'minutes'}`;

/** "Biology starts at 2:00 PM… leave by 1:45 PM." Redrawn by its parent's clock. */
export function LeaveReminder() {
  const school = useSchool();
  const [, answered] = useState(0);
  const { data } = useLive(async () => {
    const [events, courses, timetable, specialDays, quiet] = await Promise.all([listCalendarEvents(), listCourses(), getTimetable(), listSpecialDays(), getQuietHours()]);
    return { events: events.filter((event) => !event.hidden), courses, timetable, specialDays, quiet };
  });
  const choice = getLeaveChoice();
  if (!data || !choice.on || inQuietHours(data.quiet, new Date())) return null;
  const now = localNow();
  const done = leaveDone(now.date);
  // In college each class is its own trip. Before that the school bell does this job, so only
  // things somewhere else, such as an appointment, get a reminder.
  const classes: Outing[] = school.level !== 'college' ? [] : classesOnDate(now.date, { ...data, school })
    .map((entry) => ({ ...entry, key: `${entry.key}|${entry.startTime}`, travel: travelMinutes({ ...entry, kind: 'Class' }, 'college') }));
  const others: Outing[] = data.events.filter((event) => event.date === now.date && !event.completed && event.kind !== 'Class' && event.kind !== 'No classes')
    .map((event) => ({ key: `${event.id}|${event.startTime}`, title: event.title, startTime: event.startTime, endTime: event.endTime, location: event.location, online: false, travel: travelMinutes(event, school.level) }))
    .filter((outing) => outing.travel > 0);
  const leave = timeToLeave([...classes, ...others], now.time, choice.pack);
  if (!leave || done.includes(leave.outing.key)) return null;
  const { outing, startsIn, leaveIn, leaveBy } = leave;
  return (
    <div className="site-notice reminder-due" role="status" data-testid="leave-reminder">
      <div className="reminder-due-row">
        <span><b>{outing.title} starts in {minutesWords(startsIn)}</b>, at {formatTime(outing.startTime)}{outing.location && ` in ${outing.location}`}.{' '}
          {outing.travel === 0 ? 'It’s online, so get your things ready.'
            : leaveIn > 0 ? `It takes about ${minutesWords(outing.travel)} to get there. Pack up and leave by ${formatTime(leaveBy)}.`
              : `It takes about ${minutesWords(outing.travel)} to get there, so leave now.`}</span>
        <span className="row-actions">
          <DirectionsLink place={outing.location} title={outing.title} />
          <button className="button" type="button" onClick={() => { markLeaveDone(now.date, outing.key); answered((count) => count + 1); }}>Got it</button>
        </span>
      </div>
    </div>
  );
}
