const { Sequelize } = require('sequelize');
const { join } = require('path');
const { createMigrator } = require('./migrator');

// Utils
const backupDB = require('./utils/backupDb');
const Logger = require('../utils/Logger');
const { initRevocationStore } = require('../utils/tokenRevocation');
const { initRateLimitStore } = require('../utils/authRateLimit');
const { initSecurityStore } = require('../utils/authSecurityStore');
const logger = new Logger();

const sequelize = new Sequelize({
  dialect: 'sqlite',
  storage: './data/db.sqlite',
  logging: false,
});

const migrator = createMigrator({
  sequelize,
  dir: join(__dirname, 'migrations'),
  logger,
});

const connectDB = async () => {
  try {
    await sequelize.authenticate();

    // FKs for connection
    await sequelize.query('PRAGMA foreign_keys = ON;');

    // Concurrency/throughput: WAL lets readers (public page loads) run alongside
    // a writer (scheduled jobs, reorders, edits) instead of serializing; the busy
    // timeout avoids spurious SQLITE_BUSY "database is locked" errors; NORMAL
    // synchronous is the recommended, safe pairing with WAL; MEMORY temp_store
    // and an 8 MiB page cache keep small dashboard queries hot.
    await sequelize.query('PRAGMA journal_mode = WAL;');
    await sequelize.query('PRAGMA busy_timeout = 5000;');
    await sequelize.query('PRAGMA synchronous = NORMAL;');
    await sequelize.query('PRAGMA temp_store = MEMORY;');
    await sequelize.query('PRAGMA cache_size = -8000;');
    // Flush WAL frames into db.sqlite before copying a startup backup so the
    // snapshot never misses recently committed writes.
    await sequelize.query('PRAGMA wal_checkpoint(TRUNCATE);');
    logger.log(
      'SQLite PRAGMAs set: foreign_keys=ON, journal_mode=WAL, busy_timeout=5000, synchronous=NORMAL, temp_store=MEMORY, cache_size=-8000'
    );

    backupDB();

    const executed = await migrator.executed();
    logger.log(
      `Executed migrations: ${
        executed.length ? executed.join(', ') : '(none)'
      }`
    );

    const pending = await migrator.pending();
    logger.log(
      `Pending migrations: ${
        pending.length ? pending.join(', ') : '(none)'
      }`
    );

    if (pending.length > 0) {
      logger.log('Executing pending migrations');
      await migrator.up();
      logger.log('Migrations completed');
    }

    const hydratedRevocations = await initRevocationStore(sequelize);
    await initRateLimitStore(sequelize);
    await initSecurityStore(sequelize);
    logger.log(
      `Persistent SQLite auth stores initialized (active revoked sessions loaded: ${hydratedRevocations})`
    );

    logger.log('Connected to database');
  } catch (error) {
    logger.log(`Unable to connect to the database: ${error.message}`, 'ERROR');
    process.exit(1);
  }
};

module.exports = {
  connectDB,
  sequelize,
};
