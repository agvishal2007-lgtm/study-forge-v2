import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AddFiles } from '../components/AddFiles';
import { useSchoolWords } from '../data/schoolLevel';
import { listCourses } from '../data/store';
import { useLive } from '../data/useLive';

export function PhoneImportPage() {
  const words = useSchoolWords();
  const { data: courses, error } = useLive(listCourses, []);
  const [picked, setPicked] = useState('');
  const course = courses?.find((item) => item.id === picked);
  // Never silently drop a file into the Library if the selected class stopped being available.
  const destinationAvailable = Boolean(courses) && (!picked || Boolean(course));

  return (
    <div className="page phone-import">
      <h1>Import from Files</h1>
      <p>In Mail, Safari, or another app, open the file and tap <strong>Share → Save to Files</strong>. Open Study Forge from your Home Screen, then choose the file below.</p>
      <div className="phone-import-target">
        <label htmlFor="phone-folder">Save to</label>
        <select id="phone-folder" value={picked} disabled={!courses} onChange={(event) => setPicked(event.target.value)}>
          <option value="">Library (no {words.course})</option>
          {courses?.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
        </select>
      </div>
      {error && <p role="alert">Study Forge couldn't load your folders. Reopen this page and try again.</p>}
      {courses && !destinationAvailable && <p role="status">That folder is no longer available. Choose another destination.</p>}
      {destinationAvailable && <AddFiles courseId={course?.id ?? null} deviceOnly buttonLabel="Choose files" />}
      <details>
        <summary>What files can I bring in?</summary>
        <p>Choose one or several files: PDFs, Word documents, Excel sheets, PowerPoint slides, images, text files, MP3s, MP4s, and more.</p>
        <p>Study Forge can read modern Office files (.docx, .xlsx, .pptx) and play media your browser supports. If a file can't be previewed, you can still save and download the original. Only Upload Syllabus looks for syllabus deadlines.</p>
      </details>
      <p className="muted">This adds a copy using your current Study Forge space. It doesn’t change or delete the original in Files.</p>
      {course ? (
        <p><Link to={`/courses/${encodeURIComponent(course.id)}`}>Open {course.name}</Link> · <Link to={`/planner?course=${encodeURIComponent(course.id)}&syllabus=1`}>Upload Syllabus</Link></p>
      ) : null}
      <p className="session-actions">{!course && <Link className="button" to="/library">Open Library</Link>}<Link className="button" to="/settings/install">Install and sharing guide</Link></p>
    </div>
  );
}
