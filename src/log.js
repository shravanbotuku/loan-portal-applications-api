// One JSON object per line on stdout. Callers pass only ids, paths and status codes,
// never request bodies, so no personal data ends up in the logs.
export function log(level, msg, fields = {}) {
  console.log(JSON.stringify({ time: new Date().toISOString(), level, msg, ...fields }));
}
