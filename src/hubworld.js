import {
  defaultInstrumentOpts,
  defaultThingOpts,
  sanitizeMusicOpts,
  TILE
} from './constants.js';
import { createEmptyPixels, pixelsToCanvas } from './utils.js';

/* =========================================================================
   SPRITELAB BUILT-IN HUBWORLD
   A quiet, hollow, crisp ink-and-paper white space suspended over a subtle
   drafting grid — sculpted floating stage deck, multi-level platforms,
   the classic SPRITELAB wordmark, and hand-crafted pixel-by-pixel minimalist
   studio hangout pieces (Scandinavian birch furniture, doorway home, upright
   piano, tabletop celesta, easel, lush potted plants, floor lamp & lanterns).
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

/* Refined studio-white, soft slate, pale Scandinavian birch, slate-linen, muted eucalyptus & clay palette
   Each material family carries its own hue-shifted dark outline color so internal details never rely on harsh black boxes. */
const PAL = {
  K: '#262b36', // Crisp dark silhouette ink & contact shadows
  S: '#4a5366', // Soft slate ink (architectural outline & fine detail)
  G: '#848fa4', // Cool drafting grey
  D: '#b9c3d4', // Soft architectural stone shadow
  M: '#d8e0ec', // Light paper bevel
  P: '#f0f3f8', // Soft studio paper
  W: '#ffffff', // Pure highlight white
  w: '#f7ead6', // Sunlit pale birch highlight
  u: '#e4c69e', // Warm Scandinavian birch midtone
  b: '#c0986c', // Toasted oak shade
  d: '#8c6642', // Deep oak recess
  z: '#593e28', // Warm walnut wood outline
  L: '#dde8f6', // Pale slate-linen sheen
  l: '#b6cbe4', // Soft slate-blue highlight
  c: '#86a2c4', // Linen knit midtone
  n: '#5b7598', // Deep linen fold
  N: '#3a4d69', // Deep slate-blue outline
  h: '#cbe3be', // Sunlit botanical leaf tip
  g: '#99c496', // Soft botanical sage
  e: '#659872', // Muted sage midtone
  f: '#3f6e56', // Shaded foliage
  F: '#26493c', // Deep forest leaf outline
  r: '#eab79b', // Sunlit clay rim highlight
  t: '#cc8664', // Warm matte terracotta
  v: '#9f5e43', // Clay shade
  V: '#6b3b2a', // Deep sienna clay outline
  Y: '#fff8e3', // Soft cream lamp/transom light
  A: '#ffd58c', // Warm gold glow
  O: '#f28c38', // Signature SpriteLab amber
  R: '#bd611e'  // Deep warm brass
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

/* Hand-crafted ASCII matrix rasterizer (anchors cleanly to bottom-center so every prop sits flush on its floor!) */
function matrixPixels(size, rows, overrides = null) {
  const px = createEmptyPixels(size);
  const rh = rows.length;
  const offY = size - rh;
  for (let ry = 0; ry < rh; ry++) {
    const row = rows[ry];
    const y = offY + ry;
    if (y < 0 || y >= size) continue;
    const offX = Math.floor((size - row.length) * 0.5);
    for (let rx = 0; rx < row.length; rx++) {
      const ch = row[rx];
      if (ch === '.' || ch === ' ') continue;
      const col = (overrides && overrides[ch] !== undefined) ? overrides[ch] : PAL[ch];
      if (!col) continue;
      const x = offX + rx;
      if (x >= 0 && x < size) px[y * size + x] = col;
    }
  }
  return px;
}

function mirrorRows(rows) {
  return rows.map(r => r.split('').reverse().join(''));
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
      // Register as THING BEHIND (not BACK) so floating wordmarks never act as drop-shadow receivers
      registerHubSprite({
        id,
        name,
        type: 'THING',
        subType: 'BEHIND',
        thingOpts: { ...defaultThingOpts() },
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
   Matte charcoal outline, crisp white letterfaces, subtle offset shadow,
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
      // Soft offset paper shadow behind wordmark so it lifts cleanly off the drafting grid
      for (let ly = 0; ly < 10; ly++) {
        const line = SPRITELAB_LOGO_60X10[ly];
        for (let lx = 0; lx < 60; lx++) {
          if (line[lx] === '.') continue;
          g.rect(offX + lx * 2 + 2, offY + ly * 2 + 2, 2, 2, PAL.M);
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
            g.rect(bx, by, 2, 2, PAL.K);
          } else if (ch === 'W') {
            g.rect(bx, by, 2, 2, ly <= 6 ? PAL.W : PAL.P);
          } else if (ch === 'O') {
            g.rect(bx, by, 2, 2, ly === 1 ? PAL.A : PAL.O);
          } else if (ch === 'P') {
            g.rect(bx, by, 2, 2, PAL.W);
          }
        }
      }
    }
  });
}

/* =========================================================================
   HAND-CRAFTED PIXEL-BY-PIXEL HUB SPRITE MATRICES
   Uses material-tinted sel-out outlines and clean internal shading (no heavy
   box-in-box black line clutter). Every prop uses THING / BEHIND (never BACK)
   so no misplaced backdrop drop-shadows ever fragment furniture or foliage.
   ========================================================================= */

// Minimalist architectural stone corner light-bollard (19x19, flush at y = 18)
const ART_BOLLARD_L = [
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '....SSSSS..........',
  '...SWWWWPS.........',
  '...SPAAOPS.........',
  '...SMDDDDK.........',
  '...SWPPPMK.........',
  '...SWPPPMK.........',
  '...SWPPPMK.........',
  '...SWPMMDK.........',
  '..SSWPMMDKK........',
  '..SPPMMMMDK........',
  '..KKKKKKKKK........'
];

// Sleek flush underside stage corner bracket (19x19, sits cleanly under floor at ty = 2 without double seam)
const ART_UNDER_CORBEL_L = [
  '.SMMMMMMMMMMMMMMMK.',
  '..SPPPPPPPPPPPPPDK.',
  '...SMMMMMMMMMMMDK..',
  '....SDDDDDDDDDDK...',
  '.....KKKKKKKKKK....',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................'
];

// Sleek flush underside architectural deck cleat (19x19, ty = 2)
const ART_UNDER_RIB = [
  '..SMMMMMMMMMMMMDS..',
  '...SPPPPPPPPPPMDK..',
  '....SDDDDDDDDDDK...',
  '.....KKKKKKKKKK....',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................'
];

// Airy Scandinavian birch & white-linen drafting stool (19x19, SIT — cushion top at y = 10)
const ART_STOOL = [
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '....SSSSSSSSSSS....',
  '...SWWWWWWWWWWPS...',
  '...SPPPPPPPPPPMK...',
  '....zwwwwwwwwuz....',
  '....zbbbbbbbbdz....',
  '....zuz.....zuz....',
  '....zubuuuuubdz....',
  '....zbz.....zbz....',
  '....zzz.....zzz....'
];

// Cozy tufted slate-linen floor zabuton cushion (19x19, SIT — top at y = 11)
const ART_CUSHION = [
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '....NNNNNNNNNNN....',
  '...NLLlllllllLLN...',
  '..NLLlllLWLlllclN..',
  '..NLlllcncnclccnN..',
  '..NllcccccccccnnN..',
  '..NccnnnnnnnnnnnN..',
  '...NnnnnnnnnnnnN...',
  '....KKKKKKKKKKK....'
];

// Sleek birch side table with petite ceramic tea mug (19x19, 4-frame airy rising steam)
const makeTableCupRows = frame => {
  const steam = [
    [
      '...................',
      '...................',
      '...................',
      '...................',
      '.........M.........',
      '........D..........',
      '.........M.........'
    ],
    [
      '...................',
      '...................',
      '...................',
      '........M..........',
      '.........D.........',
      '........M..........',
      '...................'
    ],
    [
      '...................',
      '...................',
      '...................',
      '.........M.........',
      '........D..........',
      '.........M.........',
      '........D..........'
    ],
    [
      '...................',
      '...................',
      '...................',
      '...................',
      '........M..........',
      '.........D.........',
      '........M..........'
    ]
  ][frame];
  return [
    ...steam,
    '.......SSSS........',
    '......SWWWPSS......',
    '......SWWPP.S......',
    '......SWPPMSS......',
    '......SPMMMS.......',
    '..zzzzzzzzzzzzzzz..',
    '.zwwwwwwwwwwwwwwwz.',
    '.zuuuuuuuuuuuuuubz.',
    '..zddbbbbbbbbbbdz..',
    '...zubz.....zubz...',
    '...zubbuuuuubbdz...',
    '...zzzz.....zzzz...'
  ];
};

// Stacked studio artbooks & sleek ceramic pen cup (19x19)
const ART_BOOKS = [
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '...................',
  '.............z.....',
  '.............O.S...',
  '.............O.G...',
  '............SSSSSS.',
  '..NNNNNNNNN.SWWWPK.',
  '.NLLllllllclSWPPPK.',
  '.NccWWWPWWcnSWPPPK.',
  '.VVVVVVVVVVVSWPPMK.',
  '.VrrrttttttvSWPPMK.',
  '.VttWWWWWPPvSWPMDK.',
  '.VvvPPPPPMMvSPMDDK.',
  '.KKKKKKKKKKKKKKKKK.'
];

// Organic asymmetric terracotta potted plant (19x19, subtle 2-frame top-leaf sway)
const makeSmallPlantRows = frame => [
  '...................',
  '...................',
  '...................',
  frame === 0 ? '........FFF........' : '.......FFF.........',
  frame === 0 ? '.......FhggF.......' : '......FhggF........',
  '....FFF.ggeF..FF...',
  '...FhhgfgeeFfhgF...',
  '...FggeefeeffefF...',
  '....FeefffffeffF...',
  '.....FFFfffffFF....',
  '.......FFefFF......',
  '....VVVVVVVVVVV....',
  '....VrrrrrrtttV....',
  '.....VvvttttvvV....',
  '.....VrrrttttvV....',
  '.....VrrttttvvV....',
  '.....VrrtttvvvV....',
  '.....VtttvvvvvV....',
  '......KKKKKKKK.....'
];

// Akari-inspired tall ribbed rice-paper studio lantern on slender hairpin tripod legs (19x19, 2-frame warm breathing glow)
const makeLanternRows = frame => [
  '...................',
  '...................',
  '.......SSSSS.......',
  '.....SSWWWWWSS.....',
  '....SWWYYYYYPPS....',
  '....SPPMMMMPPMS....',
  frame === 0 ? '...SWWYYYYYYPPPS...' : '...SWWYYAAYYPPPS...',
  frame === 0 ? '...SWYYYYYYYYPPS...' : '...SWYAAAAAAYPPS...',
  '...SPPMMMMMMPPMS...',
  frame === 0 ? '...SWYYYYAAYYPPS...' : '...SWYAAOOAAYPPS...',
  frame === 0 ? '...SWYYYYYYYYPPS...' : '...SWYAAAAAAYPPS...',
  '....SPPMMMMPPMS....',
  '....SPPPYYYYMMS....',
  '.....SSPPPMMSS.....',
  '.......SSSSS.......',
  '......S..S..S......',
  '.....S...S...S.....',
  '.....S...S...S.....',
  '....SS...S...SS....'
];

// Mid-century Scandinavian birch & cream-linen gallery bench (29x29, SIT — cushion top at y = 20)
const ART_BENCH = [
  '.............................',
  '.............................',
  '.............................',
  '.............................',
  '.............................',
  '.............................',
  '.............................',
  '.............................',
  '.............................',
  '.............................',
  '.............................',
  '.............................',
  '...zzzzzzzzzzzzzzzzzzzzzzz...',
  '..zwwwwwwwwwwwwwwwwwwwwwwwz..',
  '..zuuuuuuuuuuuuuuuuuuuuuubz..',
  '..zbbbbbbbbbbbbbbbbbbbbbbdz..',
  '...zzubz.............zubzz...',
  '....zubz.............zubz....',
  '...zzubz.............zubzz...',
  '..zwwubSSSSSSSSSSSSSSSbuwwz..',
  '..zuuudWWWWWWWWWWWWWWWduubz..',
  '..zbbbdPPPPPPPPPPPPPPPdubdz..',
  '..zddbdMMMMMMMMMMMMMMMdbddz..',
  '..zwwwwwwwwwwwwwwwwwwwwwwwz..',
  '..zuuuuuuuuuuuuuuuuuuuuuubz..',
  '...zzubdddddddddddddddubzz...',
  '....zubz.............zubz....',
  '....zbdz.............zbdz....',
  '....zzzz.............zzzz....'
];

// Serene architectural birch & white portal doorway (29x29, TRANSPORTING -> HOME WORLD, 2-frame calm transom light)
const makeHomeDoorRows = frame => [
  '.............................',
  '....zzzzzzzzzzzzzzzzzzzzz....',
  '...zwwwwwwwwwwwwwwwwwwwwuz...',
  '...zwuddddddddddddddddduuz...',
  frame === 0 ? '...zwuSWWWWWWWSWWWWWWWSuuz...' : '...zwuSYYYYYYYSYYYYYYYSuuz...',
  frame === 0 ? '...zwuSWLLLLLLSLLLLLLMSuuz...' : '...zwuSYYAAAAASYYAAAAMSuuz...',
  frame === 0 ? '...zwuSLLLLLLMSLLLLLLDSuuz...' : '...zwuSYYYYYYMSYYYYYYDSuuz...',
  '...zwudbbbbbbbbbbbbbbbbuuz...',
  '...zwuMWWWWWWWWWWWWWWWSuuz...',
  '...zwuMWWWWWWWWWWWWWWPduuz...',
  '...zwuMWPDDDDDDDDDDMPPduuz...',
  '...zwuMWPDPPPPPPPPPWPPduuz...',
  '...zwuMWPDPPPPPPPPPWPPduuz...',
  '...zwuMWPDPPPPPPPPPWPPduuz...',
  '...zwuMWPMWWWWWWWWWWPPduuz...',
  '...zwuMWPPPPPPPPPPPPPPduuz...',
  '...zwuMWPPPPPPPPPPPAOPduuz...',
  '...zwuMWPPPPPPPPPPPDDPduuz...',
  '...zwuMWPDDDDDDDDDDMPPduuz...',
  '...zwuMWPDPPPPPPPPPWPPduuz...',
  '...zwuMWPDPPPPPPPPPWPPduuz...',
  '...zwuMWPDPPPPPPPPPWPPduuz...',
  '...zwuMWPDPPPPPPPPPWPPduuz...',
  '...zwuMWPMWWWWWWWWWWPPduuz...',
  '...zwuMWPPPPPPPPPPPPPPduuz...',
  '...zwuMMMMMMMMMMMMMMMMduuz...',
  '..SSzuddddddddddddddddduzSS..',
  '..SWWWWWWWWWWWWWWWWWWWWWPPS..',
  '..KKKKKKKKKKKKKKKKKKKKKKKKK..'
];

// Hand-crafted Scandinavian birch upright studio piano with real 2-3-2 black key grouping (29x29, INSTRUMENT FELT_PIANO)
const ART_PIANO = [
  '.............................',
  '.........SSSSSSSSSSS.........',
  '........SWWWWPWWWWWPS........',
  '........SWGGWPWGGWWPS........',
  '........SWWWWPWWWWWPS........',
  '........SWGGWPWGGWWPS........',
  '...zzzzzzzzzzzzzzzzzzzzzzz...',
  '..zwwwwwwwwwwwwwwwwwwwwwwwz..',
  '..zuubbbbbbbbbbbbbbbbbbbddz..',
  '...zwwdwwwwwwwwwwwwwwwbuuz...',
  '...zuuduuuuuuuuuuuuuuubbbz...',
  '...zuuduuuuuuuuuuuuuuubbbz...',
  '...zuudbbbbbbbbbbbbbbbddbz...',
  '.zzzzzzzzzzzzzzzzzzzzzzzzzzz.',
  '.zwWWKWKWWWKWKWKWWWKWKWWWWbz.',
  '.zuWWKWKWWWKWKWKWWWKWKWWWWbz.',
  '.zuWWWWWWWWWWWWWWWWWWWWWWPbz.',
  '.zbPPPPPPPPPPPPPPPPPPPPPPDbz.',
  '.zbbbbbbbbbbbbbbbbbbbbbbbbdz.',
  '..zzdddddddddddddddddddddzz..',
  '...zuuwuuuuuuuuuuuuuuubbbz...',
  '...zuuuuuuuuuuuuuuuuuubbbz...',
  '...zuuuuuuuuuuuuuuuuuubbbz...',
  '...zubbbbbbbbbbbbbbbbbddbz...',
  '...zubbbbbbbbbbbbbbbbbddbz...',
  '...zbddddddddddddddddddddz...',
  '...zbddddddzAzdzAzdddddddz...',
  '...zdddddddzRzdzRzdddddddz...',
  '...KKKKKKKKKKKKKKKKKKKKKKK...'
];

// Tabletop studio vibraphone / celesta with graduated resonator tubes & angled mallets (29x29, INSTRUMENT KALIMBA)
const ART_KALIMBA = [
  '.............................',
  '.............................',
  '.............................',
  '.............................',
  '.............................',
  '.............................',
  '.............................',
  '.............................',
  '........OO.........OO........',
  '.........z.........z.........',
  '..........z.......z..........',
  '....SSSSSSSSSSSSSSSSSSSSS....',
  '...SWWMWLLMWWMWAAWMWLLMWWS...',
  '...SPPMMccMPPMMOOMMPPMMccS...',
  '..zwwwwwwwwwwwwwwwwwwwwwwwz..',
  '..zuuuuuuuuuuuuuuuuuuuuuubz..',
  '..zbbbbbbbbbbbbbbbbbbbbbbdz..',
  '...zzubz.GM.GM.GM.GM.zubzz...',
  '....zubz.GD.GD.GD.GD.zubz....',
  '....zubz.GM.GM.GM.SS.zubz....',
  '....zubz.GD.GD.SS....zubz....',
  '....zubz.GM.SS.......zubz....',
  '....zubz.SS..........zubz....',
  '....zubbuuuuuuuuuuuuubbdz....',
  '....zbdz.............zbdz....',
  '....zbdz.............zbdz....',
  '....zbdz.............zbdz....',
  '....zbdz.............zbdz....',
  '...zzzzz.............zzzzz...'
];

// Classic wooden A-frame artist's drafting easel with clean pastel pixel study (29x29)
const ART_EASEL = [
  '.............................',
  '.............zzz.............',
  '............zwubz............',
  '.....SSSSSSSSSSSSSSSSSSS.....',
  '....SWWWWWWWWWWWWWWWWWWPS....',
  '....SWLLLLLLLLLLLLLLLLLPS....',
  '....SWLLLLLLLLLLAAALLLLPS....',
  '....SWLLLLLLLLLAAOALLLLPS....',
  '....SWLLLLLLLLllAAllllLPS....',
  '....SWlllhhlllllllhllllPS....',
  '....SWllhhhgglllhggglllPS....',
  '....SWlggeeeeeggggeeeggPS....',
  '....SWleeeffeeeeeeefeeePS....',
  '....SWfffffffffffffffffPS....',
  '....SPPPPPPPPPPPPPPPPPPMS....',
  '...zzzzzzzzzzzzzzzzzzzzzzz...',
  '...zwwwwwwwwwwwwwwwwwwwwuz...',
  '...zbbbbbbbbbbbbbbbbbbbbdz...',
  '......zubz...zdz...zubz......',
  '......zubz...zdz...zubz......',
  '.....zubz....zdz....zubz.....',
  '.....zubz....zdz....zubz.....',
  '.....zubbuuuubdbuuuubbdz.....',
  '....zubz.....zdz.....zubz....',
  '....zubz.....zdz.....zubz....',
  '....zbdz.....zdz.....zbdz....',
  '...zbdz......zdz......zbdz...',
  '...zbdz......zdz......zbdz...',
  '...zzzz......zzz......zzzz...'
];

// Cozy minimalist Muji-style studio daybed with curved cloud pillow & draped linen throw (29x29, LAY — mattress at y = 21)
const ART_DAYBED = [
  '.............................',
  '.............................',
  '.............................',
  '.............................',
  '.............................',
  '.............................',
  '.............................',
  '.............................',
  '.............................',
  '.............................',
  '.............................',
  '.............................',
  '.............................',
  '.............................',
  '.............................',
  '.............................',
  '.zzz.........................',
  'zwwuz........................',
  'zuubz..SSSSSSSS..............',
  'zuubz.SWWWWWWWPS.............',
  'zuubzSWPPPPPPPPMMNNNNNNNNNN..',
  'zuubzSWWWWWWWWWWWLLLllllllLN.',
  'zuubzSPPPPPPPPPPMLlllccccccN.',
  'zubdzSMMMMMMMMMMMllccccccnnN.',
  'zbbdzwwwwwwwwwwwwcccnnnnnnnN.',
  '.zzzuuuuuuuuuuuuuunnnnnnnnNN.',
  '..zbbbbbbbbbbbbbbbbbbbbbbbz..',
  '..zubz.................zubz..',
  '..zzzz.................zzzz..'
];

// Organically asymmetric indoor olive / fiddle-leaf fig tree in matte terracotta planter on birch stand (29x29, 2 frames)
const makeTallPlantRows = frame => [
  '.............................',
  frame === 0 ? '...........FFFFF.............' : '..........FFFFF..............',
  frame === 0 ? '.........FFhhgggFF...........' : '........FFhhgggFF............',
  frame === 0 ? '........FhhggggeeeF..FFFF....' : '.......FhhggggeeeF..FFFF.....',
  '....FFFFFgggeeeefffFFhgggF...',
  '...FhhgggfeeefffffFggeeeefF..',
  '..FhhgggeeeffhgggeeeeeefffF..',
  '..FggeeeefffhhgggeeeeffffF...',
  '...FeeeffffFggeeeeffffFFF....',
  '....FFFFFffFfzuzffffFF.......',
  '.....FFFF....zuz.FFFF........',
  '....FhhggF..zduz.............',
  '....FgeeffFzbdz...FFFFF......',
  '.....FffffFzbdz..FhgggeF.....',
  '......FFFF..zbdzFggeefffF....',
  '............zbdz.FfffffF.....',
  '............zubz..FFFFF......',
  '............zbdz.............',
  '.......VVVVVVVVVVVVVVV.......',
  '.......VrrrrrrrrrrrrtV.......',
  '.......VvvttttttttvvvV.......',
  '.......VrrrrtttttttvvV.......',
  '.......VrrrtttttttvvvV.......',
  '.......VrrtttttttvvvvV.......',
  '.......VrrtttttvvvvvvV.......',
  '........VttvvvvvvvvvV........',
  '.......zwwwwwwwwwwwwwz.......',
  '........zubz.....zubz........',
  '........zzzz.....zzzz........'
];

// Sleek minimalist Nordic tapered drum floor lamp with delicate pull-chain (29x29, 2-frame warm interior glow)
const makeFloorLampRows = frame => [
  '.............................',
  '.............................',
  '.............................',
  '..........SSSSSSSSS..........',
  '.........SWWWYYYYPPS.........',
  '........SWWWYYYYYPPPS........',
  '........SWWYYYYYYPPPS........',
  '.......SWWYYYYYYYYPPPS.......',
  frame === 0 ? '.......SWYYYYYYYYYYPMS.......' : '.......SWYYAAAAAAYYPMS.......',
  frame === 0 ? '.......SYYYYYYYYYYYMMS.......' : '.......SYAAAAOOAAAAYMS.......',
  frame === 0 ? '.......SSYYYYAAYYYYMSS.......' : '.......SSYAAAOOAAAYMSS.......',
  '.........SSSSSSSSSSS.........',
  '.............SAS..G..........',
  '..............K...A..........',
  '..............K..............',
  '..............K..............',
  '..............K..............',
  '..............K..............',
  '..............K..............',
  '..............K..............',
  '..............K..............',
  '..............K..............',
  '..............K..............',
  '..............K..............',
  '..............K..............',
  '.............zAz.............',
  '.........zzzzzzzzzzz.........',
  '........zwwwwuuuuubbz........',
  '........KKKKKKKKKKKKK........'
];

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
    fxColors: { main: PAL.W, light: PAL.W, secondary: PAL.D },
    pixels: makePixels(TILE, g => {
      g.rect(0, 0, TILE, TILE, PAL.W);
      // Soft architectural underside bevel ramp
      g.hline(0, 14, TILE, PAL.P);
      g.hline(0, 15, TILE, PAL.P);
      g.hline(0, 16, TILE, PAL.M);
      g.hline(0, 17, TILE, PAL.D);
      // Subtle whisper-quiet architectural expansion joint every 4 tiles
      if (seam) {
        g.vline(9, 2, 12, PAL.P);
        g.vline(9, 14, 2, PAL.M);
        g.put(9, 16, PAL.M);
        g.put(9, 17, PAL.D);
      }
      // Crisp top & bottom charcoal rims
      g.hline(0, 0, TILE, PAL.K);
      g.hline(0, 18, TILE, PAL.K);
      if (capLeft) {
        g.vline(0, 1, TILE - 2, PAL.K);
        g.vline(1, 1, TILE - 2, PAL.P);
        g.vline(2, 2, TILE - 4, PAL.W);
        // Clean 1px rounded corner chamfer
        g.put(0, 0, null);
        g.put(0, 18, null);
        g.put(1, 1, PAL.K);
        g.put(1, 17, PAL.K);
      }
      if (capRight) {
        g.vline(18, 1, TILE - 2, PAL.K);
        g.vline(17, 1, TILE - 2, PAL.P);
        g.vline(16, 2, TILE - 4, PAL.W);
        g.put(18, 0, null);
        g.put(18, 18, null);
        g.put(17, 1, PAL.K);
        g.put(17, 17, PAL.K);
      }
    })
  });
  makeFloorTile('__hub_floor__');
  makeFloorTile('__hub_floor_seam__', { seam: true });
  makeFloorTile('__hub_floor_l__', { capLeft: true });
  makeFloorTile('__hub_floor_r__', { capRight: true });

  // 2. Clean Chamfered Stage Underside Corbels & Ribs (THING BEHIND, ty = 2 — zero backdrop shadow glitches!)
  registerHubSprite({
    id: '__hub_under_l__',
    name: 'STAGE CORBEL',
    type: 'THING',
    subType: 'BEHIND',
    thingOpts: { ...defaultThingOpts() },
    pixels: matrixPixels(TILE, ART_UNDER_CORBEL_L)
  });
  registerHubSprite({
    id: '__hub_under_r__',
    name: 'STAGE CORBEL',
    type: 'THING',
    subType: 'BEHIND',
    thingOpts: { ...defaultThingOpts() },
    pixels: matrixPixels(TILE, mirrorRows(ART_UNDER_CORBEL_L))
  });
  registerHubSprite({
    id: '__hub_under_rib__',
    name: 'STAGE RIB',
    type: 'THING',
    subType: 'BEHIND',
    thingOpts: { ...defaultThingOpts() },
    pixels: matrixPixels(TILE, ART_UNDER_RIB)
  });

  // 3. Self-Contained Architectural Edge Bollards (THING BEHIND, tx = -19 and tx = 19, ty = 0)
  registerHubSprite({
    id: '__hub_rail_l__',
    name: 'EDGE POST',
    type: 'THING',
    subType: 'BEHIND',
    thingOpts: { ...defaultThingOpts() },
    pixels: matrixPixels(TILE, ART_BOLLARD_L)
  });
  registerHubSprite({
    id: '__hub_rail_r__',
    name: 'EDGE POST',
    type: 'THING',
    subType: 'BEHIND',
    thingOpts: { ...defaultThingOpts() },
    pixels: matrixPixels(TILE, mirrorRows(ART_BOLLARD_L))
  });

  // 4. Clean Low-Profile Woven Studio Runner Mat (THING BEHIND, tx = -2..2, ty = 0)
  const makeSpawnMat = (id, leftEnd, rightEnd) => registerHubSprite({
    id,
    name: 'CENTER MAT',
    type: 'THING',
    subType: 'BEHIND',
    thingOpts: { ...defaultThingOpts() },
    pixels: makePixels(TILE, g => {
      const x0 = leftEnd ? 2 : 0;
      const x1 = rightEnd ? 16 : 18;
      const w = x1 - x0 + 1;
      g.hline(x0, 16, w, PAL.N);
      g.hline(x0, 17, w, PAL.L);
      g.hline(x0, 18, w, PAL.c);
      if (leftEnd) {
        g.vline(2, 16, 3, PAL.N);
        g.put(3, 17, PAL.W);
        g.put(3, 18, PAL.P);
        g.put(1, 18, PAL.D);
      }
      if (rightEnd) {
        g.vline(16, 16, 3, PAL.N);
        g.put(15, 17, PAL.W);
        g.put(15, 18, PAL.P);
        g.put(17, 18, PAL.D);
      }
    })
  });
  makeSpawnMat('__hub_mat_l__', true, false);
  makeSpawnMat('__hub_mat_m__', false, false);
  makeSpawnMat('__hub_mat_r__', false, true);

  // 5. Crisp 6px White & Birch Floating One-Way Platforms (clean continuous fascia, zero stray smudges!)
  const makePlatTile = (id, capLeft, capRight) => registerHubSprite({
    id,
    name: 'FLOATING PLATFORM',
    type: 'SOLID',
    subType: 'ONE-WAY',
    surfaceSound: 'WOOD',
    fxColors: { main: PAL.W, light: PAL.W, secondary: PAL.u },
    pixels: makePixels(TILE, g => {
      g.hline(0, 0, TILE, PAL.K);
      g.hline(0, 1, TILE, PAL.W);
      g.hline(0, 2, TILE, PAL.P);
      g.hline(0, 3, TILE, PAL.w);
      g.hline(0, 4, TILE, PAL.u);
      g.hline(0, 5, TILE, PAL.z);
      if (capLeft) {
        g.vline(0, 1, 2, PAL.K);
        g.vline(0, 3, 2, PAL.z);
        g.put(0, 0, null);
        g.put(0, 5, null);
        g.put(1, 0, PAL.K);
        g.put(1, 5, PAL.z);
        g.put(1, 4, PAL.b);
      }
      if (capRight) {
        g.vline(18, 1, 2, PAL.K);
        g.vline(18, 3, 2, PAL.z);
        g.put(18, 0, null);
        g.put(18, 5, null);
        g.put(17, 0, PAL.K);
        g.put(17, 5, PAL.z);
        g.put(17, 4, PAL.b);
      }
    })
  });
  makePlatTile('__hub_plat__', false, false);
  makePlatTile('__hub_plat_l__', true, false);
  makePlatTile('__hub_plat_r__', false, true);

  // 6. Scandinavian Birch & Linen Studio Bench (29x29 THING BEHIND, SIT)
  registerHubSprite({
    id: '__hub_bench__',
    name: 'STUDIO BENCH',
    type: 'THING',
    subType: 'BEHIND',
    poseAction: 'SIT',
    size: 29,
    thingOpts: { ...defaultThingOpts() },
    pixels: matrixPixels(29, ART_BENCH)
  });

  // 7. Compact Birch Drafting Stool (19x19 THING BEHIND, SIT)
  registerHubSprite({
    id: '__hub_stool__',
    name: 'STUDIO STOOL',
    type: 'THING',
    subType: 'BEHIND',
    poseAction: 'SIT',
    thingOpts: { ...defaultThingOpts() },
    pixels: matrixPixels(TILE, ART_STOOL)
  });

  // 8. Plump High-Perch Floor Cushion (19x19 THING BEHIND, SIT)
  registerHubSprite({
    id: '__hub_cushion__',
    name: 'FLOOR CUSHION',
    type: 'THING',
    subType: 'BEHIND',
    poseAction: 'SIT',
    thingOpts: { ...defaultThingOpts() },
    pixels: matrixPixels(TILE, ART_CUSHION)
  });

  // 9. Birch Side Table + Steaming Mug (19x19 THING BEHIND, 4 frames)
  registerHubSprite({
    id: '__hub_table_cup__',
    name: 'SIDE TABLE',
    type: 'THING',
    subType: 'BEHIND',
    fps: 2.2,
    thingOpts: { ...defaultThingOpts() },
    framePixels: [0, 1, 2, 3].map(f => matrixPixels(TILE, makeTableCupRows(f)))
  });

  // 10. Sketchbook Stack & Ceramic Pencil Cup (19x19 THING BEHIND)
  registerHubSprite({
    id: '__hub_books__',
    name: 'SKETCHBOOKS',
    type: 'THING',
    subType: 'BEHIND',
    thingOpts: { ...defaultThingOpts() },
    pixels: matrixPixels(TILE, ART_BOOKS)
  });

  // 11. Lush Potted Ceramic Desk Plant (19x19 THING BEHIND, 2 frames)
  registerHubSprite({
    id: '__hub_plant__',
    name: 'POTTED PLANT',
    type: 'THING',
    subType: 'BEHIND',
    fps: 0.9,
    thingOpts: { ...defaultThingOpts() },
    framePixels: [0, 1].map(f => matrixPixels(TILE, makeSmallPlantRows(f)))
  });

  // 12. Tall Sculpted Fiddle-Leaf Fig Planter (29x29 THING BEHIND, 2 frames)
  registerHubSprite({
    id: '__hub_tall_plant__',
    name: 'STUDIO PLANTER',
    type: 'THING',
    subType: 'BEHIND',
    size: 29,
    fps: 0.9,
    thingOpts: { ...defaultThingOpts() },
    framePixels: [0, 1].map(f => matrixPixels(29, makeTallPlantRows(f)))
  });

  // 13. Architectural Studio Floor Lamp (29x29 THING BEHIND, 2 frames)
  registerHubSprite({
    id: '__hub_lamp__',
    name: 'STUDIO LAMP',
    type: 'THING',
    subType: 'BEHIND',
    size: 29,
    fps: 1.4,
    thingOpts: { ...defaultThingOpts() },
    framePixels: [0, 1].map(f => matrixPixels(29, makeFloorLampRows(f)))
  });

  // 14. Scandinavian Home Doorway (29x29 TRANSPORTING -> HOME WORLD, 2 frames)
  registerHubSprite({
    id: '__hub_portal_home__',
    name: 'HOME DOOR',
    type: 'TRANSPORTING',
    subType: 'ON TOUCH',
    size: 29,
    fps: 1.2,
    customText: HUB_HOME_DEST_TOKEN,
    fxColors: { main: PAL.w, light: PAL.Y, secondary: PAL.K },
    framePixels: [0, 1].map(f => matrixPixels(29, makeHomeDoorRows(f)))
  });

  // 15. Birch Studio Upright Piano (29x29 INSTRUMENT -> FELT PIANO)
  registerHubSprite({
    id: '__hub_piano__',
    name: 'UPRIGHT PIANO',
    type: 'INSTRUMENT',
    subType: 'KEYBOARD',
    size: 29,
    instrumentOpts: { ...defaultInstrumentOpts(), voice: 'FELT_PIANO', octave: 4 },
    fxColors: { main: PAL.u, light: PAL.W, secondary: PAL.K },
    pixels: matrixPixels(29, ART_PIANO)
  });

  // 16. Tabletop Studio Celesta / Kalimba Stand (29x29 INSTRUMENT -> KALIMBA)
  registerHubSprite({
    id: '__hub_kalimba__',
    name: 'STUDIO KALIMBA',
    type: 'INSTRUMENT',
    subType: 'KEYBOARD',
    size: 29,
    instrumentOpts: { ...defaultInstrumentOpts(), voice: 'KALIMBA', octave: 5 },
    fxColors: { main: PAL.l, light: PAL.W, secondary: PAL.K },
    pixels: matrixPixels(29, ART_KALIMBA)
  });

  // 17. Artist's Drafting Easel (29x29 THING BEHIND)
  registerHubSprite({
    id: '__hub_easel__',
    name: 'DRAFTING EASEL',
    type: 'THING',
    subType: 'BEHIND',
    size: 29,
    thingOpts: { ...defaultThingOpts() },
    pixels: matrixPixels(29, ART_EASEL)
  });

  // 18. Minimalist Lounge Daybed (29x29 THING BEHIND, LAY)
  registerHubSprite({
    id: '__hub_bed__',
    name: 'LOUNGE DAYBED',
    type: 'THING',
    subType: 'BEHIND',
    poseAction: 'LAY',
    size: 29,
    thingOpts: { ...defaultThingOpts() },
    pixels: matrixPixels(29, ART_DAYBED)
  });

  // 19. Cozy Paper Studio Lantern on Plinth (19x19 THING BEHIND, 2 frames)
  registerHubSprite({
    id: '__hub_lantern__',
    name: 'STUDIO LANTERN',
    type: 'THING',
    subType: 'BEHIND',
    fps: 1.3,
    thingOpts: { ...defaultThingOpts() },
    framePixels: [0, 1].map(f => matrixPixels(TILE, makeLanternRows(f)))
  });

  // 20. Built-in Hub Ambient-Techno Soundtrack Marker (audio engine untouched!)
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

  // Clean underside stage corbels & architectural support ribs (ty = 2)
  setBg(-19, 2, '__hub_under_l__');
  setBg(19, 2, '__hub_under_r__');
  setBg(-11, 2, '__hub_under_rib__');
  setBg(0, 2, '__hub_under_rib__');
  setBg(11, 2, '__hub_under_rib__');

  // Self-contained architectural corner bollards bookending the stage
  setBg(-19, 0, '__hub_rail_l__');
  setBg(19, 0, '__hub_rail_r__');

  // Low-profile woven center spawn mat (tx = -2..2, ty = 0)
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
  buildPlat(-12, -7, -1);   // Mid-left studio nook
  buildPlat(7, 12, -1);     // Mid-right music nook
  buildPlat(-5, 5, -3);     // Upper-center lounge loft
  buildPlat(-17, -15, -3);  // Left high lookout perch
  buildPlat(15, 17, -3);    // Right high lookout perch

  // Classic crisp SPRITELAB logo floating above the loft
  placeMultiTile(setBg, '__hub_logo', -3, -8);

  // Main Floor — Left arrival doorway, tall planter & seating
  setMain(-15, 0, '__hub_portal_home__');
  setBg(-13, 0, '__hub_tall_plant__');
  setBg(-8, 0, '__hub_bench__');
  setBg(-4, 0, '__hub_table_cup__');

  // Main Floor — Right studio seating, upright piano & warm floor lamp
  setBg(4, 0, '__hub_books__');
  setBg(8, 0, '__hub_bench__');
  setBg(11, 0, '__hub_stool__');
  setMain(14, 0, '__hub_piano__');
  setBg(17, 0, '__hub_lamp__');

  // Mid-Left Studio Deck — Drafting easel & stool
  setBg(-10, -2, '__hub_easel__');
  setBg(-8, -2, '__hub_stool__');

  // Mid-Right Music Deck — Playable kalimba stand & desk plant
  setMain(9, -2, '__hub_kalimba__');
  setBg(11, -2, '__hub_plant__');

  // Upper-Center Loft — Tall planter, lounge daybed & warm floor lamp
  setBg(-3, -4, '__hub_tall_plant__');
  setBg(0, -4, '__hub_bed__');
  setBg(3, -4, '__hub_lamp__');

  // High Outer Perches — Plush floor cushion (left) & glowing studio lantern (right)
  setBg(-16, -4, '__hub_cushion__');
  setBg(16, -4, '__hub_lantern__');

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
