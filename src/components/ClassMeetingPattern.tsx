import { dayLabel, ROTATION_MAX, schoolWeek, type Rotation } from '../data/rotationRules';
import type { ManualMeetings, MeetingPattern } from '../data/manualSchedule';

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const options: { value: MeetingPattern; label: string }[] = [
  { value: 'school-days', label: 'Every school day' },
  { value: 'weekly', label: 'Specific weekdays' },
  { value: 'rotation', label: 'Rotating days' },
  { value: 'dates', label: 'Specific dates' },
];

function toggled(values: number[], day: number, checked: boolean): number[] {
  return checked ? [...values, day].sort((a, b) => a - b) : values.filter((value) => value !== day);
}

export function WeekdayChoices({ name, values, onChange }: { name: string; values: number[]; onChange: (days: number[]) => void }) {
  return <div className="day-picks" role="group" aria-label={name}>
    {weekdays.map((label, day) => <label key={label} className="day-pick">
      <input type="checkbox" checked={values.includes(day)} onChange={(event) => onChange(toggled(values, day, event.target.checked))} /> {label}
    </label>)}
  </div>;
}

export function ClassMeetingPattern({ id, index, value, rotation, offerRotation = true, onChange }: {
  id: string;
  index: number;
  value: ManualMeetings;
  rotation: Rotation;
  offerRotation?: boolean;
  onChange: (changes: Partial<ManualMeetings>) => void;
}) {
  return <>
    <div className="day-picks" role="group" aria-label={`Meeting pattern for class ${index}`}>
      {options.filter(option => offerRotation || option.value !== 'rotation').map(({ value: pattern, label }) => <label className="day-pick" key={pattern}>
        <input type="radio" name={`pattern-${id}`} checked={value.pattern === pattern} onChange={() => onChange({ pattern })} /> {label}
      </label>)}
    </div>
    {value.pattern === 'school-days' && <p className="muted small">Meets on {schoolWeek(rotation.weekdays).map((day) => weekdays[day]).join(', ') || 'the selected school days'}.</p>}
    {value.pattern === 'weekly' && <WeekdayChoices name={`Days for class ${index}`} values={value.days} onChange={(days) => onChange({ days })} />}
    {value.pattern === 'rotation' && <div className="day-picks" role="group" aria-label={`Rotation days for class ${index}`}>
      {Array.from({ length: rotation.length }, (_, day) => <label className="day-pick" key={day}>
        <input type="checkbox" checked={value.cycleDays.includes(day)} onChange={(event) => onChange({ cycleDays: toggled(value.cycleDays, day, event.target.checked) })} /> {dayLabel(rotation, day)}
      </label>)}
    </div>}
    {value.pattern === 'dates' && <label>Meeting dates
      <textarea rows={3} value={value.datesText} onChange={(event) => onChange({ datesText: event.target.value })} placeholder={'2027-01-25\n2027-02-03'} />
    </label>}
  </>;
}

export function RotationSetup({ rotation, onChange, usesCycle }: { rotation: Rotation; onChange: (next: Rotation) => void; usesCycle: boolean }) {
  return <fieldset className="schedule-row">
    <legend>{usesCycle ? 'Rotation for these class meetings' : 'School days for these class meetings'}</legend>
    <p className="muted small">These changes only apply to the classes you add here. Set up your usual rotation in Calendar → My Schedule.</p>
    <WeekdayChoices name="Days school is open" values={rotation.weekdays} onChange={(weekdays) => onChange({ ...rotation, weekdays })} />
    {usesCycle && <>
      <div className="form-row">
        <label>Days in the rotation<select value={rotation.length} onChange={(event) => onChange({ ...rotation, length: Number(event.target.value) })}>
          {Array.from({ length: ROTATION_MAX - 1 }, (_, day) => <option key={day} value={day + 2}>{day + 2}</option>)}
        </select></label>
        <label>Date of a known {dayLabel(rotation, 0)} day<input type="date" value={rotation.anchor} onChange={(event) => onChange({ ...rotation, anchor: event.target.value })} /></label>
      </div>
      <details className="link-adder">
        <summary>Use your school’s day names</summary>
        <div className="form-row">
          {Array.from({ length: rotation.length }, (_, day) => <label key={day}>Name of day {day + 1}
            <input value={rotation.names?.[day] ?? ''} maxLength={30} placeholder={dayLabel(null, day)} onChange={(event) => {
              const names = Array.from({ length: rotation.length }, (_, index) => rotation.names?.[index] ?? '');
              names[day] = event.target.value;
              onChange({ ...rotation, names });
            }} />
          </label>)}
        </div>
      </details>
      <p className="muted small">Use a date when school met on the first day of the cycle. Calendar saves the meeting dates shown in the preview.</p>
    </>}
  </fieldset>;
}
