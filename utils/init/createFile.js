const fs = require('fs');
const path = require('path');

const Logger = require('../Logger');
const logger = new Logger();

const createFile = async (file) => {
  const { name, msg, template, isJSON, paths } = file;

  const srcPath = path.join(__dirname, paths.src, name);
  const destPath = path.join(__dirname, paths.dest, name);

  // Make sure destination directory exists
  fs.mkdirSync(path.dirname(destPath), { recursive: true });

  // Check if file exists
  if (fs.existsSync(srcPath)) {
    if (path.resolve(srcPath) !== path.resolve(destPath)) {
      fs.copyFileSync(srcPath, destPath);
    }

    if (process.env.NODE_ENV == 'development') {
      logger.log(msg.found);
    }

    return;
  }

  // Create file if not
  fs.writeFileSync(destPath, isJSON ? JSON.stringify(template) : template);

  if (process.env.NODE_ENV == 'development') {
    logger.log(msg.created);
  }
};

module.exports = createFile;
