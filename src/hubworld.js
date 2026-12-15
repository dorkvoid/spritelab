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
   SPRITELAB BUILT-IN HUBWORLD ("THE WORLD BETWEEN WORLDS" & HELP GARDEN)
   - Ethereal floating sanctuary suspended in twilight starlight with 3-layer
     parallax floating islands, aurora ribbons, and drifting clouds.
   - Main Astral Castle at spawn crowned by a floating pixel-art SPRITELAB
     logo monument (with a pulsating warm orange glow on the "i" dot).
   - West Wing: Lush botanical Help Garden with newcomer guide stones,
     crystal bounce pad & climbing moon-vines, Sky-Gazebo, and Home Portal.
   - East Wing: Harmony Pavilion (Felt Piano + Concert Harp for online duets)
     and breathable Starlight Reflecting Pool with floating stepping stones.
   - All built-in sprites stay in a read-only Map so the Hub never clutters
     the player's personal sprite dock or localStorage saves.
   ========================================================================= */
export const HUB_WORLD_ID = '__spritelab_hub__';
export const HUB_ROOM_CODE = 'HUBWORLD';
export const HUB_HOME_DEST_TOKEN = '__HOME_WORLD__';

const builtinHubSprites = new Map();
let hubWorldSingleton = null;

export function isHubWorld(worldOrId) {
  if (!worldOrId) return false;
  if (typeof worldOrId === 'string') return worldOrId === HUB_WORLD_ID;
  return Boolean(worldOrId.isHub || worldOrId.id === HUB_WORLD_ID);
}

export function isBuiltinHubSpriteId(id) {
  return typeof id === 'string' && id.startsWith('__hub_');
}

function makePixels(size, painter) {
  const px = createEmptyPixels(size);
  const put = (x, y, hex) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (ix < 0 || iy < 0 || ix >= size || iy >= size) return;
    px[iy * size + ix] = hex;
  };
  const rect = (x, y, w, h, hex) => {
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) put(x + dx, y + dy, hex);
    }
  };
  painter(put, rect, size);
  return px;
}

function makeRectPixels(w, h, painter) {
  const px = new Array(w * h).fill(null);
  const put = (x, y, hex) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (ix < 0 || iy < 0 || ix >= w || iy >= h) return;
    px[iy * w + ix] = hex;
  };
  const rect = (x, y, rw, rh, hex) => {
    for (let dy = 0; dy < rh; dy++) {
      for (let dx = 0; dx < rw; dx++) put(x + dx, y + dy, hex);
    }
  };
  painter(put, rect, w, h);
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
    _fxColors: def.fxColors || { main: '#8da4cc', light: '#e4eeff', secondary: '#4d5d85' },
    _liquidColors: def.liquidColors || null,
    _interactProgram: interactOpts ? compileInteractingProgram(interactOpts.script || '') : null
  };
  builtinHubSprites.set(sp.id, sp);
  return sp;
}

/* =========================================================================
   FLOATING PIXEL-ART SPRITELAB LOGO SKY MONUMENT (7x2 TILES = 133x38 PX)
   Exact 60x10 spritelab_logo.png wordmark scaled 2x into sculpted marble
   monument letters with glowing orange "i" crystal beacon (LIGHT GLOW).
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

function buildLogoMonumentSprites() {
  const cols = 7;
  const rows = 2;
  const fullW = cols * TILE; // 133
  const fullH = rows * TILE; // 38
  const offX = 6;
  const offY = 7;

  const fullPx = makeRectPixels(fullW, fullH, (put, rect) => {
    // Pass 1: Soft floating sky drop-shadow & faint starlight halo behind the carved monument
    for (let ly = 0; ly < 10; ly++) {
      const line = SPRITELAB_LOGO_60X10[ly];
      for (let lx = 0; lx < 60; lx++) {
        if (line[lx] === '.') continue;
        const bx = offX + lx * 2;
        const by = offY + ly * 2;
        rect(bx, by + 3, 2, 2, '#090d1c88');
        if (line[lx] === 'K') {
          put(bx - 1, by, '#9bd6ff2a');
          put(bx + 2, by, '#9bd6ff2a');
          put(bx, by - 1, '#9bd6ff2a');
        }
      }
    }

    // Pass 2: Crisp 2x sculpted pearl-marble letters, indigo outline & glowing orange "i" crystal
    for (let ly = 0; ly < 10; ly++) {
      const line = SPRITELAB_LOGO_60X10[ly];
      for (let lx = 0; lx < 60; lx++) {
        const ch = line[lx];
        if (ch === '.') continue;
        const bx = offX + lx * 2;
        const by = offY + ly * 2;
        if (ch === 'K') {
          rect(bx, by, 2, 2, '#14192e');
        } else if (ch === 'W') {
          const topCol = ly <= 2 ? '#ffffff' : (ly <= 5 ? '#f4f8ff' : '#e2ecfa');
          const botCol = ly <= 2 ? '#e6effc' : (ly <= 5 ? '#d4e2f7' : '#bccde8');
          put(bx, by, topCol);
          put(bx + 1, by, topCol);
          put(bx, by + 1, botCol);
          put(bx + 1, by + 1, botCol);
        } else if (ch === 'O') {
          // Iconic SPRITELAB glowing translucent amber-orange dot on the "i"
          put(bx, by, ly === 1 ? '#ffd0a1' : '#fb9d5e');
          put(bx + 1, by, ly === 1 ? '#fb9d5e' : '#ef8336');
          put(bx, by + 1, ly === 1 ? '#fb9d5e' : '#df7126');
          put(bx + 1, by + 1, ly === 1 ? '#df7126' : '#c95c16');
        } else if (ch === 'P') {
          // Warm luminous peach glow bridging the orange dot into the white stem
          put(bx, by, '#ffd7ad');
          put(bx + 1, by, '#ffca94');
          put(bx, by + 1, '#fff0dc');
          put(bx + 1, by + 1, '#ffe6c7');
        }
      }
    }

    // Pass 3: Delicate twinkling starlight glints framing the floating logo crest
    const glints = [
      [2, 5, '#fff6d6'], [3, 5, '#9be8ff88'], [2, 4, '#9be8ff66'],
      [130, 6, '#fff6d6'], [129, 6, '#9be8ff88'], [130, 7, '#9be8ff66'],
      [14, 32, '#a8e4ffaa'], [52, 3, '#ffd48ccc'], [88, 3, '#b8f0ffbb'],
      [118, 32, '#ffe4a8aa'], [65, 33, '#8ec8f6aa']
    ];
    for (let i = 0; i < glints.length; i++) {
      put(glints[i][0], glints[i][1], glints[i][2]);
    }
  });

  // Warm additive halo centered right over the orange "i" dot in tile (col=2, row=0)
  const iDotGlow = makePixels(LIGHT_GLOW_SIZE, (put) => {
    const cx = 23;
    const cy = 20;
    for (let y = 0; y < LIGHT_GLOW_SIZE; y++) {
      for (let x = 0; x < LIGHT_GLOW_SIZE; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d < 4.5) put(x, y, '#ffe4a8cc');
        else if (d < 9.5) put(x, y, '#fb9d5e66');
        else if (d < 15.5) put(x, y, '#df71262c');
      }
    }
  });

  for (let ry = 0; ry < rows; ry++) {
    for (let rx = 0; rx < cols; rx++) {
      const tilePx = createEmptyPixels(TILE);
      for (let ty = 0; ty < TILE; ty++) {
        const sy = ry * TILE + ty;
        for (let tx = 0; tx < TILE; tx++) {
          const sx = rx * TILE + tx;
          tilePx[ty * TILE + tx] = fullPx[sy * fullW + sx];
        }
      }
      const isBeaconTile = rx === 2 && ry === 0;
      registerHubSprite({
        id: `__hub_logo_${rx}_${ry}__`,
        name: 'SPRITELAB CREST',
        type: isBeaconTile ? 'LIGHT' : 'BACK',
        subType: isBeaconTile ? 'LIGHT GLOW' : 'BACK',
        lightColor: isBeaconTile ? '#f29838' : undefined,
        lightOpts: isBeaconTile
          ? { ...defaultLightOpts(), glowBehavior: 'PULSATING', glowStyle: 'ADDITIVE GLOW' }
          : undefined,
        glowPixels: isBeaconTile ? iDotGlow : undefined,
        glowHaloRgb: isBeaconTile ? { r: 242, g: 152, b: 56 } : undefined,
        backOpts: isBeaconTile ? undefined : { ...defaultBackOpts(), smartFill: false },
        pixels: tilePx
      });
    }
  }
}

/* =========================================================================
   3-LAYER ETHEREAL PARALLAX SCENERY ("WORLD BETWEEN WORLDS")
   Painted once into crisp 240x120 panoramic layers cached by farback.js.
   ========================================================================= */
function buildHubSceneryLayers() {
  const W = SCENERY_W;
  const H = SCENERY_H;

  const paintFloatingIsland = (put, rect, cx, topY, halfW, depthH, opts = {}) => {
    const turfTop = opts.turfTop || '#469e94';
    const turfBot = opts.turfBot || '#2c6d6c';
    const rockHi = opts.rockHi || '#495a8a';
    const rockMid = opts.rockMid || '#323f68';
    const rockLo = opts.rockLo || '#212947';
    const crystal = opts.crystal || '#6dd8f5';

    // Sculpted tapered floating rock underside
    for (let dy = 0; dy < depthH; dy++) {
      const t = dy / Math.max(1, depthH - 1);
      const span = Math.max(1, Math.round(halfW * Math.pow(1 - t, 0.72) + Math.sin(dy * 1.7 + cx) * 1.4));
      for (let dx = -span; dx <= span; dx++) {
        const x = ((cx + dx) % W + W) % W;
        const y = topY + 2 + dy;
        const shade = dx < -span * 0.25 ? rockHi : (dx > span * 0.3 ? rockLo : rockMid);
        put(x, y, shade);
      }
      if (dy > 2 && dy < depthH - 2 && dy % 3 === 0) {
        const vx = ((cx + ((dy % 2 === 0) ? -2 : 2)) % W + W) % W;
        put(vx, topY + 2 + dy, crystal);
      }
    }

    // Lush moon-moss top crust
    for (let dx = -halfW; dx <= halfW; dx++) {
      const x = ((cx + dx) % W + W) % W;
      put(x, topY, turfTop);
      put(x, topY + 1, turfBot);
      if ((dx + cx) % 4 === 0) put(x, topY + 2, turfBot);
    }

    // Optional slender cascading waterfall fading into twilight mist
    if (opts.waterfallOffset != null) {
      const wx = ((cx + opts.waterfallOffset) % W + W) % W;
      const wfLen = opts.waterfallLen || 28;
      for (let i = 0; i < wfLen; i++) {
        const fade = i > wfLen - 8 ? '55' : (i > wfLen - 14 ? '99' : 'cc');
        put(wx, topY + 1 + i, `#7ce3ff${fade}`);
        if (i % 3 === 0) put((wx + 1) % W, topY + 1 + i, `#d4f8ff${fade}`);
      }
    }
  };

  // Layer 1 (Far, depth 0.08): Sweeping Aurora Veil, Crescent Moon & Distant Floating Spires
  const farPixels = makeRectPixels(W, H, (put, rect) => {
    // Luminous sweeping aurora veil across upper twilight sky
    for (let x = 0; x < W; x++) {
      const wave1 = 22 + Math.sin((x / W) * Math.PI * 2) * 8 + Math.cos((x / W) * Math.PI * 4) * 3;
      const wave2 = 34 + Math.sin((x / W) * Math.PI * 2 + 1.4) * 7;
      for (let dy = -6; dy <= 7; dy++) {
        const a = Math.abs(dy) <= 2 ? '36' : (Math.abs(dy) <= 4 ? '20' : '10');
        put(x, wave1 + dy, `#6ce8d6${a}`);
      }
      for (let dy = -5; dy <= 6; dy++) {
        const a = Math.abs(dy) <= 2 ? '32' : (Math.abs(dy) <= 4 ? '1c' : '0e');
        put(x, wave2 + dy, `#a384f5${a}`);
      }
    }

    // Soft glowing crescent moon
    const mx = 42;
    const my = 22;
    for (let dy = -11; dy <= 11; dy++) {
      for (let dx = -11; dx <= 11; dx++) {
        const d = Math.hypot(dx, dy);
        if (d < 10.5 && d >= 6.4) {
          put(mx + dx, my + dy, '#cfe6ff1c');
        } else if (d < 6.4) {
          const cut = Math.hypot(dx - 2.6, dy + 1.2);
          if (cut >= 5.2) {
            put(mx + dx, my + dy, d < 4.5 ? '#fff8e3' : '#dbeaff');
          }
        }
      }
    }

    // Distant silhouetted sky-cathedrals & crystal spires on far horizon
    const spires = [
      { cx: 34, y: 74, w: 18, h: 16, towerH: 18 },
      { cx: 118, y: 66, w: 24, h: 20, towerH: 24 },
      { cx: 196, y: 76, w: 20, h: 16, towerH: 16 }
    ];
    for (const sp of spires) {
      paintFloatingIsland(put, rect, sp.cx, sp.y, sp.w, sp.h, {
        turfTop: '#3e5388',
        turfBot: '#2f3f6e',
        rockHi: '#394a7d',
        rockMid: '#2a3763',
        rockLo: '#1e274a',
        crystal: '#7bd8f588'
      });
      // Slender distant castle silhouette
      rect(sp.cx - 4, sp.y - sp.towerH, 8, sp.towerH, '#2e3c69');
      rect(sp.cx - 3, sp.y - sp.towerH - 5, 6, 5, '#3b4d82');
      rect(sp.cx - 1, sp.y - sp.towerH - 10, 2, 5, '#4c62a1');
      put(sp.cx, sp.y - sp.towerH - 11, '#ffd996');
      // Flanking mini turrets
      rect(sp.cx - 10, sp.y - Math.round(sp.towerH * 0.65), 4, Math.round(sp.towerH * 0.65), '#28355e');
      rect(sp.cx + 6, sp.y - Math.round(sp.towerH * 0.65), 4, Math.round(sp.towerH * 0.65), '#28355e');
      put(sp.cx - 8, sp.y - Math.round(sp.towerH * 0.65) - 2, '#9be8ff');
      put(sp.cx + 8, sp.y - Math.round(sp.towerH * 0.65) - 2, '#9be8ff');
      // Warm glowing distant window pinpoints
      put(sp.cx - 1, sp.y - Math.round(sp.towerH * 0.5), '#ffd996');
      put(sp.cx + 1, sp.y - Math.round(sp.towerH * 0.3), '#9be8ff');
    }
  });

  // Layer 2 (Mid, depth 0.22): Floating Sanctuary Archipelago with Arches & Waterfalls
  const midPixels = makeRectPixels(W, H, (put, rect) => {
    // Island A: Lush garden arch & waterfall
    paintFloatingIsland(put, rect, 44, 72, 22, 18, {
      waterfallOffset: 10,
      waterfallLen: 34
    });
    // Marble ruin arch on Island A
    rect(34, 60, 2, 12, '#8fa3c9');
    rect(46, 60, 2, 12, '#8fa3c9');
    rect(34, 59, 14, 2, '#b4c6e8');
    put(40, 62, '#ffd48c');
    // Glowing miniature tree on Island A
    rect(53, 66, 2, 6, '#9cb0d4');
    rect(50, 61, 8, 5, '#4ebaa9');
    rect(51, 59, 6, 3, '#7ce8d7');

    // Island B: High astral watchtower & floating crystal shards
    paintFloatingIsland(put, rect, 126, 62, 19, 17, {
      waterfallOffset: -8,
      waterfallLen: 28
    });
    rect(121, 46, 10, 16, '#5c6e9e');
    rect(122, 46, 3, 16, '#889cc9');
    rect(120, 44, 12, 2, '#b8c8e8');
    rect(123, 39, 6, 5, '#4b73bd');
    rect(125, 35, 2, 4, '#79a8eb');
    put(125, 34, '#ffe49e');
    rect(125, 51, 2, 5, '#8ee8ff');
    put(125, 52, '#fff6d6');

    // Island C: Garden terrace & twin crystal monoliths
    paintFloatingIsland(put, rect, 200, 76, 20, 16);
    rect(191, 66, 3, 10, '#5dc7e8');
    rect(192, 63, 1, 3, '#c8f8ff');
    rect(206, 68, 3, 8, '#9e84f2');
    rect(207, 65, 1, 3, '#e2d4ff');
    rect(198, 69, 4, 7, '#4aa89a');
    put(199, 68, '#ffe29e');

    // Delicate floating stepping-stones arcing between islands
    const stones = [
      [74, 70], [82, 67], [91, 65], [100, 64],
      [154, 65], [164, 68], [174, 72]
    ];
    for (const [sx, sy] of stones) {
      rect(sx, sy, 5, 2, '#697ca8');
      rect(sx, sy, 5, 1, '#a9bce0');
      put(sx + 2, sy + 2, '#5ec5f2');
    }
  });

  // Layer 3 (Near, depth 0.38, drifts gently with wind): Pearl-Lavender Cloud Sea & Floating Rune Stones
  const nearPixels = makeRectPixels(W, H, (put, rect) => {
    // Rolling ethereal cloud sea along bottom third
    for (let x = 0; x < W; x++) {
      const crest = Math.round(
        92 +
        Math.sin((x / W) * Math.PI * 4) * 5 +
        Math.cos((x / W) * Math.PI * 10) * 3
      );
      for (let y = crest; y < H; y++) {
        const d = y - crest;
        const col = d < 2 ? '#c4d4f588' : (d < 6 ? '#8ea3d472' : (d < 12 ? '#596ea65e' : '#3241704c'));
        put(x, y, col);
      }
    }

    // Small ancient floating rune stones suspended in the cloud currents
    const floaters = [
      { x: 26, y: 52, w: 6, h: 8, glow: '#7ce8ff' },
      { x: 96, y: 44, w: 5, h: 7, glow: '#ffd48c' },
      { x: 162, y: 48, w: 7, h: 9, glow: '#b89eff' },
      { x: 220, y: 56, w: 5, h: 7, glow: '#7ce8ff' }
    ];
    for (const f of floaters) {
      rect(f.x, f.y, f.w, f.h - 2, '#455482cc');
      rect(f.x, f.y, f.w, 2, '#8fa4d4cc');
      rect(f.x + 1, f.y + f.h - 2, Math.max(1, f.w - 2), 2, '#2b365ccc');
      put(f.x + Math.floor(f.w / 2), f.y + 3, f.glow);
      put(f.x + Math.floor(f.w / 2), f.y + 4, '#ffffff');
    }
  });

  return [
    {
      id: '__hub_scenery_far__',
      name: 'AURORA & DISTANT SPIRES',
      w: W,
      h: H,
      depth: 0.08,
      yOffset: 6,
      opacity: 96,
      atmoTint: 22,
      drift: 'NONE',
      tileX: true,
      visible: true,
      bottomFade: false,
      autoScale: true,
      pixels: farPixels
    },
    {
      id: '__hub_scenery_mid__',
      name: 'FLOATING ARCHIPELAGO',
      w: W,
      h: H,
      depth: 0.22,
      yOffset: 16,
      opacity: 94,
      atmoTint: 32,
      drift: 'NONE',
      tileX: true,
      visible: true,
      bottomFade: false,
      autoScale: true,
      pixels: midPixels
    },
    {
      id: '__hub_scenery_near__',
      name: 'CLOUD SEA & RUNE STONES',
      w: W,
      h: H,
      depth: 0.38,
      yOffset: 30,
      opacity: 84,
      atmoTint: 40,
      drift: 'WIND',
      tileX: true,
      visible: true,
      bottomFade: true,
      autoScale: true,
      pixels: nearPixels
    }
  ];
}

function buildHubSpritesOnce() {
  if (builtinHubSprites.size > 0) return;

  // 0. Floating Pixel-Art SPRITELAB Logo Sky Monument (14 tiles)
  buildLogoMonumentSprites();

  // 1. Luminous Astral Marble Plaza Stone
  registerHubSprite({
    id: '__hub_marble__',
    name: 'ASTRAL MARBLE',
    type: 'SOLID',
    subType: 'SOLID',
    surfaceSound: 'STONE',
    fxColors: { main: '#b9c9e8', light: '#f4f8ff', secondary: '#5f7099' },
    pixels: makePixels(TILE, (put, rect) => {
      rect(0, 0, 19, 19, '#5e6e96');
      rect(0, 0, 19, 2, '#e6eefc');
      rect(0, 2, 19, 1, '#c3d2ed');
      // Subtle inlaid gold starlight hairline under top lip
      rect(0, 3, 19, 1, '#d9a452');
      put(4, 3, '#ffe6a8');
      put(14, 3, '#ffe6a8');
      // Dressed pale marble blocks
      rect(1, 5, 8, 6, '#93a5cc');
      rect(1, 5, 8, 1, '#c7d5f0');
      rect(10, 5, 8, 6, '#8799c2');
      rect(10, 5, 8, 1, '#bacae8');
      rect(0, 12, 5, 6, '#7b8db8');
      rect(0, 12, 5, 1, '#a9badd');
      rect(6, 12, 9, 6, '#8c9ec7');
      rect(6, 12, 9, 1, '#bfcee8');
      rect(16, 12, 3, 6, '#7687b0');
      // Faint iridescent veins
      put(3, 7, '#b4c5e8');
      put(12, 8, '#a4b7de');
      put(9, 15, '#b2c3e6');
    })
  });

  // 2. Enchanted Moon-Moss Garden Grass
  registerHubSprite({
    id: '__hub_grass__',
    name: 'MOON MOSS',
    type: 'SOLID',
    subType: 'SOLID',
    surfaceSound: 'GRASS',
    fxColors: { main: '#4eb8a3', light: '#a2f5e2', secondary: '#343b5c' },
    pixels: makePixels(TILE, (put, rect) => {
      // Cool twilight slate-loam underside
      rect(0, 4, 19, 15, '#2b314a');
      rect(0, 5, 19, 2, '#394263');
      // Luminous moonlit emerald-teal moss crown
      rect(0, 0, 19, 4, '#368c7e');
      rect(0, 0, 19, 2, '#5cc9b2');
      for (let x = 0; x < 19; x += 3) {
        put(x, 0, '#96f0dc');
        put(x, 4, '#368c7e');
        put(x + 1, 5, '#276b63');
      }
      // Tiny buried starlight crystal pebbles in soil
      put(4, 10, '#62cbe6');
      put(13, 13, '#9a86e8');
      put(8, 15, '#485278');
      put(15, 8, '#1f2438');
    })
  });

  // 3. Floating Island Underside Stone (Laced with Glowing Leyline Crystal)
  registerHubSprite({
    id: '__hub_island_under__',
    name: 'FLOATING STONE',
    type: 'SOLID',
    subType: 'SOLID',
    surfaceSound: 'STONE',
    fxColors: { main: '#46547d', light: '#7ce3ff', secondary: '#222945' },
    pixels: makePixels(TILE, (put, rect) => {
      rect(0, 0, 19, 19, '#28304d');
      rect(1, 1, 8, 7, '#354066');
      rect(10, 1, 8, 6, '#303b5e');
      rect(2, 9, 10, 8, '#323d61');
      rect(13, 8, 5, 9, '#2a3352');
      rect(1, 1, 8, 1, '#4b5a8a');
      rect(10, 1, 8, 1, '#445280');
      // Faint cyan starlight crystal vein running diagonally
      put(6, 4, '#5ec5f2');
      put(7, 5, '#9beeff');
      put(8, 6, '#5ec5f2');
      put(11, 12, '#5ec5f2');
      put(12, 13, '#b8f6ff');
      put(13, 14, '#5ec5f2');
    })
  });

  // 4. Tapered Glowing Anchor Crystal Keel (Beneath Floating Island)
  registerHubSprite({
    id: '__hub_crystal_shard__',
    name: 'ANCHOR CRYSTAL',
    type: 'BACK',
    subType: 'BACK',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, (put, rect) => {
      rect(3, 0, 13, 3, '#333f66');
      rect(5, 3, 9, 4, '#2a3659');
      rect(7, 7, 5, 4, '#47a6cf');
      rect(8, 11, 3, 4, '#7be3ff');
      put(9, 15, '#dffaff');
      put(9, 16, '#9beeff88');
      // Side mini crystal facets
      rect(4, 3, 2, 5, '#5ec5f2');
      put(4, 8, '#b8f6ff');
      rect(13, 3, 2, 4, '#8c7be8');
      put(14, 7, '#d9d1ff');
      // Bright center highlight
      rect(8, 5, 2, 6, '#c8f8ff');
    })
  });

  // 5. Dangling Ethereal Moon-Vines (CLOTHY under island ledges!)
  registerHubSprite({
    id: '__hub_hanging_vine__',
    name: 'HANGING MOON-VINE',
    type: 'THING',
    subType: 'CLOTHY',
    thingOpts: { ...defaultThingOpts(), layout: 'SINGLE', lightweight: true },
    fxColors: { main: '#55bfa8', light: '#b8fff0', secondary: '#2c6b66' },
    pixels: makePixels(TILE, (put, rect) => {
      rect(5, 0, 1, 14, '#3a8f82');
      rect(12, 0, 1, 17, '#45a898');
      put(4, 3, '#63d1bc');
      put(6, 7, '#63d1bc');
      put(5, 11, '#a6fff0');
      put(5, 14, '#fff2b8');
      put(11, 4, '#63d1bc');
      put(13, 9, '#7ae0cc');
      put(11, 13, '#63d1bc');
      put(12, 17, '#9beeff');
    })
  });

  // 6. Pale Astral Castle Ashlar Wall (BACK)
  registerHubSprite({
    id: '__hub_castle_wall__',
    name: 'CASTLE WALL',
    type: 'BACK',
    subType: 'BACK',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, (put, rect) => {
      rect(0, 0, 19, 19, '#232a42');
      for (let row = 0; row < 4; row++) {
        const y = row * 5;
        const off = (row % 2) * 5;
        rect(0, y, 19, 4, '#2e3857');
        rect(0, y, 19, 1, '#3c486e');
        for (let bx = off; bx < 19; bx += 10) {
          rect(bx, y, 1, 4, '#1c2238');
          put(bx + 2, y + 1, '#4c5b87');
        }
      }
    })
  });

  // 7. Fluted Alabaster Castle Column (BACK)
  registerHubSprite({
    id: '__hub_pillar__',
    name: 'ASTRAL PILLAR',
    type: 'BACK',
    subType: 'BACK',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, (put, rect) => {
      rect(4, 0, 11, 19, '#62739e');
      rect(5, 0, 3, 19, '#9eb1db');
      rect(6, 0, 1, 19, '#cfdcf7');
      rect(10, 0, 1, 19, '#7a8cb8');
      rect(13, 0, 2, 19, '#3e4a6e');
      // Gold-trimmed marble capital & plinth
      rect(2, 0, 15, 2, '#d5e1f7');
      rect(3, 2, 13, 1, '#d9a452');
      rect(2, 17, 15, 2, '#8b9ec9');
      rect(3, 16, 13, 1, '#52618a');
    })
  });

  // 8. Carved Marble Arch Spandrels (Left & Right — frame open sky inside the castle!)
  registerHubSprite({
    id: '__hub_arch_l__',
    name: 'ARCH LEFT',
    type: 'BACK',
    subType: 'BACK',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, (put, rect) => {
      rect(0, 0, 19, 3, '#6c7ea8');
      rect(0, 0, 19, 1, '#b8c8e8');
      rect(0, 3, 14, 2, '#5a6b94');
      rect(0, 5, 9, 3, '#4f5f87');
      rect(0, 8, 6, 4, '#47557a');
      rect(0, 12, 4, 7, '#3f4c6e');
      // Inner golden curved arch trim
      rect(14, 3, 5, 1, '#ffd48c');
      rect(9, 5, 5, 1, '#ffd48c');
      rect(6, 8, 3, 1, '#ffd48c');
      rect(4, 11, 2, 2, '#ffd48c');
      rect(3, 13, 1, 6, '#b8c8e8');
    })
  });

  registerHubSprite({
    id: '__hub_arch_r__',
    name: 'ARCH RIGHT',
    type: 'BACK',
    subType: 'BACK',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, (put, rect) => {
      rect(0, 0, 19, 3, '#6c7ea8');
      rect(0, 0, 19, 1, '#b8c8e8');
      rect(5, 3, 14, 2, '#5a6b94');
      rect(10, 5, 9, 3, '#4f5f87');
      rect(13, 8, 6, 4, '#47557a');
      rect(15, 12, 4, 7, '#3f4c6e');
      // Inner golden curved arch trim
      rect(0, 3, 5, 1, '#ffd48c');
      rect(5, 5, 5, 1, '#ffd48c');
      rect(10, 8, 3, 1, '#ffd48c');
      rect(13, 11, 2, 2, '#ffd48c');
      rect(15, 13, 1, 6, '#b8c8e8');
    })
  });

  // 9. Luminous Stained-Glass Castle Lancet Window (BACK)
  registerHubSprite({
    id: '__hub_window__',
    name: 'STARLIGHT WINDOW',
    type: 'BACK',
    subType: 'BACK',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, (put, rect) => {
      rect(0, 0, 19, 19, '#2c3654');
      // Stone frame around gothic window
      rect(4, 2, 11, 16, '#8c9fc9');
      rect(5, 1, 9, 2, '#b8c8e8');
      rect(7, 0, 5, 2, '#d9e5fa');
      // Luminous stained-glass interior (iridescent cyan, violet & gold rose)
      rect(5, 3, 9, 14, '#3d79b8');
      rect(6, 2, 7, 15, '#59b2e0');
      rect(7, 4, 5, 5, '#ffd48c');
      rect(8, 5, 3, 3, '#fff6d1');
      rect(6, 10, 7, 6, '#7a6cd4');
      rect(7, 11, 5, 4, '#a698f5');
      // Lead mullions
      rect(9, 2, 1, 15, '#252e47');
      rect(5, 9, 9, 1, '#252e47');
      rect(4, 17, 11, 2, '#b8c8e8');
    })
  });

  // 10. Crenelated Alabaster Castle Parapet (ONE-WAY walkable battlements!)
  registerHubSprite({
    id: '__hub_parapet__',
    name: 'CASTLE PARAPET',
    type: 'SOLID',
    subType: 'ONE-WAY',
    surfaceSound: 'STONE',
    fxColors: { main: '#c5d4f0', light: '#ffffff', secondary: '#55658f' },
    pixels: makePixels(TILE, (put, rect) => {
      // Crenelations across top edge
      rect(1, 0, 5, 4, '#cfdcf7');
      rect(1, 0, 5, 1, '#ffffff');
      rect(7, 0, 5, 4, '#cfdcf7');
      rect(7, 0, 5, 1, '#ffffff');
      rect(13, 0, 5, 4, '#cfdcf7');
      rect(13, 0, 5, 1, '#ffffff');
      // Main cornice beam
      rect(0, 4, 19, 7, '#899bc4');
      rect(0, 4, 19, 1, '#dfe9fc');
      rect(0, 6, 19, 1, '#e6b25c');
      put(3, 6, '#fff0bf');
      put(9, 6, '#fff0bf');
      put(15, 6, '#fff0bf');
      rect(0, 10, 19, 2, '#4a5880');
      // Subtle corbel brackets underneath
      rect(2, 12, 3, 2, '#62739e');
      rect(8, 12, 3, 2, '#62739e');
      rect(14, 12, 3, 2, '#62739e');
    })
  });

  // 11. Fairytale Twilight-Cerulean Castle Tower Spires (Left, Center Finial, Right)
  registerHubSprite({
    id: '__hub_spire_left__',
    name: 'SPIRE LEFT',
    type: 'BACK',
    subType: 'BACK',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, (put, rect) => {
      for (let y = 2; y < 19; y++) {
        const startX = Math.max(0, Math.round(18 - ((y - 2) / 16) * 18));
        for (let x = startX; x < 19; x++) {
          const isEdge = x <= startX + 1;
          const shingle = ((x + y) % 4 === 0) ? '#6190d9' : '#3d63a8';
          put(x, y, isEdge ? '#9bc5ff' : shingle);
        }
      }
      rect(0, 17, 19, 2, '#e6b25c');
    })
  });

  registerHubSprite({
    id: '__hub_spire_mid__',
    name: 'SPIRE CROWN',
    type: 'BACK',
    subType: 'BACK',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, (put, rect) => {
      // Gleaming gold spire finial
      rect(9, 0, 1, 5, '#ffd48c');
      put(9, 0, '#ffffff');
      rect(8, 2, 3, 1, '#ffe6a8');
      // Pointed shingled peak
      for (let y = 4; y < 19; y++) {
        const half = Math.round(((y - 4) / 14) * 9);
        for (let x = 9 - half; x <= 9 + half; x++) {
          const col = x < 8 ? '#5d8cd4' : (x > 11 ? '#2b4985' : '#406ab3');
          put(x, y, col);
        }
        put(9 - half, y, '#9bc5ff');
      }
      rect(0, 17, 19, 2, '#e6b25c');
      put(9, 17, '#fff4cc');
    })
  });

  registerHubSprite({
    id: '__hub_spire_right__',
    name: 'SPIRE RIGHT',
    type: 'BACK',
    subType: 'BACK',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, (put, rect) => {
      for (let y = 2; y < 19; y++) {
        const endX = Math.min(18, Math.round(((y - 2) / 16) * 18));
        for (let x = 0; x <= endX; x++) {
          const isEdge = x >= endX - 1;
          const shingle = ((x + y) % 4 === 0) ? '#2b4985' : '#365899';
          put(x, y, isEdge ? '#1f3463' : shingle);
        }
      }
      rect(0, 17, 19, 2, '#d99e45');
    })
  });

  // 12. Celestial Silvered Balcony & Stage Planks (ONE-WAY)
  registerHubSprite({
    id: '__hub_wood__',
    name: 'CELESTIAL PLANKS',
    type: 'SOLID',
    subType: 'ONE-WAY',
    surfaceSound: 'WOOD',
    fxColors: { main: '#a892c9', light: '#e8dcf7', secondary: '#554773' },
    pixels: makePixels(TILE, (put, rect) => {
      rect(0, 0, 19, 8, '#665b85');
      rect(0, 0, 19, 2, '#c7bde0');
      rect(0, 2, 19, 1, '#988bb8');
      rect(0, 4, 19, 1, '#4b4166');
      rect(0, 7, 19, 1, '#2f2842');
      // Gold rivets & subtle starlight trim
      put(3, 1, '#ffe4a8');
      put(15, 1, '#ffe4a8');
      rect(0, 5, 19, 1, '#7a6d9c');
      put(9, 5, '#d9a452');
    })
  });

  // 13. Floating Moonstone Stepping Slab (ONE-WAY over Starlight Pool!)
  registerHubSprite({
    id: '__hub_stepping_stone__',
    name: 'FLOATING STEP',
    type: 'SOLID',
    subType: 'ONE-WAY',
    surfaceSound: 'STONE',
    fxColors: { main: '#b8d0f2', light: '#ffffff', secondary: '#5ec5f2' },
    pixels: makePixels(TILE, (put, rect) => {
      rect(1, 0, 17, 6, '#7e93bf');
      rect(2, 0, 15, 2, '#ebf3ff');
      rect(1, 2, 17, 1, '#b8cbe8');
      rect(3, 6, 13, 2, '#4a5b85');
      // Glowing levitation cyan rim underneath
      rect(4, 7, 11, 1, '#7ce8ff');
      put(9, 8, '#c8f8ff');
    })
  });

  // 14. Climbable Glowing Moon-Vine Ladder (CLIMBABLE: LADDER)
  registerHubSprite({
    id: '__hub_vine_ladder__',
    name: 'MOON VINES',
    type: 'CLIMBABLE',
    subType: 'LADDER',
    fxColors: { main: '#52c4ad', light: '#b8fff0', secondary: '#2c6b66' },
    pixels: makePixels(TILE, (put, rect) => {
      // Twin braided glowing vines
      rect(4, 0, 2, 19, '#2e7d71');
      rect(5, 0, 1, 19, '#5cd1ba');
      rect(13, 0, 2, 19, '#2e7d71');
      rect(13, 0, 1, 19, '#5cd1ba');
      // Luminous floral rungs
      for (const ry of [3, 9, 15]) {
        rect(5, ry, 9, 2, '#48ab98');
        rect(6, ry, 7, 1, '#8ef0dc');
        put(9, ry, '#ffeaa8');
      }
      put(3, 6, '#7ae0cc');
      put(15, 12, '#7ae0cc');
      put(3, 14, '#f5b3d0');
      put(15, 5, '#a8e8ff');
    })
  });

  // 15. Glowing Levitation Crystal Bounce Pad (BOUNCY: UP — Help Garden Playground!)
  registerHubSprite({
    id: '__hub_bounce_pad__',
    name: 'LEVITATION CRYSTAL',
    type: 'BOUNCY',
    subType: 'UP',
    surfaceSound: 'GLASS',
    fxColors: { main: '#69e0ff', light: '#ffffff', secondary: '#f2b84b' },
    pixels: makePixels(TILE, (put, rect) => {
      // Carved marble base embedded flush into ground
      rect(0, 6, 19, 13, '#586891');
      rect(0, 6, 19, 2, '#c8d6f0');
      rect(1, 8, 17, 10, '#3a466b');
      rect(2, 9, 15, 1, '#d9a452');
      // Glowing cyan-gold floating crystal crown
      rect(3, 2, 13, 4, '#3faad9');
      rect(4, 1, 11, 4, '#7be6ff');
      rect(6, 0, 7, 3, '#d9fbff');
      rect(8, 1, 3, 2, '#ffffff');
      // Upward chevron accent
      put(9, 11, '#9beeff');
      rect(8, 12, 3, 1, '#69d9ff');
      rect(7, 13, 5, 1, '#4ab5e8');
    })
  });

  // 16. Glowing Crystal Sanctuary Trees (Trunk + Canopy + Crown)
  registerHubSprite({
    id: '__hub_tree_trunk__',
    name: 'ASTRAL TRUNK',
    type: 'BACK',
    subType: 'BACK',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, (put, rect) => {
      rect(7, 0, 5, 19, '#7f8fb5');
      rect(8, 0, 2, 19, '#c2d0eb');
      rect(11, 0, 1, 19, '#515f85');
      // Subtle horizontal silver-birch bark lines + faint cyan moss
      rect(8, 4, 2, 1, '#66769c');
      rect(9, 10, 2, 1, '#66769c');
      rect(7, 15, 2, 1, '#58c4b0');
      rect(6, 17, 7, 2, '#697aa3');
    })
  });

  registerHubSprite({
    id: '__hub_tree_canopy__',
    name: 'ASTRAL LEAVES',
    type: 'BACK',
    subType: 'BACK',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, (put, rect) => {
      rect(2, 2, 15, 15, '#2c7d78');
      rect(1, 4, 17, 11, '#3ca399');
      rect(3, 1, 13, 13, '#4fc2b4');
      rect(5, 3, 9, 8, '#79dfd0');
      rect(6, 4, 5, 4, '#b8f7ed');
      // Glowing fairy blossom flecks
      put(4, 6, '#ffe6a8');
      put(13, 5, '#f5b8da');
      put(10, 12, '#a8e8ff');
      put(6, 14, '#ffe6a8');
      put(14, 11, '#ffffff');
    })
  });

  // 17. Warm Ethereal Starlight Lantern (LIGHT GLOW!)
  const lanternGlow = makePixels(LIGHT_GLOW_SIZE, (put) => {
    const cx = 19;
    const cy = 17;
    for (let y = 0; y < LIGHT_GLOW_SIZE; y++) {
      for (let x = 0; x < LIGHT_GLOW_SIZE; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d < 5) put(x, y, '#fff0bcc8');
        else if (d < 10.5) put(x, y, '#f2b85c5e');
        else if (d < 16.5) put(x, y, '#8cc8ff24');
      }
    }
  });
  registerHubSprite({
    id: '__hub_lantern__',
    name: 'STARLIGHT LANTERN',
    type: 'LIGHT',
    subType: 'LIGHT GLOW',
    lightColor: '#f5be64',
    lightOpts: { ...defaultLightOpts(), glowBehavior: 'PULSATING', glowStyle: 'ADDITIVE GLOW' },
    glowPixels: lanternGlow,
    glowHaloRgb: { r: 245, g: 190, b: 100 },
    pixels: makePixels(TILE, (put, rect) => {
      // Slender silver-indigo lamp stand
      rect(8, 12, 3, 7, '#4c597d');
      rect(9, 12, 1, 7, '#99add6');
      rect(7, 18, 5, 1, '#798cb5');
      // Lantern crown & floating starlight flame
      put(9, 2, '#ffd48c');
      rect(6, 3, 7, 1, '#58678f');
      rect(5, 4, 9, 1, '#8c9fc9');
      rect(6, 5, 7, 6, '#f5b453');
      rect(7, 6, 5, 4, '#fff7d4');
      put(9, 7, '#ffffff');
      rect(6, 5, 1, 6, '#434f73');
      rect(12, 5, 1, 6, '#434f73');
      rect(6, 11, 7, 1, '#8c9fc9');
    })
  });

  // 18. Twilight Celestial Sky Lights + Stars + Clouds + Fireflies + Pool Mist
  registerHubSprite({
    id: '__hub_sky_top__',
    name: 'ASTRAL ZENITH',
    type: 'LIGHT',
    subType: 'TOP LIGHT',
    lightColor: '#31407a',
    lightOpts: defaultLightOpts(),
    pixels: createEmptyPixels(TILE)
  });

  registerHubSprite({
    id: '__hub_sky_fill__',
    name: 'ASTRAL HORIZON',
    type: 'LIGHT',
    subType: 'FILL LIGHT',
    lightColor: '#2c4a70',
    lightOpts: defaultLightOpts(),
    pixels: createEmptyPixels(TILE)
  });

  registerHubSprite({
    id: '__hub_stars__',
    name: 'HUB STARS',
    type: 'ENVIRONMENT',
    subType: 'STARS',
    envOpts: { ...defaultEnvOpts(), intensity: 'NORMAL' },
    pixels: createEmptyPixels(TILE)
  });

  registerHubSprite({
    id: '__hub_clouds__',
    name: 'HUB CLOUDS',
    type: 'ENVIRONMENT',
    subType: 'CLOUDS',
    envOpts: { ...defaultEnvOpts(), intensity: 'SUBTLE' },
    pixels: createEmptyPixels(TILE)
  });

  registerHubSprite({
    id: '__hub_dust__',
    name: 'HUB FIREFLIES',
    type: 'ENVIRONMENT',
    subType: 'VILLAGE DUST',
    envOpts: { ...defaultEnvOpts(), intensity: 'NORMAL' },
    pixels: createEmptyPixels(TILE)
  });

  registerHubSprite({
    id: '__hub_mist__',
    name: 'POOL MIST',
    type: 'ENVIRONMENT',
    subType: 'MIST',
    envOpts: { ...defaultEnvOpts(), intensity: 'SUBTLE' },
    pixels: createEmptyPixels(TILE)
  });

  // 19. Breathable Starlight Reflecting Pool Water
  registerHubSprite({
    id: '__hub_water__',
    name: 'STARLIGHT POOL',
    type: 'LIQUID',
    subType: 'WATER',
    liquidOpts: { ...defaultLiquidOpts(), breathable: true, thick: false, hazard: 'NONE' },
    fxColors: { main: '#5ec5f2', light: '#c8f8ff', secondary: '#26618c' },
    liquidColors: { body: '#2e86b8', foam: '#c8f8ff', deep: '#1b517a' },
    pixels: makePixels(TILE, (put, rect) => {
      rect(0, 0, 19, 19, '#2c80b3cc');
      rect(0, 0, 19, 3, '#68cef2cc');
      rect(2, 5, 6, 1, '#b8f4ffaa');
      rect(10, 9, 6, 1, '#94e4ff88');
      put(5, 13, '#fff0c299');
      put(14, 15, '#b8f4ff99');
    })
  });

  // 20. Carved Alabaster Garden Bench (Sittable!)
  registerHubSprite({
    id: '__hub_bench__',
    name: 'GARDEN BENCH',
    type: 'THING',
    subType: 'BEHIND',
    poseAction: 'SIT',
    thingOpts: defaultThingOpts(),
    pixels: makePixels(TILE, (put, rect) => {
      // Backrest & cushion
      rect(1, 8, 17, 2, '#9eb1db');
      rect(1, 8, 17, 1, '#e6eefc');
      rect(1, 12, 17, 2, '#8b9ec9');
      rect(1, 12, 17, 1, '#d6e3fa');
      // Carved marble legs & gold side flourishes
      rect(2, 14, 2, 5, '#596991');
      rect(15, 14, 2, 5, '#596991');
      rect(2, 7, 2, 6, '#6e7fa8');
      rect(15, 7, 2, 6, '#6e7fa8');
      put(3, 8, '#ffd48c');
      put(15, 8, '#ffd48c');
    })
  });

  // 21. Harmony Stage Instruments: Astral Felt Grand Piano + Celestial Concert Harp!
  registerHubSprite({
    id: '__hub_piano__',
    name: 'ASTRAL PIANO',
    type: 'INSTRUMENT',
    subType: 'KEYBOARD',
    instrumentOpts: { ...defaultInstrumentOpts(), voice: 'FELT_PIANO', octave: 4, reverb: 0.52 },
    fxColors: { main: '#f2a852', light: '#fff2cc', secondary: '#343e63' },
    pixels: makePixels(TILE, (put, rect) => {
      rect(2, 4, 15, 9, '#2b3352');
      rect(3, 3, 13, 2, '#4c5a8a');
      rect(3, 3, 13, 1, '#98add9');
      rect(2, 11, 15, 3, '#f7f4ee');
      for (let x = 4; x <= 14; x += 3) rect(x, 11, 1, 2, '#1d2236');
      rect(3, 14, 2, 5, '#2b3352');
      rect(14, 14, 2, 5, '#2b3352');
      rect(6, 6, 7, 3, '#e6a245');
      rect(7, 7, 5, 1, '#fff0c2');
    })
  });

  registerHubSprite({
    id: '__hub_harp__',
    name: 'CELESTIAL HARP',
    type: 'INSTRUMENT',
    subType: 'KEYBOARD',
    instrumentOpts: { ...defaultInstrumentOpts(), voice: 'HARP', octave: 4, reverb: 0.58 },
    fxColors: { main: '#ffd48c', light: '#ffffff', secondary: '#7ce8ff' },
    pixels: makePixels(TILE, (put, rect) => {
      // Sculpted golden harp frame
      rect(4, 2, 2, 16, '#d99e42');
      rect(4, 2, 1, 16, '#ffe6a8');
      rect(5, 2, 9, 2, '#ffd48c');
      rect(12, 3, 3, 2, '#e6a84c');
      rect(13, 5, 2, 4, '#d99e42');
      rect(11, 9, 2, 4, '#d99e42');
      rect(9, 13, 3, 3, '#e6a84c');
      rect(3, 17, 11, 2, '#c48633');
      rect(4, 17, 9, 1, '#ffe6a8');
      // Shimmering starlight harp strings
      rect(7, 4, 1, 13, '#b8f4ff');
      rect(9, 4, 1, 11, '#e6fbff');
      rect(11, 4, 1, 8, '#b8f4ff');
      put(5, 1, '#ffffff');
    })
  });

  // 22. Shimmering Home Portal Shrine (2 animated frames -> warps back to player's Home World!)
  const makePortalFrame = phase => makePixels(TILE, (put, rect) => {
    rect(2, 1, 15, 18, '#62739e');
    rect(3, 0, 13, 2, '#cfdcf7');
    rect(2, 1, 1, 18, '#9eb1db');
    rect(4, 2, 11, 17, '#141b36');
    rect(5, 3, 9, 15, phase === 0 ? '#2f6ea8' : '#3d86bf');
    rect(6, 5, 7, 11, phase === 0 ? '#69d9ff' : '#f5a952');
    rect(8, 7, 3, 7, '#fff7dc');
    put(6, phase === 0 ? 4 : 14, '#ffe4a8');
    put(12, phase === 0 ? 13 : 5, '#b8f4ff');
    put(9, 0, '#ffd48c');
  });
  registerHubSprite({
    id: '__hub_portal_home__',
    name: 'HOME PORTAL',
    type: 'TRANSPORTING',
    subType: 'PORTAL',
    customText: HUB_HOME_DEST_TOKEN,
    fps: 4,
    fxColors: { main: '#69d9ff', light: '#fff7dc', secondary: '#f5a952' },
    framePixels: [makePortalFrame(0), makePortalFrame(1)]
  });

  // 23. Friendly Pixo Garden Keeper NPC (29x29 INTERACTING Spirit — 2 gentle floating frames!)
  const makePixoNpcFrame = bobY => makePixels(INTERACT_DEFAULT_SIZE, (put, rect) => {
    const oy = 7 + bobY;
    // Soft floating starlight aura halo
    rect(9, oy - 3, 11, 1, '#ffd48c66');
    rect(8, oy - 2, 13, 1, '#ffe6a899');
    put(6, oy + 4, '#9beeff88');
    put(22, oy + 6, '#ffd48c88');
    // Ground hover shadow
    rect(10, 26, 9, 2, '#0d122666');
    // Crisp retro white-bezel Pixo pixel buddy
    rect(8, oy, 13, 15, '#121624');
    rect(9, oy + 1, 11, 13, '#f4f7ff');
    rect(10, oy + 2, 9, 8, '#121624');
    // Glowing orange Pixo screen face
    rect(11, oy + 3, 7, 6, '#e87c2e');
    rect(11, oy + 3, 7, 2, '#fb9d5e');
    // Cute pixel eyes & happy smile
    put(12, oy + 5, '#121624');
    put(16, oy + 5, '#121624');
    rect(13, oy + 7, 3, 1, '#121624');
    if (bobY === 1) put(14, oy + 8, '#121624');
    // Front bezel details
    rect(10, oy + 11, 2, 1, '#262d42');
    rect(15, oy + 11, 4, 1, '#262d42');
    // Tiny hovering pedestal base
    rect(11, oy + 15, 7, 2, '#c8d6f0');
    rect(12, oy + 16, 5, 1, '#8c9fc9');
  });
  registerHubSprite({
    id: '__hub_pixo_guide__',
    name: 'PIXO KEEPER',
    type: 'INTERACTING',
    subType: 'INTERACTING',
    size: INTERACT_DEFAULT_SIZE,
    fps: 2,
    fxColors: { main: '#fb9d5e', light: '#fff2cc', secondary: '#7ce8ff' },
    framePixels: [makePixoNpcFrame(0), makePixoNpcFrame(1)],
    interactOpts: {
      ...defaultInteractOpts(),
      solid: false,
      font: 'WHITE',
      script: [
        'Welcome to the World Between Worlds, [name]! Walk left for the Help Garden, or right for the Harmony Stage & Starlight Pool! /plays chime',
        'New to Spritelab? Read the glowing garden stones on the left, or say "help", "build", "music", or "online"! /plays voice',
        'Hears hi or hello or hey: Hi [name]! Welcome to the Sanctuary — make yourself at home! /plays chime',
        'Hears help or guide or new: Head left into the Help Garden to try bounce crystals, climbing vines, and quick tips! /plays sparkle',
        'Hears build or create or draw: Step through the glowing Home Portal on the far left, press B, then click + CREATE! /plays sparkle',
        'Hears music or piano or harp or jam: Walk right to the Harmony Stage — play the Piano or Harp and everyone online hears it! /plays harp chord',
        'Hears online or friends or discover: Open DISCOVER up top to visit public worlds, invite friends, or join parties! /plays wind chime',
        'Hears bye: Safe travels between worlds, [name]! /plays pop'
      ].join('\n')
    }
  });

  // 24. Luminous Moonstone Runic Guide Pedestals (Help Garden Signs!)
  const guideStonePixels = makePixels(TILE, (put, rect) => {
    // Sculpted marble obelisk pedestal
    rect(5, 15, 9, 4, '#6b7da8');
    rect(4, 17, 11, 2, '#8b9ec9');
    rect(4, 2, 11, 13, '#8f9fc7');
    rect(5, 1, 9, 14, '#c7d5f0');
    rect(6, 0, 7, 2, '#eef4ff');
    // Recessed indigo tablet face with glowing aqua/gold rune lines
    rect(6, 3, 7, 10, '#283354');
    rect(7, 4, 5, 1, '#ffd48c');
    rect(7, 6, 5, 1, '#7ce8ff');
    rect(7, 8, 4, 1, '#7ce8ff');
    rect(7, 10, 5, 1, '#b8a8ff');
  });

  registerHubSprite({
    id: '__hub_sign_welcome__',
    name: 'SANCTUARY STONE',
    type: 'TEXTUAL',
    subType: 'READABLE',
    customText: 'THE WORLD BETWEEN WORLDS\nA PEACEFUL SANCTUARY & HELP GARDEN. WALK LEFT TO LEARN THE BASICS & REACH YOUR HOME PORTAL, OR RIGHT FOR MUSIC & THE STARLIGHT POOL!',
    pixels: guideStonePixels
  });

  registerHubSprite({
    id: '__hub_sign_basics__',
    name: 'GUIDE · BASICS',
    type: 'TEXTUAL',
    subType: 'READABLE',
    customText: 'HELP GARDEN · 1. BASICS\nWALK WITH A / D AND JUMP WITH W. PRESS SPACE TO SIT ON BENCHES, READ STONES, TALK TO PIXO, OR PLAY INSTRUMENTS. PRESS ENTER TO SPEAK!',
    pixels: guideStonePixels
  });

  registerHubSprite({
    id: '__hub_sign_build__',
    name: 'GUIDE · CREATING',
    type: 'TEXTUAL',
    subType: 'READABLE',
    customText: 'HELP GARDEN · 2. CREATING\nIN YOUR OWN WORLD, PRESS B FOR BUILD MODE AND CLICK + CREATE ON THE RIGHT TO DRAW BLOCKS, WATER, LIGHTS, BODIES, OR INTERACTING NPCS!',
    pixels: guideStonePixels
  });

  registerHubSprite({
    id: '__hub_sign_rules__',
    name: 'GUIDE · ONLINE',
    type: 'TEXTUAL',
    subType: 'READABLE',
    customText: 'HELP GARDEN · 3. ONLINE & CREATOR INTEGRITY\nOPEN DISCOVER UP TOP TO EXPLORE WORLDS OR INVITE FRIENDS. YOUR CREATIONS STAY LOCKED BY DEFAULT — ENABLE REMIXABLE ONLY WHEN YOU WANT OTHERS TO DOUBLE-CLICK PICK UP AND REMIX WITH CREDIT.',
    pixels: guideStonePixels
  });

  registerHubSprite({
    id: '__hub_sign_music__',
    name: 'HARMONY STAGE',
    type: 'TEXTUAL',
    subType: 'READABLE',
    customText: 'HARMONY STAGE\nPRESS SPACE AT THE ASTRAL PIANO OR CELESTIAL HARP TO PLAY LIVE MUSIC — EVERYONE IN THE HUB CAN HEAR YOUR DUET!',
    pixels: guideStonePixels
  });

  registerHubSprite({
    id: '__hub_sign_overlook__',
    name: 'STARLIGHT OVERLOOK',
    type: 'TEXTUAL',
    subType: 'READABLE',
    customText: 'STARLIGHT OVERLOOK\nPRESS TAB ANYTIME TO HIDE MENUS AND TAKE IN THE VIEW, OR SCROLL YOUR MOUSE WHEEL TO ZOOM IN AND OUT!',
    pixels: guideStonePixels
  });

  // 25. Swaying Pastel Moon-Blossoms (FURRY CLUSTER!)
  registerHubSprite({
    id: '__hub_flower__',
    name: 'MOON BLOSSOMS',
    type: 'THING',
    subType: 'FURRY',
    thingOpts: { ...defaultThingOpts(), style: 'NORMAL', layout: 'CLUSTER', ripMode: 'FLOAT' },
    fxColors: { main: '#a8e8ff', light: '#ffe6a8', secondary: '#4eb8a3' },
    pixels: makePixels(TILE, (put, rect) => {
      rect(5, 12, 1, 7, '#3d9989');
      rect(12, 11, 1, 8, '#3d9989');
      rect(8, 14, 1, 5, '#55bfa8');
      put(4, 15, '#55bfa8');
      put(13, 15, '#55bfa8');
      rect(4, 10, 3, 2, '#f5b3d9');
      put(5, 11, '#fff6cc');
      rect(11, 9, 3, 2, '#8ce6ff');
      put(12, 10, '#ffffff');
      rect(7, 13, 3, 2, '#c8b3ff');
      put(8, 13, '#fff6cc');
    })
  });

  // 26. Hanging Royal Twilight & Gold Sanctuary Banners (CLOTHY THING!)
  registerHubSprite({
    id: '__hub_banner__',
    name: 'SANCTUARY BANNER',
    type: 'THING',
    subType: 'CLOTHY',
    thingOpts: { ...defaultThingOpts(), layout: 'SINGLE', lightweight: true },
    fxColors: { main: '#4f6ec7', light: '#ffd48c', secondary: '#2f4587' },
    pixels: makePixels(TILE, (put, rect) => {
      rect(3, 0, 13, 2, '#8b9ec9');
      rect(4, 1, 11, 1, '#ffd48c');
      rect(4, 2, 11, 11, '#37509c');
      rect(5, 3, 9, 9, '#4c6cc4');
      // Starlight gold diamond emblem
      put(9, 5, '#fff4cc');
      rect(8, 6, 3, 1, '#ffd48c');
      rect(7, 7, 5, 1, '#fff4cc');
      rect(8, 8, 3, 1, '#ffd48c');
      put(9, 9, '#fff4cc');
      // Swallowtail hem + gold tassels
      rect(4, 13, 4, 2, '#2b4080');
      rect(11, 13, 4, 2, '#2b4080');
      rect(5, 15, 2, 2, '#ffd48c');
      rect(12, 15, 2, 2, '#ffd48c');
      put(9, 13, '#7ce8ff');
    })
  });

  // 27. Glowing Ethereal Sanctuary Wisps (DRIFTY THING!)
  registerHubSprite({
    id: '__hub_wisp__',
    name: 'STARLIGHT WISP',
    type: 'THING',
    subType: 'DRIFTY',
    thingOpts: { ...defaultThingOpts(), lightweight: true, driftyParticles: true },
    fxColors: { main: '#8ae8ff', light: '#fff6d1', secondary: '#b89eff' },
    pixels: makePixels(TILE, (put, rect) => {
      rect(7, 5, 5, 1, '#8ae8ff66');
      rect(6, 6, 7, 5, '#9beeff88');
      rect(7, 7, 5, 3, '#d4f8ffbb');
      rect(8, 7, 3, 2, '#fff8dcee');
      put(9, 8, '#ffffff');
      rect(7, 11, 4, 1, '#b89eff55');
      put(5, 9, '#ffd888aa');
      put(13, 7, '#a6ecffaa');
      put(11, 12, '#8ae8ff66');
    })
  });

  // 28. Built-in Original Spritelab Hub Theme ("LANTERN PLAZA", cozy ethereal acoustic loop)
  registerHubSprite({
    id: '__hub_theme__',
    name: 'HUB THEME · LANTERN PLAZA',
    type: 'MUSIC',
    subType: 'AUTO LOOP',
    pixels: createEmptyPixels(TILE),
    musicOpts: sanitizeMusicOpts({
      preset: 'HUB_PLAZA',
      bpm: 94,
      steps: 64,
      scale: 'MAJOR',
      rootMidi: 60,
      melodyVoice: 'KALIMBA',
      harmonyVoice: 'FELT_PIANO',
      bassVoice: 'GUITAR',
      volume: 0.72,
      reverb: 0.52,
      swing: 0.08,
      chanVols: { melody: 0.92, harmony: 0.76, bass: 0.88, drums: 0.40 },
      hideInPlay: true,
      range: 28,
      melody: [
        [0, 72, 3], [3, 76, 3], [6, 74, 2], [8, 72, 4], [12, 69, 2], [14, 72, 2],
        [16, 74, 3], [19, 76, 3], [22, 79, 4], [26, 76, 2], [28, 74, 4],
        [32, 76, 3], [35, 74, 3], [38, 72, 2], [40, 71, 4], [44, 69, 2], [46, 72, 2],
        [48, 74, 3], [51, 72, 3], [54, 69, 2], [56, 72, 3], [59, 74, 3], [62, 76, 2]
      ],
      harmony: [
        [0, 64, 6], [0, 69, 6], [8, 65, 6], [8, 69, 6],
        [16, 67, 6], [16, 71, 6], [24, 64, 6], [24, 67, 6],
        [32, 67, 6], [32, 71, 6], [40, 64, 6], [40, 71, 6],
        [48, 65, 6], [48, 69, 6], [56, 65, 6], [56, 67, 6]
      ],
      bass: [
        [0, 53, 4], [4, 60, 3], [8, 57, 4], [12, 60, 3],
        [16, 55, 4], [20, 62, 3], [24, 59, 4], [28, 62, 3],
        [32, 52, 4], [36, 59, 3], [40, 45, 4], [44, 52, 3],
        [48, 50, 4], [52, 57, 3], [56, 43, 4], [60, 50, 3]
      ],
      drums: [
        [0, 0], [6, 2], [8, 3], [14, 2],
        [16, 0], [22, 2], [24, 3], [30, 2],
        [32, 0], [38, 2], [40, 3], [46, 2],
        [48, 0], [54, 2], [56, 3], [62, 2]
      ]
    })
  });

  // 29. Sanctuary Landmarks (PLACES)
  const addPlace = (id, label) => registerHubSprite({
    id,
    name: label,
    type: 'PLACES',
    subType: 'LABEL',
    customText: label,
    pixels: createEmptyPixels(TILE)
  });
  addPlace('__hub_place_plaza__', 'SPRITELAB HUB');
  addPlace('__hub_place_garden__', 'HELP GARDEN');
  addPlace('__hub_place_portal__', 'HOME PORTAL');
  addPlace('__hub_place_stage__', 'HARMONY STAGE');
  addPlace('__hub_place_pond__', 'STARLIGHT POOL');
}

export function getBuiltinHubSprite(id) {
  if (!isBuiltinHubSpriteId(id)) return null;
  buildHubSpritesOnce();
  return builtinHubSprites.get(id) || null;
}

export function getHubWorld() {
  buildHubSpritesOnce();
  if (hubWorldSingleton) return hubWorldSingleton;

  const bg = {};
  const main = {};
  const fg = {};
  const setBg = (tx, ty, id) => { bg[`${tx},${ty}`] = id; };
  const setMain = (tx, ty, id) => { main[`${tx},${ty}`] = id; };

  // =========================================================================
  // ETHEREAL ATMOSPHERE EMITTERS (Collision-free sky row + full-span coverage)
  // =========================================================================
  for (const lx of [-20, -4, 12, 24]) {
    setBg(lx, -8, '__hub_sky_top__');
  }
  for (const lx of [-18, -2, 14, 26]) {
    setBg(lx, -9, '__hub_sky_fill__');
  }
  for (const sx of [-16, 0, 16]) {
    setBg(sx, -8, '__hub_stars__');
    setBg(sx + 2, -8, '__hub_clouds__');
  }
  setBg(-9, -4, '__hub_dust__');
  setBg(0, -1, '__hub_dust__');
  setBg(15, -2, '__hub_dust__');
  setBg(-20, -1, '__hub_mist__');
  setBg(19, 0, '__hub_mist__');

  // =========================================================================
  // 1. CENTER: THE ASTRAL CASTLE COURTYARD (tx = -7 .. +7, Spawn at 0, 0)
  //    Crowned overhead by the floating pixel-art SPRITELAB logo monument!
  // =========================================================================
  for (let tx = -7; tx <= 7; tx++) {
    setMain(tx, 1, '__hub_marble__');
    setMain(tx, 2, '__hub_island_under__');
  }
  for (let tx = -5; tx <= 5; tx++) {
    setMain(tx, 3, '__hub_island_under__');
  }
  setBg(-6, 3, '__hub_hanging_vine__');
  setBg(-2, 4, '__hub_hanging_vine__');
  setBg(2, 4, '__hub_hanging_vine__');
  setBg(6, 3, '__hub_hanging_vine__');
  setBg(-1, 4, '__hub_crystal_shard__');
  setBg(0, 4, '__hub_crystal_shard__');
  setBg(1, 4, '__hub_crystal_shard__');

  // Twin Flanking Castle Towers (West: tx = -7..-5, East: tx = +5..+7)
  for (const towerSide of [-6, 6]) {
    const outer = towerSide < 0 ? -7 : 7;
    const inner = towerSide < 0 ? -5 : 5;
    for (let ty = -4; ty <= 0; ty++) {
      setBg(outer, ty, '__hub_pillar__');
      setBg(inner, ty, '__hub_pillar__');
      setBg(towerSide, ty, ty === -3 ? '__hub_window__' : '__hub_castle_wall__');
    }
    // Walkable battlement parapet crowning each tower
    setMain(outer, -5, '__hub_parapet__');
    setMain(towerSide, -5, '__hub_parapet__');
    setMain(inner, -5, '__hub_parapet__');
    // Pointed twilight-cerulean fairytale spire peak
    const leftX = Math.min(outer, inner);
    setBg(leftX, -6, '__hub_spire_left__');
    setBg(towerSide, -6, '__hub_spire_mid__');
    setBg(leftX + 2, -6, '__hub_spire_right__');
  }

  // Open Grand Courtyard Archways (parallax floating islands shine through!)
  setBg(-4, -1, '__hub_arch_l__');
  setBg(4, -1, '__hub_arch_r__');
  setBg(-4, 0, '__hub_lantern__');
  setBg(4, 0, '__hub_lantern__');
  setBg(-3, 0, '__hub_bench__');
  setBg(3, 0, '__hub_bench__');
  setMain(-2, 0, '__hub_sign_welcome__');
  setMain(2, 0, '__hub_pixo_guide__');

  // Climbable Moon-Vines along inner tower columns up to Balcony & Castle Roof
  for (let ty = -4; ty <= 0; ty++) {
    setMain(-5, ty, '__hub_vine_ladder__');
    setMain(5, ty, '__hub_vine_ladder__');
  }

  // Elevated Sky Balcony (ty = -2) & Upper Stained-Glass Hall (ty = -3) & Roof Parapet (ty = -4)
  for (let tx = -4; tx <= 4; tx++) {
    setMain(tx, -2, '__hub_wood__');
    setMain(tx, -4, '__hub_parapet__');
  }
  setBg(-4, -3, '__hub_banner__');
  setBg(-3, -3, '__hub_lantern__');
  setBg(-2, -3, '__hub_window__');
  setBg(-1, -3, '__hub_castle_wall__');
  setBg(0, -3, '__hub_window__');
  setBg(1, -3, '__hub_castle_wall__');
  setBg(2, -3, '__hub_window__');
  setBg(3, -3, '__hub_lantern__');
  setBg(4, -3, '__hub_banner__');

  // Floating Pixel-Art SPRITELAB Logo Monument crowning the Castle Sky (tx = -3..+3, ty = -6..-5)
  for (let ry = 0; ry < 2; ry++) {
    for (let rx = 0; rx < 7; rx++) {
      setBg(-3 + rx, -6 + ry, `__hub_logo_${rx}_${ry}__`);
    }
  }
  setBg(-4, -5, '__hub_wisp__');
  setBg(4, -5, '__hub_wisp__');
  setBg(0, -7, '__hub_place_plaza__');

  // =========================================================================
  // 2. WEST WING: THE HELP GARDEN & HOME PORTAL SHRINE (tx = -26 .. -8)
  //    Lush botanical learning walk with interactive crystal bounce pad,
  //    climbing moon-vines, floating Sky-Gazebo, and the Home Portal temple.
  // =========================================================================
  for (let tx = -19; tx <= -8; tx++) {
    setMain(tx, 1, tx === -16 ? '__hub_bounce_pad__' : '__hub_grass__');
    setMain(tx, 2, '__hub_island_under__');
  }
  for (let tx = -18; tx <= -9; tx++) {
    if (tx % 2 === 0) setMain(tx, 3, '__hub_island_under__');
  }
  setBg(-16, 3, '__hub_crystal_shard__');
  setBg(-12, 3, '__hub_hanging_vine__');
  setBg(-9, 3, '__hub_hanging_vine__');

  // Glowing Crystal Trees framing the Help Garden
  for (const treeX of [-11, -19]) {
    setBg(treeX, 0, '__hub_tree_trunk__');
    setBg(treeX, -1, '__hub_tree_trunk__');
    setBg(treeX - 1, -2, '__hub_tree_canopy__');
    setBg(treeX, -2, '__hub_tree_canopy__');
    setBg(treeX + 1, -2, '__hub_tree_canopy__');
    setBg(treeX, -3, '__hub_tree_canopy__');
  }

  // Swaying Moon-Blossoms, Lanterns, Wisps & Newcomer Guide Stones
  setBg(-8, 0, '__hub_lantern__');
  setBg(-9, 0, '__hub_flower__');
  setMain(-10, 0, '__hub_sign_basics__');
  setBg(-12, 0, '__hub_flower__');
  setBg(-13, 0, '__hub_flower__');
  setMain(-14, 0, '__hub_sign_build__');
  setBg(-15, 0, '__hub_flower__');
  setBg(-17, 0, '__hub_flower__');
  setBg(-18, 0, '__hub_lantern__');
  setBg(-10, -1, '__hub_wisp__');
  setBg(-16, -1, '__hub_wisp__');

  // Interactive Sky-Gazebo above the Crystal Bounce Pad (reachable via Bounce OR Moon-Vine!)
  for (let tx = -18; tx <= -14; tx++) {
    setMain(tx, -3, '__hub_wood__');
    setMain(tx, -6, '__hub_parapet__');
  }
  for (let ty = -3; ty <= 0; ty++) {
    setMain(-13, ty, '__hub_vine_ladder__');
  }
  setBg(-18, -4, '__hub_pillar__');
  setBg(-18, -5, '__hub_pillar__');
  setBg(-14, -4, '__hub_pillar__');
  setBg(-14, -5, '__hub_pillar__');
  setBg(-16, -5, '__hub_lantern__');
  setBg(-17, -5, '__hub_banner__');
  setBg(-15, -5, '__hub_banner__');
  setBg(-17, -4, '__hub_bench__');
  setMain(-15, -4, '__hub_sign_rules__');
  setBg(-16, -2, '__hub_place_garden__');

  // Far-West Home Portal Temple Shrine (tx = -26 .. -20)
  for (let tx = -26; tx <= -20; tx++) {
    setMain(tx, 1, '__hub_marble__');
    setMain(tx, 2, '__hub_island_under__');
  }
  for (let tx = -25; tx <= -21; tx++) {
    setMain(tx, 3, '__hub_island_under__');
  }
  setBg(-23, 4, '__hub_crystal_shard__');
  setBg(-25, 4, '__hub_hanging_vine__');
  setBg(-21, 4, '__hub_hanging_vine__');
  for (let ty = -3; ty <= 0; ty++) {
    setBg(-25, ty, '__hub_pillar__');
    setBg(-21, ty, '__hub_pillar__');
  }
  for (let tx = -25; tx <= -21; tx++) {
    setMain(tx, -4, '__hub_parapet__');
  }
  setBg(-24, -5, '__hub_spire_left__');
  setBg(-23, -5, '__hub_spire_mid__');
  setBg(-22, -5, '__hub_spire_right__');
  setBg(-24, -3, '__hub_banner__');
  setBg(-22, -3, '__hub_banner__');
  setBg(-23, -2, '__hub_lantern__');
  setBg(-24, -1, '__hub_wisp__');
  setBg(-22, -1, '__hub_wisp__');
  setBg(-26, 0, '__hub_lantern__');
  setBg(-20, 0, '__hub_flower__');
  setMain(-23, 0, '__hub_portal_home__');
  setBg(-23, -3, '__hub_place_portal__');

  // =========================================================================
  // 3. EAST WING: HARMONY PAVILION & STARLIGHT REFLECTING POOL (tx = +8 .. +27)
  //    Live Felt Piano + Celestial Harp duet stage & glowing breathable water.
  // =========================================================================
  for (let tx = 8; tx <= 15; tx++) {
    setMain(tx, 1, '__hub_marble__');
    setMain(tx, 2, '__hub_island_under__');
  }
  for (let tx = 9; tx <= 14; tx++) {
    setMain(tx, 3, '__hub_island_under__');
  }
  setBg(12, 4, '__hub_crystal_shard__');
  setBg(9, 4, '__hub_hanging_vine__');
  setBg(14, 4, '__hub_hanging_vine__');

  // Elevated Harmony Stage Deck + Canopy Pavilion
  for (let tx = 10; tx <= 14; tx++) {
    setMain(tx, 0, '__hub_wood__');
    setMain(tx, -4, '__hub_parapet__');
  }
  for (let ty = -3; ty <= -1; ty++) {
    setBg(10, ty, '__hub_pillar__');
    setBg(14, ty, '__hub_pillar__');
  }
  setBg(11, -3, '__hub_banner__');
  setBg(12, -3, '__hub_lantern__');
  setBg(13, -3, '__hub_banner__');
  setBg(8, 0, '__hub_lantern__');
  setBg(9, 0, '__hub_bench__');
  setMain(11, -1, '__hub_piano__');
  setMain(13, -1, '__hub_harp__');
  setMain(15, 0, '__hub_sign_music__');
  setBg(12, -5, '__hub_place_stage__');

  // Breathable Starlight Reflecting Pool (tx = 16 .. 22) + Skimming Stepping Stones
  for (let tx = 16; tx <= 22; tx++) {
    setMain(tx, 1, '__hub_water__');
    setMain(tx, 2, '__hub_water__');
    setMain(tx, 3, '__hub_marble__');
    if (tx >= 17 && tx <= 21) setMain(tx, 4, '__hub_island_under__');
  }
  setBg(19, 5, '__hub_crystal_shard__');
  setMain(17, 0, '__hub_stepping_stone__');
  setMain(20, 0, '__hub_stepping_stone__');
  setBg(16, -1, '__hub_wisp__');
  setBg(19, -2, '__hub_wisp__');
  setBg(21, -1, '__hub_wisp__');
  setBg(19, -3, '__hub_place_pond__');

  // Far-East Starlight Overlook Island (tx = 23 .. 27)
  for (let tx = 23; tx <= 27; tx++) {
    setMain(tx, 1, '__hub_grass__');
    setMain(tx, 2, '__hub_island_under__');
  }
  for (let tx = 24; tx <= 26; tx++) {
    setMain(tx, 3, '__hub_island_under__');
  }
  setBg(25, 4, '__hub_crystal_shard__');
  setBg(23, 3, '__hub_hanging_vine__');
  setBg(27, 3, '__hub_hanging_vine__');
  setBg(26, 0, '__hub_tree_trunk__');
  setBg(26, -1, '__hub_tree_trunk__');
  setBg(25, -2, '__hub_tree_canopy__');
  setBg(26, -2, '__hub_tree_canopy__');
  setBg(27, -2, '__hub_tree_canopy__');
  setBg(26, -3, '__hub_tree_canopy__');
  setBg(23, 0, '__hub_lantern__');
  setBg(24, 0, '__hub_flower__');
  setBg(25, 0, '__hub_bench__');
  setMain(27, 0, '__hub_sign_overlook__');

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
