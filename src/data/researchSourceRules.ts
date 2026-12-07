/** Store an ordinary HTTPS web page address, never embedded credentials or temporary tokens. */
export function researchSourceUrl(input: string): string | null {
  if (input.trim().length > 2048) return null;
  try {
    const url = new URL(input.trim());
    if (url.protocol !== 'https:' || url.username || url.password || !url.hostname.includes('.')) return null;
    for (const key of url.searchParams.keys()) {
      if (/token|secret|session|password|credential|signature|auth|api[-_]?key/i.test(key)) return null;
    }
    return url.href;
  } catch { return null; }
}

export const cleanResearchClaim = (input: string): string => input.trim().slice(0, 600);
