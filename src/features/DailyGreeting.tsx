import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import './DailyGreeting.css';

const NAME_KEY = 'study-forge-today-greeting-name';
/** Set by "Not now", so the offer to add a name is made only once. */
const ASKED_KEY = 'study-forge-greeting-asked';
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

/** The saved name, kept up to date when it changes here, in Settings, or on another device. */
function useGreetingName() {
  const [name, setName] = useState(loadName);
  useEffect(() => {
    const arrived = () => setName(loadName());
    window.addEventListener(GREETING_CHANGED, arrived);
    return () => window.removeEventListener(GREETING_CHANGED, arrived);
  }, []);
  /** Saves it, and says what happened. */
  const changeName = (value: string): string => {
    const next = cleanGreetingName(value);
    let stored = true;
    try {
      if (next) localStorage.setItem(NAME_KEY, next);
      else localStorage.removeItem(NAME_KEY);
    } catch { stored = false; }
    setName(next);
    if (stored) window.dispatchEvent(new CustomEvent(SETTING_CHANGED, { detail: 'greeting' }));
    return stored
      ? (next ? 'Greeting name saved.' : 'Greeting name cleared.')
      : (next ? 'The name will be used only while this page stays open. Browser storage is unavailable.'
        : 'The name is hidden for now. This browser didn’t let Study Forge clear stored data.');
  };
  return { name, changeName };
}

const FOLLOWS = 'Only used to greet you. If you’re signed in, it follows your account.';

/** Settings → Appearance: where a saved name is changed, so Today doesn't need an edit button. */
export function GreetingNameSetting() {
  const { name, changeName } = useGreetingName();
  const [draft, setDraft] = useState(name);
  const [message, setMessage] = useState('');
  useEffect(() => { setDraft(name); }, [name]);
  return (
    <form className="greeting-name-setting" onSubmit={event => { event.preventDefault(); setMessage(changeName(draft)); }}>
      <label>Greeting name
        <input autoComplete="off" maxLength={60} value={draft} onChange={event => { setDraft(event.target.value); setMessage(''); }} />
      </label>
      <p className="muted small">{FOLLOWS}</p>
      <div className="row-actions">
        <button className="button primary" type="submit">Save name</button>
        {name && <button className="button" type="button" onClick={() => setMessage(changeName(''))}>Clear name</button>}
      </div>
      <p className="muted small" role="status">{message}</p>
    </form>
  );
}

export function DailyGreeting() {
  const [now, setNow] = useState(() => new Date());
  const { name, changeName } = useGreetingName();
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState('');
  const [asked, setAsked] = useState(() => { try { return localStorage.getItem(ASKED_KEY) === 'yes'; } catch { return false; } });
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
    const visible = () => { if (document.visibilityState === 'visible') tick(); };
    window.addEventListener('focus', tick);
    document.addEventListener('visibilitychange', visible);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', tick);
      document.removeEventListener('visibilitychange', visible);
    };
  }, []);

  useEffect(() => { if (editing) input.current?.focus(); }, [editing]);

  const closeEditor = () => {
    setEditing(false);
    trigger.current?.focus();
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const said = changeName(draft);
    setMessage(cleanGreetingName(draft) ? `${said} Change it anytime in Settings → Appearance.` : said);
    closeEditor();
  };
  // "Not now" is remembered, so a student who doesn't want a name isn't asked again.
  const notNow = () => {
    try { localStorage.setItem(ASKED_KEY, 'yes'); } catch { /* A private window asks again next time. */ }
    setAsked(true);
    setMessage('You can add a name later in Settings → Appearance.');
  };

  const time = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
  return (
    <section className="daily-greeting" aria-labelledby={labelId}>
      <p className="daily-greeting-time"><time dateTime={time}>{clock.format(now)}</time></p>
      <div className="daily-greeting-copy">
        <h2 className="daily-greeting-heading" id={labelId}>{greetingAt(now.getHours())}{name && <>, <bdi>{name}</bdi></>}.</h2>
        <p className="daily-greeting-message muted">{dailyEncouragement(now, visitOffset)}</p>
      </div>
      {/* Only offered until there's a name. After that it's changed in Settings, not on every visit. */}
      {!name && !asked && !editing && <div className="daily-greeting-preference">
        <button ref={trigger} className="button quiet" type="button" aria-expanded={false}
          onClick={() => { setDraft(''); setMessage(''); setEditing(true); }}>Add your name</button>
        <button className="button quiet" type="button" aria-label="Not now, don’t ask for my name" onClick={notNow}>Not now</button>
      </div>}
      {editing && <form className="daily-greeting-editor" id={editorId} onSubmit={submit}
        onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); closeEditor(); } }}>
        <label>What should Study Forge call you?
          <input ref={input} autoComplete="off" maxLength={60} value={draft} onChange={event => setDraft(event.target.value)} />
        </label>
        <p className="muted small">{FOLLOWS}</p>
        <div className="row-actions">
          <button className="button primary" type="submit">Save name</button>
          <button className="button quiet" type="button" onClick={closeEditor}>Cancel</button>
        </div>
      </form>}
      <p className="daily-greeting-confirmation muted small" role="status">{message}</p>
    </section>
  );
}
