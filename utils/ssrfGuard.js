'use strict';

const dns = require('node:dns').promises;
const net = require('node:net');

const BLOCKED_METADATA_HOSTNAMES = new Set([
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
  'instance-data.ec2.internal',
  'metadata.azure.com',
  'metadata.packet.net',
  'metadata.platformequinix.com',
  'metadata.tencentyun.com',
]);

const stripTrailingDots = (str) => {
  let end = str.length;
  while (end > 0 && str.charCodeAt(end - 1) === 46 /* '.' */) {
    end -= 1;
  }
  return end === str.length ? str : str.slice(0, end);
};

const stripBracketsAndZone = (raw) => {
  let host = String(raw || '').trim().toLowerCase();
  if (host.startsWith('[') && host.endsWith(']')) {
    host = host.slice(1, -1);
  }
  const zoneIdx = host.indexOf('%');
  if (zoneIdx !== -1) {
    host = host.slice(0, zoneIdx);
  }
  return host;
};

const parseIpv6Hextets = (ip) => {
  let addr = stripBracketsAndZone(ip);
  const lastColon = addr.lastIndexOf(':');
  const tail = lastColon >= 0 ? addr.slice(lastColon + 1) : '';
  if (tail.includes('.')) {
    if (net.isIP(tail) !== 4) return null;
    const octets = tail.split('.').map(Number);
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    addr = `${addr.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const halves = addr.split('::');
  if (halves.length > 2) return null;

  const parsePart = (part) => {
    if (!part) return [];
    const groups = part.split(':');
    const out = [];
    for (const g of groups) {
      if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
      out.push(parseInt(g, 16));
    }
    return out;
  };

  const left = parsePart(halves[0]);
  if (left === null) return null;

  if (halves.length === 1) {
    return left.length === 8 ? left : null;
  }

  const right = parsePart(halves[1]);
  if (right === null) return null;

  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;

  return [...left, ...new Array(missing).fill(0), ...right];
};

const isBlockedIpv4Octets = (a, b, c, d) => {
  // 169.254.0.0/16: IPv4 link-local & AWS/GCP/Azure/DO/Oracle cloud metadata
  if (a === 169 && b === 254) return true;
  // 100.100.100.200/32: Alibaba Cloud instance metadata
  if (a === 100 && b === 100 && c === 100 && d === 200) return true;
  // 192.0.0.192/32: Oracle Cloud legacy metadata
  if (a === 192 && b === 0 && c === 0 && d === 192) return true;
  return false;
};

const isBlockedEmbeddedIpv4 = (hi, lo) =>
  isBlockedIpv4Octets((hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff);

// Returns true if `ip` is a cloud metadata or link-local IP address (IPv4 or IPv6),
// including IPv4-mapped, NAT64, 6to4, and IPv4-compatible IPv6 encodings.
// Loopback and RFC1918 LAN addresses remain allowed for self-hosted services.
const isBlockedMetadataIp = (rawIp) => {
  const ip = stripBracketsAndZone(rawIp);
  if (!ip) return false;

  const family = net.isIP(ip);
  if (family === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return false;
    }
    return isBlockedIpv4Octets(parts[0], parts[1], parts[2], parts[3]);
  }

  if (family === 6) {
    const h = parseIpv6Hextets(ip);
    if (!h) return false;

    // fe80::/10: IPv6 link-local unicast
    if ((h[0] & 0xffc0) === 0xfe80) return true;

    // fd00:ec2::254/128: AWS IMDSv2 IPv6 endpoint
    if (
      h[0] === 0xfd00 &&
      h[1] === 0x0ec2 &&
      h[2] === 0 &&
      h[3] === 0 &&
      h[4] === 0 &&
      h[5] === 0 &&
      h[6] === 0 &&
      h[7] === 0x0254
    ) {
      return true;
    }

    // ::ffff:0:0/96: IPv4-mapped IPv6
    if (
      h[0] === 0 &&
      h[1] === 0 &&
      h[2] === 0 &&
      h[3] === 0 &&
      h[4] === 0 &&
      h[5] === 0xffff
    ) {
      return isBlockedEmbeddedIpv4(h[6], h[7]);
    }

    // 64:ff9b::/96 (RFC 6052) and 64:ff9b:1::/48 (RFC 8215): NAT64
    if (h[0] === 0x0064 && h[1] === 0xff9b) {
      if (h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0) {
        return isBlockedEmbeddedIpv4(h[6], h[7]);
      }
      if (h[2] === 0x0001) {
        return isBlockedEmbeddedIpv4(h[6], h[7]);
      }
    }

    // 2002::/16: 6to4
    if (h[0] === 0x2002) {
      return isBlockedEmbeddedIpv4(h[1], h[2]);
    }

    // ::/96 (excluding :: and ::1): deprecated IPv4-compatible IPv6
    if (
      h[0] === 0 &&
      h[1] === 0 &&
      h[2] === 0 &&
      h[3] === 0 &&
      h[4] === 0 &&
      h[5] === 0 &&
      (h[6] !== 0 || h[7] > 1)
    ) {
      return isBlockedEmbeddedIpv4(h[6], h[7]);
    }
  }

  return false;
};

const isBlockedMetadataHostname = (rawHostname) => {
  if (typeof rawHostname !== 'string') return false;
  const trimmed = rawHostname.trim();
  if (!trimmed) return false;

  const cleaned = stripTrailingDots(stripBracketsAndZone(trimmed));
  if (!cleaned) return false;

  if (
    BLOCKED_METADATA_HOSTNAMES.has(cleaned) ||
    cleaned.endsWith('.metadata.google.internal')
  ) {
    return true;
  }

  if (isBlockedMetadataIp(cleaned)) {
    return true;
  }

  // Canonicalize numeric/octal/hex IPv4 encodings (e.g. 2852039166, 0251.0376.0251.0376)
  // via WHATWG URL parsing when caller passed a raw hostname.
  if (!trimmed.includes('/') && !trimmed.includes('?') && !trimmed.includes('#')) {
    try {
      const canonical = stripTrailingDots(
        stripBracketsAndZone(new URL(`http://${trimmed}`).hostname)
      );
      if (canonical && canonical !== cleaned) {
        if (
          BLOCKED_METADATA_HOSTNAMES.has(canonical) ||
          canonical.endsWith('.metadata.google.internal') ||
          isBlockedMetadataIp(canonical)
        ) {
          return true;
        }
      }
    } catch {
      // Ignore parse failures; caller handles invalid hostnames.
    }
  }

  return false;
};

const isBlockedMetadataUrl = (rawUrl) => {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return isBlockedMetadataHostname(parsed.hostname);
  } catch {
    return false;
  }
};

const createSsrfError = (message = 'Blocked cloud metadata or link-local target') => {
  const err = new Error(message);
  err.code = 'ERR_SSRF_BLOCKED';
  return err;
};

// Validate a URL synchronously against metadata/link-local hostnames & IP literals,
// and asynchronously against DNS A/AAAA resolution to mitigate DNS rebinding to
// cloud metadata or link-local endpoints.
const assertSafeTargetUrl = async (rawUrl, { lookup = dns.lookup } = {}) => {
  const parsed = rawUrl instanceof URL ? rawUrl : new URL(String(rawUrl));
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    const err = new Error('Unsupported URL protocol');
    err.code = 'ERR_UNSUPPORTED_PROTOCOL';
    throw err;
  }

  if (isBlockedMetadataHostname(parsed.hostname)) {
    throw createSsrfError();
  }

  const host = stripTrailingDots(stripBracketsAndZone(parsed.hostname));
  if (!host || net.isIP(host) !== 0) {
    return parsed;
  }

  if (typeof lookup === 'function') {
    let records;
    try {
      records = await lookup(host, { all: true });
    } catch {
      // Let the caller's HTTP client handle DNS errors (or test mocks) normally.
      return parsed;
    }

    const list = Array.isArray(records) ? records : records ? [records] : [];
    for (const entry of list) {
      const address = typeof entry === 'string' ? entry : entry && entry.address;
      if (address && isBlockedMetadataIp(address)) {
        throw createSsrfError();
      }
    }
  }

  return parsed;
};

module.exports = {
  BLOCKED_METADATA_HOSTNAMES,
  isBlockedMetadataIp,
  isBlockedMetadataHostname,
  isBlockedMetadataUrl,
  assertSafeTargetUrl,
};
