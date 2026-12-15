import {
  defaultBackOpts,
  defaultEnvOpts,
  defaultInstrumentOpts,
  defaultInteractOpts,
  defaultLightOpts,
  defaultLiquidOpts,
  defaultThingOpts,
  INTERACT_DEFAULT_SIZE,
  LIGHT_GLOW_SIZE,
  sanitizeInteractOpts,
  sanitizeMusicOpts,
  SCENERY_H,
  SCENERY_W,
  TILE
} from './constants.js';
import { compileInteractingProgram } from './interactingEngine.js';
import { createEmptyPixels, pixelsToCanvas } from './utils.js';

/* =========================================================================
   SPRITELAB BUILT-IN HUBWORLD ("THE ASTRAL SANCTUARY & HELP GARDEN")
   A sunlit-twilight floating sky-citadel suspended above golden cloud banks:
   - Disciplined 3-tier color architecture (Zero muddiness):
       1. Deep twilight sapphire sky + warm apricot-gold horizon vista
       2. Warm alabaster limestone sanctuary architecture + Royal Sapphire
          fish-scale roofs + burnished antique gold filigree
       3. Vibrant living emerald botanical gardens + warm cedar/bark +
          sakura-cream blossoms + crystal-clear turquoise sanctuary water
   - Handcrafted seamless multi-tile pixel-art monuments:
       * Grand Cathedral Facade & Animated Stained-Glass Rose Window (9x6)
       * Twin Soaring Sapphire Bell-Towers w/ Fluttering Pennants (3x8)
       * Monumental Gilded SPRITELAB Sky Crest w/ Amber "i" Beacon (9x2)
       * Sculpted Organic Blossom Sanctuary Trees (5x5 & 4x4)
       * Animated Tiered Alabaster Sanctuary Fountain (4x3, 4 frames)
       * Elevated Domed Botanical Sky-Gazebo (5x4)
       * Colonnaded Astral Home Portal Temple (5x5)
       * Glass-and-Gold Harmony Music Conservatory (7x5)
       * Floating Levitation Crystal Cradle (3x2)
   - Dedicated multi-movement orchestral Hub theme ("ASTRAL SANCTUARY")
     synthesized natively in src/audio.js for __area_bgm___spritelab_hub__.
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

/* =========================================================================
   DISCIPLINED NON-MUDDY SANCTUARY COLOR PALETTE
   Warm sunlit limestone + burnished gold + vibrant emerald + royal sapphire
   set cleanly against deep cool twilight indigo sky.
   ========================================================================= */
const PAL = {
  // Warm Sunlit Alabaster / Limestone Architecture
  stHi:   '#fbf6ec', // crisp sunlit marble highlight
  stLit:  '#eae1cf', // warm cream stone face
  stMid:  '#c9bca7', // mid-tone warm limestone
  stShd:  '#948982', // shaded stone recess
  stDeep: '#5b5663', // deep architectural shadow
  stInk:  '#222334', // crisp dark ink outline / crevice

  // Burnished Antique Gold Filigree & Brass
  gdSpec: '#fff8d4', // specular gold glint
  gdHi:   '#f7cb5e', // bright burnished gold
  gdMid:  '#cf8e2d', // rich antique gold
  gdShd:  '#824e18', // deep bronze shadow

  // Royal Sapphire Fish-Scale Cathedral Roofs & Velvet Banners
  rfHi:   '#84b8fa', // moonlit sapphire rim
  rfLit:  '#4980d9', // vibrant royal cobalt
  rfMid:  '#284f9e', // rich cathedral sapphire
  rfShd:  '#182f69', // deep indigo shingle shadow
  rfInk:  '#0d1a3d', // dark roof crevice

  // Carved Warm Cedar / Bark / Rosewood
  wdHi:   '#e3b67d',
  wdLit:  '#bd824b',
  wdMid:  '#87522a',
  wdShd:  '#522d17',
  wdInk:  '#29140a',

  // Living Botanical Emerald Foliage (crisp sunlit-to-deep-forest ramp)
  lfSpec: '#c2f57e', // sunlit leaf crest
  lfHi:   '#7ee067', // bright vibrant leaf
  lfMid:  '#3eb35b', // lush mid emerald
  lfShd:  '#207a4d', // rich forest shade
  lfDeep: '#114736', // deep canopy shadow
  lfInk:  '#092622', // crisp botanical outline

  // Delicate Sakura-Peach Blossoms
  blHi:   '#fff5ee',
  blMid:  '#ffd1dd',
  blShd:  '#eb8aa8',

  // Floating Island Earth / Cliff Strata (warm taupe-slate — distinct from blue sky!)
  rkHi:   '#a39589',
  rkLit:  '#7d706c',
  rkMid:  '#584f57',
  rkShd:  '#393445',
  rkInk:  '#1d1b2b',

  // Crystal-Clear Turquoise Sanctuary Water & Astral Energy
  wtFoam: '#ebffff',
  wtHi:   '#78e8f7',
  wtMid:  '#2ba3d9',
  wtShd:  '#156199',
  wtDeep: '#0c3a66',

  // Warm Lantern / Candlelight Glow
  ltCore: '#fff9dc',
  ltHi:   '#ffd978',
  ltMid:  '#f59e3d',
  ltShd:  '#b8571b',

  // Stained Glass Jewel Tones
  glRose: '#f2799b',
  glCyan: '#61d9f5',
  glMint: '#5ce0b0',
  glGold: '#ffe27a',
  glBlue: '#548ef2'
};

/* =========================================================================
   EXPRESSIVE PIXEL-ART CANVAS & ORGANIC DRAWING PRIMITIVES
   ========================================================================= */
function pixelHash(x, y, seed = 0) {
  let n = ((x | 0) * 374761393 + (y | 0) * 668265263 + (seed | 0) * 1442695041) | 0;
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function createCanvasPainter(w, h, px) {
  const put = (x, y, hex) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (ix < 0 || iy < 0 || ix >= w || iy >= h) return;
    px[iy * w + ix] = hex;
  };
  const get = (x, y) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (ix < 0 || iy < 0 || ix >= w || iy >= h) return null;
    return px[iy * w + ix];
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
  const line = (x0, y0, x1, y1, hex) => {
    let ix0 = Math.round(x0), iy0 = Math.round(y0);
    const ix1 = Math.round(x1), iy1 = Math.round(y1);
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
  const ellipse = (cx, cy, rx, ry, hex) => {
    const x0 = Math.floor(cx - rx - 1);
    const x1 = Math.ceil(cx + rx + 1);
    const y0 = Math.floor(cy - ry - 1);
    const y1 = Math.ceil(cy + ry + 1);
    const invRx = 1 / Math.max(0.5, rx);
    const invRy = 1 / Math.max(0.5, ry);
    for (let y = y0; y <= y1; y++) {
      const ny = (y - cy) * invRy;
      for (let x = x0; x <= x1; x++) {
        const nx = (x - cx) * invRx;
        if (nx * nx + ny * ny <= 1.0) put(x, y, hex);
      }
    }
  };
  const circle = (cx, cy, r, hex) => ellipse(cx, cy, r, r, hex);
  const ditherRect = (x, y, rw, rh, colA, colB) => {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    for (let dy = 0; dy < rh; dy++) {
      for (let dx = 0; dx < rw; dx++) {
        put(x0 + dx, y0 + dy, ((x0 + dx + y0 + dy) & 1) === 0 ? colA : colB);
      }
    }
  };
  // Organic pixel foliage puff (layered dithered clusters, sunlit upper-left, dark rim)
  const leafCluster = (cx, cy, rx, ry, seed = 1, blossomChance = 0.08) => {
    const x0 = Math.floor(cx - rx - 2);
    const x1 = Math.ceil(cx + rx + 2);
    const y0 = Math.floor(cy - ry - 2);
    const y1 = Math.ceil(cy + ry + 2);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const nx = (x - cx) / Math.max(1, rx);
        const ny = (y - cy) / Math.max(1, ry);
        const angle = Math.atan2(ny, nx);
        const wobble = 0.14 * Math.sin(angle * 5 + seed * 1.9) + 0.09 * Math.cos(angle * 3 - seed * 2.3);
        const d = Math.hypot(nx, ny) - wobble;
        if (d > 1.02) continue;
        const hVal = pixelHash(x, y, seed);
        const bayer = ((x & 1) ^ (y & 1)) * 0.09;
        // Directional top-left key light across the cluster
        const light = (-nx * 0.42 - ny * 0.62) + (hVal - 0.5) * 0.34 + bayer;
        if (d > 0.88) {
          put(x, y, ny > 0.18 ? PAL.lfInk : PAL.lfDeep);
        } else if (light > 0.46) {
          put(x, y, (blossomChance > 0 && hVal > 1 - blossomChance) ? PAL.blHi : PAL.lfSpec);
        } else if (light > 0.14) {
          put(x, y, (blossomChance > 0 && hVal > 1 - blossomChance * 0.9) ? PAL.blMid : PAL.lfHi);
        } else if (light > -0.22) {
          put(x, y, PAL.lfMid);
        } else if (light > -0.52) {
          put(x, y, PAL.lfShd);
        } else {
          put(x, y, PAL.lfDeep);
        }
      }
    }
  };
  // Crisp 1px exterior outline around currently painted pixels
  const outline = (inkHex, onlyBox = null) => {
    const snap = px.slice();
    const x0 = onlyBox ? Math.max(0, onlyBox.x) : 0;
    const y0 = onlyBox ? Math.max(0, onlyBox.y) : 0;
    const x1 = onlyBox ? Math.min(w - 1, onlyBox.x + onlyBox.w - 1) : w - 1;
    const y1 = onlyBox ? Math.min(h - 1, onlyBox.y + onlyBox.h - 1) : h - 1;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (snap[y * w + x]) continue;
        const hasN =
          (x > 0 && snap[y * w + (x - 1)]) ||
          (x + 1 < w && snap[y * w + (x + 1)]) ||
          (y > 0 && snap[(y - 1) * w + x]) ||
          (y + 1 < h && snap[(y + 1) * w + x]);
        if (hasN) px[y * w + x] = inkHex;
      }
    }
  };
  // Shaded fish-scale / scalloped cathedral slate roof fill inside a vertical triangle/trapezoid
  const slateShinglePixel = (x, y, normX) => {
    // normX: -1 (left lit edge) .. +1 (right shadow edge)
    const row = Math.floor(y / 3);
    const localY = y % 3;
    const shift = (row & 1) * 2;
    const localX = ((x + shift) % 4 + 4) % 4;
    const isScaleEdge = (localY === 2 && (localX === 1 || localX === 2)) || (localY === 1 && localX === 0);
    if (isScaleEdge) return normX > 0.35 ? PAL.rfInk : PAL.rfShd;
    if (normX < -0.45) return localY === 0 ? PAL.rfHi : PAL.rfLit;
    if (normX < 0.15) return localY === 0 ? PAL.rfLit : PAL.rfMid;
    if (normX < 0.62) return PAL.rfMid;
    return PAL.rfShd;
  };
  return {
    put, get, rect, hline, vline, line, circle, ellipse, ditherRect,
    leafCluster, outline, slateShinglePixel, hash: pixelHash, w, h
  };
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
  const glowCanvas = def.glowPixels ? pixelsToCanvas(def.glowPixels, LIGHT_GLOW_SIZE) : null;
  const interactOpts = def.interactOpts ? sanitizeInteractOpts(def.interactOpts) : undefined;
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
    palette: def.palette || undefined,
    lightColor: def.lightColor || undefined,
    lightOpts: def.lightOpts || undefined,
    envOpts: def.envOpts || undefined,
    liquidOpts: def.liquidOpts || undefined,
    backOpts: def.backOpts || undefined,
    thingOpts: def.thingOpts || undefined,
    interactOpts,
    instrumentOpts: def.instrumentOpts || undefined,
    musicOpts: def.musicOpts || undefined,
    surfaceSound: def.surfaceSound || undefined,
    poseAction: def.poseAction || undefined,
    creatorId: '__spritelab__',
    creatorName: 'SPRITELAB',
    allowClone: false,
    _builtinHub: true,
    _canvases: canvases,
    _stateCanvases: null,
    _glowCanvas: glowCanvas,
    _glowHaloRgb: def.glowHaloRgb || null,
    _fxColors: def.fxColors || { main: '#c9bca7', light: '#fbf6ec', secondary: '#5b5663' },
    _liquidColors: def.liquidColors || null,
    _interactProgram: interactOpts ? compileInteractingProgram(interactOpts.script || '') : null
  };
  builtinHubSprites.set(sp.id, sp);
  return sp;
}

/* Seamless Multi-Tile Monument Slicer: paints a full (cols*19)x(rows*19) pixel-art
   mural (optionally multi-frame animated & with per-tile LIGHT GLOW beacons) and
   slices it cleanly into individual 19x19 Hub tiles! */
function registerMultiTile(cfg) {
  const {
    prefix,
    name,
    cols,
    rows,
    frames = 1,
    fps = 4,
    glowTiles = null, // Map<"rx,ry", { lightColor, glowHaloRgb, glowBehavior, glowPixels }>
    painter
  } = cfg;
  const fullW = cols * TILE;
  const fullH = rows * TILE;
  const fullFrames = [];
  for (let f = 0; f < frames; f++) {
    fullFrames.push(makeRectPixels(fullW, fullH, g => painter(g, f)));
  }

  const occupied = [];
  for (let ry = 0; ry < rows; ry++) {
    for (let rx = 0; rx < cols; rx++) {
      const sliceFrames = [];
      let hasAnyPixel = false;
      for (let f = 0; f < frames; f++) {
        const src = fullFrames[f];
        const tilePx = createEmptyPixels(TILE);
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
        sliceFrames.push(tilePx);
      }
      const gKey = `${rx},${ry}`;
      const glowMeta = glowTiles ? glowTiles[gKey] : null;
      if (!hasAnyPixel && !glowMeta) continue;
      const id = `${prefix}_${rx}_${ry}__`;
      registerHubSprite({
        id,
        name,
        type: glowMeta ? 'LIGHT' : 'BACK',
        subType: glowMeta ? 'LIGHT GLOW' : 'BACK',
        fps,
        lightColor: glowMeta ? glowMeta.lightColor : undefined,
        lightOpts: glowMeta
          ? { ...defaultLightOpts(), glowBehavior: glowMeta.glowBehavior || 'STEADY', glowStyle: 'ADDITIVE GLOW' }
          : undefined,
        glowPixels: glowMeta ? glowMeta.glowPixels : undefined,
        glowHaloRgb: glowMeta ? glowMeta.glowHaloRgb : undefined,
        backOpts: glowMeta ? undefined : { ...defaultBackOpts(), smartFill: false },
        framePixels: sliceFrames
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

function makeRadialGlowPixels(cx, cy, stops) {
  return makePixels(LIGHT_GLOW_SIZE, g => {
    for (let y = 0; y < LIGHT_GLOW_SIZE; y++) {
      for (let x = 0; x < LIGHT_GLOW_SIZE; x++) {
        const d = Math.hypot(x - cx, y - cy);
        for (let i = 0; i < stops.length; i++) {
          if (d < stops[i][0]) {
            g.put(x, y, stops[i][1]);
            break;
          }
        }
      }
    }
  });
}

/* =========================================================================
   1. MONUMENTAL GILDED SPRITELAB SKY CREST (9x2 TILES = 171x38 PX)
   Exact 60x10 wordmark at 2x scale in warm sunlit pearl-ivory with deep
   sapphire 3D bevel, flanked by burnished gold celestial laurel wings and
   the iconic pulsating warm amber-orange "i" crystal beacon.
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

function buildLogoMonument() {
  const offX = 25; // centers 120px wordmark inside 171px (25px filigree wings on each side!)
  const offY = 9;

  // Soft, delicate amber halo centered cleanly on ONLY the orange "i" dot (never washing out "R" or "i"!)
  // "i" dot is at lx = 22..23 -> fullX = 25 + 44..47 = 69..72 (center 70.5)
  // Tile rx = 3 covers x = 57..75 (center 66.5), so offset = +4 -> glow cx = 19 + 4 = 23
  // Tile ry = 0 covers y = 0..18 (center 9.5), dot y = 11..14 (center 12.5) -> offset = +3 -> glow cy = 19 + 3 = 22
  const iDotGlow = makeRadialGlowPixels(23, 22, [
    [3.6, '#ffcf8066'],
    [7.5, '#f59c3d30'],
    [12.5, '#e0722812']
  ]);

  registerMultiTile({
    prefix: '__hub_logo',
    name: 'SPRITELAB CREST',
    cols: 9,
    rows: 2,
    frames: 2,
    fps: 2,
    glowTiles: {
      '3,0': {
        lightColor: '#f59c3d',
        glowBehavior: 'PULSATING',
        glowHaloRgb: { r: 245, g: 156, b: 61 },
        glowPixels: iDotGlow
      }
    },
    painter: (g, frame) => {
      // Decorative burnished-gold celestial wing scrollwork on left & right of wordmark
      const paintWing = (dir) => {
        const ax = dir < 0 ? 22 : 148;
        // Graceful 3-plume golden scroll crest
        g.hline(dir < 0 ? ax - 12 : ax, 19, 13, PAL.gdMid);
        g.hline(dir < 0 ? ax - 10 : ax, 18, 11, PAL.gdHi);
        g.hline(dir < 0 ? ax - 16 : ax + 5, 14, 11, PAL.gdHi);
        g.hline(dir < 0 ? ax - 15 : ax + 4, 15, 11, PAL.gdMid);
        g.hline(dir < 0 ? ax - 12 : ax + 2, 23, 10, PAL.gdMid);
        g.hline(dir < 0 ? ax - 9 : ax + 1, 24, 8, PAL.gdShd);
        g.put(dir < 0 ? ax - 17 : ax + 17, 13, PAL.gdSpec);
        g.put(dir < 0 ? ax - 14 : ax + 14, 18, PAL.gdSpec);
        g.put(dir < 0 ? ax - 13 : ax + 13, 22, PAL.gdHi);
        // Starlight diamond jewel nestled beside wing
        const sx = dir < 0 ? 6 : 164;
        const sy = 18;
        g.put(sx, sy, PAL.gdSpec);
        g.put(sx - 1, sy, frame === 0 ? PAL.gdHi : PAL.wtHi);
        g.put(sx + 1, sy, frame === 0 ? PAL.gdHi : PAL.wtHi);
        g.put(sx, sy - 1, frame === 0 ? PAL.gdHi : PAL.wtHi);
        g.put(sx, sy + 1, frame === 0 ? PAL.gdHi : PAL.wtHi);
      };
      paintWing(-1);
      paintWing(1);

      // Subtle gilded crest underline bar bridging the floating wordmark
      g.hline(42, 32, 87, PAL.gdShd);
      g.hline(46, 31, 79, PAL.gdMid);
      g.hline(60, 31, 51, PAL.gdHi);
      g.rect(83, 30, 5, 3, PAL.gdHi);
      g.put(85, 31, PAL.gdSpec);

      // Pass 1: Deep crisp architectural drop-shadow behind letters
      for (let ly = 0; ly < 10; ly++) {
        const line = SPRITELAB_LOGO_60X10[ly];
        for (let lx = 0; lx < 60; lx++) {
          if (line[lx] === '.') continue;
          const bx = offX + lx * 2;
          const by = offY + ly * 2;
          g.rect(bx + 1, by + 3, 2, 2, '#090e2499');
        }
      }

      // Pass 2: Sculpted pearl-ivory letters, rich dark sapphire outline, golden bottom rim & glowing amber "i"
      for (let ly = 0; ly < 10; ly++) {
        const line = SPRITELAB_LOGO_60X10[ly];
        for (let lx = 0; lx < 60; lx++) {
          const ch = line[lx];
          if (ch === '.') continue;
          const bx = offX + lx * 2;
          const by = offY + ly * 2;
          if (ch === 'K') {
            g.rect(bx, by, 2, 2, '#101833');
          } else if (ch === 'W') {
            const topC = ly <= 2 ? '#ffffff' : (ly <= 5 ? '#fbf6ec' : '#ebe3d3');
            const botC = ly <= 2 ? '#f5efe2' : (ly <= 5 ? '#e2d7c5' : '#cfc1ad');
            g.put(bx, by, topC);
            g.put(bx + 1, by, topC);
            g.put(bx, by + 1, botC);
            g.put(bx + 1, by + 1, botC);
          } else if (ch === 'O') {
            g.put(bx, by, ly === 1 ? '#ffe8b8' : '#ffa754');
            g.put(bx + 1, by, ly === 1 ? '#ffb266' : '#f28530');
            g.put(bx, by + 1, ly === 1 ? '#ffa754' : '#e06e1f');
            g.put(bx + 1, by + 1, ly === 1 ? '#e06e1f' : '#c45210');
          } else if (ch === 'P') {
            g.put(bx, by, '#ffe4be');
            g.put(bx + 1, by, '#ffd09c');
            g.put(bx, by + 1, '#fff5e6');
            g.put(bx + 1, by + 1, '#ffebd2');
          }
        }
      }

      // Pass 3: Delicate animated twinkling starlight diamonds
      const stars = frame === 0
        ? [[16, 6, PAL.gdSpec], [85, 3, PAL.gdSpec], [154, 7, PAL.wtHi], [36, 5, PAL.wtHi], [132, 33, PAL.gdHi]]
        : [[16, 6, PAL.gdHi], [85, 3, PAL.wtFoam], [154, 7, PAL.gdSpec], [36, 5, PAL.gdSpec], [132, 33, PAL.wtHi]];
      for (let i = 0; i < stars.length; i++) {
        const [sx, sy, col] = stars[i];
        g.put(sx, sy, col);
        g.put(sx - 1, sy, '#ffffff55');
        g.put(sx + 1, sy, '#ffffff55');
      }
    }
  });
}

/* =========================================================================
   2. GRAND CATHEDRAL FACADE & STAINED-GLASS ROSE WINDOW (9x7 = 171x133 PX)
   Soaring Gothic-Celestial limestone facade behind spawn: wide vaulted
   open courtyard archway grounded flush on the marble plaza (ty = 0),
   upper balcony cornice aligned cleanly at ty = -2, breathtaking 38px-
   diameter jewel stained-glass Rose Window, warm glowing pier sconces,
   pitched Royal Sapphire gable roof & burnished gold pinnacle.
   ========================================================================= */
function buildGrandCathedralMonument() {
  // Subtle whisper-soft luminous halos so the stained-glass Rose Window & alabaster stone stay 100% crisp!
  const roseGlow = makeRadialGlowPixels(19, 19, [
    [8, '#ffeeb824'],
    [14, '#f5c26416'],
    [18, '#66c8ff0c']
  ]);
  const sconceGlow = makeRadialGlowPixels(19, 20, [
    [4.0, '#fff4cc4c'],
    [8.5, '#ffd47824'],
    [13.5, '#f59e3d0e']
  ]);

  registerMultiTile({
    prefix: '__hub_cathedral',
    name: 'SANCTUARY CATHEDRAL',
    cols: 9,
    rows: 7,
    frames: 2,
    fps: 2,
    glowTiles: {
      '4,2': {
        lightColor: '#ffd478',
        glowBehavior: 'STEADY',
        glowHaloRgb: { r: 255, g: 212, b: 120 },
        glowPixels: roseGlow
      },
      '2,5': {
        lightColor: '#ffd478',
        glowBehavior: 'PULSATING',
        glowHaloRgb: { r: 255, g: 212, b: 120 },
        glowPixels: sconceGlow
      },
      '6,5': {
        lightColor: '#ffd478',
        glowBehavior: 'PULSATING',
        glowHaloRgb: { r: 255, g: 212, b: 120 },
        glowPixels: sconceGlow
      }
    },
    painter: (g, frame) => {
      const W = g.w; // 171
      const H = g.h; // 133
      const cx = 85;

      // --- A. Steeply Pitched Royal Sapphire Cathedral Gable Roof (y = 8..44) ---
      for (let y = 8; y <= 44; y++) {
        const t = (y - 8) / 36;
        const halfW = Math.round(6 + t * 79);
        for (let dx = -halfW; dx <= halfW; dx++) {
          const x = cx + dx;
          const normX = dx / Math.max(1, halfW);
          if (Math.abs(dx) >= halfW - 2) {
            g.put(x, y, Math.abs(dx) === halfW ? PAL.stInk : (dx < 0 ? PAL.gdHi : PAL.gdMid));
          } else {
            g.put(x, y, g.slateShinglePixel(x, y, normX));
          }
        }
      }

      // Golden sunburst finial & spire ornament crowning the cathedral gable (y = 3..10, leaving clean sky under SPRITELAB crest!)
      g.vline(cx, 3, 7, PAL.gdHi);
      g.vline(cx + 1, 5, 5, PAL.gdMid);
      g.hline(cx - 2, 5, 5, PAL.gdHi);
      g.put(cx, 3, PAL.gdSpec);
      g.circle(cx, 9, 2.0, PAL.gdHi);
      g.put(cx - 1, 8, PAL.gdSpec);
      for (const px of [24, 146]) {
        g.rect(px - 2, 24, 5, 16, PAL.stLit);
        g.vline(px - 2, 24, 16, PAL.stHi);
        g.vline(px + 2, 24, 16, PAL.stShd);
        g.rect(px - 1, 18, 3, 6, PAL.rfLit);
        g.put(px, 16, PAL.gdHi);
        g.put(px, 15, PAL.gdSpec);
      }

      // --- B. Upper Limestone Sanctuary Wall & Carved Cornice (y = 26..81) ---
      for (let y = 26; y <= 76; y++) {
        const gableHalf = y < 44 ? Math.round(4 + ((y - 8) / 36) * 76) : 83;
        for (let dx = -gableHalf; dx <= gableHalf; dx++) {
          const x = cx + dx;
          if (y < 44 && Math.abs(dx) >= gableHalf - 3) continue;
          const brickRow = Math.floor(y / 6);
          const bx = (x + (brickRow & 1) * 6) % 12;
          const by = y % 6;
          const isMortar = (by === 0 || bx === 0);
          let col = PAL.stLit;
          if (dx > 50) col = PAL.stMid;
          if (dx < -55) col = PAL.stHi;
          if (isMortar) col = dx > 40 ? PAL.stDeep : PAL.stShd;
          else if (g.hash(x, y, 17) > 0.88) col = PAL.stHi;
          else if (g.hash(x, y, 29) > 0.90) col = PAL.stMid;
          g.put(x, y, col);
        }
      }

      // Carved horizontal stone cornice & burnished gold frieze (aligns cleanly w/ ty = -2 balcony!)
      g.hline(1, 76, W - 2, PAL.stHi);
      g.hline(1, 77, W - 2, PAL.stLit);
      g.hline(1, 78, W - 2, PAL.gdHi);
      g.hline(1, 79, W - 2, PAL.gdMid);
      g.hline(1, 80, W - 2, PAL.stShd);
      g.hline(1, 81, W - 2, PAL.stInk);
      for (let x = 5; x < W - 5; x += 6) {
        g.rect(x, 78, 2, 2, PAL.gdSpec);
        g.put(x + 3, 80, PAL.stDeep);
      }

      // --- C. BREATHTAKING STAINED-GLASS ROSE WINDOW (center cx=85, cy=50, outer R=20) ---
      const rwY = 50;
      g.circle(cx, rwY, 21.0, PAL.stInk);
      g.circle(cx, rwY, 19.6, PAL.stShd);
      g.circle(cx, rwY, 18.4, PAL.stHi);
      g.circle(cx, rwY, 16.8, PAL.gdMid);
      g.circle(cx, rwY, 15.5, PAL.stInk);

      const petalCols = [PAL.glBlue, PAL.glCyan, PAL.glRose, PAL.glGold, PAL.glMint, PAL.glBlue, PAL.glRose, PAL.glCyan];
      for (let dy = -15; dy <= 15; dy++) {
        for (let dx = -15; dx <= 15; dx++) {
          const r = Math.hypot(dx, dy);
          if (r > 14.9) continue;
          const ang = Math.atan2(dy, dx) + Math.PI;
          const sector = Math.floor((ang / (Math.PI * 2)) * 8) % 8;
          const sectorFrac = ((ang / (Math.PI * 2)) * 8) % 1;
          const isSpoke = (sectorFrac < 0.09 || sectorFrac > 0.91) && r > 3.5;
          const isRing = Math.abs(r - 9.4) < 0.75 || Math.abs(r - 4.3) < 0.7;
          if (isSpoke || isRing) {
            g.put(cx + dx, rwY + dy, '#151a30');
          } else if (r < 3.7) {
            g.put(cx + dx, rwY + dy, r < 1.8 ? (frame === 0 ? '#ffffff' : PAL.ltCore) : PAL.gdHi);
          } else if (r < 8.9) {
            const c = (sector & 1) === 0 ? PAL.glGold : PAL.glCyan;
            g.put(cx + dx, rwY + dy, (frame === 1 && (dx + dy) % 3 === 0) ? PAL.ltCore : c);
          } else {
            const baseCol = petalCols[sector];
            const bright = (Math.abs(sectorFrac - 0.5) < 0.16 && r < 13.0);
            g.put(cx + dx, rwY + dy, bright ? (frame === 0 ? PAL.ltCore : '#ffffff') : baseCol);
          }
        }
      }

      // Flanking Arched Clerestory Lancet Windows beside the Rose Window (x = 38, x = 132)
      for (const wx of [38, 132]) {
        g.rect(wx - 7, 46, 15, 23, PAL.stInk);
        g.circle(wx, 46, 7.2, PAL.stInk);
        g.rect(wx - 6, 46, 13, 22, PAL.stShd);
        g.circle(wx, 46, 6.2, PAL.stHi);
        for (let wy = 41; wy <= 66; wy++) {
          const half = wy < 47 ? Math.round(Math.sqrt(Math.max(0, 25 - (46 - wy) * (46 - wy)))) : 5;
          for (let dx = -half; dx <= half; dx++) {
            const lead = (Math.abs(dx) === 0 || wy === 53 || wy === 60);
            let gc = wy < 49 ? PAL.glGold : (wy < 58 ? PAL.glCyan : PAL.glBlue);
            if (Math.abs(dx) <= 1 && wy >= 45 && wy <= 51) gc = frame === 0 ? PAL.ltCore : PAL.gdHi;
            g.put(wx + dx, wy, lead ? '#171d36' : gc);
          }
        }
        g.hline(wx - 8, 68, 17, PAL.stHi);
        g.hline(wx - 8, 69, 17, PAL.stMid);
        g.hline(wx - 7, 70, 15, PAL.stDeep);
      }

      // --- D. SOARING GROUND COURTYARD VAULTED ARCHWAY (y = 82..132, grounded flush on ty = 0!) ---
      for (let y = 82; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const distC = Math.abs(x - cx);
          let openHalf = 45;
          if (y < 108) {
            const dy = 108 - y; // 1..26
            openHalf = Math.round(45 * Math.sqrt(Math.max(0, 1 - (dy / 27) * (dy / 27))));
          }
          // Flanking open cloister arches at x = 15 and x = 155
          const distSide = Math.min(Math.abs(x - 15), Math.abs(x - (W - 16)));
          let sideOpen = 11;
          if (y < 100) {
            const dyS = 100 - y;
            sideOpen = Math.round(11 * Math.sqrt(Math.max(0, 1 - (dyS / 14) * (dyS / 14))));
          }

          if (distC < openHalf - 3) continue; // wide open grand archway!
          if (y >= 88 && distSide < sideOpen - 2) continue; // open side cloister arches!

          // Carved stone voussoir molding & golden inlay rimming the grand central arch
          if (distC <= openHalf + 2 && distC >= openHalf - 3) {
            const isGoldRim = (distC === openHalf - 1);
            const isInkRim = (distC === openHalf - 3);
            g.put(x, y, isInkRim ? PAL.stInk : (isGoldRim ? PAL.gdHi : (x < cx ? PAL.stHi : PAL.stMid)));
            continue;
          }
          if (y >= 86 && distSide <= sideOpen + 1 && distSide >= sideOpen - 2) {
            g.put(x, y, distSide === sideOpen - 2 ? PAL.stInk : PAL.stHi);
            continue;
          }

          const isPierEdge = (x === 0 || x === W - 1 || distC === openHalf + 3);
          const brickRow = Math.floor(y / 6);
          const isMortar = (y % 6 === 0) || ((x + (brickRow & 1) * 5) % 10 === 0);
          let col = x < cx ? PAL.stLit : PAL.stMid;
          if (x < 4 || (x > 29 && x < 36)) col = PAL.stHi;
          if (isMortar) col = PAL.stShd;
          if (isPierEdge) col = PAL.stDeep;
          g.put(x, y, col);
        }
      }

      // Gilded Keystone Crest at the apex of the Grand Arch
      g.rect(cx - 4, 81, 9, 5, PAL.stHi);
      g.rect(cx - 3, 82, 7, 3, PAL.gdHi);
      g.put(cx, 83, PAL.gdSpec);

      // Ornate Fluted Pier Columns & Grounded Stepped Plinths (x = 30..39 and x = 131..140)
      for (const px of [30, 131]) {
        g.rect(px - 1, 82, 11, 3, PAL.gdHi);
        g.hline(px - 1, 85, 11, PAL.stDeep);
        g.vline(px + 2, 86, 41, PAL.stShd);
        g.vline(px + 5, 86, 41, PAL.stShd);
        g.vline(px + 8, 86, 41, PAL.stShd);
        g.vline(px + 1, 86, 41, PAL.stHi);
        g.rect(px - 2, H - 6, 13, 6, PAL.stMid);
        g.hline(px - 2, H - 6, 13, PAL.stHi);
        g.hline(px - 2, H - 4, 13, PAL.gdHi);
        g.hline(px - 2, H - 1, 13, PAL.stInk);
      }

      // Warm Glowing Golden Wall Sconces mounted on the inner grand piers (inside tiles 2,5 and 6,5!)
      for (const sx of [43, 127]) {
        g.rect(sx - 1, 105, 3, 6, PAL.gdMid);
        g.hline(sx - 2, 105, 5, PAL.gdHi);
        g.rect(sx - 1, 101, 3, 4, PAL.ltMid);
        g.rect(sx - 1, 102, 3, 2, PAL.ltHi);
        g.put(sx, 102, frame === 0 ? PAL.ltCore : '#ffffff');
      }
    }
  });
}

/* =========================================================================
   3. TWIN SOARING SAPPHIRE BELL-TOWERS (3x8 TILES = 57x152 PX EACH)
   Left-lit West Tower & Right-lit East Tower with steeply pitched fish-scale
   Royal Sapphire spires, animated fluttering pennants, corbelled belfry
   galleries housing golden bells, glowing lancet windows & arched stone bases!
   ========================================================================= */
function buildBellTowerMonument(prefix, isWest) {
  registerMultiTile({
    prefix,
    name: 'SANCTUARY BELL TOWER',
    cols: 3,
    rows: 8,
    frames: 2,
    fps: 3,
    painter: (g, frame) => {
      const W = g.w; // 57
      const H = g.h; // 152
      const cx = 28;

      // --- A. Fluttering Royal Sapphire & Gold Swallowtail Pennant (y = 2..13) ---
      g.vline(cx, 3, 16, PAL.gdHi);
      g.put(cx, 2, PAL.gdSpec);
      const wave = frame === 0 ? 0 : 1;
      for (let i = 1; i <= 14; i++) {
        const wy = 4 + Math.round(Math.sin(i * 0.45 + frame * 1.9) * 1.1) + (i > 9 ? wave : 0);
        const thick = i < 10 ? 4 : (i < 13 ? 3 : 1);
        for (let dy = 0; dy < thick; dy++) {
          if (i >= 12 && dy === 1) continue; // swallowtail notch!
          const col = dy === 0 ? PAL.rfHi : (dy === 1 ? PAL.gdHi : (dy === 2 ? PAL.rfLit : PAL.rfShd));
          g.put(cx + i, wy + dy, col);
        }
      }

      // --- B. Soaring Fish-Scale Royal Sapphire Conical Spire (y = 14..68) ---
      for (let y = 14; y <= 68; y++) {
        const t = (y - 14) / 54;
        // Graceful slight concave bell-curve flare toward the eaves (fairy-tale castle elegance!)
        const halfW = Math.max(1, Math.round(1 + Math.pow(t, 1.12) * 25));
        for (let dx = -halfW; dx <= halfW; dx++) {
          const x = cx + dx;
          const normX = dx / Math.max(1, halfW);
          if (Math.abs(dx) === halfW) {
            g.put(x, y, PAL.rfInk);
          } else if (dx === -halfW + 1) {
            g.put(x, y, PAL.rfHi); // crisp moonlit left rim
          } else if (Math.abs(dx) <= 1 && y < 22) {
            g.put(x, y, PAL.gdHi); // gilded tip cone
          } else {
            g.put(x, y, g.slateShinglePixel(x, y, normX));
          }
        }
      }
      // Golden orb collar & ornate eaves molding at spire base (y = 66..71)
      g.circle(cx, 17, 2.2, PAL.gdHi);
      g.put(cx - 1, 16, PAL.gdSpec);
      g.hline(2, 67, W - 4, PAL.gdHi);
      g.hline(2, 68, W - 4, PAL.gdMid);
      g.hline(1, 69, W - 2, PAL.stHi);
      g.hline(1, 70, W - 2, PAL.stMid);
      g.hline(2, 71, W - 4, PAL.stInk);

      // --- C. Open Arched Belfry Stage w/ Hanging Golden Sanctuary Bell (y = 72..95) ---
      // Tower shaft width: x = 7 .. 49 (43px wide) with corbelled stone overhang at top & bottom
      for (let y = 72; y <= 95; y++) {
        for (let x = 7; x <= 49; x++) {
          const distC = Math.abs(x - cx);
          // Tall pointed belfry arch opening (showing sky & golden bell silhouette!)
          let archW = 11;
          if (y < 82) {
            const dy = 82 - y;
            archW = Math.round(11 * Math.sqrt(Math.max(0, 1 - (dy / 9) * (dy / 9))));
          }
          if (y >= 74 && y <= 92 && distC < archW) {
            // Subtle shadow inside belfry alcove
            if (distC >= archW - 2 || y === 74) g.put(x, y, PAL.stInk);
            continue;
          }
          let col = x < 18 ? PAL.stHi : (x > 39 ? PAL.stShd : PAL.stLit);
          if (x === 7 || x === 49) col = PAL.stInk;
          else if (y % 5 === 0) col = PAL.stMid;
          g.put(x, y, col);
        }
      }
      // Hanging Burnished-Gold Sanctuary Bell inside the belfry!
      g.vline(cx, 75, 5, PAL.wdMid);
      for (let by = 80; by <= 89; by++) {
        const bw = by < 83 ? 3 : (by < 87 ? 4 : 6);
        for (let dx = -bw; dx <= bw; dx++) {
          const col = dx < -1 ? PAL.gdSpec : (dx <= 1 ? PAL.gdHi : (dx < bw ? PAL.gdMid : PAL.gdShd));
          g.put(cx + dx, by, col);
        }
      }
      g.rect(cx - 1, 90, 3, 2, PAL.gdShd);
      g.put(cx, 91, PAL.gdHi);

      // Corbelled Stone Balcony Band at y = 94..99 (aligns cleanly with walkable parapet at ty=-4!)
      g.rect(3, 94, W - 6, 4, PAL.stLit);
      g.hline(3, 94, W - 6, PAL.stHi);
      g.hline(4, 96, W - 8, PAL.gdHi);
      g.hline(4, 98, W - 8, PAL.stDeep);
      for (let x = 6; x <= W - 8; x += 6) {
        g.rect(x, 99, 3, 2, PAL.stShd);
        g.put(x + 1, 101, PAL.stDeep);
      }

      // --- D. Tall Carved Ashlar Tower Shaft & Glowing Lancet Window (y = 100..151) ---
      for (let y = 100; y < H; y++) {
        // Gentle buttressed flare at the lower ground base (y >= 134)
        const flare = y >= 134 ? Math.min(4, Math.floor((y - 134) / 4)) : 0;
        const leftX = 7 - flare;
        const rightX = 49 + flare;
        for (let x = leftX; x <= rightX; x++) {
          const brickRow = Math.floor(y / 6);
          const isMortar = (y % 6 === 0) || ((x + (brickRow & 1) * 5) % 10 === 0);
          // Alternating dressed corner quoin stones!
          const isQuoin = (x <= leftX + 4 || x >= rightX - 4) && ((brickRow & 1) === 0);
          let col = x < 20 ? PAL.stLit : (x > 38 ? PAL.stMid : PAL.stLit);
          if (x <= leftX + 3) col = isQuoin ? PAL.stHi : PAL.stLit;
          if (x >= rightX - 3) col = isQuoin ? PAL.stShd : PAL.stDeep;
          if (isMortar && !isQuoin) col = PAL.stShd;
          if (x === leftX || x === rightX) col = PAL.stInk;
          g.put(x, y, col);
        }
      }

      // Tall Glowing Stained-Glass Lancet Window (y = 106..126)
      g.rect(cx - 5, 109, 11, 17, PAL.stInk);
      g.circle(cx, 109, 5.2, PAL.stInk);
      for (let wy = 105; wy <= 124; wy++) {
        const half = wy < 110 ? Math.round(Math.sqrt(Math.max(0, 16 - (109 - wy) * (109 - wy)))) : 4;
        for (let dx = -half; dx <= half; dx++) {
          const isLead = dx === 0 || wy === 114 || wy === 120;
          const glowCol = wy < 113 ? PAL.ltCore : (wy < 119 ? PAL.ltHi : PAL.glCyan);
          g.put(cx + dx, wy, isLead ? '#161b30' : (frame === 1 && wy < 114 && Math.abs(dx) === 1 ? '#ffffff' : glowCol));
        }
      }
      g.hline(cx - 6, 126, 13, PAL.stHi);
      g.hline(cx - 6, 127, 13, PAL.stShd);

      // Welcoming Ground-Floor Pointed Tower Archway Door (y = 132..151)
      for (let y = 132; y < H; y++) {
        let half = 9;
        if (y < 141) {
          const dy = 141 - y;
          half = Math.round(9 * Math.sqrt(Math.max(0, 1 - (dy / 9) * (dy / 9))));
        }
        for (let dx = -half - 2; dx <= half + 2; dx++) {
          const ax = cx + dx;
          if (Math.abs(dx) > half) {
            // Carved stone arch voussoir ring
            g.put(ax, y, Math.abs(dx) === half + 2 ? PAL.stShd : PAL.stHi);
          } else if (Math.abs(dx) === half) {
            g.put(ax, y, PAL.stInk);
          } else {
            // Warm lantern-lit recessed timber sanctuary doorway
            const plank = (Math.abs(dx) % 3 === 0);
            const warm = y < 143 && Math.abs(dx) <= 4;
            g.put(ax, y, plank ? PAL.wdInk : (warm ? PAL.wdLit : PAL.wdShd));
          }
        }
      }
      // Small arched brass keyhole & ring on doorway
      g.rect(cx - 1, 144, 3, 2, PAL.gdHi);
      g.put(cx, 145, PAL.gdSpec);
      // Slight directional sunlit accent differentiating West vs East outer edge
      if (isWest) {
        g.vline(4, 136, 15, PAL.stHi);
      } else {
        g.vline(52, 136, 15, PAL.stDeep);
      }
      g.hline(3, H - 1, W - 6, PAL.stInk);
    }
  });
}

/* =========================================================================
   4. SCULPTED ORGANIC SANCTUARY BLOSSOM TREES (5x5 = 95x95 & 4x4 = 76x76)
   Handcrafted gnarled curving bark trunks, flared roots, multi-layered
   dithered emerald foliage clusters (zero boxy cubes!), peach-sakura
   blossom sprays, and glowing warm glass tree-lanterns!
   ========================================================================= */
function buildSanctuaryTrees() {
  // Grand 5x5 Blossom Tree (95x95 px, trunk grounded cleanly at bottom-center!)
  registerMultiTile({
    prefix: '__hub_tree_grand',
    name: 'SANCTUARY BLOSSOM TREE',
    cols: 5,
    rows: 5,
    frames: 2,
    fps: 2,
    painter: (g, frame) => {
      const cx = 47;
      const H = g.h; // 95

      // 1. Gnarled Organic Curving Bark Trunk & Flared Roots (y = 44..94)
      for (let y = 44; y < H; y++) {
        const t = (y - 44) / 50; // 0 (crown fork) .. 1 (roots)
        const curve = Math.sin(t * Math.PI * 0.95) * 3.8;
        const halfW = Math.round(4.5 + Math.pow(t, 1.55) * 7.5);
        for (let dx = -halfW; dx <= halfW; dx++) {
          const x = Math.round(cx + curve + dx);
          // Organic root clefts at very bottom
          if (y > 88 && Math.abs(dx) < 2 && ((x + y) & 1)) continue;
          const norm = dx / Math.max(1, halfW);
          const barkGrain = g.hash(x, Math.floor(y / 3), 41);
          let col = PAL.wdMid;
          if (Math.abs(dx) === halfW) col = PAL.wdInk;
          else if (norm < -0.45) col = barkGrain > 0.35 ? PAL.wdHi : PAL.wdLit;
          else if (norm < 0.15) col = barkGrain > 0.55 ? PAL.wdLit : PAL.wdMid;
          else if (norm < 0.65) col = barkGrain > 0.7 ? PAL.wdMid : PAL.wdShd;
          else col = PAL.wdShd;
          g.put(x, y, col);
        }
      }
      // Reaching main tree boughs extending left & right into the foliage canopy
      for (let i = 0; i < 18; i++) {
        const t = i / 17;
        const lx = Math.round(cx - 2 - i * 1.15);
        const ly = Math.round(52 - i * 0.68);
        const rx = Math.round(cx + 3 + i * 1.2);
        const ry = Math.round(54 - i * 0.62);
        const th = Math.max(1, Math.round(3.5 * (1 - t * 0.65)));
        g.rect(lx, ly, th, th, PAL.wdMid);
        g.put(lx, ly, PAL.wdHi);
        g.rect(rx, ry, th, th, PAL.wdShd);
        g.put(rx, ry, PAL.wdLit);
      }

      // 2. Hanging Warm Golden Glass Tree-Lanterns suspended beneath the lower boughs!
      const sway = frame === 0 ? 0 : 1;
      for (const [lx, ly0, ly1] of [[24, 52, 64], [70, 54, 66]]) {
        g.vline(lx, ly0, ly1 - ly0, PAL.gdMid);
        const bx = lx + sway;
        g.hline(bx - 2, ly1, 5, PAL.gdHi);
        g.rect(bx - 2, ly1 + 1, 5, 5, PAL.ltMid);
        g.rect(bx - 1, ly1 + 2, 3, 3, PAL.ltHi);
        g.put(bx, ly1 + 3, PAL.ltCore);
        g.hline(bx - 1, ly1 + 6, 3, PAL.gdMid);
        // Subtle warm glow halo specks around lantern
        g.put(bx - 3, ly1 + 3, '#ffd97844');
        g.put(bx + 3, ly1 + 3, '#ffd97844');
        g.put(bx, ly1 + 7, '#ffd97844');
      }

      // 3. Billowing Multi-Layered Organic Emerald & Blossom Canopy (back shadow -> lush mid -> sunlit crown!)
      const clusters = [
        // Deep lower canopy pads
        [22, 46, 17, 13, 11, 0.04],
        [72, 47, 17, 13, 12, 0.04],
        [47, 48, 22, 13, 13, 0.03],
        // Mid billowing crown lobes
        [18, 34, 16, 14, 21, 0.09],
        [76, 35, 16, 14, 22, 0.08],
        [34, 34, 19, 15, 23, 0.08],
        [60, 34, 19, 15, 24, 0.09],
        // High sunlit peak dome
        [29, 21, 15, 13, 31, 0.12],
        [64, 22, 15, 12, 32, 0.11],
        [47, 17, 19, 14, 33, 0.14],
        [44, 26, 16, 12, 34, 0.10]
      ];
      for (let i = 0; i < clusters.length; i++) {
        const [x, y, rx, ry, seed, bc] = clusters[i];
        g.leafCluster(x, y, rx, ry, seed, bc);
      }

      // Crisp delicate blossom clusters & softly drifting petals
      const blossoms = [
        [23, 25], [35, 16], [51, 14], [65, 21], [74, 32],
        [19, 36], [42, 30], [58, 33], [30, 40], [67, 41]
      ];
      for (let i = 0; i < blossoms.length; i++) {
        const [bx, by] = blossoms[i];
        g.put(bx, by, PAL.blHi);
        g.put(bx + 1, by, PAL.blMid);
        g.put(bx, by + 1, PAL.blMid);
        g.put(bx + 1, by + 1, PAL.blShd);
      }
      // Two softly floating blossom petals beneath the tree
      g.put(31 + frame, 62 + frame, PAL.blMid);
      g.put(61 - frame, 71 + frame, PAL.blHi);
    }
  });

  // Slender 4x4 Overlook Blossom Tree (76x76 px, leaning gently toward the open sky!)
  registerMultiTile({
    prefix: '__hub_tree_slender',
    name: 'OVERLOOK BLOSSOM TREE',
    cols: 4,
    rows: 4,
    frames: 2,
    fps: 2,
    painter: (g, frame) => {
      const cx = 36;
      const H = g.h; // 76
      for (let y = 34; y < H; y++) {
        const t = (y - 34) / 42;
        const curve = Math.sin(t * Math.PI * 0.85) * -3.5 + (1 - t) * 4;
        const halfW = Math.round(3.2 + Math.pow(t, 1.5) * 5.2);
        for (let dx = -halfW; dx <= halfW; dx++) {
          const x = Math.round(cx + curve + dx);
          const norm = dx / Math.max(1, halfW);
          let col = PAL.wdMid;
          if (Math.abs(dx) === halfW) col = PAL.wdInk;
          else if (norm < -0.4) col = PAL.wdHi;
          else if (norm < 0.2) col = PAL.wdLit;
          else col = PAL.wdShd;
          g.put(x, y, col);
        }
      }
      // Single warm lantern dangling on left side
      const lx = 22 + frame;
      g.vline(22, 42, 10, PAL.gdMid);
      g.rect(lx - 2, 52, 5, 5, PAL.ltMid);
      g.rect(lx - 1, 53, 3, 3, PAL.ltHi);
      g.put(lx, 54, PAL.ltCore);

      const clusters = [
        [22, 36, 14, 11, 51, 0.06],
        [54, 34, 15, 11, 52, 0.07],
        [38, 35, 16, 12, 53, 0.05],
        [26, 23, 14, 12, 54, 0.11],
        [50, 21, 14, 12, 55, 0.12],
        [39, 15, 16, 12, 56, 0.14]
      ];
      for (let i = 0; i < clusters.length; i++) {
        const [x, y, rx, ry, seed, bc] = clusters[i];
        g.leafCluster(x, y, rx, ry, seed, bc);
      }
    }
  });
}

/* =========================================================================
   5. ANIMATED TIERED ALABASTER SANCTUARY FOUNTAIN (4x3 TILES = 76x57 PX)
   4-frame sparkling turquoise water cascades arcing gracefully from a
   gilded finial chalice into sculpted alabaster marble bowls!
   ========================================================================= */
function buildFountainMonument() {
  registerMultiTile({
    prefix: '__hub_fountain',
    name: 'SANCTUARY FOUNTAIN',
    cols: 4,
    rows: 3,
    frames: 4,
    fps: 6,
    painter: (g, frame) => {
      const cx = 38;
      const H = g.h; // 57

      // 1. Wide Stepped Octagonal Alabaster Basin (y = 40..56)
      g.rect(4, 52, 68, 5, PAL.stMid);
      g.hline(4, 52, 68, PAL.stHi);
      g.hline(4, 56, 68, PAL.stInk);
      g.rect(7, 42, 62, 11, PAL.stLit);
      g.hline(6, 41, 64, PAL.stHi);
      g.hline(6, 42, 64, PAL.stLit);
      g.hline(7, 44, 62, PAL.gdHi);
      g.hline(7, 45, 62, PAL.gdMid);
      // Carved vertical panel recesses on the marble basin front
      for (let px = 11; px <= 63; px += 10) {
        g.rect(px, 46, 7, 5, PAL.stMid);
        g.hline(px, 46, 7, PAL.stShd);
        g.vline(px, 46, 5, PAL.stShd);
        g.put(px + 3, 48, PAL.gdHi);
      }
      g.vline(7, 42, 11, PAL.stInk);
      g.vline(68, 42, 11, PAL.stInk);

      // Crystal turquoise water shimmering inside the main basin (y = 39..41)
      g.hline(9, 40, 58, PAL.wtMid);
      g.hline(10, 39, 56, PAL.wtHi);
      for (let rx = 12; rx <= 62; rx += 6) {
        const shift = (frame * 2 + rx) % 8;
        if (shift < 3) g.hline(rx, 39, 3, PAL.wtFoam);
      }

      // 2. Sculpted Central Pedestal & Upper Chalice Bowl (y = 14..40)
      g.rect(cx - 4, 27, 9, 13, PAL.stLit);
      g.vline(cx - 4, 27, 13, PAL.stHi);
      g.vline(cx + 4, 27, 13, PAL.stShd);
      g.vline(cx - 5, 27, 13, PAL.stInk);
      g.vline(cx + 5, 27, 13, PAL.stInk);

      // Upper sculpted marble chalice bowl (y = 22..28)
      for (let dy = 0; dy <= 6; dy++) {
        const hw = Math.round(14 - dy * 1.4);
        g.hline(cx - hw, 22 + dy, hw * 2 + 1, dy < 2 ? PAL.stHi : (dy < 4 ? PAL.stLit : PAL.stMid));
        g.put(cx - hw - 1, 22 + dy, PAL.stInk);
        g.put(cx + hw + 1, 22 + dy, PAL.stInk);
      }
      g.hline(cx - 12, 24, 25, PAL.gdHi);
      g.hline(cx - 12, 21, 25, PAL.wtHi);

      // Top Golden Spout Finial (y = 11..21)
      g.rect(cx - 2, 14, 5, 8, PAL.stLit);
      g.vline(cx - 2, 14, 8, PAL.stHi);
      g.circle(cx, 13, 2.6, PAL.gdHi);
      g.put(cx - 1, 12, PAL.gdSpec);
      g.vline(cx, 9, 4, PAL.gdHi);

      // 3. 4-Frame Animated Sparkling Turquoise Water Arcs & Mist Sprays!
      const drawWaterArc = (dir, x0, y0, spanX, dropY, peakH) => {
        const steps = 22;
        for (let s = 0; s <= steps; s++) {
          const t = s / steps;
          const x = Math.round(x0 + dir * spanX * t);
          const y = Math.round(y0 + dropY * t * t - peakH * Math.sin(t * Math.PI));
          const sparkle = ((s - frame * 2) % 5 + 5) % 5 === 0;
          g.put(x, y, sparkle ? PAL.wtFoam : (t < 0.45 ? PAL.wtHi : PAL.wtMid));
          if (t > 0.25 && t < 0.85) g.put(x, y + 1, PAL.wtMid);
        }
      };
      // Upper spout arcing gracefully into upper chalice
      drawWaterArc(-1, cx, 9, 10, 12, 5);
      drawWaterArc(1, cx, 9, 10, 12, 5);
      // Central crown jet bubbling straight up
      g.vline(cx, 5 + (frame & 1), 5, PAL.wtHi);
      g.put(cx, 4 + (frame & 1), PAL.wtFoam);
      g.put(cx - 1, 6 + ((frame + 1) & 1), PAL.wtFoam);
      g.put(cx + 1, 6 + (frame & 1), PAL.wtFoam);

      // Cascading curtains spilling over the upper bowl rim into the main basin!
      drawWaterArc(-1, cx - 12, 21, 12, 18, 2);
      drawWaterArc(1, cx + 12, 21, 12, 18, 2);
      drawWaterArc(-1, cx - 7, 22, 9, 17, 1);
      drawWaterArc(1, cx + 7, 22, 9, 17, 1);

      // Animated splash droplets dancing above the main basin surface!
      const splashes = [
        [cx - 24, 37], [cx - 16, 37], [cx + 16, 37], [cx + 24, 37],
        [cx - 10, 19], [cx + 10, 19]
      ];
      for (let i = 0; i < splashes.length; i++) {
        const [sx, sy] = splashes[i];
        const lift = ((frame + i) % 4) < 2 ? 0 : -1;
        g.put(sx, sy + lift, PAL.wtFoam);
        g.put(sx + (i & 1 ? 1 : -1), sy + 1, PAL.wtHi);
      }
    }
  });
}

/* =========================================================================
   6. ELEVATED DOMED BOTANICAL SKY-GAZEBO (5x4 TILES = 95x76 PX)
   Delicate alabaster & royal sapphire domed pavilion hovering above the
   Help Garden with flowering climbing ivy and golden chandelier crest.
   ========================================================================= */
function buildGazeboMonument() {
  const gazGlow = makeRadialGlowPixels(19, 19, [
    [4.0, '#fff5cc48'],
    [8.5, '#ffd47822'],
    [13.5, '#f59e3d0e']
  ]);

  registerMultiTile({
    prefix: '__hub_gazebo',
    name: 'GARDEN SKY-GAZEBO',
    cols: 5,
    rows: 4,
    frames: 1,
    glowTiles: {
      '2,2': {
        lightColor: '#ffd478',
        glowBehavior: 'STEADY',
        glowHaloRgb: { r: 255, g: 212, b: 120 },
        glowPixels: gazGlow
      }
    },
    painter: (g) => {
      const W = g.w; // 95
      const H = g.h; // 76
      const cx = 47;

      // Scalloped Royal Sapphire Dome Roof (y = 8..31)
      g.vline(cx, 1, 8, PAL.gdHi);
      g.put(cx, 1, PAL.gdSpec);
      g.circle(cx, 7, 2.2, PAL.gdHi);
      for (let y = 9; y <= 30; y++) {
        const t = (y - 9) / 21;
        const halfW = Math.round(5 + Math.sin(t * Math.PI * 0.52) * 40);
        for (let dx = -halfW; dx <= halfW; dx++) {
          const norm = dx / Math.max(1, halfW);
          if (Math.abs(dx) === halfW) g.put(cx + dx, y, PAL.rfInk);
          else if (Math.abs(dx) <= 1 || Math.abs(dx) === Math.round(halfW * 0.5)) g.put(cx + dx, y, PAL.gdHi);
          else g.put(cx + dx, y, g.slateShinglePixel(cx + dx, y, norm));
        }
      }
      // Carved stone eaves & gilded lattice architrave (y = 30..36)
      g.rect(3, 30, W - 6, 5, PAL.stLit);
      g.hline(3, 30, W - 6, PAL.stHi);
      g.hline(4, 32, W - 8, PAL.gdHi);
      g.hline(4, 33, W - 8, PAL.gdMid);
      g.hline(3, 35, W - 6, PAL.stInk);

      // Slender Fluted Alabaster Columns + Graceful Open Arch Spandrels (y = 36..75)
      for (const colX of [10, 84]) {
        g.rect(colX - 3, 36, 7, 3, PAL.gdHi);
        g.rect(colX - 2, 39, 5, 33, PAL.stLit);
        g.vline(colX - 2, 39, 33, PAL.stHi);
        g.vline(colX, 39, 33, PAL.stMid);
        g.vline(colX + 2, 39, 33, PAL.stShd);
        g.vline(colX - 3, 39, 33, PAL.stInk);
        g.vline(colX + 3, 39, 33, PAL.stInk);
        g.rect(colX - 4, 72, 9, 4, PAL.stMid);
        g.hline(colX - 4, 72, 9, PAL.stHi);
        g.hline(colX - 4, 75, 9, PAL.stInk);
      }
      // Delicate corner arch filigree connecting columns to eaves
      for (let i = 0; i < 14; i++) {
        const y = 36 + i;
        const span = Math.round(14 * Math.pow(1 - i / 14, 1.4));
        g.hline(13, y, span, PAL.stLit);
        g.put(13 + span, y, PAL.gdHi);
        g.hline(81 - span, y, span, PAL.stMid);
        g.put(81 - span, y, PAL.gdHi);
      }
      // Warm Hanging Golden Gazebo Lantern inside tile (2,2) (x = 47, y = 36..52)
      g.vline(cx, 36, 8, PAL.gdMid);
      g.hline(cx - 2, 44, 5, PAL.gdHi);
      g.rect(cx - 2, 45, 5, 5, PAL.ltMid);
      g.rect(cx - 1, 46, 3, 3, PAL.ltHi);
      g.put(cx, 47, PAL.ltCore);
      g.hline(cx - 1, 50, 3, PAL.gdMid);

      // Low carved open balustrade railing across center & right (leaves rx=1 clean for the sit bench!)
      g.hline(38, 64, 44, PAL.stHi);
      g.hline(38, 65, 44, PAL.stMid);
      for (let bx = 40; bx <= 76; bx += 6) {
        g.rect(bx, 66, 2, 9, PAL.stLit);
        g.put(bx, 66, PAL.stHi);
      }
      // Twining flowering emerald ivy wrapping the gazebo eaves & columns!
      g.leafCluster(12, 37, 7, 5, 61, 0.25);
      g.leafCluster(83, 37, 7, 5, 62, 0.25);
      g.leafCluster(10, 52, 5, 6, 63, 0.2);
      g.leafCluster(84, 54, 5, 6, 64, 0.2);
    }
  });
}

/* =========================================================================
   7. COLONNADED ASTRAL HOME PORTAL TEMPLE (5x5 TILES = 95x95 PX)
   Classical-celestial alabaster monument framing the interactive Home Gate
   with fluted Corinthian columns, gilded compass-star pediment, sapphire
   sanctuary dome, and animated flickering golden temple braziers!
   ========================================================================= */
function buildPortalTempleMonument() {
  registerMultiTile({
    prefix: '__hub_portal_temple',
    name: 'ASTRAL GATE TEMPLE',
    cols: 5,
    rows: 5,
    frames: 2,
    fps: 4,
    painter: (g, frame) => {
      const W = g.w; // 95
      const H = g.h; // 95
      const cx = 47;

      // 1. Stepped Royal Sapphire Dome & Gold Compass Finial (y = 2..28)
      g.vline(cx, 1, 7, PAL.gdHi);
      g.put(cx, 1, PAL.gdSpec);
      g.hline(cx - 2, 4, 5, PAL.gdHi);
      for (let y = 7; y <= 25; y++) {
        const t = (y - 7) / 18;
        const hw = Math.round(3 + Math.sin(t * Math.PI * 0.55) * 28);
        for (let dx = -hw; dx <= hw; dx++) {
          const norm = dx / Math.max(1, hw);
          if (Math.abs(dx) === hw) g.put(cx + dx, y, PAL.rfInk);
          else if (Math.abs(dx) === Math.round(hw * 0.45)) g.put(cx + dx, y, PAL.gdHi);
          else g.put(cx + dx, y, g.slateShinglePixel(cx + dx, y, norm));
        }
      }

      // 2. Classical Triangular Pediment w/ Burnished Gold Starburst Emblem (y = 24..42)
      for (let y = 24; y <= 40; y++) {
        const t = (y - 24) / 16;
        const hw = Math.round(4 + t * 40);
        for (let dx = -hw; dx <= hw; dx++) {
          const x = cx + dx;
          const isEdge = Math.abs(dx) >= hw - 2 || y >= 39;
          if (Math.abs(dx) === hw) g.put(x, y, PAL.stInk);
          else if (isEdge) g.put(x, y, y === 39 ? PAL.gdHi : (dx < 0 ? PAL.stHi : PAL.stLit));
          else g.put(x, y, PAL.rfShd); // recessed deep sapphire tympanum so golden compass pops!
        }
      }
      // Radiant 8-point golden compass star in the pediment tympanum
      g.circle(cx, 33, 3.2, PAL.gdHi);
      g.put(cx, 33, PAL.gdSpec);
      g.hline(cx - 7, 33, 15, PAL.gdHi);
      g.vline(cx, 28, 10, PAL.gdHi);
      g.line(cx - 4, 29, cx + 4, 37, PAL.gdMid);
      g.line(cx + 4, 29, cx - 4, 37, PAL.gdMid);
      g.hline(4, 41, W - 8, PAL.stHi);
      g.hline(4, 42, W - 8, PAL.stMid);
      g.hline(4, 43, W - 8, PAL.stInk);

      // 3. Twin Pairs of Fluted Marble Columns (left x = 12, 23; right x = 71, 82)
      for (const colX of [12, 23, 71, 82]) {
        // Corinthian gilded scroll capital
        g.rect(colX - 4, 44, 9, 4, PAL.gdHi);
        g.hline(colX - 4, 44, 9, PAL.gdSpec);
        g.hline(colX - 3, 47, 7, PAL.gdMid);
        // Fluted marble shaft
        g.rect(colX - 3, 48, 7, 42, PAL.stLit);
        g.vline(colX - 3, 48, 42, PAL.stInk);
        g.vline(colX - 2, 48, 42, PAL.stHi);
        g.vline(colX, 48, 42, PAL.stShd);
        g.vline(colX + 2, 48, 42, PAL.stMid);
        g.vline(colX + 3, 48, 42, PAL.stInk);
        // Stepped marble base
        g.rect(colX - 4, 90, 9, 5, PAL.stMid);
        g.hline(colX - 4, 90, 9, PAL.stHi);
        g.hline(colX - 4, 94, 9, PAL.stInk);
      }

      // 4. Sculpted Inner Arch Halo Framing the Interactive Portal Slot at Center
      for (let y = 44; y <= 94; y++) {
        if (y < 60) {
          const dy = 60 - y;
          const archR = Math.round(19 * Math.sqrt(Math.max(0, 1 - (dy / 16) * (dy / 16))));
          g.put(cx - archR, y, PAL.gdHi);
          g.put(cx - archR - 1, y, PAL.stHi);
          g.put(cx + archR, y, PAL.gdHi);
          g.put(cx + archR + 1, y, PAL.stMid);
        }
      }

      // 5. Animated Flickering Golden Temple Braziers Flanking the Gate (x = 17, x = 77)
      for (const bx of [17, 77]) {
        g.rect(bx - 3, 84, 7, 11, PAL.stMid);
        g.hline(bx - 3, 84, 7, PAL.stHi);
        g.rect(bx - 4, 81, 9, 3, PAL.gdMid);
        g.hline(bx - 4, 81, 9, PAL.gdHi);
        // Dancing golden flame!
        const flick = frame === 0 ? 0 : 1;
        g.circle(bx, 78, 2.5, PAL.ltMid);
        g.circle(bx + (flick ? 1 : -1), 77, 1.8, PAL.ltHi);
        g.put(bx, 75 - flick, PAL.ltCore);
        g.put(bx + (flick ? -1 : 1), 73, '#ffd97888');
      }
    }
  });
}

/* =========================================================================
   8. GLASS-AND-GOLD HARMONY CONSERVATORY PAVILION (7x5 TILES = 133x95 PX)
   Sweeping botanical-acoustic conservatory behind the Grand Piano & Harp:
   translucent aquamarine & gold stained-glass dome fanlight, gilded iron
   ribs, draped cobalt velvet stage curtains, and floating acoustic lyre crest.
   ========================================================================= */
function buildConservatoryMonument() {
  const chandGlow = makeRadialGlowPixels(19, 19, [
    [4.5, '#fff4cc4c'],
    [9.5, '#ffd47824'],
    [15, '#f59e3d0e']
  ]);

  registerMultiTile({
    prefix: '__hub_conservatory',
    name: 'HARMONY CONSERVATORY',
    cols: 7,
    rows: 5,
    frames: 2,
    fps: 2,
    glowTiles: {
      '3,2': {
        lightColor: '#ffd478',
        glowBehavior: 'STEADY',
        glowHaloRgb: { r: 255, g: 212, b: 120 },
        glowPixels: chandGlow
      }
    },
    painter: (g, frame) => {
      const W = g.w; // 133
      const H = g.h; // 95
      const cx = 66;

      // 1. Sweeping Glass-and-Gold Dome Conservatory Arch (y = 8..44)
      g.vline(cx, 1, 9, PAL.gdHi);
      g.put(cx, 1, PAL.gdSpec);
      g.circle(cx, 8, 2.4, PAL.gdHi);

      for (let y = 10; y <= 44; y++) {
        const t = (y - 10) / 34;
        const halfW = Math.round(10 + Math.sin(t * Math.PI * 0.5) * 52);
        for (let dx = -halfW; dx <= halfW; dx++) {
          const x = cx + dx;
          const norm = Math.abs(dx) / Math.max(1, halfW);
          if (Math.abs(dx) >= halfW - 2) {
            g.put(x, y, Math.abs(dx) === halfW ? PAL.stInk : PAL.gdHi);
          } else if (y <= 14 || y === 26 || y === 43) {
            g.put(x, y, PAL.gdHi);
          } else {
            // Radial wrought-gold conservatory mullions
            const rib = (Math.abs(dx) <= 1) || Math.abs(norm - 0.36) < 0.045 || Math.abs(norm - 0.72) < 0.045;
            if (rib) {
              g.put(x, y, PAL.gdMid);
            } else {
              // Luminous translucent turquoise & gold conservatory glass panes
              const glassCol = y < 26
                ? ((dx + y) % 5 === 0 ? '#a8f0ffbb' : '#4fb5d988')
                : (Math.abs(norm) < 0.36 ? '#ffe28c66' : '#3d8bc277');
              g.put(x, y, glassCol);
            }
          }
        }
      }

      // Carved Alabaster Entablature & Gilded Lyre Crest (y = 43..49)
      g.rect(3, 43, W - 6, 6, PAL.stLit);
      g.hline(3, 43, W - 6, PAL.stHi);
      g.hline(4, 45, W - 8, PAL.gdHi);
      g.hline(4, 46, W - 8, PAL.gdMid);
      g.hline(3, 48, W - 6, PAL.stInk);
      // Golden miniature Lyre emblem centered on the architrave
      g.rect(cx - 4, 37, 9, 8, PAL.rfMid);
      g.vline(cx - 3, 38, 6, PAL.gdHi);
      g.vline(cx + 3, 38, 6, PAL.gdHi);
      g.hline(cx - 3, 43, 7, PAL.gdHi);
      g.vline(cx - 1, 39, 4, PAL.gdSpec);
      g.vline(cx + 1, 39, 4, PAL.gdSpec);

      // 2. Sculpted Twin Marble Conservatory Pillars + Draped Sapphire Swag Curtains (y = 49..94)
      for (const colX of [10, W - 11]) {
        g.rect(colX - 4, 49, 9, 4, PAL.gdHi);
        g.rect(colX - 3, 53, 7, 37, PAL.stLit);
        g.vline(colX - 3, 53, 37, PAL.stInk);
        g.vline(colX - 2, 53, 37, PAL.stHi);
        g.vline(colX, 53, 37, PAL.stShd);
        g.vline(colX + 2, 53, 37, PAL.stMid);
        g.vline(colX + 3, 53, 37, PAL.stInk);
        g.rect(colX - 4, 90, 9, 5, PAL.stMid);
        g.hline(colX - 4, 90, 9, PAL.stHi);
      }

      // Draped Royal Sapphire Velvet Curtains framing the open acoustic stage
      for (let y = 49; y <= 84; y++) {
        const t = (y - 49) / 35;
        const wCurt = Math.round(14 * (1 - t * 0.55) + Math.sin(t * 4.5) * 2);
        for (let i = 0; i < wCurt; i++) {
          const pleat = (i % 3 === 0) ? PAL.rfLit : (i % 3 === 1 ? PAL.rfMid : PAL.rfShd);
          g.put(14 + i, y, i === wCurt - 1 ? PAL.gdHi : pleat);
          g.put(W - 15 - i, y, i === wCurt - 1 ? PAL.gdHi : pleat);
        }
      }

      // Open Arched Golden Acoustic Lattice Backdrop along lower stage rear (y = 75..94)
      g.hline(14, 78, W - 28, PAL.stHi);
      g.hline(14, 79, W - 28, PAL.gdMid);
      for (let bx = 18; bx < W - 18; bx += 7) {
        g.rect(bx, 80, 2, 14, PAL.stLit);
        g.put(bx, 80, PAL.stHi);
      }

      // Warm Suspended Golden Chandelier in Conservatory Center (cx, y = 49..62)
      g.vline(cx, 49, 7, PAL.gdMid);
      g.hline(cx - 8, 56, 17, PAL.gdHi);
      g.hline(cx - 6, 57, 13, PAL.gdMid);
      g.put(cx, 58, PAL.gdSpec);
      for (const lx of [cx - 7, cx, cx + 7]) {
        g.rect(lx - 1, 53, 3, 3, PAL.ltHi);
        g.put(lx, 52, frame === 0 ? PAL.ltCore : '#ffffff');
      }
    }
  });
}

/* =========================================================================
   9. FLOATING LEVITATION CRYSTAL CRADLE (3x2 TILES = 57x38 PX)
   Carved stone anchor & faceted azure-gold levitation crystal suspended
   beneath the heart of the Sanctuary Island.
   ========================================================================= */
function buildLevitationCoreMonument() {
  const coreGlow = makeRadialGlowPixels(19, 19, [
    [5.5, '#c2f7ff58'],
    [11, '#66d9ff28'],
    [16.5, '#3090d610']
  ]);

  registerMultiTile({
    prefix: '__hub_core_crystal',
    name: 'LEVITATION CORE',
    cols: 3,
    rows: 2,
    frames: 4,
    fps: 4,
    glowTiles: {
      '1,0': {
        lightColor: '#66d9ff',
        glowBehavior: 'PULSATING',
        glowHaloRgb: { r: 102, g: 217, b: 255 },
        glowPixels: coreGlow
      }
    },
    painter: (g, frame) => {
      const cx = 28;
      const bob = frame === 1 ? -1 : (frame === 3 ? 1 : 0);
      // Carved stone cradle arms curving down from island underside
      g.rect(12, 0, 33, 5, PAL.rkMid);
      g.hline(12, 0, 33, PAL.rkLit);
      g.rect(14, 5, 5, 11, PAL.rkShd);
      g.rect(38, 5, 5, 11, PAL.rkShd);
      g.put(16, 16, PAL.gdHi);
      g.put(40, 16, PAL.gdHi);

      // Faceted Floating Astral Crystal Spire (center, bobbing gently!)
      const topY = 6 + bob;
      const botY = 33 + bob;
      const midY = 17 + bob;
      for (let y = topY; y <= botY; y++) {
        const hw = y <= midY
          ? Math.round(1 + ((y - topY) / Math.max(1, midY - topY)) * 7)
          : Math.round(8 * (1 - (y - midY) / Math.max(1, botY - midY)));
        for (let dx = -hw; dx <= hw; dx++) {
          let col = PAL.wtMid;
          if (Math.abs(dx) === hw) col = PAL.wtDeep;
          else if (dx < -1) col = PAL.wtFoam;
          else if (dx <= 1) col = PAL.wtHi;
          else col = PAL.wtShd;
          g.put(cx + dx, y, col);
        }
      }
      // Orbiting golden rune flecks
      const orbit = [
        [cx - 12, 16 + bob], [cx + 12, 20 - bob],
        [cx - 9, 26 - bob], [cx + 10, 12 + bob]
      ];
      const activeIdx = frame % orbit.length;
      for (let i = 0; i < orbit.length; i++) {
        g.put(orbit[i][0], orbit[i][1], i === activeIdx ? PAL.gdSpec : PAL.wtHi);
      }
    }
  });
}

/* =========================================================================
   10. BREATHTAKING 3-LAYER PANORAMIC PARALLAX VISTA (240x120 PX EACH)
   Zero muddy grey atmoTint! Crisp twilight-to-golden-hour horizon glow,
   luminous crescent moon, distant floating sky-citadels & aqueducts,
   volumetric sunlit cloud sea, and closer botanical ruins!
   ========================================================================= */
function buildHubSceneryLayers() {
  const W = SCENERY_W; // 240
  const H = SCENERY_H; // 120

  // Helper: Volumetric sunlit twilight pixel cloud bank (rich twilight apricot-lavender — never blows out foreground alabaster!)
  const paintCloudBank = (g, cx, cy, rx, ry, seed = 1, palette = null) => {
    const c = palette || {
      rim: '#e0c4b6',
      hi:  '#b8c2e0',
      mid: '#7a8bbf',
      shd: '#495b91',
      bot: '#283869'
    };
    const puffs = [
      [0, 0, rx, ry],
      [-rx * 0.55, ry * 0.14, rx * 0.62, ry * 0.72],
      [rx * 0.58, ry * 0.18, rx * 0.58, ry * 0.68],
      [-rx * 0.24, -ry * 0.34, rx * 0.48, ry * 0.62],
      [rx * 0.28, -ry * 0.26, rx * 0.44, ry * 0.56]
    ];
    const x0 = Math.floor(cx - rx * 1.25);
    const x1 = Math.ceil(cx + rx * 1.25);
    const y0 = Math.floor(cy - ry * 1.15);
    const y1 = Math.ceil(cy + ry * 0.85);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const wx = ((x % W) + W) % W;
        let inside = false;
        let minD = 99;
        for (let i = 0; i < puffs.length; i++) {
          const [px, py, prx, pry] = puffs[i];
          const d = Math.hypot((x - (cx + px)) / Math.max(1, prx), (y - (cy + py)) / Math.max(1, pry));
          if (d <= 1.0) {
            inside = true;
            if (d < minD) minD = d;
          }
        }
        if (!inside) continue;
        // Flat softly billowing cloud underside
        if (y > cy + ry * 0.52) continue;
        const ny = (y - (cy - ry * 0.9)) / Math.max(1, ry * 1.45);
        const hNoise = (g.hash(x, y, seed) - 0.5) * 0.14;
        const v = ny + hNoise;
        if (v < 0.22) g.put(wx, y, c.rim);
        else if (v < 0.44) g.put(wx, y, c.hi);
        else if (v < 0.68) g.put(wx, y, c.mid);
        else if (v < 0.86) g.put(wx, y, c.shd);
        else g.put(wx, y, c.bot);
      }
    }
  };

  // Helper: Sculpted distant floating sky-citadel island with tapered cliffs, spires, windows & waterfall
  const paintSkyCitadel = (g, cx, topY, halfW, depthH, cfg = {}) => {
    const turfHi = cfg.turfHi || '#54b874';
    const turfLo = cfg.turfLo || '#286e54';
    const rkLit  = cfg.rkLit  || '#686b8c';
    const rkMid  = cfg.rkMid  || '#444c75';
    const rkLo   = cfg.rkLo   || '#273057';
    const bldHi  = cfg.bldHi  || '#d9d3cf';
    const bldMid = cfg.bldMid || '#8c94b8';
    const roof   = cfg.roof   || '#365da8';

    // Sculpted jagged cliff cone underneath
    for (let dy = 0; dy < depthH; dy++) {
      const t = dy / Math.max(1, depthH - 1);
      const span = Math.max(1, Math.round(halfW * Math.pow(1 - t, 0.78) + Math.sin(dy * 1.3 + cx) * 1.5));
      for (let dx = -span; dx <= span; dx++) {
        const wx = (((cx + dx) % W) + W) % W;
        const isEdge = Math.abs(dx) === span;
        const col = isEdge ? rkLo : (dx < -span * 0.2 ? rkLit : (dx < span * 0.35 ? rkMid : rkLo));
        g.put(wx, topY + 2 + dy, col);
      }
    }
    // Lush top grass ridge
    for (let dx = -halfW; dx <= halfW; dx++) {
      const wx = (((cx + dx) % W) + W) % W;
      g.put(wx, topY, turfHi);
      g.put(wx, topY + 1, turfLo);
      if (g.hash(cx + dx, topY, 9) > 0.7) g.put(wx, topY + 2, turfLo);
    }

    // Optional delicate waterfall plunging from cliff into clouds!
    if (cfg.waterfallDx !== undefined) {
      const fx = (((cx + cfg.waterfallDx) % W) + W) % W;
      for (let wy = 1; wy <= depthH + 14; wy++) {
        g.put(fx, topY + wy, wy % 3 === 0 ? '#d8fbff99' : '#72d8f088');
        if (wy > 3) g.put((fx + 1) % W, topY + wy, '#4ca6d466');
      }
    }

    // Distant Alabaster & Sapphire Spires with warm golden lit windows
    if (cfg.spires) {
      for (const sp of cfg.spires) {
        const sx = cx + sp.dx;
        const sw = sp.w || 5;
        const sh = sp.h || 14;
        const roofH = sp.roofH || 7;
        for (let y = 0; y < sh; y++) {
          for (let dx = 0; dx < sw; dx++) {
            const wx = (((sx + dx) % W) + W) % W;
            g.put(wx, topY - 1 - y, dx < Math.ceil(sw * 0.45) ? bldHi : bldMid);
          }
        }
        for (let ry = 0; ry < roofH; ry++) {
          const rw = Math.max(1, Math.round(sw * (1 - ry / roofH)));
          const off = Math.floor((sw - rw) * 0.5);
          for (let dx = 0; dx < rw; dx++) {
            const wx = (((sx + off + dx) % W) + W) % W;
            g.put(wx, topY - 1 - sh - ry, roof);
          }
        }
        // Tiny warm glowing citadel windows
        if (sh >= 8) {
          g.put((((sx + Math.floor(sw / 2)) % W) + W) % W, topY - Math.floor(sh * 0.65), '#ffe494');
          g.put((((sx + Math.floor(sw / 2)) % W) + W) % W, topY - Math.floor(sh * 0.35), '#ffd170');
        }
      }
    }
  };

  // =========================================================================
  // LAYER 1 (FAR HORIZON — depth 0.08): Luminous Golden-Hour Twilight Band,
  // Sculpted Crescent Moon, Crisp Starfield & Distant Floating Aqueduct Citadels
  // =========================================================================
  const farPx = makeRectPixels(W, H, (g) => {
    // Rich twilight rose-apricot horizon glow band hugging ONLY the distant horizon (y = 68..119)
    // Warm & majestic while staying deeper in value than sunlit foreground alabaster!
    for (let y = 68; y < H; y++) {
      const t = (y - 68) / (H - 68);
      let col = null;
      if (t < 0.24) col = '#20356644';
      else if (t < 0.48) col = '#354b8266';
      else if (t < 0.68) col = '#5a5c8f88';
      else if (t < 0.84) col = '#966c7baa';
      else col = '#c78c70bb';
      if (col) g.hline(0, y, W, col);
    }

    // Crisp twinkling high-altitude starfield (clean cool white & pale gold pinpoints)
    for (let i = 0; i < 42; i++) {
      const sx = (i * 53 + 11) % W;
      const sy = 5 + ((i * 29 + 7) % 56);
      const bright = i % 7 === 0;
      g.put(sx, sy, bright ? '#fff8de' : (i % 3 === 0 ? '#b8deffbb' : '#ffffff88'));
      if (bright) {
        g.put((sx + 1) % W, sy, '#fff8de44');
        g.put((sx - 1 + W) % W, sy, '#fff8de44');
        g.put(sx, sy - 1, '#fff8de44');
        g.put(sx, sy + 1, '#fff8de44');
      }
    }

    // Distant Grand Sky-Citadel Silhouettes & Graceful Multi-Arch Aqueduct Bridge
    // Left Distant Citadel (x = 46)
    paintSkyCitadel(g, 46, 76, 22, 16, {
      turfHi: '#2a4278', turfLo: '#1e305e',
      rkLit: '#2d4175', rkMid: '#1f2f5c', rkLo: '#152042',
      bldHi: '#425b96', bldMid: '#2a3d73', roof: '#1d2d5c',
      spires: [
        { dx: -12, w: 5, h: 12, roofH: 6 },
        { dx: -4, w: 8, h: 20, roofH: 10 },
        { dx: 6, w: 5, h: 14, roofH: 7 }
      ]
    });
    // Right Distant Citadel (x = 132)
    paintSkyCitadel(g, 132, 72, 24, 18, {
      turfHi: '#2a4278', turfLo: '#1e305e',
      rkLit: '#2d4175', rkMid: '#1f2f5c', rkLo: '#152042',
      bldHi: '#48629e', bldMid: '#2e4278', roof: '#1d2d5c',
      spires: [
        { dx: -14, w: 5, h: 11, roofH: 5 },
        { dx: -6, w: 6, h: 17, roofH: 8 },
        { dx: 2, w: 9, h: 24, roofH: 11 },
        { dx: 12, w: 4, h: 12, roofH: 6 }
      ]
    });
    // Far-right slender observatory isle (x = 212)
    paintSkyCitadel(g, 212, 80, 14, 12, {
      turfHi: '#2a4278', turfLo: '#1e305e',
      rkLit: '#2d4175', rkMid: '#1f2f5c', rkLo: '#152042',
      bldHi: '#3d568f', bldMid: '#273869', roof: '#1a2852',
      spires: [{ dx: -3, w: 6, h: 15, roofH: 7 }]
    });

    // Slender Distant Arched Sky-Aqueduct linking Citadel 1 (x=68) to Citadel 2 (x=108)!
    for (let x = 66; x <= 110; x++) {
      const archY = 75 + Math.round(Math.sin(((x - 66) / 44) * Math.PI) * 3);
      g.put(x, archY, '#49639c');
      g.put(x, archY + 1, '#2a3d70');
      // Delicate aqueduct piers every 8px
      if ((x - 66) % 8 === 0) {
        g.vline(x, archY + 2, 7, '#22325e');
      } else if ((x - 66) % 8 === 1 || (x - 66) % 8 === 7) {
        g.put(x, archY + 2, '#2a3d70');
      }
    }

    // Distant warm sunset cloud ridge along the bottom edge (soft rich dusk tones)
    paintCloudBank(g, 26, 108, 34, 12, 71, { rim: '#d4a694', hi: '#a38ba6', mid: '#6e6a96', shd: '#434978', bot: '#262f59' });
    paintCloudBank(g, 96, 110, 42, 13, 72, { rim: '#d4a694', hi: '#a38ba6', mid: '#6e6a96', shd: '#434978', bot: '#262f59' });
    paintCloudBank(g, 174, 107, 38, 12, 73, { rim: '#d4a694', hi: '#a38ba6', mid: '#6e6a96', shd: '#434978', bot: '#262f59' });
    paintCloudBank(g, 228, 111, 28, 11, 74, { rim: '#d4a694', hi: '#a38ba6', mid: '#6e6a96', shd: '#434978', bot: '#262f59' });
  });

  // =========================================================================
  // LAYER 2 (MID CLOUD-SEA & FLOATING SANCTUARY ISLES — depth 0.22):
  // Billowing sunlit twilight cloud sea + mid-ground atmospheric sky-isles
  // with cascading turquoise waterfalls & warm lit tower lanterns!
  // =========================================================================
  const midPx = makeRectPixels(W, H, (g) => {
    // Mid-distance lush atmospheric floating islands rising out of the cloud sea
    paintSkyCitadel(g, 62, 68, 22, 18, {
      turfHi: '#3d9964', turfLo: '#1e5746',
      rkLit: '#6a6882', rkMid: '#46496b', rkLo: '#292e4f',
      bldHi: '#b9c2db', bldMid: '#7783ab', roof: '#2d5299',
      waterfallDx: 8,
      spires: [
        { dx: -10, w: 5, h: 11, roofH: 6 },
        { dx: -2, w: 7, h: 17, roofH: 8 }
      ]
    });
    paintSkyCitadel(g, 178, 62, 24, 20, {
      turfHi: '#3d9964', turfLo: '#1e5746',
      rkLit: '#6a6882', rkMid: '#46496b', rkLo: '#292e4f',
      bldHi: '#b9c2db', bldMid: '#7783ab', roof: '#2d5299',
      waterfallDx: -10,
      spires: [
        { dx: -6, w: 6, h: 13, roofH: 6 },
        { dx: 3, w: 8, h: 21, roofH: 9 },
        { dx: 12, w: 4, h: 10, roofH: 5 }
      ]
    });

    // Billowing volumetric sunlit cloud banks gliding slowly across the mid-sky!
    paintCloudBank(g, 18, 92, 28, 12, 81);
    paintCloudBank(g, 96, 98, 34, 13, 82);
    paintCloudBank(g, 148, 89, 26, 11, 83);
    paintCloudBank(g, 214, 95, 32, 13, 84);
    // Soft feathered wispy high-altitude twilight streaks (organic thin wisps — never blocky saucers!)
    const paintWispyStreak = (sx, sy, len) => {
      for (let i = 0; i < len; i++) {
        const t = i / Math.max(1, len - 1);
        const fade = Math.sin(t * Math.PI);
        if (fade < 0.15) continue;
        const wx = ((sx + i) % W + W) % W;
        const wy = sy + Math.round(Math.sin(t * Math.PI * 2) * 0.8);
        if (fade > 0.55) g.put(wx, wy, '#dce6ff44');
        if (fade > 0.30 && (i & 1) === 0) g.put(wx, wy + 1, '#9cb2e628');
      }
    };
    paintWispyStreak(22, 28, 34);
    paintWispyStreak(138, 22, 42);
    paintWispyStreak(196, 36, 26);
  });

  // =========================================================================
  // LAYER 0 (NON-REPEATING CELESTIAL MOON — depth 0.05, tileX: false):
  // ONE singular razor-crisp sculpted crescent moon in the deep twilight sky!
  // =========================================================================
  const moonPx = makeRectPixels(W, H, (g) => {
    const mx = 42, my = 28;
    for (let dy = -9; dy <= 9; dy++) {
      for (let dx = -9; dx <= 9; dx++) {
        const d1 = Math.hypot(dx, dy);
        const d2 = Math.hypot(dx - 3.8, dy + 1.7);
        if (d1 <= 7.6 && d2 >= 6.5) {
          const lit = dx < -2 ? '#fffef5' : (dx < 2 ? '#ffefc4' : '#e0c080');
          g.put(mx + dx, my + dy, lit);
        }
      }
    }
    // Delicate 4-point star sparkle beside the crescent
    g.put(mx + 12, my - 5, '#fff8de');
    g.put(mx + 11, my - 5, '#fff8de66');
    g.put(mx + 13, my - 5, '#fff8de66');
    g.put(mx + 12, my - 6, '#fff8de66');
    g.put(mx + 12, my - 4, '#fff8de66');
  });

  // =========================================================================
  // LAYER 3 (NEAR FLOATING GARDEN SPIRES — depth 0.38):
  // Closer floating botanical rock pinnacles draped in hanging emerald vines
  // & delicate sunlit cloud wisps framing the bottom abyss cleanly!
  // =========================================================================
  const nearPx = makeRectPixels(W, H, (g) => {
    const paintSpire = (cx, topY, hw, h, hasLantern) => {
      paintSkyCitadel(g, cx, topY, hw, h, {
        turfHi: '#62cc6e', turfLo: '#23754c',
        rkLit: '#8f827c', rkMid: '#5e5663', rkLo: '#35334a'
      });
      // Organic miniature tree puff on spire
      g.leafCluster(cx - 2, topY - 6, 7, 5, cx, 0.14);
      g.vline(cx - 2, topY - 3, 4, PAL.wdMid);
      // Hanging emerald vines trailing down into the sky
      for (const vx of [-hw + 2, hw - 2]) {
        const len = 8 + ((cx + Math.abs(vx)) % 7);
        for (let i = 0; i < len; i++) {
          g.put((((cx + vx) % W) + W) % W, topY + 3 + i, i % 3 === 0 ? '#74d468' : '#2d8c54');
        }
      }
      if (hasLantern) {
        g.vline(cx + 4, topY - 4, 4, PAL.gdMid);
        g.put(cx + 4, topY - 5, PAL.ltCore);
        g.put(cx + 3, topY - 5, '#ffd97866');
        g.put(cx + 5, topY - 5, '#ffd97866');
      }
    };

    paintSpire(28, 86, 13, 18, true);
    paintSpire(122, 92, 11, 16, false);
    paintSpire(206, 84, 14, 19, true);

    // Subtle luminous sunlit cloud ribbons gliding beneath the Sanctuary
    paintCloudBank(g, 74, 108, 28, 7, 91, { rim: '#fff0d8cc', hi: '#dce2f5aa', mid: '#97a7cf88', shd: '#576b9e66', bot: '#2e407344' });
    paintCloudBank(g, 168, 110, 30, 8, 92, { rim: '#fff0d8cc', hi: '#dce2f5aa', mid: '#97a7cf88', shd: '#576b9e66', bot: '#2e407344' });
  });

  return [
    {
      id: '__hub_scenery_moon__',
      name: 'CRESCENT SANCTUARY MOON',
      w: W,
      h: H,
      depth: 0.05,
      yOffset: -12,
      opacity: 98,
      atmoTint: 0,
      tileX: false,
      drift: 'NONE',
      autoScale: true,
      bottomFade: false,
      visible: true,
      pixels: moonPx
    },
    {
      id: '__hub_scenery_far__',
      name: 'TWILIGHT HORIZON & CITADELS',
      w: W,
      h: H,
      depth: 0.08,
      yOffset: -6,
      opacity: 96,
      atmoTint: 6,
      tileX: true,
      drift: 'NONE',
      autoScale: true,
      bottomFade: false,
      visible: true,
      pixels: farPx
    },
    {
      id: '__hub_scenery_mid__',
      name: 'SUNLIT CLOUD SEA & ISLES',
      w: W,
      h: H,
      depth: 0.22,
      yOffset: 10,
      opacity: 94,
      atmoTint: 8,
      tileX: true,
      drift: 'RIGHT',
      autoScale: true,
      bottomFade: false,
      visible: true,
      pixels: midPx
    },
    {
      id: '__hub_scenery_near__',
      name: 'FLOATING GARDEN SPIRES',
      w: W,
      h: H,
      depth: 0.38,
      yOffset: 24,
      opacity: 90,
      atmoTint: 4,
      tileX: true,
      drift: 'NONE',
      autoScale: true,
      bottomFade: true,
      visible: true,
      pixels: nearPx
    }
  ];
}

/* =========================================================================
   11. INDIVIDUAL HANDCRAFTED TILES & DETAILED 29x29 HERO PROPS
   ========================================================================= */
function buildHubSpritesOnce() {
  if (builtinHubSprites.size > 0) return;

  // Build all seamless multi-tile pixel-art monuments first!
  buildLogoMonument();
  buildGrandCathedralMonument();
  buildBellTowerMonument('__hub_tower_w', true);
  buildBellTowerMonument('__hub_tower_e', false);
  buildSanctuaryTrees();
  buildFountainMonument();
  buildGazeboMonument();
  buildPortalTempleMonument();
  buildConservatoryMonument();
  buildLevitationCoreMonument();

  // --- TERRAIN & ARCHITECTURAL FLOOR TILES ---

  // 1. Beveled Warm Alabaster Plaza Marble (crisp chamfered ashlar + gold trim)
  registerHubSprite({
    id: '__hub_marble__',
    name: 'SANCTUARY MARBLE',
    type: 'SOLID',
    subType: 'SOLID',
    surfaceSound: 'STONE',
    fxColors: { main: PAL.stMid, light: PAL.stHi, secondary: PAL.gdHi },
    pixels: makePixels(TILE, g => {
      g.rect(0, 0, TILE, TILE, PAL.stLit);
      // Crisp sunlit chamfered top lip
      g.hline(0, 0, TILE, PAL.stHi);
      g.hline(0, 1, TILE, PAL.stHi);
      g.hline(0, 2, TILE, PAL.gdHi);
      g.hline(0, 3, TILE, PAL.gdMid);
      // Ashlar stone blocks w/ subtle specular grain & mortar joints
      g.hline(0, 4, TILE, PAL.stShd);
      g.hline(0, 11, TILE, PAL.stShd);
      g.vline(9, 4, 7, PAL.stShd);
      g.vline(10, 4, 7, PAL.stHi);
      g.vline(4, 11, 7, PAL.stShd);
      g.vline(5, 11, 7, PAL.stHi);
      g.vline(14, 11, 7, PAL.stShd);
      g.vline(15, 11, 7, PAL.stHi);
      // Subtle lower shading toward floating cliff seam
      g.rect(0, 15, TILE, 3, PAL.stMid);
      g.hline(0, 18, TILE, PAL.stInk);
      // Crisp sparkle flecks
      g.put(3, 6, PAL.stHi);
      g.put(14, 7, PAL.stHi);
      g.put(8, 13, PAL.stHi);
    })
  });

  // 1b. Gold-Inlaid Sanctuary Plaza Medallion Marble (rhythm accent tile!)
  registerHubSprite({
    id: '__hub_marble_inlay__',
    name: 'GILDED MARBLE',
    type: 'SOLID',
    subType: 'SOLID',
    surfaceSound: 'STONE',
    fxColors: { main: PAL.gdHi, light: PAL.gdSpec, secondary: PAL.stMid },
    pixels: makePixels(TILE, g => {
      g.rect(0, 0, TILE, TILE, PAL.stLit);
      g.hline(0, 0, TILE, PAL.stHi);
      g.hline(0, 1, TILE, PAL.stHi);
      g.hline(0, 2, TILE, PAL.gdSpec);
      g.hline(0, 3, TILE, PAL.gdHi);
      g.hline(0, 4, TILE, PAL.stShd);
      // Recessed royal-sapphire & gold diamond inlay panel
      g.rect(2, 6, 15, 10, PAL.stMid);
      g.rect(3, 7, 13, 8, PAL.rfMid);
      g.hline(3, 7, 13, PAL.rfShd);
      // Crisp golden compass diamond
      g.put(9, 8, PAL.gdSpec);
      g.hline(8, 9, 3, PAL.gdHi);
      g.hline(6, 10, 7, PAL.gdHi);
      g.hline(5, 11, 9, PAL.gdSpec);
      g.hline(6, 12, 7, PAL.gdMid);
      g.hline(8, 13, 3, PAL.gdMid);
      g.put(9, 14, PAL.gdShd);
      g.hline(0, 18, TILE, PAL.stInk);
    })
  });

  // 2. Lush Living Emerald Garden Turf (overhanging grass blades over warm sculpted earth strata!)
  registerHubSprite({
    id: '__hub_grass__',
    name: 'GARDEN TURF',
    type: 'SOLID',
    subType: 'SOLID',
    surfaceSound: 'GRASS',
    fxColors: { main: PAL.lfMid, light: PAL.lfSpec, secondary: PAL.wdMid },
    pixels: makePixels(TILE, g => {
      // Warm sculpted earth & limestone cobble soil underneath (rich contrast, NOT muddy blue!)
      g.rect(0, 5, TILE, 14, PAL.wdMid);
      // Hand-shaded rounded earth pebbles/strata (inspired by crisp classic pixel earth!)
      const stones = [
        [1, 8, 5, 4], [7, 7, 5, 4], [13, 8, 5, 4],
        [3, 13, 6, 4], [10, 12, 6, 5], [0, 14, 3, 4], [16, 14, 3, 4]
      ];
      for (let i = 0; i < stones.length; i++) {
        const [sx, sy, sw, sh] = stones[i];
        g.rect(sx, sy, sw, sh, PAL.wdLit);
        g.hline(sx + 1, sy, sw - 2, PAL.wdHi);
        g.hline(sx, sy + sh - 1, sw, PAL.wdShd);
        g.vline(sx + sw - 1, sy + 1, sh - 1, PAL.wdShd);
      }
      g.hline(0, 18, TILE, PAL.rkInk);

      // Rich layered overhanging emerald grass crown (y = 0..7)
      for (let x = 0; x < TILE; x++) {
        const overhang = 4 + ((x * 7 + 3) % 4);
        for (let y = 0; y <= overhang; y++) {
          let col = PAL.lfMid;
          if (y === 0) col = ((x % 3) === 0) ? PAL.lfSpec : PAL.lfHi;
          else if (y === 1) col = ((x % 2) === 0) ? PAL.lfHi : PAL.lfMid;
          else if (y === overhang) col = PAL.lfInk;
          else if (y >= overhang - 1) col = PAL.lfDeep;
          else if (y >= 3) col = PAL.lfShd;
          g.put(x, y, col);
        }
      }
      // Subtle tiny wildflower buds woven into the turf rim
      g.put(4, 1, PAL.blHi);
      g.put(14, 2, PAL.gdSpec);
    })
  });

  // 3. Sculpted Floating Island Cliff Strata (2 seamless handcrafted boulder variations — ZERO diagonal zebra stripes!)
  const paintSculptedCliffTile = (seed, boulders) => makePixels(TILE, g => {
    g.rect(0, 0, TILE, TILE, PAL.rkShd);
    for (let i = 0; i < boulders.length; i++) {
      const [bx, by, bw, bh, tone] = boulders[i];
      const base = tone === 1 ? PAL.rkLit : PAL.rkMid;
      const hi = tone === 1 ? PAL.rkHi : PAL.rkLit;
      // Rounded chamfered natural cliff boulder
      g.rect(bx + 1, by, bw - 2, bh, base);
      g.rect(bx, by + 1, bw, bh - 2, base);
      // Warm sunlit top-left ledge highlight
      g.hline(bx + 1, by, Math.max(1, bw - 3), hi);
      g.vline(bx, by + 1, Math.max(1, bh - 3), hi);
      // Deep shaded under-lip
      g.hline(bx + 1, by + bh - 1, Math.max(1, bw - 2), PAL.rkInk);
      g.vline(bx + bw - 1, by + 1, Math.max(1, bh - 2), PAL.rkShd);
      // Natural mineral grain
      if (bw >= 5 && bh >= 4) {
        g.put(bx + 2, by + 2, g.hash(bx, by, seed) > 0.5 ? hi : PAL.rkShd);
      }
    }
  });

  registerHubSprite({
    id: '__hub_cliff_m__',
    name: 'ISLAND CLIFF STONE',
    type: 'SOLID',
    subType: 'SOLID',
    surfaceSound: 'STONE',
    fxColors: { main: PAL.rkMid, light: PAL.rkHi, secondary: PAL.rkShd },
    pixels: paintSculptedCliffTile(11, [
      [0, 0, 8, 6, 1], [8, 0, 11, 5, 0],
      [0, 6, 5, 7, 0], [5, 5, 9, 7, 1], [14, 5, 5, 6, 0],
      [0, 13, 9, 6, 1], [9, 12, 10, 7, 0]
    ])
  });

  registerHubSprite({
    id: '__hub_cliff_m2__',
    name: 'ISLAND CLIFF STONE B',
    type: 'SOLID',
    subType: 'SOLID',
    surfaceSound: 'STONE',
    fxColors: { main: PAL.rkMid, light: PAL.rkHi, secondary: PAL.rkShd },
    pixels: paintSculptedCliffTile(23, [
      [0, 0, 11, 5, 0], [11, 0, 8, 6, 1],
      [0, 5, 7, 7, 1], [7, 6, 7, 6, 0], [14, 6, 5, 7, 1],
      [0, 12, 6, 7, 0], [6, 12, 8, 7, 1], [14, 13, 5, 6, 0]
    ])
  });

  // 3b. Dressed Warm Limestone Under-Pier (pairs cleanly with __hub_under_arch__ along ty=2 beneath the marble plaza!)
  registerHubSprite({
    id: '__hub_under_pier__',
    name: 'FOUNDATION LIMESTONE PIER',
    type: 'SOLID',
    subType: 'SOLID',
    surfaceSound: 'STONE',
    fxColors: { main: PAL.stMid, light: PAL.stHi, secondary: PAL.stDeep },
    pixels: makePixels(TILE, g => {
      g.rect(0, 0, TILE, TILE, PAL.stMid);
      g.hline(0, 0, TILE, PAL.stDeep);
      g.hline(0, 1, TILE, PAL.stHi);
      g.hline(0, 2, TILE, PAL.stLit);
      // Dressed stone frieze & fluted central relief panel
      g.rect(4, 4, 11, 11, PAL.stLit);
      g.vline(4, 4, 11, PAL.stHi);
      g.vline(14, 4, 11, PAL.stShd);
      g.hline(4, 14, 11, PAL.stShd);
      g.rect(8, 7, 3, 5, PAL.gdMid);
      g.put(9, 8, PAL.gdHi);
      g.hline(0, 17, TILE, PAL.stShd);
      g.hline(0, 18, TILE, PAL.rkInk);
    })
  });

  // Sculpted Left-Tapering Floating Cliff Edge (organic diagonal slope — ZERO boxy bottom corners!)
  registerHubSprite({
    id: '__hub_cliff_l__',
    name: 'ISLAND CLIFF WEST',
    type: 'BACK',
    subType: 'BACK',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, g => {
      for (let y = 0; y < TILE; y++) {
        const startX = Math.round(Math.pow(y / 18, 0.9) * 14 + Math.sin(y * 0.9) * 1.1);
        for (let x = startX; x < TILE; x++) {
          let col = PAL.rkMid;
          if (x === startX) col = PAL.rkInk;
          else if (x <= startX + 2) col = PAL.rkHi;
          else if (x <= startX + 5) col = PAL.rkLit;
          else if (y > 13) col = PAL.rkShd;
          g.put(x, y, col);
        }
      }
      g.hline(0, 0, TILE, PAL.rkInk);
    })
  });

  // Sculpted Right-Tapering Floating Cliff Edge
  registerHubSprite({
    id: '__hub_cliff_r__',
    name: 'ISLAND CLIFF EAST',
    type: 'BACK',
    subType: 'BACK',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, g => {
      for (let y = 0; y < TILE; y++) {
        const endX = TILE - 1 - Math.round(Math.pow(y / 18, 0.9) * 14 + Math.sin(y * 0.9 + 1) * 1.1);
        for (let x = 0; x <= endX; x++) {
          let col = PAL.rkMid;
          if (x === endX) col = PAL.rkInk;
          else if (x >= endX - 2) col = PAL.rkShd;
          else if (x < 6) col = PAL.rkLit;
          g.put(x, y, col);
        }
      }
      g.hline(0, 0, TILE, PAL.rkInk);
    })
  });

  // Sculpted Pointed Floating Cliff Stalactite Tip
  registerHubSprite({
    id: '__hub_cliff_tip__',
    name: 'CLIFF STALACTITE',
    type: 'BACK',
    subType: 'BACK',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, g => {
      for (let y = 0; y < 16; y++) {
        const hw = Math.max(0, Math.round(8 * (1 - y / 16) + Math.sin(y * 1.1) * 0.9));
        for (let dx = -hw; dx <= hw; dx++) {
          const x = 9 + dx;
          let col = PAL.rkMid;
          if (Math.abs(dx) === hw) col = PAL.rkInk;
          else if (dx < 0) col = PAL.rkLit;
          else col = PAL.rkShd;
          g.put(x, y, col);
        }
      }
    })
  });

  // Carved Stone Under-Arch Foundation (vaulted masonry beneath the Grand Marble Plaza!)
  registerHubSprite({
    id: '__hub_under_arch__',
    name: 'FOUNDATION VAULT ARCH',
    type: 'SOLID',
    subType: 'SOLID',
    surfaceSound: 'STONE',
    pixels: makePixels(TILE, g => {
      g.rect(0, 0, TILE, TILE, PAL.stMid);
      g.hline(0, 0, TILE, PAL.stDeep);
      g.hline(0, 1, TILE, PAL.stHi);
      g.hline(0, 2, TILE, PAL.stLit);
      // Recessed shaded Romanesque foundation arch
      for (let y = 4; y < TILE; y++) {
        let archW = 6;
        if (y < 10) {
          const dy = 10 - y;
          archW = Math.round(6 * Math.sqrt(Math.max(0, 1 - (dy / 6) * (dy / 6))));
        }
        for (let dx = -archW; dx <= archW; dx++) {
          const x = 9 + dx;
          g.put(x, y, Math.abs(dx) === archW ? PAL.stInk : (y < 11 ? PAL.rkShd : PAL.rkInk));
        }
      }
      // Subtle keystone & side pilasters
      g.rect(8, 2, 3, 3, PAL.gdMid);
      g.put(9, 3, PAL.gdHi);
      g.vline(1, 3, 16, PAL.stHi);
      g.vline(17, 3, 16, PAL.stShd);
    })
  });

  // Hanging Emerald & Blossom Underside Vines (swaying gently below floating cliffs!)
  registerHubSprite({
    id: '__hub_hanging_vine__',
    name: 'HANGING BLOSSOM VINE',
    type: 'THING',
    subType: 'SWAY',
    thingOpts: { ...defaultThingOpts(), placement: 'BEHIND' },
    pixels: makePixels(TILE, g => {
      const strands = [[4, 15], [10, 18], [15, 12]];
      for (let s = 0; s < strands.length; s++) {
        const [sx, len] = strands[s];
        for (let y = 0; y < len; y++) {
          const ox = Math.round(Math.sin(y * 0.45 + s * 2) * 0.9);
          g.put(sx + ox, y, y % 3 === 0 ? PAL.lfHi : PAL.lfMid);
          if (y % 4 === 2) g.put(sx + ox + (s === 1 ? -1 : 1), y, PAL.lfSpec);
          if (y === len - 2) g.put(sx + ox, y, PAL.blMid);
          if (y === len - 1) g.put(sx + ox, y, PAL.blHi);
        }
      }
    })
  });

  // 4. Walkable Carved Cedar Gallery Deck (ONE-WAY jump-through platform with sculpted corbels!)
  registerHubSprite({
    id: '__hub_wood__',
    name: 'CARVED CEDAR DECK',
    type: 'SOLID',
    subType: 'ONE-WAY',
    surfaceSound: 'WOOD',
    fxColors: { main: PAL.wdLit, light: PAL.wdHi, secondary: PAL.wdShd },
    pixels: makePixels(TILE, g => {
      g.rect(0, 0, TILE, 7, PAL.wdLit);
      g.hline(0, 0, TILE, PAL.wdHi);
      g.hline(0, 1, TILE, PAL.wdHi);
      g.hline(0, 3, TILE, PAL.wdMid);
      g.hline(0, 5, TILE, PAL.wdShd);
      g.hline(0, 6, TILE, PAL.wdInk);
      // Plank seams & burnished brass rivets
      g.vline(6, 0, 6, PAL.wdShd);
      g.vline(13, 0, 6, PAL.wdShd);
      g.put(3, 2, PAL.gdHi);
      g.put(10, 2, PAL.gdHi);
      g.put(16, 2, PAL.gdHi);
      // Sculpted wooden support corbels underneath
      g.rect(2, 7, 3, 4, PAL.wdMid);
      g.put(2, 7, PAL.wdLit);
      g.put(3, 11, PAL.wdShd);
      g.rect(14, 7, 3, 4, PAL.wdMid);
      g.put(14, 7, PAL.wdLit);
      g.put(15, 11, PAL.wdShd);
    })
  });

  // 5. Walkable Ornate Carved Alabaster Balustrade Parapet (ONE-WAY)
  registerHubSprite({
    id: '__hub_parapet__',
    name: 'ALABASTER BALUSTRADE',
    type: 'SOLID',
    subType: 'ONE-WAY',
    surfaceSound: 'STONE',
    fxColors: { main: PAL.stLit, light: PAL.stHi, secondary: PAL.gdHi },
    pixels: makePixels(TILE, g => {
      // Sculpted beveled handrail with gilded trim
      g.rect(0, 0, TILE, 5, PAL.stLit);
      g.hline(0, 0, TILE, PAL.stHi);
      g.hline(0, 1, TILE, PAL.stHi);
      g.hline(0, 3, TILE, PAL.gdHi);
      g.hline(0, 4, TILE, PAL.stInk);
      // Turned classical marble balusters underneath
      for (const bx of [2, 8, 14]) {
        g.rect(bx, 5, 3, 8, PAL.stLit);
        g.vline(bx, 5, 8, PAL.stHi);
        g.vline(bx + 2, 5, 8, PAL.stShd);
        g.hline(bx - 1, 8, 5, PAL.stHi);
      }
      g.hline(0, 13, TILE, PAL.stMid);
      g.hline(0, 14, TILE, PAL.stInk);
    })
  });

  // 6. Climbable Blooming Moon-Vine Trellis (CLIMBABLE)
  registerHubSprite({
    id: '__hub_vine_ladder__',
    name: 'BLOSSOM VINE TRELLIS',
    type: 'CLIMBABLE',
    subType: 'CLIMBABLE',
    surfaceSound: 'GRASS',
    fxColors: { main: PAL.lfMid, light: PAL.lfSpec, secondary: PAL.blMid },
    pixels: makePixels(TILE, g => {
      // Delicate cedar lattice side rails
      g.vline(4, 0, TILE, PAL.wdMid);
      g.vline(5, 0, TILE, PAL.wdHi);
      g.vline(13, 0, TILE, PAL.wdMid);
      g.vline(14, 0, TILE, PAL.wdShd);
      // Carved rungs + weaving blooming vines
      for (const ry of [3, 9, 15]) {
        g.hline(4, ry, 11, PAL.wdLit);
        g.hline(4, ry + 1, 11, PAL.wdShd);
      }
      for (let y = 0; y < TILE; y++) {
        const vx = Math.round(9 + Math.sin(y * 0.55) * 4.2);
        g.put(vx, y, PAL.lfMid);
        if (y % 4 === 1) {
          g.put(vx - 1, y, PAL.lfHi);
          g.put(vx + 1, y, PAL.lfSpec);
        }
        if (y === 5 || y === 13) {
          g.put(vx + 1, y - 1, PAL.blHi);
          g.put(vx + 2, y, PAL.blMid);
        }
      }
    })
  });

  // 7. Sculpted Emerald-Gold Spring Bounce Pad (BOUNCY, 4 animated breathing frames)
  registerHubSprite({
    id: '__hub_bounce_pad__',
    name: 'SPRING CRYSTAL PAD',
    type: 'BOUNCY',
    subType: 'BOUNCY',
    fps: 5,
    surfaceSound: 'BOUNCE',
    fxColors: { main: PAL.wtHi, light: PAL.wtFoam, secondary: PAL.gdHi },
    framePixels: [0, 1, 2, 1].map(lift => makePixels(TILE, g => {
      // Ornate alabaster & gold pedestal base
      g.rect(0, 7, TILE, 12, PAL.stLit);
      g.hline(0, 7, TILE, PAL.stHi);
      g.rect(2, 9, 15, 7, PAL.stMid);
      g.hline(1, 8, 17, PAL.gdHi);
      g.hline(0, 18, TILE, PAL.stInk);
      // Glowing faceted aquamarine spring crystal cushion
      const topY = 3 - lift;
      g.rect(2, topY, 15, 5 + lift, PAL.wtMid);
      g.hline(3, topY, 13, PAL.wtFoam);
      g.hline(2, topY + 1, 15, PAL.wtHi);
      g.put(5, topY + 2, PAL.wtFoam);
      g.put(13, topY + 2, PAL.wtFoam);
      g.rect(1, topY + 1, 1, 4, PAL.gdHi);
      g.rect(17, topY + 1, 1, 4, PAL.gdHi);
      // Tiny upward chevron rune embossed on pedestal
      g.put(9, 11, PAL.gdSpec);
      g.put(8, 12, PAL.gdHi);
      g.put(10, 12, PAL.gdHi);
    }))
  });

  // 8. Graceful Wrought-Iron & Burnished-Gold Sanctuary Lamppost (soft delicate warm LIGHT GLOW!)
  const lanternGlow = makeRadialGlowPixels(19, 15, [
    [4.0, '#fff6d154'],
    [8.5, '#ffd47826'],
    [13.5, '#f59e3d10']
  ]);
  registerHubSprite({
    id: '__hub_lantern__',
    name: 'SANCTUARY LAMPPOST',
    type: 'LIGHT',
    subType: 'LIGHT GLOW',
    lightColor: '#ffd478',
    lightOpts: { ...defaultLightOpts(), glowBehavior: 'PULSATING', glowStyle: 'ADDITIVE GLOW' },
    glowPixels: lanternGlow,
    glowHaloRgb: { r: 255, g: 212, b: 120 },
    fxColors: { main: PAL.ltHi, light: PAL.ltCore, secondary: PAL.gdMid },
    pixels: makePixels(TILE, g => {
      // Carved stone & wrought-iron pedestal base
      g.rect(6, 16, 7, 3, PAL.stMid);
      g.hline(6, 16, 7, PAL.stHi);
      g.hline(6, 18, 7, PAL.stInk);
      // Slender dark wrought-iron & gold-collared post
      g.vline(9, 7, 10, '#2a3047');
      g.vline(8, 11, 5, '#464f70');
      g.hline(8, 11, 3, PAL.gdMid);
      // Graceful golden scroll brackets
      g.put(7, 8, PAL.gdMid);
      g.put(11, 8, PAL.gdMid);
      g.put(6, 7, PAL.gdHi);
      g.put(12, 7, PAL.gdHi);
      // Hexagonal warm glowing glass lantern head w/ pointed spire cap
      g.put(9, 0, PAL.gdSpec);
      g.hline(8, 1, 3, PAL.gdHi);
      g.hline(6, 2, 7, PAL.gdMid);
      g.rect(7, 3, 5, 4, PAL.ltMid);
      g.rect(8, 3, 3, 4, PAL.ltHi);
      g.rect(8, 4, 3, 2, PAL.ltCore);
      g.vline(6, 3, 4, '#24293d');
      g.vline(12, 3, 4, '#24293d');
      g.hline(7, 7, 5, PAL.gdHi);
    })
  });

  // 9. Carved Alabaster, Cedar & Royal-Velvet Garden Bench (Sit Pose)
  registerHubSprite({
    id: '__hub_bench__',
    name: 'SANCTUARY BENCH',
    type: 'BACK',
    subType: 'BACK',
    poseAction: 'SIT',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, g => {
      // Carved alabaster scrolled bench legs
      g.rect(2, 13, 3, 6, PAL.stLit);
      g.vline(2, 13, 6, PAL.stHi);
      g.rect(14, 13, 3, 6, PAL.stLit);
      g.vline(16, 13, 6, PAL.stShd);
      // Ornate carved cedar backrest w/ gilded finial knobs
      g.rect(1, 5, 17, 2, PAL.wdLit);
      g.hline(1, 5, 17, PAL.wdHi);
      g.rect(2, 8, 15, 2, PAL.wdMid);
      g.vline(2, 4, 10, PAL.wdShd);
      g.vline(16, 4, 10, PAL.wdShd);
      g.put(2, 4, PAL.gdHi);
      g.put(16, 4, PAL.gdHi);
      g.vline(6, 6, 6, PAL.wdLit);
      g.vline(9, 6, 6, PAL.gdMid);
      g.vline(12, 6, 6, PAL.wdLit);
      // Plush royal-sapphire seat cushion w/ golden piping
      g.rect(1, 11, 17, 3, PAL.rfMid);
      g.hline(2, 11, 15, PAL.rfLit);
      g.hline(1, 13, 17, PAL.gdHi);
      g.hline(2, 18, 3, PAL.stInk);
      g.hline(14, 18, 3, PAL.stInk);
    })
  });

  // 10. Flowering Alabaster Pedestal Urn (courtyard accent)
  registerHubSprite({
    id: '__hub_urn__',
    name: 'BLOSSOM MARBLE URN',
    type: 'BACK',
    subType: 'BACK',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, g => {
      // Sculpted marble urn goblet
      g.rect(6, 16, 7, 3, PAL.stMid);
      g.hline(6, 16, 7, PAL.stHi);
      g.hline(6, 18, 7, PAL.stInk);
      g.rect(8, 13, 3, 3, PAL.stLit);
      g.rect(5, 8, 9, 5, PAL.stLit);
      g.hline(4, 7, 11, PAL.stHi);
      g.hline(5, 9, 9, PAL.gdHi);
      g.vline(5, 8, 5, PAL.stHi);
      g.vline(13, 8, 5, PAL.stShd);
      // Overflowing emerald foliage & delicate cream/sakura blossoms!
      g.leafCluster(9, 5, 6, 3.6, 107, 0.35);
      g.put(5, 9, PAL.lfHi);
      g.put(4, 10, PAL.lfMid);
      g.put(14, 9, PAL.lfMid);
      g.put(8, 3, PAL.blHi);
      g.put(11, 4, PAL.blMid);
      g.put(6, 5, PAL.gdSpec);
    })
  });

  // 11. Lush Flowering Botanical Hedge Bush (garden foreground detail)
  registerHubSprite({
    id: '__hub_bush__',
    name: 'BLOSSOM HEDGE',
    type: 'THING',
    subType: 'SWAY',
    thingOpts: { ...defaultThingOpts(), placement: 'BEHIND' },
    pixels: makePixels(TILE, g => {
      g.leafCluster(6, 13, 6.2, 5.2, 111, 0.22);
      g.leafCluster(13, 13, 6.0, 5.0, 112, 0.22);
      g.leafCluster(9, 10, 5.5, 4.5, 113, 0.26);
      g.put(6, 10, PAL.blHi);
      g.put(12, 11, PAL.blMid);
      g.put(9, 8, PAL.gdSpec);
    })
  });

  // 12. Swaying Garden Wildflower Cluster (crisp emerald stems + cream/rose/gold petals)
  registerHubSprite({
    id: '__hub_flower__',
    name: 'SANCTUARY BLOSSOMS',
    type: 'THING',
    subType: 'SWAY',
    thingOpts: { ...defaultThingOpts(), placement: 'BEHIND' },
    pixels: makePixels(TILE, g => {
      // Grass blades at bottom
      for (let x = 2; x <= 16; x += 2) {
        g.vline(x, 15, 4, PAL.lfMid);
        g.put(x, 14, PAL.lfHi);
      }
      // Three graceful flower stems
      g.vline(4, 10, 9, PAL.lfShd);
      g.vline(9, 7, 12, PAL.lfMid);
      g.vline(14, 11, 8, PAL.lfShd);
      g.put(6, 14, PAL.lfHi);
      g.put(11, 13, PAL.lfHi);
      // Detailed pixel blooms
      const drawBloom = (cx, cy, petal, core) => {
        g.put(cx, cy - 1, petal);
        g.put(cx, cy + 1, petal);
        g.put(cx - 1, cy, petal);
        g.put(cx + 1, cy, petal);
        g.put(cx, cy, core);
      };
      drawBloom(4, 9, PAL.blMid, PAL.gdSpec);
      drawBloom(9, 6, PAL.blHi, PAL.gdHi);
      drawBloom(14, 10, PAL.wtHi, PAL.gdSpec);
    })
  });

  // 13. Graceful Arched Marble Bridge Balustrade (spans behind the Starlight Reflecting Pool!)
  registerHubSprite({
    id: '__hub_bridge_rail__',
    name: 'POOL BALUSTRADE',
    type: 'BACK',
    subType: 'BACK',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, g => {
      // Elegant ivory top rail + golden finial post
      g.hline(0, 7, TILE, PAL.stHi);
      g.hline(0, 8, TILE, PAL.stLit);
      g.hline(0, 9, TILE, PAL.gdMid);
      // Graceful arched cutout between turned stone balusters
      for (const bx of [2, 9, 16]) {
        g.rect(bx, 10, 2, 7, PAL.stLit);
        g.put(bx, 10, PAL.stHi);
        g.put(bx + 1, 13, PAL.stShd);
      }
      g.hline(0, 17, TILE, PAL.stMid);
      g.hline(0, 18, TILE, PAL.stInk);
    })
  });

  // 14. Crystal-Clear Breathable Starlight Pool Water (LIQUID)
  registerHubSprite({
    id: '__hub_water__',
    name: 'STARLIGHT WATER',
    type: 'LIQUID',
    subType: 'LIQUID',
    liquidOpts: { ...defaultLiquidOpts(), breathable: true },
    liquidColors: {
      top: PAL.wtFoam,
      mid: PAL.wtMid,
      deep: PAL.wtShd,
      splash: PAL.wtHi
    },
    pixels: makePixels(TILE, g => {
      for (let y = 0; y < TILE; y++) {
        const col = y < 4 ? '#35b4e6c4' : (y < 11 ? '#1d82bdcc' : '#125a94d8');
        g.hline(0, y, TILE, col);
      }
      // Crisp sunlit caustic shimmer bands
      g.hline(2, 2, 6, '#9cf4ffaa');
      g.hline(11, 3, 5, '#d8ffffaa');
      g.hline(5, 8, 7, '#6ae3f566');
      g.hline(1, 13, 6, '#6ae3f544');
      g.put(15, 11, '#fff8d499');
    })
  });

  // 15. Sculpted Mossy Moonstone Lily Stepping Stone (ONE-WAY)
  registerHubSprite({
    id: '__hub_stepping_stone__',
    name: 'LILY STEPPING STONE',
    type: 'SOLID',
    subType: 'ONE-WAY',
    surfaceSound: 'STONE',
    pixels: makePixels(TILE, g => {
      g.ellipse(9, 15, 8.2, 3.2, PAL.stMid);
      g.ellipse(9, 14, 7.6, 2.4, PAL.stHi);
      g.hline(3, 16, 13, PAL.stShd);
      g.hline(4, 17, 11, PAL.stInk);
      // Floating emerald water-lily pad & tiny sakura lotus bud!
      g.ellipse(4, 13, 3.2, 1.5, PAL.lfMid);
      g.put(3, 12, PAL.lfHi);
      g.put(14, 12, PAL.blHi);
      g.put(15, 13, PAL.blMid);
    })
  });

  // 16. Dancing Golden-Aqua Starlight Wisps (4-frame animated subtle sanctuary fireflies)
  registerHubSprite({
    id: '__hub_wisp__',
    name: 'STARLIGHT WISP',
    type: 'THING',
    subType: 'DRIFT',
    fps: 4,
    thingOpts: { ...defaultThingOpts(), placement: 'BEHIND' },
    framePixels: [0, 1, 2, 3].map(f => makePixels(TILE, g => {
      const ox = f === 1 ? 1 : (f === 3 ? -1 : 0);
      const oy = f === 2 ? -1 : 0;
      g.put(9 + ox, 9 + oy, '#ffffff');
      g.put(8 + ox, 9 + oy, PAL.gdSpec);
      g.put(10 + ox, 9 + oy, PAL.gdSpec);
      g.put(9 + ox, 8 + oy, PAL.gdHi);
      g.put(9 + ox, 10 + oy, PAL.gdHi);
      g.put(4 - ox, 12, f % 2 === 0 ? PAL.wtHi : '#78e8f766');
      g.put(14, 6 + oy, f % 2 === 1 ? PAL.gdHi : '#ffd47866');
    }))
  });

  // --- DETAILED 29x29 HERO INTERACTABLES (PIANO, HARP, HOME GATE, PIXO KEEPER) ---

  // 17. Glossy Ebony & Burnished-Gold CONCERT GRAND PIANO (29x29 INSTRUMENT!)
  registerHubSprite({
    id: '__hub_piano__',
    name: 'SANCTUARY GRAND PIANO',
    type: 'INSTRUMENT',
    subType: 'PLAYABLE',
    size: 29,
    instrumentOpts: { ...defaultInstrumentOpts(), voice: 'FELT_PIANO', baseOctave: 4 },
    fxColors: { main: PAL.gdHi, light: PAL.gdSpec, secondary: '#242942' },
    pixels: makePixels(29, g => {
      // Propped Open Glossy Grand Lid (diagonal wing rising left-to-right!)
      for (let i = 0; i <= 17; i++) {
        const lx = 3 + i;
        const ly = 13 - Math.round(i * 0.48);
        g.vline(lx, ly, 3, '#171c30');
        g.put(lx, ly, '#455382'); // crisp moonlight lacquer sheen!
      }
      // Golden brass lid prop-stick & warm cedar soundboard strings underneath
      g.line(18, 6, 18, 13, PAL.gdHi);
      g.put(18, 6, PAL.gdSpec);
      for (let sx = 6; sx <= 17; sx += 2) {
        g.line(sx, 12, sx + 2, 13, PAL.gdMid);
      }
      // Sheet music resting on gilded music rack
      g.rect(17, 10, 6, 5, '#fbf6ec');
      g.hline(18, 11, 4, '#8d96b0');
      g.hline(18, 13, 3, '#8d96b0');

      // Sculpted Ebony Grand Case Body (y = 13..20)
      g.rect(2, 13, 25, 7, '#1b2036');
      g.hline(2, 13, 25, '#3b466e');
      g.hline(2, 19, 25, PAL.gdMid);
      g.hline(3, 18, 23, '#101424');
      // Glossy ivory & ebony keybed extending on right (x = 13..26)
      g.rect(13, 15, 14, 3, '#fcf9f2');
      for (let kx = 14; kx <= 25; kx += 2) {
        g.put(kx, 15, '#141829');
        if (kx % 6 !== 2) g.put(kx, 16, '#141829');
      }
      // Turned Grand Legs + Brass Pedal Lyre (y = 20..28)
      for (const lx of [4, 15, 24]) {
        g.rect(lx, 20, 2, 8, '#191e33');
        g.put(lx, 20, '#3e4a73');
        g.put(lx, 27, PAL.gdHi); // brass caster foot
      }
      // Central brass pedal lyre
      g.vline(19, 20, 7, PAL.gdMid);
      g.vline(21, 20, 7, PAL.gdMid);
      g.hline(18, 27, 5, PAL.gdHi);
      g.put(20, 26, PAL.gdSpec);
    })
  });

  // 18. Majestic Tall GILDED CELTIC CONCERT HARP (29x29 INSTRUMENT!)
  registerHubSprite({
    id: '__hub_harp__',
    name: 'CELESTIAL CONCERT HARP',
    type: 'INSTRUMENT',
    subType: 'PLAYABLE',
    size: 29,
    instrumentOpts: { ...defaultInstrumentOpts(), voice: 'HARP', baseOctave: 4 },
    fxColors: { main: PAL.gdHi, light: PAL.gdSpec, secondary: PAL.wdMid },
    pixels: makePixels(29, g => {
      // Sculpted pedestal base w/ gilded claw feet (y = 25..28)
      g.rect(6, 25, 17, 4, PAL.wdMid);
      g.hline(6, 25, 17, PAL.gdHi);
      g.hline(5, 28, 19, PAL.wdInk);
      g.put(7, 27, PAL.gdSpec);
      g.put(21, 27, PAL.gdSpec);

      // Tall Fluted Golden Forepillar (left vertical column x = 8..10, y = 2..25)
      g.rect(8, 3, 3, 22, PAL.gdMid);
      g.vline(8, 3, 22, PAL.gdHi);
      g.vline(10, 3, 22, PAL.gdShd);
      // Ornate Swan-Crown Capital atop Forepillar
      g.circle(9, 3, 2.5, PAL.gdHi);
      g.put(8, 2, PAL.gdSpec);

      // Graceful S-Curved Carved Harmonic Neck (x = 9..23, y = 3..12)
      for (let i = 0; i <= 14; i++) {
        const nx = 9 + i;
        const ny = Math.round(4 + Math.sin(i * 0.25) * 3.8 + i * 0.35);
        g.rect(nx, ny, 2, 2, PAL.gdHi);
        g.put(nx, ny, PAL.gdSpec);
        g.put(nx, ny + 2, PAL.gdShd);
      }

      // Angled Rosewood Resonator Soundbox (right diagonal x = 22..15, y = 10..25)
      for (let i = 0; i <= 15; i++) {
        const t = i / 15;
        const rx = Math.round(23 - t * 6);
        const ry = 10 + i;
        const wBox = Math.round(2 + t * 2.5);
        g.hline(rx - wBox, ry, wBox + 1, PAL.wdLit);
        g.put(rx - wBox, ry, PAL.gdHi);
        g.put(rx, ry, PAL.wdShd);
      }

      // Shimmering Fine Golden & Silver Harp Strings!
      for (let sx = 12; sx <= 20; sx += 2) {
        const topY = Math.round(6 + (sx - 10) * 0.42);
        const botY = Math.round(24 - (sx - 12) * 0.65);
        g.vline(sx, topY, Math.max(2, botY - topY), sx === 14 || sx === 18 ? PAL.wtHi : PAL.gdSpec);
      }
    })
  });

  // 19. Luminous 29x29 Animated ASTRAL HOME GATE PORTAL (TRANSPORTING, 4 frames)
  registerHubSprite({
    id: '__hub_portal_home__',
    name: 'HOME WORLD GATE',
    type: 'TRANSPORTING',
    subType: 'ON TOUCH',
    size: 29,
    fps: 6,
    customText: HUB_HOME_DEST_TOKEN,
    fxColors: { main: PAL.wtHi, light: PAL.wtFoam, secondary: PAL.gdHi },
    framePixels: [0, 1, 2, 3].map(f => makePixels(29, g => {
      const cx = 14;
      // Sculpted Stepped Alabaster & Gold Portal Frame Arch (29x29!)
      for (let y = 3; y <= 27; y++) {
        let half = 9;
        if (y < 12) {
          const dy = 12 - y;
          half = Math.round(9 * Math.sqrt(Math.max(0, 1 - (dy / 9) * (dy / 9))));
        }
        for (let dx = -half - 3; dx <= half + 3; dx++) {
          const x = cx + dx;
          const adx = Math.abs(dx);
          if (adx > half) {
            if (adx === half + 3) g.put(x, y, PAL.stInk);
            else if (adx === half + 1) g.put(x, y, PAL.gdHi);
            else g.put(x, y, dx < 0 ? PAL.stHi : PAL.stMid);
          } else {
            // Swirling Luminous Turquoise-and-Gold Starlight Portal Vortex!
            const dist = Math.hypot(dx, (y - 16) * 0.78);
            const ang = Math.atan2((y - 16) * 0.78, dx) + f * (Math.PI * 0.5);
            const swirl = Math.sin(dist * 0.85 - ang * 2.0);
            if (dist < 2.6) {
              g.put(x, y, f % 2 === 0 ? '#ffffff' : PAL.ltCore);
            } else if (dist < 5.5) {
              g.put(x, y, swirl > 0 ? PAL.wtFoam : PAL.wtHi);
            } else if (dist < 8.5) {
              g.put(x, y, swirl > 0.2 ? PAL.wtHi : PAL.wtMid);
            } else {
              g.put(x, y, swirl > 0.35 ? PAL.wtMid : PAL.wtShd);
            }
          }
        }
      }
      // Golden Crown Keystone Jewel & Stepped Threshold Base
      g.circle(cx, 3, 2.2, PAL.gdHi);
      g.put(cx, 2, PAL.gdSpec);
      g.rect(2, 26, 25, 3, PAL.stLit);
      g.hline(2, 26, 25, PAL.stHi);
      g.hline(2, 28, 25, PAL.stInk);
      // Orbiting golden star sparks inside vortex
      const sx = cx + Math.round(Math.cos(f * 1.57) * 5);
      const sy = 16 + Math.round(Math.sin(f * 1.57) * 6);
      g.put(sx, sy, PAL.gdSpec);
    }))
  });

  // 20. Detailed 29x29 PIXO KEEPER SHRINE (INTERACTING NPC, 4 animated hover & blink frames)
  const pixoProgram = [
    'WELCOME TO SPRITELAB HUB, [name]! PRESS T TO CHAT OR EXPLORE. /plays sparkle',
    'WEST: HELP GARDEN & HOME GATE. EAST: FOUNTAIN, PIANO & POOL! /plays voice',
    'CLIMB THE VINES OR BOUNCE ON THE GARDEN PAD TO REACH THE SKY-GAZEBO! /plays cheer',
    'Reaches: WELCOME TO SPRITELAB HUB, [name]! PRESS SPACE NEAR ME FOR TIPS. /plays sparkle',
    'Hears hi or hello or hey: HI [name]! CLIMB THE VINES OR BOUNCE TO THE SKY-GAZEBO! /plays cheer',
    'Hears help or guide or tips: WEST HAS THE HELP GARDEN & HOME GATE. EAST HAS THE PIANO, HARP & POOL! /plays voice',
    'Hears music or piano or harp: HEAD EAST TO THE CONSERVATORY TO PLAY THE CONCERT PIANO & HARP! /plays chime'
  ].join('\n');

  registerHubSprite({
    id: '__hub_pixo_guide__',
    name: 'PIXO KEEPER',
    type: 'INTERACTING',
    subType: 'INTERACTING',
    size: INTERACT_DEFAULT_SIZE,
    fps: 4,
    interactOpts: { ...defaultInteractOpts(), script: pixoProgram },
    fxColors: { main: '#f59e3d', light: '#fff2cc', secondary: PAL.stHi },
    framePixels: [0, 1, 2, 1].map((bob, fi) => makePixels(INTERACT_DEFAULT_SIZE, g => {
      const oy = 3 - bob;
      // Miniature Sculpted Marble & Velvet Cushion Pedestal at feet (y = 23..28)
      g.rect(6, 24, 17, 5, PAL.stLit);
      g.hline(6, 24, 17, PAL.stHi);
      g.hline(7, 26, 15, PAL.gdHi);
      g.hline(6, 28, 17, PAL.stInk);
      g.ellipse(14, 24, 6, 1.4, PAL.rfLit);
      // Soft glowing hover aura underneath Pixo
      g.ellipse(14, 21, 5 - bob, 1.3, '#ffd97866');

      // Cute Retro-Celestial Pixo Monitor Sprite Body (y = oy..oy+16)
      g.rect(6, oy, 17, 16, PAL.stInk);
      g.rect(7, oy + 1, 15, 14, PAL.stHi);
      g.hline(7, oy + 14, 15, PAL.stMid);
      g.vline(21, oy + 1, 14, PAL.stMid);
      // Tiny golden crown/antenna bobble on Pixo's head!
      g.vline(14, oy - 2, 2, PAL.gdMid);
      g.put(14, oy - 3, PAL.gdSpec);
      g.put(13, oy - 2, PAL.gdHi);
      g.put(15, oy - 2, PAL.gdHi);

      // Warm Glowing Amber CRT Screen Face
      g.rect(9, oy + 3, 11, 9, '#f28c38');
      g.hline(9, oy + 3, 11, '#ffc478');
      g.hline(9, oy + 11, 11, '#c96218');
      // Expressive Eyes (blink cleanly on frame 3!) + warm smile
      if (fi === 3) {
        g.hline(11, oy + 6, 2, '#1a1624');
        g.hline(16, oy + 6, 2, '#1a1624');
      } else {
        g.rect(11, oy + 5, 2, 3, '#1a1624');
        g.rect(16, oy + 5, 2, 3, '#1a1624');
        g.put(11, oy + 5, '#ffffff');
        g.put(16, oy + 5, '#ffffff');
      }
      g.put(12, oy + 9, '#1a1624');
      g.hline(13, oy + 10, 3, '#1a1624');
      g.put(16, oy + 9, '#1a1624');
      // Little status buttons along chin
      g.put(10, oy + 13, PAL.wtHi);
      g.put(13, oy + 13, PAL.gdHi);
      g.put(18, oy + 13, PAL.lfHi);
      // Floating helper sparkle beside Pixo
      g.put(4, oy + 4 + bob, PAL.gdSpec);
      g.put(24, oy + 7 - bob, PAL.wtHi);
    }))
  });

  // 21. Ornate Carved Ivory & Illuminated-Book Sanctuary Guide Lecterns (TEXTUAL!)
  const makeLectern = (id, name, text, ribbonCol) => registerHubSprite({
    id,
    name,
    type: 'TEXTUAL',
    subType: 'SIGN',
    customText: text,
    fxColors: { main: PAL.stHi, light: PAL.gdSpec, secondary: ribbonCol },
    pixels: makePixels(TILE, g => {
      // Stepped carved alabaster pedestal base
      g.rect(5, 16, 9, 3, PAL.stMid);
      g.hline(5, 16, 9, PAL.stHi);
      g.hline(5, 18, 9, PAL.stInk);
      // Slender sculpted stone column w/ gilded collar
      g.rect(7, 9, 5, 7, PAL.stLit);
      g.vline(7, 9, 7, PAL.stHi);
      g.vline(11, 9, 7, PAL.stShd);
      g.hline(7, 10, 5, PAL.gdHi);
      // Tilted Illuminated Open Sanctuary Tome resting atop lectern!
      g.rect(3, 4, 13, 6, PAL.wdMid);
      g.rect(4, 3, 5, 5, '#fbf6ec');
      g.rect(10, 3, 5, 5, '#f2ead9');
      g.vline(9, 3, 6, PAL.wdShd);
      // Tiny text lines & colored bookmark ribbon
      g.hline(5, 5, 3, '#8a8278');
      g.hline(5, 7, 3, '#8a8278');
      g.hline(11, 5, 3, '#8a8278');
      g.hline(11, 7, 2, '#8a8278');
      g.vline(12, 8, 4, ribbonCol);
      g.put(12, 11, PAL.gdSpec);
      g.hline(3, 9, 13, PAL.gdHi);
    })
  });

  makeLectern(
    '__hub_sign_welcome__',
    'SANCTUARY CHRONICLE',
    'WELCOME TO SPRITELAB HUB! WALK WITH WASD/ARROWS, PRESS SPACE TO INTERACT, AND ENTER TO CHAT. HEAD WEST FOR THE HELP GARDEN & HOME GATE, OR EAST FOR THE FOUNTAIN & HARMONY CONSERVATORY.',
    PAL.gdHi
  );
  makeLectern(
    '__hub_sign_basics__',
    'GUIDE: GETTING STARTED',
    'PRESS B IN YOUR OWN WORLD TO SWITCH BETWEEN PLAY & BUILD! CLICK "+ CREATE" IN THE DOCK TO PAINT PIXEL TILES, BODIES, INSTRUMENTS & PROPS.',
    PAL.lfHi
  );
  makeLectern(
    '__hub_sign_build__',
    'GUIDE: WORLDS & REMIXING',
    'USE THE TOP-RIGHT WORLDS MENU TO MANAGE YOUR WORLDS OR RETURN HOME. DOUBLE-CLICK CLONEABLE ITEMS OR DRAG THEM TO "+ CREATE" TO REMIX!',
    PAL.wtHi
  );
  makeLectern(
    '__hub_sign_rules__',
    'SANCTUARY GUIDELINES',
    'BE KIND, RESPECT CREATORS & HAVE FUN! EVERY PUBLISHED CREATION CARRIES ITS ORIGINAL AUTHOR CREDIT AND CLONABILITY SETTING.',
    PAL.blShd
  );
  makeLectern(
    '__hub_sign_music__',
    'HARMONY CONSERVATORY',
    'WALK UP TO THE CONCERT GRAND PIANO OR CELESTIAL HARP AND PRESS SPACE TO PLAY LIVE MUSIC — EVERYONE IN THE HUB CAN HEAR YOUR DUET!',
    PAL.gdHi
  );
  makeLectern(
    '__hub_sign_overlook__',
    'STARLIGHT OVERLOOK',
    'LOOK OUT ACROSS THE SKY-ARCHIPELAGO! OPEN DISCOVER ANYTIME TO EXPLORE COMMUNITY WORLDS, TRY ON CREATIONS, OR INVITE FRIENDS.',
    PAL.wtHi
  );

  // --- DISCIPLINED NON-MUDDY SKY LIGHTS & SUBTLE ATMOSPHERE EMITTERS ---
  // Deep clear twilight sapphire zenith + rich cobalt lower sky (zero grey mud!)
  registerHubSprite({
    id: '__hub_sky_top__',
    name: 'SANCTUARY ZENITH SKY',
    type: 'LIGHT',
    subType: 'TOP LIGHT',
    lightColor: '#0e1d4a',
    lightOpts: { ...defaultLightOpts() },
    palette: ['#0e1d4a'],
    pixels: createEmptyPixels(TILE)
  });

  registerHubSprite({
    id: '__hub_sky_fill__',
    name: 'SANCTUARY TWILIGHT SKY',
    type: 'LIGHT',
    subType: 'FILL LIGHT',
    lightColor: '#1d3669',
    lightOpts: { ...defaultLightOpts(), fillMode: 'BOTTOM HALF' },
    palette: ['#1d3669'],
    pixels: createEmptyPixels(TILE)
  });

  registerHubSprite({
    id: '__hub_stars__',
    name: 'SANCTUARY STARFIELD',
    type: 'ENVIRONMENT',
    subType: 'STARS',
    envOpts: { ...defaultEnvOpts(), intensity: 'NORMAL' },
    pixels: createEmptyPixels(TILE)
  });

  registerHubSprite({
    id: '__hub_dust__',
    name: 'GOLDEN SANCTUARY MOTES',
    type: 'ENVIRONMENT',
    subType: 'VILLAGE DUST',
    envOpts: { ...defaultEnvOpts(), intensity: 'SUBTLE' },
    pixels: createEmptyPixels(TILE)
  });

  // --- BUILT-IN HUB SANCTUARY ORCHESTRAL SOUNDTRACK MARKER ---
  // Triggers the bespoke multi-movement orchestral "ASTRAL SANCTUARY" score in src/audio.js!
  registerHubSprite({
    id: '__hub_theme__',
    name: 'HUB THEME · ASTRAL SANCTUARY',
    type: 'MUSIC',
    subType: 'AUTO LOOP',
    pixels: createEmptyPixels(TILE),
    musicOpts: sanitizeMusicOpts({
      preset: 'HUB_SANCTUARY',
      bpm: 72,
      steps: 64,
      scale: 'MAJOR',
      rootMidi: 65,
      melodyVoice: 'HARP',
      harmonyVoice: 'FELT_PIANO',
      bassVoice: 'CELLO',
      volume: 0.78,
      reverb: 0.62,
      swing: 0,
      chanVols: { melody: 0.9, harmony: 0.78, bass: 0.84, drums: 0 },
      hideInPlay: true,
      range: 36,
      melody: [[0, 77, 4], [8, 81, 4], [16, 84, 4], [24, 79, 4]],
      harmony: [[0, 65, 8], [0, 69, 8], [16, 67, 8], [16, 72, 8]],
      bass: [[0, 53, 8], [16, 48, 8]],
      drums: []
    })
  });

  // --- SANCTUARY LANDMARK PLACES ---
  const addPlace = (id, label) => registerHubSprite({
    id,
    name: label,
    type: 'PLACES',
    subType: 'LABEL',
    customText: label,
    pixels: createEmptyPixels(TILE)
  });
  addPlace('__hub_place_plaza__', 'ASTRAL CITADEL');
  addPlace('__hub_place_garden__', 'HELP GARDEN');
  addPlace('__hub_place_portal__', 'HOME GATE TEMPLE');
  addPlace('__hub_place_fountain__', 'FOUNTAIN PLAZA');
  addPlace('__hub_place_stage__', 'HARMONY CONSERVATORY');
  addPlace('__hub_place_pond__', 'STARLIGHT POOL');
}

export function getBuiltinHubSprite(id) {
  if (!isBuiltinHubSpriteId(id)) return null;
  buildHubSpritesOnce();
  return builtinHubSprites.get(id) || null;
}

/* =========================================================================
   12. GRAND SANCTUARY WORLD LAYOUT BUILDER
   ========================================================================= */
export function getHubWorld() {
  buildHubSpritesOnce();
  if (hubWorldSingleton) return hubWorldSingleton;

  const bg = {};
  const main = {};
  const fg = {};
  const setBg = (tx, ty, id) => { bg[`${tx},${ty}`] = id; };
  const setMain = (tx, ty, id) => { main[`${tx},${ty}`] = id; };

  // Helper: Paint organic tapered floating island cliff underside between x0..x1
  const buildCliffUnder = (x0, x1, topY, depthRows, opts = {}) => {
    const useVaults = Boolean(opts.vaults);
    for (let row = 0; row < depthRows; row++) {
      const ty = topY + row;
      const inset = row;
      const lx = x0 + inset;
      const rx = x1 - inset;
      if (lx > rx) break;
      for (let tx = lx; tx <= rx; tx++) {
        if (row === 0 && useVaults) {
          setMain(tx, ty, (tx > lx && tx < rx && Math.abs(tx) % 2 === 1) ? '__hub_under_arch__' : '__hub_under_pier__');
        } else if (tx === lx && row > 0) {
          setBg(tx, ty, '__hub_cliff_l__');
        } else if (tx === rx && row > 0) {
          setBg(tx, ty, '__hub_cliff_r__');
        } else {
          setMain(tx, ty, ((tx + ty) & 1) === 0 ? '__hub_cliff_m__' : '__hub_cliff_m2__');
        }
      }
      if (row === depthRows - 1) {
        for (let tx = lx + 1; tx <= rx - 1; tx += 3) {
          setBg(tx, ty + 1, '__hub_cliff_tip__');
        }
      }
    }
  };

  // =========================================================================
  // SKY LIGHTING & SUBTLE TWILIGHT ATMOSPHERE (Positioned cleanly overhead)
  // =========================================================================
  for (const lx of [-30, -18, -6, 6, 18, 30]) {
    setBg(lx, -11, '__hub_sky_top__');
    setBg(lx + 2, -11, '__hub_sky_fill__');
  }
  for (const sx of [-26, -10, 6, 22, 34]) {
    setBg(sx, -11, '__hub_stars__');
  }
  for (const dx of [-22, -8, 4, 18, 30]) {
    setBg(dx, -3, '__hub_dust__');
  }

  // =========================================================================
  // 1. CENTER: THE GRAND ASTRAL CATHEDRAL & COURTYARD (tx = -8 .. +8)
  // =========================================================================
  for (let tx = -8; tx <= 8; tx++) {
    const isInlay = (tx === -6 || tx === -3 || tx === 0 || tx === 3 || tx === 6);
    setMain(tx, 1, isInlay ? '__hub_marble_inlay__' : '__hub_marble__');
  }
  buildCliffUnder(-8, 8, 2, 3, { vaults: true });
  // Floating Levitation Core Crystal directly beneath Spawn!
  placeMultiTile(setBg, '__hub_core_crystal', -1, 4);
  setBg(-7, 3, '__hub_hanging_vine__');
  setBg(-4, 4, '__hub_hanging_vine__');
  setBg(4, 4, '__hub_hanging_vine__');
  setBg(7, 3, '__hub_hanging_vine__');

  // Monumental Multi-Tile Cathedral Architecture (Zero overlap, grounded flush at ty = 0!)
  placeMultiTile(setBg, '__hub_cathedral', -4, -6); // 9x7 Grand Arch & Stained-Glass Rose Window
  placeMultiTile(setBg, '__hub_tower_w', -7, -7);   // 3x8 West Sapphire Bell-Tower
  placeMultiTile(setBg, '__hub_tower_e', 5, -7);    // 3x8 East Sapphire Bell-Tower
  placeMultiTile(setBg, '__hub_logo', -4, -8);      // 9x2 Floating Gilded SPRITELAB Sky Crest

  // Walkable Cathedral Gallery & Seamless Tower Balconies aligned flush at ty = -2 (leaving Bell Belfries 100% unobstructed!)
  for (let tx = -4; tx <= 4; tx++) {
    setMain(tx, -2, '__hub_wood__');
  }
  for (let tx = -7; tx <= -5; tx++) setMain(tx, -2, '__hub_parapet__');
  for (let tx = 5; tx <= 7; tx++) setMain(tx, -2, '__hub_parapet__');
  for (let ty = -2; ty <= 0; ty++) {
    setMain(-4, ty, '__hub_vine_ladder__');
    setMain(4, ty, '__hub_vine_ladder__');
  }

  // Ground Courtyard Props & Interactive NPC/Lectern (Zero bg overwrites on Towers or Cathedral piers!)
  setBg(-8, 0, '__hub_lantern__');
  setMain(-2, 0, '__hub_sign_welcome__');
  setBg(-1, 0, '__hub_bench__');
  setMain(2, 0, '__hub_pixo_guide__');
  setBg(1, 0, '__hub_wisp__');
  setBg(8, 0, '__hub_lantern__');
  setBg(0, -9, '__hub_place_plaza__');

  // =========================================================================
  // 2. WEST WING: BOTANICAL HELP GARDEN & ASTRAL HOME GATE (tx = -32 .. -9)
  // =========================================================================
  for (let tx = -24; tx <= -9; tx++) {
    setMain(tx, 1, tx === -17 ? '__hub_bounce_pad__' : '__hub_grass__');
  }
  buildCliffUnder(-24, -9, 2, 3);
  setBg(-21, 4, '__hub_hanging_vine__');
  setBg(-14, 4, '__hub_hanging_vine__');
  setBg(-10, 3, '__hub_hanging_vine__');

  // Sculpted 5x5 Organic Blossom Sanctuary Trees (zero cube blocks, trunks at tx=-12 & tx=-22!)
  placeMultiTile(setBg, '__hub_tree_grand', -14, -4); // trunk at tx = -12
  placeMultiTile(setBg, '__hub_tree_grand', -24, -4); // trunk at tx = -22

  // Help Garden Walk, Lanterns, Flowering Bushes & Guide Lecterns (never overwriting tree trunks!)
  setBg(-9, 0, '__hub_urn__');
  setBg(-10, 0, '__hub_flower__');
  setMain(-11, 0, '__hub_sign_basics__');
  setBg(-13, 0, '__hub_bush__');
  setMain(-15, 0, '__hub_sign_build__');
  setBg(-16, 0, '__hub_flower__');
  setBg(-18, 0, '__hub_lantern__');
  setBg(-19, 0, '__hub_bush__');
  setBg(-20, 0, '__hub_bench__');
  setBg(-21, 0, '__hub_flower__');
  setBg(-23, 0, '__hub_flower__');
  setBg(-10, -1, '__hub_wisp__');
  setBg(-17, -1, '__hub_wisp__');

  // Elevated Botanical Sky-Gazebo (reachable by Bounce Pad OR Climbing Vine Trellis!)
  for (let tx = -19; tx <= -15; tx++) {
    setMain(tx, -3, '__hub_wood__');
  }
  for (let ty = -3; ty <= 0; ty++) {
    setMain(-14, ty, '__hub_vine_ladder__');
  }
  placeMultiTile(setBg, '__hub_gazebo', -19, -7);
  setBg(-18, -4, '__hub_bench__');
  setMain(-16, -4, '__hub_sign_rules__');
  setBg(-17, -2, '__hub_place_garden__');

  // Far-West Colonnaded Astral Home Portal Temple (tx = -32 .. -25)
  for (let tx = -32; tx <= -25; tx++) {
    const isInlay = (tx === -29 || tx === -26);
    setMain(tx, 1, isInlay ? '__hub_marble_inlay__' : '__hub_marble__');
  }
  buildCliffUnder(-32, -25, 2, 3, { vaults: true });
  setBg(-30, 4, '__hub_hanging_vine__');
  setBg(-26, 4, '__hub_hanging_vine__');
  placeMultiTile(setBg, '__hub_portal_temple', -31, -4); // centered at tx = -29!
  setMain(-29, 0, '__hub_portal_home__');
  setBg(-32, 0, '__hub_urn__');
  setBg(-25, 0, '__hub_lantern__');
  setBg(-29, -5, '__hub_place_portal__');

  // =========================================================================
  // 3. EAST WING: FOUNTAIN PLAZA, HARMONY CONSERVATORY, POOL & OVERLOOK
  // =========================================================================

  // 3a. Grand Marble Fountain Courtyard (tx = +9 .. +14)
  for (let tx = 9; tx <= 14; tx++) {
    const isInlay = (tx === 11 || tx === 12);
    setMain(tx, 1, isInlay ? '__hub_marble_inlay__' : '__hub_marble__');
  }
  buildCliffUnder(9, 14, 2, 3, { vaults: true });
  setBg(10, 4, '__hub_hanging_vine__');
  placeMultiTile(setBg, '__hub_fountain', 10, -2); // 4x3 Animated Tiered Marble Fountain!
  setBg(9, 0, '__hub_urn__');
  setBg(14, 0, '__hub_bench__');
  setBg(11, -3, '__hub_place_fountain__');

  // 3b. Glass-and-Gold Harmony Conservatory & Live Music Stage (tx = +15 .. +22)
  // Stage & 7x5 Conservatory both align cleanly on tx = +15..+21 so BOTH pillars rest flush on the stage!
  for (let tx = 15; tx <= 22; tx++) {
    const isInlay = (tx === 17 || tx === 20);
    setMain(tx, 1, isInlay ? '__hub_marble_inlay__' : '__hub_marble__');
  }
  buildCliffUnder(15, 22, 2, 3, { vaults: true });
  setBg(18, 4, '__hub_hanging_vine__');
  for (let tx = 15; tx <= 21; tx++) {
    setMain(tx, 0, '__hub_wood__');
  }
  placeMultiTile(setBg, '__hub_conservatory', 15, -5); // 7x5 Glass-and-Gold Conservatory flush on stage!
  setMain(17, -1, '__hub_piano__');  // 29x29 Concert Grand Piano!
  setMain(19, -1, '__hub_harp__');   // 29x29 Gilded Concert Harp!
  setMain(22, 0, '__hub_sign_music__');
  setBg(18, -6, '__hub_place_stage__');

  // 3c. Crystal-Clear Breathable Starlight Reflecting Pool (tx = +23 .. +29)
  for (let tx = 23; tx <= 29; tx++) {
    setMain(tx, 1, '__hub_water__');
    setMain(tx, 2, '__hub_water__');
    setMain(tx, 3, '__hub_marble__');
    setBg(tx, 0, '__hub_bridge_rail__');
  }
  buildCliffUnder(23, 29, 4, 2);
  setMain(25, 0, '__hub_stepping_stone__');
  setMain(27, 0, '__hub_stepping_stone__');
  setBg(24, -1, '__hub_wisp__');
  setBg(26, -2, '__hub_wisp__');
  setBg(28, -1, '__hub_wisp__');
  setBg(26, -3, '__hub_place_pond__');

  // 3d. Far-East Starlight Overlook Grove (tx = +30 .. +35)
  for (let tx = 30; tx <= 35; tx++) {
    setMain(tx, 1, '__hub_grass__');
  }
  buildCliffUnder(30, 35, 2, 3);
  setBg(31, 4, '__hub_hanging_vine__');
  setBg(34, 3, '__hub_hanging_vine__');
  placeMultiTile(setBg, '__hub_tree_slender', 32, -3); // 4x4 Overlook Blossom Tree (trunk at tx=33!)
  setBg(30, 0, '__hub_lantern__');
  setBg(31, 0, '__hub_bench__');
  setBg(32, 0, '__hub_flower__');
  setBg(35, 0, '__hub_bush__');
  setMain(34, 0, '__hub_sign_overlook__');

  hubWorldSingleton = {
    id: HUB_WORLD_ID,
    name: 'SPRITELAB HUB',
    parentWorldId: null,
    bgmSpriteId: '__hub_theme__',
    gravityScale: 1,
    isHub: true,
    updatedAt: 1,
    spawn: { x: 0, y: 0 },
    playerPos: { x: 0, y: 0 },
    layers: { bg, main, fg },
    orient: { bg: {}, main: {}, fg: {} },
    wires: [],
    joints: [],
    scenery: { layers: buildHubSceneryLayers() }
  };
  return hubWorldSingleton;
}
