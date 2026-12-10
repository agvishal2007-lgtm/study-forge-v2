import { Link } from 'react-router-dom';
import { listCalendarEvents } from '../data/calendar';
import { classClosures, describeTime } from '../data/calendarRules';
import { formatClockTime, formatDay } from '../data/dateFormat';
import { kindOf } from '../data/format';
import { isDone, localNow } from '../data/plannerRules';
import { listSpecialDays, specialOn } from '../data/specialDays';
import type { CalendarEvent, Material, Note, PlannerItem } from '../data/types';
import { useLive } from '../data/useLive';
import './CourseOverview.css';

const date = (value: string) => formatDay(value, { weekday: 'short', month: 'short', day: 'numeric' });

export function courseOverviewRecords(courseId: string, events: readonly CalendarEvent[], planner: readonly PlannerItem[],
  notes: readonly Note[], materials: readonly Material[], closed: Set<string>, now = localNow()) {
  const meeting = events.filter(item => item.courseId === courseId && item.kind === 'Class' && !item.hidden && !item.completed && !closed.has(item.date) &&
    (item.date > now.date || (item.date === now.date && (!item.startTime || item.startTime >= now.time))))
    .sort((a,b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime))[0];
  const pending = planner.filter(item => item.courseId === courseId && !item.hiddenFromList && !isDone(item) && item.dueDate)
    .sort((a,b) => a.dueDate.localeCompare(b.dueDate) || (a.dueTime || '23:59').localeCompare(b.dueTime || '23:59'));
  const isOverdue = (item: PlannerItem) => item.dueDate < now.date || (item.dueDate === now.date && !!item.dueTime && item.dueTime < now.time);
  const overdue = pending.filter(isOverdue);
  const next = pending.find(item => !isOverdue(item));
  const latestNote = notes.filter(note => note.courseId === courseId && !note.lectureMark && !note.lectureSlide && !!(note.title.trim() || note.body.trim()))
    .sort((a,b) => b.updatedAt - a.updatedAt)[0];
  const media = materials.filter(item => item.courseId === courseId && item.status === 'active' && item.kind === 'upload' &&
    ['audio','video'].includes(kindOf(item))).sort((a,b) => b.createdAt - a.createdAt)[0];
  return { meeting, next, overdue, latestNote, media };
}

export function CourseOverview({ courseId, planner, notes, materials }: {
  courseId: string; planner: PlannerItem[]; notes: Note[]; materials: Material[];
}) {
  const { data } = useLive(async () => {
    const [events, days] = await Promise.all([listCalendarEvents(), listSpecialDays()]);
    return { events, closed: new Set([
      ...classClosures(events), ...days.filter(day => specialOn(days,day.date)?.id === day.id && day.effect === 'no-classes').map(day => day.date),
    ]) };
  }, [courseId]);
  const { meeting, next, overdue, latestNote, media } = courseOverviewRecords(courseId, data?.events ?? [], planner, notes, materials, data?.closed ?? new Set());
  if (!meeting && !next && !overdue.length && !latestNote && !media) return null;
  return <section className="dash-card course-overview" aria-labelledby="course-overview-heading">
    <h2 id="course-overview-heading">Up next in this course</h2>
    <ul className="course-overview-items">
      {meeting && <li><span className="muted small">Next scheduled meeting</span>
        <Link aria-label={`Open next meeting: ${meeting.title}`} to={`/calendar/event/${encodeURIComponent(meeting.id)}`}>{meeting.title}</Link>
        <span className="muted small">{date(meeting.date)} · {meeting.startTime ? describeTime(meeting) : 'Time not set'}{meeting.location ? ' · ' + meeting.location : ''}</span>
      </li>}
      {next && <li><span className="muted small">Next deadline</span>
        <Link aria-label={`Open next deadline: ${next.title}`} to={`/planner/${encodeURIComponent(next.id)}`}>{next.title}</Link>
        <span className="muted small">{date(next.dueDate)}{next.dueTime ? ' · ' + formatClockTime(next.dueTime) : ''}</span>
      </li>}
      {overdue.length > 0 && <li><span className="muted small">Overdue</span>
        <Link to={`/planner?course=${encodeURIComponent(courseId)}`} aria-label="Review overdue work for this course">{overdue.length} overdue {overdue.length === 1 ? 'item' : 'items'} in Planner</Link>
      </li>}
      {latestNote && <li><span className="muted small">Latest note</span>
        <Link aria-label={`Open latest note: ${latestNote.title || 'Untitled note'}`} to={`/notes/${encodeURIComponent(latestNote.id)}`}>{latestNote.title || 'Untitled note'}</Link>
      </li>}
      {media && <li><span className="muted small">Latest audio or video</span>
        <Link aria-label={`Open latest audio or video: ${media.name}`} to={`/files/${encodeURIComponent(media.id)}`}>{media.name}</Link>
      </li>}
    </ul>
  </section>;
}
