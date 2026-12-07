import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BulkPaste } from '../components/BulkPaste';
import { importSyllabusItems } from '../data/planner';
import { parseSyllabus } from '../data/syllabusRules';
import type { Course, PlannerItem } from '../data/types';

export function SyllabusImport({ courses, items, initialCourse }: {
  courses: Course[];
  items: PlannerItem[];
  initialCourse: string;
}) {
  const [chosen, setChosen] = useState<string>();
  const [year, setYear] = useState('');
  const selected = chosen ?? initialCourse;
  const courseId = courses.some((course) => course.id === selected) ? selected : '';

  return (
    <BulkPaste
      noun="deadline"
      plural="deadlines"
      testId="syllabus-import"
      summary="Import deadlines from a syllabus"
      instructions="Paste the deadline list or choose a file. Use one deadline per line or spreadsheet row. Check all dates before adding them to Planner."
      formatHint=" Use a line like “Midterm — March 15, 2027.” Enter a year for dates without one."
      example={'Chapter 3 reading — Feb 8, 2027\nMidterm exam — 2027-03-15\nFinal project | 2027-05-04 | 100'}
      parse={(text) => parseSyllabus(text, year, items.filter((item) => item.courseId === courseId))}
      describe={(item) => `${item.title} · ${item.dueDate} · ${item.type}${item.points === null ? '' : ` · ${item.points} points`}`}
      onAdd={(rows) => importSyllabusItems(courseId, rows)}
      previewAll
      blocked={!courseId}
      controls={
        <div className="inline-form">
          {courses.length ? (
            <label>Add deadlines to
              <select aria-label="Add deadlines to" value={courseId} onChange={(event) => setChosen(event.target.value)}>
                <option value="">Choose a course</option>
                {courses.map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
              </select>
            </label>
          ) : <p><Link to="/courses">Add a course</Link> to save these deadlines.</p>}
          <label>Year for dates without one
            <input inputMode="numeric" maxLength={4} placeholder="2027" value={year} onChange={(event) => setYear(event.target.value.trim())} />
          </label>
        </div>
      }
    />
  );
}
