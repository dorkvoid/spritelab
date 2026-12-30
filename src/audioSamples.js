import { clamp } from './utils.js';

/* =========================================================================
   REAL RECORDED CC0 FOLEY & STUDIO SAMPLE BANK
   Pre-fetches lightweight recorded WAV/OGG samples from assets/audio/,
   decodes them once into Web Audio AudioBuffers, automatically trims
   leading room silence, and RMS-normalizes loudness so every click, step,
   splash, and impact feels crisp, tactile, and evenly balanced.
   Gracefully returns false before decode completes (or on unsupported
   codecs) so callers can fall back cleanly with zero errors.
   ========================================================================= */

const BASE_PATH = 'assets/audio/';

export const SAMPLE_FILES = {
  // Start Screen 3D Cube (genuine CC0 recorded rubber stretch, elastic snap/thud/twang & tactile pops)
  cube_grab: 'cube_grab.ogg',
  cube_poke_1: 'cube_poke_1.ogg',
  cube_poke_2: 'cube_poke_2.ogg',
  cube_pop_1: 'cube_pop_1.ogg',
  cube_pop_2: 'cube_pop_2.ogg',
  cube_stretch: 'cube_stretch.mp3',
  cube_stretch_2: 'cube_stretch_2.mp3',
  cube_rubber_snap: 'cube_rubber_snap.mp3',
  cube_thud: 'cube_thud.mp3',
  cube_twang: 'cube_twang.mp3',
  cube_bounce: 'cube_bounce.mp3',
  cube_snap_1: 'cube_snap_1.ogg',
  cube_snap_2: 'cube_snap_2.ogg',
  cube_glass: 'cube_glass.ogg',

  // UI & Controls (WAV clicks decode universally on every browser)
  ui_click_1: 'ui_click_1.wav',
  ui_click_2: 'ui_click_2.wav',
  ui_click_soft: 'ui_click_soft.wav',
  ui_mouse_click: 'ui_mouse_click.wav',
  ui_tick: 'ui_tick.wav',
  ui_switch_on: 'ui_switch_on.ogg',
  ui_switch_off: 'ui_switch_off.ogg',
  ui_lock: 'ui_lock.ogg',
  ui_swipe: 'ui_swipe.wav',
  ui_flip: 'ui_flip.ogg',
  ui_error: 'ui_error.ogg',
  map_unfold: 'map_unfold.ogg',
  map_refold: 'map_refold.ogg',
  map_fold_leaf: 'map_fold_leaf.ogg',
  tab_creations: 'tab_creations.mp3',
  tab_builds: 'tab_builds.mp3',
  tab_collection: 'tab_collection.mp3',

  // Building & Blocks
  build_place_1: 'build_place_1.ogg',
  build_place_2: 'build_place_2.ogg',
  build_pickup: 'build_pickup.ogg',
  build_pop_1: 'build_pop_1.ogg',
  build_pop_2: 'build_pop_2.ogg',
  build_crunch: 'build_crunch.ogg',
  build_break: 'build_break.ogg',
  build_stones: 'build_stones.ogg',

  // Footsteps & Surface Materials
  step_default_1: 'step_default_1.ogg',
  step_default_2: 'step_default_2.ogg',
  step_default_3: 'step_default_3.ogg',
  step_default_4: 'step_default_4.ogg',
  step_stone: 'step_stone.ogg',
  step_wood_1: 'step_wood_1.ogg',
  step_wood_2: 'step_wood_2.ogg',
  step_wood_3: 'step_wood_3.ogg',
  step_wood_4: 'step_wood_4.ogg',
  step_grass_1: 'step_grass_1.ogg',
  step_grass_2: 'step_grass_2.ogg',
  step_gravel: 'step_gravel.ogg',
  step_sand_1: 'step_sand_1.ogg',
  step_sand_2: 'step_sand_2.ogg',
  step_carpet_1: 'step_carpet_1.ogg',
  step_carpet_2: 'step_carpet_2.ogg',
  step_mud: 'step_mud.ogg',
  step_wet: 'step_wet.ogg',
  step_metal_1: 'step_metal_1.ogg',
  step_metal_2: 'step_metal_2.ogg',
  step_metal_3: 'step_metal_3.ogg',
  step_metal_4: 'step_metal_4.ogg',
  step_metal_land: 'step_metal_land.ogg',
  step_glass_1: 'step_glass_1.ogg',
  step_glass_2: 'step_glass_2.ogg',
  step_slime_1: 'step_slime_1.ogg',
  step_slime_2: 'step_slime_2.ogg',

  // Water & Liquids
  water_splash_in: 'water_splash_in.ogg',
  water_splash_heavy: 'water_splash_heavy.ogg',
  water_splash_out: 'water_splash_out.ogg',
  water_swim: 'water_swim.ogg',
  water_bubble: 'water_bubble.ogg',
  water_bubbles: 'water_bubbles.ogg',

  // Gameplay, Impacts, Gadgets, Chimes & Social
  fx_jump_whoosh: 'fx_jump_whoosh.wav',
  fx_bounce_1: 'fx_bounce_1.ogg',
  fx_bounce_2: 'fx_bounce_2.ogg',
  fx_hurt_1: 'fx_hurt_1.ogg',
  fx_hurt_2: 'fx_hurt_2.ogg',
  fx_death_tumble: 'fx_death_tumble.ogg',
  fx_cloth: 'fx_cloth.wav',
  fx_blade_draw: 'fx_blade_draw.ogg',
  fx_piston: 'fx_piston.ogg',
  fx_air_puff: 'fx_air_puff.ogg',
  fx_explosion: 'fx_explosion.ogg',
  fx_thunder: 'fx_thunder.ogg',
  fx_coin: 'fx_coin.ogg',
  fx_gem: 'fx_gem.ogg',
  fx_bell_1: 'fx_bell_1.ogg',
  fx_bell_2: 'fx_bell_2.ogg',
  fx_save_shutter: 'fx_save_shutter.ogg',
  fx_pop_clean: 'fx_pop_clean.ogg',
  fx_delete: 'fx_delete.ogg',
  fx_cheer: 'fx_cheer.ogg',
  fx_mode_play: 'fx_mode_play.wav',
  fx_toolbelt_strap: 'fx_toolbelt_strap.wav',
  fx_toolbelt_tools: 'fx_toolbelt_tools.ogg',
  fx_portal: 'fx_portal.ogg',
  fx_wood_knock: 'fx_wood_knock.ogg',
  fx_fall_wind: 'fx_fall_wind.ogg'
};

// High-frequency core sounds fetch & decode first so first click/step is instant
const PRIORITY_KEYS = [
  'cube_stretch', 'cube_stretch_2', 'cube_rubber_snap', 'cube_thud', 'cube_twang', 'cube_bounce',
  'cube_grab', 'cube_poke_1', 'cube_poke_2', 'cube_pop_1', 'cube_pop_2',
  'cube_snap_1', 'cube_snap_2', 'cube_glass',
  'ui_click_1', 'ui_click_2', 'ui_click_soft', 'ui_mouse_click', 'ui_tick',
  'ui_error', 'ui_swipe', 'ui_switch_on', 'ui_switch_off', 'ui_lock', 'ui_flip',
  'map_unfold', 'map_refold', 'map_fold_leaf',
  'tab_creations', 'tab_builds', 'tab_collection',
  'fx_mode_play', 'fx_toolbelt_strap', 'fx_toolbelt_tools', 'fx_save_shutter', 'fx_pop_clean', 'fx_delete', 'fx_cheer',
  'step_default_1', 'step_default_2', 'step_default_3', 'step_default_4',
  'step_stone', 'step_wood_1', 'step_wood_2',
  'step_metal_1', 'step_metal_2', 'step_metal_3', 'step_metal_4', 'step_metal_land',
  'build_place_1', 'build_place_2', 'build_crunch', 'build_pickup', 'build_pop_1', 'build_pop_2',
  'fx_jump_whoosh', 'fx_hurt_1', 'fx_bell_1', 'water_splash_in', 'water_bubble', 'fx_fall_wind'
];

// Slow natural swells that should keep their organic opening ramp
const NO_TRIM_KEYS = new Set(['fx_thunder', 'fx_cloth', 'fx_toolbelt_strap', 'ui_swipe', 'fx_jump_whoosh', 'fx_fall_wind']);

export function createSampleBank() {
  const rawBytes = new Map();     // key -> ArrayBuffer (fetched before AudioContext exists)
  const decoded = new Map();      // key -> { buffer, trimStart, normGain, duration }
  const pendingFetch = new Map(); // key -> Promise<ArrayBuffer|null>
  const pendingDecode = new Map();// key -> Promise<object|null>
  const failed = new Set();

  let activeCtx = null;
  let prefetchStarted = false;
  let decodePumpStarted = false;
  let lastPickMap = new Map();

  function analyzeBuffer(key, buf) {
    const chCount = Math.min(2, buf.numberOfChannels || 1);
    const len = buf.length || 0;
    const sr = buf.sampleRate || 44100;
    if (!len || !chCount) {
      return { buffer: buf, trimStart: 0, normGain: 1, duration: buf.duration || 0 };
    }

    let peak = 0;
    const ch0 = buf.getChannelData(0);
    const ch1 = chCount > 1 ? buf.getChannelData(1) : null;
    for (let i = 0; i < len; i++) {
      const a0 = Math.abs(ch0[i]);
      const a1 = ch1 ? Math.abs(ch1[i]) : 0;
      const m = a0 > a1 ? a0 : a1;
      if (m > peak) peak = m;
    }

    let onsetIdx = 0;
    if (!NO_TRIM_KEYS.has(key) && peak > 0.002) {
      const thresh = peak * 0.035;
      for (let i = 0; i < len; i++) {
        const a0 = Math.abs(ch0[i]);
        const a1 = ch1 ? Math.abs(ch1[i]) : 0;
        if ((a0 > a1 ? a0 : a1) >= thresh) {
          onsetIdx = Math.max(0, i - Math.floor(sr * 0.0015));
          break;
        }
      }
    }

    // Active-window RMS over the first 220ms after onset so crisp transients & sustained bells level evenly
    const winEnd = Math.min(len, onsetIdx + Math.floor(sr * 0.22));
    let sqSum = 0;
    let count = 0;
    for (let i = onsetIdx; i < winEnd; i++) {
      const v0 = ch0[i];
      const v1 = ch1 ? ch1[i] : v0;
      sqSum += 0.5 * (v0 * v0 + v1 * v1);
      count++;
    }
    const rms = Math.sqrt(sqSum / Math.max(1, count));
    const targetRms = 0.20;
    let normGain = rms > 0.004 ? (targetRms / rms) : 1.0;
    normGain = clamp(normGain, 0.28, 2.2);
    if (peak * normGain > 0.92 && peak > 0) {
      normGain = 0.92 / peak;
    }

    return {
      buffer: buf,
      trimStart: onsetIdx / sr,
      normGain,
      duration: Math.max(0.01, buf.duration - onsetIdx / sr)
    };
  }

  function fetchBytes(key) {
    if (rawBytes.has(key)) return Promise.resolve(rawBytes.get(key));
    if (failed.has(key)) return Promise.resolve(null);
    if (pendingFetch.has(key)) return pendingFetch.get(key);
    const file = SAMPLE_FILES[key];
    if (!file || typeof fetch !== 'function') return Promise.resolve(null);
    const p = fetch(BASE_PATH + file)
      .then(res => (res.ok ? res.arrayBuffer() : null))
      .then(ab => {
        pendingFetch.delete(key);
        if (ab && ab.byteLength > 0) {
          rawBytes.set(key, ab);
          return ab;
        }
        failed.add(key);
        return null;
      })
      .catch(() => {
        pendingFetch.delete(key);
        failed.add(key);
        return null;
      });
    pendingFetch.set(key, p);
    return p;
  }

  function decodeKey(ctx, key) {
    if (!ctx) return Promise.resolve(null);
    if (decoded.has(key)) return Promise.resolve(decoded.get(key));
    if (failed.has(key)) return Promise.resolve(null);
    if (pendingDecode.has(key)) return pendingDecode.get(key);

    const p = fetchBytes(key)
      .then(ab => {
        if (!ab || !ctx) return null;
        // Clone buffer slice because decodeAudioData detaches its input ArrayBuffer
        const copy = ab.slice(0);
        return new Promise(resolve => {
          try {
            const ret = ctx.decodeAudioData(
              copy,
              buf => resolve(buf || null),
              () => resolve(null)
            );
            if (ret && typeof ret.then === 'function') {
              ret.then(buf => resolve(buf || null), () => resolve(null));
            }
          } catch (_) {
            resolve(null);
          }
        });
      })
      .then(buf => {
        pendingDecode.delete(key);
        if (buf) {
          const entry = analyzeBuffer(key, buf);
          decoded.set(key, entry);
          rawBytes.delete(key); // Free raw encoded bytes once decoded into AudioBuffer
          return entry;
        }
        failed.add(key);
        rawBytes.delete(key);
        return null;
      })
      .catch(() => {
        pendingDecode.delete(key);
        failed.add(key);
        return null;
      });

    pendingDecode.set(key, p);
    return p;
  }

  function buildQueue() {
    const seen = new Set();
    const out = [];
    for (let i = 0; i < PRIORITY_KEYS.length; i++) {
      const k = PRIORITY_KEYS[i];
      if (SAMPLE_FILES[k] && !seen.has(k)) {
        seen.add(k);
        out.push(k);
      }
    }
    const all = Object.keys(SAMPLE_FILES);
    for (let i = 0; i < all.length; i++) {
      const k = all[i];
      if (!seen.has(k)) {
        seen.add(k);
        out.push(k);
      }
    }
    return out;
  }

  // Start lightweight network fetch immediately on module boot (before AudioContext unlock)
  function startPrefetch() {
    if (prefetchStarted || typeof fetch !== 'function') return;
    prefetchStarted = true;
    const queue = buildQueue();
    let idx = 0;
    const concurrency = 4;
    function pump() {
      if (idx >= queue.length) return;
      const key = queue[idx++];
      if (decoded.has(key) || rawBytes.has(key) || failed.has(key)) {
        pump();
        return;
      }
      fetchBytes(key).then(() => {
        if (activeCtx && !decoded.has(key) && !failed.has(key)) {
          decodeKey(activeCtx, key).finally(pump);
        } else {
          pump();
        }
      });
    }
    for (let i = 0; i < concurrency; i++) pump();
  }

  // Bind AudioContext on first unlock and decode all fetched & queued samples in background
  function warmDecode(ctx) {
    if (!ctx) return;
    activeCtx = ctx;
    if (decodePumpStarted) return;
    decodePumpStarted = true;
    startPrefetch();
    const queue = buildQueue();
    let idx = 0;
    const concurrency = 4;
    function pump() {
      if (idx >= queue.length) return;
      const key = queue[idx++];
      if (decoded.has(key) || failed.has(key)) {
        pump();
        return;
      }
      decodeKey(ctx, key).finally(pump);
    }
    for (let i = 0; i < concurrency; i++) pump();
  }

  function pickKey(keyOrArr) {
    if (!Array.isArray(keyOrArr)) return keyOrArr;
    if (keyOrArr.length === 0) return null;
    if (keyOrArr.length === 1) return keyOrArr[0];
    // Prefer already-decoded keys and avoid repeating the exact same variation back-to-back
    const ready = keyOrArr.filter(k => decoded.has(k));
    const pool = ready.length > 0 ? ready : keyOrArr;
    const groupId = keyOrArr.join('|');
    const prev = lastPickMap.get(groupId);
    let choice = pool[Math.floor(Math.random() * pool.length)];
    if (pool.length > 1 && choice === prev) {
      choice = pool[(pool.indexOf(choice) + 1) % pool.length];
    }
    lastPickMap.set(groupId, choice);
    return choice;
  }

  function has(keyOrArr) {
    if (Array.isArray(keyOrArr)) return keyOrArr.some(k => decoded.has(k));
    return decoded.has(keyOrArr);
  }

  function play(ctx, sendOutFn, safeStartFn, keyOrArr, opts = null) {
    if (!ctx) return false;
    activeCtx = ctx;
    const key = pickKey(keyOrArr);
    if (!key) return false;
    const entry = decoded.get(key);
    if (!entry || !entry.buffer) {
      if (!failed.has(key)) decodeKey(ctx, key);
      return false;
    }

    const o = opts || {};
    const st = safeStartFn(ctx.currentTime + (Number(o.delay) || 0));
    const src = ctx.createBufferSource();
    src.buffer = entry.buffer;

    const baseRate = Number.isFinite(o.rate) ? o.rate : 1.0;
    const jitter = Number.isFinite(o.rateJitter) ? o.rateJitter : 0;
    const rate = clamp(
      jitter > 0 ? baseRate * (1 + (Math.random() * 2 - 1) * jitter) : baseRate,
      0.35,
      2.6
    );
    src.playbackRate.setValueAtTime(rate, st);

    let chain = src;
    if (o.filterType && Number.isFinite(o.filterFreq)) {
      const filt = ctx.createBiquadFilter();
      filt.type = o.filterType;
      filt.frequency.setValueAtTime(clamp(o.filterFreq, 60, 16000), st);
      if (Number.isFinite(o.filterQ)) filt.Q.value = o.filterQ;
      chain.connect(filt);
      chain = filt;
    } else if (o.airRollOff !== false) {
      // Subtle cohesive studio air roll-off smooths out mismatched mic hiss floors across packs
      const air = ctx.createBiquadFilter();
      air.type = 'lowpass';
      air.frequency.setValueAtTime(Number.isFinite(o.airRollOff) ? clamp(o.airRollOff, 2000, 16000) : 10200, st);
      air.Q.value = 0.5;
      chain.connect(air);
      chain = air;
    }

    const vol = clamp((Number.isFinite(o.vol) ? o.vol : 0.45) * entry.normGain, 0.001, 1.35);
    const gain = ctx.createGain();
    const fadeIn = Number.isFinite(o.fadeIn) ? o.fadeIn : 0.0022;
    const offset = clamp(entry.trimStart + (Number(o.offset) || 0), 0, Math.max(0, entry.buffer.duration - 0.01));
    const availDur = Math.max(0.018, (entry.buffer.duration - offset) / rate);
    const isTrimmed = Number.isFinite(o.maxDur) && o.maxDur < availDur - 0.005;
    const playDur = isTrimmed ? Math.max(0.03, o.maxDur) : availDur;

    const fadeInClamped = Math.min(fadeIn, playDur * 0.25);
    if (fadeInClamped > 0.0005) {
      gain.gain.setValueAtTime(0.0001, st);
      gain.gain.linearRampToValueAtTime(vol, st + fadeInClamped);
    } else {
      gain.gain.setValueAtTime(vol, st);
    }

    // Always apply a smooth natural tail fade (even on untrimmed clips!) so raw room-tone
    // floors never chop abruptly to digital silence; trimmed clips get a generous release tail.
    const defaultFade = isTrimmed
      ? Math.max(0.085, playDur * 0.50)
      : Math.min(0.115, playDur * 0.32);
    const maxFade = Math.max(0.014, playDur - fadeInClamped - 0.004);
    const fadeOut = clamp(Number.isFinite(o.fadeOut) ? o.fadeOut : defaultFade, 0.014, Math.min(maxFade, playDur * 0.78));
    const fadeStart = st + Math.max(fadeInClamped + 0.002, playDur - fadeOut);
    const fadeEnd = st + playDur;
    const effFade = Math.max(0.006, fadeEnd - fadeStart);
    const fadeMid = fadeStart + effFade * 0.46;

    gain.gain.setValueAtTime(vol, fadeStart);
    gain.gain.linearRampToValueAtTime(Math.max(0.0005, vol * 0.36), fadeMid);
    gain.gain.exponentialRampToValueAtTime(0.0001, fadeEnd);
    gain.gain.linearRampToValueAtTime(0, fadeEnd + 0.006);

    chain.connect(gain);
    const wet = Number.isFinite(o.wet) ? o.wet : 0.28;
    const pan = Number.isFinite(o.pan) ? o.pan : 0;
    const echo = Number.isFinite(o.echo) ? o.echo : -1;
    sendOutFn(gain, wet, pan, echo);

    try {
      src.start(st, offset);
      if (isTrimmed) {
        src.stop(fadeEnd + 0.02);
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  function playSoon(ctx, sendOutFn, safeStartFn, keyOrArr, opts = null) {
    if (play(ctx, sendOutFn, safeStartFn, keyOrArr, opts)) return true;
    if (!ctx) return false;
    activeCtx = ctx;
    const key = pickKey(keyOrArr);
    if (!key || failed.has(key)) return false;
    const startedAt = performance.now();
    decodeKey(ctx, key).then(entry => {
      if (!entry || !entry.buffer) return;
      if (performance.now() - startedAt > 240) return;
      play(ctx, sendOutFn, safeStartFn, key, opts);
    });
    return true;
  }

  function getDecoded(key) {
    return decoded.get(key) || null;
  }

  function ensureDecoded(ctx, key) {
    if (!ctx || !key) return Promise.resolve(null);
    activeCtx = ctx;
    if (decoded.has(key)) return Promise.resolve(decoded.get(key));
    return decodeKey(ctx, key);
  }

  function getStats() {
    const total = Object.keys(SAMPLE_FILES).length;
    return {
      total,
      loaded: decoded.size,
      fetched: rawBytes.size + decoded.size,
      failed: failed.size,
      ready: decoded.size > 0
    };
  }

  return {
    startPrefetch,
    warmDecode,
    has,
    getDecoded,
    ensureDecoded,
    play,
    playSoon,
    getStats
  };
}
