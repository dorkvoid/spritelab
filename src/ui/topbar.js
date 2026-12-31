import { SFX } from '../audio.js';
import { formatGravityLabel, sanitizeWorldGravity } from '../constants.js';
import {
  appRoot,
  audioAreaBgmSelect,
  audioLiveDot,
  audioMenuBtn,
  audioMenuIco,
  audioPopover,
  audioStatusText,
  audioTrackList,
  blueprintBar,
  bpClearAllBtn,
  bpExitBtn,
  bpInvBtn,
  bpNormBtn,
  bpStatsEl,
  buildMoreBtn,
  buildMoreLabel,
  buildMorePopover,
  buildOnlyGroup,
  buildPauseCorner,
  buildPauseIco,
  centerCamBtn,
  closeCreditsBtn,
  closeCreditsX,
  creditsModal,
  hideUiBtn,
  modeBuildBtn,
  modePlayBtn,
  musicMuteBtn,
  musicPlayToggleBtn,
  musicVolSlider,
  musicVolVal,
  openCreditsBtn,
  openHubBtn,
  openHubLabel,
  physGravGroup,
  physLiveCreateToggleBtn,
  physMenuBtn,
  physPopover,
  physResetBtn,
  physRulesHead,
  physTimeGroup,
  physWiresToggleBtn,
  pixoMenuBtn,
  pixoPopover,
  sfxMuteBtn,
  sfxVolSlider,
  sfxVolVal,
  showToast,
  tabRestoreChip,
  toolCaptureBtn,
  toolEraseBtn,
  toolLineBtn,
  toolLinkBtn,
  toolRectBtn,
  toolSpawnBtn,
  toolStampBtn,
  toolWireBtn,
  topWorldName,
  wireframeResetBtn,
  worldStage,
  zoomInTopBtn,
  zoomOutTopBtn,
  zoomReadoutBtn
} from '../dom.js';
import {
  camera,
  getActiveWorld,
  getEquippedWearableIds,
  getHomePersonalWorld,
  getSpriteById,
  getWorldDisplayName,
  isVisitingWorld,
  keys,
  player,
  pointer,
  runtime,
  state,
  worldHistory
} from '../state.js';
import { isHubWorld } from '../hubworld.js';
import { canEditWorldNow } from '../integrity.js';
import { emitWorldEvent, onWorldEvent } from '../events.js';
import { markWorldEdited, savePrefsNow, saveWorldsNow } from '../storage.js';
import { syncCustomSelect } from './selects.js';
import { closeChatBar } from './chat.js';
import { closeInstrumentDock } from './instrumentPlay.js';
import { closeMotionBar } from './motionBar.js';
import { notifyPixoEvent, updatePixoUI } from './pixo.js';
import { clearAllWorldWires, clearWorldHistory, countWireableNodes, deselectHeldBlock, hideDialogue, resetPhysicsRuntime, resetRuntimeWorld } from '../world.js';

/* =========================================================================
   TOPBAR, MODE SWITCHING, TRANSPORT EMBLEM, BUILD BRUSHES & TAB HIDE UI
   ========================================================================= */
const TRANSPORT_SVG = {
  pause: '<rect x="2" y="2" width="4" height="12"/><rect x="10" y="2" width="4" height="12"/><rect x="2" y="2" width="4" height="1" fill="#fff4df" opacity="0.55"/><rect x="10" y="2" width="4" height="1" fill="#fff4df" opacity="0.55"/>',
  play: '<rect x="3" y="2" width="2" height="12"/><rect x="5" y="3" width="2" height="10"/><rect x="7" y="4" width="2" height="8"/><rect x="9" y="5" width="2" height="6"/><rect x="11" y="6" width="2" height="4"/><rect x="13" y="7" width="1" height="2"/><rect x="3" y="2" width="2" height="1" fill="#fff4df" opacity="0.55"/><rect x="5" y="3" width="2" height="1" fill="#fff4df" opacity="0.45"/><rect x="7" y="4" width="2" height="1" fill="#fff4df" opacity="0.35"/>',
  undo: '<rect x="1" y="7" width="1" height="2"/><rect x="2" y="6" width="1" height="4"/><rect x="3" y="5" width="1" height="6"/><rect x="4" y="4" width="1" height="8"/><rect x="5" y="3" width="2" height="10"/><rect x="9" y="7" width="1" height="2"/><rect x="10" y="6" width="1" height="4"/><rect x="11" y="5" width="1" height="6"/><rect x="12" y="4" width="1" height="8"/><rect x="13" y="3" width="2" height="10"/><rect x="5" y="3" width="2" height="1" fill="#fff4df" opacity="0.55"/><rect x="13" y="3" width="2" height="1" fill="#fff4df" opacity="0.55"/>',
  redo: '<rect x="1" y="3" width="2" height="10"/><rect x="3" y="4" width="1" height="8"/><rect x="4" y="5" width="1" height="6"/><rect x="5" y="6" width="1" height="4"/><rect x="6" y="7" width="1" height="2"/><rect x="9" y="3" width="2" height="10"/><rect x="11" y="4" width="1" height="8"/><rect x="12" y="5" width="1" height="6"/><rect x="13" y="6" width="1" height="4"/><rect x="14" y="7" width="1" height="2"/><rect x="1" y="3" width="2" height="1" fill="#fff4df" opacity="0.55"/><rect x="9" y="3" width="2" height="1" fill="#fff4df" opacity="0.55"/>'
};

let transportTimer = null;

export function flashBuildTransportIcon(kind) {
  if (!buildPauseCorner || !buildPauseIco || state.mode !== 'BUILD') return;
  clearTimeout(transportTimer);
  const cls = kind === 'redo' ? 'mode-redo' : 'mode-undo';
  buildPauseCorner.classList.remove('mode-undo', 'mode-redo', 'mode-play', 'playing-fade');
  buildPauseIco.innerHTML = kind === 'redo' ? TRANSPORT_SVG.redo : TRANSPORT_SVG.undo;
  buildPauseCorner.dataset.transport = kind === 'redo' ? 'redo' : 'undo';
  // Force reflow so rapid consecutive Ctrl+Z / Ctrl+Y taps re-trigger the directional pulse
  void buildPauseCorner.offsetWidth;
  buildPauseCorner.classList.add('visible', cls);
  transportTimer = setTimeout(() => {
    transportTimer = null;
    if (state.mode === 'BUILD') {
      buildPauseCorner.classList.remove('mode-undo', 'mode-redo');
      buildPauseIco.innerHTML = TRANSPORT_SVG.pause;
      buildPauseCorner.dataset.transport = 'pause';
    }
  }, 480);
}

export function setMode(nextMode, persist = true) {
  if (nextMode !== 'PLAY' && nextMode !== 'BUILD') return;
  if (nextMode === 'BUILD') {
    const guard = canEditWorldNow(getActiveWorld());
    if (!guard.allowed) {
      if (persist) {
        SFX.playError();
        showToast(guard.reason || 'WORLD IS VIEW ONLY');
      }
      if (state.mode !== 'PLAY') setMode('PLAY', false);
      return;
    }
  }
  const prevMode = state.mode;
  state.mode = nextMode;
  pointer.action = null;
  pointer.ctrlKey = false;
  pointer.wireStartKey = null;
  pointer.jointStartKey = null;
  runtime.grabbedDyn = null;
  runtime.hoverDynKey = null;
  pointer.hoverMediaBadge = false;
  worldHistory.activeBatch = null;
  worldStage.classList.remove('panning', 'pan-ready', 'eyedrop-ready', 'ctrl-erase-ready', 'erasing', 'play-grab-ready', 'play-grabbing', 'play-media-ready');
  worldStage.classList.toggle('build-mode', nextMode === 'BUILD');
  syncWorldToolCursorClass();

  modePlayBtn.classList.toggle('active', nextMode === 'PLAY');
  modeBuildBtn.classList.toggle('active', nextMode === 'BUILD');
  if (buildPauseCorner && buildPauseIco) {
    clearTimeout(transportTimer);
    transportTimer = null;
    buildPauseCorner.classList.remove('mode-undo', 'mode-redo', 'mode-play', 'playing-fade');
    if (nextMode === 'BUILD') {
      buildPauseIco.innerHTML = TRANSPORT_SVG.pause;
      buildPauseCorner.dataset.transport = 'pause';
      buildPauseCorner.classList.add('visible');
    } else if (prevMode === 'BUILD') {
      // Morph Pause -> Play and fade away smoothly in place without shrinking
      buildPauseCorner.classList.remove('visible');
      buildPauseIco.innerHTML = TRANSPORT_SVG.play;
      buildPauseCorner.dataset.transport = 'play';
      void buildPauseCorner.offsetWidth;
      buildPauseCorner.classList.add('mode-play', 'playing-fade');
      transportTimer = setTimeout(() => {
        transportTimer = null;
        if (state.mode === 'PLAY') {
          buildPauseCorner.classList.remove('mode-play', 'playing-fade');
          buildPauseCorner.dataset.transport = '';
        }
      }, 640);
    } else {
      buildPauseCorner.classList.remove('visible');
      buildPauseCorner.dataset.transport = '';
    }
  }
  buildOnlyGroup.classList.toggle('visible', nextMode === 'BUILD');
  if (nextMode !== 'BUILD' && buildMorePopover) {
    buildMorePopover.classList.remove('open');
  }

  syncWorldToolCursorClass();
  updateBlueprintUI();

  if (nextMode === 'BUILD') {
    keys.run = false;
    player.running = false;
    hideDialogue();
    closeChatBar(true);
    closeInstrumentDock(true);
    closeMotionBar(true);
    resetRuntimeWorld(getActiveWorld(), { sameWorld: true, keepMedia: true });
    notifyPixoEvent('build');
  } else {
    if (state.selectedSpriteId) {
      // Cleanly put away any held brush when entering PLAY mode
      deselectHeldBlock(pointer.inWorld);
    }
    if (state.selectedStructureId) {
      state.selectedStructureId = null;
      state.structureFlipX = false;
    }
    if (state.selectedTilesetId) {
      state.selectedTilesetId = null;
      state.selectedTilesetSlot = -1;
    }
    syncWorldToolCursorClass();
    notifyPixoEvent('play');
  }

  if (persist) {
    if (prevMode !== nextMode) SFX.playModeSwitch(nextMode);
    savePrefsNow();
  }
  emitWorldEvent('pocket:sync');
}

export function syncWorldToolCursorClass() {
  worldStage.classList.remove('btool-stamp', 'btool-rect', 'btool-line', 'btool-erase', 'btool-spawn', 'btool-wire', 'btool-link', 'btool-capture', 'play-holding');
  const cls = {
    STAMP: 'btool-stamp',
    RECT: 'btool-rect',
    LINE: 'btool-line',
    ERASE: 'btool-erase',
    SPAWN: 'btool-spawn',
    WIRE: 'btool-wire',
    LINK: 'btool-link',
    CAPTURE: 'btool-capture'
  }[state.buildTool] || 'btool-stamp';
  worldStage.classList.add(cls);
  if (state.mode === 'PLAY' && (state.selectedSpriteId || state.selectedStructureId || state.selectedTilesetId)) {
    worldStage.classList.add('play-holding');
  }
}

export function updateBlueprintUI() {
  const inBp = state.mode === 'BUILD' && state.buildTool === 'WIRE';
  worldStage.classList.toggle('blueprint-mode', inBp);
  if (blueprintBar) blueprintBar.classList.toggle('open', inBp);
  if (bpNormBtn) bpNormBtn.classList.toggle('active', !state.wireInvertMode);
  if (bpInvBtn) bpInvBtn.classList.toggle('active', Boolean(state.wireInvertMode));
  if (!inBp && bpClearAllBtn && bpClearAllBtn.dataset.armed === '1') {
    bpClearAllBtn.dataset.armed = '';
    bpClearAllBtn.classList.remove('danger-confirm');
    bpClearAllBtn.textContent = 'Clear';
  }
  if (inBp && bpStatsEl) {
    const w = getActiveWorld();
    const wireCount = (w && Array.isArray(w.wires)) ? w.wires.length : 0;
    const nodeCount = countWireableNodes(w);
    bpStatsEl.textContent = `${wireCount} wire${wireCount === 1 ? '' : 's'} | ${nodeCount} node${nodeCount === 1 ? '' : 's'}`;
  }
}

export function setBuildTool(tool) {
  const prevTool = state.buildTool;
  state.buildTool = tool;
  pointer.wireStartKey = null;
  pointer.wirePickKey = null;
  pointer.hoverWireIdx = -1;
  pointer.jointStartKey = null;
  const map = {
    STAMP: toolStampBtn,
    RECT: toolRectBtn,
    LINE: toolLineBtn,
    ERASE: toolEraseBtn,
    SPAWN: toolSpawnBtn,
    WIRE: toolWireBtn,
    LINK: toolLinkBtn,
    CAPTURE: toolCaptureBtn
  };
  for (const [k, btn] of Object.entries(map)) {
    if (btn) btn.classList.toggle('active', k === tool);
  }
  const extraLabels = { SPAWN: 'SPAWN', WIRE: 'WIRES', LINK: 'LINKS', CAPTURE: 'CAPTURE' };
  const isExtra = Boolean(extraLabels[tool]);
  if (buildMoreBtn) buildMoreBtn.classList.toggle('active', isExtra);
  if (buildMoreLabel) buildMoreLabel.textContent = isExtra ? extraLabels[tool] : 'MORE';
  if (buildMorePopover) buildMorePopover.classList.remove('open');
  syncWorldToolCursorClass();
  updateBlueprintUI();
  if (tool === 'WIRE' && prevTool !== 'WIRE') {
    SFX.playMenuSwipe(false);
  } else if (prevTool === 'WIRE' && tool !== 'WIRE') {
    SFX.playMenuSwipe(true);
  }
}

export function positionTopbarPopover(popoverEl, anchorEl, align = 'right') {
  if (!popoverEl) return;
  const margin = 8;
  const vw = window.innerWidth || document.documentElement.clientWidth || 1024;
  const vh = window.innerHeight || document.documentElement.clientHeight || 720;
  const rect = anchorEl ? anchorEl.getBoundingClientRect() : null;
  const popW = Math.min(popoverEl.offsetWidth || 320, Math.max(180, vw - margin * 2));
  const rawLeft = rect
    ? (align === 'left' ? rect.left : rect.right - popW)
    : (vw - popW - margin);
  const clampedLeft = Math.max(margin, Math.min(vw - popW - margin, Math.round(rawLeft)));
  const top = rect && rect.bottom > 0 ? Math.round(rect.bottom + 6) : 48;
  popoverEl.style.left = `${clampedLeft}px`;
  popoverEl.style.right = 'auto';
  popoverEl.style.top = `${top}px`;
  popoverEl.style.maxHeight = `${Math.max(140, vh - top - margin)}px`;
}

function repositionOpenTopbarPopovers() {
  if (audioPopover && audioPopover.classList.contains('open')) {
    positionTopbarPopover(audioPopover, audioMenuBtn, 'right');
  }
  if (physPopover && physPopover.classList.contains('open')) {
    positionTopbarPopover(physPopover, physMenuBtn, 'right');
  }
  if (buildMorePopover && buildMorePopover.classList.contains('open')) {
    positionTopbarPopover(buildMorePopover, buildMoreBtn, 'left');
  }
  if (pixoPopover && pixoPopover.classList.contains('open')) {
    positionTopbarPopover(pixoPopover, pixoMenuBtn, 'right');
  }
}

function blurActiveInside(el) {
  if (el && document.activeElement && el.contains(document.activeElement) && typeof document.activeElement.blur === 'function') {
    document.activeElement.blur();
  }
}

export function closeTopbarPopovers() {
  const anyOpen =
    audioPopover.classList.contains('open') ||
    Boolean(physPopover && physPopover.classList.contains('open')) ||
    Boolean(buildMorePopover && buildMorePopover.classList.contains('open')) ||
    Boolean(pixoPopover && pixoPopover.classList.contains('open'));
  blurActiveInside(audioPopover);
  blurActiveInside(physPopover);
  blurActiveInside(buildMorePopover);
  blurActiveInside(pixoPopover);
  audioPopover.classList.remove('open');
  if (physPopover) physPopover.classList.remove('open');
  if (buildMorePopover) buildMorePopover.classList.remove('open');
  if (pixoPopover) pixoPopover.classList.remove('open');
  if (anyOpen) {
    updateAudioUI();
    updatePhysUI();
    updatePixoUI();
  }
  return anyOpen;
}

let menusRestoreCanvasTimer = null;

export function toggleMenusHidden() {
  state.menusHidden = !state.menusHidden;
  clearTimeout(menusRestoreCanvasTimer);
  menusRestoreCanvasTimer = null;
  if (state.menusHidden) {
    appRoot.classList.remove('canvas-full');
    appRoot.classList.add('menus-hidden');
    closeTopbarPopovers();
    closeChatBar(true);
    closeMotionBar(true);
    emitWorldEvent('ui:menus-toggled', { hidden: true });
  } else {
    // Keep canvas full-width while sidebar slides smoothly back in (210ms), then trim canvas cleanly behind sidebar
    appRoot.classList.add('canvas-full');
    appRoot.classList.remove('menus-hidden');
    menusRestoreCanvasTimer = setTimeout(() => {
      menusRestoreCanvasTimer = null;
      appRoot.classList.remove('canvas-full');
      emitWorldEvent('ui:menus-toggled', { hidden: false });
    }, 220);
  }
  SFX.playMenuSwipe(state.menusHidden);
  notifyPixoEvent('tab');
  savePrefsNow();
}

let lastAudioMutedIcon = null;
let lastAreaBgmSig = '';

export function updateAudioUI() {
  const c = SFX.cfg;
  const sfxPct = Math.round(c.sfxVol * 100);
  const musPct = Math.round(c.musicVol * 100);
  sfxVolSlider.value = String(sfxPct);
  sfxVolVal.textContent = c.sfxMuted ? 'OFF' : `${sfxPct}%`;
  musicVolSlider.value = String(musPct);
  musicVolVal.textContent = (c.musicMuted || !c.musicEnabled) ? 'OFF' : `${musPct}%`;

  sfxMuteBtn.classList.toggle('active', !c.sfxMuted && c.sfxVol > 0);
  musicMuteBtn.classList.toggle('active', c.musicEnabled && !c.musicMuted && c.musicVol > 0);
  musicPlayToggleBtn.textContent = c.musicEnabled ? 'Pause' : 'Play';
  musicPlayToggleBtn.classList.toggle('active', c.musicEnabled);

  if (audioTrackList) {
    audioTrackList.querySelectorAll('button[data-track]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.track === c.trackId);
    });
  }

  const st = SFX.getStatus();
  if (audioLiveDot) audioLiveDot.classList.toggle('playing', st.playing);
  if (audioStatusText) audioStatusText.textContent = st.text;

  const allMuted = (c.sfxMuted || c.sfxVol <= 0) && (!c.musicEnabled || c.musicMuted || c.musicVol <= 0);
  audioMenuBtn.classList.toggle('active', audioPopover.classList.contains('open'));
  if (lastAudioMutedIcon !== allMuted) {
    lastAudioMutedIcon = allMuted;
    audioMenuIco.innerHTML = allMuted
      ? '<rect x="1" y="4" width="2" height="4"/><rect x="3" y="3" width="2" height="6"/><rect x="5" y="2" width="1" height="8"/><rect x="8" y="4" width="1" height="1"/><rect x="10" y="4" width="1" height="1"/><rect x="9" y="5" width="1" height="2"/><rect x="8" y="7" width="1" height="1"/><rect x="10" y="7" width="1" height="1"/>'
      : '<rect x="1" y="4" width="2" height="4"/><rect x="3" y="3" width="2" height="6"/><rect x="5" y="2" width="1" height="8"/><rect x="8" y="4" width="1" height="4"/><rect x="10" y="3" width="1" height="6"/>';
  }
  syncAudioAreaBgmSelect();
}

export function syncAudioAreaBgmSelect() {
  if (!audioAreaBgmSelect) return;
  const world = getActiveWorld();
  const musicSprites = state.sprites.filter(sp => sp && sp.type === 'MUSIC');
  const activeBgmSp = (world && world.bgmSpriteId) ? getSpriteById(world.bgmSpriteId) : null;
  const isBuiltinBgm = Boolean(activeBgmSp && activeBgmSp.type === 'MUSIC' && !musicSprites.some(m => m.id === activeBgmSp.id));
  const desiredVal = (activeBgmSp && activeBgmSp.type === 'MUSIC') ? activeBgmSp.id : '';
  let sig = `${desiredVal}|${isBuiltinBgm ? (activeBgmSp.id + ':' + activeBgmSp.name) : ''}|`;
  for (let i = 0; i < musicSprites.length; i++) {
    sig += `${musicSprites[i].id}:${musicSprites[i].name};`;
  }
  if (sig === lastAreaBgmSig) return;
  lastAreaBgmSig = sig;
  audioAreaBgmSelect.innerHTML = '';
  const defOpt = document.createElement('option');
  defOpt.value = '';
  defOpt.textContent = 'Default Ambient';
  audioAreaBgmSelect.appendChild(defOpt);
  if (isBuiltinBgm) {
    const bOpt = document.createElement('option');
    bOpt.value = activeBgmSp.id;
    bOpt.textContent = `♪ ${activeBgmSp.name}`;
    audioAreaBgmSelect.appendChild(bOpt);
  }
  for (let i = 0; i < musicSprites.length; i++) {
    const m = musicSprites[i];
    const opt = document.createElement('option');
    opt.value = m.id;
    opt.textContent = `♪ ${m.name}`;
    audioAreaBgmSelect.appendChild(opt);
  }
  audioAreaBgmSelect.value = desiredVal;
  syncCustomSelect(audioAreaBgmSelect);
}

export function initAudioUI() {
  audioMenuBtn.addEventListener('click', e => {
    e.stopPropagation();
    SFX.unlock();
    const wasOpen = audioPopover.classList.contains('open');
    closeTopbarPopovers();
    if (!wasOpen) {
      positionTopbarPopover(audioPopover, audioMenuBtn, 'right');
      audioPopover.classList.add('open');
      updateAudioUI();
    }
  });

  document.addEventListener('pointerdown', e => {
    SFX.unlock();
    const inSelectMenu = Boolean(e.target && e.target.closest && e.target.closest('.px-select-menu'));
    if (!inSelectMenu && audioPopover.classList.contains('open') && !audioPopover.contains(e.target) && !audioMenuBtn.contains(e.target)) {
      audioPopover.classList.remove('open');
      updateAudioUI();
    }
    if (!inSelectMenu && physPopover && physPopover.classList.contains('open') && !physPopover.contains(e.target) && (!physMenuBtn || !physMenuBtn.contains(e.target))) {
      physPopover.classList.remove('open');
      updatePhysUI();
    }
    if (!inSelectMenu && buildMorePopover && buildMorePopover.classList.contains('open') && !buildMorePopover.contains(e.target) && (!buildMoreBtn || !buildMoreBtn.contains(e.target))) {
      buildMorePopover.classList.remove('open');
    }
  });

  // Global studio tactile click sound for UI buttons & interactive controls
  document.addEventListener('click', e => {
    const target = e.target && e.target.closest
      ? e.target.closest('button, .cel-item, .world-row')
      : null;
    if (!target) return;
    if (
      target.id === 'saveSpriteBtn' ||
      target.id === 'saveCopySpriteBtn' ||
      target.id === 'modePlayBtn' ||
      target.id === 'modeBuildBtn' ||
      target.id === 'hideUiBtn' ||
      target.id === 'tabRestoreChip' ||
      target.id === 'pixoAvatarBtn' ||
      target.id === 'welcomePlayBtn' ||
      target.id === 'tabCreationsBtn' ||
      target.id === 'tabBuildsBtn' ||
      target.id === 'tabCollectionBtn' ||
      target.id === 'closeProfileX' ||
      target.classList.contains('cel-locked') ||
      target.classList.contains('disabled-soft') ||
      Boolean(target.closest('.ed-stepper.locked'))
    ) return;
    if (target.classList.contains('primary') || target.classList.contains('ed-save-btn')) {
      SFX.playButton('primary');
    } else if (target.classList.contains('pal-swatch') || target.classList.contains('cel-item') || target.classList.contains('ed-step-btn')) {
      SFX.playButton('soft');
    } else {
      SFX.playButton('default');
    }
  });

  sfxMuteBtn.addEventListener('click', () => {
    SFX.toggleSfxMute();
    savePrefsNow();
  });

  musicMuteBtn.addEventListener('click', () => {
    SFX.toggleMusicMute();
    savePrefsNow();
  });

  musicPlayToggleBtn.addEventListener('click', () => {
    SFX.toggleMusicEnabled();
    savePrefsNow();
  });

  sfxVolSlider.addEventListener('input', () => {
    SFX.setSfxVol(parseInt(sfxVolSlider.value, 10) / 100);
    savePrefsNow();
  });

  musicVolSlider.addEventListener('input', () => {
    SFX.setMusicVol(parseInt(musicVolSlider.value, 10) / 100);
    savePrefsNow();
  });

  if (audioTrackList) {
    audioTrackList.addEventListener('click', e => {
      const btn = e.target.closest('button[data-track]');
      if (!btn) return;
      SFX.setTrack(btn.dataset.track);
      savePrefsNow();
    });
  }

  if (audioAreaBgmSelect) {
    audioAreaBgmSelect.addEventListener('change', () => {
      const world = getActiveWorld();
      if (!world) return;
      if (isHubWorld(world) || isVisitingWorld(world)) {
        SFX.playError();
        showToast(isHubWorld(world) ? 'HUB MUSIC IS PROTECTED' : 'VISITED WORLD MUSIC IS PROTECTED');
        syncAudioAreaBgmSelect();
        return;
      }
      const val = audioAreaBgmSelect.value || null;
      world.bgmSpriteId = val;
      markWorldEdited(world);
      saveWorldsNow(true);
      emitWorldEvent('world:meta-changed', { kind: 'bgm', bgmSpriteId: val });
      const curId = SFX.getCustomMusicId();
      if (curId && curId.startsWith('__area_bgm_')) SFX.stopCustomMusic();
    });
  }

  onWorldEvent('world:bgm-changed', () => syncAudioAreaBgmSelect());
  onWorldEvent('world:changed', () => syncAudioAreaBgmSelect());

  updateAudioUI();
}

export function updateTopUI() {
  const world = getActiveWorld();
  const inHub = isHubWorld(world);
  const inVisiting = isVisitingWorld(world);
  const showHome = inHub || inVisiting;
  topWorldName.textContent = getWorldDisplayName(world);
  if (openHubBtn) {
    openHubBtn.style.display = showHome ? '' : 'none';
    openHubBtn.classList.toggle('active', showHome);
    openHubBtn.dataset.tip = 'Return Home';
  }
  if (openHubLabel) {
    openHubLabel.textContent = 'HOME';
  }
  const editGuard = canEditWorldNow(world);
  if (modeBuildBtn) {
    modeBuildBtn.classList.toggle('is-locked', !editGuard.allowed);
    modeBuildBtn.dataset.tip = editGuard.allowed
      ? 'Build Mode (B) — edit tiles, wires, and joints'
      : (editGuard.reason || 'View Only — building is locked in this world');
  }
  if (state.mode === 'BUILD' && !editGuard.allowed) {
    setMode('PLAY', false);
  }
  syncAudioAreaBgmSelect();
  updatePhysUI();
  const hasGear = Boolean(
    state.equippedBodyId ||
    state.activeMotionId ||
    getEquippedWearableIds().length > 0 ||
    state.equippedHoldableId ||
    state.equippedDynamicId
  );
  wireframeResetBtn.classList.toggle('visible', hasGear);
  emitWorldEvent('pocket:sync');
}

export function updatePhysUI() {
  const world = getActiveWorld();
  const inHub = isHubWorld(world);
  const inVisiting = isVisitingWorld(world);
  const canEditWorldRules = Boolean(world && !inHub && !inVisiting);
  const worldGrav = sanitizeWorldGravity(world && world.gravityScale);
  state.gravityScale = worldGrav;
  if (!canEditWorldRules) state.timeScale = 1.0;

  if (physRulesHead) {
    physRulesHead.textContent = inHub
      ? 'HUB RULES · LOCKED'
      : (inVisiting ? 'WORLD RULES · OWNER ONLY' : 'WORLD SETTINGS');
  }
  if (physTimeGroup) {
    physTimeGroup.classList.toggle('is-locked', !canEditWorldRules);
    physTimeGroup.querySelectorAll('button[data-timescale]').forEach(btn => {
      const v = parseFloat(btn.dataset.timescale);
      btn.disabled = !canEditWorldRules;
      btn.classList.toggle('active', Math.abs(v - (state.timeScale || 1)) < 0.02);
    });
  }
  if (physGravGroup) {
    physGravGroup.classList.toggle('is-locked', !canEditWorldRules);
    physGravGroup.querySelectorAll('button[data-grav]').forEach(btn => {
      const v = parseFloat(btn.dataset.grav);
      btn.disabled = !canEditWorldRules;
      btn.classList.toggle('active', Math.abs(v - worldGrav) < 0.02);
    });
  }
  if (physResetBtn) {
    physResetBtn.disabled = !canEditWorldRules;
  }
  if (physWiresToggleBtn) {
    physWiresToggleBtn.classList.toggle('active', Boolean(state.showWiresInPlay));
    physWiresToggleBtn.textContent = state.showWiresInPlay ? 'ON' : 'OFF';
  }
  if (physLiveCreateToggleBtn) {
    const liveOn = state.showLiveCreateView !== false && state.shareLiveCreate !== false;
    physLiveCreateToggleBtn.classList.toggle('active', liveOn);
    physLiveCreateToggleBtn.textContent = liveOn ? 'ON' : 'OFF';
  }
  if (physMenuBtn && physPopover) {
    const modActive = Math.abs((state.timeScale || 1) - 1) > 0.02 || Math.abs(worldGrav - 1) > 0.02;
    physMenuBtn.classList.toggle('active', physPopover.classList.contains('open') || modActive);
  }
}

export function openCreditsModal() {
  if (!creditsModal) return;
  closeTopbarPopovers();
  const body = creditsModal.querySelector('.credits-body');
  if (body) body.scrollTop = 0;
  creditsModal.classList.add('open');
}

export function closeCreditsModal() {
  if (!creditsModal || !creditsModal.classList.contains('open')) return;
  creditsModal.classList.remove('open');
}

export function initTopbarUI() {
  modePlayBtn.addEventListener('click', () => setMode('PLAY'));
  modeBuildBtn.addEventListener('click', () => setMode('BUILD'));
  if (openHubBtn) {
    openHubBtn.addEventListener('click', () => {
      closeTopbarPopovers();
      const cur = getActiveWorld();
      if (isHubWorld(cur) || isVisitingWorld(cur)) {
        const home = getHomePersonalWorld();
        if (home) {
          emitWorldEvent('world:warp-request', {
            worldId: home.id
          });
        }
      }
    });
  }
  onWorldEvent('cloud:status', () => updateTopUI());
  onWorldEvent('room:edit-access-changed', payload => {
    const guard = canEditWorldNow(getActiveWorld());
    if (state.mode === 'BUILD' && !guard.allowed) {
      clearWorldHistory();
      setMode('PLAY', false);
      if (payload && payload.toast) {
        showToast(payload.toast);
      }
    } else if (payload && payload.toast && !guard.allowed) {
      showToast(payload.toast);
    }
    updateTopUI();
  });
  toolStampBtn.addEventListener('click', () => setBuildTool('STAMP'));
  toolRectBtn.addEventListener('click', () => setBuildTool('RECT'));
  toolLineBtn.addEventListener('click', () => setBuildTool('LINE'));
  toolEraseBtn.addEventListener('click', () => setBuildTool('ERASE'));
  toolSpawnBtn.addEventListener('click', () => setBuildTool('SPAWN'));
  if (toolWireBtn) {
    toolWireBtn.addEventListener('click', () => {
      // Clicking WIRE again toggles cleanly back out of Blueprint mode!
      setBuildTool(state.buildTool === 'WIRE' ? 'STAMP' : 'WIRE');
    });
  }
  if (toolLinkBtn) toolLinkBtn.addEventListener('click', () => setBuildTool('LINK'));
  if (toolCaptureBtn) toolCaptureBtn.addEventListener('click', () => setBuildTool('CAPTURE'));

  if (bpNormBtn) {
    bpNormBtn.addEventListener('click', () => {
      state.wireInvertMode = false;
      updateBlueprintUI();
    });
  }
  if (bpInvBtn) {
    bpInvBtn.addEventListener('click', () => {
      state.wireInvertMode = true;
      updateBlueprintUI();
    });
  }
  if (bpExitBtn) {
    bpExitBtn.addEventListener('click', () => setBuildTool('STAMP'));
  }
  if (bpClearAllBtn) {
    bpClearAllBtn.addEventListener('click', () => {
      const w = getActiveWorld();
      if (!w || !Array.isArray(w.wires) || w.wires.length === 0) {
        SFX.playError();
        showToast('NO WIRES TO CLEAR');
        return;
      }
      if (bpClearAllBtn.dataset.armed === '1') {
        bpClearAllBtn.dataset.armed = '';
        bpClearAllBtn.classList.remove('danger-confirm');
        bpClearAllBtn.textContent = 'CLEAR';
        clearAllWorldWires(w);
        updateBlueprintUI();
      } else {
        bpClearAllBtn.dataset.armed = '1';
        bpClearAllBtn.classList.add('danger-confirm');
        bpClearAllBtn.textContent = 'CLEAR?';
        setTimeout(() => {
          if (bpClearAllBtn.isConnected && bpClearAllBtn.dataset.armed === '1') {
            bpClearAllBtn.dataset.armed = '';
            bpClearAllBtn.classList.remove('danger-confirm');
            bpClearAllBtn.textContent = 'CLEAR';
          }
        }, 2200);
      }
    });
  }

  if (physMenuBtn && physPopover) {
    physMenuBtn.addEventListener('click', e => {
      e.stopPropagation();
      const wasOpen = physPopover.classList.contains('open');
      closeTopbarPopovers();
      if (!wasOpen) {
        positionTopbarPopover(physPopover, physMenuBtn, 'right');
        physPopover.classList.add('open');
        updatePhysUI();
      }
    });
  }

  if (buildMoreBtn && buildMorePopover) {
    buildMoreBtn.addEventListener('click', e => {
      e.stopPropagation();
      const wasOpen = buildMorePopover.classList.contains('open');
      closeTopbarPopovers();
      if (!wasOpen) {
        positionTopbarPopover(buildMorePopover, buildMoreBtn, 'left');
        buildMorePopover.classList.add('open');
      }
    });
  }

  window.addEventListener('resize', repositionOpenTopbarPopovers);

  if (zoomOutTopBtn) {
    zoomOutTopBtn.addEventListener('click', () => {
      camera.targetZoom = Math.max(1.0, Math.round((camera.targetZoom - 0.5) * 10) / 10);
      notifyPixoEvent('zoom');
      savePrefsNow();
    });
  }

  if (zoomInTopBtn) {
    zoomInTopBtn.addEventListener('click', () => {
      camera.targetZoom = Math.min(5.0, Math.round((camera.targetZoom + 0.5) * 10) / 10);
      notifyPixoEvent('zoom');
      savePrefsNow();
    });
  }

  if (physTimeGroup) {
    physTimeGroup.addEventListener('click', e => {
      const btn = e.target.closest('button[data-timescale]');
      if (!btn || btn.disabled) return;
      const world = getActiveWorld();
      if (!world || isHubWorld(world) || isVisitingWorld(world)) {
        SFX.playError();
        return;
      }
      state.timeScale = parseFloat(btn.dataset.timescale) || 1;
      updatePhysUI();
    });
  }

  if (physGravGroup) {
    physGravGroup.addEventListener('click', e => {
      const btn = e.target.closest('button[data-grav]');
      if (!btn || btn.disabled) return;
      const world = getActiveWorld();
      if (!world || isHubWorld(world) || isVisitingWorld(world)) {
        SFX.playError();
        showToast('ONLY THE WORLD OWNER CAN CHANGE GRAVITY');
        return;
      }
      const nextG = sanitizeWorldGravity(parseFloat(btn.dataset.grav));
      const changed = Math.abs(sanitizeWorldGravity(world.gravityScale) - nextG) > 0.001;
      world.gravityScale = nextG;
      markWorldEdited(world);
      state.gravityScale = nextG;
      saveWorldsNow(true);
      emitWorldEvent('world:rules-changed', { worldId: world.id, gravityScale: nextG });
      updatePhysUI();
      if (changed) showToast(`WORLD GRAVITY: ${formatGravityLabel(nextG)}`);
    });
  }

  if (physWiresToggleBtn) {
    physWiresToggleBtn.addEventListener('click', () => {
      state.showWiresInPlay = !state.showWiresInPlay;
      savePrefsNow();
      updatePhysUI();
    });
  }

  if (physLiveCreateToggleBtn) {
    physLiveCreateToggleBtn.addEventListener('click', () => {
      const next = !(state.showLiveCreateView !== false && state.shareLiveCreate !== false);
      state.showLiveCreateView = next;
      state.shareLiveCreate = next;
      savePrefsNow();
      updatePhysUI();
      emitWorldEvent('prefs:live-create-changed', {
        source: 'topbar',
        showChanged: true,
        shareChanged: true,
        showLiveCreateView: next,
        shareLiveCreate: next
      });
    });
  }

  onWorldEvent('prefs:live-create-changed', () => {
    updatePhysUI();
  });

  if (physResetBtn) {
    physResetBtn.addEventListener('click', () => {
      const world = getActiveWorld();
      if (!world || isHubWorld(world) || isVisitingWorld(world)) {
        SFX.playError();
        return;
      }
      resetPhysicsRuntime(world);
      if (physPopover) physPopover.classList.remove('open');
      updatePhysUI();
    });
  }

  centerCamBtn.addEventListener('click', () => {
    camera.buildRecenter = true;
    if (buildMorePopover) buildMorePopover.classList.remove('open');
  });

  zoomReadoutBtn.addEventListener('click', () => {
    camera.targetZoom = 3.0;
    notifyPixoEvent('zoom');
    savePrefsNow();
  });

  hideUiBtn.addEventListener('click', toggleMenusHidden);
  tabRestoreChip.addEventListener('click', toggleMenusHidden);

  if (openCreditsBtn) {
    openCreditsBtn.addEventListener('click', () => {
      openCreditsModal();
    });
  }
  if (closeCreditsX) closeCreditsX.addEventListener('click', closeCreditsModal);
  if (closeCreditsBtn) closeCreditsBtn.addEventListener('click', closeCreditsModal);
  if (creditsModal) {
    creditsModal.addEventListener('mousedown', e => {
      if (e.target === creditsModal) closeCreditsModal();
    });
  }

  syncWorldToolCursorClass();
  updatePhysUI();
}
