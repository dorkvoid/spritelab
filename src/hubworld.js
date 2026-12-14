import {
  defaultBackOpts,
  defaultEnvOpts,
  defaultInstrumentOpts,
  defaultLightOpts,
  defaultLiquidOpts,
  defaultThingOpts,
  LIGHT_GLOW_SIZE,
  sanitizeMusicOpts,
  TILE
} from './constants.js';
import { createEmptyPixels, pixelsToCanvas } from './utils.js';

/* =========================================================================
   SPRITELAB BUILT-IN HUBWORLD (SHARED TOWN PLAZA, JAM STAGE & HOME PORTAL)
   - Handcrafted pixel-art sprites stored in a read-only Map so the Hub never
     clutters the player's own sprite dock or localStorage saves.
   - Works identically Offline (personal town plaza) & Online (Public Hub room).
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

function registerHubSprite(def) {
  const size = def.size || TILE;
  const framePxList = Array.isArray(def.framePixels) ? def.framePixels : [def.pixels || createEmptyPixels(size)];
  const canvases = framePxList.map(px => pixelsToCanvas(px, size));
  const glowCanvas = def.glowPixels ? pixelsToCanvas(def.glowPixels, LIGHT_GLOW_SIZE) : null;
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
    _fxColors: def.fxColors || { main: '#8a96ad', light: '#cfd9eb', secondary: '#5d677b' },
    _liquidColors: def.liquidColors || null
  };
  builtinHubSprites.set(sp.id, sp);
  return sp;
}

function buildHubSpritesOnce() {
  if (builtinHubSprites.size > 0) return;

  // 1. Cobble Plaza Stone
  registerHubSprite({
    id: '__hub_stone__',
    name: 'HUB STONE',
    type: 'SOLID',
    subType: 'SOLID',
    surfaceSound: 'STONE',
    fxColors: { main: '#7a8499', light: '#b5bfd2', secondary: '#4d5465' },
    pixels: makePixels(TILE, (put, rect) => {
      rect(0, 0, 19, 19, '#2e3340');
      rect(0, 0, 19, 2, '#5a6378');
      rect(0, 2, 19, 1, '#444b5c');
      // Cobble blocks row 1
      rect(1, 4, 8, 6, '#3c4252');
      rect(1, 4, 8, 1, '#545d72');
      rect(10, 4, 8, 6, '#393f4f');
      rect(10, 4, 8, 1, '#4f586d');
      // Cobble blocks row 2
      rect(0, 11, 5, 7, '#383e4e');
      rect(0, 11, 5, 1, '#4d5569');
      rect(6, 11, 9, 7, '#3f4657');
      rect(6, 11, 9, 1, '#586178');
      rect(16, 11, 3, 7, '#353b4a');
      put(4, 6, '#4c5468');
      put(13, 7, '#495266');
      put(10, 14, '#4e576c');
    })
  });

  // 2. Courtyard Grass
  registerHubSprite({
    id: '__hub_grass__',
    name: 'HUB GRASS',
    type: 'SOLID',
    subType: 'SOLID',
    surfaceSound: 'GRASS',
    fxColors: { main: '#57a875', light: '#8ee0a8', secondary: '#4a3d36' },
    pixels: makePixels(TILE, (put, rect) => {
      rect(0, 4, 19, 15, '#3b3330');
      rect(0, 5, 19, 2, '#4c413c');
      rect(0, 0, 19, 4, '#458f64');
      rect(0, 0, 19, 2, '#62b882');
      for (let x = 0; x < 19; x += 3) {
        put(x, 4, '#458f64');
        put(x + 1, 5, '#367551');
      }
      put(3, 9, '#574a44');
      put(11, 12, '#574a44');
      put(15, 8, '#2d2624');
      put(6, 15, '#2d2624');
    })
  });

  // 3. Warm Wood Stage / Balcony Planks (One-Way)
  registerHubSprite({
    id: '__hub_wood__',
    name: 'HUB PLANKS',
    type: 'SOLID',
    subType: 'ONE-WAY',
    surfaceSound: 'WOOD',
    fxColors: { main: '#b87a4b', light: '#e8b07d', secondary: '#6b4228' },
    pixels: makePixels(TILE, (put, rect) => {
      rect(0, 0, 19, 8, '#7a4d30');
      rect(0, 0, 19, 2, '#b37648');
      rect(0, 2, 19, 1, '#965f39');
      rect(0, 7, 19, 1, '#472a19');
      rect(0, 4, 19, 1, '#5c3821');
      put(3, 1, '#d1935e');
      put(14, 1, '#d1935e');
      put(8, 3, '#472a19');
      put(17, 5, '#472a19');
    })
  });

  // 4. Cozy Dark Pavilion Brick Backdrop
  registerHubSprite({
    id: '__hub_brick_back__',
    name: 'HUB WALL',
    type: 'BACK',
    subType: 'BACK',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, (put, rect) => {
      rect(0, 0, 19, 19, '#191c25');
      for (let row = 0; row < 4; row++) {
        const y = row * 5;
        const off = (row % 2) * 5;
        rect(0, y, 19, 4, '#222634');
        for (let bx = off; bx < 19; bx += 10) {
          rect(bx, y, 1, 4, '#151820');
          put(bx + 2, y + 1, '#2b3042');
        }
      }
    })
  });

  // 5. Stone Plaza Pillar
  registerHubSprite({
    id: '__hub_pillar__',
    name: 'HUB PILLAR',
    type: 'BACK',
    subType: 'BACK',
    backOpts: { ...defaultBackOpts(), smartFill: false },
    pixels: makePixels(TILE, (put, rect) => {
      rect(4, 0, 11, 19, '#323847');
      rect(5, 0, 3, 19, '#485064');
      rect(13, 0, 2, 19, '#232833');
      rect(2, 0, 15, 2, '#5a637a');
      rect(3, 2, 13, 1, '#3d4456');
      rect(2, 17, 15, 2, '#4c5468');
    })
  });

  // 6. Pavilion Roof Trim
  registerHubSprite({
    id: '__hub_roof__',
    name: 'HUB ROOF',
    type: 'SOLID',
    subType: 'ONE-WAY',
    surfaceSound: 'WOOD',
    fxColors: { main: '#c45b42', light: '#f09475', secondary: '#6e2e24' },
    pixels: makePixels(TILE, (put, rect) => {
      rect(0, 6, 19, 13, '#7d372a');
      rect(0, 6, 19, 3, '#b8543d');
      rect(0, 9, 19, 1, '#9c4330');
      for (let x = 0; x < 19; x += 4) {
        rect(x, 11, 3, 3, '#944130');
        rect(x + 1, 15, 3, 3, '#692d22');
      }
      rect(0, 18, 19, 1, '#3d1914');
    })
  });

  // 7. Warm Wrought-Iron Plaza Lantern (LIGHT GLOW!)
  const lanternGlow = makePixels(LIGHT_GLOW_SIZE, (put) => {
    const cx = 19;
    const cy = 17;
    for (let y = 0; y < LIGHT_GLOW_SIZE; y++) {
      for (let x = 0; x < LIGHT_GLOW_SIZE; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d < 5) put(x, y, '#ffe6a8cc');
        else if (d < 10) put(x, y, '#f2a85266');
        else if (d < 16) put(x, y, '#e88b3528');
      }
    }
  });
  registerHubSprite({
    id: '__hub_lantern__',
    name: 'HUB LANTERN',
    type: 'LIGHT',
    subType: 'LIGHT GLOW',
    lightColor: '#f2a852',
    lightOpts: { ...defaultLightOpts(), glowBehavior: 'PULSATING', glowStyle: 'ADDITIVE GLOW' },
    glowPixels: lanternGlow,
    glowHaloRgb: { r: 242, g: 168, b: 82 },
    pixels: makePixels(TILE, (put, rect) => {
      rect(8, 11, 3, 8, '#282d3a');
      rect(9, 11, 1, 8, '#444c61');
      rect(6, 3, 7, 1, '#282d3a');
      rect(5, 4, 9, 1, '#3a4154');
      rect(6, 5, 7, 6, '#f29e44');
      rect(7, 6, 5, 4, '#fff2c2');
      rect(6, 5, 1, 6, '#282d3a');
      rect(12, 5, 1, 6, '#282d3a');
      rect(6, 11, 7, 1, '#3a4154');
      put(9, 2, '#5a637a');
    })
  });

  // 8. Twilight Sky Wash + Stars + Subtle Dust Motes
  registerHubSprite({
    id: '__hub_sky__',
    name: 'TWILIGHT SKY',
    type: 'LIGHT',
    subType: 'TOP LIGHT',
    lightColor: '#3c4d82',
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
    id: '__hub_dust__',
    name: 'HUB FIREFLIES',
    type: 'ENVIRONMENT',
    subType: 'VILLAGE DUST',
    envOpts: { ...defaultEnvOpts(), intensity: 'SUBTLE' },
    pixels: createEmptyPixels(TILE)
  });

  // 9. Breathable Reflecting Courtyard Pond
  registerHubSprite({
    id: '__hub_water__',
    name: 'HUB POND',
    type: 'LIQUID',
    subType: 'WATER',
    liquidOpts: { ...defaultLiquidOpts(), breathable: true, thick: false, hazard: 'NONE' },
    fxColors: { main: '#4ba3d8', light: '#a2dff7', secondary: '#255c87' },
    liquidColors: { body: '#2d76a8', foam: '#9be0fa', deep: '#1a496e' },
    pixels: makePixels(TILE, (put, rect) => {
      rect(0, 0, 19, 19, '#2b6f9ecc');
      rect(0, 0, 19, 3, '#57addbcc');
      rect(2, 5, 5, 1, '#8dd4f2aa');
      rect(11, 10, 6, 1, '#6ec1e888');
      put(5, 14, '#56a6d488');
    })
  });

  // 10. Cozy Sittable Plaza Bench
  registerHubSprite({
    id: '__hub_bench__',
    name: 'PLAZA BENCH',
    type: 'THING',
    subType: 'BEHIND',
    poseAction: 'SIT',
    thingOpts: defaultThingOpts(),
    pixels: makePixels(TILE, (put, rect) => {
      rect(1, 8, 17, 2, '#a3683e');
      rect(1, 8, 17, 1, '#c98855');
      rect(1, 12, 17, 2, '#965d35');
      rect(1, 12, 17, 1, '#bf7d4b');
      rect(2, 14, 2, 5, '#333947');
      rect(15, 14, 2, 5, '#333947');
      rect(2, 7, 2, 6, '#3f4657');
      rect(15, 7, 2, 6, '#3f4657');
    })
  });

  // 11. Public Plaza Grand Piano (Interactive Live Instrument!)
  registerHubSprite({
    id: '__hub_piano__',
    name: 'HUB PIANO',
    type: 'INSTRUMENT',
    subType: 'KEYBOARD',
    instrumentOpts: { ...defaultInstrumentOpts(), voice: 'FELT_PIANO', octave: 4, reverb: 0.45 },
    fxColors: { main: '#f28c38', light: '#ffe0b3', secondary: '#2b2d38' },
    pixels: makePixels(TILE, (put, rect) => {
      rect(2, 4, 15, 9, '#242733');
      rect(3, 3, 13, 2, '#383d4f');
      rect(2, 11, 15, 3, '#f2eee8');
      for (let x = 4; x <= 14; x += 3) rect(x, 11, 1, 2, '#1a1c24');
      rect(3, 14, 2, 5, '#242733');
      rect(14, 14, 2, 5, '#242733');
      rect(6, 6, 7, 3, '#f28c38');
      rect(7, 7, 5, 1, '#ffd48c');
    })
  });

  // 12. Shimmering Home Portal (2 animated frames -> warps to player's personal Home World!)
  const makePortalFrame = phase => makePixels(TILE, (put, rect) => {
    rect(2, 1, 15, 18, '#363d4f');
    rect(3, 0, 13, 2, '#5a647d');
    rect(4, 2, 11, 17, '#111624');
    rect(5, 3, 9, 15, phase === 0 ? '#275b8a' : '#2e6fa6');
    rect(6, 5, 7, 11, phase === 0 ? '#5ec5f2' : '#f29c49');
    rect(8, 7, 3, 7, '#fff2d1');
    put(6, phase === 0 ? 4 : 14, '#ffe0a3');
    put(12, phase === 0 ? 13 : 5, '#9be4ff');
  });
  registerHubSprite({
    id: '__hub_portal_home__',
    name: 'HOME PORTAL',
    type: 'TRANSPORTING',
    subType: 'PORTAL',
    customText: HUB_HOME_DEST_TOKEN,
    fps: 4,
    fxColors: { main: '#5ec5f2', light: '#fff2d1', secondary: '#f29c49' },
    framePixels: [makePortalFrame(0), makePortalFrame(1)]
  });

  // 13. Town Signposts
  const signPixels = makePixels(TILE, (put, rect) => {
    rect(8, 11, 3, 8, '#5c3a24');
    rect(9, 11, 1, 8, '#7a4f32');
    rect(2, 3, 15, 9, '#8c5a37');
    rect(3, 4, 13, 7, '#b0764a');
    rect(4, 5, 11, 1, '#3b2416');
    rect(4, 7, 9, 1, '#3b2416');
    rect(4, 9, 7, 1, '#3b2416');
  });
  registerHubSprite({
    id: '__hub_sign_welcome__',
    name: 'WELCOME SIGN',
    type: 'TEXTUAL',
    subType: 'READABLE',
    customText: 'WELCOME TO SPRITELAB HUB!\nCHAT (ENTER), JAM ON THE STAGE PIANO, OR USE THE HOME PORTAL TO BUILD YOUR OWN WORLDS.',
    pixels: signPixels
  });

  registerHubSprite({
    id: '__hub_sign_rules__',
    name: 'CREATOR RULES',
    type: 'TEXTUAL',
    subType: 'READABLE',
    customText: 'CREATOR INTEGRITY:\nTHIS HUB IS PROTECTED. YOUR CREATIONS STAY LOCKED BY DEFAULT — TURN ON CLONEABLE ONLY WHEN YOU WANT OTHERS TO COPY WITH CREDIT.',
    pixels: signPixels
  });

  // 14. Interactive Swaying Courtyard Flowers (FURRY CLUSTER!)
  registerHubSprite({
    id: '__hub_flower__',
    name: 'HUB FLOWERS',
    type: 'THING',
    subType: 'FURRY',
    thingOpts: { ...defaultThingOpts(), style: 'NORMAL', layout: 'CLUSTER', ripMode: 'FLOAT' },
    fxColors: { main: '#f29cb8', light: '#ffe694', secondary: '#5eb37f' },
    pixels: makePixels(TILE, (put, rect) => {
      rect(5, 12, 1, 7, '#489668');
      rect(12, 11, 1, 8, '#489668');
      rect(8, 14, 1, 5, '#5eb37f');
      put(4, 15, '#5eb37f');
      put(13, 15, '#5eb37f');
      rect(4, 10, 3, 2, '#f29cb8');
      put(5, 11, '#ffe694');
      rect(11, 9, 3, 2, '#ffd478');
      put(12, 10, '#fff8e2');
      rect(7, 13, 3, 2, '#7fd4ff');
      put(8, 13, '#e8f9ff');
    })
  });

  // 14b. Hanging Terracotta & Gold Plaza Banners (CLOTHY THING!)
  registerHubSprite({
    id: '__hub_banner__',
    name: 'HUB BANNER',
    type: 'THING',
    subType: 'CLOTHY',
    thingOpts: { ...defaultThingOpts(), layout: 'SINGLE', lightweight: true },
    fxColors: { main: '#c95c3c', light: '#ffd48c', secondary: '#8f3923' },
    pixels: makePixels(TILE, (put, rect) => {
      // Wooden rod & top trim
      rect(3, 0, 13, 2, '#5e3c25');
      rect(4, 1, 11, 1, '#ffd48c');
      // Terracotta cloth body
      rect(4, 2, 11, 11, '#b84f34');
      rect(5, 3, 9, 9, '#cf6244');
      // Gold pixel diamond emblem in center
      put(9, 5, '#ffe49e');
      rect(8, 6, 3, 1, '#ffd48c');
      rect(7, 7, 5, 1, '#ffe49e');
      rect(8, 8, 3, 1, '#ffd48c');
      put(9, 9, '#ffe49e');
      // Swallowtail hem + gold tassels
      rect(4, 13, 4, 2, '#9e4028');
      rect(11, 13, 4, 2, '#9e4028');
      rect(5, 15, 2, 2, '#ffd48c');
      rect(12, 15, 2, 2, '#ffd48c');
      put(9, 13, '#ffd48c');
    })
  });

  // 14c. Glowing Twilight Pond Wisps (DRIFTY THING!)
  registerHubSprite({
    id: '__hub_wisp__',
    name: 'PLAZA WISP',
    type: 'THING',
    subType: 'DRIFTY',
    thingOpts: { ...defaultThingOpts(), lightweight: true, driftyParticles: true },
    fxColors: { main: '#8ae8ff', light: '#fff6d1', secondary: '#55b8d9' },
    pixels: makePixels(TILE, (put, rect) => {
      // Soft ethereal twilight firefly-mist orb
      rect(7, 5, 5, 1, '#78d5f566');
      rect(6, 6, 7, 5, '#8ae8ff88');
      rect(7, 7, 5, 3, '#c8f6ffbb');
      rect(8, 7, 3, 2, '#fff7d6ee');
      put(9, 8, '#ffffff');
      rect(7, 11, 4, 1, '#78d5f555');
      put(5, 9, '#ffd888aa');
      put(13, 7, '#a6ecffaa');
      put(11, 12, '#8ae8ff66');
    })
  });

  // 14d. Built-in Original Spritelab Hub Theme ("LANTERN PLAZA", 4-bar cozy acoustic loop in C Major)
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
      reverb: 0.48,
      swing: 0.08,
      chanVols: { melody: 0.92, harmony: 0.76, bass: 0.88, drums: 0.44 },
      hideInPlay: true,
      range: 20,
      // 4-bar twilight plaza chord journey: Fmaj7 -> G6 -> Em7/Am9 -> Dm9/G9sus4
      melody: [
        // Bar 1 (Fmaj7)
        [0, 72, 3], [3, 76, 3], [6, 74, 2], [8, 72, 4], [12, 69, 2], [14, 72, 2],
        // Bar 2 (G6)
        [16, 74, 3], [19, 76, 3], [22, 79, 4], [26, 76, 2], [28, 74, 4],
        // Bar 3 (Em7 -> Am9)
        [32, 76, 3], [35, 74, 3], [38, 72, 2], [40, 71, 4], [44, 69, 2], [46, 72, 2],
        // Bar 4 (Dm9 -> G9sus4)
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

  // 15. Plaza Landmarks (PLACES)
  const addPlace = (id, label) => registerHubSprite({
    id,
    name: label,
    type: 'PLACES',
    subType: 'LABEL',
    customText: label,
    pixels: createEmptyPixels(TILE)
  });
  addPlace('__hub_place_plaza__', 'SPRITELAB HUB');
  addPlace('__hub_place_portal__', 'HOME PORTAL');
  addPlace('__hub_place_stage__', 'JAM STAGE');
  addPlace('__hub_place_pond__', 'COURTYARD POND');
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

  // Twilight Atmosphere (Sky wash, Stars & Fireflies)
  setBg(0, -6, '__hub_sky__');
  setBg(10, -6, '__hub_sky__');
  setBg(-10, -6, '__hub_sky__');
  setBg(0, -5, '__hub_stars__');
  setBg(4, -3, '__hub_dust__');

  // West Garden & Home Portal Terrace (tx = -15 .. -6)
  for (let tx = -15; tx <= -6; tx++) {
    setMain(tx, 1, '__hub_grass__');
    setMain(tx, 2, '__hub_stone__');
  }
  setMain(-15, 0, '__hub_stone__');
  setBg(-12, 0, '__hub_pillar__');
  setBg(-12, -1, '__hub_pillar__');
  setBg(-12, -2, '__hub_pillar__');
  setBg(-8, 0, '__hub_pillar__');
  setBg(-8, -1, '__hub_pillar__');
  setBg(-8, -2, '__hub_pillar__');
  for (let tx = -12; tx <= -8; tx++) setMain(tx, -3, '__hub_roof__');
  setMain(-10, 0, '__hub_portal_home__');
  setBg(-10, -2, '__hub_place_portal__');
  setBg(-11, -2, '__hub_banner__');
  setBg(-9, -2, '__hub_banner__');
  setBg(-14, 0, '__hub_flower__');
  setBg(-13, 0, '__hub_flower__');
  setBg(-7, 0, '__hub_flower__');
  setBg(-6, 0, '__hub_flower__');
  setBg(-11, -1, '__hub_wisp__');
  setBg(-9, -1, '__hub_lantern__');

  // Center Town Square Pavilion (tx = -5 .. 6)
  for (let tx = -5; tx <= 6; tx++) {
    setMain(tx, 1, '__hub_stone__');
    setMain(tx, 2, '__hub_stone__');
  }
  for (let tx = -3; tx <= 4; tx++) {
    for (let ty = -2; ty <= 0; ty++) {
      setBg(tx, ty, (tx === -3 || tx === 4) ? '__hub_pillar__' : '__hub_brick_back__');
    }
    setMain(tx, -3, '__hub_roof__');
  }
  for (let tx = -2; tx <= 3; tx++) {
    setMain(tx, -1, '__hub_wood__');
  }
  setBg(-4, 0, '__hub_lantern__');
  setBg(5, 0, '__hub_lantern__');
  setBg(0, -2, '__hub_lantern__');
  setBg(-2, -2, '__hub_banner__');
  setBg(3, -2, '__hub_banner__');
  setBg(-2, 0, '__hub_bench__');
  setBg(3, 0, '__hub_bench__');
  setMain(-1, 0, '__hub_sign_welcome__');
  setMain(2, 0, '__hub_sign_rules__');
  setBg(0, -4, '__hub_place_plaza__');

  // East Public Jam Stage (tx = 7 .. 13)
  for (let tx = 7; tx <= 13; tx++) {
    setMain(tx, 1, '__hub_stone__');
    setMain(tx, 2, '__hub_stone__');
  }
  for (let tx = 8; tx <= 12; tx++) {
    setMain(tx, 0, '__hub_wood__');
  }
  setBg(8, -1, '__hub_lantern__');
  setBg(12, -1, '__hub_lantern__');
  setBg(9, -1, '__hub_banner__');
  setBg(11, -1, '__hub_banner__');
  setMain(10, -1, '__hub_piano__');
  setBg(10, -3, '__hub_place_stage__');

  // Far East Courtyard Reflecting Pond (tx = 14 .. 20)
  setMain(14, 1, '__hub_grass__');
  setMain(14, 2, '__hub_stone__');
  setBg(14, 0, '__hub_flower__');
  for (let tx = 15; tx <= 18; tx++) {
    setMain(tx, 1, '__hub_water__');
    setMain(tx, 2, '__hub_water__');
    setMain(tx, 3, '__hub_stone__');
  }
  setBg(15, 0, '__hub_wisp__');
  setBg(17, 0, '__hub_wisp__');
  setBg(18, -1, '__hub_wisp__');
  setMain(19, 1, '__hub_grass__');
  setMain(19, 2, '__hub_stone__');
  setMain(20, 0, '__hub_stone__');
  setMain(20, 1, '__hub_stone__');
  setMain(20, 2, '__hub_stone__');
  setBg(19, 0, '__hub_flower__');
  setBg(17, -1, '__hub_place_pond__');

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
    scenery: { layers: [] }
  };
  return hubWorldSingleton;
}
