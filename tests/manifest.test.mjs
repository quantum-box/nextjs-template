import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';

test('render only the copy without identity settings or a Tachyon login', () => {
  const manifest = execFileSync('./scripts/tachyon-apply.sh', ['--print-manifest'], {
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH,
      TACHYON_BIN: '/no-cli',
      TACHYON_REPOSITORY_URL: 'https://github.com/example/customer-portal.git',
      TACHYON_TENANT_ID: 'tn_example',
    },
  });
  assert.match(manifest, /name: customer-portal/);
  assert.match(manifest, /tenantId: tn_example/);
  assert.match(manifest, /generateConfig: true/);
  assert.doesNotMatch(manifest, /---|__\w+__|nextjs-template|workloadIdentity|serviceAccountId/);
});
