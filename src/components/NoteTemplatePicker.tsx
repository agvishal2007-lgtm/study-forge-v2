import { useId, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { newNotePath, noteTemplates } from '../data/noteTemplates';
import './NoteTemplatePicker.css';

interface Props {
  courseId?: string | null;
  topicId?: string | null;
  materialId?: string | null;
}

/** Opens an editor draft, not a saved note. Students can skip the picker via New note. */
export function NoteTemplatePicker({ courseId, topicId, materialId }: Props) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const navigate = useNavigate();
  return (
    <>
      <button ref={trigger} className="button" type="button" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>Note templates</button>
      <dialog ref={dialog} className="dialog note-template-dialog" aria-labelledby={titleId} onClose={() => trigger.current?.focus()}>
        <header className="note-template-head">
          <h2 id={titleId}>Choose a note template</h2>
          <button className="button" type="button" autoFocus onClick={() => dialog.current?.close()}>Close</button>
        </header>
        <p className="muted">Pick a starting point. You can change any heading, and nothing is saved until you edit the note.</p>
        <ul className="note-template-list">
          {noteTemplates.map((template) => (
            <li key={template.id}>
              <button type="button" className="button note-template-option" aria-describedby={`${titleId}-${template.id}`} onClick={() => {
                dialog.current?.close();
                navigate(newNotePath({ courseId, topicId, materialId, template }), { state: { newNote: true } });
              }}>{template.label}</button>
              <p id={`${titleId}-${template.id}`} className="muted">
                {template.description}{template.headings.length > 0 && <span className="note-template-outline">{template.headings.join(' · ')}</span>}
              </p>
            </li>
          ))}
        </ul>
      </dialog>
    </>
  );
}
