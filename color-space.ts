'use strict';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function srgbToLinear(value: number): number {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(value: number): number {
  const bounded = clamp(value, 0, 1);
  return bounded <= 0.0031308
    ? 12.92 * bounded
    : 1.055 * (bounded ** (1 / 2.4)) - 0.055;
}

function srgbToOklab(red: number, green: number, blue: number): { l: number; a: number; b: number } {
  const r = srgbToLinear(clamp(red, 0, 255) / 255);
  const g = srgbToLinear(clamp(green, 0, 255) / 255);
  const b = srgbToLinear(clamp(blue, 0, 255) / 255);
  const l = (0.4122214708 * r) + (0.5363325363 * g) + (0.0514459929 * b);
  const m = (0.2119034982 * r) + (0.6806995451 * g) + (0.1073969565 * b);
  const s = (0.0883024619 * r) + (0.2817188376 * g) + (0.6299787005 * b);
  const lRoot = Math.cbrt(l);
  const mRoot = Math.cbrt(m);
  const sRoot = Math.cbrt(s);
  return {
    l: (0.2104542553 * lRoot) + (0.7936177850 * mRoot) - (0.0040720468 * sRoot),
    a: (1.9779984951 * lRoot) - (2.4285922050 * mRoot) + (0.4505937099 * sRoot),
    b: (0.0259040371 * lRoot) + (0.7827717662 * mRoot) - (0.8086757660 * sRoot),
  };
}

function normalizeHexColor(value: unknown): string {
  const match = String(value || '').trim().match(/^#?([0-9a-f]{6})$/i);
  return match ? '#' + match[1].toUpperCase() : '';
}

function hexToOklab(value: string): { l: number; a: number; b: number } | null {
  const hex = normalizeHexColor(value);
  if (!hex) throw new TypeError('A six-digit HEX colour is required.');
  return srgbToOklab(
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16),
  );
}

function oklabToHex(lab: { l: number; a: number; b: number }): string {
  const lRoot = lab.l + (0.3963377774 * lab.a) + (0.2158037573 * lab.b);
  const mRoot = lab.l - (0.1055613458 * lab.a) - (0.0638541728 * lab.b);
  const sRoot = lab.l - (0.0894841775 * lab.a) - (1.2914855480 * lab.b);
  const l = lRoot ** 3;
  const m = mRoot ** 3;
  const s = sRoot ** 3;
  const red = linearToSrgb((4.0767416621 * l) - (3.3077115913 * m) + (0.2309699292 * s));
  const green = linearToSrgb((-1.2684380046 * l) + (2.6097574011 * m) - (0.3413193965 * s));
  const blue = linearToSrgb((-0.0041960863 * l) - (0.7034186147 * m) + (1.7076147010 * s));
  return '#' + [red, green, blue]
    .map((channel) => Math.round(clamp(channel, 0, 1) * 255).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

function bucketForOklab(lab: { l: number; a: number; b: number }): number {
  const lBin = Math.min(15, Math.floor(clamp(lab.l, 0, 1 - Number.EPSILON) * 16));
  const aBin = Math.min(15, Math.floor(clamp((lab.a + 0.4) / 0.8, 0, 1 - Number.EPSILON) * 16));
  const bBin = Math.min(15, Math.floor(clamp((lab.b + 0.4) / 0.8, 0, 1 - Number.EPSILON) * 16));
  return (lBin * 256) + (aBin * 16) + bBin;
}

module.exports = { bucketForOklab, hexToOklab, normalizeHexColor, oklabToHex, srgbToOklab };
