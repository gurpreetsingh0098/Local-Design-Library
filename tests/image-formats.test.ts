'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');
const {
  createColorSample,
  getFormatInfo,
  isDiscoverableExtension,
  mimeTypeForExtension,
  previewFailureState,
} = require('../image-formats.ts');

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

test('allows local SVG fragments and embedded raster data only', () => {
  const safe = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g"/></defs><rect fill="url(#g)"/><image href="data:image/png;base64,AAAA"/></svg>');
  assert.doesNotThrow(() => require('../image-formats.ts').assertSafeSvg(safe));
});

test('rejects active SVG content and external resource references', () => {
  const { assertSafeSvg } = require('../image-formats.ts');
  assert.throws(() => assertSafeSvg(Buffer.from('<svg><script>alert(1)</script></svg>')), /active/i);
  assert.throws(() => assertSafeSvg(Buffer.from('<svg><image href="https://example.com/image.png"/></svg>')), /external/i);
  assert.throws(() => assertSafeSvg(Buffer.from('<!DOCTYPE svg [<!ENTITY x "y">]><svg/>')), /active/i);
});


test('creates a small alpha-preserving raster sample for colour analysis', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-colour-sample-'));
  const filePath = path.join(directory, 'sample.png');
  try {
    const source = Buffer.from([
      255, 0, 0, 255,
      0, 0, 255, 0,
    ]);
    const png = await sharp(source, { raw: { width: 2, height: 1, channels: 4 } }).png().toBuffer();
    await fs.writeFile(filePath, png);

    const sample = await createColorSample(filePath);
    assert.equal(sample.width, 2);
    assert.equal(sample.height, 1);
    assert.equal(sample.channels, 4);
    assert.deepEqual([...sample.data.subarray(0, 4)], [255, 0, 0, 255]);
    assert.deepEqual([...sample.data.subarray(4, 8)], [0, 0, 255, 0]);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});
