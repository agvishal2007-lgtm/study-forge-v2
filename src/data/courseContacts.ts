import { getDb, notifyChanged } from './db';
import { checkedCourseContact, cleanCourseContacts, MAX_COURSE_CONTACTS, sameCourseContactEmail, sameCourseContactName, type CourseContactDraft, type CourseContact } from './courseContactRules';

export async function writeCourseContact(courseId: string, input: CourseContactDraft | null, existing?: CourseContact): Promise<void> {
  const draft = input && checkedCourseContact(input);
  const tx = (await getDb()).transaction('courses', 'readwrite');
  const course = await tx.store.get(courseId);
  if (!course || course.status !== 'active') throw new Error('Choose an active course to change its contacts.');
  const contacts = cleanCourseContacts(course.contacts);
  const from = existing ? contacts.find(contact => contact.id === existing.id) : undefined;
  if (existing && (!from || from.role !== existing.role || from.name !== existing.name || from.email !== existing.email ||
      from.officeHours !== existing.officeHours || from.location !== existing.location)) {
    throw new Error('This contact changed. Close the editor and reopen it before saving.');
  }
  if (draft && contacts.some(contact => contact.id !== from?.id &&
    (sameCourseContactEmail(contact, draft) || sameCourseContactName(contact, draft)))) {
    throw new Error('A matching contact is already saved. Edit it on the course page if its details changed.');
  }
  if (!from && !draft) return;
  if (draft && !from && contacts.length >= MAX_COURSE_CONTACTS) throw new Error('This course has reached its contact limit.');
  const next = draft
    ? (from ? contacts.map(contact => contact.id === from.id ? { ...draft, id: from.id } : contact) : [...contacts, { ...draft, id: crypto.randomUUID() }])
    : contacts.filter(contact => contact.id !== from?.id);
  await tx.store.put({ ...course, contacts: next, updatedAt: Math.max(Date.now(), course.updatedAt + 1) });
  await tx.done;
  notifyChanged();
}
