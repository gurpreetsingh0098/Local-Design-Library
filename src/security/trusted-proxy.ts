import { isIP } from 'node:net';

export interface ProxySecuritySettings {
  trustProxy: false | string;
  sessionCookieSecure: boolean;
}

function parseIPv4(value: string | undefined, name: string): number {
  if (!value || isIP(value) !== 4) {
    throw new Error(`${name} must be a valid IPv4 address.`);
  }

  const [first, second, third, fourth] = value.split('.').map(Number);
  return (((first * 256 + second) * 256 + third) * 256 + fourth) >>> 0;
}

function validateProxyNetwork(env: NodeJS.ProcessEnv, proxyIp: string, appProxyIp: string): void {
  const subnet = (env.FOLIO_PROXY_SUBNET ?? DEFAULT_PROXY_SUBNET).trim();
  const match = subnet.match(/^(.+)\/(0|[1-9]\d?)$/);
  if (!match) throw new Error('FOLIO_PROXY_SUBNET must be a valid IPv4 CIDR.');

  const prefix = Number(match[2]);
  if (prefix < 1 || prefix > 29) {
    throw new Error('FOLIO_PROXY_SUBNET must leave usable host addresses for its gateway, app and Caddy.');
  }

  const subnetAddress = parseIPv4(match[1], 'FOLIO_PROXY_SUBNET');
  const mask = (0xffffffff << (32 - prefix)) >>> 0;
  const network = (subnetAddress & mask) >>> 0;
  if (network !== subnetAddress) {
    throw new Error('FOLIO_PROXY_SUBNET must use the canonical network address.');
  }
  const broadcast = (network | (~mask >>> 0)) >>> 0;
  const gateway = parseIPv4(env.FOLIO_PROXY_GATEWAY ?? DEFAULT_PROXY_GATEWAY, 'FOLIO_PROXY_GATEWAY');
  const caddy = parseIPv4(proxyIp, 'FOLIO_PROXY_IP');
  const app = parseIPv4(appProxyIp, 'FOLIO_APP_PROXY_IP');

  for (const [name, address] of [
    ['FOLIO_PROXY_GATEWAY', gateway],
    ['FOLIO_PROXY_IP', caddy],
    ['FOLIO_APP_PROXY_IP', app],
  ] as const) {
    if (address <= network || address >= broadcast) {
      throw new Error(`${name} must be a usable host address inside FOLIO_PROXY_SUBNET.`);
    }
  }

  if (new Set([gateway, caddy, app]).size !== 3) {
    throw new Error('FOLIO_PROXY_GATEWAY, FOLIO_PROXY_IP and FOLIO_APP_PROXY_IP must be different addresses.');
  }
}

const DEFAULT_PROXY_SUBNET = '10.255.240.0/24';
const DEFAULT_PROXY_GATEWAY = '10.255.240.1';
const DEFAULT_PROXY_IP = '10.255.240.2';
const DEFAULT_APP_PROXY_IP = '10.255.240.3';

export function resolveProxySecuritySettings(env: NodeJS.ProcessEnv = process.env): ProxySecuritySettings {
  const trustSetting = env.TRUST_PROXY?.trim();
  const trustValue = trustSetting?.toLowerCase();
  const cookieSetting = env.SESSION_COOKIE_SECURE?.trim().toLowerCase();

  if (cookieSetting && cookieSetting !== 'true' && cookieSetting !== 'false') {
    throw new Error('SESSION_COOKIE_SECURE must be true or false.');
  }

  const sessionCookieSecure = cookieSetting ? cookieSetting === 'true' : env.NODE_ENV === 'production';
  const proxyIp = env.FOLIO_PROXY_IP === undefined ? DEFAULT_PROXY_IP : env.FOLIO_PROXY_IP.trim();
  const appProxyIp = env.FOLIO_APP_PROXY_IP === undefined ? DEFAULT_APP_PROXY_IP : env.FOLIO_APP_PROXY_IP.trim();

  // Compose creates the ingress IPAM network even when Caddy is disabled. Validate
  // its gateway and both static service addresses on every app startup, not only in TLS mode.
  parseIPv4(proxyIp, 'FOLIO_PROXY_IP');
  parseIPv4(appProxyIp, 'FOLIO_APP_PROXY_IP');
  validateProxyNetwork(env, proxyIp, appProxyIp);

  if (!trustSetting || trustValue === 'false') {
    if (sessionCookieSecure) {
      throw new Error('SESSION_COOKIE_SECURE=true requires TRUST_PROXY to equal FOLIO_PROXY_IP.');
    }
    return { trustProxy: false, sessionCookieSecure: false };
  }

  if (isIP(trustSetting) !== 4) {
    throw new Error('TRUST_PROXY must be false or the exact configured FOLIO_PROXY_IP.');
  }
  if (trustSetting !== proxyIp) {
    throw new Error('TRUST_PROXY must equal FOLIO_PROXY_IP exactly.');
  }
  if (!sessionCookieSecure) {
    throw new Error('TRUST_PROXY requires SESSION_COOKIE_SECURE=true.');
  }

  return { trustProxy: proxyIp, sessionCookieSecure: true };
}

// Retain the pre-ingress guard for callers that still use the old loopback-only contract.
export function resolveLoopbackProxyTrust(setting: string | undefined): false {
  const configured = setting?.trim().toLowerCase();
  if (!configured || configured === 'false') return false;
  throw new Error('TRUST_PROXY must be false until the approved Docker ingress profile is implemented.');
}
