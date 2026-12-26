const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/* =========================================================================
   SPRITELAB DYNAMIC ACOUSTIC SOUND ENGINE + RETRO SYNTH + CLIP CODEC
   Supports 3 modes per SOUND sprite:
     - 'DYNAMIC' : Multi-stage Web Audio acoustic, foley, cartoon, critter,
                   and Karplus-Strong plucked-string engines (non-chiptune!)
     - 'RETRO'   : Classic optional chiptune oscillator synthesizer
     - 'CLIP'    : Mic-recorded or imported short audio clip (compact 16kHz
                   8-bit mu-law storage) with live pitch/reverse/robot/lofi FX
   Zero module imports (dependency-free so constants.js can safely import it).
   ========================================================================= */

export const SOUND_MODES = ['DYNAMIC', 'RETRO', 'CLIP'];
export const SOUND_WAVES = ['SINE', 'TRIANGLE', 'SQUARE', 'SAWTOOTH', 'NOISE', 'BELL'];
export const SOUND_SUBTYPES = ['ON SPACE', 'ON TOUCH', 'AMBIENT'];
export const SOUND_CATEGORIES = ['ALL', 'CARTOON', 'FOLEY', 'CRITTER', 'MUSICAL', 'RETRO'];

export const CLIP_SAMPLE_RATE = 16000;
export const CLIP_MAX_SECONDS = 3.5;

/* Curated Dynamic + Retro Preset Library (34 sounds across 5 categories) */
export const SOUND_PRESETS = [
  // CARTOON / COMEDY
  { id: 'WET_FART', label: 'WET FART', cat: 'CARTOON', mode: 'DYNAMIC', patch: 'wet_fart', pitch: 0, speed: 1.0, texture: 0.72, tone: 0.55, reverb: 0.24, variation: 0.22, volume: 0.88 },
  { id: 'SQUEAKY_TOOT', label: 'SQUEAKY TOOT', cat: 'CARTOON', mode: 'DYNAMIC', patch: 'squeaky_toot', pitch: 0, speed: 1.0, texture: 0.65, tone: 0.70, reverb: 0.20, variation: 0.25, volume: 0.85 },
  { id: 'DEEP_BURP', label: 'DEEP BURP', cat: 'CARTOON', mode: 'DYNAMIC', patch: 'deep_burp', pitch: 0, speed: 1.0, texture: 0.68, tone: 0.52, reverb: 0.30, variation: 0.20, volume: 0.88 },
  { id: 'BOING', label: 'BOING', cat: 'CARTOON', mode: 'DYNAMIC', patch: 'boing', pitch: 0, speed: 1.0, texture: 0.50, tone: 0.68, reverb: 0.22, variation: 0.14, volume: 0.85 },
  { id: 'SLIDE_WHISTLE', label: 'SLIDE WHISTLE', cat: 'CARTOON', mode: 'DYNAMIC', patch: 'slide_whistle', pitch: 0, speed: 1.0, texture: 0.30, tone: 0.78, reverb: 0.28, variation: 0.12, volume: 0.80 },
  { id: 'BONK', label: 'BONK', cat: 'CARTOON', mode: 'DYNAMIC', patch: 'bonk', pitch: 0, speed: 1.0, texture: 0.55, tone: 0.60, reverb: 0.20, variation: 0.16, volume: 0.88 },
  { id: 'HONK', label: 'CLOWN HONK', cat: 'CARTOON', mode: 'DYNAMIC', patch: 'honk', pitch: 0, speed: 1.0, texture: 0.60, tone: 0.70, reverb: 0.24, variation: 0.14, volume: 0.82 },
  { id: 'SPLAT', label: 'SPLAT', cat: 'CARTOON', mode: 'DYNAMIC', patch: 'splat', pitch: 0, speed: 1.0, texture: 0.75, tone: 0.58, reverb: 0.22, variation: 0.24, volume: 0.88 },

  // FOLEY / WORLD
  { id: 'WOOD_KNOCK', label: 'WOOD KNOCK', cat: 'FOLEY', mode: 'DYNAMIC', patch: 'wood_knock', pitch: 0, speed: 1.0, texture: 0.45, tone: 0.62, reverb: 0.24, variation: 0.18, volume: 0.86 },
  { id: 'GLASS_BREAK', label: 'GLASS BREAK', cat: 'FOLEY', mode: 'DYNAMIC', patch: 'glass_break', pitch: 0, speed: 1.0, texture: 0.72, tone: 0.85, reverb: 0.34, variation: 0.22, volume: 0.84 },
  { id: 'DOOR_CREAK', label: 'DOOR CREAK', cat: 'FOLEY', mode: 'DYNAMIC', patch: 'door_creak', pitch: 0, speed: 1.0, texture: 0.65, tone: 0.56, reverb: 0.36, variation: 0.18, volume: 0.84 },
  { id: 'WATER_PLOP', label: 'WATER PLOP', cat: 'FOLEY', mode: 'DYNAMIC', patch: 'water_plop', pitch: 0, speed: 1.0, texture: 0.50, tone: 0.72, reverb: 0.34, variation: 0.20, volume: 0.86 },
  { id: 'BIG_SPLASH', label: 'BIG SPLASH', cat: 'FOLEY', mode: 'DYNAMIC', patch: 'big_splash', pitch: 0, speed: 1.0, texture: 0.74, tone: 0.68, reverb: 0.38, variation: 0.20, volume: 0.86 },
  { id: 'ANVIL_CLANG', label: 'ANVIL CLANG', cat: 'FOLEY', mode: 'DYNAMIC', patch: 'anvil_clang', pitch: 0, speed: 1.0, texture: 0.60, tone: 0.80, reverb: 0.42, variation: 0.12, volume: 0.84 },
  { id: 'CRUNCH', label: 'CRUNCH', cat: 'FOLEY', mode: 'DYNAMIC', patch: 'crunch', pitch: 0, speed: 1.0, texture: 0.75, tone: 0.72, reverb: 0.16, variation: 0.24, volume: 0.86 },
  { id: 'THUNDER', label: 'THUNDER', cat: 'FOLEY', mode: 'DYNAMIC', patch: 'thunder', pitch: 0, speed: 1.0, texture: 0.78, tone: 0.44, reverb: 0.52, variation: 0.20, volume: 0.90 },

  // CRITTER / VOICES
  { id: 'CAT_MEOW', label: 'CAT MEOW', cat: 'CRITTER', mode: 'DYNAMIC', patch: 'cat_meow', pitch: 0, speed: 1.0, texture: 0.48, tone: 0.72, reverb: 0.24, variation: 0.16, volume: 0.84 },
  { id: 'DUCK_QUACK', label: 'DUCK QUACK', cat: 'CRITTER', mode: 'DYNAMIC', patch: 'duck_quack', pitch: 0, speed: 1.0, texture: 0.62, tone: 0.70, reverb: 0.22, variation: 0.18, volume: 0.84 },
  { id: 'BIRD_CHIRP', label: 'BIRD CHIRP', cat: 'CRITTER', mode: 'DYNAMIC', patch: 'bird_chirp', pitch: 0, speed: 1.0, texture: 0.35, tone: 0.86, reverb: 0.30, variation: 0.22, volume: 0.80 },
  { id: 'GHOST_OOO', label: 'GHOST OOO', cat: 'CRITTER', mode: 'DYNAMIC', patch: 'ghost_ooo', pitch: 0, speed: 1.0, texture: 0.45, tone: 0.60, reverb: 0.62, variation: 0.14, volume: 0.84 },
  { id: 'GROWL', label: 'MONSTER GROWL', cat: 'CRITTER', mode: 'DYNAMIC', patch: 'growl', pitch: 0, speed: 1.0, texture: 0.80, tone: 0.48, reverb: 0.36, variation: 0.18, volume: 0.88 },
  { id: 'TALK_BLIP', label: 'VOICE CHIRP', cat: 'CRITTER', mode: 'DYNAMIC', patch: 'talk_blip', pitch: 0, speed: 1.0, texture: 0.42, tone: 0.70, reverb: 0.20, variation: 0.28, volume: 0.84 },

  // MUSICAL / ORGANIC
  { id: 'GUITAR_PLUCK', label: 'GUITAR PLUCK', cat: 'MUSICAL', mode: 'DYNAMIC', patch: 'guitar_pluck', pitch: 0, speed: 1.0, texture: 0.55, tone: 0.72, reverb: 0.34, variation: 0.10, volume: 0.86 },
  { id: 'HARP_CHORD', label: 'HARP CHORD', cat: 'MUSICAL', mode: 'DYNAMIC', patch: 'harp_chord', pitch: 0, speed: 1.0, texture: 0.45, tone: 0.82, reverb: 0.48, variation: 0.08, volume: 0.84 },
  { id: 'MARIMBA', label: 'MARIMBA', cat: 'MUSICAL', mode: 'DYNAMIC', patch: 'marimba', pitch: 0, speed: 1.0, texture: 0.40, tone: 0.68, reverb: 0.30, variation: 0.10, volume: 0.86 },
  { id: 'WIND_CHIME', label: 'WIND CHIME', cat: 'MUSICAL', mode: 'DYNAMIC', patch: 'wind_chime', pitch: 0, speed: 1.0, texture: 0.42, tone: 0.86, reverb: 0.52, variation: 0.14, volume: 0.82 },
  { id: 'KICK_DRUM', label: 'KICK DRUM', cat: 'MUSICAL', mode: 'DYNAMIC', patch: 'kick_drum', pitch: 0, speed: 1.0, texture: 0.62, tone: 0.56, reverb: 0.18, variation: 0.10, volume: 0.90 },
  { id: 'SNARE_DRUM', label: 'SNARE DRUM', cat: 'MUSICAL', mode: 'DYNAMIC', patch: 'snare_drum', pitch: 0, speed: 1.0, texture: 0.68, tone: 0.76, reverb: 0.26, variation: 0.14, volume: 0.86 },

  // RETRO / OPTIONAL CHIPTUNE
  { id: 'COIN', label: '8-BIT COIN', cat: 'RETRO', mode: 'RETRO', wave: 'SQUARE', freq: 988, slide: 0, attack: 0.004, decay: 0.34, vibratoDepth: 0, vibratoRate: 10, arp: 1.335, arpDelay: 0.075, toneHz: 5200, volume: 0.68, reverb: 0.22 },
  { id: 'JUMP', label: '8-BIT JUMP', cat: 'RETRO', mode: 'RETRO', wave: 'SQUARE', freq: 240, slide: 420, attack: 0.005, decay: 0.22, vibratoDepth: 0, vibratoRate: 12, arp: 1.0, arpDelay: 0.08, toneHz: 3400, volume: 0.65, reverb: 0.14 },
  { id: 'LASER', label: '8-BIT LASER', cat: 'RETRO', mode: 'RETRO', wave: 'SAWTOOTH', freq: 1180, slide: -960, attack: 0.003, decay: 0.24, vibratoDepth: 12, vibratoRate: 26, arp: 1.0, arpDelay: 0.07, toneHz: 4600, volume: 0.64, reverb: 0.18 },
  { id: 'POWERUP', label: '8-BIT POWER', cat: 'RETRO', mode: 'RETRO', wave: 'SQUARE', freq: 440, slide: 180, attack: 0.005, decay: 0.44, vibratoDepth: 10, vibratoRate: 16, arp: 1.5, arpDelay: 0.09, toneHz: 5000, volume: 0.66, reverb: 0.28 },
  { id: 'WARP', label: '8-BIT WARP', cat: 'RETRO', mode: 'RETRO', wave: 'TRIANGLE', freq: 280, slide: 680, attack: 0.015, decay: 0.48, vibratoDepth: 36, vibratoRate: 18, arp: 1.5, arpDelay: 0.18, toneHz: 4200, volume: 0.72, reverb: 0.36 },
  { id: 'EXPLODE', label: '8-BIT BOOM', cat: 'RETRO', mode: 'RETRO', wave: 'NOISE', freq: 180, slide: -120, attack: 0.004, decay: 0.58, vibratoDepth: 0, vibratoRate: 6, arp: 1.0, arpDelay: 0.08, toneHz: 640, volume: 0.84, reverb: 0.38 }
];

export const CLIP_FX_PRESETS = [
  { id: 'NORMAL', label: 'NORMAL', clipRate: 1.0, clipReverse: false, clipRobot: 0, clipLofi: 0, reverb: 0.15 },
  { id: 'CHIPMUNK', label: 'CHIPMUNK', clipRate: 1.65, clipReverse: false, clipRobot: 0, clipLofi: 0, reverb: 0.15 },
  { id: 'MONSTER', label: 'MONSTER', clipRate: 0.62, clipReverse: false, clipRobot: 0.15, clipLofi: 0.15, reverb: 0.42 },
  { id: 'ROBOT', label: 'ROBOT', clipRate: 1.0, clipReverse: false, clipRobot: 0.82, clipLofi: 0.35, reverb: 0.22 },
  { id: 'RADIO', label: 'RADIO', clipRate: 1.0, clipReverse: false, clipRobot: 0, clipLofi: 0.88, reverb: 0.12 },
  { id: 'GHOST_REV', label: 'REVERSE', clipRate: 0.92, clipReverse: true, clipRobot: 0, clipLofi: 0, reverb: 0.52 }
];

export function defaultSoundOpts() {
  return {
    mode: 'DYNAMIC',
    preset: 'WATER_PLOP',
    patch: 'water_plop',
    // Dynamic acoustic macro controls
    pitch: 0,           // -18..+18 semitones
    speed: 1.0,         // 0.4..2.2 length/speed scale
    texture: 0.55,      // 0..1 grit / wetness / harmonics
    tone: 0.70,         // 0..1 brightness (warm muffled <-> crisp)
    variation: 0.18,    // 0..1 organic per-play micro-variation
    volume: 0.85,       // 0.1..1.0
    reverb: 0.30,       // 0..1 room echo
    // Optional Retro Synth fields (preserved for backward compat & Retro tab)
    wave: 'SQUARE',
    freq: 520,
    slide: 0,
    attack: 0.005,
    decay: 0.30,
    vibratoDepth: 0,
    vibratoRate: 12,
    arp: 1.335,
    arpDelay: 0.075,
    toneHz: 4600,
    // Optional Recorded / Imported Audio Clip + non-destructive FX
    clip: null,         // { sr: 16000, len: number, data: base64(mu-law), name: string } | null
    clipRate: 1.0,      // 0.4..2.2 playbackRate (pitch/speed)
    clipReverse: false,
    clipRobot: 0,       // 0..1 ring modulation
    clipLofi: 0,        // 0..1 radio/megaphone saturation
    clipTrimStart: 0,   // 0..0.95
    clipTrimEnd: 1.0,   // 0.05..1.0
    // In-world behavior
    hideInPlay: false,
    repeatSec: 3
  };
}

export function sanitizeSoundOpts(raw) {
  const base = defaultSoundOpts();
  if (!raw || typeof raw !== 'object') return base;
  const num = (v, fb, lo, hi, dec = 3) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return fb;
    const f = Math.pow(10, dec);
    return Math.round(clamp(n, lo, hi) * f) / f;
  };

  // Backward compatibility: v1 sound sprites had `wave` + `freq` without `mode`
  let mode = SOUND_MODES.includes(raw.mode) ? raw.mode : null;
  if (!mode) {
    if (raw.clip && raw.clip.data) mode = 'CLIP';
    else if (typeof raw.patch === 'string' && raw.patch) mode = 'DYNAMIC';
    else if (typeof raw.wave === 'string' && Number.isFinite(Number(raw.freq))) mode = 'RETRO';
    else mode = base.mode;
  }

  // Handle legacy numeric `tone` (Hz 300..9000) vs normalized `tone` (0..1)
  let toneNorm = base.tone;
  let toneHz = base.toneHz;
  if (Number.isFinite(Number(raw.toneHz))) {
    toneHz = num(raw.toneHz, base.toneHz, 300, 9000, 0);
  }
  if (Number.isFinite(Number(raw.tone))) {
    const tv = Number(raw.tone);
    if (tv > 1.5) {
      toneHz = num(tv, base.toneHz, 300, 9000, 0);
      toneNorm = clamp((toneHz - 300) / 8700, 0.05, 1);
    } else {
      toneNorm = num(tv, base.tone, 0, 1, 2);
    }
  }

  let clip = null;
  if (raw.clip && typeof raw.clip === 'object' && typeof raw.clip.data === 'string' && raw.clip.data.length > 0) {
    const sr = clamp(Math.round(Number(raw.clip.sr)) || CLIP_SAMPLE_RATE, 8000, 24000);
    const len = clamp(Math.round(Number(raw.clip.len)) || 0, 0, Math.floor(sr * CLIP_MAX_SECONDS));
    if (len > 32 && raw.clip.data.length <= 96000) {
      clip = {
        sr,
        len,
        data: raw.clip.data,
        name: typeof raw.clip.name === 'string' ? raw.clip.name.slice(0, 28) : 'CLIP'
      };
    }
  }
  if (mode === 'CLIP' && !clip) mode = 'DYNAMIC';

  const trimStart = num(raw.clipTrimStart, 0, 0, 0.9, 2);
  const trimEnd = Math.max(trimStart + 0.05, num(raw.clipTrimEnd, 1, 0.05, 1, 2));

  return {
    mode,
    preset: typeof raw.preset === 'string' && raw.preset.trim() ? raw.preset.trim().toUpperCase().slice(0, 20) : base.preset,
    patch: typeof raw.patch === 'string' && raw.patch.trim() ? raw.patch.trim().toLowerCase().slice(0, 24) : base.patch,
    pitch: num(raw.pitch, base.pitch, -18, 18, 1),
    speed: num(raw.speed, base.speed, 0.4, 2.2, 2),
    texture: num(raw.texture, base.texture, 0, 1, 2),
    tone: toneNorm,
    variation: num(raw.variation, base.variation, 0, 1, 2),
    volume: num(raw.volume, base.volume, 0.1, 1.0, 2),
    reverb: num(raw.reverb, base.reverb, 0, 1.0, 2),
    wave: SOUND_WAVES.includes(raw.wave) ? raw.wave : base.wave,
    freq: num(raw.freq, base.freq, 32, 2400, 0),
    slide: num(raw.slide, base.slide, -1200, 1200, 0),
    attack: num(raw.attack, base.attack, 0.002, 0.4, 3),
    decay: num(raw.decay, base.decay, 0.04, 1.8, 2),
    vibratoDepth: num(raw.vibratoDepth, base.vibratoDepth, 0, 80, 0),
    vibratoRate: num(raw.vibratoRate, base.vibratoRate, 2, 30, 0),
    arp: num(raw.arp, base.arp, 0.5, 2.0, 3),
    arpDelay: num(raw.arpDelay, base.arpDelay, 0.03, 0.35, 3),
    toneHz,
    clip,
    clipRate: num(raw.clipRate, 1.0, 0.4, 2.2, 2),
    clipReverse: Boolean(raw.clipReverse),
    clipRobot: num(raw.clipRobot, 0, 0, 1, 2),
    clipLofi: num(raw.clipLofi, 0, 0, 1, 2),
    clipTrimStart: trimStart,
    clipTrimEnd: trimEnd,
    hideInPlay: Boolean(raw.hideInPlay),
    repeatSec: num(raw.repeatSec, base.repeatSec, 1, 20, 1)
  };
}

export function mutateSoundOpts(src, amount = 0.24) {
  const o = sanitizeSoundOpts(src);
  const jit = (v, span) => v + (Math.random() * 2 - 1) * span * amount;
  if (o.mode === 'CLIP' && o.clip) {
    return sanitizeSoundOpts({
      ...o,
      clipRate: jit(o.clipRate, 0.65),
      clipRobot: Math.random() < 0.35 ? clamp(jit(o.clipRobot, 0.5), 0, 0.85) : o.clipRobot,
      reverb: clamp(jit(o.reverb, 0.4), 0, 0.85)
    });
  }
  if (o.mode === 'RETRO') {
    return sanitizeSoundOpts({
      ...o,
      preset: 'CUSTOM',
      freq: jit(o.freq, 360),
      slide: jit(o.slide, 300),
      decay: jit(o.decay, 0.28),
      vibratoDepth: o.vibratoDepth > 0 ? jit(o.vibratoDepth, 24) : (Math.random() < 0.25 ? 14 : 0),
      toneHz: jit(o.toneHz, 1400)
    });
  }
  return sanitizeSoundOpts({
    ...o,
    pitch: jit(o.pitch, 9),
    speed: jit(o.speed, 0.55),
    texture: jit(o.texture, 0.55),
    tone: jit(o.tone, 0.45),
    reverb: jit(o.reverb, 0.35)
  });
}

export function randomSoundOpts(preferMode = null) {
  if (preferMode === 'RETRO') {
    const wave = SOUND_WAVES[Math.floor(Math.random() * SOUND_WAVES.length)];
    const arps = [1.0, 1.0, 1.25, 1.335, 1.5, 2.0, 0.75];
    return sanitizeSoundOpts({
      mode: 'RETRO',
      preset: 'RANDOM',
      wave,
      freq: Math.round(90 + Math.random() * 1100),
      slide: Math.round((Math.random() * 2 - 1) * 700),
      attack: Math.random() < 0.75 ? 0.004 : 0.04,
      decay: Math.round((0.12 + Math.random() * 0.52) * 100) / 100,
      vibratoDepth: Math.random() < 0.35 ? Math.round(8 + Math.random() * 40) : 0,
      vibratoRate: Math.round(6 + Math.random() * 18),
      arp: arps[Math.floor(Math.random() * arps.length)],
      arpDelay: 0.075,
      toneHz: Math.round(900 + Math.random() * 6200),
      volume: 0.72,
      reverb: 0.24
    });
  }
  const dynList = SOUND_PRESETS.filter(p => p.mode === 'DYNAMIC');
  const pick = dynList[Math.floor(Math.random() * dynList.length)];
  return mutateSoundOpts(pick, 0.45);
}

/* =========================================================================
   COMPACT 16KHZ 8-BIT MU-LAW AUDIO CLIP CODEC (TINY, ZERO-CODEC-FAIL)
   ~16 KB/sec raw -> ~21 KB/sec base64 (safe for localStorage & JSON backups)
   ========================================================================= */
const MULAW_BIAS = 132;
const MULAW_MAX = 32635;

function linearToMuLawByte(sample) {
  let s = Math.round(clamp(sample, -1, 1) * 32767);
  let sign = 0;
  if (s < 0) {
    sign = 0x80;
    s = -s;
  }
  if (s > MULAW_MAX) s = MULAW_MAX;
  s += MULAW_BIAS;
  let exp = 7;
  for (let mask = 0x4000; (s & mask) === 0 && exp > 0; exp--, mask >>= 1) {}
  const mant = (s >> (exp + 3)) & 0x0f;
  return (~(sign | (exp << 4) | mant)) & 0xff;
}

function muLawByteToLinear(byteVal) {
  const b = (~byteVal) & 0xff;
  const sign = b & 0x80;
  const exp = (b >> 4) & 0x07;
  const mant = b & 0x0f;
  let t = ((mant << 3) + MULAW_BIAS) << exp;
  t -= MULAW_BIAS;
  return (sign ? -t : t) / 32768;
}

function uint8ToBase64(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function base64ToUint8(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const clipDecodeCache = new Map();

export function decodeClipToFloat32(clip) {
  if (!clip || !clip.data) return null;
  const cacheKey = `${clip.len}:${clip.data.slice(0, 32)}:${clip.data.slice(-16)}`;
  const cached = clipDecodeCache.get(cacheKey);
  if (cached) return cached;
  try {
    const bytes = base64ToUint8(clip.data);
    const len = Math.min(bytes.length, clip.len || bytes.length);
    const out = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      out[i] = muLawByteToLinear(bytes[i]);
    }
    if (clipDecodeCache.size > 24) {
      const firstKey = clipDecodeCache.keys().next().value;
      clipDecodeCache.delete(firstKey);
    }
    clipDecodeCache.set(cacheKey, out);
    return out;
  } catch (_) {
    return null;
  }
}

export function encodeAudioBufferToClip(audioBuf, name = 'CLIP', maxSec = CLIP_MAX_SECONDS) {
  if (!audioBuf || !audioBuf.length) return null;
  const srcSr = audioBuf.sampleRate || 44100;
  const chCount = Math.max(1, audioBuf.numberOfChannels || 1);
  const srcLen = Math.min(audioBuf.length, Math.floor(srcSr * (maxSec + 0.5)));

  // 1. Downmix to mono
  const mono = new Float32Array(srcLen);
  for (let c = 0; c < chCount; c++) {
    const data = audioBuf.getChannelData(c);
    const gain = 1 / chCount;
    for (let i = 0; i < srcLen; i++) mono[i] += data[i] * gain;
  }

  // 2. Resample smoothly to 16kHz
  const ratio = srcSr / CLIP_SAMPLE_RATE;
  const resampLen = Math.min(Math.floor(CLIP_SAMPLE_RATE * maxSec), Math.max(64, Math.floor(srcLen / ratio)));
  const resamp = new Float32Array(resampLen);
  for (let i = 0; i < resampLen; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const a = mono[idx] || 0;
    const b = mono[Math.min(srcLen - 1, idx + 1)] || a;
    resamp[i] = a + (b - a) * frac;
  }

  // 3. Gently trim dead silence from ends (keep 18ms margin) & normalize peak
  let peak = 0;
  for (let i = 0; i < resamp.length; i++) {
    const a = Math.abs(resamp[i]);
    if (a > peak) peak = a;
  }
  if (peak < 0.004) return null;

  const thresh = Math.max(0.012, peak * 0.025);
  let start = 0;
  let end = resamp.length - 1;
  while (start < end && Math.abs(resamp[start]) < thresh) start++;
  while (end > start && Math.abs(resamp[end]) < thresh) end--;
  const margin = Math.floor(CLIP_SAMPLE_RATE * 0.018);
  start = Math.max(0, start - margin);
  end = Math.min(resamp.length - 1, end + margin);
  const finalLen = Math.max(128, end - start + 1);

  const norm = peak > 0.01 ? (0.92 / peak) : 1;
  const encoded = new Uint8Array(finalLen);
  for (let i = 0; i < finalLen; i++) {
    // 4ms fade-in/out to prevent clicks
    let env = 1;
    if (i < 48) env = i / 48;
    else if (i > finalLen - 48) env = (finalLen - i) / 48;
    encoded[i] = linearToMuLawByte(resamp[start + i] * norm * env);
  }

  return {
    sr: CLIP_SAMPLE_RATE,
    len: finalLen,
    data: uint8ToBase64(encoded),
    name: String(name || 'CLIP').toUpperCase().slice(0, 24)
  };
}

export function getClipMeta(clip) {
  if (!clip || !clip.data || !clip.len) return null;
  const dur = clip.len / (clip.sr || CLIP_SAMPLE_RATE);
  const kb = Math.max(1, Math.round(clip.data.length / 1024));
  return { dur, kb };
}

/* =========================================================================
   SHARED WEB AUDIO SYNTH PRIMITIVES (NOISE, SATURATION, KARPLUS-STRONG)
   ========================================================================= */
const noiseBufCache = new WeakMap();
function getWhiteNoiseBuffer(ctx) {
  let buf = noiseBufCache.get(ctx);
  if (buf) return buf;
  const sr = ctx.sampleRate || 44100;
  const len = Math.floor(sr * 1.6);
  buf = ctx.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  noiseBufCache.set(ctx, buf);
  return buf;
}

function makeDistortionCurve(drive = 8) {
  const n = 256;
  const curve = new Float32Array(n);
  const k = Math.max(1, drive);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    curve[i] = ((Math.PI + k) * x) / (Math.PI + k * Math.abs(x));
  }
  return curve;
}

/* Genuine Karplus-Strong physical plucked-string AudioBuffer generator */
function createKarplusStrongBuffer(ctx, freq, durSec, brightness = 0.72, damping = 0.996) {
  const sr = ctx.sampleRate || 44100;
  const totalSamples = Math.max(256, Math.floor(sr * clamp(durSec, 0.15, 2.6)));
  const period = Math.max(16, Math.round(sr / clamp(freq, 55, 2400)));
  const buf = ctx.createBuffer(1, totalSamples, sr);
  const out = buf.getChannelData(0);

  // Burst of warmly filtered pluck noise into circular delay line
  const ring = new Float32Array(period);
  let prevNoise = 0;
  const lpAlpha = clamp(0.18 + brightness * 0.78, 0.15, 0.96);
  for (let i = 0; i < period; i++) {
    const raw = (Math.random() * 2 - 1) * Math.sin((i / period) * Math.PI);
    prevNoise = prevNoise + lpAlpha * (raw - prevNoise);
    ring[i] = prevNoise;
  }

  let idx = 0;
  let prevOut = 0;
  const blend = clamp(0.35 + (1 - brightness) * 0.45, 0.2, 0.85);
  for (let i = 0; i < totalSamples; i++) {
    const nextIdx = (idx + 1) % period;
    const avg = (ring[idx] * (1 - blend * 0.5) + ring[nextIdx] * (blend * 0.5)) * damping;
    // Slight wooden body smoothness
    const smoothed = avg * 0.78 + prevOut * 0.22;
    prevOut = smoothed;
    ring[idx] = smoothed;
    // Clean fade out at tail end
    const tailFade = i > totalSamples - 600 ? ((totalSamples - i) / 600) : 1;
    out[i] = smoothed * tailFade;
    idx = nextIdx;
  }
  return buf;
}

/* =========================================================================
   ESTIMATE TOTAL SOUND DURATION (FOR ANIMATED WAVEFORM PLAYHEAD)
   ========================================================================= */
const PATCH_BASE_DUR = {
  wet_fart: 0.58,
  squeaky_toot: 0.42,
  deep_burp: 0.74,
  boing: 0.62,
  slide_whistle: 0.68,
  bonk: 0.26,
  honk: 0.46,
  splat: 0.44,
  wood_knock: 0.36,
  glass_break: 0.68,
  door_creak: 0.88,
  water_plop: 0.28,
  big_splash: 0.64,
  anvil_clang: 0.96,
  crunch: 0.34,
  thunder: 1.45,
  cat_meow: 0.66,
  duck_quack: 0.46,
  bird_chirp: 0.44,
  ghost_ooo: 1.15,
  growl: 0.82,
  talk_blip: 0.18,
  guitar_pluck: 0.92,
  harp_chord: 1.25,
  marimba: 0.48,
  wind_chime: 1.18,
  kick_drum: 0.34,
  snare_drum: 0.32
};

export function getSoundDuration(rawOpts) {
  const o = sanitizeSoundOpts(rawOpts);
  if (o.mode === 'CLIP' && o.clip) {
    const rawDur = o.clip.len / (o.clip.sr || CLIP_SAMPLE_RATE);
    const trimmed = rawDur * Math.max(0.05, o.clipTrimEnd - o.clipTrimStart);
    return clamp(trimmed / Math.max(0.35, o.clipRate), 0.06, 6.0);
  }
  if (o.mode === 'RETRO') {
    return clamp(o.attack + o.decay, 0.06, 2.2);
  }
  const base = PATCH_BASE_DUR[o.patch] || 0.5;
  return clamp(base / clamp(o.speed, 0.4, 2.2), 0.08, 2.6);
}

/* =========================================================================
   MULTI-STAGE DYNAMIC ACOUSTIC ENGINE IMPLEMENTATION
   ========================================================================= */
function renderDynamicPatch(ctx, dryDest, reverbDest, o, deterministic = false) {
  const t0 = deterministic ? (ctx.currentTime + 0.005) : (ctx.currentTime + 0.016);
  const rng = deterministic ? (() => 0.5) : Math.random;
  const rRange = (lo, hi) => lo + rng() * (hi - lo);

  // Apply organic micro-variation on live playback so repeating sounds feel alive!
  const varSemi = deterministic ? 0 : (rng() * 2 - 1) * o.variation * 2.4;
  const pitchMul = Math.pow(2, (o.pitch + varSemi) / 12);
  const durScale = 1 / clamp(o.speed * (deterministic ? 1 : (1 + (rng() * 2 - 1) * o.variation * 0.12)), 0.35, 2.4);
  const tex = clamp(o.texture, 0, 1);
  const bright = clamp(o.tone, 0, 1);

  // Shared master output bus for this voice (Tone -> Gain -> Dry + Reverb)
  const masterFilter = ctx.createBiquadFilter();
  masterFilter.type = 'lowpass';
  masterFilter.frequency.setValueAtTime(clamp(650 + Math.pow(bright, 1.55) * 10500, 450, 14000), t0);

  const masterGain = ctx.createGain();
  masterGain.gain.setValueAtTime(clamp(o.volume * 0.38, 0.04, 0.45), t0);
  masterFilter.connect(masterGain);
  masterGain.connect(dryDest);
  if (reverbDest && o.reverb > 0.01) {
    const revG = ctx.createGain();
    revG.gain.setValueAtTime(clamp(o.reverb * 0.72, 0, 0.8), t0);
    masterGain.connect(revG);
    revG.connect(reverbDest);
  }

  const out = masterFilter;
  const noiseBuf = getWhiteNoiseBuffer(ctx);

  const playNoiseBurst = (start, dur, type, fStart, fEnd, q, gainAmt) => {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    const flt = ctx.createBiquadFilter();
    flt.type = type;
    flt.frequency.setValueAtTime(clamp(fStart, 40, 12000), start);
    if (Math.abs(fEnd - fStart) > 2) {
      flt.frequency.exponentialRampToValueAtTime(clamp(fEnd, 40, 12000), start + Math.max(0.01, dur));
    }
    flt.Q.setValueAtTime(q, start);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(gainAmt, start + Math.min(0.012, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    src.connect(flt);
    flt.connect(g);
    g.connect(out);
    src.start(start);
    src.stop(start + dur + 0.02);
  };

  const playFormantVoice = (cfg) => {
    const dur = cfg.dur * durScale;
    const osc = ctx.createOscillator();
    osc.type = cfg.wave || 'sawtooth';
    osc.frequency.setValueAtTime(clamp(cfg.f0 * pitchMul, 24, 3000), t0);
    if (cfg.pitchCurve) {
      for (const pt of cfg.pitchCurve) {
        osc.frequency.exponentialRampToValueAtTime(clamp(pt.f * pitchMul, 20, 3400), t0 + dur * pt.at);
      }
    }

    // Optional flutter/wobble LFO
    if (cfg.lfoRate > 0 && cfg.lfoDepth > 0) {
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(cfg.lfoRate, t0);
      if (cfg.lfoRateEnd) lfo.frequency.linearRampToValueAtTime(cfg.lfoRateEnd, t0 + dur);
      const lg = ctx.createGain();
      lg.gain.setValueAtTime(cfg.lfoDepth * pitchMul, t0);
      lfo.connect(lg);
      lg.connect(osc.frequency);
      lfo.start(t0);
      lfo.stop(t0 + dur + 0.05);
    }

    // Drive waveshaper for rich organic vocal grit
    let excitation = osc;
    if (cfg.drive > 0) {
      const shaper = ctx.createWaveShaper();
      shaper.curve = makeDistortionCurve(cfg.drive * (0.5 + tex));
      osc.connect(shaper);
      excitation = shaper;
    }

    const vEnv = ctx.createGain();
    const atk = Math.min(dur * 0.35, (cfg.attack || 0.015) * durScale);
    vEnv.gain.setValueAtTime(0.0001, t0);
    vEnv.gain.linearRampToValueAtTime(cfg.gain || 0.42, t0 + atk);
    if (cfg.sputter > 0) {
      // Chaotic wet sputter amplitude ripples!
      const steps = Math.max(6, Math.floor(dur * (16 + tex * 18)));
      for (let s = 1; s < steps; s++) {
        const u = s / steps;
        const envShape = Math.pow(1 - u * 0.82, 0.8);
        const dip = (s % 2 === 0 ? 1.0 : (1 - cfg.sputter * (0.45 + 0.4 * tex)));
        vEnv.gain.linearRampToValueAtTime(Math.max(0.01, (cfg.gain || 0.42) * envShape * dip), t0 + dur * u);
      }
    }
    vEnv.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    vEnv.connect(out);

    // Parallel vocal tract formant filters (F1, F2, F3)
    for (const fm of cfg.formants) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(clamp(fm.fStart * Math.pow(pitchMul, 0.42), 90, 6800), t0);
      if (fm.fMid) {
        bp.frequency.exponentialRampToValueAtTime(clamp(fm.fMid * Math.pow(pitchMul, 0.42), 90, 6800), t0 + dur * 0.45);
      }
      bp.frequency.exponentialRampToValueAtTime(clamp(fm.fEnd * Math.pow(pitchMul, 0.42), 80, 6800), t0 + dur);
      bp.Q.setValueAtTime(fm.q, t0);
      const fg = ctx.createGain();
      fg.gain.setValueAtTime(fm.gain, t0);
      excitation.connect(bp);
      bp.connect(fg);
      fg.connect(vEnv);
    }

    if (cfg.breath > 0) {
      playNoiseBurst(t0, dur * 0.92, 'bandpass', (cfg.breathFreq || 620) * Math.pow(pitchMul, 0.35), (cfg.breathFreq || 620) * 0.65, 1.8, cfg.breath * (0.45 + tex * 0.8));
    }

    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  };

  switch (o.patch) {
    /* -------------------- CARTOON / COMEDY -------------------- */
    case 'wet_fart': {
      const dur = 0.56 * durScale;
      playFormantVoice({
        dur: 0.56,
        f0: 64,
        pitchCurve: [
          { at: 0.14, f: 52 },
          { at: 0.42, f: 74 },
          { at: 0.72, f: 42 },
          { at: 1.0, f: 28 }
        ],
        lfoRate: 28,
        lfoRateEnd: 17,
        lfoDepth: 20 + tex * 22,
        drive: 16,
        attack: 0.012,
        sputter: 0.85,
        gain: 0.62,
        breath: 0.24,
        breathFreq: 520,
        formants: [
          { fStart: 280, fMid: 380, fEnd: 170, q: 3.4, gain: 1.1 },
          { fStart: 740, fMid: 560, fEnd: 320, q: 4.2, gain: 0.75 },
          { fStart: 1550, fMid: 1120, fEnd: 640, q: 3.5, gain: 0.35 * (0.4 + tex) }
        ]
      });
      // Wet popping micro-bubbles layered across the rip!
      const bCount = Math.round(3 + tex * 5);
      for (let i = 0; i < bCount; i++) {
        const bt = t0 + dur * (0.08 + (i / Math.max(1, bCount)) * 0.72);
        const bo = ctx.createOscillator();
        bo.type = 'sine';
        const bf = rRange(160, 420) * Math.pow(pitchMul, 0.5);
        bo.frequency.setValueAtTime(bf, bt);
        bo.frequency.exponentialRampToValueAtTime(bf * 2.1, bt + 0.032);
        const bg = ctx.createGain();
        bg.gain.setValueAtTime(0.0001, bt);
        bg.gain.linearRampToValueAtTime(0.16 * tex, bt + 0.006);
        bg.gain.exponentialRampToValueAtTime(0.0001, bt + 0.036);
        bo.connect(bg);
        bg.connect(out);
        bo.start(bt);
        bo.stop(bt + 0.045);
      }
      break;
    }

    case 'squeaky_toot': {
      playFormantVoice({
        dur: 0.40,
        f0: 255,
        pitchCurve: [
          { at: 0.25, f: 390 },
          { at: 0.62, f: 320 },
          { at: 1.0, f: 165 }
        ],
        lfoRate: 36,
        lfoRateEnd: 24,
        lfoDepth: 26 + tex * 28,
        drive: 12,
        attack: 0.01,
        sputter: 0.55,
        gain: 0.50,
        breath: 0.16,
        breathFreq: 1100,
        formants: [
          { fStart: 620, fMid: 920, fEnd: 460, q: 4.5, gain: 0.95 },
          { fStart: 1650, fMid: 2100, fEnd: 1200, q: 5.0, gain: 0.65 }
        ]
      });
      break;
    }

    case 'deep_burp': {
      playFormantVoice({
        dur: 0.72,
        f0: 76,
        pitchCurve: [
          { at: 0.22, f: 88 },
          { at: 0.60, f: 68 },
          { at: 1.0, f: 46 }
        ],
        lfoRate: 13,
        lfoRateEnd: 9,
        lfoDepth: 15 + tex * 16,
        drive: 14,
        attack: 0.075,
        sputter: 0.42,
        gain: 0.66,
        breath: 0.18,
        breathFreq: 680,
        formants: [
          { fStart: 420, fMid: 620, fEnd: 340, q: 3.8, gain: 1.15 },
          { fStart: 960, fMid: 1280, fEnd: 780, q: 4.6, gain: 0.78 },
          { fStart: 2200, fMid: 1800, fEnd: 1350, q: 3.8, gain: 0.22 }
        ]
      });
      break;
    }

    case 'boing': {
      const dur = 0.60 * durScale;
      // Elastic damped spring bounce + wooden launch click
      playNoiseBurst(t0, 0.018, 'bandpass', 1200 * pitchMul, 600 * pitchMul, 2.5, 0.22);
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      const baseF = 185 * pitchMul;
      osc.frequency.setValueAtTime(baseF * 0.75, t0);
      osc.frequency.exponentialRampToValueAtTime(baseF * 1.45, t0 + dur * 0.14);
      osc.frequency.exponentialRampToValueAtTime(baseF * 1.05, t0 + dur);

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(14.5 / durScale, t0);
      const lfoG = ctx.createGain();
      lfoG.gain.setValueAtTime(baseF * (0.42 + tex * 0.28), t0);
      lfoG.gain.exponentialRampToValueAtTime(4, t0 + dur);
      lfo.connect(lfoG);
      lfoG.connect(osc.frequency);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.54, t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      g.connect(out);
      osc.start(t0); lfo.start(t0);
      osc.stop(t0 + dur + 0.04); lfo.stop(t0 + dur + 0.04);
      break;
    }

    case 'slide_whistle': {
      const dur = 0.66 * durScale;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(460 * pitchMul, t0);
      osc.frequency.exponentialRampToValueAtTime(1280 * pitchMul, t0 + dur * 0.52);
      osc.frequency.exponentialRampToValueAtTime(780 * pitchMul, t0 + dur * 0.78);
      osc.frequency.exponentialRampToValueAtTime(1040 * pitchMul, t0 + dur);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.36, t0 + 0.03);
      g.gain.setValueAtTime(0.34, t0 + dur * 0.85);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      g.connect(out);
      osc.start(t0);
      osc.stop(t0 + dur + 0.04);
      playNoiseBurst(t0, dur, 'bandpass', 1800 * pitchMul, 2600 * pitchMul, 4.5, 0.07 + tex * 0.09);
      break;
    }

    case 'bonk': {
      const dur = 0.24 * durScale;
      playNoiseBurst(t0, 0.015, 'bandpass', 1400 * pitchMul, 700, 1.8, 0.34);
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(460 * pitchMul, t0);
      osc.frequency.exponentialRampToValueAtTime(220 * pitchMul, t0 + dur * 0.45);
      osc.frequency.exponentialRampToValueAtTime(265 * pitchMul, t0 + dur);
      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(1080 * pitchMul, t0);
      osc2.frequency.exponentialRampToValueAtTime(580 * pitchMul, t0 + dur * 0.35);

      const g1 = ctx.createGain();
      g1.gain.setValueAtTime(0.0001, t0);
      g1.gain.linearRampToValueAtTime(0.58, t0 + 0.004);
      g1.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.26 * (0.5 + tex), t0);
      g2.gain.exponentialRampToValueAtTime(0.0001, t0 + dur * 0.38);

      osc.connect(g1); g1.connect(out);
      osc2.connect(g2); g2.connect(out);
      osc.start(t0); osc2.start(t0);
      osc.stop(t0 + dur + 0.03); osc2.stop(t0 + dur * 0.42);
      break;
    }

    case 'honk': {
      // Double-squeeze nasal clown horn (HONK-honk!)
      const pulses = [
        { off: 0, dur: 0.17 * durScale, f: 345 * pitchMul, amp: 0.48 },
        { off: 0.20 * durScale, dur: 0.22 * durScale, f: 295 * pitchMul, amp: 0.42 }
      ];
      for (const p of pulses) {
        const st = t0 + p.off;
        const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.setValueAtTime(p.f, st);
        const o2 = ctx.createOscillator(); o2.type = 'sawtooth'; o2.frequency.setValueAtTime(p.f * 1.018, st);
        o1.frequency.exponentialRampToValueAtTime(p.f * 0.90, st + p.dur);
        o2.frequency.exponentialRampToValueAtTime(p.f * 0.91, st + p.dur);
        const bp = ctx.createBiquadFilter(); bp.type = 'bandpass';
        bp.frequency.setValueAtTime(980 * Math.pow(pitchMul, 0.5), st);
        bp.Q.setValueAtTime(2.6 + tex * 2, st);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, st);
        g.gain.linearRampToValueAtTime(p.amp, st + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, st + p.dur);
        o1.connect(bp); o2.connect(bp); bp.connect(g); g.connect(out);
        o1.start(st); o2.start(st);
        o1.stop(st + p.dur + 0.02); o2.stop(st + p.dur + 0.02);
      }
      break;
    }

    case 'splat': {
      const dur = 0.42 * durScale;
      // Wet mud body thump
      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(150 * pitchMul, t0);
      sub.frequency.exponentialRampToValueAtTime(42, t0 + 0.12 * durScale);
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.52, t0);
      sg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.14 * durScale);
      sub.connect(sg); sg.connect(out);
      sub.start(t0); sub.stop(t0 + 0.16 * durScale);
      // Wet splatter burst + squelch bubbles
      playNoiseBurst(t0, dur * 0.65, 'bandpass', 1800, 420, 1.4, 0.38 * (0.5 + tex));
      const cnt = Math.round(4 + tex * 5);
      for (let i = 0; i < cnt; i++) {
        const bt = t0 + i * (0.028 * durScale);
        const bo = ctx.createOscillator(); bo.type = 'sine';
        const bf = rRange(240, 720) * Math.pow(pitchMul, 0.5);
        bo.frequency.setValueAtTime(bf, bt);
        bo.frequency.exponentialRampToValueAtTime(bf * 0.42, bt + 0.048);
        const bg = ctx.createGain();
        bg.gain.setValueAtTime(0.24, bt);
        bg.gain.exponentialRampToValueAtTime(0.0001, bt + 0.055);
        bo.connect(bg); bg.connect(out);
        bo.start(bt); bo.stop(bt + 0.06);
      }
      break;
    }

    /* -------------------- FOLEY / WORLD -------------------- */
    case 'wood_knock': {
      const hits = [0, 0.16 * durScale];
      const modes = [
        { r: 1.0, g: 0.48, d: 0.095 },
        { r: 2.74, g: 0.24, d: 0.048 },
        { r: 5.15, g: 0.11, d: 0.022 }
      ];
      for (let h = 0; h < hits.length; h++) {
        const st = t0 + hits[h];
        const baseF = (h === 0 ? 310 : 355) * pitchMul;
        playNoiseBurst(st, 0.014, 'bandpass', 1650 * pitchMul, 900, 1.8, 0.28);
        for (const md of modes) {
          const osc = ctx.createOscillator();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(clamp(baseF * md.r, 60, 8000), st);
          const g = ctx.createGain();
          g.gain.setValueAtTime(md.g * (h === 0 ? 1 : 0.82), st);
          g.gain.exponentialRampToValueAtTime(0.0001, st + md.d * durScale);
          osc.connect(g); g.connect(out);
          osc.start(st); osc.stop(st + md.d * durScale + 0.02);
        }
      }
      break;
    }

    case 'glass_break': {
      playNoiseBurst(t0, 0.07 * durScale, 'highpass', 3200, 1400, 0.9, 0.42);
      const shards = Math.round(7 + tex * 7);
      for (let i = 0; i < shards; i++) {
        const st = t0 + (i === 0 ? 0 : (0.015 + Math.pow(i / shards, 1.5) * 0.42 * durScale));
        const sf = rRange(2200, 6600) * Math.pow(pitchMul, 0.45);
        const sd = rRange(0.08, 0.24) * durScale;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(clamp(sf, 800, 11000), st);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.18 * (1 - i / (shards + 3)), st);
        g.gain.exponentialRampToValueAtTime(0.0001, st + sd);
        osc.connect(g); g.connect(out);
        osc.start(st); osc.stop(st + sd + 0.02);
      }
      break;
    }

    case 'door_creak': {
      const dur = 0.85 * durScale;
      const pulses = Math.round(22 + tex * 18);
      for (let i = 0; i < pulses; i++) {
        const u = i / Math.max(1, pulses - 1);
        // Natural stick-slip spacing (tighter in middle, slower at start & end)
        const ease = 0.5 - 0.5 * Math.cos(u * Math.PI);
        const st = t0 + ease * dur * 0.92;
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        const cf = (240 + Math.sin(u * Math.PI) * 260) * pitchMul;
        osc.frequency.setValueAtTime(clamp(cf, 80, 2600), st);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(clamp(680 + Math.sin(u * Math.PI) * 540, 220, 3200), st);
        bp.Q.setValueAtTime(4.8, st);
        const g = ctx.createGain();
        const grainDur = (0.024 + (1 - Math.sin(u * Math.PI)) * 0.016) * durScale;
        g.gain.setValueAtTime(0.0001, st);
        g.gain.linearRampToValueAtTime(0.32 * (0.45 + 0.55 * Math.sin(u * Math.PI)), st + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, st + grainDur);
        osc.connect(bp); bp.connect(g); g.connect(out);
        osc.start(st); osc.stop(st + grainDur + 0.01);
      }
      break;
    }

    case 'water_plop': {
      // Exact Minnaert underwater bubble chirp + subtle secondary micro-drop
      const drops = [
        { off: 0, f1: 310, f2: 920, d: 0.072, amp: 0.52 },
        { off: 0.095 * durScale, f1: 520, f2: 1180, d: 0.052, amp: 0.24 * (0.4 + tex) }
      ];
      for (const dr of drops) {
        const st = t0 + dr.off;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(clamp(dr.f1 * pitchMul, 90, 4000), st);
        osc.frequency.exponentialRampToValueAtTime(clamp(dr.f2 * pitchMul, 140, 6200), st + dr.d * durScale);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, st);
        g.gain.linearRampToValueAtTime(dr.amp, st + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, st + dr.d * durScale);
        osc.connect(g); g.connect(out);
        osc.start(st); osc.stop(st + dr.d * durScale + 0.02);
      }
      break;
    }

    case 'big_splash': {
      const dur = 0.60 * durScale;
      const thump = ctx.createOscillator(); thump.type = 'sine';
      thump.frequency.setValueAtTime(145 * pitchMul, t0);
      thump.frequency.exponentialRampToValueAtTime(48, t0 + 0.14 * durScale);
      const tg = ctx.createGain();
      tg.gain.setValueAtTime(0.45, t0); tg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.16 * durScale);
      thump.connect(tg); tg.connect(out);
      thump.start(t0); thump.stop(t0 + 0.18 * durScale);

      playNoiseBurst(t0, dur, 'bandpass', 2400, 620, 0.9, 0.42);
      playNoiseBurst(t0 + 0.03, dur * 0.72, 'highpass', 3400, 1800, 0.8, 0.20 * (0.4 + tex));
      for (let i = 0; i < 6; i++) {
        const bt = t0 + (0.04 + i * 0.068) * durScale;
        const bo = ctx.createOscillator(); bo.type = 'sine';
        const bf = rRange(280, 680) * Math.pow(pitchMul, 0.5);
        bo.frequency.setValueAtTime(bf, bt);
        bo.frequency.exponentialRampToValueAtTime(bf * 2.2, bt + 0.045);
        const bg = ctx.createGain();
        bg.gain.setValueAtTime(0.18, bt); bg.gain.exponentialRampToValueAtTime(0.0001, bt + 0.05);
        bo.connect(bg); bg.connect(out);
        bo.start(bt); bo.stop(bt + 0.06);
      }
      break;
    }

    case 'anvil_clang': {
      const dur = 0.92 * durScale;
      playNoiseBurst(t0, 0.014, 'highpass', 3200, 1800, 1.0, 0.36);
      const ratios = [1.0, 1.49, 2.13, 2.88, 3.76, 4.92, 6.18];
      const baseF = 540 * pitchMul;
      for (let i = 0; i < ratios.length; i++) {
        const osc = ctx.createOscillator();
        osc.type = i === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(clamp(baseF * ratios[i], 120, 11000), t0);
        const modeDur = dur * Math.pow(0.76, i);
        const g = ctx.createGain();
        g.gain.setValueAtTime((0.32 / (1 + i * 0.55)) * (i < 2 ? 1 : (0.5 + tex * 0.7)), t0);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + modeDur);
        osc.connect(g); g.connect(out);
        osc.start(t0); osc.stop(t0 + modeDur + 0.03);
      }
      break;
    }

    case 'crunch': {
      const dur = 0.32 * durScale;
      const grains = Math.round(6 + tex * 6);
      for (let i = 0; i < grains; i++) {
        const st = t0 + (i / grains) * dur * 0.78;
        const gf = rRange(950, 4200) * Math.pow(pitchMul, 0.4);
        playNoiseBurst(st, rRange(0.022, 0.055) * durScale, 'bandpass', gf, gf * 0.65, 2.2, rRange(0.24, 0.42));
      }
      playNoiseBurst(t0, dur * 0.55, 'lowpass', 420, 160, 0.9, 0.32);
      break;
    }

    case 'thunder': {
      const dur = 1.42 * durScale;
      playNoiseBurst(t0, 0.14 * durScale, 'bandpass', 950, 260, 0.8, 0.48 * (0.5 + tex));
      playNoiseBurst(t0 + 0.05, dur, 'lowpass', 240 * Math.pow(pitchMul, 0.3), 58, 1.1, 0.68);
      playNoiseBurst(t0 + 0.24 * durScale, dur * 0.75, 'lowpass', 180, 48, 1.3, 0.52);
      break;
    }

    /* -------------------- CRITTER / VOICES -------------------- */
    case 'cat_meow': {
      playFormantVoice({
        dur: 0.64,
        f0: 460,
        pitchCurve: [
          { at: 0.28, f: 650 },
          { at: 0.70, f: 520 },
          { at: 1.0, f: 340 }
        ],
        lfoRate: 6.5,
        lfoDepth: 8 + tex * 10,
        drive: 5,
        attack: 0.055,
        sputter: 0,
        gain: 0.54,
        breath: 0.06,
        breathFreq: 1800,
        formants: [
          { fStart: 360, fMid: 820, fEnd: 420, q: 4.5, gain: 0.95 },
          { fStart: 2250, fMid: 1550, fEnd: 920, q: 5.2, gain: 0.85 }
        ]
      });
      break;
    }

    case 'duck_quack': {
      const quacks = [0, 0.22 * durScale];
      for (let qIdx = 0; qIdx < quacks.length; qIdx++) {
        const st = t0 + quacks[qIdx];
        const dur = 0.18 * durScale;
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        const fBase = (qIdx === 0 ? 275 : 250) * pitchMul;
        osc.frequency.setValueAtTime(fBase * 1.12, st);
        osc.frequency.exponentialRampToValueAtTime(fBase * 0.86, st + dur);
        const bp1 = ctx.createBiquadFilter(); bp1.type = 'bandpass'; bp1.frequency.setValueAtTime(1180 * Math.pow(pitchMul, 0.4), st); bp1.Q.setValueAtTime(4.8, st);
        const bp2 = ctx.createBiquadFilter(); bp2.type = 'bandpass'; bp2.frequency.setValueAtTime(2450 * Math.pow(pitchMul, 0.4), st); bp2.Q.setValueAtTime(5.5, st);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, st);
        g.gain.linearRampToValueAtTime(0.56, st + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, st + dur);
        osc.connect(bp1); osc.connect(bp2);
        bp1.connect(g); bp2.connect(g); g.connect(out);
        osc.start(st); osc.stop(st + dur + 0.02);
      }
      break;
    }

    case 'bird_chirp': {
      const notes = [
        { off: 0, f1: 1850, f2: 2950, d: 0.095 },
        { off: 0.13 * durScale, f1: 2350, f2: 3550, d: 0.14 }
      ];
      for (const n of notes) {
        const st = t0 + n.off;
        const d = n.d * durScale;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(clamp(n.f1 * pitchMul, 400, 9000), st);
        osc.frequency.exponentialRampToValueAtTime(clamp(n.f2 * pitchMul, 500, 10500), st + d * 0.65);
        osc.frequency.exponentialRampToValueAtTime(clamp(n.f1 * 1.15 * pitchMul, 400, 9000), st + d);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, st);
        g.gain.linearRampToValueAtTime(0.34, st + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, st + d);
        osc.connect(g); g.connect(out);
        osc.start(st); osc.stop(st + d + 0.02);
      }
      break;
    }

    case 'ghost_ooo': {
      playFormantVoice({
        dur: 1.10,
        wave: 'triangle',
        f0: 320,
        pitchCurve: [
          { at: 0.35, f: 430 },
          { at: 0.72, f: 340 },
          { at: 1.0, f: 245 }
        ],
        lfoRate: 5.2,
        lfoDepth: 16 + tex * 16,
        drive: 0,
        attack: 0.18,
        sputter: 0,
        gain: 0.56,
        breath: 0.16,
        breathFreq: 720,
        formants: [
          { fStart: 360, fMid: 450, fEnd: 310, q: 4.2, gain: 1.15 },
          { fStart: 780, fMid: 920, fEnd: 650, q: 4.8, gain: 0.62 }
        ]
      });
      break;
    }

    case 'growl': {
      playFormantVoice({
        dur: 0.80,
        f0: 66,
        pitchCurve: [
          { at: 0.25, f: 74 },
          { at: 0.68, f: 56 },
          { at: 1.0, f: 38 }
        ],
        lfoRate: 21,
        lfoRateEnd: 14,
        lfoDepth: 14 + tex * 18,
        drive: 24,
        attack: 0.065,
        sputter: 0.38,
        gain: 0.62,
        breath: 0.28,
        breathFreq: 420,
        formants: [
          { fStart: 240, fMid: 310, fEnd: 180, q: 3.0, gain: 1.2 },
          { fStart: 640, fMid: 520, fEnd: 340, q: 3.6, gain: 0.72 }
        ]
      });
      break;
    }

    case 'talk_blip': {
      playFormantVoice({
        dur: 0.16,
        wave: 'triangle',
        f0: 360,
        pitchCurve: [
          { at: 0.45, f: 470 },
          { at: 1.0, f: 390 }
        ],
        lfoRate: 14,
        lfoDepth: 8,
        drive: 4,
        attack: 0.012,
        sputter: 0,
        gain: 0.58,
        breath: 0.06,
        breathFreq: 1400,
        formants: [
          { fStart: 560, fMid: 880, fEnd: 680, q: 3.5, gain: 1.05 },
          { fStart: 1500, fMid: 1950, fEnd: 1620, q: 4.0, gain: 0.65 }
        ]
      });
      break;
    }

    /* -------------------- MUSICAL / ORGANIC -------------------- */
    case 'guitar_pluck': {
      const dur = 0.90 * durScale;
      const ksBuf = createKarplusStrongBuffer(ctx, 220 * pitchMul, dur, clamp(0.45 + bright * 0.5, 0.2, 0.95), 0.9965);
      const src = ctx.createBufferSource();
      src.buffer = ksBuf;
      const body = ctx.createBiquadFilter();
      body.type = 'peaking';
      body.frequency.setValueAtTime(190, t0);
      body.Q.setValueAtTime(1.6, t0);
      body.gain.setValueAtTime(5 + tex * 4, t0);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.88, t0);
      src.connect(body); body.connect(g); g.connect(out);
      src.start(t0);
      break;
    }

    case 'harp_chord': {
      const notes = [261.63, 329.63, 392.0, 493.88, 587.33];
      for (let i = 0; i < notes.length; i++) {
        const st = t0 + i * (0.055 * durScale);
        const dur = (0.95 - i * 0.06) * durScale;
        const ksBuf = createKarplusStrongBuffer(ctx, notes[i] * pitchMul, dur, clamp(0.55 + bright * 0.4, 0.3, 0.96), 0.9975);
        const src = ctx.createBufferSource();
        src.buffer = ksBuf;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.44, st);
        src.connect(g); g.connect(out);
        src.start(st);
      }
      break;
    }

    case 'marimba': {
      const dur = 0.46 * durScale;
      const baseF = 392 * pitchMul;
      playNoiseBurst(t0, 0.012, 'bandpass', baseF * 3.5, baseF * 1.5, 2.2, 0.22);
      const o1 = ctx.createOscillator(); o1.type = 'sine'; o1.frequency.setValueAtTime(baseF, t0);
      const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.setValueAtTime(baseF * 4.0, t0);
      const g1 = ctx.createGain();
      g1.gain.setValueAtTime(0.0001, t0); g1.gain.linearRampToValueAtTime(0.56, t0 + 0.004); g1.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.24 * (0.4 + tex), t0); g2.gain.exponentialRampToValueAtTime(0.0001, t0 + dur * 0.28);
      o1.connect(g1); g1.connect(out);
      o2.connect(g2); g2.connect(out);
      o1.start(t0); o2.start(t0);
      o1.stop(t0 + dur + 0.03); o2.stop(t0 + dur * 0.35);
      break;
    }

    case 'wind_chime': {
      const freqs = [1046.5, 1318.5, 1568.0];
      for (let i = 0; i < freqs.length; i++) {
        const st = t0 + i * (0.085 * durScale);
        const dur = 0.95 * durScale;
        const bf = freqs[i] * pitchMul;
        const o1 = ctx.createOscillator(); o1.type = 'sine'; o1.frequency.setValueAtTime(clamp(bf, 200, 9000), st);
        const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.setValueAtTime(clamp(bf * 2.756, 300, 11000), st);
        const g1 = ctx.createGain();
        g1.gain.setValueAtTime(0.0001, st); g1.gain.linearRampToValueAtTime(0.24, st + 0.005); g1.gain.exponentialRampToValueAtTime(0.0001, st + dur);
        const g2 = ctx.createGain();
        g2.gain.setValueAtTime(0.11 * (0.4 + tex), st); g2.gain.exponentialRampToValueAtTime(0.0001, st + dur * 0.45);
        o1.connect(g1); g1.connect(out);
        o2.connect(g2); g2.connect(out);
        o1.start(st); o2.start(st);
        o1.stop(st + dur + 0.03); o2.stop(st + dur * 0.5);
      }
      break;
    }

    case 'kick_drum': {
      const dur = 0.32 * durScale;
      playNoiseBurst(t0, 0.012, 'bandpass', 2400, 900, 1.5, 0.28 * (0.4 + tex));
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(175 * pitchMul, t0);
      osc.frequency.exponentialRampToValueAtTime(48 * pitchMul, t0 + 0.055 * durScale);
      osc.frequency.exponentialRampToValueAtTime(34 * pitchMul, t0 + dur);
      const shaper = ctx.createWaveShaper();
      shaper.curve = makeDistortionCurve(4 + tex * 12);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.74, t0 + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(shaper); shaper.connect(g); g.connect(out);
      osc.start(t0); osc.stop(t0 + dur + 0.03);
      break;
    }

    case 'snare_drum': {
      const dur = 0.28 * durScale;
      playNoiseBurst(t0, dur, 'highpass', 1400, 2600, 0.8, 0.48 * (0.5 + tex * 0.6));
      const shell = ctx.createOscillator();
      shell.type = 'triangle';
      shell.frequency.setValueAtTime(220 * pitchMul, t0);
      shell.frequency.exponentialRampToValueAtTime(135 * pitchMul, t0 + 0.09 * durScale);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.46, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.14 * durScale);
      shell.connect(g); g.connect(out);
      shell.start(t0); shell.stop(t0 + 0.16 * durScale);
      break;
    }

    default: {
      // Safe musical marimba fallback
      const dur = 0.36 * durScale;
      const osc = ctx.createOscillator(); osc.type = 'sine';
      osc.frequency.setValueAtTime(440 * pitchMul, t0);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.42, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g); g.connect(out);
      osc.start(t0); osc.stop(t0 + dur + 0.02);
      break;
    }
  }
}

/* =========================================================================
   OPTIONAL RETRO CHIPTUNE ENGINE ('RETRO' MODE)
   ========================================================================= */
function renderRetroPatch(ctx, dryDest, reverbDest, o) {
  const t = ctx.currentTime + 0.016;
  const totalDur = Math.max(0.05, o.attack + o.decay);
  const endT = t + totalDur + 0.04;

  const filter = ctx.createBiquadFilter();
  filter.type = o.wave === 'NOISE' ? 'bandpass' : 'lowpass';
  const startCutoff = o.wave === 'NOISE'
    ? clamp(o.freq * 1.4, 140, 7500)
    : clamp(o.toneHz, 240, 12000);
  filter.frequency.setValueAtTime(startCutoff, t);
  if (o.wave === 'NOISE') {
    filter.Q.setValueAtTime(1.15, t);
    filter.frequency.exponentialRampToValueAtTime(clamp(startCutoff + o.slide, 80, 8200), t + totalDur);
  }

  const amp = ctx.createGain();
  const peak = clamp(o.volume * (o.wave === 'SQUARE' || o.wave === 'SAWTOOTH' ? 0.16 : 0.22), 0.02, 0.26);
  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.linearRampToValueAtTime(peak, t + o.attack);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + totalDur);

  filter.connect(amp);
  amp.connect(dryDest);
  if (reverbDest && o.reverb > 0.01) {
    const revSend = ctx.createGain();
    revSend.gain.setValueAtTime(clamp(o.reverb * 0.65, 0, 0.7), t);
    amp.connect(revSend);
    revSend.connect(reverbDest);
  }

  const startFreq = clamp(o.freq, 28, 3200);
  const endFreq = clamp(startFreq + o.slide, 22, 4200);
  const hasArp = Math.abs(o.arp - 1.0) > 0.02 && o.arpDelay < totalDur - 0.02;

  const scheduleFreq = param => {
    param.setValueAtTime(startFreq, t);
    if (hasArp) {
      const arpT = t + o.arpDelay;
      const midFreq = clamp(startFreq + o.slide * (o.arpDelay / totalDur), 22, 4200);
      param.linearRampToValueAtTime(midFreq, Math.max(t + 0.005, arpT - 0.004));
      param.setValueAtTime(clamp(midFreq * o.arp, 22, 4800), arpT);
      param.exponentialRampToValueAtTime(clamp(endFreq * o.arp, 22, 4800), t + totalDur);
    } else if (Math.abs(o.slide) > 1) {
      param.exponentialRampToValueAtTime(Math.max(22, endFreq), t + totalDur);
    }
  };

  let lfoGain = null;
  if (o.vibratoDepth > 0 && o.wave !== 'NOISE') {
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(o.vibratoRate, t);
    lfoGain = ctx.createGain();
    lfoGain.gain.setValueAtTime(o.vibratoDepth, t);
    lfo.connect(lfoGain);
    lfo.start(t);
    lfo.stop(endT);
  }

  if (o.wave === 'NOISE') {
    const src = ctx.createBufferSource();
    src.buffer = getWhiteNoiseBuffer(ctx);
    src.loop = true;
    src.connect(filter);
    src.start(t);
    src.stop(endT);
  } else if (o.wave === 'BELL') {
    const osc1 = ctx.createOscillator(); osc1.type = 'sine'; scheduleFreq(osc1.frequency);
    if (lfoGain) lfoGain.connect(osc1.frequency);
    osc1.connect(filter); osc1.start(t); osc1.stop(endT);

    const osc2 = ctx.createOscillator(); osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(clamp(startFreq * 2.756, 120, 7500), t);
    if (hasArp) osc2.frequency.setValueAtTime(clamp(startFreq * 2.756 * o.arp, 120, 8200), t + o.arpDelay);
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.32, t); g2.gain.exponentialRampToValueAtTime(0.001, t + totalDur * 0.65);
    osc2.connect(g2); g2.connect(filter); osc2.start(t); osc2.stop(endT);
  } else {
    const osc = ctx.createOscillator();
    osc.type = o.wave.toLowerCase();
    scheduleFreq(osc.frequency);
    if (lfoGain) lfoGain.connect(osc.frequency);
    osc.connect(filter);
    osc.start(t);
    osc.stop(endT);
  }
}

/* =========================================================================
   RECORDED / IMPORTED AUDIO CLIP PLAYBACK + LIVE FX ('CLIP' MODE)
   ========================================================================= */
function renderClipPatch(ctx, dryDest, reverbDest, o) {
  const samples = decodeClipToFloat32(o.clip);
  if (!samples || samples.length < 16) return;

  const sr = o.clip.sr || CLIP_SAMPLE_RATE;
  const startIdx = Math.floor(samples.length * clamp(o.clipTrimStart, 0, 0.9));
  const endIdx = Math.max(startIdx + 32, Math.floor(samples.length * clamp(o.clipTrimEnd, 0.05, 1)));
  const sliceLen = endIdx - startIdx;
  const audioBuf = ctx.createBuffer(1, sliceLen, sr);
  const dst = audioBuf.getChannelData(0);

  if (o.clipReverse) {
    for (let i = 0; i < sliceLen; i++) dst[i] = samples[endIdx - 1 - i];
  } else {
    for (let i = 0; i < sliceLen; i++) dst[i] = samples[startIdx + i];
  }
  // Tiny 4ms de-click edges
  const edge = Math.min(48, Math.floor(sliceLen * 0.1));
  for (let i = 0; i < edge; i++) {
    const f = i / edge;
    dst[i] *= f;
    dst[sliceLen - 1 - i] *= f;
  }

  const t = ctx.currentTime + 0.016;
  const rate = clamp(o.clipRate, 0.4, 2.2);
  const playDur = sliceLen / sr / rate;

  const src = ctx.createBufferSource();
  src.buffer = audioBuf;
  src.playbackRate.setValueAtTime(rate, t);

  let node = src;

  // Optional Robot Ring-Modulator FX
  if (o.clipRobot > 0.02) {
    const ringGain = ctx.createGain();
    ringGain.gain.setValueAtTime(1 - o.clipRobot * 0.65, t);
    const mod = ctx.createOscillator();
    mod.type = 'sine';
    mod.frequency.setValueAtTime(48 + o.clipRobot * 48, t);
    const modAmp = ctx.createGain();
    modAmp.gain.setValueAtTime(o.clipRobot * 0.85, t);
    mod.connect(modAmp);
    modAmp.connect(ringGain.gain);
    node.connect(ringGain);
    node = ringGain;
    mod.start(t);
    mod.stop(t + playDur + 0.05);
  }

  // Optional Lo-Fi Radio / Megaphone FX
  if (o.clipLofi > 0.02) {
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1350, t);
    bp.Q.setValueAtTime(0.9 + o.clipLofi * 2.4, t);
    const shaper = ctx.createWaveShaper();
    shaper.curve = makeDistortionCurve(3 + o.clipLofi * 16);
    node.connect(bp);
    bp.connect(shaper);
    node = shaper;
  }

  const outGain = ctx.createGain();
  outGain.gain.setValueAtTime(clamp(o.volume * 0.36, 0.04, 0.42), t);
  node.connect(outGain);
  outGain.connect(dryDest);

  if (reverbDest && o.reverb > 0.01) {
    const revSend = ctx.createGain();
    revSend.gain.setValueAtTime(clamp(o.reverb * 0.72, 0, 0.8), t);
    outGain.connect(revSend);
    revSend.connect(reverbDest);
  }

  src.start(t);
}

/* =========================================================================
   PUBLIC ENTRY POINT: PLAY ANY SOUND (DYNAMIC / RETRO / CLIP)
   ========================================================================= */
export function synthPlayCustomSound(ctx, dryDest, reverbDest, rawOpts) {
  if (!ctx || !dryDest) return;
  const o = sanitizeSoundOpts(rawOpts);
  if (o.mode === 'CLIP' && o.clip) {
    renderClipPatch(ctx, dryDest, reverbDest, o);
  } else if (o.mode === 'RETRO') {
    renderRetroPatch(ctx, dryDest, reverbDest, o);
  } else {
    renderDynamicPatch(ctx, dryDest, reverbDest, o, false);
  }
}

/* =========================================================================
   ASYNC REAL ACOUSTIC WAVEFORM SNAPSHOT (OFFLINE AUDIO CONTEXT)
   Renders the true acoustic waveform of DYNAMIC/RETRO patches into ~134 bars
   so the Sound Studio oscilloscope displays the real sound shape!
   ========================================================================= */
const previewBarsCache = new Map();

export function getPreviewSig(rawOpts) {
  const o = sanitizeSoundOpts(rawOpts);
  if (o.mode === 'CLIP' && o.clip) {
    return `C:${o.clip.len}:${o.clip.data.slice(0, 18)}:${o.clipReverse ? 1 : 0}:${o.clipTrimStart}:${o.clipTrimEnd}`;
  }
  if (o.mode === 'RETRO') {
    return `R:${o.wave}:${o.freq}:${o.slide}:${o.attack}:${o.decay}:${o.arp}:${o.vibratoDepth}:${o.toneHz}`;
  }
  return `D:${o.patch}:${o.pitch}:${o.speed}:${o.texture}:${o.tone}`;
}

export function renderAcousticPreviewBarsAsync(rawOpts, onReady) {
  const o = sanitizeSoundOpts(rawOpts);
  const sig = getPreviewSig(o);
  if (previewBarsCache.has(sig)) {
    if (onReady) onReady(previewBarsCache.get(sig));
    return;
  }
  if (o.mode === 'CLIP' && o.clip) {
    const samps = decodeClipToFloat32(o.clip);
    if (!samps) return;
    const cols = 134;
    const bars = new Float32Array(cols);
    const sIdx = Math.floor(samps.length * o.clipTrimStart);
    const eIdx = Math.max(sIdx + 16, Math.floor(samps.length * o.clipTrimEnd));
    const span = eIdx - sIdx;
    for (let i = 0; i < cols; i++) {
      const a = sIdx + Math.floor((i / cols) * span);
      const b = sIdx + Math.max(a - sIdx + 1, Math.floor(((i + 1) / cols) * span));
      let pk = 0;
      for (let j = a; j < b && j < eIdx; j++) {
        const v = Math.abs(samps[j]);
        if (v > pk) pk = v;
      }
      bars[o.clipReverse ? (cols - 1 - i) : i] = pk;
    }
    previewBarsCache.set(sig, bars);
    if (onReady) onReady(bars);
    return;
  }

  const OfflineCtx = typeof window !== 'undefined' && (window.OfflineAudioContext || window.webkitOfflineAudioContext);
  if (!OfflineCtx) return;

  try {
    const dur = clamp(getSoundDuration(o), 0.12, 1.8);
    const sr = 16000;
    const offline = new OfflineCtx(1, Math.floor(sr * dur), sr);
    if (o.mode === 'RETRO') renderRetroPatch(offline, offline.destination, null, o);
    else renderDynamicPatch(offline, offline.destination, null, o, true);

    offline.startRendering().then(buf => {
      const data = buf.getChannelData(0);
      const cols = 134;
      const bars = new Float32Array(cols);
      let maxPk = 0.001;
      for (let i = 0; i < cols; i++) {
        const a = Math.floor((i / cols) * data.length);
        const b = Math.max(a + 1, Math.floor(((i + 1) / cols) * data.length));
        let pk = 0;
        for (let j = a; j < b && j < data.length; j++) {
          const v = Math.abs(data[j]);
          if (v > pk) pk = v;
        }
        bars[i] = pk;
        if (pk > maxPk) maxPk = pk;
      }
      for (let i = 0; i < cols; i++) bars[i] = clamp(bars[i] / maxPk, 0, 1);
      if (previewBarsCache.size > 48) {
        previewBarsCache.delete(previewBarsCache.keys().next().value);
      }
      previewBarsCache.set(sig, bars);
      if (onReady) onReady(bars);
    }).catch(() => {});
  } catch (_) {}
}

/* =========================================================================
   DRAW REAL-TIME OSCILLOSCOPE / WAVEFORM TO SOUND STUDIO CANVAS
   ========================================================================= */
export function drawSoundWaveform(ctx, rawOpts, playheadNorm = -1) {
  if (!ctx) return;
  const o = sanitizeSoundOpts(rawOpts);
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = '#0d0e11';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
  ctx.fillRect(0, Math.floor(h * 0.5), w, 1);
  for (let gx = 32; gx < w; gx += 32) ctx.fillRect(gx, 0, 1, h);

  const padX = 12;
  const usableW = w - padX * 2;
  const midY = h * 0.5;
  const maxAmp = h * 0.39;
  const totalDur = getSoundDuration(o);
  const sig = getPreviewSig(o);
  const cachedBars = previewBarsCache.get(sig);

  if (cachedBars && cachedBars.length > 0) {
    const cols = cachedBars.length;
    const stepX = usableW / cols;
    for (let i = 0; i < cols; i++) {
      const u = i / Math.max(1, cols - 1);
      const barH = Math.max(2, Math.round(cachedBars[i] * maxAmp));
      const px = Math.round(padX + i * stepX);
      const activePass = playheadNorm >= 0 && u <= playheadNorm;
      const mainCol = o.mode === 'CLIP'
        ? (activePass ? '#bce2ff' : '#6cb9f0')
        : (activePass ? '#ffd48c' : '#f28c38');
      const dimCol = o.mode === 'CLIP'
        ? 'rgba(108, 185, 240, 0.35)'
        : 'rgba(242, 140, 56, 0.32)';
      ctx.fillStyle = mainCol;
      ctx.fillRect(px, Math.round(midY - barH), Math.max(2, Math.ceil(stepX) - 1), barH * 2);
      ctx.fillStyle = dimCol;
      ctx.fillRect(px, Math.round(midY - barH * 0.45), Math.max(2, Math.ceil(stepX) - 1), Math.max(2, Math.round(barH * 0.9)));
    }
  } else {
    // Immediate placeholder envelope while OfflineAudioContext finishes (~2ms)
    const cols = Math.floor(usableW / 2);
    for (let i = 0; i < cols; i++) {
      const u = i / Math.max(1, cols - 1);
      const env = Math.sin(u * Math.PI) * Math.pow(1 - u * 0.7, 1.3);
      const barH = Math.max(2, Math.round(env * maxAmp * 0.7));
      const px = padX + i * 2;
      ctx.fillStyle = 'rgba(242, 140, 56, 0.55)';
      ctx.fillRect(px, Math.round(midY - barH), 2, barH * 2);
    }
  }

  if (playheadNorm >= 0 && playheadNorm <= 1) {
    const px = Math.round(padX + playheadNorm * usableW);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(px, 6, 2, h - 12);
  }

  ctx.font = '12px "ArkPixel12", monospace';
  ctx.fillStyle = 'rgba(220, 214, 206, 0.72)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  let leftLbl = o.preset;
  if (o.mode === 'CLIP' && o.clip) {
    const meta = getClipMeta(o.clip);
    leftLbl = `CLIP · ${o.clipRate.toFixed(1)}X${o.clipReverse ? ' REV' : ''} · ${meta ? meta.kb + 'KB' : ''}`;
  } else if (o.mode === 'RETRO') {
    leftLbl = `RETRO · ${o.wave} ${Math.round(o.freq)}HZ`;
  } else {
    const pSign = o.pitch > 0 ? `+${o.pitch}` : String(o.pitch);
    leftLbl = `${o.preset} · ${pSign}ST`;
  }
  ctx.fillText(leftLbl.slice(0, 28), 8, h - 5);
  ctx.textAlign = 'right';
  ctx.fillText(`${totalDur.toFixed(2)}S`, w - 8, h - 5);
}
