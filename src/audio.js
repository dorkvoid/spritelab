import { sessionGuard } from './storage.js';
import { createSampleBank } from './audioSamples.js';
import { createMusicSequencer, synthPlayDrumHit, synthPlayInstrumentNote } from './musicSynth.js';
import { SOUND_PRESETS, synthPlayCustomSound } from './soundSynth.js';
import { updateAudioUI } from './ui/topbar.js';
import { clamp } from './utils.js';

/* =========================================================================
   IMMERSIVE SOUND ENGINE (TACTILE ACOUSTIC/FOLEY WEB AUDIO + AMBIENT MUSIC)
   Dual-bus stereo studio & hall reverbs, warm tape echo, wooden-marimba &
   felt-key synthesis, expressive foley SFX, and local MP3 ambient music
   (seamless Web Audio crossfade loop for "TOUCH THE" by Axosun, with synth fallback).
   ========================================================================= */
export const AMBIENT_TRACKS = {
  synth: {
    id: 'synth',
    src: 'assets/audio/ambient_touch_the.mp3',
    label: 'Touch The',
    artist: 'Axosun',
    seamlessLoop: true
  },
  astroneer: { id: 'astroneer', src: 'astroneer.mp3', label: 'Starlight Orbit' }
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
  const samples = createSampleBank();
  samples.startPrefetch();

  let ctx = null;
  let masterComp = null;
  let masterTone = null;
  let sfxGain = null;
  let musicGain = null;
  let areaBgmGain = null;
  let sfxReverb = null;
  let sfxReverbGain = null;
  let sfxEchoIn = null;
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
  let externalMediaDuck = false;
  let externalSuspendedBuiltIn = false;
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

  // Built-in Modern Wide-Space Sandbox Ambient Soundtrack ("OPEN HORIZON")
  // 54 BPM in luminous Eb Lydian / C Minor 9 / Ab Maj9#11 — 48-bar 6-movement
  // evolving atmospheric arc (~3m33s per cycle, organic per-cycle variation):
  // 4-voice tape-drifting cloud pad, resonant harmonic air halo, silk sub-horizon,
  // watery FM glass blooms, sparse warm analog drift wisps, and a subtle
  // submerged pulse that blooms and dissolves into vast 4.4s hall reverb.
  const synthState = {
    active: false,
    timer: null,
    barIdx: 0,
    nextBarTime: 0,
    sectionName: 'OPEN SKY',
    padOscs: [],
    padGain: null,
    padFilter: null,
    padLfo: null,
    padLfoGain: null,
    padDriftLfo: null,
    padDriftGain: null,
    airSrc: null,
    airFilter: null,
    airGain: null
  };

  // Dedicated Modernistic Ambient-Techno Hub Terminal Soundtrack ("SECTOR 00")
  // 96 BPM in cool-luminous D Dorian / F Lydian — 56-bar 7-movement liminal arc (~2m20s):
  // Glass-Analog Drift Pad, crystalline FM Glass-Marimba stereo arpeggios, soft pillowy
  // lowpassed sub-pulse, rounded analog sub-bass, whisper-quiet micro-air ticks, and
  // sparse detuned floating lead signals inside a pristine 3.45s white-hall reverb.
  const hubState = {
    active: false,
    trackId: '',
    timer: null,
    barIdx: 0,
    nextBarTime: 0,
    sectionName: 'ARRIVAL · ZERO',
    padOscs: [],
    padGain: null,
    padFilter: null,
    padFormant: null,
    padLfo: null,
    padLfoGain: null
  };

  // Local MP3 / HTML5 Audio + Web Audio Seamless Crossfade Loop controller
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

  const seamlessCache = new Map();
  const seamlessPending = new Map();
  const XFADE_STEPS = 128;
  const XFADE_IN = new Float32Array(XFADE_STEPS);
  const XFADE_OUT = new Float32Array(XFADE_STEPS);
  for (let i = 0; i < XFADE_STEPS; i++) {
    const u = i / (XFADE_STEPS - 1);
    XFADE_IN[i] = Math.sin(u * Math.PI * 0.5);
    XFADE_OUT[i] = Math.cos(u * Math.PI * 0.5);
  }

  const loopState = {
    active: false,
    src: null,
    info: null,
    nodes: [],
    timer: null,
    nextXfadeTime: 0,
    resumeOffset: 0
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

    // Open warm atmospheric room reverb for cohesive tactile SFX depth (1.32s tail, 12ms pre-delay)
    sfxReverb = ctx.createConvolver();
    sfxReverb.buffer = buildImpulseResponse(1.32, 2.15, 0.36, 0.085, 0.012);
    sfxReverbGain = ctx.createGain();
    sfxReverbGain.gain.value = 0.44;
    sfxReverb.connect(sfxReverbGain);
    sfxReverbGain.connect(sfxGain);

    // Subtle warm stereo early-reflection room echo (54ms L / 83ms R) that glues recorded clips into one live space
    sfxEchoIn = ctx.createGain();
    sfxEchoIn.gain.value = 0.24;
    const sfxEchoTone = ctx.createBiquadFilter();
    sfxEchoTone.type = 'lowpass';
    sfxEchoTone.frequency.value = 2150;
    const sfxEchoL = ctx.createDelay(0.4);
    const sfxEchoR = ctx.createDelay(0.4);
    sfxEchoL.delayTime.value = 0.054;
    sfxEchoR.delayTime.value = 0.083;
    const sfxEchoFbL = ctx.createGain();
    const sfxEchoFbR = ctx.createGain();
    sfxEchoFbL.gain.value = 0.16;
    sfxEchoFbR.gain.value = 0.14;
    const sfxEchoOutL = hasStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
    const sfxEchoOutR = hasStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
    if (hasStereoPanner) {
      sfxEchoOutL.pan.value = -0.44;
      sfxEchoOutR.pan.value = 0.44;
    }
    sfxEchoIn.connect(sfxEchoTone);
    sfxEchoTone.connect(sfxEchoL);
    sfxEchoTone.connect(sfxEchoR);
    sfxEchoL.connect(sfxEchoFbL);
    sfxEchoFbL.connect(sfxEchoR);
    sfxEchoR.connect(sfxEchoFbR);
    sfxEchoFbR.connect(sfxEchoL);
    sfxEchoL.connect(sfxEchoOutL);
    sfxEchoR.connect(sfxEchoOutR);
    sfxEchoOutL.connect(sfxGain);
    sfxEchoOutR.connect(sfxGain);
    sfxEchoOutL.connect(sfxReverb);
    sfxEchoOutR.connect(sfxReverb);

    // Vast 4.4s silky ambient stereo hall reverb dedicated to OPEN HORIZON
    musicReverb = ctx.createConvolver();
    musicReverb.buffer = buildImpulseResponse(4.4, 1.85, 0.36, 0.08, 0.024);
    musicReverbGain = ctx.createGain();
    musicReverbGain.gain.value = 0.58;
    musicReverb.connect(musicReverbGain);
    musicReverbGain.connect(musicGain);

    // Warm studio hall reverb dedicated to Area BGM
    areaBgmReverb = ctx.createConvolver();
    areaBgmReverb.buffer = buildImpulseResponse(1.85, 2.5, 0.3, 0.09, 0.012);
    areaBgmReverbGain = ctx.createGain();
    areaBgmReverbGain.gain.value = 0.42;
    areaBgmReverb.connect(areaBgmReverbGain);
    areaBgmReverbGain.connect(areaBgmGain);

    // Pristine 3.45s White-Hall Architectural Reverb & tempo-synced 96 BPM stereo ping-pong delay ("SECTOR 00")
    hubBusGain = ctx.createGain();
    hubBusGain.gain.value = 0.58;
    hubBusGain.connect(areaBgmGain);

    hubHallReverb = ctx.createConvolver();
    hubHallReverb.buffer = buildImpulseResponse(3.45, 2.05, 0.34, 0.075, 0.022);
    hubHallReverbGain = ctx.createGain();
    hubHallReverbGain.gain.value = 0.56;
    hubHallReverb.connect(hubHallReverbGain);
    hubHallReverbGain.connect(hubBusGain);

    hubDelayIn = ctx.createGain();
    hubDelayIn.gain.value = 0.24;
    const hubDelayTone = ctx.createBiquadFilter();
    hubDelayTone.type = 'lowpass';
    hubDelayTone.frequency.value = 2850;
    const hDelayL = ctx.createDelay(1.2);
    const hDelayR = ctx.createDelay(1.2);
    hDelayL.delayTime.value = (60 / 96) * 0.5;  // crisp 8th (0.3125s)
    hDelayR.delayTime.value = (60 / 96) * 0.75; // hypnotic dotted-8th (0.46875s)
    const hFbL = ctx.createGain();
    const hFbR = ctx.createGain();
    hFbL.gain.value = 0.34;
    hFbR.gain.value = 0.31;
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

    // Tempo-synced warm stereo ping-pong tape echo (54 BPM -> 8th = 0.556s, dotted-8th = 0.833s)
    musicDelayIn = ctx.createGain();
    musicDelayIn.gain.value = 0.28;
    const delayTone = ctx.createBiquadFilter();
    delayTone.type = 'lowpass';
    delayTone.frequency.value = 1950;
    musicDelayL = ctx.createDelay(1.5);
    musicDelayR = ctx.createDelay(1.5);
    musicDelayL.delayTime.value = (60 / 54) * 0.5;
    musicDelayR.delayTime.value = (60 / 54) * 0.75;
    const fbL = ctx.createGain();
    const fbR = ctx.createGain();
    fbL.gain.value = 0.36;
    fbR.gain.value = 0.33;
    const outL = hasStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
    const outR = hasStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
    if (hasStereoPanner) {
      outL.pan.value = -0.58;
      outR.pan.value = 0.58;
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
    samples.warmDecode(ctx);
    return ctx;
  }

  function playSfxSample(keyOrArr, opts) {
    return samples.play(ctx, sendOut, safeStartTime, keyOrArr, opts);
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

  function sendOut(node, wet = 0.24, pan = 0, echo = -1) {
    routeOut(node, sfxGain, sfxReverb, wet, pan);
    if (sfxEchoIn) {
      const echoAmt = echo >= 0 ? clamp(echo, 0, 0.65) : clamp((wet - 0.10) * 0.72, 0, 0.32);
      if (echoAmt > 0.005) {
        const eg = ctx.createGain();
        eg.gain.value = echoAmt;
        node.connect(eg);
        eg.connect(sfxEchoIn);
      }
    }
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
    const muted = Boolean(cfg.musicMuted || !cfg.musicEnabled || externalMediaDuck);
    const isFullArea = customMusicDuck && activeCustomTrackId.startsWith('__area_bgm_');
    const duckScale = externalMediaDuck ? 0 : (customMusicDuck ? (isFullArea ? 0 : 0.14) : 1.0);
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
    const duckScale = externalMediaDuck ? 0 : (customMusicDuck ? (isFullArea ? 0 : 0.14) : 1.0);
    if (musicGain && ctx) {
      const mTarget = (cfg.musicMuted || !cfg.musicEnabled || externalMediaDuck) ? 0 : cfg.musicVol * duckScale;
      musicGain.gain.setTargetAtTime(mTarget, now, 0.08);
    }
    if (areaBgmGain && ctx) {
      const aTarget = (cfg.musicMuted || !cfg.musicEnabled || externalMediaDuck) ? 0 : clamp(cfg.musicVol * 2.1, 0, 1.0);
      areaBgmGain.gain.setTargetAtTime(aTarget, now, 0.06);
    }
    syncFileVolume(immediateFile);
  }

  /* =====================================================================
     BUILT-IN MODERN SANDBOX AMBIENT SOUNDTRACK ("OPEN HORIZON")
     54 BPM in luminous Eb Lydian / C Minor 9 / Ab Maj9#11 — 48-bar 6-movement
     spacious atmospheric arc (~3m33s per cycle, evolving across cycles):
       - 4-voice detuned tape-drifting cloud pad with dual LFO breath & wow
       - Resonant harmonic air halo (pink noise tuned gently to each chord)
       - Deep silk sub-horizon drone foundation (slow velvety swell)
       - Watery bowed-glass FM blooms drifting across 54 BPM stereo tape echo
       - Sparse warm analog drift wisps with wide open breathing space
       - Subtle submerged deep-water pulse & air droplets in middle movements
     ===================================================================== */
  const HORIZON_BPM = 54;
  const HORIZON_BEAT = 60 / HORIZON_BPM; // ~1.1111s per beat (unhurried, spacious)
  const HORIZON_BAR = HORIZON_BEAT * 4;  // ~4.4444s per 4/4 bar

  function midiHz(m) {
    return 440 * Math.pow(2, (m - 69) / 12);
  }

  // 4 modern suspended modal 8-bar chapters (Eb Major / Eb Lydian / C Minor 9 / Ab Maj9#11):
  // Each bar: { b: sub root, p: cloud pad[4], g: glass bloom tones[5], air: resonant air midi }
  // Melody bars: [[beatOffset, midiNote, durBeats, vel], ...] — sparse, weightless, breathing!
  const HORIZON_THEMES = {
    // Theme A: Open Sky (Luminous EbMaj9 -> AbMaj9#11 -> Cm11 -> Bb6/9sus — expansive, weightless)
    A: {
      chords: [
        { b: 39, p: [51, 58, 62, 65], g: [67, 70, 74, 77, 82], air: 70 }, // Ebmaj9
        { b: 39, p: [51, 58, 63, 67], g: [70, 74, 79, 82, 86], air: 74 }, // Ebmaj7(add9)
        { b: 44, p: [51, 56, 63, 67], g: [68, 74, 75, 79, 82], air: 75 }, // Abmaj9(#11)
        { b: 44, p: [51, 56, 62, 67], g: [67, 72, 74, 79, 84], air: 74 }, // Abmaj9(#11) airy lift
        { b: 36, p: [48, 55, 62, 65], g: [67, 70, 74, 77, 79], air: 72 }, // Cm11
        { b: 41, p: [53, 56, 63, 67], g: [68, 72, 75, 79, 82], air: 75 }, // Fm9
        { b: 44, p: [51, 56, 62, 67], g: [70, 74, 75, 79, 86], air: 74 }, // Abmaj9(#11)
        { b: 46, p: [53, 58, 63, 65], g: [67, 70, 74, 77, 82], air: 70 }  // Bb9sus4
      ],
      melody: [
        [[1.0, 74, 2.8, 0.044]],                                          // D5 (open fifth glow)
        [[2.0, 79, 2.2, 0.042]],                                          // G5 (floating high)
        [[0.5, 77, 2.6, 0.044], [3.25, 75, 1.4, 0.036]],                  // F5 -> Eb5
        [[1.25, 74, 2.9, 0.040]],                                         // D5 (calm hover)
        [[0.75, 72, 2.6, 0.042]],                                         // C5
        [[1.5, 75, 2.4, 0.044], [3.5, 79, 1.4, 0.038]],                   // Eb5 -> G5
        [[0.75, 82, 2.8, 0.044]],                                         // Bb5 (sunlit crest)
        [[1.25, 77, 2.8, 0.040]]                                          // F5 (soft suspension)
      ]
    },

    // Theme B: Solar Drift (Radiant Ab Lydian -> Gm11 -> Fm9 -> EbMaj9 — wide sunlit expanse)
    B: {
      chords: [
        { b: 44, p: [51, 56, 62, 67], g: [67, 74, 75, 79, 84], air: 74 }, // Abmaj9(#11)
        { b: 46, p: [53, 58, 62, 67], g: [70, 74, 77, 79, 86], air: 77 }, // Bb6/9
        { b: 43, p: [50, 55, 62, 65], g: [67, 70, 74, 77, 82], air: 74 }, // Gm11
        { b: 36, p: [48, 55, 62, 63], g: [67, 70, 74, 79, 82], air: 72 }, // Cm9
        { b: 41, p: [53, 56, 63, 67], g: [68, 72, 75, 79, 84], air: 75 }, // Fm9
        { b: 44, p: [51, 58, 63, 67], g: [70, 74, 75, 79, 86], air: 74 }, // Abmaj9/Eb
        { b: 39, p: [51, 58, 62, 67], g: [67, 74, 77, 79, 82], air: 77 }, // Ebmaj9
        { b: 43, p: [50, 55, 62, 67], g: [70, 74, 79, 82, 86], air: 74 }  // Ebmaj9/G (luminous lift)
      ],
      melody: [
        [[0.5, 79, 2.8, 0.046], [3.25, 82, 1.5, 0.042]],                  // G5 -> Bb5
        [[1.0, 86, 2.8, 0.046]],                                          // D6 (high horizon)
        [[0.75, 82, 2.4, 0.044], [3.0, 79, 1.6, 0.040]],                  // Bb5 -> G5
        [[1.25, 74, 2.9, 0.042]],                                         // D5 (open breath)
        [[0.75, 75, 2.4, 0.044], [3.0, 79, 1.6, 0.040]],                  // Eb5 -> G5
        [[1.0, 81, 2.6, 0.042]],                                          // A5 (Lydian glint!)
        [[0.5, 82, 2.8, 0.046]],                                          // Bb5
        [[1.5, 79, 2.6, 0.040]]                                           // G5 (gentle release)
      ]
    },

    // Theme C: Quiet Pulse (Deep contemplative Cm9 -> AbMaj9 -> Fm11 -> Bb13sus4 — creative flow)
    C: {
      chords: [
        { b: 36, p: [48, 55, 62, 63], g: [67, 70, 74, 75, 79], air: 72 }, // Cm9
        { b: 44, p: [51, 56, 63, 67], g: [68, 74, 75, 79, 82], air: 75 }, // Abmaj9(#11)
        { b: 41, p: [53, 58, 63, 68], g: [70, 72, 75, 79, 82], air: 75 }, // Fm11
        { b: 39, p: [51, 58, 62, 65], g: [67, 70, 74, 77, 82], air: 70 }, // Ebmaj9
        { b: 43, p: [50, 55, 62, 65], g: [67, 70, 74, 77, 81], air: 74 }, // Gm11
        { b: 44, p: [51, 56, 62, 67], g: [70, 74, 75, 79, 84], air: 74 }, // Abmaj9(#11)
        { b: 41, p: [53, 56, 63, 67], g: [68, 72, 75, 79, 82], air: 72 }, // Fm9
        { b: 46, p: [53, 58, 63, 67], g: [67, 70, 74, 77, 82], air: 74 }  // Bb13sus4
      ],
      melody: [
        [[0.75, 75, 2.5, 0.044], [3.25, 74, 1.4, 0.038]],                 // Eb5 -> D5
        [[1.0, 79, 2.8, 0.044]],                                          // G5
        [[0.5, 77, 2.4, 0.042], [2.75, 75, 1.8, 0.040]],                  // F5 -> Eb5
        [[1.25, 74, 2.8, 0.042]],                                         // D5
        [[0.75, 77, 2.5, 0.044], [3.25, 79, 1.5, 0.042]],                 // F5 -> G5
        [[1.0, 82, 2.8, 0.044]],                                          // Bb5
        [[0.75, 79, 2.4, 0.042], [3.0, 77, 1.6, 0.038]],                  // G5 -> F5
        [[1.5, 74, 2.6, 0.040]]                                           // D5 (opens cleanly)
      ]
    },

    // Theme D: Still Air (Weightless twilight drift — ultra-calm open fifths dissolving back to Open Sky)
    D: {
      chords: [
        { b: 39, p: [51, 58, 63, 65], g: [70, 74, 77, 79, 82], air: 70 }, // Eb(add9)
        { b: 44, p: [51, 56, 63, 65], g: [68, 72, 75, 79, 82], air: 75 }, // Ab(add9)
        { b: 36, p: [48, 55, 62, 65], g: [67, 70, 74, 77, 82], air: 72 }, // Cm11
        { b: 44, p: [51, 56, 62, 67], g: [70, 74, 75, 79, 84], air: 74 }, // Abmaj9(#11)
        { b: 41, p: [53, 56, 63, 67], g: [68, 72, 75, 79, 82], air: 72 }, // Fm9
        { b: 39, p: [51, 58, 62, 67], g: [67, 74, 77, 82, 86], air: 74 }, // Ebmaj9
        { b: 44, p: [51, 58, 63, 67], g: [70, 74, 79, 82, 86], air: 75 }, // Abmaj9/Eb
        { b: 39, p: [51, 58, 62, 65], g: [67, 70, 74, 79, 82], air: 70 }  // Ebmaj9 (pure stillness)
      ],
      melody: [
        [[1.5, 79, 2.8, 0.036]],
        [],
        [[1.25, 74, 3.0, 0.036]],
        [],
        [[1.5, 75, 2.8, 0.036]],
        [[2.0, 82, 2.5, 0.038]],
        [],
        [[1.5, 74, 3.0, 0.034]]
      ]
    }
  };

  // 48-bar (6 x 8-bar) spacious modern ambient journey (~3m33s per full pass):
  const HORIZON_ARRANGEMENT = [
    { theme: 'A', name: 'OPEN SKY',      sub: false, glass: 'sparse', lead: false, pulse: 'none', droplets: false, padCutoff: 360, padVol: 0.088, airVol: 0.016 },
    { theme: 'A', name: 'GLASS HORIZON', sub: true,  glass: 'drift',  lead: true,  pulse: 'none', droplets: true,  padCutoff: 470, padVol: 0.098, airVol: 0.020 },
    { theme: 'B', name: 'SOLAR DRIFT',   sub: true,  glass: 'lush',   lead: true,  pulse: 'soft', droplets: true,  padCutoff: 610, padVol: 0.112, airVol: 0.024 },
    { theme: 'C', name: 'QUIET PULSE',   sub: true,  glass: 'drift',  lead: true,  pulse: 'flow', droplets: true,  padCutoff: 540, padVol: 0.104, airVol: 0.022 },
    { theme: 'B', name: 'HIGH ALTITUDE', sub: true,  glass: 'lush',   lead: false, pulse: 'soft', droplets: true,  padCutoff: 660, padVol: 0.116, airVol: 0.026 },
    { theme: 'D', name: 'STILL AIR',     sub: false, glass: 'sparse', lead: true,  pulse: 'none', droplets: false, padCutoff: 340, padVol: 0.084, airVol: 0.015 }
  ];

  /* Deep Silk Sub-Horizon Drone (velvety slow-attack sub foundation — never bouncy) */
  function playHorizonSub(freq, startT, dur, peakGain) {
    if (!ctx || !musicGain) return;
    const o1 = ctx.createOscillator();
    o1.type = 'sine';
    o1.frequency.setValueAtTime(freq, startT);

    const o2 = ctx.createOscillator();
    o2.type = 'triangle';
    o2.frequency.setValueAtTime(freq * 2.0, startT);
    const g2 = ctx.createGain();
    g2.gain.value = 0.10;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(215, startT);
    lp.frequency.exponentialRampToValueAtTime(125, startT + dur);

    const env = ctx.createGain();
    const atk = Math.min(0.46, dur * 0.20);
    const rel = Math.min(1.1, dur * 0.34);
    env.gain.setValueAtTime(0.0001, startT);
    env.gain.linearRampToValueAtTime(peakGain, startT + atk);
    env.gain.setValueAtTime(peakGain * 0.84, startT + Math.max(atk + 0.05, dur - rel));
    env.gain.exponentialRampToValueAtTime(0.0001, startT + dur);

    o1.connect(lp);
    o2.connect(g2);
    g2.connect(lp);
    lp.connect(env);
    routeOut(env, musicGain, musicReverb, 0.24, 0);

    o1.start(startT);
    o2.start(startT);
    o1.stop(startT + dur + 0.1);
    o2.stop(startT + dur + 0.1);
  }

  /* Watery Bowed-Glass FM Swell (slow lush bloom dissolving into wide hall & tape echo) */
  function playHorizonGlassBloom(freq, startT, dur, peakGain, pan = 0, harmonicRatio = 2.0) {
    if (!ctx || !musicGain) return;
    const car = ctx.createOscillator();
    car.type = 'sine';
    car.frequency.setValueAtTime(freq, startT);
    car.detune.setValueAtTime(rand(-3.2, 3.2), startT);

    const mod = ctx.createOscillator();
    mod.type = 'sine';
    mod.frequency.setValueAtTime(freq * harmonicRatio, startT);
    const modG = ctx.createGain();
    const atk = Math.min(0.42, dur * 0.24);
    modG.gain.setValueAtTime(0.0001, startT);
    modG.gain.linearRampToValueAtTime(freq * 0.34, startT + atk * 1.15);
    modG.gain.exponentialRampToValueAtTime(0.0001, startT + dur * 0.82);
    mod.connect(modG);
    modG.connect(car.frequency);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(Math.min(2600, freq * 3.1), startT);
    lp.frequency.exponentialRampToValueAtTime(Math.max(480, freq * 1.15), startT + dur);

    const env = ctx.createGain();
    const rel = Math.min(1.4, dur * 0.48);
    env.gain.setValueAtTime(0.0001, startT);
    env.gain.linearRampToValueAtTime(peakGain, startT + atk);
    env.gain.setValueAtTime(peakGain * 0.72, startT + Math.max(atk + 0.04, dur - rel));
    env.gain.exponentialRampToValueAtTime(0.0001, startT + dur);

    car.connect(lp);
    lp.connect(env);
    routeOut(env, musicGain, musicReverb, 0.76, pan);
    if (musicDelayIn) {
      const dSend = ctx.createGain();
      dSend.gain.value = 0.42;
      env.connect(dSend);
      dSend.connect(musicDelayIn);
    }

    car.start(startT);
    mod.start(startT);
    car.stop(startT + dur + 0.1);
    mod.stop(startT + dur + 0.1);
  }

  /* Warm Analog Tape Drift Wisp (weightless slow-swell floating lead — zero piano/chip attack) */
  function playHorizonDriftLead(freq, startT, dur, peakGain, pan = 0) {
    if (!ctx || !musicGain) return;
    const o1 = ctx.createOscillator();
    o1.type = 'sine';
    o1.frequency.setValueAtTime(freq, startT);
    o1.detune.setValueAtTime(-3.6, startT);

    const o2 = ctx.createOscillator();
    o2.type = 'triangle';
    o2.frequency.setValueAtTime(freq, startT);
    o2.detune.setValueAtTime(3.6, startT);
    const g2 = ctx.createGain();
    g2.gain.value = 0.24;

    const drift = ctx.createOscillator();
    drift.type = 'sine';
    drift.frequency.setValueAtTime(0.38, startT);
    const driftG = ctx.createGain();
    driftG.gain.value = freq * 0.0026;
    drift.connect(driftG);
    driftG.connect(o1.frequency);
    driftG.connect(o2.frequency);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(Math.min(1850, freq * 2.4), startT);
    lp.frequency.exponentialRampToValueAtTime(Math.max(460, freq * 1.05), startT + dur);

    const env = ctx.createGain();
    const atk = Math.min(0.48, dur * 0.28);
    const rel = Math.min(1.15, dur * 0.45);
    env.gain.setValueAtTime(0.0001, startT);
    env.gain.linearRampToValueAtTime(peakGain, startT + atk);
    env.gain.setValueAtTime(peakGain * 0.78, startT + Math.max(atk + 0.04, dur - rel));
    env.gain.exponentialRampToValueAtTime(0.0001, startT + dur);

    o1.connect(lp);
    o2.connect(g2);
    g2.connect(lp);
    lp.connect(env);
    routeOut(env, musicGain, musicReverb, 0.80, pan);
    if (musicDelayIn) {
      const dSend = ctx.createGain();
      dSend.gain.value = 0.34;
      env.connect(dSend);
      dSend.connect(musicDelayIn);
    }

    o1.start(startT);
    o2.start(startT);
    drift.start(startT);
    o1.stop(startT + dur + 0.12);
    o2.stop(startT + dur + 0.12);
    drift.stop(startT + dur + 0.12);
  }

  /* Submerged Deep-Water Pulse (pillowy muted sub-breath felt softly underneath the pad) */
  function playHorizonPulse(startT, peakGain = 0.068) {
    if (!ctx || !musicGain) return;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(78, startT);
    o.frequency.exponentialRampToValueAtTime(42, startT + 0.16);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(160, startT);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startT);
    env.gain.linearRampToValueAtTime(peakGain, startT + 0.022);
    env.gain.exponentialRampToValueAtTime(0.0001, startT + 0.28);

    o.connect(lp);
    lp.connect(env);
    routeOut(env, musicGain, musicReverb, 0.26, 0);

    o.start(startT);
    o.stop(startT + 0.32);
  }

  /* Soft Filtered Atmospheric Air Droplet (delicate organic stereo mist shimmer) */
  function playHorizonAirDroplet(startT, peakGain, pan = 0, brightHz = 3600) {
    if (!ctx || !musicGain || !whiteBuf) return;
    const src = makeNoise(false);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(brightHz, startT);
    bp.Q.value = 3.2;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startT);
    env.gain.linearRampToValueAtTime(peakGain, startT + 0.018);
    env.gain.exponentialRampToValueAtTime(0.0001, startT + 0.11);

    src.connect(bp);
    bp.connect(env);
    routeOut(env, musicGain, musicReverb, 0.56, pan);
    if (musicDelayIn) {
      const dSend = ctx.createGain();
      dSend.gain.value = 0.24;
      env.connect(dSend);
      dSend.connect(musicDelayIn);
    }

    src.start(startT, rand(0, 2.0), 0.14);
  }

  function scheduleAmbientPhrase() {
    if (!synthState.active || !ctx || externalMediaDuck) return;
    const nowCtx = ctx.currentTime;
    if (!synthState.nextBarTime || synthState.nextBarTime < nowCtx + 0.04) {
      synthState.nextBarTime = nowCtx + 0.08;
    }
    const barStart = synthState.nextBarTime;
    synthState.nextBarTime = barStart + HORIZON_BAR;

    const barNum = synthState.barIdx++;
    const formLen = HORIZON_ARRANGEMENT.length * 8; // 48 bars (~3m33s full arc)
    const formBar = barNum % formLen;
    const cycleNum = Math.floor(barNum / formLen);
    const segIdx = Math.floor(formBar / 8);
    const barInSec = formBar % 8;
    const arr = HORIZON_ARRANGEMENT[segIdx];
    const theme = HORIZON_THEMES[arr.theme];
    const chord = theme.chords[barInSec];
    const bt = HORIZON_BEAT;

    const prevSection = synthState.sectionName;
    synthState.sectionName = arr.name;
    if (prevSection !== arr.name) notifyUI();

    // 1. Glacially glide the 4-voice tape-drifting cloud pad into the new suspended harmony
    if (synthState.padOscs.length === 4) {
      chord.p.forEach((m, idx) => {
        try {
          synthState.padOscs[idx].frequency.setTargetAtTime(midiHz(m), barStart, 1.15);
        } catch (_) {}
      });
    }
    if (synthState.padFilter) {
      try {
        const cycleTint = (cycleNum % 2 === 1) ? 45 : 0;
        synthState.padFilter.frequency.setTargetAtTime(arr.padCutoff + cycleTint, barStart, 1.45);
      } catch (_) {}
    }
    if (synthState.padGain) {
      try {
        synthState.padGain.gain.setTargetAtTime(arr.padVol, barStart, 1.35);
      } catch (_) {}
    }
    if (synthState.airFilter && synthState.airGain) {
      try {
        synthState.airFilter.frequency.setTargetAtTime(midiHz(chord.air) * 2.0, barStart, 1.25);
        synthState.airGain.gain.setTargetAtTime(arr.airVol, barStart, 1.35);
      } catch (_) {}
    }

    // 2. Deep Silk Sub-Horizon foundation (slow blooming pedal anchoring the world)
    if (arr.sub) {
      playHorizonSub(midiHz(chord.b), barStart + 0.04, bt * 3.92, 0.118);
    }

    // 3. Watery Bowed-Glass FM Blooms drifting across stereo tape echo
    const gNotes = chord.g;
    const fmRatio = (cycleNum % 2 === 0) ? 2.0 : 3.0;
    if (arr.glass === 'sparse') {
      if (barInSec % 2 === 0) {
        const pick = gNotes[(barInSec + cycleNum) % gNotes.length];
        playHorizonGlassBloom(midiHz(pick), barStart + bt * 0.5, bt * 3.2, 0.028, barInSec % 4 === 0 ? -0.34 : 0.34, fmRatio);
      }
    } else if (arr.glass === 'drift') {
      const n1 = gNotes[(barInSec + cycleNum) % gNotes.length];
      const n2 = gNotes[(barInSec + 2 + cycleNum) % gNotes.length];
      playHorizonGlassBloom(midiHz(n1), barStart + bt * 0.25, bt * 2.8, 0.032, -0.38, fmRatio);
      playHorizonGlassBloom(midiHz(n2), barStart + bt * 2.25, bt * 2.6, 0.026, 0.38, 2.0);
    } else {
      // 'lush': layered wide-horizon glass swells + distant high octave reflection
      const n1 = gNotes[barInSec % gNotes.length];
      const n2 = gNotes[(barInSec + 2) % gNotes.length];
      const n3 = gNotes[(barInSec + 4) % gNotes.length];
      playHorizonGlassBloom(midiHz(n1), barStart + bt * 0.0, bt * 2.9, 0.034, -0.44, fmRatio);
      playHorizonGlassBloom(midiHz(n2), barStart + bt * 1.5, bt * 2.7, 0.028, 0.42, 2.0);
      playHorizonGlassBloom(midiHz(n3), barStart + bt * 2.75, bt * 2.6, 0.024, -0.22, 3.0);
      if (barInSec === 3 || barInSec === 7) {
        playHorizonGlassBloom(midiHz(gNotes[gNotes.length - 1] + 12), barStart + bt * 2.0, bt * 3.1, 0.016, 0.48, 2.0);
      }
    }

    // 4. Sparse Warm Analog Drift Wisps (unhurried melodic breath suspended in hall reverb)
    if (arr.lead) {
      const melBar = theme.melody[barInSec] || [];
      melBar.forEach(([bOff, midi, durB, vel], idx) => {
        const tNote = barStart + bt * bOff + rand(-0.02, 0.02);
        const pan = (idx % 2 === 0 ? -0.22 : 0.22) + rand(-0.08, 0.08);
        playHorizonDriftLead(midiHz(midi), tNote, bt * Math.max(1.5, durB), vel, pan);
      });
    }

    // 5. Subtle Submerged Pulse & Filtered Air Droplets (only in middle creative-flow chapters)
    if (arr.pulse === 'soft') {
      playHorizonPulse(barStart, 0.062);
      playHorizonPulse(barStart + bt * 2.0, 0.048);
    } else if (arr.pulse === 'flow') {
      playHorizonPulse(barStart, 0.068);
      playHorizonPulse(barStart + bt * 1.5, 0.044);
      playHorizonPulse(barStart + bt * 2.5, 0.056);
    }

    if (arr.droplets) {
      playHorizonAirDroplet(barStart + bt * 1.0, 0.011, -0.36, 3200 + (barInSec % 3) * 380);
      if (barInSec % 2 === 1 || arr.pulse === 'flow') {
        playHorizonAirDroplet(barStart + bt * 3.0, 0.010, 0.38, 3850 + (barInSec % 2) * 420);
      }
    }

    // Drift-free audio-clock lookahead (~200ms)
    const delayMs = Math.max(90, Math.round((synthState.nextBarTime - ctx.currentTime - 0.20) * 1000));
    synthState.timer = setTimeout(scheduleAmbientPhrase, delayMs);
  }

  function startAmbientSynth() {
    if (externalMediaDuck) {
      externalSuspendedBuiltIn = true;
      return;
    }
    if (synthState.active) return;
    if (!ensureContext()) return;
    synthState.active = true;
    synthState.nextBarTime = 0;
    const now = ctx.currentTime;
    const formLen = HORIZON_ARRANGEMENT.length * 8;
    const formBar = synthState.barIdx % formLen;
    const arr = HORIZON_ARRANGEMENT[Math.floor(formBar / 8)];
    const first = HORIZON_THEMES[arr.theme].chords[formBar % 8];

    // Breathing 4-voice warm tape-drifting cloud pad with dual glacial LFOs
    const padFilt = ctx.createBiquadFilter();
    padFilt.type = 'lowpass';
    padFilt.frequency.value = arr.padCutoff || 360;
    padFilt.Q.value = 0.65;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.065;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 95;
    lfo.connect(lfoG);
    lfoG.connect(padFilt.frequency);
    lfo.start(now);

    const driftLfo = ctx.createOscillator();
    driftLfo.type = 'sine';
    driftLfo.frequency.value = 0.21;
    const driftG = ctx.createGain();
    driftG.gain.value = 4.2; // Gentle ±4.2 cent analog tape wow
    driftLfo.connect(driftG);
    driftLfo.start(now);

    const padG = ctx.createGain();
    padG.gain.setValueAtTime(0.0001, now);
    padG.gain.linearRampToValueAtTime(arr.padVol || 0.088, now + 3.2);
    padFilt.connect(padG);
    padG.connect(musicGain);
    if (musicReverb) {
      const rv = ctx.createGain();
      rv.gain.value = 0.64;
      padG.connect(rv);
      rv.connect(musicReverb);
    }

    const detunes = [-7.0, -2.2, 2.2, 7.0];
    synthState.padOscs = first.p.map((m, i) => {
      const o = ctx.createOscillator();
      o.type = i % 2 === 0 ? 'sine' : 'triangle';
      o.frequency.value = midiHz(m);
      o.detune.value = detunes[i] || 0;
      driftG.connect(o.detune);
      o.connect(padFilt);
      o.start(now);
      return o;
    });

    // Subtle harmonic air halo (pink noise softly resonating at the chord's upper fifth)
    if (pinkBuf) {
      const airSrc = makeNoise(true);
      const airFilt = ctx.createBiquadFilter();
      airFilt.type = 'bandpass';
      airFilt.frequency.value = midiHz(first.air) * 2.0;
      airFilt.Q.value = 5.5;
      const airG = ctx.createGain();
      airG.gain.setValueAtTime(0.0001, now);
      airG.gain.linearRampToValueAtTime(arr.airVol || 0.016, now + 3.6);
      airSrc.connect(airFilt);
      airFilt.connect(airG);
      airG.connect(musicGain);
      if (musicReverb) {
        const airRv = ctx.createGain();
        airRv.gain.value = 0.72;
        airG.connect(airRv);
        airRv.connect(musicReverb);
      }
      airSrc.start(now, rand(0, 1.5));
      synthState.airSrc = airSrc;
      synthState.airFilter = airFilt;
      synthState.airGain = airG;
    }

    synthState.padGain = padG;
    synthState.padFilter = padFilt;
    synthState.padLfo = lfo;
    synthState.padLfoGain = lfoG;
    synthState.padDriftLfo = driftLfo;
    synthState.padDriftGain = driftG;

    scheduleAmbientPhrase();
    notifyUI();
  }

  function stopAmbientSynth() {
    if (!synthState.active) return;
    synthState.active = false;
    synthState.nextBarTime = 0;
    clearTimeout(synthState.timer);
    synthState.timer = null;
    if (ctx && (synthState.padGain || synthState.airGain)) {
      const now = ctx.currentTime;
      const oldGain = synthState.padGain;
      const oldFilter = synthState.padFilter;
      const oldOscs = synthState.padOscs.slice();
      const oldLfo = synthState.padLfo;
      const oldLfoG = synthState.padLfoGain;
      const oldDriftLfo = synthState.padDriftLfo;
      const oldDriftG = synthState.padDriftGain;
      const oldAirSrc = synthState.airSrc;
      const oldAirFilt = synthState.airFilter;
      const oldAirGain = synthState.airGain;
      try {
        if (oldGain) {
          oldGain.gain.cancelScheduledValues(now);
          oldGain.gain.setTargetAtTime(0.0001, now, 0.25);
        }
        if (oldAirGain) {
          oldAirGain.gain.cancelScheduledValues(now);
          oldAirGain.gain.setTargetAtTime(0.0001, now, 0.22);
        }
      } catch (_) {}
      setTimeout(() => {
        oldOscs.forEach(o => { try { o.stop(); o.disconnect(); } catch (_) {} });
        if (oldLfo) { try { oldLfo.stop(); oldLfo.disconnect(); } catch (_) {} }
        if (oldLfoG) { try { oldLfoG.disconnect(); } catch (_) {} }
        if (oldDriftLfo) { try { oldDriftLfo.stop(); oldDriftLfo.disconnect(); } catch (_) {} }
        if (oldDriftG) { try { oldDriftG.disconnect(); } catch (_) {} }
        if (oldFilter) { try { oldFilter.disconnect(); } catch (_) {} }
        if (oldGain) { try { oldGain.disconnect(); } catch (_) {} }
        if (oldAirSrc) { try { oldAirSrc.stop(); oldAirSrc.disconnect(); } catch (_) {} }
        if (oldAirFilt) { try { oldAirFilt.disconnect(); } catch (_) {} }
        if (oldAirGain) { try { oldAirGain.disconnect(); } catch (_) {} }
      }, 950);
    }
    synthState.padOscs = [];
    synthState.padGain = null;
    synthState.padFilter = null;
    synthState.padLfo = null;
    synthState.padLfoGain = null;
    synthState.padDriftLfo = null;
    synthState.padDriftGain = null;
    synthState.airSrc = null;
    synthState.airFilter = null;
    synthState.airGain = null;
    notifyUI();
  }

  /* =====================================================================
     MODERNISTIC AMBIENT-TECHNO HUB SOUNDTRACK ("SECTOR 00")
     96 BPM in cool-luminous D Dorian / F Lydian — 56-bar 7-movement arc
     (~2m20s full seamless cycle, hypnotic & weightlessly spacious):
       - Glass-Analog 4-Voice Drift Pad sweeping slowly through white-hall reverb
       - Crystalline FM Glass-Marimba syncopated stereo ping-pong arpeggios
       - Pillowy lowpassed minimal sub-techno pulse (felt more than heard)
       - Rounded analog sub-bass with soft sidechain-like breath
       - Whisper-quiet micro-air clicks / ghost 16th shimmer ticks
       - Sparse detuned warm analog drift lead that fades into the void
     ===================================================================== */
  const HUB_BPM = 96;
  const HUB_BEAT = 60 / HUB_BPM; // 0.625s per beat
  const HUB_BAR = HUB_BEAT * 4;  // 2.500s per 4/4 bar

  // 3 cool-luminous 8-bar suspended modal themes (D Dorian / F Lydian / A Minor 11)
  // Each chord: { b: sub root, b2: optional passing sub, p: glass pad[4], a: glass-marimba arp[6], c: warm chord[3] }
  const HUB_THEMES = {
    // Theme A: Blank Horizon (Clean, open, hypnotic suspended-in-time harmony)
    A: {
      chords: [
        { b: 38, b2: 0,  p: [50, 57, 64, 65], a: [62, 69, 76, 77, 81, 84], c: [57, 64, 69] }, // Dm9
        { b: 41, b2: 0,  p: [53, 60, 64, 67], a: [65, 72, 76, 79, 81, 84], c: [60, 64, 67] }, // Fmaj7(#11)
        { b: 40, b2: 43, p: [52, 59, 62, 67], a: [64, 67, 71, 74, 79, 81], c: [59, 62, 67] }, // C(add9)/E
        { b: 45, b2: 0,  p: [52, 57, 59, 62], a: [69, 71, 74, 76, 79, 81], c: [57, 59, 64] }, // Am11
        { b: 46, b2: 0,  p: [53, 57, 60, 62], a: [65, 69, 72, 74, 77, 81], c: [58, 62, 69] }, // Bbmaj9
        { b: 48, b2: 43, p: [52, 55, 57, 62], a: [67, 69, 72, 74, 76, 79], c: [55, 62, 64] }, // C6/9
        { b: 38, b2: 0,  p: [50, 55, 57, 60], a: [62, 67, 69, 72, 76, 77], c: [57, 60, 64] }, // Dm11
        { b: 45, b2: 0,  p: [52, 57, 59, 64], a: [64, 69, 71, 76, 79, 81], c: [57, 59, 64] }  // Asus2
      ],
      melody: [
        [[0.0, 81, 2.2, 0.056], [2.5, 76, 1.8, 0.048]],                         // A5 -> E5 (open 4th call)
        [[0.5, 79, 2.4, 0.054]],                                                // G5 (floating Lydian lift)
        [[0.0, 74, 1.5, 0.050], [2.0, 76, 2.0, 0.052]],                         // D5 -> E5
        [[0.5, 72, 3.0, 0.046]],                                                // C5 (stillness)
        [[0.0, 77, 1.75, 0.054], [2.25, 81, 2.1, 0.058]],                       // F5 -> A5
        [[0.5, 79, 1.75, 0.052], [2.5, 74, 1.6, 0.048]],                        // G5 -> D5
        [[0.0, 76, 2.8, 0.052]],                                                // E5 (hover)
        [[1.0, 74, 2.6, 0.046]]                                                 // D5 (dissolve)
      ]
    },

    // Theme B: Transit Pulse (Luminous forward drift with sleek crystalline intervals)
    B: {
      chords: [
        { b: 41, b2: 48, p: [53, 60, 64, 69], a: [65, 72, 76, 81, 84, 88], c: [60, 64, 69] }, // Fmaj9
        { b: 43, b2: 47, p: [55, 59, 64, 69], a: [67, 71, 74, 76, 81, 83], c: [59, 64, 69] }, // G6(add9)
        { b: 45, b2: 40, p: [52, 59, 60, 67], a: [69, 71, 76, 79, 83, 84], c: [59, 60, 67] }, // Am9
        { b: 40, b2: 47, p: [52, 57, 59, 62], a: [64, 69, 71, 74, 76, 79], c: [55, 59, 62] }, // Em7(add11)
        { b: 38, b2: 45, p: [50, 57, 64, 65], a: [62, 69, 72, 76, 77, 81], c: [57, 60, 64] }, // Dm9
        { b: 48, b2: 43, p: [52, 55, 59, 62], a: [64, 67, 71, 74, 79, 83], c: [55, 59, 62] }, // Cmaj9
        { b: 46, b2: 41, p: [53, 57, 62, 64], a: [65, 69, 74, 76, 81, 86], c: [58, 62, 64] }, // Bbmaj7(#11)
        { b: 48, b2: 0,  p: [55, 60, 62, 67], a: [67, 72, 74, 79, 81, 84], c: [55, 62, 67] }  // Csus2
      ],
      melody: [
        [[0.0, 84, 1.8, 0.056], [2.0, 81, 1.8, 0.052]],                         // C6 -> A5
        [[0.0, 83, 1.5, 0.054], [2.25, 79, 2.0, 0.050]],                        // B5 -> G5
        [[0.0, 84, 2.2, 0.058], [2.5, 83, 1.6, 0.052]],                         // C6 -> B5
        [[0.5, 79, 2.8, 0.050]],                                                // G5
        [[0.0, 77, 1.5, 0.052], [2.0, 76, 2.1, 0.050]],                         // F5 -> E5
        [[0.5, 74, 1.75, 0.050], [2.5, 79, 1.8, 0.054]],                        // D5 -> G5
        [[0.0, 81, 2.4, 0.056], [2.75, 79, 1.5, 0.050]],                        // A5 -> G5
        [[0.5, 76, 3.0, 0.048]]                                                 // E5
      ]
    },

    // Theme C: Outside Time (Weightless, sparse, vaporous suspension — beat drops out!)
    C: {
      chords: [
        { b: 45, b2: 0, p: [52, 57, 59, 62], a: [69, 74, 76, 79, 83, 88], c: [57, 59, 64] }, // Am11
        { b: 41, b2: 0, p: [53, 60, 64, 67], a: [65, 72, 76, 79, 81, 88], c: [60, 64, 67] }, // Fmaj7(#11)
        { b: 38, b2: 0, p: [50, 55, 57, 64], a: [62, 67, 69, 76, 77, 81], c: [55, 57, 64] }, // Dm11
        { b: 40, b2: 0, p: [52, 57, 59, 64], a: [64, 69, 71, 76, 79, 83], c: [57, 59, 64] }, // Emsus4
        { b: 43, b2: 0, p: [55, 59, 64, 69], a: [67, 71, 76, 81, 83, 86], c: [59, 64, 69] }, // G6/9
        { b: 41, b2: 0, p: [53, 60, 64, 69], a: [65, 72, 76, 81, 84, 88], c: [60, 64, 69] }, // Fmaj9
        { b: 38, b2: 0, p: [50, 57, 64, 65], a: [62, 69, 76, 77, 81, 84], c: [57, 64, 69] }, // Dm9
        { b: 45, b2: 0, p: [52, 57, 59, 64], a: [64, 69, 71, 76, 81, 83], c: [57, 59, 64] }  // A5(add9)
      ],
      melody: [
        [[1.0, 88, 2.8, 0.044]],                                                // E6 (distant signal)
        [[1.5, 84, 2.5, 0.044]],                                                // C6
        [[0.5, 81, 2.8, 0.044]],                                                // A5
        [[1.5, 79, 2.5, 0.042]],                                                // G5
        [[0.5, 83, 2.2, 0.046], [2.75, 86, 1.6, 0.044]],                        // B5 -> D6
        [[1.0, 84, 2.8, 0.046]],                                                // C6
        [[0.5, 81, 2.2, 0.044], [2.75, 76, 1.6, 0.042]],                        // A5 -> E5
        [[1.0, 74, 3.0, 0.040]]                                                 // D5 (liminal breath)
      ]
    }
  };

  // 7-Movement 56-Bar Modernistic Ambient-Techno Arc (~2m20s seamless cycle)
  const HUB_ARRANGEMENT = [
    { theme: 'A', name: 'ARRIVAL · ZERO',  arp: 'sparse', pulse: 'none', sub: false, ticks: false, lead: 'none',  padCutoff: 360, padVol: 0.056, shimmer: true  },
    { theme: 'A', name: 'WHITE TERMINAL',  arp: 'sync',   pulse: 'none', sub: true,  ticks: true,  lead: 'none',  padCutoff: 520, padVol: 0.072, shimmer: true  },
    { theme: 'A', name: 'TRANSIT PULSE',   arp: 'sync',   pulse: 'soft', sub: true,  ticks: true,  lead: 'drift', padCutoff: 740, padVol: 0.082, shimmer: true  },
    { theme: 'B', name: 'SECTOR 00',       arp: 'flow',   pulse: 'full', sub: true,  ticks: true,  lead: 'drift', padCutoff: 960, padVol: 0.090, shimmer: true  },
    { theme: 'C', name: 'OUTSIDE TIME',    arp: 'sparse', pulse: 'none', sub: false, ticks: false, lead: 'glass', padCutoff: 410, padVol: 0.064, shimmer: true  },
    { theme: 'B', name: 'SIGNAL DRIFT',    arp: 'flow',   pulse: 'soft', sub: true,  ticks: true,  lead: 'drift', padCutoff: 840, padVol: 0.086, shimmer: true  },
    { theme: 'A', name: 'STILLNESS',       arp: 'sparse', pulse: 'none', sub: false, ticks: false, lead: 'none',  padCutoff: 340, padVol: 0.050, shimmer: false }
  ];

  function routeHub(node, wet = 0.56, pan = 0, delayAmt = 0.28) {
    if (!hubBusGain) return;
    routeOut(node, hubBusGain, hubHallReverb, wet, pan);
    if (hubDelayIn && delayAmt > 0.01) {
      const ds = ctx.createGain();
      ds.gain.value = delayAmt;
      node.connect(ds);
      ds.connect(hubDelayIn);
    }
  }

  /* Crystalline FM Glass-Marimba Pluck (clean modernistic glass knock -> pure hovering sine ring) */
  function playHubGlassPluck(freq, startT, dur, peakGain, pan = 0, bright = 1.0) {
    if (!ctx || !hubBusGain) return;
    const car = ctx.createOscillator();
    car.type = 'sine';
    car.frequency.setValueAtTime(freq, startT);
    car.detune.setValueAtTime(rand(-1.6, 1.6), startT);

    // Subtle harmonic FM bell modulator decaying in ~85ms so notes feel glassy & sanitized, never harsh
    const mod = ctx.createOscillator();
    mod.type = 'sine';
    mod.frequency.setValueAtTime(freq * 2.0, startT);
    const modG = ctx.createGain();
    modG.gain.setValueAtTime(freq * 0.65 * bright, startT);
    modG.gain.exponentialRampToValueAtTime(0.01, startT + Math.min(0.11, dur * 0.25));
    mod.connect(modG);
    modG.connect(car.frequency);

    // Delicate 3x glass overtone glint on attack
    const o3 = ctx.createOscillator();
    o3.type = 'sine';
    o3.frequency.setValueAtTime(Math.min(8600, freq * 3.0), startT);
    const g3 = ctx.createGain();
    g3.gain.setValueAtTime(0.0001, startT);
    g3.gain.linearRampToValueAtTime(0.14 * bright, startT + 0.005);
    g3.gain.exponentialRampToValueAtTime(0.0001, startT + 0.14);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(Math.min(4400, freq * 5.5), startT);
    lp.frequency.exponentialRampToValueAtTime(Math.max(580, freq * 1.4), startT + dur);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startT);
    env.gain.linearRampToValueAtTime(peakGain, startT + 0.007);
    env.gain.exponentialRampToValueAtTime(peakGain * 0.28, startT + Math.min(0.32, dur * 0.32));
    env.gain.exponentialRampToValueAtTime(0.0001, startT + dur);

    car.connect(lp);
    o3.connect(g3);
    g3.connect(lp);
    lp.connect(env);

    routeHub(env, 0.64, pan, 0.48);

    car.start(startT);
    mod.start(startT);
    o3.start(startT);
    car.stop(startT + dur + 0.06);
    mod.stop(startT + Math.min(0.16, dur * 0.35) + 0.04);
    o3.stop(startT + 0.18);
  }

  /* Soft Warm Detuned Chord Pulse (airy modernistic Rhodes/analog keys bloom on downbeats) */
  function playHubAirChord(freq, startT, dur, peakGain, pan = 0) {
    if (!ctx || !hubBusGain) return;
    const o1 = ctx.createOscillator();
    o1.type = 'triangle';
    o1.frequency.setValueAtTime(freq, startT);
    o1.detune.setValueAtTime(-2.6, startT);

    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(freq, startT);
    o2.detune.setValueAtTime(2.6, startT);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(Math.min(1800, freq * 3.2), startT);
    lp.frequency.exponentialRampToValueAtTime(Math.max(360, freq * 1.2), startT + dur);

    const env = ctx.createGain();
    const atk = Math.min(0.14, dur * 0.18);
    env.gain.setValueAtTime(0.0001, startT);
    env.gain.linearRampToValueAtTime(peakGain, startT + atk);
    env.gain.exponentialRampToValueAtTime(peakGain * 0.44, startT + dur * 0.55);
    env.gain.exponentialRampToValueAtTime(0.0001, startT + dur);

    o1.connect(lp);
    o2.connect(lp);
    lp.connect(env);

    routeHub(env, 0.72, pan, 0.24);

    o1.start(startT);
    o2.start(startT);
    o1.stop(startT + dur + 0.08);
    o2.stop(startT + dur + 0.08);
  }

  /* Pillowy Minimal Ambient-Techno Pulse Kick (deep muffled 4-on-the-floor architectural heartbeat) */
  function playHubPulseKick(startT, peakGain) {
    if (!ctx || !hubBusGain) return;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(86, startT);
    o.frequency.exponentialRampToValueAtTime(43, startT + 0.11);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(155, startT);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startT);
    env.gain.linearRampToValueAtTime(peakGain, startT + 0.009);
    env.gain.exponentialRampToValueAtTime(0.0001, startT + 0.24);

    o.connect(lp);
    lp.connect(env);
    routeHub(env, 0.16, 0, 0);

    o.start(startT);
    o.stop(startT + 0.27);
  }

  /* Rounded Analog Sub-Bass (warm sine + whisper triangle breathing gently off the pulse) */
  function playHubAnalogSub(freq, startT, dur, peakGain) {
    if (!ctx || !hubBusGain) return;
    const o1 = ctx.createOscillator();
    o1.type = 'sine';
    o1.frequency.setValueAtTime(freq, startT);

    const o2 = ctx.createOscillator();
    o2.type = 'triangle';
    o2.frequency.setValueAtTime(freq * 2.0, startT);
    const g2 = ctx.createGain();
    g2.gain.value = 0.12;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(240, startT);
    lp.frequency.exponentialRampToValueAtTime(155, startT + dur);

    const env = ctx.createGain();
    const atk = Math.min(0.11, dur * 0.16);
    env.gain.setValueAtTime(0.0001, startT);
    env.gain.linearRampToValueAtTime(peakGain, startT + atk);
    env.gain.setValueAtTime(peakGain * 0.80, startT + Math.max(atk + 0.02, dur * 0.72));
    env.gain.exponentialRampToValueAtTime(0.0001, startT + dur);

    o1.connect(lp);
    o2.connect(g2);
    g2.connect(lp);
    lp.connect(env);

    routeHub(env, 0.24, 0, 0);

    o1.start(startT);
    o2.start(startT);
    o1.stop(startT + dur + 0.08);
    o2.stop(startT + dur + 0.08);
  }

  /* Ultra-Delicate Sanitized Micro-Air Tick (minimalist IDM/ambient-techno high-frequency shimmer) */
  function playHubMicroTick(startT, peakGain, pan = 0, brightHz = 5400) {
    if (!ctx || !hubBusGain || !whiteBuf) return;
    const src = makeNoise(false);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(brightHz, startT);
    bp.Q.value = 4.2;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startT);
    env.gain.linearRampToValueAtTime(peakGain, startT + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, startT + 0.024);

    src.connect(bp);
    bp.connect(env);
    routeHub(env, 0.32, pan, 0.22);

    src.start(startT, rand(0, 1.5), 0.032);
  }

  /* Liminal Detuned Drift Lead (weightless analog sine/triangle signal fading into the white hall) */
  function playHubLiminalLead(freq, startT, dur, peakGain, pan = 0) {
    if (!ctx || !hubBusGain) return;
    const o1 = ctx.createOscillator();
    o1.type = 'sine';
    o1.frequency.setValueAtTime(freq, startT);
    o1.detune.setValueAtTime(-3.2, startT);

    const o2 = ctx.createOscillator();
    o2.type = 'triangle';
    o2.frequency.setValueAtTime(freq, startT);
    o2.detune.setValueAtTime(3.2, startT);
    const g2 = ctx.createGain();
    g2.gain.value = 0.28;

    // Slow subtle analog pitch-drift LFO (classic warm nostalgic instability)
    const drift = ctx.createOscillator();
    drift.type = 'sine';
    drift.frequency.setValueAtTime(0.42, startT);
    const driftG = ctx.createGain();
    driftG.gain.value = freq * 0.0024;
    drift.connect(driftG);
    driftG.connect(o1.frequency);
    driftG.connect(o2.frequency);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(Math.min(2400, freq * 2.8), startT);
    lp.frequency.exponentialRampToValueAtTime(Math.max(520, freq * 1.15), startT + dur);

    const env = ctx.createGain();
    const atk = Math.min(0.28, dur * 0.28);
    const rel = Math.min(0.75, dur * 0.42);
    env.gain.setValueAtTime(0.0001, startT);
    env.gain.linearRampToValueAtTime(peakGain, startT + atk);
    env.gain.setValueAtTime(peakGain * 0.78, startT + Math.max(atk + 0.02, dur - rel));
    env.gain.exponentialRampToValueAtTime(0.0001, startT + dur);

    o1.connect(lp);
    o2.connect(g2);
    g2.connect(lp);
    lp.connect(env);

    routeHub(env, 0.78, pan, 0.42);

    o1.start(startT);
    o2.start(startT);
    drift.start(startT);
    o1.stop(startT + dur + 0.09);
    o2.stop(startT + dur + 0.09);
    drift.stop(startT + dur + 0.09);
  }

  function scheduleHubSanctuaryBar() {
    if (!hubState.active || !ctx || externalMediaDuck) return;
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

    // 1. Glide Lush 4-Voice Glass-Analog Drift Pad smoothly to new suspended harmony
    if (hubState.padOscs.length === 4) {
      chord.p.forEach((m, idx) => {
        try {
          hubState.padOscs[idx].frequency.setTargetAtTime(midiHz(m), barStart, 0.48);
        } catch (_) {}
      });
    }
    if (hubState.padFilter) {
      try {
        hubState.padFilter.frequency.setTargetAtTime(arr.padCutoff, barStart, 0.85);
      } catch (_) {}
    }
    if (hubState.padGain) {
      try {
        hubState.padGain.gain.setTargetAtTime(arr.padVol, barStart, 0.90);
      } catch (_) {}
    }

    // 2. Pillowy Muted Ambient-Techno Pulse Kick (4-on-the-floor or gentle half-time)
    if (arr.pulse === 'full') {
      for (let b = 0; b < 4; b++) {
        playHubPulseKick(barStart + bt * b, b === 0 ? 0.145 : 0.118);
      }
    } else if (arr.pulse === 'soft') {
      playHubPulseKick(barStart, 0.125);
      playHubPulseKick(barStart + bt * 2.0, 0.105);
      if (barInSec % 2 === 1) {
        playHubPulseKick(barStart + bt * 3.5, 0.072);
      }
    }

    // 3. Rounded Analog Sub-Bass (gentle breathing offset against pulse)
    if (arr.sub) {
      const subOff = arr.pulse !== 'none' ? 0.045 : 0.01;
      if (chord.b2) {
        playHubAnalogSub(midiHz(chord.b), barStart + subOff, bt * 2.4, 0.135);
        playHubAnalogSub(midiHz(chord.b2), barStart + bt * 2.5 + subOff, bt * 1.45, 0.105);
      } else {
        playHubAnalogSub(midiHz(chord.b), barStart + subOff, bt * 3.85, 0.135);
      }
    }

    // 4. Airy Warm Detuned Downbeat Chord Swell on even bars (softly reinforcing harmonic space)
    if (barInSec % 2 === 0 || arr.arp === 'flow') {
      chord.c.forEach((m, idx) => {
        const pan = -0.34 + (idx / Math.max(1, chord.c.length - 1)) * 0.68;
        playHubAirChord(midiHz(m), barStart + idx * 0.028, bt * 3.6, 0.028, pan);
      });
    }

    // 5. Signature Crystalline FM Glass-Marimba Syncopated Arpeggio (ping-ponging into infinite white space!)
    const aNotes = chord.a;
    if (arr.arp === 'sparse') {
      const steps = barInSec % 2 === 0
        ? [[0.0, 0, -0.36], [1.5, 2, 0.34], [2.75, 4, -0.22]]
        : [[0.5, 1, 0.36], [2.0, 3, -0.32], [3.25, 5, 0.28]];
      steps.forEach(([bOff, nIdx, pan]) => {
        playHubGlassPluck(midiHz(aNotes[nIdx % aNotes.length]), barStart + bt * bOff, bt * 2.4, 0.040, pan, 0.85);
      });
    } else if (arr.arp === 'sync') {
      const steps = [
        [0.0, 0, -0.42], [0.75, 2, 0.26], [1.5, 3, -0.18],
        [2.25, 4, 0.42], [3.0, 2, -0.28], [3.5, 5, 0.34]
      ];
      steps.forEach(([bOff, nIdx, pan], idx) => {
        const vel = idx === 0 || idx === 3 ? 0.044 : 0.032;
        playHubGlassPluck(midiHz(aNotes[nIdx % aNotes.length]), barStart + bt * bOff, bt * 1.9, vel, pan, 0.95);
      });
    } else {
      const steps = [
        [0.0, 0, -0.46], [0.5, 2, 0.18], [0.75, 3, -0.24], [1.5, 4, 0.44],
        [2.0, 1, -0.38], [2.5, 5, 0.32], [3.0, 3, -0.18], [3.5, 4, 0.46]
      ];
      steps.forEach(([bOff, nIdx, pan], idx) => {
        const vel = idx % 2 === 0 ? 0.042 : 0.030;
        playHubGlassPluck(midiHz(aNotes[nIdx % aNotes.length]), barStart + bt * bOff, bt * 1.75, vel, pan, 1.05);
      });
    }

    // 6. Whisper-Quiet Micro-Air Ticks (sleek modernistic rhythmic shimmer)
    if (arr.ticks) {
      const tickPattern = arr.pulse === 'full'
        ? [[0.5, 0.022, -0.35, 5600], [1.5, 0.020, 0.35, 6200], [2.25, 0.014, -0.20, 4800], [2.5, 0.024, 0.28, 5900], [3.5, 0.020, -0.38, 6400], [3.75, 0.013, 0.42, 5100]]
        : [[0.5, 0.016, -0.32, 5400], [1.75, 0.014, 0.34, 6000], [2.5, 0.018, -0.26, 5800], [3.5, 0.015, 0.32, 6200]];
      tickPattern.forEach(([bOff, vol, pan, hz]) => {
        playHubMicroTick(barStart + bt * bOff, vol, pan, hz);
      });
    }

    // 7. Sparse Liminal Lead Signals (dissolving softly into reverb — "something not really there")
    if (arr.lead !== 'none') {
      const melBar = theme.melody[barInSec] || [];
      melBar.forEach(([bOff, midi, durB, vel], idx) => {
        const tNote = barStart + bt * bOff;
        const pan = idx % 2 === 0 ? -0.22 : 0.22;
        if (arr.lead === 'glass') {
          playHubGlassPluck(midiHz(midi), tNote, bt * Math.max(2.2, durB * 1.3), vel * 0.82, pan, 0.75);
        } else {
          playHubLiminalLead(midiHz(midi), tNote, bt * Math.max(1.8, durB * 1.25), vel * 0.92, pan);
        }
      });
    }

    // 8. Distant High Crystal Harmonics on bars 3 & 7 (weightless architectural echo)
    if (arr.shimmer && (barInSec === 3 || barInSec === 7)) {
      const hiNote = aNotes[aNotes.length - 1] + 12;
      playHubGlassPluck(midiHz(hiNote), barStart + bt * 2.25, bt * 2.8, 0.022, 0.48, 0.70);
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

    // Lush 4-Voice Glass-Analog Drift Pad sweeping slowly through white-hall reverb
    const padFilt = ctx.createBiquadFilter();
    padFilt.type = 'lowpass';
    padFilt.frequency.value = firstArr.padCutoff;
    padFilt.Q.value = 1.15;

    // Gentle airy glass presence shelf around 1150 Hz
    const padFormant = ctx.createBiquadFilter();
    padFormant.type = 'peaking';
    padFormant.frequency.value = 1150;
    padFormant.Q.value = 1.0;
    padFormant.gain.value = 2.0;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.062;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 110;
    lfo.connect(lfoG);
    lfoG.connect(padFilt.frequency);
    lfo.start(now);

    const padG = ctx.createGain();
    padG.gain.setValueAtTime(0.0001, now);
    padG.gain.linearRampToValueAtTime(firstArr.padVol, now + 2.0);

    padFilt.connect(padFormant);
    padFormant.connect(padG);
    padG.connect(hubBusGain);
    if (hubHallReverb) {
      const rv = ctx.createGain();
      rv.gain.value = 0.70;
      padG.connect(rv);
      rv.connect(hubHallReverb);
    }

    hubState.padOscs = firstChord.p.map((m, i) => {
      const o = ctx.createOscillator();
      // Pure glass sine + warm triangle + whisper-quiet detuned saw for modernistic analog sheen
      o.type = i === 0 ? 'sine' : (i === 3 ? 'sawtooth' : 'triangle');
      o.frequency.value = midiHz(m);
      o.detune.value = (i - 1.5) * 5.4;
      if (i === 3) {
        const subG = ctx.createGain();
        subG.gain.value = 0.26;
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
     LOCAL MP3 AMBIENT MUSIC PLAYER (SEAMLESS WEB AUDIO LOOP + HTML5 AUDIO)
     --------------------------------------------------------------------- */
  function hasTrackFile(trackId = cfg.trackId) {
    const tr = AMBIENT_TRACKS[trackId];
    return Boolean(tr && tr.src);
  }

  function analyzeSeamlessLoop(audioBuffer) {
    const sr = audioBuffer.sampleRate || 44100;
    const len = audioBuffer.length || 0;
    const dur = audioBuffer.duration || (len / sr);
    const ch0 = audioBuffer.getChannelData(0);

    // 1. 20ms RMS envelope for fast structure & fade-out detection
    const win = Math.max(1, Math.round(sr * 0.02));
    const nF = Math.floor(len / win);
    const fps = sr / win;
    const env = new Float32Array(nF);
    for (let f = 0; f < nF; f++) {
      const base = f * win;
      let sumSq = 0;
      for (let k = 0; k < win; k += 4) {
        const v = ch0[base + k];
        sumSq += v * v;
      }
      env[f] = Math.sqrt(sumSq / Math.max(1, Math.ceil(win / 4)));
    }

    // Estimate median RMS across the body of the track to locate any trailing fade-out
    const bodyStart = Math.floor(nF * 0.15);
    const bodyEnd = Math.floor(nF * 0.80);
    const bodySlice = [];
    for (let f = bodyStart; f < bodyEnd; f += 2) bodySlice.push(env[f]);
    bodySlice.sort((a, b) => a - b);
    const medRms = bodySlice.length ? bodySlice[Math.floor(bodySlice.length * 0.5)] : 0.05;

    let activeEndF = nF - 1;
    const endThresh = medRms * 0.52;
    while (activeEndF > Math.floor(nF * 0.55) && env[activeEndF] < endThresh) {
      activeEndF--;
    }
    const activeEndSec = clamp((activeEndF + 1) / fps, dur * 0.55, dur);

    // 2. Stage 1: Coarse 20ms envelope autocorrelation to find repeating musical cycle period
    const refStartSec = Math.min(8.0, dur * 0.08);
    const refDurSec = Math.min(28.0, dur * 0.24);
    const refStartF = Math.floor(refStartSec * fps);
    const refLenF = Math.max(10, Math.floor(refDurSec * fps));
    const minLagF = Math.floor(dur * 0.35 * fps);
    const maxLagF = Math.floor(Math.min(dur * 0.62, activeEndSec - refStartSec - refDurSec - 0.5) * fps);

    let bestLagF = 0;
    let bestEnvCorr = -1;
    if (maxLagF > minLagF + 4 && refStartF + refLenF < nF) {
      let refMean = 0;
      for (let k = 0; k < refLenF; k++) refMean += env[refStartF + k];
      refMean /= refLenF;
      let refVar = 0;
      for (let k = 0; k < refLenF; k++) {
        const d = env[refStartF + k] - refMean;
        refVar += d * d;
      }
      if (refVar > 1e-9) {
        for (let lagF = minLagF; lagF <= maxLagF; lagF++) {
          const bOff = refStartF + lagF;
          let bMean = 0;
          for (let k = 0; k < refLenF; k++) bMean += env[bOff + k];
          bMean /= refLenF;
          let num = 0;
          let bVar = 0;
          for (let k = 0; k < refLenF; k++) {
            const da = env[refStartF + k] - refMean;
            const db = env[bOff + k] - bMean;
            num += da * db;
            bVar += db * db;
          }
          if (bVar > 1e-9) {
            const corr = num / Math.sqrt(refVar * bVar);
            if (corr > bestEnvCorr) {
              bestEnvCorr = corr;
              bestLagF = lagF;
            }
          }
        }
      }
    }

    // 3. Stage 2: Fine 1ms envelope + sample-level PCM phase alignment around detected cycle period
    let period = 0;
    let pcmCorr = 0;
    if (bestEnvCorr > 0.72 && bestLagF > 0) {
      const coarseLagSec = bestLagF / fps;
      const msWin = Math.max(1, Math.round(sr * 0.002));
      const fineStartS = Math.floor(Math.min(12.0, dur * 0.12) * sr);
      const fineFrames = Math.floor(Math.min(20.0, dur * 0.18) / 0.002);
      const refFine = new Float32Array(fineFrames);
      let rfMean = 0;
      for (let i = 0; i < fineFrames; i++) {
        const base = fineStartS + i * msWin;
        let s2 = 0;
        for (let k = 0; k < msWin; k += 4) {
          const v = ch0[base + k] || 0;
          s2 += v * v;
        }
        const val = Math.sqrt(s2 / Math.max(1, Math.ceil(msWin / 4)));
        refFine[i] = val;
        rfMean += val;
      }
      rfMean /= Math.max(1, fineFrames);
      let rfVar = 0;
      for (let i = 0; i < fineFrames; i++) {
        const d = refFine[i] - rfMean;
        rfVar += d * d;
      }

      let bestFineLagS = Math.round(coarseLagSec * sr);
      let bestFineCorr = -1;
      const searchSpanS = Math.round(0.08 * sr);
      const stepS = Math.max(1, Math.round(0.001 * sr));
      const baseLagS = bestFineLagS;
      if (rfVar > 1e-9) {
        for (let dS = -searchSpanS; dS <= searchSpanS; dS += stepS) {
          const candLagS = baseLagS + dS;
          if (fineStartS + candLagS + fineFrames * msWin >= len) continue;
          let cMean = 0;
          const tmp = new Float32Array(fineFrames);
          for (let i = 0; i < fineFrames; i++) {
            const base = fineStartS + candLagS + i * msWin;
            let s2 = 0;
            for (let k = 0; k < msWin; k += 4) {
              const v = ch0[base + k] || 0;
              s2 += v * v;
            }
            const val = Math.sqrt(s2 / Math.max(1, Math.ceil(msWin / 4)));
            tmp[i] = val;
            cMean += val;
          }
          cMean /= Math.max(1, fineFrames);
          let num = 0;
          let cVar = 0;
          for (let i = 0; i < fineFrames; i++) {
            const da = refFine[i] - rfMean;
            const db = tmp[i] - cMean;
            num += da * db;
            cVar += db * db;
          }
          if (cVar > 1e-9) {
            const c = num / Math.sqrt(rfVar * cVar);
            if (c > bestFineCorr) {
              bestFineCorr = c;
              bestFineLagS = candLagS;
            }
          }
        }
      }

      // Raw PCM sample phase refinement (+/- 12ms) in case the repeated cycle is waveform-locked
      const pcmRefStart = Math.floor(Math.min(22.0, dur * 0.2) * sr);
      const pcmRefLen = Math.floor(2.0 * sr);
      let refE = 0;
      for (let k = 0; k < pcmRefLen; k += 4) {
        const v = ch0[pcmRefStart + k] || 0;
        refE += v * v;
      }
      let bestPcmLagS = bestFineLagS;
      let bestPcmC = -1;
      if (refE > 1e-7 && pcmRefStart + bestFineLagS + pcmRefLen + Math.round(0.015 * sr) < len) {
        const pcmSpan = Math.round(0.012 * sr);
        for (let dS = -pcmSpan; dS <= pcmSpan; dS += 4) {
          const lagS = bestFineLagS + dS;
          let dot = 0;
          let bE = 0;
          for (let k = 0; k < pcmRefLen; k += 4) {
            const a = ch0[pcmRefStart + k];
            const b = ch0[pcmRefStart + lagS + k];
            dot += a * b;
            bE += b * b;
          }
          if (bE > 1e-7) {
            const c = dot / Math.sqrt(refE * bE);
            if (c > bestPcmC) {
              bestPcmC = c;
              bestPcmLagS = lagS;
            }
          }
        }
        const fineCenter = bestPcmLagS;
        for (let dS = -4; dS <= 4; dS++) {
          const lagS = fineCenter + dS;
          let dot = 0;
          let bE = 0;
          for (let k = 0; k < pcmRefLen; k += 2) {
            const a = ch0[pcmRefStart + k];
            const b = ch0[pcmRefStart + lagS + k];
            dot += a * b;
            bE += b * b;
          }
          if (bE > 1e-7) {
            const c = dot / Math.sqrt(refE * bE);
            if (c > bestPcmC) {
              bestPcmC = c;
              bestPcmLagS = lagS;
            }
          }
        }
      }

      pcmCorr = bestPcmC;
      period = (bestPcmC > 0.65 ? bestPcmLagS : bestFineLagS) / sr;
    }

    // 4. Compute safe loop window well ahead of any trailing fade-out
    let fadeDur = 3.0;
    let loopEnd = clamp(activeEndSec - 2.5, dur * 0.6, dur - 3.5);
    let loopStart = 3.5;

    if (period >= 15 && bestEnvCorr > 0.72) {
      loopEnd = clamp(activeEndSec - 2.5, period + fadeDur + 1.5, dur - 3.0);
      loopStart = loopEnd - period;
      if (loopStart < fadeDur + 0.5) {
        const shift = (fadeDur + 0.5) - loopStart;
        if (loopEnd + shift <= dur - 1.5) {
          loopStart += shift;
          loopEnd += shift;
        } else {
          fadeDur = clamp(loopStart - 0.25, 0.8, 3.0);
        }
      }
    } else {
      fadeDur = Math.min(3.5, dur * 0.12);
      loopStart = fadeDur + 0.5;
      loopEnd = Math.max(loopStart + 6.0, activeEndSec - 1.5);
      period = loopEnd - loopStart;
    }

    return { buffer: audioBuffer, dur, period, loopStart, loopEnd, fadeDur, envCorr: bestEnvCorr, pcmCorr };
  }

  function loadSeamlessTrack(src) {
    if (seamlessCache.has(src)) return Promise.resolve(seamlessCache.get(src));
    if (seamlessPending.has(src)) return seamlessPending.get(src);
    const p = fetch(src)
      .then(res => {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.arrayBuffer();
      })
      .then(arr => {
        const c = ensureContext();
        if (!c) throw new Error('No AudioContext');
        return c.decodeAudioData(arr.slice(0));
      })
      .then(decoded => {
        const info = analyzeSeamlessLoop(decoded);
        seamlessCache.set(src, info);
        seamlessPending.delete(src);
        return info;
      })
      .catch(err => {
        seamlessPending.delete(src);
        throw err;
      });
    seamlessPending.set(src, p);
    return p;
  }

  function stopSeamlessLoop(rememberPos = true) {
    if (loopState.timer !== null) {
      clearInterval(loopState.timer);
      loopState.timer = null;
    }
    const now = ctx ? ctx.currentTime : 0;
    if (rememberPos && loopState.active && loopState.info && loopState.nodes.length > 0 && ctx) {
      const latest = loopState.nodes[loopState.nodes.length - 1];
      if (latest && now >= latest.startedAt) {
        const pos = latest.startOffset + (now - latest.startedAt);
        const info = loopState.info;
        loopState.resumeOffset = pos < (info.loopEnd - info.fadeDur - 0.5) ? pos : info.loopStart;
      }
    }
    for (let i = 0; i < loopState.nodes.length; i++) {
      const n = loopState.nodes[i];
      try {
        if (ctx && n.gain) {
          n.gain.gain.cancelScheduledValues(now);
          n.gain.gain.setValueAtTime(Math.max(0.0001, n.gain.gain.value || 0.0001), now);
          n.gain.gain.linearRampToValueAtTime(0.0001, now + 0.12);
        }
        if (n.src) n.src.stop(now + 0.14);
      } catch (_) {}
    }
    loopState.nodes = [];
    loopState.active = false;
  }

  function spawnSeamlessDeck(info, startTime, bufferOffset, fadeInDur) {
    const src = ctx.createBufferSource();
    src.buffer = info.buffer;
    const gain = ctx.createGain();
    if (fadeInDur > 0.02) {
      gain.gain.value = 0;
      gain.gain.setValueCurveAtTime(XFADE_IN, startTime, fadeInDur);
    } else {
      gain.gain.value = 1.0;
    }
    src.connect(gain);
    gain.connect(musicGain);
    src.start(startTime, Math.max(0, bufferOffset));
    const entry = { src, gain, startedAt: startTime, startOffset: Math.max(0, bufferOffset), stopAt: Infinity };
    loopState.nodes.push(entry);
    return entry;
  }

  function tickSeamlessLoop() {
    if (!loopState.active || !loopState.info || !ctx) return;
    const now = ctx.currentTime;
    const info = loopState.info;

    // Prune already-finished faded-out decks
    if (loopState.nodes.length > 1) {
      loopState.nodes = loopState.nodes.filter(n => now <= n.stopAt + 0.25);
    }

    if (now + 2.2 < loopState.nextXfadeTime) return;

    const current = loopState.nodes[loopState.nodes.length - 1];
    if (!current) return;

    if (loopState.nextXfadeTime < now + 0.04) {
      // Tab woke up after missing scheduled crossfade: smoothly crossfade back to loopStart now
      const xfT = now + 0.05;
      const fDur = Math.min(1.6, info.fadeDur);
      try {
        current.gain.gain.cancelScheduledValues(now);
        current.gain.gain.setValueAtTime(Math.max(0.0001, current.gain.gain.value || 1.0), xfT);
        current.gain.gain.linearRampToValueAtTime(0.0001, xfT + fDur);
        current.src.stop(xfT + fDur + 0.08);
        current.stopAt = xfT + fDur + 0.08;
      } catch (_) {}
      spawnSeamlessDeck(info, xfT, info.loopStart, fDur);
      loopState.nextXfadeTime = xfT + (info.loopEnd - info.fadeDur - info.loopStart);
      return;
    }

    // Exact hardware-clock equal-power phase-locked crossfade
    const xfT = loopState.nextXfadeTime;
    const fDur = info.fadeDur;
    try {
      current.gain.gain.setValueCurveAtTime(XFADE_OUT, xfT, fDur);
      current.src.stop(xfT + fDur + 0.08);
      current.stopAt = xfT + fDur + 0.08;
    } catch (_) {}

    const nextStartOffset = Math.max(0, info.loopStart - fDur);
    spawnSeamlessDeck(info, xfT, nextStartOffset, fDur);
    loopState.nextXfadeTime = xfT + info.period;
  }

  function startSeamlessLoopFromInfo(track, info) {
    stopSeamlessLoop(false);
    if (!ensureContext() || !musicGain) return;
    if (ctx.state === 'suspended') {
      try { ctx.resume().catch(() => {}); } catch (_) {}
    }

    const sameTrack = loopState.src === track.src;
    const rawOff = sameTrack ? loopState.resumeOffset : 0;
    const startOff = clamp(rawOff, 0, Math.max(0, info.loopEnd - info.fadeDur - 1.0));
    const startT = ctx.currentTime + 0.03;

    loopState.src = track.src;
    loopState.info = info;
    loopState.active = true;

    spawnSeamlessDeck(info, startT, startOff, startOff > 0.05 ? 0.45 : 0.06);
    loopState.nextXfadeTime = startT + Math.max(1.0, info.loopEnd - info.fadeDur - startOff);
    loopState.timer = setInterval(tickSeamlessLoop, 450);

    fileState.currentSrc = track.src;
    fileState.playing = true;
    fileState.loading = false;
    fileState.failed = false;
    fileState.pendingGesture = false;
    stopAmbientSynth();
    syncGains(true);
    notifyUI();
  }

  function playSeamlessTrack(track) {
    const reqId = ++fileState.playRequestId;
    fileState.failed = false;
    if (fileState.audio) {
      try { fileState.audio.pause(); } catch (_) {}
    }
    const c = ensureContext();
    if (!c) return;
    if (c.state === 'suspended') {
      c.resume().catch(() => {});
    }

    const cached = seamlessCache.get(track.src);
    if (cached) {
      if (c.state !== 'running') {
        fileState.pendingGesture = true;
        attachAutoUnlockListeners();
        notifyUI();
        c.resume().then(() => {
          if (reqId !== fileState.playRequestId || !cfg.musicEnabled || cfg.trackId !== track.id) return;
          if (ctx && ctx.state === 'running') startSeamlessLoopFromInfo(track, cached);
        }).catch(() => {});
        return;
      }
      startSeamlessLoopFromInfo(track, cached);
      return;
    }

    fileState.loading = true;
    notifyUI();
    loadSeamlessTrack(track.src)
      .then(info => {
        if (reqId !== fileState.playRequestId || !cfg.musicEnabled || cfg.trackId !== track.id) return;
        if (externalMediaDuck) {
          externalSuspendedBuiltIn = true;
          fileState.loading = false;
          notifyUI();
          return;
        }
        if (!ctx || ctx.state !== 'running') {
          fileState.loading = false;
          fileState.pendingGesture = true;
          attachAutoUnlockListeners();
          notifyUI();
          return;
        }
        startSeamlessLoopFromInfo(track, info);
      })
      .catch(() => {
        if (reqId !== fileState.playRequestId) return;
        fileState.playing = false;
        fileState.loading = false;
        fileState.failed = true;
        if (cfg.musicEnabled && hasTrackFile()) startAmbientSynth();
        notifyUI();
      });
  }

  function ensureFileAudio() {
    if (fileState.audio) return fileState.audio;
    const audio = new Audio();
    audio.loop = true;
    audio.preload = 'metadata';
    audio.volume = 0;

    audio.addEventListener('loadstart', () => {
      const tr = AMBIENT_TRACKS[cfg.trackId];
      if (cfg.musicEnabled && tr && tr.src && !tr.seamlessLoop && !fileState.playing) {
        fileState.loading = true;
        notifyUI();
      }
    });

    audio.addEventListener('waiting', () => {
      const tr = AMBIENT_TRACKS[cfg.trackId];
      if (cfg.musicEnabled && tr && tr.src && !tr.seamlessLoop) {
        fileState.loading = true;
        notifyUI();
      }
    });

    audio.addEventListener('playing', () => {
      const tr = AMBIENT_TRACKS[cfg.trackId];
      if (!cfg.musicEnabled || !tr || !tr.src || tr.seamlessLoop) {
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
      const tr = AMBIENT_TRACKS[cfg.trackId];
      if (tr && tr.seamlessLoop) return;
      fileState.playing = false;
      fileState.loading = false;
      notifyUI();
    });

    audio.addEventListener('error', () => {
      const tr = AMBIENT_TRACKS[cfg.trackId];
      if (!fileState.currentSrc || !tr || !tr.src || tr.seamlessLoop) return;
      fileState.playing = false;
      fileState.loading = false;
      fileState.failed = true;
      fileState.pendingGesture = false;
      if (cfg.musicEnabled && hasTrackFile()) {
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
    if (track.seamlessLoop) {
      playSeamlessTrack(track);
      return;
    }
    stopSeamlessLoop(false);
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
          if (cfg.musicEnabled && hasTrackFile()) {
            startAmbientSynth();
          }
          notifyUI();
        });
      }
    } catch (_) {
      fileState.playing = false;
      fileState.loading = false;
      fileState.failed = true;
      if (cfg.musicEnabled && hasTrackFile()) startAmbientSynth();
      notifyUI();
    }
  }

  function preloadAmbientTrack() {
    if (cfg.musicEnabled && hasTrackFile()) {
      const track = AMBIENT_TRACKS[cfg.trackId];
      if (!track || !track.src) return;
      if (track.seamlessLoop) {
        if (ctx) loadSeamlessTrack(track.src).catch(() => {});
        return;
      }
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
    stopSeamlessLoop(true);
    fileState.playing = false;
    fileState.loading = false;
    fileState.pendingGesture = false;
    if (fileState.audio) {
      try { fileState.audio.pause(); } catch (_) {}
    }
  }

  function startMusic() {
    if (!cfg.musicEnabled || !musicAllowed) return;
    if (externalMediaDuck) {
      externalSuspendedBuiltIn = true;
      musicBooted = true;
      return;
    }
    ensureContext();
    musicBooted = true;
    if (hasTrackFile()) {
      stopAmbientSynth();
      playCurrentFileTrack();
    } else {
      stopFileMusic();
      startAmbientSynth();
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
        } else if (hasTrackFile() && fileState.pendingGesture && !fileState.playing) {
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
      } else if (hasTrackFile() && (!fileState.playing || fileState.pendingGesture)) {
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

    // Real recorded CC0 material foley (falls back seamlessly to synth only before decode completes)
    const volScale = isLand ? (0.35 * imp) : (0.32 * imp);
    if (mat === 'ICE') {
      if (playSfxSample(['fx_gem', 'step_glass_1'], { vol: volScale * 0.95, rate: (isLand ? 1.06 : 1.24) * p, rateJitter: 0.05, pan, wet: 0.36, delay: startOffset, maxDur: isLand ? 0.42 : 0.28 })) return;
    } else if (mat === 'GRASS') {
      if (playSfxSample(['step_grass_1', 'step_grass_2'], { vol: volScale * 1.05, rate: (isLand ? 0.92 : 1.06) * p, rateJitter: 0.06, pan, wet: 0.24, delay: startOffset, maxDur: isLand ? 0.38 : 0.26 })) {
        if (isLand && imp > 0.55) playSfxSample('fx_hurt_2', { vol: 0.12 * imp, rate: 0.72, filterType: 'lowpass', filterFreq: 320, pan, wet: 0.20, delay: startOffset, maxDur: 0.22 });
        return;
      }
    } else if (mat === 'METAL') {
      if (isLand) {
        if (playSfxSample('step_metal_land', { vol: volScale * 0.90, rate: 0.96 * p, rateJitter: 0.04, filterType: 'lowpass', filterFreq: 4200, pan, wet: 0.38, delay: startOffset, maxDur: 0.44 })) {
          if (imp > 0.72) playSfxSample(['step_metal_1', 'step_metal_2'], { vol: 0.14 * imp, rate: 0.86 * p, pan, wet: 0.32, delay: startOffset + 0.014, maxDur: 0.30 });
          return;
        }
      } else if (playSfxSample(['step_metal_1', 'step_metal_2', 'step_metal_3', 'step_metal_4'], { vol: volScale * 0.84, rate: 1.02 * p, rateJitter: 0.05, pan, wet: 0.34, delay: startOffset, maxDur: 0.28 })) {
        return;
      }
    } else if (mat === 'GLASS') {
      if (playSfxSample(['step_glass_1', 'step_glass_2'], { vol: volScale * 0.95, rate: (isLand ? 0.94 : 1.18) * p, rateJitter: 0.05, pan, wet: 0.38, delay: startOffset, maxDur: isLand ? 0.42 : 0.28 })) return;
    } else if (mat === 'MUD') {
      if (playSfxSample(['step_mud', 'step_wet'], { vol: volScale * 1.05, rate: (isLand ? 0.88 : 1.04) * p, rateJitter: 0.06, pan, wet: 0.28, delay: startOffset, maxDur: isLand ? 0.42 : 0.30 })) return;
    } else if (mat === 'SNOW') {
      if (playSfxSample('step_gravel', { vol: volScale * 0.96, rate: (isLand ? 1.18 : 1.34) * p, rateJitter: 0.06, filterType: 'highpass', filterFreq: 920, pan, wet: 0.26, delay: startOffset, maxDur: isLand ? 0.34 : 0.24 })) return;
    } else if (mat === 'SAND') {
      if (playSfxSample(['step_sand_1', 'step_sand_2'], { vol: volScale * 1.0, rate: (isLand ? 0.90 : 1.02) * p, rateJitter: 0.05, pan, wet: 0.24, delay: startOffset, maxDur: isLand ? 0.38 : 0.28 })) return;
    } else if (mat === 'WOOD') {
      const woodPool = isLand ? ['step_wood_3', 'step_wood_4'] : ['step_wood_1', 'step_wood_2'];
      if (playSfxSample(woodPool, { vol: volScale * 1.02, rate: (isLand ? 0.92 : 1.05) * p, rateJitter: 0.05, pan, wet: 0.30, delay: startOffset, maxDur: isLand ? 0.36 : 0.26 })) return;
    } else if (mat === 'STONE') {
      if (playSfxSample('step_stone', { vol: volScale * 1.04, rate: (isLand ? 0.88 : 1.05) * p, rateJitter: 0.06, pan, wet: 0.34, delay: startOffset, maxDur: isLand ? 0.38 : 0.26 })) {
        if (isLand && imp > 0.52) playSfxSample('build_stones', { vol: 0.14 * imp, rate: 0.95 * p, pan, wet: 0.28, delay: startOffset + 0.012, maxDur: 0.28 });
        return;
      }
    } else if (mat === 'DIRT') {
      if (playSfxSample('step_gravel', { vol: volScale * 1.02, rate: (isLand ? 0.86 : 0.96) * p, rateJitter: 0.06, filterType: 'lowpass', filterFreq: 2100, pan, wet: 0.24, delay: startOffset, maxDur: isLand ? 0.36 : 0.26 })) return;
    } else if (mat === 'CARPET') {
      if (playSfxSample(['step_carpet_1', 'step_carpet_2'], { vol: volScale * 1.0, rate: (isLand ? 0.88 : 1.02) * p, rateJitter: 0.05, pan, wet: 0.18, delay: startOffset, maxDur: isLand ? 0.32 : 0.24 })) return;
    } else if (mat === 'SLIME') {
      if (playSfxSample(['step_slime_1', 'step_slime_2'], { vol: volScale * 1.0, rate: (isLand ? 0.92 : 1.12) * p, rateJitter: 0.06, pan, wet: 0.32, delay: startOffset, maxDur: isLand ? 0.42 : 0.30 })) return;
    } else {
      if (playSfxSample(['step_default_1', 'step_default_2', 'step_default_3', 'step_default_4'], { vol: volScale * 1.08, rate: (isLand ? 0.86 : 1.02) * p, rateJitter: 0.05, filterType: isLand ? 'lowpass' : undefined, filterFreq: isLand ? 2400 : undefined, pan, wet: isLand ? 0.30 : 0.24, delay: startOffset, maxDur: isLand ? 0.36 : 0.26 })) {
        if (isLand && imp > 0.58) playSfxSample('fx_hurt_2', { vol: 0.14 * imp, rate: 0.78, filterType: 'lowpass', filterFreq: 400, pan, wet: 0.24, delay: startOffset, maxDur: 0.24 });
        return;
      }
    }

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
    playSurfaceFoley(material, 0.96, false, pan, footPitch, 0);
  }

  // 1b. Climbing ladder / vine rung tap (crisp hollow wooden rung knock)
  function playClimbStep() {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    stepFootToggle = 1 - stepFootToggle;
    const base = stepFootToggle ? 330 : 392;
    const pan = stepFootToggle ? -0.15 : 0.15;
    if (playSfxSample(['step_wood_3', 'step_wood_4'], { vol: 0.26, rate: stepFootToggle ? 1.10 : 1.22, rateJitter: 0.04, pan, wet: 0.28, maxDur: 0.24 })) return;
    playWoodBar(base * rand(0.97, 1.03), t, 0.11, 0.075, 0.16, pan, 0.88);
    playFilteredNoise(true, t, 0.025, 1400, 900, 1.8, 0.042, 0.06, 'bandpass', pan, 0.003);
  }

  // 2. Jumping Sound (tactile organic jump air whoosh + pop + material takeoff accent)
  function playJump(isWallJump = false, material = 'DEFAULT') {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    const p = rand(0.97, 1.03) * (isWallJump ? 1.14 : 1.0);
    const mat = normalizeMaterial(material);

    if (playSfxSample('fx_jump_whoosh', { vol: 0.24, rate: (isWallJump ? 1.24 : 1.10) * rand(0.96, 1.04), wet: 0.30, maxDur: 0.28 })) {
      playSfxSample(['build_pop_1', 'build_pop_2'], { vol: 0.17, rate: (isWallJump ? 1.28 : 1.12) * rand(0.96, 1.04), filterType: 'lowpass', filterFreq: 2200, wet: 0.28, maxDur: 0.22 });
      if (mat !== 'DEFAULT') {
        playSurfaceFoley(mat, 0.55, false, 0, 1.12, 0);
      }
      return;
    }

    // Warm resonant upward wooden-pop lift (fallback)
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

  // 2b. Bouncy Spring Block launch (real recorded physical spring twang)
  function playBounce(boosted = false) {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    const pitch = boosted ? 1.16 : 1.0;

    if (playSfxSample(boosted ? 'fx_bounce_2' : 'fx_bounce_1', { vol: boosted ? 0.36 : 0.32, rate: (boosted ? 1.14 : 1.02), rateJitter: 0.04, wet: 0.38 })) {
      if (boosted) playSfxSample('fx_bell_1', { vol: 0.16, rate: 1.24, delay: 0.02, wet: 0.40 });
      return;
    }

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
    if (playSfxSample('fx_jump_whoosh', { vol: 0.22, rate: 1.38, wet: 0.30, maxDur: 0.24 })) {
      playSfxSample('fx_gem', { vol: 0.20, rate: 1.24, wet: 0.36 });
      return;
    }
    playWoodBar(783.99, t, 0.105, 0.14, 0.24, 0, 1.06);
    playFilteredNoise(true, t, 0.09, 680, 2100, 1.4, 0.068, 0.15, 'bandpass', 0, 0.01);
  }

  // 3. Fall Impact / Landing Sound (material-aware acoustic impact + subtle displaced-air settle from high drops)
  function playLand(impact = 0.5, material = 'DEFAULT', fallDepth = 0) {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const imp = clamp(impact, 0.15, 1.0);
    const depth = clamp(Number(fallDepth) || 0, 0, 1);
    playSurfaceFoley(material, Math.min(1, imp + depth * 0.14), true, 0, 1.0 - depth * 0.08, 0);
    if (depth > 0.12) {
      // Soft rushing air-settle & cloth gust when landing from a considerable vertical drop
      const airVol = clamp(0.075 + depth * 0.13, 0.075, 0.21);
      if (!playSfxSample('fx_cloth', {
        vol: airVol,
        rate: clamp(0.92 - depth * 0.14, 0.74, 0.96),
        rateJitter: 0.04,
        filterType: 'lowpass',
        filterFreq: 1180 + depth * 420,
        wet: 0.34,
        maxDur: 0.28 + depth * 0.12
      })) {
        const t = safeStartTime(ctx.currentTime);
        playFilteredNoise(true, t, 0.14 + depth * 0.08, 720 + depth * 320, 210, 0.95, airVol * 0.72, 0.30, 'lowpass', 0, 0.015);
      }
    }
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
    if (playSfxSample('fx_cloth', { vol: 0.28, rate: isLay ? 0.88 : 1.04, filterType: 'lowpass', filterFreq: 1650, wet: 0.24, maxDur: isLay ? 0.32 : 0.24 })) {
      playSfxSample('build_place_2', { vol: 0.14, rate: isLay ? 0.78 : 0.90, filterType: 'lowpass', filterFreq: 1100, wet: 0.22, maxDur: 0.18 });
      return;
    }
    playFilteredNoise(true, t, isLay ? 0.14 : 0.095, isLay ? 620 : 820, 220, 0.9, 0.105, 0.14, 'lowpass', 0, 0.012);
    playWoodBar(isLay ? 220 : 285, t, 0.105, 0.07, 0.14, 0, 0.85);
  }

  // 4. Death Sound (real wooden toy tumble or deep underwater drown)
  function playDeath(reason = 'deadly') {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);

    if (reason === 'drown') {
      if (playSfxSample('water_bubbles', { vol: 0.34, rate: 0.84, filterType: 'lowpass', filterFreq: 1150, wet: 0.44 })) {
        playSfxSample('water_splash_heavy', { vol: 0.28, rate: 0.72, filterType: 'lowpass', filterFreq: 800, wet: 0.42 });
        return;
      }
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

    // Real recorded wooden marionette collapse + impact thud
    if (playSfxSample('fx_death_tumble', { vol: 0.34, rate: reason === 'abyss' ? 0.86 : 0.98, delay: 0.025, wet: 0.36 })) {
      playSfxSample('fx_hurt_1', { vol: 0.32, rate: 0.82, wet: 0.32 });
      return;
    }

    // Warm hollow descending wood-flute / toy tumble (fallback)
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
    if (playSfxSample(['fx_hurt_1', 'fx_hurt_2'], { vol: 0.38, rate: 0.96, rateJitter: 0.06, wet: 0.30 })) {
      playSfxSample('fx_wood_knock', { vol: 0.18, rate: 0.88, rateJitter: 0.06, wet: 0.24, maxDur: 0.22 });
      return;
    }
    // Punchy muted wooden knock + warm low impact thump (fallback)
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
    if (playSfxSample('fx_bell_2', { vol: 0.28, rate: 1.06, wet: 0.44 })) {
      playSfxSample('ui_swipe', { vol: 0.14, rate: 1.24, wet: 0.34, maxDur: 0.28 });
      return;
    }
    // Warm comforting D-major ascending revival bloom (fallback)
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
      if (playSfxSample('water_splash_out', { vol: 0.34 * imp, rate: (thick ? 0.68 : 1.02) * rand(0.95, 1.05), filterType: thick ? 'lowpass' : undefined, filterFreq: thick ? 1200 : undefined, wet: 0.38 })) {
        playSfxSample('water_bubble', { vol: 0.14 * imp, rate: thick ? 0.72 : 1.12, delay: 0.045, pan: rand(-0.22, 0.22), wet: 0.42 });
        return;
      }
      // Smooth upward surface-tension glug (fallback)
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

    // Entry Splash: real recorded water splash + bubble pop
    if (playSfxSample(imp > 0.75 ? 'water_splash_heavy' : 'water_splash_in', { vol: 0.38 * imp, rate: (thick ? 0.66 : 0.98) * rand(0.95, 1.05), filterType: thick ? 'lowpass' : undefined, filterFreq: thick ? 1150 : undefined, wet: 0.40 })) {
      playSfxSample('water_bubble', { vol: 0.18 * imp, rate: thick ? 0.70 : 1.04, delay: 0.055, pan: rand(-0.26, 0.26), wet: 0.44 });
      return;
    }

    // Entry Splash: 1. Warm water-cavity plunge bloop (fallback)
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
    if (playSfxSample('water_splash_out', { vol: 0.32, rate: 1.14, rateJitter: 0.05, wet: 0.38 })) {
      playSfxSample('water_bubble', { vol: 0.18, rate: 1.20, delay: 0.022, pan: 0.16, wet: 0.42 });
      return;
    }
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
    if (playSfxSample('water_swim', { vol: 0.24, rate: upward ? 1.12 : 0.92, rateJitter: 0.06, filterType: 'lowpass', filterFreq: 1650, pan, wet: 0.38, maxDur: 0.38 })) {
      playSfxSample('water_bubble', { vol: 0.12, rate: upward ? 1.16 : 0.95, delay: 0.04, pan: -pan, wet: 0.42 });
      return;
    }
    // Soft cupped-hand underwater displacement pulse (fallback)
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
    if (playSfxSample('water_bubble', { vol: urgent ? 0.30 : 0.24, rate: urgent ? 1.28 : 1.02, rateJitter: 0.06, pan: rand(-0.15, 0.15), wet: 0.38 })) return;
    const baseF = urgent ? rand(540, 680) : rand(390, 510);
    spawnBubblePop(t, baseF, baseF * (urgent ? 2.2 : 1.92), urgent ? 0.115 : 0.102, 0.048, rand(-0.15, 0.15));
  }

  function playGasp() {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    if (playSfxSample('fx_air_puff', { vol: 0.26, rate: 1.18, wet: 0.30, maxDur: 0.32 })) {
      playSfxSample('fx_gem', { vol: 0.12, rate: 1.10, delay: 0.02, wet: 0.36 });
      return;
    }
    playFilteredNoise(true, t, 0.17, 780, 2150, 1.4, 0.115, 0.22, 'bandpass', 0, 0.035);
    playCrystalBell(587.33, t + 0.02, 0.088, 0.18, 0.32, 0);
  }

  function playDrownHurt() {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    if (playSfxSample('fx_hurt_2', { vol: 0.32, rate: 0.72, filterType: 'lowpass', filterFreq: 520, wet: 0.38 })) {
      playSfxSample('water_bubble', { vol: 0.22, rate: 0.88, delay: 0.02, pan: rand(-0.2, 0.2), wet: 0.42 });
      return;
    }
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

  // 6. Creation Success Sound (crisp mechanical studio shutter capture + subtle confirm pop)
  function playCreateSuccess() {
    if (cfg.sfxMuted) return;
    if (!unlocked) unlock(false);
    if (!ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    if (playSfxSample('fx_save_shutter', { vol: 0.36, rate: 1.04, wet: 0.28 })) {
      playSfxSample('fx_pop_clean', { vol: 0.16, rate: 1.08, delay: 0.055, wet: 0.30 });
      return;
    }

    // Warm marimba root anchor (fallback)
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

  // 7. Cookie Crunch Sound on Block Delete (crisp, punchy dry snap & crumble)
  function playCookieCrunch() {
    if (cfg.sfxMuted) return;
    if (!unlocked) unlock(false);
    if (!ensureContext()) return;
    const nowMs = performance.now();
    if (nowMs - throttle.crunch < 48) return;
    throttle.crunch = nowMs;

    const t = safeStartTime(ctx.currentTime);
    const p = rand(0.94, 1.06);

    if (playSfxSample('build_crunch', { vol: 0.42, rate: 1.04 * p, pan: rand(-0.16, 0.16), wet: 0.28, maxDur: 0.38 })) {
      playSfxSample('build_place_2', { vol: 0.16, rate: 0.90 * p, pan: rand(-0.12, 0.12), wet: 0.24, maxDur: 0.22 });
      return;
    }

    // Warm dry wooden bite weight (fallback)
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
    if (playSfxSample('build_stones', { vol: 0.28, rate: 1.06 * p, pan: rand(-0.18, 0.18), wet: 0.28, maxDur: 0.30 })) return;
    // Dry gritty creak + two small pebble rattles (fallback)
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
    if (playSfxSample('build_break', { vol: 0.38, rate: p, pan: rand(-0.14, 0.14), wet: 0.34 })) {
      playSfxSample('build_stones', { vol: 0.20, rate: 0.94 * p, delay: 0.02, pan: rand(-0.2, 0.2), wet: 0.30, maxDur: 0.36 });
      return;
    }
    // Low hollow drop + cascading dry fracture pebbles (fallback)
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
    if (playSfxSample('build_pop_1', { vol: 0.26, rate: 1.18 * p, pan: rand(-0.15, 0.15), wet: 0.32 })) {
      playSfxSample('fx_gem', { vol: 0.18, rate: 1.15 * p, delay: 0.015, pan: rand(-0.18, 0.18), wet: 0.40 });
      return;
    }
    // Crisp airy pop as block finishes fading back in (fallback)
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
      if (playSfxSample('fx_bell_1', { vol: 0.25, rate: 1.14, rateJitter: 0.03, pan: -0.15, wet: 0.46 })) {
        playSfxSample('fx_gem', { vol: 0.19, rate: 1.18, delay: 0.042, pan: 0.18, wet: 0.48 });
        return;
      }
      // Soft atmospheric shimmer bloom (fallback)
      playCrystalBell(587.33 * rand(0.99, 1.01), t, 0.108, 0.42, 0.48, -0.2);
      playCrystalBell(880.00 * rand(0.99, 1.01), t + 0.045, 0.095, 0.46, 0.50, 0.2);
      playFilteredNoise(true, t, 0.22, 900, 1800, 1.2, 0.052, 0.32, 'bandpass', 0, 0.05);
      return;
    }

    // Tactile wooden-toy block snap (real recorded wood block knock)
    if (playSfxSample(['build_place_1', 'build_place_2'], { vol: 0.32, rate: 1.04, rateJitter: 0.05, pan: rand(-0.10, 0.10), wet: 0.26, maxDur: 0.24 })) return;
    const p = rand(0.97, 1.03);
    playWoodBar(355 * p, t, 0.125, 0.058, 0.14, rand(-0.10, 0.10), 0.76);
    playFilteredNoise(false, t, 0.016, 2400 * p, 1400 * p, 1.8, 0.055, 0.05, 'bandpass', 0, 0.002);
  }

  // 7c. Block Pickup / Redo (crisp real wooden item pickup)
  function playPickup() {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    if (playSfxSample('build_pickup', { vol: 0.30, rate: 1.12, rateJitter: 0.04, pan: -0.08, wet: 0.28, maxDur: 0.26 })) {
      playSfxSample('build_pop_2', { vol: 0.16, rate: 1.24, delay: 0.022, pan: 0.10, wet: 0.30 });
      return;
    }
    const p = rand(0.985, 1.015);
    playWoodBar(440 * p, t, 0.118, 0.065, 0.18, -0.1, 1.15);
    playWoodBar(659.25 * p, t + 0.028, 0.112, 0.09, 0.24, 0.12, 1.04);
  }

  // 7d. Sprite / World / Item Delete Sound (crisp real paper-crumple discard + dry snap)
  function playDelete() {
    if (cfg.sfxMuted || cfg.sfxVol <= 0.001) return;
    if (!unlocked) unlock(false);
    if (!ensureContext()) return;
    const nowMs = performance.now();
    if (nowMs - throttle.crunch < 48) return;
    throttle.crunch = nowMs;

    const p = rand(0.95, 1.05);
    if (playSfxSample('fx_delete', { vol: 0.36, rate: 1.14 * p, wet: 0.26, maxDur: 0.44 })) {
      playSfxSample('build_crunch', { vol: 0.24, rate: 1.10 * p, delay: 0.02, wet: 0.24, maxDur: 0.32 });
      return;
    }
    playCookieCrunch();
  }

  // 8. Deselect / Undo Sound (soft downward wooden tuck + velvety air flick)
  function playDeselect() {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    if (playSfxSample('ui_swipe', { vol: 0.20, rate: 1.24, rateJitter: 0.04, pan: 0.08, wet: 0.26, maxDur: 0.22 })) {
      playSfxSample('fx_wood_knock', { vol: 0.22, rate: 0.88, rateJitter: 0.04, delay: 0.02, pan: -0.10, wet: 0.24 });
      return;
    }
    const p = rand(0.985, 1.015);
    playWoodBar(587.33 * p, t, 0.114, 0.075, 0.20, 0.1, 0.9);
    playWoodBar(392.00 * p, t + 0.034, 0.11, 0.095, 0.22, -0.12, 0.86);
    playFilteredNoise(true, t, 0.085, 1650, 520, 1.25, 0.058, 0.18, 'bandpass', 0, 0.01);
  }

  // 8b. Held Block Rotate / Flip Click (crisp real mechanical tick + physical card-flip on mirror)
  function playRotate(isFlip = false) {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    if (isFlip) {
      if (playSfxSample('ui_flip', { vol: 0.30, rate: 1.15, rateJitter: 0.04, wet: 0.24, maxDur: 0.28 })) return;
    } else {
      if (playSfxSample('ui_tick', { vol: 0.30, rate: 1.08, rateJitter: 0.04, wet: 0.18, echo: 0.05 })) return;
    }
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
  const PIXO_VOICE_RATES = [0.96, 1.06, 1.16, 1.28, 1.14, 1.04, 1.36, 1.24];
  function playPixoVoice(charIdx = 0) {
    if (!unlocked || cfg.sfxMuted || cfg.sfxVol <= 0.001 || !ensureContext()) return;
    const nowMs = performance.now();
    if (nowMs - lastPixoVoiceMs < 54) return;
    lastPixoVoiceMs = nowMs;

    const rate = PIXO_VOICE_RATES[Math.abs(charIdx | 0) % PIXO_VOICE_RATES.length];
    if (playSfxSample('build_pop_1', { vol: 0.22, rate, rateJitter: 0.02, filterType: 'lowpass', filterFreq: 1650, pan: -0.22, wet: 0.24, maxDur: 0.095 })) return;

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
    // Soft, cozy two-note ascending acoustic bell chime (gentle attack & warm roll-off — never jarring!)
    if (playSfxSample('fx_bell_2', { vol: 0.17, rate: 0.96, fadeIn: 0.009, filterType: 'lowpass', filterFreq: 3400, pan: -0.10, wet: 0.42, maxDur: 0.52 })) {
      playSfxSample('fx_bell_1', { vol: 0.19, rate: 1.06, delay: 0.085, fadeIn: 0.009, filterType: 'lowpass', filterFreq: 4200, pan: 0.10, wet: 0.46, maxDur: 0.68 });
      playSfxSample('fx_pop_clean', { vol: 0.10, rate: 1.16, delay: 0.012, fadeIn: 0.004, pan: -0.04, wet: 0.28 });
      return;
    }
    const t = safeStartTime(ctx.currentTime);
    const notes = [587.33, 739.99, 880.00, 1174.66];
    for (let i = 0; i < notes.length; i++) {
      const st = t + i * 0.044;
      playCrystalBell(notes[i], st, i === notes.length - 1 ? 0.095 : 0.082, i === notes.length - 1 ? 0.34 : 0.18, 0.32, -0.22 + i * 0.06);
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

    // Real recorded studio mechanical switch clicks (RMS-normalized for equal loudness across variants)
    const clickKey = variant === 'primary' ? 'ui_click_2' : (variant === 'soft' ? 'ui_click_soft' : 'ui_click_1');
    if (playSfxSample(clickKey, { vol: 0.30, rate: 1.0, wet: 0.15, echo: 0.035 })) return;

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

    if (playSfxSample('ui_error', { vol: 0.28, rate: 0.92, filterType: 'lowpass', filterFreq: 1200, pan: -0.06, wet: 0.20, echo: 0.06, maxDur: 0.18 })) {
      playSfxSample('ui_error', { vol: 0.26, rate: 0.74, delay: 0.068, filterType: 'lowpass', filterFreq: 980, pan: 0.06, wet: 0.22, echo: 0.07, maxDur: 0.24 });
      return;
    }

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

  // 10. Menu Swipe Away / Restore Sound (real air whoosh + crisp dock click)
  function playMenuSwipe(hiding = true) {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    if (playSfxSample('ui_swipe', { vol: 0.28, rate: hiding ? 0.92 : 1.16, pan: hiding ? 0.18 : -0.18, wet: 0.30, maxDur: 0.32 })) {
      playSfxSample('ui_click_soft', { vol: 0.18, rate: hiding ? 0.90 : 1.12, delay: hiding ? 0.025 : 0.075, wet: 0.18, echo: 0.04 });
      return;
    }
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

  // 10c. Trifold World Map Unfold / Refold Foley (real recorded paper/atlas flips synced to 3D leaves)
  function playMapFold(opening = true) {
    if (cfg.sfxMuted || cfg.sfxVol <= 0.001) return;
    if (!unlocked) unlock(false);
    if (!ensureContext()) return;
    if (opening) {
      // Right cover unfolds first, then left inside flap opens smoothly across the stereo field
      const a = playSfxSample('map_unfold', { vol: 0.42, rate: 0.96, rateJitter: 0.03, delay: 0.045, pan: 0.14, wet: 0.24 });
      const b = playSfxSample('map_fold_leaf', { vol: 0.30, rate: 1.08, rateJitter: 0.03, delay: 0.175, pan: -0.14, wet: 0.22 });
      if (a || b) return;
    } else {
      // Left inside flap tucks in first, then right cover folds shut over it
      const a = playSfxSample('map_fold_leaf', { vol: 0.28, rate: 0.94, rateJitter: 0.03, delay: 0.0, pan: -0.14, wet: 0.20 });
      const b = playSfxSample('map_refold', { vol: 0.40, rate: 0.92, rateJitter: 0.03, delay: 0.095, pan: 0.14, wet: 0.22 });
      if (a || b) return;
    }
    const t = safeStartTime(ctx.currentTime);
    playFilteredNoise(true, t, 0.13, opening ? 900 : 1400, opening ? 1900 : 620, 1.4, 0.085, 0.16, 'bandpass', opening ? 0.12 : -0.12, 0.02);
    playFilteredNoise(true, t + 0.10, 0.11, opening ? 1100 : 1200, opening ? 2100 : 520, 1.5, 0.07, 0.14, 'bandpass', opening ? -0.12 : 0.12, 0.02);
  }

  // 10d. Motions Bar Appear / Hide Sound (light crisp drawer pop-up & gentle downward tuck)
  function playMotionBar(opening = true) {
    if (cfg.sfxMuted || cfg.sfxVol <= 0.001) return;
    if (!unlocked) unlock(false);
    if (!ensureContext()) return;
    if (opening) {
      const a = playSfxSample('fx_pop_clean', { vol: 0.24, rate: 1.18, rateJitter: 0.03, wet: 0.20, echo: 0.04 });
      const b = playSfxSample('ui_click_soft', { vol: 0.15, rate: 1.14, rateJitter: 0.02, delay: 0.022, wet: 0.16, echo: 0.03 });
      if (a || b) return;
    } else {
      const a = playSfxSample('fx_pop_clean', { vol: 0.20, rate: 0.84, rateJitter: 0.03, wet: 0.18, echo: 0.03 });
      const b = playSfxSample('ui_click_soft', { vol: 0.13, rate: 0.86, rateJitter: 0.02, delay: 0.015, wet: 0.14, echo: 0.02 });
      if (a || b) return;
    }
    const t = safeStartTime(ctx.currentTime);
    playWoodBar(opening ? 587.33 : 440, t, 0.085, 0.065, 0.16, 0, opening ? 1.14 : 0.86);
  }

  // 10b. PLAY <-> BUILD Mode Switch Sounds (BUILD = equipping a toolbelt; PLAY = crisp ready-to-play chime)
  function playModeSwitch(nextMode = 'PLAY') {
    if (cfg.sfxMuted || cfg.sfxVol <= 0.001) return;
    if (!unlocked) unlock(false);
    if (!ensureContext()) return;
    const isBuild = String(nextMode || '').toUpperCase() === 'BUILD';
    if (isBuild) {
      // Heavy leather/canvas toolbelt strap + metal tools clinking + crisp buckle latch
      if (playSfxSample('fx_toolbelt_strap', { vol: 0.34, rate: 1.05, pan: -0.08, wet: 0.26, maxDur: 0.42 })) {
        playSfxSample('fx_toolbelt_tools', { vol: 0.30, rate: 1.02, rateJitter: 0.03, delay: 0.048, pan: 0.10, wet: 0.30, maxDur: 0.46 });
        playSfxSample('ui_lock', { vol: 0.18, rate: 1.12, delay: 0.095, pan: -0.04, wet: 0.22, maxDur: 0.22 });
        return;
      }
      // Subtle acoustic fallback if samples haven't decoded yet
      const t = safeStartTime(ctx.currentTime);
      playFilteredNoise(true, t, 0.12, 950, 420, 1.2, 0.08, 0.14, 'bandpass', -0.08, 0.015);
      playWoodBar(392, t + 0.045, 0.105, 0.075, 0.16, 0.08, 0.9);
      return;
    }

    // PLAY mode: sleek mechanical console latch-snap + light airy step-in
    if (playSfxSample('fx_mode_play', { vol: 0.34, rate: 1.04, wet: 0.26, maxDur: 0.34 })) {
      playSfxSample('ui_swipe', { vol: 0.14, rate: 1.36, delay: 0.015, wet: 0.28, maxDur: 0.22 });
      return;
    }
    const t = safeStartTime(ctx.currentTime);
    playWoodBar(523.25, t, 0.10, 0.07, 0.16, -0.06, 1.08);
    playWoodBar(659.25, t + 0.04, 0.105, 0.11, 0.20, 0.06, 1.04);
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
    if (playSfxSample('fx_cloth', { vol: 0.30, rate: isUnequip ? 0.92 : (isSwap ? 1.14 : 1.06), wet: 0.28, maxDur: 0.38 })) {
      if (isUnequip) {
        playSfxSample('fx_wood_knock', { vol: 0.18, rate: 0.86, delay: 0.03, wet: 0.26 });
      } else {
        playSfxSample('fx_bell_1', { vol: 0.19, rate: isSwap ? 1.18 : 1.06, delay: 0.048, pan: 0.12, wet: 0.40, maxDur: 0.56 });
      }
      return;
    }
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
      if (playSfxSample('fx_blade_draw', { vol: 0.30, rate: isUnequip ? 0.82 : (isSwap ? 1.14 : 1.06), pan: 0.10, wet: 0.30, maxDur: 0.42 })) return;
    } else if (sk === 'COMPANION') {
      if (playSfxSample('fx_cheer', { vol: 0.20, rate: isUnequip ? 0.86 : 1.06, fadeIn: 0.008, filterType: 'lowpass', filterFreq: 4800, pan: -0.08, wet: 0.44, maxDur: 0.68 })) return;
    } else if (sk === 'MOUNT') {
      if (playSfxSample('fx_cloth', { vol: 0.26, rate: isUnequip ? 1.10 : 0.92, wet: 0.26, maxDur: 0.34 })) {
        playSfxSample('fx_hurt_2', { vol: 0.20, rate: isUnequip ? 1.12 : 0.88, delay: 0.02, filterType: 'lowpass', filterFreq: 950, wet: 0.24, maxDur: 0.24 });
        return;
      }
    } else {
      if (playSfxSample('fx_cloth', { vol: 0.28, rate: isUnequip ? 0.92 : (sk === 'HAT' ? 1.14 : 1.04), wet: 0.26, maxDur: 0.34 })) {
        if (!isUnequip) playSfxSample(sk === 'FACE' ? 'fx_gem' : 'ui_lock', { vol: 0.16, rate: 1.12, delay: 0.032, wet: 0.28, maxDur: 0.26 });
        return;
      }
    }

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
    if (playSfxSample('fx_coin', { vol: 0.34, rate: 1.06, rateJitter: 0.05, wet: 0.38 })) {
      playSfxSample('fx_gem', { vol: 0.18, rate: 1.20, delay: 0.032, pan: 0.18, wet: 0.42 });
      return;
    }
    const t = safeStartTime(ctx.currentTime);
    const seq = [739.99, 1108.73, 1479.98];
    seq.forEach((f, i) => {
      playCrystalBell(f, t + i * 0.038, 0.108, 0.28, 0.42, (i - 1) * 0.25);
    });
  }

  function playSwitch(on = true) {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    if (playSfxSample(on ? 'ui_switch_on' : 'ui_switch_off', { vol: 0.34, rate: on ? 1.04 : 0.96, rateJitter: 0.03, wet: 0.24 })) return;
    const t = safeStartTime(ctx.currentTime);
    // Two-stage tactile lever click
    playFilteredNoise(false, t, 0.016, 2800, 1800, 2.0, 0.058, 0.06, 'bandpass', 0, 0.002);
    playWoodBar(on ? 392.00 : 523.25, t, 0.118, 0.048, 0.14, 0, on ? 1.24 : 0.74);
    playWoodBar(on ? 587.33 : 349.23, t + 0.026, 0.112, 0.075, 0.18, 0, 1.0);
  }

  function playPortal() {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    if (playSfxSample('fx_portal', { vol: 0.34, rate: 1.0, wet: 0.46 })) {
      playSfxSample('fx_bell_2', { vol: 0.18, rate: 1.18, delay: 0.03, wet: 0.50 });
      return;
    }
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
      if (playSfxSample('fx_portal', { vol: 0.30 * v, rate: kind === 'warp_out' ? 1.14 : 0.88, wet: 0.46 })) return;
    } else if (kind === 'logoff') {
      if (playSfxSample('ui_switch_off', { vol: 0.26 * v, rate: 0.80, wet: 0.26 })) {
        playSfxSample('fx_bell_2', { vol: 0.20 * v, rate: 0.74, delay: 0.04, wet: 0.46 });
        return;
      }
    } else if (kind === 'leave') {
      if (playSfxSample('ui_swipe', { vol: 0.22 * v, rate: 0.84, wet: 0.44, maxDur: 0.38 })) {
        playSfxSample('fx_bell_1', { vol: 0.20 * v, rate: 0.88, delay: 0.04, wet: 0.48 });
        return;
      }
    } else {
      if (playSfxSample('fx_bell_2', { vol: 0.24 * v, rate: 1.12, wet: 0.48 })) return;
    }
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
    if (playSfxSample(['build_pop_1', 'build_pop_2'], { vol: 0.32, rate: 1.12, rateJitter: 0.08, wet: 0.28 })) return;
    const t = safeStartTime(ctx.currentTime);
    playWoodBar(520 * rand(0.97, 1.03), t, 0.118, 0.07, 0.16, 0, 0.56);
    playFilteredNoise(true, t, 0.065, 1800, 620, 1.5, 0.065, 0.14, 'bandpass', 0, 0.004);
  }

  // Tactile magnetic rail slide + crisp mechanical snap click + chime
  function playSwitchSnap() {
    if (!unlocked || cfg.sfxMuted || cfg.sfxVol <= 0.001 || !ensureContext()) return;
    if (playSfxSample('ui_lock', { vol: 0.32, rate: 1.08, wet: 0.24 })) {
      playSfxSample('fx_bell_1', { vol: 0.18, rate: 1.34, delay: 0.022, pan: 0.08, wet: 0.36, maxDur: 0.48 });
      return;
    }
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

  // Deep tactile TNT / physics explosion (real recorded blast)
  function playExplosion(intensity = 1.0) {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const t = safeStartTime(ctx.currentTime);
    const imp = clamp(intensity, 0.4, 1.25);
    if (playSfxSample('fx_explosion', { vol: 0.50 * imp, rate: clamp(1.12 - imp * 0.14, 0.78, 1.18), rateJitter: 0.05, wet: 0.40 })) return;
    // Deep sub-bass punch (fallback)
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
    if (playSfxSample('fx_piston', { vol: 0.34, rate: extending ? 1.14 : 0.86, rateJitter: 0.04, wet: 0.28, maxDur: 0.34 })) {
      playSfxSample('fx_air_puff', { vol: 0.22, rate: extending ? 1.16 : 0.88, delay: 0.015, wet: 0.28, maxDur: 0.28 });
      return;
    }
    const t = safeStartTime(ctx.currentTime);
    playWoodBar(extending ? 240 : 185, t, 0.12, 0.06, 0.12, 0, extending ? 1.28 : 0.78);
    playFilteredNoise(false, t, 0.075, extending ? 2100 : 1400, extending ? 900 : 620, 1.8, 0.078, 0.12, 'bandpass', 0, 0.004);
  }

  // Precision wire / mechanical joint latch click
  function playWire(connect = true) {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    if (playSfxSample('ui_lock', { vol: 0.30, rate: connect ? 1.24 : 0.86, pan: connect ? 0.10 : -0.10, wet: 0.24 })) {
      playSfxSample('ui_tick', { vol: 0.18, rate: connect ? 1.16 : 0.88, delay: 0.015, wet: 0.18, echo: 0.05 });
      return;
    }
    const t = safeStartTime(ctx.currentTime);
    playCrystalBell(connect ? 880 : 523.25, t, 0.108, 0.11, 0.18, connect ? 0.12 : -0.12);
    playWoodBar(connect ? 640 : 420, t + 0.018, 0.105, 0.046, 0.08, 0, 1.0);
  }

  // Physics freeze / unfreeze lock chime
  function playFreeze(frozen = true) {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    if (playSfxSample('fx_gem', { vol: 0.32, rate: frozen ? 1.32 : 0.84, wet: 0.38 })) {
      playSfxSample('step_glass_1', { vol: 0.20, rate: frozen ? 1.18 : 0.82, delay: 0.025, pan: 0.08, wet: 0.34, maxDur: 0.34 });
      return;
    }
    const t = safeStartTime(ctx.currentTime);
    playCrystalBell(frozen ? 1318.5 : 784, t, 0.108, 0.16, 0.22, 0);
    playCrystalBell(frozen ? 1760 : 587.3, t + 0.032, 0.098, 0.14, 0.20, 0.08);
  }

  // Playful hollow wood/glass pixel cube poke for the 3D start screen cube
  function playCubePoke(pitchMult = 1) {
    if (!unlocked || cfg.sfxMuted || !ensureContext()) return;
    const rate = clamp(pitchMult, 0.75, 1.55);
    if (playSfxSample('fx_wood_knock', { vol: 0.30, rate, pan: rand(-0.14, 0.14), wet: 0.32 })) {
      playSfxSample('fx_gem', { vol: 0.18, rate: clamp(rate * 1.15, 0.8, 1.7), delay: 0.012, pan: rand(-0.18, 0.18), wet: 0.38 });
      return;
    }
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

  // Distant rolling heavy-rain thunder (real recorded distant thunder roll)
  function playEnvThunder(scale) {
    if (playSfxSample('fx_thunder', { vol: clamp(0.45 * scale, 0.08, 0.55), rate: rand(0.88, 1.06), pan: rand(-0.35, 0.35), wet: 0.44 })) {
      envAudio.eventCounts.thunder++;
      return;
    }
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

  /* =====================================================================
     HIGH-DROP FALLING WIND WHISH ENGINE (REAL CC0 RECORDED LOOP + DEPTH)
     Swells organically once the player falls past ~4.5 tiles so long drops
     and deep shafts convey unmistakable physical height & open air depth,
     while normal hops (~2.6 tiles) remain completely quiet.
     ===================================================================== */
  const fallWind = {
    ready: false,
    usingRealSample: false,
    sampleNorm: 1,
    src: null,
    hpFilt: null,
    lpFilt: null,
    bodyPeak: null,
    gain: null,
    panner: null,
    phase: 0,
    last: {
      active: false,
      targetGain: 0,
      depth: 0,
      speedNorm: 0,
      lpFreq: 460,
      rate: 0.8
    }
  };

  function connectFallWindSource(recEntry) {
    if (!ctx || !fallWind.hpFilt) return false;
    if (fallWind.src) {
      try { fallWind.src.stop(); } catch (_) {}
      try { fallWind.src.disconnect(); } catch (_) {}
      fallWind.src = null;
    }
    if (recEntry && recEntry.buffer) {
      const src = ctx.createBufferSource();
      src.buffer = recEntry.buffer;
      src.loop = true;
      src.playbackRate.value = 0.85;
      src.connect(fallWind.hpFilt);
      const dur = Math.max(0.2, recEntry.buffer.duration || 1);
      src.start(ctx.currentTime, rand(0, dur * 0.8));
      fallWind.src = src;
      fallWind.usingRealSample = true;
      fallWind.sampleNorm = clamp(Number(recEntry.normGain) || 1, 0.35, 2.0);
      return true;
    }
    if (pinkBuf) {
      const src = makeNoise(true);
      src.connect(fallWind.hpFilt);
      src.start(ctx.currentTime, rand(0, 1.5));
      fallWind.src = src;
      fallWind.usingRealSample = false;
      fallWind.sampleNorm = 1;
      return true;
    }
    return false;
  }

  function ensureFallWindGraph() {
    if (!ctx || !sfxGain) return false;
    const rec = samples.getDecoded('fx_fall_wind');
    if (fallWind.ready && fallWind.gain) {
      // Seamlessly upgrade fallback pink noise to the real recorded CC0 wind loop once decoded
      if (!fallWind.usingRealSample && rec && rec.buffer) {
        connectFallWindSource(rec);
      }
      return true;
    }
    if (!rec && !pinkBuf) return false;

    const hpFilt = ctx.createBiquadFilter();
    hpFilt.type = 'highpass';
    hpFilt.frequency.value = 72;
    hpFilt.Q.value = 0.7;

    const lpFilt = ctx.createBiquadFilter();
    lpFilt.type = 'lowpass';
    lpFilt.frequency.value = 460;
    lpFilt.Q.value = 0.85;

    const bodyPeak = ctx.createBiquadFilter();
    bodyPeak.type = 'peaking';
    bodyPeak.frequency.value = 320;
    bodyPeak.Q.value = 1.05;
    bodyPeak.gain.value = 0;

    const gain = ctx.createGain();
    gain.gain.value = 0.0001;

    hpFilt.connect(lpFilt);
    lpFilt.connect(bodyPeak);
    bodyPeak.connect(gain);

    let out = gain;
    let panner = null;
    if (hasStereoPanner) {
      panner = ctx.createStereoPanner();
      panner.pan.value = 0;
      gain.connect(panner);
      out = panner;
    }
    out.connect(sfxGain);
    if (sfxReverb) {
      const wG = ctx.createGain();
      wG.gain.value = 0.42;
      out.connect(wG);
      wG.connect(sfxReverb);
    }
    if (sfxEchoIn) {
      const eG = ctx.createGain();
      eG.gain.value = 0.15;
      out.connect(eG);
      eG.connect(sfxEchoIn);
    }

    fallWind.hpFilt = hpFilt;
    fallWind.lpFilt = lpFilt;
    fallWind.bodyPeak = bodyPeak;
    fallWind.gain = gain;
    fallWind.panner = panner;
    if (!connectFallWindSource(rec)) return false;
    fallWind.ready = true;
    return true;
  }

  function stopFallWind() {
    fallWind.last.active = false;
    fallWind.last.targetGain = 0;
    fallWind.last.depth = 0;
    fallWind.last.speedNorm = 0;
    if (!fallWind.ready || !ctx || !fallWind.gain) return;
    const now = ctx.currentTime;
    try {
      fallWind.gain.gain.cancelScheduledValues(now);
      fallWind.gain.gain.setTargetAtTime(0.0001, now, 0.055);
    } catch (_) {}
  }

  function updateFallWind(depthNorm = 0, speedNorm = 0, vx = 0, dt = 0.016, scale = 1.0) {
    const effScale = clamp(Number(scale) || 0, 0, 1.25);
    const depth = clamp(Number(depthNorm) || 0, 0, 1.15);
    const spd = clamp(Number(speedNorm) || 0, 0, 1.35);
    const active = unlocked && !cfg.sfxMuted && cfg.sfxVol > 0.001 && effScale > 0.01 && depth > 0.008;

    if (!active) {
      stopFallWind();
      return;
    }
    if (!ensureContext() || ctx.state !== 'running') return;
    if (!ensureFallWindGraph()) return;

    const now = ctx.currentTime;
    fallWind.phase += clamp(dt, 0.001, 0.06) * (2.6 + spd * 2.2);

    // Organic turbulence flutter so rushing wind feels alive & physical around the character
    const flutter = 0.90 + 0.10 * Math.sin(fallWind.phase * 1.15) * Math.cos(fallWind.phase * 0.47);
    const baseMax = fallWind.usingRealSample ? (0.24 * fallWind.sampleNorm) : 0.13;
    const targetGain = clamp((0.022 + Math.pow(depth, 0.92) * baseMax) * flutter * effScale, 0.0001, 0.36);
    const lpFreq = clamp(460 + depth * 1750 + spd * 560 + Math.sin(fallWind.phase * 0.82) * 110, 380, 3200);
    const peakFreq = clamp(290 + depth * 360 + spd * 180, 240, 960);
    const peakDb = clamp(depth * 4.2, 0, 4.5);
    const rate = clamp(0.78 + depth * 0.34 + spd * 0.14 + Math.sin(fallWind.phase * 0.65) * 0.022, 0.72, 1.36);
    const pan = clamp(Math.sin(fallWind.phase * 0.95) * 0.14 * Math.min(1, depth) + clamp((Number(vx) || 0) / 260, -0.18, 0.18), -0.35, 0.35);

    fallWind.last.active = true;
    fallWind.last.targetGain = targetGain;
    fallWind.last.depth = depth;
    fallWind.last.speedNorm = spd;
    fallWind.last.lpFreq = Math.round(lpFreq);
    fallWind.last.rate = Number(rate.toFixed(3));

    try {
      fallWind.gain.gain.setTargetAtTime(targetGain, now, 0.13);
      fallWind.lpFilt.frequency.setTargetAtTime(lpFreq, now, 0.14);
      fallWind.bodyPeak.frequency.setTargetAtTime(peakFreq, now, 0.16);
      fallWind.bodyPeak.gain.setTargetAtTime(peakDb, now, 0.16);
      if (fallWind.usingRealSample && fallWind.src && fallWind.src.playbackRate) {
        fallWind.src.playbackRate.setTargetAtTime(rate, now, 0.16);
      }
      if (fallWind.panner) {
        fallWind.panner.pan.setTargetAtTime(pan, now, 0.18);
      }
    } catch (_) {}
  }

  function getFallWindDebugState() {
    return {
      ready: fallWind.ready,
      usingRealSample: fallWind.usingRealSample,
      ...fallWind.last
    };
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
      if (playSfxSample('fx_bell_1', { vol: 0.30, rate: 1.04, rateJitter: 0.04, wet: 0.44 })) return;
      playCrystalBell(880, t, 0.11, 0.36, 0.42, 0);
      playCrystalBell(1318.5, t + 0.04, 0.095, 0.32, 0.38, 0.14);
    } else if (kind === 'POP') {
      if (playSfxSample(['build_pop_1', 'build_pop_2'], { vol: 0.30, rate: 1.08, rateJitter: 0.06, wet: 0.28 })) return;
      playWoodBar(520, t, 0.115, 0.06, 0.16, 0, 1.42);
      playFilteredNoise(false, t, 0.018, 2200, 1400, 2.2, 0.055, 0.10, 'bandpass', 0, 0.002);
    } else if (kind === 'CLICK') {
      if (playSfxSample('ui_click_2', { vol: 0.30, rate: 1.04, wet: 0.18, echo: 0.04 })) return;
      playWoodBar(760, t, 0.112, 0.04, 0.12, 0, 1.18);
      playFilteredNoise(false, t, 0.014, 3400, 1800, 2.5, 0.058, 0.08, 'bandpass', 0, 0.001);
    } else if (kind === 'WOOD') {
      playSurfaceFoley('WOOD', 0.95, true, 0, 1.08, 0);
    } else if (kind === 'GLASS') {
      playSurfaceFoley('GLASS', 0.95, true, 0, 1.12, 0);
    } else if (kind === 'METAL') {
      playSurfaceFoley('METAL', 0.9, true, 0, 1.05, 0);
    } else if (kind === 'SPARKLE') {
      if (playSfxSample('fx_cheer', { vol: 0.20, rate: 1.12, fadeIn: 0.007, filterType: 'lowpass', filterFreq: 5200, wet: 0.44, maxDur: 0.68 })) return;
      playCrystalBell(1396.9, t, 0.098, 0.24, 0.46, -0.14);
      playCrystalBell(1760.0, t + 0.035, 0.095, 0.28, 0.48, 0.14);
      playCrystalBell(2093.0, t + 0.075, 0.088, 0.26, 0.46, 0);
    } else if (kind === 'WHOOSH') {
      if (playSfxSample('ui_swipe', { vol: 0.30, rate: 1.08, wet: 0.34, maxDur: 0.38 })) return;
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
    const duckScale = externalMediaDuck ? 0 : (customMusicDuck ? (isFullArea ? 0 : 0.14) : 1.0);
    if (musicGain && ctx) {
      const target = (cfg.musicMuted || !cfg.musicEnabled || externalMediaDuck) ? 0.0001 : Math.max(0.0001, cfg.musicVol * duckScale);
      try {
        musicGain.gain.setTargetAtTime(target, ctx.currentTime, 0.22);
      } catch (_) {}
    }
    if (areaBgmGain && ctx) {
      const aTarget = (cfg.musicMuted || !cfg.musicEnabled || externalMediaDuck) ? 0.0001 : Math.max(0.0001, clamp(cfg.musicVol * 2.1, 0, 1.0));
      try {
        areaBgmGain.gain.setTargetAtTime(aTarget, ctx.currentTime, 0.22);
      } catch (_) {}
    }
    if (fileState.audio && !fileState.audio.paused) {
      syncFileVolume(false);
    }
  }

  function setExternalMediaDuck(ducking, opts = null) {
    const next = Boolean(ducking);
    const prev = externalMediaDuck;
    externalMediaDuck = next;

    if (next) {
      // Suspend built-in synth, file audio & custom area sequencers so external media runs with 0 double-audio CPU overhead
      if (synthState.active || fileState.playing || fileState.loading) {
        externalSuspendedBuiltIn = true;
      }
      if (synthState.active) stopAmbientSynth();
      if (loopState.active || (fileState.audio && !fileState.audio.paused)) {
        stopFileMusic();
      }
      if (hubState.active) stopHubSanctuaryMusic();
      if (customSequencer.isPlaying()) customSequencer.stop();
      activeCustomTrackId = '';
      applyCustomMusicDuck(false);
      notifyUI();
      return;
    }

    applyCustomMusicDuck(customMusicDuck);
    if (prev && !(opts && opts.suppressResume)) {
      if (cfg.musicEnabled && !cfg.musicMuted && musicAllowed && (externalSuspendedBuiltIn || (!synthState.active && !fileState.playing && !fileState.loading))) {
        externalSuspendedBuiltIn = false;
        startMusic();
      }
    } else if (!next) {
      externalSuspendedBuiltIn = false;
    }
    notifyUI();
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
      if (!musicAllowed) return { playing: false, text: 'Starts on play' };
      if (!cfg.musicEnabled || cfg.musicMuted) return { playing: false, text: 'Ambient paused' };
      if (hubState.active) {
        return { playing: true, text: 'Hub: ' + (hubState.sectionName || 'Sector 00') };
      }
      if (customSequencer.isPlaying()) {
        const tid = customSequencer.getTrackId() || '';
        if (tid === '__area_bgm___spritelab_hub__') {
          return { playing: true, text: 'Hub: Sector 00' };
        }
        if (tid.startsWith('__area_bgm_')) {
          return { playing: true, text: 'Playing: Area BGM' };
        }
      }
      const tr = AMBIENT_TRACKS[cfg.trackId] || AMBIENT_TRACKS.synth;
      const trackTitle = tr.artist ? `${tr.label} · ${tr.artist}` : tr.label;
      if (!hasTrackFile()) {
        if (!active) return { playing: false, text: 'Starts on first input' };
        const mov = synthState.sectionName ? `Horizon: ${synthState.sectionName}` : 'Playing: ' + trackTitle;
        return { playing: synthState.active, text: synthState.active ? mov : 'Playing: ' + trackTitle };
      }
      if (fileState.playing) return { playing: true, text: trackTitle };
      if (fileState.pendingGesture || !active) return { playing: false, text: 'Starts on first input' };
      if (fileState.failed && synthState.active) return { playing: true, text: 'Fallback synth' };
      if (fileState.loading) return { playing: false, text: 'Loading audio...' };
      return { playing: false, text: trackTitle };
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
      if (hasTrackFile(resolved)) {
        stopAmbientSynth();
        playCurrentFileTrack();
      } else {
        stopFileMusic();
        startAmbientSynth();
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
        // Default gently to quiet Open Horizon unless user explicitly chose a track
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
    playDelete,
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
    playMapFold,
    playMotionBar,
    playModeSwitch,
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
    setExternalMediaDuck,
    isCustomMusicPlaying,
    getCustomMusicId,
    playEnvPreview,
    updateEnvironmentAudio,
    stopEnvironmentAudio,
    getEnvAudioDebugState,
    updateFallWind,
    stopFallWind,
    getFallWindDebugState,
    getSampleStats: () => samples.getStats()
  };
})();
