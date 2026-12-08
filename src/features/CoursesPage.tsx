import { useState } from 'react';
import { Link } from 'react-router-dom';
import { NewCourseForm } from '../components/NewCourseForm';
import { MyTemplates } from '../components/CourseTemplates';
import { Shelf } from '../components/Shelf';
import { ALL_YEAR, groupCourses } from '../data/courseRules';
import { allowsAccounts, showsTemplates, useSchool, useSchoolWords } from '../data/schoolLevel';
import { listCourses, listMaterials, moveCourse, setCourseStatus } from '../data/store';
import { useLive } from '../data/useLive';
import { ImportReviewNotice } from '../components/ImportReviewNotice';

export function CoursesPage() {
  const [arranging, setArranging] = useState(false);
  const school = useSchool();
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
  return (
    <div className="page">
      <header className="workspace-page-head">
        <div>
          <span className="workspace-eyebrow">Plan</span>
          <h1>{words.Courses}</h1>
          <p className="muted">Open a {words.course} to find its assignments, schedule, and materials.</p>
        </div>
        {data && data.courses.length > 0 && <button type="button" className="button primary" onClick={() => {
          const heading = document.getElementById('add-course');
          heading?.scrollIntoView({ block: 'start' });
          heading?.focus({ preventScroll: true });
        }}>Add a {words.course}</button>}
      </header>
      <ImportReviewNotice />
      <p className="muted small">
        <Link to="/courses/schedule" data-testid="my-schedule">My daily schedule</Link>
        {allowsAccounts(school.level) && <> · <Link to="/classroom" data-testid="classroom-link">Google Classroom</Link></>}
      </p>
      {error && <p className="error" role="alert">Your {words.courses} couldn't be loaded. {error.message}</p>}
      {data && data.courses.length > 1 && (
        <p>
          <button className="text-button" onClick={() => setArranging(!arranging)} data-testid="arrange-toggle">
            {arranging ? 'Done arranging' : `Arrange ${words.courses}`}
          </button>
          {arranging && <span className="muted small"> {words.Courses} move within their own {words.term}.</span>}
        </p>
      )}

      {groups.map((group) => (
        <section key={group.term || 'no-term'} className="course-group" aria-label={group.term === ALL_YEAR ? `${words.Courses} that run all year` : group.term || `${words.Courses} with no ${words.term}`}>
          {(showTerms || group.term === ALL_YEAR) && <h2>{groupName(group.term)}</h2>}
          {arranging
            ? (
              <ol className="arrange-list" data-testid={`arrange-${group.term === ALL_YEAR ? 'all-year' : group.term || 'no-term'}`}>
                {group.courses.map((course, index) => (
                  <li key={course.id}>
                    <span className="arrange-name">{course.name}</span>
                    <span className="head-actions">
                      <button
                        className="text-button"
                        disabled={index === 0}
                        onClick={() => void moveCourse(course.id, 'up')}
                        aria-label={`Move ${course.name} earlier`}
                      >
                        Move earlier
                      </button>
                      <button
                        className="text-button"
                        disabled={index === group.courses.length - 1}
                        onClick={() => void moveCourse(course.id, 'down')}
                        aria-label={`Move ${course.name} later`}
                      >
                        Move later
                      </button>
                    </span>
                  </li>
                ))}
              </ol>
            )
            : <Shelf courses={group.courses} materials={data?.materials ?? []} />}
        </section>
      ))}

      <section aria-labelledby="add-course" data-tour="add-course">
        <h2 id="add-course" tabIndex={-1}>Add a {words.course}</h2>
        <NewCourseForm />
      </section>

      {showsTemplates(school.level) && <MyTemplates />}

      {data && data.archived.length > 0 && (
        <section aria-labelledby="archived-courses" data-testid="archived-courses">
          <h2 id="archived-courses">Archived {words.courses}</h2>
          <p className="muted">Finished {words.courses}, kept whole. Their files, notes and results are still here and still searchable.</p>
          <ul className="plain-list">
            {data.archived.map((course) => (
              <li key={course.id}>
                <Link to={`/courses/${course.id}`}>{course.name}</Link>
                {course.term && <span className="muted"> {course.term}</span>}
                <button className="text-button" onClick={() => void setCourseStatus(course.id, 'active')} aria-label={`Put ${course.name} back in use`}>Put back in use</button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
