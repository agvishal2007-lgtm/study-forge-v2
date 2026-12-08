import { readBlob } from './blobs';
import { kindOf } from './format';
import { readPlainText } from './pasteFiles';
import { getMaterial } from './store';
import { getTranscript } from './transcripts';
import type { Material } from './types';

const readable = /\.(?:txt|md|markdown|csv|tsv|rtf|pdf|docx|xlsx|pptx)$/iu;

export interface MaterialStudySource {
  id: string;
  title: string;
  body: string;
  courseId: string | null;
  topicId: string | null;
  materialId: string;
  updatedAt: number;
  studySourceKind: 'transcript' | 'slides' | 'file';
  notice?: string;
}

export function canReadStudyFile(material: Pick<Material, 'name' | 'mimeType'>): boolean {
  const kind = kindOf(material);
  return kind !== 'audio' && kind !== 'video' &&
    (readable.test(material.name) || material.mimeType === 'application/pdf' || material.mimeType === 'text/plain');
}

export function materialStudyPath(id: string, transcript = false): string {
  return '/cards/import?' + new URLSearchParams({
    reading: '1',
    material: id,
    ...(transcript ? { transcript: '1' } : {}),
  }).toString();
}

export const readStudyFile = (blob: Blob, material: Pick<Material, 'name' | 'mimeType'>) =>
  readPlainText(new File([blob], material.name, { type: material.mimeType }));

/** A selected Library input; never fetches a website, writes to the Library, or transcribes media. */
export async function getMaterialStudySource(materialId: string, useTranscript: boolean): Promise<MaterialStudySource> {
  const material = await getMaterial(materialId);
  if (!material || material.status === 'trashed' || material.kind !== 'upload') {
    throw new Error('This Library source is no longer available. Open a saved file from Library.');
  }
  const base = {
    id: material.id, materialId: material.id, title: material.name,
    courseId: material.courseId, topicId: material.topicId,
    updatedAt: material.updatedAt ?? material.createdAt,
  };
  const kind = kindOf(material);
  if (useTranscript) {
    if (kind !== 'audio' && kind !== 'video') throw new Error('This file is not a recording.');
    const transcript = await getTranscript(material.id);
    if (!transcript?.text.trim()) throw new Error('Open this recording and make a transcript first. No audio was transcribed here.');
    // Preserve pause boundaries as separate paragraphs without inserting invented headings or answers.
    const passages = transcript.segments?.map((segment) => segment.text.trim()).filter(Boolean);
    return { ...base, body: passages?.length ? passages.join('\n\n') : transcript.text,
      updatedAt: Math.max(base.updatedAt, transcript.updatedAt), studySourceKind: 'transcript',
      notice: 'This uses the saved transcript. Check uncertain words or names against the recording before saving.' };
  }
  if (!canReadStudyFile(material)) throw new Error('This file type is not a readable study source. Try a text file, PDF, DOCX, XLSX, PPTX, or a saved transcript.');
  const blob = await readBlob(material.id);
  if (!blob) throw new Error('Open this file in Library and restore a copy to this device before making study materials.');
  const body = (await readStudyFile(blob, material)).trim();
  if (!body) throw new Error(kind === 'slides'
    ? 'No readable text was found in these slides. Use editable slide text, speaker notes, or paste the words you want to study.'
    : 'No readable text was found. For scanned pages, paste a passage or open a text-based copy.');
  return { ...base, body, studySourceKind: kind === 'slides' ? 'slides' : 'file',
    notice: kind === 'slides' ? 'Includes editable slide text and speaker notes, not words only visible in images.' :
      kind === 'pdf' ? 'Uses the PDF text layer. Words only visible in scanned pages or images are not included here.' : undefined };
}
