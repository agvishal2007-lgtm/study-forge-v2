import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { saveNote } from '../data/notes';
import type { Deck, Flashcard } from '../data/types';
import { useStillHere } from './useStillHere';

const MAX_CARDS = 12;
const BATCH = 30;

export function DeckReviewNote({ deck, cards, weak, onClose }: {
  deck: Deck; cards: Flashcard[]; weak: Set<string>; onClose: () => void;
}) {
  const navigate = useNavigate();
  const stillHere = useStillHere();
  const [selected, setSelected] = useState(() => cards.filter((card) => weak.has(card.id)).slice(0, MAX_CARDS).map((card) => card.id));
  const [limit, setLimit] = useState(BATCH);
  const [title, setTitle] = useState(`Review: ${deck.name}`.slice(0, 180));
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [problem, setProblem] = useState('');
  const sorted = [...cards].sort((a, b) => Number(weak.has(b.id)) - Number(weak.has(a.id)));
  const chosen = sorted.filter((card) => selected.includes(card.id));
  async function save() {
    if (!title.trim() || !chosen.length || pending.current) return;
    pending.current = true;
    setBusy(true);
    setProblem('');
    const id = crypto.randomUUID();
    const body = [
      'Study Forge deck: ' + deck.id,
      '## Flashcards to review',
      ...chosen.map((card, index) => `### Card ${index + 1}\nPrompt: ${card.front}\nAnswer: ${card.back}`),
    ].join('\n\n');
    try {
      await saveNote({ id, title: title.trim(), body, courseId: deck.courseId, topicId: deck.topicId, materialId: null }, null);
      if (stillHere.current) navigate('/notes/' + id);
    } catch {
      if (stillHere.current) setProblem("The review note wasn't saved. Your cards are unchanged. Try again.");
    } finally {
      pending.current = false;
      if (stillHere.current) setBusy(false);
    }
  }
  return (
    <section className="file-notes" aria-labelledby="deck-review-note-heading" data-testid="deck-review-note">
      <h2 id="deck-review-note-heading">Make a review note</h2>
      <p className="muted small">Choose up to {MAX_CARDS} cards to copy into a new note. Cards marked weak appear first. Your deck and review schedule stay the same.</p>
      <label>Review note title<input value={title} maxLength={180} onChange={(event) => setTitle(event.target.value)} /></label>
      <fieldset>
        <legend>Cards to include</legend>
        {sorted.slice(0, limit).map((card) => {
          const checked = selected.includes(card.id);
          return <label key={card.id} className="check-label">
            <input type="checkbox" checked={checked} disabled={!checked && chosen.length >= MAX_CARDS}
              onChange={(event) => setSelected((current) => event.target.checked ? [...current, card.id] : current.filter((other) => other !== card.id))} />
            <span className="card-text">{card.front}{weak.has(card.id) && <span className="muted"> (weak)</span>}</span>
          </label>;
        })}
      </fieldset>
      {limit < sorted.length && <button type="button" className="text-button" onClick={() => setLimit((current) => current + BATCH)}>Show more cards</button>}
      {chosen.length > 0 && <details><summary>Preview selected prompts and answers</summary>
        <ol>{chosen.map((card) => <li key={card.id} className="card-text"><strong>{card.front}</strong><br /><span>{card.back}</span></li>)}</ol>
      </details>}
      <p role="status" className="muted small">{chosen.length} selected</p>
      {problem && <p role="alert">{problem}</p>}
      <div className="session-actions">
        <button type="button" className="button primary" disabled={!title.trim() || !chosen.length || busy} onClick={() => void save()}>Save review note</button>
        <button type="button" className="button" disabled={busy} onClick={onClose}>Cancel review note</button>
      </div>
    </section>
  );
}
