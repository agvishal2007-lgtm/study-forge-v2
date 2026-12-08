import { readBlob } from './blobs';
import { getDb } from './db';
import { hashFile, storeMaterial } from './store';
import type { Material } from './types';

/** Keep a readable or scanned source PDF, not a new file made from the extracted text. */
export async function verifiedRubricPdf(file: File): Promise<File> {
  const header = await file.slice(0, 1024).text();
  if (!/\.pdf$/iu.test(file.name) || !/%PDF-[0-9]\.[0-9]/u.test(header)) {
    throw new Error('The selected file is not a readable PDF. Choose the original PDF or paste the rubric text.');
  }
  return file.type === 'application/pdf'
    ? file
    : new File([file], file.name, { type: 'application/pdf', lastModified: file.lastModified });
}

export interface RubricPdfSave {
  material: Material;
  created: boolean;
}

/** Reuse the same verified bytes in the same folder; never move or overwrite a previous upload. */
export async function storeAssignmentRubricPdf(file: File, courseId: string | null): Promise<RubricPdfSave> {
  const signal = new AbortController().signal;
  const hash = await hashFile(file, signal, () => {});
  const save = async () => {
    const existing = await (await getDb()).getAllFromIndex('materials', 'hash', hash);
    for (const material of existing) {
      if (material.courseId !== courseId || material.topicId !== null || material.kind !== 'upload'
          || material.status === 'trashed' || material.size !== file.size) continue;
      try {
        const original = await readBlob(material.id);
        if (original?.size === file.size && await hashFile(original, signal, () => {}) === hash) {
          return { material, created: false };
        }
      } catch { /* An unavailable copy cannot replace the chosen file on this device. */ }
    }

    const material = await storeMaterial(file, hash, { courseId, topicId: null }, signal, () => {});
    const stored = await readBlob(material.id);
    if (!stored || stored.size !== file.size || await hashFile(stored, signal, () => {}) !== hash) {
      throw new Error('The stored original did not match the chosen PDF. The file was not linked; no files were removed.');
    }
    return { material, created: true };
  };
  // The lock avoids duplicate writes when two tabs save the same file in the same folder.
  const locks = navigator.locks;
  return locks ? locks.request('study-forge:rubric-pdf:' + (courseId ?? 'unfiled') + ':' + hash, save) : save();
}
