import { SFX } from './audio.js';
import {
  AUTOTILE_16_SLOTS,
  AUTOTILE_MASK_TO_INDEX,
  MAX_TILESETS,
  MAX_TILESET_SLOTS,
  sanitizeTileset,
  sanitizeTilesetsList,
  TILE
} from './constants.js';
import { showToast } from './dom.js';
import { canEditWorldNow } from './integrity.js';
import { camera, getActiveWorld, getSpriteById, state } from './state.js';
import { downloadCanvasAsPng, layerForType, normalizeOrient, orientToTransform } from './utils.js';
import {
  beginWorldBatch,
  commitWorldBatch,
  getTileMeta,
  placeTileAt,
  tileKey
} from './world.js';

export { AUTOTILE_16_SLOTS, MAX_TILESETS, MAX_TILESET_SLOTS, sanitizeTileset, sanitizeTilesetsList };

/* =========================================================================
   ASEPRITE / GAMEMAKER-STYLE TILESETS & LIVE 4-BIT AUTO-TILE BRUSH
   Cardinal neighbor bitmask: N = 1, E = 2, S = 4, W = 8 (16 exact combinations).
   Works seamlessly with partial sets (e.g., 3 tiles, 9-tile 3x3 box, or full 16)
   via horizontal mirror symmetry + top-exposure-preserving closest-mask fallback.
   ========================================================================= */
const CARDINAL_DIRS = [
  { dx: 0, dy: -1, bit: 1 }, // N
  { dx: 1, dy: 0,  bit: 2 }, // E
  { dx: 0, dy: 1,  bit: 4 }, // S
  { dx: -1, dy: 0, bit: 8 }  // W
];

export function getTilesetById(id) {
  if (!id || !Array.isArray(state.tilesets)) return null;
  for (let i = 0; i < state.tilesets.length; i++) {
    if (state.tilesets[i] && state.tilesets[i].id === id) return state.tilesets[i];
  }
  return null;
}

export function nextDefaultTilesetName() {
  const used = new Set((state.tilesets || []).map(t => String(t && t.name || '').toUpperCase()));
  for (let n = 1; n <= 999; n++) {
    const cand = `TILESET ${n}`;
    if (!used.has(cand)) return cand;
  }
  return 'TILESET';
}

export function getTilesetFilledCount(ts) {
  if (!ts || !Array.isArray(ts.slots)) return 0;
  let cnt = 0;
  for (let i = 0; i < ts.slots.length; i++) {
    const sid = ts.slots[i];
    if (sid && getSpriteById(sid)) cnt++;
  }
  return cnt;
}

export function getTilesetMemberSet(ts) {
  const set = new Set();
  if (!ts || !Array.isArray(ts.slots)) return set;
  for (let i = 0; i < ts.slots.length; i++) {
    const sid = ts.slots[i];
    if (sid && getSpriteById(sid)) set.add(sid);
  }
  return set;
}

export function getTilesetLayer(ts) {
  if (!ts) return 'main';
  if (Array.isArray(ts.slots)) {
    for (let i = 0; i < ts.slots.length; i++) {
      const sp = ts.slots[i] ? getSpriteById(ts.slots[i]) : null;
      if (sp) {
        const l = layerForType(sp.type, sp.subType, sp.thingOpts || sp.bigOpts);
        if (l) return l;
      }
    }
  }
  return layerForType(ts.tileType || 'SOLID', ts.tileSubType || 'SOLID') || 'main';
}

export function findAutoTilesetForSpriteId(spriteId) {
  if (!spriteId || !Array.isArray(state.tilesets)) return null;
  for (let i = 0; i < state.tilesets.length; i++) {
    const ts = state.tilesets[i];
    if (!ts || ts.mode !== 'AUTOTILE' || !Array.isArray(ts.slots)) continue;
    if (ts.slots.includes(spriteId)) return ts;
  }
  return null;
}

function mirrorMaskHorizontal(mask) {
  const n = mask & 1;
  const e = (mask & 2) ? 8 : 0;
  const s = mask & 4;
  const w = (mask & 8) ? 2 : 0;
  return n | e | s | w;
}

function popcount4(n) {
  let c = 0;
  if (n & 1) c++;
  if (n & 2) c++;
  if (n & 4) c++;
  if (n & 8) c++;
  return c;
}

/* Resolves the best { spriteId, orient } for a 4-bit cardinal neighbor mask (0..15).
   Priority:
   1. Exact slot for mask (orient = 0)
   2. Horizontal mirror slot (E <-> W) with flipX (orient = 4)
   3. Closest populated slot by bitmask distance, strongly preserving top exposure (N bit)
      so surface tiles (grass/roof tops) stay on top and interior tiles stay underground! */
export function resolveAutoTileForMask(ts, mask) {
  if (!ts || !Array.isArray(ts.slots)) return null;
  const m = mask & 15;

  // 1. Exact slot match
  const exactIdx = AUTOTILE_MASK_TO_INDEX[m];
  const exactId = ts.slots[exactIdx];
  if (exactId && getSpriteById(exactId)) {
    return { spriteId: exactId, orient: 0 };
  }

  // 2. Horizontal mirror match (only when E != W)
  const mirMask = mirrorMaskHorizontal(m);
  if (mirMask !== m) {
    const mirIdx = AUTOTILE_MASK_TO_INDEX[mirMask];
    const mirId = ts.slots[mirIdx];
    if (mirId && getSpriteById(mirId)) {
      return { spriteId: mirId, orient: 4 };
    }
  }

  // 3. Best-fit fallback for partial sets (e.g., 3x3 box or minimal surface+fill sets)
  let best = null;
  let bestCost = Infinity;
  for (let i = 0; i < AUTOTILE_16_SLOTS.length; i++) {
    const sid = ts.slots[i];
    if (!sid || !getSpriteById(sid)) continue;
    const candMask = AUTOTILE_16_SLOTS[i].mask;

    // Check both normal and horizontally mirrored versions of each candidate slot
    const tries = [
      { cm: candMask, orient: 0, mirPen: 0 },
      ...(mirrorMaskHorizontal(candMask) !== candMask ? [{ cm: mirrorMaskHorizontal(candMask), orient: 4, mirPen: 0.2 }] : [])
    ];
    for (let t = 0; t < tries.length; t++) {
      const { cm, orient, mirPen } = tries[t];
      const diff = m ^ cm;
      let cost = popcount4(diff) + mirPen;
      // Preserve top exposure (N bit) most strongly — keeps top edges looking clean
      if (diff & 1) cost += 3.5;
      // Preserve bottom exposure (S bit) second most strongly
      if (diff & 4) cost += 1.2;
      // Slightly prefer tiles that fill more interior edges cleanly when tied
      if (cm === 15 && (m & 1)) cost -= 0.15;
      if (cost < bestCost) {
        bestCost = cost;
        best = { spriteId: sid, orient };
      }
    }
  }
  return best;
}

export function computeAutoTileMaskAt(world, tx, ty, layer, memberSet, extraFilledKeys = null) {
  const layerMap = world && world.layers ? world.layers[layer] : null;
  let mask = 0;
  for (let i = 0; i < CARDINAL_DIRS.length; i++) {
    const d = CARDINAL_DIRS[i];
    const k = tileKey(tx + d.dx, ty + d.dy);
    const hasExtra = extraFilledKeys && extraFilledKeys.has(k);
    const sid = layerMap ? layerMap[k] : null;
    if (hasExtra || (sid && memberSet.has(sid))) {
      mask |= d.bit;
    }
  }
  return mask;
}

function updateAutoTileCell(world, tx, ty, ts, layer, memberSet, playSound = false) {
  const mask = computeAutoTileMaskAt(world, tx, ty, layer, memberSet);
  const resolved = resolveAutoTileForMask(ts, mask);
  if (!resolved) return false;
  return placeTileAt(tx, ty, resolved.spriteId, playSound, resolved.orient);
}

export function placeAutoTileAt(tx, ty, ts, playSound = true) {
  if (!ts || ts.mode !== 'AUTOTILE') return false;
  const world = getActiveWorld();
  const guard = canEditWorldNow(world);
  if (!guard.allowed) {
    if (playSound) {
      SFX.playError();
      showToast(guard.reason || 'WORLD IS PROTECTED');
    }
    return false;
  }

  const memberSet = getTilesetMemberSet(ts);
  if (memberSet.size === 0) return false;
  const layer = getTilesetLayer(ts);

  // Place this cell first
  let changed = updateAutoTileCell(world, tx, ty, ts, layer, memberSet, playSound);
  // Immediately update all 4 cardinal neighbors that belong to this tileset
  const layerMap = world.layers[layer];
  if (layerMap) {
    for (let i = 0; i < CARDINAL_DIRS.length; i++) {
      const nx = tx + CARDINAL_DIRS[i].dx;
      const ny = ty + CARDINAL_DIRS[i].dy;
      const nSid = layerMap[tileKey(nx, ny)];
      if (nSid && memberSet.has(nSid)) {
        if (updateAutoTileCell(world, nx, ny, ts, layer, memberSet, false)) {
          changed = true;
        }
      }
    }
  }
  return changed;
}

export function placeAutoTileBatch(pts, ts, playSound = true) {
  if (!ts || ts.mode !== 'AUTOTILE' || !Array.isArray(pts) || pts.length === 0) return false;
  const world = getActiveWorld();
  const guard = canEditWorldNow(world);
  if (!guard.allowed) {
    if (playSound) {
      SFX.playError();
      showToast(guard.reason || 'WORLD IS PROTECTED');
    }
    return false;
  }

  const memberSet = getTilesetMemberSet(ts);
  if (memberSet.size === 0) return false;
  const layer = getTilesetLayer(ts);
  const fallback = resolveAutoTileForMask(ts, 15) || resolveAutoTileForMask(ts, 0);
  if (!fallback) return false;

  beginWorldBatch(true);
  let changed = false;

  // Pass 1: seed every painted coordinate with a member sprite so internal neighbor masks see the whole shape
  const touched = new Map();
  for (let i = 0; i < pts.length; i++) {
    const [tx, ty] = pts[i];
    const k = tileKey(tx, ty);
    touched.set(k, [tx, ty]);
    if (placeTileAt(tx, ty, fallback.spriteId, false, fallback.orient)) {
      changed = true;
    }
  }

  // Pass 2: resolve exact auto-tile piece for every painted cell AND all bordering existing members
  const layerMap = world.layers[layer];
  const toResolve = new Map(touched);
  if (layerMap) {
    for (const [tx, ty] of touched.values()) {
      for (let d = 0; d < CARDINAL_DIRS.length; d++) {
        const nx = tx + CARDINAL_DIRS[d].dx;
        const ny = ty + CARDINAL_DIRS[d].dy;
        const nk = tileKey(nx, ny);
        if (toResolve.has(nk)) continue;
        const nSid = layerMap[nk];
        if (nSid && memberSet.has(nSid)) {
          toResolve.set(nk, [nx, ny]);
        }
      }
    }
  }

  for (const [tx, ty] of toResolve.values()) {
    if (updateAutoTileCell(world, tx, ty, ts, layer, memberSet, false)) {
      changed = true;
    }
  }

  commitWorldBatch();
  if (changed && playSound) {
    SFX.playPlaceBlock(false);
  }
  return changed;
}

/* Re-tiles cardinal neighbors whenever an erased tile belonged to an AUTOTILE tileset */
export function retileAutoTileNeighborsAround(tx, ty, removedSpriteIds) {
  if (!removedSpriteIds || removedSpriteIds.length === 0) return false;
  const world = getActiveWorld();
  if (!world || !world.layers) return false;

  const seenTs = new Set();
  let changed = false;
  for (let r = 0; r < removedSpriteIds.length; r++) {
    const ts = findAutoTilesetForSpriteId(removedSpriteIds[r]);
    if (!ts || seenTs.has(ts.id)) continue;
    seenTs.add(ts.id);
    const memberSet = getTilesetMemberSet(ts);
    const layer = getTilesetLayer(ts);
    const layerMap = world.layers[layer];
    if (!layerMap) continue;
    for (let d = 0; d < CARDINAL_DIRS.length; d++) {
      const nx = tx + CARDINAL_DIRS[d].dx;
      const ny = ty + CARDINAL_DIRS[d].dy;
      const nSid = layerMap[tileKey(nx, ny)];
      if (nSid && memberSet.has(nSid)) {
        if (updateAutoTileCell(world, nx, ny, ts, layer, memberSet, false)) {
          changed = true;
        }
      }
    }
  }
  return changed;
}

function drawOrientedTile(ctx, canvas, x, y, drawW, drawH, orient) {
  const o = normalizeOrient(orient || 0);
  if (o === 0) {
    ctx.drawImage(canvas, x, y, drawW, drawH);
    return;
  }
  const { flip, rot } = orientToTransform(o);
  ctx.save();
  ctx.translate(x + drawW * 0.5, y + drawH * 0.5);
  if (rot) ctx.rotate(rot * Math.PI * 0.5);
  if (flip) ctx.scale(-1, 1);
  ctx.drawImage(canvas, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
  ctx.restore();
}

export function renderTilesetThumb(canvas, ts) {
  if (!canvas || !ts) return;
  const cw = canvas.width || 56;
  const ch = canvas.height || 56;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, cw, ch);

  if (ts.mode === 'AUTOTILE') {
    // Draw a crisp miniature 3x3 auto-tiled preview block right inside the card thumb!
    const grid = 3;
    const cell = Math.floor((Math.min(cw, ch) - 8) / grid);
    const ox = Math.floor((cw - cell * grid) * 0.5);
    const oy = Math.floor((ch - cell * grid) * 0.5);
    const masks3x3 = [
      6, 14, 12,
      7, 15, 13,
      3, 11, 9
    ];
    for (let i = 0; i < 9; i++) {
      const res = resolveAutoTileForMask(ts, masks3x3[i]);
      if (!res) continue;
      const meta = getTileMeta(res.spriteId);
      if (!meta || !meta.canvas) continue;
      const gx = i % 3;
      const gy = Math.floor(i / 3);
      drawOrientedTile(ctx, meta.canvas, ox + gx * cell, oy + gy * cell, cell, cell, res.orient);
    }
    return;
  }

  // Palette mode: show up to 3x3 miniature grid of populated tiles
  const populated = [];
  for (let i = 0; i < (ts.slots || []).length && populated.length < 9; i++) {
    const meta = ts.slots[i] ? getTileMeta(ts.slots[i]) : null;
    if (meta && meta.canvas) populated.push(meta.canvas);
  }
  if (populated.length === 0) return;
  const grid = populated.length <= 1 ? 1 : (populated.length <= 4 ? 2 : 3);
  const gap = 2;
  const cell = Math.floor((Math.min(cw, ch) - 6 - gap * (grid - 1)) / grid);
  const total = cell * grid + gap * (grid - 1);
  const ox = Math.floor((cw - total) * 0.5);
  const oy = Math.floor((ch - total) * 0.5);
  for (let i = 0; i < Math.min(populated.length, grid * grid); i++) {
    const gx = i % grid;
    const gy = Math.floor(i / grid);
    ctx.drawImage(populated[i], ox + gx * (cell + gap), oy + gy * (cell + gap), cell, cell);
  }
}

export function exportTilesetAsPng(ts) {
  if (!ts || !Array.isArray(ts.slots)) return null;
  const cols = ts.mode === 'AUTOTILE' ? 4 : Math.max(2, Math.min(8, ts.cols || 4));
  let maxIdx = ts.mode === 'AUTOTILE' ? 15 : -1;
  let cellSz = TILE;
  for (let i = 0; i < ts.slots.length; i++) {
    const sp = ts.slots[i] ? getSpriteById(ts.slots[i]) : null;
    if (sp) {
      if (i > maxIdx) maxIdx = i;
      if ((sp.size || TILE) > cellSz) cellSz = sp.size || TILE;
    }
  }
  if (maxIdx < 0) return null;
  const rows = ts.mode === 'AUTOTILE' ? 4 : Math.max(1, Math.ceil((maxIdx + 1) / cols));
  const sheet = document.createElement('canvas');
  sheet.width = cols * cellSz;
  sheet.height = rows * cellSz;
  const ctx = sheet.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  for (let i = 0; i < cols * rows; i++) {
    const sid = ts.slots[i];
    if (!sid) continue;
    const meta = getTileMeta(sid);
    if (!meta || !meta.canvas) continue;
    const gx = i % cols;
    const gy = Math.floor(i / cols);
    const dw = meta.canvas.width || cellSz;
    const dh = meta.canvas.height || cellSz;
    const ox = gx * cellSz + Math.floor((cellSz - dw) * 0.5);
    const oy = gy * cellSz + Math.floor((cellSz - dh) * 0.5);
    ctx.drawImage(meta.canvas, ox, oy, dw, dh);
  }

  const safeName = (ts.name || 'tileset').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '_') || 'tileset';
  downloadCanvasAsPng(sheet, `${safeName}_tileset_${cols}x${rows}_${cellSz}px.png`);
  return { width: sheet.width, height: sheet.height, cols, rows, cellSz };
}

/* Draws live auto-tile ghost preview directly onto the world canvas for STAMP / RECT / LINE */
export function drawAutoTileGhost(wCtx, ts, pts, drawBadgeFn = null) {
  if (!wCtx || !ts || ts.mode !== 'AUTOTILE' || !Array.isArray(pts) || pts.length === 0) return;
  const world = getActiveWorld();
  const memberSet = getTilesetMemberSet(ts);
  if (memberSet.size === 0) return;
  const layer = getTilesetLayer(ts);

  const extraSet = new Set();
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const [tx, ty] = pts[i];
    extraSet.add(tileKey(tx, ty));
    if (tx < minX) minX = tx;
    if (tx > maxX) maxX = tx;
    if (ty < minY) minY = ty;
    if (ty > maxY) maxY = ty;
  }

  wCtx.save();
  wCtx.globalAlpha = pts.length > 1 ? 0.65 : 0.72;
  for (let i = 0; i < pts.length; i++) {
    const [tx, ty] = pts[i];
    const mask = computeAutoTileMaskAt(world, tx, ty, layer, memberSet, extraSet);
    const resolved = resolveAutoTileForMask(ts, mask);
    if (!resolved) continue;
    const meta = getTileMeta(resolved.spriteId);
    if (!meta || !meta.canvas) continue;
    drawOrientedTile(wCtx, meta.canvas, tx * TILE, ty * TILE, TILE, TILE, resolved.orient);
  }
  wCtx.globalAlpha = 0.92;
  wCtx.strokeStyle = '#6fd3ff';
  wCtx.lineWidth = 1.5 / Math.max(0.5, camera.zoom);
  wCtx.strokeRect(minX * TILE, minY * TILE, (maxX - minX + 1) * TILE, (maxY - minY + 1) * TILE);
  wCtx.restore();

  if (typeof drawBadgeFn === 'function') {
    const w = maxX - minX + 1;
    const h = maxY - minY + 1;
    const label = pts.length > 1 ? `AUTO ${w}×${h}` : `AUTO · ${ts.name.slice(0, 12)}`;
    drawBadgeFn(label, (maxX + 1) * TILE, minY * TILE, false);
  }
}
