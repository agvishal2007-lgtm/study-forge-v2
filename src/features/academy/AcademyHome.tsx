import { useState } from 'react';
import { Link } from 'react-router-dom';
import { NAV_ICONS } from '../../components/NavIcons';
import { getAcademyProgress } from '../../data/academyProgress';
import { useLive } from '../../data/useLive';
import { useWalkthrough } from '../walkthrough/Walkthrough';
import { useSchool } from '../../data/schoolLevel';
import { academyModulesFor } from './levelLessons';

/** Study Forge Academy: short hands-on lessons, grouped into modules, with progress. */
export function AcademyHome() {
  const { start, startFull } = useWalkthrough();
  const { data: progress } = useLive(getAcademyProgress);
  const modules = academyModulesFor(useSchool().level);
  const [query, setQuery] = useState('');
  const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const all = modules.flatMap((module) => module.lessons);
  const finished = all.filter((lesson) => progress?.[lesson.id]?.done).length;
  // A title match comes first; a match inside the lesson still counts.
  const found = modules.flatMap((module) => module.lessons.map((lesson) => ({ id: lesson.id, title: lesson.title, module: module.title,
    text: `${lesson.title} ${module.title} ${lesson.intro} ${lesson.tip ?? ''}`.toLocaleLowerCase() })))
    .filter(({ text }) => words.every((word) => text.includes(word)))
    .sort((a, b) => Number(words.every((word) => b.title.toLocaleLowerCase().includes(word))) - Number(words.every((word) => a.title.toLocaleLowerCase().includes(word))));
  return (
    <div className="page academy-home" data-testid="academy">
      <h1>Study Forge Academy</h1>
      <p className="muted">Learn Study Forge by doing it: short lessons where you try each feature on a practice copy. Nothing you do here changes your real work.</p>
      <div className="academy-overall">
        <p data-testid="academy-overall"><b>{finished} of {all.length}</b> lessons finished</p>
        <div className="meter" aria-hidden="true"><span style={{ width: `${(finished / all.length) * 100}%` }} /></div>
      </div>
      <label className="search academy-search">Find a lesson
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Grades, backups, recording…" />
      </label>
      {words.length > 0 && <section aria-labelledby="academy-found" data-testid="academy-found">
        <h2 id="academy-found" className="small muted" role="status">{found.length === 0 ? 'No lessons match. Try one simpler word.' : `${found.length} ${found.length === 1 ? 'lesson' : 'lessons'} found`}</h2>
        <ul className="academy-lesson-list">
          {found.map((lesson) => <li key={lesson.id}>
            <Link to={`/help/lessons/${lesson.id}`}>{lesson.title}</Link> <span className="muted small">{lesson.module}</span>
          </li>)}
        </ul>
      </section>}
      {words.length === 0 && <div className="academy-modules">
        {modules.map((module) => {
          const done = module.lessons.filter((lesson) => progress?.[lesson.id]?.done).length;
          // Resume an unfinished lesson the student opened out of order before suggesting a new one.
          const next = module.lessons.find(({ id }) => progress?.[id] && !progress[id].done)
            ?? module.lessons.find(({ id }) => !progress?.[id]?.done)
            ?? module.lessons[0];
          const started = module.lessons.some((lesson) => progress?.[lesson.id]);
          return (
            <section key={module.id} className="academy-module" aria-labelledby={`module-${module.id}`} data-testid="academy-module">
              <div className="academy-module-head">
                <span className="academy-icon" aria-hidden="true">{NAV_ICONS[module.icon]}</span>
                <div>
                  <h2 id={`module-${module.id}`}>{module.title}</h2>
                  <p className="muted small">{module.level} · {module.lessons.length} {module.lessons.length === 1 ? 'lesson' : 'lessons'}</p>
                </div>
              </div>
              <p>{module.description}</p>
              <p className="small" data-testid="module-progress">{done === module.lessons.length ? '✓ All done' : `${done} of ${module.lessons.length} done`}</p>
              <div className="meter" aria-hidden="true"><span style={{ width: `${(done / module.lessons.length) * 100}%` }} /></div>
              <ol className="academy-lesson-list">
                {module.lessons.map((lesson) => (
                  <li key={lesson.id}>
                    <Link to={`/help/lessons/${lesson.id}`}>{lesson.title}</Link>
                    {progress?.[lesson.id]?.done && <span className="academy-tick" aria-label="finished"> ✓</span>}
                  </li>
                ))}
              </ol>
              <Link className="button primary" to={`/help/lessons/${next.id}`}>{done === module.lessons.length ? 'Review' : started ? 'Continue' : 'Start'}</Link>
            </section>
          );
        })}
      </div>}
      <section className="academy-more" aria-labelledby="academy-more">
        <h2 id="academy-more">Want the quick tour instead?</h2>
        <p className="muted">The short tour takes about a minute. The full walkthrough points out every part.</p>
        <div className="session-actions">
          <button type="button" className="button" onClick={start}>Take the short tour</button>
          <button type="button" className="button" onClick={startFull}>Take the full walkthrough</button>
        </div>
      </section>
    </div>
  );
}
