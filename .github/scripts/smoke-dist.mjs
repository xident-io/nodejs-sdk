/**
 * Runs the built package (dist/) once, both ways to load it, against a small
 * server on this computer. Nothing is mocked: the package uses the fetch and
 * the crypto of this Node version.
 *
 *   npm run build && node .github/scripts/smoke-dist.mjs [major version that must run]
 */
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';

const wanted = process.argv[2];
if (wanted) assert.equal(process.versions.node.split('.')[0], wanted, 'the wrong Node version runs');

const seen = [];
const server = createServer((req, res) => {
  seen.push(`${req.method} ${req.url} ${req.headers['x-api-key']}`);
  // The first answer is an error of the server, so that the retry runs too.
  res.statusCode = seen.length % 2 ? 503 : 200;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ success: true, data: { token: 'xtk_1', status: 'pending_tenant_review' } }));
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');

const builds = {
  import: await import('../../dist/index.mjs'),
  require: createRequire(import.meta.url)('../../dist/index.cjs'),
};
try {
  for (const [how, { Xident, SessionStatus }] of Object.entries(builds)) {
    seen.length = 0;
    const xident = new Xident('sk_test_abc123', { baseUrl: `http://127.0.0.1:${server.address().port}` });

    const result = await xident.verification.getResult('xtk_1');
    assert.equal(result.status, SessionStatus.PendingTenantReview, how);
    assert.equal(result.isPending(), true, how);
    assert.deepEqual(seen, Array(2).fill('GET /verify/v1/result/xtk_1 sk_test_abc123'), how);

    const body = JSON.stringify({ id: 'evt_1', type: 'session.success', data: { status: 'success' } });
    const t = Math.floor(Date.now() / 1000);
    const signed = (secret) => `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;
    assert.equal(xident.webhooks.constructEvent(body, signed('whsec_1'), 'whsec_1').type, 'session.success', how);
    assert.throws(() => xident.webhooks.constructEvent(body, signed('whsec_2'), 'whsec_1'), how);
    console.log(`Node ${process.versions.node}, ${how}: a result after one retry, and a webhook`);
  }
} finally {
  server.close();
}
