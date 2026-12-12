import { readBlob } from './blobs';
import { kindOf, olderOfficeAdvice } from './format';
import { getDb } from './db';
import { readPlainText } from './pasteFiles';
import { getMaterial } from './store';
import { getTranscript } from './transcripts';
import { listNotes } from './notes';
import { headingLabel, isMomentNote, lectureSections, lectureSectionStudyText } from './momentRules';
import type { Material, TranscriptSegment } from './types';
import { lectureSectionSource } from './readingCards';

const readableKinds = new Set(['pdf', 'text', 'code', 'word', 'sheet', 'slides', 'opendoc', 'ebook', 'image']);

export interface MaterialStudySource {
  id: string;
  title: string;
  body: string;
  courseId: string | null;
  topicId: string | null;
  materialId: string;
  updatedAt: number;
  studySourceKind: 'transcript' | 'lecture section' | 'slides' | 'file';
  notice?: string;
  sourcePath?: string;
  extraction?: 'indexed-ocr';
  transcriptSegments?: TranscriptSegment[];
}

export function canReadStudyFile(material: Pick<Material, 'name' | 'mimeType'>): boolean {
  const kind = kindOf(material);
  return readableKinds.has(kind) || (kind === 'other' && /^text\//u.test(material.mimeType));
}

export function materialStudyPath(id: string, transcript = false, section?: string, output?: 'notes'): string {
  return '/cards/import?' + new URLSearchParams({
    reading: '1',
    material: id,
    ...(transcript ? { transcript: '1' } : {}),
    ...(section ? { section } : {}),
    ...(output ? { output } : {}),
  }).toString();
}

/** Return only already indexed OCR text. This never starts OCR or downloads a model. */
export async function readIndexedStudyPages(materialId: string): Promise<string[]> {
  const record = await (await getDb()).get('fileText', materialId);
  return record?.status === 'ok' && record.pages.some(page => page.trim()) ? record.pages : [];
}

type StudyFileIdentity = Pick<Material, 'name' | 'mimeType'> & Partial<Pick<Material, 'id'>>;

async function extractStudyFile(blob: Blob, material: StudyFileIdentity): Promise<{ body: string; extraction?: 'indexed-ocr' }> {
  const kind = kindOf(material);
  if (kind !== 'image') {
    const body = await readPlainText(new File([blob], material.name, { type: material.mimeType }));
    // Stay on the original embedded text representation if any PDF text can be read.
    // Embedded text offsets and OCR offsets are separate and must never be intermixed.
    if (kind !== 'pdf' || body.trim()) return { body };
  }
  if (material.id) {
    const pages = await readIndexedStudyPages(material.id);
    if (pages.length) return { body: pages.join('\n\n'), extraction: 'indexed-ocr' };
  }
  return { body: '' };
}

export const readStudyFile = async (blob: Blob, material: StudyFileIdentity) => (await extractStudyFile(blob, material)).body;

/** A selected Library input; never fetches a website, writes to the Library, or transcribes media. */
export async function getMaterialStudySource(materialId: string, useTranscript: boolean, sectionId?: string | null): Promise<MaterialStudySource> {
  return loadMaterialSource(materialId, useTranscript, sectionId, false);
}

/** Pick the right reader automatically. Audio/video use only an existing saved transcript. */
export async function getUnifiedMaterialSource(materialId: string): Promise<MaterialStudySource> {
  return loadMaterialSource(materialId, false, undefined, true);
}

async function loadMaterialSource(materialId: string, useTranscript: boolean, sectionId: string | null | undefined, unified: boolean): Promise<MaterialStudySource> {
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
  if (useTranscript || sectionId || (unified && (kind === 'audio' || kind === 'video'))) {
    if (kind !== 'audio' && kind !== 'video') throw new Error('This file is not a recording.');
    const transcript = await getTranscript(material.id);
    if (sectionId) {
      const notes = (await listNotes()).filter(note => note.materialId === material.id).filter(isMomentNote);
      const section = lectureSections(notes).find(entry => entry.heading.id === sectionId);
      if (!section) throw new Error('This lecture heading no longer exists. Open the recording to choose another section.');
      const sourcePath = lectureSectionSource(material.id, section.heading.id, section.startMs);
      if (!sourcePath) throw new Error('This section has an invalid saved timestamp.');
      const { text, notice } = lectureSectionStudyText(section, notes, transcript?.segments ?? []);
      if (!text) throw new Error('This section has no timed transcript or written notes yet.');
      return { ...base, title: headingLabel(section.heading), body: text, notice,
        updatedAt: notes.reduce((latest, note) => Math.max(latest, note.updatedAt), Math.max(base.updatedAt, transcript?.updatedAt ?? 0)),
        studySourceKind: 'lecture section', sourcePath };
    }
    if (!transcript?.text.trim()) throw new Error('Open this recording and make a transcript first. No audio was transcribed here.');
    // Preserve pause boundaries as separate paragraphs without inserting invented headings or answers.
    const passages = transcript.segments?.map((segment) => segment.text.trim()).filter(Boolean);
    return { ...base, body: unified || !passages?.length ? transcript.text : passages.join('\n\n'),
      ...(unified ? { transcriptSegments: transcript.segments ?? [], sourcePath: `/files/${material.id}?transcript=show` } : {}),
      updatedAt: Math.max(base.updatedAt, transcript.updatedAt), studySourceKind: 'transcript',
      notice: 'This uses the saved transcript. Check uncertain words or names against the recording before saving.' };
  }
  if (!canReadStudyFile(material)) throw new Error(olderOfficeAdvice(material.name) ||
    (unified ? 'Study Forge cannot read study text from this file. Choose a readable copy or paste the relevant text here.' :
      'Study Forge can keep this original, but cannot read study text directly from it. Open a readable copy or paste the relevant text into a note.'));
  const blob = await readBlob(material.id);
  if (!blob) throw new Error('Open this file in Library and restore a copy to this device before making study materials.');
  let extracted: Awaited<ReturnType<typeof extractStudyFile>>;
  try {
    extracted = await extractStudyFile(blob, material);
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : 'This file could not be read.', { cause: error });
  }
  if (!extracted.body.trim()) throw new Error(kind === 'slides' || /\.odp$/iu.test(material.name)
    ? 'No readable text was found in these slides. Use editable slide text, speaker notes, or paste the words you want to study.'
    : kind === 'image' || kind === 'pdf'
      ? 'No readable text was found. Open Search to index the image or scanned PDF on this device, then try again. If recognition cannot read it, paste the words into a note.'
      : 'No readable text was found in this file. Try a readable copy or paste the words into a note.');
  const slides = kind === 'slides' || /\.odp$/iu.test(material.name);
  return { ...base, body: unified ? extracted.body : extracted.body.trim(),
    ...(unified ? { sourcePath: `/files/${material.id}` } : {}),
    extraction: extracted.extraction,
    studySourceKind: slides ? 'slides' : 'file',
    notice: extracted.extraction === 'indexed-ocr' ? 'Uses text recognized on this device. Check quotes and numbers against the original image or page.'
      : slides ? 'Includes editable slide text and any readable speaker notes, not words only visible in images.'
        : kind === 'pdf' ? 'Uses the PDF text layer. Words only visible in scanned pages or images are not included here.'
          : /\.ods$/iu.test(material.name) ? 'Uses saved cell text and sheet names; the document reader limits very large sheets.'
            : undefined };
}
