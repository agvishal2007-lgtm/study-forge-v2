import { rtfToText } from './rtfText';

/*
 * Reads a file into plain text for the paste box, keeping its line breaks, since a list of cards
 * or questions is read line by line. Search's own reader flattens lines away, so this is separate.
 */

export const TEXT_IMPORT_ACCEPT = ".txt,.md,.csv,.tsv,.pdf,.docx,.xlsx,.pptx,.rtf,.odt,.ods,.odp,.epub,text/plain";

const MAX_BYTES = 30 * 1024 * 1024;

export async function readPdfStudyPages(file: Blob, throughOffset = Infinity, linkTargets?: Set<string>): Promise<string[]> {
  if (file.size > MAX_BYTES) throw new Error('That file is over 30 MB. Copy the part you need and paste it instead.');
  const [pdfjs, { default: workerUrl }] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const doc = await task.promise;
    const pages: string[] = [];
    let loadedLength = 0;
    for (let number = 1; number <= doc.numPages; number++) {
      const page = await doc.getPage(number);
      const content = await page.getTextContent();
      if (linkTargets) {
        try {
          for (const annotation of await page.getAnnotations()) {
            if (typeof annotation.url === 'string' && /^https:\/\//i.test(annotation.url)) linkTargets.add(annotation.url);
          }
        } catch { /* Unreadable annotations never stop the ordinary text import. */ }
      }
      // Each piece of text says whether a line ends after it; that's what keeps one question per line.
      pages.push(content.items.map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : '')).join(''));
      page.cleanup();
      loadedLength += pages.at(-1)!.length;
      if (loadedLength >= throughOffset) break;
      loadedLength += 2;
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

export async function readPlainText(file: File): Promise<string> {
  if (file.size > MAX_BYTES) throw new Error('That file is over 30 MB. Copy the part you need and paste it instead.');
  const name = file.name.toLowerCase();
  if (name.endsWith('.pdf') || file.type === 'application/pdf') return (await readPdfStudyPages(file)).join('\n\n');
  if (name.endsWith('.docx')) {
    const { default: mammoth } = await import('mammoth/mammoth.browser');
    return (await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })).value;
  }
  if (name.endsWith('.xlsx')) {
    const { default: readXlsxFile } = await import('read-excel-file/browser');
    const sheets = (await readXlsxFile(file)) as unknown as { data: unknown[][] }[];
    // Columns become tabs, which the paste reader treats as front and back.
    return sheets.map((sheet) => sheet.data.map((row) => row.map((cell) => (cell instanceof Date ? cell.toISOString().slice(0, 10) : cell === null ? '' : String(cell))).join('\t')).join('\n')).join('\n');
  }
  if (name.endsWith('.pptx')) {
    const { readPresentation } = await import('./pptxReader');
    const slides = await readPresentation(file, { includeImages: false });
    return slides.map((slide) => {
      // Add no empty slide headings: an image-only presentation must not look like readable input.
      const body = [...slide.paragraphs, ...slide.notes];
      if (!slide.title && !body.length) return '';
      return [slide.title ? '## ' + slide.title : '', ...body].filter(Boolean).join('\n');
    }).filter(Boolean).join('\n\n');
  }
  if (/\.(?:odt|ods|odp|epub)$/u.test(name)) {
    const { readOpenDoc } = await import('./openDocReader');
    const content = await readOpenDoc(file, file.name);
    const lines = (blocks: import('./openDocReader').Block[]) => blocks.map(block =>
      block.kind === 'heading' ? '#'.repeat(Math.max(1, Math.min(6, block.level))) + ' ' + block.text : block.text).join('\n');
    if (content.kind === 'odt') return lines(content.blocks);
    if (content.kind === 'ods') return content.sheets
      .filter(sheet => sheet.rows.some(row => row.some(cell => cell.trim())))
      .map(sheet => ['## ' + sheet.name, ...sheet.rows.map(row => row.join('\t'))].join('\n')).join('\n\n');
    if (content.kind === 'odp') return content.slides
      .filter(slide => slide.paragraphs.length || !/^Slide \d+$/u.test(slide.title))
      .map(slide => ['## ' + slide.title, ...slide.paragraphs].join('\n')).join('\n\n');
    return content.chapters.map(chapter => lines(chapter.blocks)).join('\n\n');
  }
  if (name.endsWith('.rtf')) return rtfToText(await file.text());
  if (name.endsWith('.csv')) {
    return (await file.text()).split(/\r?\n/).map((line) =>
      line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)
        .map((cell) => cell.trim().replace(/^"(.*)"$/, '$1').replaceAll('""', '"')).join('\t'),
    ).join('\n');
  }
  return file.text();
}


/** Syllabus import also finds link targets behind labels in PDF and modern Word files. */
export async function readSyllabusText(file: File): Promise<{ text: string; linkTargets: string[] }> {
  if (file.size > MAX_BYTES) throw new Error('That file is over 30 MB. Copy the part you need and paste it instead.');
  const name = file.name.toLowerCase();
  if (name.endsWith('.pdf') || file.type === 'application/pdf') {
    const links = new Set<string>();
    const text = (await readPdfStudyPages(file, Infinity, links)).join('\n\n');
    return { text, linkTargets: [...links] };
  }
  if (name.endsWith('.docx')) {
    const [{ default: mammoth }, buffer] = await Promise.all([import('mammoth/mammoth.browser'), file.arrayBuffer()]);
    const text = (await mammoth.extractRawText({ arrayBuffer: buffer })).value;
    const result = await mammoth.convertToHtml({ arrayBuffer: buffer }).catch(() => null);
    const linkTargets = [...(result?.value ?? '').matchAll(/href="(https:\/\/[^"]+)"/gi)].map(match => match[1].replace(/&amp;/gi, '&'));
    return { text, linkTargets };
  }
  return { text: await readPlainText(file), linkTargets: [] };
}
