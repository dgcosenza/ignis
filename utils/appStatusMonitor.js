'use strict';

const { performance } = require('perf_hooks');
const App = require('../models/App');
const loadConfig = require('./loadConfig');
const { parseEnvBoolean } = require('./authConfig');
const {
  isBlockedMetadataHostname,
  assertSafeTargetUrl,
} = require('./ssrfGuard');

const PROBE_TIMEOUT_MS = 4000;
const PROBE_USER_AGENT = 'Ignis-StatusProbe/1.2';
const DEFAULT_CONCURRENCY = 6;
const DEFAULT_INTERVAL_SEC = 60;
const MIN_INTERVAL_SEC = 15;
const MAX_INTERVAL_SEC = 3600;
const MANUAL_REFRESH_COOLDOWN_MS = 10000;

const HEAD_FALLBACK_STATUSES = new Set([405, 501]);
const SOCKET_RETRY_CODES = new Set([
  'ECONNRESET',
  'EPIPE',
  'UND_ERR_SOCKET',
  'HPE_INVALID_CONSTANT',
]);

const clampIntervalSec = (raw) => {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return DEFAULT_INTERVAL_SEC;
  return Math.min(MAX_INTERVAL_SEC, Math.max(MIN_INTERVAL_SEC, Math.round(parsed)));
};

const getShowAppStatusEnv = (env = process.env) =>
  parseEnvBoolean(env && env.SHOW_APP_STATUS);

const isShowAppStatusLocked = (env = process.env) =>
  getShowAppStatusEnv(env) !== null;

const getStatusCheckIntervalEnv = (env = process.env) => {
  if (!env || env.STATUS_CHECK_INTERVAL_SEC === undefined || env.STATUS_CHECK_INTERVAL_SEC === null) {
    return null;
  }
  const trimmed = String(env.STATUS_CHECK_INTERVAL_SEC).trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return null;
  return clampIntervalSec(parsed);
};

const isStatusCheckIntervalLocked = (env = process.env) =>
  getStatusCheckIntervalEnv(env) !== null;

const resolveStatusConfig = (config, env = process.env) => {
  const envEnabled = getShowAppStatusEnv(env);
  const envInterval = getStatusCheckIntervalEnv(env);

  const enabled =
    envEnabled !== null
      ? envEnabled
      : config && typeof config.showAppStatus === 'boolean'
        ? config.showAppStatus
        : true;

  const intervalSec =
    envInterval !== null
      ? envInterval
      : clampIntervalSec(config && config.statusCheckInterval);

  return {
    enabled,
    enabledLocked: envEnabled !== null,
    intervalSec,
    intervalLocked: envInterval !== null,
  };
};

// Strictly allow http: and https: URLs only; strip embedded credentials before fetch.
const normalizeProbeUrl = (rawUrl) => {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { ok: false, reason: 'Invalid URL' };
  }

  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, reason: 'Invalid URL' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, reason: 'Unsupported URL protocol' };
  }

  if (isBlockedMetadataHostname(parsed.hostname)) {
    return { ok: false, reason: 'Blocked URL target' };
  }

  parsed.username = '';
  parsed.password = '';
  return { ok: true, url: parsed.href };
};

const collectErrorCodes = (err) => {
  const codes = [];
  if (!err) return codes;
  if (err.code) codes.push(String(err.code));
  if (err.cause) {
    if (err.cause.code) codes.push(String(err.cause.code));
    if (Array.isArray(err.cause.errors)) {
      for (const inner of err.cause.errors) {
        if (inner && inner.code) codes.push(String(inner.code));
      }
    }
  }
  return codes;
};

const isTimeoutError = (err) => {
  if (!err) return false;
  if (err.name === 'TimeoutError' || err.name === 'AbortError') return true;
  if (err.cause && (err.cause.name === 'TimeoutError' || err.cause.name === 'AbortError')) {
    return true;
  }
  const codes = collectErrorCodes(err);
  return codes.includes('ABORT_ERR') || codes.includes('UND_ERR_HEADERS_TIMEOUT') || codes.includes('ETIMEDOUT');
};

const shouldFallbackOnHeadError = (err) => {
  if (!err || isTimeoutError(err)) return false;
  const codes = collectErrorCodes(err);
  return codes.some((code) => SOCKET_RETRY_CODES.has(code));
};

const classifyProbeError = (err) => {
  if (isTimeoutError(err)) return 'Connection timed out';
  const codes = collectErrorCodes(err);

  if (codes.some((c) => c === 'ENOTFOUND' || c === 'EAI_AGAIN')) {
    return 'Host not found';
  }
  if (codes.includes('ECONNREFUSED')) {
    return 'Connection refused';
  }
  if (codes.some((c) => c === 'EHOSTUNREACH' || c === 'ENETUNREACH')) {
    return 'Host unreachable';
  }
  if (codes.some((c) => c === 'ECONNRESET' || c === 'EPIPE' || c === 'UND_ERR_SOCKET')) {
    return 'Connection reset';
  }
  if (
    codes.some(
      (c) =>
        c.startsWith('CERT_') ||
        c.startsWith('ERR_TLS') ||
        c.includes('SELF_SIGNED') ||
        c.includes('UNABLE_TO_VERIFY')
    )
  ) {
    return 'TLS error';
  }
  return 'Unreachable';
};

const drainResponseBody = async (res) => {
  if (res && res.body && typeof res.body.cancel === 'function') {
    await res.body.cancel().catch(() => {});
  }
};

const executeProbeRequest = async (fetchImpl, targetUrl, method, timeoutMs, perfNow) => {
  const headers = {
    'User-Agent': PROBE_USER_AGENT,
  };
  if (method === 'GET') {
    headers.Range = 'bytes=0-0';
  }

  const startedAt = perfNow();
  const res = await fetchImpl(targetUrl, {
    method,
    redirect: 'manual',
    headers,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const elapsedMs = perfNow() - startedAt;
  await drainResponseBody(res);

  return { statusCode: res.status, elapsedMs };
};

const buildHttpResult = (statusCode, elapsedMs, checkedAt) => {
  if (typeof statusCode === 'number' && statusCode >= 100 && statusCode < 500) {
    return {
      online: true,
      statusCode,
      latencyMs: Math.max(1, Math.round(elapsedMs)),
      checkedAt,
      reason: null,
    };
  }

  return {
    online: false,
    statusCode: typeof statusCode === 'number' ? statusCode : null,
    latencyMs: null,
    checkedAt,
    reason: typeof statusCode === 'number' ? `HTTP ${statusCode}` : 'Unreachable',
  };
};

// Probe a single application URL using HEAD with automatic minimal GET fallback
// on HTTP 405 (e.g. CasaOS), HTTP 501 (e.g. Proxmox VE pveproxy), or HEAD socket reset.
const probeAppUrl = async (rawUrl, options = {}) => {
  const fetchImpl = options.fetch || global.fetch;
  const timeoutMs =
    typeof options.timeoutMs === 'number' && options.timeoutMs > 0
      ? options.timeoutMs
      : PROBE_TIMEOUT_MS;
  const now = options.now || (() => new Date());
  const perfNow = options.perfNow || (() => performance.now());

  const normalized = normalizeProbeUrl(rawUrl);
  if (!normalized.ok) {
    return {
      online: false,
      statusCode: null,
      latencyMs: null,
      checkedAt: now().toISOString(),
      reason: normalized.reason,
    };
  }

  try {
    await assertSafeTargetUrl(
      normalized.url,
      options.lookup ? { lookup: options.lookup } : undefined
    );
  } catch {
    return {
      online: false,
      statusCode: null,
      latencyMs: null,
      checkedAt: now().toISOString(),
      reason: 'Blocked URL target',
    };
  }

  try {
    const headResult = await executeProbeRequest(
      fetchImpl,
      normalized.url,
      'HEAD',
      timeoutMs,
      perfNow
    );

    if (HEAD_FALLBACK_STATUSES.has(headResult.statusCode)) {
      const getResult = await executeProbeRequest(
        fetchImpl,
        normalized.url,
        'GET',
        timeoutMs,
        perfNow
      );
      return buildHttpResult(
        getResult.statusCode,
        getResult.elapsedMs,
        now().toISOString()
      );
    }

    return buildHttpResult(
      headResult.statusCode,
      headResult.elapsedMs,
      now().toISOString()
    );
  } catch (err) {
    if (shouldFallbackOnHeadError(err)) {
      try {
        const getResult = await executeProbeRequest(
          fetchImpl,
          normalized.url,
          'GET',
          timeoutMs,
          perfNow
        );
        return buildHttpResult(
          getResult.statusCode,
          getResult.elapsedMs,
          now().toISOString()
        );
      } catch (getErr) {
        return {
          online: false,
          statusCode: null,
          latencyMs: null,
          checkedAt: now().toISOString(),
          reason: classifyProbeError(getErr),
        };
      }
    }

    return {
      online: false,
      statusCode: null,
      latencyMs: null,
      checkedAt: now().toISOString(),
      reason: classifyProbeError(err),
    };
  }
};

// Bounded worker pool so large dashboards probe quickly without socket spikes.
const runWithConcurrency = async (items, concurrency, worker) => {
  const queue = Array.isArray(items) ? [...items] : [];
  if (queue.length === 0) return;

  const limit = Math.min(Math.max(1, Number(concurrency) || DEFAULT_CONCURRENCY), queue.length);
  const runWorker = async () => {
    while (queue.length > 0) {
      const item = queue.shift();
      await worker(item);
    }
  };

  await Promise.all(Array.from({ length: limit }, runWorker));
};

const defaultLoadApps = async () =>
  App.findAll({
    attributes: ['id', 'url', 'statusCheckUrl'],
    raw: true,
  });

const createAppStatusMonitor = (deps = {}) => {
  const loadAppsFn = deps.loadApps || defaultLoadApps;
  const loadConfigFn = deps.loadConfig || loadConfig;
  const probeUrlFn = deps.probeUrl || probeAppUrl;
  const concurrency = deps.concurrency || DEFAULT_CONCURRENCY;
  const cooldownMs =
    typeof deps.cooldownMs === 'number' ? deps.cooldownMs : MANUAL_REFRESH_COOLDOWN_MS;
  const getEnv = () => deps.env || process.env;
  const nowMs = deps.nowMs || (() => Date.now());
  const nowDate = deps.nowDate || (() => new Date());

  let statuses = new Map();
  let checkedAt = null;
  let inFlightPromise = null;
  let lastManualRefreshAt = 0;
  let timer = null;
  let started = false;
  let stopped = false;

  const readEffectiveConfig = async () => {
    let cfg = {};
    try {
      cfg = await loadConfigFn();
    } catch {
      cfg = {};
    }
    return resolveStatusConfig(cfg, getEnv());
  };

  const serializeStatuses = (allowedIds = null) => {
    const out = {};
    for (const [id, entry] of statuses.entries()) {
      if (allowedIds !== null && !allowedIds.has(id)) continue;
      out[id] = { ...entry };
    }
    return out;
  };

  const refreshAll = async () => {
    if (inFlightPromise) return inFlightPromise;

    inFlightPromise = (async () => {
      const apps = await loadAppsFn();
      const nextStatuses = new Map();

      await runWithConcurrency(apps, concurrency, async (app) => {
        if (!app || app.id === undefined || app.id === null) return;
        const targetUrl =
          typeof app.statusCheckUrl === 'string' && app.statusCheckUrl.trim()
            ? app.statusCheckUrl.trim()
            : app.url;
        const entry = await probeUrlFn(targetUrl);
        nextStatuses.set(String(app.id), entry);
      });

      statuses = nextStatuses;
      checkedAt = nowDate().toISOString();
      return {
        checkedAt,
        statuses: serializeStatuses(null),
      };
    })();

    try {
      return await inFlightPromise;
    } finally {
      inFlightPromise = null;
    }
  };

  const getSnapshot = async ({ ensureFresh = true, allowedIds = null } = {}) => {
    const cfg = await readEffectiveConfig();
    if (!cfg.enabled) {
      return {
        enabled: false,
        enabledLocked: cfg.enabledLocked,
        intervalSec: cfg.intervalSec,
        intervalLocked: cfg.intervalLocked,
        checkedAt: null,
        statuses: {},
      };
    }

    if (checkedAt === null && ensureFresh) {
      await refreshAll();
    }

    return {
      enabled: true,
      enabledLocked: cfg.enabledLocked,
      intervalSec: cfg.intervalSec,
      intervalLocked: cfg.intervalLocked,
      checkedAt,
      statuses: serializeStatuses(allowedIds),
    };
  };

  const triggerManualRefresh = async ({ allowedIds = null } = {}) => {
    const currentMs = nowMs();
    const elapsed = currentMs - lastManualRefreshAt;
    if (lastManualRefreshAt > 0 && elapsed < cooldownMs) {
      const retryAfterSec = Math.max(1, Math.ceil((cooldownMs - elapsed) / 1000));
      return {
        ok: false,
        retryAfterSec,
      };
    }

    const cfg = await readEffectiveConfig();
    if (!cfg.enabled) {
      return {
        ok: true,
        data: {
          enabled: false,
          enabledLocked: cfg.enabledLocked,
          intervalSec: cfg.intervalSec,
          intervalLocked: cfg.intervalLocked,
          checkedAt: null,
          statuses: {},
        },
      };
    }

    lastManualRefreshAt = currentMs;
    await refreshAll();

    return {
      ok: true,
      data: {
        enabled: true,
        enabledLocked: cfg.enabledLocked,
        intervalSec: cfg.intervalSec,
        intervalLocked: cfg.intervalLocked,
        checkedAt,
        statuses: serializeStatuses(allowedIds),
      },
    };
  };

  const refreshApp = async (app) => {
    if (!app || app.id === undefined || app.id === null) return null;
    const cfg = await readEffectiveConfig();
    if (!cfg.enabled) return null;

    const targetUrl =
      typeof app.statusCheckUrl === 'string' && app.statusCheckUrl.trim()
        ? app.statusCheckUrl.trim()
        : app.url;

    const entry = await probeUrlFn(targetUrl);
    statuses.set(String(app.id), entry);
    if (checkedAt === null) {
      checkedAt = entry.checkedAt;
    }
    return entry;
  };

  const removeApp = (appId) => {
    if (appId === undefined || appId === null) return;
    statuses.delete(String(appId));
  };

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const scheduleNext = (delayMs) => {
    clearTimer();
    if (stopped || !started) return;

    timer = setTimeout(async () => {
      timer = null;
      if (stopped || !started) return;

      let nextIntervalSec = DEFAULT_INTERVAL_SEC;
      try {
        const cfg = await readEffectiveConfig();
        nextIntervalSec = cfg.intervalSec;
        if (cfg.enabled) {
          await refreshAll();
        }
      } catch {
        // Never allow a background probe failure to crash the server process.
      }

      if (!stopped && started) {
        scheduleNext(nextIntervalSec * 1000);
      }
    }, delayMs);

    if (typeof timer.unref === 'function') {
      timer.unref();
    }
  };

  const start = async () => {
    stopped = false;
    started = true;
    const cfg = await readEffectiveConfig();

    if (cfg.enabled) {
      // Non-blocking startup warm-up so first dashboard load has fresh latencies.
      refreshAll().catch(() => {});
    }

    scheduleNext(cfg.intervalSec * 1000);
  };

  const onConfigChanged = async () => {
    const cfg = await readEffectiveConfig();
    if (!cfg.enabled) {
      statuses = new Map();
      checkedAt = null;
    } else if (checkedAt === null && started && !stopped) {
      refreshAll().catch(() => {});
    }

    if (started && !stopped) {
      scheduleNext(cfg.intervalSec * 1000);
    }
  };

  const invalidateAll = ({ refresh = true } = {}) => {
    statuses = new Map();
    checkedAt = null;
    if (refresh && started && !stopped) {
      readEffectiveConfig()
        .then((cfg) => {
          if (cfg.enabled) return refreshAll();
          return null;
        })
        .catch(() => {});
    }
  };

  const stop = () => {
    stopped = true;
    started = false;
    clearTimer();
  };

  const resetForTests = () => {
    stop();
    statuses = new Map();
    checkedAt = null;
    inFlightPromise = null;
    lastManualRefreshAt = 0;
  };

  return {
    refreshAll,
    getSnapshot,
    triggerManualRefresh,
    refreshApp,
    removeApp,
    invalidateAll,
    start,
    onConfigChanged,
    stop,
    resetForTests,
  };
};

const defaultMonitor = createAppStatusMonitor();

module.exports = {
  PROBE_TIMEOUT_MS,
  PROBE_USER_AGENT,
  DEFAULT_CONCURRENCY,
  DEFAULT_INTERVAL_SEC,
  MIN_INTERVAL_SEC,
  MAX_INTERVAL_SEC,
  MANUAL_REFRESH_COOLDOWN_MS,
  clampIntervalSec,
  getShowAppStatusEnv,
  isShowAppStatusLocked,
  getStatusCheckIntervalEnv,
  isStatusCheckIntervalLocked,
  resolveStatusConfig,
  normalizeProbeUrl,
  classifyProbeError,
  probeAppUrl,
  runWithConcurrency,
  createAppStatusMonitor,
  appStatusMonitor: defaultMonitor,
};
