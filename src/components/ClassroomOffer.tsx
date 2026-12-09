import { useState } from 'react';
import { Link } from 'react-router-dom';
import { getActiveAccount } from '../data/account';
import { getClassroomConnection } from '../data/classroom';
import { getDb, notifyChanged } from '../data/db';
import { allowsAccounts, useSchool } from '../data/schoolLevel';
import { useLive } from '../data/useLive';
import './ClassroomOffer.css';

const CLASSROOM_OFFER_DISMISSED = 'googleClassroomOfferDismissed';

function EligibleClassroomOffer() {
  const [dismissed, setDismissed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState(false);
  const { data } = useLive(async () => ({
    connection: await getClassroomConnection(),
    skipped: Boolean(await (await getDb()).get('meta', CLASSROOM_OFFER_DISMISSED)),
  }), []);
  if (!data || data.connection || data.skipped || dismissed) return null;
  return <aside className="site-notice classroom-offer" aria-label="Connect Google Classroom" data-testid="classroom-offer">
    <div>
      <strong>Bring in your Google Classroom work</strong>
      <p>Review your classes and assignments before importing them. Study Forge can’t post, submit, or change anything in Classroom.</p>
    </div>
    <div className="row-actions">
      <Link className="button primary" to="/classroom">Set up Google Classroom</Link>
      <button className="button" type="button" disabled={saving} onClick={() => {
        setSaving(true);
        setProblem(false);
        void getDb().then(db => db.put('meta', true, CLASSROOM_OFFER_DISMISSED)).then(() => {
          setDismissed(true);
          notifyChanged();
        }).catch(() => setProblem(true)).finally(() => setSaving(false));
      }}>Not now</button>
    </div>
    {problem && <p className="error" role="alert">Couldn’t save your preference. You can try again or ignore this prompt.</p>}
  </aside>;
}

/** Offer setup on Courses only, and never open Google's permission screen automatically. */
export function ClassroomOffer() {
  const account = getActiveAccount();
  const eligible = allowsAccounts(useSchool().level) && account?.usesGoogle;
  return eligible ? <EligibleClassroomOffer key={account?.uid} /> : null;
}

/** The permanent place to set up or manage either optional school connection. */
export function SchoolConnectionsSettings() {
  const allowed = allowsAccounts(useSchool().level);
  if (!allowed) return null;
  return <section aria-labelledby="school-connections">
    <h2 id="school-connections" tabIndex={-1}>School connections</h2>
    <p>Use these only if they help at your school. Classroom and Calendar connect separately, with read-only access. You can always return here after dismissing a prompt.</p>
    <div className="row-actions">
      <Link className="button" to="/classroom" data-testid="classroom-link">Open Google Classroom setup</Link>
      <Link className="button" to="/calendar/google" data-testid="calendar-settings-link">Open Google Calendar setup</Link>
    </div>
  </section>;
}
