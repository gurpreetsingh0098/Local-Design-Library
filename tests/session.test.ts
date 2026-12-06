import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createCsrfToken,
  isValidCsrfToken,
  pushSessionFlash,
  consumeSessionFlashes,
  sessionCookieSecure,
} from '../src/security/session.ts';
import type { AppSessionData } from '../types/session.ts';

test('creates one CSRF token per session', () => {
  const session: AppSessionData = {};

  const firstToken = createCsrfToken(session);

  assert.match(firstToken, /^[a-f0-9]{64}$/);
  assert.equal(createCsrfToken(session), firstToken);
});

test('rejects missing, malformed, and mismatched CSRF tokens', () => {
  assert.equal(isValidCsrfToken(undefined, 'token'), false);
  assert.equal(isValidCsrfToken('token', undefined), false);
  assert.equal(isValidCsrfToken('token', 'other'), false);
  assert.equal(isValidCsrfToken('short', 'different-length'), false);
});

test('accepts only an exact CSRF token match', () => {
  assert.equal(isValidCsrfToken('token-value', 'token-value'), true);
});

test('retains only the four newest flash messages', () => {
  const session: AppSessionData = {};

  for (const message of ['one', 'two', 'three', 'four', 'five']) {
    pushSessionFlash(session, message);
  }

  assert.deepEqual(
    session.flashes?.map((flash) => flash.message),
    ['two', 'three', 'four', 'five'],
  );
  assert.ok(session.flashes?.every((flash) => flash.category === 'success'));
});

test('consumes flash messages and clears them from the session', () => {
  const session: AppSessionData = {};
  pushSessionFlash(session, 'Saved', 'notice');

  const consumed = consumeSessionFlashes(session);

  assert.equal(consumed.length, 1);
  assert.equal(consumed[0]?.message, 'Saved');
  assert.equal(consumed[0]?.category, 'notice');
  assert.deepEqual(session.flashes, []);
  assert.deepEqual(consumeSessionFlashes(session), []);
});


test('uses secure session cookies by default in production', () => {
  assert.equal(sessionCookieSecure('production', undefined), true);
});

test('does not require secure cookies outside production by default', () => {
  assert.equal(sessionCookieSecure('development', undefined), false);
});

test('allows the loopback-only HTTP Docker deployment to disable secure cookies explicitly', () => {
  assert.equal(sessionCookieSecure('production', 'false'), false);
});

test('allows an HTTPS deployment to explicitly require secure cookies', () => {
  assert.equal(sessionCookieSecure('development', 'true'), true);
});
