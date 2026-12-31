const fs = require('fs');
const path = require('path');
const Logger = require('../Logger');
const logger = new Logger();

const SECRET_DIR = '/run/secrets';
const FILE_ENV_VARS = [
  'PASSWORD_HASH_FILE',
  'PASSWORD_FILE',
  'SESSION_SECRET_FILE',
  'SECRET_FILE',
  'USERNAME_FILE',
  'LOGIN_EMAIL_FILE',
  'IGNIS_EMAIL_FILE',
];

// Read Docker secrets: one file per secret in secretDir, named after the
// secret, value trimmed. Subdirectories are skipped and a missing dir yields
// {}. Same behavior as the docker-secret package this replaces (its 2.x
// releases ship babel-jest as a runtime dependency, ~900 packages).
const getSecrets = (secretDir = SECRET_DIR) => {
  const secrets = {};
  if (!fs.existsSync(secretDir)) return secrets;
  for (const file of fs.readdirSync(secretDir)) {
    const fullPath = path.join(secretDir, file);
    if (fs.lstatSync(fullPath).isDirectory()) continue;
    secrets[file] = fs.readFileSync(fullPath, 'utf8').trim();
  }
  return secrets;
};

const loadEnvFileSecrets = (envVars = FILE_ENV_VARS) => {
  for (const envVar of envVars) {
    const filePath = process.env[envVar];
    if (!filePath || !fs.existsSync(filePath)) continue;
    if (fs.lstatSync(filePath).isDirectory()) continue;

    const targetVar = envVar.replace(/_FILE$/, '');
    const value = fs.readFileSync(filePath, 'utf8').trim();
    if (value && process.env[targetVar] !== value) {
      process.env[targetVar] = value;
      logger.log(`${targetVar} was loaded from ${envVar}`);
    }
  }
};

const initDockerSecrets = (secretDir) => {
  try {
    const secrets = getSecrets(secretDir);

    for (const property in secrets) {
      const upperProperty = property.toUpperCase();

      if (secrets[property]) {
        process.env[upperProperty] = secrets[property];
        logger.log(`${upperProperty} was overwritten with docker secret value`);
      }
    }

    // Honor explicit *_FILE paths (e.g. PASSWORD_FILE=/run/secrets/password)
    if (secretDir === undefined) {
      loadEnvFileSecrets();
    }
  } catch (e) {
    logger.log(`Failed to initialize docker secrets. Error: ${e}`, 'ERROR');
  }
};

initDockerSecrets.getSecrets = getSecrets;
initDockerSecrets.loadEnvFileSecrets = loadEnvFileSecrets;

module.exports = initDockerSecrets;
