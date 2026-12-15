import { sessionGuard } from './storage.js';
import { createMusicSequencer, synthPlayDrumHit, synthPlayInstrumentNote } from './musicSynth.js';
import { SOUND_PRESETS, synthPlayCustomSound } from './soundSynth.js';
import { updateAudioUI } from './ui/topbar.js';
import { clamp } from './utils.js';

/* =========================================================================
   IMMERSIVE SOUND ENGINE (TACTILE ACOUSTIC/FOLEY WEB AUDIO + AMBIENT MUSIC)
   Dual-bus stereo studio & hall reverbs, warm tape echo, wooden-marimba &
   felt-key synthesis, expressive foley SFX, and local MP3 ambient music
   alongside the built-in "TOYBOX DRIFT" generative ambient soundtrack.
   ========================================================================= */
export const AMBIENT_TRACKS = {
  synth: { id: 'synth', src: null, label: 'TOYBOX DRIFT' },
  astroneer: { id: 'astroneer', src: 'astroneer.mp3', label: 'STARLIGHT ORBIT' }
};

const LEGACY_TRACK_IDS = {
  yt_astroneer: 'astroneer'
};

function resolveTrackId(trackId) {
  if (!trackId) return null;
  const mapped = LEGACY_TRACK_IDS[trackId] || trackId;
  return AMBIENT_TRACKS[mapped] ? mapped : null;
}

export const SFX = (() => {
  let ctx = null;
  let masterComp = null;
  let masterTone = null;
  let sfxGain = null;
  let musicGain = null;
  let areaBgmGain = null;
  let sfxReverb = null;
  let sfxReverbGain = null;
  let musicReverb = null;
  let musicReverbGain = null;
  let areaBgmReverb = null;
  let areaBgmReverbGain = null;
  let hubBusGain = null;
  let hubHallReverb = null;
  let hubHallReverbGain = null;
  let hubDelayIn = null;
  let musicDelayL = null;
  let musicDelayR = null;
  let musicDelayIn = null;
  let customMusicDuck = false;
  let activeCustomTrackId = '';
  let whiteBuf = null;
  let pinkBuf = null;
  let unlocked = false;
  let musicBooted = false;
  let musicAllowed = false;
  let autoUnlockBound = false;
  let hasStereoPanner = false;

  const cfg = {
    sfxVol: 0.85,
    musicVol: 0.16,
    sfxMuted: false,
    musicMuted: false,
    musicEnabled: true,
    trackId: 'synth',
    userPickedTrack: false
  };

  const throttle = {
    crunch: 0,
    crumbleShake: 0,
    crumbleBreak: 0,
    crumbleReform: 0,
    place: 0,
    step: 0,
    btn: 0,
    err: -1000,
    swim: 0,
    splash: 0
  };

  let stepFootToggle = 0;

  // Built-in Chill Multi-Movement Generative Soundtrack ("TOYBOX DRIFT")
  // 76 BPM, 56-bar cohesive song arc (~3m per pass, evolving instrumentation):
  // breathing pad, round warm bass, rolled felt Rhodes, ONE clear singable
  // lead at a time (kalimba, soft marimba, or airy flute), and whisper-soft pulse.
  const synthState = {
    active: false,
    timer: null,
    barIdx: 0,
    nextBarTime: 0,
    sectionName: 'WARM HORIZON',
    padOscs: [],
    padGain: null,
    padFilter: null,
    padLfo: null,
    padLfoGain: null
  };

  // Dedicated Grand Orchestral-Acoustic Hub Sanctuary Soundtrack ("ASTRAL SANCTUARY")
  // 72 BPM in warm F Major / F Lydian, 56-bar 7-movement symphonic arc (~3m07s full journey):
  // Concert Felt Grand Piano, shimmering Concert Harp arpeggios, velvety 4-voice String &
  // Ethereal Choir ensemble, expressive Breathy Sanctuary Flute, resonant Bowed Cello bass,
  // and sparkling Celesta starlight chimes inside a lush 2.8s Cathedral Hall reverb.
  const hubState = {
    active: false,
    trackId: '',
    timer: null,
    barIdx: 0,
    nextBarTime: 0,
    sectionName: 'DAWN AT THE GATES',
    padOscs: [],
    padGain: null,
    padFilter: null,
    padFormant: null,
    padLfo: null,
    padLfoGain: null
  };

  // Local MP3 / HTML5 Audio ambient track controller with automatic synth fallback
  const fileState = {
    audio: null,
    currentSrc: null,
    playing: false,
    loading: false,
    failed: false,
    pendingGesture: false,
    playRequestId: 0,
    fadeTimer: null
  };

  function notifyUI() {
    if (typeof updateAudioUI === 'function') updateAudioUI();
  }

  function buildImpulseResponse(durationSec, decayPow, darkStart, darkEnd, preDelaySec = 0) {
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * durationSec);
    const preSamples = Math.floor(sr * preDelaySec);
    const buf = ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let lp = 0;
      let lp2 = 0;
      for (let i = 0; i < len; i++) {
        if (i < preSamples) {
          data[i] = 0;
          continue;
        }
        const t = (i - preSamples) / Math.max(1, len - preSamples);
        const fadeIn = i - preSamples < 320 ? (i - preSamples) / 320 : 1;
        const env = Math.pow(1 - t, decayPow) * fadeIn;
        const n = Math.random() * 2 - 1;
        const alpha = darkEnd + (1 - t) * (darkStart - darkEnd);
        lp += (n - lp) * alpha;
        lp2 += (lp - lp2) * (alpha * 0.85);
        data[i] = lp2 * env * 0.55;
      }
    }
    return buf;
  }

  function ensureContext() {
    if (ctx) {
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      return ctx;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    ctx = new AudioCtx();
    hasStereoPanner = typeof ctx.createStereoPanner === 'function';
    ctx.addEventListener('statechange', () => {
      if (!ctx || ctx.state !== 'running') return;
      if (typeof sessionGuard !== 'undefined' && sessionGuard.isLocked()) return;
      const wasUnlocked = unlocked;
      unlocked = true;
      detachAutoUnlockListeners();
      syncGains();
      if (musicAllowed && cfg.musicEnabled && !musicBooted) {
        musicBooted = true;
        startMusic();
      } else if (!wasUnlocked) {
        notifyUI();
      }
    });

    // Gentle warm studio high-shelf tame + transparent dynamics compressor
    masterTone = ctx.createBiquadFilter();
    masterTone.type = 'highshelf';
    masterTone.frequency.value = 5400;
    masterTone.gain.value = -2.8;

    masterComp = ctx.createDynamicsCompressor();
    // Transparent safety limiter (engages only on stacked loud peaks > -6 dB)
    // so ambient music or earlier SFX never pump/duck UI button clicks!
    masterComp.threshold.value = -6;
    masterComp.knee.value = 6;
    masterComp.ratio.value = 6;
    masterComp.attack.value = 0.003;
    masterComp.release.value = 0.08;

    masterTone.connect(masterComp);
    masterComp.connect(ctx.destination);

    // Separate SFX & Music buses so muting SFX never kills Music reverb/echo
    sfxGain = ctx.createGain();
    sfxGain.gain.value = cfg.sfxMuted ? 0 : cfg.sfxVol;
    sfxGain.connect(masterTone);

    musicGain = ctx.createGain();
    musicGain.gain.value = (cfg.musicMuted || !cfg.musicEnabled) ? 0 : cfg.musicVol;
    musicGain.connect(masterTone);

    areaBgmGain = ctx.createGain();
    areaBgmGain.gain.value = (cfg.musicMuted || !cfg.musicEnabled) ? 0 : clamp(cfg.musicVol * 2.1, 0, 1.0);
    areaBgmGain.connect(masterTone);

    // Tight warm wooden-room reverb for tactile SFX foley (0.68s)
    sfxReverb = ctx.createConvolver();
    sfxReverb.buffer = buildImpulseResponse(0.68, 2.7, 0.34, 0.12, 0.006);
    sfxReverbGain = ctx.createGain();
    sfxReverbGain.gain.value = 0.28;
    sfxReverb.connect(sfxReverbGain);
    sfxReverbGain.connect(sfxGain);

    // Lush 2.5s warm stereo hall reverb dedicated to TOYBOX DRIFT music
    musicReverb = ctx.createConvolver();
    musicReverb.buffer = buildImpulseResponse(2.5, 2.35, 0.26, 0.07, 0.018);
    musicReverbGain = ctx.createGain();
    musicReverbGain.gain.value = 0.46;
    musicReverb.connect(musicReverbGain);
    musicReverbGain.connect(musicGain);

    // Warm studio hall reverb dedicated to Area BGM
    areaBgmReverb = ctx.createConvolver();
    areaBgmReverb.buffer = buildImpulseResponse(1.85, 2.5, 0.3, 0.09, 0.012);
    areaBgmReverbGain = ctx.createGain();
    areaBgmReverbGain.gain.value = 0.42;
    areaBgmReverb.connect(areaBgmReverbGain);
    areaBgmReverbGain.connect(areaBgmGain);

    // Lush 2.8s Cathedral Hall Reverb & silky stereo shimmer echo dedicated to Hub Sanctuary ("ASTRAL SANCTUARY")
    hubBusGain = ctx.createGain();
    hubBusGain.gain.value = 0.56;
    hubBusGain.connect(areaBgmGain);

    hubHallReverb = ctx.createConvolver();
    hubHallReverb.buffer = buildImpulseResponse(2.85, 2.2, 0.27, 0.055, 0.020);
    hubHallReverbGain = ctx.createGain();
    hubHallReverbGain.gain.value = 0.54;
    hubHallReverb.connect(hubHallReverbGain);
    hubHallReverbGain.connect(hubBusGain);

    hubDelayIn = ctx.createGain();
    hubDelayIn.gain.value = 0.20;
    const hubDelayTone = ctx.createBiquadFilter();
    hubDelayTone.type = 'lowpass';
    hubDelayTone.frequency.value = 2150;
    const hDelayL = ctx.createDelay(1.2);
    const hDelayR = ctx.createDelay(1.2);
    hDelayL.delayTime.value = (60 / 72) * 0.5;  // graceful 8th
    hDelayR.delayTime.value = (60 / 72) * 0.75; // dotted-8th
    const hFbL = ctx.createGain();
    const hFbR = ctx.createGain();
    hFbL.gain.value = 0.26;
    hFbR.gain.value = 0.24;
    const hOutL = hasStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
    const hOutR = hasStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
    if (hasStereoPanner) {
      hOutL.pan.value = -0.58;
      hOutR.pan.value = 0.58;
    }
    hubDelayIn.connect(hubDelayTone);
    hubDelayTone.connect(hDelayL);
    hubDelayTone.connect(hDelayR);
    hDelayL.connect(hFbL);
    hFbL.connect(hDelayR);
    hDelayR.connect(hFbR);
    hFbR.connect(hDelayL);
    hDelayL.connect(hOutL);
    hDelayR.connect(hOutR);
    hOutL.connect(hubBusGain);
    hOutR.connect(hubBusGain);
    hOutL.connect(hubHallReverb);
    hOutR.connect(hubHallReverb);

    // Tempo-synced warm stereo ping-pong tape echo (76 BPM -> 8th = 0.395s, dotted-8th = 0.592s)
    musicDelayIn = ctx.createGain();
    musicDelayIn.gain.value = 0.22;
    const delayTone = ctx.createBiquadFilter();
    delayTone.type = 'lowpass';
    delayTone.frequency.value = 1800;
    musicDelayL = ctx.createDelay(1.0);
    musicDelayR = ctx.createDelay(1.0);
    musicDelayL.delayTime.value = (60 / 76) * 0.5;
    musicDelayR.delayTime.value = (60 / 76) * 0.75;
    const fbL = ctx.createGain();
    const fbR = ctx.createGain();
    fbL.gain.value = 0.28;
    fbR.gain.value = 0.26;
    const outL = hasStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
    const outR = hasStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
    if (hasStereoPanner) {
      outL.pan.value = -0.52;
      outR.pan.value = 0.52;
    }

    musicDelayIn.connect(delayTone);
    delayTone.connect(musicDelayL);
    delayTone.connect(musicDelayR);
    musicDelayL.connect(fbL);
    fbL.connect(musicDelayR);
    musicDelayR.connect(fbR);
    fbR.connect(musicDelayL);
    musicDelayL.connect(outL);
    musicDelayR.connect(outR);
    outL.connect(musicGain);
    outR.connect(musicGain);
    outL.connect(musicReverb);
    outR.connect(musicReverb);

    // Pre-build 3-second seamless-loop White and Pink noise buffers for clickless foley & weather beds
    const bufLen = ctx.sampleRate * 3;
    whiteBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    pinkBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const wd = whiteBuf.getChannelData(0);
    const pd = pinkBuf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    const fadeLen = Math.min(2048, bufLen >> 3);
    const tail = new Float32Array(fadeLen);
    for (let i = 0; i < bufLen + fadeLen; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      const pVal = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
      if (i < bufLen) {
        wd[i] = w;
        pd[i] = pVal;
      } else {
        tail[i - bufLen] = pVal;
      }
    }
    // Crossfade tail smoothly into buffer start for clickless infinite weather looping
    for (let i = 0; i < fadeLen; i++) {
      const a = i / fadeLen;
      pd[i] = pd[i] * a + tail[i] * (1 - a);
    }
    // RMS-normalize the opening short-transient window of whiteBuf so ultra-short UI click
    // bursts hit the exact same crisp energy on every single press (zero random quiet pockets!)
    const clickWin = Math.min(2048, bufLen);
    let sqSum = 0;
    for (let i = 0; i < clickWin; i++) sqSum += wd[i] * wd[i];
    const rms = Math.sqrt(sqSum / Math.max(1, clickWin)) || 0.577;
    const normScale = 0.577 / rms;
    for (let i = 0; i < clickWin; i++) {
      wd[i] = clamp(wd[i] * normScale, -1, 1);
    }
    return ctx;
  }

  function rand(lo, hi) {
    return lo + Math.random() * (hi - lo);
  }

  function makeNoise(pink = true) {
    const src = ctx.createBufferSource();
    src.buffer = pink ? pinkBuf : whiteBuf;
    src.loop = true;
    return src;
  }

  function routeOut(node, targetBus, wetBus, wet = 0.15, pan = 0) {
    let out = node;
    if (hasStereoPanner && Math.abs(pan) > 0.01) {
      const p = ctx.createStereoPanner();
      p.pan.value = clamp(pan, -0.95, 0.95);
      node.connect(p);
      out = p;
    }
    out.connect(targetBus);
    if (wet > 0 && wetBus) {
      const g = ctx.createGain();
      g.gain.value = wet;
      out.connect(g);
      g.connect(wetBus);
    }
  }

  function sendOut(node, wet = 0.15, pan = 0) {
    routeOut(node, sfxGain, sfxReverb, wet, pan);
  }

  // Guarantee a hardware-safe render-quantum lookahead (~16ms, imperceptible to the ear)
  // so OS audio buffers (e.g. 10ms WASAPI) and frame jitter NEVER slice off the attack
  // peak of short UI clicks or foley transients (eliminates random quiet clicks!)
  function safeStartTime(startT) {
    const baseLat = Number.isFinite(ctx && ctx.baseLatency) ? ctx.baseLatency : 0.01;
    const lookahead = clamp(baseLat + 0.008, 0.016, 0.026);
    return Math.max(ctx.currentTime + lookahead, startT);
  }

  /* =====================================================================
     SHARED ACOUSTIC SYNTHESIS PRIMITIVES
     Physical-inspired wooden marimba, crystal bell, and shaped noise foley.
     ===================================================================== */
  function playFilteredNoise(pink, startT, dur, f0, f1, Q, vol, wet = 0.14, type = 'bandpass', pan = 0, attack = 0.008) {
    const st = safeStartTime(startT);
    const src = makeNoise(pink);
    const filt = ctx.createBiquadFilter();
    filt.type = type;
    filt.Q.value = Q;
    filt.frequency.setValueAtTime(Math.max(40, f0), st);
    if (Math.abs(f1 - f0) > 1) {
      filt.frequency.exponentialRampToValueAtTime(Math.max(40, f1), st + dur);
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, st);
    g.gain.linearRampToValueAtTime(vol, st + Math.min(attack, dur * 0.45));
    g.gain.exponentialRampToValueAtTime(0.0001, st + dur);
    src.connect(filt);
    filt.connect(g);
    sendOut(g, wet, pan);
    // Deterministic normalized opening slice for ultra-short transients (<35ms) prevents click-to-click jitter
    const offset = (!pink && dur < 0.035) ? 0 : rand(0.08, 1.4);
    src.start(st, offset, dur + 0.02);
  }

  /* Warm tactile wooden marimba / kalimba bar (fundamental + 2.756x woody overtone) */
  function playWoodBar(freq, startT, vol = 0.14, dur = 0.14, wet = 0.18, pan = 0, pitchDrop = 0.97) {
    const st = safeStartTime(startT);
    const o1 = ctx.createOscillator();
    o1.type = 'sine';
    o1.frequency.setValueAtTime(freq, st);
    if (pitchDrop !== 1) {
      o1.frequency.exponentialRampToValueAtTime(Math.max(40, freq * pitchDrop), st + Math.min(0.06, dur));
    }

    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.0001, st);
    g1.gain.linearRampToValueAtTime(vol, st + 0.003);
    g1.gain.exponentialRampToValueAtTime(0.0001, st + dur);
    o1.connect(g1);
    sendOut(g1, wet, pan);
    o1.start(st);
    o1.stop(st + dur + 0.02);

    // Classic marimba/woodblock 2.756x overtone strike (decays rapidly into warm wood body)
    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(Math.min(7200, freq * 2.756), st);
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, st);
    g2.gain.linearRampToValueAtTime(vol * 0.24, st + 0.002);
    g2.gain.exponentialRampToValueAtTime(0.0001, st + Math.min(0.036, dur * 0.35));
    o2.connect(g2);
    sendOut(g2, wet * 0.5, pan);
    o2.start(st);
    o2.stop(st + Math.min(0.045, dur * 0.4) + 0.01);
  }

  /* Soft crystalline music-box / celesta pluck with silky harmonic bloom */
  function playCrystalBell(freq, startT, vol = 0.11, dur = 0.42, wet = 0.42, pan = 0) {
    const st = safeStartTime(startT);
    const o1 = ctx.createOscillator();
    o1.type = 'sine';
    o1.frequency.setValueAtTime(freq, st);

    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(freq * 2.0, st);
    o2.detune.setValueAtTime(rand(-2, 2), st);

    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.0001, st);
    g1.gain.linearRampToValueAtTime(vol, st + 0.006);
    g1.gain.exponentialRampToValueAtTime(0.0001, st + dur);

    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, st);
    g2.gain.linearRampToValueAtTime(vol * 0.28, st + 0.004);
    g2.gain.exponentialRampToValueAtTime(0.0001, st + Math.min(0.14, dur * 0.42));

    o1.connect(g1);
    o2.connect(g2);
    g2.connect(g1);
    sendOut(g1, wet, pan);
    o1.start(st);
    o2.start(st);
    o1.stop(st + dur + 0.03);
    o2.stop(st + Math.min(0.16, dur * 0.45) + 0.02);
  }

  function cancelFileFade() {
    if (fileState.fadeTimer !== null) {
      clearInterval(fileState.fadeTimer);
      fileState.fadeTimer = null;
    }
  }

  function syncFileVolume(immediate = false) {
    const audio = fileState.audio;
    if (!audio) return;
    cancelFileFade();
    const muted = Boolean(cfg.musicMuted || !cfg.musicEnabled);
    const isFullArea = customMusicDuck && activeCustomTrackId.startsWith('__area_bgm_');
    const duckScale = customMusicDuck ? (isFullArea ? 0 : 0.14) : 1.0;
    const target = muted ? 0 : clamp(cfg.musicVol * duckScale, 0, 1);
    audio.muted = muted;
    if (immediate || !fileState.playing || muted) {
      audio.volume = target;
      return;
    }
    const startVol = Number.isFinite(audio.volume) ? audio.volume : 0;
    const diff = target - startVol;
    if (Math.abs(diff) < 0.005) {
      audio.volume = target;
      return;
    }
    const steps = 8;
    let step = 0;
    fileState.fadeTimer = setInterval(() => {
      step++;
      const t = step / steps;
      audio.volume = clamp(startVol + diff * t, 0, 1);
      if (step >= steps) {
        audio.volume = target;
        cancelFileFade();
      }
    }, 18);
  }

  function syncGains(immediateFile = false) {
    const now = ctx ? ctx.currentTime : 0;
    if (sfxGain && ctx) {
      sfxGain.gain.setTargetAtTime(cfg.sfxMuted ? 0 : cfg.sfxVol, now, 0.02);
    }
    const isFullArea = customMusicDuck && activeCustomTrackId.startsWith('__area_bgm_');
    const duckScale = customMusicDuck ? (isFullArea ? 0 : 0.14) : 1.0;
    if (musicGain && ctx) {
      const mTarget = (cfg.musicMuted || !cfg.musicEnabled) ? 0 : cfg.musicVol * duckScale;
      musicGain.gain.setTargetAtTime(mTarget, now, 0.08);
    }
    if (areaBgmGain && ctx) {
      const aTarget = (cfg.musicMuted || !cfg.musicEnabled) ? 0 : clamp(cfg.musicVol * 2.1, 0, 1.0);
      areaBgmGain.gain.setTargetAtTime(aTarget, now, 0.06);
    }
    syncFileVolume(immediateFile);
  }

  /* =====================================================================
     BUILT-IN CHILL & LIVELY MULTI-MOVEMENT SOUNDTRACK ("TOYBOX DRIFT")
     76 BPM, 56-bar cohesive song arc (~2m57s full form, with warm arrangement
     evolution across cycles = 8+ minutes without feeling random or repetitive).
     Warm ambient acoustic-electronic soundtrack design:
       - Cohesive D Major / B Minor / D Lydian tonal home (zero jarring jumps)
       - Strict "ONE singable lead at a time" rule (zero cluttered polyphony!)
       - Recurring memorable motifs with natural call-and-response breathing space
       - Warm felt Rhodes, round velvet bass, breathing analog pad, crystalline
         kalimba, soft rosewood marimba, airy toy flute & whisper-soft brush pulse
     ===================================================================== */
  const TOYBOX_BPM = 76;
  const TOYBOX_BEAT = 60 / TOYBOX_BPM; // ~0.7895s per beat (warm, gently buoyant!)
  const TOYBOX_BAR = TOYBOX_BEAT * 4;  // ~3.1579s per 4/4 bar

  function midiHz(m) {
    return 440 * Math.pow(2, (m - 69) / 12);
  }

  // 4 deeply cohesive 8-bar harmonic & melodic themes all in warm D Major / B Minor:
  // Each bar: { b: bass, w: gentle 2nd bass note (or 0), p: pad[3], k: rhodes[5] }
  // Melody bars: [[beatOffset, midiNote, durBeats, vel], ...] — lyrical, singable, with real rests!
  const TOYBOX_THEMES = {
    // Theme A: Warm Horizon (Signature catchy, cozy, gently buoyant main motif!)
    A: {
      chords: [
        { b: 38, w: 45, p: [54, 57, 64], k: [50, 57, 61, 64, 66] }, // Dmaj9
        { b: 43, w: 50, p: [55, 59, 66], k: [55, 59, 62, 66, 69] }, // Gmaj9
        { b: 47, w: 42, p: [54, 59, 61], k: [50, 57, 61, 62, 66] }, // Bm9
        { b: 45, w: 40, p: [52, 57, 64], k: [52, 55, 59, 62, 66] }, // A13sus4
        { b: 38, w: 45, p: [54, 57, 64], k: [50, 57, 61, 64, 66] }, // Dmaj9
        { b: 42, w: 49, p: [54, 57, 64], k: [54, 57, 61, 64, 69] }, // F#m11
        { b: 43, w: 47, p: [55, 59, 66], k: [55, 59, 62, 66, 69] }, // Gmaj9
        { b: 45, w: 0,  p: [52, 57, 62], k: [52, 57, 61, 62, 66] }  // A6/9sus (gentle resolve)
      ],
      // Memorable 8-bar main theme: clear 2-bar motif + tender answer, repeats with warm lift in bars 5-8
      melody: [
        [[0.5, 74, 1.1, 0.056], [1.5, 78, 1.1, 0.060], [2.5, 81, 1.6, 0.064]],                         // D5 - F#5 - A5 (signature hook!)
        [[0.5, 79, 1.0, 0.056], [1.5, 78, 1.0, 0.054], [2.5, 74, 1.7, 0.056]],                         // G5 - F#5 - D5 (warm answer)
        [[0.5, 76, 1.0, 0.054], [1.5, 74, 1.0, 0.052], [2.5, 71, 1.6, 0.054]],                         // E5 - D5 - B4
        [[1.0, 73, 1.3, 0.052], [2.5, 76, 1.5, 0.054]],                                                 // C#5 - E5 (calm breath)
        [[0.5, 74, 1.1, 0.056], [1.5, 78, 1.1, 0.060], [2.5, 81, 1.6, 0.064]],                         // D5 - F#5 - A5 (hook returns!)
        [[0.5, 81, 0.9, 0.060], [1.5, 78, 1.0, 0.056], [2.5, 76, 1.6, 0.056]],                         // A5 - F#5 - E5
        [[0.5, 74, 1.0, 0.056], [1.5, 76, 1.0, 0.056], [2.5, 78, 1.5, 0.060]],                         // D5 - E5 - F#5 (warm climb)
        [[0.5, 76, 1.8, 0.056], [2.5, 74, 1.6, 0.052]]                                                  // E5 -> D5 (peaceful landing)
      ]
    },

    // Theme B: High Clouds (Lyrical, uplifting Chorus — soaring long melodic arcs!)
    B: {
      chords: [
        { b: 43, w: 50, p: [55, 59, 66], k: [55, 59, 62, 66, 69] }, // Gmaj9
        { b: 45, w: 52, p: [57, 61, 66], k: [52, 57, 61, 64, 66] }, // A6/9
        { b: 42, w: 49, p: [54, 57, 64], k: [54, 57, 61, 64, 69] }, // F#m11
        { b: 47, w: 42, p: [54, 59, 62], k: [50, 57, 59, 62, 66] }, // Bm11
        { b: 40, w: 47, p: [52, 59, 66], k: [52, 55, 59, 62, 66] }, // Em9
        { b: 45, w: 49, p: [55, 61, 66], k: [55, 61, 64, 66, 69] }, // A13
        { b: 38, w: 45, p: [54, 57, 64], k: [50, 57, 61, 64, 66] }, // Dmaj9
        { b: 42, w: 45, p: [54, 57, 61], k: [54, 57, 61, 62, 69] }  // Dmaj7/F# (lifts smoothly)
      ],
      melody: [
        [[0.0, 81, 1.6, 0.058], [2.0, 83, 1.0, 0.058], [3.0, 86, 1.2, 0.062]],                         // A5 - B5 - D6 (soaring!)
        [[0.0, 81, 2.2, 0.058], [2.5, 78, 1.5, 0.054]],                                                 // A5 - F#5
        [[0.0, 76, 1.5, 0.056], [1.5, 78, 1.0, 0.056], [2.5, 81, 1.6, 0.058]],                         // E5 - F#5 - A5
        [[0.5, 74, 2.6, 0.056]],                                                                        // D5 (warm open hold)
        [[0.0, 79, 1.5, 0.058], [1.5, 78, 1.0, 0.054], [2.5, 76, 1.5, 0.054]],                         // G5 - F#5 - E5
        [[0.0, 78, 1.5, 0.056], [1.5, 81, 2.2, 0.060]],                                                 // F#5 - A5
        [[0.0, 86, 1.8, 0.062], [2.0, 81, 1.0, 0.056], [3.0, 78, 1.1, 0.054]],                         // D6 - A5 - F#5
        [[0.0, 76, 1.8, 0.054], [2.0, 78, 1.8, 0.056]]                                                  // E5 - F#5 (warm turn)
      ]
    },

    // Theme C: Golden Ridge (Reflective, cozy B-Minor / D-Major bridge with tender movement)
    C: {
      chords: [
        { b: 47, w: 42, p: [54, 59, 61], k: [50, 54, 57, 61, 66] }, // Bm9
        { b: 43, w: 47, p: [55, 59, 66], k: [55, 59, 62, 66, 69] }, // Gmaj9
        { b: 38, w: 45, p: [54, 57, 64], k: [50, 57, 61, 64, 66] }, // Dmaj9
        { b: 42, w: 49, p: [54, 57, 61], k: [54, 57, 61, 64, 69] }, // F#m11
        { b: 40, w: 47, p: [52, 59, 66], k: [52, 55, 59, 62, 66] }, // Em9
        { b: 42, w: 47, p: [54, 57, 64], k: [54, 57, 61, 64, 69] }, // F#m11
        { b: 43, w: 50, p: [55, 59, 66], k: [55, 59, 62, 66, 69] }, // Gmaj9
        { b: 45, w: 0,  p: [52, 57, 64], k: [52, 55, 59, 62, 66] }  // A13sus4
      ],
      melody: [
        [[0.5, 71, 1.4, 0.054], [2.0, 74, 1.0, 0.056], [3.0, 78, 1.1, 0.058]],                         // B4 - D5 - F#5
        [[0.5, 76, 1.5, 0.056], [2.25, 74, 1.6, 0.054]],                                                // E5 - D5
        [[0.5, 81, 1.4, 0.058], [2.0, 78, 1.0, 0.056], [3.0, 76, 1.1, 0.054]],                         // A5 - F#5 - E5
        [[0.5, 73, 2.5, 0.052]],                                                                        // C#5 (gentle sigh)
        [[0.5, 74, 1.2, 0.054], [1.75, 76, 1.0, 0.056], [2.75, 79, 1.3, 0.058]],                       // D5 - E5 - G5
        [[0.5, 78, 1.4, 0.056], [2.0, 76, 1.8, 0.054]],                                                 // F#5 - E5
        [[0.5, 74, 1.1, 0.054], [1.5, 78, 1.1, 0.058], [2.5, 81, 1.6, 0.060]],                         // D5 - F#5 - A5 (hints back to A!)
        [[0.5, 76, 2.6, 0.054]]                                                                         // E5 (smooth suspension)
      ]
    },

    // Theme D: Lantern Glow (Quiet, hushed D-Lydian interlude — pure cozy calm)
    D: {
      chords: [
        { b: 43, w: 0,  p: [55, 59, 66], k: [55, 59, 62, 66, 69] }, // Gmaj9
        { b: 42, w: 0,  p: [54, 57, 64], k: [54, 57, 61, 64, 69] }, // F#m11
        { b: 40, w: 0,  p: [52, 59, 66], k: [52, 55, 59, 62, 66] }, // Em9
        { b: 38, w: 0,  p: [54, 57, 64], k: [50, 57, 61, 64, 66] }, // Dmaj9
        { b: 47, w: 0,  p: [54, 59, 61], k: [50, 54, 57, 61, 66] }, // Bm9
        { b: 40, w: 0,  p: [52, 55, 62], k: [52, 55, 59, 62, 66] }, // Em9
        { b: 43, w: 45, p: [55, 59, 66], k: [55, 59, 62, 66, 69] }, // Gmaj9
        { b: 45, w: 0,  p: [52, 57, 64], k: [52, 55, 59, 62, 66] }  // A13sus4
      ],
      melody: [
        [[1.0, 78, 2.2, 0.050]],                                                                        // F#5
        [[1.0, 81, 2.2, 0.052]],                                                                        // A5
        [[0.75, 79, 1.5, 0.050], [2.5, 76, 1.6, 0.048]],                                               // G5 - E5
        [[1.0, 74, 2.6, 0.050]],                                                                        // D5
        [[1.0, 78, 1.6, 0.050], [2.75, 81, 1.4, 0.052]],                                               // F#5 - A5
        [[1.0, 76, 2.2, 0.048]],                                                                        // E5
        [[0.5, 78, 1.4, 0.052], [2.0, 81, 1.8, 0.054]],                                                // F#5 - A5
        [[1.0, 76, 2.4, 0.050]]                                                                         // E5 (opens softly into B!)
      ]
    }
  };

  // Cohesive 56-bar (7 x 8-bar) song form (~2m57s per full pass):
  // Every section features ONE clear lead instrument so the mix stays warm, spacious & chill!
  // lead: 'kalimba' | 'marimba' | 'flute'
  // pulse: 'none' | 'soft' | 'cozy'
  const TOYBOX_ARRANGEMENT = [
    { theme: 'A', name: 'WARM HORIZON',     lead: 'kalimba', pulse: 'none', rhodesEcho: false, padCutoff: 410 }, // Bars 0-7: Pure cozy Rhodes + signature kalimba theme
    { theme: 'A', name: 'SUNLIT DRIFT',     lead: 'marimba', pulse: 'cozy', rhodesEcho: true,  padCutoff: 480 }, // Bars 8-15: Theme blooms with soft pulse & warm marimba
    { theme: 'B', name: 'HIGH CLOUDS',      lead: 'flute',   pulse: 'cozy', rhodesEcho: true,  padCutoff: 560 }, // Bars 16-23: Soaring lyrical flute chorus
    { theme: 'C', name: 'GOLDEN RIDGE',     lead: 'kalimba', pulse: 'soft', rhodesEcho: true,  padCutoff: 450 }, // Bars 24-31: Reflective cozy B-minor bridge
    { theme: 'D', name: 'LANTERN GLOW',     lead: 'kalimba', pulse: 'none', rhodesEcho: false, padCutoff: 350 }, // Bars 32-39: Deep hushed breathing space
    { theme: 'B', name: 'STARLIGHT RETURN', lead: 'marimba', pulse: 'cozy', rhodesEcho: true,  padCutoff: 540 }, // Bars 40-47: Uplifting chorus returns on warm marimba
    { theme: 'A', name: 'HOMEWARD DRIFT',   lead: 'flute',   pulse: 'soft', rhodesEcho: true,  padCutoff: 440 }  // Bars 48-55: Signature theme returns softly on airy flute!
  ];

  function playRhodesKey(freq, startT, dur, peakGain, pan = 0) {
    if (!ctx || !musicGain) return;
    const body = ctx.createOscillator();
    body.type = 'sine';
    body.frequency.setValueAtTime(freq, startT);
    body.detune.setValueAtTime(rand(-2.5, 2.5), startT);

    const tine = ctx.createOscillator();
    tine.type = 'triangle';
    tine.frequency.setValueAtTime(freq * 2.0, startT);
    tine.detune.setValueAtTime(rand(-3, 3), startT);

    const tineGain = ctx.createGain();
    tineGain.gain.setValueAtTime(0.0001, startT);
    tineGain.gain.linearRampToValueAtTime(0.16, startT + 0.016);
    tineGain.gain.exponentialRampToValueAtTime(0.0001, startT + Math.min(0.85, dur * 0.36));

    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(1480, startT);
    filt.frequency.exponentialRampToValueAtTime(380, startT + dur);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startT);
    env.gain.linearRampToValueAtTime(peakGain, startT + 0.042);
    env.gain.exponentialRampToValueAtTime(peakGain * 0.44, startT + dur * 0.38);
    env.gain.exponentialRampToValueAtTime(0.0001, startT + dur);

    body.connect(filt);
    tine.connect(tineGain);
    tineGain.connect(filt);
    filt.connect(env);

    routeOut(env, musicGain, musicReverb, 0.50, pan);
    if (musicDelayIn) {
      const dSend = ctx.createGain();
      dSend.gain.value = 0.18;
      env.connect(dSend);
      dSend.connect(musicDelayIn);
    }

    body.start(startT);
    tine.start(startT);
    body.stop(startT + dur + 0.07);
    tine.stop(startT + Math.min(0.95, dur * 0.42) + 0.05);
  }

  function playToyboxMarimba(freq, startT, dur, peakGain, pan = 0) {
    if (!ctx || !musicGain) return;
    // Soft mellow felt-mallet marimba (warm wooden tone, never harsh or brittle)
    const o1 = ctx.createOscillator();
    o1.type = 'sine';
    o1.frequency.setValueAtTime(freq, startT);

    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(freq * 4.0, startT);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1950, startT);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startT);
    env.gain.linearRampToValueAtTime(peakGain, startT + 0.010);
    env.gain.exponentialRampToValueAtTime(peakGain * 0.30, startT + Math.min(0.38, dur * 0.45));
    env.gain.exponentialRampToValueAtTime(0.0001, startT + dur);

    const overG = ctx.createGain();
    overG.gain.setValueAtTime(0.0001, startT);
    overG.gain.linearRampToValueAtTime(peakGain * 0.14, startT + 0.006);
    overG.gain.exponentialRampToValueAtTime(0.0001, startT + 0.075);

    o1.connect(lp);
    o2.connect(overG);
    overG.connect(lp);
    lp.connect(env);

    routeOut(env, musicGain, musicReverb, 0.48, pan);
    if (musicDelayIn) {
      const dSend = ctx.createGain();
      dSend.gain.value = 0.30;
      env.connect(dSend);
      dSend.connect(musicDelayIn);
    }

    o1.start(startT);
    o2.start(startT);
    o1.stop(startT + dur + 0.06);
    o2.stop(startT + 0.10);
  }

  function playToyboxKalimba(freq, startT, dur, peakGain, pan = 0) {
    if (!ctx || !musicGain) return;
    const o1 = ctx.createOscillator();
    o1.type = 'sine';
    o1.frequency.setValueAtTime(freq, startT);

    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(freq * 3.0, startT);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startT);
    env.gain.linearRampToValueAtTime(peakGain, startT + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, startT + dur);

    const chimeG = ctx.createGain();
    chimeG.gain.setValueAtTime(0.0001, startT);
    chimeG.gain.linearRampToValueAtTime(peakGain * 0.18, startT + 0.006);
    chimeG.gain.exponentialRampToValueAtTime(0.0001, startT + 0.24);

    o1.connect(env);
    o2.connect(chimeG);
    chimeG.connect(env);

    routeOut(env, musicGain, musicReverb, 0.58, pan);
    if (musicDelayIn) {
      const dSend = ctx.createGain();
      dSend.gain.value = 0.38;
      env.connect(dSend);
      dSend.connect(musicDelayIn);
    }

    o1.start(startT);
    o2.start(startT);
    o1.stop(startT + dur + 0.06);
    o2.stop(startT + 0.28);
  }

  function playToyboxFlute(freq, startT, dur, peakGain, pan = 0) {
    if (!ctx || !musicGain) return;
    // Soft airy ocarina / toy flute with gentle delayed vibrato
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, startT);

    const vib = ctx.createOscillator();
    vib.type = 'sine';
    vib.frequency.setValueAtTime(4.6, startT);
    const vibG = ctx.createGain();
    vibG.gain.setValueAtTime(0.0001, startT);
    vibG.gain.linearRampToValueAtTime(freq * 0.0042, startT + Math.min(0.55, dur * 0.48));
    vib.connect(vibG);
    vibG.connect(osc.frequency);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1900, startT);

    const env = ctx.createGain();
    const atk = Math.min(0.28, dur * 0.30);
    const rel = Math.min(0.55, dur * 0.36);
    env.gain.setValueAtTime(0.0001, startT);
    env.gain.linearRampToValueAtTime(peakGain, startT + atk);
    env.gain.setValueAtTime(peakGain * 0.86, startT + Math.max(atk + 0.02, dur - rel));
    env.gain.exponentialRampToValueAtTime(0.0001, startT + dur);

    osc.connect(lp);
    lp.connect(env);
    routeOut(env, musicGain, musicReverb, 0.62, pan);
    if (musicDelayIn) {
      const dSend = ctx.createGain();
      dSend.gain.value = 0.24;
      env.connect(dSend);
      dSend.connect(musicDelayIn);
    }

    osc.start(startT);
    vib.start(startT);
    osc.stop(startT + dur + 0.06);
    vib.stop(startT + dur + 0.06);
  }

  function playToyboxBass(freq, startT, dur, peakGain) {
    if (!ctx || !musicGain) return;
    // Warm velvet sub-acoustic bass (gentle attack, rich low-passed body)
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(freq, startT);

    const o2 = ctx.createOscillator();
    o2.type = 'triangle';
    o2.frequency.setValueAtTime(freq * 2, startT);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(280, startT);
    lp.frequency.exponentialRampToValueAtTime(170, startT + Math.min(0.7, dur));

    const g2 = ctx.createGain();
    g2.gain.value = 0.14;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startT);
    env.gain.linearRampToValueAtTime(peakGain, startT + 0.065);
    env.gain.exponentialRampToValueAtTime(peakGain * 0.58, startT + Math.min(0.55, dur * 0.45));
    env.gain.exponentialRampToValueAtTime(0.0001, startT + dur);

    o.connect(lp);
    o2.connect(g2);
    g2.connect(lp);
    lp.connect(env);
    routeOut(env, musicGain, musicReverb, 0.18, 0);

    o.start(startT);
    o2.start(startT);
    o.stop(startT + dur + 0.07);
    o2.stop(startT + dur + 0.07);
  }

  function playToyboxPulse(kind, startT, vol = 0.032, pan = 0) {
    if (!ctx || !musicGain) return;
    if (kind === 'thump') {
      // Ultra-soft warm heartbeat pulse (cozy, felt-muffled)
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(92, startT);
      o.frequency.exponentialRampToValueAtTime(46, startT + 0.10);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, startT);
      env.gain.linearRampToValueAtTime(vol, startT + 0.014);
      env.gain.exponentialRampToValueAtTime(0.0001, startT + 0.17);
      o.connect(env);
      routeOut(env, musicGain, musicReverb, 0.14, 0);
      o.start(startT);
      o.stop(startT + 0.19);
    } else if (kind === 'brush' && whiteBuf) {
      // Whisper-soft brushed shaker breath on off-beats
      const src = makeNoise(false);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(rand(3600, 4600), startT);
      bp.Q.value = 1.4;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, startT);
      env.gain.linearRampToValueAtTime(vol, startT + 0.016);
      env.gain.exponentialRampToValueAtTime(0.0001, startT + 0.072);
      src.connect(bp);
      bp.connect(env);
      routeOut(env, musicGain, musicReverb, 0.24, pan);
      src.start(startT, rand(0, 2.2), 0.09);
    }
  }

  function scheduleAmbientPhrase() {
    if (!synthState.active || !ctx) return;
    const nowCtx = ctx.currentTime;
    if (!synthState.nextBarTime || synthState.nextBarTime < nowCtx + 0.03) {
      synthState.nextBarTime = nowCtx + 0.07;
    }
    const barStart = synthState.nextBarTime;
    synthState.nextBarTime = barStart + TOYBOX_BAR;

    const barNum = synthState.barIdx++;
    const formLen = TOYBOX_ARRANGEMENT.length * 8; // 56 bars (~2m57s full arc)
    const formBar = barNum % formLen;
    const cycleNum = Math.floor(barNum / formLen);
    const segIdx = Math.floor(formBar / 8);
    const barInSec = formBar % 8;
    const arr = TOYBOX_ARRANGEMENT[segIdx];
    const theme = TOYBOX_THEMES[arr.theme];
    const chord = theme.chords[barInSec];
    const bt = TOYBOX_BEAT;

    const prevSection = synthState.sectionName;
    synthState.sectionName = arr.name;
    if (prevSection !== arr.name) notifyUI();

    // 1. Glide the breathing analog pad smoothly across each chord & movement brightness
    if (synthState.padOscs.length === 3) {
      chord.p.forEach((m, idx) => {
        try {
          synthState.padOscs[idx].frequency.setTargetAtTime(midiHz(m), barStart, 0.45);
        } catch (_) {}
      });
    }
    if (synthState.padFilter) {
      try {
        synthState.padFilter.frequency.setTargetAtTime(arr.padCutoff, barStart, 0.75);
      } catch (_) {}
    }

    // 2. Warm Grounded Bass (smooth 1 or 2 notes per bar — chill, steady, never jumpy!)
    if (chord.w && arr.pulse !== 'none') {
      playToyboxBass(midiHz(chord.b), barStart, bt * 2.5, 0.13);
      playToyboxBass(midiHz(chord.w), barStart + bt * 2.5, bt * 1.6, 0.095);
    } else {
      playToyboxBass(midiHz(chord.b), barStart, bt * 3.9, 0.125);
    }

    // 3. Warm Rolled Felt Rhodes Chords (lush gentle roll on beat 1 + soft optional breath touch on beat 3)
    const rollStep = arr.pulse === 'none' ? 0.095 : 0.065;
    chord.k.forEach((m, idx) => {
      const pan = -0.34 + (idx / Math.max(1, chord.k.length - 1)) * 0.68;
      playRhodesKey(midiHz(m), barStart + idx * rollStep + rand(0, 0.012), bt * 3.5, 0.064 - idx * 0.005, pan);
    });
    if (arr.rhodesEcho && barInSec % 2 === 1) {
      // Single tender upper-voicing Rhodes echo on beat 3 (never spiky!)
      const echoNotes = [chord.k[2], chord.k[4]];
      echoNotes.forEach((m, idx) => {
        playRhodesKey(midiHz(m), barStart + bt * 2.5 + idx * 0.04, bt * 1.9, 0.036, idx === 0 ? -0.22 : 0.22);
      });
    }

    // 4. ONE Clear, Singable Lead Voice per Section (cycles subtly rotate timbre on repeats so it never goes stale)
    const cycleLeads = ['kalimba', 'marimba', 'flute'];
    let leadVoice = arr.lead;
    if (cycleNum > 0 && arr.theme !== 'D') {
      const baseIdx = cycleLeads.indexOf(arr.lead);
      leadVoice = cycleLeads[(baseIdx + cycleNum) % cycleLeads.length];
    }
    const melBar = theme.melody[barInSec] || [];
    melBar.forEach(([bOff, midi, durB, vel], idx) => {
      const tNote = barStart + bt * bOff + rand(-0.008, 0.008);
      const pan = (idx % 2 === 0 ? -0.18 : 0.18) + rand(-0.06, 0.06);
      if (leadVoice === 'flute') {
        playToyboxFlute(midiHz(midi), tNote, bt * Math.max(1.0, durB * 1.15), vel * 0.88, pan);
      } else if (leadVoice === 'marimba') {
        playToyboxMarimba(midiHz(midi), tNote, bt * Math.max(0.95, durB * 1.25), vel * 1.05, pan);
      } else {
        playToyboxKalimba(midiHz(midi), tNote, bt * Math.max(1.3, durB * 1.5), vel * 0.96, pan);
      }
    });

    // 5. Whisper-Soft Cozy Pulse (only in 'soft' & 'cozy' sections; drops out cleanly in Intro & Lantern Glow!)
    if (arr.pulse === 'soft') {
      playToyboxPulse('thump', barStart, 0.038);
      playToyboxPulse('brush', barStart + bt * 2.0, 0.011, 0.24);
    } else if (arr.pulse === 'cozy') {
      playToyboxPulse('thump', barStart, 0.044);
      playToyboxPulse('thump', barStart + bt * 2.5, 0.030);
      playToyboxPulse('brush', barStart + bt * 1.0, 0.012, -0.26);
      playToyboxPulse('brush', barStart + bt * 2.0, 0.009, 0.16);
      playToyboxPulse('brush', barStart + bt * 3.0, 0.013, 0.26);
      playToyboxPulse('brush', barStart + bt * 3.5, 0.008, -0.18);
    }

    // Drift-free audio-clock lookahead (~180ms)
    const delayMs = Math.max(80, Math.round((synthState.nextBarTime - ctx.currentTime - 0.18) * 1000));
    synthState.timer = setTimeout(scheduleAmbientPhrase, delayMs);
  }

  function startAmbientSynth() {
    if (synthState.active) return;
    if (!ensureContext()) return;
    synthState.active = true;
    synthState.nextBarTime = 0;
    const now = ctx.currentTime;
    const formLen = TOYBOX_ARRANGEMENT.length * 8;
    const formBar = synthState.barIdx % formLen;
    const arr = TOYBOX_ARRANGEMENT[Math.floor(formBar / 8)];
    const first = TOYBOX_THEMES[arr.theme].chords[formBar % 8];

    // Breathing warm low-passed analog pad with subtle filter swell LFO
    const padFilt = ctx.createBiquadFilter();
    padFilt.type = 'lowpass';
    padFilt.frequency.value = arr.padCutoff || 410;
    padFilt.Q.value = 0.7;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.10;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 105;
    lfo.connect(lfoG);
    lfoG.connect(padFilt.frequency);
    lfo.start(now);

    const padG = ctx.createGain();
    padG.gain.setValueAtTime(0.0001, now);
    padG.gain.linearRampToValueAtTime(0.078, now + 2.0);
    padFilt.connect(padG);
    padG.connect(musicGain);
    if (musicReverb) {
      const rv = ctx.createGain();
      rv.gain.value = 0.42;
      padG.connect(rv);
      rv.connect(musicReverb);
    }

    synthState.padOscs = first.p.map((m, i) => {
      const o = ctx.createOscillator();
      o.type = i === 0 ? 'sine' : 'triangle';
      o.frequency.value = midiHz(m);
      o.detune.value = (i - 1) * 5.5;
      o.connect(padFilt);
      o.start(now);
      return o;
    });
    synthState.padGain = padG;
    synthState.padFilter = padFilt;
    synthState.padLfo = lfo;
    synthState.padLfoGain = lfoG;

    scheduleAmbientPhrase();
    notifyUI();
  }

  function stopAmbientSynth() {
    if (!synthState.active) return;
    synthState.active = false;
    synthState.nextBarTime = 0;
    clearTimeout(synthState.timer);
    synthState.timer = null;
    if (ctx && synthState.padGain) {
      const now = ctx.currentTime;
      const oldGain = synthState.padGain;
      const oldFilter = synthState.padFilter;
      const oldOscs = synthState.padOscs.slice();
      const oldLfo = synthState.padLfo;
      const oldLfoG = synthState.padLfoGain;
      try {
        oldGain.gain.cancelScheduledValues(now);
        oldGain.gain.setTargetAtTime(0.0001, now, 0.25);
      } catch (_) {}
      setTimeout(() => {
        oldOscs.forEach(o => { try { o.stop(); o.disconnect(); } catch (_) {} });
        if (oldLfo) { try { oldLfo.stop(); oldLfo.disconnect(); } catch (_) {} }
        if (oldLfoG) { try { oldLfoG.disconnect(); } catch (_) {} }
        if (oldFilter) { try { oldFilter.disconnect(); } catch (_) {} }
        if (oldGain) { try { oldGain.disconnect(); } catch (_) {} }
      }, 950);
    }
    synthState.padOscs = [];
    synthState.padGain = null;
    synthState.padFilter = null;
    synthState.padLfo = null;
    synthState.padLfoGain = null;
    notifyUI();
  }

  /* =====================================================================
     GRAND ORCHESTRAL HUB SANCTUARY SOUNDTRACK ("ASTRAL SANCTUARY")
     72 BPM in warm F Major / F Lydian — 56-bar 7-movement symphonic arc
     (~3m07s full journey, evolving across passes):
       - Warm Concert Felt Grand Piano (noble fifths & resonant voicings)
       - Sparkling Stereo Concert Harp Arpeggios sweeping each chord
       - Velvety 4-voice String & Ethereal Choir Ensemble Pad
       - Expressive Breathy Sanctuary Flute with natural vibrato & rests
       - Deep Bowed Orchestral Cello / Contrabass foundation
       - Crystalline Sanctuary Celesta bell shimmer on cadences
     ===================================================================== */
  const HUB_BPM = 72;
  const HUB_BEAT = 60 / HUB_BPM; // ~0.8333s per beat
  const HUB_BAR = HUB_BEAT * 4;  // ~3.3333s per 4/4 bar

  // 3 deeply musical 8-bar themes in F Major / D Minor / F Lydian
  // Each chord: { b: cello bass, b2: optional passing bass, p: string/choir[4], h: harp arp[6], k: piano chord[4] }
  const HUB_THEMES = {
    // Theme A: Sanctuary Gates (Noble, welcoming, unforgettable rising-fifth main motif!)
    A: {
      chords: [
        { b: 41, b2: 48, p: [53, 60, 64, 69], h: [53, 60, 65, 69, 72, 76], k: [53, 60, 64, 69] }, // Fmaj9
        { b: 40, b2: 43, p: [52, 60, 67, 74], h: [52, 60, 64, 67, 72, 74], k: [52, 55, 60, 67] }, // C(add9)/E
        { b: 38, b2: 45, p: [53, 57, 64, 69], h: [50, 57, 62, 65, 69, 76], k: [50, 57, 64, 65] }, // Dm9
        { b: 45, b2: 43, p: [52, 57, 60, 67], h: [52, 57, 60, 64, 67, 72], k: [52, 57, 60, 67] }, // Am7
        { b: 46, b2: 41, p: [53, 58, 62, 69], h: [50, 58, 62, 65, 69, 74], k: [50, 58, 62, 69] }, // Bbmaj9
        { b: 45, b2: 41, p: [53, 57, 60, 67], h: [53, 57, 60, 65, 69, 72], k: [53, 57, 60, 65] }, // F/A
        { b: 43, b2: 46, p: [53, 55, 62, 69], h: [55, 58, 62, 65, 69, 74], k: [55, 58, 62, 65] }, // Gm9
        { b: 48, b2: 0,  p: [53, 58, 62, 67], h: [55, 60, 62, 65, 67, 72], k: [55, 58, 62, 67] }  // C9sus4
      ],
      melody: [
        [[0.0, 72, 1.5, 0.068], [1.5, 77, 1.0, 0.072], [2.5, 81, 1.6, 0.078]], // C5 - F5 - A5 (signature call!)
        [[0.0, 79, 2.2, 0.072], [2.5, 76, 1.5, 0.066]],                         // G5 - E5
        [[0.0, 77, 1.5, 0.070], [1.5, 76, 1.0, 0.066], [2.5, 74, 1.6, 0.068]], // F5 - E5 - D5
        [[0.0, 72, 3.0, 0.066]],                                                // C5 (spacious cathedral breath)
        [[0.0, 74, 1.5, 0.068], [1.5, 77, 1.0, 0.072], [2.5, 81, 1.6, 0.078]], // D5 - F5 - A5 (warm lift!)
        [[0.0, 79, 1.5, 0.072], [1.5, 77, 1.0, 0.068], [2.5, 72, 1.6, 0.066]], // G5 - F5 - C5
        [[0.0, 74, 1.5, 0.068], [1.5, 76, 1.0, 0.070], [2.5, 77, 1.6, 0.074]], // D5 - E5 - F5 (gentle climb)
        [[0.0, 79, 2.4, 0.072], [2.75, 77, 1.3, 0.066]]                         // G5 -> F5 (graceful cadence)
      ]
    },

    // Theme B: Hall of Worlds (Grand, Soaring Cathedral Chorus with radiant C6 peak!)
    B: {
      chords: [
        { b: 46, b2: 41, p: [53, 58, 62, 69], h: [50, 58, 62, 65, 69, 74], k: [50, 58, 62, 69] }, // Bbmaj9
        { b: 48, b2: 43, p: [55, 60, 64, 69], h: [55, 60, 64, 67, 69, 74], k: [55, 60, 64, 69] }, // C6/9
        { b: 45, b2: 40, p: [52, 57, 60, 67], h: [52, 57, 60, 64, 67, 72], k: [52, 57, 60, 67] }, // Am7
        { b: 38, b2: 45, p: [53, 57, 64, 69], h: [50, 57, 62, 65, 69, 76], k: [50, 57, 64, 65] }, // Dm9
        { b: 43, b2: 46, p: [53, 55, 62, 69], h: [55, 58, 62, 65, 69, 74], k: [55, 58, 62, 69] }, // Gm9
        { b: 48, b2: 43, p: [55, 58, 64, 69], h: [55, 60, 62, 64, 69, 74], k: [55, 58, 64, 69] }, // C13
        { b: 41, b2: 48, p: [53, 60, 64, 69], h: [53, 60, 65, 69, 72, 76], k: [53, 60, 64, 69] }, // Fmaj9
        { b: 45, b2: 48, p: [53, 57, 64, 69], h: [53, 57, 60, 64, 69, 72], k: [53, 57, 64, 69] }  // Fmaj7/A
      ],
      melody: [
        [[0.0, 81, 1.5, 0.074], [1.5, 82, 1.0, 0.076], [2.5, 84, 1.7, 0.082]], // A5 - Bb5 - C6 (soaring!)
        [[0.0, 79, 2.4, 0.074], [2.75, 81, 1.3, 0.074]],                        // G5 - A5
        [[0.0, 84, 1.5, 0.080], [1.5, 81, 1.0, 0.074], [2.5, 79, 1.6, 0.072]], // C6 - A5 - G5
        [[0.0, 77, 2.9, 0.072]],                                                // F5 (warm hold)
        [[0.0, 79, 1.5, 0.072], [1.5, 81, 1.0, 0.074], [2.5, 82, 1.6, 0.078]], // G5 - A5 - Bb5
        [[0.0, 81, 1.5, 0.076], [1.5, 79, 2.4, 0.074]],                         // A5 - G5
        [[0.0, 84, 2.0, 0.082], [2.0, 81, 1.0, 0.074], [3.0, 79, 1.1, 0.070]], // C6 - A5 - G5
        [[0.0, 77, 2.2, 0.072], [2.5, 72, 1.5, 0.068]]                          // F5 - C5
      ]
    },

    // Theme C: Starlight Pool (Hushed, Emotional D-Minor -> Luminous Ebmaj9 Wonder Bridge!)
    C: {
      chords: [
        { b: 38, b2: 0,  p: [53, 57, 64, 69], h: [50, 57, 62, 65, 69, 76], k: [50, 57, 64, 65] }, // Dm9
        { b: 48, b2: 0,  p: [52, 57, 60, 67], h: [52, 57, 60, 64, 67, 72], k: [52, 57, 60, 67] }, // Am7/C
        { b: 46, b2: 0,  p: [53, 58, 62, 69], h: [50, 58, 62, 65, 69, 74], k: [50, 58, 62, 69] }, // Bbmaj9
        { b: 45, b2: 0,  p: [53, 57, 60, 64], h: [53, 57, 60, 64, 69, 72], k: [53, 57, 60, 64] }, // Fmaj7/A
        { b: 39, b2: 46, p: [55, 58, 62, 67], h: [51, 58, 62, 67, 70, 74], k: [51, 58, 62, 67] }, // Ebmaj9 (magical sky lift!)
        { b: 38, b2: 41, p: [53, 58, 62, 69], h: [50, 58, 62, 65, 69, 74], k: [50, 58, 62, 69] }, // Bbmaj7/D
        { b: 43, b2: 46, p: [53, 55, 62, 69], h: [55, 58, 62, 65, 69, 74], k: [55, 58, 62, 65] }, // Gm9
        { b: 48, b2: 0,  p: [53, 58, 62, 67], h: [55, 60, 62, 65, 67, 72], k: [55, 58, 62, 67] }  // C9sus4
      ],
      melody: [
        [[0.5, 81, 1.5, 0.064], [2.0, 77, 1.9, 0.062]],                         // A5 - F5
        [[0.5, 79, 1.5, 0.064], [2.0, 76, 1.9, 0.060]],                         // G5 - E5
        [[0.5, 77, 1.5, 0.064], [2.0, 74, 1.9, 0.060]],                         // F5 - D5
        [[0.5, 72, 2.8, 0.060]],                                                // C5
        [[0.0, 79, 1.5, 0.070], [1.5, 82, 1.2, 0.074], [2.75, 86, 1.4, 0.078]], // G5 - Bb5 - D6 (magical!)
        [[0.0, 84, 1.5, 0.074], [1.5, 81, 2.3, 0.070]],                         // C6 - A5
        [[0.0, 82, 1.5, 0.070], [1.5, 81, 1.0, 0.068], [2.5, 79, 1.6, 0.068]], // Bb5 - A5 - G5
        [[0.0, 79, 2.9, 0.066]]                                                 // G5 (luminous suspension)
      ]
    }
  };

  // 7-Movement 56-Bar Cathedral Arc (~3m07s full orchestral journey)
  const HUB_ARRANGEMENT = [
    { theme: 'A', name: 'DAWN AT THE GATES',  lead: 'celesta',   harp: 'gentle',  piano: 'warm',  cello: false, padCutoff: 420,  padVol: 0.048, sparkle: false },
    { theme: 'A', name: 'THE HELP GARDEN',    lead: 'flute',     harp: 'flowing', piano: 'warm',  cello: true,  padCutoff: 640,  padVol: 0.072, sparkle: true  },
    { theme: 'B', name: 'HALL OF WORLDS',     lead: 'flute+cel', harp: 'grand',   piano: 'grand', cello: true,  padCutoff: 1120, padVol: 0.096, sparkle: true  },
    { theme: 'C', name: 'STARLIGHT POOL',     lead: 'celesta',   harp: 'gentle',  piano: 'warm',  cello: false, padCutoff: 460,  padVol: 0.056, sparkle: true  },
    { theme: 'B', name: 'SKYWARD CITADEL',    lead: 'piano+flt', harp: 'flowing', piano: 'grand', cello: true,  padCutoff: 960,  padVol: 0.088, sparkle: true  },
    { theme: 'A', name: 'ASTRAL SANCTUARY',   lead: 'flute+cel', harp: 'grand',   piano: 'grand', cello: true,  padCutoff: 1180, padVol: 0.098, sparkle: true  },
    { theme: 'A', name: 'TWILIGHT LANTERNS',  lead: 'celesta',   harp: 'gentle',  piano: 'warm',  cello: false, padCutoff: 390,  padVol: 0.044, sparkle: false }
  ];

  function routeHub(node, wet = 0.52, pan = 0, delayAmt = 0.22) {
    if (!hubBusGain) return;
    routeOut(node, hubBusGain, hubHallReverb, wet, pan);
    if (hubDelayIn && delayAmt > 0.01) {
      const ds = ctx.createGain();
      ds.gain.value = delayAmt;
      node.connect(ds);
      ds.connect(hubDelayIn);
    }
  }

  /* Warm Concert Felt Grand Piano (rich warm body + soft felt-hammer bloom) */
  function playHubGrandPiano(freq, startT, dur, peakGain, pan = 0) {
    if (!ctx || !hubBusGain) return;
    const o1 = ctx.createOscillator();
    o1.type = 'sine';
    o1.frequency.setValueAtTime(freq, startT);
    o1.detune.setValueAtTime(rand(-1.8, 1.8), startT);

    const o2 = ctx.createOscillator();
    o2.type = 'triangle';
    o2.frequency.setValueAtTime(freq * 2.0, startT);
    o2.detune.setValueAtTime(rand(-2.2, 2.2), startT);

    const o3 = ctx.createOscillator();
    o3.type = 'sine';
    o3.frequency.setValueAtTime(freq * 3.0, startT);

    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, startT);
    g2.gain.linearRampToValueAtTime(0.24, startT + 0.012);
    g2.gain.exponentialRampToValueAtTime(0.0001, startT + Math.min(1.1, dur * 0.48));

    const g3 = ctx.createGain();
    g3.gain.setValueAtTime(0.0001, startT);
    g3.gain.linearRampToValueAtTime(0.08, startT + 0.008);
    g3.gain.exponentialRampToValueAtTime(0.0001, startT + Math.min(0.45, dur * 0.25));

    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(Math.min(2600, freq * 5.2), startT);
    filt.frequency.exponentialRampToValueAtTime(Math.max(380, freq * 1.45), startT + dur);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startT);
    env.gain.linearRampToValueAtTime(peakGain, startT + 0.022);
    env.gain.exponentialRampToValueAtTime(peakGain * 0.42, startT + Math.min(0.85, dur * 0.36));
    env.gain.exponentialRampToValueAtTime(0.0001, startT + dur);

    o1.connect(filt);
    o2.connect(g2);
    g2.connect(filt);
    o3.connect(g3);
    g3.connect(filt);
    filt.connect(env);

    routeHub(env, 0.56, pan, 0.14);

    o1.start(startT);
    o2.start(startT);
    o3.start(startT);
    o1.stop(startT + dur + 0.08);
    o2.stop(startT + Math.min(1.2, dur * 0.52) + 0.06);
    o3.stop(startT + Math.min(0.55, dur * 0.30) + 0.05);
  }

  /* Shimmering Plucked Concert Harp String (sweeping stereo sanctuary arpeggios) */
  function playHubConcertHarp(freq, startT, dur, peakGain, pan = 0) {
    if (!ctx || !hubBusGain) return;
    const o1 = ctx.createOscillator();
    o1.type = 'triangle';
    o1.frequency.setValueAtTime(freq, startT);
    o1.detune.setValueAtTime(rand(-1.5, 1.5), startT);

    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(freq * 2.0, startT);

    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, startT);
    g2.gain.linearRampToValueAtTime(0.28, startT + 0.006);
    g2.gain.exponentialRampToValueAtTime(0.0001, startT + Math.min(0.32, dur * 0.32));

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(Math.min(3600, freq * 6.0), startT);
    lp.frequency.exponentialRampToValueAtTime(Math.max(620, freq * 1.5), startT + dur * 0.72);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startT);
    env.gain.linearRampToValueAtTime(peakGain, startT + 0.008);
    env.gain.exponentialRampToValueAtTime(peakGain * 0.32, startT + Math.min(0.45, dur * 0.35));
    env.gain.exponentialRampToValueAtTime(0.0001, startT + dur);

    o1.connect(lp);
    o2.connect(g2);
    g2.connect(lp);
    lp.connect(env);

    routeHub(env, 0.64, pan, 0.34);

    o1.start(startT);
    o2.start(startT);
    o1.stop(startT + dur + 0.06);
    o2.stop(startT + Math.min(0.38, dur * 0.38) + 0.05);
  }

  /* Crystalline Sanctuary Celesta / Starlight Glockenspiel */
  function playHubCelesta(freq, startT, dur, peakGain, pan = 0) {
    if (!ctx || !hubBusGain) return;
    const o1 = ctx.createOscillator();
    o1.type = 'sine';
    o1.frequency.setValueAtTime(freq, startT);

    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(freq * 2.0, startT);
    o2.detune.setValueAtTime(rand(-2.5, 2.5), startT);

    const o3 = ctx.createOscillator();
    o3.type = 'sine';
    o3.frequency.setValueAtTime(Math.min(9200, freq * 4.0), startT);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startT);
    env.gain.linearRampToValueAtTime(peakGain, startT + 0.009);
    env.gain.exponentialRampToValueAtTime(peakGain * 0.36, startT + Math.min(0.55, dur * 0.34));
    env.gain.exponentialRampToValueAtTime(0.0001, startT + dur);

    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, startT);
    g2.gain.linearRampToValueAtTime(peakGain * 0.24, startT + 0.005);
    g2.gain.exponentialRampToValueAtTime(0.0001, startT + Math.min(0.36, dur * 0.35));

    const g3 = ctx.createGain();
    g3.gain.setValueAtTime(0.0001, startT);
    g3.gain.linearRampToValueAtTime(peakGain * 0.08, startT + 0.004);
    g3.gain.exponentialRampToValueAtTime(0.0001, startT + 0.12);

    o1.connect(env);
    o2.connect(g2);
    g2.connect(env);
    o3.connect(g3);
    g3.connect(env);

    routeHub(env, 0.72, pan, 0.40);

    o1.start(startT);
    o2.start(startT);
    o3.start(startT);
    o1.stop(startT + dur + 0.08);
    o2.stop(startT + Math.min(0.42, dur * 0.42) + 0.05);
    o3.stop(startT + 0.16);
  }

  /* Expressive Breathy Sanctuary Flute (warm airy onset + singing human vibrato) */
  function playHubFlute(freq, startT, dur, peakGain, pan = 0) {
    if (!ctx || !hubBusGain) return;
    const o1 = ctx.createOscillator();
    o1.type = 'sine';
    o1.frequency.setValueAtTime(freq, startT);

    const o2 = ctx.createOscillator();
    o2.type = 'triangle';
    o2.frequency.setValueAtTime(freq * 2.0, startT);
    const g2 = ctx.createGain();
    g2.gain.value = 0.11;

    // Expressive delayed human vibrato
    const vib = ctx.createOscillator();
    vib.type = 'sine';
    vib.frequency.setValueAtTime(4.9, startT);
    const vibG = ctx.createGain();
    vibG.gain.setValueAtTime(0.0001, startT);
    vibG.gain.linearRampToValueAtTime(freq * 0.0048, startT + Math.min(0.58, dur * 0.45));
    vib.connect(vibG);
    vibG.connect(o1.frequency);
    vibG.connect(o2.frequency);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2200, startT);

    const env = ctx.createGain();
    const atk = Math.min(0.24, dur * 0.26);
    const rel = Math.min(0.55, dur * 0.34);
    env.gain.setValueAtTime(0.0001, startT);
    env.gain.linearRampToValueAtTime(peakGain, startT + atk);
    env.gain.setValueAtTime(peakGain * 0.88, startT + Math.max(atk + 0.02, dur - rel));
    env.gain.exponentialRampToValueAtTime(0.0001, startT + dur);

    o1.connect(lp);
    o2.connect(g2);
    g2.connect(lp);
    lp.connect(env);

    // Subtle whisper of real breath-air transient on note onset
    if (pinkBuf) {
      const br = makeNoise(true);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(Math.min(3400, freq * 1.85), startT);
      bp.Q.value = 3.2;
      const brG = ctx.createGain();
      brG.gain.setValueAtTime(0.0001, startT);
      brG.gain.linearRampToValueAtTime(peakGain * 0.12, startT + 0.055);
      brG.gain.exponentialRampToValueAtTime(0.0001, startT + Math.min(0.22, dur * 0.3));
      br.connect(bp);
      bp.connect(brG);
      brG.connect(env);
      br.start(startT, rand(0, 1.5), Math.min(0.26, dur * 0.35));
    }

    routeHub(env, 0.68, pan, 0.26);

    o1.start(startT);
    o2.start(startT);
    vib.start(startT);
    o1.stop(startT + dur + 0.08);
    o2.stop(startT + dur + 0.08);
    vib.stop(startT + dur + 0.08);
  }

  /* Deep Bowed Orchestral Cello / Contrabass Foundation */
  function playHubCelloBass(freq, startT, dur, peakGain) {
    if (!ctx || !hubBusGain) return;
    const o1 = ctx.createOscillator();
    o1.type = 'sine';
    o1.frequency.setValueAtTime(freq, startT);

    const o2 = ctx.createOscillator();
    o2.type = 'sawtooth';
    o2.frequency.setValueAtTime(freq, startT);
    o2.detune.setValueAtTime(3.2, startT);

    const g2 = ctx.createGain();
    g2.gain.value = 0.22;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(360, startT);
    lp.frequency.exponentialRampToValueAtTime(210, startT + dur);
    lp.Q.value = 0.9;

    const env = ctx.createGain();
    const atk = Math.min(0.24, dur * 0.22);
    env.gain.setValueAtTime(0.0001, startT);
    env.gain.linearRampToValueAtTime(peakGain, startT + atk);
    env.gain.setValueAtTime(peakGain * 0.78, startT + Math.max(atk + 0.02, dur * 0.68));
    env.gain.exponentialRampToValueAtTime(0.0001, startT + dur);

    o1.connect(lp);
    o2.connect(g2);
    g2.connect(lp);
    lp.connect(env);

    routeHub(env, 0.34, 0, 0);

    o1.start(startT);
    o2.start(startT);
    o1.stop(startT + dur + 0.09);
    o2.stop(startT + dur + 0.09);
  }

  function scheduleHubSanctuaryBar() {
    if (!hubState.active || !ctx) return;
    const nowCtx = ctx.currentTime;
    if (!hubState.nextBarTime || hubState.nextBarTime < nowCtx + 0.03) {
      hubState.nextBarTime = nowCtx + 0.08;
    }
    const barStart = hubState.nextBarTime;
    hubState.nextBarTime = barStart + HUB_BAR;

    const barNum = hubState.barIdx++;
    const formLen = HUB_ARRANGEMENT.length * 8; // 56 bars
    const formBar = barNum % formLen;
    const segIdx = Math.floor(formBar / 8);
    const barInSec = formBar % 8;
    const arr = HUB_ARRANGEMENT[segIdx];
    const theme = HUB_THEMES[arr.theme];
    const chord = theme.chords[barInSec];
    const bt = HUB_BEAT;

    const prevSec = hubState.sectionName;
    hubState.sectionName = arr.name;
    if (prevSec !== arr.name) notifyUI();

    // 1. Glide Lush 4-Voice String & Ethereal Choir Ensemble smoothly to the new chord & movement swell
    if (hubState.padOscs.length === 4) {
      chord.p.forEach((m, idx) => {
        try {
          hubState.padOscs[idx].frequency.setTargetAtTime(midiHz(m), barStart, 0.42);
        } catch (_) {}
      });
    }
    if (hubState.padFilter) {
      try {
        hubState.padFilter.frequency.setTargetAtTime(arr.padCutoff, barStart, 0.75);
      } catch (_) {}
    }
    if (hubState.padGain) {
      try {
        hubState.padGain.gain.setTargetAtTime(arr.padVol, barStart, 0.85);
      } catch (_) {}
    }

    // 2. Deep Bowed Orchestral Cello / Contrabass Foundation
    if (arr.cello) {
      if (chord.b2) {
        playHubCelloBass(midiHz(chord.b), barStart, bt * 2.75, 0.145);
        playHubCelloBass(midiHz(chord.b2), barStart + bt * 2.5, bt * 1.65, 0.105);
      } else {
        playHubCelloBass(midiHz(chord.b), barStart, bt * 3.95, 0.145);
      }
    }

    // 3. Warm Concert Felt Grand Piano (stately rolled chord on beat 1 + noble beat-3 answer in grand sections)
    const pVol = arr.piano === 'grand' ? 0.068 : 0.052;
    chord.k.forEach((m, idx) => {
      const pan = -0.28 + (idx / Math.max(1, chord.k.length - 1)) * 0.56;
      playHubGrandPiano(midiHz(m), barStart + idx * 0.048, bt * 3.7, pVol - idx * 0.004, pan);
    });
    if (arr.piano === 'grand') {
      // Noble open-fifth left-hand piano resonance on beat 3
      playHubGrandPiano(midiHz(chord.b + 12), barStart + bt * 2.0, bt * 2.1, 0.052, -0.22);
      playHubGrandPiano(midiHz(chord.k[2]), barStart + bt * 2.5, bt * 1.6, 0.040, 0.24);
    }

    // 4. Sweeping Stereo Concert Harp Arpeggios (gentle 4-note bloom vs flowing/grand 8th-note cascades!)
    const hNotes = chord.h;
    if (arr.harp === 'gentle') {
      [0, 2, 3, 5].forEach((hIdx, step) => {
        const tH = barStart + bt * (step * 0.75) + 0.02;
        const pan = -0.44 + (step / 3) * 0.88;
        playHubConcertHarp(midiHz(hNotes[hIdx % hNotes.length]), tH, bt * 2.2, 0.044, pan);
      });
    } else {
      const seq = arr.harp === 'grand'
        ? [0, 1, 2, 3, 4, 5, 4, 3]
        : [0, 2, 3, 4, 5, 4, 3, 2];
      const hVol = arr.harp === 'grand' ? 0.046 : 0.038;
      seq.forEach((hIdx, step) => {
        const tH = barStart + bt * (step * 0.5) + rand(-0.006, 0.006);
        const pan = -0.48 + (step / 7) * 0.96;
        playHubConcertHarp(midiHz(hNotes[hIdx % hNotes.length]), tH, bt * 1.9, hVol, pan);
      });
    }

    // 5. Singable Hero Melody (STRICTLY clean balanced lead voice per movement!)
    const melBar = theme.melody[barInSec] || [];
    melBar.forEach(([bOff, midi, durB, vel], idx) => {
      const tNote = barStart + bt * bOff + rand(-0.006, 0.006);
      const pan = (idx % 2 === 0 ? -0.14 : 0.14);
      if (arr.lead === 'celesta') {
        playHubCelesta(midiHz(midi), tNote, bt * Math.max(1.6, durB * 1.55), vel * 0.95, pan);
      } else if (arr.lead === 'flute') {
        playHubFlute(midiHz(midi), tNote, bt * Math.max(1.1, durB * 1.12), vel * 0.92, pan);
      } else if (arr.lead === 'flute+cel') {
        playHubFlute(midiHz(midi), tNote, bt * Math.max(1.1, durB * 1.15), vel * 0.90, pan);
        if (idx === 0 || idx === melBar.length - 1) {
          playHubCelesta(midiHz(midi + 12), tNote + 0.015, bt * 2.1, vel * 0.42, -pan * 1.5);
        }
      } else if (arr.lead === 'piano+flt') {
        playHubGrandPiano(midiHz(midi), tNote, bt * Math.max(1.4, durB * 1.3), vel * 0.82, -pan);
        playHubFlute(midiHz(midi), tNote + 0.01, bt * Math.max(1.1, durB * 1.1), vel * 0.68, pan);
      }
    });

    // 6. Delicate Crystalline Starlight Celesta Cadence Glints on bars 3 & 7
    if (arr.sparkle && (barInSec === 3 || barInSec === 7)) {
      const topNote = chord.h[chord.h.length - 1] + 12;
      playHubCelesta(midiHz(topNote), barStart + bt * 2.0, bt * 2.2, 0.032, 0.36);
      playHubCelesta(midiHz(chord.h[chord.h.length - 2] + 12), barStart + bt * 2.75, bt * 1.8, 0.024, -0.32);
    }

    const delayMs = Math.max(80, Math.round((hubState.nextBarTime - ctx.currentTime - 0.18) * 1000));
    hubState.timer = setTimeout(scheduleHubSanctuaryBar, delayMs);
  }

  function startHubSanctuaryMusic(trackId) {
    if (!ensureContext() || !hubBusGain) return false;
    if (hubState.active) {
      hubState.trackId = trackId || '__area_bgm___spritelab_hub__';
      return true;
    }
    hubState.active = true;
    hubState.trackId = trackId || '__area_bgm___spritelab_hub__';
    hubState.barIdx = 0;
    hubState.nextBarTime = 0;

    const now = ctx.currentTime;
    const firstArr = HUB_ARRANGEMENT[0];
    const firstChord = HUB_THEMES[firstArr.theme].chords[0];

    // Lush 4-Voice Velvety String & Ethereal Choir Ensemble Pad
    const padFilt = ctx.createBiquadFilter();
    padFilt.type = 'lowpass';
    padFilt.frequency.value = firstArr.padCutoff;
    padFilt.Q.value = 0.85;

    // Gentle warm choir formant shelf peaking subtly around 820 Hz
    const padFormant = ctx.createBiquadFilter();
    padFormant.type = 'peaking';
    padFormant.frequency.value = 820;
    padFormant.Q.value = 1.2;
    padFormant.gain.value = 2.8;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.085;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 90;
    lfo.connect(lfoG);
    lfoG.connect(padFilt.frequency);
    lfo.start(now);

    const padG = ctx.createGain();
    padG.gain.setValueAtTime(0.0001, now);
    padG.gain.linearRampToValueAtTime(firstArr.padVol, now + 1.8);

    padFilt.connect(padFormant);
    padFormant.connect(padG);
    padG.connect(hubBusGain);
    if (hubHallReverb) {
      const rv = ctx.createGain();
      rv.gain.value = 0.62;
      padG.connect(rv);
      rv.connect(hubHallReverb);
    }

    hubState.padOscs = firstChord.p.map((m, i) => {
      const o = ctx.createOscillator();
      // Mix of silky sine, warm triangle, and softly filtered sawtooth for orchestral string warmth!
      o.type = i === 0 ? 'sine' : (i === 3 ? 'sawtooth' : 'triangle');
      o.frequency.value = midiHz(m);
      o.detune.value = (i - 1.5) * 4.8;
      if (i === 3) {
        const subG = ctx.createGain();
        subG.gain.value = 0.34;
        o.connect(subG);
        subG.connect(padFilt);
      } else {
        o.connect(padFilt);
      }
      o.start(now);
      return o;
    });

    hubState.padGain = padG;
    hubState.padFilter = padFilt;
    hubState.padFormant = padFormant;
    hubState.padLfo = lfo;
    hubState.padLfoGain = lfoG;
    hubState.sectionName = firstArr.name;

    scheduleHubSanctuaryBar();
    notifyUI();
    return true;
  }

  function stopHubSanctuaryMusic() {
    if (!hubState.active) return;
    hubState.active = false;
    hubState.trackId = '';
    hubState.nextBarTime = 0;
    clearTimeout(hubState.timer);
    hubState.timer = null;
    if (ctx && hubState.padGain) {
      const now = ctx.currentTime;
      const oldGain = hubState.padGain;
      const oldFilter = hubState.padFilter;
      const oldFormant = hubState.padFormant;
      const oldOscs = hubState.padOscs.slice();
      const oldLfo = hubState.padLfo;
      const oldLfoG = hubState.padLfoGain;
      try {
        oldGain.gain.cancelScheduledValues(now);
        oldGain.gain.setTargetAtTime(0.0001, now, 0.22);
      } catch (_) {}
      setTimeout(() => {
        oldOscs.forEach(o => { try { o.stop(); o.disconnect(); } catch (_) {} });
        if (oldLfo) { try { oldLfo.stop(); oldLfo.disconnect(); } catch (_) {} }
        if (oldLfoG) { try { oldLfoG.disconnect(); } catch (_) {} }
        if (oldFilter) { try { oldFilter.disconnect(); } catch (_) {} }
        if (oldFormant) { try { oldFormant.disconnect(); } catch (_) {} }
        if (oldGain) { try { oldGain.disconnect(); } catch (_) {} }
      }, 900);
    }
    hubState.padOscs = [];
    hubState.padGain = null;
    hubState.padFilter = null;
    hubState.padFormant = null;
    hubState.padLfo = null;
    hubState.padLfoGain = null;
  }

  /* ---------------------------------------------------------------------
     LOCAL MP3 AMBIENT MUSIC PLAYER (WITH AUTOMATIC SYNTH FALLBACK)
     --------------------------------------------------------------------- */
  function ensureFileAudio() {
    if (fileState.audio) return fileState.audio;
    const audio = new Audio();
    audio.loop = true;
    audio.preload = 'metadata';
    audio.volume = 0;

    audio.addEventListener('loadstart', () => {
      if (cfg.musicEnabled && cfg.trackId !== 'synth' && !fileState.playing) {
        fileState.loading = true;
        notifyUI();
      }
    });

    audio.addEventListener('waiting', () => {
      if (cfg.musicEnabled && cfg.trackId !== 'synth') {
        fileState.loading = true;
        notifyUI();
      }
    });

    audio.addEventListener('playing', () => {
      if (!cfg.musicEnabled || cfg.trackId === 'synth') {
        try { audio.pause(); } catch (_) {}
        return;
      }
      fileState.playing = true;
      fileState.loading = false;
      fileState.failed = false;
      fileState.pendingGesture = false;
      stopAmbientSynth();
      syncFileVolume(false);
      notifyUI();
    });

    audio.addEventListener('pause', () => {
      fileState.playing = false;
      fileState.loading = false;
      notifyUI();
    });

    audio.addEventListener('error', () => {
      if (!fileState.currentSrc || cfg.trackId === 'synth') return;
      fileState.playing = false;
      fileState.loading = false;
      fileState.failed = true;
      fileState.pendingGesture = false;
      if (cfg.musicEnabled && cfg.trackId !== 'synth') {
        startAmbientSynth();
      }
      notifyUI();
    });

    fileState.audio = audio;
    return audio;
  }

  function playCurrentFileTrack() {
    const track = AMBIENT_TRACKS[cfg.trackId];
    if (!track || !track.src) return;
    const audio = ensureFileAudio();
    const reqId = ++fileState.playRequestId;
    fileState.failed = false;

    if (fileState.currentSrc !== track.src) {
      fileState.currentSrc = track.src;
      audio.src = track.src;
      audio.load();
    }

    audio.muted = Boolean(cfg.musicMuted || !cfg.musicEnabled);
    if (audio.paused && !audio.muted) {
      audio.volume = 0.005;
    }
    if (audio.readyState < 2) {
      fileState.loading = true;
      notifyUI();
    }

    try {
      const p = audio.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          if (reqId !== fileState.playRequestId || !cfg.musicEnabled || cfg.trackId !== track.id) {
            try { audio.pause(); } catch (_) {}
            return;
          }
          fileState.playing = true;
          fileState.loading = false;
          fileState.failed = false;
          fileState.pendingGesture = false;
          stopAmbientSynth();
          syncFileVolume(false);
          notifyUI();
        }).catch(err => {
          if (reqId !== fileState.playRequestId) return;
          fileState.playing = false;
          fileState.loading = false;
          if (err && err.name === 'NotAllowedError') {
            fileState.pendingGesture = true;
            attachAutoUnlockListeners();
            notifyUI();
            return;
          }
          if (err && err.name === 'AbortError') return;
          fileState.failed = true;
          if (cfg.musicEnabled && cfg.trackId !== 'synth') {
            startAmbientSynth();
          }
          notifyUI();
        });
      }
    } catch (_) {
      fileState.playing = false;
      fileState.loading = false;
      fileState.failed = true;
      if (cfg.musicEnabled && cfg.trackId !== 'synth') startAmbientSynth();
      notifyUI();
    }
  }

  function preloadAmbientTrack() {
    if (cfg.musicEnabled && cfg.trackId !== 'synth') {
      const track = AMBIENT_TRACKS[cfg.trackId];
      if (!track || !track.src) return;
      const audio = ensureFileAudio();
      if (fileState.currentSrc !== track.src) {
        fileState.currentSrc = track.src;
        audio.src = track.src;
      }
    }
  }

  function stopFileMusic() {
    fileState.playRequestId++;
    cancelFileFade();
    fileState.playing = false;
    fileState.loading = false;
    fileState.pendingGesture = false;
    if (fileState.audio) {
      try { fileState.audio.pause(); } catch (_) {}
    }
  }

  function startMusic() {
    if (!cfg.musicEnabled || !musicAllowed) return;
    ensureContext();
    musicBooted = true;
    if (cfg.trackId === 'synth') {
      stopFileMusic();
      startAmbientSynth();
    } else {
      stopAmbientSynth();
      playCurrentFileTrack();
    }
    notifyUI();
  }

  function startGameMusic() {
    musicAllowed = true;
    unlock();
    if (cfg.musicEnabled && !cfg.musicMuted && !synthState.active && !fileState.playing && !fileState.loading) {
      startMusic();
    }
    notifyUI();
  }

  const AUTO_UNLOCK_EVENTS = ['pointerdown', 'mousedown', 'touchstart', 'keydown', 'click'];

  function onFirstUserGesture() {
    unlock();
  }

  function attachAutoUnlockListeners() {
    if (autoUnlockBound) return;
    autoUnlockBound = true;
    for (let i = 0; i < AUTO_UNLOCK_EVENTS.length; i++) {
      window.addEventListener(AUTO_UNLOCK_EVENTS[i], onFirstUserGesture, { capture: true, passive: true });
    }
  }

  function detachAutoUnlockListeners() {
    if (!autoUnlockBound) return;
    autoUnlockBound = false;
    for (let i = 0; i < AUTO_UNLOCK_EVENTS.length; i++) {
      window.removeEventListener(AUTO_UNLOCK_EVENTS[i], onFirstUserGesture, { capture: true });
    }
  }

  function tryAutoStart() {
    if (typeof sessionGuard !== 'undefined' && sessionGuard.isLocked()) return;
    attachAutoUnlockListeners();
    const c = ensureContext();
    if (!c) return;
    if (c.state === 'running') {
      unlocked = true;
      detachAutoUnlockListeners();
      syncGains();
      if (musicAllowed && cfg.musicEnabled && !musicBooted) startMusic();
      notifyUI();
      return;
    }
    // Attempt immediate resume for browsers/origins where autoplay is already permitted
    try {
      const p = c.resume();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          if (!ctx || ctx.state !== 'running') return;
          if (typeof sessionGuard !== 'undefined' && sessionGuard.isLocked()) return;
          unlocked = true;
          detachAutoUnlockListeners();
          syncGains();
          if (musicAllowed && cfg.musicEnabled && !musicBooted) startMusic();
          notifyUI();
        }).catch(() => {});
      }
    } catch (_) {}
  }

  function unlock(allowAutoStart = true) {
    if (typeof sessionGuard !== 'undefined' && sessionGuard.isLocked()) return;
    const c = ensureContext();
    if (c && c.state === 'suspended') {
      c.resume().catch(() => {});
    }
    const alreadyRunning = Boolean(c && c.state === 'running');
    if (unlocked && alreadyRunning) {
      if (allowAutoStart && musicAllowed && cfg.musicEnabled) {
        if (!musicBooted) {
          startMusic();
        } else if (cfg.trackId !== 'synth' && fileState.pendingGesture && !fileState.playing) {
          playCurrentFileTrack();
        }
      }
      if (!fileState.pendingGesture) detachAutoUnlockListeners();
      return;
    }
    unlocked = true;
    if (alreadyRunning && !fileState.pendingGesture) detachAutoUnlockListeners();
    syncGains();
    if (allowAutoStart && musicAllowed && cfg.musicEnabled) {
      if (!musicBooted) {
        startMusic();
      } else if (cfg.trackId !== 'synth' && (!fileState.playing || fileState.pendingGesture)) {
        playCurrentFileTrack();
      }
    }
    notifyUI();
  }

  function suspendForLock() {
    stopFileMusic();
    stopAmbientSynth();
    stopHubSanctuaryMusic();
    stopEnvironmentAudio();
    notifyUI();
  }

  function resumeFromLock() {
    if (unlocked && cfg.musicEnabled && !cfg.musicMuted) {
      startMusic();
    }
    notifyUI();
  }

  /* =====================================================================
     EXPRESSIVE TACTILE FOLEY & ACOUSTIC SOUND EFFECTS
     Warm wooden toybox impacts, realistic water foley, crystalline chimes,
     and silky studio UI clicks with subtle stereo spread.
     ===================================================================== */

  function normalizeMaterial(matOrSlip) {
    if (typeof matOrSlip === 'boolean') return matOrSlip ? 'ICE' : 'DEFAULT';
    return typeof matOrSlip === 'string' && matOrSlip ? matOrSlip.toUpperCase() : 'DEFAULT';
  }

  function playMetalRing(freq, startT, vol, dur, pan = 0) {
    const st = safeStartTime(startT);
    const partials = [
      [1.0, 1.0, dur],
      [1.87, 0.55, dur * 0.72],
      [2.93, 0.28, dur * 0.45]
    ];
    for (let i = 0; i < partials.length; i++) {
      const [mult, amp, pDur] = partials[i];
      const o = ctx.createOscillator();
      o.type = i === 0 ? 'triangle' : 'sine';
      o.frequency.setValueAtTime(freq * mult, st);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, st);
      g.gain.linearRampToValueAtTime(vol * amp, st + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, st + pDur);
      o.connect(g);
      sendOut(g, 0.24, pan);
      o.start(st);
      o.stop(st + pDur + 0.015);
    }
  }

  function playSurfaceFoley(material, intensity, isLand, pan = 0, pitchMult = 1.0, startOffset = 0) {
    const t = safeStartTime(ctx.currentTime + startOffset);
    const imp = clamp(intensity, 0.2, 1.15);
    const p = pitchMult * rand(0.96, 1.04);
    const mat = normalizeMaterial(material);

    if (mat === 'ICE') {
      playFilteredNoise(true, t, isLand ? (0.095 + imp * 0.05) : 0.088, 2800 * p, 4200 * p, 3.0, (isLand ? 0.135 : 0.098) * imp, 0.22, 'bandpass', pan, 0.01);
      playCrystalBell(1860 * p, t, (isLand ? 0.072 : 0.052) * imp, isLand ? 0.11 : 0.065, 0.24, pan);
      return;
    }

    if (mat === 'GRASS') {
      // Soft leafy rustle + muted springy earth pat
      playFilteredNoise(true, t, isLand ? (0.11 + imp * 0.05) : 0.072, 1950 * p, 3300 * p, 1.5, (isLand ? 0.145 : 0.098) * imp, 0.16, 'bandpass', pan, 0.008);
      if (isLand) {
        playFilteredNoise(true, t + 0.02, 0.09, 980 * p, 420, 1.1, 0.095 * imp, 0.12, 'bandpass', pan, 0.01);
      }
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime((isLand ? 96 : 108) * p, t);
      osc.frequency.exponentialRampToValueAtTime(42, t + (isLand ? 0.085 : 0.045));
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.0001, t);
      og.gain.linearRampToValueAtTime((isLand ? 0.14 : 0.088) * imp, t + 0.006);
      og.gain.exponentialRampToValueAtTime(0.0001, t + (isLand ? 0.095 : 0.052));
      osc.connect(og);
      sendOut(og, 0.08, pan);
      osc.start(t);
      osc.stop(t + 0.11);
      return;
    }

    if (mat === 'METAL') {
      playMetalRing((isLand ? 315 : 540) * p, t, (isLand ? 0.14 : 0.085) * imp, isLand ? 0.24 : 0.13, pan);
      playFilteredNoise(false, t, 0.022, 3400 * p, 2200, 2.2, (isLand ? 0.09 : 0.055) * imp, 0.12, 'bandpass', pan, 0.001);
      if (isLand) {
        const sub = ctx.createOscillator();
        sub.type = 'sine';
        sub.frequency.setValueAtTime(140 * p, t);
        sub.frequency.exponentialRampToValueAtTime(58, t + 0.11);
        const sg = ctx.createGain();
        sg.gain.setValueAtTime(0.0001, t);
        sg.gain.linearRampToValueAtTime(0.16 * imp, t + 0.004);
        sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
        sub.connect(sg);
        sendOut(sg, 0.18, pan);
        sub.start(t);
        sub.stop(t + 0.15);
      }
      return;
    }

    if (mat === 'GLASS') {
      playCrystalBell((isLand ? 1620 : 2240) * p, t, (isLand ? 0.105 : 0.068) * imp, isLand ? 0.18 : 0.10, 0.34, pan);
      playCrystalBell((isLand ? 2760 : 3480) * p, t + 0.004, (isLand ? 0.065 : 0.042) * imp, isLand ? 0.13 : 0.075, 0.30, pan * 0.5);
      playFilteredNoise(false, t, 0.015, 5200 * p, 3400, 2.8, (isLand ? 0.065 : 0.038) * imp, 0.14, 'bandpass', pan, 0.001);
      return;
    }

    if (mat === 'MUD') {
      // Wet thick squelchy suction plop
      playFilteredNoise(true, t, isLand ? (0.14 + imp * 0.06) : 0.085, 360 * p, 980 * p, 2.2, (isLand ? 0.17 : 0.105) * imp, 0.18, 'bandpass', pan, 0.008);
      spawnBubblePop(t + 0.016, 170 * p, 420 * p, (isLand ? 0.085 : 0.052) * imp, 0.065, pan);
      if (isLand) {
        spawnBubblePop(t + 0.052, 140 * p, 320 * p, 0.068 * imp, 0.072, -pan * 0.6);
      }
      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(92 * p, t);
      sub.frequency.exponentialRampToValueAtTime(36, t + (isLand ? 0.12 : 0.065));
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.0001, t);
      sg.gain.linearRampToValueAtTime((isLand ? 0.18 : 0.095) * imp, t + 0.006);
      sg.gain.exponentialRampToValueAtTime(0.0001, t + (isLand ? 0.13 : 0.075));
      sub.connect(sg);
      sendOut(sg, 0.14, pan);
      sub.start(t);
      sub.stop(t + 0.15);
      return;
    }

    if (mat === 'SNOW') {
      // Crisp wintry compressed snowpack crunch (dual staggered crystal crunch)
      playFilteredNoise(true, t, isLand ? 0.085 : 0.052, 2400 * p, 1150 * p, 1.9, (isLand ? 0.14 : 0.088) * imp, 0.14, 'bandpass', pan, 0.006);
      playFilteredNoise(true, t + 0.026, isLand ? 0.095 : 0.048, 3600 * p, 1850 * p, 2.4, (isLand ? 0.11 : 0.068) * imp, 0.14, 'bandpass', pan, 0.005);
      const pad = ctx.createOscillator();
      pad.type = 'sine';
      pad.frequency.setValueAtTime(78 * p, t);
      pad.frequency.exponentialRampToValueAtTime(34, t + 0.08);
      const pg = ctx.createGain();
      pg.gain.setValueAtTime(0.0001, t);
      pg.gain.linearRampToValueAtTime((isLand ? 0.12 : 0.052) * imp, t + 0.008);
      pg.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      pad.connect(pg);
      sendOut(pg, 0.08, pan);
      pad.start(t);
      pad.stop(t + 0.10);
      return;
    }

    if (mat === 'SAND') {
      // Granular dry shifting sand shhh-crunch
      playFilteredNoise(true, t, isLand ? (0.14 + imp * 0.05) : 0.082, 3200 * p, 1750 * p, 1.15, (isLand ? 0.15 : 0.092) * imp, 0.14, 'bandpass', pan, 0.01);
      playFilteredNoise(true, t + 0.015, isLand ? 0.10 : 0.055, 1150 * p, 520, 0.9, (isLand ? 0.10 : 0.055) * imp, 0.10, 'lowpass', pan, 0.008);
      return;
    }

    if (mat === 'WOOD') {
      // Warm hollow wooden plank / floorboard knock
      playWoodBar((isLand ? 196 : 246) * p, t, (isLand ? 0.145 : 0.11) * imp, isLand ? 0.11 : 0.065, 0.18, pan, 0.86);
      if (isLand) {
        playWoodBar(146 * p, t + 0.022, 0.115 * imp, 0.09, 0.16, -pan * 0.5, 0.75);
      }
      playFilteredNoise(true, t, 0.032, 1100 * p, 480, 1.4, (isLand ? 0.082 : 0.055) * imp, 0.08, 'bandpass', pan, 0.003);
      return;
    }

    if (mat === 'STONE') {
      // Hard resonant cobblestone tap + dry grit
      playWoodBar((isLand ? 380 : 560) * p, t, (isLand ? 0.12 : 0.088) * imp, isLand ? 0.062 : 0.036, 0.22, pan, 1.18);
      playFilteredNoise(false, t, isLand ? 0.048 : 0.024, 2100 * p, 840, 1.5, (isLand ? 0.105 : 0.068) * imp, 0.16, 'bandpass', pan, 0.002);
      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime((isLand ? 114 : 132) * p, t);
      sub.frequency.exponentialRampToValueAtTime(42, t + (isLand ? 0.09 : 0.045));
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.0001, t);
      sg.gain.linearRampToValueAtTime((isLand ? 0.165 : 0.10) * imp, t + 0.004);
      sg.gain.exponentialRampToValueAtTime(0.0001, t + (isLand ? 0.10 : 0.05));
      sub.connect(sg);
      sendOut(sg, 0.14, pan);
      sub.start(t);
      sub.stop(t + 0.12);
      return;
    }

    if (mat === 'DIRT') {
      // Dry gritty earth crunch + low ground pat
      playFilteredNoise(true, t, isLand ? (0.10 + imp * 0.05) : 0.055, 1080 * p, 390, 1.25, (isLand ? 0.145 : 0.092) * imp, 0.12, 'bandpass', pan, 0.005);
      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(98 * p, t);
      sub.frequency.exponentialRampToValueAtTime(38, t + (isLand ? 0.095 : 0.048));
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.0001, t);
      sg.gain.linearRampToValueAtTime((isLand ? 0.155 : 0.095) * imp, t + 0.005);
      sg.gain.exponentialRampToValueAtTime(0.0001, t + (isLand ? 0.11 : 0.056));
      sub.connect(sg);
      sendOut(sg, 0.10, pan);
      sub.start(t);
      sub.stop(t + 0.13);
      return;
    }

    if (mat === 'CARPET') {
      // Soft plush deadened wooly step (leveled with other floor materials)
      playFilteredNoise(true, t, isLand ? 0.085 : 0.048, 520 * p, 190, 0.85, (isLand ? 0.135 : 0.092) * imp, 0.06, 'lowpass', pan, 0.008);
      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(76 * p, t);
      sub.frequency.exponentialRampToValueAtTime(32, t + (isLand ? 0.08 : 0.045));
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.0001, t);
      sg.gain.linearRampToValueAtTime((isLand ? 0.135 : 0.092) * imp, t + 0.007);
      sg.gain.exponentialRampToValueAtTime(0.0001, t + (isLand ? 0.09 : 0.05));
      sub.connect(sg);
      sendOut(sg, 0.05, pan);
      sub.start(t);
      sub.stop(t + 0.10);
      return;
    }

    if (mat === 'SLIME') {
      // Wet elastic gelatinous bloop-squish
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(165 * p, t);
      osc.frequency.exponentialRampToValueAtTime((isLand ? 310 : 255) * p, t + 0.045);
      osc.frequency.exponentialRampToValueAtTime(118 * p, t + (isLand ? 0.13 : 0.085));
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.0001, t);
      og.gain.linearRampToValueAtTime((isLand ? 0.145 : 0.098) * imp, t + 0.008);
      og.gain.exponentialRampToValueAtTime(0.0001, t + (isLand ? 0.145 : 0.095));
      osc.connect(og);
      sendOut(og, 0.24, pan);
      osc.start(t);
      osc.stop(t + 0.16);
      spawnBubblePop(t + 0.022, 240 * p, 520 * p, (isLand ? 0.075 : 0.052) * imp, 0.058, pan);
      return;
    }

    // DEFAULT studio slate / classic shoe tap (leveled so landings stay balanced with all SFX)
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime((isLand ? (98 + imp * 26) : rand(112, 128)) * p, t);
    osc.frequency.exponentialRampToValueAtTime(isLand ? (34 + (1 - imp) * 12) : 44, t + (isLand ? (0.085 + imp * 0.07) : 0.045));
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t);
    og.gain.linearRampToValueAtTime(isLand ? (0.11 + imp * 0.08) : 0.108, t + (isLand ? 0.005 : 0.004));
    og.gain.exponentialRampToValueAtTime(0.0001, t + (isLand ? (0.10 + imp * 0.085) : 0.052));
    osc.connect(og);
    sendOut(og, isLand ? 0.14 : 0.08, pan);
    osc.start(t);
    osc.stop(t + (isLand ? 0.21 : 0.058));

    playFilteredNoise(
      true,
      t,
      isLand ? (0.085 + imp * 0.065) : 0.036,
      isLand ? (580 + imp * 750) : (rand(920, 1280) * p),
      isLand ? 190 : 620,
      isLand ? 0.9 : 1.5,
      isLand ? (0.075 + imp * 0.075) : 0.058,
      isLand ? 0.16 : 0.1,
      isLand ? 'lowpass' : 'bandpass',
      pan,
      isLand ? 0.005 : 0.004
    );
    if (isLand && imp > 0.52) {
      playWoodBar(138, t + 0.048, 0.072 * imp, 0.055, 0.1, rand(-0.15, 0.15), 0.72);
    }
  }

  // 1. Walking Footsteps (material-aware acoustic foley with stereo spread)
  function playStep(material = 'DEFAULT') {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const nowMs = performance.now();
    if (nowMs - throttle.step < 115) return;
    throttle.step = nowMs;

    stepFootToggle = 1 - stepFootToggle;
    const footPitch = stepFootToggle === 0 ? 1.0 : 1.09;
    const pan = stepFootToggle === 0 ? -0.14 : 0.14;
    playSurfaceFoley(material, 0.85, false, pan, footPitch, 0);
  }

  // 1b. Climbing ladder / vine rung tap (crisp hollow wooden rung knock)
  function playClimbStep() {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    stepFootToggle = 1 - stepFootToggle;
    const base = stepFootToggle ? 330 : 392;
    const pan = stepFootToggle ? -0.15 : 0.15;
    playWoodBar(base * rand(0.97, 1.03), t, 0.11, 0.075, 0.16, pan, 0.88);
    playFilteredNoise(true, t, 0.025, 1400, 900, 1.8, 0.042, 0.06, 'bandpass', pan, 0.003);
  }

  // 2. Jumping Sound (tactile organic spring-pop + material takeoff accent)
  function playJump(isWallJump = false, material = 'DEFAULT') {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    const p = rand(0.97, 1.03) * (isWallJump ? 1.14 : 1.0);
    const mat = normalizeMaterial(material);

    // Warm resonant upward wooden-pop lift
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(148 * p, t);
    osc.frequency.exponentialRampToValueAtTime(340 * p, t + 0.095);
    osc.frequency.exponentialRampToValueAtTime(295 * p, t + 0.14);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t);
    og.gain.linearRampToValueAtTime(0.14, t + 0.009);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.145);
    osc.connect(og);
    sendOut(og, 0.22);
    osc.start(t);
    osc.stop(t + 0.16);

    // Subtle crisp takeoff material push-off
    if (mat !== 'DEFAULT') {
      playSurfaceFoley(mat, 0.55, false, 0, 1.12, 0);
    } else {
      playWoodBar((isWallJump ? 440 : 293.66) * p, t, isWallJump ? 0.095 : 0.085, 0.055, 0.14, 0, 1.12);
    }

    // Silky cloth & air whoosh
    playFilteredNoise(true, t, 0.115, 480, 1750, 1.35, 0.075, 0.18, 'bandpass', 0, 0.014);
  }

  // 2b. Bouncy Spring Block launch (juicy elastic rubber-drum boing + harmonic chime)
  function playBounce(boosted = false) {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    const pitch = boosted ? 1.16 : 1.0;

    const osc = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoG = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(128 * pitch, t);
    osc.frequency.exponentialRampToValueAtTime(430 * pitch, t + 0.16);
    osc.frequency.exponentialRampToValueAtTime(329.63 * pitch, t + 0.30);
    lfo.frequency.value = boosted ? 25 : 22;
    lfoG.gain.setValueAtTime(boosted ? 32 : 28, t);
    lfoG.gain.exponentialRampToValueAtTime(1.5, t + 0.28);
    lfo.connect(lfoG);
    lfoG.connect(osc.frequency);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(boosted ? 0.175 : 0.165, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
    osc.connect(g);
    sendOut(g, 0.32);
    osc.start(t);
    lfo.start(t);
    osc.stop(t + 0.36);
    lfo.stop(t + 0.36);

    playWoodBar(587.33 * pitch, t + 0.018, boosted ? 0.105 : 0.095, 0.15, 0.28, 0, 1.04);
    if (boosted) {
      playWoodBar(783.99, t + 0.048, 0.088, 0.14, 0.26, 0, 1.06);
    }
  }

  // Light upward harmonic ping when the player holds Up during the 90ms post-bounce grace window
  function playBounceLift() {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    playWoodBar(783.99, t, 0.105, 0.14, 0.24, 0, 1.06);
    playFilteredNoise(true, t, 0.09, 680, 2100, 1.4, 0.068, 0.15, 'bandpass', 0, 0.01);
  }

  // 3. Fall Impact / Landing Sound (material-aware acoustic impact)
  function playLand(impact = 0.5, material = 'DEFAULT') {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const imp = clamp(impact, 0.15, 1.0);
    playSurfaceFoley(material, imp, true, 0, 1.0, 0);
  }

  // 3b. Editor live audition: crisp step-step-land sample for chosen solid surface sound
  function playSurfacePreview(material = 'DEFAULT') {
    unlock();
    if (cfg.sfxMuted || !ensureContext()) return;
    playSurfaceFoley(material, 0.88, false, -0.14, 1.0, 0);
    playSurfaceFoley(material, 0.92, false, 0.14, 1.09, 0.16);
    playSurfaceFoley(material, 0.72, true, 0, 0.98, 0.34);
  }

  // 3c. Cozy sit / lay settle cushion foley
  function playSit(isLay = false) {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    playFilteredNoise(true, t, isLay ? 0.14 : 0.095, isLay ? 620 : 820, 220, 0.9, 0.105, 0.14, 'lowpass', 0, 0.012);
    playWoodBar(isLay ? 220 : 285, t, 0.105, 0.07, 0.14, 0, 0.85);
  }

  // 4. Death Sound (expressive wooden-marionette collapse or deep underwater drown)
  function playDeath(reason = 'deadly') {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);

    if (reason === 'drown') {
      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(185, t);
      sub.frequency.exponentialRampToValueAtTime(48, t + 0.42);
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.0001, t);
      sg.gain.linearRampToValueAtTime(0.175, t + 0.02);
      sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
      sub.connect(sg);
      sendOut(sg, 0.42);
      sub.start(t);
      sub.stop(t + 0.48);

      playFilteredNoise(true, t, 0.38, 680, 140, 0.9, 0.14, 0.35, 'lowpass', 0, 0.02);
      for (let i = 0; i < 4; i++) {
        const f0 = rand(250, 480) - i * 25;
        spawnBubblePop(t + 0.03 + i * 0.065, f0, f0 * 1.85, 0.075 - i * 0.01, 0.055, (i % 2 === 0 ? -0.25 : 0.25));
      }
      return;
    }

    // Warm hollow descending wood-flute / toy tumble (no harsh buzzy sawtooth)
    const osc1 = ctx.createOscillator();
    osc1.type = 'triangle';
    const startF = reason === 'abyss' ? 293.66 : 349.23;
    osc1.frequency.setValueAtTime(startF, t);
    osc1.frequency.exponentialRampToValueAtTime(73.42, t + 0.38);

    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(1050, t);
    filt.frequency.exponentialRampToValueAtTime(160, t + 0.40);
    filt.Q.value = 1.6;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.165, t + 0.014);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
    osc1.connect(filt);
    filt.connect(g);
    sendOut(g, 0.32);
    osc1.start(t);
    osc1.stop(t + 0.44);

    // 4 stereo-scattered hollow wooden toy clacks
    const clacks = [
      [0.02, 523.25, -0.35],
      [0.085, 440.00, 0.30],
      [0.16, 349.23, -0.20],
      [0.245, 261.63, 0.18]
    ];
    clacks.forEach(([off, freq, pan], idx) => {
      playWoodBar(freq * rand(0.95, 1.05), t + off, 0.11 - idx * 0.014, 0.085, 0.22, pan, 0.82);
    });

    // Soft dusty poof
    playFilteredNoise(true, t, 0.22, 760, 140, 0.85, 0.12, 0.2, 'lowpass', 0, 0.01);
  }

  function playHurt() {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    // Punchy muted wooden knock + warm low impact thump
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(215, t);
    osc.frequency.exponentialRampToValueAtTime(78, t + 0.13);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(760, t);
    lp.frequency.exponentialRampToValueAtTime(180, t + 0.14);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.165, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    osc.connect(lp);
    lp.connect(g);
    sendOut(g, 0.2);
    osc.start(t);
    osc.stop(t + 0.18);

    playWoodBar(310 * rand(0.96, 1.04), t, 0.105, 0.06, 0.14, 0, 0.78);
    playFilteredNoise(true, t, 0.075, 1100, 320, 1.2, 0.09, 0.12, 'bandpass', 0, 0.004);
  }

  function playRespawn() {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    // Warm comforting D-major ascending revival bloom
    const notes = [293.66, 440.00, 587.33, 739.99];
    notes.forEach((f, i) => {
      const pan = -0.24 + i * 0.16;
      playCrystalBell(f, t + i * 0.055, 0.105, 0.34, 0.44, pan);
    });
    playFilteredNoise(true, t, 0.24, 420, 1650, 1.2, 0.065, 0.28, 'bandpass', 0, 0.04);
  }

  // 5. Liquid Sounds: Splash Entry / Exit, Liquid Jump, Swim Strokes, Breath & Gasp
  function spawnBubblePop(startT, startFreq, endFreq, vol = 0.075, dur = 0.058, pan = 0) {
    const st = safeStartTime(startT);
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(startFreq, st);
    o.frequency.exponentialRampToValueAtTime(endFreq, st + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, st);
    g.gain.linearRampToValueAtTime(vol, st + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, st + dur + 0.014);
    o.connect(g);
    sendOut(g, 0.36, pan);
    o.start(st);
    o.stop(st + dur + 0.022);
  }

  function spawnDropletPlink(startT, freq, vol = 0.055, pan = 0) {
    const st = safeStartTime(startT);
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(freq, st);
    o.frequency.exponentialRampToValueAtTime(freq * 1.56, st + 0.026);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, st);
    g.gain.linearRampToValueAtTime(vol, st + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, st + 0.036);
    o.connect(g);
    sendOut(g, 0.40, pan);
    o.start(st);
    o.stop(st + 0.044);
  }

  function playSplash(exiting = false, impact = 0.65, thick = false) {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const nowMs = performance.now();
    if (nowMs - throttle.splash < 140) return;
    throttle.splash = nowMs;

    const t = safeStartTime(ctx.currentTime);
    const imp = clamp(impact, 0.25, 1.15);
    const pMult = thick ? 0.62 : 1.0;

    if (exiting) {
      // Smooth upward surface-tension glug
      const breakOsc = ctx.createOscillator();
      breakOsc.type = 'sine';
      breakOsc.frequency.setValueAtTime(165 * pMult, t);
      breakOsc.frequency.exponentialRampToValueAtTime(420 * pMult, t + (thick ? 0.14 : 0.10));
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0.0001, t);
      bg.gain.linearRampToValueAtTime(0.125 * imp, t + 0.012);
      bg.gain.exponentialRampToValueAtTime(0.0001, t + (thick ? 0.20 : 0.15));
      breakOsc.connect(bg);
      sendOut(bg, 0.26);
      breakOsc.start(t);
      breakOsc.stop(t + 0.22);

      // Lightweight frothy shedding wash
      playFilteredNoise(true, t, 0.25, 680 * pMult, 2100 * pMult, 1.0, 0.145 * imp, 0.30, 'bandpass', 0, 0.018);

      // 2 stereo settling drips
      spawnDropletPlink(t + 0.065, rand(720, 1080) * pMult, 0.05 * imp, -0.25);
      spawnDropletPlink(t + 0.125, rand(900, 1340) * pMult, 0.04 * imp, 0.25);
      return;
    }

    // Entry Splash: 1. Warm water-cavity plunge bloop
    const gulp = ctx.createOscillator();
    gulp.type = 'sine';
    gulp.frequency.setValueAtTime((178 + imp * 48) * pMult, t);
    gulp.frequency.exponentialRampToValueAtTime(58 * pMult, t + 0.085);
    gulp.frequency.exponentialRampToValueAtTime(172 * pMult, t + 0.19);
    const gulpG = ctx.createGain();
    gulpG.gain.setValueAtTime(0.0001, t);
    gulpG.gain.linearRampToValueAtTime(0.16 * imp, t + 0.01);
    gulpG.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    gulp.connect(gulpG);
    sendOut(gulpG, 0.28);
    gulp.start(t);
    gulp.stop(t + 0.24);

    // 2. Velvety water-curtain wash (single lightweight bandpass graph)
    playFilteredNoise(true, t, 0.30, 1180 * pMult, 460 * pMult, 0.95, 0.175 * imp, 0.32, 'bandpass', 0, 0.016);

    // 3. 2-3 stereo underwater bubbles + 1 crisp droplet plink
    const bubbleCount = imp > 0.75 ? 3 : 2;
    for (let i = 0; i < bubbleCount; i++) {
      const f0 = rand(320, 620);
      spawnBubblePop(
        t + 0.03 + i * rand(0.042, 0.064),
        f0,
        f0 * rand(1.85, 2.2),
        rand(0.045, 0.072) * Math.min(1.05, imp + 0.1),
        rand(0.048, 0.068),
        (i % 2 === 0 ? -0.28 : 0.28)
      );
    }
    spawnDropletPlink(t + 0.15, rand(820, 1220), 0.042 * imp, rand(-0.2, 0.2));
  }

  function playLiquidJump() {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(195, t);
    o.frequency.exponentialRampToValueAtTime(520, t + 0.13);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.14, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    o.connect(g);
    sendOut(g, 0.32);
    o.start(t);
    o.stop(t + 0.18);

    playFilteredNoise(true, t, 0.24, 780, 2600, 1.1, 0.145, 0.34, 'bandpass', 0, 0.016);
    spawnBubblePop(t + 0.02, 440, 980, 0.07, 0.055, -0.2);
    spawnDropletPlink(t + 0.10, rand(860, 1220), 0.05, 0.24);
  }

  function playSwimStroke(upward = false) {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const nowMs = performance.now();
    if (nowMs - throttle.swim < 270) return;
    throttle.swim = nowMs;

    const t = safeStartTime(ctx.currentTime);
    const pan = rand(-0.22, 0.22);
    // Soft cupped-hand underwater displacement pulse
    const push = ctx.createOscillator();
    push.type = 'sine';
    push.frequency.setValueAtTime(upward ? 108 : 90, t);
    push.frequency.exponentialRampToValueAtTime(48, t + 0.11);
    const pg = ctx.createGain();
    pg.gain.setValueAtTime(0.0001, t);
    pg.gain.linearRampToValueAtTime(0.105, t + 0.026);
    pg.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
    push.connect(pg);
    sendOut(pg, 0.24, pan);
    push.start(t);
    push.stop(t + 0.15);

    playFilteredNoise(true, t, 0.22, upward ? 320 : 250, upward ? 840 : 620, 1.6, 0.125, 0.34, 'bandpass', pan, 0.04);
    const b0 = rand(280, 440);
    spawnBubblePop(t + 0.035, b0, b0 * 1.95, 0.055, 0.055, -pan);
  }

  function playBreathPop(remaining = 5) {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    const urgent = remaining <= 2;
    const baseF = urgent ? rand(540, 680) : rand(390, 510);
    spawnBubblePop(t, baseF, baseF * (urgent ? 2.2 : 1.92), urgent ? 0.115 : 0.102, 0.048, rand(-0.15, 0.15));
  }

  function playGasp() {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    playFilteredNoise(true, t, 0.17, 780, 2150, 1.4, 0.115, 0.22, 'bandpass', 0, 0.035);
    playCrystalBell(587.33, t + 0.02, 0.088, 0.18, 0.32, 0);
  }

  function playDrownHurt() {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(132, t);
    osc.frequency.exponentialRampToValueAtTime(52, t + 0.16);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 380;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.16, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    osc.connect(lp);
    lp.connect(g);
    sendOut(g, 0.30);
    osc.start(t);
    osc.stop(t + 0.20);

    const f0 = rand(270, 410);
    spawnBubblePop(t + 0.02, f0, f0 * 1.88, 0.065, 0.055, rand(-0.2, 0.2));
  }

  // 6. Creation Success Sound (warm wooden anchor + sparkling Dmaj9 celesta bloom)
  function playCreateSuccess() {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);

    // Warm marimba root anchor (D4)
    playWoodBar(293.66, t, 0.125, 0.45, 0.34, -0.15, 1.0);

    // Sparkling ascending Dmaj9 music-box cascade spread across stereo
    const notes = [587.33, 739.99, 880.00, 1108.73, 1318.51];
    notes.forEach((freq, i) => {
      const st = t + i * 0.048;
      const pan = -0.36 + (i / (notes.length - 1)) * 0.72;
      const dur = i === notes.length - 1 ? 0.75 : 0.40;
      playCrystalBell(freq, st, i === notes.length - 1 ? 0.12 : 0.098, dur, 0.48, pan);
    });
  }

  // 7. Cookie Crunch Sound on Block Delete (crisp, organic dry biscuit snap & wooden crumble)
  function playCookieCrunch() {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const nowMs = performance.now();
    if (nowMs - throttle.crunch < 48) return;
    throttle.crunch = nowMs;

    const t = safeStartTime(ctx.currentTime);
    const p = rand(0.94, 1.06);

    // Warm dry wooden bite weight
    playWoodBar(195 * p, t, 0.115, 0.045, 0.08, rand(-0.15, 0.15), 0.58);

    // 3 tight stereo-spread crispy biscuit fracture grains (leveled with block placement)
    const grains = [
      { off: 0.000, freq: 2350, q: 1.7, dur: 0.026, amp: 0.165, pan: -0.22 },
      { off: 0.022, freq: 1480, q: 2.0, dur: 0.030, amp: 0.145, pan: 0.24 },
      { off: 0.048, freq: 3150, q: 1.9, dur: 0.024, amp: 0.125, pan: -0.10 }
    ];
    for (let i = 0; i < grains.length; i++) {
      const gr = grains[i];
      const gt = t + gr.off + rand(0, 0.005);
      playFilteredNoise(false, gt, gr.dur, gr.freq * p, gr.freq * p * 0.78, gr.q, gr.amp, 0.08, 'bandpass', gr.pan, 0.0025);
    }
  }

  // 7a. Crumbling Block Foley (initial creak/rattle, crisp rock/wood shatter, soft fade-in reform)
  function playCrumbleShake() {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const nowMs = performance.now();
    if (nowMs - throttle.crumbleShake < 75) return;
    throttle.crumbleShake = nowMs;

    const t = safeStartTime(ctx.currentTime);
    const p = rand(0.94, 1.08);
    // Dry gritty creak + two small pebble rattles
    playWoodBar(168 * p, t, 0.11, 0.042, 0.06, rand(-0.18, 0.18), 0.52);
    playFilteredNoise(false, t, 0.032, 1850 * p, 1250 * p, 2.2, 0.125, 0.06, 'bandpass', -0.14, 0.003);
    playFilteredNoise(false, t + 0.038, 0.028, 2450 * p, 1650 * p, 2.1, 0.10, 0.05, 'bandpass', 0.16, 0.003);
  }

  function playCrumbleBreak() {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const nowMs = performance.now();
    if (nowMs - throttle.crumbleBreak < 55) return;
    throttle.crumbleBreak = nowMs;

    const t = safeStartTime(ctx.currentTime);
    const p = rand(0.92, 1.06);
    // Low hollow drop + cascading dry fracture pebbles
    playWoodBar(138 * p, t, 0.13, 0.072, 0.12, rand(-0.14, 0.14), 0.48);
    playWoodBar(225 * p, t + 0.018, 0.105, 0.048, 0.09, rand(-0.22, 0.22), 0.62);
    const grains = [
      { off: 0.000, freq: 1950, q: 1.5, dur: 0.036, amp: 0.16, pan: -0.24 },
      { off: 0.024, freq: 1220, q: 1.8, dur: 0.044, amp: 0.145, pan: 0.22 },
      { off: 0.056, freq: 2780, q: 2.0, dur: 0.032, amp: 0.12, pan: -0.12 },
      { off: 0.092, freq: 1580, q: 2.2, dur: 0.034, amp: 0.095, pan: 0.18 }
    ];
    for (let i = 0; i < grains.length; i++) {
      const gr = grains[i];
      const gt = t + gr.off + rand(0, 0.006);
      playFilteredNoise(false, gt, gr.dur, gr.freq * p, gr.freq * p * 0.72, gr.q, gr.amp, 0.10, 'bandpass', gr.pan, 0.002);
    }
  }

  function playCrumbleReform() {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const nowMs = performance.now();
    if (nowMs - throttle.crumbleReform < 95) return;
    throttle.crumbleReform = nowMs;

    const t = safeStartTime(ctx.currentTime);
    const p = rand(0.97, 1.04);
    // Crisp airy pop as block finishes fading back in
    playCrystalBell(523.25 * p, t, 0.095, 0.22, 0.34, rand(-0.18, 0.18));
    playWoodBar(330 * p, t + 0.012, 0.108, 0.04, 0.08, rand(-0.12, 0.12), 0.72);
  }

  // 7b. Place Block / Background Effect Placement (tactile woodblock snap or airy shimmer)
  function playPlaceBlock(isBgEffect = false) {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const nowMs = performance.now();
    if (nowMs - throttle.place < 36) return;
    throttle.place = nowMs;

    const t = safeStartTime(ctx.currentTime);
    if (isBgEffect) {
      // Soft atmospheric shimmer bloom (D5 + A5) leveled cleanly with block snaps
      playCrystalBell(587.33 * rand(0.99, 1.01), t, 0.108, 0.42, 0.48, -0.2);
      playCrystalBell(880.00 * rand(0.99, 1.01), t + 0.045, 0.095, 0.46, 0.50, 0.2);
      playFilteredNoise(true, t, 0.22, 900, 1800, 1.2, 0.052, 0.32, 'bandpass', 0, 0.05);
      return;
    }

    // Tactile wooden-toy block snap
    const p = rand(0.97, 1.03);
    playWoodBar(355 * p, t, 0.125, 0.058, 0.14, rand(-0.10, 0.10), 0.76);
    playFilteredNoise(false, t, 0.016, 2400 * p, 1400 * p, 1.8, 0.055, 0.05, 'bandpass', 0, 0.002);
  }

  // 7c. Block Pickup / Redo (crisp bouncy two-note wooden pop)
  function playPickup() {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    const p = rand(0.985, 1.015);
    playWoodBar(440 * p, t, 0.118, 0.065, 0.18, -0.1, 1.15);
    playWoodBar(659.25 * p, t + 0.028, 0.112, 0.09, 0.24, 0.12, 1.04);
  }

  // 8. Deselect / Undo Sound (soft downward wooden tuck + velvety air flick)
  function playDeselect() {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    const p = rand(0.985, 1.015);
    playWoodBar(587.33 * p, t, 0.114, 0.075, 0.20, 0.1, 0.9);
    playWoodBar(392.00 * p, t + 0.034, 0.11, 0.095, 0.22, -0.12, 0.86);
    playFilteredNoise(true, t, 0.085, 1650, 520, 1.25, 0.058, 0.18, 'bandpass', 0, 0.01);
  }

  // 8b. Held Block Rotate / Flip Click (crisp tactile wooden tick + airy card-flip snap on mirror)
  function playRotate(isFlip = false) {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    const p = rand(0.985, 1.015);
    if (isFlip) {
      playWoodBar(520 * p, t, 0.114, 0.048, 0.12, -0.12, 1.08);
      playWoodBar(780 * p, t + 0.026, 0.11, 0.058, 0.16, 0.12, 1.04);
      playFilteredNoise(true, t, 0.068, 1200, 2800, 1.6, 0.055, 0.10, 'bandpass', 0, 0.008);
    } else {
      playWoodBar(620 * p, t, 0.118, 0.044, 0.10, 0, 0.92);
      playFilteredNoise(false, t, 0.018, 2900 * p, 1900 * p, 2.0, 0.052, 0.05, 'bandpass', 0, 0.002);
    }
  }

  // 8c. Pixo Mascot Soft Voice Bloops & Step-Complete Cheer (respects SFX volume & mute)
  let lastPixoVoiceMs = 0;
  const PIXO_VOICE_NOTES = [587.33, 659.25, 739.99, 880.00, 739.99, 659.25, 987.77, 880.00];
  function playPixoVoice(charIdx = 0) {
    if (!unlocked || cfg.sfxMuted || cfg.sfxVol <= 0.001 || !ensureContext()) return;
    const nowMs = performance.now();
    if (nowMs - lastPixoVoiceMs < 54) return;
    lastPixoVoiceMs = nowMs;

    const t = safeStartTime(ctx.currentTime);
    const baseFreq = PIXO_VOICE_NOTES[Math.abs(charIdx | 0) % PIXO_VOICE_NOTES.length] * rand(0.99, 1.01);

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(baseFreq * 0.96, t);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.05, t + 0.034);

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(baseFreq * 0.5, t);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1850, t);

    const subGain = ctx.createGain();
    subGain.gain.value = 0.28;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(0.11, t + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.046);

    osc.connect(lp);
    sub.connect(subGain);
    subGain.connect(lp);
    lp.connect(env);
    routeOut(env, sfxGain, sfxReverb, 0.14, -0.24);

    osc.start(t);
    sub.start(t);
    osc.stop(t + 0.052);
    sub.stop(t + 0.052);
  }

  function playPixoCheer() {
    if (!unlocked || cfg.sfxMuted || cfg.sfxVol <= 0.001 || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    const notes = [587.33, 739.99, 880.00, 1174.66];
    for (let i = 0; i < notes.length; i++) {
      const st = t + i * 0.044;
      playCrystalBell(notes[i], st, i === notes.length - 1 ? 0.12 : 0.105, i === notes.length - 1 ? 0.34 : 0.18, 0.28, -0.22 + i * 0.06);
    }
  }

  // 9. Tactile Button Sounds (precision dark-studio mechanical switch click — rock-solid equal loudness on every press!)
  function playButton(variant = 'default') {
    if (cfg.sfxMuted) return;
    if (!unlocked) unlock(false);
    if (!ensureContext()) return;
    const nowMs = performance.now();
    if (nowMs - throttle.btn < 28 || nowMs - throttle.err < 95) return;
    throttle.btn = nowMs;

    const t = safeStartTime(ctx.currentTime);
    // Subtle equal-loudness-compensated pitch inflection per variant (zero quiet 'soft' drops & zero random jitter!)
    const baseF = variant === 'primary' ? 640 : (variant === 'soft' ? 540 : 590);
    const amp = variant === 'primary' ? 0.118 : (variant === 'soft' ? 0.122 : 0.120);

    playWoodBar(baseF, t, amp, 0.046, 0.08, 0, 0.68);
    playFilteredNoise(false, t, 0.018, 2950, 2050, 1.9, 0.052, 0.04, 'bandpass', 0, 0.002);
  }

  // 9b. Soft Acoustic Error / Blocked Action Cue (warm muted low descending double wood-tap)
  function playError() {
    if (!unlocked || cfg.sfxMuted || cfg.sfxVol <= 0.001 || !ensureContext()) return;
    const nowMs = performance.now();
    if (nowMs - throttle.err < 115) return;
    throttle.err = nowMs;

    const t = safeStartTime(ctx.currentTime);
    const notes = [261.63, 196.00];
    for (let i = 0; i < notes.length; i++) {
      const st = t + i * 0.062;
      const freq = notes[i];

      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, st);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.94, st + 0.072);

      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(freq * 0.5, st);

      const subG = ctx.createGain();
      subG.gain.value = 0.34;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(i === 0 ? 780 : 620, st);
      lp.frequency.exponentialRampToValueAtTime(340, st + 0.085);
      lp.Q.value = 0.7;

      const env = ctx.createGain();
      const peak = i === 0 ? 0.115 : 0.108;
      const dur = i === 0 ? 0.072 : 0.095;
      env.gain.setValueAtTime(0.0001, st);
      env.gain.linearRampToValueAtTime(peak, st + 0.005);
      env.gain.exponentialRampToValueAtTime(0.0001, st + dur);

      osc.connect(lp);
      sub.connect(subG);
      subG.connect(lp);
      lp.connect(env);
      routeOut(env, sfxGain, sfxReverb, 0.09, i === 0 ? -0.06 : 0.06);

      osc.start(st);
      sub.start(st);
      osc.stop(st + dur + 0.02);
      sub.stop(st + dur + 0.02);
    }
  }

  // 10. Menu Swipe Away / Restore Sound (velvety air swoosh + crisp wooden dock snap)
  function playMenuSwipe(hiding = true) {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    playFilteredNoise(
      true,
      t,
      0.18,
      hiding ? 1850 : 360,
      hiding ? 320 : 1750,
      1.25,
      0.115,
      0.22,
      'bandpass',
      hiding ? 0.2 : -0.2,
      0.04
    );
    const st = hiding ? t + 0.025 : t + 0.085;
    playWoodBar(hiding ? 440 : 523.25, st, 0.112, 0.075, 0.18, 0, hiding ? 0.72 : 1.18);
  }

  // Extra tactile toybox foley for Body & Gear Equip / Swap / Unequip, Gatherables, Switches, Portals, Emitters
  function playBodyEquip(kindOrBool = true) {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    const mode = typeof kindOrBool === 'string'
      ? kindOrBool
      : (kindOrBool ? 'equip' : 'unequip');
    const isUnequip = mode === 'unequip';
    const isSwap = mode === 'swap';
    playFilteredNoise(
      true,
      t,
      isSwap ? 0.13 : 0.11,
      isUnequip ? 1350 : 620,
      isUnequip ? 480 : (isSwap ? 2350 : 2050),
      1.25,
      0.068,
      0.18,
      'bandpass',
      0,
      0.018
    );
    const seq = isUnequip
      ? [587.33, 440.00, 349.23]
      : (isSwap ? [440.00, 587.33, 880.00] : [392.00, 587.33, 739.99]);
    seq.forEach((f, i) => {
      playWoodBar(f, t + i * (isSwap ? 0.036 : 0.044), isUnequip ? 0.105 : 0.112, 0.16, 0.28, (i - 1) * 0.18, isUnequip ? 0.94 : 1.04);
    });
    if (!isUnequip) {
      playCrystalBell(isSwap ? 1174.66 : 1108.73, t + 0.085, 0.085, 0.22, 0.34, 0.12);
    }
  }

  function playGearEquip(slot = 'BODY', kind = 'equip') {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    const isUnequip = kind === 'unequip';
    const isSwap = kind === 'swap';
    const sk = String(slot || 'BODY').toUpperCase();

    if (sk === 'HOLD') {
      // Snappy unsheathe / flourish draw or tidy pocket tuck
      playFilteredNoise(
        false,
        t,
        isSwap ? 0.095 : 0.075,
        isUnequip ? 1850 : 950,
        isUnequip ? 620 : 2850,
        1.7,
        0.065,
        0.12,
        'bandpass',
        0.12,
        0.008
      );
      if (isUnequip) {
        playWoodBar(523.25, t + 0.012, 0.105, 0.06, 0.14, 0.08, 0.78);
        playWoodBar(349.23, t + 0.042, 0.100, 0.075, 0.16, -0.05, 0.85);
      } else {
        playWoodBar(isSwap ? 493.88 : 440.00, t + 0.01, 0.105, 0.055, 0.14, 0.08, 1.15);
        playWoodBar(659.25, t + 0.042, 0.112, 0.11, 0.20, 0.14, 1.08);
        playCrystalBell(1318.51, t + 0.056, 0.065, 0.14, 0.24, 0.18);
      }
      return;
    }

    if (sk === 'HAT') {
      playFilteredNoise(true, t, 0.08, isUnequip ? 1100 : 1650, isUnequip ? 2100 : 880, 1.3, 0.058, 0.14, 'bandpass', 0, 0.012);
      if (isUnequip) {
        playWoodBar(659.25, t + 0.01, 0.105, 0.08, 0.18, -0.08, 0.84);
        playWoodBar(493.88, t + 0.048, 0.100, 0.09, 0.18, 0.06, 0.88);
      } else {
        playWoodBar(523.25, t + 0.032, 0.108, 0.075, 0.18, 0, 1.18);
        playWoodBar(783.99, t + 0.072, 0.112, 0.12, 0.24, 0.08, 1.04);
      }
      return;
    }

    if (sk === 'FACE') {
      playFilteredNoise(false, t, 0.055, isUnequip ? 2200 : 1400, isUnequip ? 1100 : 2900, 2.0, 0.052, 0.12, 'bandpass', 0.05, 0.006);
      if (isUnequip) {
        playWoodBar(698.46, t + 0.01, 0.105, 0.065, 0.16, 0, 0.86);
      } else {
        playWoodBar(587.33, t + 0.012, 0.105, 0.065, 0.16, 0, 1.14);
        playCrystalBell(1567.98, t + 0.048, 0.085, 0.18, 0.28, 0.1);
      }
      return;
    }

    if (sk === 'BACK') {
      // Airy cape / wing unfurl swoosh
      playFilteredNoise(true, t, 0.13, isUnequip ? 1500 : 520, isUnequip ? 520 : 1900, 1.1, 0.078, 0.22, 'bandpass', -0.1, 0.024);
      if (isUnequip) {
        playWoodBar(587.33, t + 0.015, 0.105, 0.09, 0.20, -0.1, 0.88);
        playWoodBar(440.00, t + 0.058, 0.100, 0.10, 0.20, -0.15, 0.90);
      } else {
        playWoodBar(440.00, t + 0.02, 0.105, 0.10, 0.22, -0.12, 1.06);
        playWoodBar(659.25, t + 0.062, 0.112, 0.14, 0.26, -0.06, 1.02);
      }
      return;
    }

    if (sk === 'COMPANION') {
      playFilteredNoise(true, t, 0.10, isUnequip ? 1600 : 750, isUnequip ? 600 : 2400, 1.35, 0.062, 0.24, 'bandpass', -0.12, 0.016);
      if (isUnequip) {
        playCrystalBell(880.00, t + 0.008, 0.102, 0.16, 0.30, -0.12);
        playCrystalBell(587.33, t + 0.052, 0.095, 0.18, 0.30, -0.18);
      } else {
        playCrystalBell(739.99, t + 0.01, 0.100, 0.18, 0.32, -0.14);
        playCrystalBell(1108.73, t + 0.048, 0.108, 0.22, 0.36, 0.06);
        playCrystalBell(1479.98, t + 0.092, 0.095, 0.24, 0.38, 0.18);
      }
      return;
    }

    if (sk === 'MOUNT') {
      playFilteredNoise(true, t, 0.09, isUnequip ? 900 : 480, isUnequip ? 1850 : 1250, 1.15, 0.072, 0.16, 'bandpass', 0, 0.012);
      if (isUnequip) {
        playWoodBar(523.25, t + 0.01, 0.108, 0.08, 0.16, 0, 1.15);
      } else {
        playWoodBar(261.63, t + 0.015, 0.115, 0.09, 0.18, 0, 0.86);
        playWoodBar(392.00, t + 0.052, 0.108, 0.11, 0.22, 0, 1.08);
      }
      return;
    }

    // Default BODY wearable (shirt / coat / armor): cozy cloth brush + snug pop
    playFilteredNoise(true, t, 0.085, isUnequip ? 1450 : 680, isUnequip ? 540 : 1700, 1.25, 0.065, 0.16, 'bandpass', 0, 0.014);
    if (isUnequip) {
      playWoodBar(523.25, t + 0.012, 0.105, 0.08, 0.18, 0, 0.85);
      playWoodBar(392.00, t + 0.048, 0.100, 0.09, 0.18, 0, 0.90);
    } else {
      playWoodBar(392.00, t + 0.018, 0.108, 0.09, 0.18, -0.05, 1.12);
      playWoodBar(587.33, t + 0.054, 0.112, 0.12, 0.22, 0.06, 1.04);
    }
  }

  function playCollect() {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    const seq = [739.99, 1108.73, 1479.98];
    seq.forEach((f, i) => {
      playCrystalBell(f, t + i * 0.038, 0.108, 0.28, 0.42, (i - 1) * 0.25);
    });
  }

  function playSwitch(on = true) {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    // Two-stage tactile lever click
    playFilteredNoise(false, t, 0.016, 2800, 1800, 2.0, 0.058, 0.06, 'bandpass', 0, 0.002);
    playWoodBar(on ? 392.00 : 523.25, t, 0.118, 0.048, 0.14, 0, on ? 1.24 : 0.74);
    playWoodBar(on ? 587.33 : 349.23, t + 0.026, 0.112, 0.075, 0.18, 0, 1.0);
  }

  function playPortal() {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    playFilteredNoise(true, t, 0.28, 420, 2200, 1.4, 0.095, 0.42, 'bandpass', 0, 0.04);
    const freqs = [293.66, 440.00, 587.33, 880.00];
    freqs.forEach((f, i) => {
      const st = t + i * 0.036;
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(f, st);
      o.frequency.exponentialRampToValueAtTime(f * 1.38, st + 0.24);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, st);
      g.gain.linearRampToValueAtTime(0.098, st + 0.022);
      g.gain.exponentialRampToValueAtTime(0.0001, st + 0.28);
      o.connect(g);
      sendOut(g, 0.48, -0.35 + i * 0.23);
      o.start(st);
      o.stop(st + 0.30);
    });
  }

  function playPeerTransition(kind = 'enter', volScale = 1) {
    if (!unlocked || cfg.sfxMuted || cfg.sfxVol <= 0.001 || !ensureContext()) return;
    const v = clamp(Number(volScale) || 1, 0.12, 1.0);
    const t = safeStartTime(ctx.currentTime);
    if (kind === 'warp_out' || kind === 'warp_in') {
      const freqs = kind === 'warp_out' ? [587.33, 739.99, 987.77] : [392.00, 587.33, 880.00];
      playFilteredNoise(true, t, 0.20, kind === 'warp_out' ? 600 : 1900, kind === 'warp_out' ? 2400 : 520, 1.5, 0.075 * v, 0.36, 'bandpass', 0, 0.03);
      freqs.forEach((f, i) => {
        const st = t + i * 0.032;
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(f, st);
        o.frequency.exponentialRampToValueAtTime(kind === 'warp_out' ? f * 1.32 : f * 1.12, st + 0.20);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, st);
        g.gain.linearRampToValueAtTime(0.088 * v, st + 0.018);
        g.gain.exponentialRampToValueAtTime(0.0001, st + 0.24);
        o.connect(g);
        sendOut(g, 0.44, -0.22 + i * 0.22);
        o.start(st);
        o.stop(st + 0.26);
      });
      return;
    }
    if (kind === 'logoff') {
      // Crisp retro studio power-down: soft CRT dip + descending warm triad + quiet latch click
      playFilteredNoise(true, t, 0.22, 1600, 260, 1.8, 0.072 * v, 0.30, 'bandpass', 0, 0.02);
      const glide = ctx.createOscillator();
      glide.type = 'triangle';
      glide.frequency.setValueAtTime(420, t);
      glide.frequency.exponentialRampToValueAtTime(98, t + 0.34);
      const gg = ctx.createGain();
      gg.gain.setValueAtTime(0.0001, t);
      gg.gain.linearRampToValueAtTime(0.095 * v, t + 0.02);
      gg.gain.exponentialRampToValueAtTime(0.0001, t + 0.36);
      glide.connect(gg);
      sendOut(gg, 0.34, 0);
      glide.start(t);
      glide.stop(t + 0.38);
      const notes = [659.25, 493.88, 329.63];
      notes.forEach((f, i) => {
        playCrystalBell(f, t + i * 0.072, 0.082 * v, 0.24, 0.38, -0.18 + i * 0.18);
      });
      playFilteredNoise(false, t + 0.24, 0.014, 2400, 900, 2.2, 0.055 * v, 0.08, 'bandpass', 0, 0.001);
      return;
    }
    if (kind === 'leave') {
      // Ethereal descending veil chime
      playFilteredNoise(true, t, 0.24, 1500, 420, 1.4, 0.068 * v, 0.42, 'bandpass', 0, 0.035);
      const notes = [880.00, 659.25, 523.25];
      notes.forEach((f, i) => {
        playCrystalBell(f, t + i * 0.055, 0.088 * v, 0.28, 0.46, 0.20 - i * 0.20);
      });
      return;
    }
    // 'enter': warm ascending arrival shimmer
    playFilteredNoise(true, t, 0.24, 480, 1950, 1.4, 0.068 * v, 0.44, 'bandpass', 0, 0.035);
    const notes = [523.25, 659.25, 783.99, 1046.50];
    notes.forEach((f, i) => {
      playCrystalBell(f, t + i * 0.045, 0.088 * v, 0.30, 0.48, -0.24 + i * 0.16);
    });
  }

  function playEmit() {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    playWoodBar(520 * rand(0.97, 1.03), t, 0.118, 0.07, 0.16, 0, 0.56);
    playFilteredNoise(true, t, 0.065, 1800, 620, 1.5, 0.065, 0.14, 'bandpass', 0, 0.004);
  }

  // Tactile magnetic rail slide + crisp mechanical snap click + chime
  function playSwitchSnap() {
    if (!unlocked || cfg.sfxMuted || cfg.sfxVol <= 0.001 || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    // Soft magnetic rail glide into crisp mechanical latch click
    playFilteredNoise(true, t, 0.065, 580, 2400, 1.8, 0.055, 0.12, 'bandpass', 0, 0.012);
    const snapT = t + 0.048;
    // Crisp high transient snap
    playFilteredNoise(false, snapT, 0.014, 3800, 1600, 2.4, 0.088, 0.06, 'bandpass', 0, 0.001);
    // Low tactile magnetic thud
    const thud = ctx.createOscillator();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(195, snapT);
    thud.frequency.exponentialRampToValueAtTime(76, snapT + 0.055);
    const thudG = ctx.createGain();
    thudG.gain.setValueAtTime(0.0001, snapT);
    thudG.gain.linearRampToValueAtTime(0.125, snapT + 0.003);
    thudG.gain.exponentialRampToValueAtTime(0.0001, snapT + 0.062);
    thud.connect(thudG);
    routeOut(thudG, sfxGain, sfxReverb, 0.06, 0);
    thud.start(snapT);
    thud.stop(snapT + 0.07);
    // Bright dual-harmonic confirmation snap (wooden click + crystal harmonic)
    playWoodBar(784.0, snapT, 0.118, 0.052, 0.14, -0.08, 1.18);
    playCrystalBell(1174.66, snapT + 0.014, 0.095, 0.24, 0.24, 0.08);
  }

  // Deep tactile TNT / physics explosion (sub punch + mid crackle + debris wash)
  function playExplosion(intensity = 1.0) {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    const imp = clamp(intensity, 0.4, 1.25);
    // Deep sub-bass punch
    const sub = ctx.createOscillator();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(118 * imp, t);
    sub.frequency.exponentialRampToValueAtTime(28, t + 0.34);
    const subG = ctx.createGain();
    subG.gain.setValueAtTime(0.0001, t);
    subG.gain.linearRampToValueAtTime(0.22 * imp, t + 0.008);
    subG.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
    sub.connect(subG);
    sendOut(subG, 0.22, 0);
    sub.start(t);
    sub.stop(t + 0.42);
    // Sharp mid-band crack + rolling low-passed roar
    playFilteredNoise(false, t, 0.085, 2200, 480, 1.2, 0.16 * imp, 0.24, 'bandpass', rand(-0.15, 0.15), 0.002);
    playFilteredNoise(true, t + 0.012, 0.44, 620, 140, 0.75, 0.18 * imp, 0.36, 'lowpass', 0, 0.01);
  }

  // Crisp pneumatic / mechanical piston thump + hiss
  function playPiston(extending = true) {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    playWoodBar(extending ? 240 : 185, t, 0.12, 0.06, 0.12, 0, extending ? 1.28 : 0.78);
    playFilteredNoise(false, t, 0.075, extending ? 2100 : 1400, extending ? 900 : 620, 1.8, 0.078, 0.12, 'bandpass', 0, 0.004);
  }

  // Precision wire / mechanical joint latch click
  function playWire(connect = true) {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    playCrystalBell(connect ? 880 : 523.25, t, 0.108, 0.11, 0.18, connect ? 0.12 : -0.12);
    playWoodBar(connect ? 640 : 420, t + 0.018, 0.105, 0.046, 0.08, 0, 1.0);
  }

  // Physics freeze / unfreeze lock chime
  function playFreeze(frozen = true) {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    playCrystalBell(frozen ? 1318.5 : 784, t, 0.108, 0.16, 0.22, 0);
    playCrystalBell(frozen ? 1760 : 587.3, t + 0.032, 0.098, 0.14, 0.20, 0.08);
  }

  // Playful hollow glass-pixel cube poke / bounce pop for the 3D start screen cube
  function playCubePoke(pitchMult = 1) {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    const base = 360 * clamp(pitchMult, 0.75, 1.55);
    playWoodBar(base, t, 0.118, 0.085, 0.24, rand(-0.14, 0.14), 1.24);
    playCrystalBell(base * 2.5, t + 0.012, 0.085, 0.13, 0.28, rand(-0.18, 0.18));
  }

  /* =====================================================================
     11. PROCEDURAL ENVIRONMENTAL SOUNDSCAPE ENGINE (ALL 9 ENVIRONMENTALS)
     Continuous warm stereo beds (RAIN, WIND air, STEAM, RISING HEAT, MIST)
     paired with organic periodic sound events (swelling WIND gusts, rain
     patter & distant heavy-rain thunder, snowy crystal flurries, ember
     crackles, steam puffs, meadow dust rustles, cloud swells).
     Routes through sfxGain & sfxReverb; automatically ducks in BUILD/modals.
     ===================================================================== */
  const envAudio = {
    ready: false,
    bus: null,
    beds: null, // { rainBody, rainAir, windAir, steam, heat, mist }
    lfoPhase: 0,
    timers: {
      windGust: 0.7,
      rainDrop: 0.18,
      thunder: 14.0,
      snow: 2.2,
      steamPuff: 1.4,
      heatCrackle: 0.55,
      mist: 3.4,
      dust: 2.8,
      cloud: 3.6
    },
    lastTargets: { rain: 0, wind: 0, steam: 0, heat: 0, mist: 0, scale: 0 },
    eventCounts: {
      windGust: 0,
      rainDrop: 0,
      thunder: 0,
      snow: 0,
      steamPuff: 0,
      heatCrackle: 0,
      mist: 0,
      dust: 0,
      cloud: 0,
      star: 0
    }
  };

  function makeEnvBed(pink, filterType, freq, Q, pan, wet = 0.22) {
    const src = makeNoise(pink);
    const filt = ctx.createBiquadFilter();
    filt.type = filterType;
    filt.frequency.value = freq;
    filt.Q.value = Q;
    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    src.connect(filt);
    filt.connect(gain);
    let out = gain;
    if (hasStereoPanner && Math.abs(pan) > 0.01) {
      const p = ctx.createStereoPanner();
      p.pan.value = clamp(pan, -0.9, 0.9);
      gain.connect(p);
      out = p;
    }
    out.connect(envAudio.bus);
    if (wet > 0 && sfxReverb) {
      const wG = ctx.createGain();
      wG.gain.value = wet;
      out.connect(wG);
      wG.connect(sfxReverb);
    }
    src.start(ctx.currentTime, rand(0, 1.5));
    return { src, filt, gain };
  }

  function ensureEnvBeds() {
    if (envAudio.ready && envAudio.bus && envAudio.beds) return true;
    if (!ctx || !sfxGain || !pinkBuf || !whiteBuf) return false;
    const bus = ctx.createGain();
    bus.gain.value = 1;
    bus.connect(sfxGain);
    envAudio.bus = bus;
    envAudio.beds = {
      rainBody: makeEnvBed(true, 'bandpass', 780, 0.68, -0.18, 0.26),
      rainAir: makeEnvBed(false, 'bandpass', 2650, 0.95, 0.22, 0.22),
      windAir: makeEnvBed(true, 'bandpass', 290, 1.85, 0, 0.34),
      steam: makeEnvBed(false, 'bandpass', 2750, 1.35, 0.08, 0.22),
      heat: makeEnvBed(true, 'lowpass', 145, 0.75, 0, 0.14),
      mist: makeEnvBed(true, 'bandpass', 210, 1.15, -0.1, 0.44)
    };
    envAudio.ready = true;
    return true;
  }

  function stopEnvironmentAudio() {
    envAudio.lastTargets.rain = 0;
    envAudio.lastTargets.wind = 0;
    envAudio.lastTargets.steam = 0;
    envAudio.lastTargets.heat = 0;
    envAudio.lastTargets.mist = 0;
    envAudio.lastTargets.scale = 0;
    if (!envAudio.ready || !ctx || !envAudio.beds) return;
    const now = ctx.currentTime;
    for (const k in envAudio.beds) {
      const b = envAudio.beds[k];
      if (!b || !b.gain) continue;
      try {
        b.gain.gain.cancelScheduledValues(now);
        b.gain.gain.setTargetAtTime(0.0001, now, 0.12);
      } catch (_) {}
    }
  }

  // Periodic swelling wind gust (bandpass whoosh + subtle resonant wind whistle panning with wind direction)
  function playEnvWindGust(strengthNorm, windDirSign, scale) {
    const t = ctx.currentTime;
    const dur = rand(1.75, 3.35) * (0.9 + strengthNorm * 0.22);
    const peakT = t + dur * rand(0.32, 0.44);
    const vol = clamp((0.048 + strengthNorm * 0.072) * scale, 0.008, 0.145);

    // Main velvety pink-noise whoosh
    const src = makeNoise(true);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = rand(2.4, 3.8);
    const fLow = rand(165, 240);
    const fPeak = rand(460, 720) + strengthNorm * 240;
    bp.frequency.setValueAtTime(fLow, t);
    bp.frequency.exponentialRampToValueAtTime(fPeak, peakT);
    bp.frequency.exponentialRampToValueAtTime(fLow * 0.88, t + dur);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, peakT);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    src.connect(bp);
    bp.connect(g);
    if (hasStereoPanner) {
      const panner = ctx.createStereoPanner();
      const dir = windDirSign || (Math.random() < 0.5 ? 1 : -1);
      panner.pan.setValueAtTime(-dir * 0.45, t);
      panner.pan.linearRampToValueAtTime(dir * 0.45, t + dur);
      g.connect(panner);
      panner.connect(sfxGain);
      if (sfxReverb) {
        const wG = ctx.createGain();
        wG.gain.value = 0.36;
        panner.connect(wG);
        wG.connect(sfxReverb);
      }
    } else {
      sendOut(g, 0.36, 0);
    }
    src.start(t, rand(0, 1.3), dur + 0.06);

    // Subtle airy wind whistle overtone on stronger breezes/gales
    if (strengthNorm > 0.25) {
      const wSrc = makeNoise(true);
      const wBp = ctx.createBiquadFilter();
      wBp.type = 'bandpass';
      wBp.Q.value = rand(9.5, 13.5);
      const wfLow = rand(480, 620);
      const wfPeak = wfLow * rand(1.42, 1.72);
      wBp.frequency.setValueAtTime(wfLow, t);
      wBp.frequency.exponentialRampToValueAtTime(wfPeak, peakT);
      wBp.frequency.exponentialRampToValueAtTime(wfLow * 0.9, t + dur * 0.96);

      const wGain = ctx.createGain();
      wGain.gain.setValueAtTime(0.0001, t);
      wGain.gain.linearRampToValueAtTime(vol * 0.32, peakT);
      wGain.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.96);
      wSrc.connect(wBp);
      wBp.connect(wGain);
      sendOut(wGain, 0.48, rand(-0.3, 0.3));
      wSrc.start(t, rand(0, 1.3), dur + 0.04);
    }
    envAudio.eventCounts.windGust++;
  }

  // Crisp stereo raindrop patter ticks (water-droplet plink + soft splash burst)
  function playEnvRainDrop(rainLevel, scale) {
    const t = ctx.currentTime;
    const pan = rand(-0.78, 0.78);
    const amp = clamp((0.014 + Math.min(1.4, rainLevel) * 0.015) * scale, 0.003, 0.042);
    playFilteredNoise(false, t, rand(0.014, 0.032), rand(2200, 4200), rand(1100, 2100), 2.4, amp, 0.18, 'bandpass', pan, 0.002);
    if (Math.random() < 0.45) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      const f = rand(1250, 2600);
      o.frequency.setValueAtTime(f, t);
      o.frequency.exponentialRampToValueAtTime(f * rand(1.18, 1.38), t + 0.024);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(amp * 0.52, t + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.028);
      o.connect(g);
      sendOut(g, 0.24, pan);
      o.start(t);
      o.stop(t + 0.035);
    }
    envAudio.eventCounts.rainDrop++;
  }

  // Distant rolling heavy-rain thunder (deep warm lowpass rumble, never startling)
  function playEnvThunder(scale) {
    const t = ctx.currentTime;
    const dur = rand(2.2, 3.6);
    const vol = clamp(0.085 * scale, 0.015, 0.11);
    playFilteredNoise(true, t, dur, 130, 48, 0.85, vol, 0.52, 'lowpass', rand(-0.35, 0.35), 0.28);
    playFilteredNoise(true, t + rand(0.28, 0.62), dur * 0.72, 95, 42, 0.9, vol * 0.72, 0.55, 'lowpass', rand(-0.4, 0.4), 0.22);
    envAudio.eventCounts.thunder++;
  }

  // Hushed snowy winter flurry breeze (pure soft wind/snow hush, no chimes)
  function playEnvSnowFlurry(snowLevel, scale) {
    const t = ctx.currentTime;
    const pan = rand(-0.62, 0.62);
    const vol = clamp((0.016 + Math.min(1.4, snowLevel) * 0.014) * scale, 0.004, 0.038);
    playFilteredNoise(true, t, rand(0.95, 1.85), rand(1800, 2500), rand(1100, 1600), 1.6, vol, 0.46, 'bandpass', pan, 0.32);
    envAudio.eventCounts.snow++;
  }

  // Periodic pressurized steam vent puff
  function playEnvSteamPuff(steamLevel, scale) {
    const t = ctx.currentTime;
    const dur = rand(0.42, 0.88);
    const vol = clamp((0.026 + Math.min(1.4, steamLevel) * 0.022) * scale, 0.006, 0.064);
    const pan = rand(-0.42, 0.42);
    playFilteredNoise(false, t, dur, rand(3400, 4400), rand(1450, 2100), 1.6, vol, 0.26, 'bandpass', pan, 0.045);
    playFilteredNoise(true, t, dur * 0.7, 520, 220, 1.1, vol * 0.45, 0.18, 'lowpass', pan, 0.03);
    envAudio.eventCounts.steamPuff++;
  }

  // Organic ember pop / rising heat fire crackle
  function playEnvHeatCrackle(heatLevel, scale) {
    const t = ctx.currentTime;
    const pan = rand(-0.65, 0.65);
    const vol = clamp((0.022 + Math.min(1.4, heatLevel) * 0.024) * scale, 0.005, 0.062);
    playFilteredNoise(false, t, rand(0.009, 0.024), rand(1800, 3900), rand(700, 1500), 2.1, vol, 0.14, 'bandpass', pan, 0.0015);
    if (Math.random() < 0.38) {
      playWoodBar(rand(220, 420), t + 0.006, vol * 0.42, 0.032, 0.14, pan, 0.58);
    }
    envAudio.eventCounts.heatCrackle++;
  }

  // Slow dewy mist drift + occasional soft condensation drip
  function playEnvMistSwell(mistLevel, scale) {
    const t = ctx.currentTime;
    const pan = rand(-0.55, 0.55);
    const vol = clamp((0.018 + Math.min(1.4, mistLevel) * 0.014) * scale, 0.004, 0.04);
    playFilteredNoise(true, t, rand(1.6, 2.8), rand(220, 340), rand(140, 220), 1.5, vol, 0.56, 'bandpass', pan, 0.55);
    if (Math.random() < 0.48) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      const f = rand(740, 1180);
      const st = t + rand(0.25, 0.8);
      o.frequency.setValueAtTime(f, st);
      o.frequency.exponentialRampToValueAtTime(f * 1.42, st + 0.048);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, st);
      g.gain.linearRampToValueAtTime(vol * 0.55, st + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, st + 0.062);
      o.connect(g);
      sendOut(g, 0.62, pan);
      o.start(st);
      o.stop(st + 0.07);
    }
    envAudio.eventCounts.mist++;
  }

  // Warm sunlit village dust leaf-rustle & faint meadow chime
  function playEnvDustRustle(dustLevel, scale) {
    const t = ctx.currentTime;
    const pan = rand(-0.58, 0.58);
    const vol = clamp((0.015 + Math.min(1.4, dustLevel) * 0.012) * scale, 0.004, 0.034);
    playFilteredNoise(true, t, rand(0.55, 1.15), rand(900, 1450), rand(580, 950), 1.7, vol, 0.34, 'bandpass', pan, 0.16);
    if (Math.random() < 0.35) {
      const warmNotes = [587.33, 739.99, 880, 1174.66];
      const f = warmNotes[Math.floor(Math.random() * warmNotes.length)];
      playWoodBar(f, t + rand(0.08, 0.25), vol * 0.45, 0.24, 0.44, pan, 1.0);
    }
    envAudio.eventCounts.dust++;
  }

  // Open high-altitude cloud breeze swell
  function playEnvCloudDrift(cloudLevel, scale) {
    const t = ctx.currentTime;
    const pan = rand(-0.48, 0.48);
    const vol = clamp((0.018 + Math.min(1.4, cloudLevel) * 0.014) * scale, 0.004, 0.038);
    playFilteredNoise(true, t, rand(1.8, 3.1), rand(310, 490), rand(520, 740), 1.2, vol, 0.52, 'bandpass', pan, 0.65);
    envAudio.eventCounts.cloud++;
  }

  function updateEnvironmentAudio(levels, windX = 0, dt = 0.016, activeScale = 1) {
    if (!levels || dt <= 0) return;
    const effScale = (!unlocked || cfg.sfxMuted || cfg.sfxVol <= 0.001 || !ctx || ctx.state !== 'running')
      ? 0
      : clamp(Number(activeScale) || 0, 0, 1);

    const rainLvl = clamp(Number(levels.RAIN) || 0, 0, 1.6);
    const snowLvl = clamp(Number(levels.SNOW) || 0, 0, 1.6);
    const dustLvl = clamp(Number(levels['VILLAGE DUST']) || 0, 0, 1.6);
    const heatLvl = clamp(Number(levels['RISING HEAT']) || 0, 0, 1.6);
    const mistLvl = clamp(Number(levels.MIST) || 0, 0, 1.6);
    const steamLvl = clamp(Number(levels.STEAM) || 0, 0, 1.6);
    const cloudLvl = clamp(Number(levels.CLOUDS) || 0, 0, 1.6);
    const windLvl = clamp(Number(levels.WIND) || 0, 0, 1.6);
    const windMag = clamp(Math.abs(Number(windX) || 0) / 105, 0, 1.4);
    const effWind = Math.max(windLvl * 0.55, windMag);

    const anyActive = (rainLvl + snowLvl + dustLvl + heatLvl + mistLvl + steamLvl + cloudLvl + effWind) > 0.01;
    envAudio.lastTargets.scale = effScale;

    if (effScale <= 0.005 || !anyActive) {
      stopEnvironmentAudio();
      return;
    }

    if (!ensureEnvBeds()) return;

    envAudio.lfoPhase += dt;
    const breathA = 0.90 + 0.10 * Math.sin(envAudio.lfoPhase * 0.65);
    const breathB = 0.88 + 0.12 * Math.sin(envAudio.lfoPhase * 0.42 + 1.7);
    const now = ctx.currentTime;
    const beds = envAudio.beds;

    // 1. Continuous Stereo Beds (softly modulated so they feel alive, never static hiss)
    const rainTarget = rainLvl > 0.01 ? clamp((0.022 + rainLvl * 0.056) * breathA * effScale, 0.0001, 0.13) : 0.0001;
    const rainAirTarget = rainLvl > 0.01 ? clamp((0.012 + rainLvl * 0.032) * breathB * effScale, 0.0001, 0.075) : 0.0001;
    const windBedTarget = effWind > 0.02 ? clamp((0.012 + effWind * 0.034) * breathB * effScale, 0.0001, 0.072) : 0.0001;
    const steamTarget = steamLvl > 0.01 ? clamp((0.014 + steamLvl * 0.032) * breathA * effScale, 0.0001, 0.074) : 0.0001;
    const heatTarget = heatLvl > 0.01 ? clamp((0.016 + heatLvl * 0.036) * breathB * effScale, 0.0001, 0.082) : 0.0001;
    const mistTarget = (mistLvl > 0.01 || snowLvl > 0.01)
      ? clamp((mistLvl * 0.024 + snowLvl * 0.014) * breathA * effScale, 0.0001, 0.052)
      : 0.0001;

    envAudio.lastTargets.rain = rainTarget > 0.001 ? rainTarget : 0;
    envAudio.lastTargets.wind = windBedTarget > 0.001 ? windBedTarget : 0;
    envAudio.lastTargets.steam = steamTarget > 0.001 ? steamTarget : 0;
    envAudio.lastTargets.heat = heatTarget > 0.001 ? heatTarget : 0;
    envAudio.lastTargets.mist = mistTarget > 0.001 ? mistTarget : 0;

    try {
      beds.rainBody.gain.gain.setTargetAtTime(rainTarget, now, 0.24);
      beds.rainBody.filt.frequency.setTargetAtTime(680 + Math.min(1.4, rainLvl) * 260 + Math.sin(envAudio.lfoPhase * 0.5) * 65, now, 0.35);
      beds.rainAir.gain.gain.setTargetAtTime(rainAirTarget, now, 0.24);
      beds.windAir.gain.gain.setTargetAtTime(windBedTarget, now, 0.28);
      beds.windAir.filt.frequency.setTargetAtTime(210 + effWind * 210 + Math.sin(envAudio.lfoPhase * 0.85) * 55, now, 0.35);
      beds.steam.gain.gain.setTargetAtTime(steamTarget, now, 0.22);
      beds.heat.gain.gain.setTargetAtTime(heatTarget, now, 0.25);
      beds.mist.gain.gain.setTargetAtTime(mistTarget, now, 0.32);
    } catch (_) {}

    // 2. Periodic Organic Weather Events
    const tm = envAudio.timers;

    if (effWind > 0.04) {
      tm.windGust -= dt;
      if (tm.windGust <= 0) {
        playEnvWindGust(clamp(effWind, 0.15, 1.3), Math.sign(windX), effScale);
        const speedMult = clamp(1.25 - effWind * 0.38, 0.55, 1.25);
        tm.windGust = rand(3.1, 6.4) * speedMult;
      }
    } else {
      tm.windGust = Math.min(tm.windGust, 0.85);
    }

    if (rainLvl > 0.04) {
      tm.rainDrop -= dt;
      if (tm.rainDrop <= 0) {
        playEnvRainDrop(rainLvl, effScale);
        tm.rainDrop = rand(0.09, 0.28) / clamp(0.65 + rainLvl * 0.75, 0.65, 2.0);
      }
      if (rainLvl > 1.12) {
        tm.thunder -= dt;
        if (tm.thunder <= 0) {
          playEnvThunder(effScale);
          tm.thunder = rand(14.0, 25.0);
        }
      }
    } else {
      tm.rainDrop = Math.min(tm.rainDrop, 0.25);
    }

    if (snowLvl > 0.04) {
      tm.snow -= dt;
      if (tm.snow <= 0) {
        playEnvSnowFlurry(snowLvl, effScale);
        tm.snow = rand(3.8, 7.6) / clamp(0.75 + snowLvl * 0.45, 0.75, 1.5);
      }
    } else {
      tm.snow = Math.min(tm.snow, 1.8);
    }

    if (steamLvl > 0.04) {
      tm.steamPuff -= dt;
      if (tm.steamPuff <= 0) {
        playEnvSteamPuff(steamLvl, effScale);
        tm.steamPuff = rand(2.1, 4.6) / clamp(0.75 + steamLvl * 0.5, 0.75, 1.6);
      }
    } else {
      tm.steamPuff = Math.min(tm.steamPuff, 1.1);
    }

    if (heatLvl > 0.04) {
      tm.heatCrackle -= dt;
      if (tm.heatCrackle <= 0) {
        playEnvHeatCrackle(heatLvl, effScale);
        tm.heatCrackle = rand(0.32, 1.25) / clamp(0.7 + heatLvl * 0.65, 0.7, 1.9);
      }
    } else {
      tm.heatCrackle = Math.min(tm.heatCrackle, 0.45);
    }

    if (mistLvl > 0.04) {
      tm.mist -= dt;
      if (tm.mist <= 0) {
        playEnvMistSwell(mistLvl, effScale);
        tm.mist = rand(4.8, 9.2);
      }
    } else {
      tm.mist = Math.min(tm.mist, 2.2);
    }

    if (dustLvl > 0.04) {
      tm.dust -= dt;
      if (tm.dust <= 0) {
        playEnvDustRustle(dustLvl, effScale);
        tm.dust = rand(3.8, 7.8);
      }
    } else {
      tm.dust = Math.min(tm.dust, 2.0);
    }

    if (cloudLvl > 0.04) {
      tm.cloud -= dt;
      if (tm.cloud <= 0) {
        playEnvCloudDrift(cloudLvl, effScale);
        tm.cloud = rand(4.6, 8.8);
      }
    } else {
      tm.cloud = Math.min(tm.cloud, 2.4);
    }
  }

  function playEnvPreview(subType) {
    if (!unlocked || cfg.sfxMuted || cfg.sfxVol <= 0.001 || !ensureContext()) return;
    const sub = String(subType || 'RAIN').toUpperCase();
    if (sub === 'WIND') {
      playEnvWindGust(0.75, 1, 0.9);
    } else if (sub === 'RAIN') {
      const t = ctx.currentTime;
      playFilteredNoise(true, t, 0.95, 820, 760, 0.72, 0.072, 0.28, 'bandpass', -0.15, 0.12);
      playFilteredNoise(false, t, 0.85, 2600, 2300, 0.95, 0.032, 0.24, 'bandpass', 0.18, 0.12);
      playEnvRainDrop(1.0, 1.0);
    } else if (sub === 'SNOW') {
      playEnvSnowFlurry(1.0, 1.0);
    } else if (sub === 'STEAM') {
      playEnvSteamPuff(1.0, 1.0);
    } else if (sub === 'RISING HEAT') {
      const t = ctx.currentTime;
      playFilteredNoise(true, t, 0.65, 145, 110, 0.8, 0.055, 0.16, 'lowpass', 0, 0.08);
      playEnvHeatCrackle(1.1, 1.0);
    } else if (sub === 'MIST') {
      playEnvMistSwell(1.0, 1.0);
    } else if (sub === 'VILLAGE DUST') {
      playEnvDustRustle(1.0, 1.0);
    } else if (sub === 'CLOUDS') {
      playEnvCloudDrift(1.0, 1.0);
    }
  }

  function getEnvAudioDebugState() {
    return {
      ready: envAudio.ready,
      targets: { ...envAudio.lastTargets },
      events: { ...envAudio.eventCounts }
    };
  }

  function playChangingTouch(soundKind = 'NONE') {
    const kind = String(soundKind || 'NONE').toUpperCase();
    if (kind === 'NONE') return;
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    if (kind === 'CHIME') {
      playCrystalBell(880, t, 0.11, 0.36, 0.42, 0);
      playCrystalBell(1318.5, t + 0.04, 0.095, 0.32, 0.38, 0.14);
    } else if (kind === 'POP') {
      playWoodBar(520, t, 0.115, 0.06, 0.16, 0, 1.42);
      playFilteredNoise(false, t, 0.018, 2200, 1400, 2.2, 0.055, 0.10, 'bandpass', 0, 0.002);
    } else if (kind === 'CLICK') {
      playWoodBar(760, t, 0.112, 0.04, 0.12, 0, 1.18);
      playFilteredNoise(false, t, 0.014, 3400, 1800, 2.5, 0.058, 0.08, 'bandpass', 0, 0.001);
    } else if (kind === 'WOOD') {
      playSurfaceFoley('WOOD', 0.95, true, 0, 1.08, 0);
    } else if (kind === 'GLASS') {
      playSurfaceFoley('GLASS', 0.95, true, 0, 1.12, 0);
    } else if (kind === 'METAL') {
      playSurfaceFoley('METAL', 0.9, true, 0, 1.05, 0);
    } else if (kind === 'SPARKLE') {
      playCrystalBell(1396.9, t, 0.098, 0.24, 0.46, -0.14);
      playCrystalBell(1760.0, t + 0.035, 0.095, 0.28, 0.48, 0.14);
      playCrystalBell(2093.0, t + 0.075, 0.088, 0.26, 0.46, 0);
    } else if (kind === 'WHOOSH') {
      playFilteredNoise(true, t, 0.22, 420, 1650, 1.6, 0.115, 0.24, 'bandpass', 0, 0.035);
    }
  }

  function playInteractSound(rawName = 'CHIME') {
    const n = String(rawName || '').trim().toLowerCase();
    if (!n || n === 'none' || n === 'silent') return;
    // Match any Dynamic / Retro Sound Studio preset by id, patch, or label first!
    const norm = n.replace(/[\s_-]+/g, '');
    for (let i = 0; i < SOUND_PRESETS.length; i++) {
      const p = SOUND_PRESETS[i];
      if (
        p.id.toLowerCase().replace(/_/g, '') === norm ||
        p.label.toLowerCase().replace(/[\s_-]+/g, '') === norm ||
        (p.patch && p.patch.replace(/_/g, '') === norm)
      ) {
        playCustomSound(p);
        return;
      }
    }
    const playPresetId = pid => {
      const p = SOUND_PRESETS.find(x => x.id === pid);
      if (p) { playCustomSound(p); return true; }
      return false;
    };
    if (n.includes('squeak') || n.includes('toot') || n.includes('poot')) { if (playPresetId('SQUEAKY_TOOT')) return; }
    if (n.includes('fart') || n.includes('poop') || n.includes('rip')) { if (playPresetId('WET_FART')) return; }
    if (n.includes('burp') || n.includes('belch')) { if (playPresetId('DEEP_BURP')) return; }
    if (n.includes('honk') || n.includes('clown')) { if (playPresetId('HONK')) return; }
    if (n.includes('bonk')) { if (playPresetId('BONK')) return; }
    if (n.includes('boing')) { if (playPresetId('BOING')) return; }
    if (n.includes('whistle')) { if (playPresetId('SLIDE_WHISTLE')) return; }
    if (n.includes('splat') || n.includes('squelch')) { if (playPresetId('SPLAT')) return; }
    if (n.includes('meow') || n.includes('cat')) { if (playPresetId('CAT_MEOW')) return; }
    if (n.includes('quack') || n.includes('duck')) { if (playPresetId('DUCK_QUACK')) return; }
    if (n.includes('bird') || n.includes('chirp')) { if (playPresetId('BIRD_CHIRP')) return; }
    if (n.includes('ghost') || n.includes('spooky')) { if (playPresetId('GHOST_OOO')) return; }
    if (n.includes('growl') || n.includes('monster') || n.includes('roar')) { if (playPresetId('GROWL')) return; }
    if (n.includes('creak')) { if (playPresetId('DOOR_CREAK')) return; }
    if (n.includes('glass') || n.includes('shatter')) { if (playPresetId('GLASS_BREAK')) return; }
    if (n.includes('anvil') || n.includes('clang')) { if (playPresetId('ANVIL_CLANG')) return; }
    if (n.includes('plop') || n.includes('drop')) { if (playPresetId('WATER_PLOP')) return; }
    if (n.includes('guitar') || n.includes('pluck')) { if (playPresetId('GUITAR_PLUCK')) return; }
    if (n.includes('harp')) { if (playPresetId('HARP_CHORD')) return; }
    if (n.includes('marimba')) { if (playPresetId('MARIMBA')) return; }
    if (n.includes('kick')) { if (playPresetId('KICK_DRUM')) return; }
    if (n.includes('snare')) { if (playPresetId('SNARE_DRUM')) return; }
    if (n.includes('thunder')) { if (playPresetId('THUNDER')) return; }
    if (n.includes('plonk') || n.includes('poke') || n.includes('clunk')) { playCubePoke(0.82); return; }
    if (n.includes('coin') || n.includes('collect') || n.includes('ring') || n.includes('gold')) { playCollect(); return; }
    if (n.includes('chime') || n.includes('bell') || n.includes('ding')) { playChangingTouch('CHIME'); return; }
    if (n.includes('sparkle') || n.includes('magic') || n.includes('twinkle') || n.includes('cheer') || n.includes('fanfare') || n.includes('win')) { playPixoCheer(); return; }
    if (n.includes('pop') || n.includes('bubble')) { playChangingTouch('POP'); return; }
    if (n.includes('click') || n.includes('tick') || n.includes('snap')) { playChangingTouch('CLICK'); return; }
    if (n.includes('wood') || n.includes('knock')) { playChangingTouch('WOOD'); return; }
    if (n.includes('glass') || n.includes('crystal')) { playChangingTouch('GLASS'); return; }
    if (n.includes('metal') || n.includes('anvil') || n.includes('hammer') || n.includes('clang') || n.includes('sword')) { playChangingTouch('METAL'); return; }
    if (n.includes('whoosh') || n.includes('wind') || n.includes('swoosh')) { playChangingTouch('WHOOSH'); return; }
    if (n.includes('bounce') || n.includes('boing') || n.includes('spring') || n.includes('jump')) { playBounce(true); return; }
    if (n.includes('switch') || n.includes('lever') || n.includes('button')) { playSwitch(true); return; }
    if (n.includes('door') || n.includes('piston') || n.includes('open') || n.includes('gate')) { playPiston(true); return; }
    if (n.includes('heal') || n.includes('heart') || n.includes('potion') || n.includes('cure')) { playCreateSuccess(); return; }
    if (n.includes('hurt') || n.includes('ouch') || n.includes('hit') || n.includes('zap') || n.includes('damage')) { playHurt(0.65); return; }
    if (n.includes('rumble') || n.includes('boom') || n.includes('explode') || n.includes('thunder')) { playExplosion(0.55); return; }
    if (n.includes('portal') || n.includes('warp') || n.includes('teleport')) { playPortal(); return; }
    if (n.includes('splash') || n.includes('water')) { playSplash(false, 0.75, false); return; }
    if (n.includes('crunch') || n.includes('eat') || n.includes('bite') || n.includes('chomp')) { playCookieCrunch(); return; }
    if (n.includes('error') || n.includes('buzz') || n.includes('wrong') || n.includes('fail')) { playError(); return; }
    if (n.includes('laser') || n.includes('shoot') || n.includes('emit') || n.includes('pew')) { playEmit(); return; }
    if (n.includes('voice') || n.includes('talk') || n.includes('laugh') || n.includes('giggle')) { playPixoVoice(Math.floor(Math.random() * 12)); return; }
    if (n.includes('pickup') || n.includes('give') || n.includes('gift')) { playPickup(); return; }
    playChangingTouch('CHIME');
  }

  function playCustomSound(soundOpts) {
    if (cfg.sfxMuted) return;
    unlock(false);
    if (!ensureContext() || !sfxGain) return;
    synthPlayCustomSound(ctx, sfxGain, sfxReverb, soundOpts);
  }

  function playInstrumentNote(voiceId, midi, opts = null) {
    if (cfg.sfxMuted) return;
    unlock(false);
    if (!ensureContext() || !sfxGain) return;
    synthPlayInstrumentNote(ctx, sfxGain, sfxReverb, voiceId, midi, opts);
  }

  function playDrumHit(lane, vol = 0.85, reverbAmt = 0.25) {
    if (cfg.sfxMuted) return;
    unlock(false);
    if (!ensureContext() || !sfxGain) return;
    synthPlayDrumHit(ctx, sfxGain, sfxReverb, lane, null, vol, reverbAmt);
  }

  // Dedicated custom MUSIC track sequencer (Area BGM routes through BGM bus & cleanly silences ambient!)
  const customSequencer = createMusicSequencer(() => {
    const isArea = activeCustomTrackId.startsWith('__area_bgm_');
    if (isArea) {
      if (cfg.musicMuted || !cfg.musicEnabled) return null;
      if (!ensureContext() || !areaBgmGain) return null;
      return { ctx, dryDest: areaBgmGain, reverbDest: areaBgmReverb };
    }
    if (cfg.sfxMuted) return null;
    if (!ensureContext() || !sfxGain) return null;
    return { ctx, dryDest: sfxGain, reverbDest: sfxReverb };
  });

  function applyCustomMusicDuck(ducking) {
    customMusicDuck = Boolean(ducking);
    const isFullArea = customMusicDuck && activeCustomTrackId.startsWith('__area_bgm_');
    const duckScale = customMusicDuck ? (isFullArea ? 0 : 0.14) : 1.0;
    if (musicGain && ctx) {
      const target = (cfg.musicMuted || !cfg.musicEnabled) ? 0.0001 : Math.max(0.0001, cfg.musicVol * duckScale);
      try {
        musicGain.gain.setTargetAtTime(target, ctx.currentTime, 0.22);
      } catch (_) {}
    }
    if (fileState.audio && !fileState.audio.paused) {
      syncFileVolume(false);
    }
  }

  function startCustomMusic(musicOpts, trackId = null, onStep = null, playConfig = null) {
    unlock(false);
    if (!ensureContext() || !sfxGain) return false;
    activeCustomTrackId = typeof trackId === 'string' ? trackId : '';
    const isHubSanctuary = activeCustomTrackId === '__area_bgm___spritelab_hub__'
      || Boolean(musicOpts && musicOpts.preset === 'HUB_SANCTUARY');
    if (isHubSanctuary) {
      if (customSequencer.isPlaying()) customSequencer.stop();
      const ok = startHubSanctuaryMusic(activeCustomTrackId || '__area_bgm___spritelab_hub__');
      if (ok) {
        applyCustomMusicDuck(true);
        notifyUI();
      } else {
        activeCustomTrackId = '';
      }
      return ok;
    }
    if (hubState.active) stopHubSanctuaryMusic();
    const ok = customSequencer.start(musicOpts, trackId, onStep, playConfig);
    if (ok) {
      applyCustomMusicDuck(true);
      notifyUI();
    } else {
      activeCustomTrackId = '';
    }
    return ok;
  }

  function updateCustomMusic(musicOpts, playConfig = null) {
    customSequencer.updateOpts(musicOpts, playConfig);
  }

  function stopCustomMusic() {
    if (hubState.active) {
      stopHubSanctuaryMusic();
    }
    if (customSequencer.isPlaying()) {
      customSequencer.stop();
    }
    activeCustomTrackId = '';
    if (customMusicDuck) applyCustomMusicDuck(false);
    notifyUI();
  }

  function isCustomMusicPlaying() {
    return hubState.active || customSequencer.isPlaying();
  }

  function getCustomMusicId() {
    return hubState.active ? hubState.trackId : customSequencer.getTrackId();
  }

  return {
    cfg,
    unlock,
    tryAutoStart,
    startGameMusic,
    preloadAmbientTrack,
    suspendForLock,
    resumeFromLock,
    getStatus() {
      const active = unlocked || Boolean(ctx && ctx.state === 'running');
      if (!musicAllowed) return { playing: false, text: 'STARTS ON PLAY' };
      if (!cfg.musicEnabled || cfg.musicMuted) return { playing: false, text: 'AMBIENT PAUSED' };
      if (hubState.active) {
        return { playing: true, text: 'HUB: ' + (hubState.sectionName || 'ASTRAL SANCTUARY') };
      }
      if (customSequencer.isPlaying()) {
        const tid = customSequencer.getTrackId() || '';
        if (tid === '__area_bgm___spritelab_hub__') {
          return { playing: true, text: 'HUB: ASTRAL SANCTUARY' };
        }
        if (tid.startsWith('__area_bgm_')) {
          return { playing: true, text: 'PLAYING: AREA BGM' };
        }
      }
      const tr = AMBIENT_TRACKS[cfg.trackId] || AMBIENT_TRACKS.synth;
      if (cfg.trackId === 'synth') {
        if (!active) return { playing: false, text: 'AUTO-STARTS ON FIRST INPUT' };
        const mov = synthState.sectionName ? `TOYBOX: ${synthState.sectionName}` : 'PLAYING: TOYBOX DRIFT';
        return { playing: synthState.active, text: synthState.active ? mov : 'PLAYING: TOYBOX DRIFT' };
      }
      if (fileState.playing) return { playing: true, text: 'MP3: ' + tr.label };
      if (fileState.pendingGesture || !active) return { playing: false, text: 'AUTO-STARTS ON FIRST INPUT' };
      if (fileState.failed && synthState.active) return { playing: true, text: 'SYNTH FALLBACK ACTIVE' };
      if (fileState.loading) return { playing: false, text: 'LOADING MP3...' };
      return { playing: false, text: 'MP3: ' + tr.label };
    },
    setSfxVol(v) {
      cfg.sfxVol = clamp(v, 0, 1);
      if (cfg.sfxVol > 0) cfg.sfxMuted = false;
      syncGains();
      notifyUI();
    },
    setMusicVol(v) {
      cfg.musicVol = clamp(v, 0, 1);
      if (cfg.musicVol > 0) cfg.musicMuted = false;
      syncGains(true);
      if (!cfg.musicMuted && cfg.musicEnabled && musicAllowed && !synthState.active && !fileState.playing && !fileState.loading) {
        startMusic();
      }
      notifyUI();
    },
    toggleSfxMute() {
      cfg.sfxMuted = !cfg.sfxMuted;
      syncGains();
      notifyUI();
    },
    toggleMusicMute() {
      cfg.musicMuted = !cfg.musicMuted;
      syncGains();
      if (!cfg.musicMuted && cfg.musicEnabled && musicAllowed && !synthState.active && !fileState.playing && !fileState.loading) {
        startMusic();
      }
      notifyUI();
    },
    toggleMusicEnabled() {
      musicAllowed = true;
      cfg.musicEnabled = !cfg.musicEnabled;
      musicBooted = true;
      unlock(false);
      if (cfg.musicEnabled) {
        cfg.musicMuted = false;
        startMusic();
      } else {
        stopFileMusic();
        stopAmbientSynth();
      }
      syncGains();
      notifyUI();
    },
    setTrack(trackId) {
      const resolved = resolveTrackId(trackId);
      if (!resolved) return;
      musicAllowed = true;
      cfg.trackId = resolved;
      cfg.userPickedTrack = true;
      cfg.musicEnabled = true;
      cfg.musicMuted = false;
      musicBooted = true;
      unlock(false);
      if (resolved === 'synth') {
        stopFileMusic();
        startAmbientSynth();
      } else {
        stopAmbientSynth();
        playCurrentFileTrack();
      }
      syncGains();
      notifyUI();
    },
    applySavedPrefs(p) {
      if (!p || typeof p !== 'object') return;
      if (Number.isFinite(p.sfxVol)) cfg.sfxVol = clamp(p.sfxVol, 0, 1);
      if (Number.isFinite(p.musicVol)) cfg.musicVol = clamp(p.musicVol, 0, 1);
      if (typeof p.sfxMuted === 'boolean') cfg.sfxMuted = p.sfxMuted;
      if (typeof p.musicMuted === 'boolean') cfg.musicMuted = p.musicMuted;
      if (typeof p.musicEnabled === 'boolean') cfg.musicEnabled = p.musicEnabled;
      const savedTrack = p.userPickedTrack ? resolveTrackId(p.musicTrack) : null;
      if (savedTrack) {
        cfg.trackId = savedTrack;
        cfg.userPickedTrack = true;
      } else {
        // Default gently to quiet Toybox Drift unless user explicitly chose a track
        cfg.trackId = 'synth';
        if (!p.userPickedTrack && Number.isFinite(p.musicVol) && Math.abs(p.musicVol - 0.28) < 0.005) {
          cfg.musicVol = 0.16;
        }
      }
      syncGains();
    },
    playStep,
    playClimbStep,
    playJump,
    playChangingTouch,
    playBounce,
    playBounceLift,
    playLand,
    playSurfacePreview,
    playSit,
    playDeath,
    playHurt,
    playRespawn,
    playSplash,
    playLiquidJump,
    playSwimStroke,
    playBreathPop,
    playGasp,
    playDrownHurt,
    playCreateSuccess,
    playCookieCrunch,
    playCrumbleShake,
    playCrumbleBreak,
    playCrumbleReform,
    playPlaceBlock,
    playPickup,
    playDeselect,
    playRotate,
    playSwitchSnap,
    playCubePoke,
    playExplosion,
    playPiston,
    playWire,
    playFreeze,
    playPixoVoice,
    playPixoCheer,
    playButton,
    playError,
    playMenuSwipe,
    playBodyEquip,
    playGearEquip,
    playCollect,
    playSwitch,
    playPortal,
    playPeerTransition,
    playEmit,
    playInteractSound,
    playCustomSound,
    playInstrumentNote,
    playDrumHit,
    startCustomMusic,
    updateCustomMusic,
    stopCustomMusic,
    isCustomMusicPlaying,
    getCustomMusicId,
    playEnvPreview,
    updateEnvironmentAudio,
    stopEnvironmentAudio,
    getEnvAudioDebugState
  };
})();
