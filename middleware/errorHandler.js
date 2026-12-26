const Logger = require('../utils/Logger');
const logger = new Logger();

const mapKnownError = (err) => {
  if (!err || typeof err !== 'object') return null;

  if (err.name === 'MulterError') {
    const statusCode = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    return {
      statusCode,
      message: err.message || 'File upload error',
    };
  }

  if (
    err.name === 'SequelizeValidationError' ||
    err.name === 'SequelizeUniqueConstraintError'
  ) {
    const firstMsg =
      Array.isArray(err.errors) && err.errors[0] && err.errors[0].message
        ? err.errors[0].message
        : err.message || 'Validation error';
    return {
      statusCode: 400,
      message: firstMsg,
    };
  }

  return null;
};

const errorHandler = (err, req, res, next) => {
  const realMessage = err && err.message ? err.message : 'Server Error';

  // Always log the real message for operators.
  logger.log(realMessage.split(',')[0], 'ERROR');

  if (process.env.NODE_ENV == 'development') {
    console.log(err);
  }

  const mapped = mapKnownError(err);

  // "Operational" errors carry an explicit statusCode (e.g. ErrorResponse 4xx,
  // body-parser 400/413, MulterError, Sequelize validation errors) and a
  // message safe to show the client. For unexpected 500s return a generic
  // message in production so we don't leak internal detail.
  const isOperational =
    mapped !== null || (err && typeof err.statusCode === 'number');
  const statusCode = mapped
    ? mapped.statusCode
    : isOperational
      ? err.statusCode
      : 500;
  const clientMessage = mapped
    ? mapped.message
    : isOperational || process.env.NODE_ENV !== 'production'
      ? realMessage
      : 'Server Error';

  res.status(statusCode).json({
    success: false,
    error: clientMessage,
  });
};

module.exports = errorHandler;
