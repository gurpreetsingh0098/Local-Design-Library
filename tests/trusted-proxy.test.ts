import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveLoopbackProxyTrust } from '../src/security/trusted-proxy.ts';

test('defaults to no trusted proxy when TRUST_PROXY is unset or blank', () => {
  assert.equal(resolveLoopbackProxyTrust(undefined), false);
  assert.equal(resolveLoopbackProxyTrust(''), false);
  assert.equal(resolveLoopbackProxyTrust('   '), false);
});

test('accepts an explicit false value without enabling forwarded-header trust', () => {
  assert.equal(resolveLoopbackProxyTrust('false'), false);
  assert.equal(resolveLoopbackProxyTrust(' FALSE '), false);
});

test('rejects all proxy-trust values until the approved ingress profile exists', () => {
  for (const setting of ['true', '1', '2', 'loopback', '10.255.240.2', 'not-a-setting']) {
    assert.throws(
      () => resolveLoopbackProxyTrust(setting),
      /TRUST_PROXY must be false until the approved Docker ingress profile is implemented/,
      setting,
    );
  }
});
