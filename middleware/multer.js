const fs = require('fs');
const path = require('path');
const multer = require('multer');
const ErrorResponse = require('../utils/ErrorResponse');

const UPLOADS_DIR = path.resolve(__dirname, '..', 'data', 'uploads');

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (req, file, cb) => {
    // basename() strips any path components so a crafted originalname like
    // "../../server.js" can't escape the uploads directory (path traversal).
    // Replacing non-allowlisted chars also avoids spaces, #, ?, % in URLs.
    const ext = path.extname(file.originalname).toLowerCase();
    const stem =
      path
        .basename(file.originalname, path.extname(file.originalname))
        .replace(/[^a-zA-Z0-9._-]/g, '_')
        .replace(/^\.+/, '')
        .slice(0, 80) || 'icon';
    cb(null, `${Date.now()}--${stem}${ext}`);
  },
});

const supportedMimes = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/svg+xml',
  'image/x-icon',
  'image/vnd.microsoft.icon',
  'image/webp',
]);
const supportedExts = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.svg',
  '.ico',
  '.webp',
]);

const fileFilter = (req, file, cb) => {
  // Require BOTH an exact allowlisted full MIME type and a matching extension.
  // The MIME type is client-controlled (spoofable), so the extension check is
  // defense-in-depth on top of the /uploads sandbox (nosniff + restrictive CSP).
  const mime =
    typeof file.mimetype === 'string' ? file.mimetype.toLowerCase() : '';
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (!supportedMimes.has(mime) || !supportedExts.has(ext)) {
    return cb(
      new ErrorResponse(
        'Unsupported icon file type. Allowed formats: jpg, jpeg, png, svg, ico, webp',
        400
      )
    );
  }
  cb(null, true);
};

const upload = multer({
  storage,
  fileFilter,
  // Cap upload size/count so an authenticated user can't exhaust disk.
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
});

const uploadMiddleware = upload.single('icon');
uploadMiddleware.fileFilter = fileFilter;
uploadMiddleware.supportedMimes = supportedMimes;
uploadMiddleware.supportedExts = supportedExts;

module.exports = uploadMiddleware;
