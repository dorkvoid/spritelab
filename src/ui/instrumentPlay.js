import { SFX } from '../audio.js';
import {
  instDockCloseBtn,
  instDockLabelsBtn,
  instDockOctDownBtn,
  instDockOctUpBtn,
  instDockPiano,
  instDockSeq,
  instDockThumb,
  instDockTitle,
  instDockVoicePill,
  instrumentDock,
  isAnyModalOpen
} from '../dom.js';
import {
  findPianoKeyButton,
  flashPianoKeyByCode,
  getShiftOctaveDir,
  renderInteractivePiano,
  updatePianoOctaveInPlace
} from '../editor/musicUI.js';
import { emitWorldEvent } from '../events.js';
import { spawnParticle } from '../fx.js';
import {
  defaultInstrumentOpts,
  INSTRUMENT_VOICES,
  midiToNoteName,
  sanitizeInstrumentOpts
} from '../musicSynth.js';
import { keys, player, runtime, state } from '../state.js';
import { clamp } from '../utils.js';
import { deselectHeldBlock } from '../world.js';

/* =========================================================================
   LIVE IN-WORLD PLAYABLE INSTRUMENT DOCK & ROLLING NOTE SEQUENCE ENGINE
   Press Space near any placed INSTRUMENT in PLAY mode to open the piano
   dock, jam live on your keyboard (A-L / W-P, Z/X octaves), spawn musical
   note particles, and emit `player:play-note` for HEARS-NOTES puzzles!
   ========================================================================= */

let activeInst = null; // { sp, opts, octave, showLabels, tx, ty } | null
let dockShiftOctDir = 0; // -1 (L-Shift), +1 (R-Shift), 0 (none)
let dockShiftPlayedNote = false;

export function isInstrumentDockOpen() {
  return Boolean(activeInst && instrumentDock && instrumentDock.classList.contains('open'));
}

function getEffectiveDockOctave() {
  if (!activeInst) return 4;
  return clamp(activeInst.octave + dockShiftOctDir, 1, 7);
}

function syncDockShiftVisuals() {
  if (!activeInst) return;
  const vMeta = INSTRUMENT_VOICES.find(v => v.id === activeInst.opts.voice) || INSTRUMENT_VOICES[0];
  const effOct = getEffectiveDockOctave();
  if (instDockVoicePill) {
    instDockVoicePill.textContent = dockShiftOctDir !== 0
      ? `${vMeta.label} · OCT ${effOct} (SHIFT)`
      : `${vMeta.label} · OCT ${effOct}`;
  }
  if (instDockOctDownBtn) instDockOctDownBtn.classList.toggle('active', dockShiftOctDir < 0);
  if (instDockOctUpBtn) instDockOctUpBtn.classList.toggle('active', dockShiftOctDir > 0);
  updatePianoOctaveInPlace(instDockPiano, effOct);
}

export function clearInstrumentDockShift() {
  if (dockShiftOctDir === 0) return;
  dockShiftOctDir = 0;
  dockShiftPlayedNote = false;
  if (isInstrumentDockOpen()) syncDockShiftVisuals();
}

function updateRecentNoteHud() {
  if (!instDockSeq) return;
  const now = state.simTime;
  const recent = (runtime.recentNotes || []).filter(n => (now - n.at) <= 10);
  instDockSeq.textContent = recent.slice(-8).map(n => n.fullNote).join(' ');
}

function emitPlayedNote(midi) {
  if (!activeInst) return;
  if (dockShiftOctDir !== 0) dockShiftPlayedNote = true;
  const o = { ...activeInst.opts, octave: getEffectiveDockOctave() };
  SFX.playInstrumentNote(o.voice, midi, o);

  const note = midiToNoteName(midi, false);
  const fullNote = midiToNoteName(midi, true);
  const now = state.simTime;
  if (!Array.isArray(runtime.recentNotes)) runtime.recentNotes = [];
  // Keep 15-note / 10-second rolling window for HEARS-NOTES puzzles!
  runtime.recentNotes = runtime.recentNotes.filter(n => (now - n.at) <= 10);
  runtime.recentNotes.push({ note, fullNote, midi, at: now });
  if (runtime.recentNotes.length > 15) runtime.recentNotes.shift();
  updateRecentNoteHud();

  // Float colorful pixel musical particles above the player!
  const cols = ['#ffd48c', '#8ec8f6', '#f09dc6', '#8ee6a8', '#f28c38'];
  const col = cols[Math.abs(midi) % cols.length];
  const px = player.x + player.w * 0.5 + (Math.random() - 0.5) * 14;
  const py = player.y - 4;
  spawnParticle(px, py, (Math.random() - 0.5) * 18, -32 - Math.random() * 18, 0.95, col, 2.4, -12, { glimmer: true });
  spawnParticle(px + 2, py - 2, (Math.random() - 0.5) * 14, -26 - Math.random() * 14, 0.75, '#ffffff', 1.6, -10);

  emitWorldEvent('player:play-note', {
    note,
    fullNote,
    midi,
    voice: o.voice,
    sustain: o.sustain,
    brightness: o.brightness,
    reverb: o.reverb,
    volume: o.volume,
    instrumentName: activeInst.sp ? activeInst.sp.name : 'INSTRUMENT',
    recentNotes: runtime.recentNotes
  });
}

function renderInstrumentDock() {
  if (!activeInst || !instrumentDock) return;
  const sp = activeInst.sp;
  const vMeta = INSTRUMENT_VOICES.find(v => v.id === activeInst.opts.voice) || INSTRUMENT_VOICES[0];

  if (instDockThumb) {
    const tCtx = instDockThumb.getContext('2d');
    tCtx.imageSmoothingEnabled = false;
    tCtx.clearRect(0, 0, instDockThumb.width, instDockThumb.height);
    if (sp && sp._canvases && sp._canvases[0]) {
      tCtx.drawImage(sp._canvases[0], 0, 0, instDockThumb.width, instDockThumb.height);
    }
  }
  if (instDockTitle) instDockTitle.textContent = (sp && sp.name) || vMeta.label;
  const effOct = getEffectiveDockOctave();
  if (instDockVoicePill) {
    instDockVoicePill.textContent = dockShiftOctDir !== 0
      ? `${vMeta.label} · OCT ${effOct} (SHIFT)`
      : `${vMeta.label} · OCT ${effOct}`;
  }
  if (instDockOctDownBtn) instDockOctDownBtn.classList.toggle('active', dockShiftOctDir < 0);
  if (instDockOctUpBtn) instDockOctUpBtn.classList.toggle('active', dockShiftOctDir > 0);
  if (instDockLabelsBtn) instDockLabelsBtn.classList.toggle('active', Boolean(activeInst.showLabels));
  updateRecentNoteHud();

  renderInteractivePiano(
    instDockPiano,
    effOct,
    activeInst.showLabels,
    midi => emitPlayedNote(midi),
    () => {
      if (!activeInst) return;
      activeInst.showLabels = !activeInst.showLabels;
      renderInstrumentDock();
    }
  );
}

export function openInstrumentDock(sp, tx = 0, ty = 0) {
  if (!sp || sp.type !== 'INSTRUMENT' || !instrumentDock) return false;
  if (state.mode !== 'PLAY' || isAnyModalOpen() || player.dead) return false;
  // Put away any held placement block in hand when sitting down to play an instrument!
  if (state.selectedSpriteId) deselectHeldBlock(false);
  const opts = sanitizeInstrumentOpts(sp.instrumentOpts || defaultInstrumentOpts());
  dockShiftOctDir = 0;
  dockShiftPlayedNote = false;
  activeInst = {
    sp,
    opts,
    octave: opts.octave,
    showLabels: opts.showLabels,
    tx,
    ty
  };
  keys.left = keys.right = keys.up = keys.down = keys.space = keys.run = false;
  if (document.activeElement && typeof document.activeElement.blur === 'function') {
    document.activeElement.blur();
  }
  instrumentDock.classList.add('open');
  renderInstrumentDock();
  emitWorldEvent('pocket:sync');
  SFX.playMenuSwipe(false);
  return true;
}

export function closeInstrumentDock(silent = false) {
  dockShiftOctDir = 0;
  dockShiftPlayedNote = false;
  if (instDockOctDownBtn) instDockOctDownBtn.classList.remove('active');
  if (instDockOctUpBtn) instDockOctUpBtn.classList.remove('active');
  if (!activeInst && (!instrumentDock || !instrumentDock.classList.contains('open'))) return false;
  activeInst = null;
  if (instrumentDock) instrumentDock.classList.remove('open');
  emitWorldEvent('pocket:sync');
  if (!silent) SFX.playMenuSwipe(true);
  return true;
}

export function handleInstrumentDockKeydown(e) {
  if (!isInstrumentDockOpen()) return false;
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  if (e.key === 'Escape') {
    e.preventDefault();
    closeInstrumentDock(false);
    return true;
  }
  if (e.key === 'Tab') return false; // Still allow TAB UI hide/show
  if (e.key === 'Shift') {
    if (!e.repeat) {
      dockShiftOctDir = getShiftOctaveDir(e);
      dockShiftPlayedNote = false;
      syncDockShiftVisuals();
    }
    return true;
  }
  const kUpper = String(e.key || '').toUpperCase();
  if (e.code === 'KeyZ' || kUpper === 'Z') {
    e.preventDefault();
    if (!e.repeat) {
      activeInst.octave = clamp(activeInst.octave - 1, 2, 6);
      renderInstrumentDock();
    }
    return true;
  }
  if (e.code === 'KeyX' || kUpper === 'X') {
    e.preventDefault();
    if (!e.repeat) {
      activeInst.octave = clamp(activeInst.octave + 1, 2, 6);
      renderInstrumentDock();
    }
    return true;
  }
  const hasPianoKey = findPianoKeyButton(instDockPiano, e.code, e.key);
  if (hasPianoKey) {
    e.preventDefault();
    if (!e.repeat) {
      const midi = flashPianoKeyByCode(instDockPiano, e.code, e.key);
      if (Number.isFinite(midi)) emitPlayedNote(midi);
    }
    return true;
  }
  // Absorb stray letter/space keys while playing (like R between E and T!) so they never respawn or break performance
  if (/^Key[A-Z]$/.test(e.code || '') || e.code === 'Space' || e.code === 'BracketLeft' || e.code === 'BracketRight') {
    e.preventDefault();
    return true;
  }
  return false;
}

export function handleInstrumentDockKeyup(e) {
  if (!isInstrumentDockOpen() || e.key !== 'Shift') return false;
  if (dockShiftOctDir === 0) return false;
  const dir = dockShiftOctDir;
  const played = dockShiftPlayedNote;
  dockShiftOctDir = 0;
  dockShiftPlayedNote = false;
  if (!played) {
    // Clean tap of Left/Right Shift shifts base octave down/up permanently!
    activeInst.octave = clamp(activeInst.octave + dir, 2, 6);
    renderInstrumentDock();
  } else {
    // Held Shift while playing notes -> momentarily peeked octave snaps smoothly back!
    syncDockShiftVisuals();
  }
  return true;
}

export function initInstrumentPlayUI() {
  if (instDockCloseBtn) instDockCloseBtn.addEventListener('click', () => closeInstrumentDock(false));
  if (instDockOctDownBtn) {
    instDockOctDownBtn.addEventListener('click', () => {
      if (!activeInst) return;
      activeInst.octave = clamp(activeInst.octave - 1, 2, 6);
      renderInstrumentDock();
    });
  }
  if (instDockOctUpBtn) {
    instDockOctUpBtn.addEventListener('click', () => {
      if (!activeInst) return;
      activeInst.octave = clamp(activeInst.octave + 1, 2, 6);
      renderInstrumentDock();
    });
  }
  if (instDockLabelsBtn) {
    instDockLabelsBtn.addEventListener('click', () => {
      if (!activeInst) return;
      activeInst.showLabels = !activeInst.showLabels;
      renderInstrumentDock();
    });
  }
}
