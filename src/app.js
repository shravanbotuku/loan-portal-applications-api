import { randomUUID } from 'node:crypto';
import { log } from './log.js';
import { inc, observeDuration, render } from './metrics.js';
import { validateApplication } from './validate.js';
import { submitToReview, ReviewError } from './reviewClient.js';

const MAX_BODY_BYTES = 16 * 1024;

// Builds the request handler. Settings come in as arguments so tests can change them.
// `state.shuttingDown` is set by server.js on SIGTERM so /readyz tells the platform to
// stop sending traffic while in-flight requests finish.
export function createHandler({ reviewBaseUrl, reviewTimeoutMs, state = { shuttingDown: false } }) {
  return async function handler(req, res) {
    const started = process.hrtime.bigint();
    const requestId = pickRequestId(req.headers['x-request-id']);
    const path = new URL(req.url, 'http://localhost').pathname;
    const route = routeName(req.method, path);

    res.setHeader('x-request-id', requestId);
    try {
      await dispatch(route, req, res, { requestId, reviewBaseUrl, reviewTimeoutMs, state });
    } catch (err) {
      log('error', 'unhandled error', { requestId, error: err.message });
      if (!res.headersSent) sendJson(res, 500, { error: 'internal error' });
    }

    const seconds = Number(process.hrtime.bigint() - started) / 1e9;
    inc('http_requests_total', { route, method: req.method, status: res.statusCode });
    observeDuration(route, seconds);
    // Probe and scrape calls are frequent and boring: keep them out of the logs.
    if (route !== 'healthz' && route !== 'readyz' && route !== 'metrics') {
      log('info', 'request', {
        requestId, method: req.method, path: route === 'unmatched' ? '(unmatched)' : path,
        status: res.statusCode, durationMs: Math.round(seconds * 1000),
      });
    }
  };
}

// Fixed route names (not the raw path) keep metric labels bounded.
function routeName(method, path) {
  if (path === '/healthz') return 'healthz';
  if (path === '/readyz') return 'readyz';
  if (path === '/metrics') return 'metrics';
  if (path === '/v1/applications') return 'applications';
  return 'unmatched';
}

async function dispatch(route, req, res, ctx) {
  if (route === 'healthz' && req.method === 'GET') return sendJson(res, 200, { status: 'ok' });

  if (route === 'readyz' && req.method === 'GET') {
    // Ready means "this pod can take traffic". It does NOT check loan-review: if that is
    // down, every pod would turn unready and the whole service would disappear.
    return ctx.state.shuttingDown
      ? sendJson(res, 503, { status: 'shutting down' })
      : sendJson(res, 200, { status: 'ready' });
  }

  if (route === 'metrics' && req.method === 'GET') {
    res.writeHead(200, { 'content-type': 'text/plain; version=0.0.4' });
    return res.end(render());
  }

  if (route === 'applications') {
    if (req.method !== 'POST') {
      res.setHeader('allow', 'POST');
      return sendJson(res, 405, { error: 'method not allowed' });
    }
    return submitApplication(req, res, ctx);
  }

  return sendJson(res, 404, { error: 'not found' });
}

async function submitApplication(req, res, ctx) {
  const body = await readJson(req);
  if (body.error) return sendJson(res, body.status, { error: body.error });

  const checked = validateApplication(body.value);
  if (checked.error) return sendJson(res, 400, { error: checked.error });

  try {
    const applicationId = await submitToReview({
      baseUrl: ctx.reviewBaseUrl,
      timeoutMs: ctx.reviewTimeoutMs,
      application: checked.value,
      requestId: ctx.requestId,
    });
    inc('loan_review_submit_total', { result: 'ok' });
    return sendJson(res, 202, { applicationId });
  } catch (err) {
    if (!(err instanceof ReviewError)) throw err;
    inc('loan_review_submit_total', { result: err.kind });
    log('warn', 'submit to loan-review failed', { requestId: ctx.requestId, reason: err.message });
    // 503: could not reach loan-review, try again later. 502: it answered, but not as agreed.
    return err.kind === 'unavailable'
      ? sendJson(res, 503, { error: 'loan review is unavailable, try again later' })
      : sendJson(res, 502, { error: 'unexpected reply from loan review' });
  }
}

// Reads the body with a size cap and parses it. Returns { value } or { error, status }.
async function readJson(req) {
  if (!(req.headers['content-type'] ?? '').startsWith('application/json')) {
    return { error: 'content-type must be application/json', status: 415 };
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) return { error: 'body too large', status: 413 };
    chunks.push(chunk);
  }
  try {
    return { value: JSON.parse(Buffer.concat(chunks).toString('utf8')) };
  } catch {
    return { error: 'body is not valid JSON', status: 400 };
  }
}

// Keep a caller's request id only if it looks harmless (it ends up in logs and headers).
function pickRequestId(incoming) {
  return typeof incoming === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(incoming) ? incoming : randomUUID();
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(data));
}
