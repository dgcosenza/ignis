const asyncWrapper = require('../../middleware/asyncWrapper');
const ErrorResponse = require('../../utils/ErrorResponse');
const File = require('../../utils/File');
const { invalidateFlameCssCache } = require('../../utils/flameCssState');
const { join } = require('path');
const fs = require('fs');

// @desc      Update custom CSS file
// @route     PUT /api/config/0/css
// @access    Private
const updateCSS = asyncWrapper(async (req, res, next) => {
  const styles = req.body && req.body.styles;
  if (typeof styles !== 'string') {
    return next(new ErrorResponse('styles must be a string', 400));
  }

  const file = new File(join(__dirname, '../../public/flame.css'));
  file.write(styles, false);

  // Copy file to docker volume
  fs.copyFileSync(
    join(__dirname, '../../public/flame.css'),
    join(__dirname, '../../data/flame.css')
  );

  invalidateFlameCssCache();

  res.status(200).json({
    success: true,
    data: {},
  });
});

module.exports = updateCSS;
