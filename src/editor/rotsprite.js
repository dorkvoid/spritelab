/* =========================================================================
   ROTSPRITE PIXEL-ART ROTATION ENGINE (3X SCALE2X UPSAMPLE ALGORITHM)
   1. Pads source sprite by 1px transparent border and builds an indexed
      palette buffer (0 = transparent, 1..K = unique hex colors) so zero
      off-palette colors or blurry antialiasing can ever be introduced.
   2. Upscales 8x via 3 iterative passes of AdvanceMAME Scale2x (EPX) ONCE
      per lifted selection and caches the upscaled buffer on the transform.
   3. Samples exact inverse-rotated pixel centers around a sub-pixel-locked
      pivot for jitter-free arbitrary-angle rotation (with lossless exact
      fast-paths at 0°, 90°, 180°, 270°, plus optional FAST nearest mode).
   ========================================================================= */

function scale2xPass(src, w, h) {
  const dw = w * 2;
  const dh = h * 2;
  const dst = new Int32Array(dw * dh);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    const upRow = (y > 0 ? y - 1 : 0) * w;
    const dnRow = (y < h - 1 ? y + 1 : h - 1) * w;
    const dstRow0 = (y * 2) * dw;
    const dstRow1 = dstRow0 + dw;

    for (let x = 0; x < w; x++) {
      const P = src[row + x];
      const A = y > 0 ? src[upRow + x] : 0;
      const D = y < h - 1 ? src[dnRow + x] : 0;
      const C = x > 0 ? src[row + x - 1] : 0;
      const B = x < w - 1 ? src[row + x + 1] : 0;

      const dx = x * 2;
      if (C !== B && A !== D) {
        dst[dstRow0 + dx] = (A === C) ? A : P;
        dst[dstRow0 + dx + 1] = (A === B) ? B : P;
        dst[dstRow1 + dx] = (D === C) ? C : P;
        dst[dstRow1 + dx + 1] = (D === B) ? D : P;
      } else {
        dst[dstRow0 + dx] = P;
        dst[dstRow0 + dx + 1] = P;
        dst[dstRow1 + dx] = P;
        dst[dstRow1 + dx + 1] = P;
      }
    }
  }
  return { data: dst, w: dw, h: dh };
}

export function buildRotSpriteCache(srcPixels, srcW, srcH) {
  const palette = [null];
  const colorToIdx = new Map();
  const pad = 1;
  const pw = srcW + pad * 2;
  const ph = srcH + pad * 2;
  const indexed = new Int32Array(pw * ph);

  for (let y = 0; y < srcH; y++) {
    const sRow = y * srcW;
    const dRow = (y + pad) * pw + pad;
    for (let x = 0; x < srcW; x++) {
      const hex = srcPixels[sRow + x];
      if (!hex) continue;
      let idx = colorToIdx.get(hex);
      if (idx === undefined) {
        idx = palette.length;
        palette.push(hex);
        colorToIdx.set(hex, idx);
      }
      indexed[dRow + x] = idx;
    }
  }

  // 3 iterative passes of Scale2x -> 8x smoothed pixel-art source (capped to 4x on giant sprites > 72px)
  const passes = Math.max(srcW, srcH) > 72 ? 2 : 3;
  let cur = { data: indexed, w: pw, h: ph };
  for (let p = 0; p < passes; p++) {
    cur = scale2xPass(cur.data, cur.w, cur.h);
  }

  return {
    palette,
    pad,
    scale: 1 << passes,
    data: cur.data,
    w: cur.w,
    h: cur.h,
    srcW,
    srcH
  };
}

export function normalizeAngleDeg(deg) {
  let a = Number(deg) || 0;
  a = ((a % 360) + 360) % 360;
  if (a > 180) a -= 360;
  return a;
}

function cropRotatedBuffer(rawPx, rawW, rawH, rawOx, rawOy) {
  let minX = rawW;
  let maxX = -1;
  let minY = rawH;
  let maxY = -1;

  for (let y = 0; y < rawH; y++) {
    const row = y * rawW;
    for (let x = 0; x < rawW; x++) {
      if (!rawPx[row + x]) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  if (maxX < minX || maxY < minY) {
    return { pixels: [], w: 0, h: 0, offsetX: rawOx, offsetY: rawOy };
  }

  const w = maxX - minX + 1;
  const h = maxY - minY + 1;
  const pixels = new Array(w * h).fill(null);
  for (let y = 0; y < h; y++) {
    const sRow = (minY + y) * rawW + minX;
    const dRow = y * w;
    for (let x = 0; x < w; x++) {
      pixels[dRow + x] = rawPx[sRow + x];
    }
  }

  return {
    pixels,
    w,
    h,
    offsetX: rawOx + minX,
    offsetY: rawOy + minY
  };
}

/* Rotate a cropped pixel buffer (srcW x srcH) clockwise by angleDeg around its center.
   mode: 'rotsprite' (8x Scale2x) | 'nearest' (1x fast nearest-neighbor).
   Returns tightly cropped { pixels, w, h, offsetX, offsetY, cache } relative to source top-left. */
export function rotateSpriteBuffer(srcPixels, srcW, srcH, angleDeg, mode = 'rotsprite', existingCache = null) {
  if (!srcPixels || srcW <= 0 || srcH <= 0) {
    return { pixels: [], w: 0, h: 0, offsetX: 0, offsetY: 0, cache: existingCache };
  }

  const norm = ((Number(angleDeg) || 0) % 360 + 360) % 360;
  const nearInt = Math.round(norm);
  const isRightAngle = Math.abs(norm - nearInt) < 0.001 && (nearInt % 90 === 0);

  if (isRightAngle) {
    const q = ((nearInt / 90) | 0) % 4;
    if (q === 0) {
      return { pixels: srcPixels.slice(), w: srcW, h: srcH, offsetX: 0, offsetY: 0, cache: existingCache };
    }
    if (q === 2) {
      const out = new Array(srcW * srcH).fill(null);
      for (let y = 0; y < srcH; y++) {
        for (let x = 0; x < srcW; x++) {
          out[(srcH - 1 - y) * srcW + (srcW - 1 - x)] = srcPixels[y * srcW + x];
        }
      }
      return { pixels: out, w: srcW, h: srcH, offsetX: 0, offsetY: 0, cache: existingCache };
    }
    const outW = srcH;
    const outH = srcW;
    const out = new Array(outW * outH).fill(null);
    const ox = Math.round((srcW - outW) * 0.5);
    const oy = Math.round((srcH - outH) * 0.5);
    if (q === 1) {
      // 90° clockwise
      for (let y = 0; y < srcH; y++) {
        for (let x = 0; x < srcW; x++) {
          out[x * outW + (srcH - 1 - y)] = srcPixels[y * srcW + x];
        }
      }
    } else {
      // 270° clockwise (90° counter-clockwise)
      for (let y = 0; y < srcH; y++) {
        for (let x = 0; x < srcW; x++) {
          out[(srcW - 1 - x) * outW + y] = srcPixels[y * srcW + x];
        }
      }
    }
    return { pixels: out, w: outW, h: outH, offsetX: ox, offsetY: oy, cache: existingCache };
  }

  const rad = (norm * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const srcCx = srcW * 0.5;
  const srcCy = srcH * 0.5;

  const rawW = Math.max(1, Math.ceil(Math.abs(srcW * cos) + Math.abs(srcH * sin)) + 2);
  const rawH = Math.max(1, Math.ceil(Math.abs(srcW * sin) + Math.abs(srcH * cos)) + 2);
  const rawOx = Math.floor(srcCx - rawW * 0.5);
  const rawOy = Math.floor(srcCy - rawH * 0.5);
  const rawPx = new Array(rawW * rawH).fill(null);

  let cache = existingCache;
  if (mode !== 'nearest') {
    if (!cache || cache.srcW !== srcW || cache.srcH !== srcH) {
      cache = buildRotSpriteCache(srcPixels, srcW, srcH);
    }
    const sc = cache.scale;
    const pad = cache.pad;
    const cw = cache.w;
    const ch = cache.h;
    const cdata = cache.data;
    const pal = cache.palette;

    for (let dy = 0; dy < rawH; dy++) {
      const vy = (rawOy + dy + 0.5) - srcCy;
      const dRow = dy * rawW;
      for (let dx = 0; dx < rawW; dx++) {
        const vx = (rawOx + dx + 0.5) - srcCx;
        const sx = srcCx + (vx * cos + vy * sin);
        const sy = srcCy + (-vx * sin + vy * cos);
        const ux = Math.floor((sx + pad) * sc);
        const uy = Math.floor((sy + pad) * sc);
        if (ux < 0 || ux >= cw || uy < 0 || uy >= ch) continue;
        const idx = cdata[uy * cw + ux];
        if (idx > 0) rawPx[dRow + dx] = pal[idx];
      }
    }
  } else {
    for (let dy = 0; dy < rawH; dy++) {
      const vy = (rawOy + dy + 0.5) - srcCy;
      const dRow = dy * rawW;
      for (let dx = 0; dx < rawW; dx++) {
        const vx = (rawOx + dx + 0.5) - srcCx;
        const sx = Math.floor(srcCx + (vx * cos + vy * sin));
        const sy = Math.floor(srcCy + (-vx * sin + vy * cos));
        if (sx < 0 || sx >= srcW || sy < 0 || sy >= srcH) continue;
        const hex = srcPixels[sy * srcW + sx];
        if (hex) rawPx[dRow + dx] = hex;
      }
    }
  }

  const cropped = cropRotatedBuffer(rawPx, rawW, rawH, rawOx, rawOy);
  cropped.cache = cache;
  return cropped;
}

/* Non-destructive Scale + Stretch + Flip + Rotate for pixel-art selections.
   Preserves exact palette colors (zero blurry anti-aliasing):
   - Uses crisp nearest-neighbor at exact right angles (0°, 90°, 180°, 270°) so edges stay razor-sharp.
   - Uses cached 8x Scale2x RotSprite (or fast nearest) at arbitrary angles combined with any scale/flip.
   Returns { pixels, w, h, offsetX, offsetY, cache } relative to the unrotated (dstW x dstH) box top-left. */
export function transformSpriteBuffer(srcPixels, srcW, srcH, opts = null, existingCache = null) {
  if (!srcPixels || srcW <= 0 || srcH <= 0) {
    return { pixels: [], w: 0, h: 0, offsetX: 0, offsetY: 0, cache: existingCache };
  }

  const dstW = Math.max(1, Math.round((opts && Number.isFinite(opts.dstW)) ? opts.dstW : srcW));
  const dstH = Math.max(1, Math.round((opts && Number.isFinite(opts.dstH)) ? opts.dstH : srcH));
  const angleDeg = (opts && Number.isFinite(opts.angleDeg)) ? opts.angleDeg : 0;
  const flipH = Boolean(opts && opts.flipH);
  const flipV = Boolean(opts && opts.flipV);
  const mode = (opts && opts.mode === 'nearest') ? 'nearest' : 'rotsprite';

  if (dstW === srcW && dstH === srcH && !flipH && !flipV) {
    return rotateSpriteBuffer(srcPixels, srcW, srcH, angleDeg, mode, existingCache);
  }

  const norm = ((Number(angleDeg) || 0) % 360 + 360) % 360;
  const nearInt = Math.round(norm);
  const isRightAngle = Math.abs(norm - nearInt) < 0.001 && (nearInt % 90 === 0);

  if (isRightAngle) {
    const scaled = new Array(dstW * dstH).fill(null);
    for (let dy = 0; dy < dstH; dy++) {
      const v = flipV ? (1 - (dy + 0.5) / dstH) : ((dy + 0.5) / dstH);
      const sy = Math.min(srcH - 1, Math.max(0, Math.floor(v * srcH)));
      const sRow = sy * srcW;
      const dRow = dy * dstW;
      for (let dx = 0; dx < dstW; dx++) {
        const u = flipH ? (1 - (dx + 0.5) / dstW) : ((dx + 0.5) / dstW);
        const sx = Math.min(srcW - 1, Math.max(0, Math.floor(u * srcW)));
        scaled[dRow + dx] = srcPixels[sRow + sx];
      }
    }

    const q = ((nearInt / 90) | 0) % 4;
    if (q === 0) {
      return { pixels: scaled, w: dstW, h: dstH, offsetX: 0, offsetY: 0, cache: existingCache };
    }
    if (q === 2) {
      const out = new Array(dstW * dstH).fill(null);
      for (let y = 0; y < dstH; y++) {
        for (let x = 0; x < dstW; x++) {
          out[(dstH - 1 - y) * dstW + (dstW - 1 - x)] = scaled[y * dstW + x];
        }
      }
      return { pixels: out, w: dstW, h: dstH, offsetX: 0, offsetY: 0, cache: existingCache };
    }
    const outW = dstH;
    const outH = dstW;
    const out = new Array(outW * outH).fill(null);
    const ox = Math.round((dstW - outW) * 0.5);
    const oy = Math.round((dstH - outH) * 0.5);
    if (q === 1) {
      for (let y = 0; y < dstH; y++) {
        for (let x = 0; x < dstW; x++) {
          out[x * outW + (dstH - 1 - y)] = scaled[y * dstW + x];
        }
      }
    } else {
      for (let y = 0; y < dstH; y++) {
        for (let x = 0; x < dstW; x++) {
          out[(dstW - 1 - x) * outW + y] = scaled[y * dstW + x];
        }
      }
    }
    return { pixels: out, w: outW, h: outH, offsetX: ox, offsetY: oy, cache: existingCache };
  }

  const rad = (norm * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dstCx = dstW * 0.5;
  const dstCy = dstH * 0.5;
  const invDstW = 1 / dstW;
  const invDstH = 1 / dstH;

  const rawW = Math.max(1, Math.ceil(Math.abs(dstW * cos) + Math.abs(dstH * sin)) + 2);
  const rawH = Math.max(1, Math.ceil(Math.abs(dstW * sin) + Math.abs(dstH * cos)) + 2);
  const rawOx = Math.floor(dstCx - rawW * 0.5);
  const rawOy = Math.floor(dstCy - rawH * 0.5);
  const rawPx = new Array(rawW * rawH).fill(null);

  let cache = existingCache;
  if (mode !== 'nearest') {
    if (!cache || cache.srcW !== srcW || cache.srcH !== srcH) {
      cache = buildRotSpriteCache(srcPixels, srcW, srcH);
    }
    const sc = cache.scale;
    const pad = cache.pad;
    const cw = cache.w;
    const ch = cache.h;
    const cdata = cache.data;
    const pal = cache.palette;

    for (let dy = 0; dy < rawH; dy++) {
      const vy = (rawOy + dy + 0.5) - dstCy;
      const dRow = dy * rawW;
      for (let dx = 0; dx < rawW; dx++) {
        const vx = (rawOx + dx + 0.5) - dstCx;
        const lx = vx * cos + vy * sin;
        const ly = -vx * sin + vy * cos;
        let u = lx * invDstW + 0.5;
        let v = ly * invDstH + 0.5;
        if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
        if (flipH) u = 1 - u;
        if (flipV) v = 1 - v;
        const sx = u * srcW;
        const sy = v * srcH;
        const ux = Math.floor((sx + pad) * sc);
        const uy = Math.floor((sy + pad) * sc);
        if (ux < 0 || ux >= cw || uy < 0 || uy >= ch) continue;
        const idx = cdata[uy * cw + ux];
        if (idx > 0) rawPx[dRow + dx] = pal[idx];
      }
    }
  } else {
    for (let dy = 0; dy < rawH; dy++) {
      const vy = (rawOy + dy + 0.5) - dstCy;
      const dRow = dy * rawW;
      for (let dx = 0; dx < rawW; dx++) {
        const vx = (rawOx + dx + 0.5) - dstCx;
        const lx = vx * cos + vy * sin;
        const ly = -vx * sin + vy * cos;
        let u = lx * invDstW + 0.5;
        let v = ly * invDstH + 0.5;
        if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
        if (flipH) u = 1 - u;
        if (flipV) v = 1 - v;
        const sx = Math.min(srcW - 1, Math.max(0, Math.floor(u * srcW)));
        const sy = Math.min(srcH - 1, Math.max(0, Math.floor(v * srcH)));
        const hex = srcPixels[sy * srcW + sx];
        if (hex) rawPx[dRow + dx] = hex;
      }
    }
  }

  const cropped = cropRotatedBuffer(rawPx, rawW, rawH, rawOx, rawOy);
  cropped.cache = cache;
  return cropped;
}

/* Map a transform handle ('scale-n', 'scale-nw', etc.) + box rotation angle to a directional CSS cursor class suffix. */
export function getResizeCursorClassForHandle(handleKind, angleDeg = 0) {
  const baseAngles = {
    'scale-e': 0,
    'scale-w': 0,
    'scale-se': 45,
    'scale-nw': 45,
    'scale-s': 90,
    'scale-n': 90,
    'scale-sw': 135,
    'scale-ne': 135
  };
  const base = baseAngles[handleKind];
  if (base === undefined) return null;
  const total = (((base + (Number(angleDeg) || 0)) % 180) + 180) % 180;
  const sector = Math.round(total / 45) % 4;
  if (sector === 0) return 'resize-ew';
  if (sector === 1) return 'resize-nwse';
  if (sector === 2) return 'resize-ns';
  return 'resize-nesw';
}
