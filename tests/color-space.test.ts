'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  bucketForOklab,
  hexToOklab,
  normalizeHexColor,
  oklabToHex,
  srgbToOklab,
} = require('../color-space.ts');

test('normalizes six-digit HEX values and rejects other formats', () => {
  assert.equal(normalizeHexColor('ff00aA'), '#FF00AA');
  assert.equal(normalizeHexColor('#12ab34'), '#12AB34');
  assert.equal(normalizeHexColor('#abc'), '');
  assert.equal(normalizeHexColor('rgb(1, 2, 3)'), '');
});

test('converts HEX colours to OKLab and back without changing standard sRGB colours', () => {
  for (const hex of ['#FF0000', '#00FF00', '#0000FF', '#FFFFFF', '#000000', '#123456']) {
    assert.equal(oklabToHex(hexToOklab(hex)), hex);
  }
});

test('keeps colour buckets inside their 12-bit lookup space', () => {
  for (const lab of [srgbToOklab(0, 0, 0), srgbToOklab(255, 255, 255), hexToOklab('#E84A9B')]) {
    const bucket = bucketForOklab(lab);
    assert.ok(Number.isInteger(bucket));
    assert.ok(bucket >= 0 && bucket <= 4095);
  }
});

test('rejects invalid HEX values before perceptual conversion', () => {
  assert.throws(() => hexToOklab('#abc'), /six-digit HEX/i);
});
