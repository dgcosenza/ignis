const asyncWrapper = require('../../middleware/asyncWrapper');
const ErrorResponse = require('../../utils/ErrorResponse');
const File = require('../../utils/File');
const { isDangerousUrl } = require('../../utils/urlSafety');
const { sanitizeQuery } = require('./addQuery');

// @desc      Update query
// @route     PUT /api/queries/:prefix
// @access    Private
const updateQuery = asyncWrapper(async (req, res, next) => {
  const query = sanitizeQuery(req.body);
  if (!query) {
    return next(
      new ErrorResponse('name, prefix and template must be non-empty strings', 400)
    );
  }

  if (isDangerousUrl(query.template)) {
    return next(new ErrorResponse('Invalid URL scheme', 400));
  }

  const file = new File('data/customQueries.json');
  let content = JSON.parse(file.read());

  let queryIdx = content.queries.findIndex(
    (q) => q.prefix === req.params.prefix
  );

  // query found
  if (queryIdx > -1) {
    const duplicate = content.queries.some(
      (q, idx) => idx !== queryIdx && q.prefix === query.prefix
    );
    if (duplicate) {
      return next(new ErrorResponse('Prefix must be unique', 400));
    }

    content.queries = [
      ...content.queries.slice(0, queryIdx),
      query,
      ...content.queries.slice(queryIdx + 1),
    ];
  }

  file.write(content, true);

  res.status(200).json({
    success: true,
    data: content.queries,
  });
});

module.exports = updateQuery;
