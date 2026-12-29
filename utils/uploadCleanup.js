'use strict';

const fs = require('fs');
const path = require('path');

const UPLOADS_DIR = path.resolve(__dirname, '..', 'data', 'uploads');

// Safely remove an uploaded icon file, strictly confined to UPLOADS_DIR.
// Rejects path separators, traversal segments, NUL bytes, and any path outside
// the canonical uploads directory.
const cleanupUploadedFile = (file, uploadsDir = UPLOADS_DIR) => {
  if (!file || typeof file !== 'object') return false;

  const baseDir = path.resolve(uploadsDir);
  const rawName =
    typeof file.filename === 'string' && file.filename
      ? file.filename
      : typeof file.path === 'string' && file.path
        ? path.basename(file.path)
        : '';

  if (
    !rawName ||
    rawName.includes('/') ||
    rawName.includes('\\') ||
    rawName.includes('\0')
  ) {
    return false;
  }

  const safeName = path.basename(rawName);
  if (
    !safeName ||
    safeName === '.' ||
    safeName === '..' ||
    safeName !== rawName
  ) {
    return false;
  }

  const resolvedTarget = path.resolve(baseDir, safeName);
  if (!resolvedTarget.startsWith(baseDir + path.sep)) {
    return false;
  }

  // If multer supplied file.path, confirm it points to the exact same file inside baseDir.
  if (typeof file.path === 'string' && file.path) {
    const resolvedInput = path.resolve(file.path);
    if (
      !resolvedInput.startsWith(baseDir + path.sep) ||
      resolvedInput !== resolvedTarget
    ) {
      return false;
    }
  }

  fs.promises.unlink(resolvedTarget).catch(() => {});
  return true;
};

module.exports = {
  UPLOADS_DIR,
  cleanupUploadedFile,
};
