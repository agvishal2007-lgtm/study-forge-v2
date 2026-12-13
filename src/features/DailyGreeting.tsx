import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import './DailyGreeting.css';

const NAME_KEY = 'study-forge-today-greeting-name';
// Same names as in settingsSync: a signed-in student's greeting name follows them to other devices.
const GREETING_CHANGED = 'study-forge-greeting-changed';
const SETTING_CHANGED = 'study-forge-setting-changed';
const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const encouragement = [
  'One small step is enough to get started.',
  'Pick one thing that would make today a little easier.',
  'You can start small and build from there.',
  'Make room for a break when you need one.',
  'A few focused minutes can be a good start.',
  'Work at a pace that feels manageable today.',
  'It’s okay to adjust the plan as you go.',
  'Start wherever makes the most sense for you.',
  'Leave a little breathing room in your plan.',
] as const;

type Greeting = 'Good morning' | 'Good afternoon' | 'Good evening';
export function greetingAt(hour: number): Greeting {
  return hour >= 5 && hour < 12 ? 'Good morning' : hour >= 12 && hour < 17 ? 'Good afternoon' : 'Good evening';
}

export function cleanGreetingName(value: string): string {
  return Array.from(value.replace(/[\u0000-\u001f\u007f]/gu, ' ').trim().replace(/\s+/gu, ' ')).slice(0, 60).join('').trimEnd();
}

function loadName() {
  try { return cleanGreetingName(localStorage.getItem(NAME_KEY) ?? ''); }
  catch { return ''; }
}

export function dailyEncouragement(at: Date, visitOffset: number): string {
  const block = at.getHours() < 12 ? 0 : at.getHours() < 17 ? 1 : 2;
  const index = (at.getDate() + at.getMonth() + block + visitOffset) % encouragement.length;
  return encouragement[index];
}

export function DailyGreeting() {
  const [now, setNow] = useState(() => new Date());
  const [name, setName] = useState(loadName);
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState('');
  // Nothing about visits or study activity is saved. This offset lives only in this mount.
  const [visitOffset] = useState(() => Math.floor(Math.random() * encouragement.length));
  const labelId = useId();
  const editorId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      clearTimeout(timer);
      const at = new Date();
      setNow(at);
      timer = setTimeout(tick, 60_000 - at.getTime() % 60_000);
    };
    tick();
    const arrived = () => setName(loadName());
    window.addEventListener(GREETING_CHANGED, arrived);
    const visible = () => { if (document.visibilityState === 'visible') tick(); };
    window.addEventListener('focus', tick);
    document.addEventListener('visibilitychange', visible);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(GREETING_CHANGED, arrived);
      window.removeEventListener('focus', tick);
      document.removeEventListener('visibilitychange', visible);
    };
  }, []);

  useEffect(() => { if (editing) input.current?.focus(); }, [editing]);

  const closeEditor = () => {
    setEditing(false);
    trigger.current?.focus();
  };

  function changeName(value: string) {
    const next = cleanGreetingName(value);
    let stored = true;
    try {
      if (next) localStorage.setItem(NAME_KEY, next);
      else localStorage.removeItem(NAME_KEY);
    } catch { stored = false; }
    setName(next);
    if (stored) window.dispatchEvent(new CustomEvent(SETTING_CHANGED, { detail: 'greeting' }));
    setMessage(stored
      ? (next ? 'Greeting name saved.' : 'Greeting name cleared.')
      : (next ? 'The name will be used only while this page stays open. Browser storage is unavailable.'
        : 'The name is hidden for now. This browser didn’t let Study Forge clear stored data.'));
    closeEditor();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    changeName(draft);
  }

  const time = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
  return (
    <section className="daily-greeting" aria-labelledby={labelId}>
      <p className="daily-greeting-time"><time dateTime={time}>{clock.format(now)}</time></p>
      <div className="daily-greeting-copy">
        <h2 className="daily-greeting-heading" id={labelId}>{greetingAt(now.getHours())}{name && <>, <bdi>{name}</bdi></>}.</h2>
        <p className="daily-greeting-message muted">{dailyEncouragement(now, visitOffset)}</p>
      </div>
      <div className="daily-greeting-preference">
        <button ref={trigger} className="button quiet" type="button" aria-expanded={editing} aria-controls={editorId}
          onClick={() => { if (editing) closeEditor(); else { setDraft(name); setMessage(''); setEditing(true); } }}>
          {name ? 'Edit greeting name' : 'Add a greeting name'}
        </button>
      </div>
      <form className="daily-greeting-editor" id={editorId} hidden={!editing} onSubmit={submit}
        onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); closeEditor(); } }}>
        <label>Name for your greeting (optional)
          <input ref={input} autoComplete="off" maxLength={60} value={draft} onChange={event => setDraft(event.target.value)} />
        </label>
        <p className="muted small">Only used for your greeting on this browser. It doesn’t sync.</p>
        <div className="row-actions">
          <button className="button primary" type="submit">Save greeting name</button>
          {name && <button className="button" type="button" onClick={() => changeName('')}>Clear name</button>}
          <button className="button quiet" type="button" onClick={closeEditor}>Cancel</button>
        </div>
      </form>
      <p className="daily-greeting-confirmation muted small" role="status">{message}</p>
    </section>
  );
}
