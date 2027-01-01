import { SFX } from './audio.js';
import {
  getSpriteWorldDrawSize,
  isGearType,
  JOINT_KINDS,
  MAX_SAVED_STRUCTURES,
  MAX_STRUCTURE_SPAN,
  MAX_STRUCTURE_TILES,
  sanitizeStructure,
  sanitizeStructuresList,
  STARTER_TILE_ID,
  TILE
} from './constants.js';
import { emitWorldEvent } from './events.js';
import { spawnBurstParticles } from './fx.js';
import { canEditWorldNow } from './integrity.js';
import { camera, getActiveWorld, getSpriteById, state } from './state.js';
import { clamp, normalizeOrient, orientToTransform } from './utils.js';
import {
  beginWorldBatch,
  commitWorldBatch,
  getTileMeta,
  getTileOrient,
  placeTileAt,
  syncWiredTargets,
  tileKey
} from './world.js';

export { MAX_SAVED_STRUCTURES, MAX_STRUCTURE_SPAN, MAX_STRUCTURE_TILES, sanitizeStructure, sanitizeStructuresList };

/* =========================================================================
   MULTI-TILE SAVED STRUCTURES ("BUILDS")
   Capture any rectangular region of placed tiles (bg + main + fg, exact
   orientations, plus internal wires & physics joints), auto-trim empty air,
   render miniature composite thumbnails, preview a live flippable ghost on
   the world grid, and auto-place the whole structure in one atomic Undo step!
   ========================================================================= */
const LAYER_ORDER = ['bg', 'main', 'fg'];

export function getStructureById(id) {
  if (!id || !Array.isArray(state.structures)) return null;
  for (let i = 0; i < state.structures.length; i++) {
    if (state.structures[i] && state.structures[i].id === id) return state.structures[i];
  }
  return null;
}

export function nextDefaultStructureName() {
  const used = new Set((state.structures || []).map(s => String(s && s.name || '').toUpperCase()));
  for (let n = 1; n <= 999; n++) {
    const cand = `BUILD ${n}`;
    if (!used.has(cand)) return cand;
  }
  return 'BUILD';
}

export function getStructureAnchorOffset(struct) {
  if (!struct) return { ax: 0, ay: 0 };
  // Anchor at bottom-center so stamping onto a floor places buildings/trees right on the ground!
  return {
    ax: Math.floor((Math.max(1, struct.w) - 1) * 0.5),
    ay: Math.max(0, struct.h - 1)
  };
}

export function countTilesInBox(world, x0, y0, x1, y1) {
  if (!world || !world.layers) return 0;
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1);
  const maxY = Math.max(y0, y1);
  let count = 0;
  for (let ty = minY; ty <= maxY; ty++) {
    for (let tx = minX; tx <= maxX; tx++) {
      const k = tileKey(tx, ty);
      if (world.layers.bg[k]) count++;
      if (world.layers.main[k]) count++;
      if (world.layers.fg[k]) count++;
    }
  }
  return count;
}

export function captureWorldStructure(world, x0, y0, x1, y1, customName = null) {
  if (!world || !world.layers) return { ok: false, reason: 'NO ACTIVE WORLD' };
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1);
  const maxY = Math.max(y0, y1);
  const spanW = maxX - minX + 1;
  const spanH = maxY - minY + 1;
  if (spanW > MAX_STRUCTURE_SPAN || spanH > MAX_STRUCTURE_SPAN) {
    return { ok: false, reason: `MAX SIZE IS ${MAX_STRUCTURE_SPAN}×${MAX_STRUCTURE_SPAN} TILES` };
  }

  const rawCells = [];
  let trimMinX = Infinity;
  let trimMaxX = -Infinity;
  let trimMinY = Infinity;
  let trimMaxY = -Infinity;

  for (let ty = minY; ty <= maxY; ty++) {
    for (let tx = minX; tx <= maxX; tx++) {
      const k = tileKey(tx, ty);
      for (let li = 0; li < LAYER_ORDER.length; li++) {
        const layer = LAYER_ORDER[li];
        const sid = world.layers[layer] && world.layers[layer][k];
        if (!sid) continue;
        if (sid !== STARTER_TILE_ID) {
          const sp = getSpriteById(sid);
          if (!sp || isGearType(sp.type)) continue;
        }
        const o = getTileOrient(world, layer, k);
        rawCells.push({ tx, ty, layer, id: sid, o });
        if (tx < trimMinX) trimMinX = tx;
        if (tx > trimMaxX) trimMaxX = tx;
        if (ty < trimMinY) trimMinY = ty;
        if (ty > trimMaxY) trimMaxY = ty;
      }
    }
  }

  if (rawCells.length === 0) {
    return { ok: false, reason: 'NO BLOCKS IN SELECTION' };
  }
  if (rawCells.length > MAX_STRUCTURE_TILES) {
    return { ok: false, reason: `TOO MANY BLOCKS (MAX ${MAX_STRUCTURE_TILES})` };
  }

  const w = trimMaxX - trimMinX + 1;
  const h = trimMaxY - trimMinY + 1;
  const tiles = rawCells.map(c => (
    c.o
      ? { dx: c.tx - trimMinX, dy: c.ty - trimMinY, layer: c.layer, id: c.id, o: c.o }
      : { dx: c.tx - trimMinX, dy: c.ty - trimMinY, layer: c.layer, id: c.id }
  ));

  const parseKey = k => {
    if (typeof k !== 'string') return null;
    const comma = k.indexOf(',');
    if (comma < 0) return null;
    const tx = parseInt(k.slice(0, comma), 10);
    const ty = parseInt(k.slice(comma + 1), 10);
    return (Number.isFinite(tx) && Number.isFinite(ty)) ? { tx, ty } : null;
  };
  const inTrim = pt => pt && pt.tx >= trimMinX && pt.tx <= trimMaxX && pt.ty >= trimMinY && pt.ty <= trimMaxY;

  const wires = [];
  if (Array.isArray(world.wires)) {
    for (let i = 0; i < world.wires.length && wires.length < 64; i++) {
      const wr = world.wires[i];
      if (!wr) continue;
      const fp = parseKey(wr.from);
      const tp = parseKey(wr.to);
      if (inTrim(fp) && inTrim(tp)) {
        const entry = {
          fx: fp.tx - trimMinX,
          fy: fp.ty - trimMinY,
          tx: tp.tx - trimMinX,
          ty: tp.ty - trimMinY
        };
        if (wr.invert) entry.inv = true;
        wires.push(entry);
      }
    }
  }

  const joints = [];
  if (Array.isArray(world.joints)) {
    for (let i = 0; i < world.joints.length && joints.length < 48; i++) {
      const jt = world.joints[i];
      if (!jt) continue;
      const ap = parseKey(jt.a);
      const bp = parseKey(jt.b);
      if (inTrim(ap) && inTrim(bp)) {
        joints.push({
          ax: ap.tx - trimMinX,
          ay: ap.ty - trimMinY,
          bx: bp.tx - trimMinX,
          by: bp.ty - trimMinY,
          kind: JOINT_KINDS.includes(jt.kind) ? jt.kind : 'ROPE'
        });
      }
    }
  }

  const nowSt = Date.now();
  const struct = sanitizeStructure({
    id: 'st_' + nowSt + '_' + Math.floor(Math.random() * 9999),
    name: customName || nextDefaultStructureName(),
    w,
    h,
    tiles,
    wires,
    joints,
    createdAt: nowSt,
    updatedAt: nowSt
  });
  return struct ? { ok: true, structure: struct } : { ok: false, reason: 'COULD NOT SAVE STRUCTURE' };
}

export function placeStructureAt(anchorTx, anchorTy, struct, flipX = false) {
  if (!struct || !Array.isArray(struct.tiles) || struct.tiles.length === 0) return { placedCount: 0 };
  const world = getActiveWorld();
  const guard = canEditWorldNow(world);
  if (!guard.allowed) {
    SFX.playError();
    return { placedCount: 0, blockedReason: guard.reason || 'WORLD IS VIEW ONLY' };
  }

  const { ax, ay } = getStructureAnchorOffset(struct);
  const originX = anchorTx - (flipX ? (struct.w - 1 - ax) : ax);
  const originY = anchorTy - ay;

  // Place in crisp layer order (bg -> main -> fg) inside a single atomic Undo batch!
  beginWorldBatch(true);
  let placedCount = 0;
  let sampleSprite = null;

  for (let li = 0; li < LAYER_ORDER.length; li++) {
    const targetLayer = LAYER_ORDER[li];
    for (let i = 0; i < struct.tiles.length; i++) {
      const cell = struct.tiles[i];
      if (!cell || cell.layer !== targetLayer) continue;
      const meta = getTileMeta(cell.id);
      if (!meta || !meta.layer) continue;
      const rx = flipX ? (struct.w - 1 - cell.dx) : cell.dx;
      const orient = flipX ? (normalizeOrient(cell.o || 0) ^ 4) : normalizeOrient(cell.o || 0);
      if (placeTileAt(originX + rx, originY + cell.dy, cell.id, false, orient)) {
        placedCount++;
        if (!sampleSprite && meta.sprite) sampleSprite = meta.sprite;
      }
    }
  }

  // Restore any internal Blueprint wires captured inside the structure
  let wiresAdded = false;
  if (Array.isArray(struct.wires) && struct.wires.length > 0) {
    if (!Array.isArray(world.wires)) world.wires = [];
    for (let i = 0; i < struct.wires.length; i++) {
      const wr = struct.wires[i];
      const fx = originX + (flipX ? (struct.w - 1 - wr.fx) : wr.fx);
      const fy = originY + wr.fy;
      const tx = originX + (flipX ? (struct.w - 1 - wr.tx) : wr.tx);
      const ty = originY + wr.ty;
      const fromKey = tileKey(fx, fy);
      const toKey = tileKey(tx, ty);
      if (!world.wires.some(e => e && e.from === fromKey && e.to === toKey)) {
        const entry = { from: fromKey, to: toKey };
        if (wr.inv) entry.invert = true;
        world.wires.push(entry);
        wiresAdded = true;
      }
    }
    if (wiresAdded) {
      syncWiredTargets(world);
      emitWorldEvent('world:meta-changed', { kind: 'wires' });
    }
  }

  // Restore any internal Physics links captured inside the structure
  let jointsAdded = false;
  if (Array.isArray(struct.joints) && struct.joints.length > 0) {
    if (!Array.isArray(world.joints)) world.joints = [];
    for (let i = 0; i < struct.joints.length; i++) {
      const jt = struct.joints[i];
      const ax2 = originX + (flipX ? (struct.w - 1 - jt.ax) : jt.ax);
      const ay2 = originY + jt.ay;
      const bx2 = originX + (flipX ? (struct.w - 1 - jt.bx) : jt.bx);
      const by2 = originY + jt.by;
      const keyA = tileKey(ax2, ay2);
      const keyB = tileKey(bx2, by2);
      const exists = world.joints.some(j => j && ((j.a === keyA && j.b === keyB) || (j.a === keyB && j.b === keyA)));
      if (!exists) {
        const distPx = Math.max(TILE, Math.hypot((bx2 - ax2) * TILE, (by2 - ay2) * TILE));
        world.joints.push({ a: keyA, b: keyB, kind: jt.kind || 'ROPE', len: Math.round(distPx * 10) / 10 });
        jointsAdded = true;
      }
    }
    if (jointsAdded) emitWorldEvent('world:meta-changed', { kind: 'joints' });
  }

  commitWorldBatch();

  if (placedCount > 0 || wiresAdded || jointsAdded) {
    const cx = (originX + struct.w * 0.5) * TILE;
    const cy = (originY + struct.h * 0.5) * TILE;
    SFX.playPlaceBlock(false);
    spawnBurstParticles(cx, cy, '#ffd48c', clamp(6 + Math.round(placedCount * 0.35), 8, 22), 58, '#f28c38');
  }

  return {
    placedCount,
    minTx: originX,
    maxTx: originX + struct.w - 1,
    minTy: originY,
    maxTy: originY + struct.h - 1
  };
}

function drawOrientedCell(ctx, canvas, cx, cy, drawSize, orient) {
  const o = normalizeOrient(orient || 0);
  if (o === 0) {
    ctx.drawImage(canvas, cx - drawSize * 0.5, cy - drawSize * 0.5, drawSize, drawSize);
    return;
  }
  const { flip, rot } = orientToTransform(o);
  ctx.save();
  ctx.translate(cx, cy);
  if (rot) ctx.rotate(rot * Math.PI * 0.5);
  if (flip) ctx.scale(-1, 1);
  ctx.drawImage(canvas, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
  ctx.restore();
}

export function renderStructureThumb(canvas, struct) {
  if (!canvas || !struct) return;
  const cw = canvas.width || 56;
  const ch = canvas.height || 56;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, cw, ch);

  const w = Math.max(1, struct.w || 1);
  const h = Math.max(1, struct.h || 1);
  const pad = 4;
  const cellPx = Math.max(2, Math.min((cw - pad * 2) / w, (ch - pad * 2) / h));
  const totalW = w * cellPx;
  const totalH = h * cellPx;
  const offX = Math.floor((cw - totalW) * 0.5);
  const offY = Math.floor((ch - totalH) * 0.5);

  for (let li = 0; li < LAYER_ORDER.length; li++) {
    const targetLayer = LAYER_ORDER[li];
    for (let i = 0; i < struct.tiles.length; i++) {
      const cell = struct.tiles[i];
      if (!cell || cell.layer !== targetLayer) continue;
      const meta = getTileMeta(cell.id);
      if (!meta || !meta.canvas) continue;
      const cx = offX + (cell.dx + 0.5) * cellPx;
      const cy = offY + (cell.dy + 0.5) * cellPx;
      const mult = (meta.sprite && meta.sprite.type === 'BIG_THING')
        ? Math.max(1, Math.round(getSpriteWorldDrawSize(meta.sprite) / TILE))
        : 1;
      const drawSz = cellPx * mult;
      const drawCy = offY + (cell.dy + 1) * cellPx - drawSz * 0.5;
      ctx.save();
      if (targetLayer === 'bg') ctx.globalAlpha = 0.82;
      drawOrientedCell(ctx, meta.canvas, cx, drawCy, drawSz, cell.o || 0);
      ctx.restore();
    }
  }
}

export function drawStructureGhost(wCtx, struct, anchorTx, anchorTy, flipX, drawBadgeFn) {
  if (!wCtx || !struct || !Array.isArray(struct.tiles) || struct.tiles.length === 0) return;
  const { ax, ay } = getStructureAnchorOffset(struct);
  const originX = anchorTx - (flipX ? (struct.w - 1 - ax) : ax);
  const originY = anchorTy - ay;

  wCtx.save();
  wCtx.imageSmoothingEnabled = false;

  // Translucent composite preview of every captured block across bg -> main -> fg
  for (let li = 0; li < LAYER_ORDER.length; li++) {
    const targetLayer = LAYER_ORDER[li];
    wCtx.globalAlpha = targetLayer === 'bg' ? 0.42 : 0.62;
    for (let i = 0; i < struct.tiles.length; i++) {
      const cell = struct.tiles[i];
      if (!cell || cell.layer !== targetLayer) continue;
      const meta = getTileMeta(cell.id);
      if (!meta || !meta.canvas) continue;
      const rx = flipX ? (struct.w - 1 - cell.dx) : cell.dx;
      const orient = flipX ? (normalizeOrient(cell.o || 0) ^ 4) : normalizeOrient(cell.o || 0);
      const tx = originX + rx;
      const ty = originY + cell.dy;
      const brushSz = meta.sprite ? getSpriteWorldDrawSize(meta.sprite) : TILE;
      drawOrientedCell(wCtx, meta.canvas, tx * TILE + TILE * 0.5, ty * TILE + TILE - brushSz * 0.5, brushSz, orient);
    }
  }

  // Crisp dashed bounding outline around the full structure footprint
  const bx = originX * TILE;
  const by = originY * TILE;
  const bw = struct.w * TILE;
  const bh = struct.h * TILE;
  wCtx.globalAlpha = 0.92;
  wCtx.strokeStyle = '#6fd3ff';
  wCtx.lineWidth = 1.4 / Math.max(0.5, camera.zoom);
  wCtx.setLineDash([4 / Math.max(0.5, camera.zoom), 3 / Math.max(0.5, camera.zoom)]);
  wCtx.strokeRect(bx, by, bw, bh);
  wCtx.setLineDash([]);

  // Subtle anchor highlight under cursor tile
  wCtx.strokeStyle = '#ffd48c';
  wCtx.lineWidth = 1.1 / Math.max(0.5, camera.zoom);
  wCtx.strokeRect(anchorTx * TILE + 1, anchorTy * TILE + 1, TILE - 2, TILE - 2);
  wCtx.restore();

  if (typeof drawBadgeFn === 'function') {
    const label = `${struct.name} ${struct.w}×${struct.h}${flipX ? ' · FLIP' : ''}`;
    drawBadgeFn(label, bx + bw, by, false);
  }
}
