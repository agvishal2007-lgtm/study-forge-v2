import { allowsAccounts, showsExamTools, showsTemplates, type SchoolLevel } from '../../data/schoolLevelRules';
import { MODULES } from './lessons';

const ACCOUNT_LESSONS = new Set(['accounts', 'sync-status', 'devices-offline', 'drive-sync', 'account-entrance', 'classroom-connection']);
const EXAM_LESSONS = new Set(['exam-hall']);

/** Saving to Files first only matters on an iPhone or iPad. Everyone else finds that lesson last. */
const onAppleTouch = () => typeof navigator !== 'undefined'
  && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));
const inOrder = <T extends { id: string }>(lessons: T[]): T[] => onAppleTouch() ? lessons
  : [...lessons.filter(({ id }) => id !== 'share-from-iphone'), ...lessons.filter(({ id }) => id === 'share-from-iphone')];

/** Keep completed lessons in storage; only the current level's menu and next links are filtered. */
export function academyModulesFor(level: SchoolLevel) {
  return MODULES.map(module => ({
    ...module,
    ...(module.id === 'account' && !allowsAccounts(level)
      ? { title: 'Backups, settings and privacy', description: 'Keep a backup, adjust your preferences, and learn what stays on this device.' }
      : {}),
    lessons: inOrder(module.lessons).filter(lesson =>
      (allowsAccounts(level) || !ACCOUNT_LESSONS.has(lesson.id))
      && (showsExamTools(level) || !EXAM_LESSONS.has(lesson.id))
      && (showsTemplates(level) || lesson.id !== 'templates')),
  })).filter(module => module.lessons.length > 0);
}
