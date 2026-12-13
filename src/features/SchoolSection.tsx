import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CourseSetup } from '../components/CourseSetup';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { getActiveAccount } from '../data/account';
import {
  LEVEL_GRADES, LEVEL_LABEL, SCHOOL_LEVELS, SCHOOL_WEEK, TERM_KINDS, TERM_KIND_LABEL,
  allowsAccounts, schoolLevelLabel, setSchool, useSchool, useSchoolWords, type CollegeLabel, type CourseLabel, type SchoolLevel,
} from '../data/schoolLevel';
import { localNow } from '../data/plannerRules';
import './SchoolSection.css';

/**
 * Changing school level later. It only changes wording, suggestions and which tools show — never a
 * class, a mark or a deadline. Moving to a level that works on this device only is confirmed first
 * when the student is signed in, because their device stops syncing until they move back.
 */
export function SchoolSection() {
  const school = useSchool();
  const words = useSchoolWords();
  const college = schoolLevelLabel('college', school.collegeLabel);
  const [adding, setAdding] = useState(false);
  const [pending, setPending] = useState<SchoolLevel | null>(null);
  const signedIn = Boolean(getActiveAccount());

  const choose = (next: SchoolLevel) => {
    if (next === school.level) return;
    if (signedIn && !allowsAccounts(next)) { setPending(next); return; }
    setAdding(false);
    setSchool({ level: next });
  };

  return (
    <section id="school" aria-labelledby="school-heading" data-testid="school-section" tabIndex={-1}>
      <h2 id="school-heading">School</h2>
      <label>Which school are you in?
        <select value={school.level} onChange={(event) => choose(event.target.value as SchoolLevel)} data-testid="school-level">
          {SCHOOL_LEVELS.map((one) => <option key={one} value={one}>{schoolLevelLabel(one, school.collegeLabel)}{one !== 'college' ? ` · ${LEVEL_GRADES[one]}` : ''}</option>)}
        </select>
      </label>
      <label>How does your school split the year?
        <select value={school.termKind} onChange={(event) => setSchool({ termKind: event.target.value as typeof school.termKind })} data-testid="term-kind">
          {TERM_KINDS.map((kind) => <option key={kind} value={kind}>{TERM_KIND_LABEL[kind]}</option>)}
        </select>
      </label>
      <label>Do you call them courses or classes?
        <select value={school.courseLabel} onChange={(event) => setSchool({ courseLabel: event.target.value as CourseLabel })} data-testid="course-label">
          <option value="default">Use my school’s default</option>
          <option value="courses">Courses</option>
          <option value="classes">Classes</option>
        </select>
      </label>
      <label>Do you say college or university?
        <select value={school.collegeLabel} onChange={(event) => setSchool({ collegeLabel: event.target.value as CollegeLabel })} data-testid="college-label">
          <option value="college">College</option>
          <option value="university">University</option>
        </select>
      </label>
      {!allowsAccounts(school.level) && (
        <p className="notice" role="note" data-testid="settings-device-only">
          {LEVEL_LABEL[school.level]} keeps everything on this device. There's no account, no syncing, and Google and Dropbox stay switched off, because each of those signs in with an outside account. Study Forge never asks your age. Make a <Link to="/settings/account?go=backup">backup</Link> to keep a copy of your work.
        </p>
      )}

      <div className="pref-row">
        <h3>School years and {words.courses}</h3>
        <div className="session-actions">
          <Link className="button" to="/courses/years" data-testid="school-years">School years</Link>
          {school.level !== 'elementary' && <Link className="button" to="/courses/new-semester" data-testid="new-semester">Start a new {words.term}</Link>}
          <button className="button" type="button" aria-expanded={adding} onClick={() => setAdding(!adding)} data-testid="reopen-setup">Add several {words.courses}</button>
        </div>
        {adding && <CourseSetup key={school.level} onClose={() => setAdding(false)} />}
      </div>

      <div className="pref-row">
        <h3 id="block-heading">Does your schedule change from day to day?</h3>
        <p className="muted small">
          If your schedule is the same every day, leave this off. Turn it on for a schedule that
          follows a cycle like A/B or Day 1/Day 2. Set up the cycle in Calendar → My Schedule.
        </p>
        <label className="rotation-choice">
          <span data-testid="block-label">My schedule rotates through more than one kind of day</span>
          <span className="rotation-switch">
            <input
              type="checkbox"
              checked={Boolean(school.rotation)}
              data-testid="block-on"
              onChange={(event) => setSchool({ rotation: event.target.checked ? school.pausedRotation ?? { length: 2, anchor: localNow().date, weekdays: SCHOOL_WEEK } : null })}
            />
            <span className="rotation-switch-track" aria-hidden="true" />
            <span className="rotation-switch-state" aria-hidden="true">{school.rotation ? 'On' : 'Off'}</span>
          </span>
        </label>
      </div>

      {pending && (
        <ConfirmDialog
          title={`Switch to ${LEVEL_LABEL[pending]}?`}
          confirmLabel="Switch and stop syncing"
          onCancel={() => setPending(null)}
          onConfirm={() => { setSchool({ level: pending }); setPending(null); }}
        >
          <p>{LEVEL_LABEL[pending]} works on this device only, so this device stops syncing to your account while that level is set. Nothing is deleted: your account and everything already in it stay exactly as they are, and switching back to {college} or High school starts syncing again.</p>
        </ConfirmDialog>
      )}
    </section>
  );
}
