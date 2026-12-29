const {
  isBlockedMetadataHostname,
  assertSafeTargetUrl,
} = require('./ssrfGuard');

// Map a probe outcome to a status string. Pure + unit-testable (no network).
const mapResult = (probe) => (probe && probe.ok ? 'online' : 'offline');

// Probe one app's URL. "Reachable" = ANY HTTP response (auth-gated apps return
// 401/403 but are up). Returns { ok, statusCode }.
//
// Only the status line and headers matter, so the body is cancelled as soon as
// the response arrives. Without this, the GET fallback would download the whole
// body of whatever the host serves. Cancelling it also closes the connection,
// so the server stops sending.
const PROBE_TIMEOUT_MS = 5000;

const NON_RETRYABLE_NAMES = new Set(['TimeoutError', 'AbortError']);
const NON_RETRYABLE_CODES = new Set([
  'ENOTFOUND',
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ERR_INVALID_URL',
  'ERR_SSRF_BLOCKED',
]);

// fetch refuses URLs with embedded credentials (http://user:pass@host). The
// probe only needs any HTTP response (a 401 still means "up"), so drop them.
// Only http: and https: URLs may be probed; other schemes (e.g. steam://,
// ssh://, file://) and cloud metadata/link-local endpoints are rejected up front.
const withoutCredentials = (url) => {
  const u = new URL(url);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    const err = new Error('Unsupported status check protocol');
    err.code = 'ERR_UNSUPPORTED_PROTOCOL';
    throw err;
  }
  if (isBlockedMetadataHostname(u.hostname)) {
    const err = new Error('Blocked status check target');
    err.code = 'ERR_SSRF_BLOCKED';
    throw err;
  }
  u.username = '';
  u.password = '';
  return u.href;
};

const shouldSkipGetRetry = (err) => {
  if (!err) return false;
  if (
    err.code === 'ERR_UNSUPPORTED_PROTOCOL' ||
    err.code === 'ERR_SSRF_BLOCKED'
  ) {
    return true;
  }
  if (NON_RETRYABLE_NAMES.has(err.name)) return true;

  const codes = [];
  if (err.code) codes.push(err.code);
  if (err.cause) {
    if (NON_RETRYABLE_NAMES.has(err.cause.name)) return true;
    if (err.cause.code) codes.push(err.cause.code);
    if (Array.isArray(err.cause.errors)) {
      for (const inner of err.cause.errors) {
        if (inner && inner.code) codes.push(inner.code);
      }
    }
  }
  return codes.some((code) => NON_RETRYABLE_CODES.has(code));
};

const probeOnce = async (method, targetUrl) => {
  const res = await fetch(targetUrl, {
    method,
    redirect: 'manual',
    signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
  });
  if (res.body) await res.body.cancel();
  return { ok: true, statusCode: res.status };
};

const probe = async (url, options = {}) => {
  let targetUrl;
  try {
    targetUrl = withoutCredentials(url);
    await assertSafeTargetUrl(targetUrl, options);
  } catch {
    return { ok: false };
  }

  try {
    return await probeOnce('HEAD', targetUrl);
  } catch (err) {
    if (shouldSkipGetRetry(err)) {
      return { ok: false };
    }
    // Some servers reset or reject HEAD at the socket level - retry with GET
    // before declaring offline.
    try {
      return await probeOnce('GET', targetUrl);
    } catch {
      return { ok: false };
    }
  }
};

const checkAppStatus = async (url) => mapResult(await probe(url));

module.exports = { mapResult, probe, checkAppStatus, shouldSkipGetRetry };
