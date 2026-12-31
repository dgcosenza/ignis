'use strict';

module.exports = {
  login: require('./login'),
  logout: require('./logout'),
  session: require('./session'),
  validate: require('./validate'),
  ...require('./mfa'),
  ...require('./passkey'),
  ...require('./security'),
};
