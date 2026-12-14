import { Link } from 'react-router-dom';
import { safeReadingSource, savedStudySource, savedStudySourceLabel } from '../data/readingCards';

/**
 * After a miss, one button to where the answer is: the note, file or page the question came from,
 * or a search of the student's own work when the question doesn't say.
 */
export function WhyWrong({ source, topic, answer }: { source: string; topic?: string; answer: string }) {
  const saved = savedStudySource(source);
  const web = safeReadingSource(source);
  const words = (topic?.trim() || answer.trim()).split(/\s+/).slice(0, 4).join(' ');
  if (!saved && !web && !words) return null;
  return (
    <p className="session-actions why-wrong" data-testid="why-wrong">
      {saved ? <Link className="button" to={saved}>{savedStudySourceLabel(source)}</Link>
        : web ? <a className="button" href={web} target="_blank" rel="noreferrer">See where this came from</a>
          : <Link className="button" to={`/search?q=${encodeURIComponent(words)}`}>Find this in my work</Link>}
    </p>
  );
}
