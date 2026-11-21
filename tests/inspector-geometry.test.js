'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { clampPan, panLimits, preserveZoomAnchor } = require('../static/js/inspector-geometry');

test('calculates independent pan limits from the scaled image and viewport', () => {
  assert.deepEqual(panLimits(2000, 800, 500, 600), { x: 750, y: 100 });
});

test('allows dragging to either horizontal and vertical edge without scroll-range clamping', () => {
  const atBottomRight = clampPan(1400, 500, 2000, 800, 500, 600);
  assert.equal(atBottomRight.x, 750);
  assert.equal(atBottomRight.y, 100);
  assert.equal(atBottomRight.canPan, true);

  const atTopLeft = clampPan(-1400, -500, 2000, 800, 500, 600);
  assert.equal(atTopLeft.x, -750);
  assert.equal(atTopLeft.y, -100);
});

test('does not allow panning into empty space on an axis where the image still fits', () => {
  const result = clampPan(500, -50, 1200, 400, 500, 600);
  assert.equal(result.x, 350);
  assert.equal(result.y, 0);
  assert.equal(result.maxY, 0);
  assert.equal(result.canPan, true);
});

test('keeps a pointer-anchored image point stationary while zoom changes', () => {
  const result = preserveZoomAnchor({
    anchorX: 500,
    anchorY: 350,
    centerX: 400,
    centerY: 300,
    currentZoom: 2,
    nextZoom: 3,
    panX: -10,
    panY: 5,
    imageWidth: 600,
    imageHeight: 400,
    viewportWidth: 500,
    viewportHeight: 350,
  });
  const imageOffsetX = (500 - 400 - (-10)) / 2;
  const imageOffsetY = (350 - 300 - 5) / 2;
  assert.equal(400 + result.x + imageOffsetX * 3, 500);
  assert.equal(300 + result.y + imageOffsetY * 3, 350);
});

test('resets pan completely when the image fits the viewport', () => {
  const result = clampPan(300, -200, 400, 300, 800, 600);
  assert.deepEqual(
    { x: result.x, y: result.y, canPan: result.canPan },
    { x: 0, y: 0, canPan: false },
  );
});
