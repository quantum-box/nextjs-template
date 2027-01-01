import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createProbe, workerBindings } from '../app/wif/probe.ts';

const api = 'https://api.n1.tachy.one';
const config = { appId: 'app_demo', operatorId: 'tn_demo', environment: 'production', audience: api };
const claims = {
  app_id: 'app_demo', tenant_id: 'tn_demo', sub: 'sa_demo', token_use: 'workload_identity',
  environment: 'production', allowed_actions: ['auth:GetOperatorById'],
};
const executor = {
  kind: 'workload_identity', id: 'sa_demo', tenantIds: ['tn_demo'],
  workloadAllowedActions: ['auth:GetOperatorById'],
};
const page = 'https://example.test/wif';
const post = new Request(page, { method: 'POST', headers: { 'sec-fetch-site': 'same-origin' } });

function setup(t, changes = {}) {
  const probe = createProbe();
  const binding = { getToken: t.mock.fn(async () => 'oidc-subject') };
  const env = { TACHYON_WIF_CONFIG: config, TACHYON_WIF: binding };
  const payload = Buffer.from(JSON.stringify({ ...claims, ...changes.claims })).toString('base64url');
  const token = 'header.' + payload + '.signature';
  const requests = t.mock.method(globalThis, 'fetch', async (url) => {
    if (url === api + '/v1/auth/workload-identities/token/exchange') {
      return changes.exchange ?? Response.json({ tokenType: 'Bearer', accessToken: token, expiresIn: 300 });
    }
    return changes.caller ?? Response.json({ operatorId: 'tn_demo', executor: { ...executor, ...changes.executor } });
  }).mock;
  return { probe, binding, env, token, requests };
}

test('the local Node server works without a Cloudflare runtime', async () => {
  assert.deepEqual(await workerBindings(), {});
});

test('a visit, preview, partial configuration and cross-site forms never mint a credential', async t => {
  const { probe, binding, env } = setup(t);
  assert.equal((await probe(new Request(page), env)).state, 'ready');
  assert.equal((await probe(post, {})).state, 'off');
  assert.equal((await probe(post, { ...env, TACHYON_WIF_CONFIG: { environment: 'preview' } })).state, 'off');
  assert.equal((await probe(post, { TACHYON_WIF_CONFIG: config })).state, 'unavailable');
  assert.equal((await probe(post, { ...env, TACHYON_WIF_CONFIG: { ...config, audience: page } })).state, 'unavailable');
  for (const headers of [{}, { 'sec-fetch-site': 'same-site' }, { 'sec-fetch-site': 'cross-site' }]) {
    assert.equal((await probe(new Request(page, { method: 'POST', headers }), env)).state, 'forbidden');
  }
  assert.equal(binding.getToken.mock.callCount(), 0);
});

test('verify only against Tachyon and reuse just a timed verdict for the same scope', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const { probe, env, token, requests } = setup(t);
  const first = probe(post, env);
  assert.deepEqual(await probe(post, env), { state: 'busy' });
  const verified = { state: 'verified', checkedAt: now };
  assert.deepEqual(await first, verified);
  now += 59_999;
  assert.deepEqual(await probe(post, env), verified);
  assert.deepEqual(requests.calls.map(c => c.arguments[0]), [
    api + '/v1/auth/workload-identities/token/exchange', api + '/v1/auth/caller',
  ]);
  const [exchange, caller] = requests.calls.map(c => c.arguments[1]);
  for (const options of [exchange, caller]) {
    assert.equal(options.redirect, 'manual');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.cache, 'no-store');
    assert.ok(options.signal instanceof AbortSignal);
  }
  assert.equal(exchange.method, 'POST');
  assert.deepEqual(JSON.parse(exchange.body), {
    appId: 'app_demo', operatorId: 'tn_demo', environment: 'production', subjectToken: 'oidc-subject', ttlSeconds: 300,
  });
  assert.deepEqual(caller.headers, { authorization: 'Bearer ' + token, 'x-operator-id': 'tn_demo' });
  now++;
  assert.deepEqual(await probe(post, env), { state: 'verified', checkedAt: now });
  assert.equal(requests.callCount(), 4);
  const other = { ...env, TACHYON_WIF_CONFIG: { ...config, appId: 'app_other' } };
  assert.deepEqual(await probe(post, other), { state: 'unavailable' });
});

for (const [label, changes] of Object.entries({
  'an anonymous HTTP 200': { executor: { kind: 'none' } },
  'another account': { executor: { id: 'sa_other' } },
  'a different tenant': { executor: { tenantIds: ['tn_other'] } },
  'excess actions': { executor: { workloadAllowedActions: ['auth:GetOperatorById', 'auth:Write'] } },
  'an unrelated token': { claims: { app_id: 'app_other' } },
  'a token issued for another tenant': { claims: { tenant_id: 'tn_other' } },
  'an unexpected operator': { caller: Response.json({ operatorId: 'tn_other', executor }) },
  'a token with extra actions': { claims: { allowed_actions: ['auth:GetOperatorById', 'auth:Write'] } },
  'an unexpected token lifetime': { exchange: Response.json({ tokenType: 'Bearer', expiresIn: 0 }) },
  'a preview token': { claims: { environment: 'preview' } },
  'an exchange redirect': { exchange: Response.redirect(page) },
  'a caller redirect': { caller: Response.redirect(page) },
  'an API rejection': { caller: new Response('private', { status: 403 }) },
})) {
  test('never report success for ' + label, async t => {
    const { probe, env } = setup(t, changes);
    assert.deepEqual(await probe(post, env), { state: 'unavailable' });
  });
}

test('a timeout covers even a stalled OIDC binding and a late subject stays unused', async t => {
  const { probe, binding, env, requests } = setup(t);
  const controller = new AbortController();
  t.mock.method(AbortSignal, 'timeout', () => controller.signal);
  let release;
  binding.getToken = () => new Promise(resolve => { release = resolve; });
  const attempt = probe(post, env);
  controller.abort();
  assert.deepEqual(await attempt, { state: 'unavailable' });
  release('late-subject');
  await Promise.resolve();
  assert.equal(requests.callCount(), 0);
});

test('hide upstream errors, limit retries and recover after ten seconds', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const { probe, binding, env } = setup(t);
  binding.getToken.mock.mockImplementationOnce(async () => { throw new Error('private-subject'); });
  assert.deepEqual(await probe(post, env), { state: 'unavailable' });
  now += 9_999;
  assert.deepEqual(await probe(post, env), { state: 'unavailable' });
  assert.equal(binding.getToken.mock.callCount(), 1);
  now++;
  assert.deepEqual(await probe(post, env), { state: 'verified', checkedAt: now });
});
