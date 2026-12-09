import { useState } from 'react';
import { listCalendarEvents } from '../data/calendar';
import { classClosures } from '../data/calendarRules';
import { datesThatDontMoveTheCycle, listSpecialDays, specialOn } from '../data/specialDays';
import { useLive } from '../data/useLive';
import { isValidDate, localNow } from '../data/plannerRules';
import { ROTATION_LETTERS, ROTATION_MAX, dayLabel, dayNames, reanchor, rotationDayOn, setSchool, type DayStyle, type Rotation } from '../data/schoolLevel';

/**
 * Which naming a stored rotation is using. Worked out from the names themselves rather than kept
 * as a fourth setting, so there is no way for the two to disagree with each other.
 */
function styleOf(rotation: Rotation): DayStyle {
  if (!rotation.names) return 'letters';
  return rotation.names.join('|') === dayNames('numbers', rotation.length).join('|') ? 'numbers' : 'custom';
}

/** Names for a cycle of this length, keeping anything already typed. */
const resize = (rotation: Rotation, length: number): string[] | undefined => {
  const style = styleOf(rotation);
  if (style === 'letters') return undefined;
  const fallback = dayNames(style, length);
  return fallback.map((name, day) => (style === 'custom' ? (rotation.names?.[day] ?? '') : name));
};

export function ScheduleRotation({ rotation }: { rotation: Rotation }) {
  const today = localNow().date;
  const [referenceDate, setReferenceDate] = useState(today);
  const { data: schedule, error } = useLive(async () => {
    const [days, events] = await Promise.all([listSpecialDays(), listCalendarEvents()]);
    const closures = classClosures(events);
    return { days, closures, skipped: datesThatDontMoveTheCycle(days, closures) };
  });
  const closed = (date: string) => schedule?.closures.includes(date) || specialOn(schedule?.days ?? [], date)?.effect === 'no-classes';
  const todayDay = closed(today) ? null : rotationDayOn(rotation, today, schedule?.skipped);
  const rotationDay = isValidDate(referenceDate) && !closed(referenceDate) ? rotationDayOn(rotation, referenceDate, schedule?.skipped) : null;
  return (
    <section aria-labelledby="schedule-rotation-heading" data-testid="schedule-rotation">
      <h2 id="schedule-rotation-heading">Rotation setup</h2>
      <p className="muted small">Choose the cycle here, then put each class in the right day and block in the grid below. Weekends and days off don’t advance the cycle.</p>
      {error && <p role="alert" className="error">Calendar days couldn’t be loaded. Try again before setting the reference date.</p>}
      <div className="block-setup">
        <label>How many days in the cycle?
          <select
            value={rotation.length}
            data-testid="block-length"
            onChange={(event) => {
              const length = Number(event.target.value);
              setSchool({ rotation: { ...rotation, length, names: resize(rotation, length) } });
            }}
          >
            {Array.from({ length: ROTATION_MAX - 1 }, (_, index) => index + 2).map((length) => (
              <option key={length} value={length}>{length} days (A to {ROTATION_LETTERS[length - 1]})</option>
            ))}
          </select>
        </label>
        <label>What does your school call its days?
          <select
            value={styleOf(rotation)}
            data-testid="block-naming"
            onChange={(event) => {
              const style = event.target.value as DayStyle;
              const current = Array.from({ length: rotation.length }, (_, day) => dayLabel(rotation, day));
              setSchool({
                rotation: {
                  ...rotation,
                  // Switching to your own names starts from what is on screen, so nothing is
                  // wiped and you only change the ones that are wrong.
                  names: style === 'letters' ? undefined : style === 'numbers' ? dayNames('numbers', rotation.length) : current,
                },
              });
            }}
          >
            <option value="letters">A day, B day, C day</option>
            <option value="numbers">Day 1, Day 2, Day 3</option>
            <option value="custom">My own names</option>
          </select>
        </label>
        {styleOf(rotation) === 'custom' && (
          <div className="block-names" data-testid="block-names">
            {Array.from({ length: rotation.length }, (_, day) => (
              <label key={day}>
                Day {day + 1} is called
                <input
                  value={rotation.names?.[day] ?? ''}
                  placeholder={dayNames('letters', rotation.length)[day]}
                  onChange={(event) => {
                    const names = Array.from({ length: rotation.length }, (_, index) => rotation.names?.[index] ?? '');
                    names[day] = event.target.value;
                    setSchool({ rotation: { ...rotation, names } });
                  }}
                />
              </label>
            ))}
            <p className="muted small">Any you leave empty show as a letter instead, so nothing ever appears blank.</p>
          </div>
        )}
        <label>Which school date do you know?
          <input type="date" value={referenceDate} data-testid="rotation-reference-date"
            onChange={(event) => setReferenceDate(event.target.value)} />
        </label>
        <label>Which day in the cycle is that date?
          <select
            value={rotationDay ?? ''}
            data-testid="block-today"
            disabled={!schedule || rotationDay === null}
            onChange={(event) => setSchool({ rotation: reanchor(rotation, referenceDate, Number(event.target.value), schedule?.skipped) })}
          >
            {rotationDay === null && <option value="">No cycle day</option>}
            {Array.from({ length: rotation.length }, (_, day) => (
              <option key={day} value={day}>{dayLabel(rotation, day)} day</option>
            ))}
          </select>
        </label>
        <p className="muted small" data-testid="block-state">
          {todayDay === null
            ? 'School is closed today, so there is no letter for it. Pick a known school day to set the cycle.'
            : `Today is a ${dayLabel(rotation, todayDay)} day.`}
        </p>
      </div>
    </section>
  );
}
