import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { comparePlanner, describeDue } from '../data/plannerRules';
import { PRIORITY_MODE_LABEL, rankWork, type PriorityMode, type Weights } from '../data/priorityRules';
import { buildTimeBudgetPlan, parseTimeBudget, TIME_BUDGET_MAX } from '../data/timeBudgetRules';
import type { GradeCategory, PlannerItem } from '../data/types';
import './TimeBudgetPlan.css';

type Props = {
  items: PlannerItem[];
  mode: PriorityMode;
  weights: Weights;
  pinned: string[];
  categories: GradeCategory[];
  now: { date: string; time: string };
};

function rankForSession(items: Props['items'], now: Props['now'], mode: Props['mode'], weights: Props['weights'], pinned: Props['pinned'], categories: Props['categories']) {
  const visible = items.filter(item => !item.hiddenFromList);
  const ranked = rankWork(visible, { mode, today: now.date, weights, pinned, categories }).ranked.map(entry => entry.item);
  if (mode !== 'due') return ranked;
  // The dated Planner view sorts actual deadlines (including the time of day). Keep pinned
  // work first, then use that same date ordering rather than ranking by a date-only score.
  const positions = new Map(pinned.map((id, index) => [id, index]));
  const position = (item: PlannerItem) => positions.get(item.id) ?? pinned.length;
  return ranked.sort((a, b) => position(a) - position(b) || comparePlanner(a, b));
}

export function TimeBudgetPlan({ items, mode, weights, pinned, categories, now }: Props) {
  const [value, setValue] = useState('25');
  const [budget, setBudget] = useState<number | null>(null);
  const [error, setError] = useState('');
  const plan = useMemo(() => budget === null
    ? null : buildTimeBudgetPlan(rankForSession(items, now, mode, weights, pinned, categories), budget),
  [items, now, mode, weights, pinned, categories, budget]);
  const url = (item: PlannerItem) => `/planner/${encodeURIComponent(item.id)}`;

  return (
    <section className="dash-card dash-wide time-budget-plan" aria-labelledby="time-budget-heading" data-testid="time-budget-plan">
      <details>
        <summary><h2 id="time-budget-heading">What fits in my study time?</h2></summary>
        <p className="dash-note">See what fits using your Planner order and saved time estimates. Nothing is saved or scheduled here.</p>
        <form className="time-budget-form" onSubmit={(event) => {
          event.preventDefault();
          const minutes = parseTimeBudget(value);
          if (minutes === null) {
            setError(`Enter a whole number from 1 to ${TIME_BUDGET_MAX} minutes.`);
            setBudget(null);
            return;
          }
          setError('');
          setBudget(minutes);
        }}>
          <label>Minutes available
            <input value={value} inputMode="numeric" maxLength={3}
              aria-describedby={error ? 'time-budget-error' : undefined} aria-invalid={Boolean(error)}
              onChange={event => { setValue(event.target.value); setError(''); setBudget(null); }} />
          </label>
          <button type="submit" className="button">Preview plan</button>
        </form>
        {error && <p className="error" id="time-budget-error" role="alert">{error}</p>}
        {plan && budget !== null && <>
          <p role="status" className="time-budget-totals">
            <strong>{plan.used} of {budget} minutes planned</strong> · {plan.unused} minutes unallocated
          </p>
          <p className="muted small">
            Planner order: {PRIORITY_MODE_LABEL[mode]}. Pinned items are considered first. Estimates are for the whole item, rounded up to whole minutes. This doesn’t check calendar availability.
          </p>
          <div className="time-budget-columns">
            <section aria-labelledby="time-budget-fit">
              <h3 id="time-budget-fit">Fits this session ({plan.scheduled.length})</h3>
              {plan.scheduled.length > 0 ? <ol className="plain-list time-budget-rows">
                {plan.scheduled.map(({ item, start, end, minutes }) =>
                  <li key={item.id}>
                    <Link to={url(item)}>{item.title}</Link>
                    <span className="muted small">Minutes {start}–{end} · {minutes} min · {describeDue(item, now)}</span>
                  </li>)}
              </ol> : <p className="muted small">No estimated item fits this session.</p>}
            </section>
            <section aria-labelledby="time-budget-later">
              <h3 id="time-budget-later">Left for later ({plan.deferred.length})</h3>
              {plan.deferred.length > 0 ? <ul className="plain-list time-budget-rows">
                {plan.deferred.map(entry =>
                  <li key={entry.item.id}>
                    <Link to={url(entry.item)}>{entry.item.title}</Link>
                    <span className="muted small">
                      {entry.kind === 'needs-estimate' ? 'Needs a time estimate'
                        : entry.kind === 'too-long' ? `${entry.minutes} min estimated; longer than this session`
                          : `${entry.minutes} min estimated; only ${entry.remaining} min left when considered`}
                      {' · '}{describeDue(entry.item, now)}
                    </span>
                  </li>)}
              </ul> : <p className="muted small">No open Planner items left out.</p>}
            </section>
          </div>
        </>}
      </details>
    </section>
  );
}
