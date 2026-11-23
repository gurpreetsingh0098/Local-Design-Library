'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { clampPan, navigationSide, panLimits, preserveZoomAnchor } = require('../static/ts/inspector-geometry.ts');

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

test('reveals navigation arrows only in the outer 20 percent of the viewer', () => {
  const bounds = { left: 100, top: 50, right: 900, bottom: 650, width: 800, height: 600 };

  assert.equal(navigationSide(bounds, { x: 120, y: 350 }), 'previous');
  assert.equal(navigationSide(bounds, { x: 500, y: 350 }), '');
  assert.equal(navigationSide(bounds, { x: 880, y: 350 }), 'next');
  assert.equal(navigationSide(bounds, { x: 99, y: 350 }), '');
});

test('does not reveal the next arrow while the pointer is over floating zoom controls', () => {
  const viewer = { left: 100, top: 50, right: 900, bottom: 650, width: 800, height: 600 };
  const controls = { left: 820, top: 510, right: 890, bottom: 640, width: 70, height: 130 };

  assert.equal(navigationSide(viewer, { x: 850, y: 570 }, controls), '');
  assert.equal(navigationSide(viewer, { x: 810, y: 570 }, controls), 'next');
  assert.equal(navigationSide(viewer, { x: 895, y: 570 }, controls), 'next');
});

test('resets pan completely when the image fits the viewport', () => {
  const result = clampPan(300, -200, 400, 300, 800, 600);
  assert.deepEqual(
    { x: result.x, y: result.y, canPan: result.canPan },
    { x: 0, y: 0, canPan: false },
  );
});
