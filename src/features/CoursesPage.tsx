import { Fragment, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { archiveSemesterCourses } from '../data/terms';
import { NewCourseForm } from '../components/NewCourseForm';
import { MyTemplates } from '../components/CourseTemplates';
import { Shelf } from '../components/Shelf';
import { ALL_YEAR, groupCourses } from '../data/courseRules';
import { showsTemplates, useSchool, useSchoolWords } from '../data/schoolLevel';
import { listCourses, listMaterials, reorderCourse, setCourseStatus } from '../data/store';
import { useLive } from '../data/useLive';
import { ClassroomOffer } from '../components/ClassroomOffer';
import { useWalkthrough } from './walkthrough/Walkthrough';
import './CoursesPage.css';

export function CoursesPage() {
  const school = useSchool();
  const { activeStep } = useWalkthrough();
  const [addOpen, setAddOpen] = useState(false);
  const [reviewArchive, setReviewArchive] = useState<{ name: string; courses: { id: string; name: string }[] }>();
  const [archiving, setArchiving] = useState(false);
  const [archiveNotice, setArchiveNotice] = useState('');
  const [archiveError, setArchiveError] = useState('');
  const addButton = useRef<HTMLButtonElement>(null);
  const addSection = useRef<HTMLElement>(null);
  const focusForm = () => {
    addSection.current?.focus({ preventScroll: true });
    addSection.current?.scrollIntoView({ block: 'start' });
  };
  useLayoutEffect(() => { if (addOpen) focusForm(); }, [addOpen]);
  const words = useSchoolWords();
  const { data, error } = useLive(async () => {
    const [courses, archived, materials] = await Promise.all([listCourses(), listCourses('archived'), listMaterials()]);
    return { courses, archived, materials };
  });

  const groups = data ? groupCourses(data.courses) : [];
  // What a group of classes is called: the term's own name, the all-year group, or no term at all.
  const groupName = (term: string) =>
    (term === ALL_YEAR ? `All year` : term || `No ${words.term}`);
  // A student who never sets a term shouldn't see a heading for one.
  const showTerms = groups.length > 1 || Boolean(groups[0]?.term);
  const hasCourses = groups.length > 0;
  const archivedGroups = school.level === 'college' ? groupCourses(data?.archived ?? [])
    : [{ term: '', courses: data?.archived ?? [] }];
  const showAdd = !!data && (addOpen || activeStep === 'courses');
  const addCourse = (
    <section key="add-course-form" id="add-course" ref={addSection} hidden={!showAdd} tabIndex={-1} className="add-course-section" aria-label={`New ${words.course} details`} data-tour="add-course">
      <NewCourseForm />
      {addOpen && activeStep !== 'courses' && <div className="session-actions">
        <button className="button quiet" type="button" onClick={() => {
          setAddOpen(false);
          addButton.current?.focus();
        }}>Close form</button>
      </div>}
    </section>
  );
  const courseCards = (
    <Fragment key="course-cards">
      {groups.map((group) => (
        <section key={group.term || 'no-term'} className="course-group" aria-label={group.term === ALL_YEAR ? `${words.Courses} that run all year` : group.term || `${words.Courses} with no ${words.term}`}>
          {(showTerms || group.term === ALL_YEAR) && <h2>{groupName(group.term)}</h2>}
          <Shelf courses={group.courses} materials={data?.materials ?? []} onReorder={reorderCourse} />
          {/* Archiving a whole term is an end-of-term job, so it sits quietly under the courses. */}
          {school.level === 'college' && group.term && group.term !== ALL_YEAR && <div className="session-actions">
            <button type="button" className="text-button" disabled={archiving} onClick={() => {
              setArchiveError(''); setArchiveNotice('');
              setReviewArchive({ name: group.term, courses: group.courses });
            }}>Archive {group.term}</button>
          </div>}
        </section>
      ))}

      {groups.some((group) => group.courses.length > 1) && (
        <p className="muted small course-order-hint">Drag a card by its handle to reorder within its group. Tap the handle for move options.</p>
      )}
    </Fragment>
  );
  // Move the same keyed form when the first course saves; unmounting it would interrupt
  // applying a template and prevent its own callback from opening the new course.
  const sections = hasCourses ? [courseCards, addCourse] : [addCourse, courseCards];
  return (
    <div className="page courses-page">
      <header className="workspace-page-head">
        <div>
          <span className="workspace-eyebrow">Plan</span>
          <h1>{words.Courses}</h1>
          <p className="muted">Open a {words.course} to find its assignments, schedule, and materials.</p>
        </div>
        {data && <button type="button" className="button primary" ref={addButton} aria-controls="add-course" aria-expanded={showAdd} onClick={() => {
          if (addOpen) focusForm();
          else setAddOpen(true);
        }}>Add a {words.course}</button>}
      </header>
      {error && <p className="error" role="alert">Your {words.courses} couldn't be loaded. {error.message}</p>}
      {data && !hasCourses && !showAdd && <p className="muted course-order-hint" data-testid="no-courses">No {words.courses} yet.</p>}
      {archiveNotice && <p className="notice" role="status">{archiveNotice}</p>}
      {archiveError && <p className="error" role="alert">{archiveError}</p>}
      {sections}
      {reviewArchive && <ConfirmDialog title={`Archive ${reviewArchive.name}?`} confirmLabel="Archive semester"
        onCancel={() => setReviewArchive(undefined)}
        onConfirm={() => {
          const target = reviewArchive;
          setReviewArchive(undefined); setArchiving(true);
          void archiveSemesterCourses(target.name, target.courses.map(course => course.id)).then(count => {
            setArchiveNotice(`Archived ${count} ${count === 1 ? 'course' : 'courses'} from ${target.name}. Nothing was deleted.`);
          }).catch((failure: Error) => setArchiveError(`That semester wasn’t archived. ${failure.message}`))
            .finally(() => setArchiving(false));
        }}>
        <p>These courses will move to Archived courses. Their files, notes, assignments, and calendar events stay as they are.</p>
        <ul>{reviewArchive.courses.map(course => <li key={course.id}>{course.name}</li>)}</ul>
      </ConfirmDialog>}
      <ClassroomOffer />

      {showsTemplates(school.level) && <MyTemplates />}

      {data && data.archived.length > 0 && (
        <section aria-labelledby="archived-courses" data-testid="archived-courses">
          <h2 id="archived-courses">Archived {words.courses}</h2>
          <p className="muted">Finished {words.courses}, kept whole. Their files, notes and results are still here and still searchable.</p>
          {archivedGroups.map(group => <div key={group.term || 'no-term'}>
            {school.level === 'college' && group.term && <h3>{groupName(group.term)}</h3>}
            <ul className="plain-list">
              {group.courses.map(course => (
                <li key={course.id}>
                  <Link to={`/courses/${course.id}`}>{course.name}</Link>
                  {school.level !== 'college' && course.term && <span className="muted"> {course.term}</span>}
                  <button className="text-button" onClick={() => void setCourseStatus(course.id, 'active')} aria-label={`Put ${course.name} back in use`}>Put back in use</button>
                </li>
              ))}
            </ul>
          </div>)}
        </section>
      )}
    </div>
  );
}
