import { useMemo, useState, type ReactNode } from 'react';
import { readPlainText, TEXT_IMPORT_ACCEPT } from '../data/pasteFiles';
import type { PasteResult } from '../data/pasteRules';

/**
 * "Import from a list or file": a box that takes a whole list copied from a chat, a document, a
 * spreadsheet or a review sheet, shows what it found before anything is saved, and saves them
 * together. A file (text, Word, PDF or spreadsheet) can be read into the box instead of pasting.
 */
export function BulkPaste<T>({ noun, plural, example, parse, describe, onAdd, testId, summary, instructions, formatHint, controls, previewAll = false, blocked = false, initialText = '', buttonLabel, describeSkipped, savedSource = false, defaultOpen = false }: {
  noun: string;
  plural: string;
  example: string;
  parse: (text: string) => PasteResult<T>;
  describe: (item: T) => string;
  onAdd: (items: T[]) => Promise<void>;
  testId: string;
  summary?: string;
  instructions?: string;
  formatHint?: string;
  controls?: ReactNode;
  previewAll?: boolean;
  blocked?: boolean;
  initialText?: string;
  buttonLabel?: string;
  describeSkipped?: string;
  savedSource?: boolean;
  defaultOpen?: boolean;
}) {
  const [text, setText] = useState(initialText);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failure, setFailure] = useState('');
  const found = useMemo(() => parse(text), [parse, text]);
  const count = found.items.length;

  const readFile = async (file: File | undefined) => {
    if (!file || busy) return;
    setMessage('');
    setFailure('');
    setBusy(true);
    try {
      const words = await readPlainText(file);
      if (!words.trim()) setFailure(`No words were found in ${file.name}. If it's a scanned page, copy the text out of it and paste it here instead.`);
      else setText(words);
    } catch (problem) {
      setFailure(`${file.name} couldn't be read. ${(problem as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    if (busy || blocked || count === 0) return;
    setBusy(true);
    setFailure('');
    try {
      await onAdd(found.items);
      setMessage(`Added ${count} ${count === 1 ? noun : plural}.`);
      setText('');
    } catch (problem) {
      setFailure(`They weren't all saved, but your text is still here. ${(problem as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="bulk-paste" data-testid={testId} open={defaultOpen}>
      <summary>{summary ?? `Import ${plural} from a list or file`}</summary>
      <p className="muted small">
        {instructions ?? `Copy ${plural} from a chat, your notes, Quizlet, a spreadsheet or a review sheet, and paste them below. You'll see every one before anything is saved.`}
      </p>
      {controls}
      <label>{savedSource ? 'Saved source text' : 'Your list'}
        <textarea
          aria-label={`List of ${plural} to import`}
          value={text}
          disabled={busy}
          readOnly={savedSource}
          rows={8}
          onChange={(event) => { setText(event.target.value); setMessage(''); setFailure(''); }}
          placeholder={example}
        />
      </label>
      {!savedSource && <p className="bulk-file">
        <label className="button quiet">
          Import from a file
          <input type="file" disabled={busy} accept={TEXT_IMPORT_ACCEPT} onChange={(event) => { void readFile(event.target.files?.[0]); event.target.value = ''; }} hidden />
        </label>
        <span className="muted small">Word, PDF, spreadsheet, PowerPoint, or text file</span>
      </p>}
      {text.trim() && (
        <div className="bulk-preview" aria-live="polite">
          <p><strong>{count === 0 ? `No ${plural} found yet.` : `Found ${count} ${count === 1 ? noun : plural}.`}</strong>{count === 0 && (formatHint ?? ' Try one per line, like "Term - meaning", or "Q:" and "A:" lines.')}</p>
          {count > 0 && (
            <ol className="bulk-list">
              {(previewAll ? found.items : found.items.slice(0, 50)).map((item, index) => <li key={index}>{describe(item)}</li>)}
              {!previewAll && count > 50 && <li className="muted">…and {count - 50} more</li>}
            </ol>
          )}
          {found.skipped.length > 0 && (
            <details className="bulk-skipped">
              <summary>{describeSkipped ?? `${found.skipped.length} ${found.skipped.length === 1 ? 'line will' : 'lines will'} be left out`}</summary>
              <ul>{(previewAll ? found.skipped : found.skipped.slice(0, 30)).map((line, index) => <li key={index}>{line}</li>)}</ul>
            </details>
          )}
        </div>
      )}
      {failure && <p className="error" role="alert">{failure}</p>}
      {message && <p className="success-note" role="status">{message}</p>}
      <div className="session-actions">
        <button className="button primary" type="button" disabled={busy || blocked || count === 0} onClick={() => void add()}>
          {busy ? 'Working…' : buttonLabel ?? (count > 0 ? `Add ${count === 1 ? 'this' : `these ${count}`} ${count === 1 ? noun : plural}` : `Add ${plural}`)}
        </button>
      </div>
    </details>
  );
}
