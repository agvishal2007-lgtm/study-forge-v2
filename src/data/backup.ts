import { cleanCourseContacts } from './courseContactRules';
import { lectureSectionSource, savedFileSource, savedLectureSectionSource, savedTranscriptSource, studySource } from './readingCards';
import { downloadZip } from 'client-zip';
import { readBlob, SaveCancelled } from './blobs';
import { getDb, notifyChanged } from './db';
import { validLectureSlide } from './lectureSlides';
import { isLectureMark } from './momentRules';
import { noteLabel } from './notes';
import { listUnfinished } from './recordings';
import { findByHash, getStorageStatus, hashFile, storeMaterial } from './store';
import { LINK_CATEGORIES, type LinkCategory } from './linkRules';
import {
  CALENDAR_KINDS, PLAN_PRIORITIES, type CalendarEvent, type StudyDay, type StudyTime, type ResourceLink, type GradeCategory, type Transcript, OLD_YELLOW, PLANNER_PRIORITIES, PLANNER_STATUSES, PLANNER_TYPES, SPINE_COLORS, type PlannerItem, type ExamResult, type ExamItem, type PracticeAttempt, type PracticeQuestion, type PracticeSet, CONFIDENCE_LEVELS, DIFFICULTY_LEVELS, PRACTICE_KINDS, type CardProgress, type Deck, type Flashcard, CARD_RATINGS,
  type AnswerRecord, type Checkpoint, type CheckpointProgress, type Course, type ExplanationRecord, type GuidedQuestion,
  cleanPlannerRubrics, type KeyPointRating, type Lesson, type Material, type MasteryStatus, type Note, type QuestionKind, type Reteach, type Topic,
} from './types';
import { isValidDate } from './plannerRules';
import { cleanMeetingUrl, withMeetingLink } from './scheduleLinks';
import { assignmentGoogleFile } from './assignmentGoogleFile';
import { NotAZip, readZipEntries, type ZipEntry } from './zipReader';

/**
 * A backup is an ordinary zip file with folders a person can browse, plus a manifest that
 * lets Study Forge rebuild everything. Files are stored uncompressed and passed through
 * piece by piece, so a large backup doesn't have to fit in memory.
 */
const MANIFEST_PATH = 'study-forge-backup.json';
const FORMAT = 'study-forge-backup';
const VERSION = 11;
const LAST_BACKUP_KEY = 'lastBackupAt';

export interface BackupManifest {
  format: typeof FORMAT;
  version: number;
  createdAt: number;
  courses: Course[];
  topics: Topic[];
  notes: Note[];
  materials: (Material & { path: string })[];
  lessons: Lesson[];
  checkpoints: Checkpoint[];
  progress: CheckpointProgress[];
  plannerItems: PlannerItem[];
  decks: Deck[];
  cards: Flashcard[];
  cardProgress: CardProgress[];
  practiceSets: PracticeSet[];
  practiceQuestions: PracticeQuestion[];
  practiceAttempts: PracticeAttempt[];
  examResults: ExamResult[];
  calendarEvents: CalendarEvent[];
  studyDays: StudyDay[];
  studyTime: StudyTime[];
  resourceLinks: ResourceLink[];
  gradeCategories: GradeCategory[];
  transcripts: Transcript[];
}

export class BackupError extends Error {}

export interface BackupSummary {
  /** Courses in use or archived. Courses in Trash are counted apart, so the count matches Courses. */
  courses: number;
  trashedCourses: number;
  topics: number;
  notes: number;
  files: number;
  bytes: number;
  interrupted: number;
  lessons: number;
}

export async function getBackupSummary(): Promise<BackupSummary> {
  const db = await getDb();
  const [courses, topics, notes, materials, unfinished, lessons] = await Promise.all([
    db.getAll('courses'), db.count('topics'), db.count('notes'), db.getAll('materials'), listUnfinished(), db.count('lessons'),
  ]);
  return {
    courses: courses.filter((course) => course.status !== 'trashed').length,
    trashedCourses: courses.filter((course) => course.status === 'trashed').length,
    topics,
    notes,
    files: materials.length,
    bytes: materials.reduce((total, material) => total + material.size, 0),
    interrupted: unfinished.length,
    lessons,
  };
}

export async function getLastBackupAt(): Promise<number | null> {
  const value = await (await getDb()).get('meta', LAST_BACKUP_KEY);
  return typeof value === 'number' ? value : null;
}

/** Makes a name safe as a folder or file name on every computer. */
function safeName(name: string, fallback: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 120);
  return cleaned || fallback;
}

function uniquePaths() {
  const used = new Set<string>();
  return (folder: string, name: string) => {
    const dot = name.lastIndexOf('.');
    const [stem, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
    let candidate = `${folder}/${name}`;
    for (let copy = 2; used.has(candidate.toLowerCase()); copy++) candidate = `${folder}/${stem} (${copy})${extension}`;
    used.add(candidate.toLowerCase());
    return candidate;
  };
}

export interface BackupResult {
  files: number;
  notes: number;
  /** Files with a record that the browser no longer has, so they couldn't be included. */
  missing: string[];
}

const pickerAvailable = () => typeof (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function';

function countBytes(signal: AbortSignal, onProgress: (bytes: number) => void) {
  let total = 0;
  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      if (signal.aborted) {
        controller.error(new DOMException('Cancelled', 'AbortError'));
        return;
      }
      total += chunk.byteLength;
      onProgress(total);
      controller.enqueue(chunk);
    },
  });
}

async function checkBackup(file: Blob, expected: string[]): Promise<void> {
  const entries = await readZipEntries(file);
  const absent = expected.filter((path) => !entries.has(path));
  if (absent.length > 0) throw new BackupError(`The backup is missing ${absent.length} item(s). Create it again.`);
}

/**
 * A large in-memory Response.blob() can fail on a retry even though its source files are safe.
 * Stage only the generated archive on disk when there is no save picker. Nothing is written into
 * the user's file store. Keep the staging file long enough for the browser's download to open it.
 */
const STAGED_BACKUP_TTL = 24 * 60 * 60 * 1000;
async function stagingFolder(): Promise<FileSystemDirectoryHandle | null> {
  try {
    return await (await navigator.storage.getDirectory()).getDirectoryHandle('temporary-backup-downloads', { create: true });
  } catch (error) {
    if (error instanceof DOMException && ['SecurityError', 'NotAllowedError', 'NotSupportedError'].includes(error.name)) return null;
    throw error;
  }
}

async function stagedDownload(dir: FileSystemDirectoryHandle, stream: ReadableStream<Uint8Array>, signal: AbortSignal) {
  // A tab can close before its timer. Clean only this app's stale generated archives, never originals.
  const stale = Date.now() - STAGED_BACKUP_TTL;
  for await (const name of dir.keys()) {
    const savedAt = /^backup-(\d+)-[a-f0-9-]{36}\.zip$/u.exec(name)?.[1];
    if (savedAt && Number(savedAt) < stale) await dir.removeEntry(name).catch(() => undefined);
  }
  signal.throwIfAborted();
  const key = `backup-${Date.now()}-${crypto.randomUUID()}.zip`;
  const clear = () => dir.removeEntry(key).catch(() => undefined);
  try {
    const file = await dir.getFileHandle(key, { create: true });
    await stream.pipeTo(await file.createWritable(), { signal });
    signal.throwIfAborted();
    return { blob: await file.getFile(), clear };
  } catch (error) {
    await clear();
    throw error;
  }
}

/** Creates the backup. Before anything happens, the student picks where it goes, if the browser allows it. */
export async function createBackup(signal: AbortSignal, onProgress: (bytes: number, total: number) => void): Promise<BackupResult> {
  const name = `Study Forge backup ${new Date().toISOString().slice(0, 10)}.zip`;
  type Picker = (options: unknown) => Promise<FileSystemFileHandle>;
  const handle = pickerAvailable()
    ? await (window as unknown as { showSaveFilePicker: Picker }).showSaveFilePicker({
      suggestedName: name,
      types: [{ description: 'Zip file', accept: { 'application/zip': ['.zip'] } }],
    })
    : null;

  const db = await getDb();
  const [courses, topics, notes, materials, lessons, checkpoints, progress, plannerItems, decks, cards, cardProgress, practiceSets, practiceQuestions, practiceAttempts, examResults, calendarEvents, studyDays, studyTime, resourceLinks, gradeCategories, transcripts] = await Promise.all([
    db.getAll('courses'), db.getAll('topics'), db.getAll('notes'), db.getAll('materials'),
    db.getAll('lessons'), db.getAll('checkpoints'), db.getAll('checkpointProgress'), db.getAll('plannerItems'),
    db.getAll('decks'), db.getAll('cards'), db.getAll('cardProgress'),
    db.getAll('practiceSets'), db.getAll('practiceQuestions'), db.getAll('practiceAttempts'), db.getAll('examResults'), db.getAll('calendarEvents'), db.getAll('studyDays'), db.getAll('studyTime'), db.getAll('resourceLinks'), db.getAll('gradeCategories'), db.getAll('transcripts'),
  ]);
  const courseFolder = (courseId: string | null, topicId: string | null) => {
    const course = courses.find((candidate) => candidate.id === courseId);
    const topic = topics.find((candidate) => candidate.id === topicId);
    return [course ? safeName(course.name, 'Course') : 'No course', ...(topic ? [safeName(topic.name, 'Topic')] : [])].join('/');
  };

  const pathFor = uniquePaths();
  const missing: string[] = [];
  const included: { material: BackupManifest['materials'][number]; blob: Blob }[] = [];
  const savedLinks: BackupManifest['materials'] = [];
  for (const material of materials) {
    if (material.kind === 'link') {
      // A saved link has no bytes to put in the zip, but the link itself is still backed up.
      savedLinks.push({ ...material, path: '' });
      continue;
    }
    const blob = await readBlob(material.id);
    if (!blob) {
      missing.push(material.name);
      continue;
    }
    const path = pathFor(`Files/${courseFolder(material.courseId, material.topicId)}`, safeName(material.name, 'File'));
    included.push({ material: { ...material, path }, blob });
  }

  const manifest: BackupManifest = {
    format: FORMAT,
    version: VERSION,
    createdAt: Date.now(),
    courses,
    topics,
    notes,
    materials: [...included.map(({ material }) => material), ...savedLinks],
    lessons,
    checkpoints,
    progress,
    plannerItems,
    decks,
    cards,
    cardProgress,
    practiceSets,
    practiceQuestions,
    practiceAttempts,
    examResults,
    calendarEvents,
    studyDays,
    studyTime,
    resourceLinks,
    gradeCategories,
    transcripts,
  };
  const noteFiles = notes.map((note) => ({
    name: pathFor(`Notes/${courseFolder(note.courseId, note.topicId)}`, `${safeName(noteLabel(note), 'Note')}.txt`),
    input: `${note.title ? `${note.title}\n\n` : ''}${note.body}\n`,
    lastModified: new Date(note.updatedAt),
  }));
  const fileEntries = included.map(({ material, blob }) => ({
    name: material.path,
    input: blob,
    lastModified: new Date(material.createdAt),
  }));
  const expected = [MANIFEST_PATH, ...included.map(({ material }) => material.path), ...noteFiles.map((note) => note.name)];

  const total = included.reduce((sum, { material }) => sum + material.size, 0);
  const zip = downloadZip([
    { name: MANIFEST_PATH, input: JSON.stringify(manifest), lastModified: new Date(manifest.createdAt) },
    ...noteFiles,
    ...fileEntries,
  ]);
  if (!zip.body) throw new BackupError("This browser can't create backup files.");
  const counted = zip.body.pipeThrough(countBytes(signal, (bytes) => onProgress(bytes, total)));

  if (handle) {
    const writable = await handle.createWritable();
    // If this fails or is cancelled, the browser discards the partly written file.
    await counted.pipeTo(writable, { signal });
    await checkBackup(await handle.getFile(), expected);
  } else {
    const disk = typeof navigator.storage?.getDirectory === 'function'
      && typeof FileSystemFileHandle !== 'undefined' && 'createWritable' in FileSystemFileHandle.prototype;
    const directory = disk ? await stagingFolder() : null;
    const staged = directory ? await stagedDownload(directory, counted, signal) : null;
    try {
      const blob = staged?.blob ?? await new Response(counted, { headers: { 'Content-Type': 'application/zip' } }).blob();
      await checkBackup(blob, expected);
      signal.throwIfAborted();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      link.click();
      setTimeout(() => {
        URL.revokeObjectURL(url);
        void staged?.clear();
      }, 60_000);
    } catch (error) {
      await staged?.clear();
      throw error;
    }
  }

  await db.put('meta', manifest.createdAt, LAST_BACKUP_KEY);
  notifyChanged();
  return { files: included.length, notes: notes.length, missing };
}

// A backup file can come from anywhere, so nothing in it is trusted until it's been checked.
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string';
const isTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const isOptionalId = (value: unknown): value is string | null => value === null || typeof value === 'string';

function cleanCourse(raw: unknown): Course | null {
  if (!isObject(raw) || !isText(raw.id) || !raw.id || !isText(raw.name) || !isTime(raw.createdAt)) return null;
  const color = isText(raw.color) && /^#[0-9a-f]{6}$/i.test(raw.color) && raw.color !== OLD_YELLOW ? raw.color : SPINE_COLORS[0];
  const status = raw.status === 'archived' || raw.status === 'trashed' ? raw.status : 'active';
  const defaultMeetingUrl = isText(raw.defaultMeetingUrl) ? cleanMeetingUrl(raw.defaultMeetingUrl) : '';
  return {
    id: raw.id, name: raw.name, code: isText(raw.code) ? raw.code : '', color,
    term: isText(raw.term) ? raw.term : '',
    ...(defaultMeetingUrl ? { defaultMeetingUrl } : {}),
    ...(Array.isArray(raw.contacts) ? { contacts: cleanCourseContacts(raw.contacts) } : {}),
    position: typeof raw.position === 'number' && Number.isFinite(raw.position) ? raw.position : 0,
    status, statusAt: isTime(raw.statusAt) ? raw.statusAt : raw.createdAt,
    createdAt: raw.createdAt, updatedAt: isTime(raw.updatedAt) ? raw.updatedAt : raw.createdAt,
  };
}

function cleanTopic(raw: unknown): Topic | null {
  if (!isObject(raw) || !isText(raw.id) || !raw.id || !isText(raw.courseId) || !isText(raw.name) || !isTime(raw.createdAt)) return null;
  const status = raw.status === 'archived' || raw.status === 'trashed' ? raw.status : 'active';
  return {
    id: raw.id, courseId: raw.courseId, name: raw.name,
    heading: isText(raw.heading) ? raw.heading : '',
    position: typeof raw.position === 'number' && Number.isFinite(raw.position) ? raw.position : 0,
    status, statusAt: isTime(raw.statusAt) ? raw.statusAt : raw.createdAt,
    createdAt: raw.createdAt, updatedAt: isTime(raw.updatedAt) ? raw.updatedAt : raw.createdAt,
  };
}

function cleanNote(raw: unknown): Note | null {
  if (!isObject(raw) || !isText(raw.id) || !raw.id || !isText(raw.title) || !isText(raw.body)) return null;
  if (!isOptionalId(raw.courseId) || !isOptionalId(raw.topicId) || !isOptionalId(raw.materialId)) return null;
  if (!isTime(raw.createdAt) || !isTime(raw.updatedAt)) return null;
  return { id: raw.id, title: raw.title, body: raw.body, courseId: raw.courseId, topicId: raw.topicId, materialId: raw.materialId, createdAt: raw.createdAt, updatedAt: raw.updatedAt,
    ...(raw.noteKind === 'topic-excerpts' ? { noteKind: 'topic-excerpts' } : {}),
    ...(isTime(raw.atMs) ? { atMs: raw.atMs, quote: isText(raw.quote) ? raw.quote : '', segmentId: isText(raw.segmentId) ? raw.segmentId : null,
      ...(isLectureMark(raw.lectureMark) ? { lectureMark: raw.lectureMark } : {}),
      ...(validLectureSlide(raw.lectureSlide) ? { lectureSlide: raw.lectureSlide } : {}),
      ...(raw.lectureReviewed === true ? { lectureReviewed: true } : {}),
    } : {}),
    ...(typeof raw.page === 'number' && Number.isSafeInteger(raw.page) && raw.page > 0 ? { page: raw.page } : {}),
  };
}

function cleanMaterial(raw: unknown): BackupManifest['materials'][number] | null {
  if (!isObject(raw) || !isText(raw.id) || !raw.id || !isText(raw.name) || !isText(raw.path) || !isText(raw.mimeType)) return null;
  const kind = raw.kind === 'link' ? 'link' : 'upload';
  // A link has no bytes, so it has no checksum and no size; an upload must have both.
  if (kind === 'upload' && (!isText(raw.hash) || !/^[0-9a-f]{64}$/.test(raw.hash) || !isTime(raw.size))) return null;
  if (kind === 'link' && (!isText(raw.url) || !/^https?:\/\//i.test(raw.url))) return null;
  if (!isTime(raw.createdAt)) return null;
  if (!isOptionalId(raw.courseId) || !isOptionalId(raw.topicId)) return null;
  const status = raw.status === 'archived' || raw.status === 'trashed' ? raw.status : 'active';
  const category = LINK_CATEGORIES.includes(raw.category as LinkCategory) ? (raw.category as LinkCategory) : 'other';
  return {
    id: raw.id, name: raw.name, path: raw.path, mimeType: raw.mimeType,
    hash: kind === 'link' ? '' : (raw.hash as string),
    size: kind === 'link' ? 0 : (raw.size as number),
    courseId: raw.courseId, topicId: raw.topicId,
    kind, url: kind === 'link' ? (raw.url as string) : '', category,
    status, statusAt: isTime(raw.statusAt) ? raw.statusAt : raw.createdAt, createdAt: raw.createdAt,
    ...(isTime(raw.pinnedAt) ? { pinnedAt: raw.pinnedAt } : {}),
    ...(isText(raw.shelf) && raw.shelf ? { shelf: raw.shelf } : {}),
  };
}

const isTextList = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText);
const KINDS: QuestionKind[] = ['multiple', 'short', 'recall', 'worked', 'application'];
const STATUSES: MasteryStatus[] = ['not-started', 'learning', 'practicing', 'needs-review', 'mastered'];
const RATINGS: KeyPointRating[] = ['included', 'partly', 'missed'];

function cleanLesson(raw: unknown): Lesson | null {
  if (!isObject(raw) || !isText(raw.id) || !raw.id || !isText(raw.title) || !isOptionalId(raw.courseId) || !isTime(raw.createdAt)) return null;
  return { id: raw.id, title: raw.title, courseId: raw.courseId, label: isText(raw.label) ? raw.label : 'Lesson', order: isTime(raw.order) ? raw.order : raw.createdAt, createdAt: raw.createdAt };
}

function cleanQuestion(raw: unknown): GuidedQuestion | null {
  if (!isObject(raw) || !isText(raw.id) || !raw.id || !isText(raw.prompt) || !KINDS.includes(raw.kind as QuestionKind)) return null;
  const options = isTextList(raw.options) ? raw.options : [];
  const correct = typeof raw.correctOption === 'number' && raw.correctOption >= 0 && raw.correctOption < options.length ? raw.correctOption : null;
  return {
    id: raw.id, kind: raw.kind as QuestionKind, prompt: raw.prompt, options, correctOption: correct,
    accepted: isTextList(raw.accepted) ? raw.accepted : [],
    modelAnswer: isText(raw.modelAnswer) ? raw.modelAnswer : '',
    explanation: isText(raw.explanation) ? raw.explanation : '',
    idea: isText(raw.idea) ? raw.idea : '',
  };
}

function cleanCheckpoint(raw: unknown): Checkpoint | null {
  if (!isObject(raw) || !isText(raw.id) || !raw.id || !isText(raw.lessonId) || !isText(raw.title) || !isTime(raw.createdAt) || !isObject(raw.teaching)) return null;
  const t = raw.teaching;
  const text = (value: unknown) => (isText(value) ? value : '');
  const questions = Array.isArray(raw.questions) ? raw.questions.map(cleanQuestion) : [null];
  if (questions.some((question) => !question)) return null;
  const reteach: Reteach[] = Array.isArray(raw.reteach)
    ? raw.reteach.filter(isObject).map((item) => ({ idea: text(item.idea), explanation: text(item.explanation), example: text(item.example) }))
    : [];
  return {
    id: raw.id, lessonId: raw.lessonId, title: raw.title, order: isTime(raw.order) ? raw.order : raw.createdAt, createdAt: raw.createdAt,
    teaching: {
      intro: text(t.intro), meaning: text(t.meaning), why: text(t.why), example: text(t.example), keyIdea: text(t.keyIdea),
      parts: isTextList(t.parts) ? t.parts : [], walkthrough: isTextList(t.walkthrough) ? t.walkthrough : [],
    },
    questions: questions as GuidedQuestion[],
    explainPrompt: text(raw.explainPrompt),
    keyPoints: isTextList(raw.keyPoints) ? raw.keyPoints : [],
    reteach,
    sourceNote: text(raw.sourceNote),
    materialId: isText(raw.materialId) ? raw.materialId : null,
  };
}

/** Progress returns to the start of its stage, since a saved position can't be trusted from outside. */
function cleanProgress(raw: unknown): CheckpointProgress | null {
  if (!isObject(raw) || !isText(raw.checkpointId) || !raw.checkpointId || !STATUSES.includes(raw.status as MasteryStatus)) return null;
  const answers: AnswerRecord[] = Array.isArray(raw.answers) ? raw.answers.filter(isObject).flatMap((a) => (
    isText(a.attemptId) && isText(a.questionId) && isText(a.answer) && typeof a.correct === 'boolean' && isTime(a.at)
      ? [{ attemptId: a.attemptId, questionId: a.questionId, answer: a.answer, correct: a.correct, method: a.method === 'self-checked' ? 'self-checked' as const : 'automatic' as const, at: a.at }]
      : []
  )) : [];
  const explanations: ExplanationRecord[] = Array.isArray(raw.explanations) ? raw.explanations.filter(isObject).flatMap((e) => (
    isText(e.text) && typeof e.passed === 'boolean' && isTime(e.at) && Array.isArray(e.ratings) && e.ratings.every((r) => RATINGS.includes(r as KeyPointRating))
      ? [{ text: e.text, ratings: e.ratings as KeyPointRating[], passed: e.passed, method: 'self-checked' as const, at: e.at }]
      : []
  )) : [];
  const misses: Record<string, number> = {};
  if (isObject(raw.misses)) for (const [key, value] of Object.entries(raw.misses)) if (isTime(value)) misses[key] = value;
  const status = raw.status as MasteryStatus;
  return {
    checkpointId: raw.checkpointId,
    // Mastery is recalculated by continuing to study, except for a record already marked mastered.
    status,
    teachingFinished: raw.teachingFinished === true,
    teachingSkipped: raw.teachingSkipped === true,
    stage: status === 'mastered' ? { kind: 'mastered' } : { kind: 'teach', step: 0 },
    answers,
    misses,
    reteachCount: isTime(raw.reteachCount) ? raw.reteachCount : 0,
    explanations,
    draft: '',
    lastStudiedAt: isTime(raw.lastStudiedAt) ? raw.lastStudiedAt : 0,
    masteredAt: isTime(raw.masteredAt) ? raw.masteredAt : null,
  };
}

function cleanPlannerItem(raw: unknown): PlannerItem | null {
  if (!isObject(raw) || !isText(raw.id) || !raw.id || !isText(raw.title) || !isOptionalId(raw.courseId) || !isTime(raw.createdAt)) return null;
  const pick = <T extends string>(list: readonly T[], value: unknown, fallback: T): T => (list.includes(value as T) ? value as T : fallback);
  const workUrl = assignmentGoogleFile(raw.googleWorkUrl)?.url;
  return {
    id: raw.id,
    title: raw.title,
    courseId: raw.courseId,
    type: pick(PLANNER_TYPES, raw.type, 'Assignment'),
    dueDate: isText(raw.dueDate) && isValidDate(raw.dueDate) ? raw.dueDate : '',
    dueTime: isText(raw.dueTime) && /^\d{2}:\d{2}$/.test(raw.dueTime) ? raw.dueTime : '',
    status: pick(PLANNER_STATUSES, raw.status, 'Not Started'),
    priority: pick(PLANNER_PRIORITIES, raw.priority, 'Normal'),
    estimateHours: typeof raw.estimateHours === 'number' && Number.isFinite(raw.estimateHours) && raw.estimateHours > 0 ? raw.estimateHours : null,
    points: typeof raw.points === 'number' && Number.isFinite(raw.points) && raw.points >= 0 ? raw.points : null,
    earnedPoints: typeof raw.earnedPoints === 'number' && Number.isFinite(raw.earnedPoints) && raw.earnedPoints >= 0 ? raw.earnedPoints : null,
    categoryId: isOptionalId(raw.categoryId) ? (raw.categoryId as string | null) : null,
    details: isText(raw.details) ? raw.details : '',
    ...(workUrl ? { googleWorkUrl: workUrl } : {}),
    ...(isObject(raw.lectureMoment) && isText(raw.lectureMoment.materialId) && isTime(raw.lectureMoment.atMs)
      ? { lectureMoment: { materialId: raw.lectureMoment.materialId, atMs: raw.lectureMoment.atMs } } : {}),
    ...(Array.isArray(raw.materialIds) ? { materialIds: [...new Set(raw.materialIds.filter((id): id is string => typeof id === 'string' && !!id && id.length <= 256))].slice(0, 200) } : {}),
    ...(raw.rubrics === undefined ? {} : { rubrics: cleanPlannerRubrics(raw.rubrics) }),
    createdAt: raw.createdAt,
    updatedAt: isTime(raw.updatedAt) ? raw.updatedAt : raw.createdAt,
    ...(isText(raw.sourceId) && raw.sourceId ? { sourceId: raw.sourceId } : {}),
  };
}

function cleanCalendarEvent(raw: unknown): CalendarEvent | null {
  if (!isObject(raw) || !isText(raw.id) || !raw.id || !isText(raw.title) || !isOptionalId(raw.courseId) || !isTime(raw.createdAt)) return null;
  if (!isText(raw.date) || !isValidDate(raw.date)) return null;
  const pick = <T extends string>(list: readonly T[], value: unknown, fallback: T): T => (list.includes(value as T) ? value as T : fallback);
  const clock = (value: unknown) => (isText(value) && /^\d{2}:\d{2}$/.test(value) ? value : '');
  const place = isText(raw.location) ? raw.location : '';
  const source = pick(['manual', 'schedule', 'google'] as const, raw.source, 'manual');
  const details = isObject(raw.details) && isObject(raw.details.meeting) && isText(raw.details.meeting.url)
    ? cleanMeetingUrl(raw.details.meeting.url) : '';
  return {
    id: raw.id,
    title: raw.title,
    courseId: raw.courseId,
    kind: pick(CALENDAR_KINDS, raw.kind, 'Event'),
    date: raw.date,
    startTime: clock(raw.startTime),
    endTime: clock(raw.endTime),
    location: place,
    whatToDo: isText(raw.whatToDo) ? raw.whatToDo : '',
    priority: pick(PLAN_PRIORITIES, raw.priority, 'Normal'),
    completed: raw.completed === true,
    seriesId: isText(raw.seriesId) ? raw.seriesId : '',
    plannerItemId: isText(raw.plannerItemId) && raw.plannerItemId ? raw.plannerItemId : null,
    source,
    ...(source !== 'google' && raw.meetingLinkOverride === true ? { meetingLinkOverride: true } : {}),
    ...(source === 'schedule' && typeof raw.section === 'string' && /^[A-Z]?\d{1,3}[A-Z]?$/i.test(raw.section) ? {section:raw.section} : {}),
    ...(source !== 'google' && details ? { details: withMeetingLink(undefined, place, details) } : {}),
    sourceCalendar: isText(raw.sourceCalendar) ? raw.sourceCalendar : '',
    hidden: raw.hidden === true,
    createdAt: raw.createdAt,
    updatedAt: isTime(raw.updatedAt) ? raw.updatedAt : raw.createdAt,
  };
}

function cleanTranscript(raw: unknown): Transcript | null {
  if (!isObject(raw) || !isText(raw.materialId) || !raw.materialId || !isText(raw.text)) return null;
  const segments = Array.isArray(raw.segments) ? raw.segments.flatMap(part => {
    if (!isObject(part) || !isText(part.id) || !part.id || !isText(part.text) || !isTime(part.startMs)
      || !isTime(part.endMs) || part.endMs < part.startMs) return [];
    return [{ id: part.id, text: part.text, startMs: part.startMs, endMs: part.endMs,
      ...(isText(part.originalText) ? { originalText: part.originalText } : {}) }];
  }) : undefined;
  return { materialId: raw.materialId, text: raw.text, ...(segments?.length ? { segments } : {}),
    model: isText(raw.model) ? raw.model : '', createdAt: isTime(raw.createdAt) ? raw.createdAt : Date.now(), updatedAt: isTime(raw.updatedAt) ? raw.updatedAt : 0 };
}

function cleanStudyDay(raw: unknown): StudyDay | null {
  if (!isObject(raw) || !isText(raw.id) || !raw.id || !isText(raw.date) || !isValidDate(raw.date)) return null;
  const amount = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0);
  return { id: raw.id, date: raw.date, cards: amount(raw.cards), lessons: amount(raw.lessons), updatedAt: isTime(raw.updatedAt) ? raw.updatedAt : 0 };
}

function cleanGradeCategory(raw: unknown): GradeCategory | null {
  if (!isObject(raw) || !isText(raw.id) || !raw.id || !isText(raw.courseId) || !isText(raw.name) || !raw.name) return null;
  if (!isTime(raw.createdAt)) return null;
  const number = (value: unknown, fallback: number) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback);
  return {
    id: raw.id, courseId: raw.courseId, name: raw.name,
    weight: number(raw.weight, 0), position: number(raw.position, 0),
    createdAt: raw.createdAt, updatedAt: isTime(raw.updatedAt) ? raw.updatedAt : raw.createdAt,
  };
}

function cleanResourceLink(raw: unknown): ResourceLink | null {
  if (!isObject(raw) || !isText(raw.id) || !raw.id || !isText(raw.resourceId) || !isText(raw.courseId)) return null;
  if (!isOptionalId(raw.topicId) || !isTime(raw.createdAt)) return null;
  return { id: raw.id, resourceId: raw.resourceId, courseId: raw.courseId, topicId: raw.topicId, createdAt: raw.createdAt, updatedAt: isTime(raw.updatedAt) ? raw.updatedAt : raw.createdAt };
}

function cleanStudyTime(raw: unknown): StudyTime | null {
  if (!isObject(raw) || !isText(raw.id) || !raw.id || !isText(raw.date) || !isValidDate(raw.date)) return null;
  const amount = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0);
  const byCourse: Record<string, number> = {};
  if (isObject(raw.byCourse)) {
    for (const [courseId, seconds] of Object.entries(raw.byCourse)) {
      if (courseId && amount(seconds) > 0) byCourse[courseId] = amount(seconds);
    }
  }
  return { id: raw.id, date: raw.date, seconds: amount(raw.seconds), byCourse, updatedAt: isTime(raw.updatedAt) ? raw.updatedAt : 0 };
}

function cleanDeck(raw: unknown): Deck | null {
  if (!isObject(raw) || !isText(raw.id) || !raw.id || !isText(raw.name) || !isOptionalId(raw.courseId) || !isOptionalId(raw.topicId) || !isTime(raw.createdAt)) return null;
  const sourceUrl = studySource(raw.sourceUrl);
  return { id: raw.id, name: raw.name, courseId: raw.courseId, topicId: raw.topicId, ...(sourceUrl ? { sourceUrl } : {}), createdAt: raw.createdAt, updatedAt: isTime(raw.updatedAt) ? raw.updatedAt : raw.createdAt };
}

function cleanCard(raw: unknown): Flashcard | null {
  if (!isObject(raw) || !isText(raw.id) || !raw.id || !isText(raw.deckId) || !raw.deckId || !isText(raw.front) || !isText(raw.back) || !isTime(raw.createdAt)) return null;
  const sourceUrl = studySource(raw.sourceUrl);
  return { id: raw.id, deckId: raw.deckId, front: raw.front, back: raw.back, ...(sourceUrl ? { sourceUrl } : {}), createdAt: raw.createdAt, updatedAt: isTime(raw.updatedAt) ? raw.updatedAt : raw.createdAt };
}

function cleanCardProgress(raw: unknown): CardProgress | null {
  const count = (value: unknown) => (typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0);
  if (!isObject(raw) || !isText(raw.cardId) || !raw.cardId || !isText(raw.dueDate) || !isValidDate(raw.dueDate) || !isTime(raw.lastReviewedAt)) return null;
  if (!CARD_RATINGS.includes(raw.lastRating as CardProgress['lastRating'])) return null;
  return {
    cardId: raw.cardId,
    stage: typeof raw.stage === 'number' && Number.isInteger(raw.stage) ? Math.max(-1, Math.min(raw.stage, 3)) : 0,
    dueDate: raw.dueDate,
    lastRating: raw.lastRating as CardProgress['lastRating'],
    lastReviewedAt: raw.lastReviewedAt,
    reviews: count(raw.reviews),
    lapses: count(raw.lapses),
    updatedAt: isTime(raw.updatedAt) ? raw.updatedAt : raw.lastReviewedAt,
  };
}

function cleanPracticeSet(raw: unknown): PracticeSet | null {
  if (!isObject(raw) || !isText(raw.id) || !raw.id || !isText(raw.name) || !isOptionalId(raw.courseId) || !isOptionalId(raw.topicId) || !isTime(raw.createdAt)) return null;
  return { id: raw.id, name: raw.name, courseId: raw.courseId, topicId: raw.topicId, createdAt: raw.createdAt, updatedAt: isTime(raw.updatedAt) ? raw.updatedAt : raw.createdAt };
}

function cleanPracticeQuestion(raw: unknown): PracticeQuestion | null {
  if (!isObject(raw) || !isText(raw.id) || !raw.id || !isText(raw.setId) || !raw.setId || !isText(raw.prompt) || !isTime(raw.createdAt)) return null;
  if (!PRACTICE_KINDS.includes(raw.kind as PracticeQuestion['kind'])) return null;
  const texts = (value: unknown) => (Array.isArray(value) ? value.filter(isText) : []);
  const options = texts(raw.options);
  const correct = typeof raw.correctOption === 'number' && Number.isInteger(raw.correctOption) && raw.correctOption >= 0 && raw.correctOption < options.length ? raw.correctOption : null;
  if (options.length > 0 && correct === null) return null;
  return {
    id: raw.id, setId: raw.setId, kind: raw.kind as PracticeQuestion['kind'], prompt: raw.prompt, options, correctOption: correct, accepted: texts(raw.accepted),
    modelAnswer: isText(raw.modelAnswer) ? raw.modelAnswer : '', explanation: isText(raw.explanation) ? raw.explanation : '',
    topic: isText(raw.topic) ? raw.topic : '', source: isText(raw.source) ? raw.source : '',
    createdAt: raw.createdAt, updatedAt: isTime(raw.updatedAt) ? raw.updatedAt : raw.createdAt,
  };
}

function cleanPracticeAttempt(raw: unknown): PracticeAttempt | null {
  if (!isObject(raw) || !isText(raw.id) || !raw.id || !isText(raw.questionId) || !isText(raw.setId) || !isTime(raw.at)) return null;
  if (!['correct', 'partial', 'wrong'].includes(raw.result as string)) return null;
  return {
    id: raw.id, questionId: raw.questionId, setId: raw.setId, sessionId: isText(raw.sessionId) ? raw.sessionId : '', answer: isText(raw.answer) ? raw.answer : '',
    result: raw.result as PracticeAttempt['result'], selfChecked: raw.selfChecked === true,
    confidence: CONFIDENCE_LEVELS.includes(raw.confidence as never) ? raw.confidence as PracticeAttempt['confidence'] : null,
    difficulty: DIFFICULTY_LEVELS.includes(raw.difficulty as never) ? raw.difficulty as PracticeAttempt['difficulty'] : null,
    at: raw.at, updatedAt: isTime(raw.updatedAt) ? raw.updatedAt : raw.at,
  };
}

function cleanExamResult(raw: unknown): ExamResult | null {
  if (!isObject(raw) || !isText(raw.id) || !raw.id || !isText(raw.name) || !isOptionalId(raw.courseId) || !isTime(raw.startedAt) || !isTime(raw.finishedAt) || !Array.isArray(raw.items)) return null;
  const text = (value: unknown) => (isText(value) ? value : '');
  const items: ExamItem[] = [];
  for (const entry of raw.items) {
    if (!isObject(entry) || !isText(entry.questionId) || !isText(entry.prompt) || !PRACTICE_KINDS.includes(entry.kind as ExamItem['kind'])) return null;
    items.push({
      questionId: entry.questionId, setId: text(entry.setId), kind: entry.kind as ExamItem['kind'], prompt: entry.prompt, answer: text(entry.answer), correctText: text(entry.correctText),
      explanation: text(entry.explanation), source: text(entry.source), topic: text(entry.topic),
      result: ['correct', 'partial', 'wrong'].includes(entry.result as string) ? entry.result as ExamItem['result'] : null,
    });
  }
  return {
    id: raw.id, name: raw.name, courseId: raw.courseId, durationMinutes: typeof raw.durationMinutes === 'number' && raw.durationMinutes > 0 ? raw.durationMinutes : null,
    startedAt: raw.startedAt, finishedAt: raw.finishedAt, timedOut: raw.timedOut === true, items, updatedAt: isTime(raw.updatedAt) ? raw.updatedAt : raw.finishedAt,
  };
}

function cleanList<T>(raw: unknown, clean: (item: unknown) => T | null): T[] {
  if (!Array.isArray(raw)) throw new BackupError('This backup is damaged, so it can\'t be restored.');
  return raw.map(clean).map((item) => {
    if (!item) throw new BackupError('This backup is damaged, so it can\'t be restored.');
    return item;
  });
}

export interface OpenedBackup {
  manifest: BackupManifest;
  entries: Map<string, ZipEntry>;
  /** Space needed for files this device doesn't already have. */
  neededBytes: number;
  newFiles: number;
  freeBytes: number | null;
}

/** Reads a chosen backup file and describes it. Nothing is changed yet. */
export async function openBackup(file: File): Promise<OpenedBackup> {
  let entries: Map<string, ZipEntry>;
  try {
    entries = await readZipEntries(file);
  } catch (error) {
    if (error instanceof NotAZip) throw new BackupError("This isn't a Study Forge backup. Nothing was changed. Choose the ZIP you downloaded with Create backup.");
    throw error;
  }
  const entry = entries.get(MANIFEST_PATH);
  if (!entry) throw new BackupError("This isn't a Study Forge backup. Nothing was changed. Choose the ZIP you downloaded with Create backup.");
  if (entry.method !== 0) throw new BackupError('Another program changed this backup, so it can\'t be restored. Use the original .zip file.');

  let raw: unknown;
  try {
    raw = JSON.parse(await (await entry.blob()).text());
  } catch {
    throw new BackupError('This backup is damaged, so it can\'t be restored.');
  }
  if (!isObject(raw) || raw.format !== FORMAT) throw new BackupError("This isn't a Study Forge backup. Nothing was changed. Choose the ZIP you downloaded with Create backup.");
  if (typeof raw.version !== 'number' || raw.version > VERSION) throw new BackupError('This backup was made by a newer version of Study Forge. Reload the site, then try again.');
  if (!isTime(raw.createdAt)) throw new BackupError('This backup is damaged, so it can\'t be restored.');

  const manifest: BackupManifest = {
    format: FORMAT,
    version: raw.version,
    createdAt: raw.createdAt,
    courses: cleanList(raw.courses, cleanCourse),
    topics: cleanList(raw.topics, cleanTopic),
    notes: cleanList(raw.notes, cleanNote),
    materials: cleanList(raw.materials, cleanMaterial),
    // Backups made before Guided Study don't have these.
    lessons: raw.lessons === undefined ? [] : cleanList(raw.lessons, cleanLesson),
    checkpoints: raw.checkpoints === undefined ? [] : cleanList(raw.checkpoints, cleanCheckpoint),
    progress: raw.progress === undefined ? [] : cleanList(raw.progress, cleanProgress),
    plannerItems: raw.plannerItems === undefined ? [] : cleanList(raw.plannerItems, cleanPlannerItem),
    decks: raw.decks === undefined ? [] : cleanList(raw.decks, cleanDeck),
    cards: raw.cards === undefined ? [] : cleanList(raw.cards, cleanCard),
    cardProgress: raw.cardProgress === undefined ? [] : cleanList(raw.cardProgress, cleanCardProgress),
    practiceSets: raw.practiceSets === undefined ? [] : cleanList(raw.practiceSets, cleanPracticeSet),
    practiceQuestions: raw.practiceQuestions === undefined ? [] : cleanList(raw.practiceQuestions, cleanPracticeQuestion),
    practiceAttempts: raw.practiceAttempts === undefined ? [] : cleanList(raw.practiceAttempts, cleanPracticeAttempt),
    examResults: raw.examResults === undefined ? [] : cleanList(raw.examResults, cleanExamResult),
    calendarEvents: raw.calendarEvents === undefined ? [] : cleanList(raw.calendarEvents, cleanCalendarEvent),
    studyDays: raw.studyDays === undefined ? [] : cleanList(raw.studyDays, cleanStudyDay),
    studyTime: raw.studyTime === undefined ? [] : cleanList(raw.studyTime, cleanStudyTime),
    resourceLinks: raw.resourceLinks === undefined ? [] : cleanList(raw.resourceLinks, cleanResourceLink),
    gradeCategories: raw.gradeCategories === undefined ? [] : cleanList(raw.gradeCategories, cleanGradeCategory),
    transcripts: raw.transcripts === undefined ? [] : cleanList(raw.transcripts, cleanTranscript),
  };

  let neededBytes = 0;
  let newFiles = 0;
  for (const material of manifest.materials) {
    if (material.kind === 'link') continue; // A saved link takes no space.
    if (!(await findByHash(material.hash))) {
      neededBytes += material.size;
      newFiles += 1;
    }
  }
  const { usage, quota } = await getStorageStatus();
  return { manifest, entries, neededBytes, newFiles, freeBytes: usage !== null && quota !== null ? quota - usage : null };
}

export interface RestoreReport {
  coursesAdded: number;
  topicsAdded: number;
  filesAdded: number;
  filesAlreadyHere: number;
  notesAdded: number;
  notesAlreadyHere: number;
  /** Notes that differ from this device's version, so they came back as separate copies. */
  notesCopied: number;
  damaged: string[];
  stoppedEarly: string;
  lessonsAdded: number;
  plannerAdded: number;
  cardsAdded: number;
  practiceAdded: number;
  examsAdded: number;
  eventsAdded: number;
}

/**
 * Adds what's missing and never replaces or deletes anything already on this device.
 * Running it twice is safe, so a restore that stops partway can simply be run again.
 */
export async function restoreBackup(
  { manifest, entries }: OpenedBackup,
  signal: AbortSignal,
  onProgress: (done: number, total: number) => void,
): Promise<RestoreReport> {
  const report: RestoreReport = {
    coursesAdded: 0, topicsAdded: 0, filesAdded: 0, filesAlreadyHere: 0,
    notesAdded: 0, notesAlreadyHere: 0, notesCopied: 0, damaged: [], stoppedEarly: '', lessonsAdded: 0, plannerAdded: 0, cardsAdded: 0, practiceAdded: 0, examsAdded: 0, eventsAdded: 0,
  };
  const db = await getDb();

  const tx = db.transaction(['courses', 'topics'], 'readwrite');
  for (const course of manifest.courses) {
    if (!(await tx.objectStore('courses').getKey(course.id))) {
      await tx.objectStore('courses').put(course);
      report.coursesAdded += 1;
    }
  }
  const knownCourses = new Set(await tx.objectStore('courses').getAllKeys());
  for (const topic of manifest.topics) {
    if (knownCourses.has(topic.courseId) && !(await tx.objectStore('topics').getKey(topic.id))) {
      await tx.objectStore('topics').put(topic);
      report.topicsAdded += 1;
    }
  }
  const knownTopics = new Set(await tx.objectStore('topics').getAllKeys());
  await tx.done;
  notifyChanged();

  // Something restored into Trash gets its full time there again, so a clean-up doesn't delete it
  // the moment it's back.
  const statusTime = (material: Material) => (material.status === 'trashed' ? Date.now() : material.statusAt);
  const courseOrNull = (id: string | null) => (id && knownCourses.has(id) ? id : null);
  const topicOrNull = (id: string | null, courseId: string | null) => (courseId && id && knownTopics.has(id) ? id : null);

  // A file's new id can differ from the backup's, so notes follow it through this map.
  const fileIds = new Map<string, string>();
  const total = manifest.materials.reduce((sum, material) => sum + material.size, 0);
  let done = 0;
  // Trash goes last. Two files with the same contents are kept as one, and it must be the one in use.
  const inUseFirst = [...manifest.materials].sort((a, b) => Number(a.status === 'trashed') - Number(b.status === 'trashed'));
  for (const material of inUseFirst) {
    if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
    const finished = done + material.size;
    if (material.kind === 'link') {
      // A link has no bytes: restore the record itself, and never match it to a file by checksum.
      const already = await db.getKey('materials', material.id);
      if (already) {
        fileIds.set(material.id, material.id);
        report.filesAlreadyHere += 1;
      } else {
        const courseId = courseOrNull(material.courseId);
        const { path: _path, ...record } = material;
        await db.put('materials', { ...record, statusAt: statusTime(material), courseId, topicId: topicOrNull(material.topicId, courseId) });
        fileIds.set(material.id, material.id);
        report.filesAdded += 1;
      }
      done = finished;
      onProgress(done, total);
      continue;
    }
    const existing = await findByHash(material.hash);
    if (existing) {
      fileIds.set(material.id, existing.id);
      report.filesAlreadyHere += 1;
      done = finished;
      onProgress(done, total);
      continue;
    }
    try {
      const entry = entries.get(material.path);
      if (!entry || entry.method !== 0) throw new BackupError('missing');
      const blob = await entry.blob();
      // Reading it through once proves it's exactly the file that was backed up.
      const hash = await hashFile(blob, signal, () => undefined);
      if (hash !== material.hash || blob.size !== material.size) throw new BackupError('changed');
      const courseId = courseOrNull(material.courseId);
      const id = (await db.getKey('materials', material.id)) ? crypto.randomUUID() : material.id;
      const saved = await storeMaterial(
        new File([blob], material.name, { type: material.mimeType }),
        hash,
        { courseId, topicId: topicOrNull(material.topicId, courseId) },
        signal,
        (bytes) => onProgress(done + bytes, total),
        // Where it was: kept, put away, or in Trash, with its pin and shelf.
        { id, createdAt: material.createdAt, status: material.status, statusAt: statusTime(material), pinnedAt: material.pinnedAt, shelf: material.shelf },
      );
      fileIds.set(material.id, saved.id);
      report.filesAdded += 1;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      if (error instanceof DOMException && error.name === 'QuotaExceededError') {
        report.stoppedEarly = 'This device ran out of space. Free up some space and restore again. Files already restored stay, and nothing is duplicated.';
        break;
      }
      if (error instanceof SaveCancelled) throw new DOMException('Cancelled', 'AbortError');
      report.damaged.push(material.name);
    }
    done = finished;
    onProgress(done, total);
  }

  // An ID is not evidence that a local file or heading is the one in this backup.
  // Section sources follow what was actually restored or matched, without updating existing work.
  const filingMaterial = (materialId: string | null) => materialId ? fileIds.get(materialId) ?? null : null;
  const sameHeading = (current: Note | undefined, saved: Note) =>
    Boolean(current && current.lectureMark === 'heading' && current.title === saved.title && current.body === saved.body
      && current.atMs === saved.atMs && current.materialId === filingMaterial(saved.materialId));
  const backupNoteId = (note: Note) => `${note.id}-backup-${note.updatedAt}`;
  const headingIds = new Map<string, string>();
  for (const note of manifest.notes) {
    if (note.lectureMark !== 'heading') continue;
    const current = await db.get('notes', note.id);
    headingIds.set(note.id, current && !sameHeading(current, note) ? backupNoteId(note) : note.id);
  }
  const backedUpFiles = new Set(manifest.materials.map(material => material.id));
  const remapSection = (source: string) => {
    const trusted = savedLectureSectionSource(source);
    if (!trusted) {
      const transcript = savedTranscriptSource(source);
      const file = savedFileSource(source) || transcript.split('?')[0];
      if (!file) return source;
      const id = file.slice('/files/'.length);
      const next = fileIds.get(id) ?? (backedUpFiles.has(id) ? null : id);
      if (!next) return 'Original source unavailable in this backup';
      const remapped = '/files/' + next + (transcript ? '?transcript=show' : '');
      return studySource(remapped) || 'Original source unavailable in this backup';
    }
    const [file, search] = trusted.split('?');
    const id = file.slice('/files/'.length);
    const next = fileIds.get(id) ?? (backedUpFiles.has(id) ? null : id);
    if (!next) return 'Lecture source unavailable in this backup';
    const info = new URLSearchParams(search);
    const headingId = info.get('section')!;
    const mappedHeading = headingIds.get(headingId) ?? headingId;
    return lectureSectionSource(next, mappedHeading, info.get('atMs'))
      || lectureSectionSource(next, 'heading-unavailable', info.get('atMs'))
      || 'Lecture source unavailable in this backup';
  };

  for (const note of manifest.notes) {
    const current = await db.get('notes', note.id);
    const body = note.lectureMark === 'heading' ? note.body
      : note.body.replace(/^Reading source: ([^\n]+)(?=\n## Study excerpts(?:\n|$))/, (_, source: string) => 'Reading source: ' + remapSection(source))
        .replace(/^Study source: ([^\n]+)$/gmu, (_, source: string) => 'Study source: ' + remapSection(source));
    if (current && (note.lectureMark === 'heading' ? sameHeading(current, note) : current.title === note.title && current.body === body)) {
      report.notesAlreadyHere += 1;
      continue;
    }
    const courseId = courseOrNull(note.courseId);
    const { lectureSlide, ...baseNote } = note;
    const slideFile = lectureSlide ? fileIds.get(lectureSlide.materialId) : undefined;
    const restored: Note = {
      ...baseNote,
      body,
      ...(slideFile && lectureSlide ? { lectureSlide: { ...lectureSlide, materialId: slideFile } } : {}),
      courseId,
      topicId: topicOrNull(note.topicId, courseId),
      materialId: filingMaterial(note.materialId),
    };
    if (current) {
      // The copy's id is fixed for this version, so restoring again doesn't pile up more copies.
      const copyId = backupNoteId(note);
      if (await db.getKey('notes', copyId)) {
        report.notesAlreadyHere += 1;
      } else {
        await db.put('notes', { ...restored, id: copyId, title: `${noteLabel(note)} (from backup)` });
        report.notesCopied += 1;
      }
    } else {
      await db.put('notes', restored);
      report.notesAdded += 1;
    }
  }

  // Lessons, like everything else, are only added. Progress only comes back with a checkpoint that's new here.
  const added = new Set<string>();
  for (const lesson of manifest.lessons) {
    if (!(await db.getKey('lessons', lesson.id))) {
      await db.put('lessons', { ...lesson, courseId: courseOrNull(lesson.courseId) });
      report.lessonsAdded += 1;
    }
  }
  for (const checkpoint of manifest.checkpoints) {
    if ((await db.getKey('lessons', checkpoint.lessonId)) && !(await db.getKey('checkpoints', checkpoint.id))) {
      await db.put('checkpoints', { ...checkpoint, materialId: checkpoint.materialId ? fileIds.get(checkpoint.materialId) ?? null : null });
      added.add(checkpoint.id);
    }
  }
  for (const progress of manifest.progress) {
    if (added.has(progress.checkpointId) && !(await db.getKey('checkpointProgress', progress.checkpointId))) {
      await db.put('checkpointProgress', progress);
    }
  }
  for (const item of manifest.plannerItems) {
    if (!(await db.getKey('plannerItems', item.id))) {
      const materialIds = item.materialIds?.flatMap(id => fileIds.get(id) ?? []);
      const rubrics = item.rubrics?.map(({ sourceMaterialId, ...rubric }) => {
        const restoredId = sourceMaterialId ? fileIds.get(sourceMaterialId) : undefined;
        return restoredId ? { ...rubric, sourceMaterialId: restoredId } : rubric;
      });
      const { lectureMoment: previousMoment, ...saved } = item;
      const recordingId = previousMoment ? fileIds.get(previousMoment.materialId) : undefined;
      await db.put('plannerItems', { ...saved, courseId: courseOrNull(item.courseId),
        ...(materialIds ? { materialIds: [...new Set(materialIds)] } : {}), ...(rubrics ? { rubrics } : {}),
        ...(recordingId && previousMoment ? { lectureMoment: { ...previousMoment, materialId: recordingId } } : {}) });
      report.plannerAdded += 1;
    }
  }
  for (const deck of manifest.decks) {
    if (!(await db.getKey('decks', deck.id))) {
      const courseId = courseOrNull(deck.courseId);
      const { sourceUrl, ...baseDeck } = deck;
      const source = sourceUrl ? studySource(remapSection(sourceUrl)) : '';
      await db.put('decks', { ...baseDeck, ...(source ? { sourceUrl: source } : {}), courseId, topicId: topicOrNull(deck.topicId, courseId) });
    }
  }
  const newCards = new Set<string>();
  for (const card of manifest.cards) {
    if ((await db.getKey('decks', card.deckId)) && !(await db.getKey('cards', card.id))) {
      const { sourceUrl, ...base } = card;
      const source = sourceUrl ? studySource(remapSection(sourceUrl)) : '';
      await db.put('cards', { ...base, ...(source ? { sourceUrl: source } : {}) });
      newCards.add(card.id);
      report.cardsAdded += 1;
    }
  }
  // A card already here keeps its own schedule. Only cards just restored bring theirs.
  for (const entry of manifest.cardProgress) {
    if (newCards.has(entry.cardId)) await db.put('cardProgress', entry);
  }
  for (const set of manifest.practiceSets) {
    if (!(await db.getKey('practiceSets', set.id))) {
      const courseId = courseOrNull(set.courseId);
      await db.put('practiceSets', { ...set, courseId, topicId: topicOrNull(set.topicId, courseId) });
    }
  }
  for (const question of manifest.practiceQuestions) {
    if ((await db.getKey('practiceSets', question.setId)) && !(await db.getKey('practiceQuestions', question.id))) {
      await db.put('practiceQuestions', { ...question, source: remapSection(question.source) });
      report.practiceAdded += 1;
    }
  }
  for (const result of manifest.examResults) {
    if (!(await db.getKey('examResults', result.id))) {
      await db.put('examResults', { ...result, courseId: courseOrNull(result.courseId), items: result.items.map(item => ({ ...item, source: remapSection(item.source) })) });
      report.examsAdded += 1;
    }
  }
  for (const event of manifest.calendarEvents) {
    if (!(await db.getKey('calendarEvents', event.id))) {
      await db.put('calendarEvents', { ...event, courseId: courseOrNull(event.courseId) });
      if (!event.hidden) report.eventsAdded += 1;
    }
  }
  for (const day of manifest.studyDays) {
    if (!(await db.getKey('studyDays', day.id))) await db.put('studyDays', day);
  }
  for (const category of manifest.gradeCategories) {
    const courseId = courseOrNull(category.courseId);
    if (!courseId) continue; // A category without its course counts towards nothing.
    if (!(await db.getKey('gradeCategories', category.id))) await db.put('gradeCategories', { ...category, courseId });
  }
  for (const link of manifest.resourceLinks) {
    // Only keep an extra association whose course and resource both came back.
    const courseId = courseOrNull(link.courseId);
    if (!courseId) continue;
    if (!(await db.getKey('resourceLinks', link.id))) {
      await db.put('resourceLinks', { ...link, courseId, topicId: topicOrNull(link.topicId, courseId), resourceId: fileIds.get(link.resourceId) ?? link.resourceId });
    }
  }
  for (const span of manifest.studyTime) {
    if (!(await db.getKey('studyTime', span.id))) await db.put('studyTime', span);
  }
  for (const transcript of manifest.transcripts) {
    const materialId = fileIds.get(transcript.materialId) ?? transcript.materialId;
    if (!(await db.getKey('transcripts', materialId))) await db.put('transcripts', { ...transcript, materialId });
  }
  // Answers are added, never replaced, and only for questions that are here.
  for (const attempt of manifest.practiceAttempts) {
    if ((await db.getKey('practiceQuestions', attempt.questionId)) && !(await db.getKey('practiceAttempts', attempt.id))) await db.put('practiceAttempts', attempt);
  }
  notifyChanged();
  return report;
}
