import { SFX } from '../audio.js';
import {
  closeSndStudioBtn,
  closeSndStudioX,
  editorSoundOptsWrap,
  openSoundStudioBtn,
  sndArpSelect,
  sndArpVal,
  sndAttackSlider,
  sndAttackVal,
  sndCatBar,
  sndClearClipBtn,
  sndClipDropZone,
  sndClipEchoSlider,
  sndClipEchoVal,
  sndClipFxGrid,
  sndClipInfoPill,
  sndClipLofiSlider,
  sndClipLofiVal,
  sndClipPane,
  sndClipRateSlider,
  sndClipRateVal,
  sndClipRevCheck,
  sndClipRobotSlider,
  sndClipRobotVal,
  sndClipStatusNote,
  sndClipTrimESlider,
  sndClipTrimEVal,
  sndClipTrimSSlider,
  sndClipTrimSVal,
  sndDecaySlider,
  sndDecayVal,
  sndDurationEl,
  sndDynPane,
  sndDynPitchSlider,
  sndDynPitchVal,
  sndDynRevSlider,
  sndDynRevVal,
  sndDynSpeedSlider,
  sndDynSpeedVal,
  sndDynTexSlider,
  sndDynTexVal,
  sndDynToneSlider,
  sndDynToneVal,
  sndDynVarSlider,
  sndDynVarVal,
  sndFileInput,
  sndFreqSlider,
  sndFreqVal,
  sndHidePlayCheck,
  sndImportBtn,
  sndModeNote,
  sndMutateBtn,
  sndPlayBtn,
  sndPresetGrid,
  sndRandomBtn,
  sndRecBtn,
  sndRecBtnLbl,
  sndRecMeterFill,
  sndRecMeterWrap,
  sndRedoBtn,
  sndRepeatRow,
  sndRepeatSelect,
  sndRetroPane,
  sndRetroPresetGrid,
  sndRevSlider,
  sndRevVal,
  sndSlideSlider,
  sndSlideVal,
  sndStudioNamePill,
  sndStudioPresetPill,
  sndTabClipBtn,
  sndTabDynBtn,
  sndTabRetroBtn,
  sndToneSlider,
  sndToneVal,
  sndUndoBtn,
  sndVibSlider,
  sndVibVal,
  sndWaveBtns,
  sndWaveCanvas,
  soundAttrNote,
  soundInspectorHideCheck,
  soundInspectorRepeatRow,
  soundInspectorRepeatSelect,
  soundInspectorSummary,
  soundInspectorTestBtn,
  soundStudioModal,
  spriteNameInput
} from '../dom.js';
import {
  CLIP_FX_PRESETS,
  CLIP_MAX_SECONDS,
  defaultSoundOpts,
  drawSoundWaveform,
  encodeAudioBufferToClip,
  getClipMeta,
  getSoundDuration,
  mutateSoundOpts,
  randomSoundOpts,
  renderAcousticPreviewBarsAsync,
  sanitizeSoundOpts,
  SOUND_PRESETS
} from '../soundSynth.js';
import { state } from '../state.js';
import { closeOpenCustomSelect, syncCustomSelect } from '../ui/selects.js';
import { clamp } from '../utils.js';
import { markEditorDirty } from './draft.js';
import { renderEditorPreview } from './render.js';
import { editor, setEditorMsg } from './state.js';
import { createStudioHistory } from './studioHistory.js';

/* =========================================================================
   POP-OUT SOUND STUDIO WORKSPACE (DYNAMIC + RETRO + RECORD / IMPORT)
   Multi-layer acoustic/foley/cartoon/critter/Karplus-Strong engines,
   optional retro chiptune mode, and 16kHz mu-law mic recording / file
   import with real-time pitch/robot/radio/reverse/trim/echo effects.
   ========================================================================= */

const sndHistory = createStudioHistory(60);
let activeTab = 'DYNAMIC';

function pushSndUndo() {
  if (!editor.soundOpts) editor.soundOpts = defaultSoundOpts();
  sndHistory.push(sanitizeSoundOpts(editor.soundOpts));
  sndHistory.syncButtons(sndUndoBtn, sndRedoBtn);
}

export function undoSoundStudio() {
  if (!editor.soundOpts) return false;
  const prev = sndHistory.undo(sanitizeSoundOpts(editor.soundOpts));
  if (!prev) { SFX.playError(); return false; }
  editor.soundOpts = sanitizeSoundOpts(prev);
  activeTab = editor.soundOpts.mode === 'RETRO' ? 'RETRO' : (editor.soundOpts.mode === 'CLIP' && editor.soundOpts.clip ? 'CLIP' : 'DYNAMIC');
  updateSoundOptionsUI();
  requestAcousticWaveform();
  auditionEditorSound();
  markEditorDirty();
  setEditorMsg('UNDO SOUND');
  return true;
}

export function redoSoundStudio() {
  if (!editor.soundOpts) return false;
  const next = sndHistory.redo(sanitizeSoundOpts(editor.soundOpts));
  if (!next) { SFX.playError(); return false; }
  editor.soundOpts = sanitizeSoundOpts(next);
  activeTab = editor.soundOpts.mode === 'RETRO' ? 'RETRO' : (editor.soundOpts.mode === 'CLIP' && editor.soundOpts.clip ? 'CLIP' : 'DYNAMIC');
  updateSoundOptionsUI();
  requestAcousticWaveform();
  auditionEditorSound();
  markEditorDirty();
  setEditorMsg('REDO SOUND');
  return true;
}

function runSoundMutate() {
  pushSndUndo();
  editor.soundOpts = mutateSoundOpts(editor.soundOpts, 0.28);
  updateSoundOptionsUI();
  requestAcousticWaveform();
  auditionEditorSound();
  markEditorDirty();
}

function runSoundRandomize() {
  pushSndUndo();
  const prevHide = Boolean(editor.soundOpts && editor.soundOpts.hideInPlay);
  const prevRep = (editor.soundOpts && editor.soundOpts.repeatSec) || 3;
  const prevClip = editor.soundOpts ? editor.soundOpts.clip : null;
  const picked = randomSoundOpts(activeTab === 'RETRO' ? 'RETRO' : 'DYNAMIC');
  editor.soundOpts = sanitizeSoundOpts({
    ...picked,
    clip: prevClip,
    hideInPlay: prevHide,
    repeatSec: prevRep
  });
  activeTab = editor.soundOpts.mode;
  updateSoundOptionsUI();
  requestAcousticWaveform();
  auditionEditorSound();
  markEditorDirty();
}

export function handleSoundStudioKeydown(e) {
  if (!isSoundStudioOpen()) return false;
  if ((e.ctrlKey || e.metaKey) && !e.altKey) {
    if (e.code === 'KeyZ') {
      e.preventDefault();
      if (e.shiftKey) redoSoundStudio(); else undoSoundStudio();
      return true;
    }
    if (e.code === 'KeyY') {
      e.preventDefault();
      redoSoundStudio();
      return true;
    }
    return false;
  }
  if (e.altKey) return false;
  if (e.key === 'Escape') {
    e.preventDefault();
    closeSoundStudio();
    return true;
  }
  if (e.code === 'Space') {
    e.preventDefault();
    if (!e.repeat) auditionEditorSound();
    return true;
  }
  if (e.repeat) return false;
  if (e.code === 'KeyM') { e.preventDefault(); runSoundMutate(); return true; }
  if (e.code === 'KeyR') { e.preventDefault(); runSoundRandomize(); return true; }
  if (e.key === '1') { e.preventDefault(); setSoundStudioTab('DYNAMIC'); SFX.playButton('soft'); return true; }
  if (e.key === '2') { e.preventDefault(); setSoundStudioTab('RETRO'); SFX.playButton('soft'); return true; }
  if (e.key === '3') { e.preventDefault(); setSoundStudioTab('CLIP'); SFX.playButton('soft'); return true; }
  return false;
}
let activeDynCat = 'ALL';
let playStartUiTime = -10;
let playDur = 0.35;

// Live Mic Recorder state
const rec = {
  active: false,
  stream: null,
  recorder: null,
  chunks: [],
  audioCtx: null,
  analyser: null,
  meterData: null,
  startedAt: 0,
  stopTimer: null
};

export function isSoundStudioOpen() {
  return Boolean(soundStudioModal && soundStudioModal.classList.contains('open'));
}

function stopMicRecording(discard = false) {
  if (rec.stopTimer) {
    clearTimeout(rec.stopTimer);
    rec.stopTimer = null;
  }
  const wasActive = rec.active;
  rec.active = false;
  if (sndRecBtn) sndRecBtn.classList.remove('recording');
  if (sndRecBtnLbl) sndRecBtnLbl.textContent = 'RECORD MIC';
  if (sndRecMeterWrap) sndRecMeterWrap.style.display = 'none';
  if (sndRecMeterFill) sndRecMeterFill.style.width = '0%';

  if (rec.recorder && rec.recorder.state !== 'inactive') {
    if (discard) rec.recorder.onstop = null;
    try { rec.recorder.stop(); } catch (_) {}
  }
  rec.recorder = null;
  if (rec.stream) {
    try { rec.stream.getTracks().forEach(tr => tr.stop()); } catch (_) {}
    rec.stream = null;
  }
  if (rec.audioCtx) {
    try { rec.audioCtx.close(); } catch (_) {}
    rec.audioCtx = null;
  }
  rec.analyser = null;
  rec.meterData = null;
  return wasActive;
}

async function decodeAndLoadClip(arrayBuffer, labelName) {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) {
    if (sndClipStatusNote) sndClipStatusNote.textContent = 'Web Audio decoding is unavailable in this browser.';
    SFX.playError();
    return false;
  }
  let tmpCtx = null;
  try {
    tmpCtx = new AudioCtx();
    const decoded = await tmpCtx.decodeAudioData(arrayBuffer.slice(0));
    const clip = encodeAudioBufferToClip(decoded, labelName, CLIP_MAX_SECONDS);
    if (!clip) {
      if (sndClipStatusNote) sndClipStatusNote.textContent = 'Clip was silent or empty — try speaking louder or pick another audio file!';
      SFX.playError();
      return false;
    }
    if (!editor.soundOpts) editor.soundOpts = defaultSoundOpts();
    pushSndUndo();
    editor.soundOpts.mode = 'CLIP';
    editor.soundOpts.clip = clip;
    editor.soundOpts.preset = clip.name;
    editor.soundOpts.clipTrimStart = 0;
    editor.soundOpts.clipTrimEnd = 1.0;
    activeTab = 'CLIP';
    updateSoundOptionsUI();
    auditionEditorSound();
    setEditorMsg('LOADED AUDIO CLIP: ' + clip.name);
    markEditorDirty();
    return true;
  } catch (err) {
    if (sndClipStatusNote) sndClipStatusNote.textContent = 'Could not decode that audio file. Try .WAV, .MP3, or .OGG!';
    SFX.playError();
    return false;
  } finally {
    if (tmpCtx) {
      try { tmpCtx.close(); } catch (_) {}
    }
  }
}

async function startMicRecording() {
  if (rec.active) {
    stopMicRecording(false);
    return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
    if (sndClipStatusNote) sndClipStatusNote.textContent = 'Microphone recording is not supported here — use IMPORT FILE instead!';
    SFX.playError();
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    rec.stream = stream;
    rec.chunks = [];

    const recorder = new MediaRecorder(stream);
    rec.recorder = recorder;
    recorder.ondataavailable = ev => {
      if (ev.data && ev.data.size > 0) rec.chunks.push(ev.data);
    };
    recorder.onstop = async () => {
      const blob = new Blob(rec.chunks, { type: recorder.mimeType || 'audio/webm' });
      rec.chunks = [];
      if (blob.size > 0) {
        const ab = await blob.arrayBuffer();
        await decodeAndLoadClip(ab, 'MIC RECORDING');
      }
    };

    // Live mic input level meter
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) {
      try {
        rec.audioCtx = new AudioCtx();
        const src = rec.audioCtx.createMediaStreamSource(stream);
        rec.analyser = rec.audioCtx.createAnalyser();
        rec.analyser.fftSize = 256;
        rec.meterData = new Uint8Array(rec.analyser.frequencyBinCount);
        src.connect(rec.analyser);
      } catch (_) {}
    }

    rec.active = true;
    rec.startedAt = state.uiTime;
    if (sndRecBtn) sndRecBtn.classList.add('recording');
    if (sndRecBtnLbl) sndRecBtnLbl.textContent = 'STOP (3.5S)';
    if (sndRecMeterWrap) sndRecMeterWrap.style.display = 'block';
    if (sndClipStatusNote) sndClipStatusNote.textContent = 'RECORDING... Make your sound, then click STOP (auto-stops at 3.5s)!';

    recorder.start();
    rec.stopTimer = setTimeout(() => {
      if (rec.active) stopMicRecording(false);
    }, CLIP_MAX_SECONDS * 1000);
  } catch (err) {
    stopMicRecording(true);
    if (sndClipStatusNote) sndClipStatusNote.textContent = 'Microphone access denied — allow mic permission or use IMPORT FILE!';
    SFX.playError();
  }
}

async function handleImportedFile(file) {
  if (!file) return;
  if (file.size > 12 * 1024 * 1024) {
    if (sndClipStatusNote) sndClipStatusNote.textContent = 'File is too large (>12 MB). Pick a shorter sound effect clip!';
    SFX.playError();
    return;
  }
  const baseName = (file.name || 'AUDIO').replace(/\.[^.]+$/, '').replace(/[^a-z0-9 _-]/gi, '').trim() || 'AUDIO';
  const ab = await file.arrayBuffer();
  await decodeAndLoadClip(ab, baseName);
}

export function auditionEditorSound() {
  if (!editor.soundOpts) editor.soundOpts = defaultSoundOpts();
  const o = sanitizeSoundOpts(editor.soundOpts);
  playStartUiTime = state.uiTime;
  playDur = Math.max(0.08, getSoundDuration(o));
  SFX.playCustomSound(o);
  renderSoundStudioPreview();
}

export function setSoundStudioTab(tab) {
  const valid = tab === 'RETRO' || tab === 'CLIP' ? tab : 'DYNAMIC';
  activeTab = valid;
  if (editor.soundOpts) {
    if (valid === 'DYNAMIC') editor.soundOpts.mode = 'DYNAMIC';
    else if (valid === 'RETRO') editor.soundOpts.mode = 'RETRO';
    else if (valid === 'CLIP' && editor.soundOpts.clip) editor.soundOpts.mode = 'CLIP';
  }
  if (sndTabDynBtn) sndTabDynBtn.classList.toggle('active', valid === 'DYNAMIC');
  if (sndTabRetroBtn) sndTabRetroBtn.classList.toggle('active', valid === 'RETRO');
  if (sndTabClipBtn) sndTabClipBtn.classList.toggle('active', valid === 'CLIP');
  if (sndDynPane) sndDynPane.classList.toggle('active', valid === 'DYNAMIC');
  if (sndRetroPane) sndRetroPane.classList.toggle('active', valid === 'RETRO');
  if (sndClipPane) sndClipPane.classList.toggle('active', valid === 'CLIP');
  if (valid !== 'CLIP' && rec.active) stopMicRecording(true);
  updateSoundOptionsUI();
  requestAcousticWaveform();
}

export function openSoundStudio() {
  if (!soundStudioModal || editor.type !== 'SOUND') return;
  closeOpenCustomSelect(false);
  if (!editor.soundOpts) editor.soundOpts = defaultSoundOpts();
  const o = sanitizeSoundOpts(editor.soundOpts);
  editor.soundOpts = o;
  sndHistory.reset(o);
  activeTab = o.mode === 'RETRO' ? 'RETRO' : (o.mode === 'CLIP' && o.clip ? 'CLIP' : 'DYNAMIC');
  soundStudioModal.classList.add('open');
  updateSoundOptionsUI();
  requestAcousticWaveform();
  renderSoundStudioPreview();
  SFX.playMenuSwipe(false);
}

export function closeSoundStudio(silent = false) {
  if (!soundStudioModal) return false;
  const wasOpen = soundStudioModal.classList.contains('open');
  if (!wasOpen) return false;
  stopMicRecording(true);
  closeOpenCustomSelect(false);
  soundStudioModal.classList.remove('open');
  updateSoundOptionsUI();
  renderEditorPreview();
  if (!silent) SFX.playMenuSwipe(true);
  return true;
}

function requestAcousticWaveform() {
  if (!editor.soundOpts) return;
  renderAcousticPreviewBarsAsync(editor.soundOpts, () => {
    renderSoundStudioPreview();
  });
}

function formatArpLabel(val) {
  const n = Number(val) || 1;
  if (Math.abs(n - 1) < 0.02) return 'OFF';
  if (Math.abs(n - 1.25) < 0.03) return '+3RD';
  if (Math.abs(n - 1.335) < 0.03) return '+4TH';
  if (Math.abs(n - 1.5) < 0.03) return '+5TH';
  if (Math.abs(n - 2) < 0.05) return '+OCT';
  if (Math.abs(n - 0.75) < 0.03) return 'DOWN';
  if (Math.abs(n - 0.5) < 0.03) return '-OCT';
  return `${n.toFixed(2)}X`;
}

function nearestArpOption(val) {
  const opts = [1, 1.25, 1.335, 1.5, 2, 0.75, 0.5];
  const n = Number(val) || 1;
  let best = 1;
  let bestD = Infinity;
  for (const o of opts) {
    const d = Math.abs(o - n);
    if (d < bestD) { bestD = d; best = o; }
  }
  return String(best);
}

export function renderSoundStudioPreview() {
  if (!sndWaveCanvas || !isSoundStudioOpen() || editor.type !== 'SOUND') return;

  // Update live mic level meter & countdown while recording
  if (rec.active) {
    const rem = Math.max(0, CLIP_MAX_SECONDS - (state.uiTime - rec.startedAt));
    if (sndRecBtnLbl) sndRecBtnLbl.textContent = `STOP (${rem.toFixed(1)}S)`;
    if (rec.analyser && rec.meterData && sndRecMeterFill) {
      rec.analyser.getByteTimeDomainData(rec.meterData);
      let pk = 0;
      for (let i = 0; i < rec.meterData.length; i++) {
        const v = Math.abs(rec.meterData[i] - 128) / 128;
        if (v > pk) pk = v;
      }
      sndRecMeterFill.style.width = `${Math.round(clamp(pk * 165, 4, 100))}%`;
    }
  }

  const ctx = sndWaveCanvas.getContext('2d');
  const o = sanitizeSoundOpts(editor.soundOpts);
  const elapsed = state.uiTime - playStartUiTime;
  const norm = (elapsed >= 0 && elapsed <= playDur) ? clamp(elapsed / playDur, 0, 1) : -1;
  drawSoundWaveform(ctx, o, norm);
}

function renderDynamicPresets() {
  if (!sndPresetGrid) return;
  const curPatch = (editor.soundOpts && editor.soundOpts.mode === 'DYNAMIC' && editor.soundOpts.patch) || '';
  sndPresetGrid.innerHTML = '';
  const list = SOUND_PRESETS.filter(p => p.mode === 'DYNAMIC' && (activeDynCat === 'ALL' || p.cat === activeDynCat));
  for (const p of list) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn' + (curPatch === p.patch ? ' active' : '');
    btn.textContent = p.label;
    btn.title = `${p.cat}: Load & hear ${p.label}`;
    btn.addEventListener('click', () => {
      pushSndUndo();
      const prevHide = Boolean(editor.soundOpts && editor.soundOpts.hideInPlay);
      const prevRep = (editor.soundOpts && editor.soundOpts.repeatSec) || 3;
      const prevClip = editor.soundOpts ? editor.soundOpts.clip : null;
      editor.soundOpts = sanitizeSoundOpts({
        ...editor.soundOpts,
        ...p,
        mode: 'DYNAMIC',
        preset: p.label,
        clip: prevClip,
        hideInPlay: prevHide,
        repeatSec: prevRep
      });
      activeTab = 'DYNAMIC';
      updateSoundOptionsUI();
      requestAcousticWaveform();
      auditionEditorSound();
      setEditorMsg('LOADED SOUND: ' + p.label);
      markEditorDirty();
    });
    sndPresetGrid.appendChild(btn);
  }
}

function renderRetroPresets() {
  if (!sndRetroPresetGrid) return;
  const curPreset = (editor.soundOpts && editor.soundOpts.mode === 'RETRO' && editor.soundOpts.preset) || '';
  sndRetroPresetGrid.innerHTML = '';
  const list = SOUND_PRESETS.filter(p => p.mode === 'RETRO');
  for (const p of list) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn' + (curPreset === p.label || curPreset === p.id ? ' active' : '');
    btn.textContent = p.label;
    btn.title = `Load & hear ${p.label}`;
    btn.addEventListener('click', () => {
      pushSndUndo();
      const prevHide = Boolean(editor.soundOpts && editor.soundOpts.hideInPlay);
      const prevRep = (editor.soundOpts && editor.soundOpts.repeatSec) || 3;
      const prevClip = editor.soundOpts ? editor.soundOpts.clip : null;
      editor.soundOpts = sanitizeSoundOpts({
        ...editor.soundOpts,
        ...p,
        mode: 'RETRO',
        preset: p.label,
        clip: prevClip,
        hideInPlay: prevHide,
        repeatSec: prevRep
      });
      activeTab = 'RETRO';
      updateSoundOptionsUI();
      requestAcousticWaveform();
      auditionEditorSound();
      setEditorMsg('LOADED RETRO SOUND: ' + p.label);
      markEditorDirty();
    });
    sndRetroPresetGrid.appendChild(btn);
  }
}

function renderClipFxPresets() {
  if (!sndClipFxGrid) return;
  sndClipFxGrid.innerHTML = '';
  for (const fx of CLIP_FX_PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn';
    btn.textContent = fx.label;
    btn.title = `Apply ${fx.label} voice FX to your clip`;
    btn.addEventListener('click', () => {
      if (!editor.soundOpts) editor.soundOpts = defaultSoundOpts();
      pushSndUndo();
      editor.soundOpts.clipRate = fx.clipRate;
      editor.soundOpts.clipReverse = fx.clipReverse;
      editor.soundOpts.clipRobot = fx.clipRobot;
      editor.soundOpts.clipLofi = fx.clipLofi;
      editor.soundOpts.reverb = fx.reverb;
      if (editor.soundOpts.clip) editor.soundOpts.mode = 'CLIP';
      updateSoundOptionsUI();
      requestAcousticWaveform();
      if (editor.soundOpts.clip) auditionEditorSound();
      markEditorDirty();
    });
    sndClipFxGrid.appendChild(btn);
  }
}

export function updateSoundOptionsUI() {
  const isSnd = editor.type === 'SOUND';
  if (editorSoundOptsWrap) editorSoundOptsWrap.classList.toggle('visible', isSnd);
  if (!isSnd) {
    closeSoundStudio(true);
    return;
  }
  if (!editor.soundOpts) editor.soundOpts = defaultSoundOpts();
  const o = sanitizeSoundOpts(editor.soundOpts);
  editor.soundOpts = o;
  const isAmbient = editor.subType === 'AMBIENT';
  const totalDur = getSoundDuration(o);

  if (soundAttrNote) {
    if (editor.subType === 'ON TOUCH') soundAttrNote.textContent = 'Plays automatically when you walk past or wire it up!';
    else if (isAmbient) soundAttrNote.textContent = 'Gently repeats nearby in the world. Also works with /plays!';
    else soundAttrNote.textContent = 'Dynamic foley, cartoon SFX, retro synth, or your own mic/audio clip!';
  }

  let summaryText = `${o.preset} | ${totalDur.toFixed(2)}S`;
  if (o.mode === 'CLIP' && o.clip) {
    const meta = getClipMeta(o.clip);
    summaryText = `CLIP: ${o.clip.name} | ${meta ? meta.dur.toFixed(1) + 'S' : ''}`;
  } else if (o.mode === 'RETRO') {
    summaryText = `RETRO | ${o.wave} | ${Math.round(o.freq)}HZ`;
  } else {
    const pSign = o.pitch > 0 ? `+${o.pitch}` : String(o.pitch);
    summaryText = `${o.preset} | ${pSign}ST | ${o.speed.toFixed(1)}X`;
  }
  if (soundInspectorSummary) soundInspectorSummary.textContent = summaryText;

  if (soundInspectorHideCheck) soundInspectorHideCheck.checked = Boolean(o.hideInPlay);
  if (sndHidePlayCheck) sndHidePlayCheck.checked = Boolean(o.hideInPlay);
  if (soundInspectorRepeatRow) soundInspectorRepeatRow.style.display = isAmbient ? 'flex' : 'none';
  if (sndRepeatRow) sndRepeatRow.style.display = isAmbient ? 'flex' : 'none';
  if (soundInspectorRepeatSelect) {
    soundInspectorRepeatSelect.value = String(o.repeatSec || 3);
    syncCustomSelect(soundInspectorRepeatSelect);
  }
  if (sndRepeatSelect) {
    sndRepeatSelect.value = String(o.repeatSec || 3);
    syncCustomSelect(sndRepeatSelect);
  }

  if (sndStudioNamePill) {
    sndStudioNamePill.textContent = ((spriteNameInput && spriteNameInput.value.trim()) || 'SOUND').toUpperCase();
  }
  if (sndStudioPresetPill) {
    sndStudioPresetPill.textContent = o.mode === 'CLIP' && o.clip
      ? `CLIP · ${o.clip.name}`
      : (o.mode === 'RETRO' ? `RETRO · ${o.wave}` : `DYNAMIC · ${o.preset}`);
  }
  if (sndDurationEl) sndDurationEl.textContent = `${totalDur.toFixed(2)}S`;

  // Sync top mode tabs
  if (sndTabDynBtn) sndTabDynBtn.classList.toggle('active', activeTab === 'DYNAMIC');
  if (sndTabRetroBtn) sndTabRetroBtn.classList.toggle('active', activeTab === 'RETRO');
  if (sndTabClipBtn) sndTabClipBtn.classList.toggle('active', activeTab === 'CLIP');
  if (sndDynPane) sndDynPane.classList.toggle('active', activeTab === 'DYNAMIC');
  if (sndRetroPane) sndRetroPane.classList.toggle('active', activeTab === 'RETRO');
  if (sndClipPane) sndClipPane.classList.toggle('active', activeTab === 'CLIP');

  if (sndModeNote) {
    if (o.mode === 'CLIP' && o.clip) {
      sndModeNote.textContent = 'Using your custom recorded/imported audio clip with real-time pitch & FX!';
    } else if (o.mode === 'RETRO') {
      sndModeNote.textContent = 'Classic chiptune oscillator mode — switch to DYNAMIC anytime for acoustic & cartoon SFX!';
    } else {
      sndModeNote.textContent = 'Multi-layer acoustic engine (formants, foley, strings) — pick in any Interacting via /plays!';
    }
  }

  // Dynamic tab sliders
  if (sndDynPitchSlider) sndDynPitchSlider.value = String(o.pitch);
  if (sndDynPitchVal) sndDynPitchVal.textContent = `${o.pitch > 0 ? '+' : ''}${o.pitch} ST`;
  if (sndDynSpeedSlider) sndDynSpeedSlider.value = String(o.speed);
  if (sndDynSpeedVal) sndDynSpeedVal.textContent = `${o.speed.toFixed(2)}X`;
  if (sndDynTexSlider) sndDynTexSlider.value = String(o.texture);
  if (sndDynTexVal) sndDynTexVal.textContent = `${Math.round(o.texture * 100)}%`;
  if (sndDynToneSlider) sndDynToneSlider.value = String(o.tone);
  if (sndDynToneVal) sndDynToneVal.textContent = `${Math.round(o.tone * 100)}%`;
  if (sndDynRevSlider) sndDynRevSlider.value = String(o.reverb);
  if (sndDynRevVal) sndDynRevVal.textContent = `${Math.round(o.reverb * 100)}%`;
  if (sndDynVarSlider) sndDynVarSlider.value = String(o.variation);
  if (sndDynVarVal) sndDynVarVal.textContent = `${Math.round(o.variation * 100)}%`;

  // Retro tab sliders & wave buttons
  if (sndWaveBtns) {
    sndWaveBtns.querySelectorAll('button[data-wave]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.wave === o.wave);
    });
  }
  if (sndFreqSlider) sndFreqSlider.value = String(Math.round(o.freq));
  if (sndFreqVal) sndFreqVal.textContent = `${Math.round(o.freq)} HZ`;
  if (sndSlideSlider) sndSlideSlider.value = String(Math.round(o.slide));
  if (sndSlideVal) sndSlideVal.textContent = `${o.slide > 0 ? '+' : ''}${Math.round(o.slide)} HZ`;
  if (sndDecaySlider) sndDecaySlider.value = String(o.decay);
  if (sndDecayVal) sndDecayVal.textContent = `${o.decay.toFixed(2)} S`;
  if (sndAttackSlider) sndAttackSlider.value = String(o.attack);
  if (sndAttackVal) sndAttackVal.textContent = `${Math.round(o.attack * 1000)} MS`;
  if (sndArpSelect) {
    sndArpSelect.value = nearestArpOption(o.arp);
    syncCustomSelect(sndArpSelect);
  }
  if (sndArpVal) sndArpVal.textContent = formatArpLabel(o.arp);
  if (sndVibSlider) sndVibSlider.value = String(Math.round(o.vibratoDepth));
  if (sndVibVal) sndVibVal.textContent = String(Math.round(o.vibratoDepth));
  if (sndToneSlider) sndToneSlider.value = String(Math.round(o.toneHz));
  if (sndToneVal) sndToneVal.textContent = `${Math.round(o.toneHz)} HZ`;
  if (sndRevSlider) sndRevSlider.value = String(o.reverb);
  if (sndRevVal) sndRevVal.textContent = `${Math.round(o.reverb * 100)}%`;

  // Clip tab controls
  const meta = getClipMeta(o.clip);
  if (sndClipInfoPill) {
    sndClipInfoPill.textContent = meta ? `${meta.dur.toFixed(2)}S · ${meta.kb} KB` : 'NO CLIP';
  }
  if (sndClearClipBtn) sndClearClipBtn.style.display = o.clip ? 'inline-flex' : 'none';
  if (sndClipStatusNote && !rec.active) {
    sndClipStatusNote.textContent = o.clip
      ? `LOADED "${o.clip.name}" — tweak Pitch, Robot, Radio, Reverse, or Trim below!`
      : 'Record your voice or silly noises, or drop any .wav / .mp3 / .ogg clip here!';
  }
  if (sndClipRevCheck) sndClipRevCheck.checked = Boolean(o.clipReverse);
  if (sndClipRateSlider) sndClipRateSlider.value = String(o.clipRate);
  if (sndClipRateVal) sndClipRateVal.textContent = `${o.clipRate.toFixed(2)}X`;
  if (sndClipRobotSlider) sndClipRobotSlider.value = String(o.clipRobot);
  if (sndClipRobotVal) sndClipRobotVal.textContent = `${Math.round(o.clipRobot * 100)}%`;
  if (sndClipLofiSlider) sndClipLofiSlider.value = String(o.clipLofi);
  if (sndClipLofiVal) sndClipLofiVal.textContent = `${Math.round(o.clipLofi * 100)}%`;
  if (sndClipEchoSlider) sndClipEchoSlider.value = String(o.reverb);
  if (sndClipEchoVal) sndClipEchoVal.textContent = `${Math.round(o.reverb * 100)}%`;
  if (sndClipTrimSSlider) sndClipTrimSSlider.value = String(o.clipTrimStart);
  if (sndClipTrimSVal) sndClipTrimSVal.textContent = `${Math.round(o.clipTrimStart * 100)}%`;
  if (sndClipTrimESlider) sndClipTrimESlider.value = String(o.clipTrimEnd);
  if (sndClipTrimEVal) sndClipTrimEVal.textContent = `${Math.round(o.clipTrimEnd * 100)}%`;

  renderDynamicPresets();
  renderRetroPresets();
  renderClipFxPresets();
  sndHistory.syncButtons(sndUndoBtn, sndRedoBtn);
  renderSoundStudioPreview();
}

export function initSoundStudioUI() {
  if (openSoundStudioBtn) openSoundStudioBtn.addEventListener('click', () => openSoundStudio());
  if (soundInspectorTestBtn) soundInspectorTestBtn.addEventListener('click', () => auditionEditorSound());
  if (sndUndoBtn) sndUndoBtn.addEventListener('click', () => undoSoundStudio());
  if (sndRedoBtn) sndRedoBtn.addEventListener('click', () => redoSoundStudio());
  if (closeSndStudioX) closeSndStudioX.addEventListener('click', () => closeSoundStudio());
  if (closeSndStudioBtn) closeSndStudioBtn.addEventListener('click', () => closeSoundStudio());
  if (soundStudioModal) {
    soundStudioModal.addEventListener('click', e => {
      if (e.target === soundStudioModal) closeSoundStudio();
    });
  }

  if (sndTabDynBtn) sndTabDynBtn.addEventListener('click', () => setSoundStudioTab('DYNAMIC'));
  if (sndTabRetroBtn) sndTabRetroBtn.addEventListener('click', () => setSoundStudioTab('RETRO'));
  if (sndTabClipBtn) sndTabClipBtn.addEventListener('click', () => setSoundStudioTab('CLIP'));

  if (sndPlayBtn) sndPlayBtn.addEventListener('click', () => auditionEditorSound());
  if (sndMutateBtn) sndMutateBtn.addEventListener('click', () => runSoundMutate());
  if (sndRandomBtn) sndRandomBtn.addEventListener('click', () => runSoundRandomize());

  // Dynamic Category Filter Bar
  if (sndCatBar) {
    sndCatBar.addEventListener('click', e => {
      const btn = e.target.closest('button[data-sndcat]');
      if (!btn) return;
      activeDynCat = btn.dataset.sndcat || 'ALL';
      sndCatBar.querySelectorAll('button[data-sndcat]').forEach(b => b.classList.toggle('active', b === btn));
      renderDynamicPresets();
    });
  }

  const bindSlider = (el, prop, parseFn, forceMode = null) => {
    if (!el) return;
    el.addEventListener('pointerdown', () => pushSndUndo());
    el.addEventListener('input', () => {
      if (!editor.soundOpts) editor.soundOpts = defaultSoundOpts();
      if (forceMode === 'RETRO') {
        editor.soundOpts.mode = 'RETRO';
        editor.soundOpts.preset = 'CUSTOM';
      } else if (forceMode === 'DYNAMIC') {
        editor.soundOpts.mode = 'DYNAMIC';
      } else if (forceMode === 'CLIP' && editor.soundOpts.clip) {
        editor.soundOpts.mode = 'CLIP';
      }
      editor.soundOpts[prop] = parseFn(el.value);
      if (prop === 'clipTrimStart' && editor.soundOpts.clipTrimStart >= editor.soundOpts.clipTrimEnd - 0.05) {
        editor.soundOpts.clipTrimEnd = Math.min(1, editor.soundOpts.clipTrimStart + 0.08);
      } else if (prop === 'clipTrimEnd' && editor.soundOpts.clipTrimEnd <= editor.soundOpts.clipTrimStart + 0.05) {
        editor.soundOpts.clipTrimStart = Math.max(0, editor.soundOpts.clipTrimEnd - 0.08);
      }
      updateSoundOptionsUI();
      markEditorDirty();
    });
    el.addEventListener('change', () => {
      requestAcousticWaveform();
      auditionEditorSound();
    });
  };

  // Dynamic Sliders
  bindSlider(sndDynPitchSlider, 'pitch', v => parseFloat(v), 'DYNAMIC');
  bindSlider(sndDynSpeedSlider, 'speed', v => parseFloat(v), 'DYNAMIC');
  bindSlider(sndDynTexSlider, 'texture', v => parseFloat(v), 'DYNAMIC');
  bindSlider(sndDynToneSlider, 'tone', v => parseFloat(v), 'DYNAMIC');
  bindSlider(sndDynRevSlider, 'reverb', v => parseFloat(v), 'DYNAMIC');
  bindSlider(sndDynVarSlider, 'variation', v => parseFloat(v), 'DYNAMIC');

  // Retro Sliders & Wave Buttons
  if (sndWaveBtns) {
    sndWaveBtns.addEventListener('click', e => {
      const btn = e.target.closest('button[data-wave]');
      if (!btn || editor.type !== 'SOUND') return;
      if (!editor.soundOpts) editor.soundOpts = defaultSoundOpts();
      pushSndUndo();
      editor.soundOpts.mode = 'RETRO';
      editor.soundOpts.wave = btn.dataset.wave;
      editor.soundOpts.preset = 'CUSTOM';
      updateSoundOptionsUI();
      requestAcousticWaveform();
      auditionEditorSound();
      markEditorDirty();
    });
  }
  bindSlider(sndFreqSlider, 'freq', v => parseInt(v, 10), 'RETRO');
  bindSlider(sndSlideSlider, 'slide', v => parseInt(v, 10), 'RETRO');
  bindSlider(sndDecaySlider, 'decay', v => parseFloat(v), 'RETRO');
  bindSlider(sndAttackSlider, 'attack', v => parseFloat(v), 'RETRO');
  bindSlider(sndVibSlider, 'vibratoDepth', v => parseInt(v, 10), 'RETRO');
  bindSlider(sndToneSlider, 'toneHz', v => parseInt(v, 10), 'RETRO');
  bindSlider(sndRevSlider, 'reverb', v => parseFloat(v), 'RETRO');

  if (sndArpSelect) {
    sndArpSelect.addEventListener('change', () => {
      if (!editor.soundOpts) editor.soundOpts = defaultSoundOpts();
      pushSndUndo();
      editor.soundOpts.mode = 'RETRO';
      editor.soundOpts.arp = parseFloat(sndArpSelect.value) || 1;
      editor.soundOpts.preset = 'CUSTOM';
      updateSoundOptionsUI();
      requestAcousticWaveform();
      auditionEditorSound();
      markEditorDirty();
    });
  }

  // Record / Import Audio Clip Controls
  if (sndRecBtn) sndRecBtn.addEventListener('click', () => startMicRecording());
  if (sndImportBtn && sndFileInput) {
    sndImportBtn.addEventListener('click', () => {
      sndFileInput.value = '';
      sndFileInput.click();
    });
    sndFileInput.addEventListener('change', () => {
      const f = sndFileInput.files && sndFileInput.files[0];
      if (f) handleImportedFile(f);
    });
  }
  if (sndClearClipBtn) {
    sndClearClipBtn.addEventListener('click', () => {
      if (!editor.soundOpts) return;
      pushSndUndo();
      editor.soundOpts.clip = null;
      if (editor.soundOpts.mode === 'CLIP') editor.soundOpts.mode = 'DYNAMIC';
      updateSoundOptionsUI();
      requestAcousticWaveform();
      markEditorDirty();
      SFX.playDeselect();
    });
  }
  if (sndClipDropZone) {
    sndClipDropZone.addEventListener('dragover', e => {
      e.preventDefault();
      sndClipDropZone.classList.add('drag-over');
    });
    sndClipDropZone.addEventListener('dragleave', () => sndClipDropZone.classList.remove('drag-over'));
    sndClipDropZone.addEventListener('drop', e => {
      e.preventDefault();
      sndClipDropZone.classList.remove('drag-over');
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) handleImportedFile(f);
    });
  }
  if (sndClipRevCheck) {
    sndClipRevCheck.addEventListener('change', () => {
      if (!editor.soundOpts) editor.soundOpts = defaultSoundOpts();
      pushSndUndo();
      editor.soundOpts.clipReverse = Boolean(sndClipRevCheck.checked);
      if (editor.soundOpts.clip) editor.soundOpts.mode = 'CLIP';
      updateSoundOptionsUI();
      requestAcousticWaveform();
      if (editor.soundOpts.clip) auditionEditorSound();
      markEditorDirty();
    });
  }
  bindSlider(sndClipRateSlider, 'clipRate', v => parseFloat(v), 'CLIP');
  bindSlider(sndClipRobotSlider, 'clipRobot', v => parseFloat(v), 'CLIP');
  bindSlider(sndClipLofiSlider, 'clipLofi', v => parseFloat(v), 'CLIP');
  bindSlider(sndClipEchoSlider, 'reverb', v => parseFloat(v), 'CLIP');
  bindSlider(sndClipTrimSSlider, 'clipTrimStart', v => parseFloat(v), 'CLIP');
  bindSlider(sndClipTrimESlider, 'clipTrimEnd', v => parseFloat(v), 'CLIP');

  const syncHide = val => {
    if (!editor.soundOpts) editor.soundOpts = defaultSoundOpts();
    editor.soundOpts.hideInPlay = Boolean(val);
    updateSoundOptionsUI();
    markEditorDirty();
  };
  if (soundInspectorHideCheck) soundInspectorHideCheck.addEventListener('change', () => syncHide(soundInspectorHideCheck.checked));
  if (sndHidePlayCheck) sndHidePlayCheck.addEventListener('change', () => syncHide(sndHidePlayCheck.checked));

  const syncRepeat = val => {
    if (!editor.soundOpts) editor.soundOpts = defaultSoundOpts();
    editor.soundOpts.repeatSec = clamp(parseFloat(val) || 3, 1, 20);
    updateSoundOptionsUI();
    markEditorDirty();
  };
  if (soundInspectorRepeatSelect) soundInspectorRepeatSelect.addEventListener('change', () => syncRepeat(soundInspectorRepeatSelect.value));
  if (sndRepeatSelect) sndRepeatSelect.addEventListener('change', () => syncRepeat(sndRepeatSelect.value));
}
