import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { lessonForPage } from '../data/pageLessons';
import { markTipSeen, tipWaiting } from '../data/pageTips';
import { useSchool } from '../data/schoolLevel';
import { pageTipFor } from '../features/walkthrough/steps';
import { useWalkthrough } from '../features/walkthrough/Walkthrough';

/** One short hello from a page, the first time a new student opens it. */
export function PageTip() {
  const { pathname } = useLocation();
  const { activeStep } = useWalkthrough();
  const step = pageTipFor(pathname, useSchool().level);
  const id = step?.id;
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    if (!id || activeStep || !tipWaiting(id)) { setShown(null); return; }
    setShown(id);
    // Seen once it has been on the screen, so it's not there again next time.
    markTipSeen(id);
  }, [id, activeStep]);
  if (!step || shown !== step.id || activeStep) return null;
  const lesson = lessonForPage(pathname);
  return <aside className="page-tip notice" aria-label={`About ${step.title}`} data-testid="page-tip">
    <p><strong>New here? {step.title}.</strong> {step.body}</p>
    <p className="row-actions">
      {lesson && <Link className="button" to={`/help/lessons/${lesson}`}>Show me how</Link>}
      <button className="button primary" type="button" onClick={() => setShown(null)}>Got it</button>
    </p>
  </aside>;
}
