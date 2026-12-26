const ErrorResponse = require('../utils/ErrorResponse');

const requireBody = (keys) => (req, res, next) => {
  const body =
    req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? req.body
      : {};
  const missing = keys.filter(
    (key) => !Object.prototype.hasOwnProperty.call(body, key)
  );

  if (missing.length) {
    return next(new ErrorResponse(`'${missing[0]}' is required`, 400));
  }

  next();
};

module.exports = requireBody;
