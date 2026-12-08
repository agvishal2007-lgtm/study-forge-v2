import { getDb, notifyChanged } from './db';
import { RETRY_KEY, retryDate, validRetry, type RetryDelay, type ScheduledRetry } from './practiceRetryRules';

export async function listPracticeRetries(): Promise<ScheduledRetry[]> {
  const db = await getDb();
  const range = IDBKeyRange.bound(RETRY_KEY, `${RETRY_KEY}\uffff`);
  return (await db.getAll('studyState', range)).flatMap((record) => {
    const scheduled = validRetry(record);
    return scheduled ? [scheduled] : [];
  }).sort((a, b) => a.dueAt - b.dueAt || a.questionId.localeCompare(b.questionId));
}

/** One synced record per question, so independent retries don't replace each other. */
export async function schedulePracticeRetries(questionIds: readonly string[], delay: RetryDelay): Promise<number> {
  const tx = (await getDb()).transaction(['studyState', 'practiceQuestions'], 'readwrite');
  const queue = tx.objectStore('studyState');
  const questions = tx.objectStore('practiceQuestions');
  const now = Date.now();
  const dueAt = retryDate(now, delay);
  let added = 0;
  for (const questionId of new Set(questionIds)) {
    if (!(await questions.getKey(questionId))) continue;
    const id = RETRY_KEY + questionId;
    const previous = await queue.get(id);
    await queue.put({ id, value: dueAt, updatedAt: Math.max(now, (previous?.updatedAt ?? 0) + 1) });
    added++;
  }
  await tx.done;
  if (added) notifyChanged();
  return added;
}

export async function unschedulePracticeRetry(questionId: string): Promise<void> {
  await (await getDb()).delete('studyState', RETRY_KEY + questionId);
  notifyChanged();
}
