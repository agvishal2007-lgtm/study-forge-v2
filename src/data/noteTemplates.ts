export interface NoteTemplate {
  id: string;
  label: string;
  description: string;
  headings: readonly string[];
}

export const noteTemplates = [
  { id: 'blank', label: 'Blank note', description: 'Start with a clean page and use your own structure.', headings: [] },
  { id: 'lecture', label: 'Quick lecture', description: 'Catch the main points now and flag anything to revisit later.', headings: ['Main ideas', 'Examples worth keeping', 'Questions to revisit'] },
  { id: 'cornell', label: 'Cornell notes', description: 'Write the details, then add cues you can quiz yourself with.', headings: ['Notes', 'Recall cues and questions', 'Summary in my own words'] },
  { id: 'worked-example', label: 'Worked examples', description: 'Follow a solution, explain each step, and try it on your own.', headings: ['Problem or question', 'Steps and why they work', 'Common mistakes', 'Try it without looking'] },
  { id: 'reading', label: 'Reading and evidence', description: 'Record a claim and keep the passage and location that support it.', headings: ['Source and main claim', 'Evidence and page or section', 'My interpretation', 'Open questions'] },
  { id: 'lab', label: 'Lab observations', description: 'Separate what you saw from what you think it means.', headings: ['Question and prediction', 'Method and materials', 'Observations and measurements', 'What the results suggest', 'Limitations and next steps'] },
  { id: 'discussion', label: 'Discussion prep', description: 'Bring a point, an example, and a question to class.', headings: ['Point I want to make', 'Example or supporting evidence', 'Another perspective', 'Question for the group'] },
  { id: 'visually-organized', label: 'Connections and contrasts', description: 'Organize by how ideas relate rather than by the order they were presented.', headings: ['Ideas to compare', 'What they have in common', 'Where they differ', 'Connections and examples'] },
] as const satisfies readonly NoteTemplate[];

export function findNoteTemplate(id: string | null): NoteTemplate | undefined {
  return noteTemplates.find((template) => template.id === id);
}

export function noteTemplateBody(template?: NoteTemplate): string {
  return template?.headings.map((heading) => `## ${heading}\n\n`).join('\n') ?? '';
}

/** Only the structure is put in the URL, never any student note text. */
export function newNotePath(options: {
  courseId?: string | null;
  topicId?: string | null;
  materialId?: string | null;
  template?: NoteTemplate;
}): string {
  const params = new URLSearchParams();
  if (options.courseId) params.set('course', options.courseId);
  if (options.topicId) params.set('topic', options.topicId);
  if (options.materialId) params.set('file', options.materialId);
  if (options.template?.headings.length) params.set('template', options.template.id);
  const query = params.toString();
  return `/notes/${crypto.randomUUID()}${query ? `?${query}` : ''}`;
}
