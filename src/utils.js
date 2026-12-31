import { isGearType, STARTER_TILE_ID, TILE } from './constants.js';

/* =========================================================================
   UTILITY HELPERS
   ========================================================================= */
export function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

const UI_LABEL_KEEP_UPPER = new Set([
  'SFX', 'BGM', 'BPM', 'FPS', 'UI', 'HUD', 'PNG', 'GIF', 'WAV', 'URL', 'YT',
  'HP', 'FX', 'NPC', 'NPCS', '2D', '3D', 'NOT', 'AND', 'OR', 'ON', 'OFF',
  'REC', 'OCT', 'ST', 'HZ', 'MS', 'KB', 'PX', 'ID', 'CC0', 'OGA', 'OFL', 'SIL',
  '0-G', '1G', 'WASD', 'TAB', 'ESC', 'RMB', 'LMB', 'CTRL', 'ALT', 'DEL', 'IQ'
]);

const UI_LABEL_SMALL_WORDS = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'from', 'in', 'of', 'on', 'or', 'per', 'the', 'to', 'via', 'with']);

/* Format internal ALL-CAPS type/subtype/enum tokens into crisp Title Case for UI display */
export function formatUiLabel(raw) {
  if (raw == null) return '';
  const s = String(raw).trim();
  if (!s) return '';
  if (/[a-z]/.test(s)) return s; // Already mixed case — preserve author casing
  let wordIndex = 0;
  return s.replace(/[A-Z0-9]+(?:['’][A-Z]+)?/g, token => {
    const idx = wordIndex++;
    if (UI_LABEL_KEEP_UPPER.has(token)) return token;
    if (/^\d+[A-Z]+$/.test(token)) {
      if (/^\d+X$/.test(token)) return token.toLowerCase();
      return token.toLowerCase();
    }
    const low = token.toLowerCase();
    if (idx > 0 && UI_LABEL_SMALL_WORDS.has(low)) return low;
    return low.charAt(0).toUpperCase() + low.slice(1);
  });
}

/* Normalize wheel deltas into consistent CSS pixels across mouse wheels & laptop trackpads */
export function normalizeWheelDelta(e) {
  const scale = e.deltaMode === 1 ? 32 : (e.deltaMode === 2 ? 400 : 1);
  return {
    dx: (Number(e.deltaX) || 0) * scale,
    dy: (Number(e.deltaY) || 0) * scale
  };
}

/* Smooth discrete wheel stepper: fires 1 crisp notch per mouse wheel click while
   accumulating tiny laptop trackpad ticks cleanly so zoom & brush size never fly out of control. */
export function createWheelStepper(thresholdPx = 44) {
  let acc = 0;
  let lastTs = 0;
  return function stepFromEvent(e) {
    const now = performance.now();
    const { dy } = normalizeWheelDelta(e);
    if (Math.abs(dy) < 0.01) return 0;
    if (now - lastTs > 220 || (acc !== 0 && Math.sign(dy) !== Math.sign(acc))) {
      acc = 0;
    }
    lastTs = now;
    if (Math.abs(dy) >= 80 && Math.abs(acc) < 1) {
      return dy < 0 ? 1 : -1;
    }
    acc += dy;
    if (Math.abs(acc) >= thresholdPx) {
      const steps = clamp(Math.trunc(acc / thresholdPx), -2, 2);
      acc -= steps * thresholdPx;
      return -steps;
    }
    return 0;
  };
}

/* Fast cached parser for 'tx,ty' sparse-grid keys (eliminates per-frame slice + parseInt churn) */
const _parsedTileKeyCache = new Map();
export function parseTileKey(key) {
  let hit = _parsedTileKeyCache.get(key);
  if (hit !== undefined) return hit;
  const sep = key.indexOf(',');
  if (sep <= 0) return null;
  const tx = parseInt(key.slice(0, sep), 10);
  const ty = parseInt(key.slice(sep + 1), 10);
  if (!Number.isFinite(tx) || !Number.isFinite(ty)) return null;
  hit = { tx, ty };
  if (_parsedTileKeyCache.size > 32768) _parsedTileKeyCache.clear();
  _parsedTileKeyCache.set(key, hit);
  return hit;
}

export function normalizeHex(str) {
  if (typeof str !== 'string') return null;
  let s = str.trim();
  if (!s.startsWith('#')) s = '#' + s;
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
  if (/^#[0-9a-fA-F]{8}$/.test(s)) {
    const low = s.toLowerCase();
    return low.endsWith('ff') ? low.slice(0, 7) : low;
  }
  if (/^#[0-9a-fA-F]{3}$/.test(s)) {
    return ('#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toLowerCase();
  }
  if (/^#[0-9a-fA-F]{4}$/.test(s)) {
    const a = (s[4] + s[4]).toLowerCase();
    const rgb = ('#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toLowerCase();
    return a === 'ff' ? rgb : (rgb + a);
  }
  return null;
}

export function stripHexAlpha(hex) {
  const norm = normalizeHex(hex);
  return norm ? norm.slice(0, 7) : null;
}

export function getHexAlpha(hex) {
  const norm = normalizeHex(hex);
  if (!norm) return 1;
  return norm.length === 9 ? parseInt(norm.slice(7, 9), 16) / 255 : 1;
}

export function withHexAlpha(hex, alpha = 1) {
  const rgb = stripHexAlpha(hex);
  if (!rgb) return null;
  const aByte = clamp(Math.round(clamp(alpha, 0, 1) * 255), 0, 255);
  if (aByte >= 255) return rgb;
  return rgb + aByte.toString(16).padStart(2, '0');
}

export function rgbToHex(r, g, b) {
  return '#' + [r, g, b].map(v => clamp(v | 0, 0, 255).toString(16).padStart(2, '0')).join('');
}

export function rgbaToHex(r, g, b, a = 1) {
  const base = rgbToHex(r, g, b);
  const aByte = clamp(Math.round(clamp(a, 0, 1) * 255), 0, 255);
  if (aByte >= 255) return base;
  return base + aByte.toString(16).padStart(2, '0');
}

const _hexRgbCache = new Map();
export function hexToRgb(hex) {
  if (typeof hex === 'string') {
    const hit = _hexRgbCache.get(hex);
    if (hit) return hit;
  }
  const norm = normalizeHex(hex) || '#f28c38';
  const hitNorm = _hexRgbCache.get(norm);
  if (hitNorm) {
    if (typeof hex === 'string' && _hexRgbCache.size < 2048) _hexRgbCache.set(hex, hitNorm);
    return hitNorm;
  }
  const res = {
    r: parseInt(norm.slice(1, 3), 16),
    g: parseInt(norm.slice(3, 5), 16),
    b: parseInt(norm.slice(5, 7), 16),
    a: norm.length === 9 ? parseInt(norm.slice(7, 9), 16) / 255 : 1
  };
  if (_hexRgbCache.size >= 2048) _hexRgbCache.clear();
  _hexRgbCache.set(norm, res);
  if (typeof hex === 'string' && hex !== norm) _hexRgbCache.set(hex, res);
  return res;
}

export function hsvToRgb(h, s, v) {
  const hh = ((h % 360) + 360) % 360;
  const c = v * s;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = v - c;
  let r = 0, g = 0, b = 0;
  if (hh < 60) { r = c; g = x; }
  else if (hh < 120) { r = x; g = c; }
  else if (hh < 180) { g = c; b = x; }
  else if (hh < 240) { g = x; b = c; }
  else if (hh < 300) { r = x; b = c; }
  else { r = c; b = x; }
  return {
    r: Math.round((r + m) * 255),
    g: Math.round((g + m) * 255),
    b: Math.round((b + m) * 255)
  };
}

export function rgbToHsv(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === rn) h = 60 * (((gn - bn) / d) % 6);
    else if (max === gn) h = 60 * ((bn - rn) / d + 2);
    else h = 60 * ((rn - gn) / d + 4);
  }
  if (h < 0) h += 360;
  const s = max === 0 ? 0 : d / max;
  return { h, s, v: max };
}

export function createEmptyPixels(size) {
  return new Array(size * size).fill(null);
}

export function hasAnyPixel(pixels) {
  for (let i = 0; i < pixels.length; i++) {
    if (pixels[i]) return true;
  }
  return false;
}

/* Shift a square pixel buffer by integer (dx, dy) without wrapping */
export function shiftPixelBuffer(src, size, dx, dy) {
  const out = createEmptyPixels(size);
  if (!Array.isArray(src) || src.length !== size * size) return out;
  const sdx = Math.round(dx || 0);
  const sdy = Math.round(dy || 0);
  if (sdx === 0 && sdy === 0) return src.slice();
  for (let y = 0; y < size; y++) {
    const ny = y + sdy;
    if (ny < 0 || ny >= size) continue;
    const srcRow = y * size;
    const dstRow = ny * size;
    for (let x = 0; x < size; x++) {
      const nx = x + sdx;
      if (nx < 0 || nx >= size) continue;
      out[dstRow + nx] = src[srcRow + x] || null;
    }
  }
  return out;
}

/* Auto-Follow face/head tracker for animated STAND idles + OVERLAY Blink/Talk cels.
   Computes the exact integer pixel shift (dx, dy) of the face region around the overlay
   on each STAND[k] frame relative to STAND[0], so blinking eyes & talking mouths ride
   bobbing/breathing/swaying animated idles in exact pixel lockstep. */
export function computeOverlayFollowOffsets(standFrames, overlayFrames, size) {
  const count = Array.isArray(standFrames) ? standFrames.length : 0;
  if (count <= 1 || !Number.isFinite(size) || size <= 0) {
    return [{ dx: 0, dy: 0 }];
  }
  const s = Math.round(size);
  const len = s * s;
  const ref = standFrames[0];
  const zeroList = Array.from({ length: count }, () => ({ dx: 0, dy: 0 }));
  if (!Array.isArray(ref) || ref.length !== len) return zeroList;

  // 1. Anchor patch around the overlay's own pixels (eyes for BLINK, mouth for TALK)
  let minX = s;
  let minY = s;
  let maxX = -1;
  let maxY = -1;
  if (Array.isArray(overlayFrames)) {
    for (let fi = 0; fi < overlayFrames.length; fi++) {
      const fr = overlayFrames[fi];
      if (!Array.isArray(fr) || fr.length !== len) continue;
      for (let y = 0; y < s; y++) {
        const row = y * s;
        for (let x = 0; x < s; x++) {
          if (fr[row + x]) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
    }
  }

  // Fallback when overlay is blank: anchor to upper half (head region) of STAND[0]
  if (maxX < minX) {
    for (let y = 0; y < s; y++) {
      const row = y * s;
      for (let x = 0; x < s; x++) {
        if (ref[row + x]) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < minX) return zeroList;
    maxY = minY + Math.max(4, Math.floor((maxY - minY) * 0.52));
  }

  const PAD = 4;
  const px0 = clamp(minX - PAD, 0, s - 1);
  const py0 = clamp(minY - PAD, 0, s - 1);
  const px1 = clamp(maxX + PAD, 0, s - 1);
  const py1 = clamp(maxY + PAD, 0, s - 1);

  const patchPts = [];
  let opaqueCount = 0;
  for (let y = py0; y <= py1; y++) {
    const row = y * s;
    for (let x = px0; x <= px1; x++) {
      const hex = ref[row + x] || null;
      if (hex) {
        const rgb = hexToRgb(hex);
        patchPts.push({ x, y, hex, r: rgb.r, g: rgb.g, b: rgb.b });
        opaqueCount++;
      } else {
        patchPts.push({ x, y, hex: null, r: 0, g: 0, b: 0 });
      }
    }
  }
  if (opaqueCount === 0) return zeroList;

  const SEARCH = 4;
  const out = [{ dx: 0, dy: 0 }];
  const rgbCache = new Map();
  const getRgb = hex => {
    let v = rgbCache.get(hex);
    if (!v) {
      v = hexToRgb(hex);
      rgbCache.set(hex, v);
    }
    return v;
  };

  for (let fi = 1; fi < count; fi++) {
    const cur = standFrames[fi];
    if (!Array.isArray(cur) || cur.length !== len) {
      out.push({ dx: 0, dy: 0 });
      continue;
    }

    let bestDx = 0;
    let bestDy = 0;
    let bestScore = -1e9;
    let bestMatchedOpaque = 0;
    let zeroScore = -1e9;

    for (let dy = -SEARCH; dy <= SEARCH; dy++) {
      for (let dx = -SEARCH; dx <= SEARCH; dx++) {
        let score = -0.08 * (dx * dx + dy * dy);
        let matchedOpaque = 0;

        for (let pi = 0; pi < patchPts.length; pi++) {
          const pt = patchPts[pi];
          const nx = pt.x + dx;
          const ny = pt.y + dy;
          const curHex = (nx >= 0 && nx < s && ny >= 0 && ny < s) ? (cur[ny * s + nx] || null) : null;

          if (pt.hex) {
            if (!curHex) {
              score -= 3;
            } else if (curHex === pt.hex) {
              score += 4;
              matchedOpaque++;
            } else {
              const c = getRgb(curHex);
              if (Math.abs(c.r - pt.r) + Math.abs(c.g - pt.g) + Math.abs(c.b - pt.b) <= 45) {
                score += 2;
                matchedOpaque++;
              } else {
                score -= 2;
              }
            }
          } else {
            if (!curHex) score += 1;
            else score -= 3;
          }
        }

        if (dx === 0 && dy === 0) zeroScore = score;
        if (score > bestScore) {
          bestScore = score;
          bestDx = dx;
          bestDy = dy;
          bestMatchedOpaque = matchedOpaque;
        }
      }
    }

    if (
      (bestDx !== 0 || bestDy !== 0) &&
      bestScore >= zeroScore + 2 &&
      bestMatchedOpaque >= opaqueCount * 0.52
    ) {
      out.push({ dx: bestDx, dy: bestDy });
    } else {
      out.push({ dx: 0, dy: 0 });
    }
  }

  return out;
}

/* Clean sequential naming for new items & duplicates (e.g. ROCK -> ROCK 2 -> ROCK 3) */
export function generateUniqueName(baseName, existingNames, maxLen, startFromOne = false) {
  const used = new Set(existingNames.map(n => String(n || '').trim().toUpperCase()));
  const clean = String(baseName || 'SPRITE').trim().toUpperCase();
  let root = clean.replace(/\s+COPY(?:\s+\d+)?$/i, '').trim();
  const numMatch = root.match(/^(.*?)\s+(\d+)$/);
  let nextNum = startFromOne ? 1 : 2;
  if (numMatch && numMatch[1].trim()) {
    root = numMatch[1].trim();
    nextNum = startFromOne ? 1 : (parseInt(numMatch[2], 10) + 1);
  }
  if (!root) root = 'SPRITE';
  let n = Math.max(startFromOne ? 1 : 2, nextNum);
  while (n < 9999) {
    const suffix = ' ' + n;
    const trimmedRoot = root.slice(0, Math.max(1, maxLen - suffix.length)).trimEnd();
    const candidate = (trimmedRoot + suffix).slice(0, maxLen);
    if (!used.has(candidate)) return candidate;
    n++;
  }
  return root.slice(0, maxLen);
}

export function getSpriteStateFps(sp, stateName) {
  if (sp && sp.stateFps && Number.isFinite(sp.stateFps[stateName])) {
    return clamp(Math.round(sp.stateFps[stateName]), 1, 24);
  }
  return clamp(Math.round((sp && sp.fps) || 6), 1, 24);
}


export function pixelsToCanvas(pixels, size) {
  const s = Math.max(1, Math.round(Number(size) || 1));
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  if (!pixels || !pixels.length) return c;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.imageSmoothingEnabled = false;
  const len = pixels.length;
  for (let y = 0; y < s; y++) {
    const row = y * s;
    if (row >= len) break;
    for (let x = 0; x < s; x++) {
      const hex = pixels[row + x];
      if (hex) {
        ctx.fillStyle = hex;
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
  return c;
}

export function downloadCanvasAsPng(canvas, filename = 'sprite.png') {
  if (!canvas || canvas.width <= 0 || canvas.height <= 0) return false;
  const safeFile = String(filename || 'sprite.png');
  const triggerLink = (href, revokeAfter = false) => {
    const a = document.createElement('a');
    a.href = href;
    a.download = safeFile;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      try { a.remove(); } catch (_) {}
      if (revokeAfter) {
        try { URL.revokeObjectURL(href); } catch (_) {}
      }
    }, 2500);
  };
  try {
    // Synchronous Blob creation preserves browser user-gesture token (Firefox/Safari) while avoiding data-URI limits
    const dataUrl = canvas.toDataURL('image/png');
    const comma = dataUrl.indexOf(',');
    if (comma > 0) {
      const bin = atob(dataUrl.slice(comma + 1));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: 'image/png' });
      const url = URL.createObjectURL(blob);
      triggerLink(url, true);
      return true;
    }
    triggerLink(dataUrl, false);
    return true;
  } catch (_) {
    try {
      if (typeof canvas.toBlob === 'function') {
        canvas.toBlob(blob => {
          if (blob) triggerLink(URL.createObjectURL(blob), true);
        }, 'image/png');
        return true;
      }
    } catch (_) {}
    return false;
  }
}

export function layerForType(type, subType, opts = null) {
  if (isGearType(type)) return null;
  if (type === 'BACK') return 'bg';
  if (type === 'LIGHT' || type === 'ENVIRONMENT' || type === 'PLACES' || type === 'FARBACK') return 'bg';
  if (type === 'THING') {
    if (subType === 'IN FRONT') return 'fg';
    if (opts && opts.inFront) return 'fg';
    return 'bg';
  }
  if (type === 'BIG_THING') {
    if (subType === 'BACK + FRONT') return 'bg';
    if (subType === 'FRONT 2X2') return 'fg';
    if (opts && opts.placement === 'IN FRONT') return 'fg';
    return 'bg';
  }
  return 'main';
}

/* =========================================================================
   8-STATE TILE ORIENTATION (D4: 0/90/180/270 CW, THEN FLIP + CCW 0/-90/-180/-270)
   ========================================================================= */
export function normalizeOrient(o) {
  const n = Number(o);
  if (!Number.isFinite(n)) return 0;
  return (Math.round(n) & 7);
}

export function nextBrushOrient(o) {
  return (normalizeOrient(o) + 1) & 7;
}

export function orientToTransform(orient) {
  const o = normalizeOrient(orient);
  const flip = o >= 4;
  // Normal side (0..3): rotates CW 0, 90, 180, 270
  // Flipped side (4..7): rotates CCW 0, -90 (270), -180 (180), -270 (90)
  const rot = o < 4 ? o : ((8 - o) & 3);
  return { flip, rot };
}

export function orientToAnimAngle(orient) {
  const o = normalizeOrient(orient);
  const halfPi = Math.PI * 0.5;
  if (o === 0) return 0;
  if (o <= 4) return o * halfPi;
  return (8 - o) * halfPi;
}

export function transformOrientVec(vx, vy, orient) {
  const { flip, rot } = orientToTransform(orient);
  const fx = flip ? -vx : vx;
  if (rot === 1) return { x: -vy, y: fx };
  if (rot === 2) return { x: -fx, y: -vy };
  if (rot === 3) return { x: vy, y: -fx };
  return { x: fx, y: vy };
}

const ORIENT_LABELS = [
  '0 DEG',
  '90 DEG',
  '180 DEG',
  '270 DEG',
  'FLIP 0 DEG',
  'FLIP -90 DEG',
  'FLIP -180 DEG',
  'FLIP -270 DEG'
];

export function orientLabel(orient) {
  return ORIENT_LABELS[normalizeOrient(orient)] || '0 DEG';
}

/* =========================================================================
   RHYTHMIC DEADLY EMERGING & DEADLY MOVING HAZARD TIMING HELPERS
   Shared across physics, world solidity, world renderer, and editor preview.
   ========================================================================= */
const EMERGE_SPEED_TIMINGS = {
  SLOW:   { hidden: 1.55, shake: 0.45, emerge: 0.22, hold: 1.28, retract: 0.30 },
  NORMAL: { hidden: 1.00, shake: 0.34, emerge: 0.16, hold: 0.86, retract: 0.24 },
  FAST:   { hidden: 0.60, shake: 0.24, emerge: 0.12, hold: 0.56, retract: 0.18 }
};

export function evalEmergingHazard(tx, ty, harmOpts, orient, t, usePhaseOffset = true) {
  const opts = harmOpts || {};
  const cfg = EMERGE_SPEED_TIMINGS[opts.speed] || EMERGE_SPEED_TIMINGS.NORMAL;
  const total = cfg.hidden + cfg.shake + cfg.emerge + cfg.hold + cfg.retract;
  const offset = usePhaseOffset ? ((((tx * 13 + ty * 7) % 11) + 11) % 11) * 0.17 : 0;
  const cyc = (((t + offset) % total) + total) % total;

  let bx = 0;
  let by = -1;
  if (opts.emergeDir === 'DOWN') { bx = 0; by = 1; }
  else if (opts.emergeDir === 'LEFT') { bx = -1; by = 0; }
  else if (opts.emergeDir === 'RIGHT') { bx = 1; by = 0; }
  const dir = transformOrientVec(bx, by, orient || 0);

  const t1 = cfg.hidden + cfg.shake;
  const t2 = t1 + cfg.emerge;
  const t3 = t2 + cfg.hold;

  let phase = 'hidden';
  let amount = 0;
  let shakeX = 0;
  let shakeY = 0;

  if (cyc < cfg.hidden) {
    phase = 'hidden';
    amount = 0;
  } else if (cyc < t1) {
    phase = 'shake';
    const p = (cyc - cfg.hidden) / cfg.shake;
    amount = 0.08 + p * 0.08;
    const jitter = Math.sin(t * 58 + (usePhaseOffset ? tx * 3.1 + ty * 1.7 : 0)) * (0.9 + p * 0.7);
    shakeX = dir.y !== 0 ? jitter : 0;
    shakeY = dir.x !== 0 ? jitter : 0;
  } else if (cyc < t2) {
    phase = 'emerge';
    const p = (cyc - t1) / cfg.emerge;
    amount = clamp(1 - Math.pow(1 - p, 3), 0, 1);
  } else if (cyc < t3) {
    phase = 'hold';
    amount = 1;
  } else {
    phase = 'retract';
    const p = (cyc - t3) / cfg.retract;
    amount = clamp(1 - p * p, 0, 1);
  }

  const active = amount >= 0.42;
  const solidActive = Boolean(opts.solid) && active;
  return { phase, amount, active, solidActive, shakeX, shakeY, dirX: dir.x, dirY: dir.y };
}

export function getDeadlyMovingParams(harmOpts) {
  const spd = (harmOpts && harmOpts.speed) || 'NORMAL';
  if (spd === 'SLOW') return { freq: 0.95, span: TILE * 2.5 };
  if (spd === 'FAST') return { freq: 2.65, span: TILE * 3.0 };
  return { freq: 1.65, span: TILE * 2.75 };
}

/* =========================================================================
   INTERNAL BUILT-IN STARTER BLOCK CANVAS (NOT IN SAVED SPRITES DOCK)
   Dark slate #22262f, crisp 1px #353b49 top bevel, subtle #16181e border.
   ========================================================================= */
export const starterTileCanvas = (() => {
  const c = document.createElement('canvas');
  c.width = TILE;
  c.height = TILE;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#22262f';
  ctx.fillRect(0, 0, TILE, TILE);
  ctx.fillStyle = '#16181e';
  ctx.fillRect(0, 0, TILE, 1);
  ctx.fillRect(0, TILE - 1, TILE, 1);
  ctx.fillRect(0, 0, 1, TILE);
  ctx.fillRect(TILE - 1, 0, 1, TILE);
  ctx.fillStyle = '#353b49';
  ctx.fillRect(1, 1, TILE - 2, 1);
  return c;
})();

function makeCameraGadgetCanvas(isMovie) {
  const c = document.createElement('canvas');
  c.width = TILE;
  c.height = TILE;
  const ctx = c.getContext('2d');
  const accent = isMovie ? '#f28c38' : '#58d4ff';
  const accentLit = isMovie ? '#ffd28a' : '#b2ecff';
  // Gadget backing badge
  ctx.fillStyle = 'rgba(13, 17, 25, 0.90)';
  ctx.fillRect(1, 1, TILE - 2, TILE - 2);
  ctx.fillStyle = accent;
  ctx.fillRect(1, 1, 3, 1); ctx.fillRect(1, 1, 1, 3);
  ctx.fillRect(TILE - 4, 1, 3, 1); ctx.fillRect(TILE - 2, 1, 1, 3);
  ctx.fillRect(1, TILE - 2, 3, 1); ctx.fillRect(1, TILE - 4, 1, 3);
  ctx.fillRect(TILE - 4, TILE - 2, 3, 1); ctx.fillRect(TILE - 2, TILE - 4, 1, 3);
  // Twin film reels
  ctx.fillStyle = '#8b99b2';
  ctx.fillRect(3, 3, 4, 4);
  ctx.fillRect(8, 3, 4, 4);
  ctx.fillStyle = '#d8e3f2';
  ctx.fillRect(4, 3, 2, 1);
  ctx.fillRect(9, 3, 2, 1);
  ctx.fillStyle = '#141821';
  ctx.fillRect(4, 4, 2, 2);
  ctx.fillRect(9, 4, 2, 2);
  // Camera body
  ctx.fillStyle = '#cad6e8';
  ctx.fillRect(3, 8, 9, 7);
  ctx.fillStyle = '#7c8ba4';
  ctx.fillRect(3, 13, 9, 2);
  ctx.fillStyle = '#1b2230';
  ctx.fillRect(5, 10, 4, 3);
  ctx.fillStyle = accentLit;
  ctx.fillRect(6, 11, 2, 1);
  // REC status pip
  ctx.fillStyle = isMovie ? '#ff5c6c' : '#66f2a8';
  ctx.fillRect(10, 9, 1, 1);
  // Lens hood
  ctx.fillStyle = accent;
  ctx.fillRect(12, 9, 2, 5);
  ctx.fillRect(14, 8, 2, 7);
  ctx.fillStyle = accentLit;
  ctx.fillRect(15, 9, 1, 2);
  return c;
}

const _gameCamCanvas = makeCameraGadgetCanvas(false);
const _movieCamCanvas = makeCameraGadgetCanvas(true);

export function getCameraGadgetCanvas(isMovie = false) {
  return isMovie ? _movieCamCanvas : _gameCamCanvas;
}

export function spriteHasCustomPixels(sp) {
  if (!sp || !Array.isArray(sp.frames) || sp.frames.length === 0) return false;
  for (let i = 0; i < sp.frames.length; i++) {
    const f = sp.frames[i];
    if (Array.isArray(f)) {
      if (f.some(Boolean)) return true;
    } else if (f && Array.isArray(f.p) && f.p.length > 0) {
      return true;
    }
  }
  return false;
}

/* =========================================================================
   DOMINANT BLOCK COLOR ANALYSIS FOR WORLD FX (SPLASHES, DELETION, DEBRIS, DUST)
   Quantizes pixel RGB into 16-step buckets so shaded art beats thin outlines.
   ========================================================================= */
export function buildFxColorsFromRgb(r, g, b, secondaryHex = null) {
  const cr = clamp(Math.round(r), 0, 255);
  const cg = clamp(Math.round(g), 0, 255);
  const cb = clamp(Math.round(b), 0, 255);
  const mixW = (c, amt) => Math.round(c + (255 - c) * amt);
  const mixB = (c, amt) => Math.round(c * (1 - amt));
  const main = rgbToHex(cr, cg, cb);
  const light = rgbToHex(mixW(cr, 0.34), mixW(cg, 0.34), mixW(cb, 0.34));
  const bright = rgbToHex(mixW(cr, 0.64), mixW(cg, 0.64), mixW(cb, 0.64));
  const dark = rgbToHex(mixB(cr, 0.24), mixB(cg, 0.24), mixB(cb, 0.24));
  return {
    main,
    light,
    bright,
    dark,
    secondary: secondaryHex || light,
    rgb: { r: cr, g: cg, b: cb }
  };
}

export const STARTER_FX_COLORS = Object.freeze(buildFxColorsFromRgb(53, 59, 73, '#474f61'));

export function computePixelsDominantColors(pixels, fallbackHex = null) {
  const buckets = new Map();
  if (Array.isArray(pixels)) {
    for (let i = 0; i < pixels.length; i++) {
      const hex = pixels[i];
      if (!hex) continue;
      const rgb = hexToRgb(hex);
      if (rgb.a < 0.15) continue;
      const key = ((rgb.r >> 4) << 8) | ((rgb.g >> 4) << 4) | (rgb.b >> 4);
      let b = buckets.get(key);
      if (!b) {
        b = { count: 0, rSum: 0, gSum: 0, bSum: 0, exact: new Map() };
        buckets.set(key, b);
      }
      b.count++;
      b.rSum += rgb.r;
      b.gSum += rgb.g;
      b.bSum += rgb.b;
      const solidHex = rgbToHex(rgb.r, rgb.g, rgb.b);
      b.exact.set(solidHex, (b.exact.get(solidHex) || 0) + 1);
    }
  }

  if (buckets.size === 0) {
    if (!fallbackHex) return null;
    const fb = hexToRgb(fallbackHex);
    return buildFxColorsFromRgb(fb.r, fb.g, fb.b);
  }

  const ranked = Array.from(buckets.values()).sort((a, b) => b.count - a.count);
  const pickRep = bucket => {
    let bestHex = null;
    let bestCount = -1;
    for (const [h, c] of bucket.exact.entries()) {
      if (c > bestCount) {
        bestCount = c;
        bestHex = h;
      }
    }
    return bestHex ? hexToRgb(bestHex) : {
      r: Math.round(bucket.rSum / bucket.count),
      g: Math.round(bucket.gSum / bucket.count),
      b: Math.round(bucket.bSum / bucket.count)
    };
  };

  const dom = pickRep(ranked[0]);
  let secondaryHex = null;
  for (let i = 1; i < ranked.length; i++) {
    if (ranked[i].count < Math.max(2, ranked[0].count * 0.08)) break;
    const cand = pickRep(ranked[i]);
    const dist = Math.hypot(cand.r - dom.r, cand.g - dom.g, cand.b - dom.b);
    if (dist >= 34) {
      secondaryHex = rgbToHex(cand.r, cand.g, cand.b);
      break;
    }
  }

  return buildFxColorsFromRgb(dom.r, dom.g, dom.b, secondaryHex);
}

export function getTileFxColors(tileOrSprite, fallbackHex = '#8a94a8') {
  if (!tileOrSprite) {
    const fb = hexToRgb(fallbackHex);
    return buildFxColorsFromRgb(fb.r, fb.g, fb.b);
  }
  if (tileOrSprite === STARTER_TILE_ID || tileOrSprite.id === STARTER_TILE_ID) {
    return STARTER_FX_COLORS;
  }
  const sp = tileOrSprite.sp || tileOrSprite.sprite || tileOrSprite;
  if (sp && sp._fxColors) return sp._fxColors;
  const fb = hexToRgb(fallbackHex);
  return buildFxColorsFromRgb(fb.r, fb.g, fb.b);
}

/* Deterministic spatial phase seed from a 'tx,ty' key so adjacent tiles twinkle/animate independently */
export function seedFromTileKey(key) {
  if (!key) return 0;
  const pt = parseTileKey(key);
  if (pt) return pt.tx * 12.9898 + pt.ty * 78.233;
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
  return (h & 4095) * 0.137;
}

/* Smooth camera-driven glimmer fade (0..1) for CHANGING (SPARKLING):
   Cell 1 always renders solidly underneath while Cell 2 smoothly fades in and out on top of Cell 1
   as the camera moves - like specular sheen catching crystals, foil, gold, or shimmering water
   (calm & steady when the camera is still, rolling smoothly across tiles as you move). */
export function evalSparklingFadeAlpha(camX = 0, camY = 0, seed = 0, fps = 6) {
  const s = Number(seed) || 0;
  // FPS controls sheen wave speed vs camera travel (at default 6 FPS -> ~36 world px full cycle)
  const freq = clamp((Number(fps) || 6) / 6, 0.25, 3.0) * 0.14;
  const rawAng = Math.sin(s * 12.9898 + 1.37) * 43758.5453;
  const ang = (rawAng - Math.floor(rawAng)) * Math.PI * 2;
  // Blend diagonal view projection with per-tile facet angle so neighboring tiles shimmer organically
  const projX = Math.cos(ang) * 0.65 + 0.62;
  const projY = Math.sin(ang) * 0.65 + 0.45;
  const phase = ((Number(camX) || 0) * projX + (Number(camY) || 0) * projY) * freq + s * 2.13;
  const w1 = 0.5 + 0.5 * Math.sin(phase);
  const w2 = 0.5 + 0.5 * Math.sin(phase * 1.73 + s * 1.9);
  const blend = w1 * 0.72 + w2 * 0.28;
  return blend * blend * (3 - 2 * blend);
}

/* Organic, varied timing resolver for CHANGING (LIVELY THING):
   Alternates between Cell 1 and Cell 2 with varied, natural timing for ambient scenery. */
export function evalLivelyFrameIndex(frameCount, tSec, fps = 6, seed = 0) {
  const len = Math.max(1, Math.floor(frameCount) || 1);
  if (len <= 1) return 0;
  const speed = clamp((Number(fps) || 6) / 6, 0.25, 3.0);
  const t = (Number(tSec) || 0) * speed;
  const s = Number(seed) || 0;
  const bucket = Math.floor(t * 1.45 + Math.sin(t * 0.53 + s * 0.37) * 0.65 + s * 0.19);
  const raw = Math.sin(bucket * 127.1 + s * 311.7) * 43758.5453;
  const h = raw - Math.floor(raw);
  const wave = 0.5 + 0.5 * Math.sin(t * 1.15 + s * 1.3 + Math.cos(t * 0.41 + s * 0.7) * 1.6);
  const active = (h * 0.62 + wave * 0.38) > 0.54;
  return active ? 1 : 0;
}

/* =========================================================================
   CONTINUOUS PROXIMITY LIGHT BLENDING (ZERO FLICKER / ZERO HARD SNAPS)
   ========================================================================= */
export function evalLightProximityWeights(tx, ty, refX, refY, coreR, maxR, fade = 1) {
  if (fade <= 0.002) return null;
  const wx = tx * TILE + TILE * 0.5;
  const wy = ty * TILE + TILE * 0.5;
  const dist = Math.hypot(wx - refX, wy - refY);
  if (dist >= maxR) return null;
  let prox = 1;
  if (dist > coreR) {
    const t = 1 - (dist - coreR) / Math.max(1, maxR - coreR);
    prox = t * t * (3 - 2 * t);
  }
  const w = prox * fade;
  if (w <= 0.002) return null;
  // C-infinity smooth distance-focused color weight:
  // - Reaches 0 continuously at dist == maxR so entering/exiting a light's radius never snaps or flickers
  // - Keeps each light's color clean inside its own zone while smoothly crossfading between neighbor colors
  const radial = clamp(1 - dist / maxR, 0, 1);
  const cw = w * (0.04 + Math.pow(radial, 2.5));
  return { dist, prox, w, cw };
}

export function createLightBlendBucket() {
  return {
    wSum: 0,
    sources: new Map()
  };
}

export function resetLightBlendBucket(bucket) {
  bucket.wSum = 0;
  if (bucket.sources.size > 0) bucket.sources.clear();
  return bucket;
}

/* Accumulates a light into a blend bucket:
   - Sums coverage `wSum` (clamped 0..1 on resolve) so repeating the same light up to
     coreR + maxR tiles apart keeps 100% seamless brightness with zero dip or flicker.
   - Deduplicates color weight `cw` per unique sprite ID (max(cw)) so a cluster of copies in one
     zone never overpowers a single neighbor light of another color, keeping transitions centered. */
export function addLightBlendSample(bucket, sourceId, rgb, w, cw, extraA = 0, extraB = 0) {
  bucket.wSum += w;
  const key = sourceId || `${rgb.r},${rgb.g},${rgb.b}`;
  const prev = bucket.sources.get(key);
  if (!prev) {
    bucket.sources.set(key, { r: rgb.r, g: rgb.g, b: rgb.b, cw, extraA, extraB });
  } else if (cw > prev.cw) {
    prev.cw = cw;
    prev.r = rgb.r;
    prev.g = rgb.g;
    prev.b = rgb.b;
    prev.extraA = extraA;
    prev.extraB = extraB;
  }
}

export function resolveLightBlendBucket(bucket) {
  if (!bucket || bucket.wSum <= 0.002 || bucket.sources.size === 0) return null;
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let extraASum = 0;
  let extraBSum = 0;
  let cwSum = 0;
  for (const s of bucket.sources.values()) {
    rSum += s.r * s.cw;
    gSum += s.g * s.cw;
    bSum += s.b * s.cw;
    extraASum += s.extraA * s.cw;
    extraBSum += s.extraB * s.cw;
    cwSum += s.cw;
  }
  if (cwSum <= 1e-6) return null;
  return {
    r: Math.round(rSum / cwSum),
    g: Math.round(gSum / cwSum),
    b: Math.round(bSum / cwSum),
    strength: clamp(bucket.wSum, 0, 1),
    extraA: extraASum / cwSum,
    extraB: extraBSum / cwSum
  };
}
