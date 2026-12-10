import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ContactFields } from './CourseContacts';
import { cleanCourseContacts, sameCourseContactEmail, sameCourseContactName, type CourseContactDraft } from '../data/courseContactRules';
import { writeCourseContact } from '../data/courseContacts';
import type { SyllabusContact } from '../data/syllabusContacts';
import type { Course } from '../data/types';

function Suggestion({ course, source, busy }: { course: Course; source: SyllabusContact; busy: boolean }) {
  const [draft, setDraft] = useState<CourseContactDraft>({ role: source.role, name: source.name, email: source.email, officeHours: source.officeHours, location: source.location });
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const known = cleanCourseContacts(course.contacts);
  const duplicate = known.some(item => item.role === draft.role && item.name.toLowerCase() === draft.name.trim().toLowerCase() &&
    item.email.toLowerCase() === draft.email.trim().toLowerCase() && (item.officeHours ?? '') === (draft.officeHours ?? '').trim() &&
    (item.location ?? '') === (draft.location ?? '').trim());
  const related = !duplicate && known.some(item => sameCourseContactName(item, { ...draft, name: draft.name.trim() }) ||
    sameCourseContactEmail(item, { ...draft, email: draft.email.trim() }));

  if (saved || duplicate) return <p role="status">{draft.name || draft.email} is saved in <Link to={`/courses/${encodeURIComponent(course.id)}`}>the course’s Instructor contacts</Link>.</p>;
  return <form className="stack-form" onSubmit={async event => {
    event.preventDefault();
    if (saving || busy || related) return;
    setError(''); setSaving(true);
    try { await writeCourseContact(course.id, draft); setSaved(true); }
    catch (problem) { setError((problem as Error).message); }
    finally { setSaving(false); }
  }}>
    <fieldset className="stack-form" disabled={busy || saving}>
      <legend>{source.role} suggested from the syllabus</legend>
      <ContactFields value={draft} onChange={setDraft} />
      <details>
        <summary>See wording from the syllabus</summary>
        <blockquote style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{source.evidence}</blockquote>
      </details>
      {related && <p>A matching contact is already saved with different details. Review it on <Link to={`/courses/${encodeURIComponent(course.id)}`}>the course page</Link> to make changes.</p>}
      <div className="session-actions"><button className="button primary" type="submit" disabled={related || (!draft.name.trim() && !draft.email.trim())}>Save to course contacts</button></div>
      {error && <p className="error" role="alert">{error}</p>}
    </fieldset>
  </form>;
}

export function SyllabusContactReview({ course, contacts, ambiguous, busy }: {
  course: Course; contacts: SyllabusContact[]; ambiguous: boolean; busy: boolean;
}) {
  return <section className="bulk-preview" aria-labelledby="syllabus-contacts-heading" data-testid="syllabus-contact-review">
    <h3 id="syllabus-contacts-heading">Review instructor contacts</h3>
    <p className="muted small">Check these details against the syllabus. Nothing is added to the course until you save each contact.</p>
    {ambiguous && <p className="notice">Some contact lines had more than one possible address. Check the original before choosing an email.</p>}
    {contacts.map((source, index) => <Suggestion key={index} course={course} source={source} busy={busy} />)}
    {!contacts.length && <p>No contact could be matched confidently. Add one by hand on <Link to={`/courses/${encodeURIComponent(course.id)}`}>the course page</Link>.</p>}
  </section>;
}
