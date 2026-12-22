import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { addDays } from '../data/calendarRules';
import { formatDay } from '../data/dateFormat';
import { listOf } from '../data/format';
import { isDone } from '../data/plannerRules';
import { awayNow, finishAway } from '../data/awayRules';
import type { Course, PlannerItem } from '../data/types';
import type { WeekLook, WorkloadDay } from '../data/workloadRules';

/* Small cards that are on Today only when they're true. Each says one thing and has one way on. */

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** The plan for an exam one day away, or today, without having to find it inside Exam Hall. */
export function ExamSoon({ items, today, courses }: { items: PlannerItem[]; today: string; courses: Course[] }) {
  const exams = items.filter((item) => item.type === 'Exam' && !isDone(item) && (item.dueDate === today || item.dueDate === addDays(today, 1)));
  if (exams.length === 0) return null;
  return (
    <section className="dash-card today-moment" aria-label="Exam coming up" data-testid="exam-soon">
      {exams.slice(0, 2).map((exam) => {
        const course = courses.find((entry) => entry.id === exam.courseId);
        const isToday = exam.dueDate === today;
        return (
          <div key={exam.id} className="today-moment-row">
            <div>
              <h2>{isToday ? 'Exam today' : 'Exam tomorrow'}</h2>
              <p className="muted"><Link to={`/planner/${encodeURIComponent(exam.id)}`}>{exam.title}</Link>{course && course.name !== exam.title ? ` · ${course.name}` : ''}</p>
            </div>
            <Link className="button primary" aria-label={`Open the exam plan for ${exam.title}`}
              to={`/exams/cram?mode=${isToday ? 'quick' : 'tomorrow'}${course ? `&course=${encodeURIComponent(course.id)}` : ''}`}>{isToday ? 'Quick review' : 'Open exam plan'}</Link>
          </div>
        );
      })}
    </section>
  );
}

/** After a few days away: one short summary of what came due, until it's put away. */
export function WhileAway({ today, items, cardsDue, missed }: { today: string; items: PlannerItem[]; cardsDue: number; missed: number }) {
  const [away, setAway] = useState<{ from: string; days: number } | null>(null);
  useEffect(() => { setAway(awayNow(today)); }, [today]);
  if (!away) return null;
  const due = items.filter((item) => item.dueDate && item.dueDate >= away.from && item.dueDate < today && !isDone(item) && !item.hiddenFromList);
  if (due.length === 0 && cardsDue === 0 && missed === 0) return null;
  const names = due.slice(0, 3).map((item) => item.title);
  return (
    <section className="dash-card today-moment" aria-label="While you were away" data-testid="while-away">
      <div className="today-moment-row">
        <div>
          <h2>Welcome back</h2>
          <p className="muted">In the {plural(away.days, 'day')} you were away: {listOf([
            due.length > 0 && `${plural(due.length, 'thing')} came due (${names.join(', ')}${due.length > 3 ? `, and ${due.length - 3} more` : ''})`,
            missed > 0 && `${plural(missed, 'study block')} went by`,
            cardsDue > 0 && `${plural(cardsDue, 'flashcard')} ${cardsDue === 1 ? 'is' : 'are'} ready to review`,
          ])}.</p>
        </div>
        <button className="button" type="button" onClick={() => { finishAway(); setAway(null); }}>Got it</button>
      </div>
    </section>
  );
}

const CHECKED_IN = 'study-forge-weekly-check-in';

/** On Sundays: how last week went, what's coming, and one button to plan it. */
export function WeeklyCheckIn({ today, look, days }: { today: string; look: WeekLook; days: WorkloadDay[] }) {
  const [done, setDone] = useState(() => { try { return localStorage.getItem(CHECKED_IN) === today; } catch { return false; } });
  const deadlines = days.flatMap((day) => day.deadlines.map((item) => ({ item, date: day.date })));
  const first = deadlines[0];
  if (done || (look.daysStudied === 0 && look.dueTotal === 0 && deadlines.length === 0)) return null;
  return (
    <section className="dash-card today-moment" aria-label="Weekly check-in" data-testid="weekly-check-in">
      <div className="today-moment-row">
        <div>
          <h2>Your week</h2>
          <p className="muted">Last week you studied on {plural(look.daysStudied, 'day')}{look.dueTotal > 0 ? ` and finished ${look.dueDone} of ${plural(look.dueTotal, 'deadline')}` : ''}.{' '}
            {look.cardsReviewed > 0 ? `You reviewed cards ${look.cardsReviewed === 1 ? 'once' : `${look.cardsReviewed} times`}. ` : ''}
            {look.practiceAnswers > 0 ? `You got ${look.practiceCorrect} of ${plural(look.practiceAnswers, 'practice answer')} right. ` : ''}
            {first ? <>This week has {plural(deadlines.length, 'deadline')}. First is {first.item.title}, {first.date === today ? 'today' : formatDay(first.date, { weekday: 'long' })}.</> : 'Nothing is due this week yet.'}</p>
        </div>
        <div className="row-actions">
          <Link className="button primary" to="/calendar/study-plan">See my study plan</Link>
          {look.practiceAnswers > look.practiceCorrect && <Link className="button" to="/practice">Go back over misses</Link>}
          <button className="button" type="button" aria-label="Put away the weekly check-in" onClick={() => { try { localStorage.setItem(CHECKED_IN, today); } catch { /* Only this visit. */ } setDone(true); }}>Not now</button>
        </div>
      </div>
    </section>
  );
}
