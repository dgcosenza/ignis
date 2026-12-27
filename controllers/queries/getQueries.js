const asyncWrapper = require('../../middleware/asyncWrapper');
const queriesStore = require('../../utils/queriesStore');

// @desc      Get custom queries file
// @route     GET /api/queries
// @access    Public
const getQueries = asyncWrapper(async (req, res, next) => {
  const queries = await queriesStore.readQueries();

  res.set('Cache-Control', req.isAuthenticated ? 'no-store' : 'no-cache');
  res.status(200).json({
    success: true,
    data: queries,
  });
});

module.exports = getQueries;
