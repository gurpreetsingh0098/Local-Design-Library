import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveProxySecuritySettings } from '../src/security/trusted-proxy.ts';

const validIngress = {
  NODE_ENV: 'production',
  TRUST_PROXY: '10.255.240.2',
  SESSION_COOKIE_SECURE: 'true',
  FOLIO_PROXY_SUBNET: '10.255.240.0/24',
  FOLIO_PROXY_GATEWAY: '10.255.240.1',
  FOLIO_PROXY_IP: '10.255.240.2',
};

test('defaults to loopback HTTP with no trusted proxy and a non-secure cookie outside production', () => {
  assert.deepEqual(resolveProxySecuritySettings({ NODE_ENV: 'development' }), {
    trustProxy: false,
    sessionCookieSecure: false,
  });
});

test('accepts the explicit loopback HTTP false/false configuration in production', () => {
  assert.deepEqual(resolveProxySecuritySettings({
    NODE_ENV: 'production',
    TRUST_PROXY: 'false',
    SESSION_COOKIE_SECURE: 'false',
  }), {
    trustProxy: false,
    sessionCookieSecure: false,
  });
});

test('accepts only the exact configured Caddy IPv4 with Secure cookies', () => {
  assert.deepEqual(resolveProxySecuritySettings(validIngress), {
    trustProxy: '10.255.240.2',
    sessionCookieSecure: true,
  });
});

test('rejects unsupported boolean, hop-count, subnet and arbitrary proxy trust values', () => {
  for (const TRUST_PROXY of ['true', '1', '2', 'loopback', '10.255.240.0/24', 'not-an-ip']) {
    assert.throws(
      () => resolveProxySecuritySettings({ ...validIngress, TRUST_PROXY }),
      /TRUST_PROXY must be false or the exact configured FOLIO_PROXY_IP/,
      TRUST_PROXY,
    );
  }
});

test('rejects proxy trust without an explicitly Secure session cookie', () => {
  assert.throws(
    () => resolveProxySecuritySettings({ ...validIngress, SESSION_COOKIE_SECURE: 'false' }),
    /TRUST_PROXY requires SESSION_COOKIE_SECURE=true/,
  );
});

test('rejects Secure cookies without the exact trusted Caddy proxy', () => {
  assert.throws(
    () => resolveProxySecuritySettings({
      NODE_ENV: 'production',
      TRUST_PROXY: 'false',
      SESSION_COOKIE_SECURE: 'true',
    }),
    /SESSION_COOKIE_SECURE=true requires TRUST_PROXY to equal FOLIO_PROXY_IP/,
  );
});

test('rejects a trusted proxy address that differs from the configured Caddy address', () => {
  assert.throws(
    () => resolveProxySecuritySettings({ ...validIngress, TRUST_PROXY: '10.255.240.3' }),
    /TRUST_PROXY must equal FOLIO_PROXY_IP exactly/,
  );
});

test('rejects unsupported values for SESSION_COOKIE_SECURE', () => {
  assert.throws(
    () => resolveProxySecuritySettings({ ...validIngress, SESSION_COOKIE_SECURE: 'yes' }),
    /SESSION_COOKIE_SECURE must be true or false/,
  );
});
