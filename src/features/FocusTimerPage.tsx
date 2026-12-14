import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatClock } from '../data/examRules';
import { changeFocus, focusRemaining, getFocusTimer, listFocusSessions, startFocus } from '../data/focusTimer';
import { useLive } from '../data/useLive';

export function FocusTimerPage() {
  const [focus, setFocus] = useState('25');
  const [rest, setRest] = useState('5');
  const [goal, setGoal] = useState('');
  const [now, setNow] = useState(Date.now);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const { data, error } = useLive(async () => {
    const [timer, sessions] = await Promise.all([getFocusTimer(), listFocusSessions()]);
    return { timer, sessions };
  });
  const timer = data?.timer;
  const endsAt = timer?.endsAt;
  useEffect(() => {
    if (endsAt == null) return;
    const handle = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(handle);
  }, [endsAt]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setFailure('');
    try { await action(); setNow(Date.now()); } catch (problem) { setFailure((problem as Error).message); } finally { setBusy(false); }
  };
  if (error) return <p className="page error" role="alert">{error.message}</p>;
  if (!data) return <p className="page muted">Loading…</p>;
  const remaining = timer ? focusRemaining(timer, now) : 0;

  return (
    <div className="page">
      <Link className="button quiet back-link" to="/study">Back to Study</Link>
      <h1>Focus timer</h1>
      <p className="muted">Set one task, run a focus block, then take a break. Confirm completed focus blocks to count them toward your study streak.</p>
      {failure && <p className="error" role="alert">{failure}</p>}
      {timer
        ? <section className="studio" aria-label="Running timer">
          <h2>{timer.phase === 'focus' ? 'Focus' : 'Break'}</h2>
          {timer.goal && <p>{timer.goal}</p>}
          <p className="studio-clock" role="timer" aria-label="Time remaining">{formatClock(remaining)}</p>
          {remaining === 0 && <p role="status">{timer.phase === 'focus' ? 'Focus block finished.' : 'Break finished.'}</p>}
          <div className="session-actions">
            {remaining > 0
              ? <button type="button" className="button primary" disabled={busy} onClick={() => void run(() => changeFocus(timer, timer.endsAt === null ? 'resume' : 'pause'))}>{timer.endsAt === null ? 'Resume' : 'Pause'}</button>
              : <button type="button" className="button primary" disabled={busy} onClick={() => void run(() => changeFocus(timer, 'complete'))}>{timer.phase === 'focus' ? 'Log focus and start break' : 'Finish break'}</button>}
            <button type="button" className="button quiet" disabled={busy} onClick={() => void run(() => changeFocus(timer, 'reset'))}>{timer.phase === 'focus' ? 'Discard focus block' : 'Skip break'}</button>
          </div>
        </section>
        : <form className="card-form" onSubmit={(event) => {
          event.preventDefault();
          if (!busy) void run(() => startFocus(Number(focus), Number(rest), goal));
        }}>
          <label>Focus task<input value={goal} maxLength={180} onChange={(event) => setGoal(event.target.value)} placeholder="Review chapter 3 problems" /></label>
          <div className="form-row">
            <label>Focus minutes<input type="number" required min="1" max="120" value={focus} onChange={(event) => setFocus(event.target.value)} /></label>
            <label>Break minutes<input type="number" required min="1" max="120" value={rest} onChange={(event) => setRest(event.target.value)} /></label>
          </div>
          <button type="submit" className="button primary" disabled={busy}>Start focus</button>
        </form>}
      <section className="planner-group" aria-labelledby="focus-history">
        <h2 id="focus-history">Recent focus sessions</h2>
        {data.sessions.length === 0 ? <p className="muted">Completed sessions appear here after you log them.</p>
          : <ul className="planner-list">{data.sessions.slice(0, 15).map((entry, index) => <li key={`${entry.at}-${index}`} className="planner-row"><div className="planner-main"><strong>{entry.goal || 'Focus session'}</strong><span>{entry.date} · {entry.minutes} {entry.minutes === 1 ? 'minute' : 'minutes'}</span></div></li>)}</ul>}
      </section>
    </div>
  );
}
