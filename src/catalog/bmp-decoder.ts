import type { BmpHeader } from '../../types/domain.ts';

const MAX_PIXELS = 50_000_000;

function invalidBmp(message = 'Invalid or unsupported BMP image.'): Error & { code: string } {
  const error = new Error(message) as Error & { code: string };
  error.code = 'INVALID_BMP';
  return error;
}

function parseBmpHeader(input: unknown): BmpHeader {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from((input || []) as ArrayLike<number>);
  if (buffer.length < 26 || buffer.toString('ascii', 0, 2) !== 'BM') {
    throw invalidBmp('The file does not contain a valid BMP header.');
  }

  const pixelOffset = buffer.readUInt32LE(10);
  const dibSize = buffer.readUInt32LE(14);
  let width: number;
  let signedHeight: number;
  let planes: number;
  let bitsPerPixel: number;
  let compression = 0;
  let colorsUsed = 0;

  if (dibSize === 12) {
    if (buffer.length < 26) throw invalidBmp();
    width = buffer.readUInt16LE(18);
    signedHeight = buffer.readUInt16LE(20);
    planes = buffer.readUInt16LE(22);
    bitsPerPixel = buffer.readUInt16LE(24);
  } else {
    if (dibSize < 40 || buffer.length < 54) throw invalidBmp('Unsupported BMP header type.');
    width = buffer.readInt32LE(18);
    signedHeight = buffer.readInt32LE(22);
    planes = buffer.readUInt16LE(26);
    bitsPerPixel = buffer.readUInt16LE(28);
    compression = buffer.readUInt32LE(30);
    colorsUsed = buffer.readUInt32LE(46);
  }

  const height = Math.abs(signedHeight);
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height)
      || width < 1 || height < 1 || planes !== 1
      || width * height > MAX_PIXELS) {
    throw invalidBmp('The BMP dimensions or plane count are invalid.');
  }

  if (![1, 2, 4, 8, 16, 24, 32].includes(bitsPerPixel)) {
    throw invalidBmp('This BMP bit depth is not supported.');
  }

  const compressionAllowed = compression === 0 || compression === 1
    || compression === 2 || compression === 3 || compression === 6;
  if (!compressionAllowed
      || (compression === 1 && bitsPerPixel !== 8)
      || (compression === 2 && bitsPerPixel !== 4)
      || ((compression === 3 || compression === 6) && ![16, 32].includes(bitsPerPixel))) {
    throw invalidBmp('This BMP compression method is not supported.');
  }

  if (signedHeight < 0 && (compression === 1 || compression === 2)) {
    throw invalidBmp('Top-down RLE-compressed BMP images are not supported.');
  }

  return {
    width,
    height,
    topDown: signedHeight < 0,
    bitsPerPixel,
    compression,
    dibSize,
    pixelOffset,
    colorsUsed,
  };
}

function channelFromMask(value: number, mask: number, fallback: number): number {
  if (!mask) return fallback;
  let shift = 0;
  let normalizedMask = mask >>> 0;
  while ((normalizedMask & 1) === 0 && shift < 32) {
    normalizedMask >>>= 1;
    shift += 1;
  }
  const channel = ((value & mask) >>> shift) >>> 0;
  const maximum = normalizedMask >>> 0;
  if (!maximum) return fallback;
  return Math.max(0, Math.min(255, Math.round((channel / maximum) * 255)));
}

function decodeBmp(input: unknown): { width: number; height: number; channels: 4; data: Buffer } {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from((input || []) as ArrayLike<number>);
  const header = parseBmpHeader(buffer);
  const width = header.width;
  const height = header.height;
  const bpp = header.bitsPerPixel;
  const compression = header.compression;
  const output = Buffer.alloc(width * height * 4);

  let redMask = 0;
  let greenMask = 0;
  let blueMask = 0;
  let alphaMask = 0;
  let paletteOffset = 14 + header.dibSize;

  if (header.dibSize >= 52) {
    redMask = buffer.readUInt32LE(54);
    greenMask = buffer.readUInt32LE(58);
    blueMask = buffer.readUInt32LE(62);
    if (header.dibSize >= 56) alphaMask = buffer.readUInt32LE(66);
  } else if ((compression === 3 || compression === 6) && header.dibSize === 40) {
    const maskCount = compression === 6 ? 4 : 3;
    const maskEnd = paletteOffset + maskCount * 4;
    if (buffer.length < maskEnd) throw invalidBmp('BMP color masks are incomplete.');
    redMask = buffer.readUInt32LE(paletteOffset);
    greenMask = buffer.readUInt32LE(paletteOffset + 4);
    blueMask = buffer.readUInt32LE(paletteOffset + 8);
    if (maskCount === 4) alphaMask = buffer.readUInt32LE(paletteOffset + 12);
    paletteOffset = maskEnd;
  } else if (bpp === 16) {
    redMask = 0x7c00;
    greenMask = 0x03e0;
    blueMask = 0x001f;
  } else if (bpp === 32) {
    redMask = 0x00ff0000;
    greenMask = 0x0000ff00;
    blueMask = 0x000000ff;
  }

  // Some extended BMP headers leave the optional masks empty for BI_RGB.
  // In that case use the standard BI_RGB channel layout instead of rejecting
  // an otherwise valid 16-bit or 32-bit bitmap.
  if (compression === 0 && (!redMask || !greenMask || !blueMask)) {
    if (bpp === 16) {
      redMask = 0x7c00;
      greenMask = 0x03e0;
      blueMask = 0x001f;
      alphaMask = 0;
    } else if (bpp === 32) {
      redMask = 0x00ff0000;
      greenMask = 0x0000ff00;
      blueMask = 0x000000ff;
      alphaMask = 0;
    }
  }

  if ([16, 32].includes(bpp) && (!redMask || !greenMask || !blueMask)) {
    throw invalidBmp('BMP color masks are invalid.');
  }

  const palette: number[][] = [];
  if (bpp <= 8) {
    const paletteCount = header.colorsUsed || (1 << bpp);
    const entryBytes = header.dibSize === 12 ? 3 : 4;
    const paletteEnd = paletteOffset + paletteCount * entryBytes;
    if (paletteEnd > buffer.length || paletteEnd > header.pixelOffset) {
      throw invalidBmp('The BMP color table is incomplete.');
    }
    for (let index = 0; index < paletteCount; index += 1) {
      const offset = paletteOffset + index * entryBytes;
      palette.push([
        buffer[offset + 2],
        buffer[offset + 1],
        buffer[offset],
        255,
      ]);
    }
  }

  function writePixel(x: number, y: number, colorIndex: number): void {
    if (x < 0 || x >= width || y < 0 || y >= height) {
      throw invalidBmp('BMP pixel data is outside the declared image bounds.');
    }
    const color = palette[colorIndex];
    if (!color) throw invalidBmp('BMP references a missing palette entry.');
    const offset = (y * width + x) * 4;
    output[offset] = color[0];
    output[offset + 1] = color[1];
    output[offset + 2] = color[2];
    output[offset + 3] = color[3];
  }

  if (compression === 1 || compression === 2) {
    if (!palette.length) throw invalidBmp('The compressed BMP is missing its color table.');
    const firstColor = palette[0];
    if (!firstColor) throw invalidBmp('The compressed BMP is missing its color table.');
    for (let offset = 0; offset < output.length; offset += 4) {
      output[offset] = firstColor[0];
      output[offset + 1] = firstColor[1];
      output[offset + 2] = firstColor[2];
      output[offset + 3] = 255;
    }

    let cursor = header.pixelOffset;
    let x = 0;
    let y = height - 1;
    let ended = false;
    while (cursor + 2 <= buffer.length && !ended) {
      const count = buffer[cursor];
      const value = buffer[cursor + 1];
      cursor += 2;

      if (count > 0) {
        if (x + count > width) throw invalidBmp('BMP RLE run exceeds the image width.');
        for (let index = 0; index < count; index += 1) {
          const paletteIndex = compression === 1
            ? value
            : (index % 2 === 0 ? value >>> 4 : value & 0x0f);
          writePixel(x, y, paletteIndex);
          x += 1;
        }
        continue;
      }

      if (value === 0) {
        x = 0;
        y -= 1;
        if (y < -1) throw invalidBmp('BMP RLE data exceeds the image height.');
      } else if (value === 1) {
        ended = true;
      } else if (value === 2) {
        if (cursor + 2 > buffer.length) throw invalidBmp('BMP RLE delta is incomplete.');
        x += buffer[cursor];
        y -= buffer[cursor + 1];
        cursor += 2;
        if (x < 0 || x > width || y < 0 || y >= height) {
          throw invalidBmp('BMP RLE delta is outside the image bounds.');
        }
      } else {
        const absoluteCount = value;
        if (x + absoluteCount > width) throw invalidBmp('BMP RLE absolute run exceeds the image width.');
        if (compression === 1) {
          if (cursor + absoluteCount > buffer.length) throw invalidBmp('BMP RLE data is incomplete.');
          for (let index = 0; index < absoluteCount; index += 1) {
            writePixel(x, y, buffer[cursor + index]);
            x += 1;
          }
          cursor += absoluteCount;
          if (absoluteCount % 2) cursor += 1;
        } else {
          const byteCount = Math.ceil(absoluteCount / 2);
          if (cursor + byteCount > buffer.length) throw invalidBmp('BMP RLE data is incomplete.');
          for (let index = 0; index < absoluteCount; index += 1) {
            const packed = buffer[cursor + Math.floor(index / 2)];
            writePixel(x, y, index % 2 === 0 ? packed >>> 4 : packed & 0x0f);
            x += 1;
          }
          cursor += byteCount;
          if (byteCount % 2) cursor += 1;
        }
        if (cursor > buffer.length) throw invalidBmp('BMP RLE padding is incomplete.');
      }
    }
    if (!ended) throw invalidBmp('BMP RLE data has no end marker.');
    return { width, height, channels: 4, data: output };
  }

  if (compression !== 0 && compression !== 3 && compression !== 6) {
    throw invalidBmp('This BMP compression method is not supported.');
  }

  const rowStride = Math.floor((width * bpp + 31) / 32) * 4;
  const requiredEnd = header.pixelOffset + rowStride * height;
  if (header.pixelOffset < paletteOffset || requiredEnd > buffer.length) {
    throw invalidBmp('BMP pixel data is incomplete.');
  }

  for (let sourceY = 0; sourceY < height; sourceY += 1) {
    const y = header.topDown ? sourceY : height - 1 - sourceY;
    const rowOffset = header.pixelOffset + sourceY * rowStride;
    for (let x = 0; x < width; x += 1) {
      const targetOffset = (y * width + x) * 4;
      if (bpp <= 8) {
        let paletteIndex;
        if (bpp === 8) {
          paletteIndex = buffer[rowOffset + x];
        } else if (bpp === 4) {
          const packed = buffer[rowOffset + Math.floor(x / 2)];
          paletteIndex = x % 2 === 0 ? packed >>> 4 : packed & 0x0f;
        } else if (bpp === 2) {
          const packed = buffer[rowOffset + Math.floor(x / 4)];
          paletteIndex = (packed >>> (6 - (x % 4) * 2)) & 0x03;
        } else {
          const packed = buffer[rowOffset + Math.floor(x / 8)];
          paletteIndex = (packed >>> (7 - (x % 8))) & 0x01;
        }
        const color = palette[paletteIndex];
        if (!color) throw invalidBmp('BMP references a missing palette entry.');
        output[targetOffset] = color[0];
        output[targetOffset + 1] = color[1];
        output[targetOffset + 2] = color[2];
        output[targetOffset + 3] = 255;
      } else if (bpp === 24) {
        const sourceOffset = rowOffset + x * 3;
        output[targetOffset] = buffer[sourceOffset + 2];
        output[targetOffset + 1] = buffer[sourceOffset + 1];
        output[targetOffset + 2] = buffer[sourceOffset];
        output[targetOffset + 3] = 255;
      } else {
        const sourceOffset = rowOffset + x * (bpp / 8);
        const value = bpp === 16
          ? buffer.readUInt16LE(sourceOffset)
          : buffer.readUInt32LE(sourceOffset);
        output[targetOffset] = channelFromMask(value, redMask, 0);
        output[targetOffset + 1] = channelFromMask(value, greenMask, 0);
        output[targetOffset + 2] = channelFromMask(value, blueMask, 0);
        output[targetOffset + 3] = alphaMask ? channelFromMask(value, alphaMask, 255) : 255;
      }
    }
  }

  return { width, height, channels: 4, data: output };
}

export { decodeBmp, parseBmpHeader };
