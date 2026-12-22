import { savedStudySource, savedStudySourceLabel } from '../data/readingCards';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { WhyWrong } from '../components/WhyWrong';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useStillHere } from '../components/useStillHere';
import { examScore, pendingChecks } from '../data/examRules';
import { checkExamAnswer, deleteExamResult, getExamResult } from '../data/exams';
import { formatDate } from '../data/format';
import { useLive } from '../data/useLive';
import { MissedToCards } from '../components/MissedToCards';
import type { PracticeResult } from '../data/types';
import { listPracticeQuestions } from '../data/practice';
import { retryMisses } from '../data/practiceRetryRules';
import { PracticeRetrySchedule } from '../components/PracticeRetrySchedule';

const LABEL: Record<PracticeResult, string> = { correct: 'Correct', partial: 'Partly right', wrong: 'Wrong' };

export function ExamResultPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const stillHere = useStillHere();
  const [failure, setFailure] = useState('');
  const [confirm, setConfirm] = useState(false);
  const { data, loading } = useLive(async () => {
    const [result, questions] = await Promise.all([getExamResult(id), listPracticeQuestions()]);
    return { result, available: new Set(questions.map(question => question.id)) };
  }, [id]);
  const result = data?.result;
  if (loading && !result) return <p className="page muted">Loading…</p>;
  if (!result) return <div className="page"><h1>This exam isn't here</h1><Link className="button" to="/exams">Go to Exam Hall</Link></div>;
  const score = examScore(result.items);
  const pending = pendingChecks(result.items);
  const missedIds = retryMisses(result.items, data.available);
  const count = (value: PracticeResult) => result.items.filter((item) => item.result === value).length;
  const check = (questionId: string, verdict: PracticeResult) => {
    setFailure('');
    checkExamAnswer(result.id, questionId, verdict).catch((error: Error) => setFailure(`That wasn't saved. ${error.message}`));
  };
  // Written answers come first, because they're what's left to do, then what was missed.
  const place = (item: (typeof result.items)[number]) => item.result === null ? 0 : item.result === 'wrong' ? 1 : item.result === 'partial' ? 2 : 3;
  const ordered = [...result.items].sort((a, b) => place(a) - place(b));
  const toPractice = [...new Set(result.items.filter((item) => item.result === 'wrong' || item.result === 'partial').map((item) => item.topic.trim()).filter(Boolean))];

  return (
    <div className="page review-page">
      <p><Link className="button quiet back-link" to="/exams">Back to Exam Hall</Link></p>
      <header className="course-head">
        <div>
          <h1>{result.name}</h1>
          <p className="muted">{formatDate(result.finishedAt)}{result.timedOut ? '. Time ran out, so it was submitted for you.' : '.'}</p>
        </div>
      </header>
      {failure && <p className="error" role="alert">{failure}</p>}
      <section className="exam-moment" aria-label="Your result">
      {score !== null
        ? <p className="exam-score exam-result-score" data-testid="exam-score">{score}%</p>
        : <p className="notice" data-testid="exam-pending">Check {pending} written {pending === 1 ? 'answer' : 'answers'} below to see your score.</p>}
      <p className="muted exam-result-score" data-testid="exam-tally">{count('correct')} correct, {count('partial')} partly right, {count('wrong')} wrong out of {result.items.length}. A partly right answer counts as half.</p>
      {toPractice.length > 0 && <p className="exam-result-score" data-testid="exam-practice-next">Practice next: <strong>{toPractice.slice(0, 4).join(', ')}</strong>{toPractice.length > 4 ? `, and ${toPractice.length - 4} more` : ''}</p>}
      {missedIds.length > 0 && <p className="session-actions"><Link className="button primary" to={`/practice/session?mode=exam-retry&exam=${encodeURIComponent(result.id)}`}>Practice your mistakes</Link></p>}
      </section>
      <MissedToCards key={'cards' + result.id} name={result.name} courseId={result.courseId || null}
        missed={result.items.filter((item) => item.result === 'wrong' || item.result === 'partial').map((item) => ({ prompt: item.prompt, answer: item.correctText, explanation: item.explanation }))} />
      <PracticeRetrySchedule key={result.id} questionIds={missedIds} courseId={result.courseId ?? ''} />
      <h2>Your answers</h2>
      <ol className="exam-review">
        {ordered.map((item) => (
          <li key={item.questionId} className="session-card" data-testid="exam-item" data-result={item.result ?? 'pending'}>
            <h3 className="question-prompt card-text">{item.prompt}</h3>
            <p className="flashcard-label">Your answer</p>
            <p className="card-text">{item.answer || 'No answer'}</p>
            <p className="flashcard-label">{item.kind === 'multiple' ? 'Correct answer' : 'Model answer'}</p>
            <p className="card-text">{item.correctText}</p>
            {item.explanation && <><p className="flashcard-label">Why</p><p className="card-text">{item.explanation}</p></>}
            {item.result !== null && item.result !== 'correct' && <WhyWrong source={item.source} topic={item.topic} answer={item.correctText} />}
            {item.source && (item.result === 'correct' || item.result === null || !savedStudySource(item.source)) && <p className="muted file-meta">Source: {savedStudySource(item.source)
              ? <Link to={savedStudySource(item.source)}>{savedStudySourceLabel(item.source)}</Link>
              : item.source}</p>}
            {item.result === null
              ? (
                <div className="session-actions">
                  <button className="button primary" onClick={() => check(item.questionId, 'correct')} aria-label={`I got it right: ${item.prompt}`}>I got it right</button>
                  <button className="button" onClick={() => check(item.questionId, 'partial')} aria-label={`Partly right: ${item.prompt}`}>Partly right</button>
                  <button className="button" onClick={() => check(item.questionId, 'wrong')} aria-label={`I missed it: ${item.prompt}`}>I missed it</button>
                </div>
              )
              : <p className={`practice-verdict ${item.result === 'correct' ? 'good' : item.result}`}><strong>{LABEL[item.result]}</strong></p>}
          </li>
        ))}
      </ol>
      <div className="page-end-actions"><button className="text-button danger-text" onClick={() => setConfirm(true)}>Delete exam</button></div>
      {confirm && (
        <ConfirmDialog
          title="Delete this exam?"
          confirmLabel="Delete exam"
          onCancel={() => setConfirm(false)}
          onConfirm={async () => {
            setConfirm(false);
            await deleteExamResult(result.id);
            if (stillHere.current) navigate('/exams', { replace: true });
          }}
        >
          <p>This removes its score from Exam Hall. Your practice history stays.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
