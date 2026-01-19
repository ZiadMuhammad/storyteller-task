const config = require('../config');

const logLevels = {
  ERROR: 0,
  WARN: 1,
  INFO: 2,
  DEBUG: 3,
};

const currentLevel = config.nodeEnv === 'production' ? logLevels.INFO : logLevels.DEBUG;

function formatLog(level, message, meta = {}) {
  const timestamp = new Date().toISOString();
  return JSON.stringify({
    timestamp,
    level,
    message,
    ...meta,
  });
}

const logger = {
  error: (message, meta) => {
    if (currentLevel >= logLevels.ERROR) {
      console.error(formatLog('ERROR', message, meta));
    }
  },
  warn: (message, meta) => {
    if (currentLevel >= logLevels.WARN) {
      console.warn(formatLog('WARN', message, meta));
    }
  },
  info: (message, meta) => {
    if (currentLevel >= logLevels.INFO) {
      console.log(formatLog('INFO', message, meta));
    }
  },
  debug: (message, meta) => {
    if (currentLevel >= logLevels.DEBUG) {
      console.log(formatLog('DEBUG', message, meta));
    }
  },
};

module.exports = logger;

