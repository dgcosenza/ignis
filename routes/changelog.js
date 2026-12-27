const express = require('express');
const router = express.Router();
const { readFile } = require('fs/promises');
const path = require('path');
const Logger = require('../utils/Logger');

const logger = new Logger();

// CHANGELOG.md only changes on deploy, so read it once. A failed read throws
// before the assignment, so it is never cached.
let cachedChangelog = null;

router.get('/', async (req, res) => {
  try {
    if (cachedChangelog === null) {
      const changelogPath = path.join(__dirname, '../CHANGELOG.md');
      cachedChangelog = await readFile(changelogPath, 'utf8');
    }
    res.set('Cache-Control', req.isAuthenticated ? 'no-store' : 'no-cache');
    res.type('text/plain').send(cachedChangelog);
  } catch (error) {
    logger.log(`Error reading changelog: ${error && error.message}`, 'ERROR');
    res.status(500).send('Error reading changelog file');
  }
});

module.exports = router;
