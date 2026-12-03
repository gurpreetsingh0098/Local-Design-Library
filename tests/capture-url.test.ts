import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCaptureUrl } from '../src/captures/capture-url.ts';

test('canonicalizes supported public Instagram post URLs', () => {
  assert.deepEqual(parseCaptureUrl(' https://www.instagram.com/p/Abc_12345/?igsh=tracking#comments '), {
    provider: 'instagram',
    canonicalId: 'Abc_12345',
    canonicalUrl: 'https://www.instagram.com/p/Abc_12345/',
    platformLabel: 'Instagram',
  });
  assert.deepEqual(parseCaptureUrl('https://instagram.com/reel/Reel_12345/'), {
    provider: 'instagram',
    canonicalId: 'Reel_12345',
    canonicalUrl: 'https://www.instagram.com/reel/Reel_12345/',
    platformLabel: 'Instagram',
  });
});

test('canonicalizes supported public Threads post URLs', () => {
  assert.deepEqual(parseCaptureUrl('https://threads.net/@folio.design/post/1234567890123456789/?x=1'), {
    provider: 'threads',
    canonicalId: '1234567890123456789',
    canonicalUrl: 'https://www.threads.net/@folio.design/post/1234567890123456789/',
    platformLabel: 'Threads',
  });
});

test('canonicalizes YouTube watch, Shorts, live and short-link URLs to one video identity', () => {
  const expected = {
    provider: 'youtube',
    canonicalId: 'dQw4w9WgXcQ',
    canonicalUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    platformLabel: 'YouTube',
  } as const;
  assert.deepEqual(parseCaptureUrl('https://youtube.com/watch?feature=share&v=dQw4w9WgXcQ&t=18'), expected);
  assert.deepEqual(parseCaptureUrl('https://www.youtube.com/shorts/dQw4w9WgXcQ'), expected);
  assert.deepEqual(parseCaptureUrl('https://m.youtube.com/live/dQw4w9WgXcQ?si=tracking'), expected);
  assert.deepEqual(parseCaptureUrl('https://youtu.be/dQw4w9WgXcQ?t=18'), expected);
});

test('rejects unsupported schemes, hosts, credentials, ports and malformed paths', () => {
  for (const input of [
    'http://www.instagram.com/p/Abc_12345/',
    'https://instagram.com.evil.example/p/Abc_12345/',
    'https://user:pass@instagram.com/p/Abc_12345/',
    'https://instagram.com:444/p/Abc_12345/',
    'https://instagram.com/accounts/login/',
    'https://threads.net/@user/',
    'https://youtube.com/watch?v=short',
    'https://youtu.be/dQw4w9WgXcQ.evil',
    'ftp://youtube.com/watch?v=dQw4w9WgXcQ',
    'not a URL',
  ]) {
    assert.equal(parseCaptureUrl(input), null, input);
  }
});

test('rejects non-string and oversized values without throwing', () => {
  assert.equal(parseCaptureUrl(null), null);
  assert.equal(parseCaptureUrl(42), null);
  assert.equal(parseCaptureUrl('https://youtube.com/watch?v=dQw4w9WgXcQ' + 'a'.repeat(2048)), null);
});
