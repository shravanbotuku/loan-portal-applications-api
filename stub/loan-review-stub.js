// Stand-in for loan-review/api while phase 1 has no real one. Answers the submit call
// with 202 and a fresh id and keeps nothing. Run: npm run stub (listens on 9090).
// STUB_DELAY_MS makes it slow, to try the timeout path.
import http from 'node:http';
import { randomUUID } from 'node:crypto';

const port = Number(process.env.STUB_PORT ?? 9090);
const delayMs = Number(process.env.STUB_DELAY_MS ?? 0);

const server = http.createServer((req, res) => {
  req.resume(); // we do not need the body
  req.on('end', () => {
    setTimeout(() => {
      if (req.method === 'POST' && req.url === '/internal/v1/applications') {
        res.writeHead(202, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ applicationId: randomUUID() }));
      }
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'not found' }));
    }, delayMs);
  });
});

server.listen(port, () => console.log(`loan-review stub listening on ${port}`));
