const path = require('path');
const { mkdir, readFile, writeFile } = require('fs/promises');

const DEFAULT_QUERIES_PATH = 'data/customQueries.json';

const cloneQueries = (queries) => queries.map((q) => ({ ...q }));

let cachedQueries = null;

const readQueries = async (filePath = DEFAULT_QUERIES_PATH) => {
  const isDefault = filePath === DEFAULT_QUERIES_PATH;
  if (isDefault && cachedQueries !== null) {
    return cloneQueries(cachedQueries);
  }

  let parsed;
  try {
    const raw = await readFile(filePath, 'utf8');
    parsed = JSON.parse(raw);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return [];
    }
    throw err;
  }

  const queries = Array.isArray(parsed && parsed.queries) ? parsed.queries : [];
  if (isDefault) {
    cachedQueries = cloneQueries(queries);
  }
  return cloneQueries(queries);
};

const writeQueries = async (queries, filePath = DEFAULT_QUERIES_PATH) => {
  const list = Array.isArray(queries) ? queries : [];
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, JSON.stringify({ queries: list }));
  if (filePath === DEFAULT_QUERIES_PATH) {
    cachedQueries = cloneQueries(list);
  }
};

const setCache = (queries) => {
  cachedQueries = Array.isArray(queries) ? cloneQueries(queries) : null;
};

const clearCache = () => {
  cachedQueries = null;
};

module.exports = {
  DEFAULT_QUERIES_PATH,
  readQueries,
  writeQueries,
  setCache,
  clearCache,
};
