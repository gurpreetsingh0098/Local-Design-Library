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
  FOLIO_APP_PROXY_IP: '10.255.240.3',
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

test('rejects malformed, non-canonical and too-small IPv4 subnets', () => {
  for (const FOLIO_PROXY_SUBNET of [
    'not-a-cidr',
    '10.255.240.1/24',
    '10.255.240.0/08',
    '10.255.240.0/30',
    '10.255.240.0/31',
    '10.255.240.0/32',
    '2001:db8::/64',
  ]) {
    assert.throws(
      () => resolveProxySecuritySettings({ ...validIngress, FOLIO_PROXY_SUBNET }),
      /FOLIO_PROXY_SUBNET/,
      FOLIO_PROXY_SUBNET,
    );
  }
});

test('rejects invalid, missing, out-of-subnet and reserved gateway addresses', () => {
  for (const FOLIO_PROXY_GATEWAY of [
    'not-an-ip',
    '10.255.241.1',
    '10.255.240.0',
    '10.255.240.255',
    '10.255.240.2',
  ]) {
    assert.throws(
      () => resolveProxySecuritySettings({ ...validIngress, FOLIO_PROXY_GATEWAY }),
      /FOLIO_PROXY_GATEWAY/,
      FOLIO_PROXY_GATEWAY,
    );
  }
});

test('rejects an omitted gateway when a custom subnet excludes the documented default', () => {
  assert.throws(
    () => resolveProxySecuritySettings({
      ...validIngress,
      FOLIO_PROXY_SUBNET: '10.255.241.0/24',
      FOLIO_PROXY_GATEWAY: undefined,
    }),
    /FOLIO_PROXY_GATEWAY/,
  );
});

test('rejects a malformed, out-of-subnet, network or broadcast Caddy address', () => {
  for (const FOLIO_PROXY_IP of [
    'invalid-ip',
    '10.255.241.2',
    '10.255.240.0',
    '10.255.240.255',
  ]) {
    assert.throws(
      () => resolveProxySecuritySettings({ ...validIngress, TRUST_PROXY: FOLIO_PROXY_IP, FOLIO_PROXY_IP }),
      /FOLIO_PROXY_IP/,
      FOLIO_PROXY_IP,
    );
  }
});

test('rejects non-canonical CIDR prefix notation even when the subnet is otherwise valid', () => {
  assert.throws(
    () => resolveProxySecuritySettings({
      ...validIngress,
      TRUST_PROXY: '10.0.0.2',
      FOLIO_PROXY_SUBNET: '10.0.0.0/08',
      FOLIO_PROXY_GATEWAY: '10.0.0.1',
      FOLIO_PROXY_IP: '10.0.0.2',
    }),
    /FOLIO_PROXY_SUBNET must be a valid IPv4 CIDR/,
  );
});

test('validates the configured IPv4 IPAM tuple even in loopback-only mode', () => {
  assert.throws(
    () => resolveProxySecuritySettings({
      NODE_ENV: 'production',
      TRUST_PROXY: 'false',
      SESSION_COOKIE_SECURE: 'false',
      FOLIO_PROXY_SUBNET: 'not-a-cidr',
    }),
    /FOLIO_PROXY_SUBNET/,
  );
});

test('reports a malformed configured Caddy address before proxy mismatch validation', () => {
  assert.throws(
    () => resolveProxySecuritySettings({ ...validIngress, FOLIO_PROXY_IP: 'not-an-ip' }),
    /FOLIO_PROXY_IP must be a valid IPv4 address/,
  );
});

test('rejects malformed, out-of-subnet, network and broadcast app ingress addresses', () => {
  for (const FOLIO_APP_PROXY_IP of [
    'not-an-ip',
    '10.255.241.3',
    '10.255.240.0',
    '10.255.240.255',
  ]) {
    assert.throws(
      () => resolveProxySecuritySettings({ ...validIngress, FOLIO_APP_PROXY_IP }),
      /FOLIO_APP_PROXY_IP/,
      FOLIO_APP_PROXY_IP,
    );
  }
});

test('rejects app ingress addresses that collide with the gateway or Caddy', () => {
  for (const FOLIO_APP_PROXY_IP of ['10.255.240.1', '10.255.240.2']) {
    assert.throws(
      () => resolveProxySecuritySettings({ ...validIngress, FOLIO_APP_PROXY_IP }),
      /FOLIO_PROXY_GATEWAY, FOLIO_PROXY_IP and FOLIO_APP_PROXY_IP must be different addresses/,
      FOLIO_APP_PROXY_IP,
    );
  }
});

test('rejects an omitted app address when the configured subnet excludes the documented default', () => {
  assert.throws(
    () => resolveProxySecuritySettings({
      ...validIngress,
      FOLIO_PROXY_SUBNET: '10.255.241.0/24',
      FOLIO_PROXY_GATEWAY: '10.255.241.1',
      FOLIO_PROXY_IP: '10.255.241.2',
      FOLIO_APP_PROXY_IP: undefined,
      TRUST_PROXY: '10.255.241.2',
    }),
    /FOLIO_APP_PROXY_IP/,
  );
});
