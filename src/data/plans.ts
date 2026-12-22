/*
 * The days a student picked to work on things, and the hours they can study. Both live in this
 * browser's storage; this keeps their names and the "something changed" signal in one place so
 * they can follow the student to another device with the other settings.
 */
export const WORK_DAYS_KEY = 'study-forge-work-days-v1';
export const PLANS_CHANGED = 'study-forge-plans-changed';

/** Called after the student changes a work day or their study hours. */
export const plansChanged = () => window.dispatchEvent(new CustomEvent('study-forge-setting-changed', { detail: 'plans' }));
