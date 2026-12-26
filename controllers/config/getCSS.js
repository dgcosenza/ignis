const { readFile } = require('fs/promises');
const { join } = require('path');
const asyncWrapper = require('../../middleware/asyncWrapper');

const CSS_PATH = join(__dirname, '../../public/flame.css');

// @desc      Get custom CSS file
// @route     GET /api/config/0/css
// @access    Public
const getCSS = asyncWrapper(async (req, res, next) => {
  let content = '';
  try {
    content = await readFile(CSS_PATH, 'utf8');
  } catch (err) {
    if (!err || err.code !== 'ENOENT') {
      throw err;
    }
  }

  res.status(200).json({
    success: true,
    data: content,
  });
});

module.exports = getCSS;
