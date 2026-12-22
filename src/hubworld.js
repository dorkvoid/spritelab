import {
  defaultBackOpts,
  defaultInstrumentOpts,
  defaultThingOpts,
  sanitizeMusicOpts,
  TILE
} from './constants.js';
import { createEmptyPixels, pixelsToCanvas } from './utils.js';

/* =========================================================================
   SPRITELAB BUILT-IN HUBWORLD
   A quiet, hollow, crisp ink-and-paper white space suspended over a subtle
   drafting grid — sculpted floating stage deck, multi-level platforms and
   high perches, the classic SPRITELAB wordmark, and handcrafted minimalist
   studio hangout details (seating, daybed, drafting easel, steaming cup,
   potted plants, standing pendulum, doorway home, upright piano & kalimba).
   ========================================================================= */
export const HUB_WORLD_ID = '__spritelab_hub__';
export const HUB_ROOM_CODE = 'HUBWORLD';
export const HUB_HOME_DEST_TOKEN = '__HOME_WORLD__';

const builtinHubSprites = new Map();
const multiTileRegistry = new Map();
let hubWorldSingleton = null;

export function isHubWorld(worldOrId) {
  if (!worldOrId) return false;
  if (typeof worldOrId === 'string') return worldOrId === HUB_WORLD_ID;
  return Boolean(worldOrId.isHub || worldOrId.id === HUB_WORLD_ID);
}

export function isBuiltinHubSpriteId(id) {
  return typeof id === 'string' && id.startsWith('__hub_');
}

/* Crisp studio paper & charcoal ink palette + restrained amber & muted sage accents */
const PAL = {
  white:  '#ffffff',
  paper:  '#f5f6f8',
  soft:   '#eceff4',
  mid:    '#dde2ea',
  shade:  '#c5cdd9',
  line:   '#8b95a6',
  slate:  '#555e6e',
  ink:    '#232730',
  warmBg: '#fff8ec',
  amberH: '#ffc480',
  amber:  '#f28c38',
  amberD: '#c7641c',
  sageH:  '#bdd2c5',
  sage:   '#8da899',
  sageD:  '#5d776a'
};

function createCanvasPainter(w, h, px) {
  const put = (x, y, hex) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (ix < 0 || iy < 0 || ix >= w || iy >= h) return;
    px[iy * w + ix] = hex;
  };
  const rect = (x, y, rw, rh, hex) => {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const x1 = Math.floor(x + rw);
    const y1 = Math.floor(y + rh);
    for (let iy = y0; iy < y1; iy++) {
      if (iy < 0 || iy >= h) continue;
      for (let ix = x0; ix < x1; ix++) {
        if (ix < 0 || ix >= w) continue;
        px[iy * w + ix] = hex;
      }
    }
  };
  const hline = (x, y, len, hex) => rect(x, y, len, 1, hex);
  const vline = (x, y, len, hex) => rect(x, y, 1, len, hex);
  const box = (x, y, rw, rh, fillHex, strokeHex = PAL.ink) => {
    if (fillHex) rect(x, y, rw, rh, fillHex);
    if (strokeHex) {
      hline(x, y, rw, strokeHex);
      hline(x, y + rh - 1, rw, strokeHex);
      vline(x, y, rh, strokeHex);
      vline(x + rw - 1, y, rh, strokeHex);
    }
  };
  const line = (x0, y0, x1, y1, hex) => {
    let ix0 = Math.round(x0);
    let iy0 = Math.round(y0);
    const ix1 = Math.round(x1);
    const iy1 = Math.round(y1);
    const dx = Math.abs(ix1 - ix0);
    const dy = Math.abs(iy1 - iy0);
    const sx = ix0 < ix1 ? 1 : -1;
    const sy = iy0 < iy1 ? 1 : -1;
    let err = dx - dy;
    while (true) {
      put(ix0, iy0, hex);
      if (ix0 === ix1 && iy0 === iy1) break;
      const e2 = err * 2;
      if (e2 > -dy) { err -= dy; ix0 += sx; }
      if (e2 < dx) { err += dx; iy0 += sy; }
    }
  };
  return { put, rect, hline, vline, box, line, w, h };
}

function makePixels(size, painter) {
  const px = createEmptyPixels(size);
  const g = createCanvasPainter(size, size, px);
  painter(g);
  return px;
}

function makeRectPixels(w, h, painter) {
  const px = new Array(w * h).fill(null);
  const g = createCanvasPainter(w, h, px);
  painter(g);
  return px;
}

function registerHubSprite(def) {
  const size = def.size || TILE;
  const framePxList = Array.isArray(def.framePixels) ? def.framePixels : [def.pixels || createEmptyPixels(size)];
  const canvases = framePxList.map(px => pixelsToCanvas(px, size));
  const sp = {
    id: def.id,
    createdAt: 1,
    name: def.name,
    type: def.type,
    subType: def.subType || def.type,
    customText: def.customText || '',
    size,
    fps: def.fps || 4,
    animMode: def.animMode || 'LOOP',
    frames: [],
    backOpts: def.backOpts || undefined,
    thingOpts: def.thingOpts || undefined,
    instrumentOpts: def.instrumentOpts || undefined,
    musicOpts: def.musicOpts || undefined,
    surfaceSound: def.surfaceSound || undefined,
    poseAction: def.poseAction || undefined,
    creatorId: '__spritelab__',
    creatorName: 'SPRITELAB',
    allowClone: false,
    _canvases: canvases,
    _fxColors: def.fxColors || null,
    _isBuiltinHub: true
  };
  builtinHubSprites.set(def.id, sp);
  return sp;
}

function registerMultiTile(cfg) {
  const { prefix, name, cols, rows, painter } = cfg;
  const fullW = cols * TILE;
  const fullH = rows * TILE;
  const src = makeRectPixels(fullW, fullH, painter);
  const occupied = [];
  for (let ry = 0; ry < rows; ry++) {
    for (let rx = 0; rx < cols; rx++) {
      const tilePx = createEmptyPixels(TILE);
      let hasAnyPixel = false;
      for (let ty = 0; ty < TILE; ty++) {
        const sy = ry * TILE + ty;
        for (let tx = 0; tx < TILE; tx++) {
          const sx = rx * TILE + tx;
          const col = src[sy * fullW + sx];
          if (col) {
            tilePx[ty * TILE + tx] = col;
            hasAnyPixel = true;
          }
        }
      }
      if (!hasAnyPixel) continue;
      const id = `${prefix}_${rx}_${ry}__`;
      registerHubSprite({
        id,
        name,
        type: 'BACK',
        subType: 'BACK',
        backOpts: { ...defaultBackOpts(), smartFill: false },
        pixels: tilePx
      });
      occupied.push({ rx, ry, id });
    }
  }
  multiTileRegistry.set(prefix, occupied);
  return occupied;
}

function placeMultiTile(setLayer, prefix, baseTx, baseTy) {
  const cells = multiTileRegistry.get(prefix);
  if (!cells) return;
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i];
    setLayer(baseTx + c.rx, baseTy + c.ry, c.id);
  }
}

/* =========================================================================
   CLEAN CLASSIC SPRITELAB WORDMARK (7x2 TILES = 133x38 PX)
   Matte charcoal outline, pure white letterfaces, subtle lifted drop shadow,
   and the signature warm amber "i" dot floating cleanly over the white room.
   ========================================================================= */
const SPRITELAB_LOGO_60X10 = [
  '.KKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKK....KKKKKKKKKKKKK.',
  'KKWWWWWKWWWWWKKWWWWWKKOOKWWWWWWKWWWWWWKWWK...KKWWWWKKWWWWWKK',
  'KWWWWWWKWWWWWWKWWWWWWKOOKWWWWWWKWWWWWWKWWK...KWWWWWWKWWWWWWK',
  'KWWKKKKKWWKKWWKWWKKWWKPPKKKWWKKKWWKKKKKWWK...KWWKKWWKWWKKWWK',
  'KWWWWWKKWWWWWWKWWWWWWKWWK.KWWK.KWWWWWKKWWK...KWWWWWWKWWWWWKK',
  'KKWWWWWKWWWWWKKWWWWWKKWWK.KWWK.KWWWWWKKWWK...KWWWWWWKWWWWWKK',
  'KKKKKWWKWWKKKKKWWKWWWKWWK.KWWK.KWWKKKKKWWKKKKKWWKKWWKWWKKWWK',
  'KWWWWWWKWWK...KWWKKWWKWWK.KWWK.KWWWWWWKWWWWWWKWWKKWWKWWWWWWK',
  'KWWWWWKKWWK...KWWKKWWKWWK.KWWK.KWWWWWWKKWWWWWKWWKKWWKWWWWWKK',
  'KKKKKKKKKKK...KKKKKKKKKKK.KKKK.KKKKKKKKKKKKKKKKKKKKKKKKKKKK.'
];

function buildSimpleLogo() {
  const offX = 6; // centers 120px wordmark inside 7*19 = 133px
  const offY = 8;
  registerMultiTile({
    prefix: '__hub_logo',
    name: 'SPRITELAB LOGO',
    cols: 7,
    rows: 2,
    painter: g => {
      // Soft offset paper shadow behind wordmark so it lifts delicately off the grid
      for (let ly = 0; ly < 10; ly++) {
        const line = SPRITELAB_LOGO_60X10[ly];
        for (let lx = 0; lx < 60; lx++) {
          if (line[lx] === '.') continue;
          g.rect(offX + lx * 2 + 2, offY + ly * 2 + 2, 2, 2, PAL.mid);
        }
      }
      // Crisp foreground letters
      for (let ly = 0; ly < 10; ly++) {
        const line = SPRITELAB_LOGO_60X10[ly];
        for (let lx = 0; lx < 60; lx++) {
          const ch = line[lx];
          if (ch === '.') continue;
          const bx = offX + lx * 2;
          const by = offY + ly * 2;
          if (ch === 'K') {
            g.rect(bx, by, 2, 2, PAL.ink);
          } else if (ch === 'W') {
            g.rect(bx, by, 2, 2, ly <= 6 ? PAL.white : PAL.soft);
          } else if (ch === 'O') {
            g.rect(bx, by, 2, 2, ly === 1 ? PAL.amberH : PAL.amber);
          } else if (ch === 'P') {
            g.rect(bx, by, 2, 2, PAL.white);
          }
        }
      }
    }
  });
}

function buildHubSpritesOnce() {
  if (builtinHubSprites.size > 0) return;

  buildSimpleLogo();

  // 1. Crisp Architectural White Stage Floor (plain, subtle seam, left cap, right cap)
  const makeFloorTile = (id, { capLeft = false, capRight = false, seam = false } = {}) => registerHubSprite({
    id,
    name: 'STAGE FLOOR',
    type: 'SOLID',
    subType: 'SOLID',
    surfaceSound: 'STONE',
    fxColors: { main: PAL.white, light: PAL.white, secondary: PAL.shade },
    pixels: makePixels(TILE, g => {
      g.rect(0, 0, TILE, TILE, PAL.white);
      // Clean recessed drafting bevel along underside
      g.hline(0, 15, TILE, PAL.paper);
      g.hline(0, 16, TILE, PAL.soft);
      g.hline(0, 17, TILE, PAL.mid);
      // Subtle panel joint seam every 4 tiles
      if (seam) {
        g.vline(9, 2, 13, PAL.soft);
        g.put(9, 15, PAL.mid);
        g.put(9, 16, PAL.shade);
        g.put(9, 17, PAL.line);
      }
      // Crisp top & bottom ink rims
      g.hline(0, 0, TILE, PAL.ink);
      g.hline(0, 18, TILE, PAL.ink);
      if (capLeft) {
        g.vline(0, 0, TILE, PAL.ink);
        g.vline(1, 1, TILE - 2, PAL.soft);
        g.vline(2, 2, TILE - 4, PAL.paper);
        // Subtle crisp corner bevel tick
        g.put(0, 18, null);
        g.put(1, 17, PAL.ink);
        g.put(1, 18, PAL.ink);
      }
      if (capRight) {
        g.vline(18, 0, TILE, PAL.ink);
        g.vline(17, 1, TILE - 2, PAL.soft);
        g.vline(16, 2, TILE - 4, PAL.paper);
        g.put(18, 18, null);
        g.put(17, 17, PAL.ink);
        g.put(17, 18, PAL.ink);
      }
    })
  });
  makeFloorTile('__hub_floor__');
  makeFloorTile('__hub_floor_seam__', { seam: true });
  makeFloorTile('__hub_floor_l__', { capLeft: true });
  makeFloorTile('__hub_floor_r__', { capRight: true });

  // 2. Stage Underside Tapered Brackets & Subtle Support Ribs (BACK, ty = 2)
  const makeUnderCap = (id, flipRight) => registerHubSprite({
    id,
    name: 'STAGE CORBEL',
    type: 'BACK',
    subType: 'BACK',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, g => {
      for (let row = 0; row < 7; row++) {
        const start = 2 + row * 2;
        if (start >= TILE) break;
        const len = TILE - start;
        if (!flipRight) {
          g.hline(start, row, len, row >= 5 ? PAL.mid : (row >= 3 ? PAL.soft : PAL.white));
          g.put(start, row, PAL.ink);
          if (row < 6) g.put(start + 1, row, PAL.ink);
        } else {
          g.hline(0, row, len, row >= 5 ? PAL.mid : (row >= 3 ? PAL.soft : PAL.white));
          g.put(len - 1, row, PAL.ink);
          if (row < 6 && len - 2 >= 0) g.put(len - 2, row, PAL.ink);
        }
      }
      if (!flipRight) {
        g.hline(14, 6, 5, PAL.ink);
        g.vline(18, 0, 7, PAL.line);
      } else {
        g.hline(0, 6, 5, PAL.ink);
        g.vline(0, 0, 7, PAL.line);
      }
    })
  });
  makeUnderCap('__hub_under_l__', false);
  makeUnderCap('__hub_under_r__', true);

  registerHubSprite({
    id: '__hub_under_rib__',
    name: 'STAGE RIB',
    type: 'BACK',
    subType: 'BACK',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, g => {
      g.rect(3, 0, 13, 3, PAL.white);
      g.hline(4, 3, 11, PAL.soft);
      g.hline(5, 4, 9, PAL.mid);
      g.hline(5, 5, 9, PAL.ink);
      g.vline(3, 0, 3, PAL.ink);
      g.vline(15, 0, 3, PAL.ink);
      g.put(4, 3, PAL.ink);
      g.put(14, 3, PAL.ink);
      g.put(4, 4, PAL.ink);
      g.put(14, 4, PAL.ink);
      g.hline(7, 2, 5, PAL.shade);
    })
  });

  // 3. Minimalist Stage Edge Balustrade Posts (BACK, tx = -19 and tx = 19, ty = 0)
  const makeRailPost = (id, flipRight) => registerHubSprite({
    id,
    name: 'EDGE RAIL',
    type: 'BACK',
    subType: 'BACK',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, g => {
      const px = flipRight ? 14 : 2;
      // Clean slender vertical post with subtle finial cap
      g.box(px, 8, 3, 11, PAL.white, PAL.ink);
      g.vline(px + 1, 9, 9, PAL.paper);
      g.hline(px - 1, 7, 5, PAL.ink);
      g.hline(px, 8, 3, PAL.white);
      // Short crisp horizontal rail extending inward
      if (!flipRight) {
        g.rect(5, 10, 11, 2, PAL.white);
        g.hline(5, 9, 12, PAL.ink);
        g.hline(5, 12, 12, PAL.ink);
        g.vline(16, 10, 2, PAL.ink);
        // Subtle lower thin bar
        g.hline(5, 15, 9, PAL.line);
        g.vline(13, 12, 7, PAL.ink);
        g.vline(14, 12, 7, PAL.soft);
      } else {
        g.rect(3, 10, 11, 2, PAL.white);
        g.hline(2, 9, 12, PAL.ink);
        g.hline(2, 12, 12, PAL.ink);
        g.vline(2, 10, 2, PAL.ink);
        g.hline(5, 15, 9, PAL.line);
        g.vline(5, 12, 7, PAL.ink);
        g.vline(4, 12, 7, PAL.soft);
      }
    })
  });
  makeRailPost('__hub_rail_l__', false);
  makeRailPost('__hub_rail_r__', true);

  // 4. Low-Profile Center Spawn Drafting Mat (BACK, tx = -2..2, ty = 0)
  const makeSpawnMat = (id, leftEnd, rightEnd) => registerHubSprite({
    id,
    name: 'CENTER MAT',
    type: 'BACK',
    subType: 'BACK',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, g => {
      const x0 = leftEnd ? 2 : 0;
      const x1 = rightEnd ? 16 : 18;
      const w = x1 - x0 + 1;
      g.rect(x0, 16, w, 3, PAL.paper);
      g.hline(x0, 16, w, PAL.line);
      g.hline(x0, 18, w, PAL.ink);
      for (let sx = x0 + 2; sx <= x1 - 2; sx += 3) {
        g.put(sx, 17, PAL.shade);
      }
      if (leftEnd) {
        g.vline(2, 16, 3, PAL.ink);
        g.put(1, 18, PAL.line);
      }
      if (rightEnd) {
        g.vline(16, 16, 3, PAL.ink);
        g.put(17, 18, PAL.line);
      }
    })
  });
  makeSpawnMat('__hub_mat_l__', true, false);
  makeSpawnMat('__hub_mat_m__', false, false);
  makeSpawnMat('__hub_mat_r__', false, true);

  // 5. Crisp 6px Floating One-Way Platforms with Clean Tapered End Caps
  const makePlatTile = (id, capLeft, capRight) => registerHubSprite({
    id,
    name: 'FLOATING PLATFORM',
    type: 'SOLID',
    subType: 'ONE-WAY',
    surfaceSound: 'STONE',
    fxColors: { main: PAL.white, light: PAL.white, secondary: PAL.shade },
    pixels: makePixels(TILE, g => {
      g.rect(0, 0, TILE, 6, PAL.white);
      g.hline(0, 3, TILE, PAL.paper);
      g.hline(0, 4, TILE, PAL.soft);
      g.hline(0, 0, TILE, PAL.ink);
      g.hline(0, 5, TILE, PAL.ink);
      if (capLeft) {
        g.vline(0, 0, 5, PAL.ink);
        g.put(0, 5, null);
        g.put(1, 5, PAL.ink);
        g.vline(1, 1, 4, PAL.soft);
        // Delicate tapered underside lip
        g.hline(3, 6, 6, PAL.mid);
        g.put(3, 6, PAL.line);
        g.hline(4, 7, 4, PAL.line);
      }
      if (capRight) {
        g.vline(18, 0, 5, PAL.ink);
        g.put(18, 5, null);
        g.put(17, 5, PAL.ink);
        g.vline(17, 1, 4, PAL.soft);
        g.hline(10, 6, 6, PAL.mid);
        g.put(15, 6, PAL.line);
        g.hline(11, 7, 4, PAL.line);
      }
    })
  });
  makePlatTile('__hub_plat__', false, false);
  makePlatTile('__hub_plat_l__', true, false);
  makePlatTile('__hub_plat_r__', false, true);

  // 6. Upgraded Slatted White Studio Bench (29x29 BACK, SIT — seat top at y = 21)
  registerHubSprite({
    id: '__hub_bench__',
    name: 'STUDIO BENCH',
    type: 'BACK',
    subType: 'BACK',
    poseAction: 'SIT',
    size: 29,
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(29, g => {
      // Backrest uprights
      g.vline(5, 14, 7, PAL.ink);
      g.vline(23, 14, 7, PAL.ink);
      // Clean horizontal backrest slat
      g.box(4, 14, 21, 4, PAL.white, PAL.ink);
      g.hline(5, 16, 19, PAL.soft);
      // Slim side armrests
      g.box(2, 18, 3, 5, PAL.white, PAL.ink);
      g.box(24, 18, 3, 5, PAL.white, PAL.ink);
      // Seat slab (top at y = 21 matches player SIT baseline)
      g.box(3, 21, 23, 3, PAL.white, PAL.ink);
      g.hline(4, 22, 21, PAL.paper);
      // Subtle under-seat shadow rail
      g.hline(6, 24, 17, PAL.shade);
      // Four crisp slender legs
      g.vline(5, 24, 5, PAL.ink);
      g.vline(6, 24, 4, PAL.soft);
      g.vline(23, 24, 5, PAL.ink);
      g.vline(22, 24, 4, PAL.soft);
      // Foot pads
      g.hline(4, 28, 3, PAL.ink);
      g.hline(22, 28, 3, PAL.ink);
    })
  });

  // 7. Compact Studio Stool (19x19 BACK, SIT — seat top at y = 11)
  registerHubSprite({
    id: '__hub_stool__',
    name: 'STUDIO STOOL',
    type: 'BACK',
    subType: 'BACK',
    poseAction: 'SIT',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, g => {
      g.box(4, 11, 11, 3, PAL.white, PAL.ink);
      g.hline(5, 12, 9, PAL.paper);
      g.vline(6, 14, 5, PAL.ink);
      g.vline(12, 14, 5, PAL.ink);
      g.hline(7, 16, 5, PAL.line);
      g.hline(5, 18, 2, PAL.ink);
      g.hline(12, 18, 2, PAL.ink);
    })
  });

  // 8. Plump High-Perch Meditation Cushion (19x19 BACK, SIT)
  registerHubSprite({
    id: '__hub_cushion__',
    name: 'FLOOR CUSHION',
    type: 'BACK',
    subType: 'BACK',
    poseAction: 'SIT',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, g => {
      g.rect(3, 13, 13, 5, PAL.white);
      g.hline(4, 12, 11, PAL.ink);
      g.hline(4, 18, 11, PAL.ink);
      g.vline(2, 14, 4, PAL.ink);
      g.vline(16, 14, 4, PAL.ink);
      g.put(3, 13, PAL.ink);
      g.put(15, 13, PAL.ink);
      g.put(3, 17, PAL.ink);
      g.put(15, 17, PAL.ink);
      // Soft pillow shading & center tuft stitch
      g.hline(4, 16, 11, PAL.soft);
      g.hline(5, 17, 9, PAL.mid);
      g.put(9, 14, PAL.line);
      g.put(8, 15, PAL.shade);
      g.put(10, 15, PAL.shade);
    })
  });

  // 9. Minimalist Side Table + Gently Steaming Cup (19x19 BACK, 4 frames)
  registerHubSprite({
    id: '__hub_table_cup__',
    name: 'SIDE TABLE',
    type: 'BACK',
    subType: 'BACK',
    fps: 2.5,
    backOpts: { ...defaultBackOpts(), smartFill: false },
    framePixels: [0, 1, 2, 3].map(f => makePixels(TILE, g => {
      // Minimal low studio table
      g.box(2, 12, 15, 2, PAL.white, PAL.ink);
      g.vline(4, 14, 5, PAL.ink);
      g.vline(14, 14, 5, PAL.ink);
      g.hline(5, 16, 9, PAL.shade);
      // Small ceramic mug
      g.box(7, 8, 5, 4, PAL.white, PAL.ink);
      g.hline(8, 10, 3, PAL.soft);
      g.put(12, 9, PAL.ink);
      g.put(12, 10, PAL.ink);
      // Delicate rising 1px steam wisp
      const steam = [
        [[9, 6, PAL.line], [10, 4, PAL.shade]],
        [[10, 6, PAL.line], [9, 4, PAL.shade], [10, 2, PAL.mid]],
        [[9, 5, PAL.line], [10, 3, PAL.shade]],
        [[8, 6, PAL.line], [9, 5, PAL.shade], [9, 3, PAL.mid]]
      ][f];
      for (const [sx, sy, col] of steam) g.put(sx, sy, col);
    }))
  });

  // 10. Sketchbook Stack & Tiny Pencil Cup (19x19 BACK)
  registerHubSprite({
    id: '__hub_books__',
    name: 'SKETCHBOOKS',
    type: 'BACK',
    subType: 'BACK',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, g => {
      // Lower sketchbook
      g.box(2, 15, 10, 4, PAL.white, PAL.ink);
      g.hline(3, 17, 8, PAL.soft);
      // Upper slightly offset sketchbook
      g.box(3, 12, 9, 4, PAL.white, PAL.ink);
      g.hline(4, 13, 7, PAL.paper);
      // Tiny amber bookmark ribbon pixel
      g.put(6, 14, PAL.amber);
      g.put(6, 15, PAL.amberD);
      // Slender pencil cup beside stack
      g.box(13, 13, 4, 6, PAL.white, PAL.ink);
      g.vline(14, 14, 4, PAL.soft);
      // Two tiny ink pencils peeking out
      g.line(14, 10, 14, 12, PAL.ink);
      g.put(14, 9, PAL.amber);
      g.line(16, 10, 15, 12, PAL.slate);
    })
  });

  // 11. Minimalist Potted Studio Plant (19x19 BACK, gentle 2-frame leaf sway)
  registerHubSprite({
    id: '__hub_plant__',
    name: 'POTTED PLANT',
    type: 'BACK',
    subType: 'BACK',
    fps: 1,
    backOpts: { ...defaultBackOpts(), smartFill: false },
    framePixels: [0, 1].map(f => makePixels(TILE, g => {
      // Crisp geometric ceramic planter
      g.box(5, 12, 9, 2, PAL.white, PAL.ink);
      g.rect(6, 14, 7, 5, PAL.white);
      g.vline(6, 14, 5, PAL.ink);
      g.vline(12, 14, 5, PAL.ink);
      g.hline(6, 18, 7, PAL.ink);
      g.hline(7, 14, 5, PAL.soft);
      g.vline(11, 14, 4, PAL.soft);
      // Stem
      g.vline(9, 7, 5, PAL.ink);
      const sw = f === 0 ? 0 : 1;
      // Left muted-sage leaf
      g.rect(5 + sw, 7, 3, 2, PAL.sage);
      g.put(6 + sw, 7, PAL.sageH);
      g.hline(5 + sw, 6, 3, PAL.ink);
      g.put(4 + sw, 7, PAL.ink);
      g.hline(5 + sw, 9, 4, PAL.ink);
      // Right muted-sage leaf
      g.rect(11, 8 - sw, 3, 2, PAL.sage);
      g.put(12, 8 - sw, PAL.sageH);
      g.hline(11, 7 - sw, 3, PAL.ink);
      g.put(14, 8 - sw, PAL.ink);
      g.hline(10, 10 - sw, 4, PAL.ink);
      // Top small sprout
      g.rect(8 + sw, 4, 2, 2, PAL.sageH);
      g.put(8 + sw, 3, PAL.ink);
      g.put(9 + sw, 3, PAL.ink);
      g.put(7 + sw, 4, PAL.ink);
      g.put(10 + sw, 5, PAL.ink);
    }))
  });

  // 12. Tall Minimalist Studio Floor Lamp (29x29 BACK, subtle warm amber bulb glint)
  registerHubSprite({
    id: '__hub_lamp__',
    name: 'STUDIO LAMP',
    type: 'BACK',
    subType: 'BACK',
    fps: 1.5,
    backOpts: { ...defaultBackOpts(), smartFill: false },
    framePixels: [0, 1].map(f => makePixels(29, g => {
      // Weighted circular flat base
      g.box(11, 26, 11, 3, PAL.white, PAL.ink);
      g.hline(12, 27, 9, PAL.soft);
      // Slender vertical ink pole with subtle arch neck
      g.vline(16, 6, 20, PAL.ink);
      g.vline(17, 7, 19, PAL.soft);
      g.hline(11, 5, 6, PAL.ink);
      g.put(10, 6, PAL.ink);
      // Crisp white angled lamp shade
      g.rect(7, 7, 7, 4, PAL.white);
      g.hline(8, 6, 5, PAL.ink);
      g.vline(7, 7, 4, PAL.ink);
      g.vline(13, 7, 4, PAL.ink);
      g.put(6, 10, PAL.ink);
      g.put(14, 10, PAL.ink);
      g.hline(6, 11, 9, PAL.ink);
      g.hline(8, 9, 5, PAL.soft);
      // Tiny warm amber filament dot underneath shade (quiet 2-frame pulse)
      g.put(10, 11, f === 0 ? PAL.amberH : PAL.amber);
      g.put(10, 12, f === 0 ? PAL.amber : PAL.amberH);
      if (f === 0) {
        g.put(9, 12, PAL.warmBg);
        g.put(11, 12, PAL.warmBg);
      }
    }))
  });

  // 13. Upgraded Architectural Home Doorway (29x29 TRANSPORTING -> HOME WORLD)
  registerHubSprite({
    id: '__hub_portal_home__',
    name: 'HOME DOOR',
    type: 'TRANSPORTING',
    subType: 'ON TOUCH',
    size: 29,
    fps: 1.5,
    customText: HUB_HOME_DEST_TOKEN,
    fxColors: { main: PAL.white, light: PAL.soft, secondary: PAL.ink },
    framePixels: [0, 1].map(f => makePixels(29, g => {
      // Outer architectural casing (x = 5..23, y = 1..28)
      g.box(5, 1, 19, 28, PAL.white, PAL.ink);
      g.vline(6, 2, 25, PAL.paper);
      g.vline(22, 2, 25, PAL.soft);
      // Clean transom window pane at top of doorframe
      g.box(7, 3, 15, 4, f === 0 ? PAL.paper : PAL.warmBg, PAL.ink);
      g.vline(14, 4, 2, PAL.line);
      if (f === 1) {
        g.put(9, 4, PAL.amberH);
        g.put(19, 4, PAL.amberH);
      }
      // Recessed door leaf
      g.box(7, 8, 15, 20, PAL.paper, PAL.ink);
      // Upper & lower recessed panel moldings
      g.box(9, 10, 11, 6, PAL.white, PAL.shade);
      g.box(9, 18, 11, 7, PAL.white, PAL.shade);
      // Crisp doorknob + tiny keyhole tick
      g.rect(18, 17, 2, 2, PAL.ink);
      g.put(18, 17, PAL.slate);
      // Wide clean threshold sill
      g.box(3, 26, 23, 3, PAL.white, PAL.ink);
      g.hline(4, 27, 21, PAL.soft);
    }))
  });

  // 14. Upgraded White Studio Upright Piano (29x29 INSTRUMENT -> FELT PIANO)
  registerHubSprite({
    id: '__hub_piano__',
    name: 'UPRIGHT PIANO',
    type: 'INSTRUMENT',
    subType: 'KEYBOARD',
    size: 29,
    instrumentOpts: { ...defaultInstrumentOpts(), voice: 'FELT_PIANO', octave: 4 },
    fxColors: { main: PAL.white, light: PAL.soft, secondary: PAL.ink },
    pixels: makePixels(29, g => {
      // Sheet music page resting on top
      g.box(9, 2, 11, 6, PAL.white, PAL.ink);
      g.vline(14, 3, 4, PAL.shade);
      g.hline(10, 4, 3, PAL.line);
      g.hline(16, 4, 3, PAL.line);
      g.hline(10, 6, 3, PAL.line);
      g.hline(16, 6, 2, PAL.line);
      // Upper cabinet body
      g.box(4, 7, 21, 9, PAL.white, PAL.ink);
      g.hline(5, 8, 19, PAL.paper);
      g.box(6, 9, 17, 5, PAL.paper, PAL.mid);
      // Protruding keyboard deck
      g.box(2, 15, 25, 5, PAL.white, PAL.ink);
      g.hline(3, 18, 23, PAL.soft);
      // Crisp black & white keys
      for (let kx = 4; kx <= 24; kx += 2) {
        g.put(kx, 16, PAL.ink);
        if (kx % 6 !== 2) g.put(kx, 17, PAL.ink);
      }
      // Lower console & slender side legs
      g.box(5, 20, 19, 9, PAL.white, PAL.ink);
      g.vline(6, 21, 7, PAL.soft);
      g.vline(22, 21, 7, PAL.soft);
      g.hline(7, 21, 15, PAL.mid);
      // Two tiny subtle brass pedals
      g.put(12, 26, PAL.amberD);
      g.put(12, 27, PAL.amber);
      g.put(16, 26, PAL.amberD);
      g.put(16, 27, PAL.amber);
      // Side leg foot caps
      g.hline(4, 28, 21, PAL.ink);
    })
  });

  // 15. Minimalist Tabletop Kalimba / Celesta Stand (29x29 INSTRUMENT -> KALIMBA)
  registerHubSprite({
    id: '__hub_kalimba__',
    name: 'STUDIO KALIMBA',
    type: 'INSTRUMENT',
    subType: 'KEYBOARD',
    size: 29,
    instrumentOpts: { ...defaultInstrumentOpts(), voice: 'KALIMBA', octave: 5 },
    fxColors: { main: PAL.white, light: PAL.soft, secondary: PAL.ink },
    pixels: makePixels(29, g => {
      // Sleek white tabletop acoustic soundboard
      g.box(5, 13, 19, 7, PAL.white, PAL.ink);
      g.hline(6, 18, 17, PAL.soft);
      // Acoustic bridge bar
      g.hline(7, 15, 15, PAL.ink);
      // Graduated metallic-ink kalimba tines
      const tineHeights = [2, 3, 4, 5, 4, 3, 2];
      for (let i = 0; i < tineHeights.length; i++) {
        const tx = 8 + i * 2;
        const th = tineHeights[i];
        g.vline(tx, 14 - th, th + 1, i === 3 ? PAL.amberD : PAL.ink);
        g.put(tx, 14 - th, i === 3 ? PAL.amber : PAL.slate);
      }
      // Subtle acoustic rosette dot
      g.rect(13, 17, 3, 2, PAL.mid);
      g.put(14, 17, PAL.slate);
      // Slender splayed studio legs & crossbar
      g.line(7, 20, 5, 28, PAL.ink);
      g.line(21, 20, 23, 28, PAL.ink);
      g.hline(7, 24, 15, PAL.line);
      g.hline(4, 28, 3, PAL.ink);
      g.hline(22, 28, 3, PAL.ink);
    })
  });

  // 16. Minimalist Pixel Drafting Easel (29x29 BACK)
  registerHubSprite({
    id: '__hub_easel__',
    name: 'DRAFTING EASEL',
    type: 'BACK',
    subType: 'BACK',
    size: 29,
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(29, g => {
      // Top tripod finial & rear leg
      g.vline(14, 2, 25, PAL.line);
      // Front splayed tripod legs
      g.line(10, 19, 7, 28, PAL.ink);
      g.line(18, 19, 21, 28, PAL.ink);
      g.hline(8, 24, 13, PAL.shade);
      // Framed white pixel canvas
      g.box(6, 4, 17, 15, PAL.white, PAL.ink);
      g.box(7, 5, 15, 13, PAL.paper, PAL.soft);
      // Tiny charming monochrome doodle sketch on canvas (mini horizon + amber sun pixel)
      g.hline(8, 14, 13, PAL.line);
      g.line(9, 14, 12, 10, PAL.slate);
      g.line(12, 10, 15, 14, PAL.slate);
      g.line(14, 13, 17, 11, PAL.line);
      g.line(17, 11, 20, 14, PAL.line);
      g.rect(17, 7, 2, 2, PAL.amber);
      // Narrow canvas tray ledge with tiny paint dabs
      g.box(5, 18, 19, 2, PAL.white, PAL.ink);
      g.put(8, 17, PAL.sage);
      g.put(10, 17, PAL.amber);
      g.put(14, 2, PAL.ink);
      g.put(14, 3, PAL.ink);
    })
  });

  // 17. Upgraded Minimalist Studio Daybed (29x29 THING BEHIND, LAY — mattress top at y = 23)
  registerHubSprite({
    id: '__hub_bed__',
    name: 'LOUNGE DAYBED',
    type: 'THING',
    subType: 'BEHIND',
    poseAction: 'LAY',
    size: 29,
    thingOpts: { ...defaultThingOpts() },
    pixels: makePixels(29, g => {
      // Clean minimalist headboard & low foot-rail
      g.box(1, 18, 3, 11, PAL.white, PAL.ink);
      g.box(25, 22, 3, 7, PAL.white, PAL.ink);
      // Plump crisp pillow on left
      g.box(4, 20, 7, 3, PAL.white, PAL.ink);
      g.hline(5, 21, 5, PAL.paper);
      // Wide mattress frame (top at y = 23 aligns flush with player LAY pose)
      g.box(3, 23, 23, 3, PAL.white, PAL.ink);
      g.hline(4, 24, 21, PAL.paper);
      // Folded soft grey knit throw across foot half
      g.rect(16, 23, 9, 3, PAL.soft);
      g.hline(16, 23, 9, PAL.ink);
      g.hline(16, 25, 9, PAL.ink);
      g.vline(16, 23, 3, PAL.line);
      g.hline(17, 24, 7, PAL.mid);
      // Clean legs
      g.vline(4, 26, 3, PAL.ink);
      g.vline(24, 26, 3, PAL.ink);
      g.hline(5, 26, 19, PAL.shade);
    })
  });

  // 18. Minimalist Standing Pendulum Arch Sculpture (29x29 BACK, 4 frames)
  registerHubSprite({
    id: '__hub_pendulum__',
    name: 'TIME PENDULUM',
    type: 'BACK',
    subType: 'BACK',
    size: 29,
    fps: 2,
    backOpts: { ...defaultBackOpts(), smartFill: false },
    framePixels: [0, 1, 2, 3].map(f => makePixels(29, g => {
      // Clean rectangular studio plinth
      g.box(6, 25, 17, 4, PAL.white, PAL.ink);
      g.hline(7, 27, 15, PAL.soft);
      // Tall open minimalist arch frame
      g.vline(8, 7, 18, PAL.ink);
      g.vline(20, 7, 18, PAL.ink);
      g.hline(10, 5, 9, PAL.ink);
      g.put(9, 6, PAL.ink);
      g.put(19, 6, PAL.ink);
      // Delicate inner arch trim
      g.vline(9, 8, 17, PAL.soft);
      g.vline(19, 8, 17, PAL.soft);
      // Pivot pin at arch apex
      g.put(14, 6, PAL.ink);
      // Gently swinging crisp pendulum rod & bob
      const bobPositions = [
        [11, 20],
        [14, 21],
        [17, 20],
        [14, 21]
      ];
      const [bx, by] = bobPositions[f];
      g.line(14, 7, bx, by, PAL.line);
      g.rect(bx - 1, by - 1, 3, 3, PAL.white);
      g.hline(bx - 1, by - 1, 3, PAL.ink);
      g.hline(bx - 1, by + 1, 3, PAL.ink);
      g.put(bx - 1, by, PAL.ink);
      g.put(bx + 1, by, PAL.ink);
      g.put(bx, by, f === 1 || f === 3 ? PAL.amber : PAL.slate);
    }))
  });

  // 19. Minimalist Studio Bonsai in Ceramic Dish (29x29 BACK, gentle 2-frame sway)
  registerHubSprite({
    id: '__hub_bonsai__',
    name: 'STUDIO BONSAI',
    type: 'BACK',
    subType: 'BACK',
    size: 29,
    fps: 1,
    backOpts: { ...defaultBackOpts(), smartFill: false },
    framePixels: [0, 1].map(f => makePixels(29, g => {
      // Shallow white ceramic dish & tiny feet
      g.box(6, 23, 17, 4, PAL.white, PAL.ink);
      g.hline(7, 25, 15, PAL.soft);
      g.hline(8, 27, 3, PAL.ink);
      g.hline(18, 27, 3, PAL.ink);
      g.hline(8, 28, 3, PAL.ink);
      g.hline(18, 28, 3, PAL.ink);
      // Soil line
      g.hline(8, 22, 13, PAL.line);
      // Graceful curved charcoal trunk & branch
      g.line(13, 22, 12, 17, PAL.ink);
      g.line(14, 22, 13, 17, PAL.slate);
      g.line(12, 17, 15, 13, PAL.ink);
      g.line(13, 18, 9, 15, PAL.ink);
      const sw = f === 0 ? 0 : 1;
      // Lower-left sage canopy pad
      g.rect(6, 12 + sw, 6, 3, PAL.sage);
      g.hline(7, 12 + sw, 4, PAL.sageH);
      g.hline(7, 11 + sw, 4, PAL.ink);
      g.hline(6, 15 + sw, 6, PAL.ink);
      g.vline(5, 12 + sw, 3, PAL.ink);
      g.vline(12, 12 + sw, 3, PAL.ink);
      // Upper-right sage canopy pad
      g.rect(13 + sw, 8, 8, 4, PAL.sage);
      g.hline(14 + sw, 8, 6, PAL.sageH);
      g.hline(14 + sw, 11, 6, PAL.sageD);
      g.hline(14 + sw, 7, 6, PAL.ink);
      g.hline(13 + sw, 12, 8, PAL.ink);
      g.vline(12 + sw, 8, 4, PAL.ink);
      g.vline(21 + sw, 8, 4, PAL.ink);
    }))
  });

  // 20. High-Perch Paper Origami Bird on Mini Cube Plinth (19x19 BACK, 2 frames)
  registerHubSprite({
    id: '__hub_origami__',
    name: 'PAPER CRANE',
    type: 'BACK',
    subType: 'BACK',
    fps: 1,
    backOpts: { ...defaultBackOpts(), smartFill: false },
    framePixels: [0, 1].map(f => makePixels(TILE, g => {
      // Minimal white studio cube plinth
      g.box(5, 13, 9, 6, PAL.white, PAL.ink);
      g.vline(6, 14, 4, PAL.paper);
      g.vline(12, 14, 4, PAL.soft);
      g.hline(6, 17, 7, PAL.mid);
      // Crisp folded paper crane silhouette
      const wingY = f === 0 ? 7 : 6;
      // Folded body triangle
      g.rect(7, 10, 5, 2, PAL.white);
      g.hline(6, 12, 7, PAL.ink);
      g.put(6, 11, PAL.ink);
      g.put(12, 11, PAL.ink);
      g.hline(7, 11, 5, PAL.soft);
      // Neck & beak (left)
      g.line(7, 10, 5, 7, PAL.ink);
      g.put(4, 7, PAL.ink);
      g.put(6, 9, PAL.white);
      // Tail spike (right)
      g.line(12, 10, 14, 7, PAL.ink);
      g.put(12, 9, PAL.white);
      // Crisp folded central wing
      g.line(8, 10, 10, wingY, PAL.ink);
      g.line(10, wingY, 11, 10, PAL.ink);
      g.rect(9, wingY + 1, 2, 10 - (wingY + 1), PAL.white);
      g.put(10, wingY + 1, PAL.paper);
    }))
  });

  // 21. Built-in Hub Ambient-Techno Soundtrack Marker (audio engine stays untouched!)
  registerHubSprite({
    id: '__hub_theme__',
    name: 'HUB THEME',
    type: 'MUSIC',
    subType: 'AUTO LOOP',
    pixels: createEmptyPixels(TILE),
    musicOpts: sanitizeMusicOpts({
      preset: 'HUB_SANCTUARY',
      bpm: 96,
      steps: 64,
      scale: 'MINOR',
      rootMidi: 62,
      melodyVoice: 'BELL',
      harmonyVoice: 'SYNTH',
      bassVoice: 'SYNTH',
      volume: 0.76,
      reverb: 0.68,
      swing: 0,
      chanVols: { melody: 0.85, harmony: 0.76, bass: 0.80, drums: 0.35 },
      hideInPlay: true,
      range: 36,
      melody: [[0, 74, 4], [8, 76, 4], [16, 81, 4], [24, 79, 4]],
      harmony: [[0, 62, 8], [0, 69, 8], [16, 65, 8], [16, 72, 8]],
      bass: [[0, 50, 8], [16, 45, 8]],
      drums: []
    })
  });
}

export function getBuiltinHubSprite(id) {
  if (!isBuiltinHubSpriteId(id)) return null;
  buildHubSpritesOnce();
  return builtinHubSprites.get(id) || null;
}

/* =========================================================================
   HOLLOW WHITE-SPACE HUB LAYOUT
   ========================================================================= */
export function getHubWorld() {
  buildHubSpritesOnce();
  if (hubWorldSingleton) return hubWorldSingleton;

  const bg = {};
  const main = {};
  const fg = {};
  const setBg = (tx, ty, id) => { bg[`${tx},${ty}`] = id; };
  const setMain = (tx, ty, id) => { main[`${tx},${ty}`] = id; };

  // Main architectural white stage floor (tx = -19 .. +19, ty = 1)
  for (let tx = -19; tx <= 19; tx++) {
    let id = '__hub_floor__';
    if (tx === -19) id = '__hub_floor_l__';
    else if (tx === 19) id = '__hub_floor_r__';
    else if (tx % 4 === 0) id = '__hub_floor_seam__';
    setMain(tx, 1, id);
  }

  // Clean underside stage corbels & subtle support ribs (ty = 2)
  setBg(-19, 2, '__hub_under_l__');
  setBg(19, 2, '__hub_under_r__');
  setBg(-11, 2, '__hub_under_rib__');
  setBg(0, 2, '__hub_under_rib__');
  setBg(11, 2, '__hub_under_rib__');

  // Minimalist edge balustrade posts bookending the floating stage
  setBg(-19, 0, '__hub_rail_l__');
  setBg(19, 0, '__hub_rail_r__');

  // Low-profile center spawn drafting mat (tx = -2..2, ty = 0)
  setBg(-2, 0, '__hub_mat_l__');
  setBg(-1, 0, '__hub_mat_m__');
  setBg(0, 0, '__hub_mat_m__');
  setBg(1, 0, '__hub_mat_m__');
  setBg(2, 0, '__hub_mat_r__');

  // Symmetrical multi-level floating platforms + two quiet high outer perches
  const buildPlat = (x0, x1, ty) => {
    for (let tx = x0; tx <= x1; tx++) {
      const id = tx === x0 ? '__hub_plat_l__' : (tx === x1 ? '__hub_plat_r__' : '__hub_plat__');
      setMain(tx, ty, id);
    }
  };
  buildPlat(-13, -7, -1);   // Mid-left studio nook
  buildPlat(7, 13, -1);     // Mid-right music/chime nook
  buildPlat(-5, 5, -3);     // Upper-center lounge loft
  buildPlat(-17, -15, -3);  // Left high lookout perch
  buildPlat(15, 17, -3);    // Right high lookout perch

  // Classic crisp SPRITELAB logo floating above the loft
  placeMultiTile(setBg, '__hub_logo', -3, -8);

  // Main Floor — Left arrival & quiet seating
  setMain(-15, 0, '__hub_portal_home__');
  setBg(-12, 0, '__hub_plant__');
  setBg(-6, 0, '__hub_bench__');
  setBg(-4, 0, '__hub_table_cup__');

  // Main Floor — Right studio seating & upright piano corner
  setBg(4, 0, '__hub_books__');
  setBg(6, 0, '__hub_bench__');
  setBg(11, 0, '__hub_stool__');
  setMain(13, 0, '__hub_piano__');
  setBg(16, 0, '__hub_lamp__');

  // Mid-Left Studio Deck — Drafting easel & stool
  setBg(-11, -2, '__hub_easel__');
  setBg(-9, -2, '__hub_stool__');

  // Mid-Right Chime Deck — Playable kalimba & potted sprout
  setMain(10, -2, '__hub_kalimba__');
  setBg(12, -2, '__hub_plant__');

  // Upper-Center Loft — Standing pendulum, lounge daybed & bonsai
  setBg(-3, -4, '__hub_pendulum__');
  setBg(0, -4, '__hub_bed__');
  setBg(3, -4, '__hub_bonsai__');

  // High Outer Perches — Meditation cushion & paper crane sculpture
  setBg(-16, -4, '__hub_cushion__');
  setBg(16, -4, '__hub_origami__');

  hubWorldSingleton = {
    id: HUB_WORLD_ID,
    name: 'SPRITELAB HUB',
    parentWorldId: null,
    bgmSpriteId: '__hub_theme__',
    backdropColor: '#f5f6f8',
    backdropStyle: 'terminal',
    gravityScale: 1,
    isHub: true,
    updatedAt: 1,
    spawn: { x: 0, y: 0 },
    playerPos: { x: 0, y: 0 },
    layers: { bg, main, fg },
    orient: { bg: {}, main: {}, fg: {} },
    wires: [],
    joints: [],
    scenery: { layers: [] }
  };
  return hubWorldSingleton;
}
