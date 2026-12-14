import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { scopedPath } from '../data/courseScope';
import { showsExamTools, useSchool } from '../data/schoolLevel';
import './WorkspaceViewLinks.css';

type ViewLink = { key: string; label: string; to: string; testId?: string };

export function WorkspaceViewLinks({ label, links, active }: { label: string; links: ViewLink[]; active: string }) {
  const bar = useRef<HTMLElement>(null);
  const count = links.length;
  // On a phone the bar is wider than the screen, so it slides to the tab you're on. Only the bar
  // moves: asking the browser to bring the tab into view could move the page as well.
  useEffect(() => {
    const strip = bar.current;
    const slide = () => {
      const tab = strip?.querySelector<HTMLElement>("[aria-current='page']");
      if (!strip || !tab) return;
      strip.scrollLeft += tab.getBoundingClientRect().left - strip.getBoundingClientRect().left - (strip.clientWidth - tab.clientWidth) / 2;
    };
    slide();
    window.addEventListener('resize', slide);
    return () => window.removeEventListener('resize', slide);
  }, [active, count]);
  return (
    <nav className="workspace-view-links" aria-label={label} ref={bar}>
      {links.map((link) => (
        <Link key={link.key} to={link.to} className="workspace-view-link"
          data-testid={link.testId} aria-current={link.key === active ? 'page' : undefined}>
          {link.label}
        </Link>
      ))}
    </nav>
  );
}

export const CALENDAR_VIEWS = [
  { key: 'today', label: "Today's Plan" },
  { key: 'plan', label: 'Plan Calendar' },
  { key: 'deadlines', label: 'Deadline Calendar' },
] as const;

type CalendarView = typeof CALENDAR_VIEWS[number]['key'];

export function CalendarViewLinks({ active }: { active: CalendarView | 'schedule' | 'study-plan' }) {
  const [params] = useSearchParams();
  const locationFor = (key: CalendarView | 'schedule') => {
    const query = new URLSearchParams();
    for (const name of ['course', 'month', 'day']) {
      const value = params.get(name);
      if (value) query.set(name, value);
    }
    if (key !== 'schedule' && key !== 'today') query.set('view', key);
    const path = key === 'schedule' ? '/calendar/my-schedule' : '/calendar';
    return query.size ? `${path}?${query}` : path;
  };

  return <WorkspaceViewLinks label="Calendar views" active={active} links={[
    ...CALENDAR_VIEWS.map(({ key, label }) => ({ key, label, to: locationFor(key) })),
    { key: 'schedule', label: 'My Schedule', to: locationFor('schedule'), testId: 'calendar-my-schedule' },
    { key: 'study-plan', label: 'Study plan', to: '/calendar/study-plan', testId: 'calendar-study-plan' },
  ]} />;
}

export function ReviewViewLinks({ active, courseId, showCreate = true }: { active: 'home' | 'cards' | 'practice' | 'exams' | 'progress' | 'games'; courseId: string; showCreate?: boolean }) {
  const examAvailable = showsExamTools(useSchool().level);
  return <>
    <WorkspaceViewLinks label="Review tools" active={active} links={[
      { key: 'cards', label: 'Flashcards', to: scopedPath('/cards', courseId) },
      { key: 'practice', label: 'Practice', to: scopedPath('/practice', courseId) },
      ...(examAvailable ? [{ key: 'exams', label: 'Exam Hall', to: scopedPath('/exams', courseId === 'none' ? '' : courseId) }] : []),
      { key: 'games', label: 'Games', to: scopedPath('/review/games', courseId) },
      { key: 'progress', label: 'Progress', to: '/progress' },
    ]} />
    {showCreate && active !== 'progress' && active !== 'home' && active !== 'games' && <ReviewCreateLink active={active} courseId={courseId} />}
  </>;
}

/** "Create from study materials" for a Review page, placed under its title rather than above it. */
export function ReviewCreateLink({ active, courseId, children }: { children?: ReactNode; active: 'cards' | 'practice' | 'exams' | 'home' | 'progress' | 'games'; courseId: string }) {
  const output = active === 'cards' ? 'cards' : active === 'practice' ? 'quiz' : 'exam';
  return <div className="row-actions review-source-actions">
    <Link className="button" to={scopedPath(`/study/create?output=${output}`, courseId === 'none' ? '' : courseId)}>
      Create from study materials
    </Link>
    {children}
  </div>;
}
