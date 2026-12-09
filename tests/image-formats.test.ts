import { createColorSample, createThumbnail, getFormatInfo, inspectForIndex, isDiscoverableExtension, mimeTypeForExtension, previewFailureState, } from '../src/catalog/image-formats.ts';
import { assertSafeSvg } from '../src/catalog/image-formats.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import sharp from 'sharp';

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
  assert.doesNotThrow(() => assertSafeSvg(safe));
});

test('rejects active SVG content and external resource references', () => {

  assert.throws(() => assertSafeSvg(Buffer.from('<svg><script>alert(1)</script></svg>')), /active/i);
  assert.throws(() => assertSafeSvg(Buffer.from('<svg><image href="https://example.com/image.png"/></svg>')), /external/i);
  assert.throws(() => assertSafeSvg(Buffer.from('<!DOCTYPE svg [<!ENTITY x "y">]><svg/>')), /active/i);
});


test('strictly decodes JPEG, PNG, WebP and TIFF fixtures for inspection, preview and analysis', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-strict-image-formats-'));
  const raw = Buffer.alloc(24 * 16 * 3);
  for (let index = 0; index < raw.length; index += 3) {
    raw[index] = 220;
    raw[index + 1] = 80;
    raw[index + 2] = 35;
  }

  const formats = [
    { extension: 'jpg', encoder: 'jpeg' },
    { extension: 'png', encoder: 'png' },
    { extension: 'webp', encoder: 'webp' },
    { extension: 'tiff', encoder: 'tiff' },
  ] as const;

  try {
    for (const format of formats) {
      const sourceFile = path.join(directory, 'fixture.' + format.extension);
      const outputFile = path.join(directory, 'preview-' + format.extension + '.webp');
      const image = sharp(raw, { raw: { width: 24, height: 16, channels: 3 } });
      const encoded = format.encoder === 'jpeg' ? image.jpeg()
        : format.encoder === 'png' ? image.png()
          : format.encoder === 'webp' ? image.webp()
            : image.tiff();
      await fs.writeFile(sourceFile, await encoded.toBuffer());

      const inspection = await inspectForIndex(sourceFile, format.extension);
      assert.equal(inspection.width, 24, format.extension);
      assert.equal(inspection.height, 16, format.extension);
      await createThumbnail(sourceFile, outputFile);
      assert.ok((await fs.stat(outputFile)).size > 0, format.extension);

      const sample = await createColorSample(sourceFile);
      assert.ok(sample.width > 0 && sample.height > 0, format.extension);
      assert.equal(sample.channels, 4, format.extension);
    }
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test('rejects a truncated JPEG during decode without changing format discovery', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-truncated-jpeg-'));
  const sourceFile = path.join(directory, 'truncated.jpg');
  const outputFile = path.join(directory, 'truncated-preview.webp');
  try {
    const raw = Buffer.alloc(32 * 24 * 3, 127);
    const complete = await sharp(raw, { raw: { width: 32, height: 24, channels: 3 } }).jpeg().toBuffer();
    await fs.writeFile(sourceFile, complete.subarray(0, Math.floor(complete.length / 2)));

    assert.equal(isDiscoverableExtension('jpg'), true);
    await assert.rejects(createThumbnail(sourceFile, outputFile));
    assert.equal((await fs.stat(outputFile).catch(() => null)), null);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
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
