import { GradeCalculator } from './GradeCalculator';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { addGradeCategory, deleteGradeCategory, listGradeCategories, updateGradeCategory } from '../data/grades';
import { courseGrade, projectGrade, round1, simpleGrade } from '../data/gradeRules';
import { listPlannerItems } from '../data/planner';
import { useLive } from '../data/useLive';
import { LEVEL_GRADE_HELP, gradeWords, showsGpa, useSchool, useSchoolWords } from '../data/schoolLevel';

/**
 * Where a course stands, worked out only from the student's own syllabus weights and the marks they
 * were given. Ungraded work is never counted as a zero, and a projection is always labelled as one.
 */
export function GradesSection({ courseId, canUploadSyllabus }: { courseId: string; canUploadSyllabus: boolean }) {
  const school = useSchool();
  const words = useSchoolWords();
  const [name, setName] = useState('');
  const [weight, setWeight] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string; weight: string } | null>(null);
  const [assumed, setAssumed] = useState('85');
  const [failure, setFailure] = useState('');
  const { data, error } = useLive(async () => {
    const [categories, planner] = await Promise.all([listGradeCategories(courseId), listPlannerItems()]);
    return { categories, items: planner.filter((item) => item.courseId === courseId) };
  }, [courseId]);

  if (error) return <p className="error" role="alert">Grades couldn't be loaded. {error.message}</p>;
  if (!data) return null;
  const grade = courseGrade(data.categories, data.items);
  // Before any weights are set up, the marks alone still say something.
  const simple = grade.weightTotal === 0 ? simpleGrade(data.items) : null;
  const inWords = (percent: number) => showsGpa(school.level) || school.level === 'elementary' ? gradeWords(school.level, percent) : `${percent}%`;
  const guess = Number(assumed);
  const projected = Number.isFinite(guess) && guess >= 0 && guess <= 100
    ? projectGrade(data.categories, data.items, guess)
    : null;

  const attempt = async (action: () => Promise<void>) => {
    setFailure('');
    try {
      await action();
    } catch (problem) {
      setFailure(`That didn't work. ${(problem as Error).message}`);
    }
  };

  return (
    <section aria-labelledby="grades-heading" data-testid="grades">
      <h2 id="grades-heading">{school.level === 'elementary' ? 'How this class is going' : 'Grades'}</h2>
      <p className="muted small" data-testid="grade-setup-help">{canUploadSyllabus
        ? <><Link to={`/planner?course=${encodeURIComponent(courseId)}&syllabus=1`}>Upload your syllabus</Link> and Study Forge automatically fills in the grading categories and weights it can read. Review them before saving, or add them by hand below. It never guesses weights.</>
        : LEVEL_GRADE_HELP[school.level]}</p>
      {failure && <p className="error" role="alert">{failure}</p>}

      {simple && (
        <p className="grade-now" data-testid="grade-simple">
          So far: <b>{inWords(simple.percent)}</b> <span className="muted">from {simple.count} graded {simple.count === 1 ? 'item' : 'items'}, counted by points. Add your categories and weights below for the real grade.</span>
        </p>
      )}
      {data.categories.length > 0 && (
          <>
            <p className="grade-now" data-testid="grade-now">
              {grade.percent === null
                ? 'Nothing is graded yet, so there is no grade to show.'
                : <>So far: <b>{inWords(grade.percent)}</b> <span className="muted">based on the {grade.weightCounted}% of the {words.course} that has been graded</span></>}
            </p>
            {grade.weightTotal === 0 && (
              <p className="muted small" data-testid="weights-missing">
                No weights yet. Add how much each category counts from {school.level === 'college' ? 'your syllabus' : `what your ${words.teacher} gave you`} to see a grade.
              </p>
            )}
            {grade.weightTotal !== 100 && grade.weightTotal !== 0 && (
              <p className="notice" data-testid="weights-warning">
                Your categories add up to {grade.weightTotal}%, not 100%. Study Forge still works out a grade from the
                part that has been graded, but check the weights against {school.level === 'college' ? 'your syllabus' : `what your ${words.teacher} gave you`}.
              </p>
            )}
            {grade.unsorted > 0 && (
              <p className="muted small">{grade.unsorted} graded {grade.unsorted === 1 ? 'item is' : 'items are'} not in a category, so {grade.unsorted === 1 ? 'it counts' : 'they count'} towards nothing. Set a category on {grade.unsorted === 1 ? 'it' : 'them'} in the <Link to="/planner">Planner</Link>.</p>
            )}
            <table className="plan-table">
              <thead><tr><th scope="col">Category</th><th scope="col">Weight</th><th scope="col">Your marks</th><th scope="col">Score</th><th scope="col">Waiting</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {grade.categories.map((result) => editing?.id === result.category.id ? (
                  <tr key={result.category.id} className="grade-edit-row">
                    <td colSpan={6}>
                      <form className="inline-form" data-testid="edit-category" onSubmit={(event) => {
                        event.preventDefault();
                        const share = Number(editing.weight);
                        if (!editing.name.trim() || !editing.weight.trim() || !Number.isFinite(share) || share < 0) {
                          setFailure('Give the category a name and a weight of 0 or more.');
                          return;
                        }
                        void attempt(async () => {
                          await updateGradeCategory(editing.id, { name: editing.name, weight: share });
                          setEditing(null);
                        });
                      }}>
                        <label>Category name<input autoFocus value={editing.name} onChange={(event) => setEditing({ ...editing, name: event.target.value })} /></label>
                        <label>New weight %<input inputMode="decimal" value={editing.weight} onChange={(event) => setEditing({ ...editing, weight: event.target.value })} /></label>
                        <button className="button primary" type="submit">Save</button>
                        <button className="button" type="button" onClick={() => setEditing(null)}>Cancel</button>
                      </form>
                    </td>
                  </tr>
                ) : (
                  <tr key={result.category.id}>
                    <th scope="row">{result.category.name}</th>
                    <td>{result.category.weight}%</td>
                    <td>{result.gradedCount === 0 ? '—' : `${round1(result.earned)} of ${round1(result.possible)}`}</td>
                    <td>{result.percent === null ? 'Not graded yet' : `${result.percent}%`}</td>
                    <td>{result.ungradedCount === 0 ? '—' : `${result.ungradedCount} to come`}</td>
                    <td className="row-actions">
                      <button className="text-button" aria-label={`Edit the ${result.category.name} category`}
                        onClick={() => setEditing({ id: result.category.id, name: result.category.name, weight: String(result.category.weight) })}>Edit</button>
                      <button
                        className="text-button danger-text"
                        onClick={() => void attempt(() => deleteGradeCategory(result.category.id))}
                        aria-label={`Remove the ${result.category.name} category`}
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="what-if" data-testid="what-if">
              <label>
                If everything left scores
                <input
                  inputMode="decimal"
                  value={assumed}
                  onChange={(event) => setAssumed(event.target.value)}
                  aria-label="If everything left scores this percentage"
                />
                %
              </label>
              <p className="muted" data-testid="projection">
                {projected === null
                  ? (guess >= 0 && guess <= 100 && assumed.trim() ? 'Add weights above to see where that would leave you.' : 'Enter a number between 0 and 100 to see where that would leave you.')
                  : <>you would finish around <b>{projected}%</b>. <span className="muted">A projection, not a grade you have.</span></>}
              </p>
            </div>
          </>
        )}

      <form
        className="inline-form"
        onSubmit={(event) => {
          event.preventDefault();
          const share = Number(weight);
          if (!name.trim() || !Number.isFinite(share) || share < 0) {
            setFailure('Give the category a name and a weight of 0 or more.');
            return;
          }
          void attempt(async () => {
            await addGradeCategory(courseId, name, share);
            setName('');
            setWeight('');
          });
        }}
      >
        <label>Category<input value={name} onChange={(event) => setName(event.target.value)} placeholder="Exams" /></label>
        <label>Weight %<input inputMode="decimal" value={weight} onChange={(event) => setWeight(event.target.value)} placeholder="40" /></label>
        <button className="button" type="submit">Add category</button>
      </form>
      {data.categories.length > 0 && (
        <p className="muted small">
          Removing a category never deletes the work in it. That work just stops counting towards a category.
        </p>
      )}
      <GradeCalculator key={courseId} categories={data.categories} items={data.items} />
    </section>
  );
}
