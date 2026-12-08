import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist';
import type { SlideContent } from './pptxReader';
import { readBlob } from './blobs';
import { kindOf } from './format';
import type { Material } from './types';

const MAX_LECTURE_DECK_BYTES = 32 * 1024 * 1024;

export interface LectureSlideDeck {
  kind: 'pdf' | 'slides';
  pageCount: number;
  /** A quick text cue, not a replacement for the original slide design. */
  labels: string[];
}

export function isLectureDeck(material: Material): boolean {
  const kind = kindOf(material);
  return material.kind === 'upload' && material.status === 'active' && (kind === 'pdf' || kind === 'slides');
}

/** Read only the saved device copy; selecting a deck never downloads a remote resource. */
export async function readLectureSlideDeck(material: Material): Promise<LectureSlideDeck> {
  if (!isLectureDeck(material)) throw new Error('Choose a PDF or PowerPoint saved in this class.');
  if (material.size > MAX_LECTURE_DECK_BYTES) throw new Error('This deck is large. Open the original to read it.');
  const blob = await readBlob(material.id);
  if (blob && blob.size > MAX_LECTURE_DECK_BYTES) throw new Error('This deck is large. Open the original to read it.');
  if (!blob) throw new Error('This file is not on this device. Open it from Library and restore a local copy before marking slides.');
  if (kindOf(material) === 'slides') {
    const { readPresentation } = await import('./pptxReader');
    const slides = await readPresentation(blob, { includeImages: false });
    if (!slides.length) throw new Error('This PowerPoint has no readable slides.');
    return {
      kind: 'slides', pageCount: slides.length,
      labels: slides.map(slide => (slide.title || slide.paragraphs[0] || '').slice(0, 180)),
    };
  }
  const task = await openLecturePdf(blob);
  try {
    const doc = await task.promise;
    return { kind: 'pdf', pageCount: doc.numPages, labels: [] };
  } finally {
    await task.destroy();
  }
}


async function openLecturePdf(blob: Blob): Promise<PDFDocumentLoadingTask> {
  const [pdf, worker] = await Promise.all([
    import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  if (!pdf.GlobalWorkerOptions.workerSrc) pdf.GlobalWorkerOptions.workerSrc = worker.default;
  return pdf.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) });
}

export type LectureSlidePreviewData =
  | { kind: 'pdf'; document: PDFDocumentProxy; close: () => Promise<void> }
  | { kind: 'slides'; slides: SlideContent[]; close: () => Promise<void> };

/** Browser-only preview is optional; large originals stay in the full file viewer. */
export async function openLectureSlidePreview(material: Material): Promise<LectureSlidePreviewData> {
  if (material.status === 'trashed' || material.kind !== 'upload') throw new Error('This deck is no longer available.');
  if (material.size > MAX_LECTURE_DECK_BYTES) throw new Error('This deck is large. Open the original to read this page.');
  const blob = await readBlob(material.id);
  if (!blob || blob.size > MAX_LECTURE_DECK_BYTES) throw new Error(blob ? 'This deck is large. Open the original to read this page.' : 'The deck has no copy on this device yet.');
  if (kindOf(material) === 'slides') {
    const { readPresentation } = await import('./pptxReader');
    return { kind: 'slides', slides: await readPresentation(blob, { includeImages: false }), close: async () => undefined };
  }
  if (kindOf(material) !== 'pdf') throw new Error('This file cannot be previewed as slides.');
  const task = await openLecturePdf(blob);
  try { return { kind: 'pdf', document: await task.promise, close: () => task.destroy() }; }
  catch (error) { await task.destroy().catch(() => undefined); throw error; }
}
