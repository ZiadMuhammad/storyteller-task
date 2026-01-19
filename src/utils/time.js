function nowMs() {
  return Date.now();
}

function unixMsToISO(ms) {
  return new Date(ms).toISOString();
}

function daysAgoMs(days) {
  return nowMs() - days * 24 * 60 * 60 * 1000;
}

function minutesAgoMs(minutes) {
  return nowMs() - minutes * 60 * 1000;
}

module.exports = {
  nowMs,
  unixMsToISO,
  daysAgoMs,
  minutesAgoMs,
};

