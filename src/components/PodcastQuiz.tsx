import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { gradeQuizAnswer, quizCommand, type QuizGrade, type QuizQuestion } from '../data/podcastQuiz';
import { canListen, hush, listen, micNotice, say } from '../data/podcastVoice';
import styles from './StudyPodcastPlayer.module.css';

/** Mounted only while open, so closing it also stops the voice and the mic. */
export function QuizDisclosure({ label, questions }: { label: string; questions: readonly QuizQuestion[] }) {
  const [open, setOpen] = useState(false);
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{label}</summary>
    {open && <PodcastQuiz questions={questions} />}
  </details>;
}

type Turn = { id: number; question: QuizQuestion; again: boolean };

/** A back-and-forth with the host: it asks, you answer by voice or typing, it responds. */
export function PodcastQuiz({ questions, actions }: { questions: readonly QuizQuestion[]; actions?: ReactNode }) {
  const heading = useId();
  const answerId = useId();
  const fresh = () => questions.map((question, id) => ({ id, question, again: false }));
  const [queue, setQueue] = useState<Turn[]>(fresh);
  const [at, setAt] = useState(0);
  const [answer, setAnswer] = useState('');
  const [grade, setGrade] = useState<QuizGrade | null>(null);
  const [talking, setTalking] = useState(false);
  const [hearing, setHearing] = useState(false);
  const [problem, setProblem] = useState('');
  const stopListening = useRef<() => void>(() => {});
  const turn = queue[at];
  const first = queue.filter(item => !item.again);

  function quiet() {
    stopListening.current();
    hush();
    setHearing(false);
  }
  useEffect(() => () => { stopListening.current(); hush(); }, []);

  function hear(then: (text: string) => void) {
    stopListening.current();
    setHearing(true);
    setProblem('');
    stopListening.current = listen(text => { setHearing(false); then(text); },
      message => { setHearing(false); setTalking(false); setProblem(message); });
  }

  // The mic and voice call back long after the render that set them up, so the voice
  // conversation is handed the list and position instead of reading them from state.
  function ask(list: Turn[], index: number) {
    say(list[index].question.prompt, () => hear(text => heardAnswer(list, index, text)));
  }

  function heardAnswer(list: Turn[], index: number, text: string) {
    const command = quizCommand(text);
    if (command === 'stop') { setTalking(false); return; }
    if (command === 'repeat') { ask(list, index); return; }
    const spoken = command === 'skip' ? '' : text;
    setAnswer(spoken);
    check(list, index, spoken, true);
  }

  // Missed questions come back once, at the end.
  function withRetry(list: Turn[], current: Turn, result: QuizGrade['result']) {
    const rest = list.filter(item => !(item.again && item.question.id === current.question.id && item.id !== current.id));
    return current.again || result === 'got' ? rest : [...rest, { id: questions.length + current.id, question: current.question, again: true }];
  }

  function check(list: Turn[], index: number, text: string, aloud: boolean) {
    quiet();
    const current = list[index];
    const marked = gradeQuizAnswer(current.question, text);
    const updated = withRetry(list, current, marked.result);
    setGrade(marked);
    setQueue(updated);
    if (aloud) say(`${reply(current.question, marked)} Say next to continue.`, () => followUp(updated, index, text));
  }

  function followUp(list: Turn[], index: number, text: string) {
    const current = list[index];
    hear(said => {
      const command = quizCommand(said);
      if (command === 'next') move(list, index + 1, true);
      else if (command === 'had-it') move(withRetry(list, current, 'got'), index + 1, true);
      else if (command === 'repeat') say(reply(current.question, gradeQuizAnswer(current.question, text)), () => followUp(list, index, text));
      else if (command === 'stop') setTalking(false);
      else followUp(list, index, text);
    });
  }

  function move(list: Turn[], index: number, aloud: boolean) {
    quiet();
    setQueue(list);
    setAt(index);
    setAnswer('');
    setGrade(null);
    setProblem('');
    if (!aloud) return;
    if (list[index]) ask(list, index);
    else say('That’s the end of this round. Nice work answering.');
  }

  function restart() {
    quiet();
    setQueue(fresh());
    setAt(0);
    setAnswer('');
    setGrade(null);
    setTalking(false);
  }

  if (!questions.length) return <section className={styles.panel} aria-label="Quiz">
    <p>There aren’t enough full sentences here to quiz you on. Add more written material and try again.</p>
    {actions && <div className={styles.actions}>{actions}</div>}
  </section>;

  const got = first.filter(item => !queue.some(other => other.again && other.question.id === item.question.id)).length;
  return <section className={styles.panel} aria-labelledby={heading} data-testid="podcast-quiz">
    <h4 id={heading}>Your turn</h4>
    {!turn ? <>
      <p role="status">You had {got} of {first.length} on the first try.</p>
      <div className={styles.actions}><button className="button" type="button" onClick={restart}>Quiz me again</button></div>
    </> : <>
      <p className="muted small">Question {at + 1} of {queue.length}{turn.again ? ' · one you missed earlier' : ''}</p>
      <p className={styles.question}>{turn.question.prompt}</p>
      {canListen() && <>
        <div className={styles.actions}>
          {talking
            ? <button className="button" type="button" onClick={() => { quiet(); setTalking(false); }}>Stop talking</button>
            : <button className="button primary" type="button" onClick={() => {
              setTalking(true);
              if (grade) say('Say next to continue.', () => followUp(queue, at, answer));
              else ask(queue, at);
            }}>Talk with the host</button>}
        </div>
        <p className="muted small" role="status">{hearing ? (grade ? 'Listening… say “next”, “I had it”, or “repeat”.' : 'Listening… answer, or say “repeat” or “skip”.') : micNotice}</p>
      </>}
      {problem && <p className="error" role="alert">{problem}</p>}
      {!grade ? <form onSubmit={event => { event.preventDefault(); if (answer.trim()) check(queue, at, answer, talking); }}>
        <label htmlFor={answerId}>Your answer</label>
        <input id={answerId} type="text" maxLength={500} autoComplete="off" value={answer}
          onChange={event => { if (talking) { quiet(); setTalking(false); } setAnswer(event.target.value); }} />
        <div className={styles.actions}>
          <button className="button" type="submit" disabled={!answer.trim()}>Check my answer</button>
          <button className="button quiet" type="button" onClick={() => check(queue, at, '', talking)}>I don’t know</button>
        </div>
      </form> : <div aria-live="polite">
        {answer && <p><strong>You said:</strong> {answer}</p>}
        <p><strong>{verdict[grade.result]}</strong>{grade.result === 'partly' && ` You left out: ${grade.missing.slice(0, 5).join(', ')}.`}</p>
        <p><strong>Your material says:</strong></p>
        <blockquote className={styles.passage}>{turn.question.passage}</blockquote>
        <p className="muted small">This checks key words, not meaning. Compare the passage yourself.</p>
        <div className={styles.actions}>
          <button className="button primary" type="button" onClick={() => move(queue, at + 1, talking)}>{at + 1 < queue.length ? 'Next question' : 'See how I did'}</button>
          {!turn.again && (grade.result === 'got'
            ? <button className="button quiet" type="button" onClick={() => { setGrade({ ...grade, result: 'missed' }); setQueue(withRetry(queue, turn, 'missed')); }}>Ask me this again</button>
            : <button className="button quiet" type="button" onClick={() => { setGrade({ ...grade, result: 'got' }); setQueue(withRetry(queue, turn, 'got')); }}>I had it</button>)}
        </div>
      </div>}
    </>}
    {actions && <div className={styles.actions}>{actions}</div>}
  </section>;
}

const verdict = { got: 'You got the key words.', partly: 'Partly there.', missed: 'Not yet.' };

function reply(question: QuizQuestion, grade: QuizGrade) {
  if (grade.result === 'got') return 'Yes, you got the key words.';
  const answer = question.blank ? `The missing word is ${question.answer}.` : `Your material says: ${question.answer}.`;
  return `${verdict[grade.result]} ${answer}`;
}
