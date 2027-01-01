/* =========================================================================
   CONSTANTS & TUNED 60 HZ FIXED-TIMESTEP PHYSICS
   Infinite 2D sparse grid (19x19 logical pixels per tile).
   Calm, weighted sandbox platformer movement.
   ========================================================================= */
import {
  defaultInstrumentOpts,
  defaultMusicOpts,
  INSTRUMENT_SUBTYPES,
  MUSIC_SUBTYPES,
  sanitizeInstrumentOpts,
  sanitizeMusicOpts
} from './musicSynth.js';
import { defaultSoundOpts, sanitizeSoundOpts, SOUND_SUBTYPES } from './soundSynth.js';
export {
  defaultInstrumentOpts,
  defaultMusicOpts,
  defaultSoundOpts,
  INSTRUMENT_SUBTYPES,
  MUSIC_SUBTYPES,
  sanitizeInstrumentOpts,
  sanitizeMusicOpts,
  sanitizeSoundOpts,
  SOUND_SUBTYPES
};

export const TILE = 19;
export const PLAYER_CAM_Y_OFFSET = 22;
export const WORLD_GRAVITY_PRESETS = [1, 0.4, 0, 1.8];

export function sanitizeWorldGravity(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 1;
  let best = 1;
  let bestDiff = Infinity;
  for (let i = 0; i < WORLD_GRAVITY_PRESETS.length; i++) {
    const p = WORLD_GRAVITY_PRESETS[i];
    const d = Math.abs(n - p);
    if (d < bestDiff) {
      bestDiff = d;
      best = p;
    }
  }
  return bestDiff <= 0.25 ? best : 1;
}

export function formatGravityLabel(raw) {
  const g = sanitizeWorldGravity(raw);
  if (g === 0) return '0-G';
  if (g === 0.4) return 'MOON';
  if (g === 1.8) return 'HEAVY';
  return '1G';
}
export const STARTER_TILE_ID = '__starter__';
export const FIXED_DT = 1 / 60;
export const MAX_FRAME_DT = 0.05;

export const KEY_SPRITES = 'sprite_engine_sprites_v3';
export const KEY_WORLDS = 'sprite_engine_worlds_v3';
export const KEY_PREFS = 'sprite_engine_prefs_v3';
export const KEY_EDITOR_DRAFT = 'sprite_engine_editor_draft_v3';
export const KEY_SESSION_LOCK = 'sprite_engine_session_lock_v3';
export const KEY_SESSION_HANDOFF = 'sprite_engine_session_handoff_v3';

export const TILE_ANIM_MODES = ['LOOP', 'PING-PONG', 'TOUCH', 'INTERACT'];
export const BODY_STATES = ['STAND', 'WALK', 'RUN', 'JUMP', 'FALL', 'CLIMB', 'SIT', 'CREATE', 'BLINK', 'TALK'];
export const BODY_STATE_COLORS = {
  STAND: '#3e6fc9',
  WALK: '#3d9460',
  RUN: '#2fa87a',
  JUMP: '#d4822e',
  FALL: '#c25240',
  CLIMB: '#8252bd',
  SIT: '#4d60ad',
  CREATE: '#d98a2b',
  BLINK: '#bd4673',
  TALK: '#2f8f9d'
};

export function defaultBodyStateModes() {
  return { BLINK: 'OVERLAY', TALK: 'OVERLAY', RUN: 'WALK' };
}

export function sanitizeBodyStateModes(raw) {
  const src = (raw && typeof raw === 'object') ? raw : {};
  const cleanOverlay = v => (v === 'REPLACE' ? 'REPLACE' : (v === 'SYNC' ? 'SYNC' : 'OVERLAY'));
  const cleanRun = v => (v === 'STAND' ? 'STAND' : (v === 'HOLD' ? 'HOLD' : 'WALK'));
  return {
    BLINK: cleanOverlay(src.BLINK),
    TALK: cleanOverlay(src.TALK),
    RUN: cleanRun(src.RUN)
  };
}

/* =========================================================================
   CREATION OBJECT TYPES (35 TYPES, 2-COLUMN GRID)
   Includes SOUND, INSTRUMENT, and MUSIC studios.
   ========================================================================= */
export const PHYSICS_SUBTYPES = ['CRATE', 'BOUNCY BALL', 'HEAVY METAL', 'WHEEL', 'THRUSTER', 'EXPLOSIVE'];
export const DYNAMIC_SUBTYPES = ['WORLD', 'ATTACHABLE', 'FOLLOWS', 'CLOSELY FOLLOWS'];
export const LEGACY_DYNAMIC_SUBTYPES = ['SPIN', 'FLOAT', 'PULSE', 'SWAY', 'FADE', 'ORBIT'];
export const DYNAMIC_MAX_CELS = 9;
export const DYNAMIC_DEFAULT_SIZE = 29;
export const DYNAMIC_MAX_SIZE = 57;
export const INTERACT_DEFAULT_SIZE = 29;
export const INTERACT_SUBTYPES = ['INTERACTING', 'TOGGLE', 'CYCLE'];
export const INTERACT_MAX_REFS = 16;
export const INTERACT_FONTS = [
  'BLACKWHITE',
  'ACTION',
  'WHITE',
  'BLACK',
  'CUTE',
  'WILD',
  'FAINT',
  'INVERTED',
  'WIDE',
  'HIGH',
  'LOW',
  'ELEGANCE',
  'CASUAL',
  'BULKY',
  'SMOOTH',
  'STRICT',
  'MELODIC'
];
export const FARBACK_SUBTYPES = ['LOCAL ZONE', 'WIDE ZONE', 'WORLD-WIDE'];
export const THING_DYNAMIC_SUBTYPES = ['FURRY', 'DRIFTY', 'CLOTHY'];
export const THING_FURRY_LAYOUTS = ['SINGLE', 'CLUSTER', 'SPARSE', 'ROUND'];
export const THING_FURRY_STYLES = ['NORMAL', 'EXTRA SKEW', 'WEEDY', 'SMALL PUSH'];
export const THING_FURRY_RIPS = ['FALL', 'FLOAT', 'NONE'];
export const THING_CLOTHY_LAYOUTS = ['SINGLE', 'CLUSTER'];
export const CHANGING_SUBTYPES = [
  'CHANGING THING',
  'CHANGING ON TOUCH',
  'LIVELY THING',
  'SPARKLING',
  'ITEM THROWER'
];
export const CHANGING_TOUCH_SOUNDS = [
  'NONE',
  'CHIME',
  'POP',
  'CLICK',
  'WOOD',
  'GLASS',
  'METAL',
  'SPARKLE',
  'WHOOSH'
];

export function defaultChangingOpts() {
  return {
    touchSound: 'NONE',
    throwItemId: '',
    throwInterval: 2.5
  };
}

export function sanitizeChangingOpts(raw) {
  const base = defaultChangingOpts();
  if (!raw || typeof raw !== 'object') return base;
  const snd = typeof raw.touchSound === 'string' ? raw.touchSound.trim().toUpperCase() : 'NONE';
  const intv = Number(raw.throwInterval);
  return {
    touchSound: CHANGING_TOUCH_SOUNDS.includes(snd) ? snd : base.touchSound,
    throwItemId: typeof raw.throwItemId === 'string' ? raw.throwItemId.trim() : '',
    throwInterval: Number.isFinite(intv) ? Math.max(0.8, Math.min(15, Math.round(intv * 10) / 10)) : base.throwInterval
  };
}

export function isDynamicThingSubType(subType) {
  return subType === 'FURRY' || subType === 'DRIFTY' || subType === 'CLOTHY';
}

export function defaultThingOpts() {
  return {
    inFront: false,
    layout: 'SINGLE',
    style: 'NORMAL',
    ripMode: 'FALL',
    driftyParticles: true,
    lightweight: false
  };
}

export function sanitizeThingOpts(raw) {
  const base = defaultThingOpts();
  if (!raw || typeof raw !== 'object') return base;
  const lay = typeof raw.layout === 'string' ? raw.layout.trim().toUpperCase() : base.layout;
  const sty = typeof raw.style === 'string' ? raw.style.trim().toUpperCase() : base.style;
  const rip = typeof raw.ripMode === 'string' ? raw.ripMode.trim().toUpperCase() : base.ripMode;
  return {
    inFront: Boolean(raw.inFront),
    layout: THING_FURRY_LAYOUTS.includes(lay) ? lay : base.layout,
    style: THING_FURRY_STYLES.includes(sty) ? sty : base.style,
    ripMode: THING_FURRY_RIPS.includes(rip) ? rip : base.ripMode,
    driftyParticles: raw.driftyParticles !== false,
    lightweight: Boolean(raw.lightweight)
  };
}

export const TYPE_DEFS = [
  // Left Column (15) | Right Column (15) interleaved for 2-column grid layout
  // All icons authored on a 16x16 integer pixel grid with true transparent cutouts (no hardcoded bg fills)
  {
    id: 'SOLID', label: 'Solid', layer: 'main',
    subTypes: ['SOLID', 'ONE-WAY', 'STICKY'],
    desc: 'Solid blocks, jump-through ledges, or sticky surfaces.',
    icon: '<rect x="2" y="2" width="5" height="3"/><rect x="8" y="2" width="6" height="3"/><rect x="2" y="6" width="2" height="4"/><rect x="5" y="6" width="6" height="4"/><rect x="12" y="6" width="2" height="4"/><rect x="2" y="11" width="6" height="3"/><rect x="9" y="11" width="5" height="3"/>'
  },
  {
    id: 'BODY', label: 'Body', layer: 'gear', gear: true,
    subTypes: ['BODY', 'MOTION'],
    desc: 'Draw your own playable character or pose!',
    icon: '<path fill-rule="evenodd" d="M5 1h6v5H5zM6 3h1v1H6zM9 3h1v1H9z"/><rect x="7" y="6" width="2" height="1"/><rect x="4" y="7" width="8" height="1"/><rect x="3" y="8" width="1" height="3"/><rect x="5" y="8" width="6" height="3"/><rect x="12" y="8" width="1" height="3"/><rect x="5" y="11" width="2" height="4"/><rect x="9" y="11" width="2" height="4"/>'
  },
  {
    id: 'BACK', label: 'Back', layer: 'bg',
    subTypes: ['BACK', 'WALKABLE'],
    desc: 'Background walls and walkable background floors.',
    icon: '<path fill-rule="evenodd" opacity="0.5" d="M2 2h12v12H2zM3 3h10v10H3z"/><rect x="4" y="4" width="2" height="2"/><rect x="8" y="4" width="2" height="2"/><rect x="6" y="6" width="2" height="2"/><rect x="10" y="6" width="2" height="2"/><rect x="4" y="8" width="2" height="2"/><rect x="8" y="8" width="2" height="2"/><rect x="6" y="10" width="2" height="2"/><rect x="10" y="10" width="2" height="2"/>'
  },
  {
    id: 'WEARABLE', label: 'Wearable', layer: 'gear', gear: true,
    subTypes: ['HAT', 'FACE', 'BODY OVER', 'BACK'],
    desc: 'Hats, glasses/masks, outfits, or capes — wear one in each slot at the same time!',
    icon: '<rect x="3" y="2" width="3" height="1"/><rect x="10" y="2" width="3" height="1"/><rect x="2" y="3" width="5" height="1"/><rect x="9" y="3" width="5" height="1"/><rect x="1" y="4" width="14" height="3"/><rect x="4" y="7" width="8" height="7"/>'
  },
  {
    id: 'THING', label: 'Thing', layer: 'bg',
    subTypes: ['THING', 'FURRY', 'DRIFTY', 'CLOTHY'],
    desc: 'Decorative prop — or reactive Furry, Drifty & Clothy.',
    icon: '<rect x="5" y="2" width="6" height="1"/><rect x="6" y="3" width="4" height="2"/><rect x="3" y="4" width="2" height="1"/><rect x="3" y="5" width="1" height="3"/><rect x="11" y="4" width="2" height="1"/><rect x="12" y="5" width="1" height="3"/><rect x="5" y="5" width="6" height="1"/><rect x="4" y="6" width="8" height="5"/><rect x="5" y="11" width="6" height="1"/><rect x="6" y="12" width="4" height="1"/><rect x="4" y="13" width="8" height="1"/>'
  },
  {
    id: 'LIGHT', label: 'Light', layer: 'bg',
    subTypes: ['LIGHT', 'TOP LIGHT', 'FILL LIGHT', 'SURROUND LIGHT', 'LIGHT GLOW'],
    desc: 'Tints the sky or adds a glowing light.',
    icon: '<path fill-rule="evenodd" d="M6 2h4v1h1v1h1v4h-1v2H5V8H4V4h1V3h1zM6 4h2v1H7v1H6z"/><rect x="6" y="11" width="4" height="1"/><rect x="6" y="13" width="4" height="1"/><rect x="7" y="14" width="2" height="1"/><rect x="1" y="5" width="2" height="1"/><rect x="13" y="5" width="2" height="1"/><rect x="2" y="2" width="1" height="1"/><rect x="13" y="2" width="1" height="1"/><rect x="2" y="9" width="1" height="1"/><rect x="13" y="9" width="1" height="1"/>'
  },
  {
    id: 'CHANGING', label: 'Changing Thing', layer: 'main',
    subTypes: CHANGING_SUBTYPES.slice(),
    desc: '2-cell non-solid 19x19 prop behind you: loops, triggers on touch, lively, sparkling, or throws holdables.',
    icon: '<g opacity="0.5"><rect x="2" y="2" width="8" height="1"/><rect x="2" y="3" width="1" height="7"/><rect x="9" y="3" width="1" height="1"/><rect x="3" y="9" width="1" height="1"/></g><path fill-rule="evenodd" d="M5 5h9v9H5zM6 6h7v7H6z"/><rect x="9" y="7" width="1" height="5"/><rect x="7" y="9" width="5" height="1"/>'
  },
  {
    id: 'ENVIRONMENT', label: 'Environment', layer: 'bg',
    subTypes: ['RAIN', 'SNOW', 'VILLAGE DUST', 'RISING HEAT', 'MIST', 'STEAM', 'CLOUDS', 'STARS', 'WIND'],
    desc: 'Adds weather & ambient sounds like rain, snow, wind, mist, clouds, or stars.',
    icon: '<rect x="6" y="2" width="4" height="1"/><rect x="4" y="3" width="7" height="1"/><rect x="3" y="4" width="10" height="1"/><rect x="2" y="5" width="12" height="3"/><rect x="3" y="8" width="10" height="1"/><rect x="4" y="10" width="1" height="2"/><rect x="3" y="12" width="1" height="2"/><rect x="8" y="10" width="1" height="2"/><rect x="7" y="12" width="1" height="2"/><rect x="12" y="10" width="1" height="2"/><rect x="11" y="12" width="1" height="2"/>'
  },
  {
    id: 'FARBACK', label: 'Farback', layer: 'bg',
    subTypes: FARBACK_SUBTYPES.slice(),
    desc: 'Paintable distant sky, hills, or city backdrop. Place different ones per area!',
    icon: '<rect x="1" y="11" width="14" height="3"/><rect x="2" y="9" width="6" height="2"/><rect x="3" y="7" width="4" height="2"/><rect x="4" y="6" width="2" height="1"/><rect x="7" y="8" width="7" height="3"/><rect x="8" y="6" width="5" height="2"/><rect x="9" y="4" width="3" height="2"/><rect x="10" y="3" width="1" height="1"/><rect x="2" y="3" width="3" height="1" opacity="0.65"/><rect x="1" y="4" width="4" height="1" opacity="0.5"/>'
  },
  {
    id: 'BIG_THING', label: 'Big Thing', layer: 'bg',
    subTypes: ['BIG THING', 'BACK + FRONT', 'TRANSFORMING', 'VERY BIG THING'],
    desc: 'Large 2x2 or 3x3 prop like trees, doors, or arches.',
    icon: '<rect x="1" y="1" width="4" height="1"/><rect x="1" y="1" width="1" height="4"/><rect x="2" y="2" width="1" height="1"/><rect x="11" y="1" width="4" height="1"/><rect x="14" y="1" width="1" height="4"/><rect x="13" y="2" width="1" height="1"/><rect x="1" y="14" width="4" height="1"/><rect x="1" y="11" width="1" height="4"/><rect x="2" y="13" width="1" height="1"/><rect x="11" y="14" width="4" height="1"/><rect x="14" y="11" width="1" height="4"/><rect x="13" y="13" width="1" height="1"/><rect x="5" y="5" width="2" height="2"/><rect x="9" y="5" width="2" height="2"/><rect x="5" y="9" width="2" height="2"/><rect x="9" y="9" width="2" height="2"/>'
  },
  {
    id: 'MOUNTABLE', label: 'Mountable', layer: 'main',
    subTypes: ['GROUND', 'FLYING'],
    desc: 'Rideable creature or vehicle. Press Space to hop on!',
    icon: '<rect x="11" y="2" width="1" height="1"/><rect x="13" y="2" width="1" height="1"/><path fill-rule="evenodd" d="M10 3h4v1h1v2h-5zM12 4h1v1h-1z"/><rect x="9" y="5" width="3" height="3"/><rect x="6" y="6" width="3" height="1"/><rect x="3" y="7" width="8" height="4"/><rect x="1" y="7" width="2" height="2"/><rect x="1" y="9" width="1" height="2"/><rect x="3" y="11" width="1" height="3"/><rect x="5" y="11" width="1" height="3"/><rect x="8" y="11" width="1" height="3"/><rect x="10" y="11" width="1" height="3"/>'
  },
  {
    id: 'LIVING', label: 'Living', layer: 'main',
    subTypes: ['WANDER', 'FLIPPING', 'CHANGING', 'STILL'],
    desc: 'Cute critter or NPC that wanders around.',
    icon: '<rect x="4" y="2" width="2" height="1"/><rect x="10" y="2" width="2" height="1"/><path fill-rule="evenodd" d="M4 3h8v1h1v7h-1v1H4v-1H3V4h1zM5 6h2v2H5zM9 6h2v2H9zM7 9h2v1H7z"/><rect x="4" y="12" width="2" height="2"/><rect x="10" y="12" width="2" height="2"/>'
  },
  {
    id: 'GATHERABLE', label: 'Gatherable', layer: 'main',
    subTypes: ['COLLECT'],
    desc: 'Collectible item that pops when you touch it.',
    icon: '<path fill-rule="evenodd" d="M4 3h8v1h1v1h1v2h-1v1h-1v1h-1v1h-1v1H9v2H7v-2H6v-1H5V9H4V8H3V7H2V5h1V4h1zM5 5h2v1H6v1H5z"/><rect x="13" y="1" width="1" height="3"/><rect x="12" y="2" width="3" height="1"/>'
  },
  {
    id: 'HOLDABLE', label: 'Holdable', layer: 'gear', gear: true,
    subTypes: ['ITEM', 'EMITTER', 'LIGHT', 'CONSUMABLE', 'AIMABLE', 'SWING LINE'],
    desc: 'Handheld item, torch, potion, or grapple line.',
    icon: '<rect x="12" y="2" width="2" height="2"/><rect x="11" y="3" width="2" height="2"/><rect x="10" y="4" width="2" height="2"/><rect x="9" y="5" width="2" height="2"/><rect x="8" y="6" width="2" height="2"/><rect x="7" y="7" width="2" height="2"/><rect x="6" y="8" width="2" height="2"/><rect x="3" y="7" width="2" height="1"/><rect x="4" y="8" width="2" height="2"/><rect x="5" y="9" width="2" height="2"/><rect x="6" y="10" width="2" height="2"/><rect x="7" y="11" width="1" height="2"/><rect x="3" y="11" width="2" height="2"/><rect x="2" y="12" width="2" height="2"/><rect x="1" y="13" width="2" height="2"/>'
  },
  {
    id: 'PLACES', label: 'Places', layer: 'bg', hasText: true, textLabel: 'Place Name',
    subTypes: ['LABEL', 'POINTER'],
    desc: 'Location sign that pops up when you walk by.',
    icon: '<rect x="7" y="1" width="2" height="2"/><rect x="3" y="3" width="9" height="1"/><rect x="3" y="4" width="11" height="1"/><rect x="3" y="5" width="9" height="1"/><rect x="7" y="6" width="2" height="2"/><rect x="4" y="8" width="9" height="1"/><rect x="2" y="9" width="11" height="1"/><rect x="4" y="10" width="9" height="1"/><rect x="7" y="11" width="2" height="3"/><rect x="5" y="14" width="6" height="1"/>'
  },
  {
    id: 'CLIMBABLE', label: 'Climbable', layer: 'main',
    subTypes: ['LADDER'],
    desc: 'Ladder, vine, or rope you can climb up and down.',
    icon: '<rect x="3" y="1" width="2" height="14"/><rect x="11" y="1" width="2" height="14"/><rect x="5" y="3" width="6" height="1"/><rect x="5" y="6" width="6" height="1"/><rect x="5" y="9" width="6" height="1"/><rect x="5" y="12" width="6" height="1"/>'
  },
  {
    id: 'HARMFUL', label: 'Harmful', layer: 'main',
    subTypes: ['HARMFUL', 'CHANGING HARMFUL', 'DEADLY', 'CHANGING DEADLY', 'DEADLY EMERGING', 'DEADLY MOVING'],
    desc: 'Spikes, fire, or traps that hurt on touch.',
    icon: '<path fill-rule="evenodd" d="M4 2h8v1h1v1h1v5h-1v2H3V9H2V4h1V3h1zM4 5h3v3H4zM9 5h3v3H9zM7 8h2v2H7z"/><rect x="4" y="11" width="2" height="3"/><rect x="7" y="11" width="2" height="3"/><rect x="10" y="11" width="2" height="3"/>'
  },
  {
    id: 'CRUMBLING', label: 'Crumbling', layer: 'main',
    subTypes: ['CRUMBLE', 'FAST', 'INSTANT', 'FLEXIBLE'],
    desc: 'Blocks that crumble under your feet, or bendy planks.',
    icon: '<rect x="2" y="2" width="5" height="3"/><rect x="2" y="5" width="4" height="3"/><rect x="2" y="8" width="5" height="2"/><rect x="8" y="2" width="6" height="2"/><rect x="7" y="4" width="7" height="3"/><rect x="8" y="7" width="6" height="2"/><rect x="3" y="12" width="2" height="2"/><rect x="7" y="11" width="2" height="2"/><rect x="11" y="10" width="2" height="2"/><rect x="10" y="13" width="2" height="2"/>'
  },
  {
    id: 'VIEWABLE', label: 'Viewable', layer: 'main', hasText: true, textLabel: 'Caption',
    subTypes: ['INSPECT'],
    desc: 'Artwork or picture you can zoom in to view.',
    icon: '<path fill-rule="evenodd" d="M1 2h14v12H1zM2 3h12v10H2z"/><rect x="4" y="4" width="2" height="2"/><rect x="5" y="8" width="2" height="1"/><rect x="4" y="9" width="4" height="1"/><rect x="3" y="10" width="6" height="2"/><rect x="10" y="6" width="2" height="1"/><rect x="9" y="7" width="3" height="1"/><rect x="8" y="8" width="5" height="1"/><rect x="7" y="9" width="6" height="3"/>'
  },
  {
    id: 'PUSHING', label: 'Pushing', layer: 'main',
    subTypes: ['UP', 'RIGHT', 'LEFT', 'DOWN', 'CONVEYOR'],
    desc: 'Wind gusts or conveyor belts that push you along.',
    icon: '<rect x="7" y="2" width="2" height="2"/><rect x="5" y="3" width="2" height="2"/><rect x="9" y="3" width="2" height="2"/><rect x="3" y="5" width="2" height="2"/><rect x="11" y="5" width="2" height="2"/><rect x="7" y="7" width="2" height="2"/><rect x="5" y="8" width="2" height="2"/><rect x="9" y="8" width="2" height="2"/><rect x="3" y="10" width="2" height="2"/><rect x="11" y="10" width="2" height="2"/><rect x="4" y="13" width="1" height="2"/><rect x="7" y="12" width="2" height="2"/><rect x="11" y="13" width="1" height="2"/>'
  },
  {
    id: 'TEXTUAL', label: 'Textual', layer: 'main', hasText: true, textLabel: 'Readable Text',
    subTypes: ['READABLE'],
    desc: 'Readable sign or note. Press Space to read!',
    icon: '<rect x="3" y="2" width="10" height="1"/><rect x="2" y="3" width="1" height="7"/><rect x="13" y="3" width="1" height="7"/><rect x="3" y="10" width="2" height="1"/><rect x="8" y="10" width="5" height="1"/><rect x="4" y="11" width="1" height="3"/><rect x="5" y="12" width="1" height="1"/><rect x="6" y="11" width="2" height="1"/><rect x="4" y="5" width="8" height="1"/><rect x="4" y="7" width="6" height="1"/>'
  },
  {
    id: 'BOUNCY', label: 'Bouncy', layer: 'main',
    subTypes: ['UP', 'LEFT', 'RIGHT'],
    desc: 'Spring block that launches you into the air. Hold Up to bounce higher!',
    icon: '<rect x="2" y="2" width="12" height="2"/><rect x="5" y="4" width="2" height="1"/><rect x="7" y="5" width="2" height="1"/><rect x="9" y="6" width="2" height="1"/><rect x="7" y="7" width="2" height="1"/><rect x="5" y="8" width="2" height="1"/><rect x="7" y="9" width="2" height="1"/><rect x="9" y="10" width="2" height="1"/><rect x="7" y="11" width="2" height="1"/><rect x="3" y="12" width="10" height="2"/>'
  },
  {
    id: 'HOLDER', label: 'Holder', layer: 'main', hasText: true, textLabel: 'Holder Title',
    subTypes: ['DISPLAY', 'SHELF', 'CHEST', 'BOOK'],
    desc: 'Interactive pedestal, shelf, chest, or book holding up to 24 creations players can browse, equip & take!',
    icon: '<rect x="7" y="2" width="2" height="1"/><rect x="6" y="3" width="4" height="2"/><rect x="7" y="5" width="2" height="1"/><rect x="3" y="8" width="10" height="2"/><rect x="6" y="10" width="4" height="2"/><rect x="3" y="12" width="10" height="2"/>'
  },
  {
    id: 'MOVING', label: 'Moving', layer: 'main',
    subTypes: ['HORIZ', 'VERT'],
    desc: 'Solid platform that glides back and forth.',
    icon: '<path fill-rule="evenodd" d="M5 4h6v6H5zM6 5h4v4H6z"/><rect x="7" y="6" width="2" height="2"/><rect x="3" y="4" width="1" height="6"/><rect x="2" y="5" width="1" height="4"/><rect x="1" y="6" width="1" height="2"/><rect x="12" y="4" width="1" height="6"/><rect x="13" y="5" width="1" height="4"/><rect x="14" y="6" width="1" height="2"/><rect x="2" y="12" width="12" height="1" opacity="0.55"/>'
  },
  {
    id: 'INTERACTING', label: 'Interacting', layer: 'main',
    subTypes: INTERACT_SUBTYPES.slice(),
    desc: 'Smart living or prop that speaks, listens, trades items, tracks states & triggers Dynamics!',
    icon: '<rect x="6" y="1" width="2" height="1"/><rect x="3" y="3" width="2" height="1"/><rect x="9" y="3" width="2" height="1"/><rect x="6" y="4" width="2" height="6"/><rect x="8" y="7" width="2" height="3"/><rect x="10" y="8" width="2" height="3"/><rect x="4" y="9" width="2" height="2"/><rect x="5" y="10" width="7" height="4"/>'
  },
  {
    id: 'SLIDEY', label: 'Slidey', layer: 'main',
    subTypes: ['ICE'],
    desc: 'Slippery ice block that lets you slide.',
    icon: '<path fill-rule="evenodd" d="M2 2h12v12H2zM4 4h8v8H4z"/><rect x="5" y="9" width="1" height="1"/><rect x="6" y="8" width="1" height="1"/><rect x="7" y="7" width="1" height="1"/><rect x="8" y="6" width="1" height="1"/><rect x="9" y="5" width="1" height="1"/><rect x="8" y="10" width="1" height="1"/><rect x="9" y="9" width="1" height="1"/><rect x="10" y="8" width="1" height="1"/>'
  },
  {
    id: 'PHYSICS', label: 'Physics Prop', layer: 'main',
    subTypes: PHYSICS_SUBTYPES.slice(),
    desc: 'Movable crate, ball, wheel, thruster, or bomb you can push, grab & toss!',
    icon: '<path fill-rule="evenodd" d="M9 3h4v1h1v4h-1v1H9V8H8V4h1zM9 4h2v1h-1v1H9z"/><rect x="2" y="7" width="1" height="2" opacity="0.6"/><rect x="3" y="9" width="2" height="2" opacity="0.75"/><rect x="5" y="10" width="2" height="1" opacity="0.75"/><rect x="7" y="8" width="1" height="2" opacity="0.6"/><rect x="1" y="13" width="14" height="1"/>'
  },
  {
    id: 'DYNAMIC', label: 'Dynamic', layer: 'main',
    subTypes: DYNAMIC_SUBTYPES.slice(),
    desc: 'Layered object that moves, spins, glows, or follows you like a pet or mech!',
    icon: '<rect x="7" y="1" width="2" height="3"/><rect x="7" y="12" width="2" height="3"/><rect x="1" y="7" width="3" height="2"/><rect x="12" y="7" width="3" height="2"/><path fill-rule="evenodd" d="M5 5h6v6H5zM7 7h2v2H7z"/><rect x="3" y="3" width="2" height="2" opacity="0.65"/><rect x="11" y="11" width="2" height="2" opacity="0.65"/><rect x="11" y="3" width="2" height="2" opacity="0.45"/><rect x="3" y="11" width="2" height="2" opacity="0.45"/>'
  },
  {
    id: 'SLOPE', label: 'Slope', layer: 'main',
    subTypes: ['UP-RIGHT /', 'UP-LEFT \\', 'SLIDEY /', 'SLIDEY \\'],
    desc: 'Smooth ramp or icy slide you can walk up.',
    icon: '<rect x="12" y="2" width="2" height="12"/><rect x="10" y="4" width="2" height="10"/><rect x="8" y="6" width="2" height="8"/><rect x="6" y="8" width="2" height="6"/><rect x="4" y="10" width="2" height="4"/><rect x="2" y="12" width="2" height="2"/>'
  },
  {
    id: 'TRANSPORTING', label: 'Transporting', layer: 'main', hasText: true, textLabel: 'Destination (Optional)',
    subTypes: ['PORTAL', 'ON TOUCH', 'DIRECTIONAL'],
    desc: 'Portal that teleports you to another portal, landmark, or subarea.',
    icon: '<rect x="2" y="3" width="2" height="1"/><rect x="1" y="4" width="1" height="8"/><rect x="4" y="4" width="1" height="8"/><rect x="2" y="12" width="2" height="1"/><rect x="12" y="3" width="2" height="1"/><rect x="11" y="4" width="1" height="8"/><rect x="14" y="4" width="1" height="8"/><rect x="12" y="12" width="2" height="1"/><rect x="6" y="7" width="2" height="2"/><rect x="8" y="6" width="1" height="4"/><rect x="9" y="7" width="1" height="2"/>'
  },
  {
    id: 'LIQUID', label: 'Liquid', layer: 'main',
    subTypes: ['WATER'],
    desc: 'Water, lava, or goo you can swim through.',
    icon: '<path fill-rule="evenodd" d="M7 1h2v2h1v2h1v3h-1v1H6V8H5V5h1V3h1zM6 5h1v2H6z"/><rect x="1" y="11" width="3" height="1"/><rect x="4" y="10" width="3" height="1"/><rect x="7" y="11" width="3" height="1"/><rect x="10" y="10" width="3" height="1"/><rect x="13" y="11" width="2" height="1"/><rect x="2" y="13" width="4" height="1" opacity="0.55"/><rect x="9" y="13" width="5" height="1" opacity="0.55"/>'
  },
  {
    id: 'ACTIVATOR', label: 'Activator', layer: 'main',
    subTypes: ['SWITCH', 'PRESSURE PLATE', 'TIMER', 'PROXIMITY', 'NOT GATE', 'AND GATE', 'OR / RELAY', 'COUNTER', 'RANDOMIZER', 'DOOR', 'PISTON', 'CHANGE', 'SPAWNER'],
    desc: 'Switches, logic gates, counters, randomizers, spawners, doors & pistons you can wire together.',
    icon: '<path fill-rule="evenodd" d="M5 9h6v2h3v3H2v-3h3zM4 12h2v1H4z"/><rect x="8" y="7" width="2" height="2"/><rect x="9" y="5" width="2" height="2"/><rect x="10" y="3" width="2" height="2"/><rect x="11" y="2" width="3" height="3"/>'
  },
  {
    id: 'CAMERA', label: 'Camera', layer: 'main',
    subTypes: ['GAME CAMERA', 'MOVIE CAMERA'],
    desc: 'Camera gadget that locks & frames the shot when nearby or wired!',
    icon: '<rect x="2" y="2" width="4" height="4"/><rect x="3" y="3" width="2" height="2" opacity="0.35"/><rect x="7" y="2" width="4" height="4"/><rect x="8" y="3" width="2" height="2" opacity="0.35"/><rect x="2" y="6" width="9" height="7"/><rect x="4" y="8" width="4" height="3" opacity="0.35"/><rect x="11" y="7" width="2" height="5"/><rect x="13" y="6" width="2" height="7"/>'
  },
  {
    id: 'SOUND', label: 'Sound', layer: 'main',
    subTypes: SOUND_SUBTYPES.slice(),
    desc: 'Custom synthesized sound effect you can place, wire up, or trigger with /plays in Interactings!',
    icon: '<rect x="2" y="6" width="3" height="4"/><rect x="5" y="4" width="2" height="8"/><rect x="7" y="2" width="2" height="12"/><rect x="10" y="5" width="1" height="6"/><rect x="11" y="4" width="1" height="2"/><rect x="11" y="10" width="1" height="2"/><rect x="13" y="3" width="1" height="10" opacity="0.7"/>'
  },
  {
    id: 'INSTRUMENT', label: 'Instrument', layer: 'main',
    subTypes: INSTRUMENT_SUBTYPES.slice(),
    desc: 'Playable piano, guitar, harp, flute, synth, or drums you can jam on live with your keyboard!',
    icon: '<rect x="1" y="3" width="14" height="10"/><rect x="2" y="4" width="2" height="8" opacity="0.25"/><rect x="5" y="4" width="2" height="8" opacity="0.25"/><rect x="8" y="4" width="2" height="8" opacity="0.25"/><rect x="11" y="4" width="3" height="8" opacity="0.25"/><rect x="3" y="4" width="2" height="5"/><rect x="7" y="4" width="2" height="5"/><rect x="10" y="4" width="2" height="5"/>'
  },
  {
    id: 'MUSIC', label: 'Music', layer: 'main',
    subTypes: MUSIC_SUBTYPES.slice(),
    desc: 'Compose your own loopable multi-track music song to play in the world, wire up, or trigger via /plays!',
    icon: '<rect x="6" y="2" width="8" height="2"/><rect x="6" y="4" width="2" height="8"/><rect x="12" y="4" width="2" height="7"/><rect x="3" y="10" width="5" height="4"/><rect x="9" y="9" width="5" height="4"/>'
  }
];

export const TYPE_MAP = new Map(TYPE_DEFS.map(t => [t.id, t]));

export const LIGHT_FILL_MODES = ['FULL SCREEN', 'TOP HALF', 'BOTTOM HALF', 'LEFT HALF', 'RIGHT HALF', 'CENTER BAND'];
export const LIGHT_SURROUND_THICKS = ['NORMAL', 'THICK', 'VERY THICK'];
export const LIGHT_GLOW_BEHAVIORS = ['STATIC', 'PULSATING', 'FLICKERING', 'SPINNING'];
export const LIGHT_GLOW_STYLES = ['TRANSLUCENT', 'ADDITIVE GLOW', 'SOFT HAZE'];
export const LIGHT_GLOW_SIZE = 38;
export const BIG_THING_SIZE = 38;
export const VERY_BIG_THING_SIZE = 57;
export const BIG_THING_SUBTYPES = ['BIG THING', 'BACK + FRONT', 'TRANSFORMING', 'VERY BIG THING'];
export const BIG_THING_PLACEMENTS = ['BEHIND', 'IN FRONT'];
export const BIG_THING_FX = ['NONE', 'FADE', 'SPARKLE', 'SWAY', 'GLOW'];
export const BIG_THING_TIME_UNITS = ['SEC', 'MIN', 'HR'];
export const BIG_THING_START_POINTS = ['CELL 1', 'RANDOM', 'SYNCED'];
export const BIG_THING_MAX_HOURS = 8544;
export const BIG_THING_MAX_TRANSFORM_CELLS = 4;

export const WEARABLE_SLOTS = ['BACK', 'BODY', 'FACE', 'HAT'];

export function getWearableSlot(spOrSubType) {
  const sub = typeof spOrSubType === 'string'
    ? spOrSubType
    : (spOrSubType && spOrSubType.subType);
  if (sub === 'BACK') return 'BACK';
  if (sub === 'FACE') return 'FACE';
  if (sub === 'HAT') return 'HAT';
  return 'BODY';
}

export const HOLDER_SUBTYPES = ['DISPLAY', 'SHELF', 'CHEST', 'BOOK'];
export const HOLDER_MAX_ITEMS = 24;
export const HOLDER_PAGE_SIZE = 8;

export function defaultHolderOpts() {
  return {
    items: [],
    allowTake: true,
    showFloat: true
  };
}

export function sanitizeHolderOpts(raw) {
  const base = defaultHolderOpts();
  if (!raw || typeof raw !== 'object') return base;
  const seen = new Set();
  const items = [];
  if (Array.isArray(raw.items)) {
    for (let i = 0; i < raw.items.length && items.length < HOLDER_MAX_ITEMS; i++) {
      const id = typeof raw.items[i] === 'string' ? raw.items[i].trim() : '';
      if (!id || seen.has(id)) continue;
      seen.add(id);
      items.push(id);
    }
  }
  return {
    items,
    allowTake: raw.allowTake !== false,
    showFloat: raw.showFloat !== false
  };
}

export function defaultBigOpts() {
  return {
    placement: 'BEHIND',
    fx: 'NONE',
    climbable: false,
    intervalVal: 3,
    intervalUnit: 'SEC',
    startPoint: 'CELL 1',
    repeat: true,
    giveItemId: ''
  };
}

export function sanitizeBigOpts(raw) {
  const base = defaultBigOpts();
  if (!raw || typeof raw !== 'object') return base;
  const unit = BIG_THING_TIME_UNITS.includes(raw.intervalUnit) ? raw.intervalUnit : base.intervalUnit;
  const maxVal = unit === 'HR'
    ? BIG_THING_MAX_HOURS
    : (unit === 'MIN' ? BIG_THING_MAX_HOURS * 60 : BIG_THING_MAX_HOURS * 3600);
  const parsedVal = Math.round(Number(raw.intervalVal));
  const intervalVal = Number.isFinite(parsedVal) && parsedVal >= 1
    ? Math.min(maxVal, parsedVal)
    : base.intervalVal;
  return {
    placement: BIG_THING_PLACEMENTS.includes(raw.placement) ? raw.placement : base.placement,
    fx: BIG_THING_FX.includes(raw.fx) ? raw.fx : base.fx,
    climbable: Boolean(raw.climbable),
    intervalVal,
    intervalUnit: unit,
    startPoint: BIG_THING_START_POINTS.includes(raw.startPoint) ? raw.startPoint : base.startPoint,
    repeat: typeof raw.repeat === 'boolean' ? raw.repeat : base.repeat,
    giveItemId: typeof raw.giveItemId === 'string' ? raw.giveItemId.trim() : ''
  };
}

export function getBigThingIntervalSec(bigOpts) {
  const o = bigOpts || defaultBigOpts();
  const unitMult = o.intervalUnit === 'HR' ? 3600 : (o.intervalUnit === 'MIN' ? 60 : 1);
  const rawSec = (Number(o.intervalVal) || 3) * unitMult;
  return Math.max(1, Math.min(BIG_THING_MAX_HOURS * 3600, rawSec));
}

export function isVeryBigThingSubType(subType) {
  return subType === 'VERY BIG THING' || subType === '3X3 HUGE';
}

export function getBigThingTileMult(spOrSubType) {
  const sub = typeof spOrSubType === 'string' ? spOrSubType : (spOrSubType && spOrSubType.subType);
  return isVeryBigThingSubType(sub) ? 3 : 2;
}

export function maxSizeForType(type, subType) {
  if (type === 'CHANGING') {
    return TILE;
  }
  if (type === 'BIG_THING') {
    return isVeryBigThingSubType(subType) ? VERY_BIG_THING_SIZE : BIG_THING_SIZE;
  }
  if (type === 'DYNAMIC') {
    return DYNAMIC_MAX_SIZE;
  }
  return 32;
}

/* True 1:1 logical-pixel world size & bottom-center anchored draw rect for any placed sprite */
export function getSpriteWorldDrawSize(sp) {
  if (!sp) return TILE;
  if (sp.type === 'BIG_THING') return TILE * getBigThingTileMult(sp);
  const raw = Number(sp.size);
  if (Number.isFinite(raw) && raw >= 8) return Math.round(raw);
  if (sp.type === 'BODY' || sp.type === 'DYNAMIC') return DYNAMIC_DEFAULT_SIZE;
  if (sp.type === 'INTERACTING') return INTERACT_DEFAULT_SIZE;
  if (sp.type === 'PLACES') return 32;
  return TILE;
}

export function getSpriteWorldDrawRect(sp, tx, ty) {
  const sz = getSpriteWorldDrawSize(sp);
  return {
    dx: tx * TILE - (sz - TILE) * 0.5,
    dy: ty * TILE - (sz - TILE),
    dw: sz,
    dh: sz
  };
}
export const LIGHT_CORE_RADIUS = TILE * 11;
export const LIGHT_PROXIMITY_RADIUS = TILE * 28;
export const ENV_CORE_RADIUS = TILE * 11;
export const ENV_PROXIMITY_RADIUS = TILE * 28;
export const FARBACK_CORE_RADIUS = TILE * 16;
export const FARBACK_PROXIMITY_RADIUS = TILE * 36;
export const FARBACK_WIDE_CORE_RADIUS = TILE * 32;
export const FARBACK_WIDE_PROXIMITY_RADIUS = TILE * 68;

export const ENV_INTENSITIES = ['SUBTLE', 'NORMAL', 'HEAVY'];
export const WIND_DIRECTIONS = ['RIGHT', 'LEFT', 'GUSTY'];
export const WIND_STRENGTHS = ['BREEZE', 'STRONG', 'GALE'];
export const ENV_ATTR_DESC = {
  RAIN: 'Falling rain that splashes on blocks.',
  SNOW: 'Soft snow that drifts and settles.',
  'VILLAGE DUST': 'Floating sunlit dust motes.',
  'RISING HEAT': 'Warm rising shimmer and embers.',
  MIST: 'Soft low fog across the ground.',
  STEAM: 'Rising puffs of steam.',
  CLOUDS: 'Drifting sky clouds.',
  STARS: 'Twinkling night sky stars.',
  WIND: 'Blows clouds, rain, snow, and dust.'
};

export function defaultEnvOpts() {
  return {
    intensity: 'NORMAL',
    windDir: 'RIGHT',
    windStrength: 'STRONG'
  };
}

export function sanitizeEnvOpts(raw) {
  const base = defaultEnvOpts();
  if (!raw || typeof raw !== 'object') return base;
  return {
    intensity: ENV_INTENSITIES.includes(raw.intensity) ? raw.intensity : base.intensity,
    windDir: WIND_DIRECTIONS.includes(raw.windDir) ? raw.windDir : base.windDir,
    windStrength: WIND_STRENGTHS.includes(raw.windStrength) ? raw.windStrength : base.windStrength
  };
}

export const LIQUID_HAZARDS = ['NONE', 'HARMFUL', 'EXTRA HARMFUL'];

export function defaultLiquidOpts() {
  return {
    breathable: false,
    thick: false,
    hazard: 'NONE',
    opacity: 100
  };
}

export function sanitizeLiquidOpts(raw) {
  const base = defaultLiquidOpts();
  if (!raw || typeof raw !== 'object') return base;
  const rawOp = Number(raw.opacity);
  const opacity = Number.isFinite(rawOp) ? Math.max(0, Math.min(100, Math.round(rawOp))) : base.opacity;
  return {
    breathable: Boolean(raw.breathable),
    thick: Boolean(raw.thick),
    hazard: LIQUID_HAZARDS.includes(raw.hazard) ? raw.hazard : base.hazard,
    opacity
  };
}

export function getLiquidOpacity(spOrOpts) {
  if (!spOrOpts) return 1;
  const opts = spOrOpts.liquidOpts ? spOrOpts.liquidOpts : spOrOpts;
  const raw = Number(opts && opts.opacity);
  if (!Number.isFinite(raw)) return 1;
  return Math.max(0, Math.min(100, raw)) / 100;
}

export function isSlideySlopeSubType(subType) {
  return subType === 'SLIDEY /' || subType === 'SLIDEY \\';
}

export function isUpLeftSlopeSubType(subType) {
  return subType === 'UP-LEFT \\' || subType === 'SLIDEY \\';
}

export const SURFACE_SOUNDS = [
  'DEFAULT',
  'STONE',
  'WOOD',
  'GRASS',
  'DIRT',
  'SAND',
  'SNOW',
  'MUD',
  'METAL',
  'GLASS',
  'ICE',
  'CARPET',
  'SLIME'
];

export const SURFACE_PARTICLE_COLORS = {
  DEFAULT: '#9aa4b8',
  STONE: '#9aa4b8',
  WOOD: '#b88d63',
  GRASS: '#7ec472',
  DIRT: '#9c7b5c',
  SAND: '#dfc188',
  SNOW: '#eef5ff',
  MUD: '#6e5844',
  METAL: '#c6d2e4',
  GLASS: '#dff6ff',
  ICE: '#b4d6f5',
  CARPET: '#c49db2',
  SLIME: '#7de38b'
};

export const POSE_ACTIONS = ['NONE', 'SIT', 'LAY'];

export function supportsSurfaceSound(typeId, subType = '') {
  if (typeId === 'BACK') return subType === 'WALKABLE';
  return (
    typeId === 'SOLID' ||
    typeId === 'SLOPE' ||
    typeId === 'SLIDEY' ||
    typeId === 'CRUMBLING' ||
    typeId === 'MOVING' ||
    typeId === 'BOUNCY' ||
    typeId === 'ACTIVATOR' ||
    typeId === 'HARMFUL'
  );
}

export function supportsPoseAction(typeId) {
  return (
    typeId === 'SOLID' ||
    typeId === 'THING' ||
    typeId === 'BIG_THING' ||
    typeId === 'CHANGING' ||
    typeId === 'INTERACTING' ||
    typeId === 'HOLDER'
  );
}

export function supportsBehindPlayer(typeId) {
  return (
    typeId === 'SOLID' ||
    typeId === 'SLOPE' ||
    typeId === 'SLIDEY' ||
    typeId === 'BOUNCY' ||
    typeId === 'CRUMBLING' ||
    typeId === 'MOVING'
  );
}

export function sanitizeSurfaceSound(raw) {
  const s = typeof raw === 'string' ? raw.trim().toUpperCase() : 'DEFAULT';
  return SURFACE_SOUNDS.includes(s) ? s : 'DEFAULT';
}

export function sanitizePoseAction(raw) {
  const p = typeof raw === 'string' ? raw.trim().toUpperCase() : 'NONE';
  return POSE_ACTIONS.includes(p) ? p : 'NONE';
}

export function resolveSurfaceSound(info) {
  if (!info) return 'DEFAULT';
  if (info.sp && info.sp.surfaceSound && info.sp.surfaceSound !== 'DEFAULT') {
    return info.sp.surfaceSound;
  }
  if (info.type === 'SLIDEY' || (info.type === 'SLOPE' && isSlideySlopeSubType(info.subType))) {
    return 'ICE';
  }
  if (info.type === 'SOLID' && info.subType === 'STICKY') {
    return 'SLIME';
  }
  return 'DEFAULT';
}

export function inferSurfaceSoundFromName(rawName) {
  const n = String(rawName || '').toUpperCase();
  if (!n.trim()) return null;
  if (/\b(GRASS|LAWN|MOSS|TURF|LEAF|LEAVES|BUSH|HEDGE|FOLIAGE)\b/.test(n)) return 'GRASS';
  if (/\b(METAL|IRON|STEEL|PIPE|GRATE|TIN|COPPER|ALUMINUM|CHAIN|ANVIL)\b/.test(n)) return 'METAL';
  if (/\b(GLASS|CRYSTAL|WINDOW|MIRROR|GEM|DIAMOND|QUARTZ)\b/.test(n)) return 'GLASS';
  if (/\b(MUD|SWAMP|BOG|CLAY|MIRE|MARSH|SLUDGE)\b/.test(n)) return 'MUD';
  if (/\b(SNOW|SNOWY|FROST|SLUSH|POWDER)\b/.test(n)) return 'SNOW';
  if (/\b(SAND|SANDY|BEACH|DUNE|GRAVEL|DESERT)\b/.test(n)) return 'SAND';
  if (/\b(WOOD|WOODEN|PLANK|PLANKS|LOG|BARK|BOARD|DECK|FLOORBOARD|OAK|PINE|TIMBER)\b/.test(n)) return 'WOOD';
  if (/\b(STONE|ROCK|BRICK|COBBLE|MARBLE|GRANITE|CONCRETE|SLATE|PAVEMENT)\b/.test(n)) return 'STONE';
  if (/\b(DIRT|SOIL|EARTH|GROUND|LOAM|PATH)\b/.test(n)) return 'DIRT';
  if (/\b(ICE|ICY|GLACIER|FROZEN)\b/.test(n)) return 'ICE';
  if (/\b(CARPET|RUG|WOOL|CLOTH|FABRIC|CUSHION|VELVET|MAT)\b/.test(n)) return 'CARPET';
  if (/\b(SLIME|GOO|JELLY|HONEY|GEL|OOZE|GUM)\b/.test(n)) return 'SLIME';
  return null;
}

export function inferPoseActionFromName(rawName) {
  const n = String(rawName || '').toUpperCase();
  if (!n.trim()) return null;
  if (/\b(BED|HAMMOCK|FUTON|COT|MATTRESS|CRIB|BUNK|SLEEPING)\b/.test(n)) return 'LAY';
  if (/\b(CHAIR|COUCH|SOFA|STOOL|BENCH|THRONE|TOILET|SEAT|ARMCHAIR|RECLINER)\b/.test(n)) return 'SIT';
  return null;
}

export function findLayMotionSprite(sprites) {
  if (!Array.isArray(sprites)) return null;
  let fallback = null;
  for (let i = 0; i < sprites.length; i++) {
    const sp = sprites[i];
    if (!sp || sp.type !== 'BODY' || sp.subType !== 'MOTION') continue;
    const n = String(sp.name || '').trim().toUpperCase();
    if (n === 'SLEEP' || n === 'LAY' || n === 'LAYING' || n === 'SLEEPING') return sp;
    if (!fallback && /\b(SLEEP|SLEEPING|LAY|LAYING|LIE|LYING|NAP|REST)\b/.test(n)) {
      fallback = sp;
    }
  }
  return fallback;
}

export const HARM_STRENGTHS = ['LOW', 'NORMAL', 'HIGH'];
export const HARM_DAMAGE_MAP = { LOW: 10, NORMAL: 20, HIGH: 35 };
export const HARM_EMERGE_DIRS = ['UP', 'DOWN', 'LEFT', 'RIGHT'];
export const HARM_MOVE_AXES = ['HORIZ', 'VERT'];
export const HARM_SPEEDS = ['SLOW', 'NORMAL', 'FAST'];
export const HARM_SUBTYPES = ['HARMFUL', 'CHANGING HARMFUL', 'DEADLY', 'CHANGING DEADLY', 'DEADLY EMERGING', 'DEADLY MOVING'];

export function defaultHarmOpts() {
  return {
    strength: 'NORMAL',
    solid: false,
    inFront: false,
    knockback: true,
    emergeDir: 'UP',
    moveAxis: 'HORIZ',
    speed: 'NORMAL'
  };
}

export function sanitizeHarmOpts(raw) {
  const base = defaultHarmOpts();
  if (!raw || typeof raw !== 'object') return base;
  return {
    strength: HARM_STRENGTHS.includes(raw.strength) ? raw.strength : base.strength,
    solid: Boolean(raw.solid),
    inFront: Boolean(raw.inFront),
    knockback: typeof raw.knockback === 'boolean' ? raw.knockback : base.knockback,
    emergeDir: HARM_EMERGE_DIRS.includes(raw.emergeDir) ? raw.emergeDir : base.emergeDir,
    moveAxis: HARM_MOVE_AXES.includes(raw.moveAxis) ? raw.moveAxis : base.moveAxis,
    speed: HARM_SPEEDS.includes(raw.speed) ? raw.speed : base.speed
  };
}

export function getHarmDamage(sp) {
  const str = (sp && sp.harmOpts && sp.harmOpts.strength) || 'NORMAL';
  return HARM_DAMAGE_MAP[str] || 20;
}

export function isDeadlyHarmSubType(subType) {
  return (
    subType === 'DEADLY' ||
    subType === 'CHANGING DEADLY' ||
    subType === 'DEADLY EMERGING' ||
    subType === 'DEADLY MOVING'
  );
}

export function isAnimatedHarmSubType(subType) {
  return (
    subType === 'CHANGING HARMFUL' ||
    subType === 'CHANGING DEADLY'
  );
}

/* Single-cel vs. Multi-cel Creation Policy:
   Static creation types are hardlocked to 1 cel so "Things" and "Changing Things"
   stay cleanly distinct. Only types/subtypes that functionally require multiple
   cels (Changing, Interacting, Body/Motion, Changing Hazards/Living, Activator
   Change, Light Glow, and Big Thing Back+Front / Transforming) unlock extra cels. */
export function getCelPolicy(type, subType) {
  if (type === 'BODY') {
    if (subType === 'MOTION') {
      return {
        mode: 'fixed',
        min: 3,
        max: 3,
        single: false,
        animated: false,
        reason: 'Motions use 2 frames + 1 Effect cel'
      };
    }
    return {
      mode: 'body-rig',
      min: 1,
      max: 64,
      single: false,
      reason: ''
    };
  }
  if (type === 'LIGHT' && subType === 'LIGHT GLOW') {
    return {
      mode: 'fixed',
      min: 2,
      max: 2,
      single: false,
      reason: 'Light Glow always has 2 frames: lamp (19x19) and glow (38x38)'
    };
  }
  if (type === 'BIG_THING') {
    if (subType === 'BACK + FRONT') {
      return {
        mode: 'fixed',
        min: 2,
        max: 2,
        single: false,
        reason: 'Back + Front always has 2 frames: behind you and in front of you'
      };
    }
    if (subType === 'TRANSFORMING') {
      return {
        mode: 'capped',
        min: 1,
        max: BIG_THING_MAX_TRANSFORM_CELLS,
        single: false,
        reason: `Transforming Big Things hold up to ${BIG_THING_MAX_TRANSFORM_CELLS} frames`
      };
    }
    return {
      mode: 'single',
      min: 1,
      max: 1,
      single: true,
      reason: 'Uses 1 frame - pick Transforming style to animate!'
    };
  }
  if (type === 'DYNAMIC') {
    return {
      mode: 'capped',
      min: 1,
      max: DYNAMIC_MAX_CELS,
      single: false,
      reason: `Dynamics hold up to ${DYNAMIC_MAX_CELS} layered pieces`
    };
  }
  if (type === 'CHANGING') {
    return {
      mode: 'fixed',
      min: 2,
      max: 2,
      single: false,
      animated: true,
      reason: 'Changing Things always use 2 cells (Cell 1 and Cell 2)'
    };
  }
  if (type === 'INTERACTING') {
    if (subType === 'TOGGLE' || subType === 'CYCLE') {
      return {
        mode: 'capped',
        min: 2,
        max: 16,
        single: false,
        animated: false,
        reason: 'Toggle & Cycle Interactings support 2–16 frames'
      };
    }
    return {
      mode: 'fixed',
      min: 2,
      max: 2,
      single: false,
      animated: true,
      reason: 'Interactings alternate between 2 frames (Frame 1 & Frame 2)'
    };
  }
  if (type === 'HARMFUL' && isAnimatedHarmSubType(subType)) {
    return { mode: 'multi', min: 1, max: 64, single: false, reason: '' };
  }
  if (type === 'LIVING' && subType === 'CHANGING') {
    return { mode: 'multi', min: 1, max: 64, single: false, reason: '' };
  }
  if (type === 'ACTIVATOR' && subType === 'CHANGE') {
    return { mode: 'multi', min: 1, max: 64, single: false, reason: '' };
  }

  let reason = 'Uses 1 frame - pick Changing Thing if you want animation!';
  if (type === 'HARMFUL') reason = 'Uses 1 frame - pick Changing Harmful or Changing Deadly to animate!';
  else if (type === 'LIVING') reason = 'Uses 1 frame - pick Changing style to animate this critter!';
  else if (type === 'ACTIVATOR') reason = 'Uses 1 frame - pick Change style for animated powered art!';
  else if (type === 'LIGHT') reason = 'Uses 1 frame - pick Light Glow to draw a 2-frame glowing lamp!';
  else if (type === 'FARBACK') reason = 'Icon uses 1 frame - open Farback Studio to paint wide sky layers!';
  else if (type === 'SOUND') reason = 'Icon uses 1 frame - open Sound Studio to craft dynamic SFX or record clips!';
  else if (type === 'INSTRUMENT') reason = 'Icon uses 1 frame - open Instrument Studio to pick your playable voice!';
  else if (type === 'MUSIC') reason = 'Icon uses 1 frame - open Music Studio to compose your loopable song!';
  return { mode: 'single', min: 1, max: 1, single: true, reason };
}

export function isSingleCelType(type, subType) {
  return getCelPolicy(type, subType).single;
}

export function isEmergingHarmSubType(subType) {
  return subType === 'DEADLY EMERGING';
}

export function isMovingHarmSubType(subType) {
  return subType === 'DEADLY MOVING';
}

export function defaultLightOpts() {
  return {
    pulsating: false,
    thick: false,
    fillMode: 'FULL SCREEN',
    surroundThick: 'NORMAL',
    glowBehavior: 'PULSATING',
    glowStyle: 'TRANSLUCENT'
  };
}

export function sanitizeLightOpts(raw) {
  const base = defaultLightOpts();
  if (!raw || typeof raw !== 'object') return base;
  return {
    pulsating: Boolean(raw.pulsating),
    thick: Boolean(raw.thick),
    fillMode: LIGHT_FILL_MODES.includes(raw.fillMode) ? raw.fillMode : base.fillMode,
    surroundThick: LIGHT_SURROUND_THICKS.includes(raw.surroundThick) ? raw.surroundThick : base.surroundThick,
    glowBehavior: LIGHT_GLOW_BEHAVIORS.includes(raw.glowBehavior) ? raw.glowBehavior : base.glowBehavior,
    glowStyle: LIGHT_GLOW_STYLES.includes(raw.glowStyle) ? raw.glowStyle : base.glowStyle
  };
}

export function getTypeDef(typeId) {
  return TYPE_MAP.get(typeId) || TYPE_MAP.get('SOLID');
}

export function isGearType(typeId) {
  return typeId === 'BODY' || typeId === 'WEARABLE' || typeId === 'HOLDABLE';
}

export function isHoldableInstrument(sp) {
  return Boolean(sp && sp.type === 'INSTRUMENT' && sp.subType === 'HOLDABLE');
}

export function migrateLegacyType(rawType, rawSubType) {
  if (rawType === 'BG') return { type: 'BACK', subType: rawSubType || 'BACK' };
  if (rawType === 'BACK' && rawSubType === 'FAR BACK') return { type: 'FARBACK', subType: 'LOCAL ZONE' };
  if (rawType === 'FG') return { type: 'THING', subType: 'THING', legacyInFront: true };
  if (rawType === 'THING') {
    if (rawSubType === 'IN FRONT') return { type: 'THING', subType: 'THING', legacyInFront: true };
    if (rawSubType === 'BEHIND' || rawSubType === 'THING') return { type: 'THING', subType: 'THING' };
  }
  if (rawType === 'CLIMB') return { type: 'CLIMBABLE', subType: rawSubType || 'LADDER' };
  if (rawType === 'BOUNCE') return { type: 'BOUNCY', subType: rawSubType || 'UP' };
  if (rawType === 'SLIP') return { type: 'SLIDEY', subType: rawSubType || 'ICE' };
  if (rawType === 'LIGHT') {
    if (rawSubType === 'GLOW') return { type: 'LIGHT', subType: 'LIGHT GLOW' };
    if (rawSubType === 'WARM' || rawSubType === 'ORANGE' || rawSubType === 'COOL') {
      return { type: 'LIGHT', subType: 'LIGHT' };
    }
  }
  if (rawType === 'ENVIRONMENT') {
    if (rawSubType === 'EMBERS') return { type: 'ENVIRONMENT', subType: 'RISING HEAT' };
    if (rawSubType === 'DUST') return { type: 'ENVIRONMENT', subType: 'VILLAGE DUST' };
  }
  if (rawType === 'BIG_THING') {
    if (rawSubType === '2X2 BIG' || rawSubType === 'FRONT 2X2') {
      return { type: 'BIG_THING', subType: 'BIG THING' };
    }
    if (rawSubType === '3X3 HUGE') {
      return { type: 'BIG_THING', subType: 'VERY BIG THING' };
    }
  }
  if (rawType === 'DYNAMIC') {
    if (!rawSubType || PHYSICS_SUBTYPES.includes(rawSubType)) {
      return {
        type: 'PHYSICS',
        subType: PHYSICS_SUBTYPES.includes(rawSubType) ? rawSubType : 'CRATE'
      };
    }
    if (LEGACY_DYNAMIC_SUBTYPES.includes(rawSubType)) {
      return { type: 'DYNAMIC', subType: 'WORLD', legacyDynPreset: rawSubType };
    }
    return {
      type: 'DYNAMIC',
      subType: DYNAMIC_SUBTYPES.includes(rawSubType) ? rawSubType : 'WORLD'
    };
  }
  if (rawType === 'HARMFUL') {
    if (HARM_SUBTYPES.includes(rawSubType)) {
      return { type: 'HARMFUL', subType: rawSubType };
    }
    return { type: 'HARMFUL', subType: 'HARMFUL' };
  }
  if (rawType === 'CHANGING') {
    if (rawSubType === 'LOOP' || rawSubType === 'PING-PONG') {
      return { type: 'CHANGING', subType: 'CHANGING THING' };
    }
    if (rawSubType === 'ON TOUCH') {
      return { type: 'CHANGING', subType: 'CHANGING ON TOUCH' };
    }
    if (rawSubType === 'LIVELY') {
      return { type: 'CHANGING', subType: 'LIVELY THING' };
    }
    return {
      type: 'CHANGING',
      subType: CHANGING_SUBTYPES.includes(rawSubType) ? rawSubType : 'CHANGING THING'
    };
  }
  const def = TYPE_MAP.get(rawType) || TYPE_MAP.get('SOLID');
  const sub = def.subTypes.includes(rawSubType) ? rawSubType : def.subTypes[0];
  return { type: def.id, subType: sub };
}

export const PHYS = {
  walkMax: 112,               // Calm ~5.9 tiles/sec exploratory pace
  runMax: 184,                // Brisk ~9.7 tiles/sec sprint when holding Shift
  runAccel: 860,              // Snappy sprint ramp-up
  runJumpBoost: 1.04,         // Subtle running jump lift for lively platforming
  groundAccel: 650,           // Weighted ramp-up
  groundDecel: 720,           // Smooth deliberate stop
  airAccel: 450,
  airDecel: 180,
  gravity: 550,
  maxFall: 280,
  jumpVel: -232,
  jumpCutFactor: 0.55,        // Variable jump height on early W/Up release
  coyoteMax: 0.13,            // 130 ms (~8 frames) forgiving coyote jump window after leaving a ledge
  jumpBufMax: 0.12,           // 120 ms (~7 frames) pre-landing jump buffer
  bodyPadX: 2.5,              // Symmetric horizontal collider inset (14px body inside 19px tile for 1-tile gaps)
  bodyPadTop: 2.0,            // Slight top collider clearance (17px tall inside 19px tile for 1-tile tunnels)
  cornerNudgeMax: 4.5,        // Overhead ceiling corner correction (px) when grazing a block edge mid-jump
  ledgeStepMax: 3.5,          // Ledge-lip foot forgiveness (px) when barely clipping the top of a ledge
  apexVyThreshold: 38,        // Jump peak velocity band for subtle hang-time control
  apexGravityMult: 0.84,      // Slight gravity ease at jump apex while holding jump
  climbSpeed: 72,
  climbTopHop: -188,          // Forgiving ~1.7-tile grace hop when climbing out the top of a ladder/climbable (clears ONE-WAY ledges above)
  liquidGravity: 132,
  liquidBuoyancy: 95,         // Gentle upward float acceleration toward surface
  liquidFloatSpeed: -26,      // Calm, slow upward rising speed when floating to top
  liquidDiveSpeed: 84,        // Active downward swim speed when holding S/Down
  liquidSwimAccelX: 280,      // Fluid horizontal swim thrust
  liquidDragX: 145,           // Smooth water glide resistance
  liquidMaxX: 80,             // Max horizontal swim speed
  liquidSwimVel: -96,         // Active upward swim speed when holding W/Up underwater
  liquidSwimAccel: 360,       // Active vertical swim thrust
  liquidExitHop: -206,        // Clean leap out of the water surface
  slipAccel: 200,
  slipDecel: 78,
  bounceVel: -322,
  bounceHighVel: -380,        // Holding W/Up on a BOUNCY block launches ~2 tiles higher
  bounceBoostWindow: 0.09     // 90 ms post-contact grace window if Up is pressed just after bounce
};

export const BASE_PALETTE = ['#000000', '#ffffff'];

export function defaultProfileCard() {
  return {
    bio: '',
    status: '',
    accent: '#f28c38',
    bgColor: '',
    bgTileSpriteId: '',
    bgTileFrames: [],
    bgTileFps: 4,
    bgTileSize: 19,
    bgTileMode: 'tile',
    bgTileScale: 2,
    bgTileOpacity: 0.55,
    avatar: '',
    iconSpriteId: '',
    iconFrames: [],
    iconFps: 6,
    dynamicSpriteId: '',
    dynamicName: '',
    dynamicLayer: 'front',
    dynamicScale: 2,
    dynamicX: 50,
    dynamicY: 50,
    dynamicPayload: null,
    featuredSpriteId: '',
    featuredName: '',
    featuredThumb: '',
    updatedAt: 0
  };
}

export function sanitizeProfileCard(raw) {
  const base = defaultProfileCard();
  if (!raw || typeof raw !== 'object') return base;
  const rawBio = typeof raw.bio === 'string' ? raw.bio.replace(/\r\n/g, '\n').trim() : '';
  const bio = rawBio.split('\n').slice(0, 3).join('\n').slice(0, 140);
  const status = typeof raw.status === 'string'
    ? raw.status.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 32)
    : '';
  const accentRaw = typeof raw.accent === 'string' ? raw.accent.trim() : '';
  const accent = /^#[0-9a-fA-F]{6}$/.test(accentRaw) ? accentRaw.toLowerCase() : base.accent;
  const bgColorRaw = typeof raw.bgColor === 'string' ? raw.bgColor.trim() : '';
  const bgColor = /^#[0-9a-fA-F]{6}$/.test(bgColorRaw) ? bgColorRaw.toLowerCase() : '';

  const bgTileSpriteId = typeof raw.bgTileSpriteId === 'string' ? raw.bgTileSpriteId.trim().slice(0, 80) : '';
  const bgTileFrames = [];
  if (Array.isArray(raw.bgTileFrames)) {
    let tileBytes = 0;
    for (let i = 0; i < raw.bgTileFrames.length && bgTileFrames.length < 4; i++) {
      const f = typeof raw.bgTileFrames[i] === 'string' ? raw.bgTileFrames[i].trim() : '';
      if (!f.startsWith('data:image/png;base64,') || f.length > 6000) continue;
      if (tileBytes + f.length > 12000 && bgTileFrames.length > 0) break;
      bgTileFrames.push(f);
      tileBytes += f.length;
    }
  }
  const rawTileFps = Number(raw.bgTileFps);
  const bgTileFps = Number.isFinite(rawTileFps) ? Math.max(1, Math.min(12, Math.round(rawTileFps))) : 4;
  const rawTileSize = Number(raw.bgTileSize);
  const bgTileSize = Number.isFinite(rawTileSize) ? Math.max(8, Math.min(64, Math.round(rawTileSize))) : 19;
  const bgTileMode = raw.bgTileMode === 'cover' ? 'cover' : 'tile';
  const rawTileScale = Number(raw.bgTileScale);
  const bgTileScale = Number.isFinite(rawTileScale) ? Math.max(1, Math.min(3, Math.round(rawTileScale))) : 2;
  const rawTileOpacity = Number(raw.bgTileOpacity);
  const bgTileOpacity = Number.isFinite(rawTileOpacity)
    ? Math.max(0.1, Math.min(1, Math.round(rawTileOpacity * 100) / 100))
    : base.bgTileOpacity;

  const avatarRaw = typeof raw.avatar === 'string' ? raw.avatar.trim() : '';
  const avatar = (avatarRaw.startsWith('data:image/png;base64,') && avatarRaw.length <= 16000) ? avatarRaw : '';
  const iconSpriteId = typeof raw.iconSpriteId === 'string' ? raw.iconSpriteId.trim().slice(0, 80) : '';
  const iconFrames = [];
  if (Array.isArray(raw.iconFrames)) {
    let totalBytes = 0;
    for (let i = 0; i < raw.iconFrames.length && iconFrames.length < 8; i++) {
      const f = typeof raw.iconFrames[i] === 'string' ? raw.iconFrames[i].trim() : '';
      if (!f.startsWith('data:image/png;base64,') || f.length > 6000) continue;
      if (totalBytes + f.length > 14000 && iconFrames.length > 0) break;
      iconFrames.push(f);
      totalBytes += f.length;
    }
  }
  const rawFps = Number(raw.iconFps);
  const iconFps = Number.isFinite(rawFps) ? Math.max(1, Math.min(16, Math.round(rawFps))) : 6;

  const dynamicSpriteId = typeof raw.dynamicSpriteId === 'string' ? raw.dynamicSpriteId.trim().slice(0, 80) : '';
  const dynamicName = typeof raw.dynamicName === 'string'
    ? raw.dynamicName.replace(/[\r\n]+/g, ' ').trim().slice(0, 24)
    : '';
  const dynamicLayer = raw.dynamicLayer === 'back' ? 'back' : 'front';
  const rawDynScale = Number(raw.dynamicScale);
  const dynamicScale = Number.isFinite(rawDynScale) ? Math.max(1, Math.min(3, Math.round(rawDynScale))) : 2;
  const rawDynX = Number(raw.dynamicX);
  const dynamicX = Number.isFinite(rawDynX) ? Math.max(0, Math.min(100, Math.round(rawDynX))) : 50;
  const rawDynY = Number(raw.dynamicY);
  const dynamicY = Number.isFinite(rawDynY) ? Math.max(0, Math.min(100, Math.round(rawDynY))) : 50;
  let dynamicPayload = null;
  if (raw.dynamicPayload && typeof raw.dynamicPayload === 'object' && Array.isArray(raw.dynamicPayload.cels)) {
    const dp = raw.dynamicPayload;
    const cels = [];
    let dynBytes = 0;
    for (let i = 0; i < dp.cels.length && cels.length < DYNAMIC_MAX_CELS; i++) {
      const cUrl = typeof dp.cels[i] === 'string' ? dp.cels[i].trim() : '';
      if (!cUrl.startsWith('data:image/png;base64,') || cUrl.length > 6000) continue;
      if (dynBytes + cUrl.length > 22000 && cels.length > 0) break;
      cels.push(cUrl);
      dynBytes += cUrl.length;
    }
    if (cels.length > 0) {
      const rawSize = Number(dp.size);
      const dSize = Number.isFinite(rawSize) ? Math.max(8, Math.min(DYNAMIC_MAX_SIZE, Math.round(rawSize))) : DYNAMIC_DEFAULT_SIZE;
      const dSub = DYNAMIC_SUBTYPES.includes(dp.subType) ? dp.subType : 'WORLD';
      const rawDFps = Number(dp.fps);
      const dFps = Number.isFinite(rawDFps) ? Math.max(1, Math.min(16, Math.round(rawDFps))) : 6;
      const dOpts = sanitizeDynamicOpts(dp.dynamicOpts, dSub);
      dynamicPayload = {
        size: dSize,
        subType: dSub,
        fps: dFps,
        dynamicOpts: {
          mode: dOpts.mode,
          script: String(dOpts.script || '').slice(0, 2400),
          loopSec: dOpts.loopSec,
          loop: dOpts.loop,
          pivots: dOpts.pivots || {}
        },
        cels
      };
    }
  }

  const featuredSpriteId = typeof raw.featuredSpriteId === 'string' ? raw.featuredSpriteId.trim().slice(0, 80) : '';
  const featuredName = typeof raw.featuredName === 'string'
    ? raw.featuredName.replace(/[\r\n]+/g, ' ').trim().slice(0, 24)
    : '';
  const featuredThumbRaw = typeof raw.featuredThumb === 'string' ? raw.featuredThumb.trim() : '';
  const featuredThumb = (featuredThumbRaw.startsWith('data:image/png;base64,') && featuredThumbRaw.length <= 6000)
    ? featuredThumbRaw
    : '';
  const updatedAt = Number.isFinite(Number(raw.updatedAt)) && Number(raw.updatedAt) > 0
    ? Math.floor(Number(raw.updatedAt))
    : 0;
  return {
    bio,
    status,
    accent,
    bgColor,
    bgTileSpriteId,
    bgTileFrames,
    bgTileFps,
    bgTileSize,
    bgTileMode,
    bgTileScale,
    bgTileOpacity,
    avatar,
    iconSpriteId,
    iconFrames,
    iconFps,
    dynamicSpriteId,
    dynamicName,
    dynamicLayer,
    dynamicScale,
    dynamicX,
    dynamicY,
    dynamicPayload,
    featuredSpriteId,
    featuredName,
    featuredThumb,
    updatedAt
  };
}

export const JOINT_KINDS = ['ROPE', 'ROD', 'SPRING'];

export const MAX_SAVED_STRUCTURES = 48;
export const MAX_STRUCTURE_SPAN = 32;
export const MAX_STRUCTURE_TILES = 400;

export function sanitizeStructure(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = (typeof raw.id === 'string' && raw.id.trim())
    ? raw.id.trim().slice(0, 64)
    : ('st_' + Date.now() + '_' + Math.floor(Math.random() * 9999));
  const nameRaw = typeof raw.name === 'string' ? raw.name.replace(/[\r\n]+/g, ' ').trim() : '';
  const name = (nameRaw || 'BUILD').toUpperCase().slice(0, 24);
  const w = Math.max(1, Math.min(MAX_STRUCTURE_SPAN, Math.round(Number(raw.w) || 1)));
  const h = Math.max(1, Math.min(MAX_STRUCTURE_SPAN, Math.round(Number(raw.h) || 1)));

  const tiles = [];
  if (Array.isArray(raw.tiles)) {
    for (let i = 0; i < raw.tiles.length && tiles.length < MAX_STRUCTURE_TILES; i++) {
      const t = raw.tiles[i];
      if (!t || typeof t !== 'object') continue;
      const layer = (t.layer === 'bg' || t.layer === 'fg') ? t.layer : 'main';
      const sid = typeof t.id === 'string' ? t.id.trim().slice(0, 80) : '';
      if (!sid) continue;
      const dx = Math.round(Number(t.dx));
      const dy = Math.round(Number(t.dy));
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) continue;
      if (dx < 0 || dx >= w || dy < 0 || dy >= h) continue;
      const o = Number.isFinite(Number(t.o)) ? (Math.round(Number(t.o)) & 7) : 0;
      tiles.push(o ? { dx, dy, layer, id: sid, o } : { dx, dy, layer, id: sid });
    }
  }
  if (tiles.length === 0) return null;

  const wires = [];
  if (Array.isArray(raw.wires)) {
    for (let i = 0; i < raw.wires.length && wires.length < 64; i++) {
      const wr = raw.wires[i];
      if (!wr || typeof wr !== 'object') continue;
      const fx = Math.round(Number(wr.fx));
      const fy = Math.round(Number(wr.fy));
      const tx = Math.round(Number(wr.tx));
      const ty = Math.round(Number(wr.ty));
      if (
        !Number.isFinite(fx) || !Number.isFinite(fy) || !Number.isFinite(tx) || !Number.isFinite(ty) ||
        fx < 0 || fx >= w || fy < 0 || fy >= h || tx < 0 || tx >= w || ty < 0 || ty >= h
      ) continue;
      const entry = { fx, fy, tx, ty };
      if (wr.inv) entry.inv = true;
      wires.push(entry);
    }
  }

  const joints = [];
  if (Array.isArray(raw.joints)) {
    for (let i = 0; i < raw.joints.length && joints.length < 48; i++) {
      const jt = raw.joints[i];
      if (!jt || typeof jt !== 'object') continue;
      const ax = Math.round(Number(jt.ax));
      const ay = Math.round(Number(jt.ay));
      const bx = Math.round(Number(jt.bx));
      const by = Math.round(Number(jt.by));
      if (
        !Number.isFinite(ax) || !Number.isFinite(ay) || !Number.isFinite(bx) || !Number.isFinite(by) ||
        ax < 0 || ax >= w || ay < 0 || ay >= h || bx < 0 || bx >= w || by < 0 || by >= h
      ) continue;
      const kind = JOINT_KINDS.includes(jt.kind) ? jt.kind : 'ROPE';
      joints.push({ ax, ay, bx, by, kind });
    }
  }

  const createdAt = Number.isFinite(Number(raw.createdAt)) && Number(raw.createdAt) > 0
    ? Math.floor(Number(raw.createdAt))
    : Date.now();
  const updatedAt = Number.isFinite(Number(raw.updatedAt)) && Number(raw.updatedAt) > 0
    ? Math.floor(Number(raw.updatedAt))
    : 0;

  return { id, name, w, h, tiles, wires, joints, createdAt, updatedAt };
}

export function sanitizeStructuresList(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  const seen = new Set();
  for (let i = 0; i < rawList.length && out.length < MAX_SAVED_STRUCTURES; i++) {
    const clean = sanitizeStructure(rawList[i]);
    if (!clean || seen.has(clean.id)) continue;
    seen.add(clean.id);
    out.push(clean);
  }
  return out;
}

/* =========================================================================
   ASEPRITE / GAMEMAKER-STYLE TILESETS & 16-TILE 4-BIT AUTO-TILE MATRIX
   Cardinal bitmask: N = 1, E = 2, S = 4, W = 8 (16 exact combinations).
   4x4 visual layout: top-left 3x3 is standard box (TL/Top/TR, L/Mid/R, BL/Bot/BR),
   right column is 1-wide vertical pillar, bottom row is 1-tall horizontal bridge + island.
   ========================================================================= */
export const MAX_TILESETS = 32;
export const MAX_TILESET_SLOTS = 64;

export const TILESET_TILE_PRESETS = [
  { id: 'SOLID:SOLID', type: 'SOLID', subType: 'SOLID', label: 'Solid' },
  { id: 'SOLID:ONE-WAY', type: 'SOLID', subType: 'ONE-WAY', label: 'One-Way' },
  { id: 'SOLID:STICKY', type: 'SOLID', subType: 'STICKY', label: 'Sticky' },
  { id: 'BACK:BACK', type: 'BACK', subType: 'BACK', label: 'Back Wall' },
  { id: 'SLIDEY:SLIDEY', type: 'SLIDEY', subType: 'SLIDEY', label: 'Ice / Slidey' },
  { id: 'BOUNCY:BOUNCY', type: 'BOUNCY', subType: 'BOUNCY', label: 'Bouncy' },
  { id: 'CRUMBLING:CRUMBLING', type: 'CRUMBLING', subType: 'CRUMBLING', label: 'Crumbling' },
  { id: 'CLIMBABLE:CLIMBABLE', type: 'CLIMBABLE', subType: 'CLIMBABLE', label: 'Climbable' },
  { id: 'THING:THING', type: 'THING', subType: 'THING', label: 'Thing (Prop)' },
  { id: 'LIQUID:LIQUID', type: 'LIQUID', subType: 'LIQUID', label: 'Liquid' },
  { id: 'HARMFUL:HARMFUL', type: 'HARMFUL', subType: 'HARMFUL', label: 'Harmful' }
];

export const AUTOTILE_16_SLOTS = [
  // Row 0: 3x3 top edge + vertical pillar top
  { idx: 0,  mask: 6,  key: 'TL',   label: 'Top-Left' },       // E | S
  { idx: 1,  mask: 14, key: 'T',    label: 'Top Edge' },       // E | S | W
  { idx: 2,  mask: 12, key: 'TR',   label: 'Top-Right' },      // S | W
  { idx: 3,  mask: 4,  key: 'PT',   label: 'Pillar Top' },     // S
  // Row 1: 3x3 middle + vertical pillar middle
  { idx: 4,  mask: 7,  key: 'L',    label: 'Left Edge' },      // N | E | S
  { idx: 5,  mask: 15, key: 'C',    label: 'Center Fill' },    // N | E | S | W
  { idx: 6,  mask: 13, key: 'R',    label: 'Right Edge' },     // N | S | W
  { idx: 7,  mask: 5,  key: 'PM',   label: 'Pillar Mid' },     // N | S
  // Row 2: 3x3 bottom edge + vertical pillar bottom
  { idx: 8,  mask: 3,  key: 'BL',   label: 'Bottom-Left' },    // N | E
  { idx: 9,  mask: 11, key: 'B',    label: 'Bottom Edge' },    // N | E | W
  { idx: 10, mask: 9,  key: 'BR',   label: 'Bottom-Right' },   // N | W
  { idx: 11, mask: 1,  key: 'PB',   label: 'Pillar Bottom' },  // N
  // Row 3: horizontal 1-tall bridge + isolated single island
  { idx: 12, mask: 2,  key: 'HL',   label: 'Bridge Left' },    // E
  { idx: 13, mask: 10, key: 'HM',   label: 'Bridge Mid' },     // E | W
  { idx: 14, mask: 8,  key: 'HR',   label: 'Bridge Right' },   // W
  { idx: 15, mask: 0,  key: 'ISO',  label: 'Single / Island' } // none
];

export const AUTOTILE_MASK_TO_INDEX = (() => {
  const arr = new Array(16).fill(15);
  for (let i = 0; i < AUTOTILE_16_SLOTS.length; i++) {
    arr[AUTOTILE_16_SLOTS[i].mask] = AUTOTILE_16_SLOTS[i].idx;
  }
  return arr;
})();

export function sanitizeTileset(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = (typeof raw.id === 'string' && raw.id.trim())
    ? raw.id.trim().slice(0, 64)
    : ('ts_' + Date.now() + '_' + Math.floor(Math.random() * 9999));
  const nameRaw = typeof raw.name === 'string' ? raw.name.replace(/[\r\n]+/g, ' ').trim() : '';
  const name = (nameRaw || 'TILESET').toUpperCase().slice(0, 24);
  const mode = raw.mode === 'PALETTE' ? 'PALETTE' : 'AUTOTILE';
  const cols = mode === 'AUTOTILE'
    ? 4
    : Math.max(2, Math.min(8, Math.round(Number(raw.cols) || 4)));

  const presetKey = `${String(raw.tileType || 'SOLID').toUpperCase()}:${String(raw.tileSubType || raw.tileType || 'SOLID').toUpperCase()}`;
  const matchedPreset = TILESET_TILE_PRESETS.find(p => p.id === presetKey)
    || TILESET_TILE_PRESETS.find(p => p.type === String(raw.tileType || '').toUpperCase())
    || TILESET_TILE_PRESETS[0];

  const rawSlots = Array.isArray(raw.slots) ? raw.slots : [];
  let slots;
  if (mode === 'AUTOTILE') {
    slots = new Array(16).fill(null);
    for (let i = 0; i < Math.min(16, rawSlots.length); i++) {
      const sid = rawSlots[i];
      if (typeof sid === 'string' && sid.trim()) slots[i] = sid.trim().slice(0, 64);
    }
  } else {
    const cap = Math.min(MAX_TILESET_SLOTS, Math.max(cols * 2, rawSlots.length));
    slots = [];
    for (let i = 0; i < cap; i++) {
      const sid = rawSlots[i];
      slots.push((typeof sid === 'string' && sid.trim()) ? sid.trim().slice(0, 64) : null);
    }
  }

  const createdAt = Number.isFinite(Number(raw.createdAt)) && Number(raw.createdAt) > 0 ? Math.floor(Number(raw.createdAt)) : Date.now();
  const updatedAt = Number.isFinite(Number(raw.updatedAt)) && Number(raw.updatedAt) > 0 ? Math.floor(Number(raw.updatedAt)) : 0;

  return {
    id,
    name,
    mode,
    cols,
    tileType: matchedPreset.type,
    tileSubType: matchedPreset.subType,
    slots,
    createdAt,
    updatedAt
  };
}

export function sanitizeTilesetsList(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  const seen = new Set();
  for (let i = 0; i < rawList.length && out.length < MAX_TILESETS; i++) {
    const clean = sanitizeTileset(rawList[i]);
    if (!clean || seen.has(clean.id)) continue;
    seen.add(clean.id);
    out.push(clean);
  }
  return out;
}

export function getPhysicsSpec(subType) {
  switch (subType) {
    case 'BOUNCY BALL':
      return { mass: 0.65, restitution: 0.74, drag: 1.2, isBall: true, isWheel: false, isThruster: false, isExplosive: false, isHeavy: false, floats: true, standable: false };
    case 'HEAVY METAL':
      return { mass: 3.2, restitution: 0.10, drag: 8.5, isBall: false, isWheel: false, isThruster: false, isExplosive: false, isHeavy: true, floats: false, standable: true };
    case 'WHEEL':
      return { mass: 1.1, restitution: 0.22, drag: 1.8, isBall: true, isWheel: true, isThruster: false, isExplosive: false, isHeavy: false, floats: true, standable: true };
    case 'THRUSTER':
      return { mass: 1.25, restitution: 0.18, drag: 3.2, isBall: false, isWheel: false, isThruster: true, isExplosive: false, isHeavy: false, floats: true, standable: true };
    case 'EXPLOSIVE':
      return { mass: 0.95, restitution: 0.24, drag: 5.5, isBall: false, isWheel: false, isThruster: false, isExplosive: true, isHeavy: false, floats: true, standable: true };
    default: // CRATE
      return { mass: 1.0, restitution: 0.14, drag: 6.8, isBall: false, isWheel: false, isThruster: false, isExplosive: false, isHeavy: false, floats: true, standable: true };
  }
}

export const ACT_SWITCH_MODES = ['TOGGLE', 'TIMED', 'PULSE'];
export const ACT_CHANGE_SOLIDS = ['PASSABLE', 'SOLID WHEN ON', 'SOLID WHEN OFF'];

export const MOTION_RENDER_MODES = ['REPLACE', 'OVERLAY'];
export const MOTION_PLAY_MODES = ['HOLD', 'HOLD_LAST', 'QUICK', 'SPOKEN'];
export const MOTION_PARTICLES = ['NONE', 'HEARTS', 'SPARKLES', 'SWEAT', 'NOTES', 'POOF'];
export const MOTION_FRAME_SPEEDS = ['NORMAL', 'QUICK', 'LONG'];
export const MOTION_DURATIONS = ['ONCE', 'SHORT', 'NORMAL', 'LONG', 'HOLD'];
export const MOTION_FX_STYLES = ['RISE', 'BURSTS', 'FLOWS', 'BRISTLES'];
export const MOTION_FX_DIRS = ['UPWARD', 'FORWARD', 'DIAGONAL', 'BACKWARD', 'DOWNWARD'];
export const MOTION_FX_SPEEDS = ['NORMAL', 'SLOW', 'FAST'];
export const MOTION_FX_LIFETIMES = ['NORMAL', 'BRIEF', 'VERY BRIEF'];
export const MOTION_FX_AMOUNTS = ['NORMAL', 'SINGULAR', 'MORE'];
export const MOTION_BAR_SLOTS = 8; // Legacy default constant; motion bar itself has no slot limit

export function sanitizeMotionBarIds(raw, isValidId = null) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (let i = 0; i < raw.length; i++) {
    const sid = raw[i];
    if (typeof sid !== 'string' || !sid || seen.has(sid)) continue;
    if (typeof isValidId === 'function' && !isValidId(sid)) continue;
    seen.add(sid);
    out.push(sid);
  }
  return out;
}

export function defaultMotionOpts() {
  return {
    v: 2,
    // How the 2 pose frames act
    replacesBody: true,
    frameSpeed: 'NORMAL',
    motionTime: 'NORMAL',
    stops: false,
    softlyAppears: false,
    spoken: false,
    keywords: '',
    sound: '',
    soundSnap: null,
    equipAnim: false,
    allowMove: false,
    // How the Effect (Cel 3) acts
    fxStyle: 'RISE',
    fxDir: 'UPWARD',
    fxSpeed: 'NORMAL',
    fxLifetime: 'NORMAL',
    fxAmount: 'NORMAL',
    fxAtOnce: false,
    fxDelayedStart: false,
    fxRotates: false,
    fxLightweight: false,
    fxBright: false,
    fxBehindBody: false,
    fxFadeIn: false,
    fxZigZag: false,
    fxRandomPos: false,
    fxNonFlipping: false,
    fxInvisible: false
  };
}

export function sanitizeMotionOpts(raw) {
  const base = defaultMotionOpts();
  if (!raw || typeof raw !== 'object') return base;
  const kw = typeof raw.keywords === 'string'
    ? raw.keywords.replace(/\s+/g, ' ').trim().slice(0, 80)
    : '';
  // Migrate legacy v1 motionOpts cleanly
  const replacesBody = typeof raw.replacesBody === 'boolean'
    ? raw.replacesBody
    : (raw.renderMode === 'OVERLAY' ? false : true);
  let frameSpeed = MOTION_FRAME_SPEEDS.includes(raw.frameSpeed) ? raw.frameSpeed : base.frameSpeed;
  if (!raw.frameSpeed && raw.playMode === 'QUICK') frameSpeed = 'QUICK';
  let motionTime = MOTION_DURATIONS.includes(raw.motionTime) ? raw.motionTime : base.motionTime;
  if (!raw.motionTime && raw.playMode === 'HOLD') motionTime = 'HOLD';
  const stops = typeof raw.stops === 'boolean'
    ? raw.stops
    : (raw.playMode === 'HOLD_LAST' || raw.playMode === 'QUICK');
  const spoken = typeof raw.spoken === 'boolean'
    ? raw.spoken
    : (raw.playMode === 'SPOKEN');
  const rawSnd = typeof raw.sound === 'string' ? raw.sound.trim().slice(0, 96) : '';
  const sound = (rawSnd.startsWith('custom:') || rawSnd.startsWith('builtin:')) ? rawSnd : '';
  const soundSnap = (sound.startsWith('custom:') && raw.soundSnap && typeof raw.soundSnap === 'object')
    ? sanitizeSoundOpts(raw.soundSnap)
    : null;
  return {
    v: 2,
    replacesBody,
    frameSpeed,
    motionTime,
    stops,
    softlyAppears: Boolean(raw.softlyAppears),
    spoken,
    keywords: kw,
    sound,
    soundSnap,
    equipAnim: Boolean(raw.equipAnim),
    allowMove: Boolean(raw.allowMove),
    fxStyle: MOTION_FX_STYLES.includes(raw.fxStyle) ? raw.fxStyle : base.fxStyle,
    fxDir: MOTION_FX_DIRS.includes(raw.fxDir) ? raw.fxDir : base.fxDir,
    fxSpeed: MOTION_FX_SPEEDS.includes(raw.fxSpeed) ? raw.fxSpeed : base.fxSpeed,
    fxLifetime: MOTION_FX_LIFETIMES.includes(raw.fxLifetime) ? raw.fxLifetime : base.fxLifetime,
    fxAmount: MOTION_FX_AMOUNTS.includes(raw.fxAmount) ? raw.fxAmount : base.fxAmount,
    fxAtOnce: Boolean(raw.fxAtOnce),
    fxDelayedStart: Boolean(raw.fxDelayedStart),
    fxRotates: Boolean(raw.fxRotates),
    fxLightweight: Boolean(raw.fxLightweight),
    fxBright: Boolean(raw.fxBright),
    fxBehindBody: Boolean(raw.fxBehindBody),
    fxFadeIn: Boolean(raw.fxFadeIn),
    fxZigZag: Boolean(raw.fxZigZag),
    fxRandomPos: Boolean(raw.fxRandomPos),
    fxNonFlipping: Boolean(raw.fxNonFlipping),
    fxInvisible: Boolean(raw.fxInvisible)
  };
}

export function isMotionBarEligible(sp) {
  if (!sp) return false;
  if (sp.type === 'BODY' && sp.subType === 'MOTION') return true;
  if (isDynamicCompanion(sp)) return true;
  return false;
}

export function isDynamicCompanion(sp) {
  if (!sp || sp.type !== 'DYNAMIC') return false;
  const mode = sp.subType || (sp.dynamicOpts && sp.dynamicOpts.mode) || 'WORLD';
  return mode === 'ATTACHABLE' || mode === 'FOLLOWS' || mode === 'CLOSELY FOLLOWS';
}

export function defaultDynamicOpts(mode = 'WORLD') {
  const safeMode = DYNAMIC_SUBTYPES.includes(mode) ? mode : 'WORLD';
  return {
    mode: safeMode,
    startsOnTouch: false,
    loop: true,
    behind: false,
    actionable: false,
    replaces: false,
    loopSec: 3,
    script: '0s: cells show\n0-1.5s: cell 1 up 5\n1.5-3s: cell 1 down 5\n3s: restart',
    pivots: {}
  };
}

export function sanitizeDynamicOpts(raw, subType = 'WORLD') {
  const base = defaultDynamicOpts(subType);
  if (!raw || typeof raw !== 'object') return base;
  const safeMode = DYNAMIC_SUBTYPES.includes(subType)
    ? subType
    : (DYNAMIC_SUBTYPES.includes(raw.mode) ? raw.mode : 'WORLD');
  const parsedLoop = Number(raw.loopSec);
  const loopSec = Number.isFinite(parsedLoop) ? Math.max(0.2, Math.min(15, Math.round(parsedLoop * 10) / 10)) : base.loopSec;
  const script = typeof raw.script === 'string' ? raw.script.slice(0, 4000) : base.script;
  const startsOnTouch = Boolean(raw.startsOnTouch);
  // Existing saved sprites without an explicit `loop` flag default to one-shot when startsOnTouch is ON,
  // and continuous looping when startsOnTouch is OFF.
  const loop = typeof raw.loop === 'boolean' ? raw.loop : !startsOnTouch;
  const pivots = {};
  if (raw.pivots && typeof raw.pivots === 'object') {
    for (let i = 1; i <= DYNAMIC_MAX_CELS; i++) {
      const k = String(i);
      const pv = raw.pivots[k];
      if (pv && Number.isFinite(Number(pv.x)) && Number.isFinite(Number(pv.y))) {
        pivots[k] = {
          x: Math.round(Number(pv.x) * 2) / 2,
          y: Math.round(Number(pv.y) * 2) / 2
        };
      }
    }
  }
  return {
    mode: safeMode,
    startsOnTouch,
    loop,
    behind: Boolean(raw.behind),
    actionable: Boolean(raw.actionable),
    replaces: Boolean(raw.replaces),
    loopSec,
    script,
    pivots
  };
}

export function defaultInteractOpts() {
  return {
    script: '',
    refs: [],
    solid: false,
    affectsBelow: false,
    steadyChange: false,
    slowChange: false,
    nonFlipping: false,
    facesAway: false,
    unnamed: false,
    climbable: false,
    noAutoBack: false,
    fxHot: false,
    fxSteamy: false,
    fxBubbly: false,
    fxShiny: false,
    fxBristling: false,
    fxDripping: false,
    font: 'BLACKWHITE',
    range: 4
  };
}

export function sanitizeInteractOpts(raw) {
  const base = defaultInteractOpts();
  if (!raw || typeof raw !== 'object') return base;
  const script = typeof raw.script === 'string'
    ? raw.script.replace(/\r\n/g, '\n').slice(0, 6000)
    : base.script;
  const refs = [];
  const seen = new Set();
  if (Array.isArray(raw.refs)) {
    for (let i = 0; i < raw.refs.length && refs.length < INTERACT_MAX_REFS; i++) {
      const r = raw.refs[i];
      if (!r || typeof r !== 'object') continue;
      const id = typeof r.id === 'string' ? r.id.trim() : '';
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const name = typeof r.name === 'string' && r.name.trim()
        ? r.name.trim().toUpperCase().slice(0, 24)
        : '';
      refs.push({ id, name });
    }
  }
  const fRaw = typeof raw.font === 'string' ? raw.font.trim().toUpperCase() : base.font;
  const font = INTERACT_FONTS.includes(fRaw) ? fRaw : base.font;
  const rNum = Math.round(Number(raw.range));
  const range = Number.isFinite(rNum) ? Math.max(2, Math.min(10, rNum)) : base.range;
  return {
    script,
    refs,
    solid: Boolean(raw.solid),
    affectsBelow: Boolean(raw.affectsBelow),
    steadyChange: Boolean(raw.steadyChange),
    slowChange: Boolean(raw.slowChange),
    nonFlipping: Boolean(raw.nonFlipping),
    facesAway: Boolean(raw.facesAway),
    unnamed: Boolean(raw.unnamed),
    climbable: Boolean(raw.climbable),
    noAutoBack: Boolean(raw.noAutoBack),
    fxHot: Boolean(raw.fxHot),
    fxSteamy: Boolean(raw.fxSteamy),
    fxBubbly: Boolean(raw.fxBubbly),
    fxShiny: Boolean(raw.fxShiny),
    fxBristling: Boolean(raw.fxBristling),
    fxDripping: Boolean(raw.fxDripping),
    font,
    range
  };
}

export function defaultActOpts() {
  return {
    switchMode: 'TOGGLE',
    duration: 3,
    interval: 1.5,
    range: 4,
    delay: 0,
    changeSolid: 'PASSABLE',
    targetCount: 3,
    autoReset: false,
    chance: 50,
    spawnSpriteId: '',
    maxSpawn: 3
  };
}

export function sanitizeActOpts(raw) {
  const base = defaultActOpts();
  if (!raw || typeof raw !== 'object') return base;
  const dur = Number(raw.duration);
  const intv = Number(raw.interval);
  const rng = Math.round(Number(raw.range));
  const dly = Number(raw.delay);
  const tgt = Math.round(Number(raw.targetCount));
  const chn = Math.round(Number(raw.chance));
  const msp = Math.round(Number(raw.maxSpawn));
  return {
    switchMode: ACT_SWITCH_MODES.includes(raw.switchMode) ? raw.switchMode : base.switchMode,
    duration: Number.isFinite(dur) ? Math.max(0.5, Math.min(30, Math.round(dur * 2) / 2)) : base.duration,
    interval: Number.isFinite(intv) ? Math.max(0.4, Math.min(10, Math.round(intv * 10) / 10)) : base.interval,
    range: Number.isFinite(rng) ? Math.max(2, Math.min(8, rng)) : base.range,
    delay: Number.isFinite(dly) ? Math.max(0, Math.min(10, Math.round(dly * 2) / 2)) : base.delay,
    changeSolid: ACT_CHANGE_SOLIDS.includes(raw.changeSolid) ? raw.changeSolid : base.changeSolid,
    targetCount: Number.isFinite(tgt) ? Math.max(1, Math.min(20, tgt)) : base.targetCount,
    autoReset: Boolean(raw.autoReset),
    chance: Number.isFinite(chn) ? Math.max(10, Math.min(90, chn)) : base.chance,
    spawnSpriteId: typeof raw.spawnSpriteId === 'string' ? raw.spawnSpriteId.trim() : '',
    maxSpawn: Number.isFinite(msp) ? Math.max(1, Math.min(8, msp)) : base.maxSpawn
  };
}

export function isWireLogicInfo(info) {
  if (!info || info.type !== 'ACTIVATOR') return false;
  return (
    info.subType === 'NOT GATE' ||
    info.subType === 'AND GATE' ||
    info.subType === 'OR / RELAY' ||
    info.subType === 'COUNTER' ||
    info.subType === 'RANDOMIZER'
  );
}

export function isWireSourceInfo(info) {
  if (!info) return false;
  if (info.type === 'ACTIVATOR') {
    return (
      info.subType === 'SWITCH' ||
      info.subType === 'PRESSURE PLATE' ||
      info.subType === 'TIMER' ||
      info.subType === 'PROXIMITY' ||
      isWireLogicInfo(info)
    );
  }
  return info.type === 'INTERACTING';
}

export const CAM_ZONE_SHAPES = ['CIRCLE', 'BOX'];
export const CAM_TRANS_SPEEDS = ['INSTANT', 'FAST', 'SMOOTH', 'SLOW'];
export const CAM_TRACK_MODES = ['LOCKED', 'SOFT', 'FOLLOW'];

export function defaultCamOpts(subType = 'GAME CAMERA') {
  const isMovie = subType === 'MOVIE CAMERA';
  return {
    zoom: isMovie ? 2.0 : 2.2,
    range: 8,
    zoneShape: 'CIRCLE',
    offsetX: 0,
    offsetY: 0,
    transIn: 'SMOOTH',
    transOut: 'SMOOTH',
    trackMode: 'LOCKED',
    holdSec: isMovie ? 3 : 0,
    letterbox: isMovie,
    hideInPlay: true
  };
}

export function sanitizeCamOpts(raw, subType = 'GAME CAMERA') {
  const base = defaultCamOpts(subType);
  if (!raw || typeof raw !== 'object') return base;
  const zoomNum = Number(raw.zoom);
  const rangeNum = Math.round(Number(raw.range));
  const offXNum = Math.round(Number(raw.offsetX));
  const offYNum = Math.round(Number(raw.offsetY));
  const holdNum = Number(raw.holdSec);
  return {
    zoom: Number.isFinite(zoomNum) ? Math.max(1.0, Math.min(5.0, Math.round(zoomNum * 10) / 10)) : base.zoom,
    range: Number.isFinite(rangeNum) ? Math.max(2, Math.min(28, rangeNum)) : base.range,
    zoneShape: CAM_ZONE_SHAPES.includes(raw.zoneShape) ? raw.zoneShape : base.zoneShape,
    offsetX: Number.isFinite(offXNum) ? Math.max(-16, Math.min(16, offXNum)) : base.offsetX,
    offsetY: Number.isFinite(offYNum) ? Math.max(-12, Math.min(12, offYNum)) : base.offsetY,
    transIn: CAM_TRANS_SPEEDS.includes(raw.transIn) ? raw.transIn : base.transIn,
    transOut: CAM_TRANS_SPEEDS.includes(raw.transOut) ? raw.transOut : base.transOut,
    trackMode: CAM_TRACK_MODES.includes(raw.trackMode) ? raw.trackMode : base.trackMode,
    holdSec: Number.isFinite(holdNum) ? Math.max(0, Math.min(20, Math.round(holdNum * 2) / 2)) : base.holdSec,
    letterbox: typeof raw.letterbox === 'boolean' ? raw.letterbox : base.letterbox,
    hideInPlay: raw.hideInPlay !== false
  };
}

export function isWireTargetInfo(info) {
  if (!info) return false;
  if (info.type === 'ACTIVATOR') {
    return (
      info.subType === 'DOOR' ||
      info.subType === 'PISTON' ||
      info.subType === 'CHANGE' ||
      info.subType === 'SPAWNER' ||
      isWireLogicInfo(info)
    );
  }
  if (info.type === 'PHYSICS') {
    return info.subType === 'THRUSTER' || info.subType === 'WHEEL' || info.subType === 'EXPLOSIVE';
  }
  if (info.type === 'LIGHT') return true;
  if (info.type === 'CAMERA') return true;
  if (info.type === 'SOUND') return true;
  if (info.type === 'MUSIC') return true;
  if (info.type === 'DYNAMIC') return true;
  if (info.type === 'INTERACTING') return true;
  if (info.type === 'MOVING') return true;
  if (info.type === 'CHANGING' && info.subType === 'ITEM THROWER') return true;
  if (info.type === 'PUSHING') return true;
  if (info.type === 'TRANSPORTING') return true;
  return false;
}

export function defaultBackOpts() {
  return {
    smartFill: true
  };
}

export function sanitizeBackOpts(raw) {
  if (!raw || typeof raw !== 'object') return defaultBackOpts();
  return {
    smartFill: raw.smartFill !== false
  };
}

export function isSmartBackSprite(sp) {
  return Boolean(sp && sp.type === 'BACK' && sp.subType !== 'FAR BACK' && (!sp.backOpts || sp.backOpts.smartFill !== false));
}

/* =========================================================================
   WORLD SCENERY STUDIO (WIDE-CANVAS MULTI-DEPTH PARALLAX BACKDROPS)
   Per-world panoramic pixel-art parallax layers (no anchor tiles needed).
   ========================================================================= */
export const SCENERY_W = 240;
export const SCENERY_H = 120;
export const SCENERY_MAX_LAYERS = 6;
export const SCENERY_DRIFTS = ['NONE', 'LEFT', 'RIGHT', 'WIND'];
export const SCENERY_PALETTE = [
  '#ffffff', '#dfe8f5', '#b3c6de', '#7c96b8', '#4c6588', '#2c3d59', '#1b2538', '#111622',
  '#f4d6a8', '#e8a86a', '#c9724b', '#8d4642', '#522c3c', '#352236', '#7b6399', '#4f4475',
  '#a5d6a7', '#63a375', '#3b7059', '#254741', '#c7b88d', '#917f5e', '#5e503f', '#382f28'
];

export function defaultSceneryLayer(name = 'LAYER 1', depth = 0.22) {
  const safeDepth = Math.round(Math.max(0.05, Math.min(0.65, Number(depth) || 0.22)) * 100) / 100;
  return {
    id: 'sc_' + Date.now() + '_' + Math.floor(Math.random() * 9999),
    name: String(name || 'LAYER 1').trim().toUpperCase().slice(0, 20) || 'LAYER 1',
    visible: true,
    w: SCENERY_W,
    h: SCENERY_H,
    depth: safeDepth,
    yOffset: 0,
    opacity: 95,
    atmoTint: 60,
    autoScale: true,
    tileX: true,
    bottomFade: false,
    drift: 'NONE',
    pixels: { p: [], d: [0, SCENERY_W * SCENERY_H] }
  };
}

export function sanitizeSceneryLayer(raw, idx = 1) {
  const base = defaultSceneryLayer('LAYER ' + idx, 0.22);
  if (!raw || typeof raw !== 'object') return base;
  const w = Math.round(Number(raw.w)) === SCENERY_W ? SCENERY_W : SCENERY_W;
  const h = Math.round(Number(raw.h)) === SCENERY_H ? SCENERY_H : SCENERY_H;
  const rawDepth = Number(raw.depth);
  const depth = Number.isFinite(rawDepth) ? Math.round(Math.max(0.05, Math.min(0.65, rawDepth)) * 100) / 100 : base.depth;
  const rawY = Math.round(Number(raw.yOffset));
  const yOffset = Number.isFinite(rawY) ? Math.max(-160, Math.min(160, rawY)) : 0;
  const rawOp = Math.round(Number(raw.opacity));
  const opacity = Number.isFinite(rawOp) ? Math.max(10, Math.min(100, rawOp)) : base.opacity;
  const rawTint = Math.round(Number(raw.atmoTint));
  const atmoTint = Number.isFinite(rawTint) ? Math.max(0, Math.min(100, rawTint)) : base.atmoTint;
  const pixels = (raw.pixels && typeof raw.pixels === 'object' && Array.isArray(raw.pixels.p) && Array.isArray(raw.pixels.d))
    ? { p: raw.pixels.p.slice(0, 512), d: raw.pixels.d.slice() }
    : { p: [], d: [0, w * h] };
  return {
    id: (typeof raw.id === 'string' && raw.id.trim()) ? raw.id.trim() : base.id,
    name: (typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : ('LAYER ' + idx)).toUpperCase().slice(0, 20),
    visible: raw.visible !== false,
    w,
    h,
    depth,
    yOffset,
    opacity,
    atmoTint,
    autoScale: raw.autoScale !== false,
    tileX: raw.tileX !== false,
    bottomFade: Boolean(raw.bottomFade),
    drift: SCENERY_DRIFTS.includes(raw.drift) ? raw.drift : 'NONE',
    pixels
  };
}

export function defaultFarbackOpts() {
  return {
    layers: [],
    layerOver: false
  };
}

export function sanitizeFarbackOpts(raw) {
  const base = defaultFarbackOpts();
  if (!raw || typeof raw !== 'object') return base;
  const layers = [];
  if (Array.isArray(raw.layers)) {
    const cap = Math.min(SCENERY_MAX_LAYERS, raw.layers.length);
    for (let i = 0; i < cap; i++) {
      layers.push(sanitizeSceneryLayer(raw.layers[i], i + 1));
    }
  }
  return {
    layers,
    layerOver: Boolean(raw.layerOver)
  };
}

export function farbackHasArt(farbackOpts) {
  if (!farbackOpts || !Array.isArray(farbackOpts.layers)) return false;
  for (let i = 0; i < farbackOpts.layers.length; i++) {
    const l = farbackOpts.layers[i];
    if (l && l.pixels && Array.isArray(l.pixels.p) && l.pixels.p.length > 0) return true;
  }
  return false;
}

export function getWireNodeMeta(info) {
  if (!info) return null;
  const canOut = isWireSourceInfo(info);
  const canIn = isWireTargetInfo(info);
  if (!canOut && !canIn) return null;
  let tag = info.type.slice(0, 3);
  if (info.type === 'ACTIVATOR') {
    const map = {
      SWITCH: 'SW',
      'PRESSURE PLATE': 'PLT',
      TIMER: 'TMR',
      PROXIMITY: 'PRX',
      'NOT GATE': 'NOT',
      'AND GATE': 'AND',
      'OR / RELAY': 'OR',
      COUNTER: 'CNT',
      RANDOMIZER: 'RND',
      DOOR: 'DR',
      PISTON: 'PST',
      CHANGE: 'CHG',
      SPAWNER: 'SPW'
    };
    tag = map[info.subType] || 'ACT';
  } else if (info.type === 'LIGHT') {
    tag = 'LGT';
  } else if (info.type === 'PHYSICS') {
    const map = { THRUSTER: 'THR', WHEEL: 'WHL', EXPLOSIVE: 'TNT' };
    tag = map[info.subType] || 'PHY';
  } else if (info.type === 'CAMERA') {
    tag = info.subType === 'MOVIE CAMERA' ? 'CIN' : 'CAM';
  } else if (info.type === 'SOUND') {
    tag = 'SFX';
  } else if (info.type === 'MUSIC') {
    tag = 'MUS';
  } else if (info.type === 'DYNAMIC') {
    tag = 'DYN';
  } else if (info.type === 'MOVING') {
    tag = 'MOV';
  } else if (info.type === 'PUSHING') {
    tag = info.subType === 'CONVEYOR' ? 'BLT' : 'FAN';
  } else if (info.type === 'CHANGING' && info.subType === 'ITEM THROWER') {
    tag = 'THW';
  } else if (info.type === 'INTERACTING') {
    tag = 'INT';
  } else if (info.type === 'TRANSPORTING') {
    tag = 'PRT';
  }
  const role = (canIn && canOut) ? 'GATE' : (canOut ? 'SRC' : 'DST');
  return { tag, role, canOut, canIn };
}
