import {
  BIG_THING_MAX_HOURS,
  BIG_THING_MAX_TRANSFORM_CELLS,
  BIG_THING_SIZE,
  BODY_STATE_COLORS,
  BODY_STATES,
  defaultActOpts,
  defaultBackOpts,
  defaultBigOpts,
  defaultBodyStateModes,
  defaultCamOpts,
  defaultChangingOpts,
  defaultDynamicOpts,
  defaultEnvOpts,
  defaultFarbackOpts,
  defaultHarmOpts,
  defaultHolderOpts,
  defaultInteractOpts,
  defaultLightOpts,
  defaultLiquidOpts,
  defaultMotionOpts,
  defaultThingOpts,
  ENV_ATTR_DESC,
  getLiquidOpacity,
  getTypeDef,
  HARM_DAMAGE_MAP,
  HOLDER_MAX_ITEMS,
  isAnimatedHarmSubType,
  isDeadlyHarmSubType,
  isDynamicThingSubType,
  isEmergingHarmSubType,
  isGearType,
  isMovingHarmSubType,
  isVeryBigThingSubType,
  LIGHT_GLOW_SIZE,
  maxSizeForType,
  supportsBehindPlayer,
  supportsPoseAction,
  supportsSurfaceSound,
  TILE,
  VERY_BIG_THING_SIZE
} from '../constants.js';
import {
  actAttrNote,
  actAutoResetCheck,
  actAutoResetRow,
  behindPlayerCheck,
  behindPlayerRow,
  actChanceRow,
  actChanceSelect,
  actChangeSolidRow,
  actChangeSolidSelect,
  actCounterRow,
  actDelayRow,
  actDelaySelect,
  actDurationRow,
  actDurationSelect,
  actIntervalRow,
  actIntervalSelect,
  actMaxSpawnRow,
  actMaxSpawnSelect,
  actRangeRow,
  actRangeSelect,
  actSpawnerItemRow,
  actSpawnSpriteSelect,
  actSwitchModeRow,
  actSwitchModeSelect,
  actTargetCountSelect,
  addFrameBtn,
  backAttrNote,
  backSmartFillCheck,
  backSmartFillRow,
  bigAttrNote,
  bigClimbableCheck,
  bigClimbRow,
  bigFxRow,
  bigFxSelect,
  bigGiveItemSelect,
  bigIntervalInput,
  bigIntervalUnitSelect,
  bigPlacementRow,
  bigPlacementSelect,
  bigRepeatCheck,
  bigStartPointSelect,
  bigTransformWrap,
  bodyGhostBtn,
  bodyStateTabsWrap,
  camAttrNote,
  camHidePlayCheck,
  camHoldRow,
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
  celsStrip,
  changingAttrNote,
  changingThrowIntervalSelect,
  changingThrowItemSelect,
  changingThrowOptsWrap,
  changingTouchSoundRow,
  changingTouchSoundSelect,
  delFrameBtn,
  dupFrameBtn,
  eCtx,
  edFrameCounter,
  editorActOptsWrap,
  editorBackOptsWrap,
  editorBigOptsWrap,
  editorCamOptsWrap,
  editorCanvas,
  editorChangingOptsWrap,
  editorCustomTextInput,
  editorCustomTextLbl,
  editorCustomTextWrap,
  portalDestQuickSelect,
  portalDestQuickWrap,
  editorEnvOptsWrap,
  editorFarbackOptsWrap,
  editorHarmOptsWrap,
  editorHolderOptsWrap,
  editorLightOptsWrap,
  editorLiquidOptsWrap,
  editorMotionOptsWrap,
  editorPropOptsWrap,
  editorSubTypeSelect,
  editorThingOptsWrap,
  editorTypeBtnIcon,
  editorTypeBtnLabel,
  edSizeGroup,
  envAttrNote,
  envIntensityRow,
  envIntensitySelect,
  envWindDirSelect,
  envWindOptsWrap,
  envWindStrengthSelect,
  farbackAttrNote,
  farbackLayerOverCheck,
  farbackLayerOverRow,
  farbackMiniCtx,
  farbackMiniPreview,
  farbackSummaryNote,
  fpsStepper,
  fpsValEl,
  harmAttrNote,
  harmEmergeDirRow,
  harmEmergeDirSelect,
  harmInFrontCheck,
  harmKnockbackCheck,
  harmKnockbackWrap,
  harmMoveAxisRow,
  harmMoveAxisSelect,
  harmSolidCheck,
  harmSpeedRow,
  harmSpeedSelect,
  harmStrengthRow,
  harmStrengthSelect,
  holderAddItemBtn,
  holderAddItemSelect,
  holderAllowTakeCheck,
  holderAttrNote,
  holderShowFloatCheck,
  holderSlotsList,
  interactCelTabs,
  lightColorChip,
  lightColorInfoRow,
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
  motionKeywordsRow,
  motionReplacesBodyCheck,
  motionSoftAppearCheck,
  motionSoundSelect,
  motionSpokenCheck,
  motionStopsCheck,
  lightColorLabel,
  lightFillModeRow,
  lightFillModeSelect,
  lightGlowBehaviorSelect,
  lightGlowOptsWrap,
  lightGlowStyleSelect,
  lightPulsatingCheck,
  lightStdOptsRow,
  lightSurroundRow,
  lightSurroundSelect,
  lightThickCheck,
  lightTopNoteRow,
  liquidAttrNote,
  liquidBreathableCheck,
  liquidHazardSelect,
  liquidOpacitySlider,
  liquidOpacityVal,
  liquidThickCheck,
  nextFrameBtn,
  pCtx,
  playAnimBtn,
  playAnimIco,
  poseActionRow,
  poseActionSelect,
  prevFrameBtn,
  previewCanvas,
  previewStateLabel,
  previewTypeBadge,
  sizeValInput,
  sizeValInput2,
  stripBar,
  surfaceSoundRow,
  surfaceSoundSelect,
  thingAttrNote,
  thingClothyLayoutRow,
  thingClothyLayoutSelect,
  thingDriftyParticlesCheck,
  thingDriftyParticlesRow,
  thingFurryLayoutRow,
  thingFurryLayoutSelect,
  thingFurryRipRow,
  thingFurryRipSelect,
  thingFurryStyleRow,
  thingFurryStyleSelect,
  thingInFrontCheck,
  thingInFrontRow,
  thingLightweightCheck,
  editorModal,
  spriteNameInput,
  thingLightweightLabel,
  thingLightweightRow
} from '../dom.js';
import { emitWorldEvent } from '../events.js';
import { markEditorDirty } from './draft.js';
import { updateDynamicOptionsUI } from './dynamicUI.js';
import { updateInteractingOptionsUI } from './interactingUI.js';
import { updateSoundOptionsUI } from './soundUI.js';
import { updateInstrumentOptionsUI, updateMusicOptionsUI } from './musicUI.js';
import { renderPaletteSwatches } from './palette.js';
import {
  clearEditorSelection,
  editorHasSelection,
  getCompositeFramePixels,
  getSelectionTransformGeometry,
  isSelectionTool
} from './selection.js';
import { compileDynamicProgram, drawDynamicSpriteToThumb, evaluateDynamicFrame } from '../dynamicEngine.js';
import {
  drawInteractingAmbientPreviewFX,
  evalInteractingAutoFrame,
  INTERACT_SOUND_NAMES
} from '../interactingEngine.js';
import {
  drawMotionEffectList,
  getMotionFrameDuration,
  getMotionPlayDuration,
  resolveMotionFrameState,
  stepMotionEffectList,
  tickMotionEmitter
} from '../motionEngine.js';
import {
  defaultSizeForType,
  editor,
  getEditorActiveFps,
  getEditorBodyCelMode,
  getEditorCelPolicy,
  getEditorLightColor,
  getLightGlowPreviewCanvas,
  getSymmetryPoints,
  isBigBackFrontMode,
  isBigSingleCellMode,
  isBigThingMode,
  isBigTransformingMode,
  isBodyRigMode,
  isEditorSingleCelMode,
  isInteractingFixedTwoMode,
  isLightGlowMode,
  isMotionMode,
  isSymmetryActive,
  reframePixelsCentered,
  resetSymmetryCenter,
  selectLightGlowCell,
  setEditorMsg,
  syncActiveFramesFromState,
  syncLightGlowBuffers,
  updateBodyStateTabDots,
  updateEditorSaveControls
} from './state.js';
import { fitEditorZoom, getBrushOffsets, getEffectiveEditorTool, updateSymmetryUI } from './tools.js';
import { envSys } from '../environment.js';
import { drawScenerySkyBackdrop, renderFarbackPreviewToCanvas, renderSceneryComposite } from '../farback.js';
import { drawDefaultWireframe, drawLightGlowOverlay } from '../renderer.js';
import { findPlaceLandmarks, getActiveWorld, getSpriteById, getWorldDisplayName, getWorldFamily, state } from '../state.js';
import { syncCustomSelect } from '../ui/selects.js';
import { clamp, computeOverlayFollowOffsets, createEmptyPixels, evalEmergingHazard, evalLivelyFrameIndex, evalSparklingFadeAlpha, formatUiLabel, getCameraGadgetCanvas, getDeadlyMovingParams, hasAnyPixel, hexToRgb, pixelsToCanvas } from '../utils.js';

let _edFollowCache = { key: '', offsets: null };
function getEditorLiveFollowOffsets(stateName, standList, overlayList, activeComposite, size) {
  if (!Array.isArray(standList) || standList.length <= 1) return [{ dx: 0, dy: 0 }];
  // Build a lightweight reference/dirty cache key so live 60Hz preview never recomputes redundantly
  const ovFrames = overlayList.map((fr, idx) => (idx === editor.frameIdx ? activeComposite : fr));
  const sigParts = [stateName, size, standList.length, ovFrames.length, editor.frameIdx, editor.dirty ? 1 : 0];
  let hash = 2166136261;
  const hashFrame = fr => {
    if (!Array.isArray(fr)) return;
    for (let i = 0; i < fr.length; i += 7) {
      const v = fr[i];
      if (v) {
        hash ^= (i * 31 + v.charCodeAt(1) + v.charCodeAt(v.length - 1));
        hash = Math.imul(hash, 16777619);
      }
    }
  };
  for (let i = 0; i < standList.length; i++) hashFrame(standList[i]);
  for (let i = 0; i < ovFrames.length; i++) hashFrame(ovFrames[i]);
  const key = `${sigParts.join('|')}|${hash >>> 0}`;
  if (_edFollowCache.key === key && Array.isArray(_edFollowCache.offsets)) {
    return _edFollowCache.offsets;
  }
  const offsets = computeOverlayFollowOffsets(standList, ovFrames, size);
  _edFollowCache = { key, offsets };
  return offsets;
}

let _bodyGhostScratch = null;

export function isBodyGhostSupported() {
  return (
    editor.type === 'WEARABLE' ||
    editor.type === 'HOLDABLE' ||
    (editor.type === 'INSTRUMENT' && editor.subType === 'HOLDABLE') ||
    (editor.type === 'BODY' && editor.subType === 'MOTION')
  );
}

function getBodyGhostSource() {
  const bodySp = state.equippedBodyId ? getSpriteById(state.equippedBodyId) : null;
  if (bodySp && bodySp.type === 'BODY' && bodySp.subType !== 'MOTION') {
    const standCanvas = (bodySp._stateCanvases && bodySp._stateCanvases.STAND && bodySp._stateCanvases.STAND[0])
      || (bodySp._canvases && bodySp._canvases[0]);
    if (standCanvas) return { canvas: standCanvas, size: bodySp.size || TILE };
  }
  if (!_bodyGhostScratch) {
    _bodyGhostScratch = document.createElement('canvas');
    _bodyGhostScratch.width = TILE;
    _bodyGhostScratch.height = TILE;
  }
  const gCtx = _bodyGhostScratch.getContext('2d');
  gCtx.clearRect(0, 0, TILE, TILE);
  gCtx.imageSmoothingEnabled = false;
  drawDefaultWireframe(gCtx, TILE, TILE, 1, false, null, false, { pose: 'STAND', step: 0, hurt: false });
  return { canvas: _bodyGhostScratch, size: TILE };
}

function computeBodyGhostOffset(bodySize, gearSize, type, subType) {
  if (type === 'BODY' && subType === 'MOTION') {
    return { x: Math.round((gearSize - bodySize) * 0.5), y: gearSize - bodySize, grip: null };
  }
  if (type === 'WEARABLE') {
    const gx = Math.round((gearSize - bodySize) * 0.5);
    if (subType === 'HAT') return { x: gx, y: Math.round(gearSize * 0.25), grip: null };
    if (subType === 'FACE') return { x: gx, y: Math.round(bodySize * 0.96) - bodySize, grip: null };
    return { x: gx, y: gearSize - bodySize, grip: null };
  }
  return {
    x: Math.round(-bodySize * 0.84 + gearSize * 0.35),
    y: Math.round(-bodySize * 0.58 + gearSize * 0.65),
    grip: { x: Math.round(gearSize * 0.35), y: Math.round(gearSize * 0.65) }
  };
}

export function updateBodyGhostBtnUI() {
  if (!bodyGhostBtn) return;
  const supported = isBodyGhostSupported();
  bodyGhostBtn.style.display = supported ? 'inline-flex' : 'none';
  if (supported) {
    bodyGhostBtn.classList.toggle('active', Boolean(editor.showBodyGhost));
  }
}

export function updatePortalDestQuickUI() {
  if (!portalDestQuickWrap || !portalDestQuickSelect) return;
  const isPortal = editor.type === 'TRANSPORTING';
  portalDestQuickWrap.style.display = isPortal ? 'block' : 'none';
  if (!isPortal) return;

  const activeWorld = getActiveWorld();
  const family = getWorldFamily(activeWorld);
  const familyIds = new Set(family.map(w => w.id));
  const otherWorlds = state.worlds.filter(w => w && !familyIds.has(w.id));
  const landmarks = findPlaceLandmarks(activeWorld);

  portalDestQuickSelect.innerHTML = '';
  const addOpt = (val, label) => {
    const o = document.createElement('option');
    o.value = val;
    o.textContent = label;
    portalDestQuickSelect.appendChild(o);
  };

  addOpt('', 'SAME-WORLD PORTALS');
  if (activeWorld && activeWorld.parentWorldId) {
    addOpt('PARENT', '↑ PARENT WORLD');
  }
  for (let i = 0; i < family.length; i++) {
    const w = family[i];
    if (!w || w.id === activeWorld.id) continue;
    addOpt(w.name, w.parentWorldId ? `SUBAREA: ${w.name}` : `WORLD: ${w.name}`);
  }
  for (let i = 0; i < otherWorlds.length; i++) {
    const w = otherWorlds[i];
    const disp = getWorldDisplayName(w);
    addOpt(disp, `WORLD: ${disp}`);
  }
  for (let i = 0; i < landmarks.length; i++) {
    const lm = landmarks[i];
    addOpt(`@${lm.name}`, `PLACE: @${lm.name}`);
  }

  const curVal = String(editor.customText || '').trim();
  const match = Array.from(portalDestQuickSelect.options).find(o => o.value.toLowerCase() === curVal.toLowerCase());
  portalDestQuickSelect.value = match ? match.value : '';
  syncCustomSelect(portalDestQuickSelect);
}

export function updateHolderOptionsUI() {
  if (!editorHolderOptsWrap) return;
  const isHolder = editor.type === 'HOLDER';
  editorHolderOptsWrap.classList.toggle('visible', isHolder);
  if (!isHolder) return;

  const opts = editor.holderOpts || (editor.holderOpts = defaultHolderOpts());
  if (!Array.isArray(opts.items)) opts.items = [];
  opts.items = opts.items.filter(id => Boolean(getSpriteById(id) && id !== editor.editingId));

  if (holderAllowTakeCheck) holderAllowTakeCheck.checked = opts.allowTake !== false;
  if (holderShowFloatCheck) holderShowFloatCheck.checked = opts.showFloat !== false;
  if (holderAttrNote) {
    holderAttrNote.textContent = `${opts.items.length} / ${HOLDER_MAX_ITEMS} ITEMS`;
  }

  if (holderAddItemSelect) {
    const existingSet = new Set(opts.items);
    const available = state.sprites.filter(sp => sp && sp.id !== editor.editingId && !existingSet.has(sp.id));
    holderAddItemSelect.innerHTML = '';
    const ph = document.createElement('option');
    ph.value = '';
    ph.textContent = available.length > 0 ? 'ADD ITEM...' : 'ALL ADDED';
    holderAddItemSelect.appendChild(ph);
    for (let i = 0; i < available.length; i++) {
      const sp = available[i];
      const o = document.createElement('option');
      o.value = sp.id;
      o.textContent = `${sp.name} (${sp.type})`;
      holderAddItemSelect.appendChild(o);
    }
    holderAddItemSelect.value = '';
    syncCustomSelect(holderAddItemSelect);
    if (holderAddItemBtn) holderAddItemBtn.disabled = opts.items.length >= HOLDER_MAX_ITEMS || available.length === 0;
  }

  if (holderSlotsList) {
    holderSlotsList.innerHTML = '';
    if (opts.items.length === 0) {
      const em = document.createElement('div');
      em.className = 'holder-ed-empty';
      em.textContent = 'EMPTY';
      holderSlotsList.appendChild(em);
    } else {
      for (let i = 0; i < opts.items.length; i++) {
        const sp = getSpriteById(opts.items[i]);
        if (!sp) continue;
        const row = document.createElement('div');
        row.className = 'holder-ed-row';

        const c = document.createElement('canvas');
        const srcC = sp._canvases && sp._canvases[0];
        c.width = srcC ? srcC.width : (sp.size || 19);
        c.height = srcC ? srcC.height : (sp.size || 19);
        const cCtx = c.getContext('2d');
        cCtx.imageSmoothingEnabled = false;
        if (sp.type === 'DYNAMIC' && sp._canvases && sp._canvases.length > 0) drawDynamicSpriteToThumb(cCtx, sp, 0);
        else if (srcC) cCtx.drawImage(srcC, 0, 0);

        const nm = document.createElement('span');
        nm.className = 'holder-ed-name';
        nm.textContent = `${i + 1}. ${sp.name}`;

        const remBtn = document.createElement('button');
        remBtn.type = 'button';
        remBtn.className = 'btn holder-ed-rem';
        remBtn.textContent = '×';
        remBtn.title = `Remove ${sp.name}`;
        remBtn.addEventListener('click', () => {
          opts.items.splice(i, 1);
          updateHolderOptionsUI();
          markEditorDirty();
        });

        row.appendChild(c);
        row.appendChild(nm);
        row.appendChild(remBtn);
        holderSlotsList.appendChild(row);
      }
    }
  }
}

export function updateLightOptionsUI() {
  const isLight = editor.type === 'LIGHT';
  editorLightOptsWrap.classList.toggle('visible', isLight);
  if (!isLight) return;

  const isGlow = isLightGlowMode();
  const lc = getEditorLightColor();
  lightColorInfoRow.style.display = isGlow ? 'none' : 'flex';
  lightColorChip.style.background = lc;
  lightColorLabel.textContent = `1ST PALETTE (${lc.toUpperCase()})`;

  lightStdOptsRow.style.display = editor.subType === 'LIGHT' ? 'flex' : 'none';
  lightTopNoteRow.style.display = editor.subType === 'TOP LIGHT' ? 'block' : 'none';
  lightFillModeRow.style.display = editor.subType === 'FILL LIGHT' ? 'flex' : 'none';
  lightSurroundRow.style.display = editor.subType === 'SURROUND LIGHT' ? 'flex' : 'none';
  lightGlowOptsWrap.style.display = isGlow ? 'flex' : 'none';

  const opts = editor.lightOpts || defaultLightOpts();
  lightPulsatingCheck.checked = Boolean(opts.pulsating);
  lightThickCheck.checked = Boolean(opts.thick);
  lightFillModeSelect.value = opts.fillMode || 'FULL SCREEN';
  lightSurroundSelect.value = opts.surroundThick || 'NORMAL';
  lightGlowBehaviorSelect.value = opts.glowBehavior || 'PULSATING';
  lightGlowStyleSelect.value = opts.glowStyle || 'TRANSLUCENT';
}

export function updateEnvOptionsUI() {
  const isEnv = editor.type === 'ENVIRONMENT';
  editorEnvOptsWrap.classList.toggle('visible', isEnv);
  if (!isEnv) return;

  const sub = editor.subType || 'RAIN';
  const isWind = sub === 'WIND';
  envAttrNote.textContent = ENV_ATTR_DESC[sub] || 'Adds weather & ambient sound to the nearby area.';
  envIntensityRow.style.display = isWind ? 'none' : 'flex';
  envWindOptsWrap.style.display = isWind ? 'flex' : 'none';

  const opts = editor.envOpts || defaultEnvOpts();
  envIntensitySelect.value = opts.intensity || 'NORMAL';
  envWindDirSelect.value = opts.windDir || 'RIGHT';
  envWindStrengthSelect.value = opts.windStrength || 'STRONG';
}

export function updateLiquidOptionsUI() {
  const isLiquid = editor.type === 'LIQUID';
  editorLiquidOptsWrap.classList.toggle('visible', isLiquid);
  if (!isLiquid) return;
  const opts = editor.liquidOpts || defaultLiquidOpts();
  const opPct = Math.round(getLiquidOpacity(opts) * 100);
  liquidBreathableCheck.checked = Boolean(opts.breathable);
  liquidThickCheck.checked = Boolean(opts.thick);
  liquidHazardSelect.value = opts.hazard || 'NONE';
  if (liquidOpacitySlider) liquidOpacitySlider.value = String(opPct);
  if (liquidOpacityVal) liquidOpacityVal.textContent = `${opPct}%`;
  if (liquidAttrNote) {
    const parts = [];
    parts.push(opts.breathable ? 'Breathable' : 'Uses air');
    if (opts.thick) parts.push('Thick');
    if (opts.hazard === 'EXTRA HARMFUL') parts.push('Lava');
    else if (opts.hazard === 'HARMFUL') parts.push('Acid');
    if (opPct < 100) parts.push(`${opPct}% opacity`);
    liquidAttrNote.textContent = parts.join(' - ');
  }
}

export function updateBigOptionsUI() {
  const isBig = editor.type === 'BIG_THING';
  if (editorBigOptsWrap) editorBigOptsWrap.classList.toggle('visible', isBig);
  if (!isBig) return;

  const sub = editor.subType || 'BIG THING';
  const isBF = sub === 'BACK + FRONT';
  const isTr = sub === 'TRANSFORMING';
  const isVery = isVeryBigThingSubType(sub);
  const opts = editor.bigOpts || defaultBigOpts();

  if (bigAttrNote) {
    if (isBF) {
      bigAttrNote.textContent = '2 cells: behind you + in front of you.';
    } else if (isTr) {
      bigAttrNote.textContent = 'Changes frames automatically on a timer.';
    } else if (isVery) {
      bigAttrNote.textContent = 'Giant 3x3 prop. Right-click to flip.';
    } else {
      bigAttrNote.textContent = 'Large 2x2 prop. Right-click to flip.';
    }
  }

  if (bigPlacementRow) bigPlacementRow.style.display = isBF ? 'none' : 'flex';
  if (bigFxRow) bigFxRow.style.display = 'flex';
  if (bigClimbRow) bigClimbRow.style.display = isBF ? 'flex' : 'none';
  if (bigTransformWrap) bigTransformWrap.style.display = isTr ? 'flex' : 'none';

  if (bigPlacementSelect) {
    bigPlacementSelect.value = opts.placement || 'BEHIND';
    syncCustomSelect(bigPlacementSelect);
  }
  if (bigFxSelect) {
    bigFxSelect.value = opts.fx || 'NONE';
    syncCustomSelect(bigFxSelect);
  }
  if (bigClimbableCheck) {
    bigClimbableCheck.checked = Boolean(opts.climbable);
  }

  if (isTr) {
    const unit = opts.intervalUnit || 'SEC';
    const maxVal = unit === 'HR'
      ? BIG_THING_MAX_HOURS
      : (unit === 'MIN' ? BIG_THING_MAX_HOURS * 60 : BIG_THING_MAX_HOURS * 3600);
    if (bigIntervalInput) {
      bigIntervalInput.max = String(maxVal);
      bigIntervalInput.value = String(opts.intervalVal || 3);
    }
    if (bigIntervalUnitSelect) {
      bigIntervalUnitSelect.value = unit;
      syncCustomSelect(bigIntervalUnitSelect);
    }
    if (bigStartPointSelect) {
      bigStartPointSelect.value = opts.startPoint || 'CELL 1';
      syncCustomSelect(bigStartPointSelect);
    }
    if (bigRepeatCheck) {
      bigRepeatCheck.checked = opts.repeat !== false;
    }
    if (bigGiveItemSelect) {
      const curGive = opts.giveItemId || '';
      bigGiveItemSelect.innerHTML = '';
      const noneOpt = document.createElement('option');
      noneOpt.value = '';
      noneOpt.textContent = 'NONE';
      bigGiveItemSelect.appendChild(noneOpt);
      const gearItems = state.sprites.filter(s => s && (s.type === 'HOLDABLE' || s.type === 'WEARABLE'));
      for (let i = 0; i < gearItems.length; i++) {
        const g = gearItems[i];
        const opt = document.createElement('option');
        opt.value = g.id;
        opt.textContent = `${g.name} (${g.type === 'HOLDABLE' ? 'HOLD' : 'WEAR'})`;
        bigGiveItemSelect.appendChild(opt);
      }
      bigGiveItemSelect.value = gearItems.some(g => g.id === curGive) ? curGive : '';
      syncCustomSelect(bigGiveItemSelect);
    }
  }
}

export function updateBackOptionsUI() {
  const isBack = editor.type === 'BACK';
  if (editorBackOptsWrap) editorBackOptsWrap.classList.toggle('visible', isBack);
  if (!isBack) return;

  const isWalk = editor.subType === 'WALKABLE';
  const opts = editor.backOpts || defaultBackOpts();

  if (backSmartFillRow) backSmartFillRow.style.display = 'flex';
  if (backSmartFillCheck) backSmartFillCheck.checked = opts.smartFill !== false;

  if (backAttrNote) {
    backAttrNote.textContent = isWalk
      ? 'Walkable floor you can walk & run on (W / A / S / D + Shift).'
      : 'Background wall that smart-fills behind objects.';
  }
}

export function updateThingOptionsUI() {
  const isThing = editor.type === 'THING';
  if (editorThingOptsWrap) editorThingOptsWrap.classList.toggle('visible', isThing);
  if (!isThing) return;

  if (!editor.thingOpts || typeof editor.thingOpts !== 'object') {
    editor.thingOpts = defaultThingOpts();
  }
  const sub = editor.subType;
  const opts = editor.thingOpts;
  const isFurry = sub === 'FURRY';
  const isDrifty = sub === 'DRIFTY';
  const isClothy = sub === 'CLOTHY';

  if (thingFurryLayoutRow) thingFurryLayoutRow.style.display = isFurry ? 'flex' : 'none';
  if (thingFurryLayoutSelect && isFurry) {
    thingFurryLayoutSelect.value = opts.layout || 'SINGLE';
    syncCustomSelect(thingFurryLayoutSelect);
  }
  if (thingFurryStyleRow) thingFurryStyleRow.style.display = isFurry ? 'flex' : 'none';
  if (thingFurryStyleSelect && isFurry) {
    thingFurryStyleSelect.value = opts.style || 'NORMAL';
    syncCustomSelect(thingFurryStyleSelect);
  }
  if (thingFurryRipRow) thingFurryRipRow.style.display = isFurry ? 'flex' : 'none';
  if (thingFurryRipSelect && isFurry) {
    thingFurryRipSelect.value = opts.ripMode || 'FALL';
    syncCustomSelect(thingFurryRipSelect);
  }

  if (thingClothyLayoutRow) thingClothyLayoutRow.style.display = isClothy ? 'flex' : 'none';
  if (thingClothyLayoutSelect && isClothy) {
    const cLay = opts.layout === 'CLUSTER' ? 'CLUSTER' : 'SINGLE';
    thingClothyLayoutSelect.value = cLay;
    syncCustomSelect(thingClothyLayoutSelect);
  }

  if (thingDriftyParticlesRow) thingDriftyParticlesRow.style.display = isDrifty ? 'flex' : 'none';
  if (thingDriftyParticlesCheck && isDrifty) {
    thingDriftyParticlesCheck.checked = opts.driftyParticles !== false;
  }

  if (thingLightweightRow) thingLightweightRow.style.display = (isDrifty || isClothy) ? 'flex' : 'none';
  if (thingLightweightCheck && (isDrifty || isClothy)) {
    thingLightweightCheck.checked = Boolean(opts.lightweight);
  }
  if (thingLightweightLabel) {
    thingLightweightLabel.textContent = isDrifty ? 'EXTRA FLOATY' : 'LIGHTWEIGHT FABRIC';
  }

  if (thingInFrontRow) thingInFrontRow.style.display = 'flex';
  if (thingInFrontCheck) thingInFrontCheck.checked = Boolean(opts.inFront);

  if (thingAttrNote) {
    if (isFurry) {
      thingAttrNote.textContent = 'Bends & rustles on touch. Hover preview to brush.';
    } else if (isDrifty) {
      thingAttrNote.textContent = 'Drifts & emits fading copies on touch. Hover preview to push.';
    } else if (isClothy) {
      thingAttrNote.textContent = 'Billows & ripples on touch or wind. Hover preview to wave.';
    } else {
      thingAttrNote.textContent = opts.inFront ? 'Draws in front of players.' : 'Draws behind players.';
    }
  }
}

export function updateChangingOptionsUI() {
  const isChg = editor.type === 'CHANGING';
  if (editorChangingOptsWrap) editorChangingOptsWrap.classList.toggle('visible', isChg);
  if (!isChg) return;

  if (!editor.changingOpts || typeof editor.changingOpts !== 'object') {
    editor.changingOpts = defaultChangingOpts();
  }
  const sub = editor.subType || 'CHANGING THING';
  const opts = editor.changingOpts;

  if (changingTouchSoundRow) {
    changingTouchSoundRow.style.display = sub === 'CHANGING ON TOUCH' ? 'flex' : 'none';
  }
  if (changingTouchSoundSelect && sub === 'CHANGING ON TOUCH') {
    changingTouchSoundSelect.value = opts.touchSound || 'NONE';
    syncCustomSelect(changingTouchSoundSelect);
  }

  if (changingThrowOptsWrap) {
    changingThrowOptsWrap.style.display = sub === 'ITEM THROWER' ? 'flex' : 'none';
  }
  if (sub === 'ITEM THROWER') {
    if (changingThrowItemSelect) {
      const curId = opts.throwItemId || '';
      changingThrowItemSelect.innerHTML = '';
      const noneOpt = document.createElement('option');
      noneOpt.value = '';
      noneOpt.textContent = 'NONE (ORB)';
      changingThrowItemSelect.appendChild(noneOpt);
      const holdables = state.sprites.filter(s => s && s.type === 'HOLDABLE');
      for (let i = 0; i < holdables.length; i++) {
        const h = holdables[i];
        const opt = document.createElement('option');
        opt.value = h.id;
        opt.textContent = h.name;
        changingThrowItemSelect.appendChild(opt);
      }
      changingThrowItemSelect.value = holdables.some(h => h.id === curId) ? curId : '';
      syncCustomSelect(changingThrowItemSelect);
    }
    if (changingThrowIntervalSelect) {
      const valStr = String(opts.throwInterval || 2.5);
      const hasOpt = Array.from(changingThrowIntervalSelect.options).some(o => o.value === valStr);
      changingThrowIntervalSelect.value = hasOpt ? valStr : '2.5';
      syncCustomSelect(changingThrowIntervalSelect);
    }
  }

  if (changingAttrNote) {
    if (sub === 'CHANGING ON TOUCH') {
      changingAttrNote.textContent = 'Switches to Cell 2 (and plays sound) when touched! 19x19, rotates 90 deg.';
    } else if (sub === 'LIVELY THING') {
      changingAttrNote.textContent = 'Alternates Cell 1 & 2 with organic, varied timing for ambient scenery.';
    } else if (sub === 'SPARKLING') {
      changingAttrNote.textContent = 'Smoothly fades Cell 2 over Cell 1 as the camera moves for a glimmering sheen!';
    } else if (sub === 'ITEM THROWER') {
      changingAttrNote.textContent = 'Periodically throws a Holdable item for players to catch! Rotate to aim.';
    } else {
      changingAttrNote.textContent = 'Loops infinitely between Cell 1 & Cell 2 behind players (19x19, rotates 90 deg).';
    }
  }
}

export function updateFarbackOptionsUI() {
  const isFb = editor.type === 'FARBACK';
  if (editorFarbackOptsWrap) editorFarbackOptsWrap.classList.toggle('visible', isFb);
  if (!isFb) return;

  if (!editor.farbackOpts || typeof editor.farbackOpts !== 'object') {
    editor.farbackOpts = defaultFarbackOpts();
  }
  const layers = Array.isArray(editor.farbackOpts.layers) ? editor.farbackOpts.layers : [];
  const sub = editor.subType || 'LOCAL ZONE';
  if (farbackAttrNote) {
    if (sub === 'WORLD-WIDE') {
      farbackAttrNote.textContent = 'Shows across the whole world (fades gently inside local areas).';
    } else if (sub === 'WIDE ZONE') {
      farbackAttrNote.textContent = 'Wide area backdrop - blends smoothly across a big region.';
    } else {
      farbackAttrNote.textContent = 'Local area backdrop - place a city here and a forest over there!';
    }
  }
  if (farbackLayerOverRow) {
    farbackLayerOverRow.style.display = sub === 'WORLD-WIDE' ? 'none' : 'flex';
  }
  if (farbackLayerOverCheck) {
    farbackLayerOverCheck.checked = Boolean(editor.farbackOpts.layerOver);
  }
  const paintedCount = layers.filter(l => l && l.pixels && Array.isArray(l.pixels.p) && l.pixels.p.length > 0).length;
  if (farbackSummaryNote) {
    farbackSummaryNote.textContent = paintedCount > 0
      ? `${layers.length} LAYER${layers.length === 1 ? '' : 'S'} (${paintedCount} PAINTED) | ${sub}`
      : 'NO LAYERS YET - CLICK BELOW TO PAINT';
  }
  if (farbackMiniCtx && farbackMiniPreview) {
    renderFarbackPreviewToCanvas(
      farbackMiniCtx,
      farbackMiniPreview.width,
      farbackMiniPreview.height,
      layers,
      getActiveWorld()
    );
  }
}

export function updateActOptionsUI() {
  const isAct = editor.type === 'ACTIVATOR';
  if (editorActOptsWrap) editorActOptsWrap.classList.toggle('visible', isAct);
  if (!isAct) return;

  const sub = editor.subType || 'SWITCH';
  const opts = editor.actOpts || defaultActOpts();
  const notes = {
    SWITCH: 'Space or click to toggle wires.',
    'PRESSURE PLATE': 'Triggers when stepped on.',
    TIMER: 'Pulses ON / OFF automatically.',
    PROXIMITY: 'Detects nearby player or crates.',
    'NOT GATE': 'Flips ON / OFF wire signal.',
    'AND GATE': 'ON when all inputs are ON.',
    'OR / RELAY': 'Forwards any ON wire (+ delay).',
    COUNTER: 'ON after Target wire pulses.',
    RANDOMIZER: 'Random ON / OFF per wire pulse.',
    DOOR: 'Opens when powered.',
    PISTON: 'Pushes blocks when powered.',
    CHANGE: 'Swaps frame when powered.',
    SPAWNER: 'Spawns a prop on each pulse.'
  };
  if (actAttrNote) actAttrNote.textContent = notes[sub] || notes.SWITCH;

  const isSw = sub === 'SWITCH';
  const isTimedSw = isSw && opts.switchMode === 'TIMED';
  if (actSwitchModeRow) actSwitchModeRow.style.display = isSw ? 'flex' : 'none';
  if (actDurationRow) actDurationRow.style.display = isTimedSw ? 'flex' : 'none';
  if (actIntervalRow) actIntervalRow.style.display = sub === 'TIMER' ? 'flex' : 'none';
  if (actRangeRow) actRangeRow.style.display = sub === 'PROXIMITY' ? 'flex' : 'none';
  if (actDelayRow) actDelayRow.style.display = sub === 'OR / RELAY' ? 'flex' : 'none';
  if (actChangeSolidRow) actChangeSolidRow.style.display = sub === 'CHANGE' ? 'flex' : 'none';
  if (actCounterRow) actCounterRow.style.display = sub === 'COUNTER' ? 'flex' : 'none';
  if (actAutoResetRow) actAutoResetRow.style.display = sub === 'COUNTER' ? 'flex' : 'none';
  if (actChanceRow) actChanceRow.style.display = sub === 'RANDOMIZER' ? 'flex' : 'none';
  if (actSpawnerItemRow) actSpawnerItemRow.style.display = sub === 'SPAWNER' ? 'flex' : 'none';
  if (actMaxSpawnRow) actMaxSpawnRow.style.display = sub === 'SPAWNER' ? 'flex' : 'none';

  if (actSwitchModeSelect) {
    actSwitchModeSelect.value = opts.switchMode || 'TOGGLE';
    syncCustomSelect(actSwitchModeSelect);
  }
  if (actDurationSelect) {
    actDurationSelect.value = String(opts.duration || 3);
    syncCustomSelect(actDurationSelect);
  }
  if (actIntervalSelect) {
    actIntervalSelect.value = String(opts.interval || 1.5);
    syncCustomSelect(actIntervalSelect);
  }
  if (actRangeSelect) {
    actRangeSelect.value = String(opts.range || 4);
    syncCustomSelect(actRangeSelect);
  }
  if (actDelaySelect) {
    actDelaySelect.value = String(opts.delay || 0);
    syncCustomSelect(actDelaySelect);
  }
  if (actChangeSolidSelect) {
    actChangeSolidSelect.value = opts.changeSolid || 'PASSABLE';
    syncCustomSelect(actChangeSolidSelect);
  }
  if (actTargetCountSelect) {
    actTargetCountSelect.value = String(opts.targetCount || 3);
    syncCustomSelect(actTargetCountSelect);
  }
  if (actAutoResetCheck) {
    actAutoResetCheck.checked = Boolean(opts.autoReset);
  }
  if (actChanceSelect) {
    actChanceSelect.value = String(opts.chance || 50);
    syncCustomSelect(actChanceSelect);
  }
  if (actSpawnSpriteSelect) {
    const curVal = opts.spawnSpriteId || '';
    actSpawnSpriteSelect.innerHTML = '';
    const emptyOpt = document.createElement('option');
    emptyOpt.value = '';
    emptyOpt.textContent = 'PICK SPRITE...';
    actSpawnSpriteSelect.appendChild(emptyOpt);
    const candidates = state.sprites
      .filter(sp => sp && !isGearType(sp.type) && sp.type !== 'LIGHT' && sp.type !== 'ENVIRONMENT' && sp.type !== 'FARBACK' && sp.id !== editor.editingId)
      .sort((a, b) => {
        const score = t => (t === 'PHYSICS' ? 0 : (t === 'LIVING' ? 1 : 2));
        return score(a.type) - score(b.type);
      });
    for (let i = 0; i < candidates.length; i++) {
      const sp = candidates[i];
      const opt = document.createElement('option');
      opt.value = sp.id;
      opt.textContent = `${sp.name} (${sp.type})`;
      actSpawnSpriteSelect.appendChild(opt);
    }
    actSpawnSpriteSelect.value = candidates.some(sp => sp.id === curVal) ? curVal : '';
    syncCustomSelect(actSpawnSpriteSelect);
  }
  if (actMaxSpawnSelect) {
    actMaxSpawnSelect.value = String(opts.maxSpawn || 3);
    syncCustomSelect(actMaxSpawnSelect);
  }
}

export function updateCamOptionsUI() {
  const isCam = editor.type === 'CAMERA';
  if (editorCamOptsWrap) editorCamOptsWrap.classList.toggle('visible', isCam);
  if (!isCam) return;

  const isMovie = editor.subType === 'MOVIE CAMERA';
  const opts = editor.camOpts || defaultCamOpts(editor.subType);
  if (camAttrNote) {
    camAttrNote.textContent = isMovie
      ? 'Cinematic cutscene shot with letterbox bars & optional timed hold (proximity or Blueprint wire!).'
      : 'Locks & zooms camera when player enters zone (or wire a Switch/Sensor in Blueprint mode!).';
  }
  if (camHoldRow) camHoldRow.style.display = isMovie ? 'flex' : 'none';
  if (camZoomSelect) {
    const zVal = String(Number(opts.zoom) || 2.2);
    camZoomSelect.value = Array.from(camZoomSelect.options).some(o => o.value === zVal) ? zVal : '2.2';
    syncCustomSelect(camZoomSelect);
  }
  if (camRangeSelect) {
    const rVal = String(Math.round(Number(opts.range) || 8));
    camRangeSelect.value = Array.from(camRangeSelect.options).some(o => o.value === rVal) ? rVal : '8';
    syncCustomSelect(camRangeSelect);
  }
  if (camZoneSelect) {
    camZoneSelect.value = opts.zoneShape || 'CIRCLE';
    syncCustomSelect(camZoneSelect);
  }
  if (camOffXInput) camOffXInput.value = String(Math.round(Number(opts.offsetX) || 0));
  if (camOffYInput) camOffYInput.value = String(Math.round(Number(opts.offsetY) || 0));
  if (camTransInSelect) {
    camTransInSelect.value = opts.transIn || 'SMOOTH';
    syncCustomSelect(camTransInSelect);
  }
  if (camTransOutSelect) {
    camTransOutSelect.value = opts.transOut || 'SMOOTH';
    syncCustomSelect(camTransOutSelect);
  }
  if (camTrackSelect) {
    camTrackSelect.value = opts.trackMode || 'LOCKED';
    syncCustomSelect(camTrackSelect);
  }
  if (camHoldSelect) {
    const hVal = String(Number(opts.holdSec) || 0);
    camHoldSelect.value = Array.from(camHoldSelect.options).some(o => o.value === hVal) ? hVal : '0';
    syncCustomSelect(camHoldSelect);
  }
  if (camLetterboxCheck) camLetterboxCheck.checked = Boolean(opts.letterbox);
  if (camHidePlayCheck) camHidePlayCheck.checked = opts.hideInPlay !== false;
}

export function syncInteractCelTabStates() {
  if (!interactCelTabs) return;
  const show = isInteractingFixedTwoMode();
  interactCelTabs.style.display = show ? 'grid' : 'none';
  if (!show) return;
  const activeIdx = clamp(editor.frameIdx, 0, 1);
  interactCelTabs.querySelectorAll('button[data-icel]').forEach(btn => {
    const idx = parseInt(btn.dataset.icel, 10);
    const fr = idx === activeIdx ? getCompositeFramePixels(editor.frames[idx]) : editor.frames[idx];
    btn.classList.toggle('active', idx === activeIdx);
    btn.classList.toggle('has-art', Boolean(fr && hasAnyPixel(fr)));
  });
}

export function syncMotionCelTabStates() {
  if (!isMotionMode() || !motionCelTabs) return;
  const activeIdx = clamp(editor.frameIdx, 0, 2);
  motionCelTabs.querySelectorAll('button[data-mcel]').forEach(btn => {
    const idx = parseInt(btn.dataset.mcel, 10);
    const fr = idx === activeIdx ? getCompositeFramePixels(editor.frames[idx]) : editor.frames[idx];
    btn.classList.toggle('active', idx === activeIdx);
    btn.classList.toggle('has-art', Boolean(fr && hasAnyPixel(fr)));
  });
}

export function updateMotionOptionsUI() {
  const isMotion = isMotionMode();
  if (editorMotionOptsWrap) editorMotionOptsWrap.classList.toggle('visible', isMotion);
  if (!isMotion) return;

  syncMotionCelTabStates();
  const opts = editor.motionOpts || defaultMotionOpts();
  if (motionFrameSpeedSelect) {
    motionFrameSpeedSelect.value = opts.frameSpeed || 'NORMAL';
    syncCustomSelect(motionFrameSpeedSelect);
  }
  if (motionTimeSelect) {
    motionTimeSelect.value = opts.motionTime || 'NORMAL';
    syncCustomSelect(motionTimeSelect);
  }
  if (motionSoundSelect) {
    const curVal = opts.sound || '';
    motionSoundSelect.innerHTML = '';
    const noneOpt = document.createElement('option');
    noneOpt.value = '';
    noneOpt.textContent = 'NONE';
    motionSoundSelect.appendChild(noneOpt);

    // Custom SOUND creations first (newest first) so user-made sounds are effortless to pick
    const customSounds = state.sprites
      .filter(sp => sp && sp.type === 'SOUND')
      .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
    let matchedCur = curVal === '';
    for (let i = 0; i < customSounds.length; i++) {
      const sp = customSounds[i];
      const val = `custom:${sp.id}`;
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = `★ ${sp.name}`;
      motionSoundSelect.appendChild(opt);
      if (val === curVal) matchedCur = true;
    }

    // Preserve embedded custom sound snapshot if the original SOUND sprite isn't in local library
    if (!matchedCur && curVal.startsWith('custom:') && opts.soundSnap) {
      const embOpt = document.createElement('option');
      embOpt.value = curVal;
      embOpt.textContent = '★ CUSTOM SOUND';
      motionSoundSelect.appendChild(embOpt);
      matchedCur = true;
    }

    for (let i = 0; i < INTERACT_SOUND_NAMES.length; i++) {
      const name = INTERACT_SOUND_NAMES[i];
      const val = `builtin:${name}`;
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = name;
      motionSoundSelect.appendChild(opt);
      if (val === curVal) matchedCur = true;
    }

    motionSoundSelect.value = matchedCur ? curVal : '';
    syncCustomSelect(motionSoundSelect);
  }
  if (motionReplacesBodyCheck) motionReplacesBodyCheck.checked = opts.replacesBody !== false;
  if (motionStopsCheck) motionStopsCheck.checked = Boolean(opts.stops);
  if (motionSoftAppearCheck) motionSoftAppearCheck.checked = Boolean(opts.softlyAppears);
  if (motionSpokenCheck) motionSpokenCheck.checked = Boolean(opts.spoken);
  if (motionKeywordsRow) {
    motionKeywordsRow.style.display = opts.spoken ? 'flex' : 'none';
  }
  if (motionKeywordsInput && document.activeElement !== motionKeywordsInput) {
    motionKeywordsInput.value = opts.keywords || '';
  }
  if (motionAllowMoveCheck) motionAllowMoveCheck.checked = Boolean(opts.allowMove);
  if (motionEquipAnimCheck) motionEquipAnimCheck.checked = Boolean(opts.equipAnim);

  if (motionFxStyleSelect) {
    motionFxStyleSelect.value = opts.fxStyle || 'RISE';
    syncCustomSelect(motionFxStyleSelect);
  }
  if (motionFxDirSelect) {
    motionFxDirSelect.value = opts.fxDir || 'UPWARD';
    syncCustomSelect(motionFxDirSelect);
  }
  if (motionFxSpeedSelect) {
    motionFxSpeedSelect.value = opts.fxSpeed || 'NORMAL';
    syncCustomSelect(motionFxSpeedSelect);
  }
  if (motionFxLifetimeSelect) {
    motionFxLifetimeSelect.value = opts.fxLifetime || 'NORMAL';
    syncCustomSelect(motionFxLifetimeSelect);
  }
  if (motionFxAmountSelect) {
    motionFxAmountSelect.value = opts.fxAmount || 'NORMAL';
    syncCustomSelect(motionFxAmountSelect);
  }
  if (motionFxRotatesCheck) motionFxRotatesCheck.checked = Boolean(opts.fxRotates);
  if (motionFxLightweightCheck) motionFxLightweightCheck.checked = Boolean(opts.fxLightweight);
  if (motionFxBrightCheck) motionFxBrightCheck.checked = Boolean(opts.fxBright);
  if (motionFxBehindBodyCheck) motionFxBehindBodyCheck.checked = Boolean(opts.fxBehindBody);
  if (motionFxFadeInCheck) motionFxFadeInCheck.checked = Boolean(opts.fxFadeIn);
  if (motionFxZigZagCheck) motionFxZigZagCheck.checked = Boolean(opts.fxZigZag);
  if (motionFxAtOnceCheck) motionFxAtOnceCheck.checked = Boolean(opts.fxAtOnce);
  if (motionFxDelayedStartCheck) motionFxDelayedStartCheck.checked = Boolean(opts.fxDelayedStart);
  if (motionFxRandomPosCheck) motionFxRandomPosCheck.checked = Boolean(opts.fxRandomPos);
  if (motionFxNonFlippingCheck) motionFxNonFlippingCheck.checked = Boolean(opts.fxNonFlipping);
  if (motionFxInvisibleCheck) motionFxInvisibleCheck.checked = Boolean(opts.fxInvisible);
}

export function updatePropOptionsUI() {
  const showSound = supportsSurfaceSound(editor.type, editor.subType);
  const showPose = supportsPoseAction(editor.type);
  const showBehind = supportsBehindPlayer(editor.type);
  const anyVisible = showSound || showPose || showBehind;
  if (editorPropOptsWrap) editorPropOptsWrap.classList.toggle('visible', anyVisible);
  if (!anyVisible) return;
  if (surfaceSoundRow) surfaceSoundRow.style.display = showSound ? 'flex' : 'none';
  if (poseActionRow) poseActionRow.style.display = showPose ? 'flex' : 'none';
  if (behindPlayerRow) behindPlayerRow.style.display = showBehind ? 'flex' : 'none';
  if (showSound && surfaceSoundSelect) {
    surfaceSoundSelect.value = editor.surfaceSound || 'DEFAULT';
  }
  if (showPose && poseActionSelect) {
    poseActionSelect.value = editor.poseAction || 'NONE';
  }
  if (showBehind && behindPlayerCheck) {
    behindPlayerCheck.checked = Boolean(editor.behindPlayer);
  }
}

export function updateHarmOptionsUI() {
  const isHarm = editor.type === 'HARMFUL';
  editorHarmOptsWrap.classList.toggle('visible', isHarm);
  if (!isHarm) return;
  const sub = editor.subType || 'HARMFUL';
  const isDeadly = isDeadlyHarmSubType(sub);
  const isAnim = isAnimatedHarmSubType(sub);
  const isEmerging = isEmergingHarmSubType(sub);
  const isMoving = isMovingHarmSubType(sub);
  const opts = editor.harmOpts || defaultHarmOpts();

  harmStrengthSelect.value = opts.strength || 'NORMAL';
  harmEmergeDirSelect.value = opts.emergeDir || 'UP';
  harmMoveAxisSelect.value = opts.moveAxis || 'HORIZ';
  harmSpeedSelect.value = opts.speed || 'NORMAL';
  harmSolidCheck.checked = Boolean(opts.solid);
  harmInFrontCheck.checked = Boolean(opts.inFront);
  harmKnockbackCheck.checked = opts.knockback !== false;

  harmStrengthRow.style.display = isDeadly ? 'none' : 'flex';
  harmKnockbackWrap.style.display = isDeadly ? 'none' : 'inline-flex';
  harmEmergeDirRow.style.display = isEmerging ? 'flex' : 'none';
  harmMoveAxisRow.style.display = isMoving ? 'flex' : 'none';
  harmSpeedRow.style.display = (isEmerging || isMoving) ? 'flex' : 'none';

  if (isEmerging) {
    harmAttrNote.textContent = 'Shakes, pops out, then hides again.';
  } else if (isMoving) {
    harmAttrNote.textContent = 'Patrols back and forth. Instant KO.';
  } else if (isDeadly) {
    harmAttrNote.textContent = 'Instant KO on touch.';
  } else {
    const dmg = HARM_DAMAGE_MAP[opts.strength] || 20;
    harmAttrNote.textContent = `Deals ${dmg} HP on touch.`;
  }
}

export function updatePreviewHeaderUI() {
  playAnimBtn.classList.toggle('active', editor.playing);
  playAnimIco.innerHTML = editor.playing
    ? '<rect x="3" y="2" width="2" height="8"/><rect x="7" y="2" width="2" height="8"/>'
    : '<rect x="3" y="2" width="2" height="8"/><rect x="5" y="3" width="2" height="6"/><rect x="7" y="4" width="2" height="4"/><rect x="9" y="5" width="1" height="2"/>';

  fpsValEl.textContent = String(getEditorActiveFps());
  previewTypeBadge.textContent = isMotionMode() ? 'Motion' : getTypeDef(editor.type).label;

  if (isLightGlowMode()) {
    previewStateLabel.textContent = editor.lightGlowCell === 1 ? 'Cell 2 Glow' : 'Cell 1 Base';
  } else if (isMotionMode()) {
    previewStateLabel.textContent = editor.frameIdx === 2 ? 'Effect' : (editor.frameIdx === 1 ? 'Frame 2' : 'Frame 1');
  } else if (isInteractingFixedTwoMode()) {
    const io = editor.interactOpts || defaultInteractOpts();
    const tags = [editor.frameIdx === 1 ? 'Frame 2' : 'Frame 1'];
    if (io.steadyChange) tags.push('Steady');
    if (io.slowChange) tags.push('Slow');
    previewStateLabel.textContent = tags.join(' · ');
  } else if (isBodyRigMode()) {
    previewStateLabel.textContent = formatUiLabel(editor.bodyState);
  } else if (editor.type === 'LIQUID') {
    const lo = editor.liquidOpts || defaultLiquidOpts();
    const opPct = Math.round(getLiquidOpacity(lo) * 100);
    const tags = [];
    if (lo.thick) tags.push('Thick');
    if (lo.hazard === 'EXTRA HARMFUL') tags.push('Lava');
    else if (lo.hazard === 'HARMFUL') tags.push('Acid');
    else if (lo.breathable) tags.push('Air');
    if (!tags.length) tags.push('Water');
    if (opPct < 100) tags.push(`${opPct}%`);
    previewStateLabel.textContent = tags.join(' | ');
  } else if (editor.type === 'HARMFUL') {
    const sub = editor.subType || 'HARMFUL';
    const opts = editor.harmOpts || defaultHarmOpts();
    const isDeadly = isDeadlyHarmSubType(sub);
    const isAnim = isAnimatedHarmSubType(sub);
    if (isEmergingHarmSubType(sub)) {
      previewStateLabel.textContent = `Emerge ${formatUiLabel(opts.emergeDir || 'UP')} | ${formatUiLabel(opts.speed || 'NORMAL')}`;
    } else if (isMovingHarmSubType(sub)) {
      previewStateLabel.textContent = `PATROL ${opts.moveAxis || 'HORIZ'} | ${opts.speed || 'NORMAL'}`;
    } else if (isDeadly) {
      previewStateLabel.textContent = `${isAnim ? 'ANIM' : 'STATIC'} | INSTANT`;
    } else {
      const dmg = HARM_DAMAGE_MAP[opts.strength || 'NORMAL'] || 20;
      previewStateLabel.textContent = `${isAnim ? 'ANIM' : 'STATIC'} | ${dmg}HP`;
    }
  } else if (editor.type === 'BIG_THING') {
    const bo = editor.bigOpts || defaultBigOpts();
    if (isBigBackFrontMode()) {
      previewStateLabel.textContent = (editor.frameIdx === 1 ? 'CELL 2 FRONT' : 'CELL 1 BACK') + (bo.climbable ? ' | CLIMB' : '');
    } else if (isBigTransformingMode()) {
      previewStateLabel.textContent = `${bo.intervalVal || 3} ${bo.intervalUnit || 'SEC'}${bo.repeat === false ? ' ONCE' : ''}`;
    } else {
      previewStateLabel.textContent = `${editor.size}x${editor.size} | ${bo.placement === 'IN FRONT' ? 'FRONT' : 'BACK'}`;
    }
  } else if (editor.type === 'ACTIVATOR') {
    const ao = editor.actOpts || defaultActOpts();
    if (editor.subType === 'SWITCH') {
      previewStateLabel.textContent = ao.switchMode === 'TIMED' ? `TIMED ${ao.duration}S` : ao.switchMode;
    } else if (editor.subType === 'TIMER') {
      previewStateLabel.textContent = `CLOCK ${ao.interval}S`;
    } else if (editor.subType === 'PROXIMITY') {
      previewStateLabel.textContent = `SENSOR ${ao.range}T`;
    } else if (editor.subType === 'OR / RELAY') {
      previewStateLabel.textContent = ao.delay > 0 ? `DELAY ${ao.delay}S` : 'OR GATE';
    } else {
      previewStateLabel.textContent = editor.subType;
    }
  } else if (editor.type === 'CAMERA') {
    const co = editor.camOpts || defaultCamOpts(editor.subType);
    previewStateLabel.textContent = `${(Number(co.zoom) || 2.2).toFixed(1)}X | R:${co.range || 8}${co.letterbox ? ' | BARS' : ''}`;
  } else if (editor.type === 'LIGHT' || editor.type === 'ENVIRONMENT') {
    previewStateLabel.textContent = editor.subType;
  } else if (editor.type === 'THING') {
    const to = editor.thingOpts || {};
    if (isDynamicThingSubType(editor.subType)) {
      const tags = [editor.subType];
      if ((editor.subType === 'FURRY' || editor.subType === 'CLOTHY') && to.layout && to.layout !== 'SINGLE') {
        tags.push(to.layout);
      } else if (editor.subType === 'DRIFTY' && to.lightweight) {
        tags.push('FLOATY');
      } else if (editor.subType === 'CLOTHY' && to.lightweight) {
        tags.push('LIGHT');
      }
      if (to.inFront) tags.push('FRONT');
      previewStateLabel.textContent = tags.join(' | ');
    } else {
      previewStateLabel.textContent = to.inFront ? 'IN FRONT' : 'BEHIND';
    }
  } else if (editor.type === 'DYNAMIC') {
    previewStateLabel.textContent = (editor.dynPreviewMarker && editor.dynPreviewMarker !== 'DEFAULT')
      ? editor.dynPreviewMarker
      : (editor.subType || 'WORLD');
  } else if (editor.type === 'CHANGING') {
    const chgLabels = {
      'CHANGING THING': '2-CELL LOOP',
      'CHANGING ON TOUCH': 'ON TOUCH',
      'LIVELY THING': 'LIVELY',
      SPARKLING: 'SPARKLING',
      'ITEM THROWER': 'ITEM THROWER'
    };
    previewStateLabel.textContent = chgLabels[editor.subType] || '2-CELL LOOP';
  } else if (isEditorSingleCelMode()) {
    previewStateLabel.textContent = '1 CEL';
  } else {
    previewStateLabel.textContent = editor.animMode || 'LOOP';
  }

  const celPolicy = getEditorCelPolicy();
  if (fpsStepper) {
    fpsStepper.classList.toggle('locked', celPolicy.single || (celPolicy.mode === 'fixed' && !celPolicy.animated));
  }
}

export function enforceEditorCelPolicy(autoAddSecondForTransform = false) {
  const policy = getEditorCelPolicy();
  if (isLightGlowMode() || isBodyRigMode()) return;

  if (policy.single) {
    if (editor.frames.length > 1) {
      emitWorldEvent('editor:fx-cancel-before-mutate');
      editor.frames = [editor.frames[0]];
    }
    if (editor.frames.length === 0) editor.frames = [createEmptyPixels(editor.size)];
    editor.frameIdx = 0;
    editor.previewIdx = 0;
    if (editor.pendingStripImg) {
      editor.pendingStripImg = null;
      if (stripBar) stripBar.classList.remove('visible');
    }
    return;
  }

  if (isBigBackFrontMode()) {
    if (editor.frames.length !== 2) emitWorldEvent('editor:fx-cancel-before-mutate');
    while (editor.frames.length < 2) editor.frames.push(createEmptyPixels(editor.size));
    if (editor.frames.length > 2) editor.frames = editor.frames.slice(0, 2);
    editor.frameIdx = clamp(editor.frameIdx, 0, 1);
    return;
  }

  if (isMotionMode()) {
    if (editor.frames.length !== 3) emitWorldEvent('editor:fx-cancel-before-mutate');
    while (editor.frames.length < 3) editor.frames.push(createEmptyPixels(editor.size));
    if (editor.frames.length > 3) editor.frames = editor.frames.slice(0, 3);
    editor.frameIdx = clamp(editor.frameIdx, 0, 2);
    return;
  }

  if (isInteractingFixedTwoMode()) {
    if (editor.frames.length !== 2) emitWorldEvent('editor:fx-cancel-before-mutate');
    while (editor.frames.length < 2) editor.frames.push(createEmptyPixels(editor.size));
    if (editor.frames.length > 2) editor.frames = editor.frames.slice(0, 2);
    editor.frameIdx = clamp(editor.frameIdx, 0, 1);
    return;
  }

  if (editor.type === 'CHANGING') {
    if (editor.frames.length !== 2) emitWorldEvent('editor:fx-cancel-before-mutate');
    if (editor.frames.length === 0) editor.frames.push(createEmptyPixels(editor.size));
    while (editor.frames.length < 2) {
      const seed = hasAnyPixel(editor.frames[0]) ? editor.frames[0].slice() : createEmptyPixels(editor.size);
      editor.frames.push(seed);
    }
    if (editor.frames.length > 2) editor.frames = editor.frames.slice(0, 2);
    editor.frameIdx = clamp(editor.frameIdx, 0, 1);
    return;
  }

  if (policy.mode === 'capped') {
    if (editor.frames.length > policy.max) {
      emitWorldEvent('editor:fx-cancel-before-mutate');
      editor.frames = editor.frames.slice(0, policy.max);
    }
    if (autoAddSecondForTransform && editor.frames.length < 2) {
      emitWorldEvent('editor:fx-cancel-before-mutate');
      editor.frames.push(createEmptyPixels(editor.size));
    }
    editor.frameIdx = clamp(editor.frameIdx, 0, Math.max(0, editor.frames.length - 1));
  }
}

function updateTimelineCelControlsUI() {
  const policy = getEditorCelPolicy();
  const addLocked = policy.single || policy.mode === 'fixed' || editor.frames.length >= policy.max;
  const navLocked = policy.single;

  if (prevFrameBtn) {
    prevFrameBtn.classList.toggle('cel-locked', navLocked);
    prevFrameBtn.dataset.tip = 'Prev Frame';
  }
  if (nextFrameBtn) {
    nextFrameBtn.classList.toggle('cel-locked', navLocked);
    nextFrameBtn.dataset.tip = 'Next Frame';
  }
  if (addFrameBtn) {
    addFrameBtn.classList.toggle('cel-locked', addLocked);
    addFrameBtn.dataset.tip = 'Add Frame';
  }
  if (dupFrameBtn) {
    dupFrameBtn.classList.toggle('cel-locked', addLocked);
    dupFrameBtn.dataset.tip = 'Duplicate Frame';
  }
  if (delFrameBtn) {
    delFrameBtn.dataset.tip = (policy.single || policy.mode === 'fixed' || editor.frames.length <= 1)
      ? 'Clear Frame'
      : 'Delete Frame';
  }
}

export function setEditorSize(nextSize, refit = false) {
  if (isLightGlowMode()) {
    sizeValInput.value = String(editor.size);
    sizeValInput2.value = String(editor.size);
    if (refit) fitEditorZoom();
    else refreshEditorAll();
    return;
  }
  const maxSz = maxSizeForType(editor.type, editor.subType);
  const clamped = clamp(Math.round(Number(nextSize)) || TILE, 8, maxSz);
  const oldSize = editor.size;
  if (clamped !== oldSize) {
    emitWorldEvent('editor:fx-cancel-before-mutate');
    clearEditorSelection(true);
    if (isBodyRigMode()) {
      for (const st of BODY_STATES) {
        const list = editor.stateFrames[st];
        if (Array.isArray(list) && list.length > 0) {
          editor.stateFrames[st] = list.map(f => reframePixelsCentered(f, oldSize, clamped));
        } else {
          editor.stateFrames[st] = [createEmptyPixels(clamped)];
        }
      }
      editor.frames = editor.stateFrames[editor.bodyState];
    } else {
      editor.frames = editor.frames.map(f => reframePixelsCentered(f, oldSize, clamped));
    }
    editor.size = clamped;
    resetSymmetryCenter();
    updateSymmetryUI();
    editor.undoStack.length = 0;
    editor.redoStack.length = 0;
    markEditorDirty();
  }
  sizeValInput.value = String(editor.size);
  sizeValInput2.value = String(editor.size);
  if (refit) {
    fitEditorZoom();
  } else {
    editorCanvas.width = editor.size * editor.zoom;
    editorCanvas.height = editor.size * editor.zoom;
    editorCanvas.style.width = editorCanvas.width + 'px';
    editorCanvas.style.height = editorCanvas.height + 'px';
    refreshEditorAll();
  }
}

export function setEditorType(typeId, subType = null, preserveSize = false) {
  emitWorldEvent('editor:fx-cancel-before-mutate');
  clearEditorSelection(true);
  const prevType = editor.type;
  const prevSub = editor.subType;
  const wasBodyRig = prevType === 'BODY' && prevSub !== 'MOTION';
  const wasLightGlow = prevType === 'LIGHT' && prevSub === 'LIGHT GLOW';
  if (wasLightGlow) syncLightGlowBuffers();

  const def = getTypeDef(typeId);
  const nextSub = (subType && def.subTypes.includes(subType)) ? subType : def.subTypes[0];
  editor.type = def.id;
  editor.subType = nextSub;

  editorTypeBtnIcon.innerHTML = `<svg class="px-ico" viewBox="0 0 16 16">${def.icon}</svg>`;
  editorTypeBtnLabel.textContent = def.label;

  editorSubTypeSelect.innerHTML = '';
  for (const st of def.subTypes) {
    const opt = document.createElement('option');
    opt.value = st;
    opt.textContent = formatUiLabel(st);
    editorSubTypeSelect.appendChild(opt);
  }
  editorSubTypeSelect.value = nextSub;
  editorSubTypeSelect.style.display = def.subTypes.length > 1 ? '' : 'none';
  syncCustomSelect(editorSubTypeSelect);

  const nowBodyRig = isBodyRigMode();
  const nowLightGlow = isLightGlowMode();

  // Handle transitions into / out of LIGHT GLOW
  if (wasLightGlow && !nowLightGlow) {
    editor.size = TILE;
    editor.frames = [editor.baseLightPixels.slice()];
    editor.frameIdx = 0;
  } else if (!wasLightGlow && nowLightGlow) {
    const baseSrc = editor.frames[0] || createEmptyPixels(editor.size);
    editor.baseLightPixels = reframePixelsCentered(baseSrc, editor.size, TILE);
    if (!editor.glowPixels || editor.glowPixels.length !== LIGHT_GLOW_SIZE * LIGHT_GLOW_SIZE) {
      editor.glowPixels = createEmptyPixels(LIGHT_GLOW_SIZE);
    }
    editor.lightGlowCell = 0;
    editor.size = TILE;
    editor.frames = [editor.baseLightPixels];
    editor.frameIdx = 0;
  }

  // Handle transitions into / out of BODY 9-cel rig
  if (nowBodyRig && !wasBodyRig) {
    const curList = editor.frames.map(f => f.slice());
    editor.stateFrames = {};
    editor.stateFps = {};
    editor.stateModes = defaultBodyStateModes();
    for (const st of BODY_STATES) {
      editor.stateFrames[st] = st === 'STAND' ? curList : [createEmptyPixels(editor.size)];
      editor.stateFps[st] = st === 'RUN' ? Math.max(9, editor.fps || 6) : (editor.fps || 6);
    }
    editor.bodyState = 'STAND';
    editor.frames = editor.stateFrames.STAND;
    editor.frameIdx = 0;
  } else if (!nowBodyRig && wasBodyRig) {
    const stand = (editor.stateFrames.STAND && editor.stateFrames.STAND.length)
      ? editor.stateFrames.STAND.map(f => f.slice())
      : [createEmptyPixels(editor.size)];
    if (isMotionMode()) {
      editor.frames = [
        stand[0] || createEmptyPixels(editor.size),
        stand[1] || createEmptyPixels(editor.size),
        createEmptyPixels(editor.size)
      ];
    } else {
      editor.frames = stand;
    }
    editor.frameIdx = 0;
  }

  // Always resize canvas when switching between types with different default canvas sizes
  // CHANGING THING is strictly 19x19 pixels
  const nowChanging = editor.type === 'CHANGING';
  let didRefit = false;
  if (nowChanging && editor.size !== TILE) {
    setEditorSize(TILE, true);
    didRefit = true;
  } else if (!preserveSize && !nowLightGlow) {
    const prevDefSize = defaultSizeForType(prevType, prevSub);
    const nextDefSize = defaultSizeForType(editor.type, editor.subType);
    if (prevDefSize !== nextDefSize && editor.size !== nextDefSize) {
      setEditorSize(nextDefSize, true);
      didRefit = true;
    }
  }

  // Enforce single-cel vs multi-cel policy across all 30 creation types
  const nowBigThing = isBigThingMode();
  enforceEditorCelPolicy(!preserveSize && !editor.hydrating);

  bodyStateTabsWrap.style.display = nowBodyRig ? 'flex' : 'none';
  if (edSizeGroup) edSizeGroup.classList.toggle('locked', nowLightGlow || nowBigThing || nowChanging);
  const typeMaxSz = String(maxSizeForType(editor.type, editor.subType));
  if (sizeValInput) sizeValInput.max = typeMaxSz;
  if (sizeValInput2) sizeValInput2.max = typeMaxSz;
  editorCustomTextWrap.style.display = def.hasText ? 'block' : 'none';
  if (def.hasText) {
    editorCustomTextLbl.textContent = def.textLabel || 'TEXT';
    editorCustomTextInput.value = (editor.customText || '').replace(/\r?\n/g, ' / ');
    editorCustomTextInput.placeholder = def.id === 'TRANSPORTING'
      ? 'SUBAREA, WORLD, OR @PLACE...'
      : 'ENTER TEXT...';
  }
  updatePortalDestQuickUI();
  updateBodyGhostBtnUI();
  if (!editor.hydrating && prevType !== def.id) {
    setEditorMsg('');
  }

  if (nowBodyRig) updateBodyStateTabDots();
  updateLightOptionsUI();
  updateEnvOptionsUI();
  updateLiquidOptionsUI();
  updateHarmOptionsUI();
  updateActOptionsUI();
  updateCamOptionsUI();
  updateBackOptionsUI();
  updateThingOptionsUI();
  updateChangingOptionsUI();
  updateFarbackOptionsUI();
  updateBigOptionsUI();
  updateMotionOptionsUI();
  updateDynamicOptionsUI();
  updateInteractingOptionsUI();
  updateSoundOptionsUI();
  updateInstrumentOptionsUI();
  updateMusicOptionsUI();
  updateHolderOptionsUI();
  updatePropOptionsUI();
  renderPaletteSwatches();
  updatePreviewHeaderUI();
  updateEditorSaveControls();

  if (nowLightGlow) {
    selectLightGlowCell(editor.lightGlowCell, !editor.hydrating);
  } else if (wasLightGlow) {
    sizeValInput.value = String(editor.size);
    sizeValInput2.value = String(editor.size);
    if (!didRefit && !editor.hydrating) fitEditorZoom();
    else refreshEditorAll();
  } else {
    refreshEditorAll();
  }
  markEditorDirty();
}

/* Horizontal run-length batched pixel grid painter (reduces fillRect calls 5x-12x on 19-57px sprites) */
function drawPixelGridBatched(ctx, pixels, s, z) {
  let lastHex = '';
  for (let y = 0; y < s; y++) {
    const row = y * s;
    const py = y * z;
    let x = 0;
    while (x < s) {
      const hex = pixels[row + x];
      if (!hex) {
        x++;
        continue;
      }
      let end = x + 1;
      while (end < s && pixels[row + end] === hex) end++;
      if (hex !== lastHex) {
        ctx.fillStyle = hex;
        lastHex = hex;
      }
      ctx.fillRect(x * z, py, (end - x) * z, z);
      x = end;
    }
  }
}

export function drawEditorGhostPixels(pixels, alpha) {
  if (!pixels) return;
  const s = editor.size;
  const z = editor.zoom;
  eCtx.save();
  eCtx.globalAlpha = alpha;
  drawPixelGridBatched(eCtx, pixels, s, z);
  eCtx.restore();
}

export function drawEditorCanvas() {
  const s = editor.size;
  const z = editor.zoom;
  const w = s * z;
  const h = s * z;

  if (editorCanvas.width !== w || editorCanvas.height !== h) {
    editorCanvas.width = w;
    editorCanvas.height = h;
    editorCanvas.style.width = w + 'px';
    editorCanvas.style.height = h + 'px';
  }

  eCtx.clearRect(0, 0, w, h);

  // LIGHT GLOW Cell 2 (38x38): faint centered 19x19 base fixture guide
  if (isLightGlowMode() && editor.lightGlowCell === 1) {
    const off = Math.floor((LIGHT_GLOW_SIZE - TILE) * 0.5);
    eCtx.save();
    eCtx.globalAlpha = 0.35;
    for (let y = 0; y < TILE; y++) {
      const row = y * TILE;
      for (let x = 0; x < TILE; x++) {
        const hex = editor.baseLightPixels[row + x];
        if (hex) {
          eCtx.fillStyle = hex;
          eCtx.fillRect((x + off) * z, (y + off) * z, z, z);
        }
      }
    }
    eCtx.globalAlpha = 0.55;
    eCtx.strokeStyle = '#f28c38';
    eCtx.lineWidth = 1;
    eCtx.setLineDash([3, 3]);
    eCtx.strokeRect(off * z + 0.5, off * z + 0.5, TILE * z - 1, TILE * z - 1);
    eCtx.restore();
  }

  // BACK + FRONT Cell 2 (FRONT): always show faint Cell 1 (BACK) underlay so foreground aligns cleanly
  if (isBigBackFrontMode() && editor.frameIdx === 1 && editor.frames[0]) {
    drawEditorGhostPixels(editor.frames[0], 0.34);
  }

  // INTERACTING Frame 2: when Frame 2 is blank, show faint Frame 1 underlay so 2-frame animations align cleanly
  if (isInteractingFixedTwoMode() && editor.frameIdx === 1 && editor.frames[0] && !editor.onionSkin && !hasAnyPixel(getCompositeFramePixels())) {
    drawEditorGhostPixels(editor.frames[0], 0.28);
  }

  // DYNAMIC layered mode: softly ghost all other cels behind active cel so multi-part contraptions & mechs align cleanly
  if (editor.type === 'DYNAMIC' && editor.frames.length > 1) {
    for (let i = 0; i < editor.frames.length; i++) {
      if (i === editor.frameIdx) continue;
      drawEditorGhostPixels(editor.frames[i], 0.24);
    }
  }

  // BLINK & TALK in OVERLAY/SYNC mode always show faint STAND underlay; in FULL (REPLACE) mode they obey Onion Skin like any full pose
  const faceCelMode = isBodyRigMode() && (editor.bodyState === 'BLINK' || editor.bodyState === 'TALK')
    ? getEditorBodyCelMode(editor.bodyState)
    : null;
  if (faceCelMode === 'OVERLAY' || faceCelMode === 'SYNC') {
    const standList = editor.stateFrames.STAND;
    if (Array.isArray(standList) && standList.length > 0) {
      const refIdx = faceCelMode === 'SYNC' ? (editor.frameIdx % standList.length) : 0;
      const standBase = standList[refIdx] || standList[0];
      if (standBase) drawEditorGhostPixels(standBase, faceCelMode === 'SYNC' ? 0.38 : 0.34);
    }
    // When Onion Skin is also enabled on a multi-cel OVERLAY blink/talk, ghost the previous blink/talk cel too
    if (editor.onionSkin && faceCelMode === 'OVERLAY' && editor.frames.length > 1) {
      const prevIdx = (editor.frameIdx - 1 + editor.frames.length) % editor.frames.length;
      drawEditorGhostPixels(editor.frames[prevIdx], 0.22);
    }
  } else if (editor.onionSkin && !isLightGlowMode() && editor.type !== 'DYNAMIC') {
    if (isMotionMode()) {
      // Onion-skin only between Frame 1 & Frame 2; never ghost Effect cel over poses
      if (editor.frameIdx === 1 && editor.frames[0]) {
        drawEditorGhostPixels(editor.frames[0], 0.34);
      } else if (editor.frameIdx === 0 && editor.frames[1]) {
        drawEditorGhostPixels(editor.frames[1], 0.24);
      }
    } else if (isBodyRigMode()) {
      if (editor.frames.length > 1) {
        const prevIdx = (editor.frameIdx - 1 + editor.frames.length) % editor.frames.length;
        drawEditorGhostPixels(editor.frames[prevIdx], 0.34);
        if (editor.frames.length >= 3) {
          const nextIdx = (editor.frameIdx + 1) % editor.frames.length;
          if (nextIdx !== prevIdx) drawEditorGhostPixels(editor.frames[nextIdx], 0.16);
        }
      } else if (editor.bodyState !== 'CLIMB' && editor.bodyState !== 'STAND') {
        const prevStateMap = { WALK: 'STAND', RUN: 'WALK', JUMP: 'RUN', FALL: 'JUMP', SIT: 'CLIMB', CREATE: 'STAND', BLINK: 'STAND', TALK: 'STAND' };
        let prevSt = prevStateMap[editor.bodyState];
        let prevList = prevSt && editor.stateFrames[prevSt];
        if (prevSt === 'RUN' && (!Array.isArray(prevList) || !prevList.some(f => hasAnyPixel(f)))) {
          prevList = editor.stateFrames.WALK;
        }
        if (Array.isArray(prevList) && prevList.length > 0) {
          drawEditorGhostPixels(prevList[prevList.length - 1], 0.34);
        }
      }
    } else if (editor.frames.length > 1) {
      const prevIdx = (editor.frameIdx - 1 + editor.frames.length) % editor.frames.length;
      drawEditorGhostPixels(editor.frames[prevIdx], 0.34);
      if (editor.frames.length >= 3) {
        const nextIdx = (editor.frameIdx + 1) % editor.frames.length;
        if (nextIdx !== prevIdx) drawEditorGhostPixels(editor.frames[nextIdx], 0.16);
      }
    }
  }

  // Subtle 19px tile-grid subdivisions for 38x38 (2x2) and 57x57 (3x3) Big Thing canvases
  if (isBigThingMode() && (s === BIG_THING_SIZE || s === VERY_BIG_THING_SIZE) && z >= 4) {
    eCtx.save();
    eCtx.strokeStyle = 'rgba(242, 140, 56, 0.34)';
    eCtx.lineWidth = 1;
    eCtx.setLineDash([4, 3]);
    for (let g = TILE; g < s; g += TILE) {
      const pos = g * z + 0.5;
      eCtx.beginPath();
      eCtx.moveTo(pos, 0);
      eCtx.lineTo(pos, h);
      eCtx.moveTo(0, pos);
      eCtx.lineTo(w, pos);
      eCtx.stroke();
    }
    eCtx.restore();
  }

  // Body Ghost Alignment Overlay for WEARABLE, HOLDABLE, HOLDABLE INSTRUMENT & MOTION
  if (editor.showBodyGhost && isBodyGhostSupported()) {
    if (isMotionMode() && editor.frameIdx === 2 && editor.frames[0] && hasAnyPixel(editor.frames[0])) {
      // While painting Motion Effect (Cel 3), faintly show Frame 1 pose underneath for alignment
      drawEditorGhostPixels(editor.frames[0], 0.34);
    } else {
      const ghost = getBodyGhostSource();
      if (ghost && ghost.canvas) {
        const off = computeBodyGhostOffset(ghost.size, s, editor.type, editor.subType);
        eCtx.save();
        eCtx.imageSmoothingEnabled = false;
        eCtx.globalAlpha = 0.36;
        eCtx.drawImage(ghost.canvas, off.x * z, off.y * z, ghost.size * z, ghost.size * z);
        if (off.grip) {
          const gx = off.grip.x * z + z * 0.5;
          const gy = off.grip.y * z + z * 0.5;
          eCtx.globalAlpha = 0.72;
          eCtx.strokeStyle = '#f28c38';
          eCtx.lineWidth = 1;
          eCtx.beginPath();
          eCtx.moveTo(gx - 5, gy);
          eCtx.lineTo(gx + 5, gy);
          eCtx.moveTo(gx, gy - 5);
          eCtx.lineTo(gx, gy + 5);
          eCtx.stroke();
        }
        eCtx.restore();
      }
    }
  }

  // Active frame pixels (including live floating selection if present; batched by horizontal runs)
  const curPx = getCompositeFramePixels();
  if (curPx) {
    drawPixelGridBatched(eCtx, curPx, s, z);
  }

  // Pixel Grid overlay
  if (editor.showGrid && z >= 5) {
    eCtx.save();
    eCtx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    eCtx.lineWidth = 1;
    eCtx.beginPath();
    for (let i = 1; i < s; i++) {
      const pos = i * z + 0.5;
      eCtx.moveTo(pos, 0);
      eCtx.lineTo(pos, h);
      eCtx.moveTo(0, pos);
      eCtx.lineTo(w, pos);
    }
    eCtx.stroke();
    eCtx.restore();
  }

  // Multi-axis symmetry center guides (Horizontal, Vertical, Diagonal \, Diagonal /)
  if (isSymmetryActive()) {
    const sym = editor.symmetry;
    const ax = sym.x * z;
    const ay = sym.y * z;
    const diagSpan = Math.max(w, h) * 1.5;
    let activeCount = 0;

    eCtx.save();
    eCtx.beginPath();
    eCtx.rect(0, 0, w, h);
    eCtx.clip();
    eCtx.lineWidth = 1;
    eCtx.setLineDash([4, 3]);

    if (sym.h) {
      activeCount++;
      const gx = Math.round(ax) + 0.5;
      eCtx.strokeStyle = 'rgba(242, 140, 56, 0.82)';
      eCtx.beginPath();
      eCtx.moveTo(gx, 0);
      eCtx.lineTo(gx, h);
      eCtx.stroke();
    }
    if (sym.v) {
      activeCount++;
      const gy = Math.round(ay) + 0.5;
      eCtx.strokeStyle = 'rgba(242, 140, 56, 0.82)';
      eCtx.beginPath();
      eCtx.moveTo(0, gy);
      eCtx.lineTo(w, gy);
      eCtx.stroke();
    }
    if (sym.d1) {
      activeCount++;
      eCtx.strokeStyle = 'rgba(116, 198, 255, 0.78)';
      eCtx.beginPath();
      eCtx.moveTo(ax - diagSpan, ay - diagSpan);
      eCtx.lineTo(ax + diagSpan, ay + diagSpan);
      eCtx.stroke();
    }
    if (sym.d2) {
      activeCount++;
      eCtx.strokeStyle = 'rgba(116, 198, 255, 0.78)';
      eCtx.beginPath();
      eCtx.moveTo(ax - diagSpan, ay + diagSpan);
      eCtx.lineTo(ax + diagSpan, ay - diagSpan);
      eCtx.stroke();
    }
    if (activeCount >= 2) {
      eCtx.setLineDash([]);
      eCtx.fillStyle = '#0d0e11';
      eCtx.fillRect(Math.round(ax) - 3, Math.round(ay) - 3, 7, 7);
      eCtx.fillStyle = '#f28c38';
      eCtx.fillRect(Math.round(ax) - 2, Math.round(ay) - 2, 5, 5);
    }
    eCtx.restore();
  }

  // Dynamic Studio Pivot crosshair for active cel (shown when picking pivot or when custom pivot is set)
  if (editor.type === 'DYNAMIC' && editor.dynamicOpts) {
    const celKey = String(editor.frameIdx + 1);
    const customPv = editor.dynamicOpts.pivots && editor.dynamicOpts.pivots[celKey];
    if (editor.dynPickingPivot || customPv) {
      const pvX = (customPv ? customPv.x : s * 0.5) * z;
      const pvY = (customPv ? customPv.y : s * 0.5) * z;
      const rx = Math.round(pvX);
      const ry = Math.round(pvY);
      eCtx.save();
      eCtx.lineWidth = 1;
      eCtx.strokeStyle = '#0d0e11';
      eCtx.beginPath();
      eCtx.moveTo(rx - 7, ry + 0.5); eCtx.lineTo(rx + 8, ry + 0.5);
      eCtx.moveTo(rx + 0.5, ry - 7); eCtx.lineTo(rx + 0.5, ry + 8);
      eCtx.stroke();
      eCtx.strokeStyle = editor.dynPickingPivot ? '#ffd48c' : '#f28c38';
      eCtx.beginPath();
      eCtx.moveTo(rx - 6, ry + 0.5); eCtx.lineTo(rx + 7, ry + 0.5);
      eCtx.moveTo(rx + 0.5, ry - 6); eCtx.lineTo(rx + 0.5, ry + 7);
      eCtx.stroke();
      eCtx.fillStyle = '#0d0e11';
      eCtx.fillRect(rx - 2, ry - 2, 5, 5);
      eCtx.fillStyle = editor.dynPickingPivot ? '#ffd48c' : '#f28c38';
      eCtx.fillRect(rx - 1, ry - 1, 3, 3);
      eCtx.restore();
    }
  }

  // Active Selection Marching Ants (exact pixel perimeter)
  if (editor.selection && editor.selection.length === s * s) {
    const mask = editor.selection;
    const dashOff = -Math.floor(state.uiTime * 14) % 8;
    eCtx.save();
    eCtx.beginPath();
    for (let y = 0; y < s; y++) {
      const row = y * s;
      for (let x = 0; x < s; x++) {
        if (!mask[row + x]) continue;
        const x0 = x * z + 0.5;
        const y0 = y * z + 0.5;
        const x1 = (x + 1) * z - 0.5;
        const y1 = (y + 1) * z - 0.5;
        if (y === 0 || !mask[(y - 1) * s + x]) { eCtx.moveTo(x0, y0); eCtx.lineTo(x1, y0); }
        if (y === s - 1 || !mask[(y + 1) * s + x]) { eCtx.moveTo(x0, y1); eCtx.lineTo(x1, y1); }
        if (x === 0 || !mask[row + x - 1]) { eCtx.moveTo(x0, y0); eCtx.lineTo(x0, y1); }
        if (x === s - 1 || !mask[row + x + 1]) { eCtx.moveTo(x1, y0); eCtx.lineTo(x1, y1); }
      }
    }
    eCtx.lineWidth = 1.5;
    eCtx.strokeStyle = '#0d0e11';
    eCtx.setLineDash([]);
    eCtx.stroke();
    eCtx.strokeStyle = editor.floating ? '#f28c38' : '#ffffff';
    eCtx.setLineDash([4, 4]);
    eCtx.lineDashOffset = dashOff;
    eCtx.stroke();
    eCtx.restore();
  }

  // Interactive Selection Free-Transform Handles (4 corners + 4 sides + top rotate knob + pivot)
  const showTransformHandles = Boolean(
    editorHasSelection() &&
    !(editor.drawing && (editor.activeStrokeTool === 'marquee' || editor.activeStrokeTool === 'lasso')) &&
    (isSelectionTool(editor.tool) || editor.tool === 'move' || editor.floating)
  );
  if (showTransformHandles) {
    const geom = getSelectionTransformGeometry();
    if (geom) {
      const isRotActive = editor.drawing && editor.activeStrokeTool === 'rotate';
      const isScaleActive = editor.drawing && editor.activeStrokeTool === 'scale';
      const activeScaleKind = isScaleActive && editor.transformDrag ? editor.transformDrag.handle : null;
      const hoverKind = editor.hoverTransformHandle;
      eCtx.save();

      // Rotated transform bounding box outline
      eCtx.beginPath();
      eCtx.moveTo(geom.corners[0].x, geom.corners[0].y);
      eCtx.lineTo(geom.corners[1].x, geom.corners[1].y);
      eCtx.lineTo(geom.corners[2].x, geom.corners[2].y);
      eCtx.lineTo(geom.corners[3].x, geom.corners[3].y);
      eCtx.closePath();
      eCtx.lineWidth = 1;
      eCtx.strokeStyle = 'rgba(13, 14, 17, 0.72)';
      eCtx.stroke();
      eCtx.strokeStyle = (geom.isFloating || isRotActive || isScaleActive)
        ? 'rgba(242, 140, 56, 0.90)'
        : 'rgba(255, 255, 255, 0.55)';
      eCtx.setLineDash([3, 3]);
      eCtx.stroke();
      eCtx.setLineDash([]);

      // Top lollipop stem connecting top edge to rotation handle
      eCtx.beginPath();
      eCtx.moveTo(geom.topMid.x, geom.topMid.y);
      eCtx.lineTo(geom.topHandle.x, geom.topHandle.y);
      eCtx.lineWidth = 2;
      eCtx.strokeStyle = '#0d0e11';
      eCtx.stroke();
      eCtx.lineWidth = 1;
      eCtx.strokeStyle = (isRotActive || hoverKind === 'rotate-top') ? '#ffd48c' : '#f28c38';
      eCtx.stroke();

      // Center pivot crosshair
      const pcx = Math.round(geom.cx);
      const pcy = Math.round(geom.cy);
      eCtx.lineWidth = 1;
      eCtx.strokeStyle = '#0d0e11';
      eCtx.beginPath();
      eCtx.moveTo(pcx - 5, pcy + 0.5); eCtx.lineTo(pcx + 6, pcy + 0.5);
      eCtx.moveTo(pcx + 0.5, pcy - 5); eCtx.lineTo(pcx + 0.5, pcy + 6);
      eCtx.stroke();
      eCtx.strokeStyle = (geom.isFloating || isRotActive || isScaleActive) ? '#ffd48c' : '#f28c38';
      eCtx.beginPath();
      eCtx.moveTo(pcx - 4, pcy + 0.5); eCtx.lineTo(pcx + 5, pcy + 0.5);
      eCtx.moveTo(pcx + 0.5, pcy - 4); eCtx.lineTo(pcx + 0.5, pcy + 5);
      eCtx.stroke();

      // 4 side midpoint resize handles (pull any side to stretch/squash)
      for (let i = 0; i < geom.edgeHandles.length; i++) {
        const eh = geom.edgeHandles[i];
        if (!eh.show) continue;
        const hot = hoverKind === eh.kind || activeScaleKind === eh.kind;
        const rx = Math.round(eh.x);
        const ry = Math.round(eh.y);
        eCtx.fillStyle = '#0d0e11';
        eCtx.fillRect(rx - 4, ry - 4, 8, 8);
        eCtx.fillStyle = hot ? '#ffd48c' : (geom.isFloating ? '#f28c38' : '#e6ecf5');
        eCtx.fillRect(rx - 3, ry - 3, 6, 6);
        eCtx.fillStyle = '#0d0e11';
        eCtx.fillRect(rx - 1, ry - 1, 2, 2);
      }

      // 4 crisp corner resize handles (pull any corner to scale; Shift locks aspect)
      for (let i = 0; i < geom.cornerHandles.length; i++) {
        const ch = geom.cornerHandles[i];
        const hot = hoverKind === ch.kind || activeScaleKind === ch.kind;
        const rx = Math.round(ch.x);
        const ry = Math.round(ch.y);
        eCtx.fillStyle = '#0d0e11';
        eCtx.fillRect(rx - 4, ry - 4, 8, 8);
        eCtx.fillStyle = hot ? '#ffffff' : (geom.isFloating ? '#ffd48c' : '#ffffff');
        eCtx.fillRect(rx - 3, ry - 3, 6, 6);
        eCtx.fillStyle = hot ? '#f28c38' : '#0d0e11';
        eCtx.fillRect(rx - 1, ry - 1, 2, 2);
      }

      // Top lollipop rotate knob (distinctive circle-in-pixel-frame)
      const tx = Math.round(geom.topHandle.x);
      const ty = Math.round(geom.topHandle.y);
      const topHot = isRotActive || hoverKind === 'rotate-top';
      eCtx.fillStyle = '#0d0e11';
      eCtx.fillRect(tx - 5, ty - 5, 10, 10);
      eCtx.fillStyle = topHot ? '#ffffff' : '#ffd48c';
      eCtx.fillRect(tx - 4, ty - 4, 8, 8);
      eCtx.fillStyle = '#f28c38';
      eCtx.fillRect(tx - 3, ty - 3, 6, 6);
      eCtx.fillStyle = '#0d0e11';
      eCtx.fillRect(tx - 1, ty - 1, 2, 2);

      // Live angle or dimensions badge while actively dragging a transform handle
      if (isRotActive || isScaleActive) {
        let tag;
        if (isRotActive) {
          const deg = Math.round(geom.angle || 0);
          tag = `${deg}° ${editor.rotMode === 'nearest' ? 'FAST' : 'ROTSPRITE'}`;
        } else {
          const fl = editor.floating;
          const lockTag = (editor.modShift && editor.transformDrag && editor.transformDrag.hx !== 0 && editor.transformDrag.hy !== 0) ? ' LOCK' : '';
          const flipTag = (fl && (fl.flipH || fl.flipV)) ? ' FLIP' : '';
          tag = `${geom.w}×${geom.h}${lockTag}${flipTag}`;
        }
        eCtx.font = '12px "ArkPixel12", monospace';
        const tw = Math.ceil(eCtx.measureText(tag).width) + 10;
        const bx = clamp(Math.round(geom.cx - tw * 0.5), 4, Math.max(4, editorCanvas.width - tw - 4));
        const by = clamp(Math.round(geom.topHandle.y - 24), 4, Math.max(4, editorCanvas.height - 20));
        eCtx.fillStyle = 'rgba(13, 14, 17, 0.92)';
        eCtx.fillRect(bx, by, tw, 17);
        eCtx.strokeStyle = '#f28c38';
        eCtx.lineWidth = 1;
        eCtx.strokeRect(bx + 0.5, by + 0.5, tw - 1, 16);
        eCtx.fillStyle = '#ffd48c';
        eCtx.textBaseline = 'middle';
        eCtx.fillText(tag, bx + 5, by + 9);
      }

      eCtx.restore();
    }
  }

  // Live Marquee / Lasso drag preview
  if (editor.drawing && editor.activeStrokeTool === 'marquee') {
    const minX = Math.min(editor.startX, editor.selDragEndX);
    const maxX = Math.max(editor.startX, editor.selDragEndX);
    const minY = Math.min(editor.startY, editor.selDragEndY);
    const maxY = Math.max(editor.startY, editor.selDragEndY);
    const rx = minX * z;
    const ry = minY * z;
    const rw = (maxX - minX + 1) * z;
    const rh = (maxY - minY + 1) * z;
    const isSub = editor.selDragMode === 'sub';
    eCtx.save();
    eCtx.fillStyle = isSub ? 'rgba(207, 89, 89, 0.22)' : 'rgba(242, 140, 56, 0.16)';
    eCtx.fillRect(rx, ry, rw, rh);
    eCtx.strokeStyle = '#0d0e11';
    eCtx.lineWidth = 1.5;
    eCtx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1);
    eCtx.strokeStyle = isSub ? '#cf5959' : '#f28c38';
    eCtx.setLineDash([4, 3]);
    eCtx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1);
    eCtx.restore();
  } else if (editor.drawing && editor.activeStrokeTool === 'lasso' && editor.selDragPoints.length > 0) {
    const pts = editor.selDragPoints;
    const isSub = editor.selDragMode === 'sub';
    eCtx.save();
    eCtx.beginPath();
    eCtx.moveTo((pts[0].x + 0.5) * z, (pts[0].y + 0.5) * z);
    for (let i = 1; i < pts.length; i++) {
      eCtx.lineTo((pts[i].x + 0.5) * z, (pts[i].y + 0.5) * z);
    }
    if (pts.length > 2) {
      eCtx.closePath();
      eCtx.fillStyle = isSub ? 'rgba(207, 89, 89, 0.20)' : 'rgba(242, 140, 56, 0.15)';
      eCtx.fill();
    }
    eCtx.lineWidth = 1.5;
    eCtx.strokeStyle = '#0d0e11';
    eCtx.stroke();
    eCtx.strokeStyle = isSub ? '#cf5959' : '#f28c38';
    eCtx.setLineDash([4, 3]);
    eCtx.stroke();
    eCtx.restore();
  }

  // Brush footprint outline on hover (including edge overhang) or during live Ctrl+Scroll resize
  const effTool = getEffectiveEditorTool();
  const showBrushResize = editor.brushPreviewUntil > state.uiTime;
  const usesBrush = effTool === 'pencil' || effTool === 'eraser' || effTool === 'line';
  const hasPointerHover = editor.hoverX !== null && editor.hoverY !== null;
  const brushReach = usesBrush ? (Math.ceil(editor.brushSize * 0.5) + 1) : 0;
  const hoverNearCanvas = hasPointerHover &&
    editor.hoverX >= -brushReach && editor.hoverX < s + brushReach &&
    editor.hoverY >= -brushReach && editor.hoverY < s + brushReach;

  if ((hoverNearCanvas && effTool !== 'move' && !editor.drawing) || showBrushResize) {
    const cx = hoverNearCanvas ? editor.hoverX : Math.floor(s * 0.5);
    const cy = hoverNearCanvas ? editor.hoverY : Math.floor(s * 0.5);
    const offsets = (usesBrush || showBrushResize)
      ? getBrushOffsets(editor.brushSize, editor.brushShape)
      : [[0, 0]];

    const cellSet = new Set();
    const cells = [];
    for (let i = 0; i < offsets.length; i++) {
      const px = cx + offsets[i][0];
      const py = cy + offsets[i][1];
      if (px >= 0 && px < s && py >= 0 && py < s) {
        cellSet.add(`${px},${py}`);
        cells.push([px, py]);
      }
    }

    if (cells.length > 0) {
      eCtx.save();
      if (showBrushResize) {
        eCtx.fillStyle = 'rgba(242, 140, 56, 0.20)';
        for (const [px, py] of cells) {
          eCtx.fillRect(px * z, py * z, z, z);
        }
      }
      eCtx.strokeStyle = effTool === 'eraser' ? '#cf5959' : '#f28c38';
      eCtx.lineWidth = 1.5;
      eCtx.beginPath();
      for (const [px, py] of cells) {
        const x0 = px * z + 0.5;
        const y0 = py * z + 0.5;
        const x1 = (px + 1) * z - 0.5;
        const y1 = (py + 1) * z - 0.5;
        if (!cellSet.has(`${px},${py - 1}`)) { eCtx.moveTo(x0, y0); eCtx.lineTo(x1, y0); }
        if (!cellSet.has(`${px},${py + 1}`)) { eCtx.moveTo(x0, y1); eCtx.lineTo(x1, y1); }
        if (!cellSet.has(`${px - 1},${py}`)) { eCtx.moveTo(x0, y0); eCtx.lineTo(x0, y1); }
        if (!cellSet.has(`${px + 1},${py}`)) { eCtx.moveTo(x1, y0); eCtx.lineTo(x1, y1); }
      }
      eCtx.stroke();
      eCtx.restore();
    }

    // Mirrored brush footprint ghosts for all active symmetry axes
    const symTool = effTool === 'pencil' || effTool === 'eraser' || effTool === 'line' || effTool === 'rect' || effTool === 'circle' || effTool === 'fill';
    if (hoverNearCanvas && isSymmetryActive() && symTool && !showBrushResize) {
      const mirroredSet = new Set();
      const mirroredCells = [];
      for (let i = 0; i < offsets.length; i++) {
        const bx = cx + offsets[i][0];
        const by = cy + offsets[i][1];
        const symPts = getSymmetryPoints(bx, by, s);
        for (let j = 1; j < symPts.length; j++) {
          const mx = symPts[j][0];
          const my = symPts[j][1];
          if (mx >= 0 && mx < s && my >= 0 && my < s) {
            const mk = `${mx},${my}`;
            if (!cellSet.has(mk) && !mirroredSet.has(mk)) {
              mirroredSet.add(mk);
              mirroredCells.push([mx, my]);
            }
          }
        }
      }
      if (mirroredCells.length > 0) {
        eCtx.save();
        eCtx.strokeStyle = effTool === 'eraser' ? 'rgba(207, 89, 89, 0.58)' : 'rgba(242, 140, 56, 0.58)';
        eCtx.lineWidth = 1;
        eCtx.beginPath();
        for (const [px, py] of mirroredCells) {
          const x0 = px * z + 0.5;
          const y0 = py * z + 0.5;
          const x1 = (px + 1) * z - 0.5;
          const y1 = (py + 1) * z - 0.5;
          if (!mirroredSet.has(`${px},${py - 1}`)) { eCtx.moveTo(x0, y0); eCtx.lineTo(x1, y0); }
          if (!mirroredSet.has(`${px},${py + 1}`)) { eCtx.moveTo(x0, y1); eCtx.lineTo(x1, y1); }
          if (!mirroredSet.has(`${px - 1},${py}`)) { eCtx.moveTo(x0, y0); eCtx.lineTo(x0, y1); }
          if (!mirroredSet.has(`${px + 1},${py}`)) { eCtx.moveTo(x1, y0); eCtx.lineTo(x1, y1); }
        }
        eCtx.stroke();
        eCtx.restore();
      }
    }
  }
}

export function drawPixelsToPreview(pixels, size, dx, dy, scale, flipX = false) {
  if (!pixels) return;
  for (let y = 0; y < size; y++) {
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const hex = pixels[row + x];
      if (!hex) continue;
      const rx = flipX ? (size - 1 - x) : x;
      pCtx.fillStyle = hex;
      pCtx.fillRect(dx + rx * scale, dy + y * scale, scale, scale);
    }
  }
}

const _motionPreviewSim = {
  lastT: 0,
  cycleStart: 0,
  emitter: { started: false, fxTick: 0 },
  particles: [],
  sig: ''
};

export function renderEditorPreview() {
  // Dedicated live 2-frame + Cel-3 Effect simulator for BODY -> MOTION
  if (isMotionMode()) {
    const outDim = 114;
    if (previewCanvas.width !== outDim || previewCanvas.height !== outDim) {
      previewCanvas.width = outDim;
      previewCanvas.height = outDim;
    }
    pCtx.imageSmoothingEnabled = false;
    pCtx.clearRect(0, 0, outDim, outDim);
    pCtx.fillStyle = '#0d0e11';
    pCtx.fillRect(0, 0, outDim, outDim);

    const footY = outDim - 16;
    pCtx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    pCtx.fillRect(8, footY, outDim - 16, 1);

    const s = editor.size;
    const mOpts = editor.motionOpts || defaultMotionOpts();
    const fitScale = s <= 19 ? 3 : (s <= 29 ? 2 : 1);
    const drawDim = s * fitScale;
    const cx = outDim * 0.5;

    const sig = `${s}|${mOpts.frameSpeed}|${mOpts.motionTime || 'NORMAL'}|${mOpts.replacesBody ? 1 : 0}|${mOpts.stops ? 1 : 0}|${mOpts.softlyAppears ? 1 : 0}|${mOpts.fxStyle}|${mOpts.fxDir}|${mOpts.fxSpeed}|${mOpts.fxLifetime}|${mOpts.fxAmount}|${mOpts.fxRotates ? 1 : 0}|${mOpts.fxLightweight ? 1 : 0}|${mOpts.fxBright ? 1 : 0}|${mOpts.fxBehindBody ? 1 : 0}|${mOpts.fxFadeIn ? 1 : 0}|${mOpts.fxZigZag ? 1 : 0}|${mOpts.fxAtOnce ? 1 : 0}|${mOpts.fxDelayedStart ? 1 : 0}|${mOpts.fxRandomPos ? 1 : 0}|${mOpts.fxNonFlipping ? 1 : 0}|${mOpts.fxInvisible ? 1 : 0}`;
    const tNow = state.uiTime;
    const dt = _motionPreviewSim.lastT > 0 ? clamp(tNow - _motionPreviewSim.lastT, 0, 0.05) : 0;
    if (_motionPreviewSim.lastT === 0 || (tNow - _motionPreviewSim.lastT) > 0.45 || _motionPreviewSim.sig !== sig) {
      _motionPreviewSim.cycleStart = tNow;
      _motionPreviewSim.emitter = { started: false, fxTick: 0 };
      _motionPreviewSim.particles.length = 0;
      _motionPreviewSim.sig = sig;
    }
    _motionPreviewSim.lastT = tNow;

    const activeComposite = getCompositeFramePixels();
    const getCelPx = idx => (idx === editor.frameIdx ? activeComposite : (editor.frames[idx] || null));
    const buildCelCanvas = idx => {
      const px = getCelPx(idx);
      const hasPx = Boolean(px && hasAnyPixel(px));
      if (!hasPx) return null;
      const c = pixelsToCanvas(px, s);
      c._hasNonZeroAlpha = true;
      return c;
    };

    const f1Canvas = buildCelCanvas(0);
    const f2Canvas = buildCelCanvas(1);
    const effCanvas = buildCelCanvas(2);

    const frameDur = getMotionFrameDuration(mOpts);
    const totalDur = getMotionPlayDuration(mOpts, Boolean(f1Canvas && f2Canvas));
    let elapsed = editor.playing ? Math.max(0, tNow - _motionPreviewSim.cycleStart) : 0;
    if (editor.playing) {
      if (Number.isFinite(totalDur)) {
        const restGap = 0.85;
        if (elapsed >= totalDur + restGap) {
          _motionPreviewSim.cycleStart = tNow;
          _motionPreviewSim.emitter = { started: false, fxTick: 0 };
          elapsed = 0;
        }
      } else if (mOpts.stops) {
        const cycleLen = Math.max(2.2, frameDur * 2 + 1.5);
        if (elapsed >= cycleLen) {
          _motionPreviewSim.cycleStart = tNow;
          _motionPreviewSim.emitter = { started: false, fxTick: 0 };
          elapsed = 0;
        }
      }
    }

    const motionActiveInPreview = editor.playing && (!Number.isFinite(totalDur) || elapsed < totalDur);
    if (editor.playing) {
      if (effCanvas && motionActiveInPreview) {
        tickMotionEmitter(_motionPreviewSim.emitter, effCanvas, s, mOpts, _motionPreviewSim.particles, cx, footY, 1, dt, elapsed, {
          scale: fitScale,
          maxCount: 40
        });
      }
      stepMotionEffectList(_motionPreviewSim.particles, dt);
    }

    // 1. BEHIND BODY custom effects
    if (editor.playing) {
      drawMotionEffectList(pCtx, _motionPreviewSim.particles, true);
    }

    // 2. Resolve 2-frame pose state (returns null once finished so Base Body returns cleanly!)
    const fState = motionActiveInPreview
      ? resolveMotionFrameState(f1Canvas, f2Canvas, s, elapsed, mOpts, totalDur)
      : null;

    // 3. Base Body reference (returns cleanly at full opacity once finite motion finishes!)
    const ghost = getBodyGhostSource();
    if (ghost && ghost.canvas) {
      const bDim = (ghost.size || TILE) * fitScale;
      let ghostAlpha = 0;
      if (!editor.playing) {
        ghostAlpha = (mOpts.replacesBody === false || editor.frameIdx === 2 || (!f1Canvas && !f2Canvas)) ? 0.55 : 0;
      } else if (!motionActiveInPreview) {
        ghostAlpha = 0.96;
      } else if (!fState) {
        ghostAlpha = 0.52;
      } else if (!fState.replacesBody) {
        ghostAlpha = 0.88;
      } else if (fState.overallAlpha < 0.99) {
        ghostAlpha = 0.88 * (1 - fState.overallAlpha);
      }
      if (ghostAlpha > 0.01) {
        pCtx.save();
        pCtx.globalAlpha = ghostAlpha;
        pCtx.drawImage(ghost.canvas, Math.round(cx - bDim * 0.5), Math.round(footY - bDim), bDim, bDim);
        pCtx.restore();
      }
    }

    // 4. Draw pose frames (or paused active cel)
    const drawX = Math.round(cx - drawDim * 0.5);
    const drawY = Math.round(footY - drawDim);
    if (editor.playing && fState) {
      if (fState.canvasA && fState.alphaA > 0.01) {
        pCtx.save();
        pCtx.globalAlpha = clamp(fState.alphaA, 0, 1);
        pCtx.drawImage(fState.canvasA, drawX, drawY, drawDim, drawDim);
        pCtx.restore();
      }
      if (fState.canvasB && fState.alphaB > 0.01) {
        pCtx.save();
        pCtx.globalAlpha = clamp(fState.alphaB, 0, 1);
        pCtx.drawImage(fState.canvasB, drawX, drawY, drawDim, drawDim);
        pCtx.restore();
      }
    } else if (!editor.playing) {
      if (editor.frameIdx === 2) {
        if (f1Canvas) {
          pCtx.save();
          pCtx.globalAlpha = 0.35;
          pCtx.drawImage(f1Canvas, drawX, drawY, drawDim, drawDim);
          pCtx.restore();
        }
        if (effCanvas) pCtx.drawImage(effCanvas, drawX, drawY, drawDim, drawDim);
      } else {
        const curC = editor.frameIdx === 1 ? (f2Canvas || f1Canvas) : (f1Canvas || f2Canvas);
        if (curC) pCtx.drawImage(curC, drawX, drawY, drawDim, drawDim);
      }
    }

    // 5. Front custom effects
    if (editor.playing) {
      drawMotionEffectList(pCtx, _motionPreviewSim.particles, false);
    }
    return;
  }

  // Dedicated live 2-frame + ambient FX preview for INTERACTING creations
  if (editor.type === 'INTERACTING') {
    const outDim = 114;
    if (previewCanvas.width !== outDim || previewCanvas.height !== outDim) {
      previewCanvas.width = outDim;
      previewCanvas.height = outDim;
    }
    pCtx.imageSmoothingEnabled = false;
    pCtx.clearRect(0, 0, outDim, outDim);
    pCtx.fillStyle = '#0d0e11';
    pCtx.fillRect(0, 0, outDim, outDim);

    const footY = outDim - 14;
    pCtx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    pCtx.fillRect(8, footY, outDim - 16, 1);

    const s = editor.size;
    const opts = editor.interactOpts || defaultInteractOpts();
    const fitScale = s <= 19 ? 3 : (s <= 32 ? 2 : 1);
    const drawDim = s * fitScale;
    const cx = outDim * 0.5;
    const activeComposite = getCompositeFramePixels();
    const getPx = idx => (idx === editor.frameIdx ? activeComposite : (editor.frames[idx] || null));
    const f0 = getPx(0);
    const f1 = getPx(1);
    const hasF1 = Boolean(f1 && hasAnyPixel(f1));

    let showPx = activeComposite;
    if (editor.playing && isInteractingFixedTwoMode() && hasF1) {
      const autoIdx = evalInteractingAutoFrame(opts, state.uiTime, 0);
      showPx = autoIdx === 1 ? f1 : f0;
    } else if (editor.playing && editor.frames.length > 1 && !isInteractingFixedTwoMode()) {
      const idx = editor.previewIdx % editor.frames.length;
      showPx = getPx(idx);
    } else if (!hasAnyPixel(showPx) && f0 && hasAnyPixel(f0)) {
      showPx = f0;
    }

    const dx = Math.round(cx - drawDim * 0.5);
    const dy = Math.round(footY - drawDim);
    drawPixelsToPreview(showPx, s, dx, dy, fitScale, Boolean(opts.facesAway && !opts.nonFlipping));
    if (editor.playing) {
      drawInteractingAmbientPreviewFX(pCtx, opts, cx, footY, drawDim, state.uiTime);
    }
    return;
  }

  // Dedicated live viewfinder preview for CAMERA objects
  if (editor.type === 'CAMERA') {
    const outDim = 114;
    if (previewCanvas.width !== outDim || previewCanvas.height !== outDim) {
      previewCanvas.width = outDim;
      previewCanvas.height = outDim;
    }
    pCtx.imageSmoothingEnabled = false;
    pCtx.clearRect(0, 0, outDim, outDim);
    pCtx.fillStyle = '#0d0e11';
    pCtx.fillRect(0, 0, outDim, outDim);

    const opts = editor.camOpts || defaultCamOpts(editor.subType);
    const isMovie = editor.subType === 'MOVIE CAMERA';
    const accent = isMovie ? '#f28c38' : '#58d4ff';
    const cx = Math.floor(outDim * 0.5);
    const cy = Math.floor(outDim * 0.5);

    // Subtle dark grid
    pCtx.fillStyle = 'rgba(255, 255, 255, 0.04)';
    for (let g = 14; g < outDim; g += 14) {
      pCtx.fillRect(g, 0, 1, outDim);
      pCtx.fillRect(0, g, outDim, 1);
    }

    // Trigger zone ring / box
    const rngPx = clamp(Math.round((Number(opts.range) || 8) * 2.2), 14, 46);
    pCtx.save();
    pCtx.strokeStyle = accent;
    pCtx.globalAlpha = 0.55;
    pCtx.lineWidth = 1;
    pCtx.setLineDash([3, 3]);
    if (opts.zoneShape === 'BOX') {
      pCtx.strokeRect(cx - rngPx + 0.5, cy - rngPx + 0.5, rngPx * 2 - 1, rngPx * 2 - 1);
    } else {
      pCtx.beginPath();
      pCtx.arc(cx, cy, rngPx, 0, Math.PI * 2);
      pCtx.stroke();
    }
    pCtx.setLineDash([]);

    // Viewfinder framing box (smaller box = closer zoom, larger box = wider vista)
    const z = clamp(Number(opts.zoom) || 2.2, 1.0, 5.0);
    const fw = clamp(Math.round(112 / z), 24, 96);
    const fh = clamp(Math.round(fw * 0.64), 16, 66);
    const fx = clamp(cx + Math.round((Number(opts.offsetX) || 0) * 2), Math.floor(fw * 0.5) + 4, outDim - Math.floor(fw * 0.5) - 4);
    const fy = clamp(cy + Math.round((Number(opts.offsetY) || 0) * 2), Math.floor(fh * 0.5) + 4, outDim - Math.floor(fh * 0.5) - 4);
    const fl = Math.round(fx - fw * 0.5);
    const ft = Math.round(fy - fh * 0.5);

    if (fx !== cx || fy !== cy) {
      pCtx.globalAlpha = 0.7;
      pCtx.strokeStyle = '#ffd28a';
      pCtx.setLineDash([2, 2]);
      pCtx.beginPath();
      pCtx.moveTo(cx, cy);
      pCtx.lineTo(fx, fy);
      pCtx.stroke();
      pCtx.setLineDash([]);
    }

    pCtx.globalAlpha = 0.9;
    pCtx.strokeStyle = accent;
    pCtx.strokeRect(fl + 0.5, ft + 0.5, fw - 1, fh - 1);
    if (opts.letterbox) {
      const lb = Math.max(3, Math.round(fh * 0.14));
      pCtx.fillStyle = 'rgba(0, 0, 0, 0.72)';
      pCtx.fillRect(fl + 1, ft + 1, fw - 2, lb);
      pCtx.fillRect(fl + 1, ft + fh - lb - 1, fw - 2, lb);
    }
    // Reticle crosshair
    pCtx.fillStyle = '#ffffff';
    pCtx.fillRect(fx - 3, fy, 7, 1);
    pCtx.fillRect(fx, fy - 3, 1, 7);
    pCtx.restore();

    // Gadget icon or custom pixels centered at camera tile
    const compPx = getCompositeFramePixels();
    if (hasAnyPixel(compPx)) {
      const scale = Math.max(1, Math.floor(24 / editor.size));
      const d = editor.size * scale;
      drawPixelsToPreview(compPx, editor.size, cx - Math.floor(d * 0.5), cy - Math.floor(d * 0.5), scale, false);
    } else {
      pCtx.drawImage(getCameraGadgetCanvas(isMovie), cx - 10, cy - 10, 19, 19);
    }
    return;
  }

  // Dedicated live preview for all 5 LIGHT subtypes
  if (editor.type === 'LIGHT') {
    syncLightGlowBuffers(false);
    const outDim = 114;
    if (previewCanvas.width !== outDim || previewCanvas.height !== outDim) {
      previewCanvas.width = outDim;
      previewCanvas.height = outDim;
    }
    pCtx.imageSmoothingEnabled = false;
    pCtx.clearRect(0, 0, outDim, outDim);

    // Dark abyss backdrop inside preview
    pCtx.fillStyle = '#0d0e11';
    pCtx.fillRect(0, 0, outDim, outDim);

    const tNow = editor.playing ? state.uiTime : 0;
    const opts = editor.lightOpts || defaultLightOpts();

    if (isLightGlowMode()) {
      const scale = 3; // 38 * 3 = 114px exact integer fit
      const baseOff = Math.floor((outDim - TILE * scale) * 0.5);
      drawPixelsToPreview(editor.baseLightPixels, TILE, baseOff, baseOff, scale, false);
      const gc = getLightGlowPreviewCanvas();
      if (gc) {
        let rSum = 0, gSum = 0, bSum = 0, wSum = 0;
        const gpx = editor.glowPixels;
        if (Array.isArray(gpx)) {
          for (let i = 0; i < gpx.length; i++) {
            if (!gpx[i]) continue;
            const c = hexToRgb(gpx[i]);
            const w = Math.max(0.05, c.a) * (0.35 + ((c.r * 0.299 + c.g * 0.587 + c.b * 0.114) / 255) * 0.9);
            rSum += c.r * w; gSum += c.g * w; bSum += c.b * w; wSum += w;
          }
        }
        const haloRgb = wSum > 0.01
          ? { r: Math.round(rSum / wSum), g: Math.round(gSum / wSum), b: Math.round(bSum / wSum) }
          : hexToRgb(getEditorLightColor());
        drawLightGlowOverlay(pCtx, gc, outDim * 0.5, outDim * 0.5, LIGHT_GLOW_SIZE * scale, opts, tNow, 0, haloRgb);
      }
      return;
    }

    const rgb = hexToRgb(getEditorLightColor());
    if (editor.subType === 'LIGHT') {
      const pulse = opts.pulsating ? (0.60 + 0.40 * (0.5 + 0.5 * Math.sin(tNow * 2.1))) : 1;
      const peakA = clamp((opts.thick ? 0.72 : 0.44) * pulse, 0, 0.85);
      const ambA = clamp(peakA * 0.52, 0, 0.52);
      const grad = pCtx.createRadialGradient(outDim * 0.5, outDim * 0.5, 4, outDim * 0.5, outDim * 0.5, outDim * 0.72);
      grad.addColorStop(0, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${peakA})`);
      grad.addColorStop(0.5, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${ambA * 1.1})`);
      grad.addColorStop(1, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${ambA * 0.45})`);
      pCtx.fillStyle = grad;
      pCtx.fillRect(0, 0, outDim, outDim);
    } else if (editor.subType === 'TOP LIGHT') {
      const mixL = c => Math.min(255, Math.round(c + (255 - c) * 0.22));
      const grad = pCtx.createLinearGradient(0, 0, 0, outDim * 0.84);
      grad.addColorStop(0, `rgba(${mixL(rgb.r)}, ${mixL(rgb.g)}, ${mixL(rgb.b)}, 0.82)`);
      grad.addColorStop(0.35, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.50)`);
      grad.addColorStop(0.72, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.18)`);
      grad.addColorStop(1, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0)`);
      pCtx.fillStyle = grad;
      pCtx.fillRect(0, 0, outDim, outDim);
    } else if (editor.subType === 'FILL LIGHT') {
      const m = opts.fillMode || 'FULL SCREEN';
      if (m === 'TOP HALF') {
        const g = pCtx.createLinearGradient(0, 0, 0, outDim * 0.62);
        g.addColorStop(0, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.86)`);
        g.addColorStop(0.75, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.78)`);
        g.addColorStop(1, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0)`);
        pCtx.fillStyle = g;
        pCtx.fillRect(0, 0, outDim, Math.ceil(outDim * 0.64));
      } else if (m === 'BOTTOM HALF') {
        const g = pCtx.createLinearGradient(0, outDim * 0.38, 0, outDim);
        g.addColorStop(0, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0)`);
        g.addColorStop(0.25, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.78)`);
        g.addColorStop(1, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.86)`);
        pCtx.fillStyle = g;
        pCtx.fillRect(0, Math.floor(outDim * 0.38), outDim, Math.ceil(outDim * 0.64));
      } else if (m === 'LEFT HALF') {
        const g = pCtx.createLinearGradient(0, 0, outDim * 0.62, 0);
        g.addColorStop(0, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.86)`);
        g.addColorStop(0.75, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.78)`);
        g.addColorStop(1, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0)`);
        pCtx.fillStyle = g;
        pCtx.fillRect(0, 0, Math.ceil(outDim * 0.64), outDim);
      } else if (m === 'RIGHT HALF') {
        const g = pCtx.createLinearGradient(outDim * 0.38, 0, outDim, 0);
        g.addColorStop(0, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0)`);
        g.addColorStop(0.25, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.78)`);
        g.addColorStop(1, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.86)`);
        pCtx.fillStyle = g;
        pCtx.fillRect(Math.floor(outDim * 0.38), 0, Math.ceil(outDim * 0.64), outDim);
      } else if (m === 'CENTER BAND') {
        const g = pCtx.createLinearGradient(0, outDim * 0.16, 0, outDim * 0.84);
        g.addColorStop(0, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0)`);
        g.addColorStop(0.2, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.84)`);
        g.addColorStop(0.8, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.84)`);
        g.addColorStop(1, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0)`);
        pCtx.fillStyle = g;
        pCtx.fillRect(0, Math.floor(outDim * 0.16), outDim, Math.ceil(outDim * 0.68));
      } else {
        pCtx.fillStyle = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.84)`;
        pCtx.fillRect(0, 0, outDim, outDim);
      }
    }

    // Draw translucent placed light object centered
    const s = editor.size;
    const scale = Math.max(1, Math.floor(72 / s));
    const off = Math.floor((outDim - s * scale) * 0.5);
    pCtx.save();
    pCtx.globalAlpha = 0.52;
    drawPixelsToPreview(getCompositeFramePixels(), s, off, off, scale, false);
    pCtx.restore();

    // Surround Light vignette draws on top of the preview stage border
    if (editor.subType === 'SURROUND LIGHT') {
      const thick = opts.surroundThick || 'NORMAL';
      const innerFrac = thick === 'VERY THICK' ? 0.14 : (thick === 'THICK' ? 0.28 : 0.44);
      const edgeA = thick === 'VERY THICK' ? 0.88 : (thick === 'THICK' ? 0.78 : 0.68);
      const outerR = Math.hypot(outDim * 0.5, outDim * 0.5);
      const grad = pCtx.createRadialGradient(outDim * 0.5, outDim * 0.5, outerR * innerFrac, outDim * 0.5, outDim * 0.5, outerR);
      grad.addColorStop(0, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0)`);
      grad.addColorStop(0.6, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${edgeA * 0.45})`);
      grad.addColorStop(1, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${edgeA})`);
      pCtx.fillStyle = grad;
      pCtx.fillRect(0, 0, outDim, outDim);
    }
    return;
  }

  // Dedicated live parallax preview for FARBACK biome backdrop objects
  if (editor.type === 'FARBACK') {
    const outDim = 114;
    if (previewCanvas.width !== outDim || previewCanvas.height !== outDim) {
      previewCanvas.width = outDim;
      previewCanvas.height = outDim;
    }
    pCtx.imageSmoothingEnabled = false;
    const world = getActiveWorld();
    const sky = drawScenerySkyBackdrop(pCtx, outDim, outDim, world);
    const layers = (editor.farbackOpts && Array.isArray(editor.farbackOpts.layers)) ? editor.farbackOpts.layers : [];
    if (layers.length > 0) {
      renderSceneryComposite(pCtx, outDim, outDim, layers, {
        camX: state.uiTime * 44,
        camY: 0,
        zoom: 2.0,
        cx: outDim * 0.5,
        cy: outDim * 0.5,
        timeSec: state.uiTime,
        skyRgb: sky.tint,
        baseUnit: 0.62
      });
    }
    const compPx = getCompositeFramePixels();
    if (hasAnyPixel(compPx)) {
      const s = editor.size;
      const scale = Math.max(1, Math.floor(42 / s));
      const off = Math.floor((outDim - s * scale) * 0.5);
      pCtx.save();
      pCtx.globalAlpha = 0.72;
      drawPixelsToPreview(compPx, s, off, off, scale, false);
      pCtx.restore();
    }
    return;
  }

  // Dedicated live preview for all 9 Physics ENVIRONMENT attributes
  if (editor.type === 'ENVIRONMENT') {
    const outDim = 114;
    if (previewCanvas.width !== outDim || previewCanvas.height !== outDim) {
      previewCanvas.width = outDim;
      previewCanvas.height = outDim;
    }
    pCtx.imageSmoothingEnabled = false;
    pCtx.clearRect(0, 0, outDim, outDim);
    pCtx.fillStyle = '#0d0e11';
    pCtx.fillRect(0, 0, outDim, outDim);

    const tNow = editor.playing ? state.uiTime : 0;
    const sub = editor.subType || 'RAIN';
    const opts = editor.envOpts || defaultEnvOpts();

    // Backdrop attributes render behind sprite art; weather/particles render over it
    if (sub === 'STARS' || sub === 'CLOUDS') {
      envSys.drawEditorPreview(pCtx, outDim, sub, opts, tNow);
    }

    const s = editor.size;
    const scale = Math.max(1, Math.floor(64 / s));
    const off = Math.floor((outDim - s * scale) * 0.5);
    pCtx.save();
    pCtx.globalAlpha = 0.85;
    drawPixelsToPreview(getCompositeFramePixels(), s, off, off, scale, false);
    pCtx.restore();

    if (sub !== 'STARS' && sub !== 'CLOUDS') {
      envSys.drawEditorPreview(pCtx, outDim, sub, opts, tNow);
    }
    return;
  }

  // Dedicated live preview for DEADLY EMERGING (rhythm hide -> shake -> pop-out -> retract) & DEADLY MOVING (patrol glide)
  if (editor.type === 'HARMFUL' && (isEmergingHarmSubType(editor.subType) || isMovingHarmSubType(editor.subType))) {
    const outDim = 114;
    if (previewCanvas.width !== outDim || previewCanvas.height !== outDim) {
      previewCanvas.width = outDim;
      previewCanvas.height = outDim;
    }
    pCtx.imageSmoothingEnabled = false;
    pCtx.clearRect(0, 0, outDim, outDim);
    pCtx.fillStyle = '#0d0e11';
    pCtx.fillRect(0, 0, outDim, outDim);

    const s = editor.size;
    const opts = editor.harmOpts || defaultHarmOpts();
    const tNow = editor.playing ? state.uiTime : 1.5;
    const activeComposite = getCompositeFramePixels();

    if (isEmergingHarmSubType(editor.subType)) {
      const em = evalEmergingHazard(0, 0, opts, 0, tNow, false);
      const scale = Math.max(1, Math.floor(56 / s));
      const drawW = s * scale;
      const baseX = Math.floor((outDim - drawW) * 0.5);
      const baseY = Math.floor((outDim - drawW) * 0.5);

      // Subtle anchor wall strip showing where the trap emerges from
      pCtx.fillStyle = '#22262f';
      pCtx.strokeStyle = '#3a404f';
      pCtx.lineWidth = 1;
      if (em.dirY < 0) {
        pCtx.fillRect(baseX - 10, baseY + drawW, drawW + 20, 10);
        pCtx.strokeRect(baseX - 9.5, baseY + drawW + 0.5, drawW + 19, 9);
      } else if (em.dirY > 0) {
        pCtx.fillRect(baseX - 10, baseY - 10, drawW + 20, 10);
        pCtx.strokeRect(baseX - 9.5, baseY - 9.5, drawW + 19, 9);
      } else if (em.dirX < 0) {
        pCtx.fillRect(baseX + drawW, baseY - 10, 10, drawW + 20);
        pCtx.strokeRect(baseX + drawW + 0.5, baseY - 9.5, 9, drawW + 19);
      } else {
        pCtx.fillRect(baseX - 10, baseY - 10, 10, drawW + 20);
        pCtx.strokeRect(baseX - 9.5, baseY - 9.5, 9, drawW + 19);
      }

      if (editor.frames.length > 1) {
        // Multi-frame retracted -> emerged cels
        const maxIdx = editor.frames.length - 1;
        const fIdx = em.phase === 'hidden' || em.phase === 'shake'
          ? 0
          : clamp(Math.round(em.amount * maxIdx), 0, maxIdx);
        const px = fIdx === editor.frameIdx ? activeComposite : editor.frames[fIdx];
        drawPixelsToPreview(px, s, baseX + Math.round(em.shakeX * 1.5), baseY + Math.round(em.shakeY * 1.5), scale, false);
      } else if (em.amount > 0.01) {
        // Single-frame clipped sliding emerge along emergeDir
        pCtx.save();
        pCtx.beginPath();
        pCtx.rect(baseX, baseY, drawW, drawW);
        pCtx.clip();
        const slideOff = (1 - em.amount) * drawW;
        const dx = baseX - em.dirX * slideOff + Math.round(em.shakeX * 1.5);
        const dy = baseY - em.dirY * slideOff + Math.round(em.shakeY * 1.5);
        drawPixelsToPreview(activeComposite, s, dx, dy, scale, false);
        pCtx.restore();
      }

      // Phase status pill at top-left of preview
      pCtx.fillStyle = em.active ? '#cf5959' : (em.phase === 'shake' ? '#f28c38' : '#737c90');
      pCtx.fillRect(6, 6, 5, 5);
      return;
    }

    // DEADLY MOVING live horizontal/vertical patrol preview
    const mp = getDeadlyMovingParams(opts);
    const scale = Math.max(1, Math.floor(38 / s));
    const drawW = s * scale;
    const travel = Math.floor((outDim - drawW - 14) * 0.5);
    const wave = Math.sin(tNow * mp.freq);
    const isVert = opts.moveAxis === 'VERT';
    const cx = Math.floor((outDim - drawW) * 0.5) + (isVert ? 0 : Math.round(wave * travel));
    const cy = Math.floor((outDim - drawW) * 0.5) + (isVert ? Math.round(wave * travel) : 0);

    // Subtle patrol rail guide
    pCtx.strokeStyle = 'rgba(207, 89, 89, 0.28)';
    pCtx.lineWidth = 1;
    pCtx.beginPath();
    if (isVert) {
      pCtx.moveTo(outDim * 0.5, 10);
      pCtx.lineTo(outDim * 0.5, outDim - 10);
    } else {
      pCtx.moveTo(10, outDim * 0.5);
      pCtx.lineTo(outDim - 10, outDim * 0.5);
    }
    pCtx.stroke();

    let px = activeComposite;
    if (editor.frames.length > 1 && editor.playing) {
      const idx = Math.floor(tNow * getEditorActiveFps()) % editor.frames.length;
      px = idx === editor.frameIdx ? activeComposite : editor.frames[idx];
    }
    drawPixelsToPreview(px, s, cx, cy, scale, false);
    return;
  }

  if (isBigThingMode()) {
    const bo = editor.bigOpts || defaultBigOpts();
    const s = editor.size;
    const scale = Math.max(1, Math.floor(114 / s));
    const outDim = s * scale;
    if (previewCanvas.width !== outDim || previewCanvas.height !== outDim) {
      previewCanvas.width = outDim;
      previewCanvas.height = outDim;
    }
    pCtx.imageSmoothingEnabled = false;
    pCtx.clearRect(0, 0, outDim, outDim);

    const activeComposite = getCompositeFramePixels();
    const tNow = state.uiTime;
    const swayOff = bo.fx === 'SWAY' ? Math.round(Math.sin(tNow * 2.4) * Math.max(1, scale * 0.6)) : 0;
    const fadeAlpha = bo.fx === 'FADE' ? (0.68 + Math.sin(tNow * 2.2) * 0.28) : 1;

    if (bo.fx === 'GLOW') {
      const glowHex = (editor.palette && editor.palette[0]) || '#f28c38';
      const rgb = hexToRgb(glowHex);
      const pulse = 0.22 + Math.sin(tNow * 2.8) * 0.08;
      const gr = pCtx.createRadialGradient(outDim * 0.5, outDim * 0.5, 2, outDim * 0.5, outDim * 0.5, outDim * 0.52);
      gr.addColorStop(0, `rgba(${rgb.r},${rgb.g},${rgb.b},${pulse})`);
      gr.addColorStop(1, `rgba(${rgb.r},${rgb.g},${rgb.b},0)`);
      pCtx.fillStyle = gr;
      pCtx.fillRect(0, 0, outDim, outDim);
    }

    pCtx.save();
    pCtx.globalAlpha = fadeAlpha;
    if (isBigBackFrontMode()) {
      const backPx = editor.frameIdx === 0 ? activeComposite : (editor.frames[0] || createEmptyPixels(s));
      const frontPx = editor.frameIdx === 1 ? activeComposite : (editor.frames[1] || createEmptyPixels(s));
      drawPixelsToPreview(backPx, s, swayOff, 0, scale, false);
      // Crisp mini wireframe avatar sandwiched between BACK and FRONT cells
      const pDim = Math.max(12, Math.round(TILE * scale));
      const px = Math.round((outDim - pDim) * 0.5);
      const py = Math.round(outDim - pDim);
      pCtx.save();
      pCtx.globalAlpha = 0.82;
      pCtx.translate(px, py);
      drawDefaultWireframe(pCtx, pDim, pDim, 1, false, null, false);
      pCtx.restore();
      drawPixelsToPreview(frontPx, s, swayOff, 0, scale, false);
    } else {
      let framePx = activeComposite;
      if (isBigTransformingMode() && editor.frames.length > 1 && editor.playing) {
        const idx = editor.previewIdx % editor.frames.length;
        framePx = idx === editor.frameIdx ? activeComposite : editor.frames[idx];
      }
      drawPixelsToPreview(framePx, s, swayOff, 0, scale, false);
    }
    pCtx.restore();

    if (bo.fx === 'SPARKLE') {
      pCtx.save();
      for (let i = 0; i < 4; i++) {
        const ph = (tNow * 1.6 + i * 0.43) % 1;
        const sa = Math.sin(ph * Math.PI);
        if (sa <= 0.05) continue;
        const sx = Math.round((0.18 + ((i * 0.27 + Math.floor(tNow * 1.6 + i * 0.43) * 0.19) % 0.64)) * outDim);
        const sy = Math.round((0.18 + ((i * 0.37 + Math.floor(tNow * 1.6 + i * 0.43) * 0.29) % 0.64)) * outDim);
        pCtx.globalAlpha = sa * 0.9;
        pCtx.fillStyle = i % 2 === 0 ? '#ffffff' : '#ffe39f';
        pCtx.fillRect(sx, sy, Math.max(2, scale), Math.max(2, scale));
      }
      pCtx.restore();
    }
    return;
  }

  if (editor.type === 'DYNAMIC') {
    const outDim = 114;
    if (previewCanvas.width !== outDim || previewCanvas.height !== outDim) {
      previewCanvas.width = outDim;
      previewCanvas.height = outDim;
    }
    pCtx.imageSmoothingEnabled = false;
    pCtx.clearRect(0, 0, outDim, outDim);
    pCtx.fillStyle = '#0d0e11';
    pCtx.fillRect(0, 0, outDim, outDim);

    // Subtle floor guide line
    pCtx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    pCtx.fillRect(8, outDim - 14, outDim - 16, 1);

    const s = editor.size;
    const opts = editor.dynamicOpts || defaultDynamicOpts(editor.subType);
    const prog = compileDynamicProgram(opts.script || '');
    const marker = editor.dynPreviewMarker || 'DEFAULT';
    const tNow = editor.playing ? state.uiTime : 0;
    const evalRes = evaluateDynamicFrame(prog, marker, tNow, editor.frames.length, s, opts.pivots, {
      name: 'Player',
      area: 'Preview'
    });

    const fitScale = Math.min(3, Math.max(1, Math.floor(84 / Math.max(19, s))));
    const drawDim = s * fitScale;
    const footCx = outDim * 0.5;
    const footY = outDim - 14;
    const activeComposite = getCompositeFramePixels();

    // Optional ghost of equipped Body for ATTACHABLE companion alignment
    const showBodyGhost = editor.subType === 'ATTACHABLE';
    const eqBody = showBodyGhost && state.equippedBodyId
      ? state.sprites.find(sp => sp.id === state.equippedBodyId)
      : null;
    const drawBodyGhost = () => {
      if (!showBodyGhost) return;
      pCtx.save();
      pCtx.globalAlpha = 0.34;
      if (eqBody && eqBody._canvases && eqBody._canvases[0]) {
        const bDim = eqBody.size * fitScale;
        pCtx.drawImage(eqBody._canvases[0], Math.round(footCx - bDim * 0.5), Math.round(footY - bDim), bDim, bDim);
      } else {
        const wDim = TILE * fitScale;
        pCtx.translate(Math.round(footCx - wDim * 0.5), Math.round(footY - wDim));
        drawDefaultWireframe(pCtx, wDim, wDim, 1, false, null, false);
      }
      pCtx.restore();
    };

    if (showBodyGhost && !opts.behind) drawBodyGhost();

    for (let i = 0; i < evalRes.cels.length; i++) {
      const cState = evalRes.cels[i];
      if (!cState || (cState.opacity <= 0.004 && !cState.text && !cState.light)) continue;
      const pxArr = cState.idx === editor.frameIdx ? activeComposite : editor.frames[cState.idx];
      const hasArt = cState.opacity > 0.004 && pxArr && hasAnyPixel(pxArr);
      if (!hasArt && !cState.text && !cState.light) continue;

      const pvX = cState.pivotX * fitScale;
      const pvY = cState.pivotY * fitScale;
      const baseLeft = Math.round(footCx - drawDim * 0.5);
      const baseTop = Math.round(footY - drawDim);
      const normRot = ((cState.rot % 360) + 360) % 360;
      const isZeroRot = normRot <= 0.01 || normRot >= 359.99;

      pCtx.save();
      pCtx.imageSmoothingEnabled = false;
      pCtx.globalAlpha = clamp(cState.opacity > 0.004 ? cState.opacity : 1, 0, 1);
      if (cState.bright) pCtx.globalCompositeOperation = 'lighter';
      pCtx.translate(baseLeft + pvX + cState.x * fitScale, baseTop + pvY + cState.y * fitScale);
      if (Math.abs(cState.rot) > 0.01) pCtx.rotate((cState.rot * Math.PI) / 180);
      const sx = (cState.flipH ? -1 : 1) * cState.scale;
      const sy = (cState.flipV ? -1 : 1) * cState.scale;
      if (Math.abs(sx - 1) > 0.002 || Math.abs(sy - 1) > 0.002) pCtx.scale(sx, sy);

      if (cState.light) {
        const lr = Array.isArray(cState.light) ? cState.light[0] : (cState.light.r ?? 255);
        const lg = Array.isArray(cState.light) ? cState.light[1] : (cState.light.g ?? 226);
        const lb = Array.isArray(cState.light) ? cState.light[2] : (cState.light.b ?? 160);
        const glowRad = Math.max(12, drawDim * 0.58);
        const g = pCtx.createRadialGradient(0, 0, 1, 0, 0, glowRad);
        g.addColorStop(0, `rgba(${lr}, ${lg}, ${lb}, 0.45)`);
        g.addColorStop(1, `rgba(${lr}, ${lg}, ${lb}, 0)`);
        pCtx.fillStyle = g;
        pCtx.fillRect(-glowRad, -glowRad, glowRad * 2, glowRad * 2);
      }

      if (hasArt) {
        const cCanvas = pixelsToCanvas(pxArr, s);
        if (isZeroRot && Math.abs(cState.scale) > 0.002) {
          const xa = baseLeft + pvX + cState.x * fitScale + (-pvX) * sx;
          const xb = baseLeft + pvX + cState.x * fitScale + (drawDim - pvX) * sx;
          const ya = baseTop + pvY + cState.y * fitScale + (-pvY) * sy;
          const yb = baseTop + pvY + cState.y * fitScale + (drawDim - pvY) * sy;
          const px0 = Math.round(Math.min(xa, xb));
          const px1 = Math.round(Math.max(xa, xb));
          const py0 = Math.round(Math.min(ya, yb));
          const py1 = Math.round(Math.max(ya, yb));
          const pw = px1 - px0;
          const ph = py1 - py0;
          if (pw > 0 && ph > 0) {
            pCtx.save();
            pCtx.setTransform(1, 0, 0, 1, 0, 0);
            pCtx.imageSmoothingEnabled = false;
            if (!cState.flipH && !cState.flipV) {
              pCtx.drawImage(cCanvas, px0, py0, pw, ph);
            } else {
              pCtx.translate((px0 + px1) * 0.5, (py0 + py1) * 0.5);
              pCtx.scale(cState.flipH ? -1 : 1, cState.flipV ? -1 : 1);
              pCtx.drawImage(cCanvas, -pw * 0.5, -ph * 0.5, pw, ph);
            }
            pCtx.restore();
          }
        } else {
          pCtx.drawImage(cCanvas, -pvX, -pvY, drawDim, drawDim);
        }
      }

      if (cState.text) {
        const fnt = String(cState.font || 'white').toLowerCase();
        const isBlack = fnt.includes('black');
        pCtx.font = '16px "Pixellari", monospace';
        pCtx.textAlign = cState.align === 'left' ? 'left' : (cState.align === 'right' ? 'right' : 'center');
        pCtx.textBaseline = 'middle';
        pCtx.fillStyle = isBlack ? '#0d0e11' : '#f4eee6';
        pCtx.fillText(cState.text, 0, 0);
      }
      pCtx.restore();
    }

    if (showBodyGhost && opts.behind) drawBodyGhost();

    if (evalRes.activeSay && evalRes.activeSay.text) {
      pCtx.save();
      pCtx.font = '16px "Pixellari", monospace';
      pCtx.textAlign = 'center';
      pCtx.textBaseline = 'top';
      pCtx.fillStyle = 'rgba(13, 14, 17, 0.88)';
      pCtx.fillRect(4, 3, outDim - 8, 19);
      pCtx.strokeStyle = '#e8dfd4';
      pCtx.strokeRect(4.5, 3.5, outDim - 9, 18);
      pCtx.fillStyle = '#ffd48c';
      pCtx.fillText(evalRes.activeSay.text.slice(0, 12), outDim * 0.5, 4);
      pCtx.restore();
    }
    return;
  }

  const s = editor.size;
  const tileCount = editor.previewTileMode === '3x3' ? 3 : 1;
  const rawSpan = s * tileCount;
  const scale = Math.max(1, Math.floor(114 / rawSpan));
  const outDim = rawSpan * scale;
  if (previewCanvas.width !== outDim || previewCanvas.height !== outDim) {
    previewCanvas.width = outDim;
    previewCanvas.height = outDim;
  }
  pCtx.imageSmoothingEnabled = false;
  pCtx.clearRect(0, 0, outDim, outDim);

  const activeComposite = getCompositeFramePixels();
  let basePixels = activeComposite;
  let overlayPixels = null;
  let overlayOffX = 0;
  let overlayOffY = 0;
  let flipX = false;

  if (isBodyRigMode()) {
    const list = editor.frames;
    const standList = (Array.isArray(editor.stateFrames.STAND) && editor.stateFrames.STAND.length)
      ? editor.stateFrames.STAND
      : [createEmptyPixels(s)];
    const standFps = clamp(Math.round((editor.stateFps && editor.stateFps.STAND) || editor.fps || 6), 1, 24);
    const standPx = (editor.bodyState === 'STAND' && editor.frameIdx === 0) ? activeComposite : standList[0];

    if (editor.bodyState === 'BLINK') {
      const celMode = getEditorBodyCelMode('BLINK');
      const blinkFps = clamp(Math.round((editor.stateFps && editor.stateFps.BLINK) || editor.fps || 6), 1, 24);
      const standIdx = editor.playing
        ? (standList.length > 1 ? (Math.floor(state.uiTime * standFps) % standList.length) : 0)
        : (celMode === 'SYNC' ? (editor.frameIdx % standList.length) : 0);
      const curStandPx = standList[standIdx] || standList[0];

      let showBlink = true;
      let bIdx = editor.frameIdx;
      if (editor.playing) {
        if (celMode === 'SYNC') {
          const openDur = 1.4;
          const blinkDur = clamp(Math.max(0.18, 1 / blinkFps), 0.18, 0.55);
          const tCycle = state.uiTime % (openDur + blinkDur);
          showBlink = tCycle >= openDur;
          bIdx = standIdx % list.length;
        } else {
          const openDur = 1.35;
          const blinkDur = list.length > 1
            ? clamp(list.length / blinkFps, 0.18, 2.5)
            : clamp(Math.max(0.18, 1 / blinkFps), 0.18, 0.5);
          const tCycle = state.uiTime % (openDur + blinkDur);
          showBlink = tCycle >= openDur;
          bIdx = showBlink ? clamp(Math.floor((tCycle - openDur) * blinkFps), 0, list.length - 1) : 0;
        }
      }
      const blinkPx = bIdx === editor.frameIdx ? activeComposite : list[bIdx];
      if (celMode === 'REPLACE') {
        basePixels = showBlink ? blinkPx : curStandPx;
        overlayPixels = null;
      } else {
        basePixels = curStandPx;
        overlayPixels = showBlink ? blinkPx : null;
        if (celMode === 'OVERLAY' && showBlink && standList.length > 1) {
          const offs = getEditorLiveFollowOffsets('BLINK', standList, list, activeComposite, s);
          const off = offs[standIdx];
          if (off) {
            overlayOffX = off.dx || 0;
            overlayOffY = off.dy || 0;
          }
        }
      }
    } else if (editor.bodyState === 'TALK') {
      const celMode = getEditorBodyCelMode('TALK');
      const talkFps = clamp(Math.round((editor.stateFps && editor.stateFps.TALK) || editor.fps || 6), 1, 24);
      const standIdx = editor.playing
        ? (standList.length > 1 ? (Math.floor(state.uiTime * standFps) % standList.length) : 0)
        : (celMode === 'SYNC' ? (editor.frameIdx % standList.length) : 0);
      const curStandPx = standList[standIdx] || standList[0];

      let talkPx = null;
      if (!editor.playing) {
        talkPx = activeComposite;
      } else {
        const talkTick = Math.floor(state.uiTime * talkFps);
        if (celMode === 'SYNC') {
          const tIdx = standIdx % list.length;
          talkPx = (talkTick % 2 === 0) ? (tIdx === editor.frameIdx ? activeComposite : list[tIdx]) : null;
        } else if (list.length > 1) {
          const tIdx = talkTick % list.length;
          talkPx = tIdx === editor.frameIdx ? activeComposite : list[tIdx];
        } else {
          talkPx = (talkTick % 2 === 0) ? activeComposite : null;
        }
      }
      if (celMode === 'REPLACE') {
        basePixels = talkPx || curStandPx;
        overlayPixels = null;
      } else {
        basePixels = curStandPx;
        overlayPixels = talkPx;
        if (celMode === 'OVERLAY' && talkPx && standList.length > 1) {
          const offs = getEditorLiveFollowOffsets('TALK', standList, list, activeComposite, s);
          const off = offs[standIdx];
          if (off) {
            overlayOffX = off.dx || 0;
            overlayOffY = off.dy || 0;
          }
        }
      }
    } else if (editor.bodyState === 'WALK' && list.length === 1 && editor.playing) {
      basePixels = (editor.previewTick % 2 === 0) ? activeComposite : standPx;
    } else if (editor.bodyState === 'RUN' && list.length === 1 && editor.playing) {
      const runMode = getEditorBodyCelMode('RUN');
      if (runMode === 'HOLD' || !hasAnyPixel(activeComposite)) {
        basePixels = activeComposite;
      } else if (runMode === 'STAND') {
        basePixels = (editor.previewTick % 2 === 0) ? activeComposite : standPx;
      } else {
        const walkList = editor.stateFrames.WALK;
        const walkBase = (Array.isArray(walkList) && walkList[0] && hasAnyPixel(walkList[0])) ? walkList[0] : standPx;
        basePixels = (editor.previewTick % 2 === 0) ? activeComposite : walkBase;
      }
    } else if ((editor.bodyState === 'CLIMB' || editor.bodyState === 'CREATE') && list.length === 1 && editor.playing) {
      basePixels = activeComposite;
      flipX = (editor.previewTick % 2 === 1);
    } else if (list.length > 1 && editor.playing) {
      const idx = editor.previewIdx % list.length;
      basePixels = idx === editor.frameIdx ? activeComposite : list[idx];
    }
  } else if (!isEditorSingleCelMode() && editor.frames.length > 1 && editor.playing) {
    let idx = editor.previewIdx % editor.frames.length;
    if (editor.animMode === 'PING-PONG') {
      const span = editor.frames.length * 2 - 2;
      const step = editor.previewTick % span;
      idx = step < editor.frames.length ? step : span - step;
    }
    basePixels = idx === editor.frameIdx ? activeComposite : editor.frames[idx];
  }

  // Live interactive preview for FURRY, DRIFTY & CLOTHY THING subtypes (hover preview to brush/push!)
  if (editor.type === 'THING' && isDynamicThingSubType(editor.subType)) {
    const sub = editor.subType;
    const opts = editor.thingOpts || defaultThingOpts();
    const t = editor.playing ? state.uiTime : 0;
    const invSpan = 1 / Math.max(1, s - 1);
    const hv = editor.previewHover || { active: false, nx: 0.5, ny: 0.5, vx: 0, vy: 0, energy: 0, lastT: 0 };
    const hoverAge = state.uiTime - (hv.lastT || 0);
    const hoverDecay = hv.active ? Math.exp(-Math.max(0, hoverAge) * 3.5) : 0;
    const hvVx = hv.vx * hoverDecay;
    const hvVy = hv.vy * hoverDecay;
    const hvEnergy = clamp(hv.energy * hoverDecay, 0, 1.8);

    const drawPixelSprite = (ox, oy, copyScale, alphaVal, rowShiftFn, rowLiftFn = null) => {
      const pxStep = Math.max(1, Math.round(scale * copyScale));
      const drawDim = s * pxStep;
      const baseX = Math.round(ox + (s * scale - drawDim) * 0.5);
      const baseY = Math.round(oy + (s * scale - drawDim) * (sub === 'FURRY' ? 1 : 0.5));
      if (alphaVal < 0.999) pCtx.globalAlpha = clamp(alphaVal, 0, 1);
      for (let y = 0; y < s; y++) {
        const sxOff = rowShiftFn ? rowShiftFn(y) : 0;
        const syOff = rowLiftFn ? rowLiftFn(y) : 0;
        const rowOff = y * s;
        for (let x = 0; x < s; x++) {
          const hex = basePixels[rowOff + x];
          if (!hex) continue;
          pCtx.fillStyle = hex;
          pCtx.fillRect(baseX + Math.round((x + sxOff) * pxStep), baseY + Math.round((y + syOff) * pxStep), pxStep, pxStep);
        }
      }
      if (alphaVal < 0.999) pCtx.globalAlpha = 1;
    };

    const drawDynThingTile = (ox, oy, seed, tileCxNorm, tileCyNorm) => {
      const relX = tileCxNorm - hv.nx;
      const relY = tileCyNorm - hv.ny;
      const hDist = Math.hypot(relX, relY);
      const hProx = hv.active ? clamp(1 - hDist * 1.35, 0, 1) : 0;
      const pushDirX = hDist > 0.02 ? (relX / hDist) : 1;
      const pushDirY = hDist > 0.02 ? (relY / hDist) : -1;
      const demoPulse = Math.pow(Math.max(0, Math.sin(t * 1.65 + seed)), 4);

      if (sub === 'FURRY') {
        const layout = opts.layout || 'SINGLE';
        const style = opts.style || 'NORMAL';
        const skewMult = style === 'EXTRA SKEW' ? 1.45 : (style === 'SMALL PUSH' ? 0.45 : 1.0);
        const hvBend = hProx * clamp(hvVx * 0.34 + pushDirX * (1.2 + hvEnergy * 1.4), -4.5, 4.5);
        const baseBend = (Math.sin(t * 2.4 + seed) * 0.95 + demoPulse * 2.6 + hvBend) * skewMult;
        const spPushX = style === 'SMALL PUSH' ? Math.round((demoPulse * 1.8 + hProx * (hvVx * 0.16 + pushDirX * 1.5)) * scale) : 0;

        const drawTuft = (tox, toy, cScale, cSeed, extraB = 0) => {
          const weed = style === 'WEEDY' ? Math.sin(t * 3.1 + cSeed * 2.2) * 1.4 : 0;
          const tip = clamp(baseBend + extraB + weed, -5.5, 5.5);
          drawPixelSprite(
            ox + tox + spPushX,
            oy + toy,
            cScale,
            1,
            (y) => {
              const u = 1 - y * invSpan;
              const rust = Math.sin(t * 8.2 + cSeed + y * 0.55) * (demoPulse * 0.4 + hvEnergy * hProx * 0.5) * u;
              return Math.round(tip * u * u + rust);
            }
          );
        };

        if (layout === 'CLUSTER' || layout === 'SPARSE') {
          const offs = layout === 'SPARSE' ? [-5, 0, 5] : [-7, -3.5, 0, 3.5, 7];
          for (let ci = 0; ci < offs.length; ci++) {
            drawTuft(offs[ci] * scale, (ci & 1) ? -scale : 0, 0.72, seed + ci * 1.4, (ci - (offs.length - 1) * 0.5) * 0.35);
          }
        } else if (layout === 'ROUND') {
          const spin = t * 0.7 + demoPulse * 0.55 + hvEnergy * hProx * 0.4;
          const rad = (3.4 + demoPulse * 1.4 + hvEnergy * hProx * 1.5) * scale;
          for (let ci = 0; ci < 5; ci++) {
            const ang = spin + (ci * Math.PI * 2) / 5;
            drawTuft(Math.cos(ang) * rad, Math.sin(ang) * rad * 0.72, 0.65, seed + ci * 1.7, Math.cos(ang) * 1.2);
          }
        } else {
          drawTuft(0, 0, 1, seed, 0);
        }

        // Periodic preview of land-ripped sprite particle when ripMode !== 'NONE'
        if (editor.playing && opts.ripMode !== 'NONE') {
          const cycle = (t * 0.75 + seed * 0.3) % 1;
          if (cycle < 0.65) {
            const rp = cycle / 0.65;
            const floatUp = opts.ripMode === 'FLOAT';
            const rx = (2.2 + rp * 5.2 + Math.sin(rp * 7 + seed) * 1.1) * scale;
            const ry = (floatUp ? (-2.5 - rp * 9.5) : (-3.5 - Math.sin(rp * Math.PI) * 3.8 + rp * rp * 9.5)) * scale;
            drawPixelSprite(ox + rx, oy + ry, 0.52, (1 - rp) * 0.9, null);
          }
        }
      } else if (sub === 'DRIFTY') {
        const lw = opts.lightweight ? 1.28 : 1.0;
        const hvPushX = hProx * clamp(hvVx * 0.32 + pushDirX * (2.6 + hvEnergy * 2.2), -5.5, 5.5) * lw;
        const hvPushY = hProx * clamp(hvVy * 0.32 + pushDirY * (2.2 + hvEnergy * 1.8), -5.0, 5.0) * lw;
        const demoPushX = Math.sin(t * 1.35 + seed) * 2.2 * lw + hvPushX;
        const demoPushY = Math.sin(t * 1.75 + seed * 1.2) * 1.9 * lw + hvPushY;

        // Rising, fading, player-pushable sprite copies (DRIFTY signature!)
        if (editor.playing && opts.driftyParticles !== false) {
          for (let pi = 0; pi < 3; pi++) {
            const pPhase = (t * 0.42 + pi / 3 + seed * 0.17) % 1;
            const pFade = clamp(pPhase / 0.18, 0, 1) * clamp((1 - pPhase) / 0.45, 0, 1) * 0.68;
            if (pFade <= 0.03) continue;
            const pxOff = (Math.sin(pPhase * 5.2 + pi * 2.1 + seed) * 3.2 + (pi - 1) * 2.4 + hvPushX * (0.7 + pPhase * 0.8)) * scale;
            const pyOff = (-1.5 - pPhase * 11.5 * lw + hvPushY * (0.6 + pPhase * 0.6)) * scale;
            drawPixelSprite(ox + pxOff, oy + pyOff, 0.56 + (pi & 1) * 0.12, pFade, null);
          }
        }

        const baseA = 0.88 + 0.12 * Math.sin(t * 1.9 + seed);
        drawPixelSprite(
          ox,
          oy,
          1,
          baseA,
          (y) => Math.round(demoPushX + Math.sin(t * 2.4 + seed + y * 0.34) * 0.65),
          () => Math.round(demoPushY)
        );
      } else {
        // CLOTHY: single hanging fabric strip OR 5-panel square cluster
        const layout = opts.layout || 'SINGLE';
        const lw = opts.lightweight ? 1.3 : 1.0;
        const hvSwing = hProx * clamp(hvVx * 0.36 + pushDirX * (1.8 + hvEnergy * 1.8), -5.2, 5.2) * lw;
        const hvLift = hProx * clamp(hvVy * 0.22 + pushDirY * 1.2 - Math.abs(hvVx) * 0.06, -3.0, 2.5) * lw;
        const clothSwing = (Math.sin(t * 1.9 + seed) * 1.55 + demoPulse * 2.8) * lw + hvSwing;
        const waveAmp = (1.1 + demoPulse * 1.35 + hvEnergy * hProx * 1.2) * lw;

        const drawClothPanel = (cox, coy, cScale, cSeed, extraSkew = 0) => {
          drawPixelSprite(
            ox + cox,
            oy + coy,
            cScale,
            1,
            (y) => {
              const u = y * invSpan;
              const wave = Math.sin(t * 4.2 - u * 4.8 + cSeed) * waveAmp;
              return Math.round((clothSwing + wave) * Math.pow(u, 1.2) + extraSkew * (u - 0.5));
            },
            (y) => {
              const u = y * invSpan;
              return Math.round(hvLift * u - Math.min(1.5, Math.abs(clothSwing) * 0.16 * u));
            }
          );
        };

        if (layout === 'CLUSTER') {
          const pts = [
            { ox: -4.5, oy: -4, sk: -1.4 },
            { ox: 4.5, oy: -4, sk: 1.4 },
            { ox: -4.5, oy: 4, sk: 1.2 },
            { ox: 4.5, oy: 4, sk: -1.2 },
            { ox: 0, oy: 0, sk: 0 }
          ];
          for (let ci = 0; ci < pts.length; ci++) {
            const pt = pts[ci];
            drawClothPanel(pt.ox * scale, pt.oy * scale, 0.68, seed + ci * 1.31, pt.sk);
          }
        } else {
          drawClothPanel(0, 0, 1, seed, 0);
        }
      }
    };

    for (let ty = 0; ty < tileCount; ty++) {
      for (let tx = 0; tx < tileCount; tx++) {
        drawDynThingTile(
          tx * s * scale,
          ty * s * scale,
          tx * 1.1 + ty * 1.7,
          (tx + 0.5) / tileCount,
          (ty + 0.5) / tileCount
        );
      }
    }
    return;
  }

  // Organic varied-timing preview for CHANGING (LIVELY THING)
  if (editor.type === 'CHANGING' && editor.subType === 'LIVELY THING' && editor.frames.length > 1 && editor.playing) {
    const livFps = getEditorActiveFps();
    for (let ty = 0; ty < tileCount; ty++) {
      for (let tx = 0; tx < tileCount; tx++) {
        const seed = tx * 12.9898 + ty * 78.233;
        const idx = evalLivelyFrameIndex(editor.frames.length, state.uiTime, livFps, seed);
        const px = idx === editor.frameIdx ? activeComposite : editor.frames[idx];
        drawPixelsToPreview(px, s, tx * s * scale, ty * s * scale, scale, flipX);
      }
    }
    return;
  }

  // Smooth camera-driven Cell 2 fade-over-Cell 1 glimmering preview for CHANGING (SPARKLING)
  if (editor.type === 'CHANGING' && editor.subType === 'SPARKLING' && editor.frames.length > 1 && editor.playing) {
    const spFps = getEditorActiveFps();
    const t = state.uiTime;
    const virtCamX = Math.sin(t * 1.45) * 46;
    const virtCamY = Math.cos(t * 0.95) * 18;
    const basePx = editor.frameIdx === 0 ? activeComposite : editor.frames[0];
    const sheenPx = editor.frameIdx === 1 ? activeComposite : editor.frames[1];
    for (let ty = 0; ty < tileCount; ty++) {
      for (let tx = 0; tx < tileCount; tx++) {
        const ox = tx * s * scale;
        const oy = ty * s * scale;
        const seed = tx * 12.9898 + ty * 78.233;
        drawPixelsToPreview(basePx, s, ox, oy, scale, flipX);
        const sparkA = evalSparklingFadeAlpha(virtCamX, virtCamY, seed, spFps);
        if (sparkA > 0.01) {
          pCtx.save();
          pCtx.globalAlpha = sparkA;
          drawPixelsToPreview(sheenPx, s, ox, oy, scale, flipX);
          pCtx.restore();
        }
      }
    }
    return;
  }

  // Live equipped-Body preview for WEARABLE / HOLDABLE / HOLDABLE INSTRUMENT when Body Ghost is enabled
  if (tileCount === 1 && editor.showBodyGhost && isBodyGhostSupported() && editor.type !== 'BODY') {
    const ghost = getBodyGhostSource();
    if (ghost && ghost.canvas) {
      const outDim = 114;
      if (previewCanvas.width !== outDim || previewCanvas.height !== outDim) {
        previewCanvas.width = outDim;
        previewCanvas.height = outDim;
      }
      pCtx.imageSmoothingEnabled = false;
      pCtx.clearRect(0, 0, outDim, outDim);
      pCtx.fillStyle = '#0d0e11';
      pCtx.fillRect(0, 0, outDim, outDim);

      const pScale = ghost.size > 22 ? 2 : 3;
      const footX = Math.round(outDim * 0.5);
      const footY = Math.round(outDim * 0.78);
      const bodyW = ghost.size * pScale;
      const itemW = s * pScale;
      const itemCanvas = pixelsToCanvas(basePixels, s);

      if (editor.type === 'WEARABLE' && editor.subType === 'BACK') {
        pCtx.drawImage(itemCanvas, Math.round(footX - itemW * 0.5), Math.round(footY - itemW), itemW, itemW);
        pCtx.drawImage(ghost.canvas, Math.round(footX - bodyW * 0.5), Math.round(footY - bodyW), bodyW, bodyW);
      } else if (editor.type === 'WEARABLE') {
        pCtx.drawImage(ghost.canvas, Math.round(footX - bodyW * 0.5), Math.round(footY - bodyW), bodyW, bodyW);
        const wyOff = editor.subType === 'HAT'
          ? -(ghost.size + s * 0.25)
          : (editor.subType === 'FACE' ? -Math.round(ghost.size * 0.96) : -s);
        pCtx.drawImage(itemCanvas, Math.round(footX - itemW * 0.5), Math.round(footY + wyOff * pScale), itemW, itemW);
      } else {
        pCtx.drawImage(ghost.canvas, Math.round(footX - bodyW * 0.5), Math.round(footY - bodyW), bodyW, bodyW);
        const hx = Math.round(footX + (ghost.size * 0.34 - s * 0.35) * pScale);
        const hy = Math.round(footY + (-ghost.size * 0.42 - s * 0.65) * pScale);
        pCtx.drawImage(itemCanvas, hx, hy, itemW, itemW);
      }
      return;
    }
  }

  const previewAlpha = editor.type === 'LIQUID' ? getLiquidOpacity(editor.liquidOpts) : 1;
  if (previewAlpha <= 0.001) return;
  pCtx.save();
  if (previewAlpha < 0.999) pCtx.globalAlpha = previewAlpha;
  for (let ty = 0; ty < tileCount; ty++) {
    for (let tx = 0; tx < tileCount; tx++) {
      drawPixelsToPreview(basePixels, s, tx * s * scale, ty * s * scale, scale, flipX);
      if (overlayPixels) {
        drawPixelsToPreview(
          overlayPixels,
          s,
          tx * s * scale + overlayOffX * scale,
          ty * s * scale + overlayOffY * scale,
          scale,
          flipX
        );
      }
    }
  }
  pCtx.restore();
}

export function renderCelsStrip() {
  celsStrip.innerHTML = '';
  const s = editor.size;

  updateTimelineCelControlsUI();

  if (edFrameCounter) {
    if (isLightGlowMode()) {
      edFrameCounter.textContent = editor.lightGlowCell === 1 ? 'GLOW 2/2' : 'BASE 1/2';
    } else if (isMotionMode()) {
      edFrameCounter.textContent = editor.frameIdx === 2 ? 'EFFECT 3/3' : (editor.frameIdx === 1 ? 'FRAME 2/3' : 'FRAME 1/3');
    } else if (isInteractingFixedTwoMode()) {
      edFrameCounter.textContent = editor.frameIdx === 1 ? 'FRAME 2/2' : 'FRAME 1/2';
    } else if (isBigBackFrontMode()) {
      edFrameCounter.textContent = editor.frameIdx === 1 ? 'FRONT 2/2' : 'BACK 1/2';
    } else if (editor.type === 'CHANGING') {
      edFrameCounter.textContent = editor.frameIdx === 1 ? 'CELL 2/2' : 'CELL 1/2';
    } else if (isBigTransformingMode()) {
      edFrameCounter.textContent = `CELL ${editor.frameIdx + 1}/${editor.frames.length} (MAX ${BIG_THING_MAX_TRANSFORM_CELLS})`;
    } else if (isBigSingleCellMode()) {
      edFrameCounter.textContent = `${editor.size}x${editor.size} | 1 CEL`;
    } else if (isBodyRigMode()) {
      edFrameCounter.textContent = `${editor.bodyState} ${editor.frameIdx + 1}/${editor.frames.length}`;
    } else if (editor.type === 'DYNAMIC') {
      edFrameCounter.textContent = `CEL ${editor.frameIdx + 1}/${editor.frames.length}`;
    } else if (isEditorSingleCelMode()) {
      edFrameCounter.textContent = '1 CEL';
    } else {
      edFrameCounter.textContent = `F ${editor.frameIdx + 1}/${editor.frames.length}`;
    }
  }

  if (isLightGlowMode()) {
    syncLightGlowBuffers();
    const glowCells = [
      { idx: 0, label: '19x19', barColor: '#3e6fc9', pixels: editor.baseLightPixels, dim: TILE },
      { idx: 1, label: '38x38', barColor: '#d4822e', pixels: editor.glowPixels, dim: LIGHT_GLOW_SIZE }
    ];
    for (const gc of glowCells) {
      const item = document.createElement('div');
      item.className = 'cel-item' + (editor.lightGlowCell === gc.idx ? ' active' : '');

      const head = document.createElement('div');
      head.className = 'cel-head';
      head.innerHTML = `<span>${gc.idx + 1}</span><span>${gc.idx === 0 ? 'BASE' : 'GLOW'}</span>`;

      const bar = document.createElement('div');
      bar.className = 'cel-state-bar';
      bar.style.background = gc.barColor;
      bar.textContent = gc.label;

      const art = document.createElement('div');
      art.className = 'cel-art';
      art.appendChild(pixelsToCanvas(gc.pixels, gc.dim));

      item.appendChild(head);
      item.appendChild(bar);
      item.appendChild(art);
      item.addEventListener('click', () => selectLightGlowCell(gc.idx, true));
      celsStrip.appendChild(item);
    }
    return;
  }

  if (isMotionMode()) {
    const motionCells = [
      { idx: 0, title: 'FRAME 1', label: 'POSE 1', barColor: '#3e6fc9' },
      { idx: 1, title: 'FRAME 2', label: 'POSE 2', barColor: '#2f8f9d' },
      { idx: 2, title: 'EFFECT', label: 'CEL 3', barColor: '#c96b2b' }
    ];
    for (const mc of motionCells) {
      const item = document.createElement('div');
      item.className = 'cel-item' + (editor.frameIdx === mc.idx ? ' active' : '');

      const head = document.createElement('div');
      head.className = 'cel-head';
      head.style.justifyContent = 'center';
      head.textContent = mc.title;

      const bar = document.createElement('div');
      bar.className = 'cel-state-bar';
      bar.style.background = mc.barColor;
      bar.textContent = mc.label;

      const art = document.createElement('div');
      art.className = 'cel-art';
      const celPx = editor.frameIdx === mc.idx
        ? getCompositeFramePixels(editor.frames[mc.idx] || createEmptyPixels(s))
        : (editor.frames[mc.idx] || createEmptyPixels(s));
      art.appendChild(pixelsToCanvas(celPx, s));

      item.appendChild(head);
      item.appendChild(bar);
      item.appendChild(art);
      item.addEventListener('click', () => {
        clearEditorSelection(true);
        editor.frameIdx = mc.idx;
        editor.previewIdx = mc.idx;
        updatePreviewHeaderUI();
        syncMotionCelTabStates();
        emitWorldEvent('editor:fx-frame-switched');
        refreshEditorAll();
      });
      celsStrip.appendChild(item);
    }
    syncMotionCelTabStates();
    return;
  }

  if (isInteractingFixedTwoMode()) {
    const intCells = [
      { idx: 0, title: 'FRAME 1', label: 'POSE 1', barColor: '#3e6fc9' },
      { idx: 1, title: 'FRAME 2', label: 'POSE 2', barColor: '#2f8f9d' }
    ];
    for (const ic of intCells) {
      const item = document.createElement('div');
      item.className = 'cel-item' + (editor.frameIdx === ic.idx ? ' active' : '');

      const head = document.createElement('div');
      head.className = 'cel-head';
      head.style.justifyContent = 'center';
      head.textContent = ic.title;

      const bar = document.createElement('div');
      bar.className = 'cel-state-bar';
      bar.style.background = ic.barColor;
      bar.textContent = ic.label;

      const art = document.createElement('div');
      art.className = 'cel-art';
      const celPx = editor.frameIdx === ic.idx
        ? getCompositeFramePixels(editor.frames[ic.idx] || createEmptyPixels(s))
        : (editor.frames[ic.idx] || createEmptyPixels(s));
      art.appendChild(pixelsToCanvas(celPx, s));

      item.appendChild(head);
      item.appendChild(bar);
      item.appendChild(art);
      item.addEventListener('click', () => {
        clearEditorSelection(true);
        editor.frameIdx = ic.idx;
        editor.previewIdx = ic.idx;
        updatePreviewHeaderUI();
        syncInteractCelTabStates();
        emitWorldEvent('editor:fx-frame-switched');
        refreshEditorAll();
      });
      celsStrip.appendChild(item);
    }
    syncInteractCelTabStates();
    return;
  }

  if (isBigBackFrontMode()) {
    const bfCells = [
      { idx: 0, title: 'BACK', label: 'BEHIND', barColor: '#3e6fc9' },
      { idx: 1, title: 'FRONT', label: 'IN FRONT', barColor: '#d4822e' }
    ];
    for (const bc of bfCells) {
      const item = document.createElement('div');
      item.className = 'cel-item' + (editor.frameIdx === bc.idx ? ' active' : '');

      const head = document.createElement('div');
      head.className = 'cel-head';
      head.innerHTML = `<span>${bc.idx + 1}</span><span>${bc.title}</span>`;

      const bar = document.createElement('div');
      bar.className = 'cel-state-bar';
      bar.style.background = bc.barColor;
      bar.textContent = bc.label;

      const art = document.createElement('div');
      art.className = 'cel-art';
      const celPx = editor.frameIdx === bc.idx
        ? getCompositeFramePixels(editor.frames[bc.idx] || createEmptyPixels(s))
        : (editor.frames[bc.idx] || createEmptyPixels(s));
      art.appendChild(pixelsToCanvas(celPx, s));

      item.appendChild(head);
      item.appendChild(bar);
      item.appendChild(art);
      item.addEventListener('click', () => {
        clearEditorSelection(true);
        editor.frameIdx = bc.idx;
        editor.previewIdx = bc.idx;
        updatePreviewHeaderUI();
        emitWorldEvent('editor:fx-frame-switched');
        refreshEditorAll();
      });
      celsStrip.appendChild(item);
    }
    return;
  }

  if (editor.type === 'CHANGING') {
    const sub = editor.subType || 'CHANGING THING';
    let c1Label = 'LOOP A';
    let c2Label = 'LOOP B';
    if (sub === 'CHANGING ON TOUCH') { c1Label = 'IDLE'; c2Label = 'TOUCH'; }
    else if (sub === 'ITEM THROWER') { c1Label = 'READY'; c2Label = 'THROW'; }
    else if (sub === 'SPARKLING') { c1Label = 'BASE'; c2Label = 'GLINT'; }
    else if (sub === 'LIVELY THING') { c1Label = 'POSE A'; c2Label = 'POSE B'; }
    const chgCells = [
      { idx: 0, title: 'CELL 1', label: c1Label, barColor: '#3e6fc9' },
      { idx: 1, title: 'CELL 2', label: c2Label, barColor: '#d4822e' }
    ];
    for (const cc of chgCells) {
      const item = document.createElement('div');
      item.className = 'cel-item' + (editor.frameIdx === cc.idx ? ' active' : '');

      const head = document.createElement('div');
      head.className = 'cel-head';
      head.style.justifyContent = 'center';
      head.textContent = cc.title;

      const bar = document.createElement('div');
      bar.className = 'cel-state-bar';
      bar.style.background = cc.barColor;
      bar.textContent = cc.label;

      const art = document.createElement('div');
      art.className = 'cel-art';
      const celPx = editor.frameIdx === cc.idx
        ? getCompositeFramePixels(editor.frames[cc.idx] || createEmptyPixels(s))
        : (editor.frames[cc.idx] || createEmptyPixels(s));
      art.appendChild(pixelsToCanvas(celPx, s));

      item.appendChild(head);
      item.appendChild(bar);
      item.appendChild(art);
      item.addEventListener('click', () => {
        clearEditorSelection(true);
        editor.frameIdx = cc.idx;
        editor.previewIdx = cc.idx;
        updatePreviewHeaderUI();
        emitWorldEvent('editor:fx-frame-switched');
        refreshEditorAll();
      });
      celsStrip.appendChild(item);
    }
    return;
  }

  if (isBodyRigMode()) {
    let slotNum = 1;
    for (const st of BODY_STATES) {
      const list = editor.stateFrames[st] && editor.stateFrames[st].length
        ? editor.stateFrames[st]
        : [createEmptyPixels(s)];
      for (let fi = 0; fi < list.length; fi++) {
        const isAct = st === editor.bodyState && fi === editor.frameIdx;
        const item = document.createElement('div');
        item.className = 'cel-item' + (isAct ? ' active' : '');

        const head = document.createElement('div');
        head.className = 'cel-head';
        head.innerHTML = `<span>${slotNum++}</span><span>${list.length > 1 ? (fi + 1) : ''}</span>`;

        const bar = document.createElement('div');
        bar.className = 'cel-state-bar';
        bar.style.background = BODY_STATE_COLORS[st] || '#3e6fc9';
        bar.textContent = st;

        const art = document.createElement('div');
        art.className = 'cel-art';
        const celPx = isAct ? getCompositeFramePixels(list[fi]) : list[fi];
        const c = pixelsToCanvas(celPx, s);
        art.appendChild(c);

        item.appendChild(head);
        item.appendChild(bar);
        item.appendChild(art);

        item.addEventListener('click', () => {
          clearEditorSelection(true);
          editor.bodyState = st;
          syncActiveFramesFromState();
          editor.frameIdx = fi;
          editor.previewIdx = fi;
          editor.previewAcc = 0;
          editor.previewTick = 0;
          updateBodyStateTabDots();
          updatePreviewHeaderUI();
          emitWorldEvent('editor:fx-frame-switched');
          refreshEditorAll();
        });
        celsStrip.appendChild(item);
      }
    }
    return;
  }

  for (let i = 0; i < editor.frames.length; i++) {
    const item = document.createElement('div');
    item.className = 'cel-item' + (i === editor.frameIdx ? ' active' : '');

    const head = document.createElement('div');
    head.className = 'cel-head';
    head.textContent = String(i + 1);

    const art = document.createElement('div');
    art.className = 'cel-art';
    const celPx = i === editor.frameIdx ? getCompositeFramePixels(editor.frames[i]) : editor.frames[i];
    const c = pixelsToCanvas(celPx, s);
    art.appendChild(c);

    item.appendChild(head);
    item.appendChild(art);

    item.addEventListener('click', () => {
      clearEditorSelection(true);
      editor.frameIdx = i;
      editor.previewIdx = i;
      emitWorldEvent('editor:fx-frame-switched');
      refreshEditorAll();
      emitWorldEvent('editor:canvas-changed', { stroke: false });
    });
    celsStrip.appendChild(item);
  }
  if (editor.type === 'DYNAMIC') {
    updateDynamicOptionsUI();
  } else if (editor.type === 'INTERACTING') {
    updateInteractingOptionsUI();
  }
}

export function refreshEditorAll() {
  if (isLightGlowMode()) editor.glowPreviewDirty = true;
  if (isBodyRigMode()) updateBodyStateTabDots();
  if (isMotionMode()) {
    syncMotionCelTabStates();
    updatePreviewHeaderUI();
  }
  if (isInteractingFixedTwoMode()) {
    syncInteractCelTabStates();
    updatePreviewHeaderUI();
  }
  drawEditorCanvas();
  renderEditorPreview();
  renderCelsStrip();
}

let _livePreviewCanvas = null;
let _livePreviewCtx = null;

/* Fast crisp snapshot of the active Create Editor canvas for online live-view sharing */
export function captureEditorLivePreview() {
  if (!state.editorOpen && (!editorModal || !editorModal.classList.contains('open'))) {
    return null;
  }
  const rawSize = clamp(Math.round(Number(editor.size) || TILE), 8, 57);
  const activePx = getCompositeFramePixels();
  let composite = activePx;

  // Composite BLINK / TALK overlay cels over STAND so viewers see the whole character
  if (
    isBodyRigMode() &&
    (editor.bodyState === 'BLINK' || editor.bodyState === 'TALK') &&
    getEditorBodyCelMode(editor.bodyState) !== 'REPLACE'
  ) {
    const standList = editor.stateFrames && editor.stateFrames.STAND;
    const isSync = getEditorBodyCelMode(editor.bodyState) === 'SYNC';
    const standBase = Array.isArray(standList) && standList.length > 0
      ? (standList[isSync ? (editor.frameIdx % standList.length) : 0] || standList[0])
      : null;
    if (Array.isArray(standBase) && standBase.length === rawSize * rawSize) {
      composite = standBase.slice();
      for (let i = 0; i < composite.length; i++) {
        if (activePx && activePx[i]) composite[i] = activePx[i];
      }
    }
  }

  const outDim = rawSize > 38 ? 38 : rawSize;
  const typeLabel = String(editor.type || 'SOLID').toUpperCase().slice(0, 14);
  const nameLabel = (spriteNameInput && spriteNameInput.value ? spriteNameInput.value : '').trim().toUpperCase().slice(0, 16);

  let hasPixels = false;
  if (Array.isArray(composite)) {
    for (let i = 0; i < composite.length; i++) {
      if (composite[i]) { hasPixels = true; break; }
    }
  }

  if (!hasPixels) {
    return {
      active: true,
      hasPixels: false,
      img: '',
      w: outDim,
      h: outDim,
      type: typeLabel,
      name: nameLabel
    };
  }

  if (!_livePreviewCanvas) {
    _livePreviewCanvas = document.createElement('canvas');
    _livePreviewCtx = _livePreviewCanvas.getContext('2d');
  }
  if (_livePreviewCanvas.width !== outDim || _livePreviewCanvas.height !== outDim) {
    _livePreviewCanvas.width = outDim;
    _livePreviewCanvas.height = outDim;
  }
  _livePreviewCtx.imageSmoothingEnabled = false;
  const imgData = _livePreviewCtx.createImageData(outDim, outDim);
  const data = imgData.data;
  const scaleStep = rawSize / outDim;
  for (let y = 0; y < outDim; y++) {
    const sy = outDim === rawSize ? y : Math.min(rawSize - 1, Math.floor((y + 0.5) * scaleStep));
    const srcRow = sy * rawSize;
    const dstRow = y * outDim;
    for (let x = 0; x < outDim; x++) {
      const sx = outDim === rawSize ? x : Math.min(rawSize - 1, Math.floor((x + 0.5) * scaleStep));
      const hex = composite[srcRow + sx];
      if (!hex) continue;
      const rgb = hexToRgb(hex);
      if (!rgb) continue;
      const a255 = Math.round(clamp(rgb.a, 0, 1) * 255);
      if (a255 <= 0) continue;
      const off = (dstRow + x) * 4;
      data[off] = rgb.r;
      data[off + 1] = rgb.g;
      data[off + 2] = rgb.b;
      data[off + 3] = a255;
    }
  }
  _livePreviewCtx.putImageData(imgData, 0, 0);

  let img = '';
  try {
    img = _livePreviewCanvas.toDataURL('image/png');
    if (img.length > 10000) img = '';
  } catch (_) {
    img = '';
  }

  return {
    active: true,
    hasPixels: Boolean(img),
    img,
    w: outDim,
    h: outDim,
    type: typeLabel,
    name: nameLabel
  };
}
