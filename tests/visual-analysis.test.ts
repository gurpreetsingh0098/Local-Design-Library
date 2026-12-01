import { bucketForOklab, extractPaletteFromPixels, oklabToHex, srgbToOklab, } from '../src/catalog/visual-analysis.ts';
import type { ColorSample } from '../types/image.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';

function rgbaSample(pixels: number[][]): ColorSample {
  return {
    data: Buffer.from(pixels.flat()),
    width: pixels.length,
    height: 1,
    channels: 4,
  };
}

test('converts primary sRGB colours to stable OKLab values and back', () => {
  const primaryColors: Array<[number, number, number, string]> = [
    [255, 0, 0, '#FF0000'],
    [0, 255, 0, '#00FF00'],
    [0, 0, 255, '#0000FF'],
    [255, 255, 255, '#FFFFFF'],
    [0, 0, 0, '#000000'],
  ];

  for (const [red, green, blue, expected] of primaryColors) {
    assert.equal(oklabToHex(srgbToOklab(red, green, blue)), expected);
  }
});

test('accepts packed RGB samples as well as RGBA samples', () => {
  const palette = extractPaletteFromPixels({
    data: Buffer.from([255, 0, 0, 0, 255, 0]),
    width: 2,
    height: 1,
    channels: 3,
  });

  assert.equal(palette.length, 2);
  assert.deepEqual(palette.map((color) => color.colorHex).sort(), ['#00FF00', '#FF0000']);
  assert.equal(palette.reduce((sum, color) => sum + color.coverageBp, 0), 10000);
});

test('ignores fully transparent pixels and weights partial alpha', () => {
  const sample = rgbaSample([
    [255, 0, 0, 255],
    [255, 0, 0, 255],
    [0, 0, 255, 128],
    [0, 255, 0, 0],
  ]);
  const palette = extractPaletteFromPixels(sample);
  assert.equal(palette.length, 2);
  assert.equal(palette[0].colorHex, '#FF0000');
  assert.equal(palette[1].colorHex, '#0000FF');
  assert.ok(palette[0].coverageBp > palette[1].coverageBp);
  assert.ok(palette.every((color) => color.coverageBp > 0));
});

test('palette ranking and coverage are deterministic for repeated samples', () => {
  const sample = rgbaSample([
    [240, 240, 240, 255],
    [240, 240, 240, 255],
    [240, 240, 240, 255],
    [30, 30, 30, 255],
    [30, 30, 30, 255],
    [220, 30, 30, 255],
  ]);
  assert.deepEqual(extractPaletteFromPixels(sample), extractPaletteFromPixels(sample));
  const palette = extractPaletteFromPixels(sample);
  assert.equal(palette[0].colorRank, 1);
  assert.equal(palette[0].colorHex, '#F0F0F0');
  assert.equal(palette.reduce((sum, color) => sum + color.coverageBp, 0), 10000);
});

test('solid-colour samples collapse to one representative colour', () => {
  const sample = rgbaSample(Array.from({ length: 12 }, () => [35, 125, 210, 255]));
  const palette = extractPaletteFromPixels(sample);
  assert.equal(palette.length, 1);
  assert.equal(palette[0].colorHex, '#237DD2');
  assert.equal(palette[0].coverageBp, 10000);
});

test('uses a bounded OKLab bucket space for coarse candidate lookup', () => {
  for (const lab of [
    srgbToOklab(0, 0, 0),
    srgbToOklab(255, 255, 255),
    srgbToOklab(255, 0, 255),
  ]) {
    const bucket = bucketForOklab(lab);
    assert.ok(Number.isInteger(bucket));
    assert.ok(bucket >= 0 && bucket <= 4095);
  }
});

test('rejects malformed raw pixel buffers before clustering', () => {
  assert.throws(() => extractPaletteFromPixels({
    data: Buffer.from([1, 2, 3]),
    width: 2,
    height: 1,
    channels: 4,
  }), /length/i);
});
