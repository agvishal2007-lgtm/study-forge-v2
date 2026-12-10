import { getDb, notifyChanged } from './db';
import { blankTimetable, blankTime, MAX_PERIODS, roomAt, setRoom, type Timetable } from './timetableRules';
import { SPINE_COLORS, type Course } from './types';
import type { SchoolPeriodImportRow } from './schoolScheduleImport';
import { validScheduleBounds, type ScheduleBounds } from './scheduleBounds';

const simple = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const codeKey = (s: string) => simple(s).replace(/[\s-]+/g, '');
const periodKey = (s: string) => simple(s).replace(/^(?:period|block|entry)\s+(?=\d)/, '');
const dayKey = (s: string) => simple(s).replace(/^day\s+/,'').replace(/\s+day$/,'');

function courseFor(row: SchoolPeriodImportRow, courses: Course[]) {
  const wantedCode = codeKey(row.code);
  const active = courses.filter(item => item.status === 'active');
  const exactCode = wantedCode ? active.filter(item => codeKey(item.code) === wantedCode) : [];
  const nameMatches = active.filter(item => simple(item.name) === simple(row.title) &&
    (!wantedCode || !item.code || codeKey(item.code) === wantedCode));
  const choices = exactCode.length ? exactCode : nameMatches;
  if (choices.length > 1) throw new Error(`More than one saved class matches “${row.title}”. Review the title or course code before saving.`);
  return choices[0];
}

/** Plan against current records; conflicts never overwrite the student's timetable. */
export function prepareSchoolPeriodImport(rows: SchoolPeriodImportRow[], stored: Timetable | null,
  all: Course[], mode: 'courses' | 'timetable', cycleLabels: string[], newId: () => string, now: number, bounds?: ScheduleBounds) {
  if (!rows.some(row => !row.isBreak && row.title.trim())) throw new Error('Select at least one class to import.');
  const courses = [...all], created: Course[] = [];
  let table: Timetable | null = null;
  if (mode === 'timetable') {
    if (bounds && !validScheduleBounds(bounds)) throw new Error('Choose valid timetable dates in order.');
    if (stored && stored.days.length !== Math.max(1, cycleLabels.length)) {
      throw new Error('The saved timetable has a different day cycle. Set the cycle in My Schedule first, or save only the class folders.');
    }
    const visible = new Set<string>();
    const periodNames = [...(stored?.periodNames ?? [])];
    for (const title of periodNames) {
      const key = periodKey(title);
      if (visible.has(key) && key) throw new Error('Two existing blocks have the same name. Give them distinct names first.');
      if (key) visible.add(key);
    }
    for (const row of rows) {
      if (visible.has(periodKey(row.period))) continue;
      if (periodNames.length >= MAX_PERIODS) throw new Error(`This timetable would go past the ${MAX_PERIODS}-period limit. Deselect some periods or save class folders only.`);
      visible.add(periodKey(row.period));
      periodNames.push(row.period);
    }
    table = blankTimetable(periodNames, Math.max(1, cycleLabels.length));
    if (bounds ?? stored?.bounds) table.bounds = bounds ?? stored?.bounds;
    else if (!stored || stored.referenceOnly) table.referenceOnly = true;
    for (let d=0; d<table.days.length; d++) for (let p=0; p<periodNames.length; p++) {
      table.days[d][p] = stored?.days[d]?.[p] ?? '';
      const previous = stored?.times?.[stored.sameTimes === false ? d : 0]?.[p];
      table.times![d][p] = previous ? { ...previous } : blankTime();
      if (stored && roomAt(stored,d,p)) table = setRoom(table,d,p,roomAt(stored,d,p));
    }
    table.sameTimes = table.days.length === 1;
  }
  const included = new Set<string>();
  for (const row of rows) {
    let course = !row.isBreak ? courseFor(row, courses) : undefined;
    if (!row.isBreak && !course) {
      const count = courses.length;
      course = { id:newId(), name:row.title.trim(), code:row.code.trim(), color:SPINE_COLORS[count % SPINE_COLORS.length],
        term:'', position:count, status:'active', statusAt:now, createdAt:now, updatedAt:now };
      courses.push(course);
      created.push(course);
    }
    if (course) included.add(course.id);
    if (!table) continue;
    let day = 0;
    if (row.rotationDay !== null) {
      day = cycleLabels.findIndex(label => dayKey(label) === dayKey(row.dayLabel));
      if (day < 0) throw new Error(`“${row.dayLabel}” does not match the rotation in My Schedule. Set it up first, or save only the class folders.`);
    } else if (row.dayLabel || cycleLabels.length > 1) {
      throw new Error('This source does not match one school day or the saved rotation. Save class folders only, or review the days in My Schedule.');
    }
    const p = table.periodNames.findIndex(name => periodKey(name) === periodKey(row.period));
    const previous = table.days[day][p];
    if (previous && previous !== course?.id) throw new Error(`${row.period} already has a different class. Nothing was replaced.`);
    if (course) table.days[day][p] = course.id;
    if (row.room) {
      if (roomAt(table,day,p) && simple(roomAt(table,day,p)) !== simple(row.room)) {
        throw new Error(`${row.period} already has a different room. Nothing was replaced.`);
      }
      table = setRoom(table,day,p,row.room.slice(0,120));
    }
    if (row.startTime && row.endTime) {
      const time = table.times![day][p];
      if ((time.start && time.start !== row.startTime) || (time.end && time.end !== row.endTime)) {
        throw new Error(`${row.period} already has different times. Nothing was replaced.`);
      }
      table.times![day][p] = {start:row.startTime, end:row.endTime};
    }
  }
  return { table, created, included:included.size };
}

export async function saveSchoolPeriodImport(rows: SchoolPeriodImportRow[], mode: 'courses' | 'timetable', cycleLabels: string[], bounds?: ScheduleBounds) {
  const db = await getDb();
  const tx = db.transaction(['studyState','courses'],'readwrite');
  try {
    const courses = tx.objectStore('courses');
    const settings = tx.objectStore('studyState');
    const [existing, record] = await Promise.all([courses.getAll(), settings.get('timetable')]);
    const saved = record?.value as Timetable | undefined;
    if (saved && (!Array.isArray(saved.periodNames) || !Array.isArray(saved.days))) {
      throw new Error('The saved timetable could not be read safely. No changes were made.');
    }
    const plan = prepareSchoolPeriodImport(rows, saved ?? null, existing, mode, cycleLabels, () => crypto.randomUUID(), Date.now(), bounds);
    for (const course of plan.created) await courses.put(course);
    if (plan.table) await settings.put({id:'timetable',value:plan.table,updatedAt:Math.max(Date.now(), (record?.updatedAt ?? 0) + 1)});
    await tx.done;
    notifyChanged();
    return { matched:plan.included, added:plan.created.length };
  } catch (error) {
    try { tx.abort(); } catch { /* already rolled back */ }
    await tx.done.catch(() => undefined);
    throw error;
  }
}
