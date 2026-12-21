import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHandler } from '../src/app.js';

const good = {
  applicant: { name: 'Test Person', email: 'test.person@example.com' },
  amount: 1500000,
  termMonths: 36,
  purpose: 'home improvement',
};

// A fake loan-review whose behaviour each test can change.
let fakeBehaviour = 'ok';
let fakeSeen = null;
let fake, api, apiUrl;

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`)));
}

before(async () => {
  fake = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      fakeSeen = { url: req.url, requestId: req.headers['x-request-id'], body: JSON.parse(raw) };
      if (fakeBehaviour === 'slow') return; // never answers: the client must time out
      if (fakeBehaviour === 'error') { res.writeHead(500); return res.end(); }
      res.writeHead(202, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ applicationId: '0a1b2c3d-1111-4111-8111-abcdefabcdef' }));
    });
  });
  const reviewBaseUrl = await listen(fake);
  api = http.createServer(createHandler({ reviewBaseUrl, reviewTimeoutMs: 200 }));
  apiUrl = await listen(api);
});

after(() => {
  fake.closeAllConnections();
  fake.close();
  api.close();
});

const post = (body, headers = {}) =>
  fetch(`${apiUrl}/v1/applications`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

test('valid application is forwarded and the id comes back with 202', async () => {
  fakeBehaviour = 'ok';
  const res = await post(good, { 'x-request-id': 'req-123' });
  assert.equal(res.status, 202);
  assert.deepEqual(await res.json(), { applicationId: '0a1b2c3d-1111-4111-8111-abcdefabcdef' });
  assert.equal(res.headers.get('x-request-id'), 'req-123');
  assert.equal(fakeSeen.url, '/internal/v1/applications');
  assert.equal(fakeSeen.requestId, 'req-123');
  assert.deepEqual(fakeSeen.body, good);
});

test('unknown fields are not forwarded', async () => {
  fakeBehaviour = 'ok';
  await post({ ...good, extra: 'x' });
  assert.equal(fakeSeen.body.extra, undefined);
});

test('invalid input gets 400 and does not reach loan-review', async () => {
  fakeSeen = null;
  const bad = [
    { ...good, amount: 12.5 },
    { ...good, amount: 0 },
    { ...good, termMonths: '36' },
    { ...good, purpose: '' },
    { ...good, applicant: { name: 'A', email: 'a@gmail.com' } },
    { ...good, applicant: { name: 'A', email: 'not-an-email' } },
    { ...good, applicant: null },
    [],
  ];
  for (const body of bad) {
    const res = await post(body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal(typeof (await res.json()).error, 'string');
  }
  assert.equal((await post('{not json')).status, 400);
  assert.equal(fakeSeen, null);
});

test('wrong content type gets 415, wrong method gets 405', async () => {
  const res = await fetch(`${apiUrl}/v1/applications`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'x' });
  assert.equal(res.status, 415);
  assert.equal((await fetch(`${apiUrl}/v1/applications`)).status, 405);
});

test('loan-review too slow gives 503 (timeout, no retry)', async () => {
  fakeBehaviour = 'slow';
  const res = await post(good);
  assert.equal(res.status, 503);
});

test('loan-review answering 500 gives 502', async () => {
  fakeBehaviour = 'error';
  const res = await post(good);
  assert.equal(res.status, 502);
});

test('probes answer without loan-review being asked', async () => {
  fakeBehaviour = 'slow';
  assert.equal((await fetch(`${apiUrl}/healthz`)).status, 200);
  assert.equal((await fetch(`${apiUrl}/readyz`)).status, 200);
});

test('/metrics shows request counters', async () => {
  const res = await fetch(`${apiUrl}/metrics`);
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.match(text, /http_requests_total\{route="applications",method="POST",status="202"\} \d+/);
  assert.match(text, /loan_review_submit_total\{result="unavailable"\} \d+/);
});
