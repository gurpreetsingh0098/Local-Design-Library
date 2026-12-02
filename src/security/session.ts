import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { AppSessionData, SessionFlashMessage } from '../../types/session.ts';

const MAX_FLASH_MESSAGES = 4;

export function pushSessionFlash(session: AppSessionData, message: string, category = 'success'): void {
  const flashes = Array.isArray(session.flashes) ? session.flashes : [];
  flashes.push({
    id: randomUUID(),
    message,
    category,
    createdAt: Date.now(),
  });
  session.flashes = flashes.slice(-MAX_FLASH_MESSAGES);
}

export function consumeSessionFlashes(session: AppSessionData): SessionFlashMessage[] {
  const messages = Array.isArray(session.flashes) ? session.flashes : [];
  session.flashes = [];
  return messages;
}

export function createCsrfToken(session: AppSessionData): string {
  if (!session.csrf) session.csrf = randomBytes(32).toString('hex');
  return session.csrf;
}

export function isValidCsrfToken(expected: unknown, actual: unknown): boolean {
  if (typeof expected !== 'string' || typeof actual !== 'string') return false;
  const left = Buffer.from(expected);
  const right = Buffer.from(actual);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function sessionCookieSecure(nodeEnv: string | undefined, setting: string | undefined): boolean {
  const configured = setting?.trim().toLowerCase();
  if (configured === 'true') return true;
  if (configured === 'false') return false;
  return nodeEnv === 'production';
}
