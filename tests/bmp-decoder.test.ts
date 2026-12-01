'use strict';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeBmp, parseBmpHeader } from '../src/catalog/bmp-decoder.ts';

function makeHeader({ width, height, bitsPerPixel, compression = 0, colorsUsed = 0, pixelOffset = 54, dibSize = 40 }) {
  const headerSize = 14 + dibSize;
  const buffer = Buffer.alloc(headerSize);
  buffer.write('BM', 0, 'ascii');
  buffer.writeUInt32LE(pixelOffset, 10);
  buffer.writeUInt32LE(dibSize, 14);
  buffer.writeInt32LE(width, 18);
  buffer.writeInt32LE(height, 22);
  buffer.writeUInt16LE(1, 26);
  buffer.writeUInt16LE(bitsPerPixel, 28);
  buffer.writeUInt32LE(compression, 30);
  buffer.writeUInt32LE(colorsUsed, 46);
  return buffer;
}

test('decodes 24-bit bottom-up BMP pixels and row padding', () => {
  const header = makeHeader({ width: 1, height: 2, bitsPerPixel: 24, pixelOffset: 54 });
  const pixels = Buffer.from([
    0, 0, 255, 0, // bottom row: red
    0, 255, 0, 0, // top row: green
  ]);
  const decoded = decodeBmp(Buffer.concat([header, pixels]));
  assert.equal(decoded.width, 1);
  assert.equal(decoded.height, 2);
  assert.deepEqual(Array.from(decoded.data), [
    0, 255, 0, 255,
    255, 0, 0, 255,
  ]);
});

test('decodes indexed 8-bit BMP colors', () => {
  const pixelOffset = 14 + 40 + 8;
  const header = makeHeader({
    width: 2,
    height: 1,
    bitsPerPixel: 8,
    colorsUsed: 2,
    pixelOffset,
  });
  const palette = Buffer.from([
    0, 0, 255, 0, // palette entry 0: red
    0, 255, 0, 0, // palette entry 1: green
  ]);
  const pixels = Buffer.from([1, 0, 0, 0]);
  const decoded = decodeBmp(Buffer.concat([header, palette, pixels]));
  assert.deepEqual(Array.from(decoded.data), [
    0, 255, 0, 255,
    255, 0, 0, 255,
  ]);
});

test('decodes RLE8 BMP runs', () => {
  const pixelOffset = 14 + 40 + 8;
  const header = makeHeader({
    width: 2,
    height: 1,
    bitsPerPixel: 8,
    compression: 1,
    colorsUsed: 2,
    pixelOffset,
  });
  const palette = Buffer.from([
    0, 0, 0, 0,
    0, 0, 255, 0,
  ]);
  const rle = Buffer.from([2, 1, 0, 1]);
  const decoded = decodeBmp(Buffer.concat([header, palette, rle]));
  assert.deepEqual(Array.from(decoded.data), [
    255, 0, 0, 255,
    255, 0, 0, 255,
  ]);
});

test('reads dimensions from a BMP header without requiring pixel data', () => {
  const header = makeHeader({ width: 640, height: -480, bitsPerPixel: 24 });
  const parsed = parseBmpHeader(header);
  assert.equal(parsed.width, 640);
  assert.equal(parsed.height, 480);
  assert.equal(parsed.topDown, true);
});

test('rejects malformed BMP headers and excessive dimensions', () => {
  assert.throws(() => decodeBmp(Buffer.from('not a bitmap')));
  const oversized = makeHeader({ width: 100000, height: 100000, bitsPerPixel: 24 });
  assert.throws(() => parseBmpHeader(oversized), /dimensions/i);
});
