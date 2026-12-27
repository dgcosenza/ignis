require('dotenv').config();
const http = require('http');

// Load Docker secrets (/run/secrets/*) and *_FILE env vars before SECRET or
// PASSWORD validation so secret-only deployments start cleanly.
const initDockerSecrets = require('./utils/init/initDockerSecrets');
initDockerSecrets();

// Secret stuff
const { initializeSecret } = require('./utils/secret');
initializeSecret();

// Database
const { connectDB, sequelize } = require('./db');
const associateModels = require('./models/associateModels');

// Server
const api = require('./api');
const jobs = require('./utils/jobs');
const Socket = require('./Socket');
const Sockets = require('./Sockets');

// Utils
const initApp = require('./utils/init');
const normalizeTheme = require('./utils/init/normalizeTheme');
const { initializePasswordAuth } = require('./utils/passwordAuth');
const Logger = require('./utils/Logger');
const logger = new Logger();

(async () => {
  const PORT = process.env.PORT || 5005;

  // Password hardening: validate Argon2id PASSWORD_HASH (preferred) or hash
  // legacy PASSWORD once at startup with Argon2id and clear plaintext from env.
  try {
    await initializePasswordAuth();
  } catch (err) {
    logger.log(err && err.message ? err.message : String(err), 'ERROR');
    process.exit(1);
  }

  // Init app
  await initApp();
  await connectDB();
  // On a fresh install, migration 01_new-config rewrites config.json from
  // initialConfig.json after initApp has normalized it, putting the theme
  // name back. The client expects "primary;accent;background", so without
  // this second pass new visitors get an unstyled page until the next
  // restart. A no-op once the theme is already normalized.
  await normalizeTheme();
  await associateModels();
  const jobHandle = await jobs();

  // Create server for Express API and WebSockets
  const server = http.createServer();
  server.headersTimeout = 15000;
  server.requestTimeout = 30000;
  server.on('request', api);

  // Register weatherSocket
  const weatherSocket = new Socket(server);
  Sockets.registerSocket('weather', weatherSocket);

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.log(`Received ${signal}, shutting down gracefully`);

    const forceTimer = setTimeout(() => {
      logger.log('Graceful shutdown timed out, forcing exit', 'WARN');
      process.exit(1);
    }, 5000);
    forceTimer.unref();

    try {
      if (jobHandle && typeof jobHandle.stop === 'function') {
        jobHandle.stop();
      }
      await weatherSocket.close();
      await new Promise((resolve) => {
        server.close(() => resolve());
        if (typeof server.closeIdleConnections === 'function') {
          server.closeIdleConnections();
        }
      });
      try {
        await sequelize.query('PRAGMA wal_checkpoint(TRUNCATE);');
        await sequelize.query('PRAGMA optimize;');
      } catch (err) {
        logger.log(`SQLite shutdown maintenance failed: ${err.message}`, 'WARN');
      }
      await sequelize.close().catch(() => {});
      await api.closeAccessLog();
    } finally {
      clearTimeout(forceTimer);
    }
    process.exit(0);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  server.listen(PORT, () => {
    logger.log(
      `Server is running on port ${PORT} in ${process.env.NODE_ENV} mode`
    );
  });
})();
