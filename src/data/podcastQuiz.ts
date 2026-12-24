/**
 * Questions the podcast asks the listener, built only from the student's own sentences.
 * Grading is a key-word check, so it reports what was mentioned and lets the listener overrule it.
 */
import { basicInflection, questionWords, terms } from './podcastQuestions.ts';
import type { StudyLectureChapter } from './studyLecture.ts';

export type QuizQuestion = { id: string; prompt: string; answer: string; passage: string; blank: boolean };
export type QuizGrade = { result: 'got' | 'partly' | 'missed'; said: string[]; missing: string[] };

const filler = new Set([...questionWords, ...'and or but not no if then also into onto because while which whose its it’s they’re some any each every other more most very just only one two such use used uses using called known make makes made get gets like many much both all out over under between after before during through here'.split(' ')]);
const vague = /^(?:it|this|that|these|those|they|there|he|she|we|you|i|which|what|one|another|each|here|the (?:first|second|last|next|other|same))\b/iu;

function keyWords(text: string, skip = new Set<string>()) {
  return [...new Set(terms(text).filter(word => !filler.has(word) && (word.length > 2 || /\p{N}/u.test(word)))
    .map(basicInflection).filter(word => !skip.has(word)))];
}

function sentences(text: string) {
  return text.split(/\r?\n/u).filter(line => !/^\s*#{1,6}\s/u.test(line)).flatMap(line =>
    line.replace(/^\s*(?:[-*•>]|\d{1,2}[.)])\s+/u, '').replace(/\*\*/gu, '').split(/(?<=[.!?])\s+/u))
    .map(sentence => sentence.trim()).filter(sentence => sentence.length >= 20 && sentence.length <= 300 && !sentence.endsWith('?'));
}

function fromSentence(sentence: string): Omit<QuizQuestion, 'id' | 'passage'> | null {
  const definition = /^([^,.:;()]{3,60}?)\s+(is|are|means|refers to)\s+(.{12,}?)[.!]?$/u.exec(sentence);
  if (definition && !vague.test(definition[1]) && definition[1].split(/\s+/u).length <= 6 && keyWords(definition[3]).length >= 2) {
    const [, subject, verb, rest] = definition;
    // Keep acronyms and names capitalised; only lower a leading article.
    const name = subject.replace(/^(?:A|An|The)\b/u, article => article.toLowerCase());
    const prompt = verb === 'means' || verb === 'refers to' ? `What does “${name}” mean?` : `What ${verb} ${name}?`;
    return { prompt, answer: rest, blank: false };
  }
  // Otherwise hide one telling word: a number first, else the longest content word.
  const words = [...sentence.matchAll(/\p{N}[\p{N}.,]*%?|\p{L}[\p{L}’'-]{4,}/gu)]
    .filter(match => !filler.has(match[0].toLowerCase()));
  const pick = words.find(match => /^\p{N}/u.test(match[0]))
    ?? [...words].sort((a, b) => b[0].length - a[0].length)[0];
  if (!pick || keyWords(sentence).length < 3) return null;
  const hidden = pick[0].replace(/[.,]+$/u, '');
  return { prompt: `Fill in the blank: ${sentence.slice(0, pick.index)}_____${sentence.slice(pick.index + hidden.length)}`,
    answer: hidden, blank: true };
}

export function buildQuizQuestions(chapters: readonly Pick<StudyLectureChapter, 'id' | 'source'>[], limit = 3): QuizQuestion[] {
  const each = chapters.map(chapter => {
    // Flashcards and practice sets arrive as question and answer pairs; ask every one of them.
    const pairs = [...chapter.source.trim().matchAll(/^Q: ([^\r\n]+)\r?\nA: ([^\r\n]+)/gmu)];
    if (pairs.length) return pairs.map((pair, index) => ({ id: `${chapter.id}:q${index}`, prompt: pair[1], answer: pair[2], passage: pair[0], blank: false }));
    const made = sentences(chapter.source).flatMap((passage, index) => {
      const question = fromSentence(passage);
      return question ? [{ ...question, id: `${chapter.id}:${index}`, passage }] : [];
    });
    // Definitions make better spoken questions than blanks.
    return made.sort((a, b) => Number(a.blank) - Number(b.blank));
  });
  // Take turns between chapters so a mixed episode covers every source it can.
  const found: QuizQuestion[] = [];
  for (let round = 0; found.length < limit && each.some(list => list.length > round); round++) {
    for (const list of each) if (list[round] && found.length < limit) found.push(list[round]);
  }
  return found;
}

export function gradeQuizAnswer(question: QuizQuestion, said: string): QuizGrade {
  const heard = new Set(terms(said).map(basicInflection));
  const asked = question.blank ? new Set<string>() : new Set(terms(question.prompt).map(basicInflection));
  let wanted = keyWords(question.answer, asked);
  if (!wanted.length) wanted = terms(question.answer).map(basicInflection);
  const found = wanted.filter(word => heard.has(word));
  const share = wanted.length ? found.length / wanted.length : 0;
  return { result: share >= (question.blank ? 1 : 0.6) ? 'got' : share > 0 ? 'partly' : 'missed',
    said: found, missing: wanted.filter(word => !heard.has(word)) };
}

export type QuizCommand = 'next' | 'repeat' | 'skip' | 'had-it' | 'stop';

/** Only whole short phrases are commands, so an answer containing "next" is still an answer. */
export function quizCommand(said: string): QuizCommand | null {
  const phrase = terms(said).join(' ');
  if (/^(?:next|next question|continue|keep going|go on)$/u.test(phrase)) return 'next';
  if (/^(?:repeat|repeat that|repeat the question|say that again|again)$/u.test(phrase)) return 'repeat';
  if (/^(?:skip|pass|i don t know|i dont know|no idea)$/u.test(phrase)) return 'skip';
  if (/^(?:i had it|i got it|i was right|count it)$/u.test(phrase)) return 'had-it';
  if (/^(?:stop|stop talking|stop listening)$/u.test(phrase)) return 'stop';
  return null;
}
