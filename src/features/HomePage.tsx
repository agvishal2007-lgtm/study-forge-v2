import { Link, useNavigate } from 'react-router-dom';
import { markWelcomeSeen } from '../data/firstVisit';
import { allowsAccounts, LEVEL_GRADES, schoolLevelLabel, SCHOOL_LEVELS, setSchool, useSchool, levelChanges } from '../data/schoolLevel';

const PATHS = [
  { title: 'Plan your week', body: 'Keep classes, assignments, and deadlines together.' },
  { title: 'Capture class material', body: 'Save readings, take notes, or record a lecture when you’re allowed to.' },
  { title: 'Review what you learned', body: 'Make flashcards or practice questions from your own material.' },
];

export function HomePage() {
  const navigate = useNavigate();
  const school = useSchool();
  const deviceOnly = !allowsAccounts(school.level);
  const enter = () => {
    markWelcomeSeen();
    navigate('/');
  };
  return (
    <div className="home">
      <a className="skip" href="#content" onClick={event => { event.preventDefault(); document.getElementById('content')?.focus(); }}>Skip to content</a>
      <header className="home-top">
        <span className="home-brand">
          <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
          Study Forge
        </span>
        {!deviceOnly && <Link className="button quiet" to="/auth">Log In / Sign Up</Link>}
      </header>

      <main id="content" tabIndex={-1}>
        <section className="home-hero home-first-hero">
          <span className="workspace-eyebrow">Your study workspace</span>
          <h1>One place to plan, learn, and review.</h1>
          <p className="home-lead">Make a plan for the week, take notes in class, and turn that material into something you can practice.</p>
          <fieldset className="home-school">
            <legend>Where are you in school?</legend>
            <div className="home-school-choices">{[...SCHOOL_LEVELS].reverse().map((level) => <label key={level} className="home-school-choice">
              <input type="radio" name="home-school" checked={school.level === level} onChange={() => setSchool({ level })} />
              <span><strong>{schoolLevelLabel(level, school.collegeLabel)}</strong>{level !== 'college' && <small>{LEVEL_GRADES[level]}</small>}</span>
            </label>)}</div>
            <ul className="muted small" data-testid="level-changes" aria-label="What this choice changes">{levelChanges(school.level).map(change => <li key={change}>{change}</li>)}</ul>
            <p className="muted small">This sets the words and tools you see. Change it anytime in Settings.</p>
          </fieldset>
          <p className="home-actions"><button className="button primary" onClick={enter}>Start using it</button></p>
          <p className="muted home-note">Free. No account needed.</p>
        </section>

        <section className="home-promises" aria-label="Start with what you need">
          {PATHS.map(path => <article key={path.title}><h2>{path.title}</h2><p>{path.body}</p></article>)}
        </section>

        <details className="home-account home-first-account">
          <summary>What stays on this device?</summary>
          {deviceOnly
            ? <p>Your work is kept in this browser. This school setting does not use an account. Make a backup if you need to keep your work somewhere else.</p>
            : <p>Without an account, your work stays in this browser. If you sign in, written work, including notes and transcripts, can sync across devices. File and recording contents sync separately only if you connect Google Drive and choose file sync.</p>}
          <p>Once Study Forge is ready for offline use, you can open it and use materials already saved on this device without internet. New cloud files and first-time speech downloads still need a connection.</p>
        </details>
      </main>

      <footer className="home-foot">
        <Link to="/privacy">Privacy Policy</Link>
        <Link to="/terms">Terms of Use</Link>
        <Link to="/help">Academy</Link>
      </footer>
    </div>
  );
}
