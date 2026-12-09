import { GOOGLE_DRIVE_CLIENT_ID } from './cloudSetup';
import { isDeviceOnly } from './schoolLevel';
import { googleScheduleEvent, googleScheduleBatch, validScheduleZone } from './googleScheduleRules';
import type { NewClass } from './calendar';

const WRITE = 'https://www.googleapis.com/auth/calendar.events.owned';
const EMAIL = 'https://www.googleapis.com/auth/userinfo.email';
type Grant = { access_token?: string; error?: string; scope?: string };
type OAuth = {
  initTokenClient(config: {
    client_id: string; scope: string; include_granted_scopes: boolean; prompt: string;
    callback: (answer: Grant) => void; error_callback: () => void;
  }): { requestAccessToken(): void };
  hasGrantedAllScopes(grant: Grant, ...scopes: string[]): boolean;
};

export type GoogleScheduleGrant = { token: string; email: string };

export async function askToAddSchedule(): Promise<GoogleScheduleGrant> {
  if (isDeviceOnly()) throw new Error('Google Calendar is unavailable in device-only mode.');
  const oauth = (window as Window & { google?: { accounts?: { oauth2?: OAuth } } }).google?.accounts?.oauth2;
  if (!oauth) throw new Error('Google permissions could not load. Try again or download a calendar file.');
  const token = await new Promise<string>((resolve, reject) => {
    const client = oauth.initTokenClient({
      client_id: GOOGLE_DRIVE_CLIENT_ID, scope: `${WRITE} ${EMAIL}`, include_granted_scopes: false, prompt: 'select_account consent',
      callback: answer => {
        if (answer.error || !answer.access_token || !oauth.hasGrantedAllScopes(answer, WRITE, EMAIL)) {
          reject(new Error('Google Calendar permission wasn’t granted. Nothing was sent. Some schools block access; you can use the calendar file instead.'));
        } else resolve(answer.access_token);
      },
      error_callback: () => reject(new Error('The Google window was closed or blocked. Nothing was sent.')),
    });
    client.requestAccessToken();
  });
  const identity = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
    headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000),
  });
  const info = identity.ok ? await identity.json() : {};
  if (typeof info.email !== 'string' || !info.email || info.verified_email !== true) throw new Error('Couldn’t verify the Google account. Nothing was sent.');
  return { token, email: info.email };
}

/** No calendar writes until the user confirms the account and the time zone on the review screen. */
export async function addScheduleToGoogle(grant: GoogleScheduleGrant, classes: NewClass[], zone: string, signal: AbortSignal, includeStartMarkers = false) {
  if (isDeviceOnly() || !validScheduleZone(zone)) throw new Error('Check the calendar time zone before adding meetings.');
  const { included } = googleScheduleBatch(classes, includeStartMarkers);
  const result = { added: 0, existing: 0, unconfirmed: included.length };
  for (const row of included) {
    if (signal.aborted) break;
    const event = await googleScheduleEvent(row, zone);
    try {
      const response = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
        method: 'POST', signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
        headers: { Authorization: `Bearer ${grant.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(event),
      });
      if (response.ok) result.added++;
      else if (response.status === 409) result.existing++;
      else break;
      result.unconfirmed--;
    } catch { break; }
  }
  return result;
}
