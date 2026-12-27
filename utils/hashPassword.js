#!/usr/bin/env node
'use strict';

const {
  DEFAULT_MEMORY,
  DEFAULT_PASSES,
  DEFAULT_PARALLELISM,
  hashArgon2id,
} = require('./argon2id');

const parseCliArgs = (argv) => {
  const opts = {
    memory: DEFAULT_MEMORY,
    passes: DEFAULT_PASSES,
    parallelism: DEFAULT_PARALLELISM,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      opts.help = true;
      return opts;
    }
    if (arg === '--memory' || arg === '-m') {
      opts.memory = Number(argv[++i]);
      continue;
    }
    if (arg === '--passes' || arg === '-t') {
      opts.passes = Number(argv[++i]);
      continue;
    }
    if (arg === '--parallelism' || arg === '-p') {
      opts.parallelism = Number(argv[++i]);
      continue;
    }
    throw new Error(
      `Unexpected argument "${arg}". Pass the password via stdin or interactive TTY (never as a CLI argument).`
    );
  }

  return opts;
};

const readPasswordFromStream = (input = process.stdin, promptOut = process.stderr) =>
  new Promise((resolve, reject) => {
    if (input.isTTY && typeof input.setRawMode === 'function') {
      promptOut.write('Password: ');
      const chunks = [];
      const wasRaw = input.isRaw;
      input.setRawMode(true);
      input.resume();

      const cleanup = () => {
        input.removeListener('data', onData);
        input.removeListener('error', onError);
        try {
          input.setRawMode(Boolean(wasRaw));
        } catch {
          // ignore restore errors on closed TTY
        }
        input.pause();
      };

      const onError = (err) => {
        cleanup();
        reject(err);
      };

      const onData = (buf) => {
        for (const byte of buf) {
          if (byte === 3) {
            // Ctrl+C
            cleanup();
            promptOut.write('\n');
            reject(new Error('Aborted'));
            return;
          }
          if (byte === 4 || byte === 10 || byte === 13) {
            // Ctrl+D, LF, CR
            cleanup();
            promptOut.write('\n');
            resolve(Buffer.from(chunks).toString('utf8'));
            return;
          }
          if (byte === 8 || byte === 127) {
            // Backspace / DEL
            chunks.pop();
            continue;
          }
          chunks.push(byte);
        }
      };

      input.on('data', onData);
      input.on('error', onError);
      return;
    }

    const buffers = [];
    input.on('data', (chunk) => {
      buffers.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    input.on('error', reject);
    input.on('end', () => {
      const raw = Buffer.concat(buffers).toString('utf8');
      resolve(raw.replace(/\r?\n$/, ''));
    });
  });

const main = async (argv = process.argv.slice(2)) => {
  const opts = parseCliArgs(argv);
  if (opts.help) {
    process.stdout.write(
      [
        'Usage: node utils/hashPassword.js [--memory 65536] [--passes 4] [--parallelism 1]',
        '',
        'Reads a password safely from TTY (no echo) or piped stdin and prints an',
        'RFC 9106 Argon2id PHC hash suitable for PASSWORD_HASH or PASSWORD_HASH_FILE.',
        '',
      ].join('\n')
    );
    return;
  }

  const password = await readPasswordFromStream(process.stdin, process.stderr);
  if (!password) {
    throw new Error('Empty password provided');
  }

  const hash = await hashArgon2id(password, {
    memory: opts.memory,
    passes: opts.passes,
    parallelism: opts.parallelism,
  });

  process.stdout.write(`${hash}\n`);
};

if (require.main === module) {
  main().catch((err) => {
    process.stderr.write(`Error: ${err.message}\n`);
    process.exit(1);
  });
}

module.exports = {
  parseCliArgs,
  readPasswordFromStream,
  main,
};
