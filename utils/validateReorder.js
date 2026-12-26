// Parse a strict integer value for reorder payloads. Rejects null, empty
// strings, booleans, arrays, objects, floats, and NaN/Infinity.
const parseStrictInteger = (value) => {
  if (typeof value === 'number') {
    return Number.isInteger(value) ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^-?\d+$/.test(trimmed)) return null;
    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) ? parsed : null;
  }
  return null;
};

const normalizeReorderEntries = (items) => {
  const normalized = [];
  for (const item of items) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return null;
    }
    const id = parseStrictInteger(item.id);
    const orderId = parseStrictInteger(item.orderId);
    if (id === null || orderId === null) {
      return null;
    }
    normalized.push({ id, orderId });
  }
  return normalized;
};

module.exports = {
  parseStrictInteger,
  normalizeReorderEntries,
};
