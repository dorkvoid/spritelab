import { SFX } from '../audio.js';
import { canExportSprite, getSpriteCreatorLabel } from '../integrity.js';
import { getSpriteById } from '../state.js';
import {
  closeInstStudioBtn,
  closeInstStudioX,
  closeMusStudioBtn,
  closeMusStudioX,
  editorInstrumentOptsWrap,
  editorMusicOptsWrap,
  instAttrNote,
  instBrightSlider,
  instBrightVal,
  instInspectorSummary,
  instInspectorTestBtn,
  instOctGroup,
  instOctVal,
  instRedoBtn,
  instRevSlider,
  instRevVal,
  instShowLabelsCheck,
  instStudioNamePill,
  instStudioPiano,
  instStudioVoicePill,
  instSustSlider,
  instSustVal,
  instUndoBtn,
  instVoiceDescEl,
  instVoiceGrid,
  instrumentStudioModal,
  musActiveVoiceSelect,
  musAddBarBtn,
  musBarBtns,
  musBeatRuler,
  musBpmSlider,
  musBpmVal,
  musChannelRack,
  musChanVolSlider,
  musChanVolVal,
  musClearBtn,
  musDelBarBtn,
  musDrumGrid,
  musDupBarBtn,
  musExportWavBtn,
  musHidePlayCheck,
  musKeySelect,
  musKeysTag,
  musLayerBassBtn,
  musLayerHarmonyBtn,
  musLayerMelodyBtn,
  musLoopBarBtn,
  musMuteBassBtn,
  musMuteDrumsBtn,
  musMuteHarmonyBtn,
  musMuteMelodyBtn,
  musPlayBtn,
  musPresetRow,
  musRandomBtn,
  musRecBtn,
  musRedoBtn,
  musRevSlider,
  musRollGrid,
  musScaleKeys,
  musScaleKeysBar,
  musScaleSelect,
  musShiftDownBtn,
  musShiftUpBtn,
  musSoloBassBtn,
  musSoloDrumsBtn,
  musSoloHarmonyBtn,
  musSoloMelodyBtn,
  musStudioMetaPill,
  musStudioNamePill,
  musSwingSlider,
  musSwingVal,
  musUndoBtn,
  musicAttrNote,
  musicInspectorHideCheck,
  musicInspectorRangeRow,
  musicInspectorRangeSelect,
  musicInspectorSummary,
  musicInspectorTestBtn,
  musicStudioModal,
  openInstStudioBtn,
  openMusicStudioBtn,
  spriteNameInput
} from '../dom.js';
import {
  cloneMusicOpts,
  defaultInstrumentOpts,
  defaultMusicOpts,
  generateMusicalPattern,
  getScaleRows,
  INSTRUMENT_VOICES,
  midiToNoteName,
  MUSIC_DRUM_LANES,
  MUSIC_PRESETS,
  renderMusicToWavBlob,
  sanitizeInstrumentOpts,
  sanitizeMusicOpts,
  transposeMusicTrack
} from '../musicSynth.js';
import { closeOpenCustomSelect, syncCustomSelect } from '../ui/selects.js';
import { clamp } from '../utils.js';
import { markEditorDirty } from './draft.js';
import { renderEditorPreview } from './render.js';
import { editor, setEditorMsg } from './state.js';
import { createStudioHistory } from './studioHistory.js';

/* =========================================================================
   SHARED INTERACTIVE PIXEL PIANO DECK (INSTRUMENT STUDIO + IN-WORLD DOCK)
   18 chromatic keys (C to F of next octave):
     White keys: A S D F G H J K L ; '
     Black keys: W E   T Y U   O P
   ========================================================================= */
export const PIANO_KEY_MAP = [
  { semi: 0,  black: false, kbd: 'A', code: 'KeyA',      whiteIdx: 0 },
  { semi: 1,  black: true,  kbd: 'W', code: 'KeyW',      whiteIdx: 0 },
  { semi: 2,  black: false, kbd: 'S', code: 'KeyS',      whiteIdx: 1 },
  { semi: 3,  black: true,  kbd: 'E', code: 'KeyE',      whiteIdx: 1 },
  { semi: 4,  black: false, kbd: 'D', code: 'KeyD',      whiteIdx: 2 },
  { semi: 5,  black: false, kbd: 'F', code: 'KeyF',      whiteIdx: 3 },
  { semi: 6,  black: true,  kbd: 'T', code: 'KeyT',      whiteIdx: 3 },
  { semi: 7,  black: false, kbd: 'G', code: 'KeyG',      whiteIdx: 4 },
  { semi: 8,  black: true,  kbd: 'Y', code: 'KeyY',      whiteIdx: 4 },
  { semi: 9,  black: false, kbd: 'H', code: 'KeyH',      whiteIdx: 5 },
  { semi: 10, black: true,  kbd: 'U', code: 'KeyU',      whiteIdx: 5 },
  { semi: 11, black: false, kbd: 'J', code: 'KeyJ',      whiteIdx: 6 },
  { semi: 12, black: false, kbd: 'K', code: 'KeyK',      whiteIdx: 7 },
  { semi: 13, black: true,  kbd: 'O', code: 'KeyO',      whiteIdx: 7 },
  { semi: 14, black: false, kbd: 'L', code: 'KeyL',      whiteIdx: 8 },
  { semi: 15, black: true,  kbd: 'P', code: 'KeyP',      whiteIdx: 8 },
  { semi: 16, black: false, kbd: ';', code: 'Semicolon', whiteIdx: 9 },
  { semi: 17, black: false, kbd: "'", code: 'Quote',     whiteIdx: 10 }
];

const WHITE_KEY_COUNT = 11;

export function renderInteractivePiano(container, baseOctave, showLabels, onNoteDown, onToggleLabels = null) {
  if (!container) return;
  container.innerHTML = '';
  const baseMidi = (clamp(baseOctave || 4, 1, 7) + 1) * 12; // C4 = 60
  let pointerDown = false;

  const fireKey = (btn, midi) => {
    btn.classList.add('active');
    setTimeout(() => btn.classList.remove('active'), 170);
    if (onNoteDown) onNoteDown(midi);
  };

  for (const k of PIANO_KEY_MAP) {
    const midi = baseMidi + k.semi;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.code = k.code;
    btn.dataset.kbd = k.kbd;
    btn.dataset.semi = String(k.semi);
    btn.dataset.black = k.black ? '1' : '0';
    btn.dataset.note = midiToNoteName(midi, true);
    btn.dataset.midi = String(midi);
    btn.className = k.black ? 'piano-key-black' : 'piano-key-white';
    if (k.black) {
      const pct = ((k.whiteIdx + 1) / WHITE_KEY_COUNT) * 100 - 3.1;
      btn.style.left = `${pct.toFixed(2)}%`;
    }

    const kbdSpan = document.createElement('span');
    kbdSpan.className = 'piano-key-kbd';
    kbdSpan.textContent = k.kbd;
    btn.appendChild(kbdSpan);

    if (showLabels) {
      const noteSpan = document.createElement('span');
      noteSpan.className = 'piano-key-note';
      noteSpan.textContent = midiToNoteName(midi, !k.black);
      btn.appendChild(noteSpan);
    }

    btn.addEventListener('pointerdown', e => {
      if (e.button === 2) return;
      e.preventDefault();
      pointerDown = true;
      fireKey(btn, parseInt(btn.dataset.midi, 10));
    });
    btn.addEventListener('pointerenter', e => {
      if (!pointerDown) return;
      if ((e.buttons & 1) === 0) {
        pointerDown = false;
        return;
      }
      fireKey(btn, parseInt(btn.dataset.midi, 10));
    });
    btn.addEventListener('contextmenu', e => {
      e.preventDefault();
      if (onToggleLabels) onToggleLabels();
    });

    container.appendChild(btn);
  }

  const endDrag = () => { pointerDown = false; };
  container.addEventListener('pointerup', endDrag);
  container.addEventListener('pointercancel', endDrag);
  container.addEventListener('pointerleave', endDrag);
}

export function updatePianoOctaveInPlace(container, effectiveOctave) {
  if (!container) return;
  const baseMidi = (clamp(effectiveOctave || 4, 1, 7) + 1) * 12;
  const btns = container.querySelectorAll('button[data-semi]');
  for (let i = 0; i < btns.length; i++) {
    const btn = btns[i];
    const semi = parseInt(btn.dataset.semi, 10) || 0;
    const isBlack = btn.dataset.black === '1';
    const midi = baseMidi + semi;
    btn.dataset.midi = String(midi);
    btn.dataset.note = midiToNoteName(midi, true);
    const noteEl = btn.querySelector('.piano-key-note');
    if (noteEl) noteEl.textContent = midiToNoteName(midi, !isBlack);
  }
}

export function getShiftOctaveDir(e) {
  if (!e || e.key !== 'Shift') return 0;
  if (e.code === 'ShiftRight') return 1;
  if (e.code === 'ShiftLeft') return -1;
  if (e.location === 2) return 1;
  if (e.location === 1) return -1;
  return 1;
}

export function findPianoKeyButton(container, code, key = '') {
  if (!container) return null;
  if (code) {
    const byCode = container.querySelector(`button[data-code="${code}"]`);
    if (byCode) return byCode;
  }
  const shiftedAlias = { ':': ';', '"': "'" };
  const rawK = String(key || '').trim();
  const k = (shiftedAlias[rawK] || rawK).toUpperCase();
  if (k) {
    const btns = container.querySelectorAll('button[data-kbd]');
    for (let i = 0; i < btns.length; i++) {
      if ((btns[i].dataset.kbd || '').toUpperCase() === k) return btns[i];
    }
  }
  return null;
}

export function flashPianoKeyByCode(container, code, key = '') {
  const btn = findPianoKeyButton(container, code, key);
  if (!btn) return null;
  btn.classList.add('active');
  setTimeout(() => btn.classList.remove('active'), 170);
  return parseInt(btn.dataset.midi, 10);
}

/* =========================================================================
   POP-OUT INSTRUMENT STUDIO (WITH UNDO / REDO + SHIFT OCTAVE + SHORTCUTS)
   ========================================================================= */
const instHistory = createStudioHistory(60);
let studioShiftOctDir = 0;
let studioShiftPlayedNote = false;

export function isInstrumentStudioOpen() {
  return Boolean(instrumentStudioModal && instrumentStudioModal.classList.contains('open'));
}

function pushInstUndo() {
  if (!editor.instrumentOpts) editor.instrumentOpts = defaultInstrumentOpts();
  instHistory.push(sanitizeInstrumentOpts(editor.instrumentOpts));
  instHistory.syncButtons(instUndoBtn, instRedoBtn);
}

export function undoInstrumentStudio() {
  if (!editor.instrumentOpts) return false;
  const prev = instHistory.undo(sanitizeInstrumentOpts(editor.instrumentOpts));
  if (!prev) { SFX.playError(); return false; }
  editor.instrumentOpts = sanitizeInstrumentOpts(prev);
  updateInstrumentOptionsUI();
  markEditorDirty();
  SFX.playButton('soft');
  setEditorMsg('UNDO INSTRUMENT');
  return true;
}

export function redoInstrumentStudio() {
  if (!editor.instrumentOpts) return false;
  const next = instHistory.redo(sanitizeInstrumentOpts(editor.instrumentOpts));
  if (!next) { SFX.playError(); return false; }
  editor.instrumentOpts = sanitizeInstrumentOpts(next);
  updateInstrumentOptionsUI();
  markEditorDirty();
  SFX.playButton('soft');
  setEditorMsg('REDO INSTRUMENT');
  return true;
}

function playInstrumentDemoChord(opts) {
  const o = sanitizeInstrumentOpts(opts);
  const root = (o.octave + 1) * 12;
  if (o.voice === 'DRUMS') {
    SFX.playInstrumentNote('DRUMS', root, o);
    setTimeout(() => SFX.playInstrumentNote('DRUMS', root + 2, o), 140);
    setTimeout(() => SFX.playInstrumentNote('DRUMS', root + 1, o), 260);
    return;
  }
  const notes = [root, root + 4, root + 7, root + 12];
  notes.forEach((m, idx) => {
    setTimeout(() => SFX.playInstrumentNote(o.voice, m, o), idx * 55);
  });
}

export function openInstrumentStudio() {
  if (!instrumentStudioModal || editor.type !== 'INSTRUMENT') return;
  closeOpenCustomSelect(false);
  if (!editor.instrumentOpts) editor.instrumentOpts = defaultInstrumentOpts();
  instHistory.reset(sanitizeInstrumentOpts(editor.instrumentOpts));
  instrumentStudioModal.classList.add('open');
  updateInstrumentOptionsUI();
  SFX.playMenuSwipe(false);
}

export function clearInstrumentStudioShift() {
  if (studioShiftOctDir === 0) return;
  studioShiftOctDir = 0;
  studioShiftPlayedNote = false;
  if (isInstrumentStudioOpen() && editor.instrumentOpts) {
    const baseOct = clamp(editor.instrumentOpts.octave || 4, 2, 6);
    if (instOctVal) instOctVal.textContent = `OCT ${baseOct}`;
    updatePianoOctaveInPlace(instStudioPiano, baseOct);
  }
}

export function closeInstrumentStudio(silent = false) {
  if (!instrumentStudioModal) return false;
  const wasOpen = instrumentStudioModal.classList.contains('open');
  if (!wasOpen) return false;
  studioShiftOctDir = 0;
  studioShiftPlayedNote = false;
  closeOpenCustomSelect(false);
  instrumentStudioModal.classList.remove('open');
  updateInstrumentOptionsUI();
  renderEditorPreview();
  if (!silent) SFX.playMenuSwipe(true);
  return true;
}

export function handleInstrumentStudioKeydown(e) {
  if (!isInstrumentStudioOpen()) return false;
  if ((e.ctrlKey || e.metaKey) && !e.altKey) {
    if (e.code === 'KeyZ') {
      e.preventDefault();
      if (e.shiftKey) redoInstrumentStudio(); else undoInstrumentStudio();
      return true;
    }
    if (e.code === 'KeyY') {
      e.preventDefault();
      redoInstrumentStudio();
      return true;
    }
    return false;
  }
  if (e.key === 'Escape') {
    e.preventDefault();
    closeInstrumentStudio();
    return true;
  }
  if (!editor.instrumentOpts) editor.instrumentOpts = defaultInstrumentOpts();
  if (e.code === 'Space') {
    e.preventDefault();
    if (!e.repeat) playInstrumentDemoChord(editor.instrumentOpts);
    return true;
  }
  if (e.key === 'Shift') {
    if (!e.repeat) {
      studioShiftOctDir = getShiftOctaveDir(e);
      studioShiftPlayedNote = false;
      const effOct = clamp((editor.instrumentOpts.octave || 4) + studioShiftOctDir, 1, 7);
      if (instOctVal) instOctVal.textContent = `OCT ${effOct} (SHIFT)`;
      updatePianoOctaveInPlace(instStudioPiano, effOct);
    }
    return true;
  }
  if (e.repeat) return true;
  const kUpper = String(e.key || '').toUpperCase();
  if (e.code === 'KeyZ' || kUpper === 'Z') {
    e.preventDefault();
    pushInstUndo();
    editor.instrumentOpts.octave = clamp((editor.instrumentOpts.octave || 4) - 1, 2, 6);
    updateInstrumentOptionsUI();
    markEditorDirty();
    return true;
  }
  if (e.code === 'KeyX' || kUpper === 'X') {
    e.preventDefault();
    pushInstUndo();
    editor.instrumentOpts.octave = clamp((editor.instrumentOpts.octave || 4) + 1, 2, 6);
    updateInstrumentOptionsUI();
    markEditorDirty();
    return true;
  }
  const midi = flashPianoKeyByCode(instStudioPiano, e.code, e.key);
  if (Number.isFinite(midi)) {
    e.preventDefault();
    if (studioShiftOctDir !== 0) studioShiftPlayedNote = true;
    SFX.playInstrumentNote(editor.instrumentOpts.voice, midi, editor.instrumentOpts);
    return true;
  }
  return false;
}

export function handleInstrumentStudioKeyup(e) {
  if (!isInstrumentStudioOpen() || e.key !== 'Shift') return false;
  if (studioShiftOctDir === 0) return false;
  const dir = studioShiftOctDir;
  const played = studioShiftPlayedNote;
  studioShiftOctDir = 0;
  studioShiftPlayedNote = false;
  if (!editor.instrumentOpts) editor.instrumentOpts = defaultInstrumentOpts();
  if (!played) {
    pushInstUndo();
    editor.instrumentOpts.octave = clamp((editor.instrumentOpts.octave || 4) + dir, 2, 6);
    updateInstrumentOptionsUI();
    markEditorDirty();
  } else {
    const baseOct = clamp(editor.instrumentOpts.octave || 4, 2, 6);
    if (instOctVal) instOctVal.textContent = `OCT ${baseOct}`;
    updatePianoOctaveInPlace(instStudioPiano, baseOct);
  }
  return true;
}

export function updateInstrumentOptionsUI() {
  const isInst = editor.type === 'INSTRUMENT';
  if (editorInstrumentOptsWrap) editorInstrumentOptsWrap.classList.toggle('visible', isInst);
  if (!isInst) {
    closeInstrumentStudio(true);
    return;
  }
  if (!editor.instrumentOpts) editor.instrumentOpts = defaultInstrumentOpts();
  const o = sanitizeInstrumentOpts(editor.instrumentOpts);
  editor.instrumentOpts = o;
  const vMeta = INSTRUMENT_VOICES.find(v => v.id === o.voice) || INSTRUMENT_VOICES[0];

  if (instAttrNote) {
    instAttrNote.textContent = editor.subType === 'HOLDABLE'
      ? 'Equip in sidebar, press Space to jam.'
      : 'Place in world, press Space to jam.';
  }
  if (instInspectorSummary) {
    instInspectorSummary.textContent = `${vMeta.label} | OCT ${o.octave}`;
  }
  if (instStudioNamePill) {
    instStudioNamePill.textContent = ((spriteNameInput && spriteNameInput.value.trim()) || 'INSTRUMENT').toUpperCase();
  }
  if (instStudioVoicePill) instStudioVoicePill.textContent = vMeta.label;
  if (instVoiceDescEl) instVoiceDescEl.textContent = vMeta.desc.toUpperCase();
  instHistory.syncButtons(instUndoBtn, instRedoBtn);

  if (instVoiceGrid) {
    instVoiceGrid.innerHTML = '';
    for (const v of INSTRUMENT_VOICES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn' + (o.voice === v.id ? ' active' : '');
      btn.textContent = v.label;
      btn.addEventListener('click', () => {
        if (editor.instrumentOpts.voice === v.id) {
          playInstrumentDemoChord(editor.instrumentOpts);
          return;
        }
        pushInstUndo();
        editor.instrumentOpts.voice = v.id;
        updateInstrumentOptionsUI();
        playInstrumentDemoChord(editor.instrumentOpts);
        setEditorMsg('VOICE: ' + v.label);
        markEditorDirty();
      });
      instVoiceGrid.appendChild(btn);
    }
  }

  if (instOctVal) instOctVal.textContent = `OCT ${o.octave}`;
  if (instOctGroup) {
    instOctGroup.querySelectorAll('button[data-oct]').forEach(btn => {
      btn.classList.toggle('active', parseInt(btn.dataset.oct, 10) === o.octave);
    });
  }
  if (instSustSlider) instSustSlider.value = String(o.sustain);
  if (instSustVal) instSustVal.textContent = `${Math.round(o.sustain * 100)}%`;
  if (instBrightSlider) instBrightSlider.value = String(o.brightness);
  if (instBrightVal) instBrightVal.textContent = `${Math.round(o.brightness * 100)}%`;
  if (instRevSlider) instRevSlider.value = String(o.reverb);
  if (instRevVal) instRevVal.textContent = `${Math.round(o.reverb * 100)}%`;
  if (instShowLabelsCheck) instShowLabelsCheck.checked = Boolean(o.showLabels);

  if (isInstrumentStudioOpen()) {
    const effOct = clamp(o.octave + studioShiftOctDir, 1, 7);
    if (studioShiftOctDir !== 0 && instOctVal) instOctVal.textContent = `OCT ${effOct} (SHIFT)`;
    renderInteractivePiano(
      instStudioPiano,
      effOct,
      o.showLabels,
      midi => {
        if (studioShiftOctDir !== 0) studioShiftPlayedNote = true;
        SFX.playInstrumentNote(o.voice, midi, o);
      },
      () => {
        pushInstUndo();
        editor.instrumentOpts.showLabels = !editor.instrumentOpts.showLabels;
        updateInstrumentOptionsUI();
        markEditorDirty();
      }
    );
  }
}

/* =========================================================================
   POP-OUT MUSIC TOYBOX STUDIO (BEEPBOX + FL STUDIO TOY SEQUENCER)
   Features:
   - 4 color-coded Toy Channels: 1 LEAD, 2 CHORDS, 3 BASS, + 4-lane DRUMS
   - Drag right to stretch sustained note pills ([step, midi, len])
   - Right-click / right-drag instant FL Studio erase
   - Multi-Bar pattern strip (1-4 bars = 16-64 steps), +BAR / DUP / -BAR
   - SONG (all bars) vs PAT (loop current bar) toggle
   - Per-channel Mute (M), Key/Scale lock, Groove swing, Pitch Transpose
   - Full Undo / Redo (Ctrl+Z / Ctrl+Y) + Keyboard Shortcuts!
   ========================================================================= */
const musHistory = createStudioHistory(80);
let activeMusicLayer = 'melody'; // 'melody' | 'harmony' | 'bass'
let activeBarIdx = 0;            // 0..3 (each bar = 16 steps)
let loopCurrentBarOnly = false;  // false = SONG (all bars), true = PAT (current bar)
let musicMuted = { melody: false, harmony: false, bass: false, drums: false };
let musicSoloChannel = null;     // null | 'melody' | 'harmony' | 'bass' | 'drums'
let musicRecArmed = false;       // Live keyboard/pad recording into active step
let musicPlayingInStudio = false;
let musicPlayheadStep = -1;
let musicDrag = null; // { kind, mode, startStep, midi, noteRef } | null

export function isMusicStudioOpen() {
  return Boolean(musicStudioModal && musicStudioModal.classList.contains('open'));
}

function getEffectiveMusicMuted() {
  if (!musicSoloChannel) return { ...musicMuted };
  return {
    melody: musicSoloChannel !== 'melody',
    harmony: musicSoloChannel !== 'harmony',
    bass: musicSoloChannel !== 'bass',
    drums: musicSoloChannel !== 'drums'
  };
}

function getMusicPlayConfig() {
  return {
    muted: getEffectiveMusicMuted(),
    loopBarIdx: loopCurrentBarOnly ? activeBarIdx : null
  };
}

function pushMusUndo() {
  if (!editor.musicOpts) editor.musicOpts = defaultMusicOpts();
  musHistory.push(cloneMusicOpts(editor.musicOpts));
  musHistory.syncButtons(musUndoBtn, musRedoBtn);
}

function syncLiveMusicPlayback() {
  if (musicPlayingInStudio) {
    SFX.updateCustomMusic(editor.musicOpts, getMusicPlayConfig());
  }
}

export function undoMusicStudio() {
  if (!editor.musicOpts) return false;
  musicDrag = null;
  const prev = musHistory.undo(cloneMusicOpts(editor.musicOpts));
  if (!prev) { SFX.playError(); return false; }
  editor.musicOpts = sanitizeMusicOpts(prev);
  const maxBar = Math.max(0, Math.floor(editor.musicOpts.steps / 16) - 1);
  activeBarIdx = clamp(activeBarIdx, 0, maxBar);
  updateMusicOptionsUI();
  syncLiveMusicPlayback();
  markEditorDirty();
  SFX.playButton('soft');
  setEditorMsg('UNDO SONG');
  return true;
}

export function redoMusicStudio() {
  if (!editor.musicOpts) return false;
  musicDrag = null;
  const next = musHistory.redo(cloneMusicOpts(editor.musicOpts));
  if (!next) { SFX.playError(); return false; }
  editor.musicOpts = sanitizeMusicOpts(next);
  const maxBar = Math.max(0, Math.floor(editor.musicOpts.steps / 16) - 1);
  activeBarIdx = clamp(activeBarIdx, 0, maxBar);
  updateMusicOptionsUI();
  syncLiveMusicPlayback();
  markEditorDirty();
  SFX.playButton('soft');
  setEditorMsg('REDO SONG');
  return true;
}

function getActiveChannelVoiceKey(layer = activeMusicLayer) {
  if (layer === 'harmony') return 'harmonyVoice';
  if (layer === 'bass') return 'bassVoice';
  return 'melodyVoice';
}

function stopStudioMusicPreview() {
  if (musicPlayingInStudio || SFX.getCustomMusicId() === '__studio_preview__') {
    SFX.stopCustomMusic();
  }
  musicPlayingInStudio = false;
  musicRecArmed = false;
  musicPlayheadStep = -1;
  syncMusicPlayheadCells();
  if (musPlayBtn) {
    musPlayBtn.textContent = 'PLAY';
    musPlayBtn.classList.remove('active');
  }
  if (musRecBtn) {
    musRecBtn.classList.remove('recording');
  }
  if (musScaleKeysBar) musScaleKeysBar.classList.remove('rec-armed');
  if (musKeysTag) musKeysTag.textContent = 'JAM KEYS';
}

const SCALE_PLAY_KEYS = [
  { kbd: 'A', code: 'KeyA' },
  { kbd: 'S', code: 'KeyS' },
  { kbd: 'D', code: 'KeyD' },
  { kbd: 'F', code: 'KeyF' },
  { kbd: 'G', code: 'KeyG' },
  { kbd: 'H', code: 'KeyH' },
  { kbd: 'J', code: 'KeyJ' },
  { kbd: 'K', code: 'KeyK' },
  { kbd: 'L', code: 'KeyL' },
  { kbd: ';', code: 'Semicolon' },
  { kbd: "'", code: 'Quote' }
];

function renderMusicScaleKeyStrip(o) {
  if (!musScaleKeys || !musScaleKeysBar) return;
  const rootMidi = activeMusicLayer === 'bass' ? (o.rootMidi - 12) : o.rootMidi;
  const rowsAsc = getScaleRows(o.scale, rootMidi).slice().reverse();
  const count = Math.min(SCALE_PLAY_KEYS.length, rowsAsc.length);

  musScaleKeysBar.className = `mus-scale-keys-bar layer-${activeMusicLayer}` + (musicRecArmed ? ' rec-armed' : '');
  if (musKeysTag) musKeysTag.textContent = musicRecArmed ? 'REC KEYS' : 'JAM KEYS';

  musScaleKeys.innerHTML = '';
  for (let i = 0; i < count; i++) {
    const row = rowsAsc[i];
    const binding = SCALE_PLAY_KEYS[i];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mus-skey-btn' + (row.isRoot ? ' root' : '');
    btn.dataset.code = binding.code;
    btn.dataset.midi = String(row.midi);
    btn.title = `${row.name} (${binding.kbd})`;

    const kSpan = document.createElement('span');
    kSpan.className = 'mus-skey-kbd';
    kSpan.textContent = binding.kbd;
    const nSpan = document.createElement('span');
    nSpan.className = 'mus-skey-note';
    nSpan.textContent = row.name;
    btn.appendChild(kSpan);
    btn.appendChild(nSpan);

    btn.addEventListener('pointerdown', e => {
      if (e.button === 2) return;
      e.preventDefault();
      btn.classList.add('active');
      setTimeout(() => btn.classList.remove('active'), 160);
      recordOrAuditionKeyMidi(row.midi);
    });
    musScaleKeys.appendChild(btn);
  }
}

function flashScaleKeyButtonByCode(code) {
  if (!musScaleKeys || !code) return null;
  const btn = musScaleKeys.querySelector(`button[data-code="${code}"]`);
  if (!btn) return null;
  btn.classList.add('active');
  setTimeout(() => btn.classList.remove('active'), 160);
  const midi = parseInt(btn.dataset.midi, 10);
  return Number.isFinite(midi) ? midi : null;
}

function toggleMusicRecArmed() {
  musicRecArmed = !musicRecArmed;
  if (musRecBtn) musRecBtn.classList.toggle('recording', musicRecArmed);
  if (musScaleKeysBar) musScaleKeysBar.classList.toggle('rec-armed', musicRecArmed);
  if (musKeysTag) musKeysTag.textContent = musicRecArmed ? 'REC KEYS' : 'JAM KEYS';
  if (musicRecArmed) {
    if (!musicPlayingInStudio) toggleStudioMusicPreview();
    setEditorMsg('REC ON');
  } else {
    setEditorMsg('REC OFF');
  }
  SFX.playButton('soft');
}

function quantizeMidiToScaleRow(midi, layer) {
  const o = sanitizeMusicOpts(editor.musicOpts);
  const rootMidi = layer === 'bass' ? (o.rootMidi - 12) : o.rootMidi;
  const rows = getScaleRows(o.scale, rootMidi);
  let best = rows[0] ? rows[0].midi : midi;
  let bestDist = Infinity;
  for (let i = 0; i < rows.length; i++) {
    const d = Math.abs(rows[i].midi - midi);
    if (d < bestDist) {
      bestDist = d;
      best = rows[i].midi;
    }
  }
  return best;
}

function recordOrAuditionKeyMidi(rawMidi) {
  if (!editor.musicOpts) editor.musicOpts = defaultMusicOpts();
  const qMidi = quantizeMidiToScaleRow(rawMidi, activeMusicLayer);
  if (musicRecArmed && musicPlayingInStudio && musicPlayheadStep >= 0) {
    const step = clamp(musicPlayheadStep, 0, (editor.musicOpts.steps || 16) - 1);
    const barOfStep = Math.floor(step / 16);
    pushMusUndo();
    addOrReplaceNote(activeMusicLayer, step, qMidi, 1, true);
    if (barOfStep !== activeBarIdx) {
      activeBarIdx = barOfStep;
      updateMusicOptionsUI();
    } else {
      syncMusicGridClasses();
    }
  } else {
    auditionPitchNote(activeMusicLayer, qMidi);
  }
}

export function toggleStudioMusicPreview() {
  if (!editor.musicOpts) editor.musicOpts = defaultMusicOpts();
  if (musicPlayingInStudio) {
    stopStudioMusicPreview();
    return;
  }
  const ok = SFX.startCustomMusic(editor.musicOpts, '__studio_preview__', step => {
    musicPlayheadStep = step;
    syncMusicPlayheadCells();
  }, getMusicPlayConfig());
  if (ok) {
    musicPlayingInStudio = true;
    if (musPlayBtn) {
      musPlayBtn.textContent = 'STOP';
      musPlayBtn.classList.add('active');
    }
  }
}

export function openMusicStudio() {
  if (!musicStudioModal || editor.type !== 'MUSIC') return;
  closeOpenCustomSelect(false);
  if (SFX.getCustomMusicId() === '__inspector_preview__') SFX.stopCustomMusic();
  if (musicInspectorTestBtn) musicInspectorTestBtn.textContent = 'PLAY';
  if (!editor.musicOpts) editor.musicOpts = defaultMusicOpts();
  editor.musicOpts = sanitizeMusicOpts(editor.musicOpts);
  activeBarIdx = 0;
  loopCurrentBarOnly = false;
  musicMuted = { melody: false, harmony: false, bass: false, drums: false };
  musicSoloChannel = null;
  musicRecArmed = false;
  musHistory.reset(cloneMusicOpts(editor.musicOpts));
  musicStudioModal.classList.add('open');
  updateMusicOptionsUI();
  SFX.playMenuSwipe(false);
}

export function closeMusicStudio(silent = false) {
  if (!musicStudioModal) return false;
  const wasOpen = musicStudioModal.classList.contains('open');
  if (!wasOpen) return false;
  musicDrag = null;
  stopStudioMusicPreview();
  closeOpenCustomSelect(false);
  musicStudioModal.classList.remove('open');
  updateMusicOptionsUI();
  renderEditorPreview();
  if (!silent) SFX.playMenuSwipe(true);
  return true;
}

function syncMusicPlayheadCells() {
  const barStart = activeBarIdx * 16;
  const localStep = (musicPlayheadStep >= barStart && musicPlayheadStep < barStart + 16)
    ? (musicPlayheadStep - barStart)
    : -1;
  const playingBar = musicPlayheadStep >= 0 ? Math.floor(musicPlayheadStep / 16) : -1;

  if (musBarBtns) {
    musBarBtns.querySelectorAll('.mus-bar-btn').forEach(btn => {
      const b = parseInt(btn.dataset.bar, 10);
      btn.classList.toggle('playing-bar', b === playingBar && musicPlayingInStudio);
    });
  }

  if (musBeatRuler) {
    musBeatRuler.querySelectorAll('.mus-ruler-step.playhead').forEach(c => c.classList.remove('playhead'));
    if (localStep >= 0) {
      const el = musBeatRuler.querySelector(`.mus-ruler-step[data-local="${localStep}"]`);
      if (el) el.classList.add('playhead');
    }
  }

  const apply = grid => {
    if (!grid) return;
    grid.querySelectorAll('.mus-cell.playhead').forEach(c => c.classList.remove('playhead'));
    if (localStep >= 0) {
      grid.querySelectorAll(`.mus-cell[data-local="${localStep}"]`).forEach(c => c.classList.add('playhead'));
    }
  };
  apply(musRollGrid);
  apply(musDrumGrid);
}

function findNoteCovering(arr, step, midi) {
  for (let i = 0; i < arr.length; i++) {
    const n = arr[i];
    if (n[1] !== midi) continue;
    const len = Math.max(1, n[2] || 1);
    if (step >= n[0] && step < n[0] + len) return i;
  }
  return -1;
}

function auditionPitchNote(layer, midi) {
  if (!editor.musicOpts) return;
  const voice = editor.musicOpts[getActiveChannelVoiceKey(layer)] || 'MARIMBA';
  SFX.playInstrumentNote(voice, midi, {
    sustain: 0.42,
    brightness: 0.74,
    reverb: editor.musicOpts.reverb,
    volume: editor.musicOpts.volume
  });
}

function addOrReplaceNote(layer, step, midi, len = 1, audition = true) {
  const arr = editor.musicOpts[layer];
  if (!Array.isArray(arr)) return null;
  const end = step + len;
  // Clear any overlapping note on the same pitch row
  for (let i = arr.length - 1; i >= 0; i--) {
    const n = arr[i];
    if (n[1] !== midi) continue;
    const nEnd = n[0] + Math.max(1, n[2] || 1);
    if (n[0] < end && nEnd > step) arr.splice(i, 1);
  }
  const entry = len > 1 ? [step, midi, len] : [step, midi];
  arr.push(entry);
  editor.musicOpts.preset = 'CUSTOM';
  if (audition) auditionPitchNote(layer, midi);
  syncLiveMusicPlayback();
  markEditorDirty();
  return entry;
}

function eraseNoteAt(layer, step, midi) {
  const arr = editor.musicOpts[layer];
  if (!Array.isArray(arr)) return false;
  const idx = findNoteCovering(arr, step, midi);
  if (idx < 0) return false;
  arr.splice(idx, 1);
  editor.musicOpts.preset = 'CUSTOM';
  syncLiveMusicPlayback();
  markEditorDirty();
  return true;
}

function setDrumStep(step, lane, forceMode = null) {
  const arr = editor.musicOpts.drums;
  const idx = arr.findIndex(p => p[0] === step && p[1] === lane);
  const shouldAdd = forceMode ? (forceMode === 'add') : (idx < 0);
  if (shouldAdd && idx < 0) {
    arr.push([step, lane]);
    editor.musicOpts.preset = 'CUSTOM';
    SFX.playDrumHit(lane, editor.musicOpts.volume, editor.musicOpts.reverb * 0.5);
    syncLiveMusicPlayback();
    markEditorDirty();
    return 'add';
  }
  if (!shouldAdd && idx >= 0) {
    arr.splice(idx, 1);
    editor.musicOpts.preset = 'CUSTOM';
    syncLiveMusicPlayback();
    markEditorDirty();
    return 'remove';
  }
  return shouldAdd ? 'add' : 'remove';
}

function buildOccupiedMap(arr, barStart, barEnd) {
  // Maps `${localStep}:${midi}` -> { isStart, isEnd, len }
  const map = new Map();
  if (!Array.isArray(arr)) return map;
  for (let i = 0; i < arr.length; i++) {
    const n = arr[i];
    const st = n[0];
    const midi = n[1];
    const len = Math.max(1, n[2] || 1);
    const end = st + len;
    if (end <= barStart || st >= barEnd) continue;
    for (let s = Math.max(st, barStart); s < Math.min(end, barEnd); s++) {
      map.set(`${s - barStart}:${midi}`, {
        isStart: s === st,
        isEnd: s === end - 1,
        len
      });
    }
  }
  return map;
}

function renderMusicBarStrip(o) {
  if (!musBarBtns) return;
  const barCount = clamp(Math.floor((o.steps || 16) / 16), 1, 4);
  if (activeBarIdx >= barCount) activeBarIdx = barCount - 1;
  musBarBtns.innerHTML = '';
  for (let b = 0; b < barCount; b++) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.bar = String(b);
    btn.className = 'btn mus-bar-btn' + (b === activeBarIdx ? ' active' : '');
    btn.textContent = String(b + 1);
    btn.addEventListener('click', () => {
      activeBarIdx = b;
      updateMusicOptionsUI();
      syncLiveMusicPlayback();
    });
    musBarBtns.appendChild(btn);
  }
  if (musAddBarBtn) musAddBarBtn.disabled = barCount >= 4;
  if (musDupBarBtn) musDupBarBtn.disabled = barCount >= 4;
  if (musDelBarBtn) musDelBarBtn.disabled = barCount <= 1;
}

function syncMusicGridClasses() {
  if (!musRollGrid || !musDrumGrid || !isMusicStudioOpen()) return;
  const o = sanitizeMusicOpts(editor.musicOpts);
  const barStart = activeBarIdx * 16;
  const barEnd = barStart + 16;

  const melMap = buildOccupiedMap(o.melody, barStart, barEnd);
  const harMap = buildOccupiedMap(o.harmony, barStart, barEnd);
  const basMap = buildOccupiedMap(o.bass, barStart, barEnd);
  const drumSet = new Set(
    o.drums.filter(p => p[0] >= barStart && p[0] < barEnd).map(p => `${p[0] - barStart}:${p[1]}`)
  );

  const activeMap = activeMusicLayer === 'bass'
    ? basMap
    : (activeMusicLayer === 'harmony' ? harMap : melMap);
  const activeOnClass = activeMusicLayer === 'bass'
    ? 'on-bass'
    : (activeMusicLayer === 'harmony' ? 'on-harmony' : 'on-melody');

  const rollCells = musRollGrid.querySelectorAll('.mus-cell');
  for (let i = 0; i < rollCells.length; i++) {
    const cell = rollCells[i];
    const local = parseInt(cell.dataset.local, 10);
    const midi = parseInt(cell.dataset.val, 10);
    const hit = activeMap.get(`${local}:${midi}`);
    let ghostCls = '';
    if (!hit) {
      const checkGhost = (mMap, octShift) =>
        mMap.has(`${local}:${midi}`) || mMap.has(`${local}:${midi + octShift}`);
      if (activeMusicLayer !== 'melody' && checkGhost(melMap, 12)) ghostCls = ' ghost-melody';
      else if (activeMusicLayer !== 'harmony' && checkGhost(harMap, 12)) ghostCls = ' ghost-harmony';
      else if (activeMusicLayer !== 'bass' && checkGhost(basMap, -12)) ghostCls = ' ghost-bass';
    }
    const beatGroup = Math.floor(local / 4);
    cell.className = 'mus-cell'
      + (beatGroup % 2 === 1 ? ' beat-alt' : '')
      + (local % 4 === 0 ? ' beat' : '')
      + (hit
        ? ` ${activeOnClass}`
          + (hit.isStart ? ' note-start' : ' note-cont')
          + (hit.isEnd ? ' note-end' : '')
        : ghostCls);
  }

  const drumCells = musDrumGrid.querySelectorAll('.mus-cell');
  for (let i = 0; i < drumCells.length; i++) {
    const cell = drumCells[i];
    const local = parseInt(cell.dataset.local, 10);
    const dIdx = parseInt(cell.dataset.val, 10);
    const isOn = drumSet.has(`${local}:${dIdx}`);
    const beatGroup = Math.floor(local / 4);
    cell.className = 'mus-cell'
      + (beatGroup % 2 === 1 ? ' beat-alt' : '')
      + (local % 4 === 0 ? ' beat' : '')
      + (isOn ? ' on-drum note-start note-end' : '');
  }

  syncMusicPlayheadCells();
}

function renderMusicSequencerGrid() {
  if (!musRollGrid || !musDrumGrid || !isMusicStudioOpen()) return;
  const o = sanitizeMusicOpts(editor.musicOpts);
  const barStart = activeBarIdx * 16;
  const barEnd = barStart + 16;
  const rootMidi = activeMusicLayer === 'bass' ? (o.rootMidi - 12) : o.rootMidi;
  const rows = getScaleRows(o.scale, rootMidi);

  // Beat Ruler (1 . . . | 2 . . . | 3 . . . | 4 . . .)
  if (musBeatRuler) {
    musBeatRuler.innerHTML = '';
    for (let s = 0; s < 16; s++) {
      const sp = document.createElement('span');
      sp.dataset.local = String(s);
      sp.className = 'mus-ruler-step' + (s % 4 === 0 ? ' beat' : '');
      sp.textContent = s % 4 === 0 ? String(Math.floor(s / 4) + 1) : '·';
      musBeatRuler.appendChild(sp);
    }
  }

  // Tactile Toy Piano Roll Grid (16 chunky steps per bar!)
  musRollGrid.innerHTML = '';
  for (const row of rows) {
    const rEl = document.createElement('div');
    rEl.className = 'mus-row';

    // Clickable FL-style Piano Key Label (auditions note!)
    const lbl = document.createElement('button');
    lbl.type = 'button';
    lbl.className = 'mus-row-lbl' + (row.isRoot ? ' root' : '');
    lbl.textContent = row.name;
    lbl.addEventListener('pointerdown', e => {
      e.preventDefault();
      auditionPitchNote(activeMusicLayer, row.midi);
    });
    rEl.appendChild(lbl);

    for (let local = 0; local < 16; local++) {
      const absStep = barStart + local;
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.dataset.local = String(local);
      cell.dataset.step = String(absStep);
      cell.dataset.val = String(row.midi);
      cell.className = 'mus-cell';

      cell.addEventListener('contextmenu', e => e.preventDefault());
      cell.addEventListener('pointerdown', e => {
        if (e.button !== 0 && e.button !== 2) return;
        e.preventDefault();
        const btnMask = e.button === 2 ? 2 : 1;
        if (e.button === 2) {
          // Right-click = FL Studio instant erase!
          pushMusUndo();
          eraseNoteAt(activeMusicLayer, absStep, row.midi);
          musicDrag = {
            kind: 'roll',
            mode: 'erase',
            layer: activeMusicLayer,
            btnMask,
            downX: e.clientX,
            downY: e.clientY
          };
          syncMusicGridClasses();
          return;
        }
        const existingIdx = findNoteCovering(editor.musicOpts[activeMusicLayer], absStep, row.midi);
        pushMusUndo();
        if (existingIdx >= 0) {
          editor.musicOpts[activeMusicLayer].splice(existingIdx, 1);
          editor.musicOpts.preset = 'CUSTOM';
          syncLiveMusicPlayback();
          markEditorDirty();
          musicDrag = {
            kind: 'roll',
            mode: 'erase',
            layer: activeMusicLayer,
            btnMask,
            downX: e.clientX,
            downY: e.clientY
          };
        } else {
          const noteRef = addOrReplaceNote(activeMusicLayer, absStep, row.midi, 1, true);
          musicDrag = {
            kind: 'roll',
            mode: 'stretch',
            layer: activeMusicLayer,
            btnMask,
            downX: e.clientX,
            downY: e.clientY,
            startStep: absStep,
            midi: row.midi,
            noteRef
          };
        }
        syncMusicGridClasses();
      });

      cell.addEventListener('pointerenter', e => {
        if (!musicDrag || musicDrag.kind !== 'roll' || musicDrag.layer !== activeMusicLayer) return;
        // Trackpad safety: if the mouse/trackpad button is NO LONGER held, stop dragging immediately!
        if ((e.buttons & (musicDrag.btnMask || 3)) === 0) {
          musicDrag = null;
          return;
        }
        if (musicDrag.mode === 'erase') {
          if (eraseNoteAt(activeMusicLayer, absStep, row.midi)) {
            syncMusicGridClasses();
          }
        } else if (musicDrag.mode === 'stretch') {
          if (row.midi === musicDrag.midi && absStep >= musicDrag.startStep) {
            // BeepBox-style drag right to stretch sustained note length!
            const newLen = clamp(absStep - musicDrag.startStep + 1, 1, barEnd - musicDrag.startStep);
            const curLen = musicDrag.noteRef[2] || 1;
            if (newLen !== curLen) {
              const arr = editor.musicOpts[activeMusicLayer];
              for (let i = arr.length - 1; i >= 0; i--) {
                const n = arr[i];
                if (n === musicDrag.noteRef || n[1] !== row.midi) continue;
                const nEnd = n[0] + Math.max(1, n[2] || 1);
                if (n[0] < musicDrag.startStep + newLen && nEnd > musicDrag.startStep) {
                  arr.splice(i, 1);
                }
              }
              if (newLen > 1) musicDrag.noteRef[2] = newLen;
              else musicDrag.noteRef.length = 2;
              syncLiveMusicPlayback();
              markEditorDirty();
              syncMusicGridClasses();
            }
          } else if (row.midi !== musicDrag.midi) {
            // Require deliberate drag travel (>= 10px) so a slight trackpad click wobble never drops stray neighbor notes
            const moved = Math.hypot(e.clientX - musicDrag.downX, e.clientY - musicDrag.downY);
            if (moved < 10) return;
            musicDrag.mode = 'paint';
            addOrReplaceNote(activeMusicLayer, absStep, row.midi, 1, true);
            syncMusicGridClasses();
          }
        } else if (musicDrag.mode === 'paint') {
          if (findNoteCovering(editor.musicOpts[activeMusicLayer], absStep, row.midi) < 0) {
            addOrReplaceNote(activeMusicLayer, absStep, row.midi, 1, true);
            syncMusicGridClasses();
          }
        }
      });

      rEl.appendChild(cell);
    }
    musRollGrid.appendChild(rEl);
  }

  // 4-Lane Toy Drum Pads
  musDrumGrid.innerHTML = '';
  for (let dIdx = 0; dIdx < MUSIC_DRUM_LANES.length; dIdx++) {
    const rEl = document.createElement('div');
    rEl.className = 'mus-row';

    const lbl = document.createElement('button');
    lbl.type = 'button';
    lbl.className = 'mus-row-lbl';
    lbl.textContent = MUSIC_DRUM_LANES[dIdx];
    lbl.addEventListener('pointerdown', e => {
      e.preventDefault();
      if (musicRecArmed && musicPlayingInStudio && musicPlayheadStep >= 0) {
        const step = clamp(musicPlayheadStep, 0, (editor.musicOpts.steps || 16) - 1);
        pushMusUndo();
        setDrumStep(step, dIdx, 'add');
        const barOfStep = Math.floor(step / 16);
        if (barOfStep !== activeBarIdx) {
          activeBarIdx = barOfStep;
          updateMusicOptionsUI();
        } else {
          syncMusicGridClasses();
        }
      } else {
        SFX.playDrumHit(dIdx, editor.musicOpts.volume, editor.musicOpts.reverb * 0.5);
      }
    });
    rEl.appendChild(lbl);

    for (let local = 0; local < 16; local++) {
      const absStep = barStart + local;
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.dataset.local = String(local);
      cell.dataset.step = String(absStep);
      cell.dataset.val = String(dIdx);
      cell.className = 'mus-cell';

      cell.addEventListener('contextmenu', e => e.preventDefault());
      cell.addEventListener('pointerdown', e => {
        if (e.button !== 0 && e.button !== 2) return;
        e.preventDefault();
        const btnMask = e.button === 2 ? 2 : 1;
        pushMusUndo();
        const mode = e.button === 2 ? setDrumStep(absStep, dIdx, 'remove') : setDrumStep(absStep, dIdx);
        musicDrag = { kind: 'drum', mode, btnMask };
        syncMusicGridClasses();
      });
      cell.addEventListener('pointerenter', e => {
        if (!musicDrag || musicDrag.kind !== 'drum') return;
        if ((e.buttons & (musicDrag.btnMask || 3)) === 0) {
          musicDrag = null;
          return;
        }
        setDrumStep(absStep, dIdx, musicDrag.mode);
        syncMusicGridClasses();
      });
      rEl.appendChild(cell);
    }
    musDrumGrid.appendChild(rEl);
  }

  syncMusicGridClasses();
}

function populateVoiceSelect(selectEl, currentVal) {
  if (!selectEl) return;
  if (selectEl.options.length === 0) {
    for (const v of INSTRUMENT_VOICES) {
      if (v.id === 'DRUMS') continue;
      const opt = document.createElement('option');
      opt.value = v.id;
      opt.textContent = v.label;
      selectEl.appendChild(opt);
    }
  }
  selectEl.value = currentVal;
  syncCustomSelect(selectEl);
}

function setActiveMusicLayer(layer) {
  if (layer !== 'melody' && layer !== 'harmony' && layer !== 'bass') return;
  activeMusicLayer = layer;
  updateMusicOptionsUI();
}

function toggleChannelMute(chan) {
  if (!(chan in musicMuted)) return;
  musicMuted[chan] = !musicMuted[chan];
  updateMusicOptionsUI();
  syncLiveMusicPlayback();
  SFX.playButton('soft');
}

function toggleChannelSolo(chan) {
  if (!(chan in musicMuted)) return;
  musicSoloChannel = musicSoloChannel === chan ? null : chan;
  updateMusicOptionsUI();
  syncLiveMusicPlayback();
  SFX.playButton('soft');
}

function addMusicBar(duplicateCurrent = false) {
  if (!editor.musicOpts) editor.musicOpts = defaultMusicOpts();
  const o = sanitizeMusicOpts(editor.musicOpts);
  const curBars = Math.floor(o.steps / 16);
  if (curBars >= 4) { SFX.playError(); return; }
  pushMusUndo();
  const nextBars = curBars + 1;
  const srcStart = activeBarIdx * 16;
  const dstStart = curBars * 16;
  o.steps = nextBars * 16;
  if (duplicateCurrent) {
    const copyNotes = arr => {
      const add = [];
      for (const n of arr) {
        if (n[0] >= srcStart && n[0] < srcStart + 16) {
          const copy = n.slice();
          copy[0] = dstStart + (n[0] - srcStart);
          add.push(copy);
        }
      }
      return arr.concat(add);
    };
    o.melody = copyNotes(o.melody);
    o.harmony = copyNotes(o.harmony);
    o.bass = copyNotes(o.bass);
    o.drums = copyNotes(o.drums);
  }
  o.preset = 'CUSTOM';
  editor.musicOpts = sanitizeMusicOpts(o);
  activeBarIdx = nextBars - 1;
  updateMusicOptionsUI();
  syncLiveMusicPlayback();
  markEditorDirty();
  SFX.playButton('soft');
  setEditorMsg(duplicateCurrent ? `DUPLICATED TO BAR ${nextBars}` : `ADDED BAR ${nextBars}`);
}

function removeLastMusicBar() {
  if (!editor.musicOpts) editor.musicOpts = defaultMusicOpts();
  const o = sanitizeMusicOpts(editor.musicOpts);
  const curBars = Math.floor(o.steps / 16);
  if (curBars <= 1) { SFX.playError(); return; }
  pushMusUndo();
  o.steps = (curBars - 1) * 16;
  o.preset = 'CUSTOM';
  editor.musicOpts = sanitizeMusicOpts(o);
  if (activeBarIdx >= curBars - 1) activeBarIdx = curBars - 2;
  updateMusicOptionsUI();
  syncLiveMusicPlayback();
  markEditorDirty();
  SFX.playButton('soft');
  setEditorMsg(`REMOVED BAR ${curBars}`);
}

function clearMusicScope(clearAll = false) {
  if (!editor.musicOpts) return;
  musicDrag = null;
  pushMusUndo();
  if (clearAll) {
    editor.musicOpts.melody = [];
    editor.musicOpts.harmony = [];
    editor.musicOpts.bass = [];
    editor.musicOpts.drums = [];
    setEditorMsg('CLEARED ENTIRE SONG');
  } else {
    const start = activeBarIdx * 16;
    const end = start + 16;
    editor.musicOpts[activeMusicLayer] = editor.musicOpts[activeMusicLayer].filter(n => n[0] < start || n[0] >= end);
    const lbl = activeMusicLayer === 'harmony' ? 'CHORDS' : (activeMusicLayer === 'bass' ? 'BASS' : 'LEAD');
    setEditorMsg(`CLEARED ${lbl} IN BAR ${activeBarIdx + 1}`);
  }
  editor.musicOpts.preset = 'CUSTOM';
  updateMusicOptionsUI();
  syncLiveMusicPlayback();
  markEditorDirty();
}

export function handleMusicStudioKeydown(e) {
  if (!isMusicStudioOpen()) return false;
  if ((e.ctrlKey || e.metaKey) && !e.altKey) {
    if (e.code === 'KeyZ') {
      e.preventDefault();
      if (e.shiftKey) redoMusicStudio(); else undoMusicStudio();
      return true;
    }
    if (e.code === 'KeyY') {
      e.preventDefault();
      redoMusicStudio();
      return true;
    }
    return false;
  }
  if (e.altKey) return false;
  if (e.key === 'Escape') {
    e.preventDefault();
    closeMusicStudio();
    return true;
  }
  if (e.code === 'Space') {
    e.preventDefault();
    if (!e.repeat) {
      if (e.shiftKey) toggleMusicRecArmed();
      else toggleStudioMusicPreview();
    }
    return true;
  }
  if (e.repeat) return false;

  // In-Key Scale Keyboard Jam / Live REC (A S D F G H J K L ; ') — every key stays in tune!
  if (!e.shiftKey) {
    const scaleMidi = flashScaleKeyButtonByCode(e.code);
    if (Number.isFinite(scaleMidi)) {
      e.preventDefault();
      recordOrAuditionKeyMidi(scaleMidi);
      return true;
    }
  }

  if (e.key === '1') { e.preventDefault(); setActiveMusicLayer('melody'); SFX.playButton('soft'); return true; }
  if (e.key === '2') { e.preventDefault(); setActiveMusicLayer('harmony'); SFX.playButton('soft'); return true; }
  if (e.key === '3') { e.preventDefault(); setActiveMusicLayer('bass'); SFX.playButton('soft'); return true; }
  if (e.code === 'KeyM') { e.preventDefault(); toggleChannelMute(activeMusicLayer); return true; }
  if (e.code === 'KeyL' && e.shiftKey) {
    e.preventDefault();
    loopCurrentBarOnly = !loopCurrentBarOnly;
    updateMusicOptionsUI();
    syncLiveMusicPlayback();
    SFX.playButton('soft');
    return true;
  }
  if (e.code === 'KeyR') {
    e.preventDefault();
    pushMusUndo();
    editor.musicOpts = e.shiftKey
      ? generateMusicalPattern(editor.musicOpts, activeMusicLayer, activeBarIdx)
      : generateMusicalPattern(editor.musicOpts);
    updateMusicOptionsUI();
    if (musicPlayingInStudio) syncLiveMusicPlayback();
    else toggleStudioMusicPreview();
    markEditorDirty();
    setEditorMsg(e.shiftKey ? 'NEW PATTERN' : 'NEW SONG');
    return true;
  }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    const bars = Math.max(1, Math.floor((editor.musicOpts?.steps || 16) / 16));
    if (bars > 1) {
      activeBarIdx = (activeBarIdx + (e.key === 'ArrowRight' ? 1 : -1) + bars) % bars;
      updateMusicOptionsUI();
      syncLiveMusicPlayback();
      SFX.playButton('soft');
    }
    return true;
  }
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault();
    pushMusUndo();
    editor.musicOpts = transposeMusicTrack(editor.musicOpts, activeMusicLayer, e.key === 'ArrowUp' ? 1 : -1, activeBarIdx);
    updateMusicOptionsUI();
    syncLiveMusicPlayback();
    markEditorDirty();
    SFX.playButton('soft');
    return true;
  }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault();
    clearMusicScope(Boolean(e.shiftKey));
    return true;
  }
  return false;
}

export function updateMusicOptionsUI() {
  const isMus = editor.type === 'MUSIC';
  if (editorMusicOptsWrap) editorMusicOptsWrap.classList.toggle('visible', isMus);
  if (!isMus) {
    closeMusicStudio(true);
    return;
  }
  if (!editor.musicOpts) editor.musicOpts = defaultMusicOpts();
  const o = sanitizeMusicOpts(editor.musicOpts);
  editor.musicOpts = o;
  const isAuto = editor.subType === 'AUTO LOOP';
  const barCount = Math.max(1, Math.floor(o.steps / 16));

  if (musicAttrNote) {
    if (isAuto) musicAttrNote.textContent = 'Auto-loops when players walk nearby.';
    else if (editor.subType === 'WIRE') musicAttrNote.textContent = 'Wire to any switch to start/stop.';
    else musicAttrNote.textContent = 'Press Space nearby to play/stop.';
  }
  if (musicInspectorSummary) {
    musicInspectorSummary.textContent = `${o.preset} | ${o.bpm} BPM | ${barCount}B`;
  }
  if (musicInspectorTestBtn) {
    const inspPlaying = SFX.isCustomMusicPlaying() && SFX.getCustomMusicId() === '__inspector_preview__';
    musicInspectorTestBtn.textContent = inspPlaying ? 'STOP' : 'PLAY';
  }
  if (musicInspectorHideCheck) musicInspectorHideCheck.checked = Boolean(o.hideInPlay);
  if (musHidePlayCheck) musHidePlayCheck.checked = Boolean(o.hideInPlay);
  if (musicInspectorRangeRow) musicInspectorRangeRow.style.display = isAuto ? 'flex' : 'none';
  if (musicInspectorRangeSelect) {
    musicInspectorRangeSelect.value = String(o.range || 10);
    syncCustomSelect(musicInspectorRangeSelect);
  }

  if (musStudioNamePill) {
    musStudioNamePill.textContent = ((spriteNameInput && spriteNameInput.value.trim()) || 'SONG').toUpperCase();
  }
  if (musStudioMetaPill) {
    musStudioMetaPill.textContent = `${o.bpm} BPM · ${barCount} BAR${barCount === 1 ? '' : 'S'}`;
  }
  if (musLoopBarBtn) {
    musLoopBarBtn.textContent = loopCurrentBarOnly ? 'LOOP: BAR' : 'LOOP: ALL';
    musLoopBarBtn.classList.toggle('pat-active', loopCurrentBarOnly);
  }
  musHistory.syncButtons(musUndoBtn, musRedoBtn);

  if (musBpmSlider) musBpmSlider.value = String(o.bpm);
  if (musBpmVal) musBpmVal.textContent = String(o.bpm);
  if (musKeySelect) {
    musKeySelect.value = String(o.rootMidi);
    syncCustomSelect(musKeySelect);
  }
  if (musScaleSelect) {
    musScaleSelect.value = o.scale;
    syncCustomSelect(musScaleSelect);
  }
  if (musSwingSlider) musSwingSlider.value = String(o.swing || 0);
  if (musSwingVal) musSwingVal.textContent = `${Math.round((o.swing || 0) * 100)}%`;
  if (musRevSlider) musRevSlider.value = String(o.reverb);

  // Sync Toy Channel Rack active/mute states
  if (musChannelRack) {
    musChannelRack.querySelectorAll('.mus-chan-pill[data-layer]').forEach(pill => {
      pill.classList.toggle('active', pill.dataset.layer === activeMusicLayer);
    });
  }
  if (musMuteMelodyBtn) musMuteMelodyBtn.classList.toggle('muted', Boolean(musicMuted.melody));
  if (musMuteHarmonyBtn) musMuteHarmonyBtn.classList.toggle('muted', Boolean(musicMuted.harmony));
  if (musMuteBassBtn) musMuteBassBtn.classList.toggle('muted', Boolean(musicMuted.bass));
  if (musMuteDrumsBtn) musMuteDrumsBtn.classList.toggle('muted', Boolean(musicMuted.drums));
  if (musSoloMelodyBtn) musSoloMelodyBtn.classList.toggle('soloed', musicSoloChannel === 'melody');
  if (musSoloHarmonyBtn) musSoloHarmonyBtn.classList.toggle('soloed', musicSoloChannel === 'harmony');
  if (musSoloBassBtn) musSoloBassBtn.classList.toggle('soloed', musicSoloChannel === 'bass');
  if (musSoloDrumsBtn) musSoloDrumsBtn.classList.toggle('soloed', musicSoloChannel === 'drums');
  if (musRecBtn) musRecBtn.classList.toggle('recording', musicRecArmed);

  const curCv = (o.chanVols && o.chanVols[activeMusicLayer]) ?? 1;
  if (musChanVolSlider) musChanVolSlider.value = String(curCv);
  if (musChanVolVal) musChanVolVal.textContent = `${Math.round(curCv * 100)}%`;

  populateVoiceSelect(musActiveVoiceSelect, o[getActiveChannelVoiceKey()]);
  renderMusicBarStrip(o);

  if (musPresetRow) {
    musPresetRow.innerHTML = '';
    for (const p of MUSIC_PRESETS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn' + (o.preset === p.id || o.preset === p.label ? ' active' : '');
      btn.textContent = p.label;
      btn.addEventListener('click', () => {
        pushMusUndo();
        editor.musicOpts = sanitizeMusicOpts({
          ...p,
          preset: p.label,
          hideInPlay: Boolean(editor.musicOpts && editor.musicOpts.hideInPlay),
          range: (editor.musicOpts && editor.musicOpts.range) || 10
        });
        activeBarIdx = 0;
        updateMusicOptionsUI();
        if (musicPlayingInStudio) syncLiveMusicPlayback();
        else toggleStudioMusicPreview();
        setEditorMsg('LOADED SONG: ' + p.label);
        markEditorDirty();
      });
      musPresetRow.appendChild(btn);
    }
  }

  renderMusicSequencerGrid();
  renderMusicScaleKeyStrip(o);
}

export function initInstrumentAndMusicStudioUI() {
  // Instrument Studio bindings
  if (openInstStudioBtn) openInstStudioBtn.addEventListener('click', () => openInstrumentStudio());
  if (instInspectorTestBtn) instInspectorTestBtn.addEventListener('click', () => playInstrumentDemoChord(editor.instrumentOpts));
  if (instUndoBtn) instUndoBtn.addEventListener('click', () => undoInstrumentStudio());
  if (instRedoBtn) instRedoBtn.addEventListener('click', () => redoInstrumentStudio());
  if (closeInstStudioX) closeInstStudioX.addEventListener('click', () => closeInstrumentStudio());
  if (closeInstStudioBtn) closeInstStudioBtn.addEventListener('click', () => closeInstrumentStudio());
  if (instrumentStudioModal) {
    instrumentStudioModal.addEventListener('click', e => {
      if (e.target === instrumentStudioModal) closeInstrumentStudio();
    });
  }
  if (instOctGroup) {
    instOctGroup.addEventListener('click', e => {
      const btn = e.target.closest('button[data-oct]');
      if (!btn) return;
      const nextOct = clamp(parseInt(btn.dataset.oct, 10) || 4, 2, 6);
      if (editor.instrumentOpts && editor.instrumentOpts.octave === nextOct) return;
      pushInstUndo();
      editor.instrumentOpts.octave = nextOct;
      updateInstrumentOptionsUI();
      playInstrumentDemoChord(editor.instrumentOpts);
      markEditorDirty();
    });
  }
  const bindInstSlider = (el, key) => {
    if (!el) return;
    el.addEventListener('pointerdown', () => pushInstUndo());
    el.addEventListener('input', () => {
      if (!editor.instrumentOpts) editor.instrumentOpts = defaultInstrumentOpts();
      editor.instrumentOpts[key] = parseFloat(el.value);
      updateInstrumentOptionsUI();
      markEditorDirty();
    });
  };
  bindInstSlider(instSustSlider, 'sustain');
  bindInstSlider(instBrightSlider, 'brightness');
  bindInstSlider(instRevSlider, 'reverb');
  if (instShowLabelsCheck) {
    instShowLabelsCheck.addEventListener('change', () => {
      pushInstUndo();
      editor.instrumentOpts.showLabels = instShowLabelsCheck.checked;
      updateInstrumentOptionsUI();
      markEditorDirty();
    });
  }

  // Music Toybox Studio bindings
  if (openMusicStudioBtn) openMusicStudioBtn.addEventListener('click', () => openMusicStudio());
  if (musicInspectorTestBtn) {
    musicInspectorTestBtn.addEventListener('click', () => {
      if (SFX.isCustomMusicPlaying() && SFX.getCustomMusicId() === '__inspector_preview__') {
        SFX.stopCustomMusic();
        musicInspectorTestBtn.textContent = 'PLAY';
      } else if (editor.musicOpts) {
        SFX.startCustomMusic(editor.musicOpts, '__inspector_preview__');
        musicInspectorTestBtn.textContent = 'STOP';
      }
    });
  }
  if (musUndoBtn) musUndoBtn.addEventListener('click', () => undoMusicStudio());
  if (musRedoBtn) musRedoBtn.addEventListener('click', () => redoMusicStudio());
  if (closeMusStudioX) closeMusStudioX.addEventListener('click', () => closeMusicStudio());
  if (closeMusStudioBtn) closeMusStudioBtn.addEventListener('click', () => closeMusicStudio());
  if (musicStudioModal) {
    musicStudioModal.addEventListener('click', e => {
      if (e.target === musicStudioModal) closeMusicStudio();
    });
  }
  if (musPlayBtn) musPlayBtn.addEventListener('click', () => toggleStudioMusicPreview());
  if (musRecBtn) musRecBtn.addEventListener('click', () => toggleMusicRecArmed());
  if (musExportWavBtn) {
    musExportWavBtn.addEventListener('click', async () => {
      const curSp = editor.editingId
        ? getSpriteById(editor.editingId)
        : { creatorId: editor.creatorId, creatorName: editor.creatorName, allowClone: editor.allowClone };
      if (!canExportSprite(curSp)) {
        SFX.playError();
        setEditorMsg(`EXPORT LOCKED BY ${getSpriteCreatorLabel(curSp)}`);
        return;
      }
      if (!editor.musicOpts) editor.musicOpts = defaultMusicOpts();
      musExportWavBtn.disabled = true;
      musExportWavBtn.textContent = '...';
      try {
        const blob = await renderMusicToWavBlob(editor.musicOpts, 2, getMusicPlayConfig());
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const safeName = ((spriteNameInput && spriteNameInput.value) || 'spritelab_song')
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, '_') || 'spritelab_song';
        a.download = `${safeName}.wav`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2500);
        SFX.playCreateSuccess();
        setEditorMsg(`EXPORTED ${safeName.toUpperCase()}.WAV!`);
      } catch (err) {
        SFX.playError();
        setEditorMsg('WAV EXPORT FAILED');
      } finally {
        musExportWavBtn.disabled = false;
        musExportWavBtn.textContent = 'SAVE WAV';
      }
    });
  }
  if (musLoopBarBtn) {
    musLoopBarBtn.addEventListener('click', () => {
      loopCurrentBarOnly = !loopCurrentBarOnly;
      updateMusicOptionsUI();
      syncLiveMusicPlayback();
      SFX.playButton('soft');
    });
  }
  if (musRandomBtn) {
    musRandomBtn.addEventListener('click', e => {
      pushMusUndo();
      editor.musicOpts = e.shiftKey
        ? generateMusicalPattern(editor.musicOpts, activeMusicLayer, activeBarIdx)
        : generateMusicalPattern(editor.musicOpts);
      updateMusicOptionsUI();
      if (musicPlayingInStudio) syncLiveMusicPlayback();
      else toggleStudioMusicPreview();
      markEditorDirty();
      setEditorMsg(e.shiftKey ? 'NEW PATTERN' : 'NEW SONG');
    });
  }
  if (musClearBtn) {
    musClearBtn.addEventListener('click', e => {
      clearMusicScope(Boolean(e.shiftKey));
    });
  }

  // Sliders with single-gesture undo snapshot on pointerdown
  if (musBpmSlider) {
    musBpmSlider.addEventListener('pointerdown', () => pushMusUndo());
    musBpmSlider.addEventListener('input', () => {
      if (!editor.musicOpts) editor.musicOpts = defaultMusicOpts();
      editor.musicOpts.bpm = clamp(parseInt(musBpmSlider.value, 10) || 104, 60, 180);
      if (musBpmVal) musBpmVal.textContent = String(editor.musicOpts.bpm);
      const bars = Math.max(1, Math.floor((editor.musicOpts.steps || 16) / 16));
      if (musStudioMetaPill) musStudioMetaPill.textContent = `${editor.musicOpts.bpm} BPM · ${bars} BAR${bars === 1 ? '' : 'S'}`;
      syncLiveMusicPlayback();
      markEditorDirty();
    });
  }
  if (musSwingSlider) {
    musSwingSlider.addEventListener('pointerdown', () => pushMusUndo());
    musSwingSlider.addEventListener('input', () => {
      if (!editor.musicOpts) editor.musicOpts = defaultMusicOpts();
      editor.musicOpts.swing = clamp(parseFloat(musSwingSlider.value) || 0, 0, 0.35);
      if (musSwingVal) musSwingVal.textContent = `${Math.round(editor.musicOpts.swing * 100)}%`;
      syncLiveMusicPlayback();
      markEditorDirty();
    });
  }
  if (musRevSlider) {
    musRevSlider.addEventListener('pointerdown', () => pushMusUndo());
    musRevSlider.addEventListener('input', () => {
      if (!editor.musicOpts) editor.musicOpts = defaultMusicOpts();
      editor.musicOpts.reverb = clamp(parseFloat(musRevSlider.value) || 0, 0, 1);
      syncLiveMusicPlayback();
      markEditorDirty();
    });
  }
  if (musKeySelect) {
    musKeySelect.addEventListener('change', () => {
      pushMusUndo();
      const prevRoot = editor.musicOpts.rootMidi || 60;
      const nextRoot = clamp(parseInt(musKeySelect.value, 10) || 60, 48, 72);
      const delta = nextRoot - prevRoot;
      editor.musicOpts.rootMidi = nextRoot;
      // Shift existing notes smoothly along with the key change!
      if (delta !== 0) {
        const shiftArr = (arr, lo, hi) => arr.map(n => {
          const c = n.slice();
          c[1] = clamp(c[1] + delta, lo, hi);
          return c;
        });
        editor.musicOpts.melody = shiftArr(editor.musicOpts.melody, 36, 96);
        editor.musicOpts.harmony = shiftArr(editor.musicOpts.harmony, 36, 96);
        editor.musicOpts.bass = shiftArr(editor.musicOpts.bass, 24, 84);
      }
      editor.musicOpts.preset = 'CUSTOM';
      updateMusicOptionsUI();
      syncLiveMusicPlayback();
      markEditorDirty();
    });
  }
  if (musScaleSelect) {
    musScaleSelect.addEventListener('change', () => {
      pushMusUndo();
      editor.musicOpts.scale = musScaleSelect.value;
      updateMusicOptionsUI();
      syncLiveMusicPlayback();
      markEditorDirty();
    });
  }

  // Toy Channel Rack
  if (musLayerMelodyBtn) musLayerMelodyBtn.addEventListener('click', () => setActiveMusicLayer('melody'));
  if (musLayerHarmonyBtn) musLayerHarmonyBtn.addEventListener('click', () => setActiveMusicLayer('harmony'));
  if (musLayerBassBtn) musLayerBassBtn.addEventListener('click', () => setActiveMusicLayer('bass'));
  if (musMuteMelodyBtn) musMuteMelodyBtn.addEventListener('click', () => toggleChannelMute('melody'));
  if (musMuteHarmonyBtn) musMuteHarmonyBtn.addEventListener('click', () => toggleChannelMute('harmony'));
  if (musMuteBassBtn) musMuteBassBtn.addEventListener('click', () => toggleChannelMute('bass'));
  if (musMuteDrumsBtn) musMuteDrumsBtn.addEventListener('click', () => toggleChannelMute('drums'));
  if (musSoloMelodyBtn) musSoloMelodyBtn.addEventListener('click', () => toggleChannelSolo('melody'));
  if (musSoloHarmonyBtn) musSoloHarmonyBtn.addEventListener('click', () => toggleChannelSolo('harmony'));
  if (musSoloBassBtn) musSoloBassBtn.addEventListener('click', () => toggleChannelSolo('bass'));
  if (musSoloDrumsBtn) musSoloDrumsBtn.addEventListener('click', () => toggleChannelSolo('drums'));

  if (musChanVolSlider) {
    musChanVolSlider.addEventListener('pointerdown', () => pushMusUndo());
    musChanVolSlider.addEventListener('input', () => {
      if (!editor.musicOpts) editor.musicOpts = defaultMusicOpts();
      if (!editor.musicOpts.chanVols) editor.musicOpts.chanVols = { melody: 1, harmony: 1, bass: 1, drums: 1 };
      const v = clamp(parseFloat(musChanVolSlider.value) || 1, 0.2, 1.3);
      editor.musicOpts.chanVols[activeMusicLayer] = Math.round(v * 100) / 100;
      if (musChanVolVal) musChanVolVal.textContent = `${Math.round(v * 100)}%`;
      syncLiveMusicPlayback();
      markEditorDirty();
    });
  }

  if (musActiveVoiceSelect) {
    musActiveVoiceSelect.addEventListener('change', () => {
      pushMusUndo();
      const key = getActiveChannelVoiceKey();
      editor.musicOpts[key] = musActiveVoiceSelect.value;
      auditionPitchNote(activeMusicLayer, activeMusicLayer === 'bass' ? (editor.musicOpts.rootMidi - 12) : editor.musicOpts.rootMidi);
      syncLiveMusicPlayback();
      markEditorDirty();
    });
  }
  if (musShiftDownBtn) {
    musShiftDownBtn.addEventListener('click', () => {
      pushMusUndo();
      editor.musicOpts = transposeMusicTrack(editor.musicOpts, activeMusicLayer, -1, activeBarIdx);
      updateMusicOptionsUI();
      syncLiveMusicPlayback();
      markEditorDirty();
      SFX.playButton('soft');
    });
  }
  if (musShiftUpBtn) {
    musShiftUpBtn.addEventListener('click', () => {
      pushMusUndo();
      editor.musicOpts = transposeMusicTrack(editor.musicOpts, activeMusicLayer, 1, activeBarIdx);
      updateMusicOptionsUI();
      syncLiveMusicPlayback();
      markEditorDirty();
      SFX.playButton('soft');
    });
  }

  // Multi-Bar Strip buttons
  if (musAddBarBtn) musAddBarBtn.addEventListener('click', () => addMusicBar(false));
  if (musDupBarBtn) musDupBarBtn.addEventListener('click', () => addMusicBar(true));
  if (musDelBarBtn) musDelBarBtn.addEventListener('click', () => removeLastMusicBar());

  const syncHide = val => {
    if (!editor.musicOpts) editor.musicOpts = defaultMusicOpts();
    pushMusUndo();
    editor.musicOpts.hideInPlay = Boolean(val);
    updateMusicOptionsUI();
    markEditorDirty();
  };
  if (musHidePlayCheck) musHidePlayCheck.addEventListener('change', () => syncHide(musHidePlayCheck.checked));
  if (musicInspectorHideCheck) musicInspectorHideCheck.addEventListener('change', () => syncHide(musicInspectorHideCheck.checked));
  if (musicInspectorRangeSelect) {
    musicInspectorRangeSelect.addEventListener('change', () => {
      if (!editor.musicOpts) editor.musicOpts = defaultMusicOpts();
      editor.musicOpts.range = clamp(parseInt(musicInspectorRangeSelect.value, 10) || 10, 4, 20);
      markEditorDirty();
    });
  }

  const clearMusicDrag = () => { musicDrag = null; };
  window.addEventListener('pointerup', clearMusicDrag);
  window.addEventListener('pointercancel', clearMusicDrag);
  window.addEventListener('mouseup', clearMusicDrag);
  window.addEventListener('blur', clearMusicDrag);

  const musMoreMenu = document.getElementById('musMoreMenu');
  if (musMoreMenu) {
    musMoreMenu.addEventListener('click', e => {
      if (e.target && e.target.closest && e.target.closest('.ed-pop-menu-list button')) {
        musMoreMenu.open = false;
      }
    });
    document.addEventListener('pointerdown', e => {
      if (musMoreMenu.open && !musMoreMenu.contains(e.target)) {
        musMoreMenu.open = false;
      }
    });
  }
}
