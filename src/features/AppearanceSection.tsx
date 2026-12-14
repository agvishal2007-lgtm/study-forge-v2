import { setThemeChoice, setThemePlace, useTheme, type ThemeChoice } from '../data/theme';
import { GreetingNameSetting } from './DailyGreeting';
import { PLACES } from '../data/sunRules';
import { formatWhen, getClockStyle, getDateOrder, sampleDate, sampleTime, setDateFormat, subscribeDateFormat, dateFormatVersion, type ClockStyle, type DateOrder } from '../data/dateFormat';
import { useSyncExternalStore, type CSSProperties } from 'react';
import { resetDisplayColors, setDisplayColors, setDisplayPref, useDisplayPrefs, type Accent, type Alignment, type CanvasTone, type DisplayPrefs } from '../data/displayPrefs';

/** One row of choices. Radios underneath, so keyboards and screen readers get them for free. */
function Choices<K extends keyof DisplayPrefs>({ name, label, options, hint }: {
  name: K;
  label: string;
  options: { value: DisplayPrefs[K]; label: string }[];
  hint: string;
}) {
  const prefs = useDisplayPrefs();
  const id = `pref-${name}`;
  return (
    <div className="pref-row">
      <h3 id={id}>{label}</h3>
      <div className="segmented" role="radiogroup" aria-labelledby={id}>
        {options.map((option) => (
          <label key={option.value} className="segment" data-chosen={prefs[name] === option.value ? 'true' : undefined}>
            <input className="sr-only" type="radio" name={id} checked={prefs[name] === option.value} onChange={() => setDisplayPref(name, option.value)} />
            {option.label}
          </label>
        ))}
      </div>
      <p className="muted">{hint}</p>
    </div>
  );
}

const ALIGNMENTS: { value: Alignment; label: string }[] = [
  { value: 'left', label: 'Left' }, { value: 'center', label: 'Center' }, { value: 'right', label: 'Right' },
];

const CHOICES: { value: ThemeChoice; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'Match Device' },
  { value: 'sun', label: 'Sunrise/Sunset' },
];

const CHOICE_HINT: Record<ThemeChoice, string> = {
  light: 'Always light.',
  dark: 'Always dark.',
  system: "Follows your device's own light or dark setting.",
  sun: 'Light during the day and dark at night, using sunrise and sunset in your city.',
};

const clock = (ms: number | null) => (ms === null ? '' : formatWhen(ms, { hour: 'numeric', minute: '2-digit' }));

const ORDERS: { value: DateOrder; label: string }[] = [
  { value: 'device', label: 'Match my device' },
  { value: 'mdy', label: 'Month/Day/Year' },
  { value: 'dmy', label: 'Day/Month/Year' },
  { value: 'ymd', label: 'Year-Month-Day' },
];
const CLOCKS: { value: ClockStyle; label: string }[] = [
  { value: 'device', label: 'Match my device' },
  { value: '12', label: '12-hour' },
  { value: '24', label: '24-hour' },
];

/** How dates and times are written. The clock and time zone always come from the device. */
function DateTimeChoices() {
  useSyncExternalStore(subscribeDateFormat, dateFormatVersion);
  const order = getDateOrder();
  const clock = getClockStyle();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <div className="pref-row" data-testid="date-format">
      <h3 id="pref-date-order">Date format</h3>
      <div className="segmented" role="radiogroup" aria-labelledby="pref-date-order">
        {ORDERS.map((option) => (
          <label key={option.value} className="segment" data-chosen={order === option.value ? 'true' : undefined}>
            <input className="sr-only" type="radio" name="date-order" checked={order === option.value} onChange={() => setDateFormat({ order: option.value })} />
            <span className="segment-label">{option.label}</span><span className="segment-sample">{sampleDate(option.value)}</span>
          </label>
        ))}
      </div>
      <h3 id="pref-clock">Time format</h3>
      <div className="segmented" role="radiogroup" aria-labelledby="pref-clock">
        {CLOCKS.map((option) => (
          <label key={option.value} className="segment" data-chosen={clock === option.value ? 'true' : undefined}>
            <input className="sr-only" type="radio" name="clock" checked={clock === option.value} onChange={() => setDateFormat({ clock: option.value })} />
            <span className="segment-label">{option.label}</span><span className="segment-sample">{sampleTime(option.value)}</span>
          </label>
        ))}
      </div>
      <p className="muted" data-testid="date-format-now">
        Right now: {formatWhen(new Date(), { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })}.
        Times always follow this device's own clock and time zone ({zone.replace(/_/g, ' ')}), in any country. Date boxes you type into use your browser's own format.
      </p>
    </div>
  );
}

type QuickLook = { name: string; mode: 'light' | 'dark' | 'system'; accent: Accent; background: CanvasTone; swatch: string; surface: string };
const QUICK_LOOKS: readonly QuickLook[] = [
  { name: 'Navy & black', mode: 'dark', accent: 'cobalt', background: 'neutral', swatch: '#7c9fff', surface: '#08090b' },
  { name: 'Violet & black', mode: 'dark', accent: 'violet', background: 'neutral', swatch: '#d38aff', surface: '#08090b' },
  { name: 'Red & black', mode: 'dark', accent: 'red', background: 'neutral', swatch: '#ff7a88', surface: '#08090b' },
  { name: 'Midnight lime', mode: 'dark', accent: 'lime', background: 'navy', swatch: '#bfef62', surface: '#090e1b' },
  { name: 'Green & black', mode: 'dark', accent: 'lime', background: 'neutral', swatch: '#bfef62', surface: '#08090b' },
  { name: 'Navy & violet', mode: 'dark', accent: 'violet', background: 'navy', swatch: '#d38aff', surface: '#090e1b' },
  { name: 'Red & pine', mode: 'dark', accent: 'red', background: 'pine', swatch: '#ff7a88', surface: '#0b1812' },
  { name: 'Paper & amber', mode: 'light', accent: 'amber', background: 'warm', swatch: '#805000', surface: '#f9f0df' },
  { name: 'Lavender & blue', mode: 'light', accent: 'blue', background: 'lavender', swatch: '#1959ad', surface: '#f1eafa' },
  { name: 'Rose & cream', mode: 'light', accent: 'rose', background: 'warm', swatch: '#9f2956', surface: '#f9f0df' },
  { name: 'Classic teal', mode: 'system', accent: 'teal', background: 'classic', swatch: '#0b6f74', surface: '#f2f6f8' },
  { name: 'Day & night blue', mode: 'system', accent: 'blue', background: 'navy', swatch: '#1959ad', surface: '#e9effa' },
];
const QUICK_LOOK_GROUPS = [{ mode: 'dark', title: 'Dark palettes' }, { mode: 'light', title: 'Light palettes' }, { mode: 'system', title: 'Follow the device' }] as const;

function QuickLooks() {
  const theme = useTheme();
  const { accent, canvasTone } = useDisplayPrefs();
  return <div className="pref-row appearance-quick-looks">
    <h3 id="quick-looks">Quick looks</h3>
    <p className="muted">Choose a light, dark, or device-matched look. Each sets a mode, accent, and background together. You can still adjust each one below.</p>
    <div className="appearance-look-groups" role="group" aria-labelledby="quick-looks">
      {QUICK_LOOK_GROUPS.map(group => <div className="appearance-look-group" role="group" aria-label={group.title} key={group.mode}>
        <h4>{group.title}</h4>
        <div className="row-actions">
          {QUICK_LOOKS.filter(look => look.mode === group.mode).map(look => <button key={look.name} type="button" className="button appearance-quick-look"
            aria-pressed={theme.choice === look.mode && !theme.override && accent === look.accent && canvasTone === look.background}
            onClick={() => { setThemeChoice(look.mode); setDisplayColors(look.accent, look.background); }}>
            <span className="appearance-look-swatch" aria-hidden="true"
              style={{ '--quick-swatch': look.swatch, '--quick-surface': look.surface } as CSSProperties} />{look.name}
          </button>)}
        </div>
      </div>)}
    </div>
  </div>;
}

function AppearancePreview() {
  return <aside className="appearance-preview" aria-label="Live appearance preview" data-testid="appearance-preview">
    <h3 className="appearance-sample-title">Live preview</h3>
    <div className="appearance-preview-card">
      <p className="appearance-reading-sample">A good study space feels like yours. See how headings, buttons, colors, and reading text look together.</p>
      <div className="appearance-sample-actions"><span className="appearance-preview-button">Button preview</span></div>
    </div>
  </aside>;
}

export function AppearanceSection() {
  const workspaceView = useDisplayPrefs().workspaceView;
  const theme = useTheme();
  const choice = theme.choice;
  const known = PLACES.some((place) => place.name === theme.place.name);
  return (
    <section aria-labelledby="appearance-heading">
      <h2 id="appearance-heading">Appearance</h2>
      <div className="pref-row simple-mode-setting" id="simple-mode">
        <label className="simple-mode-toggle">
          <span>Simple Mode</span>
          <span className="simple-mode-switch">
            <input type="checkbox" role="switch" checked={workspaceView === 'simple'}
              aria-describedby="simple-mode-help" onChange={(event) => setDisplayPref('workspaceView', event.target.checked ? 'simple' : 'full')} />
            <span className="simple-mode-track" aria-hidden="true" />
            <span aria-hidden="true">{workspaceView === 'simple' ? 'On' : 'Off'}</span>
          </span>
        </label>
        <p className="muted simple-mode-help" id="simple-mode-help">A shorter Today and the most useful tools first in every workspace. Open More for the rest. Turning this off restores the full layout.</p>
      </div>
      <div className="segmented" role="radiogroup" aria-labelledby="appearance-heading">
        {CHOICES.map((option) => (
          <label key={option.value} className="segment" data-chosen={choice === option.value ? 'true' : undefined}>
            <input className="sr-only" type="radio" name="theme" checked={choice === option.value} onChange={() => setThemeChoice(option.value)} />
            {option.label}
          </label>
        ))}
      </div>
      <p className="muted" data-testid="theme-hint">{CHOICE_HINT[choice]} The sun or moon button at the top switches between light and dark at any time. On a phone it’s under ⋯ More.</p>
      {choice === 'sun' && (
        <div className="pref-row" data-testid="sun-settings">
          <label htmlFor="theme-city">City for sunrise and sunset</label>
          <select id="theme-city" value={theme.place.name} onChange={(event) => { const place = PLACES.find((entry) => entry.name === event.target.value); if (place) setThemePlace(place); }}>
            {!known && <option value={theme.place.name}>{theme.place.name}</option>}
            {[...PLACES].sort((a, b) => a.name.localeCompare(b.name)).map((place) => <option key={place.name} value={place.name}>{place.name}</option>)}
          </select>
          <p className="muted" data-testid="sun-times">
            {theme.sunrise !== null
              ? `Today in ${theme.place.name}: light from ${clock(theme.sunrise)}, dark from ${clock(theme.sunset)}, shown in your device's time. `
              : `Today in ${theme.place.name} the sun doesn't ${theme.look === 'dark' ? 'rise' : 'set'}. `}
            The city was suggested from your device's time zone, so your location was never asked for. Pick the nearest city if it's wrong.
          </p>
        </div>
      )}
      {theme.override && (choice === 'system' || choice === 'sun') && (
        <p className="notice" role="status" data-testid="theme-override">
          You switched to {theme.override === 'dark' ? 'Dark' : 'Light'} Mode with the button at the top, so {choice === 'sun' ? 'Sunrise/Sunset' : 'Match Device'} is paused and the look won't change by itself.{' '}
          <button type="button" className="text-button" onClick={() => setThemeChoice(choice)}>Go back to {choice === 'sun' ? 'Sunrise/Sunset' : 'Match Device'}</button>
        </p>
      )}
      <AppearancePreview />
      <h3 className="appearance-group-title">Colors and visibility</h3>
      <QuickLooks />
      <Choices name="accent" label="Accent color"
        options={[{ value: 'teal', label: 'Original teal' }, { value: 'purple', label: 'Purple' }, { value: 'violet', label: 'Vivid violet' },
          { value: 'lime', label: 'Lime' }, { value: 'blue', label: 'Blue' }, { value: 'cobalt', label: 'Cobalt blue' },
          { value: 'red', label: 'Red' }, { value: 'rose', label: 'Rose' }, { value: 'amber', label: 'Amber' }]}
        hint="Colors buttons, links, and selected tabs. Presets adjust for Light and Dark Mode. Due dates and warning colors stay the same." />
      <Choices name="canvasTone" label="Background"
        options={[{ value: 'classic', label: 'Classic' }, { value: 'neutral', label: 'Neutral / Ink black' },
          { value: 'navy', label: 'Midnight navy' }, { value: 'pine', label: 'Pine' }, { value: 'warm', label: 'Warm' }, { value: 'lavender', label: 'Lavender' }]}
        hint="Changes the workspace background without changing Light or Dark Mode. Choose Neutral / Ink black with Dark Mode for a near-black background." />
      <Choices name="contrast" label="Interface contrast"
        options={[{ value: 'standard', label: 'Default contrast' }, { value: 'strong', label: 'Stronger contrast' }]}
        hint="Strengthens borders, secondary text, and keyboard focus without changing your accent or background." />
      <div className="row-actions"><button type="button" className="button" onClick={resetDisplayColors}>Reset colors and contrast</button></div>
      <h3 className="appearance-group-title">Page layout and reading</h3>
      <Choices name="headingAlignment" label="Heading alignment" options={ALIGNMENTS}
        hint="Moves page and section headings without moving the text you read." />
      <Choices name="buttonAlignment" label="Button alignment" options={ALIGNMENTS}
        hint="Moves action buttons without moving form fields, navigation, or controls attached to an item." />
      <Choices name="readingSpacing" label="Reading line spacing"
        options={[{ value: 'standard', label: 'Default lines' }, { value: 'roomy', label: 'Roomy' }, { value: 'double', label: 'Double' }]}
        hint="Changes the line spacing in notes and readable text, not the original file." />
      <Choices name="readingWidth" label="Reading width"
        options={[{ value: 'focused', label: 'Focused' }, { value: 'full', label: 'Full width' }]}
        hint="Focused keeps long lines shorter on bigger screens. It leaves the original file unchanged." />
      <Choices name="readingFont" label="Reading font"
        options={[{ value: 'modern', label: 'Study Forge font' }, { value: 'serif', label: 'Book serif' }, { value: 'system', label: 'Device font' }]}
        hint="Changes text in saved notes and readable extracts. It does not change original files or code previews." />
      <h3 className="appearance-group-title">Your workspace</h3>
      <GreetingNameSetting />
      <Choices name="startPage" label="Start page"
        options={[{ value: 'today', label: 'Today' }, { value: 'planner', label: 'Planner' }, { value: 'study', label: 'Study' },
          { value: 'library', label: 'Library' }, { value: 'courses', label: 'Your classes' }]}
        hint="Choose the page Study Forge opens on." />
      <Choices name="todayShortcuts" label="Today quick actions"
        options={[{ value: 'everyday', label: 'Everyday' }, { value: 'planning', label: 'Planning' },
          { value: 'study', label: 'Studying' }, { value: 'hidden', label: 'Hide quick actions' }]}
        hint="Choose which shortcuts appear on the Today dashboard. Hiding shortcuts never removes their tools." />
      <DateTimeChoices />
      <Choices
        name="text"
        label="Text size"
        options={[{ value: 'standard', label: 'Standard' }, { value: 'large', label: 'Large' }, { value: 'larger', label: 'Larger' }]}
        hint="Makes every screen's text bigger, on top of your browser's own zoom."
      />
      <Choices
        name="motion"
        label="Motion"
        options={[{ value: 'device', label: 'Follow my device' }, { value: 'reduce', label: 'Reduce motion' }]}
        hint="Reduce motion stops sliding, lifting and animated effects, even if your device allows them."
      />
      <Choices
        name="density"
        label="Spacing"
        options={[{ value: 'comfortable', label: 'Comfortable' }, { value: 'compact', label: 'Compact' }]}
        hint="Compact fits more on the screen. Buttons stay large enough to tap."
      />
      <Choices
        name="linkLook"
        label="Links"
        options={[{ value: 'plain', label: 'No underline' }, { value: 'underlined', label: 'Underlined' }]}
        hint="Links are bold and in your accent color. Underlines can make them easier to spot."
      />
    </section>
  );
}
