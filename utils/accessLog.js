const fs = require('fs');
const path = require('path');

const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;
const MAX_PENDING_LINES = 500;

const parseMaxBytes = (raw) => {
  if (raw === undefined || raw === null || raw === '') return DEFAULT_MAX_BYTES;
  const parsed = Number(raw);
  if (Number.isSafeInteger(parsed) && parsed > 0) {
    return parsed;
  }
  return DEFAULT_MAX_BYTES;
};

const createRotatingAccessLog = ({
  filePath = path.join(process.cwd(), 'log', 'access.log'),
  maxBytes = parseMaxBytes(process.env.ACCESS_LOG_MAX_BYTES),
  onError = () => {},
} = {}) => {
  const backupPath = `${filePath}.1`;
  let stream = null;
  let currentBytes = 0;
  let rotating = false;
  let closed = false;
  let pending = [];

  const ensureDir = () => {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
  };

  const openStream = () => {
    ensureDir();
    try {
      currentBytes = fs.statSync(filePath).size;
    } catch {
      currentBytes = 0;
    }
    const nextStream = fs.createWriteStream(filePath, { flags: 'a' });
    nextStream.on('error', (err) => {
      onError(err);
    });
    stream = nextStream;
  };

  const flushPending = () => {
    if (closed || rotating || !stream) return;
    const queued = pending;
    pending = [];
    for (const chunk of queued) {
      write(chunk);
    }
  };

  const rotate = () => {
    if (rotating || closed) return;
    rotating = true;
    const oldStream = stream;
    stream = null;

    const finishRotation = () => {
      try {
        if (fs.existsSync(filePath)) {
          fs.renameSync(filePath, backupPath);
        }
      } catch (err) {
        onError(err);
      }
      currentBytes = 0;
      rotating = false;
      if (!closed) {
        openStream();
        flushPending();
      }
    };

    if (oldStream) {
      let done = false;
      const onceDone = () => {
        if (done) return;
        done = true;
        finishRotation();
      };
      oldStream.once('finish', onceDone);
      oldStream.once('close', onceDone);
      oldStream.once('error', onceDone);
      oldStream.end();
    } else {
      finishRotation();
    }
  };

  const write = (line) => {
    if (closed) return;
    const text = typeof line === 'string' ? line : String(line);
    const bytes = Buffer.byteLength(text, 'utf8');

    if (rotating) {
      if (pending.length < MAX_PENDING_LINES) {
        pending.push(text);
      }
      return;
    }

    if (!stream) {
      openStream();
    }

    if (currentBytes > 0 && currentBytes + bytes > maxBytes) {
      if (pending.length < MAX_PENDING_LINES) {
        pending.push(text);
      }
      rotate();
      return;
    }

    currentBytes += bytes;
    stream.write(text);
  };

  const close = () => {
    closed = true;
    pending = [];
    if (!stream) {
      return Promise.resolve();
    }
    const active = stream;
    stream = null;
    return new Promise((resolve) => {
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        resolve();
      };
      active.once('finish', done);
      active.once('close', done);
      active.once('error', done);
      active.end();
    });
  };

  openStream();

  return { write, close };
};

module.exports = {
  DEFAULT_MAX_BYTES,
  parseMaxBytes,
  createRotatingAccessLog,
};
