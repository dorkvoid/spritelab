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
   A hollow, bare, quiet white space for players to gather, chat, and hang
   out — crisp 1px line-art geometry suspended over a subtle light grid,
   three simple floating platforms, the classic SPRITELAB wordmark, a door
   home, quiet seating, and a minimal playable piano.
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

/* Stark, calm monochrome drafting palette + single subtle amber logo dot */
const PAL = {
  white:  '#ffffff',
  paper:  '#f5f6f8',
  soft:   '#e9ecf1',
  shade:  '#cfd5df',
  line:   '#8b94a3',
  ink:    '#232730',
  amberH: '#ffb970',
  amber:  '#f28c38',
  amberD: '#c7641c'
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
  return { put, rect, hline, vline, w, h };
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
   Just the crisp pixel logo floating quietly in the blank white room —
   matte charcoal outline, pure white letters, subtle amber "i" dot.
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
  const offX = 6; // centers 120px wordmark cleanly inside 7*19 = 133px
  const offY = 9;
  registerMultiTile({
    prefix: '__hub_logo',
    name: 'SPRITELAB LOGO',
    cols: 7,
    rows: 2,
    painter: g => {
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

  // 1. Clean Hollow Outlined White Stage Floor (middle + left cap + right cap)
  const makeFloorTile = (id, capLeft, capRight) => registerHubSprite({
    id,
    name: 'BLANK STAGE FLOOR',
    type: 'SOLID',
    subType: 'SOLID',
    surfaceSound: 'STONE',
    fxColors: { main: PAL.white, light: PAL.white, secondary: PAL.shade },
    pixels: makePixels(TILE, g => {
      g.rect(0, 0, TILE, TILE, PAL.white);
      g.hline(0, 0, TILE, PAL.ink);
      g.hline(0, 17, TILE, PAL.soft);
      g.hline(0, 18, TILE, PAL.ink);
      if (capLeft) {
        g.vline(0, 0, TILE, PAL.ink);
        g.vline(1, 1, TILE - 2, PAL.soft);
      }
      if (capRight) {
        g.vline(18, 0, TILE, PAL.ink);
        g.vline(17, 1, TILE - 2, PAL.soft);
      }
    })
  });
  makeFloorTile('__hub_floor__', false, false);
  makeFloorTile('__hub_floor_l__', true, false);
  makeFloorTile('__hub_floor_r__', false, true);

  // 2. Thin Clean Floating One-Way Platforms (middle + left cap + right cap)
  const makePlatTile = (id, capLeft, capRight) => registerHubSprite({
    id,
    name: 'FLOATING PLATFORM',
    type: 'SOLID',
    subType: 'ONE-WAY',
    surfaceSound: 'STONE',
    fxColors: { main: PAL.white, light: PAL.white, secondary: PAL.shade },
    pixels: makePixels(TILE, g => {
      g.rect(0, 0, TILE, 5, PAL.white);
      g.hline(0, 0, TILE, PAL.ink);
      g.hline(0, 3, TILE, PAL.soft);
      g.hline(0, 4, TILE, PAL.ink);
      if (capLeft) g.vline(0, 0, 5, PAL.ink);
      if (capRight) g.vline(18, 0, 5, PAL.ink);
    })
  });
  makePlatTile('__hub_plat__', false, false);
  makePlatTile('__hub_plat_l__', true, false);
  makePlatTile('__hub_plat_r__', false, true);

  // 3. Minimal Outlined Bench (SIT)
  registerHubSprite({
    id: '__hub_bench__',
    name: 'BENCH',
    type: 'BACK',
    subType: 'BACK',
    poseAction: 'SIT',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, g => {
      g.rect(1, 11, 17, 3, PAL.white);
      g.hline(1, 11, 17, PAL.ink);
      g.hline(1, 13, 17, PAL.ink);
      g.vline(1, 11, 3, PAL.ink);
      g.vline(17, 11, 3, PAL.ink);
      g.vline(3, 14, 5, PAL.ink);
      g.vline(15, 14, 5, PAL.ink);
    })
  });

  // 4. Minimal Outlined Daybed (LAY)
  registerHubSprite({
    id: '__hub_bed__',
    name: 'REST MAT',
    type: 'THING',
    subType: 'BEHIND',
    poseAction: 'LAY',
    thingOpts: { ...defaultThingOpts() },
    pixels: makePixels(TILE, g => {
      g.rect(1, 13, 17, 3, PAL.white);
      g.hline(1, 13, 17, PAL.ink);
      g.hline(1, 15, 17, PAL.ink);
      g.vline(1, 13, 3, PAL.ink);
      g.vline(17, 13, 3, PAL.ink);
      g.rect(2, 11, 4, 2, PAL.white);
      g.hline(2, 11, 4, PAL.ink);
      g.vline(2, 11, 2, PAL.ink);
      g.vline(5, 11, 2, PAL.ink);
      g.vline(3, 16, 3, PAL.ink);
      g.vline(15, 16, 3, PAL.ink);
    })
  });

  // 5. Stark Minimalist Home Doorway (29x29 TRANSPORTING -> HOME WORLD)
  registerHubSprite({
    id: '__hub_portal_home__',
    name: 'HOME DOOR',
    type: 'TRANSPORTING',
    subType: 'ON TOUCH',
    size: 29,
    fps: 2,
    customText: HUB_HOME_DEST_TOKEN,
    fxColors: { main: PAL.white, light: PAL.soft, secondary: PAL.ink },
    framePixels: [0, 1].map(f => makePixels(29, g => {
      // Simple crisp rectangular doorway outline (x = 7..21, y = 4..28)
      g.rect(7, 4, 15, 25, PAL.white);
      g.hline(7, 4, 15, PAL.ink);
      g.vline(7, 4, 25, PAL.ink);
      g.vline(21, 4, 25, PAL.ink);
      // Quiet recessed inner door face
      g.rect(9, 6, 11, 23, f === 0 ? PAL.paper : PAL.soft);
      g.hline(9, 6, 11, PAL.shade);
      g.vline(9, 6, 23, PAL.shade);
      g.vline(19, 6, 23, PAL.shade);
      // Single minimal doorknob dot
      g.put(17, 17, PAL.ink);
      // Clean threshold line
      g.hline(5, 28, 19, PAL.ink);
    }))
  });

  // 6. Clean Minimal White Pixel Keyboard (29x29 PLAYABLE INSTRUMENT)
  registerHubSprite({
    id: '__hub_piano__',
    name: 'PIANO',
    type: 'INSTRUMENT',
    subType: 'PLAYABLE',
    size: 29,
    instrumentOpts: { ...defaultInstrumentOpts(), voice: 'FELT_PIANO', baseOctave: 4 },
    fxColors: { main: PAL.white, light: PAL.soft, secondary: PAL.ink },
    pixels: makePixels(29, g => {
      // Simple flat outlined upright keyboard frame
      g.rect(4, 14, 21, 5, PAL.white);
      g.hline(4, 14, 21, PAL.ink);
      g.hline(4, 18, 21, PAL.ink);
      g.vline(4, 14, 5, PAL.ink);
      g.vline(24, 14, 5, PAL.ink);
      // Crisp black & white keys
      for (let kx = 6; kx <= 22; kx += 2) {
        g.put(kx, 15, PAL.ink);
        if (kx % 6 !== 2) g.put(kx, 16, PAL.ink);
      }
      // Simple music rest wireframe on top
      g.hline(9, 10, 11, PAL.ink);
      g.vline(9, 10, 4, PAL.ink);
      g.vline(19, 10, 4, PAL.ink);
      g.rect(10, 11, 9, 3, PAL.white);
      // Two clean slender legs
      g.vline(6, 19, 10, PAL.ink);
      g.vline(22, 19, 10, PAL.ink);
      g.hline(5, 28, 3, PAL.ink);
      g.hline(21, 28, 3, PAL.ink);
    })
  });

  // 7. Built-in Hub Ambient-Techno Soundtrack Marker (audio engine stays untouched!)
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
   HOLLOW BLANK-SPACE HUB LAYOUT
   ========================================================================= */
export function getHubWorld() {
  buildHubSpritesOnce();
  if (hubWorldSingleton) return hubWorldSingleton;

  const bg = {};
  const main = {};
  const fg = {};
  const setBg = (tx, ty, id) => { bg[`${tx},${ty}`] = id; };
  const setMain = (tx, ty, id) => { main[`${tx},${ty}`] = id; };

  // Main flat hollow white stage floor (tx = -16 .. +16, ty = 1)
  for (let tx = -16; tx <= 16; tx++) {
    const id = tx === -16 ? '__hub_floor_l__' : (tx === 16 ? '__hub_floor_r__' : '__hub_floor__');
    setMain(tx, 1, id);
  }

  // Three simple symmetrical floating platforms
  const buildPlat = (x0, x1, ty) => {
    for (let tx = x0; tx <= x1; tx++) {
      const id = tx === x0 ? '__hub_plat_l__' : (tx === x1 ? '__hub_plat_r__' : '__hub_plat__');
      setMain(tx, ty, id);
    }
  };
  buildPlat(-10, -6, -1);
  buildPlat(6, 10, -1);
  buildPlat(-3, 3, -3);

  // Classic crisp SPRITELAB logo floating quietly above center
  placeMultiTile(setBg, '__hub_logo', -3, -7);

  // Bare social essentials only: 2 benches, 1 quiet rest mat upstairs, 1 door home, 1 piano
  setBg(-4, 0, '__hub_bench__');
  setBg(4, 0, '__hub_bench__');
  setBg(0, -4, '__hub_bed__');
  setMain(-14, 0, '__hub_portal_home__');
  setMain(13, 0, '__hub_piano__');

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
