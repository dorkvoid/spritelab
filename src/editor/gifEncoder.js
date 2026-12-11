import { hexToRgb } from '../utils.js';

/* =========================================================================
   LOSSLESS PIXEL-ART ANIMATED GIF89a ENCODER (ZERO EXTERNAL DEPENDENCIES)
   - Supports transparency (index 0) + up to 255 crisp palette colors
   - Netscape 2.0 infinite loop + Disposal Method 2 (clean transparent frames)
   - Integer nearest-neighbor upscaling so pixel art stays razor sharp everywhere
   ========================================================================= */
function encodeLzwSubBlocks(indices, minCodeSize) {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  const maxCodeLimit = 4096;

  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;
  let table = new Map();

  const resetTable = () => {
    table = new Map();
    codeSize = minCodeSize + 1;
    nextCode = eoiCode + 1;
  };

  const outBytes = [];
  let bitBuf = 0;
  let bitCount = 0;

  const emitCode = code => {
    bitBuf |= (code << bitCount);
    bitCount += codeSize;
    while (bitCount >= 8) {
      outBytes.push(bitBuf & 0xff);
      bitBuf >>= 8;
      bitCount -= 8;
    }
  };

  emitCode(clearCode);

  if (indices.length > 0) {
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i++) {
      const k = indices[i];
      const key = (prefix << 8) | k;
      const found = table.get(key);
      if (found !== undefined) {
        prefix = found;
      } else {
        emitCode(prefix);
        if (nextCode < maxCodeLimit) {
          table.set(key, nextCode++);
          if (nextCode > (1 << codeSize) && codeSize < 12) {
            codeSize++;
          }
        } else {
          emitCode(clearCode);
          resetTable();
        }
        prefix = k;
      }
    }
    emitCode(prefix);
  }

  emitCode(eoiCode);
  if (bitCount > 0) outBytes.push(bitBuf & 0xff);

  // Pack into GIF sub-blocks (max 255 bytes per block + 0x00 terminator)
  const blocks = [minCodeSize];
  let offset = 0;
  while (offset < outBytes.length) {
    const len = Math.min(255, outBytes.length - offset);
    blocks.push(len);
    for (let i = 0; i < len; i++) blocks.push(outBytes[offset + i]);
    offset += len;
  }
  blocks.push(0);
  return blocks;
}

export function encodePixelFramesToGifBlob(framesPixels, width, height, fps = 6, scale = 4) {
  const safeScale = Math.max(1, Math.min(8, Math.round(scale) || 4));
  const outW = width * safeScale;
  const outH = height * safeScale;
  const delayCs = Math.max(2, Math.min(65535, Math.round(100 / Math.max(1, Number(fps) || 6))));

  // Index 0 is always reserved for transparent pixels
  const paletteRgb = [[0, 0, 0]];
  const rgbToIdx = new Map();

  const resolveColorIndex = hex => {
    if (!hex) return 0;
    const rgb = hexToRgb(hex);
    if (!rgb) return 0;
    const key = (rgb.r << 16) | (rgb.g << 8) | rgb.b;
    const existing = rgbToIdx.get(key);
    if (existing !== undefined) return existing;
    if (paletteRgb.length < 256) {
      const idx = paletteRgb.length;
      paletteRgb.push([rgb.r, rgb.g, rgb.b]);
      rgbToIdx.set(key, idx);
      return idx;
    }
    // Nearest-color fallback if a sprite somehow exceeds 255 unique opaque colors
    let bestIdx = 1;
    let bestDist = Infinity;
    for (let i = 1; i < paletteRgb.length; i++) {
      const dr = paletteRgb[i][0] - rgb.r;
      const dg = paletteRgb[i][1] - rgb.g;
      const db = paletteRgb[i][2] - rgb.b;
      const d = dr * dr + dg * dg + db * db;
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    return bestIdx;
  };

  // Pre-collect palette across every frame
  const indexedSourceFrames = framesPixels.map(frame => {
    const arr = new Uint8Array(width * height);
    for (let i = 0; i < width * height; i++) {
      arr[i] = frame && frame[i] ? resolveColorIndex(frame[i]) : 0;
    }
    return arr;
  });

  // Compute smallest power-of-2 Global Color Table size (at least 4 entries)
  let colorBits = 2;
  while ((1 << colorBits) < paletteRgb.length && colorBits < 8) colorBits++;
  const tableSize = 1 << colorBits;

  const bytes = [];
  const pushStr = s => {
    for (let i = 0; i < s.length; i++) bytes.push(s.charCodeAt(i));
  };
  const pushU16 = v => {
    bytes.push(v & 0xff, (v >> 8) & 0xff);
  };

  // 1. GIF89a Header
  pushStr('GIF89a');

  // 2. Logical Screen Descriptor
  pushU16(outW);
  pushU16(outH);
  // Global Color Table Flag (1) | Color Resolution (7 << 4) | Sort (0) | Size (colorBits - 1)
  bytes.push(0x80 | ((colorBits - 1) << 4) | (colorBits - 1));
  bytes.push(0); // Background color index (transparent)
  bytes.push(0); // Pixel aspect ratio

  // 3. Global Color Table
  for (let i = 0; i < tableSize; i++) {
    const c = paletteRgb[i] || [0, 0, 0];
    bytes.push(c[0], c[1], c[2]);
  }

  // 4. Netscape 2.0 Application Extension (Infinite Loop)
  if (indexedSourceFrames.length > 1) {
    bytes.push(0x21, 0xff, 0x0b);
    pushStr('NETSCAPE2.0');
    bytes.push(0x03, 0x01, 0x00, 0x00, 0x00);
  }

  // 5. Image Frames (Upscaled Nearest-Neighbor + Graphic Control Extension)
  const scaledBuf = new Uint8Array(outW * outH);
  const minCodeSize = Math.max(2, colorBits);

  for (let fi = 0; fi < indexedSourceFrames.length; fi++) {
    const src = indexedSourceFrames[fi];
    for (let y = 0; y < height; y++) {
      const srcRow = y * width;
      for (let sy = 0; sy < safeScale; sy++) {
        const dstRow = (y * safeScale + sy) * outW;
        for (let x = 0; x < width; x++) {
          const val = src[srcRow + x];
          const baseX = dstRow + x * safeScale;
          for (let sx = 0; sx < safeScale; sx++) {
            scaledBuf[baseX + sx] = val;
          }
        }
      }
    }

    // Graphic Control Extension: Disposal=2 (Restore BG), Transparent Flag=1, Index=0
    bytes.push(0x21, 0xf9, 0x04, 0x09);
    pushU16(delayCs);
    bytes.push(0x00, 0x00);

    // Image Descriptor
    bytes.push(0x2c);
    pushU16(0);
    pushU16(0);
    pushU16(outW);
    pushU16(outH);
    bytes.push(0x00); // No local color table, not interlaced

    // LZW Image Data
    const lzw = encodeLzwSubBlocks(scaledBuf, minCodeSize);
    for (let i = 0; i < lzw.length; i++) bytes.push(lzw[i]);
  }

  // 6. GIF Trailer
  bytes.push(0x3b);
  return new Blob([new Uint8Array(bytes)], { type: 'image/gif' });
}
