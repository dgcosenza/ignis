const { assertSafeTargetUrl } = require('./ssrfGuard');

const MAX_REDIRECTS = 5;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

// Strip embedded credentials and query params before including a URL in errors.
const redactUrlForLog = (raw) => {
  try {
    const u = new URL(raw);
    u.username = '';
    u.password = '';
    u.search = '';
    u.hash = '';
    return u.href;
  } catch {
    return 'remote host';
  }
};

const assertAllowedProtocol = (url, allowHttp) => {
  const parsed = new URL(url);
  if (parsed.protocol === 'https:') return parsed;
  if (allowHttp && parsed.protocol === 'http:') return parsed;
  throw new Error(`Disallowed URL scheme from ${redactUrlForLog(url)}`);
};

// GET a URL as text with a timeout, redirect scheme enforcement, and a cap on
// the body size, using Node's built-in fetch. Rejects on non-2xx responses, on
// timeout, on HTTPS-to-HTTP downgrade when allowHttp is false, and once the
// body passes maxBytes.
const fetchText = async (
  url,
  { timeoutMs = 5000, maxBytes = 256 * 1024, allowHttp = true, lookup } = {}
) => {
  let currentUrl = assertAllowedProtocol(url, allowHttp).href;
  await assertSafeTargetUrl(currentUrl, lookup ? { lookup } : undefined);
  const deadline = Date.now() + timeoutMs;

  let res;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      throw new Error(`Request to ${redactUrlForLog(currentUrl)} timed out`);
    }

    res = await fetch(currentUrl, {
      redirect: 'manual',
      signal: AbortSignal.timeout(remaining),
    });

    if (REDIRECT_STATUSES.has(res.status)) {
      const location = res.headers.get('location');
      if (res.body) await res.body.cancel();
      if (!location) {
        throw new Error(
          `HTTP ${res.status} without Location from ${redactUrlForLog(currentUrl)}`
        );
      }
      if (hop === MAX_REDIRECTS) {
        throw new Error(`Too many redirects from ${redactUrlForLog(currentUrl)}`);
      }
      const nextUrl = new URL(location, currentUrl).href;
      // Prevent HTTPS -> HTTP downgrade (or non-HTTP schemes) when allowHttp is false.
      assertAllowedProtocol(nextUrl, allowHttp);
      await assertSafeTargetUrl(nextUrl, lookup ? { lookup } : undefined);
      currentUrl = nextUrl;
      continue;
    }

    break;
  }

  if (!res.ok) {
    if (res.body) await res.body.cancel();
    throw new Error(`HTTP ${res.status} from ${redactUrlForLog(currentUrl)}`);
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > maxBytes) {
      throw new Error(
        `Response from ${redactUrlForLog(currentUrl)} is larger than ${maxBytes} bytes`
      );
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
};

module.exports = fetchText;
