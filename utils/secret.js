const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Logger = require('./Logger');
const logger = new Logger();

const defaultDataDir = path.join(__dirname, '..', 'data');

// Preserve compatibility with both upstream pawelmalak/flame (`data/.secret`)
// and Flame-Revamped (`data/secret.key`). New installations write `data/.secret`
// with strict 0600 permissions.
const resolveSecretPath = (dataDir = defaultDataDir) => {
  const dotSecret = path.join(dataDir, '.secret');
  const legacyKey = path.join(dataDir, 'secret.key');
  if (fs.existsSync(dotSecret)) {
    return dotSecret;
  }
  if (fs.existsSync(legacyKey)) {
    return legacyKey;
  }
  return dotSecret;
};

const getSigningSecret = (env = process.env) => {
  if (env && typeof env.SESSION_SECRET === 'string') {
    const sessionSecret = env.SESSION_SECRET.trim();
    if (sessionSecret && sessionSecret !== 'CHANGE_ME') {
      return sessionSecret;
    }
  }
  if (env && typeof env.SECRET === 'string') {
    const secret = env.SECRET.trim();
    if (secret && secret !== 'CHANGE_ME') {
      return secret;
    }
  }
  return '';
};

const initializeSecret = (dataDir = defaultDataDir) => {
  // Dedicated SESSION_SECRET / SESSION_SECRET_FILE decouples session signing
  // from legacy SECRET and password credentials when provided.
  if (
    process.env.SESSION_SECRET &&
    process.env.SESSION_SECRET.trim() &&
    process.env.SESSION_SECRET !== 'CHANGE_ME'
  ) {
    logger.log('Custom SESSION_SECRET environment variable found. Using it.');
    return;
  }

  // If user set a SECRET in their environment => respect it
  if (process.env.SECRET && process.env.SECRET !== 'CHANGE_ME') {
    logger.log('Custom SECRET environment variable found. Using it.');
    return;
  }

  try {
    const secretPath = resolveSecretPath(dataDir);
    const relLabel = path.join('data', path.basename(secretPath));

    // secret file already exists => read it => set env var
    if (fs.existsSync(secretPath)) {
      const secret = fs.readFileSync(secretPath, 'utf-8').trim();
      if (secret) {
        process.env.SECRET = secret;
        logger.log(`Loaded JWT secret from ${relLabel}`);
        return;
      }
    }

    // no secret file (or empty) => generate with strict 0600 permissions
    logger.log('No secret key found. Generating a new one.');
    fs.mkdirSync(dataDir, { recursive: true });
    const newSecret = crypto.randomBytes(64).toString('hex');
    fs.writeFileSync(secretPath, newSecret, { encoding: 'utf-8', mode: 0o600 });
    fs.chmodSync(secretPath, 0o600);

    process.env.SECRET = newSecret;
    logger.log(`Generated new JWT secret and saved to ${relLabel}`);
  } catch (err) {
    logger.log('CRITICAL: Could not load or generate a secret key.', 'ERROR');
    logger.log(err && err.message ? err.message : String(err), 'ERROR');

    process.exit(1);
  }
};

module.exports = { initializeSecret, resolveSecretPath, getSigningSecret };
