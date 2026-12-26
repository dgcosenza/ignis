const asyncWrapper = require('../../middleware/asyncWrapper');
const queriesStore = require('../../utils/queriesStore');

// @desc      Delete query
// @route     DELETE /api/queries/:prefix
// @access    Private
const deleteQuery = asyncWrapper(async (req, res, next) => {
  const queries = await queriesStore.readQueries();

  const remaining = queries.filter((q) => q.prefix !== req.params.prefix);
  await queriesStore.writeQueries(remaining);

  res.status(200).json({
    success: true,
    data: remaining,
  });
});

module.exports = deleteQuery;
