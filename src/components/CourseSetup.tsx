import { useState } from 'react';
import { createCourse, listAllCourses } from '../data/store';
import { asOneUndo } from '../data/undo';
import { STARTER_CLASSES, suggestTermName, useSchool, useSchoolWords } from '../data/schoolLevel';

/** Optional batch entry from School settings, using the current school and term preferences. */
export function CourseSetup({ onClose }: { onClose: () => void }) {
  const school = useSchool();
  const words = useSchoolWords();
  const [term, setTerm] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const finish = async () => {
    setBusy(true);
    setProblem('');
    try {
      const names = [...picked, ...typed.split(/[\n,]/).map((name) => name.trim()).filter(Boolean)];
      const termName = term.trim();
      const courses = await listAllCourses();
      const seen = new Set(courses.filter((course) => course.term === termName && !course.allYear).map((course) => course.name.toLowerCase()));
      const wanted = names.filter((name) => {
        const key = name.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      if (!wanted.length) {
        setProblem(`Those ${words.courses} already exist for the selected ${words.term} or without a ${words.term}.`);
        return;
      }
      await asOneUndo(`Added ${wanted.length} ${wanted.length === 1 ? words.course : words.courses}`, async () => {
        for (const name of wanted) await createCourse(name, '', termName, { undoable: true });
      });
      onClose();
    } catch (failure) {
      setProblem(`The ${words.courses} couldn’t all be added. ${(failure as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="panel course-setup" aria-labelledby="course-setup-heading" data-testid="course-setup" onSubmit={(event) => { event.preventDefault(); void finish(); }}>
      <h3 id="course-setup-heading">Add several {words.courses}</h3>
      <label>{words.Term} name (optional)
        <input value={term} onChange={(event) => setTerm(event.target.value)} placeholder={suggestTermName(school.termKind)} data-testid="term-name" />
      </label>
      <fieldset className="choice-pair setup-classes" disabled={busy}>
        <legend>Pick the {words.courses} you want to add</legend>
        {STARTER_CLASSES[school.level].map((name) => (
          <label key={name}>
            <input type="checkbox" checked={picked.includes(name)} onChange={(event) => setPicked((before) => event.target.checked ? [...before, name] : before.filter((one) => one !== name))} />
            <span>{name}</span>
          </label>
        ))}
      </fieldset>
      <label>Any others? One per line
        <textarea value={typed} onChange={(event) => setTyped(event.target.value)} rows={3} data-testid="own-classes" />
      </label>
      {problem && <p className="error" role="alert">{problem}</p>}
      <div className="session-actions">
        <button className="button primary" type="submit" disabled={busy || (!picked.length && !typed.trim())} data-testid="setup-finish">{busy ? 'Adding…' : `Add ${words.courses}`}</button>
        <button className="text-button" type="button" disabled={busy} onClick={onClose} data-testid="setup-skip">Cancel</button>
      </div>
    </form>
  );
}
