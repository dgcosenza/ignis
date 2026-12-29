const fs = require('fs');
const path = require('path');
const multer = require('multer');
const ErrorResponse = require('../utils/ErrorResponse');
const { cleanupUploadedFile } = require('../utils/uploadCleanup');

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

const MIME_TO_EXTS = {
  'image/jpeg': new Set(['.jpg', '.jpeg']),
  'image/jpg': new Set(['.jpg', '.jpeg']),
  'image/png': new Set(['.png']),
  'image/svg+xml': new Set(['.svg']),
  'image/x-icon': new Set(['.ico']),
  'image/vnd.microsoft.icon': new Set(['.ico']),
  'image/webp': new Set(['.webp']),
};

const supportedMimes = new Set(Object.keys(MIME_TO_EXTS));
const supportedExts = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.svg',
  '.ico',
  '.webp',
]);

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const decodeXmlEntities = (str) =>
  str
    .replace(/&#x([0-9a-f]{1,6});?/gi, (_, hex) => {
      const cp = parseInt(hex, 16);
      return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#([0-9]{1,7});?/g, (_, dec) => {
      const cp = parseInt(dec, 10);
      return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&colon;/gi, ':')
    .replace(/&tab;/gi, '\t')
    .replace(/&newline;/gi, '\n');

const stripLeadingSvgProlog = (raw) => {
  let s = raw.replace(/^\uFEFF/, '').trimStart();
  let guard = 0;
  while (guard < 32) {
    guard += 1;
    if (s.startsWith('<?')) {
      const end = s.indexOf('?>');
      if (end === -1) return '';
      s = s.slice(end + 2).trimStart();
      continue;
    }
    if (s.startsWith('<!--')) {
      const end = s.indexOf('-->');
      if (end === -1) return '';
      s = s.slice(end + 3).trimStart();
      continue;
    }
    break;
  }
  return s;
};

const DANGEROUS_SVG_ELEMENTS_RE =
  /<\s*(?:script|foreignobject|iframe|object|embed|applet|meta|base|handler|listener|set)\b/i;
const SVG_EVENT_HANDLER_RE = /[\s/"'=]on[a-z]{2,30}\s*=/i;
const SVG_DOCTYPE_OR_ENTITY_RE = /<!\s*(?:doctype|entity)\b/i;
const DANGEROUS_SVG_URI_RE =
  /(?:javascript|vbscript):|data:(?:text\/html|application\/|image\/svg)/i;
const DANGEROUS_SVG_CSS_RE = /expression\s*\(|@import\b/i;

const validateSvgBuffer = (buf) => {
  if (!Buffer.isBuffer(buf) || buf.length === 0 || buf.includes(0)) {
    return { ok: false, error: 'Invalid SVG icon content' };
  }

  const text = buf.toString('utf8');
  const rootStart = stripLeadingSvgProlog(text);
  if (!/^<svg(?:[\s>/]|$)/i.test(rootStart)) {
    return { ok: false, error: 'Uploaded SVG must contain a root <svg> element' };
  }

  if (SVG_DOCTYPE_OR_ENTITY_RE.test(text)) {
    return { ok: false, error: 'SVG icons must not contain DOCTYPE or ENTITY declarations' };
  }

  const decoded = decodeXmlEntities(text);
  for (const candidate of [text, decoded]) {
    if (DANGEROUS_SVG_ELEMENTS_RE.test(candidate)) {
      return { ok: false, error: 'SVG icon contains disallowed active elements' };
    }
    if (SVG_EVENT_HANDLER_RE.test(candidate)) {
      return { ok: false, error: 'SVG icon contains disallowed event handlers' };
    }
    if (DANGEROUS_SVG_CSS_RE.test(candidate)) {
      return { ok: false, error: 'SVG icon contains disallowed CSS directives' };
    }
    const compact = candidate.replace(/[\x00-\x20]+/g, '');
    if (DANGEROUS_SVG_URI_RE.test(compact)) {
      return { ok: false, error: 'SVG icon contains disallowed URI schemes' };
    }
  }

  return { ok: true };
};

const validateIconBuffer = (buf, ext) => {
  if (!Buffer.isBuffer(buf) || buf.length === 0) {
    return { ok: false, error: 'Uploaded icon file is empty' };
  }

  switch (ext) {
    case '.png':
      if (buf.length >= 8 && buf.subarray(0, 8).equals(PNG_MAGIC)) {
        return { ok: true };
      }
      return { ok: false, error: 'Uploaded file is not a valid PNG image' };

    case '.jpg':
    case '.jpeg':
      if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
        return { ok: true };
      }
      return { ok: false, error: 'Uploaded file is not a valid JPEG image' };

    case '.webp':
      if (
        buf.length >= 12 &&
        buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii') === 'WEBP'
      ) {
        return { ok: true };
      }
      return { ok: false, error: 'Uploaded file is not a valid WebP image' };

    case '.ico':
      if (
        buf.length >= 6 &&
        buf[0] === 0x00 &&
        buf[1] === 0x00 &&
        (buf[2] === 0x01 || buf[2] === 0x02) &&
        buf[3] === 0x00 &&
        (buf[4] | (buf[5] << 8)) >= 1
      ) {
        return { ok: true };
      }
      return { ok: false, error: 'Uploaded file is not a valid ICO image' };

    case '.svg':
      return validateSvgBuffer(buf);

    default:
      return {
        ok: false,
        error:
          'Unsupported icon file type. Allowed formats: jpg, jpeg, png, svg, ico, webp',
      };
  }
};

const validateUploadedIconFile = async (file, uploadsDir = UPLOADS_DIR) => {
  if (!file || typeof file.filename !== 'string' || !file.filename) {
    return { ok: false, error: 'Invalid uploaded file metadata' };
  }

  const baseDir = path.resolve(uploadsDir);
  const safeName = path.basename(file.filename);
  if (!safeName || safeName !== file.filename) {
    return { ok: false, error: 'Invalid uploaded file path' };
  }

  const resolvedTarget = path.resolve(baseDir, safeName);
  if (!resolvedTarget.startsWith(baseDir + path.sep)) {
    return { ok: false, error: 'Invalid uploaded file path' };
  }

  const ext = path.extname(safeName).toLowerCase();
  const buf = await fs.promises.readFile(resolvedTarget);
  return validateIconBuffer(buf, ext);
};

const fileFilter = (req, file, cb) => {
  // Require BOTH an exact allowlisted full MIME type AND a matching extension
  // for that specific MIME type. Post-upload magic-byte / SVG content checks
  // enforce the actual payload format before reaching route controllers.
  const mime =
    typeof file.mimetype === 'string' ? file.mimetype.toLowerCase() : '';
  const ext = path.extname(file.originalname || '').toLowerCase();
  const allowedExtsForMime = MIME_TO_EXTS[mime];
  if (!allowedExtsForMime || !allowedExtsForMime.has(ext)) {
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

const singleIconUpload = upload.single('icon');

const uploadMiddleware = (req, res, next) => {
  singleIconUpload(req, res, async (err) => {
    if (err) return next(err);
    if (!req.file) return next();

    try {
      const check = await validateUploadedIconFile(req.file);
      if (!check.ok) {
        cleanupUploadedFile(req.file);
        req.file = undefined;
        return next(new ErrorResponse(check.error, 400));
      }
      return next();
    } catch (validationErr) {
      cleanupUploadedFile(req.file);
      req.file = undefined;
      return next(validationErr);
    }
  });
};

uploadMiddleware.fileFilter = fileFilter;
uploadMiddleware.supportedMimes = supportedMimes;
uploadMiddleware.supportedExts = supportedExts;
uploadMiddleware.validateIconBuffer = validateIconBuffer;
uploadMiddleware.validateUploadedIconFile = validateUploadedIconFile;

module.exports = uploadMiddleware;
