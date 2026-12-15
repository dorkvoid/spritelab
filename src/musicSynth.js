const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/* =========================================================================
   SPRITELAB POLYPHONIC INSTRUMENT & TOY-BOX MUSIC SEQUENCER ENGINE
   13 acoustic & synth voices (Felt Piano, Electric Piano, Karplus-Strong
   Acoustic Guitar & Harp, Marimba, Kalimba, Crystal Bell, Warm Flute,
   Pipe Organ, Warm Synth, Pluck Bass, 8-Bit Chip, Acoustic Drum Kit) +
   BeepBox/FL-inspired 4-channel toy sequencer (Lead, Chords, Bass, Drums)
   with stretched sustained notes ([step, midi, len]) & 1-4 bars (16-64s).
   Zero external module imports so constants.js can safely import schemas.
   ========================================================================= */

export const INSTRUMENT_SUBTYPES = ['KEYBOARD', 'HOLDABLE'];
export const MUSIC_SUBTYPES = ['ON SPACE', 'AUTO LOOP', 'WIRE'];

export const INSTRUMENT_VOICES = [
  { id: 'FELT_PIANO', label: 'FELT PIANO', desc: 'Warm acoustic felt-hammer piano' },
  { id: 'ELECTRIC_PIANO', label: 'ELECTRIC PIANO', desc: 'Silky bell-tine Rhodes warmth' },
  { id: 'GUITAR', label: 'ACOUSTIC GUITAR', desc: 'Karplus-Strong plucked acoustic strings' },
  { id: 'HARP', label: 'CONCERT HARP', desc: 'Sparkling plucked concert harp' },
  { id: 'MARIMBA', label: 'MARIMBA', desc: 'Warm wooden mallet marimba' },
  { id: 'KALIMBA', label: 'KALIMBA', desc: 'Cozy wooden thumb-piano tines' },
  { id: 'BELL', label: 'CRYSTAL BELL', desc: 'Ethereal chimes & celesta' },
  { id: 'FLUTE', label: 'WARM FLUTE', desc: 'Breathy wooden concert flute' },
  { id: 'ORGAN', label: 'PIPE ORGAN', desc: 'Rich stacked drawbar organ' },
  { id: 'SYNTH', label: 'WARM SYNTH', desc: 'Lush detuned analog pad lead' },
  { id: 'BASS', label: 'PLUCK BASS', desc: 'Round punchy fingered bass' },
  { id: 'CHIP', label: '8-BIT CHIP', desc: 'Classic optional chiptune lead' },
  { id: 'DRUMS', label: 'DRUM KIT', desc: 'Acoustic kicks, snares, hats & toms' }
];

export const INSTRUMENT_VOICE_IDS = INSTRUMENT_VOICES.map(v => v.id);

export const MUSIC_SCALES = {
  PENTATONIC: { label: 'PENTATONIC (EASY)', offsets: [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24] },
  MAJOR:      { label: 'MAJOR (HAPPY)',     offsets: [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17] },
  MINOR:      { label: 'MINOR (MOODY)',     offsets: [0, 2, 3, 5, 7, 8, 10, 12, 14, 15, 17] },
  CHROMATIC:  { label: 'CHROMATIC (ALL)',   offsets: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] }
};

export const MUSIC_KEYS = [
  { label: 'C',  midi: 60 },
  { label: 'C#', midi: 61 },
  { label: 'D',  midi: 62 },
  { label: 'D#', midi: 63 },
  { label: 'E',  midi: 64 },
  { label: 'F',  midi: 65 },
  { label: 'F#', midi: 66 },
  { label: 'G',  midi: 67 },
  { label: 'G#', midi: 68 },
  { label: 'A',  midi: 57 },
  { label: 'A#', midi: 58 },
  { label: 'B',  midi: 59 }
];

export const MUSIC_DRUM_LANES = ['KICK', 'SNARE', 'HIHAT', 'PERC'];

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function midiToFreq(midi) {
  return 440 * Math.pow(2, (Number(midi) - 69) / 12);
}

export function midiToNoteName(midi, includeOctave = true) {
  const m = clamp(Math.round(Number(midi) || 60), 12, 119);
  const name = NOTE_NAMES[m % 12];
  if (!includeOctave) return name;
  const oct = Math.floor(m / 12) - 1;
  return `${name}${oct}`;
}

export function getScaleRows(scaleId = 'PENTATONIC', rootMidi = 60) {
  const sc = MUSIC_SCALES[scaleId] || MUSIC_SCALES.PENTATONIC;
  const rows = [];
  for (let i = sc.offsets.length - 1; i >= 0; i--) {
    const midi = rootMidi + sc.offsets[i];
    rows.push({
      midi,
      name: midiToNoteName(midi, true),
      shortName: midiToNoteName(midi, false),
      isRoot: sc.offsets[i] % 12 === 0
    });
  }
  return rows;
}

export function defaultInstrumentOpts() {
  return {
    voice: 'FELT_PIANO',
    octave: 4,          // Base C octave (2..6)
    sustain: 0.55,      // 0.15..1.0 decay/release length
    brightness: 0.72,   // 0.1..1.0 tone
    reverb: 0.36,       // 0..1.0 room echo
    volume: 0.84,       // 0.2..1.0
    showLabels: true    // Show note labels (C4, D#4...) on keys
  };
}

export function sanitizeInstrumentOpts(raw) {
  const base = defaultInstrumentOpts();
  if (!raw || typeof raw !== 'object') return base;
  const num = (v, fb, lo, hi, dec = 2) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return fb;
    const f = Math.pow(10, dec);
    return Math.round(clamp(n, lo, hi) * f) / f;
  };
  return {
    voice: INSTRUMENT_VOICE_IDS.includes(raw.voice) ? raw.voice : base.voice,
    octave: Math.round(num(raw.octave, base.octave, 2, 6, 0)),
    sustain: num(raw.sustain, base.sustain, 0.15, 1.0, 2),
    brightness: num(raw.brightness, base.brightness, 0.1, 1.0, 2),
    reverb: num(raw.reverb, base.reverb, 0, 1.0, 2),
    volume: num(raw.volume, base.volume, 0.2, 1.0, 2),
    showLabels: raw.showLabels !== false
  };
}

export const MUSIC_PRESETS = [
  {
    id: 'COZY_VILLAGE',
    label: 'COZY VILLAGE',
    bpm: 104,
    steps: 16,
    scale: 'PENTATONIC',
    rootMidi: 60,
    melodyVoice: 'MARIMBA',
    harmonyVoice: 'KALIMBA',
    bassVoice: 'GUITAR',
    reverb: 0.36,
    swing: 0.08,
    melody: [[0, 64, 2], [2, 67, 2], [4, 72, 2], [6, 74, 2], [8, 72, 2], [10, 67, 2], [12, 69, 2], [14, 67, 2]],
    harmony: [[0, 60, 4], [4, 64, 4], [8, 60, 4], [12, 62, 4]],
    bass:   [[0, 48, 3], [4, 55, 3], [8, 53, 3], [12, 55, 3]],
    drums:  [[0, 0], [4, 3], [8, 0], [10, 2], [12, 3], [14, 2]]
  },
  {
    id: 'STARRY_NIGHT',
    label: 'STARRY NIGHT',
    bpm: 84,
    steps: 16,
    scale: 'MAJOR',
    rootMidi: 60,
    melodyVoice: 'KALIMBA',
    harmonyVoice: 'BELL',
    bassVoice: 'ELECTRIC_PIANO',
    reverb: 0.56,
    swing: 0.04,
    melody: [[0, 72, 3], [3, 71, 3], [6, 67, 2], [8, 69, 3], [11, 72, 3], [14, 76, 2]],
    harmony: [[0, 64, 4], [8, 65, 4], [12, 67, 4]],
    bass:   [[0, 48, 4], [0, 55, 4], [4, 52, 4], [8, 45, 4], [8, 52, 4], [12, 43, 4], [12, 50, 4]],
    drums:  [[0, 0], [8, 2], [12, 3]]
  },
  {
    id: 'FOREST_STROLL',
    label: 'FOREST STROLL',
    bpm: 112,
    steps: 16,
    scale: 'PENTATONIC',
    rootMidi: 62,
    melodyVoice: 'FLUTE',
    harmonyVoice: 'HARP',
    bassVoice: 'GUITAR',
    reverb: 0.44,
    swing: 0.12,
    melody: [[0, 69, 2], [2, 71, 2], [4, 74, 3], [7, 76], [8, 74, 2], [10, 71, 2], [12, 69, 2], [14, 66, 2]],
    harmony: [[0, 62, 2], [4, 66, 2], [8, 62, 2], [12, 64, 2]],
    bass:   [[0, 50, 2], [2, 57, 2], [4, 50, 2], [6, 57, 2], [8, 47, 2], [10, 54, 2], [12, 45, 2], [14, 52, 2]],
    drums:  [[0, 0], [4, 2], [8, 0], [12, 1], [14, 2]]
  },
  {
    id: 'LOFI_CHILL',
    label: 'LO-FI CHILL',
    bpm: 78,
    steps: 16,
    scale: 'MINOR',
    rootMidi: 60,
    melodyVoice: 'ELECTRIC_PIANO',
    harmonyVoice: 'FELT_PIANO',
    bassVoice: 'BASS',
    reverb: 0.42,
    swing: 0.18,
    melody: [[0, 63, 4], [0, 67, 4], [0, 70, 4], [6, 72, 2], [8, 62, 4], [8, 65, 4], [8, 70, 4], [14, 67, 2]],
    harmony: [[4, 67, 3], [12, 65, 3]],
    bass:   [[0, 48, 4], [6, 48, 2], [8, 46, 3], [11, 43, 3], [14, 43, 2]],
    drums:  [[0, 0], [2, 2], [4, 1], [6, 2], [8, 0], [10, 0], [12, 1], [14, 2]]
  },
  {
    id: 'SPOOKY_MANOR',
    label: 'SPOOKY MANOR',
    bpm: 96,
    steps: 16,
    scale: 'MINOR',
    rootMidi: 57,
    melodyVoice: 'BELL',
    harmonyVoice: 'SYNTH',
    bassVoice: 'ORGAN',
    reverb: 0.60,
    swing: 0,
    melody: [[0, 69, 2], [2, 72, 2], [4, 71, 2], [6, 69, 2], [8, 68, 2], [10, 69, 2], [12, 64, 4]],
    harmony: [[0, 60, 8], [8, 59, 8]],
    bass:   [[0, 45, 4], [4, 48, 4], [8, 44, 4], [12, 45, 4]],
    drums:  [[0, 0], [8, 3], [12, 3]]
  },
  {
    id: 'ARCADE_QUEST',
    label: 'ARCADE QUEST',
    bpm: 132,
    steps: 16,
    scale: 'MAJOR',
    rootMidi: 60,
    melodyVoice: 'CHIP',
    harmonyVoice: 'SYNTH',
    bassVoice: 'BASS',
    reverb: 0.20,
    swing: 0,
    melody: [[0, 60, 2], [2, 64, 2], [4, 67, 2], [6, 72, 2], [8, 71, 2], [10, 67, 2], [12, 69], [13, 71], [14, 72, 2]],
    harmony: [[0, 64, 4], [4, 67, 4], [8, 65, 4], [12, 67, 4]],
    bass:   [[0, 48, 2], [2, 48, 2], [4, 52, 2], [6, 55, 2], [8, 53, 2], [10, 53, 2], [12, 55, 2], [14, 43, 2]],
    drums:  [[0, 0], [2, 2], [4, 1], [6, 2], [8, 0], [10, 2], [12, 1], [14, 2], [15, 1]]
  }
];

export function defaultMusicOpts() {
  const p = MUSIC_PRESETS[0];
  return {
    preset: p.id,
    bpm: p.bpm,
    steps: p.steps,
    scale: p.scale,
    rootMidi: p.rootMidi,
    melodyVoice: p.melodyVoice,
    harmonyVoice: p.harmonyVoice,
    bassVoice: p.bassVoice,
    volume: 0.80,
    reverb: p.reverb,
    swing: p.swing,
    chanVols: { melody: 1, harmony: 1, bass: 1, drums: 1 },
    melody: p.melody.map(x => x.slice()),
    harmony: p.harmony.map(x => x.slice()),
    bass: p.bass.map(x => x.slice()),
    drums: p.drums.map(x => x.slice()),
    hideInPlay: false,
    range: 10
  };
}

export function sanitizeMusicOpts(raw) {
  const base = defaultMusicOpts();
  if (!raw || typeof raw !== 'object') return base;
  const rawSteps = Math.round(Number(raw.steps) || 16);
  const steps = rawSteps >= 64 ? 64 : (rawSteps >= 48 ? 48 : (rawSteps >= 32 ? 32 : 16));
  const scale = MUSIC_SCALES[raw.scale] ? raw.scale : base.scale;

  const cleanNotes = (arr, maxSecond, minSecond = 0, allowLen = true) => {
    if (!Array.isArray(arr)) return [];
    const seen = new Set();
    const out = [];
    for (let i = 0; i < arr.length && out.length < 512; i++) {
      const pair = arr[i];
      if (!Array.isArray(pair) || pair.length < 2) continue;
      const st = Math.floor(Number(pair[0]));
      const val = Math.floor(Number(pair[1]));
      if (!Number.isFinite(st) || !Number.isFinite(val)) continue;
      if (st < 0 || st >= steps || val < minSecond || val > maxSecond) continue;
      const k = `${st}:${val}`;
      if (seen.has(k)) continue;
      seen.add(k);
      if (allowLen && pair.length >= 3) {
        const maxLen = Math.min(16, steps - st);
        const len = Math.floor(clamp(Number(pair[2]) || 1, 1, maxLen));
        out.push(len > 1 ? [st, val, len] : [st, val]);
      } else {
        out.push([st, val]);
      }
    }
    return out;
  };

  const rawCv = (raw.chanVols && typeof raw.chanVols === 'object') ? raw.chanVols : {};
  const cleanCv = k => {
    const n = Number(rawCv[k]);
    return Number.isFinite(n) ? Math.round(clamp(n, 0.2, 1.3) * 100) / 100 : 1;
  };

  return {
    preset: typeof raw.preset === 'string' && raw.preset.trim() ? raw.preset.trim().toUpperCase().slice(0, 20) : 'CUSTOM',
    bpm: Math.round(clamp(Number(raw.bpm) || base.bpm, 60, 180)),
    steps,
    scale,
    rootMidi: Math.round(clamp(Number(raw.rootMidi) || base.rootMidi, 48, 72)),
    melodyVoice: INSTRUMENT_VOICE_IDS.includes(raw.melodyVoice) && raw.melodyVoice !== 'DRUMS' ? raw.melodyVoice : base.melodyVoice,
    harmonyVoice: INSTRUMENT_VOICE_IDS.includes(raw.harmonyVoice) && raw.harmonyVoice !== 'DRUMS' ? raw.harmonyVoice : base.harmonyVoice,
    bassVoice: INSTRUMENT_VOICE_IDS.includes(raw.bassVoice) && raw.bassVoice !== 'DRUMS' ? raw.bassVoice : base.bassVoice,
    volume: Math.round(clamp(Number(raw.volume) || base.volume, 0.15, 1.0) * 100) / 100,
    reverb: Math.round(clamp(Number(raw.reverb) ?? base.reverb, 0, 1.0) * 100) / 100,
    swing: Math.round(clamp(Number(raw.swing) ?? base.swing, 0, 0.35) * 100) / 100,
    chanVols: {
      melody: cleanCv('melody'),
      harmony: cleanCv('harmony'),
      bass: cleanCv('bass'),
      drums: cleanCv('drums')
    },
    melody: Array.isArray(raw.melody) ? cleanNotes(raw.melody, 96, 36, true) : base.melody.map(x => x.slice()),
    harmony: Array.isArray(raw.harmony) ? cleanNotes(raw.harmony, 96, 36, true) : [],
    bass: Array.isArray(raw.bass) ? cleanNotes(raw.bass, 84, 24, true) : base.bass.map(x => x.slice()),
    drums: Array.isArray(raw.drums) ? cleanNotes(raw.drums, 3, 0, false) : base.drums.map(x => x.slice()),
    hideInPlay: Boolean(raw.hideInPlay),
    range: Math.round(clamp(Number(raw.range) || base.range, 4, 20))
  };
}

export function cloneMusicOpts(raw) {
  const o = sanitizeMusicOpts(raw);
  return {
    ...o,
    chanVols: { ...(o.chanVols || { melody: 1, harmony: 1, bass: 1, drums: 1 }) },
    melody: o.melody.map(x => x.slice()),
    harmony: o.harmony.map(x => x.slice()),
    bass: o.bass.map(x => x.slice()),
    drums: o.drums.map(x => x.slice())
  };
}

export function transposeMusicTrack(rawOpts, layer, scaleDelta, barIdx = null) {
  const o = cloneMusicOpts(rawOpts);
  if (layer !== 'melody' && layer !== 'harmony' && layer !== 'bass') return o;
  const rootMidi = layer === 'bass' ? (o.rootMidi - 12) : o.rootMidi;
  const sc = MUSIC_SCALES[o.scale] || MUSIC_SCALES.PENTATONIC;
  const pitches = sc.offsets.map(off => rootMidi + off);
  const startStep = barIdx !== null ? barIdx * 16 : 0;
  const endStep = barIdx !== null ? startStep + 16 : o.steps;

  const list = o[layer];
  for (let i = 0; i < list.length; i++) {
    const n = list[i];
    if (n[0] < startStep || n[0] >= endStep) continue;
    // Find nearest scale index and shift by scaleDelta
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let j = 0; j < pitches.length; j++) {
      const d = Math.abs(pitches[j] - n[1]);
      if (d < bestDist) { bestDist = d; bestIdx = j; }
    }
    const nextIdx = clamp(bestIdx + scaleDelta, 0, pitches.length - 1);
    n[1] = pitches[nextIdx];
  }
  o.preset = 'CUSTOM';
  return sanitizeMusicOpts(o);
}

export function generateMusicalPattern(opts, onlyLayer = null, barIdx = null) {
  const o = cloneMusicOpts(opts);
  const sc = MUSIC_SCALES[o.scale] || MUSIC_SCALES.PENTATONIC;
  const offs = sc.offsets;
  const startS = barIdx !== null ? barIdx * 16 : 0;
  const endS = barIdx !== null ? Math.min(o.steps, startS + 16) : o.steps;

  const genMel = !onlyLayer || onlyLayer === 'melody';
  const genHar = !onlyLayer || onlyLayer === 'harmony';
  const genBas = !onlyLayer || onlyLayer === 'bass';
  const genDrm = !onlyLayer || onlyLayer === 'drums';

  const keepOutside = arr => arr.filter(n => n[0] < startS || n[0] >= endS);
  const melody = genMel ? keepOutside(o.melody) : o.melody;
  const harmony = genHar ? keepOutside(o.harmony) : o.harmony;
  const bass = genBas ? keepOutside(o.bass) : o.bass;
  const drums = genDrm ? keepOutside(o.drums) : o.drums;

  let curIdx = Math.floor(offs.length * 0.45);
  let melHoldUntil = startS;
  for (let s = startS; s < endS; s++) {
    const local = s - startS;
    if (genMel && s >= melHoldUntil && (local % 2 === 0 || Math.random() < 0.34)) {
      if (local === 0 || local === 8) {
        curIdx = Math.random() < 0.6 ? 0 : Math.min(offs.length - 1, 2);
      } else {
        const delta = [-2, -1, -1, 0, 1, 1, 2][Math.floor(Math.random() * 7)];
        curIdx = clamp(curIdx + delta, 0, offs.length - 1);
      }
      const len = (local % 4 === 0 && Math.random() < 0.48) ? 2 : (Math.random() < 0.18 && s + 3 <= endS ? 3 : 1);
      melody.push(len > 1 ? [s, o.rootMidi + offs[curIdx], len] : [s, o.rootMidi + offs[curIdx]]);
      melHoldUntil = s + len;
    }
    if (genHar && local % 4 === 0 && Math.random() < 0.78) {
      const hDeg = [0, 2, 3, 4][Math.floor(Math.random() * 4)];
      const hMidi = o.rootMidi + offs[Math.min(hDeg, offs.length - 1)];
      harmony.push([s, hMidi, 4]);
    }
    if (genBas && local % 4 === 0) {
      const bDeg = [0, 0, 2, 3, 4][Math.floor(Math.random() * 5)];
      const bOff = offs[Math.min(bDeg, offs.length - 1)] % 12;
      bass.push([s, o.rootMidi - 12 + bOff, 3]);
    }
    if (genDrm) {
      if (local % 8 === 0 || (local % 8 === 6 && Math.random() < 0.45)) drums.push([s, 0]);
      if (local % 8 === 4) drums.push([s, 1]);
      if (local % 2 === 0 && Math.random() < 0.72) drums.push([s, 2]);
      if (local % 4 === 2 && Math.random() < 0.35) drums.push([s, 3]);
    }
  }

  return sanitizeMusicOpts({ ...o, preset: onlyLayer ? 'CUSTOM' : 'GENERATED', melody, harmony, bass, drums });
}

/* =========================================================================
   POLYPHONIC INSTRUMENT VOICE SYNTHESIS (ACOUSTIC + KARPLUS-STRONG + DRUMS)
   ========================================================================= */
const noiseCache = new WeakMap();
function getNoiseBuf(ctx) {
  let b = noiseCache.get(ctx);
  if (b) return b;
  const sr = ctx.sampleRate || 44100;
  b = ctx.createBuffer(1, Math.floor(sr * 0.8), sr);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  noiseCache.set(ctx, b);
  return b;
}

function makeKarplusNoteBuffer(ctx, freq, durSec, brightness, damping) {
  const sr = ctx.sampleRate || 44100;
  const total = Math.max(256, Math.floor(sr * clamp(durSec, 0.25, 2.8)));
  const period = Math.max(12, Math.round(sr / clamp(freq, 55, 2800)));
  const buf = ctx.createBuffer(1, total, sr);
  const out = buf.getChannelData(0);
  const ring = new Float32Array(period);
  let prevN = 0;
  const lpA = clamp(0.18 + brightness * 0.78, 0.14, 0.96);
  for (let i = 0; i < period; i++) {
    const raw = (Math.random() * 2 - 1) * Math.sin((i / period) * Math.PI);
    prevN = prevN + lpA * (raw - prevN);
    ring[i] = prevN;
  }
  let idx = 0;
  let prev = 0;
  const blend = clamp(0.30 + (1 - brightness) * 0.45, 0.18, 0.82);
  for (let i = 0; i < total; i++) {
    const nxt = (idx + 1) % period;
    const avg = (ring[idx] * (1 - blend * 0.5) + ring[nxt] * (blend * 0.5)) * damping;
    const sm = avg * 0.8 + prev * 0.2;
    prev = sm;
    ring[idx] = sm;
    const fade = i > total - 480 ? (total - i) / 480 : 1;
    out[i] = sm * fade;
    idx = nxt;
  }
  return buf;
}

export function synthPlayDrumHit(ctx, dryDest, reverbDest, laneOrIdx, when = null, vol = 0.8, reverbAmt = 0.22) {
  if (!ctx || !dryDest) return;
  const t = when !== null ? when : (ctx.currentTime + 0.016);
  const lane = typeof laneOrIdx === 'number' ? (laneOrIdx % 4) : Math.max(0, MUSIC_DRUM_LANES.indexOf(String(laneOrIdx).toUpperCase()));
  const noiseBuf = getNoiseBuf(ctx);

  const outG = ctx.createGain();
  outG.gain.setValueAtTime(clamp(vol * 0.36, 0.04, 0.45), t);
  outG.connect(dryDest);
  if (reverbDest && reverbAmt > 0.01) {
    const rg = ctx.createGain();
    rg.gain.setValueAtTime(clamp(reverbAmt * 0.45, 0, 0.55), t);
    outG.connect(rg);
    rg.connect(reverbDest);
  }

  if (lane === 0) {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(155, t);
    osc.frequency.exponentialRampToValueAtTime(46, t + 0.055);
    osc.frequency.exponentialRampToValueAtTime(34, t + 0.26);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.92, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
    osc.connect(g); g.connect(outG);
    osc.start(t); osc.stop(t + 0.30);
  } else if (lane === 1) {
    const src = ctx.createBufferSource(); src.buffer = noiseBuf;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.setValueAtTime(1350, t);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.55, t); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.19);
    src.connect(hp); hp.connect(ng); ng.connect(outG);
    src.start(t); src.stop(t + 0.22);

    const sh = ctx.createOscillator(); sh.type = 'triangle';
    sh.frequency.setValueAtTime(215, t); sh.frequency.exponentialRampToValueAtTime(132, t + 0.08);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.48, t); sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    sh.connect(sg); sg.connect(outG);
    sh.start(t); sh.stop(t + 0.14);
  } else if (lane === 2) {
    const src = ctx.createBufferSource(); src.buffer = noiseBuf;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.setValueAtTime(6400, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.32, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);
    src.connect(hp); hp.connect(g); g.connect(outG);
    src.start(t); src.stop(t + 0.07);
  } else {
    const osc = ctx.createOscillator(); osc.type = 'triangle';
    osc.frequency.setValueAtTime(780, t); osc.frequency.exponentialRampToValueAtTime(520, t + 0.055);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.44, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);
    osc.connect(g); g.connect(outG);
    osc.start(t); osc.stop(t + 0.09);
  }
}

export function synthPlayInstrumentNote(ctx, dryDest, reverbDest, voiceId, midi, opts = null, when = null) {
  if (!ctx || !dryDest) return;
  const t = when !== null ? when : (ctx.currentTime + 0.016);
  const v = INSTRUMENT_VOICE_IDS.includes(voiceId) ? voiceId : 'FELT_PIANO';
  const rawSustain = opts && opts.sustain !== undefined ? Number(opts.sustain) : NaN;
  const rawBright = opts && opts.brightness !== undefined ? Number(opts.brightness) : NaN;
  const rawRev = opts && opts.reverb !== undefined ? Number(opts.reverb) : NaN;
  const rawVol = opts && opts.volume !== undefined ? Number(opts.volume) : NaN;
  const sustain = clamp(Number.isFinite(rawSustain) ? rawSustain : 0.55, 0.15, 1.0);
  const bright = clamp(Number.isFinite(rawBright) ? rawBright : 0.72, 0.1, 1.0);
  const revAmt = clamp(Number.isFinite(rawRev) ? rawRev : 0.36, 0, 1.0);
  const vol = clamp(Number.isFinite(rawVol) ? rawVol : 0.80, 0.1, 1.0);

  if (v === 'DRUMS') {
    const semi = ((Math.round(midi) % 12) + 12) % 12;
    if (semi === 0) { synthPlayDrumHit(ctx, dryDest, reverbDest, 0, t, vol, revAmt); return; }
    if (semi === 2 || semi === 4) { synthPlayDrumHit(ctx, dryDest, reverbDest, 1, t, vol, revAmt); return; }
    if (semi === 1 || semi === 3 || semi === 6) { synthPlayDrumHit(ctx, dryDest, reverbDest, 2, t, vol, revAmt); return; }
    if (semi === 5 || semi === 7 || semi === 9) {
      const tomF = semi === 5 ? 118 : (semi === 7 ? 156 : 210);
      const osc = ctx.createOscillator(); osc.type = 'sine';
      osc.frequency.setValueAtTime(tomF * 1.4, t);
      osc.frequency.exponentialRampToValueAtTime(tomF, t + 0.07);
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol * 0.32, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      osc.connect(g); g.connect(dryDest);
      osc.start(t); osc.stop(t + 0.30);
      return;
    }
    synthPlayDrumHit(ctx, dryDest, reverbDest, 3, t, vol, revAmt);
    return;
  }

  const freq = clamp(midiToFreq(midi), 36, 4200);
  const holdOverride = opts && Number(opts.holdSec);
  const dur = Number.isFinite(holdOverride) && holdOverride > 0
    ? clamp(holdOverride, 0.18, 3.4)
    : (0.28 + sustain * 1.35);

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(clamp(500 + Math.pow(bright, 1.5) * 9000, 400, 12000), t);

  const outG = ctx.createGain();
  outG.gain.setValueAtTime(clamp(vol * 0.34, 0.04, 0.45), t);
  filter.connect(outG);
  outG.connect(dryDest);

  if (reverbDest && revAmt > 0.01) {
    const rg = ctx.createGain();
    rg.gain.setValueAtTime(clamp(revAmt * 0.65, 0, 0.72), t);
    outG.connect(rg);
    rg.connect(reverbDest);
  }

  switch (v) {
    case 'GUITAR':
    case 'HARP': {
      const isHarp = v === 'HARP';
      const ksDur = isHarp ? (dur * 1.15) : dur;
      const ksBuf = makeKarplusNoteBuffer(ctx, freq, ksDur, isHarp ? clamp(bright + 0.14, 0.3, 0.96) : bright, isHarp ? 0.9978 : 0.996);
      const src = ctx.createBufferSource();
      src.buffer = ksBuf;
      const g = ctx.createGain();
      g.gain.setValueAtTime(isHarp ? 1.05 : 1.15, t);
      src.connect(g); g.connect(filter);
      src.start(t);
      break;
    }

    case 'FELT_PIANO': {
      const nSrc = ctx.createBufferSource(); nSrc.buffer = getNoiseBuf(ctx);
      const nBp = ctx.createBiquadFilter(); nBp.type = 'bandpass'; nBp.frequency.setValueAtTime(clamp(freq * 2.2, 350, 2600), t); nBp.Q.setValueAtTime(1.4, t);
      const ng = ctx.createGain(); ng.gain.setValueAtTime(0.18, t); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.018);
      nSrc.connect(nBp); nBp.connect(ng); ng.connect(filter);
      nSrc.start(t); nSrc.stop(t + 0.025);

      const partials = [
        { r: 1, type: 'triangle', amp: 0.78, dec: dur },
        { r: 2, type: 'sine', amp: 0.28, dec: dur * 0.62 },
        { r: 3, type: 'sine', amp: 0.10, dec: dur * 0.38 }
      ];
      for (const p of partials) {
        const osc = ctx.createOscillator(); osc.type = p.type;
        osc.frequency.setValueAtTime(clamp(freq * p.r, 36, 11000), t);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(p.amp, t + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, t + p.dec);
        osc.connect(g); g.connect(filter);
        osc.start(t); osc.stop(t + p.dec + 0.03);
      }
      break;
    }

    case 'ELECTRIC_PIANO': {
      const body = ctx.createOscillator(); body.type = 'sine'; body.frequency.setValueAtTime(freq, t);
      const tine = ctx.createOscillator(); tine.type = 'sine'; tine.frequency.setValueAtTime(clamp(freq * 4, 80, 11000), t);
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0.0001, t); bg.gain.linearRampToValueAtTime(0.84, t + 0.006); bg.gain.exponentialRampToValueAtTime(0.0001, t + dur * 1.1);
      const tg = ctx.createGain();
      tg.gain.setValueAtTime(0.0001, t); tg.gain.linearRampToValueAtTime(0.24, t + 0.004); tg.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.24);
      body.connect(bg); bg.connect(filter);
      tine.connect(tg); tg.connect(filter);
      body.start(t); tine.start(t);
      body.stop(t + dur * 1.15); tine.stop(t + dur * 0.28);
      break;
    }

    case 'MARIMBA': {
      const mDur = Math.min(1.4, dur * 0.72);
      const o1 = ctx.createOscillator(); o1.type = 'sine'; o1.frequency.setValueAtTime(freq, t);
      const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.setValueAtTime(clamp(freq * 4, 80, 11000), t);
      const g1 = ctx.createGain();
      g1.gain.setValueAtTime(0.0001, t); g1.gain.linearRampToValueAtTime(0.88, t + 0.004); g1.gain.exponentialRampToValueAtTime(0.0001, t + mDur);
      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.32, t); g2.gain.exponentialRampToValueAtTime(0.0001, t + mDur * 0.24);
      o1.connect(g1); g1.connect(filter);
      o2.connect(g2); g2.connect(filter);
      o1.start(t); o2.start(t);
      o1.stop(t + mDur + 0.03); o2.stop(t + mDur * 0.28);
      break;
    }

    case 'KALIMBA': {
      const kDur = Math.min(1.5, dur * 0.85);
      const o1 = ctx.createOscillator(); o1.type = 'sine'; o1.frequency.setValueAtTime(freq, t);
      const o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.setValueAtTime(clamp(freq * 2.94, 80, 11000), t);
      const g1 = ctx.createGain();
      g1.gain.setValueAtTime(0.0001, t); g1.gain.linearRampToValueAtTime(0.84, t + 0.003); g1.gain.exponentialRampToValueAtTime(0.0001, t + kDur);
      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.28, t); g2.gain.exponentialRampToValueAtTime(0.0001, t + kDur * 0.18);
      o1.connect(g1); g1.connect(filter);
      o2.connect(g2); g2.connect(filter);
      o1.start(t); o2.start(t);
      o1.stop(t + kDur + 0.03); o2.stop(t + kDur * 0.22);
      break;
    }

    case 'BELL': {
      const bDur = dur * 1.25;
      const ratios = [1, 2.756, 5.404];
      const amps = [0.68, 0.30, 0.12];
      for (let i = 0; i < ratios.length; i++) {
        const osc = ctx.createOscillator(); osc.type = 'sine';
        osc.frequency.setValueAtTime(clamp(freq * ratios[i], 80, 12000), t);
        const d = bDur * Math.pow(0.55, i);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(amps[i], t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
        osc.connect(g); g.connect(filter);
        osc.start(t); osc.stop(t + d + 0.03);
      }
      break;
    }

    case 'FLUTE': {
      const fDur = Math.max(0.24, dur * 0.92);
      const osc = ctx.createOscillator(); osc.type = 'sine'; osc.frequency.setValueAtTime(freq, t);
      const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.setValueAtTime(5.4, t);
      const lg = ctx.createGain(); lg.gain.setValueAtTime(freq * 0.012, t);
      lfo.connect(lg); lg.connect(osc.frequency);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.76, t + Math.min(0.065, fDur * 0.25));
      g.gain.setValueAtTime(0.68, t + fDur * 0.72);
      g.gain.exponentialRampToValueAtTime(0.0001, t + fDur);
      osc.connect(g); g.connect(filter);
      osc.start(t); lfo.start(t);
      osc.stop(t + fDur + 0.04); lfo.stop(t + fDur + 0.04);

      const nSrc = ctx.createBufferSource(); nSrc.buffer = getNoiseBuf(ctx);
      const nBp = ctx.createBiquadFilter(); nBp.type = 'bandpass'; nBp.frequency.setValueAtTime(clamp(freq * 2.1, 600, 5000), t); nBp.Q.setValueAtTime(3.2, t);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, t); ng.gain.linearRampToValueAtTime(0.11, t + 0.04); ng.gain.exponentialRampToValueAtTime(0.0001, t + fDur * 0.75);
      nSrc.connect(nBp); nBp.connect(ng); ng.connect(filter);
      nSrc.start(t); nSrc.stop(t + fDur);
      break;
    }

    case 'ORGAN': {
      const oDur = Math.max(0.26, dur * 0.94);
      const drawbars = [[1, 0.50], [2, 0.30], [3, 0.16], [4, 0.12]];
      for (const [r, a] of drawbars) {
        const osc = ctx.createOscillator(); osc.type = 'sine';
        osc.frequency.setValueAtTime(clamp(freq * r, 40, 11000), t);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(a, t + 0.018);
        g.gain.setValueAtTime(a * 0.9, t + oDur * 0.8);
        g.gain.exponentialRampToValueAtTime(0.0001, t + oDur);
        osc.connect(g); g.connect(filter);
        osc.start(t); osc.stop(t + oDur + 0.03);
      }
      break;
    }

    case 'SYNTH': {
      const sDur = dur * 0.98;
      const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.setValueAtTime(freq * 0.996, t);
      const o2 = ctx.createOscillator(); o2.type = 'sawtooth'; o2.frequency.setValueAtTime(freq * 1.004, t);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
      lp.frequency.setValueAtTime(clamp(freq * 5.2, 480, 7200), t);
      lp.frequency.exponentialRampToValueAtTime(clamp(freq * 1.8, 260, 2800), t + sDur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.42, t + 0.025);
      g.gain.setValueAtTime(0.34, t + sDur * 0.72);
      g.gain.exponentialRampToValueAtTime(0.0001, t + sDur);
      o1.connect(lp); o2.connect(lp); lp.connect(g); g.connect(filter);
      o1.start(t); o2.start(t);
      o1.stop(t + sDur + 0.04); o2.stop(t + sDur + 0.04);
      break;
    }

    case 'BASS': {
      const bDur = Math.min(1.8, dur * 0.88);
      const o1 = ctx.createOscillator(); o1.type = 'triangle'; o1.frequency.setValueAtTime(freq, t);
      const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.setValueAtTime(freq * 0.5, t);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
      lp.frequency.setValueAtTime(clamp(freq * 4.5, 280, 2200), t);
      lp.frequency.exponentialRampToValueAtTime(clamp(freq * 1.6, 140, 900), t + bDur * 0.65);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.82, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + bDur);
      o1.connect(lp); o2.connect(lp); lp.connect(g); g.connect(filter);
      o1.start(t); o2.start(t);
      o1.stop(t + bDur + 0.03); o2.stop(t + bDur + 0.03);
      break;
    }

    case 'CHIP': {
      const cDur = Math.min(1.6, dur * 0.9);
      const osc = ctx.createOscillator(); osc.type = 'square'; osc.frequency.setValueAtTime(freq, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.42, t + 0.004);
      g.gain.setValueAtTime(0.36, t + cDur * 0.78);
      g.gain.exponentialRampToValueAtTime(0.0001, t + cDur);
      osc.connect(g); g.connect(filter);
      osc.start(t); osc.stop(t + cDur + 0.02);
      break;
    }

    default:
      break;
  }
}

/* =========================================================================
   LOOKAHEAD WEB AUDIO STEP-SEQUENCER ENGINE (PLAYS 1-4 BAR SONGS SMOOTHLY)
   Supports stretched notes ([step, midi, len]), channel mute/solo, & PAT loop!
   ========================================================================= */
export function createMusicSequencer(getAudioNodes) {
  let playing = false;
  let trackOpts = null;
  let trackId = null;
  let curStep = 0;
  let nextStepTime = 0;
  let timerId = null;
  let onStepCb = null;
  let mutedChannels = { melody: false, harmony: false, bass: false, drums: false };
  let loopBarIdx = null; // null = full song, 0..3 = loop that 16-step bar

  function scheduleStep(stepIdx, when, ctx, dryDest, reverbDest) {
    if (!trackOpts) return;
    const o = trackOpts;
    const vol = clamp(o.volume || 0.8, 0.15, 1.0);
    const cv = o.chanVols || { melody: 1, harmony: 1, bass: 1, drums: 1 };
    const rev = clamp(o.reverb ?? 0.35, 0, 1.0);
    const stepDur = (60 / clamp(o.bpm || 104, 60, 180)) * 0.25;

    if (!mutedChannels.melody) {
      for (let i = 0; i < o.melody.length; i++) {
        const n = o.melody[i];
        if (n[0] === stepIdx) {
          const len = Math.max(1, n[2] || 1);
          synthPlayInstrumentNote(ctx, dryDest, reverbDest, o.melodyVoice, n[1], {
            holdSec: clamp(stepDur * len * 1.18, 0.22, 3.0),
            brightness: 0.76,
            reverb: rev,
            volume: clamp(vol * 0.85 * (cv.melody ?? 1), 0.05, 1.0)
          }, when);
        }
      }
    }
    if (!mutedChannels.harmony && Array.isArray(o.harmony)) {
      for (let i = 0; i < o.harmony.length; i++) {
        const n = o.harmony[i];
        if (n[0] === stepIdx) {
          const len = Math.max(1, n[2] || 1);
          synthPlayInstrumentNote(ctx, dryDest, reverbDest, o.harmonyVoice, n[1], {
            holdSec: clamp(stepDur * len * 1.25, 0.26, 3.2),
            brightness: 0.68,
            reverb: clamp(rev * 1.05, 0, 1),
            volume: clamp(vol * 0.66 * (cv.harmony ?? 1), 0.05, 1.0)
          }, when);
        }
      }
    }
    if (!mutedChannels.bass) {
      for (let i = 0; i < o.bass.length; i++) {
        const n = o.bass[i];
        if (n[0] === stepIdx) {
          const len = Math.max(1, n[2] || 1);
          synthPlayInstrumentNote(ctx, dryDest, reverbDest, o.bassVoice, n[1], {
            holdSec: clamp(stepDur * len * 1.22, 0.26, 3.0),
            brightness: 0.62,
            reverb: rev * 0.85,
            volume: clamp(vol * 0.78 * (cv.bass ?? 1), 0.05, 1.0)
          }, when);
        }
      }
    }
    if (!mutedChannels.drums) {
      for (let i = 0; i < o.drums.length; i++) {
        if (o.drums[i][0] === stepIdx) {
          synthPlayDrumHit(ctx, dryDest, reverbDest, o.drums[i][1], when, clamp(vol * 0.88 * (cv.drums ?? 1), 0.05, 1.0), rev * 0.55);
        }
      }
    }
  }

  function getLoopBounds() {
    const total = trackOpts ? (trackOpts.steps || 16) : 16;
    if (loopBarIdx !== null && loopBarIdx >= 0 && loopBarIdx * 16 < total) {
      const start = loopBarIdx * 16;
      return { start, end: Math.min(total, start + 16) };
    }
    return { start: 0, end: total };
  }

  function tick() {
    if (!playing || !trackOpts) return;
    const nodes = getAudioNodes();
    if (!nodes || !nodes.ctx || !nodes.dryDest) return;
    const { ctx, dryDest, reverbDest } = nodes;
    const now = ctx.currentTime;
    const lookahead = 0.11;
    // Prevent deafening catch-up note bursts after tab backgrounding or laptop sleep!
    if (now - nextStepTime > 0.35) {
      nextStepTime = now + 0.02;
    }

    while (nextStepTime < now + lookahead) {
      const { start, end } = getLoopBounds();
      if (curStep < start || curStep >= end) curStep = start;
      const stepIdx = curStep;
      const baseStepDur = (60 / clamp(trackOpts.bpm || 104, 60, 180)) * 0.25;
      const swing = clamp(trackOpts.swing || 0, 0, 0.35);
      const swingOff = (stepIdx % 2 === 1) ? (baseStepDur * swing) : 0;
      scheduleStep(stepIdx, nextStepTime + swingOff, ctx, dryDest, reverbDest);
      if (onStepCb) onStepCb(stepIdx);
      nextStepTime += baseStepDur;
      curStep = stepIdx + 1;
      if (curStep >= end) curStep = start;
    }
  }

  return {
    start(rawOpts, id = null, onStep = null, playConfig = null) {
      this.stop();
      const nodes = getAudioNodes();
      if (!nodes || !nodes.ctx) return false;
      trackOpts = sanitizeMusicOpts(rawOpts);
      trackId = id;
      onStepCb = onStep;
      mutedChannels = (playConfig && playConfig.muted)
        ? { ...playConfig.muted }
        : { melody: false, harmony: false, bass: false, drums: false };
      loopBarIdx = (playConfig && Number.isInteger(playConfig.loopBarIdx)) ? playConfig.loopBarIdx : null;
      const { start } = getLoopBounds();
      curStep = start;
      nextStepTime = nodes.ctx.currentTime + 0.03;
      playing = true;
      tick();
      timerId = setInterval(tick, 28);
      return true;
    },
    updateOpts(rawOpts, playConfig = null) {
      if (!playing) return;
      trackOpts = sanitizeMusicOpts(rawOpts);
      if (playConfig && playConfig.muted) mutedChannels = { ...playConfig.muted };
      if (playConfig && playConfig.loopBarIdx !== undefined) {
        loopBarIdx = Number.isInteger(playConfig.loopBarIdx) ? playConfig.loopBarIdx : null;
      }
    },
    stop() {
      playing = false;
      trackId = null;
      mutedChannels = { melody: false, harmony: false, bass: false, drums: false };
      loopBarIdx = null;
      if (timerId) {
        clearInterval(timerId);
        timerId = null;
      }
      if (onStepCb) onStepCb(-1);
      onStepCb = null;
    },
    isPlaying() { return playing; },
    getTrackId() { return playing ? trackId : null; },
    getCurrentStep() { return playing ? curStep : -1; }
  };
}

/* =========================================================================
   OFFLINE STEREO 16-BIT PCM .WAV RENDERER (EXACT TOYBOX SYNTH & ROOM REVERB)
   ========================================================================= */
function encodeAudioBufferToWavBlob(audioBuf) {
  const numCh = Math.min(2, audioBuf.numberOfChannels || 1);
  const sampleRate = audioBuf.sampleRate || 44100;
  const numFrames = audioBuf.length;
  const ch0 = audioBuf.getChannelData(0);
  const ch1 = numCh > 1 ? audioBuf.getChannelData(1) : ch0;

  let peak = 0;
  for (let i = 0; i < numFrames; i++) {
    const a = Math.abs(ch0[i]);
    const b = Math.abs(ch1[i]);
    if (a > peak) peak = a;
    if (b > peak) peak = b;
  }
  const norm = peak > 0.94 ? (0.94 / peak) : 1;

  const dataBytes = numFrames * numCh * 2;
  const ab = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(ab);
  const writeStr = (off, s) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numCh, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numCh * 2, true);
  view.setUint16(32, numCh * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  let pos = 44;
  for (let i = 0; i < numFrames; i++) {
    const s0 = clamp(ch0[i] * norm, -1, 1);
    view.setInt16(pos, s0 < 0 ? Math.round(s0 * 0x8000) : Math.round(s0 * 0x7fff), true);
    pos += 2;
    if (numCh > 1) {
      const s1 = clamp(ch1[i] * norm, -1, 1);
      view.setInt16(pos, s1 < 0 ? Math.round(s1 * 0x8000) : Math.round(s1 * 0x7fff), true);
      pos += 2;
    }
  }
  return new Blob([ab], { type: 'audio/wav' });
}

export async function renderMusicToWavBlob(rawOpts, loops = 2, playConfig = null) {
  const OffCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!OffCtx) throw new Error('OfflineAudioContext unavailable');

  const o = sanitizeMusicOpts(rawOpts);
  const muted = (playConfig && playConfig.muted) || { melody: false, harmony: false, bass: false, drums: false };
  const stepDur = (60 / clamp(o.bpm || 104, 60, 180)) * 0.25;
  const swing = clamp(o.swing || 0, 0, 0.35);
  const vol = clamp(o.volume || 0.8, 0.15, 1.0);
  const cv = o.chanVols || { melody: 1, harmony: 1, bass: 1, drums: 1 };
  const rev = clamp(o.reverb ?? 0.35, 0, 1.0);
  const safeLoops = clamp(Math.round(loops) || 2, 1, 4);
  const totalSteps = o.steps * safeLoops;
  const tailSec = 1.9;
  const totalSec = 0.04 + totalSteps * stepDur + tailSec;
  const sr = 44100;

  const offCtx = new OffCtx(2, Math.ceil(totalSec * sr), sr);
  const master = offCtx.createGain();
  master.gain.setValueAtTime(0.92, 0);

  const comp = offCtx.createDynamicsCompressor();
  comp.threshold.setValueAtTime(-10, 0);
  comp.ratio.setValueAtTime(3.2, 0);
  comp.connect(master);
  master.connect(offCtx.destination);

  const dryBus = offCtx.createGain();
  dryBus.gain.setValueAtTime(1.0, 0);
  dryBus.connect(comp);

  // Synthesize stereo studio reverb impulse matching live room sound
  const irLen = Math.floor(sr * 1.45);
  const irBuf = offCtx.createBuffer(2, irLen, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = irBuf.getChannelData(ch);
    for (let i = 0; i < irLen; i++) {
      const env = Math.pow(1 - i / irLen, 2.7);
      d[i] = (Math.random() * 2 - 1) * env * 0.45;
    }
  }
  const conv = offCtx.createConvolver();
  conv.buffer = irBuf;
  const revLp = offCtx.createBiquadFilter();
  revLp.type = 'lowpass';
  revLp.frequency.setValueAtTime(4200, 0);
  const revOut = offCtx.createGain();
  revOut.gain.setValueAtTime(0.52, 0);
  conv.connect(revLp);
  revLp.connect(revOut);
  revOut.connect(comp);

  for (let lp = 0; lp < safeLoops; lp++) {
    const loopBaseT = 0.04 + lp * o.steps * stepDur;
    for (let stepIdx = 0; stepIdx < o.steps; stepIdx++) {
      const swingOff = (stepIdx % 2 === 1) ? (stepDur * swing) : 0;
      const when = loopBaseT + stepIdx * stepDur + swingOff;
      if (!muted.melody) {
        for (let i = 0; i < o.melody.length; i++) {
          const n = o.melody[i];
          if (n[0] === stepIdx) {
            const len = Math.max(1, n[2] || 1);
            synthPlayInstrumentNote(offCtx, dryBus, conv, o.melodyVoice, n[1], {
              holdSec: clamp(stepDur * len * 1.18, 0.22, 3.0),
              brightness: 0.76,
              reverb: rev,
              volume: clamp(vol * 0.85 * (cv.melody ?? 1), 0.05, 1.0)
            }, when);
          }
        }
      }
      if (!muted.harmony && Array.isArray(o.harmony)) {
        for (let i = 0; i < o.harmony.length; i++) {
          const n = o.harmony[i];
          if (n[0] === stepIdx) {
            const len = Math.max(1, n[2] || 1);
            synthPlayInstrumentNote(offCtx, dryBus, conv, o.harmonyVoice, n[1], {
              holdSec: clamp(stepDur * len * 1.25, 0.26, 3.2),
              brightness: 0.68,
              reverb: clamp(rev * 1.05, 0, 1),
              volume: clamp(vol * 0.66 * (cv.harmony ?? 1), 0.05, 1.0)
            }, when);
          }
        }
      }
      if (!muted.bass) {
        for (let i = 0; i < o.bass.length; i++) {
          const n = o.bass[i];
          if (n[0] === stepIdx) {
            const len = Math.max(1, n[2] || 1);
            synthPlayInstrumentNote(offCtx, dryBus, conv, o.bassVoice, n[1], {
              holdSec: clamp(stepDur * len * 1.22, 0.26, 3.0),
              brightness: 0.62,
              reverb: rev * 0.85,
              volume: clamp(vol * 0.78 * (cv.bass ?? 1), 0.05, 1.0)
            }, when);
          }
        }
      }
      if (!muted.drums) {
        for (let i = 0; i < o.drums.length; i++) {
          if (o.drums[i][0] === stepIdx) {
            synthPlayDrumHit(offCtx, dryBus, conv, o.drums[i][1], when, clamp(vol * 0.88 * (cv.drums ?? 1), 0.05, 1.0), rev * 0.55);
          }
        }
      }
    }
  }

  const rendered = await offCtx.startRendering();
  return encodeAudioBufferToWavBlob(rendered);
}
