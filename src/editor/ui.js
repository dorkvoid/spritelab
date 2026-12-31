import { SFX } from '../audio.js';
import {
  BASE_PALETTE,
  BIG_THING_MAX_HOURS,
  BODY_STATES,
  defaultThingOpts,
  getTypeDef,
  inferPoseActionFromName,
  inferSurfaceSoundFromName,
  LIGHT_GLOW_SIZE,
  sanitizeSoundOpts,
  supportsPoseAction,
  supportsSurfaceSound,
  TILE,
  TYPE_DEFS
} from '../constants.js';
import {
  actAutoResetCheck,
  actChanceSelect,
  actChangeSolidSelect,
  actDelaySelect,
  actDurationSelect,
  actIntervalSelect,
  actMaxSpawnSelect,
  actRangeSelect,
  actSpawnSpriteSelect,
  actSwitchModeSelect,
  actTargetCountSelect,
  addFrameBtn,
  addSwatchBtn,
  alphaBarWrap,
  backSmartFillCheck,
  bigClimbableCheck,
  bigFxSelect,
  bigGiveItemSelect,
  bigIntervalInput,
  bigIntervalUnitSelect,
  bigPlacementSelect,
  bigRepeatCheck,
  bigStartPointSelect,
  bodyCelModeOverlayBtn,
  bodyCelModeReplaceBtn,
  bodyCelModeSyncBtn,
  bodyCopyStandBtn,
  bodyMatchStandBtn,
  bodyStateTabs,
  brushShapeBtn,
  brushSizeBtn,
  camHidePlayCheck,
  camHoldSelect,
  camLetterboxCheck,
  camOffXInput,
  camOffYInput,
  camRangeSelect,
  camTrackSelect,
  camTransInSelect,
  camTransOutSelect,
  camZoneSelect,
  camZoomSelect,
  cancelSpriteBtn,
  changingThrowIntervalSelect,
  changingThrowItemSelect,
  changingTouchSoundSelect,
  clearFrameBtn,
  closeEditorX,
  closeTypePickerX,
  closeViewableBtn,
  closeViewableX,
  delFrameBtn,
  deselectBtn,
  dialogueBox,
  discardDraftBtn,
  dismissStripBtn,
  dupFrameBtn,
  bodyGhostBtn,
  edGridBtn,
  edLiveViewBtn,
  edRightsBtn,
  editorCustomTextInput,
  portalDestQuickSelect,
  editorModal,
  editorStageScroll,
  editorSubTypeSelect,
  editorTypeBtn,
  edZoomFitBtn,
  edZoomInBtn,
  edZoomOutBtn,
  envIntensitySelect,
  envWindDirSelect,
  envWindStrengthSelect,
  exportGifBtn,
  exportPngBtn,
  exportSheetBtn,
  farbackLayerOverCheck,
  farbackMiniWrap,
  fitPasteCheck,
  fitStripBtn,
  removeBgPasteCheck,
  flipHBtn,
  sceneryModal,
  flipVBtn,
  fpsDecBtn,
  fpsIncBtn,
  harmEmergeDirSelect,
  harmInFrontCheck,
  harmKnockbackCheck,
  harmMoveAxisSelect,
  harmSolidCheck,
  harmSpeedSelect,
  harmStrengthSelect,
  holderAddItemBtn,
  holderAddItemSelect,
  holderAllowTakeCheck,
  holderShowFloatCheck,
  hexInput,
  hueBarWrap,
  lightFillModeSelect,
  lightGlowBehaviorSelect,
  lightGlowStyleSelect,
  lightPulsatingCheck,
  lightSurroundSelect,
  lightThickCheck,
  liquidBreathableCheck,
  liquidHazardSelect,
  liquidOpacitySlider,
  liquidThickCheck,
  mirrorXBtn,
  motionAllowMoveCheck,
  motionCelTabs,
  motionEquipAnimCheck,
  motionFrameSpeedSelect,
  motionTimeSelect,
  motionFxAmountSelect,
  motionFxAtOnceCheck,
  motionFxBehindBodyCheck,
  motionFxBrightCheck,
  motionFxDelayedStartCheck,
  motionFxDirSelect,
  motionFxFadeInCheck,
  motionFxInvisibleCheck,
  motionFxLifetimeSelect,
  motionFxLightweightCheck,
  motionFxNonFlippingCheck,
  motionFxRandomPosCheck,
  motionFxRotatesCheck,
  motionFxSpeedSelect,
  motionFxStyleSelect,
  motionFxZigZagCheck,
  motionKeywordsInput,
  motionReplacesBodyCheck,
  motionSoftAppearCheck,
  motionSoundSelect,
  motionSoundTestBtn,
  motionSpokenCheck,
  motionStopsCheck,
  nextFrameBtn,
  onionBtn,
  openCreateBtn,
  openFarbackStudioBtn,
  openPngBtn,
  pasteBtn,
  playAnimBtn,
  pngFileInput,
  poseActionSelect,
  behindPlayerCheck,
  prevFrameBtn,
  previewCanvas,
  previewTile1Btn,
  previewTile3Btn,
  redoBtn,
  resetPaletteBtn,
  resumeDraftBtn,
  rotAlgoFastBtn,
  rotAlgoRotSpriteBtn,
  rotateBtn,
  rotResetBtn,
  rotStepM15Btn,
  rotStepM90Btn,
  rotStepP15Btn,
  rotStepP90Btn,
  saveCopySpriteBtn,
  saveSpriteBtn,
  selRotApplyBtn,
  selRotCancelBtn,
  selRotSlider,
  selScaleResetBtn,
  setFirstPaletteBtn,
  shapeFillBtn,
  showToast,
  sizeDecBtn,
  sizeDecBtn2,
  sizeIncBtn,
  sizeIncBtn2,
  sizeValInput,
  sizeValInput2,
  sliceStripBtn,
  spriteNameInput,
  stripBar,
  stripFrameWidthInput,
  stripInfo,
  surfaceSoundSelect,
  svPickerWrap,
  symAxisD1Btn,
  symAxisD2Btn,
  symAxisHBtn,
  symAxisVBtn,
  symCenterBtn,
  symOffBtn,
  symXDecBtn,
  symXIncBtn,
  symYDecBtn,
  symYIncBtn,
  testChangingSoundBtn,
  testSurfaceSoundBtn,
  thingClothyLayoutSelect,
  thingDriftyParticlesCheck,
  thingFurryLayoutSelect,
  thingFurryRipSelect,
  thingFurryStyleSelect,
  thingInFrontCheck,
  thingLightweightCheck,
  tpCatBar,
  tpCountBadge,
  tpDescBar,
  tpGrid,
  tpSearchClearBtn,
  tpSearchInput,
  typePickerModal,
  undoBtn,
  viewableModal
} from '../dom.js';
import { clearEditorDraft, markEditorDirty, openEditorFromDraft } from './draft.js';
import { initDynamicStudioUI, updateDynamicOptionsUI } from './dynamicUI.js';
import { initInteractingStudioUI, updateInteractingOptionsUI } from './interactingUI.js';
import { initSoundStudioUI, updateSoundOptionsUI } from './soundUI.js';
import { initInstrumentAndMusicStudioUI, updateInstrumentOptionsUI, updateMusicOptionsUI } from './musicUI.js';
import { cancelEditorFx, initEditorFxUI, isEditorFxOpen, refreshEditorFxAfterFrameSwitch } from './fx.js';
import {
  closeEditor,
  extractDataImageUrlFromText,
  extractPixelsFromImageRect,
  isLikelyImageFile,
  loadImageBlob,
  loadImageBlobCandidates,
  loadImageSource,
  openEditor,
  pastePixelsAsFloatingSelection,
  rankImageMime,
  readSystemClipboardIntoEditor,
  saveCurrentSprite
} from './io.js';
import {
  ensureColorInPalette,
  promoteColorToFirstPalette,
  rebuildPaletteFromEditorArt,
  renderAlphaBar,
  renderHueBar,
  renderPaletteSwatches,
  renderSVCanvas,
  setEditorAlpha,
  setEditorColor,
  setEditorColorFromHSV,
  updateColorSwatchUI
} from './palette.js';
import {
  drawEditorCanvas,
  enforceEditorCelPolicy,
  refreshEditorAll,
  renderEditorPreview,
  setEditorSize,
  setEditorType,
  updateActOptionsUI,
  updateBackOptionsUI,
  updateBigOptionsUI,
  updateCamOptionsUI,
  updateChangingOptionsUI,
  updateEnvOptionsUI,
  updateFarbackOptionsUI,
  updateHarmOptionsUI,
  updateHolderOptionsUI,
  updateLiquidOptionsUI,
  updateMotionOptionsUI,
  updatePreviewHeaderUI,
  updatePropOptionsUI,
  updateThingOptionsUI
} from './render.js';
import { openSceneryModal } from '../ui/scenery.js';
import {
  cancelFloatingSelection,
  clearEditorSelection,
  commitFloatingSelection,
  copyEditorSelection,
  deleteSelectedPixels,
  editorHasSelection,
  getCompositeFramePixels,
  pasteEditorClipboard,
  resetFloatingTransform,
  setEditorRotMode,
  setFloatingRotation,
  stepFloatingRotation,
  transformSelectedPixels
} from './selection.js';
import {
  editor,
  getEditorActiveFps,
  getEditorCelPolicy,
  isBigBackFrontMode,
  isBigThingMode,
  isBodyRigMode,
  isEditorSingleCelMode,
  isLightGlowMode,
  isMotionMode,
  resetSymmetryCenter,
  selectBodyState,
  selectLightGlowCell,
  setEditorActiveFps,
  setEditorAnimMode,
  setEditorBodyCelMode,
  setEditorMsg,
  setEditorPreviewTileMode,
  syncActiveFramesFromState,
  syncLightGlowBuffers,
  updateBodyStateTabDots,
  updateEditorLiveViewUI,
  updateEditorRightsUI,
  updateEditorSaveControls
} from './state.js';
import { emitWorldEvent, onWorldEvent } from '../events.js';
import { savePrefsNow } from '../storage.js';
import {
  canExportSprite,
  getCurrentCreatorId,
  getSpriteCreatorLabel
} from '../integrity.js';
import {
  applyEditorPanTransform,
  doRedo,
  doUndo,
  fitEditorZoom,
  initEditorCanvasEvents,
  nudgeSymmetryAxis,
  pushUndo,
  setEditorBrushShape,
  setEditorBrushSize,
  setEditorTool,
  setEditorZoom,
  toggleSymmetryAxis,
  toggleSymmetryEnabled,
  updateShapeFillBtnUI,
  updateSymmetryUI
} from './tools.js';
import { notifyPixoEvent } from '../ui/pixo.js';
import { closeOpenCustomSelect, initCustomSelects } from '../ui/selects.js';
import { handleCreateButtonClick } from '../ui/sidebar.js';
import { initTooltipSystem } from '../ui/tooltips.js';
import { getSceneryLayerRawCanvas, renderFarbackPreviewToCanvas } from '../farback.js';
import { getSpriteById, state } from '../state.js';
import { clamp, computeOverlayFollowOffsets, createEmptyPixels, createWheelStepper, downloadCanvasAsPng, formatUiLabel, hasAnyPixel, normalizeHex, normalizeWheelDelta, pixelsToCanvas, shiftPixelBuffer } from '../utils.js';
import { closeViewable, hideDialogue } from '../world.js';

const TYPE_CATEGORY_MAP = {
  SOLID: 'TERRAIN',
  SLOPE: 'TERRAIN',
  SLIDEY: 'TERRAIN',
  BOUNCY: 'TERRAIN',
  CRUMBLING: 'TERRAIN',
  MOVING: 'TERRAIN',
  CLIMBABLE: 'TERRAIN',
  PUSHING: 'TERRAIN',
  LIQUID: 'TERRAIN',
  PHYSICS: 'TERRAIN',
  ACTIVATOR: 'TERRAIN',
  TRANSPORTING: 'TERRAIN',
  BODY: 'CHARACTER',
  WEARABLE: 'CHARACTER',
  HOLDABLE: 'CHARACTER',
  MOUNTABLE: 'CHARACTER',
  HARMFUL: 'HAZARDS',
  LIGHT: 'ATMOS',
  ENVIRONMENT: 'ATMOS',
  FARBACK: 'ATMOS',
  CAMERA: 'ATMOS',
  SOUND: 'ATMOS',
  INSTRUMENT: 'ATMOS',
  MUSIC: 'ATMOS',
  BACK: 'PROPS',
  THING: 'PROPS',
  BIG_THING: 'PROPS',
  CHANGING: 'PROPS',
  DYNAMIC: 'PROPS',
  LIVING: 'PROPS',
  GATHERABLE: 'PROPS',
  PLACES: 'PROPS',
  VIEWABLE: 'PROPS',
  TEXTUAL: 'PROPS',
  HOLDER: 'PROPS',
  INTERACTING: 'PROPS'
};

let activeTypeCategory = 'ALL';

function setTypePickerDesc(def) {
  if (!def || !tpDescBar) return;
  const cat = formatUiLabel(TYPE_CATEGORY_MAP[def.id] || 'OBJECT');
  const subs = Array.isArray(def.subTypes) && def.subTypes.length > 0
    ? def.subTypes.map(s => formatUiLabel(s)).join(', ')
    : def.label;
  tpDescBar.innerHTML =
    `<span class="tp-desc-ico" aria-hidden="true"><svg class="px-ico" viewBox="0 0 16 16">${def.icon}</svg></span>` +
    `<div class="tp-desc-copy">` +
    `<div class="tp-desc-head"><span class="tp-desc-title">${def.label}</span><span class="tp-desc-cat">${cat}</span><span class="tp-desc-subs">${subs}</span></div>` +
    `<div class="tp-desc-text">${def.desc}</div>` +
    `</div>`;
}

/* Spacious Categorized Creation Type Picker Modal */
export function renderTypePickerGrid(filterText = '') {
  const q = String(filterText || '').trim().toUpperCase();
  if (tpSearchClearBtn) {
    tpSearchClearBtn.classList.toggle('visible', q.length > 0);
  }
  tpGrid.innerHTML = '';

  const list = TYPE_DEFS.filter(t => {
    if (activeTypeCategory !== 'ALL' && TYPE_CATEGORY_MAP[t.id] !== activeTypeCategory) {
      return false;
    }
    if (!q) return true;
    const subs = Array.isArray(t.subTypes) ? t.subTypes.join(' ').toUpperCase() : '';
    return t.label.toUpperCase().includes(q) || t.id.includes(q) || t.desc.toUpperCase().includes(q) || subs.includes(q);
  });

  if (tpCountBadge) {
    tpCountBadge.textContent = (q || activeTypeCategory !== 'ALL')
      ? `${list.length} / ${TYPE_DEFS.length}`
      : `${TYPE_DEFS.length} types`;
  }

  if (list.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'tp-empty';
    empty.textContent = 'No matching creation types';
    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'btn';
    resetBtn.textContent = 'Show All Types';
    resetBtn.addEventListener('click', () => {
      activeTypeCategory = 'ALL';
      tpSearchInput.value = '';
      if (tpCatBar) {
        tpCatBar.querySelectorAll('button[data-tpcat]').forEach(b => b.classList.toggle('active', b.dataset.tpcat === 'ALL'));
      }
      renderTypePickerGrid('');
    });
    empty.appendChild(resetBtn);
    tpGrid.appendChild(empty);
    return;
  }

  list.forEach(def => {
    const btn = document.createElement('button');
    btn.type = 'button';
    const subCount = Array.isArray(def.subTypes) ? def.subTypes.length : 1;
    btn.className = 'tp-cell' + (def.id === editor.type ? ' active' : '');
    btn.innerHTML =
      `<span class="tp-cell-ico" aria-hidden="true"><svg class="px-ico" viewBox="0 0 16 16">${def.icon}</svg></span>` +
      `<span class="tp-cell-label">${def.label}</span>` +
      (subCount > 1 ? `<span class="tp-cell-subcount">${subCount}</span>` : '');
    btn.addEventListener('pointerenter', () => setTypePickerDesc(def));
    btn.addEventListener('focus', () => setTypePickerDesc(def));
    btn.addEventListener('click', () => {
      setEditorType(def.id, null, false);
      closeTypePicker();
    });
    tpGrid.appendChild(btn);
  });
}

export function openTypePicker() {
  closeOpenCustomSelect(false);
  activeTypeCategory = 'ALL';
  if (tpCatBar) {
    tpCatBar.querySelectorAll('button[data-tpcat]').forEach(b => b.classList.toggle('active', b.dataset.tpcat === 'ALL'));
  }
  tpSearchInput.value = '';
  renderTypePickerGrid('');
  setTypePickerDesc(getTypeDef(editor.type));
  typePickerModal.classList.add('open');
  notifyPixoEvent('typePickerToggle');
}

export function clearEditorCanvas() {
  if (isEditorFxOpen()) cancelEditorFx(true);
  if (editorHasSelection()) {
    deleteSelectedPixels();
    return;
  }
  const cur = editor.frames[editor.frameIdx];
  if (!cur || !cur.some(Boolean)) {
    setEditorMsg('CANVAS EMPTY');
    SFX.playError();
    return;
  }
  pushUndo();
  editor.frames[editor.frameIdx] = createEmptyPixels(editor.size);
  syncLightGlowBuffers();
  refreshEditorAll();
  markEditorDirty();
  setEditorMsg('CLEARED CANVAS');
}

export function closeTypePicker() {
  const wasOpen = typePickerModal.classList.contains('open');
  typePickerModal.classList.remove('open');
  if (wasOpen) notifyPixoEvent('typePickerToggle');
}

export function initEditorStaticUI() {
  initCustomSelects();
  initTooltipSystem();
  initEditorCanvasEvents();
  initEditorClipboardEvents();
  initDynamicStudioUI();
  initInteractingStudioUI();
  initSoundStudioUI();
  initInstrumentAndMusicStudioUI();
  tpGrid.addEventListener('pointerleave', () => {
    setTypePickerDesc(getTypeDef(editor.type));
  });
  renderHueBar();
  renderAlphaBar();
  renderSVCanvas();
  renderPaletteSwatches();

  openCreateBtn.addEventListener('click', () => {
    if (handleCreateButtonClick()) return;
    openEditor(null);
  });
  resumeDraftBtn.addEventListener('click', openEditorFromDraft);
  const draftXSvg = '<svg class="px-ico px-ico-12" viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="2" width="2" height="2"/><rect x="4" y="4" width="4" height="4"/><rect x="8" y="2" width="2" height="2"/><rect x="2" y="8" width="2" height="2"/><rect x="8" y="8" width="2" height="2"/></svg>';
  discardDraftBtn.addEventListener('click', () => {
    if (discardDraftBtn.dataset.armed === '1') {
      discardDraftBtn.dataset.armed = '';
      discardDraftBtn.classList.remove('danger-confirm');
      discardDraftBtn.innerHTML = draftXSvg;
      clearEditorDraft();
    } else {
      discardDraftBtn.dataset.armed = '1';
      discardDraftBtn.classList.add('danger-confirm');
      discardDraftBtn.textContent = 'DEL?';
      setTimeout(() => {
        if (discardDraftBtn.isConnected && discardDraftBtn.dataset.armed === '1') {
          discardDraftBtn.dataset.armed = '';
          discardDraftBtn.classList.remove('danger-confirm');
          discardDraftBtn.innerHTML = draftXSvg;
        }
      }, 2200);
    }
  });
  spriteNameInput.addEventListener('input', () => {
    // Smart auto-suggestions while typing a new sprite name (never overrides explicit user picks)
    const raw = spriteNameInput.value;
    if (!editor.soundTouched && supportsSurfaceSound(editor.type, editor.subType)) {
      const inferredSnd = inferSurfaceSoundFromName(raw);
      const nextSnd = inferredSnd || 'DEFAULT';
      if (editor.surfaceSound !== nextSnd) {
        editor.surfaceSound = nextSnd;
        updatePropOptionsUI();
        if (inferredSnd) setEditorMsg('AUTO SOUND: ' + inferredSnd);
      }
    }
    if (!editor.poseTouched && supportsPoseAction(editor.type)) {
      const inferredPose = inferPoseActionFromName(raw);
      const nextPose = inferredPose || 'NONE';
      if (editor.poseAction !== nextPose) {
        editor.poseAction = nextPose;
        updatePropOptionsUI();
        if (inferredPose) setEditorMsg('AUTO SEAT: ' + (inferredPose === 'LAY' ? 'LAYABLE' : 'SITTABLE'));
      }
    }
    markEditorDirty();
  });
  closeEditorX.addEventListener('click', () => closeEditor(false));
  cancelSpriteBtn.addEventListener('click', () => closeEditor(false));
  saveCopySpriteBtn.addEventListener('click', () => saveCurrentSprite(true));
  saveSpriteBtn.addEventListener('click', () => saveCurrentSprite(false));
  editorModal.addEventListener('click', e => {
    if (e.target === editorModal) closeEditor(false);
  });

  // 2-Column Type Picker & Subtype Selector
  editorTypeBtn.addEventListener('click', openTypePicker);
  closeTypePickerX.addEventListener('click', closeTypePicker);
  typePickerModal.addEventListener('click', e => {
    if (e.target === typePickerModal) closeTypePicker();
  });
  tpSearchInput.addEventListener('input', () => renderTypePickerGrid(tpSearchInput.value));
  if (tpSearchClearBtn) {
    tpSearchClearBtn.addEventListener('click', () => {
      tpSearchInput.value = '';
      renderTypePickerGrid('');
      tpSearchInput.focus();
    });
  }
  if (tpCatBar) {
    tpCatBar.addEventListener('click', e => {
      const btn = e.target.closest('button[data-tpcat]');
      if (!btn) return;
      activeTypeCategory = btn.dataset.tpcat || 'ALL';
      tpCatBar.querySelectorAll('button[data-tpcat]').forEach(b => b.classList.toggle('active', b === btn));
      renderTypePickerGrid(tpSearchInput.value);
    });
  }

  editorSubTypeSelect.addEventListener('change', () => {
    const nextSub = editorSubTypeSelect.value;
    if (editor.type === 'BODY' || editor.type === 'LIGHT') {
      setEditorType(editor.type, nextSub, true);
      return;
    }
    if (editor.type === 'BIG_THING') {
      setEditorType(editor.type, nextSub, false);
      return;
    }
    editor.subType = nextSub;
    enforceEditorCelPolicy(false);
    if (editor.type === 'ENVIRONMENT') {
      updateEnvOptionsUI();
      SFX.playEnvPreview(nextSub);
    } else if (editor.type === 'CHANGING') {
      setEditorAnimMode(editor.subType === 'CHANGING ON TOUCH' ? 'TOUCH' : 'LOOP');
      updateChangingOptionsUI();
      setEditorMsg('');
    } else if (editor.type === 'HARMFUL') {
      updateHarmOptionsUI();
    } else if (editor.type === 'ACTIVATOR') {
      updateActOptionsUI();
    } else if (editor.type === 'CAMERA') {
      if (nextSub === 'MOVIE CAMERA') {
        editor.camOpts.letterbox = true;
        if (!editor.camOpts.holdSec) editor.camOpts.holdSec = 3;
      } else {
        editor.camOpts.letterbox = false;
        editor.camOpts.holdSec = 0;
      }
      updateCamOptionsUI();
    } else if (editor.type === 'BACK') {
      updateBackOptionsUI();
      updatePropOptionsUI();
    } else if (editor.type === 'THING') {
      updateThingOptionsUI();
    } else if (editor.type === 'FARBACK') {
      updateFarbackOptionsUI();
    } else if (editor.type === 'DYNAMIC') {
      if (editor.dynamicOpts) editor.dynamicOpts.mode = nextSub;
      updateDynamicOptionsUI();
      updateEditorSaveControls();
    } else if (editor.type === 'INTERACTING') {
      updateInteractingOptionsUI();
    } else if (editor.type === 'SOUND') {
      updateSoundOptionsUI();
    } else if (editor.type === 'INSTRUMENT') {
      updateInstrumentOptionsUI();
    } else if (editor.type === 'MUSIC') {
      updateMusicOptionsUI();
    }
    updatePreviewHeaderUI();
    refreshEditorAll();
    markEditorDirty();
  });

  // Physics Environment Option Controls
  envIntensitySelect.addEventListener('change', () => {
    editor.envOpts.intensity = envIntensitySelect.value;
    renderEditorPreview();
    markEditorDirty();
  });
  envWindDirSelect.addEventListener('change', () => {
    editor.envOpts.windDir = envWindDirSelect.value;
    renderEditorPreview();
    markEditorDirty();
  });
  envWindStrengthSelect.addEventListener('change', () => {
    editor.envOpts.windStrength = envWindStrengthSelect.value;
    renderEditorPreview();
    markEditorDirty();
  });

  // Liquid Options (Breathable, Thick viscous physics, Hazard damage, Overall Opacity)
  const onLiquidOptChange = () => {
    editor.liquidOpts.breathable = liquidBreathableCheck.checked;
    editor.liquidOpts.thick = liquidThickCheck.checked;
    editor.liquidOpts.hazard = liquidHazardSelect.value;
    if (liquidOpacitySlider) {
      const rawOp = Math.round(Number(liquidOpacitySlider.value));
      editor.liquidOpts.opacity = Number.isFinite(rawOp) ? Math.max(0, Math.min(100, rawOp)) : 100;
    }
    updateLiquidOptionsUI();
    updatePreviewHeaderUI();
    renderEditorPreview();
    markEditorDirty();
  };
  liquidBreathableCheck.addEventListener('change', onLiquidOptChange);
  liquidThickCheck.addEventListener('change', onLiquidOptChange);
  liquidHazardSelect.addEventListener('change', onLiquidOptChange);
  if (liquidOpacitySlider) {
    liquidOpacitySlider.addEventListener('input', onLiquidOptChange);
    liquidOpacitySlider.addEventListener('change', onLiquidOptChange);
  }

  // Harmful Options (Strength, Emerge Dir, Patrol Axis, Speed, Solid, In Front, Knockback)
  const onHarmOptChange = () => {
    editor.harmOpts.strength = harmStrengthSelect.value;
    editor.harmOpts.emergeDir = harmEmergeDirSelect.value;
    editor.harmOpts.moveAxis = harmMoveAxisSelect.value;
    editor.harmOpts.speed = harmSpeedSelect.value;
    editor.harmOpts.solid = harmSolidCheck.checked;
    editor.harmOpts.inFront = harmInFrontCheck.checked;
    editor.harmOpts.knockback = harmKnockbackCheck.checked;
    updateHarmOptionsUI();
    updatePreviewHeaderUI();
    renderEditorPreview();
    markEditorDirty();
  };
  harmStrengthSelect.addEventListener('change', onHarmOptChange);
  harmEmergeDirSelect.addEventListener('change', onHarmOptChange);
  harmMoveAxisSelect.addEventListener('change', onHarmOptChange);
  harmSpeedSelect.addEventListener('change', onHarmOptChange);
  harmSolidCheck.addEventListener('change', onHarmOptChange);
  harmInFrontCheck.addEventListener('change', onHarmOptChange);
  harmKnockbackCheck.addEventListener('change', onHarmOptChange);

  // Back Smart-Fill Option
  if (backSmartFillCheck) {
    backSmartFillCheck.addEventListener('change', () => {
      editor.backOpts.smartFill = backSmartFillCheck.checked;
      updateBackOptionsUI();
      markEditorDirty();
    });
  }

  // Dynamic Thing Options (FURRY / DRIFTY / CLOTHY attributes)
  const onThingOptChange = () => {
    if (!editor.thingOpts || typeof editor.thingOpts !== 'object') {
      editor.thingOpts = defaultThingOpts();
    }
    if (editor.subType === 'FURRY') {
      if (thingFurryLayoutSelect) editor.thingOpts.layout = thingFurryLayoutSelect.value || 'SINGLE';
      if (thingFurryStyleSelect) editor.thingOpts.style = thingFurryStyleSelect.value || 'NORMAL';
      if (thingFurryRipSelect) editor.thingOpts.ripMode = thingFurryRipSelect.value || 'FALL';
    } else if (editor.subType === 'CLOTHY') {
      if (thingClothyLayoutSelect) editor.thingOpts.layout = thingClothyLayoutSelect.value || 'SINGLE';
      if (thingLightweightCheck) editor.thingOpts.lightweight = thingLightweightCheck.checked;
    } else if (editor.subType === 'DRIFTY') {
      if (thingDriftyParticlesCheck) editor.thingOpts.driftyParticles = thingDriftyParticlesCheck.checked;
      if (thingLightweightCheck) editor.thingOpts.lightweight = thingLightweightCheck.checked;
    }
    if (thingInFrontCheck) editor.thingOpts.inFront = thingInFrontCheck.checked;
    updateThingOptionsUI();
    updatePreviewHeaderUI();
    renderEditorPreview();
    markEditorDirty();
  };
  [
    thingFurryLayoutSelect,
    thingFurryStyleSelect,
    thingFurryRipSelect,
    thingClothyLayoutSelect,
    thingDriftyParticlesCheck,
    thingLightweightCheck,
    thingInFrontCheck
  ].forEach(el => {
    if (el) el.addEventListener('change', onThingOptChange);
  });

  // Interactive hover brush/push directly on the Create Editor preview canvas for FURRY / DRIFTY / CLOTHY
  if (previewCanvas) {
    previewCanvas.addEventListener('pointermove', (e) => {
      const rect = previewCanvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = clamp((e.clientX - rect.left) / rect.width, 0, 1);
      const ny = clamp((e.clientY - rect.top) / rect.height, 0, 1);
      const hv = editor.previewHover;
      const dtH = Math.max(0.012, Math.min(0.12, state.uiTime - (hv.lastT || 0)));
      const dx = hv.active ? (nx - hv.nx) : 0;
      const dy = hv.active ? (ny - hv.ny) : 0;
      hv.vx = clamp((dx / dtH) * 5.2, -16, 16);
      hv.vy = clamp((dy / dtH) * 5.2, -16, 16);
      hv.nx = nx;
      hv.ny = ny;
      hv.active = true;
      hv.energy = clamp(Math.hypot(hv.vx, hv.vy) * 0.22 + 0.35, 0.35, 1.8);
      hv.lastT = state.uiTime;
    });
    previewCanvas.addEventListener('pointerleave', () => {
      editor.previewHover.active = false;
      editor.previewHover.vx = 0;
      editor.previewHover.vy = 0;
      editor.previewHover.energy = 0;
    });
  }

  // Changing Thing Option Controls (Touch Sound & Item Thrower Holdable + Interval)
  const onChangingOptChange = () => {
    if (!editor.changingOpts || typeof editor.changingOpts !== 'object') {
      editor.changingOpts = { touchSound: 'NONE', throwItemId: '', throwInterval: 2.5 };
    }
    if (changingTouchSoundSelect) editor.changingOpts.touchSound = changingTouchSoundSelect.value || 'NONE';
    if (changingThrowItemSelect) editor.changingOpts.throwItemId = changingThrowItemSelect.value || '';
    if (changingThrowIntervalSelect) {
      const iv = Number(changingThrowIntervalSelect.value);
      editor.changingOpts.throwInterval = Number.isFinite(iv) ? iv : 2.5;
    }
    updateChangingOptionsUI();
    updatePreviewHeaderUI();
    markEditorDirty();
  };
  if (changingTouchSoundSelect) {
    changingTouchSoundSelect.addEventListener('change', () => {
      onChangingOptChange();
      SFX.playChangingTouch(editor.changingOpts.touchSound);
    });
  }
  if (testChangingSoundBtn) {
    testChangingSoundBtn.addEventListener('click', () => {
      const snd = (editor.changingOpts && editor.changingOpts.touchSound) || 'NONE';
      if (snd === 'NONE') {
        SFX.playButton('soft');
        setEditorMsg('PICK A SOUND ABOVE TO PREVIEW');
      } else {
        SFX.playChangingTouch(snd);
      }
    });
  }
  if (changingThrowItemSelect) changingThrowItemSelect.addEventListener('change', onChangingOptChange);
  if (changingThrowIntervalSelect) changingThrowIntervalSelect.addEventListener('change', onChangingOptChange);

  // Big Thing Option Controls (Placement, FX, Climbable, Transforming Timer & Reward)
  const onBigOptChange = () => {
    const unit = bigIntervalUnitSelect ? bigIntervalUnitSelect.value : 'SEC';
    const maxVal = unit === 'HR'
      ? BIG_THING_MAX_HOURS
      : (unit === 'MIN' ? BIG_THING_MAX_HOURS * 60 : BIG_THING_MAX_HOURS * 3600);
    const parsedVal = bigIntervalInput ? Math.round(Number(bigIntervalInput.value)) : 3;
    const cleanVal = Number.isFinite(parsedVal) && parsedVal >= 1 ? Math.min(maxVal, parsedVal) : 1;
    editor.bigOpts.placement = bigPlacementSelect ? bigPlacementSelect.value : 'BEHIND';
    editor.bigOpts.fx = bigFxSelect ? bigFxSelect.value : 'NONE';
    editor.bigOpts.climbable = bigClimbableCheck ? bigClimbableCheck.checked : false;
    editor.bigOpts.intervalUnit = unit;
    editor.bigOpts.intervalVal = cleanVal;
    editor.bigOpts.startPoint = bigStartPointSelect ? bigStartPointSelect.value : 'CELL 1';
    editor.bigOpts.repeat = bigRepeatCheck ? bigRepeatCheck.checked : true;
    editor.bigOpts.giveItemId = bigGiveItemSelect ? bigGiveItemSelect.value : '';
    updateBigOptionsUI();
    updatePreviewHeaderUI();
    renderEditorPreview();
    markEditorDirty();
  };
  if (bigPlacementSelect) bigPlacementSelect.addEventListener('change', onBigOptChange);
  if (bigFxSelect) bigFxSelect.addEventListener('change', onBigOptChange);
  if (bigClimbableCheck) bigClimbableCheck.addEventListener('change', onBigOptChange);
  if (bigIntervalInput) bigIntervalInput.addEventListener('change', onBigOptChange);
  if (bigIntervalUnitSelect) bigIntervalUnitSelect.addEventListener('change', onBigOptChange);
  if (bigStartPointSelect) bigStartPointSelect.addEventListener('change', onBigOptChange);
  if (bigRepeatCheck) bigRepeatCheck.addEventListener('change', onBigOptChange);
  if (bigGiveItemSelect) bigGiveItemSelect.addEventListener('change', onBigOptChange);

  // Activator Machine & Logic Gate Options
  const onActOptChange = () => {
    editor.actOpts.switchMode = actSwitchModeSelect ? actSwitchModeSelect.value : 'TOGGLE';
    editor.actOpts.duration = actDurationSelect ? (Number(actDurationSelect.value) || 3) : 3;
    editor.actOpts.interval = actIntervalSelect ? (Number(actIntervalSelect.value) || 1.5) : 1.5;
    editor.actOpts.range = actRangeSelect ? (parseInt(actRangeSelect.value, 10) || 4) : 4;
    editor.actOpts.delay = actDelaySelect ? (Number(actDelaySelect.value) || 0) : 0;
    editor.actOpts.changeSolid = actChangeSolidSelect ? actChangeSolidSelect.value : 'PASSABLE';
    editor.actOpts.targetCount = actTargetCountSelect ? (parseInt(actTargetCountSelect.value, 10) || 3) : 3;
    editor.actOpts.autoReset = actAutoResetCheck ? Boolean(actAutoResetCheck.checked) : false;
    editor.actOpts.chance = actChanceSelect ? (parseInt(actChanceSelect.value, 10) || 50) : 50;
    editor.actOpts.spawnSpriteId = actSpawnSpriteSelect ? (actSpawnSpriteSelect.value || '') : '';
    editor.actOpts.maxSpawn = actMaxSpawnSelect ? (parseInt(actMaxSpawnSelect.value, 10) || 3) : 3;
    updateActOptionsUI();
    updatePreviewHeaderUI();
    markEditorDirty();
  };
  if (actSwitchModeSelect) actSwitchModeSelect.addEventListener('change', onActOptChange);
  if (actDurationSelect) actDurationSelect.addEventListener('change', onActOptChange);
  if (actIntervalSelect) actIntervalSelect.addEventListener('change', onActOptChange);
  if (actRangeSelect) actRangeSelect.addEventListener('change', onActOptChange);
  if (actDelaySelect) actDelaySelect.addEventListener('change', onActOptChange);
  if (actChangeSolidSelect) actChangeSolidSelect.addEventListener('change', onActOptChange);
  if (actTargetCountSelect) actTargetCountSelect.addEventListener('change', onActOptChange);
  if (actAutoResetCheck) actAutoResetCheck.addEventListener('change', onActOptChange);
  if (actChanceSelect) actChanceSelect.addEventListener('change', onActOptChange);
  if (actSpawnSpriteSelect) actSpawnSpriteSelect.addEventListener('change', onActOptChange);
  if (actMaxSpawnSelect) actMaxSpawnSelect.addEventListener('change', onActOptChange);

  // Game / Movie Camera Options
  const onCamOptChange = () => {
    if (!editor.camOpts) editor.camOpts = {};
    editor.camOpts.zoom = camZoomSelect ? (Number(camZoomSelect.value) || 2.2) : 2.2;
    editor.camOpts.range = camRangeSelect ? (parseInt(camRangeSelect.value, 10) || 8) : 8;
    editor.camOpts.zoneShape = camZoneSelect ? camZoneSelect.value : 'CIRCLE';
    const rawOx = camOffXInput ? Math.round(Number(camOffXInput.value)) : 0;
    const rawOy = camOffYInput ? Math.round(Number(camOffYInput.value)) : 0;
    editor.camOpts.offsetX = Number.isFinite(rawOx) ? clamp(rawOx, -16, 16) : 0;
    editor.camOpts.offsetY = Number.isFinite(rawOy) ? clamp(rawOy, -12, 12) : 0;
    editor.camOpts.transIn = camTransInSelect ? camTransInSelect.value : 'SMOOTH';
    editor.camOpts.transOut = camTransOutSelect ? camTransOutSelect.value : 'SMOOTH';
    editor.camOpts.trackMode = camTrackSelect ? camTrackSelect.value : 'LOCKED';
    editor.camOpts.holdSec = camHoldSelect ? (Number(camHoldSelect.value) || 0) : 0;
    editor.camOpts.letterbox = camLetterboxCheck ? camLetterboxCheck.checked : false;
    editor.camOpts.hideInPlay = camHidePlayCheck ? camHidePlayCheck.checked : true;
    updateCamOptionsUI();
    updatePreviewHeaderUI();
    renderEditorPreview();
    markEditorDirty();
  };
  if (camZoomSelect) camZoomSelect.addEventListener('change', onCamOptChange);
  if (camRangeSelect) camRangeSelect.addEventListener('change', onCamOptChange);
  if (camZoneSelect) camZoneSelect.addEventListener('change', onCamOptChange);
  if (camOffXInput) camOffXInput.addEventListener('change', onCamOptChange);
  if (camOffYInput) camOffYInput.addEventListener('change', onCamOptChange);
  if (camTransInSelect) camTransInSelect.addEventListener('change', onCamOptChange);
  if (camTransOutSelect) camTransOutSelect.addEventListener('change', onCamOptChange);
  if (camTrackSelect) camTrackSelect.addEventListener('change', onCamOptChange);
  if (camHoldSelect) camHoldSelect.addEventListener('change', onCamOptChange);
  if (camLetterboxCheck) camLetterboxCheck.addEventListener('change', onCamOptChange);
  if (camHidePlayCheck) camHidePlayCheck.addEventListener('change', onCamOptChange);

  // Body Motion 3-Cel Switcher & Frame / Effect Options
  if (motionCelTabs) {
    motionCelTabs.addEventListener('click', e => {
      const btn = e.target.closest('button[data-mcel]');
      if (!btn || !isMotionMode()) return;
      const idx = clamp(parseInt(btn.dataset.mcel, 10) || 0, 0, 2);
      clearEditorSelection(true);
      editor.frameIdx = idx;
      editor.previewIdx = idx;
      updatePreviewHeaderUI();
      emitWorldEvent('editor:fx-frame-switched');
      emitWorldEvent('editor:canvas-changed', { stroke: false });
      refreshEditorAll();
    });
  }

  const previewMotionSound = () => {
    const snd = String((editor.motionOpts && editor.motionOpts.sound) || '').trim();
    if (!snd) {
      SFX.playButton('soft');
      return;
    }
    if (snd.startsWith('custom:')) {
      const sndSp = getSpriteById(snd.slice(7));
      if (sndSp && sndSp.type === 'SOUND' && sndSp.soundOpts) {
        SFX.playCustomSound(sndSp.soundOpts);
        return;
      }
      if (editor.motionOpts && editor.motionOpts.soundSnap) {
        SFX.playCustomSound(editor.motionOpts.soundSnap);
        return;
      }
      SFX.playError();
      return;
    }
    if (snd.startsWith('builtin:')) {
      SFX.playInteractSound(snd.slice(8));
    }
  };

  const onMotionOptChange = () => {
    editor.motionOpts.v = 2;
    editor.motionOpts.frameSpeed = motionFrameSpeedSelect ? motionFrameSpeedSelect.value : 'NORMAL';
    editor.motionOpts.motionTime = motionTimeSelect ? motionTimeSelect.value : 'NORMAL';
    if (motionSoundSelect) {
      const nextSnd = motionSoundSelect.value || '';
      editor.motionOpts.sound = nextSnd;
      if (nextSnd.startsWith('custom:')) {
        const sndSp = getSpriteById(nextSnd.slice(7));
        if (sndSp && sndSp.type === 'SOUND' && sndSp.soundOpts) {
          editor.motionOpts.soundSnap = sanitizeSoundOpts(sndSp.soundOpts);
        }
      } else {
        editor.motionOpts.soundSnap = null;
      }
    }
    editor.motionOpts.replacesBody = motionReplacesBodyCheck ? motionReplacesBodyCheck.checked : true;
    editor.motionOpts.stops = motionStopsCheck ? motionStopsCheck.checked : false;
    editor.motionOpts.softlyAppears = motionSoftAppearCheck ? motionSoftAppearCheck.checked : false;
    editor.motionOpts.spoken = motionSpokenCheck ? motionSpokenCheck.checked : false;
    editor.motionOpts.keywords = motionKeywordsInput ? motionKeywordsInput.value.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
    editor.motionOpts.allowMove = motionAllowMoveCheck ? motionAllowMoveCheck.checked : false;
    editor.motionOpts.equipAnim = motionEquipAnimCheck ? motionEquipAnimCheck.checked : false;

    editor.motionOpts.fxStyle = motionFxStyleSelect ? motionFxStyleSelect.value : 'RISE';
    editor.motionOpts.fxDir = motionFxDirSelect ? motionFxDirSelect.value : 'UPWARD';
    editor.motionOpts.fxSpeed = motionFxSpeedSelect ? motionFxSpeedSelect.value : 'NORMAL';
    editor.motionOpts.fxLifetime = motionFxLifetimeSelect ? motionFxLifetimeSelect.value : 'NORMAL';
    editor.motionOpts.fxAmount = motionFxAmountSelect ? motionFxAmountSelect.value : 'NORMAL';
    editor.motionOpts.fxRotates = motionFxRotatesCheck ? motionFxRotatesCheck.checked : false;
    editor.motionOpts.fxLightweight = motionFxLightweightCheck ? motionFxLightweightCheck.checked : false;
    editor.motionOpts.fxBright = motionFxBrightCheck ? motionFxBrightCheck.checked : false;
    editor.motionOpts.fxBehindBody = motionFxBehindBodyCheck ? motionFxBehindBodyCheck.checked : false;
    editor.motionOpts.fxFadeIn = motionFxFadeInCheck ? motionFxFadeInCheck.checked : false;
    editor.motionOpts.fxZigZag = motionFxZigZagCheck ? motionFxZigZagCheck.checked : false;
    editor.motionOpts.fxAtOnce = motionFxAtOnceCheck ? motionFxAtOnceCheck.checked : false;
    editor.motionOpts.fxDelayedStart = motionFxDelayedStartCheck ? motionFxDelayedStartCheck.checked : false;
    editor.motionOpts.fxRandomPos = motionFxRandomPosCheck ? motionFxRandomPosCheck.checked : false;
    editor.motionOpts.fxNonFlipping = motionFxNonFlippingCheck ? motionFxNonFlippingCheck.checked : false;
    editor.motionOpts.fxInvisible = motionFxInvisibleCheck ? motionFxInvisibleCheck.checked : false;

    updateMotionOptionsUI();
    renderEditorPreview();
    markEditorDirty();
  };
  [
    motionFrameSpeedSelect,
    motionTimeSelect,
    motionReplacesBodyCheck,
    motionStopsCheck,
    motionSoftAppearCheck,
    motionSpokenCheck,
    motionAllowMoveCheck,
    motionEquipAnimCheck,
    motionFxStyleSelect,
    motionFxDirSelect,
    motionFxSpeedSelect,
    motionFxLifetimeSelect,
    motionFxAmountSelect,
    motionFxRotatesCheck,
    motionFxLightweightCheck,
    motionFxBrightCheck,
    motionFxBehindBodyCheck,
    motionFxFadeInCheck,
    motionFxZigZagCheck,
    motionFxAtOnceCheck,
    motionFxDelayedStartCheck,
    motionFxRandomPosCheck,
    motionFxNonFlippingCheck,
    motionFxInvisibleCheck
  ].forEach(el => {
    if (el) el.addEventListener('change', onMotionOptChange);
  });
  if (motionSoundSelect) {
    motionSoundSelect.addEventListener('change', () => {
      onMotionOptChange();
      if (editor.motionOpts.sound) previewMotionSound();
    });
  }
  if (motionSoundTestBtn) {
    motionSoundTestBtn.addEventListener('click', () => previewMotionSound());
  }
  if (motionKeywordsInput) motionKeywordsInput.addEventListener('input', onMotionOptChange);

  // Placeable Farback Scenery Studio Launcher & Stack Toggle
  if (openFarbackStudioBtn) {
    openFarbackStudioBtn.addEventListener('click', () => openSceneryModal());
  }
  if (farbackMiniWrap) {
    farbackMiniWrap.addEventListener('click', () => openSceneryModal());
  }
  if (farbackLayerOverCheck) {
    farbackLayerOverCheck.addEventListener('change', () => {
      if (!editor.farbackOpts) editor.farbackOpts = { layers: [], layerOver: false };
      editor.farbackOpts.layerOver = farbackLayerOverCheck.checked;
      updateFarbackOptionsUI();
      markEditorDirty();
    });
  }

  // Surface Footstep Sound & Seat / Bed Posture Controls
  surfaceSoundSelect.addEventListener('change', () => {
    editor.surfaceSound = surfaceSoundSelect.value;
    editor.soundTouched = true;
    SFX.playSurfacePreview(editor.surfaceSound);
    markEditorDirty();
  });
  testSurfaceSoundBtn.addEventListener('click', () => {
    SFX.playSurfacePreview(editor.surfaceSound || 'DEFAULT');
    setEditorMsg('PREVIEW SOUND: ' + (editor.surfaceSound || 'DEFAULT'));
  });
  poseActionSelect.addEventListener('change', () => {
    editor.poseAction = poseActionSelect.value;
    editor.poseTouched = true;
    markEditorDirty();
  });
  if (behindPlayerCheck) {
    behindPlayerCheck.addEventListener('change', () => {
      editor.behindPlayer = Boolean(behindPlayerCheck.checked);
      markEditorDirty();
    });
  }

  // Light Subtype Option Controls
  setFirstPaletteBtn.addEventListener('click', () => {
    if (editor.transparent) {
      setEditorMsg('SELECT A NON-TRANSPARENT COLOR FIRST');
      SFX.playError();
      return;
    }
    promoteColorToFirstPalette(editor.color);
    setEditorMsg('LIGHT COLOR SET TO ' + editor.color.toUpperCase());
  });
  lightPulsatingCheck.addEventListener('change', () => {
    editor.lightOpts.pulsating = lightPulsatingCheck.checked;
    renderEditorPreview();
    markEditorDirty();
  });
  lightThickCheck.addEventListener('change', () => {
    editor.lightOpts.thick = lightThickCheck.checked;
    renderEditorPreview();
    markEditorDirty();
  });
  lightFillModeSelect.addEventListener('change', () => {
    editor.lightOpts.fillMode = lightFillModeSelect.value;
    renderEditorPreview();
    markEditorDirty();
  });
  lightSurroundSelect.addEventListener('change', () => {
    editor.lightOpts.surroundThick = lightSurroundSelect.value;
    renderEditorPreview();
    markEditorDirty();
  });
  lightGlowBehaviorSelect.addEventListener('change', () => {
    editor.lightOpts.glowBehavior = lightGlowBehaviorSelect.value;
    renderEditorPreview();
    markEditorDirty();
  });
  lightGlowStyleSelect.addEventListener('change', () => {
    editor.lightOpts.glowStyle = lightGlowStyleSelect.value;
    renderEditorPreview();
    markEditorDirty();
  });

  editorCustomTextInput.addEventListener('input', () => {
    editor.customText = editorCustomTextInput.value;
    markEditorDirty();
  });

  if (portalDestQuickSelect) {
    portalDestQuickSelect.addEventListener('change', () => {
      const val = portalDestQuickSelect.value || '';
      editor.customText = val;
      if (editorCustomTextInput) editorCustomTextInput.value = val;
      markEditorDirty();
    });
  }

  if (holderAddItemBtn && holderAddItemSelect) {
    holderAddItemBtn.addEventListener('click', () => {
      const pickId = holderAddItemSelect.value;
      if (!pickId) return;
      if (!editor.holderOpts) editor.holderOpts = { items: [], allowTake: true, showFloat: true };
      if (!Array.isArray(editor.holderOpts.items)) editor.holderOpts.items = [];
      if (editor.holderOpts.items.length >= 24) {
        SFX.playError();
        showToast('HOLDER FULL (MAX 24 ITEMS)');
        return;
      }
      if (!editor.holderOpts.items.includes(pickId)) {
        editor.holderOpts.items.push(pickId);
        updateHolderOptionsUI();
        markEditorDirty();
      }
    });
  }
  if (holderAllowTakeCheck) {
    holderAllowTakeCheck.addEventListener('change', () => {
      if (!editor.holderOpts) editor.holderOpts = { items: [], allowTake: true, showFloat: true };
      editor.holderOpts.allowTake = Boolean(holderAllowTakeCheck.checked);
      markEditorDirty();
    });
  }
  if (holderShowFloatCheck) {
    holderShowFloatCheck.addEventListener('change', () => {
      if (!editor.holderOpts) editor.holderOpts = { items: [], allowTake: true, showFloat: true };
      editor.holderOpts.showFloat = Boolean(holderShowFloatCheck.checked);
      markEditorDirty();
    });
  }

  // Viewable modal & Dialogue close controls
  closeViewableX.addEventListener('click', closeViewable);
  closeViewableBtn.addEventListener('click', closeViewable);
  viewableModal.addEventListener('click', e => {
    if (e.target === viewableModal) closeViewable();
  });
  dialogueBox.addEventListener('click', hideDialogue);

  // Linked square canvas dimension steppers (8-32px; locked on LIGHT GLOW and BIG THING)
  const stepSize = delta => {
    if (isLightGlowMode()) {
      setEditorMsg('LIGHT GLOW USES 19x19 + 38x38 CELLS');
      SFX.playError();
      return;
    }
    if (isBigThingMode()) {
      setEditorMsg('BIG THING USES 38x38 (57x57 FOR VERY BIG)');
      SFX.playError();
      return;
    }
    const prevSize = editor.size;
    setEditorSize(editor.size + delta, false);
    if (editor.size === prevSize) {
      SFX.playError();
    }
  };
  const commitSizeInput = inp => {
    if (isLightGlowMode()) {
      inp.value = String(editor.size);
      setEditorMsg('LIGHT GLOW USES 19x19 + 38x38 CELLS');
      SFX.playError();
      return;
    }
    if (isBigThingMode()) {
      inp.value = String(editor.size);
      setEditorMsg('BIG THING USES 38x38 (57x57 FOR VERY BIG)');
      SFX.playError();
      return;
    }
    const val = parseInt(inp.value, 10);
    if (Number.isFinite(val)) {
      setEditorSize(val, true);
    } else {
      inp.value = String(editor.size);
      setEditorMsg('INVALID SIZE');
      SFX.playError();
    }
  };

  sizeDecBtn.addEventListener('click', () => stepSize(-1));
  sizeIncBtn.addEventListener('click', () => stepSize(1));
  sizeDecBtn2.addEventListener('click', () => stepSize(-1));
  sizeIncBtn2.addEventListener('click', () => stepSize(1));
  sizeValInput.addEventListener('change', () => commitSizeInput(sizeValInput));
  sizeValInput2.addEventListener('change', () => commitSizeInput(sizeValInput2));

  edZoomOutBtn.addEventListener('click', () => {
    const prevZoom = editor.zoom;
    setEditorZoom(editor.zoom - (editor.zoom >= 24 ? 2 : 1));
    if (editor.zoom === prevZoom) SFX.playError();
  });
  edZoomInBtn.addEventListener('click', () => {
    const prevZoom = editor.zoom;
    setEditorZoom(editor.zoom + (editor.zoom >= 24 ? 2 : 1));
    if (editor.zoom === prevZoom) SFX.playError();
  });
  edZoomFitBtn.addEventListener('click', fitEditorZoom);

  // Middle-click or Space+Drag pan on editor canvas stage (laptop-friendly!)
  const stopEditorPan = e => {
    if (!editor.panning) return;
    editor.panning = false;
    editorStageScroll.classList.remove('panning');
    if (e) {
      try { editorStageScroll.releasePointerCapture(e.pointerId); } catch (_) {}
    }
  };
  editorStageScroll.addEventListener('pointerdown', e => {
    if (e.button !== 1 && !(e.button === 0 && editor.spacePan)) return;
    e.preventDefault();
    editor.panning = true;
    editor.panStartX = e.clientX;
    editor.panStartY = e.clientY;
    editor.panOriginX = editor.panX;
    editor.panOriginY = editor.panY;
    editorStageScroll.classList.add('panning');
    try { editorStageScroll.setPointerCapture(e.pointerId); } catch (_) {}
  });
  editorStageScroll.addEventListener('pointermove', e => {
    if (!editor.panning) return;
    editor.panX = editor.panOriginX + (e.clientX - editor.panStartX);
    editor.panY = editor.panOriginY + (e.clientY - editor.panStartY);
    applyEditorPanTransform();
  });
  editorStageScroll.addEventListener('pointerup', stopEditorPan);
  editorStageScroll.addEventListener('pointercancel', stopEditorPan);

  const stepEditorBrushWheel = createWheelStepper(44);
  const stepEditorZoomWheel = createWheelStepper(40);
  const stepEditorPinchZoom = createWheelStepper(24);

  // Physical Ctrl + Scroll anywhere inside Create Editor changes brush size;
  // Trackpad pinch-to-zoom (e.ctrlKey without physical Ctrl key held) zooms smoothly instead!
  editorModal.addEventListener('wheel', e => {
    if (editor.modCtrl) {
      e.preventDefault();
      const dir = stepEditorBrushWheel(e);
      if (dir !== 0) setEditorBrushSize(editor.brushSize + dir, true);
    } else if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const dir = stepEditorPinchZoom(e);
      if (dir !== 0) {
        const step = editor.zoom >= 24 ? 2 : 1;
        setEditorZoom(editor.zoom + dir * step, e.clientX, e.clientY);
      }
    }
  }, { passive: false });

  editorStageScroll.addEventListener('wheel', e => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey || editor.modCtrl) return;
    const { dx, dy } = normalizeWheelDelta(e);
    // Shift + Scroll or horizontal two-finger trackpad swipe pans the zoomed canvas
    if (e.shiftKey || (Math.abs(dx) > 0.5 && Math.abs(dx) >= Math.abs(dy) * 0.65)) {
      editor.panX -= dx || dy;
      editor.panY -= e.shiftKey ? 0 : dy;
      applyEditorPanTransform();
      return;
    }
    const dir = stepEditorZoomWheel(e);
    if (dir !== 0) {
      const step = editor.zoom >= 24 ? 2 : 1;
      setEditorZoom(editor.zoom + dir * step, e.clientX, e.clientY);
    }
  }, { passive: false });

  // Tool Rail
  document.querySelectorAll('.tool-btn[data-tool]').forEach(btn => {
    btn.addEventListener('click', () => setEditorTool(btn.dataset.tool));
  });

  deselectBtn.addEventListener('click', () => {
    if (!clearEditorSelection(true, true)) {
      setEditorMsg('NO ACTIVE SELECTION');
      SFX.playError();
    }
  });

  // Selection RotSprite Context Bar
  if (rotAlgoRotSpriteBtn) {
    rotAlgoRotSpriteBtn.addEventListener('click', () => setEditorRotMode('rotsprite'));
  }
  if (rotAlgoFastBtn) {
    rotAlgoFastBtn.addEventListener('click', () => setEditorRotMode('nearest'));
  }
  if (rotStepM90Btn) {
    rotStepM90Btn.addEventListener('click', () => stepFloatingRotation(-90));
  }
  if (rotStepM15Btn) {
    rotStepM15Btn.addEventListener('click', () => stepFloatingRotation(-15));
  }
  if (rotStepP15Btn) {
    rotStepP15Btn.addEventListener('click', () => stepFloatingRotation(15));
  }
  if (rotStepP90Btn) {
    rotStepP90Btn.addEventListener('click', () => stepFloatingRotation(90));
  }
  if (selScaleResetBtn) {
    selScaleResetBtn.addEventListener('click', () => resetFloatingTransform(false));
  }
  if (rotResetBtn) {
    rotResetBtn.addEventListener('click', () => setFloatingRotation(0, true));
  }
  if (selRotSlider) {
    selRotSlider.addEventListener('input', () => {
      setFloatingRotation(Number(selRotSlider.value) || 0, true);
    });
    selRotSlider.addEventListener('change', () => selRotSlider.blur());
    selRotSlider.addEventListener('pointerup', () => selRotSlider.blur());
  }
  if (selRotCancelBtn) {
    selRotCancelBtn.addEventListener('click', () => cancelFloatingSelection(true));
  }
  if (selRotApplyBtn) {
    selRotApplyBtn.addEventListener('click', () => {
      if (commitFloatingSelection(true)) {
        refreshEditorAll();
        setEditorMsg('APPLIED TRANSFORM');
      }
    });
  }

  brushSizeBtn.addEventListener('click', () => {
    const presets = [1, 2, 3, 4, 5, 6, 8];
    const next = presets.find(v => v > editor.brushSize) || 1;
    setEditorBrushSize(next, true);
  });
  brushSizeBtn.addEventListener('contextmenu', e => {
    e.preventDefault();
    setEditorBrushSize(editor.brushSize > 1 ? editor.brushSize - 1 : 8, true);
  });

  brushShapeBtn.addEventListener('click', () => {
    setEditorBrushShape(editor.brushShape === 'square' ? 'circle' : 'square', true);
  });

  shapeFillBtn.addEventListener('click', () => {
    editor.shapeFilled = !editor.shapeFilled;
    updateShapeFillBtnUI();
  });

  mirrorXBtn.addEventListener('click', () => {
    toggleSymmetryEnabled();
  });

  symAxisHBtn.addEventListener('click', () => toggleSymmetryAxis('h'));
  symAxisVBtn.addEventListener('click', () => toggleSymmetryAxis('v'));
  symAxisD1Btn.addEventListener('click', () => toggleSymmetryAxis('d1'));
  symAxisD2Btn.addEventListener('click', () => toggleSymmetryAxis('d2'));
  symXDecBtn.addEventListener('click', () => nudgeSymmetryAxis('x', -0.5));
  symXIncBtn.addEventListener('click', () => nudgeSymmetryAxis('x', 0.5));
  symYDecBtn.addEventListener('click', () => nudgeSymmetryAxis('y', -0.5));
  symYIncBtn.addEventListener('click', () => nudgeSymmetryAxis('y', 0.5));
  symCenterBtn.addEventListener('click', () => {
    resetSymmetryCenter();
    updateSymmetryUI();
    drawEditorCanvas();
  });
  symOffBtn.addEventListener('click', () => toggleSymmetryEnabled(false));

  edGridBtn.addEventListener('click', () => {
    editor.showGrid = !editor.showGrid;
    edGridBtn.classList.toggle('active', editor.showGrid);
    drawEditorCanvas();
  });

  if (bodyGhostBtn) {
    bodyGhostBtn.addEventListener('click', () => {
      editor.showBodyGhost = !editor.showBodyGhost;
      bodyGhostBtn.classList.toggle('active', editor.showBodyGhost);
      drawEditorCanvas();
      renderEditorPreview();
    });
  }

  flipHBtn.addEventListener('click', () => {
    if (isEditorFxOpen()) cancelEditorFx(true);
    if (editorHasSelection()) {
      transformSelectedPixels('flipH');
      return;
    }
    pushUndo();
    const s = editor.size;
    const src = editor.frames[editor.frameIdx];
    const out = createEmptyPixels(s);
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        out[y * s + (s - 1 - x)] = src[y * s + x];
      }
    }
    editor.frames[editor.frameIdx] = out;
    syncLightGlowBuffers();
    refreshEditorAll();
    markEditorDirty();
  });

  flipVBtn.addEventListener('click', () => {
    if (isEditorFxOpen()) cancelEditorFx(true);
    if (editorHasSelection()) {
      transformSelectedPixels('flipV');
      return;
    }
    pushUndo();
    const s = editor.size;
    const src = editor.frames[editor.frameIdx];
    const out = createEmptyPixels(s);
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        out[(s - 1 - y) * s + x] = src[y * s + x];
      }
    }
    editor.frames[editor.frameIdx] = out;
    syncLightGlowBuffers();
    refreshEditorAll();
    markEditorDirty();
  });

  rotateBtn.addEventListener('click', () => {
    if (isEditorFxOpen()) cancelEditorFx(true);
    if (editorHasSelection()) {
      transformSelectedPixels('rotate');
      return;
    }
    pushUndo();
    const s = editor.size;
    const src = editor.frames[editor.frameIdx];
    const out = createEmptyPixels(s);
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        out[x * s + (s - 1 - y)] = src[y * s + x];
      }
    }
    editor.frames[editor.frameIdx] = out;
    syncLightGlowBuffers();
    refreshEditorAll();
    markEditorDirty();
  });

  undoBtn.addEventListener('click', doUndo);
  redoBtn.addEventListener('click', doRedo);

  clearFrameBtn.addEventListener('click', clearEditorCanvas);

  // Interactive 2D Saturation-Value Canvas
  let draggingSV = false;
  const pickSV = e => {
    const rect = svPickerWrap.getBoundingClientRect();
    editor.hsv.s = clamp((e.clientX - rect.left) / rect.width, 0, 1);
    editor.hsv.v = clamp(1 - (e.clientY - rect.top) / rect.height, 0, 1);
    setEditorColorFromHSV();
  };
  svPickerWrap.addEventListener('pointerdown', e => {
    e.preventDefault();
    draggingSV = true;
    pickSV(e);
    try { svPickerWrap.setPointerCapture(e.pointerId); } catch (_) {}
  });
  svPickerWrap.addEventListener('pointermove', e => {
    if (draggingSV) pickSV(e);
  });
  svPickerWrap.addEventListener('pointerup', e => {
    draggingSV = false;
    try { svPickerWrap.releasePointerCapture(e.pointerId); } catch (_) {}
  });

  // Interactive Hue Spectrum Bar
  let draggingHue = false;
  const pickHue = e => {
    const rect = hueBarWrap.getBoundingClientRect();
    editor.hsv.h = clamp(((e.clientX - rect.left) / rect.width) * 360, 0, 359.9);
    setEditorColorFromHSV();
  };
  hueBarWrap.addEventListener('pointerdown', e => {
    e.preventDefault();
    draggingHue = true;
    pickHue(e);
    try { hueBarWrap.setPointerCapture(e.pointerId); } catch (_) {}
  });
  hueBarWrap.addEventListener('pointermove', e => {
    if (draggingHue) pickHue(e);
  });
  hueBarWrap.addEventListener('pointerup', e => {
    draggingHue = false;
    try { hueBarWrap.releasePointerCapture(e.pointerId); } catch (_) {}
  });

  // Interactive Color Opacity Slider (directly under the Hue / Color Bar)
  let draggingAlpha = false;
  const pickAlpha = e => {
    const rect = alphaBarWrap.getBoundingClientRect();
    const frac = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    setEditorAlpha(frac);
  };
  alphaBarWrap.addEventListener('pointerdown', e => {
    e.preventDefault();
    draggingAlpha = true;
    pickAlpha(e);
    try { alphaBarWrap.setPointerCapture(e.pointerId); } catch (_) {}
  });
  alphaBarWrap.addEventListener('pointermove', e => {
    if (draggingAlpha) pickAlpha(e);
  });
  const stopAlphaDrag = e => {
    draggingAlpha = false;
    try { alphaBarWrap.releasePointerCapture(e.pointerId); } catch (_) {}
  };
  alphaBarWrap.addEventListener('pointerup', stopAlphaDrag);
  alphaBarWrap.addEventListener('pointercancel', stopAlphaDrag);

  hexInput.addEventListener('change', () => {
    const norm = normalizeHex(hexInput.value);
    if (norm) {
      setEditorColor(norm);
    } else {
      updateColorSwatchUI();
      setEditorMsg('INVALID HEX COLOR');
      SFX.playError();
    }
  });

  addSwatchBtn.addEventListener('click', () => {
    if (editor.transparent || editor.alpha <= 0.002) {
      setEditorMsg('SELECT A NON-TRANSPARENT COLOR');
      SFX.playError();
      return;
    }
    if (ensureColorInPalette(editor.color)) {
      markEditorDirty();
      setEditorMsg('ADDED SWATCH ' + editor.color.toUpperCase());
    } else {
      setEditorMsg(editor.palette.length >= 64 ? 'PALETTE FULL (64 MAX)' : 'COLOR ALREADY IN PALETTE');
      SFX.playError();
    }
  });

  resetPaletteBtn.addEventListener('click', () => {
    editor.palette = BASE_PALETTE.slice();
    renderPaletteSwatches();
    markEditorDirty();
    setEditorMsg('PALETTE RESET');
  });

  // Body States & BLINK/TALK Overlay vs Full Sprite Mode
  bodyStateTabs.addEventListener('click', e => {
    const btn = e.target.closest('button[data-bstate]');
    if (btn) selectBodyState(btn.dataset.bstate);
  });
  if (bodyCelModeOverlayBtn) {
    bodyCelModeOverlayBtn.addEventListener('click', () => {
      setEditorBodyCelMode(editor.bodyState === 'RUN' ? 'WALK' : 'OVERLAY');
      SFX.playButton('soft');
    });
  }
  if (bodyCelModeSyncBtn) {
    bodyCelModeSyncBtn.addEventListener('click', () => {
      setEditorBodyCelMode(editor.bodyState === 'RUN' ? 'STAND' : 'SYNC');
      SFX.playButton('soft');
    });
  }
  if (bodyCelModeReplaceBtn) {
    bodyCelModeReplaceBtn.addEventListener('click', () => {
      setEditorBodyCelMode(editor.bodyState === 'RUN' ? 'HOLD' : 'REPLACE');
      SFX.playButton('soft');
    });
  }
  if (bodyMatchStandBtn) {
    bodyMatchStandBtn.addEventListener('click', () => {
      if (!isBodyRigMode()) return;
      const st = editor.bodyState;
      if (st !== 'BLINK' && st !== 'TALK') return;
      const standList = editor.stateFrames.STAND;
      if (!Array.isArray(standList) || standList.length <= 1) return;
      if (isEditorFxOpen()) cancelEditorFx(true);
      clearEditorSelection(true);
      const policy = getEditorCelPolicy();
      const targetCount = Math.min(standList.length, policy.max || 16);
      if (editor.frames.length >= targetCount) {
        setEditorMsg(`ALREADY HAS ${editor.frames.length} CELS`);
        return;
      }
      pushUndo(true);
      const seed = hasAnyPixel(editor.frames[0]) ? editor.frames[0] : null;
      const offs = seed ? computeOverlayFollowOffsets(standList, editor.frames, editor.size) : null;
      while (editor.frames.length < targetCount) {
        const k = editor.frames.length;
        const off = (offs && offs[k]) || { dx: 0, dy: 0 };
        editor.frames.push(seed ? shiftPixelBuffer(seed, editor.size, off.dx, off.dy) : createEmptyPixels(editor.size));
      }
      editor.stateFrames[st] = editor.frames;
      markEditorDirty();
      updateBodyStateTabDots();
      refreshEditorAll();
      SFX.playButton('soft');
      setEditorMsg(seed ? `MATCHED & AUTO-ALIGNED ${targetCount} CELS` : `CREATED ${targetCount} MATCHING CELS`);
    });
  }
  if (bodyCopyStandBtn) {
    bodyCopyStandBtn.addEventListener('click', () => {
      if (!isBodyRigMode()) return;
      if (isEditorFxOpen()) cancelEditorFx(true);
      const st = editor.bodyState;
      if (st !== 'BLINK' && st !== 'TALK' && st !== 'CREATE' && st !== 'RUN') return;
      const walkList = editor.stateFrames.WALK;
      const useWalk = st === 'RUN' && Array.isArray(walkList) && walkList.some(f => hasAnyPixel(f));
      const srcList = useWalk ? walkList : editor.stateFrames.STAND;
      const srcBase = Array.isArray(srcList) && srcList.length > 0
        ? (srcList[editor.frameIdx % srcList.length] || srcList[0])
        : null;
      if (!srcBase) return;
      clearEditorSelection(true);
      pushUndo();
      editor.frames[editor.frameIdx] = srcBase.slice();
      markEditorDirty();
      updateBodyStateTabDots();
      refreshEditorAll();
      SFX.playButton('soft');
      setEditorMsg(`COPIED ${useWalk ? 'WALK' : 'STAND'} INTO ${st}`);
    });
  }

  // Timeline Controls
  prevFrameBtn.addEventListener('click', () => {
    clearEditorSelection(true);
    if (isLightGlowMode()) {
      selectLightGlowCell(editor.lightGlowCell === 0 ? 1 : 0, true);
      return;
    }
    if (isEditorSingleCelMode()) {
      setEditorMsg(getEditorCelPolicy().reason);
      SFX.playError();
      return;
    }
    if (isBodyRigMode()) {
      if (editor.frameIdx > 0) {
        editor.frameIdx--;
      } else {
        const curStIdx = BODY_STATES.indexOf(editor.bodyState);
        const prevSt = BODY_STATES[(curStIdx - 1 + BODY_STATES.length) % BODY_STATES.length];
        editor.bodyState = prevSt;
        syncActiveFramesFromState();
        editor.frameIdx = editor.frames.length - 1;
      }
      updateBodyStateTabDots();
      updatePreviewHeaderUI();
      if (isEditorFxOpen()) refreshEditorFxAfterFrameSwitch();
      refreshEditorAll();
      return;
    }
    if (editor.frames.length <= 1) {
      setEditorMsg('ONLY 1 CEL');
      SFX.playError();
      return;
    }
    editor.frameIdx = (editor.frameIdx - 1 + editor.frames.length) % editor.frames.length;
    if (isEditorFxOpen()) refreshEditorFxAfterFrameSwitch();
    refreshEditorAll();
  });

  nextFrameBtn.addEventListener('click', () => {
    clearEditorSelection(true);
    if (isLightGlowMode()) {
      selectLightGlowCell(editor.lightGlowCell === 0 ? 1 : 0, true);
      return;
    }
    if (isEditorSingleCelMode()) {
      setEditorMsg(getEditorCelPolicy().reason);
      SFX.playError();
      return;
    }
    if (isBodyRigMode()) {
      if (editor.frameIdx < editor.frames.length - 1) {
        editor.frameIdx++;
      } else {
        const curStIdx = BODY_STATES.indexOf(editor.bodyState);
        const nextSt = BODY_STATES[(curStIdx + 1) % BODY_STATES.length];
        editor.bodyState = nextSt;
        syncActiveFramesFromState();
        editor.frameIdx = 0;
      }
      updateBodyStateTabDots();
      updatePreviewHeaderUI();
      if (isEditorFxOpen()) refreshEditorFxAfterFrameSwitch();
      refreshEditorAll();
      return;
    }
    if (editor.frames.length <= 1) {
      setEditorMsg('ONLY 1 CEL');
      SFX.playError();
      return;
    }
    editor.frameIdx = (editor.frameIdx + 1) % editor.frames.length;
    if (isEditorFxOpen()) refreshEditorFxAfterFrameSwitch();
    refreshEditorAll();
  });

  addFrameBtn.addEventListener('click', () => {
    if (isEditorFxOpen()) cancelEditorFx(true);
    clearEditorSelection(true);
    const policy = getEditorCelPolicy();
    if (policy.single || policy.mode === 'fixed' || editor.frames.length >= policy.max) {
      setEditorMsg(policy.reason || `MAX ${policy.max} CELS`);
      SFX.playError();
      return;
    }
    editor.frames.splice(editor.frameIdx + 1, 0, createEmptyPixels(editor.size));
    editor.frameIdx++;
    refreshEditorAll();
    markEditorDirty();
  });

  dupFrameBtn.addEventListener('click', () => {
    if (isEditorFxOpen()) cancelEditorFx(true);
    clearEditorSelection(true);
    const policy = getEditorCelPolicy();
    if (policy.single || policy.mode === 'fixed' || editor.frames.length >= policy.max) {
      setEditorMsg(policy.reason || `MAX ${policy.max} CELS`);
      SFX.playError();
      return;
    }
    const copy = editor.frames[editor.frameIdx].slice();
    editor.frames.splice(editor.frameIdx + 1, 0, copy);
    editor.frameIdx++;
    refreshEditorAll();
    markEditorDirty();
  });

  delFrameBtn.addEventListener('click', () => {
    if (isEditorFxOpen()) cancelEditorFx(true);
    clearEditorSelection(true);
    if (isLightGlowMode()) {
      const cur = editor.frames[0];
      if (!cur || !cur.some(Boolean)) {
        setEditorMsg('CANVAS EMPTY');
        SFX.playError();
        return;
      }
      pushUndo();
      editor.frames[0] = createEmptyPixels(editor.size);
      syncLightGlowBuffers();
      refreshEditorAll();
      markEditorDirty();
      return;
    }
    if (isBigBackFrontMode() || editor.type === 'CHANGING') {
      const cur = editor.frames[editor.frameIdx];
      if (!cur || !cur.some(Boolean)) {
        setEditorMsg('CANVAS EMPTY');
        SFX.playError();
        return;
      }
      pushUndo();
      editor.frames[editor.frameIdx] = createEmptyPixels(editor.size);
      refreshEditorAll();
      markEditorDirty();
      setEditorMsg(
        isBigBackFrontMode()
          ? (editor.frameIdx === 1 ? 'CLEARED FRONT CELL' : 'CLEARED BACK CELL')
          : (editor.frameIdx === 1 ? 'CLEARED CELL 2' : 'CLEARED CELL 1')
      );
      return;
    }
    if (editor.frames.length <= 1) {
      const cur = editor.frames[0];
      if (!cur || !cur.some(Boolean)) {
        setEditorMsg('CANVAS EMPTY');
        SFX.playError();
        return;
      }
      pushUndo();
      editor.frames[0] = createEmptyPixels(editor.size);
    } else {
      editor.frames.splice(editor.frameIdx, 1);
      editor.frameIdx = clamp(editor.frameIdx, 0, editor.frames.length - 1);
    }
    refreshEditorAll();
    markEditorDirty();
  });

  onionBtn.addEventListener('click', () => {
    editor.onionSkin = !editor.onionSkin;
    onionBtn.classList.toggle('active', editor.onionSkin);
    drawEditorCanvas();
  });

  playAnimBtn.addEventListener('click', () => {
    editor.playing = !editor.playing;
    editor.previewAcc = 0;
    editor.previewIdx = editor.frameIdx;
    updatePreviewHeaderUI();
    renderEditorPreview();
  });

  const stepFps = delta => {
    const policy = getEditorCelPolicy();
    if (policy.single || (policy.mode === 'fixed' && !policy.animated)) {
      setEditorMsg(policy.reason || 'FPS LOCKED');
      SFX.playError();
      return;
    }
    const prevFps = getEditorActiveFps();
    setEditorActiveFps(prevFps + delta);
    if (getEditorActiveFps() === prevFps) {
      SFX.playError();
    }
  };
  fpsDecBtn.addEventListener('click', () => stepFps(-1));
  fpsIncBtn.addEventListener('click', () => stepFps(1));

  previewTile1Btn.addEventListener('click', () => setEditorPreviewTileMode('1x1'));
  previewTile3Btn.addEventListener('click', () => setEditorPreviewTileMode('3x3'));

  // Import PNG, Export PNG & Clipboard Paste
  openPngBtn.addEventListener('click', () => {
    pngFileInput.value = '';
    pngFileInput.click();
  });

  pngFileInput.addEventListener('change', async e => {
    const file = e.target.files && e.target.files[0];
    if (file && !(await loadImageBlob(file))) {
      setEditorMsg('IMAGE LOAD FAILED');
      SFX.playError();
    }
  });

  if (edRightsBtn) {
    edRightsBtn.addEventListener('click', () => {
      const isOwner = !editor.creatorId || editor.creatorId === getCurrentCreatorId();
      if (!isOwner) {
        SFX.playError();
        setEditorMsg(`CREDIT LOCKED TO ${(editor.creatorName || 'CREATOR').toUpperCase()}`);
        return;
      }
      editor.allowClone = !editor.allowClone;
      updateEditorRightsUI();
      markEditorDirty();
      setEditorMsg(editor.allowClone ? 'REMIXABLE' : 'LOCKED');
    });
  }

  if (edLiveViewBtn) {
    edLiveViewBtn.addEventListener('click', () => {
      const next = !(state.showLiveCreateView !== false && state.shareLiveCreate !== false);
      state.showLiveCreateView = next;
      state.shareLiveCreate = next;
      savePrefsNow();
      updateEditorLiveViewUI();
      SFX.playButton('soft');
      emitWorldEvent('prefs:live-create-changed', {
        source: 'editor',
        showChanged: true,
        shareChanged: true,
        showLiveCreateView: next,
        shareLiveCreate: next
      });
      setEditorMsg(next ? 'LIVE CREATE VIEW ON' : 'LIVE CREATE VIEW OFF');
    });
  }
  onWorldEvent('prefs:live-create-changed', () => {
    updateEditorLiveViewUI();
  });
  updateEditorLiveViewUI();

  const guardEditorExport = () => {
    const curSp = editor.editingId
      ? getSpriteById(editor.editingId)
      : { creatorId: editor.creatorId, creatorName: editor.creatorName, allowClone: editor.allowClone };
    if (!canExportSprite(curSp)) {
      SFX.playError();
      setEditorMsg(`EXPORT LOCKED BY ${getSpriteCreatorLabel(curSp)}`);
      return false;
    }
    return true;
  };

  const getSafeExportName = () => (
    (spriteNameInput.value || 'sprite').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '_') || 'sprite'
  );

  exportPngBtn.addEventListener('click', () => {
    if (!guardEditorExport()) return;
    const safeName = getSafeExportName();
    if (editor.type === 'FARBACK') {
      const layers = (editor.farbackOpts && Array.isArray(editor.farbackOpts.layers)) ? editor.farbackOpts.layers : [];
      const firstL = layers.find(l => l && l.pixels && l.pixels.w > 0 && l.pixels.h > 0);
      const fw = firstL ? firstL.pixels.w : 256;
      const fh = firstL ? firstL.pixels.h : 128;
      const c = document.createElement('canvas');
      c.width = fw;
      c.height = fh;
      const cCtx = c.getContext('2d');
      cCtx.imageSmoothingEnabled = false;
      renderFarbackPreviewToCanvas(cCtx, fw, fh, layers, null);
      downloadCanvasAsPng(c, `${safeName}.png`);
      SFX.playCreateSuccess();
      setEditorMsg(`EXPORTED ${fw}×${fh} PNG`);
      return;
    }
    const c = pixelsToCanvas(getCompositeFramePixels(), editor.size);
    downloadCanvasAsPng(c, `${safeName}.png`);
    SFX.playCreateSuccess();
    setEditorMsg(`EXPORTED ${c.width}×${c.height} PNG`);
  });

  if (exportSheetBtn) {
    exportSheetBtn.addEventListener('click', () => {
      if (!guardEditorExport()) return;
      const safeName = getSafeExportName();

      // 1. BODY rigs: export all populated animation states as a clean Aseprite/GameMaker grid (1 row per state)
      if (isBodyRigMode()) {
        const sz = editor.size;
        const activeComposite = editor.frames.map((fr, idx) => (idx === editor.frameIdx ? getCompositeFramePixels() : fr));

        const rows = [];
        for (let s = 0; s < BODY_STATES.length; s++) {
          const st = BODY_STATES[s];
          const list = st === editor.bodyState ? activeComposite : editor.stateFrames[st];
          if (Array.isArray(list) && list.length > 0 && list.some(fr => Array.isArray(fr) && hasAnyPixel(fr))) {
            rows.push({ state: st, frames: list });
          }
        }
        if (rows.length === 0) {
          rows.push({ state: editor.bodyState || 'STAND', frames: activeComposite.length ? activeComposite : [createEmptyPixels(sz)] });
        }

        const cols = Math.max(1, ...rows.map(r => r.frames.length));
        const sheet = document.createElement('canvas');
        sheet.width = sz * cols;
        sheet.height = sz * rows.length;
        const sCtx = sheet.getContext('2d');
        sCtx.imageSmoothingEnabled = false;
        for (let r = 0; r < rows.length; r++) {
          const list = rows[r].frames;
          for (let c = 0; c < list.length; c++) {
            const fr = list[c];
            if (!Array.isArray(fr) || !hasAnyPixel(fr)) continue;
            const fc = pixelsToCanvas(fr, sz);
            sCtx.drawImage(fc, c * sz, r * sz, sz, sz);
          }
        }
        downloadCanvasAsPng(sheet, `${safeName}_sheet_${cols}x${rows.length}_${sz}px.png`);
        SFX.playCreateSuccess();
        setEditorMsg(`EXPORTED ${sheet.width}×${sheet.height} SHEET (${cols}×${rows.length} · ${sz}PX)`);
        return;
      }

      // 2. LIGHT GLOW: export both 19x19 fixture (centered in 38x38) + 38x38 glow halo side-by-side
      if (isLightGlowMode()) {
        const basePx = editor.lightGlowCell === 0 ? getCompositeFramePixels() : editor.baseLightPixels;
        const glowPx = editor.lightGlowCell === 1 ? getCompositeFramePixels() : editor.glowPixels;
        const cellSz = LIGHT_GLOW_SIZE;
        const sheet = document.createElement('canvas');
        sheet.width = cellSz * 2;
        sheet.height = cellSz;
        const sCtx = sheet.getContext('2d');
        sCtx.imageSmoothingEnabled = false;
        const baseC = pixelsToCanvas(basePx, TILE);
        const pad = Math.floor((cellSz - TILE) * 0.5);
        sCtx.drawImage(baseC, pad, pad, TILE, TILE);
        const glowC = pixelsToCanvas(glowPx, cellSz);
        sCtx.drawImage(glowC, cellSz, 0, cellSz, cellSz);
        downloadCanvasAsPng(sheet, `${safeName}_sheet_2f_${cellSz}px.png`);
        SFX.playCreateSuccess();
        setEditorMsg(`EXPORTED ${sheet.width}×${sheet.height} SHEET (2F · ${cellSz}PX)`);
        return;
      }

      // 3. FARBACK: export all painted parallax layers side-by-side in a horizontal strip
      if (editor.type === 'FARBACK') {
        const layers = (editor.farbackOpts && Array.isArray(editor.farbackOpts.layers)) ? editor.farbackOpts.layers : [];
        const rawCanvases = [];
        for (let i = 0; i < layers.length; i++) {
          const lc = getSceneryLayerRawCanvas(layers[i]);
          if (lc && lc.width > 0 && lc.height > 0) rawCanvases.push(lc);
        }
        if (rawCanvases.length === 0) {
          const c = document.createElement('canvas');
          c.width = 256;
          c.height = 128;
          renderFarbackPreviewToCanvas(c.getContext('2d'), 256, 128, layers, null);
          downloadCanvasAsPng(c, `${safeName}_sheet_1f.png`);
          SFX.playCreateSuccess();
          setEditorMsg(`EXPORTED 256×128 SHEET`);
          return;
        }
        const cellW = Math.max(...rawCanvases.map(c => c.width));
        const cellH = Math.max(...rawCanvases.map(c => c.height));
        const sheet = document.createElement('canvas');
        sheet.width = cellW * rawCanvases.length;
        sheet.height = cellH;
        const sCtx = sheet.getContext('2d');
        sCtx.imageSmoothingEnabled = false;
        for (let i = 0; i < rawCanvases.length; i++) {
          sCtx.drawImage(rawCanvases[i], i * cellW, 0, cellW, cellH);
        }
        downloadCanvasAsPng(sheet, `${safeName}_sheet_${rawCanvases.length}l.png`);
        SFX.playCreateSuccess();
        setEditorMsg(`EXPORTED ${sheet.width}×${sheet.height} SHEET (${rawCanvases.length} LAYERS)`);
        return;
      }

      // 4. Standard multi-cel sprites (SOLID, MOTION, DYNAMIC, INTERACTING, CHANGING, BIG_THING, etc.)
      const frames = editor.frames.map((fr, idx) => (idx === editor.frameIdx ? getCompositeFramePixels() : fr));
      const sz = editor.size;
      const count = Math.max(1, frames.length);
      const sheet = document.createElement('canvas');
      sheet.width = sz * count;
      sheet.height = sz;
      const sCtx = sheet.getContext('2d');
      sCtx.imageSmoothingEnabled = false;
      for (let i = 0; i < frames.length; i++) {
        const fc = pixelsToCanvas(frames[i], sz);
        sCtx.drawImage(fc, i * sz, 0, sz, sz);
      }
      downloadCanvasAsPng(sheet, `${safeName}_sheet_${count}f_${sz}px.png`);
      SFX.playCreateSuccess();
      setEditorMsg(`EXPORTED ${sheet.width}×${sheet.height} SHEET (${count}F · ${sz}PX)`);
    });
  }

  if (exportGifBtn) {
    exportGifBtn.addEventListener('click', async () => {
      if (!guardEditorExport()) return;
      try {
        const { encodePixelFramesToGifBlob } = await import('./gifEncoder.js');
        const baseFrames = editor.frames.map((fr, idx) => (idx === editor.frameIdx ? getCompositeFramePixels() : fr));
        let seq = baseFrames.slice();
        if (editor.animMode === 'PINGPONG' && baseFrames.length > 2) {
          for (let i = baseFrames.length - 2; i >= 1; i--) seq.push(baseFrames[i]);
        }
        const scale = editor.size <= 32 ? 4 : 3;
        const fps = getEditorActiveFps();
        const blob = encodePixelFramesToGifBlob(seq, editor.size, editor.size, fps, scale);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const safeName = (spriteNameInput.value || 'sprite').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '_') || 'sprite';
        a.download = `${safeName}.gif`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2500);
        SFX.playCreateSuccess();
      } catch (err) {
        SFX.playError();
        setEditorMsg('GIF EXPORT FAILED');
        showToast('GIF EXPORT FAILED', { tone: 'error' });
      }
    });
  }

  const edExportMenu = document.getElementById('edExportMenu');
  if (edExportMenu) {
    edExportMenu.addEventListener('click', e => {
      if (e.target && e.target.closest && e.target.closest('.ed-pop-menu-list button')) {
        edExportMenu.open = false;
      }
    });
    document.addEventListener('pointerdown', e => {
      if (edExportMenu.open && !edExportMenu.contains(e.target)) {
        edExportMenu.open = false;
      }
    });
  }

  pasteBtn.addEventListener('click', async () => {
    const res = await readSystemClipboardIntoEditor(true);
    if (res.handled) {
      if (res.source === 'internal') pasteEditorClipboard();
      return;
    }
    if (editor.clipboard) {
      pasteEditorClipboard();
      return;
    }
    setEditorMsg('PRESS CTRL+V OR DROP IMAGE');
    SFX.playError();
  });

  // Drag & Drop image files directly from your computer onto the Create Editor
  let dropDepth = 0;
  editorModal.addEventListener('dragenter', e => {
    if (!editorModal.classList.contains('open')) return;
    if (e.dataTransfer && (Array.from(e.dataTransfer.types || []).includes('Files') || e.dataTransfer.items?.length)) {
      e.preventDefault();
      dropDepth++;
      editorModal.classList.add('drag-over');
    }
  });
  editorModal.addEventListener('dragover', e => {
    if (!editorModal.classList.contains('open')) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  });
  editorModal.addEventListener('dragleave', () => {
    dropDepth = Math.max(0, dropDepth - 1);
    if (dropDepth === 0) editorModal.classList.remove('drag-over');
  });
  editorModal.addEventListener('drop', async e => {
    if (!editorModal.classList.contains('open')) return;
    e.preventDefault();
    dropDepth = 0;
    editorModal.classList.remove('drag-over');
    const dt = e.dataTransfer;
    if (!dt) return;

    const files = Array.from(dt.files || [])
      .filter(isLikelyImageFile)
      .sort((a, b) => rankImageMime(a.type) - rankImageMime(b.type));
    if (files.length > 0) {
      const ok = await loadImageBlobCandidates(files);
      if (!ok) {
        setEditorMsg('IMAGE LOAD FAILED');
        SFX.playError();
      }
      return;
    }
    const htmlUrl = extractDataImageUrlFromText(dt.getData('text/html') || '');
    const txtUrl = extractDataImageUrlFromText(dt.getData('text/plain') || '');
    const url = htmlUrl || txtUrl;
    if (url) {
      const ok = await loadImageSource(url);
      if (!ok) {
        setEditorMsg('IMAGE LOAD FAILED');
        SFX.playError();
      }
      return;
    }
    setEditorMsg('DROP AN IMAGE FILE');
    SFX.playError();
  });

  // Strip Slicer controls
  stripFrameWidthInput.addEventListener('input', () => {
    if (!editor.pendingStripImg) return;
    const w = editor.pendingStripImg.naturalWidth || editor.pendingStripImg.width;
    const h = editor.pendingStripImg.naturalHeight || editor.pendingStripImg.height;
    const fw = clamp(parseInt(stripFrameWidthInput.value, 10) || h, 1, w);
    const count = Math.max(1, Math.floor(w / fw));
    stripInfo.textContent = `STRIP ${w}x${h} (${count}F)`;
  });

  sliceStripBtn.addEventListener('click', () => {
    const img = editor.pendingStripImg;
    if (!img) return;
    if (isEditorFxOpen()) cancelEditorFx(true);
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const fw = clamp(parseInt(stripFrameWidthInput.value, 10) || h, 1, w);
    const policy = getEditorCelPolicy();
    const maxSlice = policy.single ? 1 : policy.max;
    const count = clamp(Math.floor(w / fw), 1, maxSlice);
    const sliced = [];
    const removeBg = Boolean(removeBgPasteCheck && removeBgPasteCheck.checked);
    for (let i = 0; i < count; i++) {
      sliced.push(extractPixelsFromImageRect(img, i * fw, 0, fw, h, editor.size, fitPasteCheck.checked, removeBg));
    }
    clearEditorSelection(false);
    pushUndo();
    if (isLightGlowMode()) {
      editor.frames = [sliced[0]];
      syncLightGlowBuffers();
    } else if (isBigBackFrontMode()) {
      while (sliced.length < 2) sliced.push(createEmptyPixels(editor.size));
      editor.frames = sliced.slice(0, 2);
    } else {
      editor.frames = sliced;
      if (isBodyRigMode()) editor.stateFrames[editor.bodyState] = sliced;
    }
    editor.frameIdx = 0;
    editor.previewIdx = 0;
    editor.pendingStripImg = null;
    stripBar.classList.remove('visible');
    rebuildPaletteFromEditorArt(editor.palette);
    refreshEditorAll();
    markEditorDirty();
    setEditorMsg(`SLICED ${count} FRAMES`);
  });

  fitStripBtn.addEventListener('click', () => {
    const img = editor.pendingStripImg;
    if (!img) return;
    if (isEditorFxOpen()) cancelEditorFx(true);
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const removeBg = Boolean(removeBgPasteCheck && removeBgPasteCheck.checked);
    const extracted = extractPixelsFromImageRect(img, 0, 0, w, h, editor.size, fitPasteCheck.checked, removeBg);
    editor.pendingStripImg = null;
    stripBar.classList.remove('visible');
    pastePixelsAsFloatingSelection(extracted, `${removeBg ? 'CUTOUT' : 'FITTED'} ${w}x${h}`);
  });

  dismissStripBtn.addEventListener('click', () => {
    editor.pendingStripImg = null;
    stripBar.classList.remove('visible');
  });
}

export function initEditorClipboardEvents() {
  /* Global clipboard copy/cut/paste handlers for cel-to-cel & external image Ctrl+V */
  window.addEventListener('copy', e => {
    if (editor.writingClipboard) return;
    if (!editorModal.classList.contains('open')) return;
    if (sceneryModal && sceneryModal.classList.contains('open')) return;
    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    const stamp = copyEditorSelection(false);
    if (stamp && e.clipboardData) {
      e.preventDefault();
      e.clipboardData.setData('text/plain', stamp);
    }
  });

  window.addEventListener('cut', e => {
    if (editor.writingClipboard) return;
    if (!editorModal.classList.contains('open')) return;
    if (sceneryModal && sceneryModal.classList.contains('open')) return;
    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    const stamp = copyEditorSelection(true);
    if (stamp && e.clipboardData) {
      e.preventDefault();
      e.clipboardData.setData('text/plain', stamp);
    }
  });

  window.addEventListener('paste', async e => {
    if (!editorModal.classList.contains('open')) return;
    if (sceneryModal && sceneryModal.classList.contains('open')) return;
    const tag = document.activeElement && document.activeElement.tagName;
    const inpType = tag === 'INPUT' ? (document.activeElement.type || '').toLowerCase() : '';
    const isTextEdit = tag === 'TEXTAREA' || (tag === 'INPUT' && inpType !== 'checkbox' && inpType !== 'radio' && inpType !== 'range' && inpType !== 'button');
    if (isTextEdit) return;

    editor.pasteToken++;
    const cd = e.clipboardData;
    const plain = cd ? (cd.getData('text/plain') || '') : '';
    const html = cd ? (cd.getData('text/html') || '') : '';

    // Exact match to our own internal copy stamp -> preserve cel-to-cel alignment (ox, oy)
    if (editor.clipboard && plain && plain.trim() === editor.clipboard.stamp) {
      e.preventDefault();
      pasteEditorClipboard();
      return;
    }

    // Collect external image blobs from BOTH clipboardData.items AND clipboardData.files, prioritizing PNG/WebP (alpha-safe) over BMP!
    const candidates = [];
    if (cd && cd.items) {
      for (let i = 0; i < cd.items.length; i++) {
        const it = cd.items[i];
        if (!it) continue;
        const mime = String(it.type || '').toLowerCase();
        if (it.kind === 'file' && (mime.startsWith('image/') || !mime)) {
          const f = it.getAsFile();
          if (f && isLikelyImageFile(f)) {
            candidates.push({ file: f, rank: rankImageMime(f.type || mime) });
          }
        }
      }
    }
    if (cd && cd.files) {
      for (let i = 0; i < cd.files.length; i++) {
        const f = cd.files[i];
        if (f && isLikelyImageFile(f) && !candidates.some(c => c.file === f)) {
          candidates.push({ file: f, rank: rankImageMime(f.type) });
        }
      }
    }

    if (candidates.length > 0) {
      e.preventDefault();
      candidates.sort((a, b) => a.rank - b.rank);
      const ok = await loadImageBlobCandidates(candidates.map(c => c.file));
      if (!ok) {
        setEditorMsg('IMAGE LOAD FAILED');
        SFX.playError();
      }
      return;
    }

    // Support HTML <img> data-URI paste or base64 data:image URLs (browser Copy Image)
    const dataUrl = extractDataImageUrlFromText(html) || extractDataImageUrlFromText(plain);
    if (dataUrl) {
      e.preventDefault();
      const ok = await loadImageSource(dataUrl);
      if (ok) {
        editor.clipboardPreferInternal = false;
      } else {
        setEditorMsg('IMAGE LOAD FAILED');
        SFX.playError();
      }
      return;
    }

    // Fallback to internal SPRITELAB clipboard if OS clipboard had no image
    if (editor.clipboard && (editor.clipboardPreferInternal || plain.startsWith('SPRITELAB_CLIP:'))) {
      e.preventDefault();
      pasteEditorClipboard();
      return;
    }
    if (editor.clipboard) {
      e.preventDefault();
      pasteEditorClipboard();
      return;
    }
    setEditorMsg('NOTHING TO PASTE');
    SFX.playError();
  });

  initEditorFxUI();
}
