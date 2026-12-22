import {
  defaultBackOpts,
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
   SPRITELAB BUILT-IN HUBWORLD ("SECTOR 00 · TRANSIT TERMINAL")
   A serene, sanitized, blank-slate architectural connector room suspended
   outside of time — clean luminous drafting-white void, hairline coordinate
   grid, brushed ceramic & graphite monoliths, frosted glass mezzanines,
   and sparse amber/cyan telemetry signals:
   - Disciplined Studio-Minimalist Palette (zero muddiness):
       1. Luminous blank drafting-white backdrop (#f2f5f9) + hairline grid
       2. Crisp ceramic white & anodized aluminum deck slabs w/ matte graphite
          1px drafting bevels and cantilevered underside trusses
       3. Frosted architectural glass, crystal-clear reflection basin, and
          sparse calibrated SpriteLab amber / transit cyan / mint LED pips
   - Bespoke Multi-Tile Architectural Set Pieces:
       * Monumental Matte-Graphite & White SPRITELAB Header Crest (9x2)
       * Central Arrival Concourse Portal-Frame w/ Animated Telemetry Bar (9x6)
       * Flanking Calibrated Signal Monoliths (2x6)
       * Suspended Glass Schematic Display Panel (5x3, animated)
       * Far-West Departure Gate Bulkhead w/ Animated Transit Chevrons (5x5)
       * East Minimalist Kinetic Ring Sculpture (4x3, animated)
       * Frosted-Glass Acoustic Studio Pavilion w/ Live Waveform Header (7x5)
       * Far-East Horizon Beacon Monolith (3x4, animated)
   - Dedicated modernistic ambient-techno Hub soundtrack ("SECTOR 00")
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
   DISCIPLINED SANITIZED STUDIO PALETTE
   Pure ceramic white + brushed cool aluminum + crisp matte graphite outlines
   + sparse calibrated SpriteLab amber, transit cyan & mint status signals.
   ========================================================================= */
const PAL = {
  // Ceramic White & Brushed Aluminum Architectural Ramp
  wtPure: '#ffffff', // crisp specular top highlight
  wtFace: '#f5f7fb', // matte ceramic white panel face
  wtSoft: '#e6ebf3', // recessed panel / bevel face
  wtMid:  '#ced7e4', // brushed cool aluminum / light shade
  wtShd:  '#a5b2c4', // recessed groove / structural underside
  wtDeep: '#748399', // deep cantilevered truss shadow
  inkMid: '#3f4a5c', // crisp technical drafting linework
  ink:    '#1d232e', // matte graphite precision outline & type

  // Frosted Architectural Glass & Refraction
  glSpec: '#ffffff',
  glHi:   '#eaf6fd',
  glMid:  '#c8e3f4',
  glShd:  '#94bdd8',

  // SpriteLab Amber Telemetry Beacon
  amSpec: '#fff2d9',
  amHi:   '#ffbe78',
  amMid:  '#f28c38',
  amShd:  '#bd5f18',

  // Transit Cyan Portal & Reflection Water
  cySpec: '#effcff',
  cyHi:   '#9ee5fc',
  cyMid:  '#42b2e6',
  cyShd:  '#1d75ab',
  cyDeep: '#124b73',

  // Calibration Mint Signal Accent
  mtHi:   '#b6f5d8',
  mtMid:  '#3ac28d',
  mtShd:  '#1d825b',

  // Subtle Distant Parallax Void Tones (calibrated for #f2f5f9 white void)
  vdFar:  '#e2e8f1',
  vdMid:  '#d4dde9',
  vdNear: '#c3cedd',
  vdLine: '#b4c1d4'
};

/* =========================================================================
   PIXEL-ART DRAWING PRIMITIVES
   ========================================================================= */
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
      const e2 = 2 * err;
      if (e2 > -dy) { err -= dy; ix0 += sx; }
      if (e2 < dx) { err += dx; iy0 += sy; }
    }
  };
  const circle = (cx, cy, r, hex) => {
    const r2 = r * r;
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        if ((x - cx) * (x - cx) + (y - cy) * (y - cy) <= r2) put(x, y, hex);
      }
    }
  };
  const ellipse = (cx, cy, rx, ry, hex) => {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const nx = (x - cx) / Math.max(0.5, rx);
        const ny = (y - cy) / Math.max(0.5, ry);
        if (nx * nx + ny * ny <= 1.0) put(x, y, hex);
      }
    }
  };
  // Clean matte architectural frame box with crisp 1px border & inner light bevel
  const frameBox = (x, y, bw, bh, fill = PAL.wtFace, border = PAL.inkMid) => {
    rect(x, y, bw, bh, fill);
    hline(x, y, bw, border);
    hline(x, y + bh - 1, bw, border);
    vline(x, y, bh, border);
    vline(x + bw - 1, y, bh, border);
    if (bw > 3 && bh > 3) {
      hline(x + 1, y + 1, bw - 2, PAL.wtPure);
      vline(x + 1, y + 1, bh - 2, PAL.wtPure);
      hline(x + 1, y + bh - 2, bw - 2, PAL.wtMid);
      vline(x + bw - 2, y + 1, bh - 2, PAL.wtMid);
    }
  };
  return { put, get, rect, hline, vline, line, circle, ellipse, frameBox, w, h };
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
    _canvases: canvases,
    _glowCanvas: glowCanvas,
    _glowHaloRgb: def.glowHaloRgb || null,
    _interactProg: interactOpts ? compileInteractingProgram(interactOpts.script || '') : undefined,
    _fxColors: def.fxColors || null,
    _isBuiltinHub: true
  };
  builtinHubSprites.set(def.id, sp);
  return sp;
}

function registerMultiTile(cfg) {
  const {
    prefix,
    name,
    cols,
    rows,
    frames = 1,
    fps = 4,
    glowTiles = null,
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
   1. MONUMENTAL SPRITELAB TERMINAL WORDMARK (9x2 TILES = 171x38 PX)
   Precision matte-graphite & sculpted ceramic-white 2x wordmark with the
   iconic gently pulsing amber "i" beacon, flanked by thin drafting brackets
   and calibrated sector coordinate ticks.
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
  const offX = 25;
  const offY = 8;

  // Delicate amber indicator glow centered strictly on the "i" dot
  const iDotGlow = makeRadialGlowPixels(23, 21, [
    [3.4, '#ffbe7855'],
    [7.0, '#f28c3824'],
    [11.5, '#f28c380a']
  ]);

  registerMultiTile({
    prefix: '__hub_logo',
    name: 'SPRITELAB TERMINAL CREST',
    cols: 9,
    rows: 2,
    frames: 2,
    fps: 1.2,
    glowTiles: {
      '3,0': {
        lightColor: '#f28c38',
        glowBehavior: 'PULSATING',
        glowHaloRgb: { r: 242, g: 140, b: 56 },
        glowPixels: iDotGlow
      }
    },
    painter: (g, frame) => {
      // Minimalist precision drafting brackets flanking the wordmark: [  SPRITELAB  ]
      const drawBracket = (side) => {
        const bx = side < 0 ? 12 : 158;
        g.vline(bx, 8, 20, PAL.inkMid);
        g.hline(side < 0 ? bx : bx - 5, 8, 6, PAL.inkMid);
        g.hline(side < 0 ? bx : bx - 5, 27, 6, PAL.inkMid);
        // Subtle outer calibration ticks
        g.hline(side < 0 ? bx - 5 : bx + 2, 18, 4, PAL.wtShd);
        g.put(side < 0 ? bx - 7 : bx + 7, 18, frame === 0 ? PAL.cyMid : PAL.wtShd);
      };
      drawBracket(-1);
      drawBracket(1);

      // Clean architectural calibration baseline beneath logo ("00" tick rhythm)
      g.hline(28, 32, 115, PAL.wtMid);
      g.hline(48, 32, 75, PAL.wtShd);
      for (let tx = 30; tx <= 140; tx += 10) {
        g.vline(tx, 31, 3, tx === 85 ? PAL.amMid : PAL.inkMid);
      }
      g.rect(84, 31, 3, 3, frame === 0 ? PAL.amMid : PAL.amHi);

      // Soft architectural ambient shadow behind lettering
      for (let ly = 0; ly < 10; ly++) {
        const line = SPRITELAB_LOGO_60X10[ly];
        for (let lx = 0; lx < 60; lx++) {
          if (line[lx] === '.') continue;
          g.rect(offX + lx * 2 + 1, offY + ly * 2 + 2, 2, 2, '#9aa7ba55');
        }
      }

      // Crisp Matte-Graphite Outline + Clean Ceramic-White Sculpted Face + Amber "i" Beacon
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
            const topC = ly <= 3 ? PAL.wtPure : (ly <= 6 ? PAL.wtFace : PAL.wtSoft);
            const botC = ly <= 3 ? PAL.wtFace : (ly <= 6 ? PAL.wtSoft : PAL.wtMid);
            g.put(bx, by, topC);
            g.put(bx + 1, by, topC);
            g.put(bx, by + 1, botC);
            g.put(bx + 1, by + 1, botC);
          } else if (ch === 'O') {
            g.put(bx, by, ly === 1 ? PAL.amSpec : PAL.amHi);
            g.put(bx + 1, by, ly === 1 ? PAL.amHi : PAL.amMid);
            g.put(bx, by + 1, ly === 1 ? PAL.amHi : PAL.amMid);
            g.put(bx + 1, by + 1, ly === 1 ? PAL.amMid : PAL.amShd);
          } else if (ch === 'P') {
            g.put(bx, by, PAL.amSpec);
            g.put(bx + 1, by, PAL.amHi);
            g.put(bx, by + 1, PAL.wtPure);
            g.put(bx + 1, by + 1, PAL.wtFace);
          }
        }
      }
    }
  });
}

/* =========================================================================
   2. CENTRAL ARRIVAL CONCOURSE PORTAL-FRAME (9x6 TILES = 171x114 PX)
   Wide-open, sanitized minimalist transit atrium framing Spawn (tx=0):
   Clean white ceramic piers, frosted glass vertical slits, recessed graphite
   shadow channels, and a serene slowly sweeping cyan overhead telemetry strip.
   ========================================================================= */
function buildConcourseArch() {
  const W = 9 * TILE; // 171
  const H = 6 * TILE; // 114

  registerMultiTile({
    prefix: '__hub_concourse_arch',
    name: 'ARRIVAL CONCOURSE FRAME',
    cols: 9,
    rows: 6,
    frames: 4,
    fps: 2,
    painter: (g, frame) => {
      // Top cantilevered overhead transit lintel (y = 8..28, x = 4..166)
      g.frameBox(4, 8, W - 8, 20, PAL.wtFace, PAL.inkMid);
      g.hline(6, 28, W - 12, PAL.wtShd); // underside drop shadow line

      // Recessed upper matte-graphite telemetry channel across lintel (y = 14..20)
      g.rect(18, 14, W - 36, 7, PAL.ink);
      g.hline(19, 15, W - 38, '#283140');
      // Calibrated hairline tick scale inside channel
      for (let tx = 22; tx < W - 22; tx += 8) {
        g.vline(tx, 16, 3, '#3c485c');
      }
      // Slowly sweeping serene cyan telemetry pulse across lintel
      const pulseX = 24 + frame * 32;
      g.hline(pulseX, 17, 22, PAL.cyShd);
      g.hline(pulseX + 4, 17, 14, PAL.cyMid);
      g.hline(pulseX + 8, 17, 6, PAL.cySpec);
      // Quiet center "00" amber calibration pip
      g.rect(84, 16, 3, 3, PAL.amMid);
      g.put(85, 16, PAL.amSpec);

      // Left & Right monolithic white ceramic support piers (x = 8..25 and x = W-26..W-9, y = 28..113)
      const drawPier = (px0, isLeft) => {
        const pw = 18;
        g.rect(px0, 28, pw, H - 28, PAL.wtFace);
        g.vline(px0, 28, H - 28, PAL.inkMid);
        g.vline(px0 + pw - 1, 28, H - 28, PAL.inkMid);
        g.vline(px0 + 1, 28, H - 28, isLeft ? PAL.wtPure : PAL.wtSoft);
        g.vline(px0 + pw - 2, 28, H - 28, isLeft ? PAL.wtMid : PAL.wtPure);

        // Recessed frosted-glass vertical light slit down the pier center
        const sx = px0 + 7;
        g.rect(sx, 36, 4, H - 46, PAL.glHi);
        g.vline(sx, 36, H - 46, PAL.wtShd);
        g.vline(sx + 3, 36, H - 46, PAL.glMid);
        // Subtle descending light node along the frosted slit
        const ly = 42 + ((frame * 14) % 52);
        g.rect(sx + 1, ly, 2, 7, PAL.cyHi);
        g.vline(sx + 1, ly + 2, 3, PAL.wtPure);

        // Horizontal panel seam joints every 19px (matches tile grid!)
        for (let sy = 47; sy < H - 10; sy += 19) {
          g.hline(px0 + 2, sy, 5, PAL.wtMid);
          g.hline(px0 + 11, sy, 5, PAL.wtMid);
        }

        // Precision plinth collar at deck level (y = 104..113)
        g.frameBox(px0 - 2, H - 10, pw + 4, 10, PAL.wtSoft, PAL.inkMid);
        g.hline(px0, H - 6, pw, PAL.wtShd);
        g.put(px0 + 2, H - 4, PAL.amMid);
        g.put(px0 + pw - 3, H - 4, PAL.cyMid);
      };
      drawPier(8, true);
      drawPier(W - 26, false);

      // Ultra-clean frosted translucent interior side glass fins (framing open central concourse)
      for (const gx of [26, W - 32]) {
        g.rect(gx, 29, 6, H - 30, '#e6f3fb99');
        g.vline(gx, 29, H - 30, PAL.glShd);
        g.vline(gx + 5, 29, H - 30, PAL.glShd);
        g.vline(gx + 1, 31, H - 34, '#ffffffaa');
        // Clean diagonal glass reflection glints
        g.line(gx + 1, 44, gx + 4, 41, '#ffffffcc');
        g.line(gx + 1, 78, gx + 4, 75, '#ffffffcc');
      }

      // Subtle architectural cross-bracing hairline bar right under lintel
      g.hline(32, 33, W - 64, PAL.wtMid);
      for (let tx = 40; tx <= W - 40; tx += 16) {
        g.vline(tx, 29, 4, PAL.wtShd);
      }
    }
  });
}

/* =========================================================================
   3. FLANKING CALIBRATED SIGNAL MONOLITHS (2x6 TILES = 38x114 PX)
   Slender vertical drafting pylons with measurement ticks & calm status LEDs.
   ========================================================================= */
function buildSideMonoliths() {
  const W = 2 * TILE; // 38
  const H = 6 * TILE; // 114
  const makeSide = (prefix, mirror) => {
    registerMultiTile({
      prefix,
      name: 'SECTOR SIGNAL PYLON',
      cols: 2,
      rows: 6,
      frames: 2,
      fps: 1.5,
      painter: (g, frame) => {
        const px0 = mirror ? 10 : 12;
        const pw = 16;
        // Main slender ceramic monolith tower (y = 14..113)
        g.frameBox(px0, 14, pw, H - 14, PAL.wtFace, PAL.inkMid);
        // Clean vertical recessed drafting groove + ruler ticks
        const rx = mirror ? px0 + 4 : px0 + pw - 5;
        g.vline(rx, 20, H - 28, PAL.wtShd);
        for (let ty = 24; ty < H - 16; ty += 6) {
          const tickLen = (ty % 18 === 0) ? 4 : 2;
          g.hline(mirror ? rx + 1 : rx - tickLen, ty, tickLen, PAL.inkMid);
        }
        // Apex glass beacon housing (y = 4..14)
        g.frameBox(px0 + 3, 4, pw - 6, 10, PAL.glHi, PAL.inkMid);
        g.rect(px0 + 5, 6, pw - 10, 6, frame === 0 ? PAL.cyHi : PAL.glSpec);
        g.hline(px0 + 6, 8, pw - 12, frame === 0 ? PAL.cyMid : PAL.cyHi);
        // Slender antenna pin on top
        g.vline(px0 + Math.floor(pw * 0.5), 0, 4, PAL.inkMid);
        g.put(px0 + Math.floor(pw * 0.5), 0, PAL.amMid);
        // Base plinth
        g.frameBox(px0 - 2, H - 8, pw + 4, 8, PAL.wtSoft, PAL.inkMid);
      }
    });
  };
  makeSide('__hub_monolith_w', false);
  makeSide('__hub_monolith_e', true);
}

/* =========================================================================
   4. SUSPENDED SCHEMATIC DISPLAY BOARD (5x3 TILES = 95x57 PX, 4 FRAMES)
   Clean white-and-graphite drafting monitor on the West Reference Mezzanine
   showing a softly rotating orthographic wireframe cube & live signal pulse.
   ========================================================================= */
function buildSchematicBoard() {
  const W = 5 * TILE; // 95
  const H = 3 * TILE; // 57
  registerMultiTile({
    prefix: '__hub_schematic_board',
    name: 'SCHEMATIC DISPLAY',
    cols: 5,
    rows: 3,
    frames: 4,
    fps: 2,
    painter: (g, frame) => {
      // Twin slender suspension struts anchoring display cleanly to mezzanine deck
      g.rect(14, 43, 3, 14, PAL.wtMid);
      g.vline(14, 43, 14, PAL.inkMid);
      g.vline(16, 43, 14, PAL.inkMid);
      g.rect(W - 17, 43, 3, 14, PAL.wtMid);
      g.vline(W - 17, 43, 14, PAL.inkMid);
      g.vline(W - 15, 43, 14, PAL.inkMid);
      g.hline(12, 56, 7, PAL.ink);
      g.hline(W - 19, 56, 7, PAL.ink);

      // Matte ceramic bezel & dark technical readout screen (x = 6..88, y = 4..44)
      g.frameBox(6, 4, W - 12, 40, PAL.wtFace, PAL.ink);
      g.rect(10, 8, W - 20, 32, '#1a212e');
      g.hline(10, 8, W - 20, '#2a3548');

      // Subtle internal drafting grid on dark screen
      for (let sx = 16; sx < W - 12; sx += 8) g.vline(sx, 9, 30, '#232c3d');
      for (let sy = 14; sy < 39; sy += 8) g.hline(11, sy, W - 22, '#232c3d');

      // Left side: Crisp animated isometric wireframe prism shifting calmly
      const cx = 27;
      const cy = 24;
      const shift = [0, 1, 2, 1][frame];
      g.rect(cx - 7, cy - 6, 11, 11, null);
      // Back square
      const bx0 = cx - 4 + shift, by0 = cy - 8;
      g.hline(bx0, by0, 10, PAL.cyShd);
      g.hline(bx0, by0 + 9, 10, PAL.cyShd);
      g.vline(bx0, by0, 10, PAL.cyShd);
      g.vline(bx0 + 9, by0, 10, PAL.cyShd);
      // Front square
      const fx0 = cx - 8, fy0 = cy - 4;
      g.hline(fx0, fy0, 10, PAL.cyHi);
      g.hline(fx0, fy0 + 9, 10, PAL.cyHi);
      g.vline(fx0, fy0, 10, PAL.cyHi);
      g.vline(fx0 + 9, fy0, 10, PAL.cyHi);
      // Connecting depth edges
      g.line(fx0, fy0, bx0, by0, PAL.cyMid);
      g.line(fx0 + 9, fy0, bx0 + 9, by0, PAL.cyMid);
      g.line(fx0, fy0 + 9, bx0, by0 + 9, PAL.cyMid);
      g.line(fx0 + 9, fy0 + 9, bx0 + 9, by0 + 9, PAL.cyMid);
      g.put(fx0 + 4, fy0 + 4, PAL.amMid);

      // Right side: Minimalist documentation schematic bars & live signal trace
      g.hline(46, 13, 30, PAL.wtMid);
      g.hline(46, 17, 22, PAL.wtShd);
      g.hline(46, 20, 26, PAL.wtShd);
      g.hline(46, 23, 16, PAL.wtShd);
      // Animated calm oscilloscope pulse bar at bottom right
      for (let i = 0; i < 14; i++) {
        const bx = 46 + i * 2;
        const bh = 2 + Math.round((Math.sin((i + frame * 3) * 0.65) * 0.5 + 0.5) * 6);
        g.vline(bx, 36 - bh, bh, i === (frame * 3 + 4) % 14 ? PAL.amMid : PAL.cyMid);
      }
      // Corner status LEDs on bezel
      g.put(10, 41, PAL.mtMid);
      g.put(13, 41, frame % 2 === 0 ? PAL.amMid : PAL.wtShd);
    }
  });
}

/* =========================================================================
   5. FAR-WEST DEPARTURE GATE BULKHEAD (5x5 TILES = 95x95 PX, 4 FRAMES)
   Monumental clean white-and-aluminum departure arch framing the Home Portal
   with calm animated directional transit chevrons.
   ========================================================================= */
function buildDepartureArch() {
  const W = 5 * TILE; // 95
  const H = 5 * TILE; // 95
  registerMultiTile({
    prefix: '__hub_departure_arch',
    name: 'DEPARTURE GATE ARCH',
    cols: 5,
    rows: 5,
    frames: 4,
    fps: 3,
    painter: (g, frame) => {
      // Top cantilevered transit header (x = 4..90, y = 6..26)
      g.frameBox(4, 6, W - 8, 20, PAL.wtFace, PAL.ink);
      // Dark status display strip with gently cycling departure chevrons (< < <)
      g.rect(12, 11, W - 24, 10, PAL.ink);
      for (let i = 0; i < 6; i++) {
        const cx = 20 + i * 11;
        const lit = ((5 - i + frame) % 4) === 0;
        const col = lit ? PAL.cyHi : ((((5 - i + frame) % 4) === 1) ? PAL.cyShd : '#323d4f');
        g.put(cx, 16, col);
        g.put(cx + 1, 15, col);
        g.put(cx + 1, 17, col);
        g.put(cx + 2, 14, col);
        g.put(cx + 2, 18, col);
      }
      // Amber active gate indicator on right end of header
      g.rect(W - 18, 14, 3, 4, frame % 2 === 0 ? PAL.amMid : PAL.amHi);

      // Left & right monolithic bulkhead columns (x = 10..23 and x = W-24..W-11, y = 26..94)
      for (const px0 of [10, W - 24]) {
        g.frameBox(px0, 26, 14, H - 26, PAL.wtFace, PAL.inkMid);
        g.rect(px0 + 5, 32, 4, H - 42, PAL.glHi);
        g.vline(px0 + 5, 32, H - 42, PAL.wtShd);
        g.vline(px0 + 8, 32, H - 42, PAL.glMid);
        g.frameBox(px0 - 2, H - 8, 18, 8, PAL.wtSoft, PAL.inkMid);
      }

      // Recessed frosted-white inner surround directly behind the 29x29 portal door
      g.rect(24, 26, W - 48, 8, PAL.wtSoft);
      g.hline(24, 33, W - 48, PAL.wtShd);
      g.hline(26, 30, W - 52, PAL.cyMid);
    }
  });
}

/* =========================================================================
   6. EAST MINIMALIST KINETIC RING SCULPTURE (4x3 TILES = 76x57 PX, 4 FRAMES)
   Serene geometric museum installation suspended in the East Concourse:
   an oscillating translucent cyan-and-white diamond ring above a matte plinth.
   ========================================================================= */
function buildKineticSculpture() {
  const W = 4 * TILE; // 76
  const H = 3 * TILE; // 57
  registerMultiTile({
    prefix: '__hub_kinetic_ring',
    name: 'KINETIC RING MONOLITH',
    cols: 4,
    rows: 3,
    frames: 4,
    fps: 2.5,
    painter: (g, frame) => {
      const cx = Math.floor(W * 0.5); // 38
      // Stepped matte-white gallery plinth grounded flush at y = 56
      g.frameBox(12, 48, W - 24, 9, PAL.wtFace, PAL.inkMid);
      g.frameBox(20, 42, W - 40, 6, PAL.wtSoft, PAL.inkMid);
      // Recessed cyan light well on top of plinth
      g.hline(24, 42, W - 48, PAL.cyMid);
      g.hline(28, 42, W - 56, PAL.cySpec);

      // Subtle vertical projection beam
      for (let y = 14; y < 42; y++) {
        if ((y + frame) % 2 === 0) g.put(cx, y, '#9ee5fc66');
      }

      // Gently hovering outer geometric diamond frame (oscillates 1-2px calmly)
      const bob = [0, -1, -2, -1][frame];
      const ry = 24 + bob;
      const rOuter = 13;
      for (let i = 0; i <= rOuter; i++) {
        const j = rOuter - i;
        g.put(cx - i, ry - j, PAL.inkMid);
        g.put(cx + i, ry - j, PAL.inkMid);
        g.put(cx - i, ry + j, PAL.inkMid);
        g.put(cx + i, ry + j, PAL.inkMid);
        if (i > 0 && j > 0) {
          g.put(cx - i + 1, ry - j, PAL.wtPure);
          g.put(cx + i - 1, ry + j, PAL.wtMid);
        }
      }

      // Inner rotating cyan harmonic ring / floating core cube
      const rIn = [7, 5, 3, 5][frame];
      for (let dy = -6; dy <= 6; dy++) {
        const nx = Math.round(rIn * Math.sqrt(Math.max(0, 1 - (dy / 6) * (dy / 6))));
        g.put(cx - nx, ry + dy, PAL.cyMid);
        g.put(cx + nx, ry + dy, PAL.cyMid);
      }
      g.rect(cx - 2, ry - 2, 5, 5, PAL.wtPure);
      g.hline(cx - 2, ry - 2, 5, PAL.cyHi);
      g.hline(cx - 2, ry + 2, 5, PAL.cyShd);
      g.put(cx, ry, frame % 2 === 0 ? PAL.amMid : PAL.cyMid);
    }
  });
}

/* =========================================================================
   7. FROSTED-GLASS ACOUSTIC STUDIO PAVILION (7x5 TILES = 133x95 PX, 4 FRAMES)
   Clean architectural glass-and-aluminum sound pavilion housing the Studio
   Grand Piano & Crystal Synth Console, with overhead ceiling baffles and a
   calm ambient waveform strip.
   ========================================================================= */
function buildAcousticPavilion() {
  const W = 7 * TILE; // 133
  const H = 5 * TILE; // 95
  registerMultiTile({
    prefix: '__hub_acoustic_pavilion',
    name: 'ACOUSTIC STUDIO PAVILION',
    cols: 7,
    rows: 5,
    frames: 4,
    fps: 3,
    painter: (g, frame) => {
      // Overhead acoustic canopy slab (x = 4..128, y = 8..24)
      g.frameBox(4, 8, W - 8, 16, PAL.wtFace, PAL.ink);
      // Angled acoustic sound-baffle ceiling fins underneath canopy (y = 24..28)
      for (let bx = 18; bx <= W - 22; bx += 10) {
        g.rect(bx, 24, 6, 4, PAL.wtSoft);
        g.hline(bx, 27, 6, PAL.wtShd);
        g.vline(bx, 24, 4, PAL.wtPure);
      }

      // Recessed dark acoustic telemetry waveform display along header (x = 18..114, y = 12..19)
      g.rect(18, 12, W - 36, 8, PAL.ink);
      for (let x = 22; x < W - 22; x += 3) {
        const amp = 1 + Math.round((Math.sin((x * 0.14) + frame * 1.57) * 0.5 + 0.5) * 4);
        const midY = 16;
        g.vline(x, midY - Math.floor(amp * 0.5), amp, x % 12 === 1 ? PAL.amMid : PAL.cyHi);
      }

      // Translucent frosted glass back-wall bay between columns (x = 16..116, y = 28..94)
      g.rect(16, 28, W - 32, H - 28, '#eaf5fc55');
      // Crisp thin aluminum vertical mullion dividers
      for (const mx of [41, 66, 91]) {
        g.vline(mx, 28, H - 28, '#a5b2c4aa');
        g.vline(mx + 1, 28, H - 28, '#ffffffbb');
      }
      // Subtle horizontal acoustic glass transom & clean diagonal reflections
      g.hline(16, 48, W - 32, '#c8e3f4aa');
      g.line(22, 42, 34, 30, '#ffffffaa');
      g.line(74, 44, 86, 32, '#ffffffaa');
      g.line(98, 66, 112, 52, '#ffffff88');

      // Left & Right structural aluminum pavilion columns (x = 6..15 and W-16..W-7, y = 24..94)
      for (const px0 of [6, W - 16]) {
        g.frameBox(px0, 24, 10, H - 24, PAL.wtFace, PAL.inkMid);
        g.vline(px0 + 4, 30, H - 36, PAL.wtMid);
        g.vline(px0 + 5, 30, H - 36, PAL.wtPure);
        g.frameBox(px0 - 1, H - 6, 12, 6, PAL.wtSoft, PAL.inkMid);
      }
    }
  });
}

/* =========================================================================
   8. FAR-EAST HORIZON BEACON MONOLITH (3x4 TILES = 57x76 PX, 2 FRAMES)
   Slender white-and-glass observation obelisk looking out over the endless
   blank drafting void on the East Observation Deck.
   ========================================================================= */
function buildHorizonMonolith() {
  const W = 3 * TILE; // 57
  const H = 4 * TILE; // 76
  registerMultiTile({
    prefix: '__hub_horizon_monolith',
    name: 'HORIZON OBSERVATION MONOLITH',
    cols: 3,
    rows: 4,
    frames: 2,
    fps: 1.4,
    painter: (g, frame) => {
      const cx = Math.floor(W * 0.5); // 28
      // Stepped clean ceramic observation plinth (y = 66..75)
      g.frameBox(12, 68, W - 24, 8, PAL.wtFace, PAL.inkMid);
      g.frameBox(18, 62, W - 36, 6, PAL.wtSoft, PAL.inkMid);
      // Tall tapered white monolith shaft (y = 14..62)
      g.frameBox(cx - 6, 16, 13, 46, PAL.wtFace, PAL.inkMid);
      // Central glass core channel
      g.rect(cx - 2, 20, 5, 38, PAL.glHi);
      g.vline(cx - 2, 20, 38, PAL.wtShd);
      g.vline(cx + 2, 20, 38, PAL.glMid);
      g.vline(cx, 22, 34, frame === 0 ? PAL.cyMid : PAL.cyHi);
      // Calibrated side measurement brackets
      for (let y = 24; y <= 54; y += 10) {
        g.hline(cx - 9, y, 3, PAL.inkMid);
        g.hline(cx + 7, y, 3, PAL.inkMid);
      }
      // Floating geometric apex beacon crystal
      g.frameBox(cx - 4, 6, 9, 8, PAL.wtPure, PAL.ink);
      g.rect(cx - 2, 8, 5, 4, frame === 0 ? PAL.amMid : PAL.amHi);
      g.put(cx, 9, PAL.amSpec);
      g.vline(cx, 1, 5, PAL.inkMid);
    }
  });
}

/* =========================================================================
   9. INFINITE BLANK-SLATE VOID PARALLAX SCENERY (240x120 PX, 3 LAYERS)
   Serene, strangely calming architectural geometry receding into endless
   drafting-white space: distant pale monoliths, floating suspended lintels,
   hairline horizon transit rails, and sparse quiet telemetry pips.
   ========================================================================= */
function buildHubSceneryLayers() {
  const W = SCENERY_W; // 240
  const H = SCENERY_H; // 120

  // LAYER 1 (FAR VOID HORIZON & MONOLITHS — depth 0.08)
  const farPx = makeRectPixels(W, H, g => {
    // Distant serene horizon datum line
    g.hline(0, 82, W, '#cfd8e6');
    g.hline(0, 83, W, '#dfe6f0');
    // Subtle pale far horizon mist band below datum
    for (let y = 84; y < H; y++) {
      const t = (y - 84) / (H - 84);
      g.hline(0, y, W, t < 0.45 ? '#e8edf588' : '#e1e8f2aa');
    }

    // Distant colossal white-gray architectural monoliths & empty portal frames
    const drawFarMonolith = (x, topY, bw, bh, hasSlit) => {
      g.rect(x, topY, bw, bh, PAL.vdFar);
      g.vline(x, topY, bh, '#f7f9fc');
      g.vline(x + bw - 1, topY, bh, PAL.vdMid);
      g.hline(x, topY, bw, PAL.vdMid);
      if (hasSlit && bw >= 10) {
        g.rect(x + Math.floor(bw * 0.5) - 1, topY + 6, 2, bh - 12, '#f2f5f9');
      }
    };
    drawFarMonolith(18, 36, 16, 46, true);
    drawFarMonolith(38, 52, 10, 30, false);
    drawFarMonolith(104, 28, 22, 54, true);
    drawFarMonolith(132, 46, 12, 36, false);
    drawFarMonolith(186, 40, 18, 42, true);
    drawFarMonolith(210, 56, 12, 26, false);

    // Ultra-slender suspended horizon sky-rail linking distant monoliths
    g.hline(0, 58, W, '#d5deeb99');
    for (let tx = 12; tx < W; tx += 48) {
      g.vline(tx, 54, 9, '#c7d2e3');
      g.put(tx, 53, '#72bce399');
    }
  });

  // LAYER 2 (MID SUSPENDED PORTAL FRAMES & COORDINATE PYLONS — depth 0.22)
  const midPx = makeRectPixels(W, H, g => {
    // Distant empty minimalist open arch frames suspended in the white space
    const drawVoidFrame = (x, topY, fw, fh, accent) => {
      g.rect(x, topY, fw, 4, PAL.vdMid);
      g.hline(x, topY, fw, '#ffffff');
      g.hline(x, topY + 3, fw, PAL.vdLine);
      // Left & right legs
      g.rect(x, topY + 4, 4, fh, PAL.vdMid);
      g.rect(x + fw - 4, topY + 4, 4, fh, PAL.vdMid);
      g.vline(x, topY + 4, fh, '#f8fafd');
      g.vline(x + fw - 1, topY + 4, fh, PAL.vdLine);
      // Tiny calm telemetry indicator dot on top lintel
      g.put(x + Math.floor(fw * 0.5), topY + 1, accent);
    };
    drawVoidFrame(34, 42, 42, 58, '#42b2e6aa');
    drawVoidFrame(148, 34, 52, 66, '#f28c38aa');

    // Suspended horizontal transit rail + tiny coordinate calibration crosses
    g.hline(0, 74, W, '#c9d4e488');
    for (let cx = 20; cx < W; cx += 60) {
      g.hline(cx - 2, 24, 5, '#c0ccde88');
      g.vline(cx, 22, 5, '#c0ccde88');
    }
  });

  // LAYER 3 (NEAR FLOATING VERTICAL DRAFTING GUIDES & GLASS LINTELS — depth 0.38)
  const nearPx = makeRectPixels(W, H, g => {
    // Crisp suspended vertical plumb-lines & floating white minimalist decks below
    const drawFloatingPylon = (x, topY, h) => {
      g.vline(x, topY, h, '#b8c5d8aa');
      g.vline(x + 1, topY, h, '#ffffffbb');
      for (let ty = topY + 8; ty < topY + h - 4; ty += 12) {
        g.hline(x - 2, ty, 5, '#a8b7ccaa');
      }
      g.rect(x - 3, topY - 2, 7, 3, PAL.vdNear);
      g.hline(x - 3, topY - 2, 7, '#ffffff');
      g.put(x, topY - 1, '#42b2e6cc');
    };
    drawFloatingPylon(58, 22, 86);
    drawFloatingPylon(178, 16, 92);

    // Distant floating translucent glass slab platforms suspended cleanly below concourse
    const drawSubDeck = (x, y, sw) => {
      g.rect(x, y, sw, 4, '#d9e3f0bb');
      g.hline(x, y, sw, '#ffffffdd');
      g.hline(x, y + 3, sw, '#a8b7ccaa');
      g.rect(x + 4, y + 4, sw - 8, 3, '#cbd6e688');
    };
    drawSubDeck(14, 96, 36);
    drawSubDeck(102, 102, 44);
    drawSubDeck(196, 94, 34);
  });

  return [
    {
      id: '__hub_scenery_far__',
      name: 'BLANK HORIZON MONOLITHS',
      w: W,
      h: H,
      depth: 0.08,
      yOffset: -4,
      opacity: 90,
      atmoTint: 16,
      tileX: true,
      drift: 'NONE',
      autoScale: true,
      bottomFade: true,
      visible: true,
      pixels: farPx
    },
    {
      id: '__hub_scenery_mid__',
      name: 'VOID TRANSIT FRAMES',
      w: W,
      h: H,
      depth: 0.22,
      yOffset: 6,
      opacity: 84,
      atmoTint: 12,
      tileX: true,
      drift: 'NONE',
      autoScale: true,
      bottomFade: true,
      visible: true,
      pixels: midPx
    },
    {
      id: '__hub_scenery_near__',
      name: 'SUSPENDED DRAFTING GUIDES',
      w: W,
      h: H,
      depth: 0.38,
      yOffset: 14,
      opacity: 78,
      atmoTint: 8,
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
   10. INDIVIDUAL ARCHITECTURAL TILES, PROPS, INSTRUMENTS & KIOSKS
   ========================================================================= */
function buildHubSpritesOnce() {
  if (builtinHubSprites.size > 0) return;

  // Build all multi-tile architectural monuments first
  buildLogoMonument();
  buildConcourseArch();
  buildSideMonoliths();
  buildSchematicBoard();
  buildDepartureArch();
  buildKineticSculpture();
  buildAcousticPavilion();
  buildHorizonMonolith();

  // --- DECK & CANTILEVERED TRUSS TILES ---

  // 1a. Matte Ceramic White Concourse Deck Slab (crisp 1px graphite top walkline + subtle panel bevel)
  registerHubSprite({
    id: '__hub_deck__',
    name: 'CERAMIC DECK SLAB',
    type: 'SOLID',
    subType: 'SOLID',
    surfaceSound: 'STONE',
    fxColors: { main: PAL.wtFace, light: PAL.wtPure, secondary: PAL.wtMid },
    pixels: makePixels(TILE, g => {
      g.rect(0, 0, TILE, TILE, PAL.wtFace);
      // Crisp 1px graphite walking-plane top line + pure white bevel rim
      g.hline(0, 0, TILE, PAL.ink);
      g.hline(0, 1, TILE, PAL.wtPure);
      g.hline(0, 2, TILE, PAL.wtFace);
      // Recessed subtle panel seam band
      g.hline(0, 5, TILE, PAL.wtSoft);
      g.hline(0, 6, TILE, PAL.wtMid);
      // Clean structural lower face & bottom trim
      g.rect(0, 7, TILE, 10, PAL.wtSoft);
      g.hline(0, 7, TILE, PAL.wtPure);
      g.vline(0, 7, 10, PAL.wtMid);
      g.vline(18, 7, 10, PAL.wtMid);
      // Recessed screw / anchor micro-pins
      g.put(3, 11, PAL.wtShd);
      g.put(15, 11, PAL.wtShd);
      g.hline(0, 17, TILE, PAL.wtShd);
      g.hline(0, 18, TILE, PAL.inkMid);
    })
  });

  // 1b. Calibrated Deck Expansion Joint (periodic rhythm slab with subtle telemetry accent!)
  registerHubSprite({
    id: '__hub_deck_seam__',
    name: 'CALIBRATED DECK JOINT',
    type: 'SOLID',
    subType: 'SOLID',
    surfaceSound: 'METAL',
    fxColors: { main: PAL.wtSoft, light: PAL.cyHi, secondary: PAL.amMid },
    pixels: makePixels(TILE, g => {
      g.rect(0, 0, TILE, TILE, PAL.wtSoft);
      g.hline(0, 0, TILE, PAL.ink);
      g.hline(0, 1, TILE, PAL.wtPure);
      // Embedded brushed-graphite expansion channel
      g.rect(4, 2, 11, 3, PAL.inkMid);
      g.hline(5, 3, 9, PAL.cyMid);
      g.hline(7, 3, 5, PAL.cyHi);
      g.hline(0, 6, TILE, PAL.wtMid);
      g.rect(0, 7, TILE, 10, PAL.wtSoft);
      g.vline(9, 7, 10, PAL.wtMid);
      g.put(3, 11, PAL.inkMid);
      g.put(15, 11, PAL.inkMid);
      g.hline(0, 17, TILE, PAL.wtShd);
      g.hline(0, 18, TILE, PAL.inkMid);
    })
  });

  // 1c. Acoustic Studio Raised Stage Slab (clean slate-white acoustic deck)
  registerHubSprite({
    id: '__hub_studio_deck__',
    name: 'ACOUSTIC STUDIO DECK',
    type: 'SOLID',
    subType: 'ONE-WAY',
    surfaceSound: 'WOOD',
    fxColors: { main: PAL.wtSoft, light: PAL.wtPure, secondary: PAL.inkMid },
    pixels: makePixels(TILE, g => {
      g.rect(0, 0, TILE, 7, PAL.wtFace);
      g.hline(0, 0, TILE, PAL.ink);
      g.hline(0, 1, TILE, PAL.wtPure);
      g.hline(0, 4, TILE, PAL.wtMid);
      g.hline(0, 5, TILE, PAL.wtShd);
      g.hline(0, 6, TILE, PAL.inkMid);
      // Clean brushed aluminum studio risers
      g.rect(2, 7, 2, 12, PAL.wtMid);
      g.vline(2, 7, 12, PAL.inkMid);
      g.rect(15, 7, 2, 12, PAL.wtMid);
      g.vline(16, 7, 12, PAL.inkMid);
    })
  });

  // 1d. Frosted Glass Mezzanine Platform (ONE-WAY — jump cleanly through from below!)
  registerHubSprite({
    id: '__hub_glass_deck__',
    name: 'FROSTED GLASS MEZZANINE',
    type: 'SOLID',
    subType: 'ONE-WAY',
    surfaceSound: 'GLASS',
    fxColors: { main: PAL.glMid, light: PAL.wtPure, secondary: PAL.cyHi },
    pixels: makePixels(TILE, g => {
      g.hline(0, 0, TILE, PAL.inkMid);
      g.hline(0, 1, TILE, PAL.wtPure);
      g.rect(0, 2, TILE, 4, PAL.glHi);
      g.hline(0, 4, TILE, PAL.glMid);
      g.hline(0, 5, TILE, PAL.glShd);
      g.hline(0, 6, TILE, PAL.inkMid);
      // Minimalist diagonal glass specular ticks
      g.put(4, 2, PAL.wtPure);
      g.put(5, 3, PAL.wtPure);
      g.put(13, 2, PAL.wtPure);
      g.put(14, 3, PAL.wtPure);
      // Slender anodized aluminum support bracket tabs
      g.rect(0, 7, 2, 2, PAL.wtShd);
      g.rect(17, 7, 2, 2, PAL.wtShd);
    })
  });

  // 1e. Cantilevered Underside Structural Truss Tiles (tapered clean architecture, ZERO dirt cliffs!)
  registerHubSprite({
    id: '__hub_truss_bay__',
    name: 'CANTILEVERED TRUSS BAY',
    type: 'SOLID',
    subType: 'SOLID',
    surfaceSound: 'METAL',
    pixels: makePixels(TILE, g => {
      g.rect(0, 0, TILE, TILE, PAL.wtSoft);
      g.hline(0, 0, TILE, PAL.wtShd);
      g.hline(0, 18, TILE, PAL.inkMid);
      // Recessed diagonal X-brace shadow bay
      g.rect(2, 3, 15, 12, PAL.wtMid);
      g.line(2, 3, 16, 14, PAL.wtShd);
      g.line(16, 3, 2, 14, PAL.wtShd);
      g.hline(2, 3, 15, PAL.wtDeep);
      g.hline(2, 14, 15, PAL.wtPure);
    })
  });

  registerHubSprite({
    id: '__hub_truss_core__',
    name: 'STRUCTURAL BULKHEAD',
    type: 'SOLID',
    subType: 'SOLID',
    surfaceSound: 'METAL',
    pixels: makePixels(TILE, g => {
      g.rect(0, 0, TILE, TILE, PAL.wtSoft);
      g.hline(0, 0, TILE, PAL.wtMid);
      g.hline(0, 18, TILE, PAL.wtShd);
      g.vline(0, 0, TILE, PAL.wtMid);
      g.vline(18, 0, TILE, PAL.wtMid);
      g.rect(4, 5, 11, 9, PAL.wtFace);
      g.hline(4, 5, 11, PAL.wtPure);
      g.hline(4, 13, 11, PAL.wtMid);
      g.put(9, 9, PAL.wtShd);
    })
  });

  // Left-tapering cantilevered bevel underside (BACK — clean 45° architectural chamfer!)
  registerHubSprite({
    id: '__hub_truss_l__',
    name: 'CANTILEVER BEVEL LEFT',
    type: 'BACK',
    subType: 'BACK',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, g => {
      for (let y = 0; y < TILE; y++) {
        const x0 = y;
        for (let x = x0; x < TILE; x++) {
          if (x === x0) g.put(x, y, PAL.inkMid);
          else if (x === x0 + 1) g.put(x, y, PAL.wtShd);
          else g.put(x, y, y < 3 ? PAL.wtMid : PAL.wtSoft);
        }
      }
      g.hline(0, 0, TILE, PAL.wtShd);
    })
  });

  // Right-tapering cantilevered bevel underside (BACK)
  registerHubSprite({
    id: '__hub_truss_r__',
    name: 'CANTILEVER BEVEL RIGHT',
    type: 'BACK',
    subType: 'BACK',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, g => {
      for (let y = 0; y < TILE; y++) {
        const x1 = TILE - 1 - y;
        for (let x = 0; x <= x1; x++) {
          if (x === x1) g.put(x, y, PAL.inkMid);
          else if (x === x1 - 1) g.put(x, y, PAL.wtShd);
          else g.put(x, y, y < 3 ? PAL.wtMid : PAL.wtSoft);
        }
      }
      g.hline(0, 0, TILE, PAL.wtShd);
    })
  });

  // Minimalist hanging vertical antenna / telemetry plumb-line beneath deck
  registerHubSprite({
    id: '__hub_under_antenna__',
    name: 'UNDERSIDE TELEMETRY PROBE',
    type: 'BACK',
    subType: 'BACK',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, g => {
      g.rect(7, 0, 5, 3, PAL.wtMid);
      g.hline(7, 0, 5, PAL.inkMid);
      g.vline(9, 3, 12, PAL.wtShd);
      g.put(9, 15, PAL.cyMid);
      g.put(9, 16, PAL.cyHi);
    })
  });

  // --- CALIBRATION MECHANICS (WEST REFERENCE BAY) ---

  // 2. Calibrated Kinetic Bounce Plate (BOUNCY)
  registerHubSprite({
    id: '__hub_bounce_pad__',
    name: 'KINETIC LAUNCH PLATE',
    type: 'BOUNCY',
    subType: 'BOUNCY',
    surfaceSound: 'SPRING',
    fxColors: { main: PAL.mtMid, light: PAL.mtHi, secondary: PAL.wtFace },
    pixels: makePixels(TILE, g => {
      // Base recessed ceramic housing
      g.rect(0, 0, TILE, TILE, PAL.wtSoft);
      g.hline(0, 0, TILE, PAL.ink);
      g.hline(0, 18, TILE, PAL.inkMid);
      // Glowing calibrated mint-emerald spring pad top
      g.rect(1, 1, 17, 4, PAL.mtMid);
      g.hline(2, 1, 15, PAL.mtHi);
      g.hline(1, 5, 17, PAL.ink);
      // Upward calibration chevron symbol on side panel
      g.rect(2, 7, 15, 9, PAL.ink);
      g.put(9, 9, PAL.mtHi);
      g.put(8, 10, PAL.mtMid);
      g.put(10, 10, PAL.mtMid);
      g.put(7, 11, PAL.mtMid);
      g.put(11, 11, PAL.mtMid);
      g.hline(5, 14, 9, PAL.mtShd);
    })
  });

  // 3. Low-Friction Frosted Glass Glide Strip (SLIDEY)
  registerHubSprite({
    id: '__hub_slide_pad__',
    name: 'LOW-FRICTION GLIDE STRIP',
    type: 'SLIDEY',
    subType: 'SLIDEY',
    surfaceSound: 'ICE',
    fxColors: { main: PAL.glMid, light: PAL.wtPure, secondary: PAL.cyHi },
    pixels: makePixels(TILE, g => {
      g.rect(0, 0, TILE, TILE, PAL.glHi);
      g.hline(0, 0, TILE, PAL.inkMid);
      g.hline(0, 1, TILE, PAL.wtPure);
      g.hline(0, 2, TILE, PAL.cyHi);
      g.rect(0, 3, TILE, 14, PAL.glMid);
      // Crisp glass sheen diagonals
      g.line(2, 14, 12, 4, PAL.wtPure);
      g.line(9, 15, 16, 8, PAL.glHi);
      g.hline(0, 17, TILE, PAL.glShd);
      g.hline(0, 18, TILE, PAL.inkMid);
    })
  });

  // 4. Anodized Aluminum Climbing Rail (CLIMBABLE)
  registerHubSprite({
    id: '__hub_ladder__',
    name: 'ALUMINUM CLIMB RAIL',
    type: 'CLIMBABLE',
    subType: 'CLIMBABLE',
    surfaceSound: 'METAL',
    fxColors: { main: PAL.wtMid, light: PAL.wtPure, secondary: PAL.inkMid },
    pixels: makePixels(TILE, g => {
      // Twin crisp vertical aluminum rails
      g.rect(3, 0, 2, TILE, PAL.wtMid);
      g.vline(3, 0, TILE, PAL.inkMid);
      g.vline(4, 0, TILE, PAL.wtPure);
      g.rect(14, 0, 2, TILE, PAL.wtMid);
      g.vline(14, 0, TILE, PAL.wtPure);
      g.vline(15, 0, TILE, PAL.inkMid);
      // Clean precision rungs every 5px
      for (const ry of [2, 7, 12, 17]) {
        g.hline(5, ry, 9, PAL.inkMid);
        g.hline(5, ry - 1, 9, PAL.wtFace);
      }
    })
  });

  // --- FURNITURE, LIGHT BOLLARDS & REFLECTION BASIN ---

  // 5. Minimalist Ceramic & Steel Gallery Bench (SIT)
  registerHubSprite({
    id: '__hub_bench__',
    name: 'TERMINAL GALLERY BENCH',
    type: 'BACK',
    subType: 'BACK',
    poseAction: 'SIT',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, g => {
      // Clean cantilevered matte-graphite steel legs
      g.rect(3, 13, 2, 6, PAL.inkMid);
      g.rect(14, 13, 2, 6, PAL.inkMid);
      g.hline(2, 18, 4, PAL.ink);
      g.hline(13, 18, 4, PAL.ink);
      // Sleek matte-white ceramic slab seat (y = 10..13)
      g.rect(1, 10, 17, 4, PAL.wtFace);
      g.hline(1, 10, 17, PAL.ink);
      g.hline(2, 11, 15, PAL.wtPure);
      g.hline(1, 13, 17, PAL.inkMid);
      g.vline(1, 10, 4, PAL.ink);
      g.vline(17, 10, 4, PAL.ink);
      // Subtle cyan locator pip on front fascia
      g.hline(8, 12, 3, PAL.cyMid);
    })
  });

  // 6. Minimalist Architectural Rest Pod / Daybed (THING, LAY — rests character 4px above floor!)
  registerHubSprite({
    id: '__hub_rest_pod__',
    name: 'TERMINAL REST POD',
    type: 'THING',
    subType: 'BEHIND',
    poseAction: 'LAY',
    thingOpts: { ...defaultThingOpts() },
    pixels: makePixels(TILE, g => {
      // Low brushed-steel legs grounded cleanly at y = 16..18
      g.rect(2, 16, 2, 3, PAL.inkMid);
      g.rect(15, 16, 2, 3, PAL.inkMid);
      g.hline(1, 18, 4, PAL.ink);
      g.hline(14, 18, 4, PAL.ink);
      // Sleek white ceramic daybed chassis (y = 13..16)
      g.rect(1, 13, 17, 4, PAL.wtFace);
      g.hline(1, 13, 17, PAL.inkMid);
      g.hline(1, 16, 17, PAL.ink);
      g.vline(1, 13, 4, PAL.inkMid);
      g.vline(17, 13, 4, PAL.inkMid);
      // Soft cool-frost cushion pad + sculpted headrest pillow (y = 11..14)
      g.rect(2, 12, 15, 2, PAL.glHi);
      g.hline(2, 12, 15, PAL.wtPure);
      g.rect(2, 10, 5, 3, PAL.wtPure);
      g.hline(2, 10, 5, PAL.wtShd);
      g.vline(2, 10, 3, PAL.wtShd);
      g.hline(8, 14, 3, PAL.cyMid);
    })
  });

  // 7. Minimalist Floor Signal Bollard (LIGHT · LIGHT GLOW — clean subtle beacon)
  const bollardGlow = makeRadialGlowPixels(19, 15, [
    [4.0, '#9ee5fc48'],
    [9.0, '#42b2e622'],
    [15.0, '#42b2e608']
  ]);
  registerHubSprite({
    id: '__hub_pylon__',
    name: 'SIGNAL BOLLARD',
    type: 'LIGHT',
    subType: 'LIGHT GLOW',
    lightColor: '#42b2e6',
    lightOpts: { ...defaultLightOpts(), glowBehavior: 'STEADY', glowStyle: 'ADDITIVE GLOW' },
    glowPixels: bollardGlow,
    glowHaloRgb: { r: 66, g: 178, b: 230 },
    pixels: makePixels(TILE, g => {
      // Weighted graphite foot plate
      g.rect(6, 16, 7, 3, PAL.inkMid);
      g.hline(5, 18, 9, PAL.ink);
      // Slender matte-white aluminum body
      g.rect(7, 6, 5, 10, PAL.wtFace);
      g.vline(7, 6, 10, PAL.inkMid);
      g.vline(11, 6, 10, PAL.inkMid);
      g.vline(8, 6, 10, PAL.wtPure);
      // Clean glowing frosted cyan optical lens cap
      g.rect(7, 3, 5, 3, PAL.cyHi);
      g.hline(7, 2, 5, PAL.ink);
      g.hline(8, 4, 3, PAL.wtPure);
      g.hline(7, 6, 5, PAL.inkMid);
    })
  });

  // 8. Crystal-Clear Breathable Reflection Basin Water (LIQUID)
  registerHubSprite({
    id: '__hub_water__',
    name: 'REFLECTION BASIN WATER',
    type: 'LIQUID',
    subType: 'WATER',
    liquidOpts: { ...defaultLiquidOpts(), breathable: true, opacity: 64 },
    fxColors: { main: PAL.cyMid, light: PAL.cySpec, secondary: PAL.cyHi },
    pixels: makePixels(TILE, g => {
      g.rect(0, 0, TILE, TILE, '#7dd3f5aa');
      g.hline(0, 0, TILE, PAL.wtPure);
      g.hline(0, 1, TILE, PAL.cyHi);
      g.hline(3, 5, 6, '#ffffff88');
      g.hline(11, 10, 5, '#ffffff66');
      g.hline(4, 15, 7, '#42b2e688');
    })
  });

  // 9. Minimalist Frosted Glass Balustrade Rail behind Reflection Basin
  registerHubSprite({
    id: '__hub_glass_rail__',
    name: 'GLASS BALUSTRADE',
    type: 'BACK',
    subType: 'BACK',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, g => {
      // Sleek matte-graphite top handrail + thin glass infill
      g.hline(0, 9, TILE, PAL.inkMid);
      g.hline(0, 10, TILE, PAL.wtPure);
      g.rect(0, 11, TILE, 7, '#d8eef977');
      g.line(4, 16, 9, 11, '#ffffffaa');
      g.hline(0, 18, TILE, PAL.wtShd);
      // Slender vertical stanchion post
      g.vline(9, 9, 10, PAL.inkMid);
      g.vline(10, 10, 9, PAL.wtPure);
    })
  });

  // 10. Floating White Stepping Slab over Basin (ONE-WAY)
  registerHubSprite({
    id: '__hub_step_slab__',
    name: 'BASIN STEPPING SLAB',
    type: 'SOLID',
    subType: 'ONE-WAY',
    surfaceSound: 'STONE',
    pixels: makePixels(TILE, g => {
      g.rect(2, 13, 15, 5, PAL.wtFace);
      g.hline(2, 13, 15, PAL.ink);
      g.hline(3, 14, 13, PAL.wtPure);
      g.hline(2, 17, 15, PAL.inkMid);
      g.vline(2, 13, 5, PAL.ink);
      g.vline(16, 13, 5, PAL.ink);
      g.hline(6, 16, 7, PAL.cyMid);
    })
  });

  // --- LIVE PLAYABLE STUDIO INSTRUMENTS (EAST ACOUSTIC STUDIO) ---

  // 11. Matte-White & Graphite Modern Studio Grand Piano (29x29 INSTRUMENT!)
  registerHubSprite({
    id: '__hub_piano__',
    name: 'STUDIO WHITE GRAND PIANO',
    type: 'INSTRUMENT',
    subType: 'PLAYABLE',
    size: 29,
    instrumentOpts: { ...defaultInstrumentOpts(), voice: 'FELT_PIANO', baseOctave: 4 },
    fxColors: { main: PAL.wtFace, light: PAL.wtPure, secondary: PAL.ink },
    pixels: makePixels(29, g => {
      // Sleek raised white lacquer acoustic lid (angled cleanly up-right)
      for (let i = 0; i <= 16; i++) {
        const lx = 3 + i;
        const ly = Math.round(13 - i * 0.50);
        g.vline(lx, ly, 3, PAL.wtFace);
        g.put(lx, ly, PAL.ink);
        g.put(lx, ly + 1, PAL.wtPure);
        g.put(lx, ly + 3, PAL.wtMid);
      }
      // Matte-graphite lid prop & subtle copper-amber interior soundboard strings
      g.line(18, 6, 18, 13, PAL.inkMid);
      for (let sx = 6; sx <= 16; sx += 2) {
        g.line(sx, 12, sx + 2, 13, PAL.amMid);
      }
      // Minimalist music stand sheet
      g.rect(17, 10, 5, 4, PAL.wtPure);
      g.hline(17, 10, 5, PAL.inkMid);
      g.hline(18, 12, 3, PAL.wtShd);

      // Sculpted Modern White Lacquer Piano Body (y = 13..20)
      g.frameBox(2, 13, 25, 7, PAL.wtFace, PAL.ink);
      g.hline(3, 18, 23, PAL.wtMid);
      // High-contrast crisp keybed (x = 13..26)
      g.rect(13, 15, 13, 3, PAL.wtPure);
      for (let kx = 14; kx <= 24; kx += 2) {
        g.put(kx, 15, PAL.ink);
        if (kx % 6 !== 2) g.put(kx, 16, PAL.ink);
      }
      // Sleek tapered matte-graphite legs & chrome pedal bar (y = 20..28)
      for (const lx of [4, 15, 24]) {
        g.rect(lx, 20, 2, 8, PAL.inkMid);
        g.put(lx, 20, PAL.wtShd);
        g.put(lx, 27, PAL.ink);
      }
      g.vline(19, 20, 7, PAL.wtShd);
      g.vline(21, 20, 7, PAL.wtShd);
      g.hline(18, 27, 5, PAL.inkMid);
      g.put(20, 26, PAL.amMid);
    })
  });

  // 12. Frosted-Glass & Aluminum Crystal Synth Console (29x29 INSTRUMENT, BELL voice!)
  registerHubSprite({
    id: '__hub_synth__',
    name: 'CRYSTAL SYNTH CONSOLE',
    type: 'INSTRUMENT',
    subType: 'PLAYABLE',
    size: 29,
    instrumentOpts: { ...defaultInstrumentOpts(), voice: 'BELL', baseOctave: 4 },
    fxColors: { main: PAL.cyMid, light: PAL.cySpec, secondary: PAL.wtFace },
    pixels: makePixels(29, g => {
      // Sleek A-frame aluminum synthesizer stand (y = 16..28)
      g.line(7, 28, 10, 16, PAL.inkMid);
      g.line(8, 28, 11, 16, PAL.wtMid);
      g.line(21, 28, 18, 16, PAL.inkMid);
      g.line(20, 28, 17, 16, PAL.wtMid);
      g.hline(9, 24, 11, PAL.inkMid);
      g.hline(6, 28, 4, PAL.ink);
      g.hline(19, 28, 4, PAL.ink);

      // Angled matte-white modular synth desk chassis (y = 11..18)
      g.frameBox(4, 11, 21, 7, PAL.wtFace, PAL.ink);
      // Illuminated glass touch-ribbon & harmonic sliders
      g.rect(6, 13, 17, 3, PAL.ink);
      for (let kx = 7; kx <= 21; kx += 2) {
        g.put(kx, 14, kx === 13 ? PAL.amMid : (kx % 4 === 1 ? PAL.cyHi : PAL.cyMid));
      }
      // Vertical frosted-glass harmonic resonator plates rising behind desk (y = 3..11)
      const heights = [4, 6, 8, 7, 5];
      for (let i = 0; i < heights.length; i++) {
        const bx = 7 + i * 3;
        const bh = heights[i];
        g.rect(bx, 11 - bh, 2, bh, PAL.glHi);
        g.vline(bx, 11 - bh, bh, PAL.cyMid);
        g.put(bx + 1, 11 - bh, PAL.wtPure);
      }
    })
  });

  // --- HOME WORLD DEPARTURE PORTAL (29x29 ANIMATED TRANSPORTING) ---
  registerHubSprite({
    id: '__hub_portal_home__',
    name: 'HOME WORLD DEPARTURE GATE',
    type: 'TRANSPORTING',
    subType: 'ON TOUCH',
    size: 29,
    fps: 6,
    customText: HUB_HOME_DEST_TOKEN,
    fxColors: { main: PAL.cyMid, light: PAL.cySpec, secondary: PAL.wtPure },
    framePixels: [0, 1, 2, 3].map(f => makePixels(29, g => {
      // Crisp rectangular matte-graphite & ceramic vertical portal frame (x = 4..24, y = 2..28)
      g.frameBox(4, 2, 21, 25, PAL.wtFace, PAL.ink);
      // Inner recessed light-curtain aperture (x = 7..21, y = 5..25)
      g.rect(7, 5, 15, 21, PAL.cyDeep);
      for (let y = 5; y <= 25; y++) {
        for (let x = 7; x <= 21; x++) {
          const dx = Math.abs(x - 14);
          const scan = ((y - f * 3) % 8 + 8) % 8;
          if (dx <= 1) {
            g.put(x, y, scan < 3 ? PAL.wtPure : PAL.cySpec);
          } else if (dx <= 4) {
            g.put(x, y, scan < 2 ? PAL.cySpec : (scan < 5 ? PAL.cyHi : PAL.cyMid));
          } else {
            g.put(x, y, scan < 2 ? PAL.cyHi : (scan < 5 ? PAL.cyMid : PAL.cyShd));
          }
        }
      }
      // Subtle animated horizontal phase line sweeping upward through light curtain
      const sweepY = 23 - f * 5;
      g.hline(7, sweepY, 15, PAL.wtPure);
      // Top indicator LED & clean threshold step
      g.rect(13, 3, 3, 1, PAL.amMid);
      g.frameBox(2, 26, 25, 3, PAL.wtSoft, PAL.ink);
    }))
  });

  // --- PIXO TERMINAL KIOSK (29x29 INTERACTING NPC) ---
  const pixoProgram = [
    'WELCOME TO SECTOR 00, [name]. PRESS T TO CHAT OR SPACE AT ANY KIOSK FOR DOCUMENTATION. /plays chime',
    'WEST: REFERENCE BAY & HOME DEPARTURE GATE. EAST: ACOUSTIC STUDIO, REFLECTION BASIN & OBSERVATION DECK. /plays voice',
    'TRY THE CALIBRATION LAUNCH PLATE OR CLIMB RAIL TO REACH THE UPPER REFERENCE DECK. /plays sparkle',
    'Reaches: SECTOR 00 ONLINE. WELCOME, [name]. PRESS SPACE HERE FOR TERMINAL ORIENTATION. /plays chime',
    'Hears hi or hello or hey: HELLO [name]. SECTOR 00 CONNECTS ALL ONLINE CREATORS. /plays sparkle',
    'Hears help or guide or tips: WEST HOLDS THE REFERENCE BAY & HOME GATE. EAST HOLDS THE STUDIO PIANO, SYNTH & OVERLOOK. /plays voice',
    'Hears music or piano or synth: HEAD EAST TO THE ACOUSTIC STUDIO — EVERYONE IN THE TERMINAL CAN HEAR LIVE INSTRUMENTS. /plays chime',
    'Hears home or exit or portal: WALK WEST TO THE DEPARTURE GATE OR CLICK HOME IN THE TOP BAR TO RETURN TO YOUR WORLD. /plays voice'
  ].join('\n');

  registerHubSprite({
    id: '__hub_pixo_guide__',
    name: 'PIXO TERMINAL',
    type: 'INTERACTING',
    subType: 'INTERACTING',
    size: INTERACT_DEFAULT_SIZE,
    fps: 4,
    interactOpts: { ...defaultInteractOpts(), script: pixoProgram },
    fxColors: { main: PAL.amMid, light: PAL.amSpec, secondary: PAL.wtPure },
    framePixels: [0, 1, 2, 1].map((bob, fi) => makePixels(INTERACT_DEFAULT_SIZE, g => {
      const oy = 3 - bob;
      // Sleek matte-white & graphite museum terminal pedestal (y = 22..28)
      g.frameBox(6, 23, 17, 6, PAL.wtFace, PAL.ink);
      g.hline(8, 25, 13, PAL.cyMid);
      g.hline(10, 25, 9, PAL.cyHi);
      // Soft cyan levitation pad glow beneath Pixo
      g.ellipse(14, 21, 5 - bob, 1.2, '#42b2e666');

      // Clean Precision Pixo Monitor Chassis (y = oy..oy+16)
      g.rect(6, oy, 17, 16, PAL.ink);
      g.rect(7, oy + 1, 15, 14, PAL.wtFace);
      g.hline(7, oy + 1, 15, PAL.wtPure);
      g.hline(7, oy + 14, 15, PAL.wtMid);
      g.vline(21, oy + 1, 14, PAL.wtMid);
      // Minimalist signal antenna pin atop chassis
      g.vline(14, oy - 3, 3, PAL.inkMid);
      g.put(14, oy - 3, fi % 2 === 0 ? PAL.cyMid : PAL.amMid);

      // Iconic Warm Amber CRT Screen Face
      g.rect(9, oy + 3, 11, 9, PAL.amMid);
      g.hline(9, oy + 3, 11, PAL.amHi);
      g.hline(9, oy + 11, 11, PAL.amShd);
      // Clean expressive pixel eyes (blink cleanly on frame 3) + calm smile
      if (fi === 3) {
        g.hline(11, oy + 6, 2, PAL.ink);
        g.hline(16, oy + 6, 2, PAL.ink);
      } else {
        g.rect(11, oy + 5, 2, 3, PAL.ink);
        g.rect(16, oy + 5, 2, 3, PAL.ink);
        g.put(11, oy + 5, PAL.wtPure);
        g.put(16, oy + 5, PAL.wtPure);
      }
      g.put(12, oy + 9, PAL.ink);
      g.hline(13, oy + 10, 3, PAL.ink);
      g.put(16, oy + 9, PAL.ink);
      // Minimalist chin status LEDs
      g.put(10, oy + 13, PAL.cyMid);
      g.put(13, oy + 13, PAL.amMid);
      g.put(18, oy + 13, PAL.mtMid);
    }))
  });

  // --- SLEEK INFORMATIONAL TERMINAL KIOSKS (TEXTUAL · SIGN) ---
  const makeKiosk = (id, name, text, accentCol) => registerHubSprite({
    id,
    name,
    type: 'TEXTUAL',
    subType: 'SIGN',
    customText: text,
    fxColors: { main: PAL.wtFace, light: PAL.wtPure, secondary: accentCol },
    pixels: makePixels(TILE, g => {
      // Weighted matte-graphite base plate
      g.rect(5, 16, 9, 3, PAL.wtSoft);
      g.hline(5, 16, 9, PAL.inkMid);
      g.hline(4, 18, 11, PAL.ink);
      // Slender anodized aluminum support column
      g.rect(8, 10, 3, 6, PAL.wtMid);
      g.vline(8, 10, 6, PAL.inkMid);
      g.vline(10, 10, 6, PAL.inkMid);
      // Crisp cantilevered info display screen (x = 3..15, y = 2..10)
      g.frameBox(3, 2, 13, 9, PAL.wtFace, PAL.ink);
      g.rect(5, 4, 9, 5, '#1b2230');
      // Minimalist screen text lines & color-coded sector LED
      g.hline(6, 5, 6, PAL.wtFace);
      g.hline(6, 7, 4, PAL.wtShd);
      g.put(12, 7, accentCol);
      g.hline(5, 10, 9, accentCol);
    })
  });

  makeKiosk(
    '__hub_sign_welcome__',
    'TERMINAL DIRECTORY',
    'SECTOR 00 · SPRITELAB TRANSIT TERMINAL. MOVE WITH WASD/ARROWS, PRESS SPACE TO INTERACT OR REST, AND ENTER/T TO CHAT. WEST: REFERENCE BAY & HOME GATE. EAST: ACOUSTIC STUDIO & OBSERVATION DECK.',
    PAL.amMid
  );
  makeKiosk(
    '__hub_sign_basics__',
    'DOC 01 · BUILD & CREATE',
    'IN YOUR OWN WORLD, PRESS B TO TOGGLE PLAY AND BUILD. CLICK "+ CREATE" TO PAINT CUSTOM TILES, BODIES, INSTRUMENTS, DYNAMICS & PROPS. PRESS R TO ROTATE BEFORE PLACING.',
    PAL.mtMid
  );
  makeKiosk(
    '__hub_sign_build__',
    'DOC 02 · WORLDS & REMIXING',
    'OPEN DISCOVER TO VISIT PUBLISHED WORLDS OR INVITE FRIENDS. CLICK ANY ITEM TO PICK IT UP, OR DRAG A CLONEABLE CREATION ONTO "+ CREATE" TO REMIX IT.',
    PAL.cyMid
  );
  makeKiosk(
    '__hub_sign_rules__',
    'DOC 03 · TERMINAL PROTOCOL',
    'RESPECT FELLOW CREATORS. EVERY PUBLISHED WORLD AND CREATION RETAINS ITS ORIGINAL AUTHOR CREDIT AND CLONABILITY SETTING.',
    PAL.amMid
  );
  makeKiosk(
    '__hub_sign_music__',
    'ACOUSTIC STUDIO',
    'STEP UP TO THE STUDIO GRAND PIANO OR CRYSTAL SYNTH CONSOLE AND PRESS SPACE TO PLAY LIVE — AUDIO TRANSMITS TO EVERYONE IN THE TERMINAL.',
    PAL.cyMid
  );
  makeKiosk(
    '__hub_sign_overlook__',
    'OBSERVATION DECK · EDGE 00',
    'SUSPENDED BEYOND ACTIVE SECTORS. OPEN DISCOVER ANYTIME TO BROWSE COMMUNITY WORLDS, TRY CREATIONS, OR LAUNCH A SHARED SESSION.',
    PAL.cyMid
  );

  // --- CLEAN LUMINOUS STUDIO LIGHTING ---
  registerHubSprite({
    id: '__hub_sky_top__',
    name: 'TERMINAL ZENITH WHITE',
    type: 'LIGHT',
    subType: 'TOP LIGHT',
    lightColor: '#ffffff',
    lightOpts: { ...defaultLightOpts() },
    palette: ['#ffffff'],
    pixels: createEmptyPixels(TILE)
  });

  // --- BUILT-IN HUB AMBIENT-TECHNO SOUNDTRACK MARKER ("SECTOR 00") ---
  registerHubSprite({
    id: '__hub_theme__',
    name: 'HUB THEME · SECTOR 00',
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

  // --- SECTOR LANDMARK PLACES ---
  const addPlace = (id, label) => registerHubSprite({
    id,
    name: label,
    type: 'PLACES',
    subType: 'LABEL',
    customText: label,
    pixels: createEmptyPixels(TILE)
  });
  addPlace('__hub_place_plaza__', 'SECTOR 00 · ARRIVAL DECK');
  addPlace('__hub_place_garden__', 'REFERENCE BAY');
  addPlace('__hub_place_portal__', 'DEPARTURE GATE');
  addPlace('__hub_place_fountain__', 'KINETIC CONCOURSE');
  addPlace('__hub_place_stage__', 'ACOUSTIC STUDIO');
  addPlace('__hub_place_pond__', 'REFLECTION BASIN');
  addPlace('__hub_place_overlook__', 'OBSERVATION DECK');
}

export function getBuiltinHubSprite(id) {
  if (!isBuiltinHubSpriteId(id)) return null;
  buildHubSpritesOnce();
  return builtinHubSprites.get(id) || null;
}

/* =========================================================================
   11. SECTOR 00 TRANSIT TERMINAL WORLD LAYOUT BUILDER
   ========================================================================= */
export function getHubWorld() {
  buildHubSpritesOnce();
  if (hubWorldSingleton) return hubWorldSingleton;

  const bg = {};
  const main = {};
  const fg = {};
  const setBg = (tx, ty, id) => { bg[`${tx},${ty}`] = id; };
  const setMain = (tx, ty, id) => { main[`${tx},${ty}`] = id; };

  // Helper: Clean cantilevered structural aluminum truss underside (tapering 45° cleanly into white void)
  const buildTrussUnder = (x0, x1, topY, depthRows) => {
    for (let row = 0; row < depthRows; row++) {
      const ty = topY + row;
      const lx = x0 + row;
      const rx = x1 - row;
      if (lx > rx) break;
      for (let tx = lx; tx <= rx; tx++) {
        if (tx === lx) {
          setBg(tx, ty, '__hub_truss_l__');
        } else if (tx === rx) {
          setBg(tx, ty, '__hub_truss_r__');
        } else if (row === 0 && Math.abs(tx) % 2 === 1) {
          setMain(tx, ty, '__hub_truss_bay__');
        } else {
          setMain(tx, ty, '__hub_truss_core__');
        }
      }
      if (row === depthRows - 1) {
        for (let tx = lx + 2; tx <= rx - 2; tx += 4) {
          setBg(tx, ty + 1, '__hub_under_antenna__');
        }
      }
    }
  };

  // Subtle pure-white overhead zenith light across concourse
  for (const lx of [-26, -12, 0, 12, 26]) {
    setBg(lx, -10, '__hub_sky_top__');
  }

  // =========================================================================
  // 1. CENTER: ARRIVAL DECK · SECTOR 00 (tx = -9 .. +9)
  // =========================================================================
  for (let tx = -9; tx <= 9; tx++) {
    const isSeam = (tx === -6 || tx === -3 || tx === 0 || tx === 3 || tx === 6);
    setMain(tx, 1, isSeam ? '__hub_deck_seam__' : '__hub_deck__');
  }
  buildTrussUnder(-9, 9, 2, 2);

  // Monumental Arrival Arch, Flanking Signal Monoliths & Floating SPRITELAB Crest
  placeMultiTile(setBg, '__hub_concourse_arch', -4, -5); // 9x6 centered on Spawn (tx=0)
  placeMultiTile(setBg, '__hub_monolith_w', -7, -5);     // 2x6 West Signal Pylon
  placeMultiTile(setBg, '__hub_monolith_e', 6, -5);      // 2x6 East Signal Pylon
  placeMultiTile(setBg, '__hub_logo', -4, -8);           // 9x2 Monumental SPRITELAB Wordmark

  // Frosted-Glass Observation Mezzanine (ty = -2, ONE-WAY + climbable aluminum rails!)
  for (let tx = -5; tx <= 5; tx++) {
    setMain(tx, -2, '__hub_glass_deck__');
  }
  for (let ty = -2; ty <= 0; ty++) {
    setMain(-5, ty, '__hub_ladder__');
    setMain(5, ty, '__hub_ladder__');
  }
  // Mezzanine Lounge: Quiet Rest Pod (LAY!) + flanking signal bollards (in open atrium air, zero pier overwrite!)
  setBg(-2, -3, '__hub_pylon__');
  setBg(0, -3, '__hub_rest_pod__');
  setBg(2, -3, '__hub_pylon__');

  // Ground-Level Arrival Deck Furnishings
  setBg(-8, 0, '__hub_pylon__');
  setMain(-4, 0, '__hub_sign_welcome__');
  setBg(-2, 0, '__hub_bench__');
  setMain(2, 0, '__hub_pixo_guide__');
  setBg(8, 0, '__hub_pylon__');
  setBg(0, -9, '__hub_place_plaza__');

  // =========================================================================
  // 2. WEST CONCOURSE: REFERENCE BAY & DEPARTURE GATE (tx = -30 .. -10)
  // =========================================================================
  for (let tx = -22; tx <= -10; tx++) {
    if (tx === -16) {
      setMain(tx, 1, '__hub_bounce_pad__');
    } else if (tx === -13 || tx === -12) {
      setMain(tx, 1, '__hub_slide_pad__');
    } else {
      const isSeam = (tx === -20 || tx === -10);
      setMain(tx, 1, isSeam ? '__hub_deck_seam__' : '__hub_deck__');
    }
  }
  buildTrussUnder(-22, -10, 2, 2);

  // Reference Bay Ground Kiosks & Seating
  setMain(-10, 0, '__hub_sign_basics__');
  setMain(-14, 0, '__hub_sign_build__');
  setBg(-18, 0, '__hub_pylon__');
  setBg(-20, 0, '__hub_bench__');

  // Elevated Upper Reference Mezzanine (reachable by Kinetic Launch Plate OR Climb Rail!)
  for (let tx = -19; tx <= -14; tx++) {
    setMain(tx, -3, '__hub_glass_deck__');
  }
  for (let ty = -3; ty <= 0; ty++) {
    setMain(-19, ty, '__hub_ladder__');
  }
  placeMultiTile(setBg, '__hub_schematic_board', -19, -6); // 5x3 Animated Schematic Display (-19..-15)!
  setBg(-14, -4, '__hub_bench__');
  setMain(-15, -4, '__hub_sign_rules__');
  setBg(-16, -2, '__hub_place_garden__');

  // Far-West Departure Gate (tx = -30 .. -23)
  for (let tx = -30; tx <= -23; tx++) {
    const isSeam = (tx === -27 || tx === -24);
    setMain(tx, 1, isSeam ? '__hub_deck_seam__' : '__hub_deck__');
  }
  buildTrussUnder(-30, -23, 2, 2);
  placeMultiTile(setBg, '__hub_departure_arch', -29, -4); // 5x5 Departure Arch centered at tx=-27!
  setMain(-27, 0, '__hub_portal_home__');
  setBg(-30, 0, '__hub_pylon__');
  setBg(-23, 0, '__hub_pylon__');
  setBg(-27, -5, '__hub_place_portal__');

  // =========================================================================
  // 3. EAST CONCOURSE: KINETIC PLAZA, ACOUSTIC STUDIO, BASIN & OBSERVATION
  // =========================================================================

  // 3a. Kinetic Concourse (tx = +10 .. +14)
  for (let tx = 10; tx <= 14; tx++) {
    setMain(tx, 1, (tx === 11 || tx === 12) ? '__hub_deck_seam__' : '__hub_deck__');
  }
  buildTrussUnder(10, 14, 2, 2);
  placeMultiTile(setBg, '__hub_kinetic_ring', 10, -2); // 4x3 Animated Kinetic Sculpture!
  setBg(14, 0, '__hub_bench__');
  setBg(12, -3, '__hub_place_fountain__');

  // 3b. Frosted-Glass Acoustic Studio Pavilion (tx = +15 .. +22)
  for (let tx = 15; tx <= 22; tx++) {
    setMain(tx, 1, (tx === 17 || tx === 20) ? '__hub_deck_seam__' : '__hub_deck__');
  }
  buildTrussUnder(15, 22, 2, 2);
  for (let tx = 15; tx <= 21; tx++) {
    setMain(tx, 0, '__hub_studio_deck__');
  }
  placeMultiTile(setBg, '__hub_acoustic_pavilion', 15, -5); // 7x5 Glass Studio flush on deck!
  setMain(17, -1, '__hub_piano__'); // 29x29 White Studio Grand Piano
  setMain(19, -1, '__hub_synth__'); // 29x29 Crystal Synth Console
  setMain(22, 0, '__hub_sign_music__');
  setBg(18, -6, '__hub_place_stage__');

  // 3c. Recessed Crystal-Clear Glass Reflection Basin (tx = +23 .. +29)
  for (let tx = 23; tx <= 29; tx++) {
    setMain(tx, 1, '__hub_water__');
    setMain(tx, 2, '__hub_water__');
    setMain(tx, 3, '__hub_deck__');
    setBg(tx, 0, '__hub_glass_rail__');
  }
  buildTrussUnder(23, 29, 4, 2);
  setMain(25, 0, '__hub_step_slab__');
  setMain(27, 0, '__hub_step_slab__');
  setBg(26, -3, '__hub_place_pond__');

  // 3d. Far-East Observation Deck · Edge 00 (tx = +30 .. +35)
  for (let tx = 30; tx <= 35; tx++) {
    setMain(tx, 1, tx === 33 ? '__hub_deck_seam__' : '__hub_deck__');
  }
  buildTrussUnder(30, 35, 2, 2);
  placeMultiTile(setBg, '__hub_horizon_monolith', 32, -3); // 3x4 Horizon Beacon Monolith!
  setBg(30, 0, '__hub_pylon__');
  setBg(31, 0, '__hub_bench__');
  setMain(34, 0, '__hub_sign_overlook__');
  setBg(33, -4, '__hub_place_overlook__');

  hubWorldSingleton = {
    id: HUB_WORLD_ID,
    name: 'SPRITELAB HUB',
    parentWorldId: null,
    bgmSpriteId: '__hub_theme__',
    backdropColor: '#f2f5f9',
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
    scenery: { layers: buildHubSceneryLayers() }
  };
  return hubWorldSingleton;
}
