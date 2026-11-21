'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  getFormatInfo,
  isDiscoverableExtension,
  mimeTypeForExtension,
  previewFailureState,
} = require('../image-formats');

test('registers the new vector, print and Illustrator extensions', () => {
  for (const extension of ['svg', 'svgz', 'tif', 'tiff', 'ai', 'ait', 'bmp', 'dib', 'rle']) {
    assert.equal(isDiscoverableExtension(extension), true, extension);
    assert.ok(getFormatInfo(extension), extension);
  }
});

test('normalizes extension case and leading dots', () => {
  assert.equal(getFormatInfo('.SVG').renderer, 'svg');
  assert.equal(mimeTypeForExtension('TIFF'), 'image/tiff');
  assert.equal(mimeTypeForExtension('unknown'), 'application/octet-stream');
});

test('Illustrator renderer failures remain a conditional unsupported preview', () => {
  const state = previewFailureState(new Error('renderer unavailable'), 'AI');
  assert.equal(state.status, 'unsupported');
  assert.match(state.message, /Illustrator/i);
});

test('known decoder failures are recorded without changing file discovery', () => {
  const state = previewFailureState(new Error('corrupt bitmap'), 'bmp');
  assert.equal(state.status, 'failed');
  assert.match(state.message, /could not generate/i);
});
