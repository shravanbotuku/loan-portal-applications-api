import http from 'node:http';
import { createHandler } from './app.js';
import { log } from './log.js';

const port = Number(process.env.PORT ?? 8080);
const reviewBaseUrl = process.env.LOAN_REVIEW_URL ?? 'http://api.loan-review.svc.cluster.local';
const reviewTimeoutMs = Number(process.env.LOAN_REVIEW_TIMEOUT_MS ?? 3000);

const state = { shuttingDown: false };
const server = http.createServer(createHandler({ reviewBaseUrl, reviewTimeoutMs, state }));

server.listen(port, () => {
  log('info', 'listening', { port, reviewBaseUrl, reviewTimeoutMs });
});

// Kubernetes sends SIGTERM when it replaces a pod. Fail /readyz first, then stop taking
// new connections and let running requests finish. Exit anyway after 10 seconds.
process.on('SIGTERM', () => {
  log('info', 'shutting down');
  state.shuttingDown = true;
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 10_000).unref();
});
