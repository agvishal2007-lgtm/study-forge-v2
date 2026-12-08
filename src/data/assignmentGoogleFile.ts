const kinds = {
  document: { kind: 'docs', label: 'Google Doc' },
  presentation: { kind: 'slides', label: 'Google Slides' },
  spreadsheets: { kind: 'sheets', label: 'Google Sheets' },
} as const;

export function assignmentGoogleFile(input: unknown) {
  if (typeof input !== 'string' || input.length > 4096) return null;
  try {
    const url = new URL(input.trim());
    if (url.origin !== 'https://docs.google.com' || url.username || url.password) return null;
    const match = /^\/(document|presentation|spreadsheets)\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,180})(?:\/(?:edit|view|preview))?\/?$/u.exec(url.pathname);
    if (!match) return null;
    const path = match[1] as keyof typeof kinds;
    return { ...kinds[path], id: match[2], url: 'https://docs.google.com/' + path + '/d/' + match[2] + '/edit' };
  } catch { return null; }
}
