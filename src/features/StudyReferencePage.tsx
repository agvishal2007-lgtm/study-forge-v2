import { useState } from 'react';
import { Link } from 'react-router-dom';

const sheets = [
  { title: 'Units and measurement', sources: [{ name: 'NIST unit conversion guide', url: 'https://www.nist.gov/pml/owm/metric-si/unit-conversion' }],
    rows: [
      ['Length', '1 km = 1,000 m · 1 m = 100 cm', '2.5 km = 2,500 m'],
      ['Mass', '1 kg = 1,000 g · 1 g = 1,000 mg', '0.75 kg = 750 g'],
      ['Volume', '1 L = 1,000 mL · 1 mL = 1 cm³', '250 mL = 250 cm³'],
      ['Time', '1 h = 60 min · 1 min = 60 s', '1.5 h = 90 min'],
      ['Temperature', '°F = (°C × 9/5) + 32 · °C = (°F − 32) × 5/9', '20 °C = 68 °F'],
    ] },
  { title: 'Math and geometry', sources: [{ name: 'OpenStax formula review', url: 'https://openstax.org/books/contemporary-mathematics/pages/9-formula-review' }, { name: 'OpenStax slope guide', url: 'https://openstax.org/books/elementary-algebra/pages/4-4-understand-slope-of-a-line' }],
    rows: [
      ['Mean', 'sum of values ÷ number of values', '(2 + 4 + 9) ÷ 3 = 5'],
      ['Slope', '(y₂ − y₁) ÷ (x₂ − x₁), when x₂ ≠ x₁', 'From (1, 2) to (3, 8): slope = 3'],
      ['Rectangle area', 'length × width', '8 m × 3 m = 24 m²'],
      ['Triangle area', '½ × base × perpendicular height', '½ × 6 m × 4 m = 12 m²'],
      ['Circle area', 'π × radius²', 'A radius of 3 cm gives 9π cm²'],
      ['Rectangular volume', 'length × width × height', '2 m × 3 m × 4 m = 24 m³'],
    ] },
  { title: 'Percent and interest', sources: [{ name: 'OpenStax percent applications', url: 'https://openstax.org/books/elementary-algebra/pages/3-2-solve-percent-applications' }],
    rows: [
      ['Percentage', '(part ÷ whole) × 100%', '18 out of 24 is 75%'],
      ['Percent change', '((new − original) ÷ original) × 100%, when original ≠ 0', 'From 40 to 50 is a 25% increase'],
      ['Simple interest', 'I = P × r × t, with r as a decimal per year and t in years', '$200 × 0.05 × 2 = $20 interest'],
    ] },
];

export function StudyReferencePage() {
  const [query, setQuery] = useState('');
  const term = query.trim().toLowerCase();
  const shown = sheets.map((sheet) => ({ ...sheet, rows: sheet.rows.filter((item) => [sheet.title, ...item].join(' ').toLowerCase().includes(term)) })).filter((sheet) => sheet.rows.length);
  return <div className="page">
    <Link className="button quiet back-link" to="/study">Back to Study</Link>
    <h1>Unit and formula sheets</h1>
    <label className="search">Find a formula or unit<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Slope, liters, percent…" /></label>
    {shown.length === 0 && <p className="muted">No matching entries.</p>}
    {shown.map((sheet) => <section className="planner-group" key={sheet.title}>
      <h2>{sheet.title}</h2>
      <dl className="formula-sheet">{sheet.rows.map(([name, rule, example]) => <div key={name}><dt>{name}</dt><dd><strong>{rule}</strong><br />{example}</dd></div>)}</dl>
      <p className="muted small">{sheet.sources.map((source) => <span className="reference-link" key={source.url}><a href={source.url} target="_blank" rel="noreferrer">{source.name}</a></span>)}</p>
    </section>)}
  </div>;
}
