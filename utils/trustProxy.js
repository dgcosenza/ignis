'use strict';

// Parse TRUST_PROXY safely: allow positive integer hop count or "loopback",
// reject negative numbers, booleans, and arbitrary strings.
const parseTrustProxy = (raw) => {
  if (raw === undefined || raw === null || raw === '') return false;
  const trimmed = String(raw).trim();
  if (!trimmed || trimmed.toLowerCase() === 'false' || trimmed === '0') {
    return false;
  }
  if (trimmed.toLowerCase() === 'loopback') {
    return 'loopback';
  }
  if (/^\d+$/.test(trimmed)) {
    const hops = Number(trimmed);
    if (Number.isSafeInteger(hops) && hops > 0) {
      return hops;
    }
  }
  return false;
};

module.exports = {
  parseTrustProxy,
};
