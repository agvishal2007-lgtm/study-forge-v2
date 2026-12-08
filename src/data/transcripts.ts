import { getDb, notifyChanged } from './db';
import type { Transcript, TranscriptSegment } from './types';

export const listTranscripts = async (): Promise<Transcript[]> => (await getDb()).getAll('transcripts');
export const getTranscript = async (materialId: string) => (await getDb()).get('transcripts', materialId);

/** Saves a transcript. Notes pinned to moments keep their own times, so making it again never moves them. */
export async function saveTranscript(materialId: string, text: string, model: string, segments?: TranscriptSegment[]): Promise<void> {
  const db = await getDb();
  const current = await db.get('transcripts', materialId);
  const updatedAt = Math.max(Date.now(), (current?.updatedAt ?? 0) + 1);
  await db.put('transcripts', { materialId, text, model, ...(segments ? { segments } : {}), createdAt: current?.createdAt ?? updatedAt, updatedAt });
  notifyChanged();
}

export async function correctTranscriptPassage(materialId: string, before: TranscriptSegment, input: string): Promise<void> {
  const text = input.trim();
  if (!text || text.length > 4000) throw new Error('Enter a correction from 1 to 4,000 characters.');
  const tx = (await getDb()).transaction('transcripts', 'readwrite');
  const current = await tx.store.get(materialId);
  const segment = current?.segments?.find(item => item.id === before.id);
  if (!current?.segments || !segment || segment.text !== before.text || segment.startMs !== before.startMs || segment.endMs !== before.endMs) {
    await tx.done;
    throw new Error('The transcript changed. Open the passage again before saving.');
  }
  if (text === segment.text) { await tx.done; return; }
  const segments = current.segments.map(item => item.id === segment.id
    ? { ...item, text, originalText: item.originalText ?? item.text } : item);
  await tx.store.put({ ...current, segments, text: segments.map(item => item.text).join(' '),
    updatedAt: Math.max(Date.now(), current.updatedAt + 1) });
  await tx.done;
  notifyChanged();
}

export async function deleteTranscript(materialId: string): Promise<void> {
  await (await getDb()).delete('transcripts', materialId);
  notifyChanged();
}
