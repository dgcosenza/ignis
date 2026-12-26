const asyncWrapper = require('../../middleware/asyncWrapper');
const ErrorResponse = require('../../utils/ErrorResponse');
const queriesStore = require('../../utils/queriesStore');
const { isDangerousUrl } = require('../../utils/urlSafety');

const sanitizeQuery = (body) => {
  if (!body || typeof body !== 'object') return null;
  const { name, prefix, template } = body;
  if (
    typeof name !== 'string' ||
    typeof prefix !== 'string' ||
    typeof template !== 'string' ||
    !name.trim() ||
    !prefix.trim() ||
    !template.trim()
  ) {
    return null;
  }
  return {
    name: name.trim(),
    prefix: prefix.trim(),
    template: template.trim(),
  };
};

// @desc      Add custom search query
// @route     POST /api/queries
// @access    Private
const addQuery = asyncWrapper(async (req, res, next) => {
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
  const prefixes = queries.map((q) => q.prefix);

  if (prefixes.includes(query.prefix)) {
    return next(new ErrorResponse('Prefix must be unique', 400));
  }

  queries.push(query);
  await queriesStore.writeQueries(queries);

  res.status(201).json({
    success: true,
    data: query,
  });
});

addQuery.sanitizeQuery = sanitizeQuery;
module.exports = addQuery;
