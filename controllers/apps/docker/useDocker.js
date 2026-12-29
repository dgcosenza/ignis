const App = require('../../../models/App');
const http = require('node:http');
const Logger = require('../../../utils/Logger');
const logger = new Logger();
const { isDangerousUrl } = require('../../../utils/urlSafety');
const {
  isBlockedMetadataHostname,
  assertSafeTargetUrl,
} = require('../../../utils/ssrfGuard');
const loadConfig = require('../../../utils/loadConfig');
const { safeOrderField } = require('../../../utils/ordering');
const { computeSyncPlan } = require('../../../utils/syncDiff');
const applySyncPlan = require('../../../utils/applySyncPlan');

const CONTAINERS_FILTER = encodeURIComponent(
  JSON.stringify({ status: ['running'] })
);

// Strip trailing '/' characters in O(n) time without backtracking regexes.
const stripTrailingSlashes = (str) => {
  let end = str.length;
  while (end > 0 && str.charCodeAt(end - 1) === 47 /* '/' */) {
    end -= 1;
  }
  return end === str.length ? str : str.slice(0, end);
};

/**
 * Build the request for the Docker "list containers" endpoint.
 *
 * - No scheme and host is 'localhost': use the local unix socket.
 * - No scheme otherwise: plain http://<host> (backward compatible).
 * - Explicit http:// or https:// scheme: use that validated origin as-is.
 * - Rejects unsupported schemes, embedded credentials, paths, query strings,
 *   fragments, whitespace/control chars, and cloud metadata endpoints.
 */
const buildDockerRequest = (host) => {
  const query = `/containers/json?filters=${CONTAINERS_FILTER}`;
  const trimmed = typeof host === 'string' ? host.trim() : '';
  if (!trimmed) {
    throw new Error('Docker host is empty');
  }

  if (/[\s\x00-\x1f\x7f]/.test(trimmed)) {
    throw new Error('Docker host contains invalid whitespace or control characters');
  }

  const hasExplicitHttpScheme = /^https?:\/\//i.test(trimmed);
  if (!hasExplicitHttpScheme && /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
    throw new Error('Unsupported Docker host scheme');
  }

  const normalizedBase = stripTrailingSlashes(trimmed);
  if (!normalizedBase) {
    throw new Error('Docker host is empty');
  }

  let parsed;
  try {
    parsed = new URL(
      hasExplicitHttpScheme ? normalizedBase : `http://${normalizedBase}`
    );
  } catch {
    throw new Error('Invalid Docker host URL');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Unsupported Docker host scheme');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Docker host must not contain embedded credentials');
  }

  if (parsed.search || parsed.hash) {
    throw new Error('Docker host must not contain query parameters or fragments');
  }

  if (parsed.pathname && parsed.pathname !== '/') {
    throw new Error('Docker host must not contain a URL path');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname || isBlockedMetadataHostname(hostname)) {
    throw new Error('Blocked Docker host target');
  }

  if (parsed.port) {
    const portNum = Number(parsed.port);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      throw new Error('Invalid Docker host port');
    }
  }

  const canonicalUrl = `${parsed.protocol}//${parsed.host}${query}`;

  if (!hasExplicitHttpScheme && hostname === 'localhost') {
    return {
      url: canonicalUrl,
      socketPath: '/var/run/docker.sock',
    };
  }

  return { url: canonicalUrl };
};

const isValidDockerHost = (host) => {
  try {
    buildDockerRequest(host);
    return true;
  } catch {
    return false;
  }
};

const DOCKER_TIMEOUT_MS = 10000;
const MAX_DOCKER_BODY_BYTES = 10 * 1024 * 1024;

// GET a Docker API URL and parse the JSON body. Built-in fetch can't talk to a
// unix socket, so the local socket goes through node:http; TCP hosts use fetch.
// Both paths enforce a hard timeout and a 10 MB body cap.
const dockerGet = async ({ url, socketPath, lookup }) => {
  if (!socketPath) {
    await assertSafeTargetUrl(url, lookup ? { lookup } : undefined);
    const res = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(DOCKER_TIMEOUT_MS),
    });
    if (!res.ok) {
      if (res.body) await res.body.cancel();
      throw new Error(`Docker API responded with HTTP ${res.status}`);
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of res.body) {
      size += chunk.length;
      if (size > MAX_DOCKER_BODY_BYTES) {
        throw new Error('Docker API response too large');
      }
      chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }

  const { pathname, search } = new URL(url);
  return new Promise((resolve, reject) => {
    const req = http.get(
      {
        socketPath,
        path: pathname + search,
        timeout: DOCKER_TIMEOUT_MS,
        signal: AbortSignal.timeout(DOCKER_TIMEOUT_MS),
      },
      (res) => {
        const chunks = [];
        let size = 0;
        res.on('data', (c) => {
          size += c.length;
          if (size > MAX_DOCKER_BODY_BYTES) {
            req.destroy(new Error('Docker API response too large'));
            return;
          }
          chunks.push(c);
        });
        res.on('error', reject);
        res.on('end', () => {
          if (res.statusCode < 200 || res.statusCode >= 300) {
            return reject(
              new Error(`Docker API responded with HTTP ${res.statusCode}`)
            );
          }
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
          } catch (e) {
            reject(e);
          }
        });
      }
    );
    req.on('timeout', () =>
      req.destroy(new Error('Docker API request timed out'))
    );
    req.on('error', reject);
  });
};

const useDocker = async () => {
  const {
    useOrdering: orderType,
    unpinStoppedApps,
    dockerHost: host,
  } = await loadConfig();

  let containers = null;

  // Get list of containers
  try {
    containers = await dockerGet(buildDockerRequest(host));
  } catch {
    logger.log(`Can't connect to the Docker API on ${host}`, 'ERROR');
  }

  if (Array.isArray(containers)) {
    const safeOrder = safeOrderField(orderType);
    const apps = await App.findAll({
      order: [[safeOrder, 'ASC']],
    });

    // Filter out containers without any annotations
    containers = containers.filter(
      (e) => e && e.Labels && Object.keys(e.Labels).length !== 0
    );

    const dockerApps = [];

    for (const container of containers) {
      let labels = container.Labels;

      // Traefik labels for URL configuration
      if (!('flame.url' in labels)) {
        for (const label of Object.keys(labels)) {
          if (/^traefik.*.frontend.rule/.test(label)) {
            // Traefik 1.x
            let value = labels[label];

            if (typeof value === 'string' && value.includes('Host:')) {
              const hostPart = value.split('Host:')[1];
              const hosts = hostPart
                ? hostPart
                    .split(',')
                    .map((h) => h.trim())
                    .filter(Boolean)
                : [];
              if (hosts.length > 0) {
                labels['flame.url'] = hosts.map((h) => `https://${h}`).join(';');
              }
            }
          } else if (/^traefik.*?\.rule/.test(label)) {
            // Traefik 2.x
            const value = labels[label];

            if (typeof value === 'string' && value.indexOf('Host') !== -1) {
              const regex = /\`([a-zA-Z0-9\.\-]+)\`/g;
              const domains = [];

              let match;
              while ((match = regex.exec(value)) != null) {
                domains.push('http://' + match[1]);
              }

              if (domains.length > 0) {
                labels['flame.url'] = domains.join(';');
              }
            }
          }
        }
      }

      // add each container as flame formatted app
      if (
        'flame.name' in labels &&
        'flame.url' in labels &&
        /^app/.test(labels['flame.type'])
      ) {
        const names = String(labels['flame.name']).split(';');
        const urls = String(labels['flame.url']).split(';');
        const icons =
          'flame.icon' in labels && typeof labels['flame.icon'] === 'string'
            ? labels['flame.icon'].split(';')
            : [];

        for (let i = 0; i < names.length; i++) {
          const appUrl = urls[i] || urls[0];
          if (isDangerousUrl(appUrl)) {
            logger.log(
              `Skipping Docker app "${names[i] || names[0]}": unsafe URL scheme`,
              'WARN'
            );
            continue;
          }

          const rawIcon = icons[i] || 'docker';
          const safeIcon = isDangerousUrl(rawIcon) ? 'docker' : rawIcon;
          if (safeIcon !== rawIcon) {
            logger.log(
              `Ignoring unsafe icon URL for Docker app "${names[i] || names[0]}"`,
              'WARN'
            );
          }

          dockerApps.push({
            name: names[i] || names[0],
            url: appUrl,
            icon: safeIcon,
          });
        }
      }
    }

    // Docker's icon rules: 'custom' never overrides an existing icon, and the
    // default 'docker' icon never overrides a non-docker icon already set.
    const iconRule = {
      forUpdate: (item, app) =>
        item.icon === 'custom' ||
        (item.icon === 'docker' && app.icon != 'docker')
          ? undefined
          : item.icon,
      forCreate: (item) => (item.icon === 'custom' ? 'docker' : item.icon),
    };

    const plan = computeSyncPlan(apps, dockerApps, {
      source: 'docker',
      unpinStopped: unpinStoppedApps,
      iconRule,
    });

    await applySyncPlan(plan);
  }
};

useDocker.buildDockerRequest = buildDockerRequest;
useDocker.isValidDockerHost = isValidDockerHost;
useDocker.stripTrailingSlashes = stripTrailingSlashes;
useDocker.dockerGet = dockerGet;
useDocker.MAX_DOCKER_BODY_BYTES = MAX_DOCKER_BODY_BYTES;

module.exports = useDocker;
