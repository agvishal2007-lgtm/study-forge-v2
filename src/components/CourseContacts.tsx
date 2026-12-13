import { useState } from 'react';
import { Link } from 'react-router-dom';
import { COURSE_CONTACT_ROLES, cleanCourseContacts, contactEmailLinks, MAX_CONTACT_DETAIL, MAX_CONTACT_EMAIL, MAX_CONTACT_NAME, type CourseContact, type CourseContactDraft, type CourseContactRole } from '../data/courseContactRules';
import { useSchool } from '../data/schoolLevel';
import { writeCourseContact } from '../data/courseContacts';
import type { Course } from '../data/types';
import { ConfirmDialog } from './ConfirmDialog';

const blank: CourseContactDraft = { role: 'Instructor', name: '', email: '' };

export function ContactFields({ value, onChange }: { value: CourseContactDraft; onChange: (value: CourseContactDraft) => void }) {
  return <>
    <label>Role<select value={value.role} onChange={e => onChange({ ...value, role: e.target.value as CourseContactRole })}>
      {COURSE_CONTACT_ROLES.map(role => <option key={role}>{role}</option>)}
    </select></label>
    <label>Name<input value={value.name} onChange={e => onChange({ ...value, name: e.target.value })} maxLength={MAX_CONTACT_NAME} autoComplete="off" /></label>
    <label>Email address<input type="email" value={value.email} onChange={e => onChange({ ...value, email: e.target.value })}
      maxLength={MAX_CONTACT_EMAIL} autoComplete="off" autoCapitalize="none" spellCheck={false} /></label>
    <label>Office hours (optional)<input value={value.officeHours ?? ''} onChange={e => onChange({ ...value, officeHours: e.target.value })} maxLength={MAX_CONTACT_DETAIL} /></label>
    <label>Office or meeting location (optional)<input value={value.location ?? ''} onChange={e => onChange({ ...value, location: e.target.value })} maxLength={MAX_CONTACT_DETAIL} /></label>
  </>;
}

export function CourseContacts({ course }: { course: Course }) {
  const { level } = useSchool();
  const editable = course.status === 'active';
  const contacts = cleanCourseContacts(course.contacts);
  const [editing, setEditing] = useState<{ draft: CourseContactDraft; original?: CourseContact }>();
  const [removing, setRemoving] = useState<CourseContact>();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const draft = editing?.draft ?? blank;

  async function save() {
    if (busy || !editing) return;
    setBusy(true); setError(''); setStatus('');
    try {
      await writeCourseContact(course.id, editing.draft, editing.original);
      setEditing(undefined);
      setStatus('Contact saved.');
    } catch (problem) {
      setError((problem as Error).message);
    } finally { setBusy(false); }
  }

  async function copy(contact: CourseContact) {
    setStatus(''); setError('');
    try {
      await navigator.clipboard.writeText(contact.email);
      setStatus('Email address copied.');
    } catch {
      setStatus('Couldn’t copy automatically. You can select the email address above to copy it.');
    }
  }

  return <section aria-labelledby="course-contacts" className="dash-card" data-testid="course-contacts">
    <h2 id="course-contacts">{level === 'elementary' || level === 'middle' ? 'Teacher contacts' : 'Instructor contacts'}</h2>
    {contacts.length ? <ul className="plain-list">{contacts.map(contact => {
      const urls = contactEmailLinks(contact.email);
      const who = contact.name || contact.email;
      return <li key={contact.id} className="link-adder">
        <p><strong>{contact.name || contact.role}</strong>{contact.name && <span className="muted"> · {contact.role}</span>}</p>
        {urls && <p style={{ overflowWrap: 'anywhere' }}>{contact.email}</p>}
        {contact.officeHours && <p><strong>Office hours:</strong> {contact.officeHours}</p>}
        {contact.location && <p><strong>Location:</strong> {contact.location}</p>}
        <div className="session-actions">
          {urls && <>
            <button className="button" type="button" onClick={() => void copy(contact)} aria-label={`Copy email for ${who}`}>Copy email</button>
            <a className="button" href={urls.gmail} target="_blank" rel="noopener noreferrer" aria-label={`Open Gmail draft for ${who}`}>Open Gmail draft</a>
            <a className="button" href={urls.mail} aria-label={`Open email app for ${who}`}>Open email app</a>
          </>}
          {editable && <>
            <button className="button" type="button" disabled={busy} onClick={() => { setError(''); setStatus(''); setEditing({ draft: contact, original: contact }); }}
              aria-label={`Edit contact for ${who}`}>Edit</button>
            <button className="button" type="button" disabled={busy} onClick={() => { setError(''); setStatus(''); setRemoving(contact); }}
              aria-label={`Remove contact for ${who}`}>Remove</button>
          </>}
        </div>
      </li>;
    })}</ul> : <p className="muted">{editable ? <><Link to={`/planner?course=${encodeURIComponent(course.id)}&syllabus=1`}>Upload a syllabus</Link> to fill in the contact details it lists for review, or type them below. No syllabus is required.</> : 'No instructor contacts saved yet.'}</p>}
    {editable && contacts.length > 0 && !editing && <button className="button" type="button" onClick={() => { setError(''); setStatus(''); setEditing({ draft: blank }); }}>Add a contact</button>}
    {editable && (editing || contacts.length === 0) && <form className="stack-form" onSubmit={event => { event.preventDefault(); void save(); }}>
      <fieldset disabled={busy} className="stack-form">
        <legend>{editing?.original ? 'Edit contact' : 'Add a contact'}</legend>
        <ContactFields value={draft} onChange={value => setEditing({ draft: value, original: editing?.original })} />
        <div className="session-actions">
          <button className="button primary" type="submit" disabled={!draft.name.trim() && !draft.email.trim()}>Save contact</button>
          {editing && <button className="button" type="button" onClick={() => { setEditing(undefined); setError(''); }}>{contacts.length ? 'Cancel' : 'Clear fields'}</button>}
        </div>
      </fieldset>
    </form>}
    {status && <p role="status">{status}</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {removing && <ConfirmDialog title="Remove this course contact?" confirmLabel="Remove contact" onCancel={() => setRemoving(undefined)} onConfirm={async () => {
      setRemoving(undefined);
      setEditing(undefined);
      try { await writeCourseContact(course.id, null, removing); setStatus('Contact removed.'); }
      catch (problem) { setError((problem as Error).message); }
    }}>
      <p>This removes the contact from this course. It doesn’t change your syllabus or email account.</p>
    </ConfirmDialog>}
  </section>;
}
