import { useId, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { createCourse } from '../data/store';
import { applyTemplate } from '../data/courseTemplates';
import type { CourseTemplate } from '../data/courseTemplateRules';
import { TemplatePicker } from './CourseTemplates';
import { useStillHere } from './useStillHere';
import { showsTemplates, STARTER_CLASSES, suggestTermName, useSchool, useSchoolWords } from '../data/schoolLevel';

export function NewCourseForm() {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [term, setTerm] = useState('');
  const [error, setError] = useState('');
  const [picked, setPicked] = useState<{ id: string; template: CourseTemplate | null }>({ id: '', template: null });
  const [allYear, setAllYear] = useState(false);
  const school = useSchool();
  const words = useSchoolWords();
  const suggestions = useId();
  const nameLabel = school.level === 'elementary' ? 'Subject' : `${words.Course} name`;
  const nameExample = { elementary: 'Reading', middle: 'Life Science', high: 'Algebra I', college: 'Financial Accounting' }[school.level];
  const showCode = school.level === 'college' || school.level === 'high';
  const showTerm = school.level === 'middle' || school.level === 'high';
  const yearIsSplit = showTerm && school.termKind !== 'year';
  const navigate = useNavigate();
  const stillHere = useStillHere();
  return (
    <form
      className="inline-form"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!name.trim()) return setError(`Enter a ${nameLabel.toLowerCase()}.`);
        try {
          const course = await createCourse(name, showCode ? code : '', showTerm && !(yearIsSplit && allYear) ? term : '', { allYear: yearIsSplit && allYear });
          if (showsTemplates(school.level) && picked.template) await applyTemplate(course.id, picked.template);
          if (stillHere.current) navigate(`/courses/${course.id}`);
        } catch (failure) {
          setError(`The ${words.course} wasn't saved. ${(failure as Error).message}`);
        }
      }}
    >
      <label>{nameLabel}<input value={name} onChange={(event) => setName(event.target.value)} placeholder={nameExample} list={school.level === 'college' ? undefined : suggestions} /></label>
      {school.level !== 'college' && <datalist id={suggestions}>{STARTER_CLASSES[school.level].map((example) => <option key={example} value={example} />)}</datalist>}
      {showCode && <label>{words.Course} code (optional)<input value={code} onChange={(event) => setCode(event.target.value)} placeholder={school.level === 'college' ? 'ACC 211' : 'ALG 1'} /></label>}
      {showTerm && !(yearIsSplit && allYear) && (
        <label>{words.Term} (optional)<input value={term} onChange={(event) => setTerm(event.target.value)} placeholder={suggestTermName(school.termKind)} /></label>
      )}
      {yearIsSplit && (
        <label className="check-line">
          <input type="checkbox" checked={allYear} data-testid="all-year" onChange={(event) => setAllYear(event.target.checked)} />
          <span>This {words.course} runs all year, not just one {words.term}</span>
        </label>
      )}
      {showsTemplates(school.level) && (school.level === 'college'
        ? <TemplatePicker value={picked.id} onChange={(id, template) => setPicked({ id, template })} />
        : <details><summary>Use a template (optional)</summary><TemplatePicker value={picked.id} onChange={(id, template) => setPicked({ id, template })} /></details>)}
      <button className="button primary" type="submit">Create {words.course}</button>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}
