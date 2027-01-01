import { defaultProfileCard, getWearableSlot, STARTER_TILE_ID, TILE, WEARABLE_SLOTS } from './constants.js';
import { getBuiltinHubSprite, getHubWorld, HUB_WORLD_ID, isHubWorld } from './hubworld.js';
import { createStarterWorld } from './storage.js';
import { clamp } from './utils.js';
import { tileKey } from './world.js';

export const viewport = {
  width: window.innerWidth,
  height: window.innerHeight,
  dpr: Math.min(window.devicePixelRatio || 1, 2),
  sidebarW: 312,
  topbarH: 42,
  stageLeft: 0,
  stageTop: 0
};

/* =========================================================================
   APPLICATION STATE
   Saved sprites library starts completely empty.
   ========================================================================= */
export const state = {
  sprites: [],                // [{ id, name, type, subType, customText, size, fps, stateFps, animMode, frames, states, _canvases, _stateCanvases }]
  worlds: [],                 // [{ id, name, updatedAt, spawn:{x,y}, playerPos:{x,y}, layers:{bg,main,fg} }]
  activeWorldId: null,
  lastPersonalWorldId: null,
  mode: 'PLAY',               // 'PLAY' | 'BUILD'
  buildTool: 'STAMP',         // 'STAMP' | 'RECT' | 'LINE' | 'ERASE' | 'SPAWN' | 'WIRE' | 'LINK' | 'CAPTURE'
  jointKind: 'ROPE',          // 'ROPE' | 'ROD' | 'SPRING' for LINK physics joint tool
  timeScale: 1.0,             // 1.0 | 0.5 | 0.25 People Playground slow-mo physics
  gravityScale: 1.0,          // 1.0 | 0.4 | 0.0 | 1.8 sandbox gravity multiplier
  showWiresInPlay: false,     // Hidden by default; wires appear cleanly inside BUILD Blueprint Wire tool
  showLiveCreateView: true,   // Show floating live canvas previews above other players while they create
  shareLiveCreate: true,      // Broadcast your live canvas strokes to nearby players while the Create Editor is open
  wireInvertMode: false,      // Blueprint Wire tool polarity toggle (false = normal, true = inverted !)
  sidebarLibrary: 'CREATIONS', // 'CREATIONS' | 'BUILDS' | 'COLLECTION'
  buildsSubTab: 'STRUCTURES',  // 'STRUCTURES' | 'TILESETS' inside BUILDS tab
  sidebarFilter: 'ALL',       // 'ALL' | 'TILES' | 'BODIES'
  sidebarSearch: '',          // Live search query across sprite name & creation type/subtype
  selectedSpriteId: null,
  structures: [],             // Saved multi-tile structures ("Builds"): [{ id, name, w, h, tiles, wires, joints, createdAt }]
  selectedStructureId: null,  // Active saved structure held on cursor for one-click auto-placement
  structureFlipX: false,      // Horizontal mirror toggle for held structure (R / X / RMB)
  tilesets: [],               // Aseprite/GameMaker-style Tilesets: [{ id, name, mode, cols, tileType, tileSubType, slots, createdAt }]
  selectedTilesetId: null,    // Active tileset selected in Builds -> Tilesets
  selectedTilesetSlot: -1,    // -1 = Auto-Tile brush (for AUTOTILE sets), >= 0 = manual tile slot index
  brushOrient: 0,             // 0..7 (0/90/180/270 CW, then horizontal flip + CCW 0/-90/-180/-270)
  brushAnim: {
    angle: 0,
    targetAngle: 0,
    scaleX: 1,
    targetScaleX: 1,
    popStart: -10,
    labelUntil: -10,
    labelText: '',
    lastUiTime: 0,
    sparks: []
  },
  equippedBodyId: null,
  activeMotionId: null,
  equippedWearableId: null,
  equippedWearables: { BACK: null, BODY: null, FACE: null, HAT: null },
  equippedHoldableId: null,
  equippedDynamicId: null,
  prefsUpdatedAt: 0,
  bodyMotionBars: {},         // bodyKey ('__wireframe__' | bodySpriteId) -> [id|null x 8]
  profileCard: defaultProfileCard(),
  motionBarOpen: false,
  motionBarSlot: 0,
  chatOpen: false,
  editorOpen: false,
  windowUnfocused: false,
  menusHidden: false,
  speechLogOpen: false,       // Hideable corner speech history log (persisted in sprite_engine_prefs_v3)
  welcomeDone: false,         // Persisted in sprite_engine_prefs_v3 for Switch 2-style first launch
  tutorialDone: false,        // Persisted in sprite_engine_prefs_v3 so Pixo auto-starts only on first visit
  pixoTooltips: true,         // Pixo powers hover tooltips across SPRITELAB (toggleable anytime via ?)
  simTime: 0,                 // Pauses completely in BUILD mode
  uiTime: 0                   // Always runs (for UI & BUILD feedback animations)
};

/* World Build Undo/Redo History (per-world command stack for Ctrl+Z / Ctrl+Y) */
export const worldHistory = {
  undo: [],
  redo: [],
  activeBatch: null
};


/* Runtime interactive & dynamic object simulation state (resets cleanly on respawn / world switch) */
export const runtime = {
  crumbling: new Map(),       // 'tx,ty' -> { state: 'shake'|'gone'|'fadein', timer, duration, waitingClear }
  moving: new Map(),          // 'tx,ty' -> { tx, ty, id, x, y, prevX, prevY, dx, dy, phase }
  deadlyMoving: new Map(),    // 'tx,ty' -> { key, tx, ty, id, orient, x, y, prevX, prevY, dx, dy }
  living: new Map(),          // 'tx,ty' -> { tx, ty, id, x, y, vx, vy, facing, timer }
  dynamics: new Map(),        // 'tx,ty' -> { tx, ty, id, x, y, vx, vy, grounded }
  activators: new Map(),      // 'tx,ty' -> boolean (switch active)
  activatedTiles: new Set(),  // 'tx,ty' -> ACTIVATOR (CHANGE) active state
  switchOverlap: new Set(),   // 'tx,ty' -> SWITCH tiles currently overlapped by player
  doorsOpen: new Set(),       // 'tx,ty' -> open state
  doorAnim: new Map(),        // 'tx,ty' -> smooth open progress (0..1)
  pistons: new Map(),         // 'tx,ty' -> { ext: 0..1, prevExt: 0..1, powered: false }
  platePressed: new Set(),    // 'tx,ty' -> PRESSURE PLATE tiles currently held down
  timerOn: new Set(),         // 'tx,ty' -> TIMER tiles currently high
  proxActive: new Set(),      // 'tx,ty' -> PROXIMITY sensors currently triggered
  switchTimers: new Map(),    // 'tx,ty' -> remaining seconds for TIMED / PULSE switches
  gateOutputs: new Map(),     // 'tx,ty' -> boolean live output of NOT / AND / OR / COUNTER / RANDOMIZER gates
  relayTimers: new Map(),     // 'tx,ty' -> { target: boolean, timer: number, out: boolean } for delayed OR/RELAY
  counterStates: new Map(),   // 'tx,ty' -> { count: number, prevIn: boolean, nextIn: boolean, out: boolean } for COUNTER
  randomStates: new Map(),    // 'tx,ty' -> { prevIn: boolean, nextIn: boolean, out: boolean } for RANDOMIZER
  spawnerCounts: new Map(),   // 'tx,ty' -> [runtimeKey, ...] live spawned objects per SPAWNER
  poweredWires: new Set(),    // wire index -> true when wire carries live signal (post-invert)
  wiredTargets: new Set(),    // 'tx,ty' -> true when tile has >=1 incoming Blueprint wire
  poweredTargets: new Set(),  // 'tx,ty' -> machine targets powered this physics step
  prevPoweredTargets: new Set(), // Previous step's powered set (for rising-edge triggers)
  cameras: [],                // [{ key, tx, ty, id, subType }] cached CAMERA gadgets (O(1) per frame)
  cameraTimers: new Map(),    // 'tx,ty' -> { state: 'holding'|'cooldown', rem: number } for Movie Camera timed holds
  exploded: new Set(),        // 'tx,ty' -> detonated EXPLOSIVE dynamic tiles
  explosiveFuses: new Map(),  // 'tx,ty' -> chain-detonation countdown timer
  grabbedDyn: null,           // { key, offX, offY, wx, wy, vx, vy } | null (PLAY physics grab hand)
  hoverDynKey: null,          // 'tx,ty' | null hovered DYNAMIC body under cursor in PLAY mode
  shockwaves: [],             // [{ x, y, r, maxR, timer, maxTimer, color }]
  screenShake: 0,             // Decaying camera shake impulse on blasts / heavy slams
  flexOffsets: new Map(),     // 'tx,ty' -> { y, vy } spring sag for CRUMBLING (FLEXIBLE)
  thingMotion: new Map(),     // 'layer:tx,ty' -> { subType, layer, tileKey, bend, bendVel, pushX, pushVx, pushY, pushVy, ripple, rippleVel, energy, ripCd } for FURRY / DRIFTY / CLOTHY
  thingParticles: [],         // Active sprite-copy particles for DRIFTY (rising/pushable) & FURRY (land-ripped)
  driftyTiles: [],            // [{ layer, key, tx, ty, id, orient, emitTimer }] cached DRIFTY emitters (zero per-frame scan)
  hasDynamicThings: false,    // Cached O(1) flag: true if world contains any FURRY / DRIFTY / CLOTHY tiles
  collected: new Set(),       // 'tx,ty' -> gathered
  interactFrames: new Map(),  // 'tx,ty' -> frame index
  interactors: [],            // [{ key, tx, ty, id, orient }] cached INTERACTING tiles (O(1) per-tick)
  soundTiles: [],             // [{ key, tx, ty, id, subType }] cached SOUND tiles (O(1) per-tick)
  soundState: new Map(),      // 'tx,ty' -> { wasOverlap, nextAmbientAt }
  musicTiles: [],             // [{ key, tx, ty, id, subType }] cached MUSIC tiles (O(1) per-tick)
  activeWorldMusicKey: null,  // 'tx,ty' | null of active world MUSIC tile
  recentNotes: [],            // [{ note, fullNote, midi, at }] rolling 15-note / 10s window for HEARS-NOTES
  interactMem: new Map(),     // 'tx,ty' -> live Interacting memory
  interactWireActive: new Set(), // 'tx,ty' -> Interacting tiles emitting Blueprint wire signal via /activates
  interactTempTiles: [],      // [{ layer, key, tx, ty, prevId, prevOrient, expiresAt }] for /places
  playerStates: new Set(),    // Area player states (they are / they aren't / mystates!)
  playerNumbers: Object.create(null), // Area player numeric counters (/+1 their coins)
  playerNumberLimits: Object.create(null), // Area player number /limits
  playerPossessions: new Set(), // Area player possessions (/they possess ...)
  pocketItems: new Map(),       // itemKeyLower -> { key, name, spriteId, count, source }
  activePocketKey: null,        // Currently selected pocket slot key in PLAY mode
  playerAutoHeal: true,       // /they don't auto-heal toggle
  playerCantDrown: false,     // /they can't drown toggle
  interactCountdown: null,    // { remaining, lastWhole, invisible } | null for /countdown
  transforming: new Map(),    // 'layer:tx,ty' -> { startSimTime, startCell, lastCell, transitionAt, grantedCycle }
  sparkling: [],              // [{ tx, ty }] cached CHANGING (SPARKLING) tile coords
  bigSparklers: [],           // [{ layer, key, tx, ty, id, mult }] cached BIG_THING (FX: SPARKLE) tiles
  itemThrowers: [],           // [{ key, tx, ty, id, orient, timer }] cached CHANGING (ITEM THROWER)
  changingTouchOverlap: new Set(), // 'tx,ty' -> CHANGING ON TOUCH tiles currently overlapped by player
  actSources: [],             // [{ key, tx, ty, id, subType }] cached ACTIVATOR sources (60Hz zero-scan)
  actLogic: [],               // [{ key, tx, ty, id, subType }] cached NOT / AND / OR-RELAY / COUNTER / RANDOMIZER gates
  actPistons: [],             // [{ key, tx, ty, id, orient }] cached ACTIVATOR pistons
  actSpawners: [],            // [{ key, tx, ty, id, orient }] cached ACTIVATOR object spawners
  actProxTargets: [],         // [{ key, tx, ty, id, type, subType }] cached unwired proximity targets
  machineOverlays: [],        // [{ key, tx, ty, id, type, subType, orient }] cached conveyor/piston/LED overlays
  abyssKillY: 16 * TILE,      // Cached O(1) abyss fall threshold (recomputed on syncRuntimeEntities)
  projectiles: [],            // [{ x, y, vx, vy, life, color, bounces }]
  mount: null,                // { tx, ty, id, subType } | null
  seated: null,               // { tx, ty, layer, key, mode: 'SIT'|'LAY', facing, solidTop } | null
  seatCd: 0,                  // Cooldown preventing instant re-sit on stand up
  seatNeedsDownRelease: false,// Requires S/Down release after moving out of a seat
  swingLine: null,            // { ax, ay, len } | null active HOLDABLE (SWING LINE) grapple
  consumeCd: 0,
  activeViewableId: null,
  teleportCd: 0,
  hurtCd: 0,
  hurtFlash: 0,
  holdSwingTimer: 0,
  dropThruTimer: 0,
  dialogueSource: null,       // { tx, ty } | null
  activeMotion: null,         // { id, startTime, duration, playMode, renderMode, hideBody, particles, fxTick } | null
  companionDyn: null,         // { id, x, y, vx, vy, facing, marker, markerStart, actionTimer, startTime, startDone, lastSoundKey, lastSayKey } | null
  dynamicTriggers: new Map(), // 'tx,ty' -> { startTime, active, lastSoundKey, lastSayKey } for STARTS ON TOUCH Dynamics
  speechBubbles: [],          // [{ id, target, key, wx, wy, text, style, createdAt, duration }]
  motionFxProjectiles: [],    // Legacy decorative launched motion FX sprites
  motionEffects: [],          // Custom Cel-3 Motion Effect particles (local + same-area peers)
  remotePeers: new Map(),     // peerId -> { id, name, color, areaName, x, y, targetX, targetY, facing, pose, bodyId, wear, holdId, mountId, motionId, compId, ... }
  remoteSprites: new Map(),   // Ephemeral visited/published world sprites (never persisted to localStorage so locked creations stay protected!)
  peerSprites: new Map(),     // Ephemeral in-room peer avatar/gear/companion sprites (isolated from remoteSprites so world resyncs never wipe peer bodies!)
  heldForeignSprite: null,    // Currently picked-up foreign sprite held on cursor (placeable freely; drag onto +CREATE to remix if cloneable!)
  worldPickedSpriteId: null,  // Most recent sprite picked up directly from the world viewport (floats over menus when carried to +CREATE)
  spriteDragActive: false,    // True while actively dragging a sprite ghost chip toward +CREATE
  onlineRoom: { active: false, name: 'PLAYER', color: '#7be098' }, // Live server presence mirror for under-player nameplates
  visitingWorld: null         // Ephemeral visited room map (never overwrites or saves into player's local worlds!)
};

export const VISITING_WORLD_ID = '__visiting_room__';

export function isVisitingWorld(worldOrId) {
  if (!worldOrId) return false;
  if (typeof worldOrId === 'string') return worldOrId === VISITING_WORLD_ID;
  return Boolean(worldOrId.isVisiting || worldOrId.id === VISITING_WORLD_ID);
}

/* Player kinematic body (19x19 hitbox aligned with tile grid) */
export const player = {
  x: 0,
  y: 0,
  prevX: 0,
  prevY: 0,
  vx: 0,
  vy: 0,
  w: TILE,
  h: TILE,
  facing: 1,
  grounded: false,
  onSlip: false,
  onSticky: false,
  surfaceSound: 'DEFAULT',
  surfaceColor: null,
  climbing: false,
  climbCooldown: 0,
  onWalkableBack: false,
  walkableJumpCd: 0,
  inLiquid: false,
  inThickLiquid: false,
  swimming: false,
  swimCycle: 0,
  swimTilt: 0,
  swimBubbleTimer: 0,
  diveBubbleTimer: 0,
  liquidExitCd: 0,
  skipExitSplashTimer: 0,
  splashCd: 0,
  liquidHazardTickTimer: 0,
  lastLiquidSurfaceY: 0,
  lastLiquidColors: null,
  coyoteTimer: 0,
  jumpBufTimer: 0,
  jumpCutDone: false,
  airFromJump: false,
  bounceBoostTimer: 0,
  bounceBoostVecY: 0,
  landTimer: 0,
  jumpTimer: 0,
  actTimer: 0,
  respawnTimer: 0,
  fallStartY: 0,
  fallDist: 0,
  runDustTimer: 0,
  stepTimer: 0,
  climbSoundTimer: 0,
  swimSoundTimer: 0,
  sitting: false,
  laying: false,
  running: false,
  sleepZTimer: 0,
  blinkTimer: 3.2,
  blinkDur: 0,
  blinkMaxDur: 0.14,
  talkTimer: 0,
  climbAnimAcc: 0,
  createAnimAcc: 0,
  createBoostUntil: 0,
  scaleX: 1,
  scaleY: 1,
  maxBreath: 10,
  breath: 10,
  maxHealth: 100,
  health: 100,
  healthTrail: 100,
  submerged: false,
  inBreathableLiquid: false,
  breathHudAlpha: 0,
  breathFullDelay: 0,
  breathPopFx: [],            // [{ slot, timer, maxTimer }]
  healthHudAlpha: 0,
  healthFullDelay: 0,
  healthRegenDelay: 0,
  drownTickTimer: 0,
  damageFlashTimer: 0,
  damageFlashKind: 'hurt',    // 'hurt' | 'drown'
  hurtAngle: 0,
  hurtAngVel: 0,
  fallTimer: 0,
  dead: false,
  deathTimer: 0,
  deathMaxTimer: 3.0,
  deathCause: null,           // 'drown' | 'deadly' | 'harmful' | 'fall' | 'abyss'
  deathX: 0,
  deathY: 0,
  deathAngle: 0,
  deathAngVel: 0,
  deathFallRagdoll: false,
  lastSafePos: { x: 0, y: 0, valid: false }
};

/* Smooth camera with damped 1x-5x zoom, PLAY recentering, BUILD panning */
export const camera = {
  x: 9.5,
  y: -8,
  zoom: 3.0,
  targetZoom: 3.0,
  lastZoomText: '',
  lookAheadX: 0,
  initialized: false,
  gridAlpha: 0,               // Smoothly crossfades 0 (PLAY) <-> 1 (BUILD)
  gridCursorAlpha: 0,         // Fades localized radial mouse grid smoothly
  blueprintAlpha: 0,          // Smoothly crossfades 0 (Normal) <-> 1 (Blueprint Wire Mode)
  offsetX: 0,                 // Smoothly compensates for sliding sidebar
  offsetY: 0,                 // Smoothly compensates for sliding topbar
  buildRecenter: false,       // Triggered by CENTER button in BUILD mode
  panVx: 0,                   // Keyboard pan velocity X in BUILD mode
  panVy: 0,                   // Keyboard pan velocity Y in BUILD mode
  activeCamKey: null,         // 'tx,ty' of currently locked CAMERA object in PLAY mode
  activeCamSubType: null,     // 'GAME CAMERA' | 'MOVIE CAMERA' | null
  activeCamName: '',          // Display label of active camera gadget
  letterboxAlpha: 0,          // Smoothly animates 0..1 cinematic letterbox bars
  releaseSpeed: 'SMOOTH',     // Ease-out speed inherited from departing CAMERA gadget
  returningFromCam: false     // True while gliding smoothly back to player after camera release
};

/* Input state */
export const keys = {
  left: false,
  right: false,
  up: false,
  down: false,
  space: false,
  run: false
};

export const pointer = {
  inWorld: false,
  screenX: 0,
  screenY: 0,
  tileX: 0,
  tileY: 0,
  action: null,               // 'stamp' | 'rect' | 'line' | 'eraseBox' | 'erase' | 'pan' | 'midPending' | null
  dragStartTx: 0,
  dragStartTy: 0,
  lastTx: 0,
  lastTy: 0,
  shiftKey: false,
  ctrlKey: false,
  altKey: false,
  lastLeftClick: null,        // { tx, ty, time, layers: { bg, main, fg }, orient: { bg, main, fg }, dragged }
  panStartScreenX: 0,
  panStartScreenY: 0,
  panStartCamX: 0,
  panStartCamY: 0,
  wireStartKey: null,         // 'tx,ty' while dragging WIRE tool
  wirePickKey: null,          // 'tx,ty' for two-click wiring in Blueprint mode
  hoverWireIdx: -1,           // index into world.wires under cursor in Blueprint mode
  hoverPeer: false,           // hovering a live player in PLAY mode
  hoverPeerId: null,          // remote peer id currently hovered (or '__self__')
  jointStartKey: null         // 'tx,ty' while dragging LINK physics joint tool
};

/* World & tile micro-animations / particle effects */
export const worldFX = {
  tileTriggers: new Map(),    // 'layer:tx,ty' -> { startTime }
  bounceTimers: new Map(),    // 'tx,ty' -> remainingSeconds (0..0.24)
  buildPops: new Map(),       // 'layer:tx,ty' -> startUiTime
  buildDissolves: [],         // [{ tx, ty, startUiTime, color }]
  bgFadeIns: new Map(),       // 'tx,ty' -> { startUiTime, duration, startAlpha }
  bgFadeOuts: [],             // [{ key, tx, ty, id, sp, startUiTime, duration, startAlpha, order }]
  bgPlaceOrder: new Map(),    // 'tx,ty' -> monotonically increasing placement order
  bgOrderCounter: 0,
  particles: [],              // [{ x, y, vx, vy, life, maxLife, color, size, gravity }]
  waterRipples: [],           // [{ x, y, timer, maxTimer, maxRx, crownH, color }]
  interactRings: [],          // [{ x, y, timer, maxTimer }]
  cursorPickup: null,         // { startUiTime, tx, ty, color }
  cursorDeselects: [],        // [{ startUiTime, wx, wy, canvas, color, sparks }]
  bodyAnim: null,             // { kind: 'equip'|'swap'|'unequip', startUiTime, duration, prev, sparks, colors }
  gearAnims: [],              // [{ slot: 'HAT'|'FACE'|'BODY'|'BACK'|'HOLD'|'COMPANION'|'MOUNT', kind, startUiTime, duration, prev, next, sparks, colors, ... }]
  charReact: null,            // { slot, kind, startUiTime, duration, facing } — subtle character posture reaction on gear change
  charTransition: null,       // { kind: 'warp_out'|'warp_in'|'enter'|'leave'|'logoff', startUiTime, duration, holdHiddenAfter, color, light, sparks, pixels, onComplete }
  peerTransitions: []         // World-space departure ghosts [{ kind, startUiTime, duration, wx, wy, facing, color, light, name, showNameplate, visual, sparks, pixels }]
};

export const BG_FADE_IN_DUR = 0.42;
export const BG_FADE_OUT_DUR = 0.46;

export function isBgEffectType(type) {
  return type === 'LIGHT' || type === 'ENVIRONMENT' || type === 'PLACES' || type === 'FARBACK';
}

export function seedBgPlaceOrder(world) {
  worldFX.bgPlaceOrder.clear();
  worldFX.bgOrderCounter = 0;
  invalidateBgEffectIndex();
  if (!world || !world.layers || !world.layers.bg) return;
  for (const k in world.layers.bg) {
    worldFX.bgPlaceOrder.set(k, ++worldFX.bgOrderCounter);
  }
}

export function getBgEffectFadeIn(key) {
  const entry = worldFX.bgFadeIns.get(key);
  if (!entry) return 1;
  const p = clamp((state.uiTime - entry.startUiTime) / entry.duration, 0, 1);
  if (p >= 1) return 1;
  const ease = 1 - Math.pow(1 - p, 3);
  return entry.startAlpha + (1 - entry.startAlpha) * ease;
}

export function getBgEffectFadeOut(entry) {
  const p = clamp((state.uiTime - entry.startUiTime) / entry.duration, 0, 1);
  if (p >= 1) return 0;
  const rem = 1 - p;
  return entry.startAlpha * rem * rem;
}

export function startBgEffectFadeIn(key, spriteId) {
  let startAlpha = 0;
  for (let i = worldFX.bgFadeOuts.length - 1; i >= 0; i--) {
    const e = worldFX.bgFadeOuts[i];
    if (e.key === key && e.id === spriteId) {
      startAlpha = Math.max(startAlpha, getBgEffectFadeOut(e));
      worldFX.bgFadeOuts.splice(i, 1);
    }
  }
  worldFX.bgFadeIns.set(key, {
    startUiTime: state.uiTime,
    duration: BG_FADE_IN_DUR,
    startAlpha
  });
}

export function startBgEffectFadeOut(tx, ty, spriteId) {
  const sp = getSpriteById(spriteId);
  if (!sp || !isBgEffectType(sp.type, sp.subType)) return false;
  const key = tileKey(tx, ty);
  let startAlpha = getBgEffectFadeIn(key);
  worldFX.bgFadeIns.delete(key);
  const order = worldFX.bgPlaceOrder.get(key) || 0;
  for (let i = worldFX.bgFadeOuts.length - 1; i >= 0; i--) {
    const e = worldFX.bgFadeOuts[i];
    if (e.key === key && e.id === spriteId) {
      startAlpha = Math.max(startAlpha, getBgEffectFadeOut(e));
      worldFX.bgFadeOuts.splice(i, 1);
    }
  }
  if (startAlpha <= 0.002) return true;
  worldFX.bgFadeOuts.push({
    key,
    tx,
    ty,
    id: spriteId,
    sp,
    startUiTime: state.uiTime,
    duration: BG_FADE_OUT_DUR,
    startAlpha,
    order
  });
  return true;
}

export function pruneBgEffectFades() {
  for (const [key, entry] of worldFX.bgFadeIns.entries()) {
    if (state.uiTime - entry.startUiTime >= entry.duration) {
      worldFX.bgFadeIns.delete(key);
    }
  }
  for (let i = worldFX.bgFadeOuts.length - 1; i >= 0; i--) {
    const e = worldFX.bgFadeOuts[i];
    if (state.uiTime - e.startUiTime >= e.duration) {
      worldFX.bgFadeOuts.splice(i, 1);
    }
  }
}

export const spriteByIdMap = new Map();
let spriteMapSyncedLen = -1;

export const bgEffectCache = {
  world: null,
  dirty: true,
  version: 0,
  hasBackTiles: false, // O(1) flag: true if any BACK wall tile exists on bg layer (gates Smart-Fill & drop-shadow pass)
  bgLights: [],        // LIGHT (LIGHT, TOP LIGHT, FILL LIGHT) in placement order
  surroundLights: [],  // LIGHT (SURROUND LIGHT)
  lightGlows: [],      // LIGHT (LIGHT GLOW)
  envs: [],            // ENVIRONMENT
  places: [],          // PLACES
  farbacks: []         // FARBACK (placeable multi-depth parallax biome backdrops)
};

/* 16x16 spatial tile chunk index + Smart-Fill BACK memoization (eliminates per-frame full-world scans) */
const TILE_CHUNK_SHIFT = 4;
const TILE_CHUNK_BIAS = 32768;
const TILE_CHUNK_STRIDE = 65536;

function tileChunkIntKey(cx, cy) {
  return (cx + TILE_CHUNK_BIAS) * TILE_CHUNK_STRIDE + (cy + TILE_CHUNK_BIAS);
}

export const worldTileCache = {
  world: null,
  dirty: true,
  version: 0,
  nextOrder: 0,
  chunks: new Map(),         // intKey -> { bg: [], main: [], fg: [] }
  smartFillCache: new Map()  // 'tx,ty' -> { id, sp, orient } | null
};

function compareTileDrawOrder(a, b) {
  return a.order - b.order;
}

export function invalidateWorldTileIndex() {
  worldTileCache.dirty = true;
  worldTileCache.version++;
  worldTileCache.smartFillCache.clear();
}

export function updateWorldTileIndexCell(world, layer, key, tx, ty, id) {
  if (layer === 'bg') {
    worldTileCache.smartFillCache.clear();
  }
  if (worldTileCache.dirty || worldTileCache.world !== world) return;
  if (layer !== 'bg' && layer !== 'main' && layer !== 'fg') return;

  const ck = tileChunkIntKey(tx >> TILE_CHUNK_SHIFT, ty >> TILE_CHUNK_SHIFT);
  let chunk = worldTileCache.chunks.get(ck);
  if (!id) {
    if (!chunk) return;
    const arr = chunk[layer];
    for (let i = 0; i < arr.length; i++) {
      if (arr[i].key === key) {
        arr.splice(i, 1);
        break;
      }
    }
    if (chunk.bg.length === 0 && chunk.main.length === 0 && chunk.fg.length === 0) {
      worldTileCache.chunks.delete(ck);
    }
    worldTileCache.version++;
    return;
  }

  if (!chunk) {
    chunk = { bg: [], main: [], fg: [] };
    worldTileCache.chunks.set(ck, chunk);
  }
  const arr = chunk[layer];
  for (let i = 0; i < arr.length; i++) {
    if (arr[i].key === key) {
      if (arr[i].id !== id) {
        arr.splice(i, 1);
        arr.push({ key, tx, ty, id, order: ++worldTileCache.nextOrder });
      }
      worldTileCache.version++;
      return;
    }
  }
  arr.push({ key, tx, ty, id, order: ++worldTileCache.nextOrder });
  worldTileCache.version++;
}

export function getWorldTileIndex(world) {
  if (!world || !world.layers) {
    worldTileCache.chunks.clear();
    worldTileCache.smartFillCache.clear();
    worldTileCache.world = null;
    worldTileCache.dirty = true;
    worldTileCache.nextOrder = 0;
    return worldTileCache;
  }
  if (!worldTileCache.dirty && worldTileCache.world === world) {
    return worldTileCache;
  }

  const chunks = worldTileCache.chunks;
  chunks.clear();
  worldTileCache.smartFillCache.clear();
  worldTileCache.nextOrder = 0;

  const indexLayer = (layerName, map) => {
    if (!map) return;
    for (const key in map) {
      const id = map[key];
      if (!id) continue;
      const comma = key.indexOf(',');
      if (comma <= 0) continue;
      const tx = parseInt(key.slice(0, comma), 10);
      const ty = parseInt(key.slice(comma + 1), 10);
      if (!Number.isFinite(tx) || !Number.isFinite(ty)) continue;
      const ck = tileChunkIntKey(tx >> TILE_CHUNK_SHIFT, ty >> TILE_CHUNK_SHIFT);
      let chunk = chunks.get(ck);
      if (!chunk) {
        chunk = { bg: [], main: [], fg: [] };
        chunks.set(ck, chunk);
      }
      chunk[layerName].push({ key, tx, ty, id, order: ++worldTileCache.nextOrder });
    }
  };

  indexLayer('bg', world.layers.bg);
  indexLayer('main', world.layers.main);
  indexLayer('fg', world.layers.fg);

  worldTileCache.world = world;
  worldTileCache.dirty = false;
  worldTileCache.version++;
  return worldTileCache;
}

export function collectVisibleLayerTiles(world, layer, minTx, maxTx, minTy, maxTy, outArr) {
  outArr.length = 0;
  const idx = getWorldTileIndex(world);
  const chunks = idx.chunks;
  if (chunks.size === 0) return outArr;
  const minCx = minTx >> TILE_CHUNK_SHIFT;
  const maxCx = maxTx >> TILE_CHUNK_SHIFT;
  const minCy = minTy >> TILE_CHUNK_SHIFT;
  const maxCy = maxTy >> TILE_CHUNK_SHIFT;

  let lastOrder = -1;
  let needsSort = false;
  for (let cy = minCy; cy <= maxCy; cy++) {
    const rowOff = (cy + TILE_CHUNK_BIAS);
    for (let cx = minCx; cx <= maxCx; cx++) {
      const chunk = chunks.get((cx + TILE_CHUNK_BIAS) * TILE_CHUNK_STRIDE + rowOff);
      if (!chunk) continue;
      const arr = chunk[layer];
      for (let i = 0; i < arr.length; i++) {
        const entry = arr[i];
        if (entry.tx >= minTx && entry.tx <= maxTx && entry.ty >= minTy && entry.ty <= maxTy) {
          if (entry.order < lastOrder) needsSort = true;
          lastOrder = entry.order;
          outArr.push(entry);
        }
      }
    }
  }
  if (needsSort) outArr.sort(compareTileDrawOrder);
  return outArr;
}

export function invalidateBgEffectIndex() {
  bgEffectCache.dirty = true;
  bgEffectCache.version++;
  invalidateWorldTileIndex();
}

export function rebuildSpriteIndex() {
  spriteByIdMap.clear();
  for (let i = 0; i < state.sprites.length; i++) {
    const sp = state.sprites[i];
    if (sp && sp.id) spriteByIdMap.set(sp.id, sp);
  }
  spriteMapSyncedLen = state.sprites.length;
  invalidateBgEffectIndex();
}

export function getSpriteById(id) {
  if (!id) return null;
  if (spriteMapSyncedLen !== state.sprites.length) {
    rebuildSpriteIndex();
  }
  return (
    spriteByIdMap.get(id) ||
    (runtime.heldForeignSprite && runtime.heldForeignSprite.id === id ? runtime.heldForeignSprite : null) ||
    getBuiltinHubSprite(id) ||
    (runtime.remoteSprites && runtime.remoteSprites.get(id)) ||
    (runtime.peerSprites && runtime.peerSprites.get(id)) ||
    null
  );
}

export function syncLegacyWearableId() {
  const slots = state.equippedWearables || (state.equippedWearables = { BACK: null, BODY: null, FACE: null, HAT: null });
  if (state.equippedWearableId && WEARABLE_SLOTS.some(s => slots[s] === state.equippedWearableId)) {
    return;
  }
  state.equippedWearableId = slots.HAT || slots.FACE || slots.BODY || slots.BACK || null;
}

export function getEquippedWearableIds() {
  const slots = state.equippedWearables || {};
  const out = [];
  for (let i = 0; i < WEARABLE_SLOTS.length; i++) {
    const id = slots[WEARABLE_SLOTS[i]];
    if (id) out.push(id);
  }
  return out;
}

export function getEquippedWearableSprites() {
  const slots = state.equippedWearables || {};
  const out = {};
  for (let i = 0; i < WEARABLE_SLOTS.length; i++) {
    const k = WEARABLE_SLOTS[i];
    const id = slots[k];
    const sp = id ? getSpriteById(id) : null;
    out[k] = (sp && sp.type === 'WEARABLE') ? sp : null;
  }
  return out;
}

export function isWearableEquipped(spriteId) {
  if (!spriteId) return false;
  const slots = state.equippedWearables || {};
  for (let i = 0; i < WEARABLE_SLOTS.length; i++) {
    if (slots[WEARABLE_SLOTS[i]] === spriteId) return true;
  }
  return false;
}

export function equipWearableSprite(sp) {
  if (!sp || sp.type !== 'WEARABLE') return { equipped: false, slot: null };
  const slot = getWearableSlot(sp);
  if (!state.equippedWearables) {
    state.equippedWearables = { BACK: null, BODY: null, FACE: null, HAT: null };
  }
  for (let i = 0; i < WEARABLE_SLOTS.length; i++) {
    const k = WEARABLE_SLOTS[i];
    if (k !== slot && state.equippedWearables[k] === sp.id) {
      state.equippedWearables[k] = null;
    }
  }
  state.equippedWearables[slot] = sp.id;
  state.equippedWearableId = sp.id;
  return { equipped: true, slot };
}

export function toggleWearableSprite(sp) {
  if (!sp || sp.type !== 'WEARABLE') return { equipped: false, slot: null };
  const slot = getWearableSlot(sp);
  if (isWearableEquipped(sp.id)) {
    unequipWearableSprite(sp.id);
    return { equipped: false, slot };
  }
  return equipWearableSprite(sp);
}

export function unequipWearableSprite(spriteId) {
  if (!spriteId || !state.equippedWearables) return false;
  let removed = false;
  for (let i = 0; i < WEARABLE_SLOTS.length; i++) {
    const k = WEARABLE_SLOTS[i];
    if (state.equippedWearables[k] === spriteId) {
      state.equippedWearables[k] = null;
      removed = true;
    }
  }
  if (state.equippedWearableId === spriteId) state.equippedWearableId = null;
  syncLegacyWearableId();
  return removed;
}

export function clearAllWearables() {
  let hadAny = Boolean(state.equippedWearableId);
  if (!state.equippedWearables) {
    state.equippedWearables = { BACK: null, BODY: null, FACE: null, HAT: null };
  }
  for (let i = 0; i < WEARABLE_SLOTS.length; i++) {
    const k = WEARABLE_SLOTS[i];
    if (state.equippedWearables[k]) hadAny = true;
    state.equippedWearables[k] = null;
  }
  state.equippedWearableId = null;
  return hadAny;
}

export function getBgEffectIndex(world) {
  if (!world || !world.layers || !world.layers.bg) {
    bgEffectCache.hasBackTiles = false;
    bgEffectCache.bgLights.length = 0;
    bgEffectCache.surroundLights.length = 0;
    bgEffectCache.lightGlows.length = 0;
    bgEffectCache.envs.length = 0;
    bgEffectCache.places.length = 0;
    bgEffectCache.farbacks.length = 0;
    bgEffectCache.world = null;
    bgEffectCache.dirty = true;
    return bgEffectCache;
  }
  if (!bgEffectCache.dirty && bgEffectCache.world === world) {
    return bgEffectCache;
  }

  bgEffectCache.hasBackTiles = false;
  const bgLights = bgEffectCache.bgLights;
  const surroundLights = bgEffectCache.surroundLights;
  const lightGlows = bgEffectCache.lightGlows;
  const envs = bgEffectCache.envs;
  const places = bgEffectCache.places;
  const farbacks = bgEffectCache.farbacks;
  bgLights.length = 0;
  surroundLights.length = 0;
  lightGlows.length = 0;
  envs.length = 0;
  places.length = 0;
  farbacks.length = 0;

  const bg = world.layers.bg;
  for (const key in bg) {
    const id = bg[key];
    if (!id || id === STARTER_TILE_ID) continue;
    const sp = getSpriteById(id);
    if (!sp) continue;

    const type = sp.type;
    if (type === 'BACK') {
      bgEffectCache.hasBackTiles = true;
      continue;
    }
    if (type !== 'LIGHT' && type !== 'ENVIRONMENT' && type !== 'PLACES' && type !== 'FARBACK') continue;

    const comma = key.indexOf(',');
    if (comma === -1) continue;
    const tx = parseInt(key.slice(0, comma), 10);
    const ty = parseInt(key.slice(comma + 1), 10);
    const entry = { key, tx, ty, id, sp, order: worldFX.bgPlaceOrder.get(key) || 0 };

    if (type === 'LIGHT') {
      if (sp.subType === 'LIGHT GLOW') lightGlows.push(entry);
      else if (sp.subType === 'SURROUND LIGHT') surroundLights.push(entry);
      else bgLights.push(entry);
    } else if (type === 'ENVIRONMENT') {
      envs.push(entry);
    } else if (type === 'PLACES') {
      places.push(entry);
    } else if (type === 'FARBACK') {
      farbacks.push(entry);
    }
  }

  bgEffectCache.world = world;
  bgEffectCache.dirty = false;
  return bgEffectCache;
}

export function getHomePersonalWorld() {
  if (state.lastPersonalWorldId && !isHubWorld(state.lastPersonalWorldId) && !isVisitingWorld(state.lastPersonalWorldId)) {
    const prev = state.worlds.find(item => item && item.id === state.lastPersonalWorldId && !isHubWorld(item) && !isVisitingWorld(item));
    if (prev) return prev;
  }
  const root = state.worlds.find(item => item && !item.parentWorldId && !isHubWorld(item) && !isVisitingWorld(item));
  if (root) return root;
  if (state.worlds.length > 0 && !isHubWorld(state.worlds[0]) && !isVisitingWorld(state.worlds[0])) return state.worlds[0];
  const created = createStarterWorld('WORLD 1');
  state.worlds.push(created);
  return created;
}

export function getActiveWorld() {
  if (state.activeWorldId === HUB_WORLD_ID) {
    return getHubWorld();
  }
  if (state.activeWorldId === VISITING_WORLD_ID) {
    if (runtime.visitingWorld) return runtime.visitingWorld;
    const home = getHomePersonalWorld();
    state.activeWorldId = home.id;
    return home;
  }
  let w = state.worlds.find(item => item.id === state.activeWorldId);
  if (!w) {
    if (state.worlds.length === 0) {
      w = createStarterWorld('WORLD 1');
      state.worlds.push(w);
    } else {
      w = state.worlds[0];
    }
    state.activeWorldId = w.id;
  }
  if (!isHubWorld(w) && !isVisitingWorld(w)) {
    state.lastPersonalWorldId = w.id;
  }
  return w;
}

export function getWorldById(worldId) {
  if (!worldId) return null;
  if (worldId === HUB_WORLD_ID) return getHubWorld();
  if (worldId === VISITING_WORLD_ID) return runtime.visitingWorld || null;
  for (let i = 0; i < state.worlds.length; i++) {
    if (state.worlds[i] && state.worlds[i].id === worldId) return state.worlds[i];
  }
  return null;
}

export function getRootWorld(world) {
  if (!world) return null;
  if (world.parentWorldId) {
    const parent = getWorldById(world.parentWorldId);
    if (parent && parent.id !== world.id) return parent;
  }
  return world;
}

export function getSubareasOf(rootWorldId) {
  if (!rootWorldId) return [];
  const out = [];
  for (let i = 0; i < state.worlds.length; i++) {
    const w = state.worlds[i];
    if (w && w.parentWorldId === rootWorldId) out.push(w);
  }
  return out;
}

export function getWorldFamily(world) {
  const root = getRootWorld(world);
  if (!root) return [];
  return [root, ...getSubareasOf(root.id)];
}

export function getWorldDisplayName(world) {
  if (!world) return 'WORLD';
  if (isVisitingWorld(world)) {
    return world.hostName ? `${world.hostName}'S ${world.name || 'WORLD'}` : `VISITING · ${world.name || 'WORLD'}`;
  }
  if (world.parentWorldId) {
    const parent = getWorldById(world.parentWorldId);
    if (parent) return `${parent.name} / ${world.name}`;
  }
  return world.name || 'WORLD';
}

export function getWorldCanonicalAreaKey(world) {
  if (!world) return 'WORLD';
  if (isHubWorld(world)) return '__HUB__';
  if (world.isPublishedVisit && world.publishedId) return 'pub:' + world.publishedId;
  if (isVisitingWorld(world)) {
    return String(world.areaKey || world.name || 'WORLD').trim().toUpperCase();
  }
  if (world.parentWorldId) {
    const parent = getWorldById(world.parentWorldId);
    if (parent) return `${parent.name} / ${world.name}`.toUpperCase();
  }
  return String(world.name || 'WORLD').trim().toUpperCase();
}

export function findPlaceLandmarks(world) {
  const out = [];
  const bg = world && world.layers && world.layers.bg;
  if (!bg) return out;
  for (const key in bg) {
    const id = bg[key];
    if (!id || id === STARTER_TILE_ID) continue;
    const sp = getSpriteById(id);
    if (!sp || sp.type !== 'PLACES') continue;
    const comma = key.indexOf(',');
    if (comma <= 0) continue;
    const tx = parseInt(key.slice(0, comma), 10);
    const ty = parseInt(key.slice(comma + 1), 10);
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) continue;
    const rawLabel = (sp.customText || sp.name || 'PLACE').replace(/\r?\n/g, ' ').trim();
    out.push({
      key,
      tx,
      ty,
      id,
      sp,
      name: (rawLabel || sp.name || 'PLACE').toUpperCase()
    });
  }
  out.sort((a, b) => a.name.localeCompare(b.name) || (a.tx - b.tx) || (a.ty - b.ty));
  return out;
}

export function findPortalsInWorld(world) {
  const out = [];
  const main = world && world.layers && world.layers.main;
  if (!main) return out;
  for (const key in main) {
    const id = main[key];
    if (!id || id === STARTER_TILE_ID) continue;
    const sp = getSpriteById(id);
    if (!sp || sp.type !== 'TRANSPORTING') continue;
    const comma = key.indexOf(',');
    if (comma <= 0) continue;
    const tx = parseInt(key.slice(0, comma), 10);
    const ty = parseInt(key.slice(comma + 1), 10);
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) continue;
    out.push({
      key,
      tx,
      ty,
      id,
      sp,
      subType: sp.subType || 'PORTAL',
      dest: String(sp.customText || '').replace(/\r?\n/g, ' ').trim()
    });
  }
  out.sort((a, b) => (a.tx - b.tx) || (a.ty - b.ty));
  return out;
}

export function findLandmarkByName(world, landmarkName) {
  const needle = String(landmarkName || '').trim().toLowerCase();
  if (!needle || !world) return null;
  const list = findPlaceLandmarks(world);
  const exact = list.find(l => l.name.toLowerCase() === needle || (l.sp && l.sp.name.toLowerCase() === needle));
  if (exact) return exact;
  return list.find(l => l.name.toLowerCase().includes(needle)) || null;
}

/* Resolve cross-area / landmark destinations:
   Supports: "@ LANDMARK", "PARENT", "SUBAREA", "WORLD / SUBAREA", "SUBAREA @ LANDMARK" */
export function resolveWarpDestination(rawTarget, currentWorld = getActiveWorld()) {
  const raw = String(rawTarget || '').replace(/\r?\n/g, ' ').trim();
  if (!raw) return null;

  // Same-world landmark shorthand: "@ MARKET" or "# MARKET"
  if (raw.startsWith('@') || raw.startsWith('#')) {
    const lmName = raw.slice(1).trim();
    if (!lmName) return null;
    return { world: currentWorld, landmark: lmName, sameWorldOnly: true };
  }

  let areaPart = raw;
  let landmark = '';
  const atMatch = raw.match(/^(.+?)\s*[@#]\s*(.+)$/);
  if (atMatch) {
    areaPart = atMatch[1].trim();
    landmark = atMatch[2].trim();
  }

  const areaLower = areaPart.toLowerCase();
  if (areaLower === 'hub' || areaLower === 'spritelab hub') {
    return { world: getHubWorld(), landmark };
  }
  if (areaLower === 'home') {
    const home = getHomePersonalWorld();
    return home ? { world: home, landmark } : null;
  }
  if (areaLower === 'parent' || areaLower === 'up' || areaLower === '..') {
    const root = getRootWorld(currentWorld);
    return root ? { world: root, landmark } : null;
  }

  // Explicit "PARENT / SUBAREA" or "PARENT : SUBAREA"
  const slashMatch = areaPart.match(/^(.+?)\s*[/:\u203A>]\s*(.+)$/);
  if (slashMatch) {
    const pNeedle = slashMatch[1].trim().toLowerCase();
    const sNeedle = slashMatch[2].trim().toLowerCase();
    for (let i = 0; i < state.worlds.length; i++) {
      const w = state.worlds[i];
      if (!w || !w.parentWorldId) continue;
      const p = getWorldById(w.parentWorldId);
      if (p && p.name.toLowerCase() === pNeedle && w.name.toLowerCase() === sNeedle) {
        return { world: w, landmark };
      }
    }
    for (let i = 0; i < state.worlds.length; i++) {
      const w = state.worlds[i];
      if (!w || !w.parentWorldId) continue;
      const p = getWorldById(w.parentWorldId);
      if (p && p.name.toLowerCase().includes(pNeedle) && w.name.toLowerCase().includes(sNeedle)) {
        return { world: w, landmark };
      }
    }
  }

  // 1. Prefer exact match inside current world family (parent + sibling subareas)
  const family = getWorldFamily(currentWorld);
  for (let i = 0; i < family.length; i++) {
    if (family[i] && family[i].name.toLowerCase() === areaLower) {
      return { world: family[i], landmark };
    }
  }

  // 2. Exact match across all worlds & subareas
  for (let i = 0; i < state.worlds.length; i++) {
    const w = state.worlds[i];
    if (w && w.name.toLowerCase() === areaLower) {
      return { world: w, landmark };
    }
  }

  // 3. Partial match inside current family, then globally
  for (let i = 0; i < family.length; i++) {
    if (family[i] && family[i].name.toLowerCase().includes(areaLower)) {
      return { world: family[i], landmark };
    }
  }
  for (let i = 0; i < state.worlds.length; i++) {
    const w = state.worlds[i];
    if (w && w.name.toLowerCase().includes(areaLower)) {
      return { world: w, landmark };
    }
  }

  // 4. Fallback: maybe they typed a PLACES landmark name directly in the current world without '@'
  if (!landmark && currentWorld) {
    const lm = findLandmarkByName(currentWorld, areaPart);
    if (lm) return { world: currentWorld, landmark: lm.name, sameWorldOnly: true };
  }

  return null;
}
