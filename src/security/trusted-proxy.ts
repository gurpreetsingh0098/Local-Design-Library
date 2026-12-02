export function resolveLoopbackProxyTrust(setting: string | undefined): false {
  const configured = setting?.trim().toLowerCase();
  if (!configured || configured === 'false') return false;

  throw new Error('TRUST_PROXY must be false until the approved Docker ingress profile is implemented.');
}
