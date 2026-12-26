const asyncWrapper = require('../../middleware/asyncWrapper');
const ErrorResponse = require('../../utils/ErrorResponse');
const queriesStore = require('../../utils/queriesStore');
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

  const queries = await queriesStore.readQueries();
  const queryIdx = queries.findIndex((q) => q.prefix === req.params.prefix);

  if (queryIdx === -1) {
    return next(
      new ErrorResponse(
        `Query with prefix "${req.params.prefix}" was not found`,
        404
      )
    );
  }

  const duplicate = queries.some(
    (q, idx) => idx !== queryIdx && q.prefix === query.prefix
  );
  if (duplicate) {
    return next(new ErrorResponse('Prefix must be unique', 400));
  }

  const updated = [
    ...queries.slice(0, queryIdx),
    query,
    ...queries.slice(queryIdx + 1),
  ];

  await queriesStore.writeQueries(updated);

  res.status(200).json({
    success: true,
    data: updated,
  });
});

module.exports = updateQuery;
