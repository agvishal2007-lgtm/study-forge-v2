import { useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { createCourse, listCourses } from '../data/store';
import { applyTemplate } from '../data/courseTemplates';
import type { CourseTemplate } from '../data/courseTemplateRules';
import { TemplatePicker } from './CourseTemplates';
import { useLive } from '../data/useLive';
import { useStillHere } from './useStillHere';
import { showsTemplates, STARTER_CLASSES, suggestTermName, useSchool, useSchoolWords } from '../data/schoolLevel';

export function NewCourseForm({ simple = false }: { simple?: boolean } = {}) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [term, setTerm] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const inFlight = useRef(false);
  const [picked, setPicked] = useState<{ id: string; template: CourseTemplate | null }>({ id: '', template: null });
  const [allYear, setAllYear] = useState(false);
  const school = useSchool();
  const words = useSchoolWords();
  const suggestions = useId();
  const nameLabel = school.level === 'elementary' ? 'Subject' : `${words.Course} name`;
  const nameExample = { elementary: 'Reading', middle: 'Life Science', high: 'Algebra I', college: 'Intro to Biology' }[school.level];
  const showCode = school.level === 'college' || school.level === 'high';
  const showTerm = school.level === 'middle' || school.level === 'high';
  const yearIsSplit = showTerm && school.termKind !== 'year';
  const navigate = useNavigate();
  const stillHere = useStillHere();
  const { data: saved } = useLive(listCourses);
  const same = createdId || saving ? undefined : saved?.find((course) => course.status !== 'trashed' && course.name.trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase());
  const optional = <>
      {showCode && <label>{words.Course} code (optional)<input value={code} onChange={(event) => setCode(event.target.value)} placeholder={school.level === 'college' ? 'BIO 101' : 'ALG 1'} /></label>}
      {showTerm && !(yearIsSplit && allYear) && (
        <label>{words.Term} (optional)<input value={term} onChange={(event) => setTerm(event.target.value)} placeholder={suggestTermName(school.termKind)} /></label>
      )}
      {yearIsSplit && (
        <label className="check-line">
          <input type="checkbox" checked={allYear} data-testid="all-year" onChange={(event) => setAllYear(event.target.checked)} />
          <span>This {words.course} runs all year, not just one {words.term}</span>
        </label>
      )}
      {showsTemplates(school.level) && (simple || school.level === 'college'
        ? <TemplatePicker value={picked.id} onChange={(id, template) => setPicked({ id, template })} />
        : <details><summary>Use a template (optional)</summary><TemplatePicker value={picked.id} onChange={(id, template) => setPicked({ id, template })} /></details>)}
  </>;
  return (
    <form
      className={simple ? "inline-form new-course-form quick-course-form" : "inline-form new-course-form"}
      onSubmit={async (event) => {
        event.preventDefault();
        if (inFlight.current || createdId) return;
        if (!name.trim()) return setError(`Enter a ${nameLabel.toLowerCase()}.`);
        setError('');
        inFlight.current = true;
        setSaving(true);
        let savedCourseId: string | null = null;
        try {
          const course = await createCourse(name, showCode ? code : '', showTerm && !(yearIsSplit && allYear) ? term : '', { allYear: yearIsSplit && allYear });
          savedCourseId = course.id;
          if (showsTemplates(school.level) && picked.template) await applyTemplate(course.id, picked.template);
          if (stillHere.current) navigate(`/courses/${course.id}`, { state: { justCreated: true } });
        } catch (failure) {
          if (stillHere.current) {
            setCreatedId(savedCourseId);
            setError(savedCourseId
              ? `The ${words.course} was saved, but the template didn't finish. Open the ${words.course} to check what was added.`
              : `The ${words.course} wasn't saved. ${(failure as Error).message}`);
          }
        } finally {
          inFlight.current = false;
          if (stillHere.current) setSaving(false);
        }
      }}
    >
      <label>{nameLabel}<input value={name} onChange={(event) => setName(event.target.value)} placeholder={nameExample} list={school.level === 'college' ? undefined : suggestions} /></label>
      {school.level !== 'college' && <datalist id={suggestions}>{STARTER_CLASSES[school.level].map((example) => <option key={example} value={example} />)}</datalist>}
      {simple ? (showCode || showTerm || showsTemplates(school.level)) && <details className="quick-course-optional">
        <summary>Optional details</summary>
        <div className="inline-form">{optional}</div>
      </details> : optional}
      {same && <p className="notice" role="status" data-testid="same-course-name">You already have a {words.course} called {same.name}. You can still make another, but a different name makes them easier to tell apart.</p>}
      <div className="new-course-actions row-actions">
      {createdId
        ? <button className="button primary" type="button" onClick={() => navigate(`/courses/${createdId}`)}>Open {words.course}</button>
        : <button className="button primary" type="submit" disabled={saving}>{saving ? 'Creating…' : `Create ${words.course}`}</button>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}
