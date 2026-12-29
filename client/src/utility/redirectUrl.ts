import { urlParser } from './urlParser';
import { isDangerousUrl } from './urlSafety';

const SAFE_REDIRECT_PROTOCOLS = new Set(['http:', 'https:']);

export const sanitizeRedirectUrl = (
  url: string,
  baseOrigin: string = window.location.origin
): string | null => {
  if (typeof url !== 'string') return null;

  const trimmed = url.trim();
  // Reject empty strings, protocol-relative URLs (//evil.com), and dangerous schemes.
  if (!trimmed || trimmed.startsWith('//') || isDangerousUrl(trimmed)) {
    return null;
  }

  // Allow relative same-origin paths (single leading '/'), otherwise normalize via urlParser.
  const candidate = trimmed.startsWith('/') ? trimmed : urlParser(trimmed)[1];
  if (!candidate || candidate === '#' || isDangerousUrl(candidate)) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate, baseOrigin);
  } catch {
    return null;
  }

  if (!SAFE_REDIRECT_PROTOCOLS.has(parsed.protocol)) {
    return null;
  }

  return parsed.href;
};

export const redirectUrl = (url: string, sameTab: boolean) => {
  const safeUrl = sanitizeRedirectUrl(url);
  if (!safeUrl) return;

  if (sameTab) {
    document.location.assign(safeUrl);
  } else {
    window.open(safeUrl, '_blank', 'noopener,noreferrer');
  }
};
