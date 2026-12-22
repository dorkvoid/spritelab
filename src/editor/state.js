import {
  BASE_PALETTE,
  BIG_THING_SIZE,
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
  defaultInstrumentOpts,
  defaultInteractOpts,
  defaultLightOpts,
  defaultLiquidOpts,
  defaultMotionOpts,
  defaultMusicOpts,
  defaultSoundOpts,
  defaultThingOpts,
  DYNAMIC_DEFAULT_SIZE,
  getCelPolicy,
  getTypeDef,
  INTERACT_DEFAULT_SIZE,
  isDynamicCompanion,
  isGearType,
  isVeryBigThingSubType,
  LIGHT_GLOW_SIZE,
  TILE,
  TILE_ANIM_MODES,
  VERY_BIG_THING_SIZE
} from '../constants.js';
import {
  blinkGuideHint,
  bodyCelModeOverlayBtn,
  bodyCelModePanel,
  bodyCelModeReplaceBtn,
  bodyCelModeSyncBtn,
  bodyCopyStandBtn,
  bodyMatchStandBtn,
  bodyStateTabs,
  edCreatorStamp,
  edLiveViewBtn,
  edLiveViewLabel,
  editorCanvas,
  editorMsg,
  edPlacedBadge,
  edRightsBtn,
  edRightsIco,
  edRightsLabel,
  previewTile1Btn,
  previewTile3Btn,
  saveCopySpriteBtn,
  saveSpriteBtn,
  sizeValInput,
  sizeValInput2
} from '../dom.js';
import { emitWorldEvent } from '../events.js';
import { getCurrentCreatorId, getCurrentCreatorName } from '../integrity.js';
import { markEditorDirty } from './draft.js';
import { refreshEditorAll, renderEditorPreview, updatePreviewHeaderUI } from './render.js';
import { clearEditorSelection, getCompositeFramePixels } from './selection.js';
import { fitEditorZoom, updateSymmetryUI } from './tools.js';
import { getSpriteById, isWearableEquipped, runtime, state } from '../state.js';
import { clamp, createEmptyPixels, hasAnyPixel, stripHexAlpha } from '../utils.js';

/* =========================================================================
   SPRITE EDITOR STATE, COLOR PICKER, TOOLS, ONION SKIN & TYPE PICKER
   ========================================================================= */
export const editor = {
  editingId: null,
  allowClone: false,
  creatorId: '',
  creatorName: '',
  originId: '',
  originName: '',
  originCreatorId: '',
  originCreatorName: '',
  isRemixing: false,
  size: 19,
  type: 'SOLID',
  subType: 'SOLID',
  customText: '',
  lightOpts: defaultLightOpts(),
  envOpts: defaultEnvOpts(),
  liquidOpts: defaultLiquidOpts(),
  harmOpts: defaultHarmOpts(),
  actOpts: defaultActOpts(),
  camOpts: defaultCamOpts(),
  backOpts: defaultBackOpts(),
  thingOpts: defaultThingOpts(),
  changingOpts: defaultChangingOpts(),
  farbackOpts: defaultFarbackOpts(),
  bigOpts: defaultBigOpts(),
  motionOpts: defaultMotionOpts(),
  dynamicOpts: defaultDynamicOpts(),
  dynStudioTab: 'visual',
  dynPreviewMarker: 'DEFAULT',
  dynPickingPivot: false,
  interactOpts: defaultInteractOpts(),
  interactStudioTab: 'builder',
  soundOpts: defaultSoundOpts(),
  instrumentOpts: defaultInstrumentOpts(),
  musicOpts: defaultMusicOpts(),
  holderOpts: defaultHolderOpts(),
  surfaceSound: 'DEFAULT',
  poseAction: 'NONE',
  behindPlayer: false,
  soundTouched: false,
  poseTouched: false,
  lightGlowCell: 0,
  baseLightPixels: createEmptyPixels(TILE),
  glowPixels: createEmptyPixels(LIGHT_GLOW_SIZE),
  glowPreviewDirty: true,
  animMode: 'LOOP',
  fps: 6,
  stateFps: {},
  stateModes: defaultBodyStateModes(),
  bodyState: 'STAND',
  frames: [createEmptyPixels(19)],
  stateFrames: {},
  frameIdx: 0,
  tool: 'pencil',
  activeStrokeTool: null,
  brushSize: 1,
  brushShape: 'square',
  shapeFilled: false,
  mirrorX: false,
  symmetry: {
    enabled: false,
    h: true,
    v: false,
    d1: false,
    d2: false,
    x: 9.5,
    y: 9.5
  },
  onionSkin: false,
  showGrid: true,
  showBodyGhost: true,
  color: '#ffffff',
  alpha: 1,
  transparent: false,
  hsv: { h: 0, s: 0, v: 1 },
  palette: BASE_PALETTE.slice(),
  zoom: 16,
  panX: 0,
  panY: 0,
  spacePan: false,
  panning: false,
  panStartX: 0,
  panStartY: 0,
  panOriginX: 0,
  panOriginY: 0,
  drawing: false,
  drawButton: 0,
  startX: 0,
  startY: 0,
  lastX: 0,
  lastY: 0,
  hoverX: -1,
  hoverY: -1,
  strokeBase: null,
  fillDragTarget: undefined,
  fillDragChanged: false,
  modShift: false,
  modAlt: false,
  modCtrl: false,
  playing: true,
  previewIdx: 0,
  previewAcc: 0,
  previewTick: 0,
  previewTileMode: '1x1',
  previewHover: { active: false, nx: 0.5, ny: 0.5, vx: 0, vy: 0, energy: 0, lastT: 0 },
  brushPreviewUntil: 0,
  pendingStripImg: null,
  undoStack: [],
  redoStack: [],
  selection: null,            // Uint8Array(size * size) | null
  floating: null,             // { pixels, ox, oy, startOx, startOy, baseMask, srcPixels, srcW, srcH, srcMinX, srcMinY, angle, rotMode, rotPixels, rotW, rotH, rotOx, rotOy, rotCache, preLiftFrame, undoPushed } | null
  rotMode: 'rotsprite',       // 'rotsprite' (8x Scale2x) | 'nearest' (fast)
  hoverTransformHandle: null, // 'rotate-top' | 'rotate-corner' | 'move' | null
  rotDragStartPtrAngle: 0,
  rotDragStartAngle: 0,
  selDragMode: 'replace',     // 'replace' | 'add' | 'sub'
  selDragPoints: [],          // [{ x, y }] for active lasso drag
  selDragEndX: 0,
  selDragEndY: 0,
  selDragMoved: false,
  clipboard: null,            // { w, h, ox, oy, pixels, stamp } | null
  clipboardPreferInternal: false,
  writingClipboard: false,
  pasteToken: 0,
  marchingAcc: 0,
  dirty: false,
  hydrating: false,
  draftTimer: null,
  draftStatusTimer: null
};

export function setEditorMsg(msg) {
  editorMsg.textContent = String(msg || '').toUpperCase();
}

export function countSpritePlacements(spriteId) {
  if (!spriteId) return { tiles: 0, worlds: 0 };
  let tiles = 0;
  let worlds = 0;
  for (let i = 0; i < state.worlds.length; i++) {
    const w = state.worlds[i];
    let inThisWorld = 0;
    for (const layer of ['bg', 'main', 'fg']) {
      const map = w.layers && w.layers[layer];
      if (!map) continue;
      for (const k in map) {
        if (map[k] === spriteId) inThisWorld++;
      }
    }
    if (inThisWorld > 0) {
      tiles += inThisWorld;
      worlds++;
    }
  }
  return { tiles, worlds };
}

export function updateEditorSaveControls() {
  const isEditing = Boolean(editor.editingId && getSpriteById(editor.editingId));
  const isRemixNew = !isEditing && Boolean(editor.isRemixing && editor.originCreatorName);
  saveCopySpriteBtn.style.display = isEditing ? '' : 'none';
  saveCopySpriteBtn.classList.remove('copy-safe');

  if (!isEditing) {
    if (isRemixNew) {
      edPlacedBadge.textContent = 'NEW REMIX';
      edPlacedBadge.classList.add('visible', 'placed');
      edPlacedBadge.classList.remove('warn');
      saveSpriteBtn.textContent = 'SAVE REMIX';
      saveSpriteBtn.dataset.tip = `Save your own remix with permanent credit to ${editor.originCreatorName}`;
    } else {
      edPlacedBadge.classList.remove('visible', 'placed', 'warn');
      edPlacedBadge.textContent = '';
      saveSpriteBtn.textContent = 'SAVE';
      saveSpriteBtn.dataset.tip = 'Save your new creation to the sidebar';
    }
    return;
  }
  saveSpriteBtn.textContent = 'SAVE';

  const usage = countSpritePlacements(editor.editingId);
  const isMounted = Boolean(runtime.mount && runtime.mount.id === editor.editingId);
  const isEquipped = (
    state.equippedBodyId === editor.editingId ||
    state.activeMotionId === editor.editingId ||
    isWearableEquipped(editor.editingId) ||
    state.equippedHoldableId === editor.editingId ||
    state.equippedDynamicId === editor.editingId
  );
  const convertingToGear = isGearType(editor.type) || isDynamicCompanion({ type: editor.type, subType: editor.subType });
  const targetLabel = editor.type === 'BODY' && editor.subType === 'MOTION'
    ? 'MOTION'
    : getTypeDef(editor.type).label;

  const hammerIco = '<svg class="px-ico" style="width:10px;height:10px;flex-shrink:0" viewBox="0 0 12 12" aria-hidden="true"><rect x="5" y="1" width="3" height="1"/><rect x="4" y="2" width="5" height="1"/><rect x="3" y="3" width="7" height="1"/><rect x="4" y="4" width="7" height="1"/><rect x="8" y="5" width="3" height="1"/><rect x="9" y="6" width="1" height="1"/><rect x="5" y="5" width="2" height="1"/><rect x="4" y="6" width="2" height="1"/><rect x="3" y="7" width="2" height="1"/><rect x="2" y="8" width="2" height="1"/><rect x="1" y="9" width="2" height="2"/></svg>';
  const warnIco = '<svg class="px-ico" style="width:10px;height:10px;flex-shrink:0" viewBox="0 0 12 12" aria-hidden="true"><rect x="5" y="1" width="2" height="2"/><rect x="4" y="3" width="4" height="2"/><rect x="3" y="5" width="6" height="2"/><rect x="2" y="7" width="8" height="2"/><rect x="1" y="9" width="10" height="2"/><rect x="5" y="4" width="2" height="3" fill="#111215"/><rect x="5" y="8" width="2" height="1" fill="#111215"/></svg>';

  if (convertingToGear && (usage.tiles > 0 || isMounted)) {
    const plural = usage.tiles === 1 ? '' : 's';
    const lbl = usage.tiles > 0
      ? `${targetLabel}: REMOVES ${usage.tiles} PLACED`
      : `${targetLabel}: DISMOUNTS ACTIVE`;
    edPlacedBadge.innerHTML = `${warnIco}<span>${lbl}</span>`;
    edPlacedBadge.classList.add('visible', 'warn');
    edPlacedBadge.classList.remove('placed');
    saveCopySpriteBtn.classList.add('copy-safe');
    saveSpriteBtn.dataset.tip = usage.tiles > 0
      ? `Change to ${targetLabel} and remove ${usage.tiles} placed block${plural} from the world`
      : `Change to ${targetLabel} and hop off your current ride`;
    saveCopySpriteBtn.dataset.tip = usage.tiles > 0
      ? `Save as a separate ${targetLabel} copy while keeping all ${usage.tiles} placed block${plural}`
      : `Save as a separate ${targetLabel} copy without changing your current ride`;
  } else if (usage.tiles > 0) {
    const lbl = usage.worlds > 1
      ? `PLACED: ${usage.tiles} (${usage.worlds} WORLDS)`
      : `PLACED: ${usage.tiles} IN WORLD`;
    edPlacedBadge.innerHTML = `${hammerIco}<span>${lbl}</span>`;
    edPlacedBadge.classList.add('visible', 'placed');
    edPlacedBadge.classList.remove('warn');
    const plural = usage.tiles === 1 ? '' : 's';
    saveSpriteBtn.dataset.tip = `Save and update all ${usage.tiles} placed block${plural} in your world`;
    saveCopySpriteBtn.dataset.tip = `Save as a new copy without changing the ${usage.tiles} placed block${plural}`;
  } else if (isEquipped) {
    edPlacedBadge.innerHTML = `${hammerIco}<span>EQUIPPED</span>`;
    edPlacedBadge.classList.add('visible', 'placed');
    edPlacedBadge.classList.remove('warn');
    saveSpriteBtn.dataset.tip = 'Save and update what you are wearing right now';
    saveCopySpriteBtn.dataset.tip = 'Save as a separate new copy without changing the original';
  } else {
    edPlacedBadge.innerHTML = `${hammerIco}<span>EDITING EXISTING</span>`;
    edPlacedBadge.classList.add('visible');
    edPlacedBadge.classList.remove('placed', 'warn');
    saveSpriteBtn.dataset.tip = 'Save changes to this creation';
    saveCopySpriteBtn.dataset.tip = 'Save as a separate new copy without changing the original';
  }
}

const LOCKED_SVG = '<rect x="4" y="1" width="4" height="2"/><rect x="3" y="2" width="1" height="3"/><rect x="8" y="2" width="1" height="3"/><rect x="2" y="5" width="8" height="6"/>';
const UNLOCKED_SVG = '<rect x="4" y="1" width="4" height="2"/><rect x="3" y="2" width="1" height="2"/><rect x="8" y="2" width="1" height="3"/><rect x="2" y="5" width="8" height="6"/>';

export function updateEditorRightsUI() {
  const isOwner = !editor.creatorId || editor.creatorId === getCurrentCreatorId();
  const remixable = Boolean(editor.allowClone);
  const hasOriginCredit = Boolean(editor.originCreatorName);
  if (edRightsBtn) {
    edRightsBtn.classList.toggle('is-locked', !remixable);
    edRightsBtn.classList.toggle('is-cloneable', remixable);
    edRightsBtn.classList.toggle('is-foreign', !isOwner);
    edRightsBtn.dataset.tip = !isOwner
      ? 'Original creation — drag to +CREATE to save your own remix'
      : (remixable
        ? 'Remixable — others can pick up, place, and drag to +CREATE to remix with your credit. Click to lock.'
        : 'Locked — others can pick up & place it freely, never remix or export. Click to allow remixing.');
  }
  if (edRightsIco) {
    edRightsIco.innerHTML = remixable ? UNLOCKED_SVG : LOCKED_SVG;
  }
  if (edRightsLabel) {
    edRightsLabel.textContent = remixable ? 'REMIXABLE' : 'LOCKED';
  }
  if (edCreatorStamp) {
    if (hasOriginCredit) {
      const origCreator = String(editor.originCreatorName || 'CREATOR').toUpperCase().slice(0, 16);
      const origName = String(editor.originName || '').toUpperCase().slice(0, 16);
      edCreatorStamp.textContent = origName ? `REMIX OF ${origName} · BY ${origCreator}` : `REMIX · BY ${origCreator}`;
      edCreatorStamp.title = edCreatorStamp.textContent;
      edCreatorStamp.classList.add('is-foreign');
    } else {
      const label = (editor.creatorName || getCurrentCreatorName() || 'CREATOR').toUpperCase().slice(0, 14);
      edCreatorStamp.textContent = `BY ${label}`;
      edCreatorStamp.title = edCreatorStamp.textContent;
      edCreatorStamp.classList.toggle('is-foreign', !isOwner);
    }
  }
  updateEditorLiveViewUI();
}

export function updateEditorLiveViewUI() {
  const liveOn = state.shareLiveCreate !== false;
  if (edLiveViewBtn) {
    edLiveViewBtn.classList.toggle('is-live', liveOn);
    edLiveViewBtn.classList.toggle('is-off', !liveOn);
    edLiveViewBtn.setAttribute('aria-pressed', liveOn ? 'true' : 'false');
    edLiveViewBtn.dataset.tip = liveOn
      ? 'Live Create View ON — players nearby can watch your canvas update as you draw. Click to draw privately.'
      : 'Live Create View OFF — drawing privately (players still see your CREATE pose, not your canvas). Click to share live.';
  }
  if (edLiveViewLabel) {
    edLiveViewLabel.textContent = liveOn ? 'LIVE VIEW' : 'LIVE OFF';
  }
}

export function defaultSizeForType(type, subType) {
  if (type === 'BODY') return 29;
  if (type === 'DYNAMIC') return DYNAMIC_DEFAULT_SIZE;
  if (type === 'INTERACTING') return INTERACT_DEFAULT_SIZE;
  if (type === 'PLACES') return 32;
  if (type === 'BIG_THING') {
    return isVeryBigThingSubType(subType) ? VERY_BIG_THING_SIZE : BIG_THING_SIZE;
  }
  return TILE;
}

export function isBigThingMode() {
  return editor.type === 'BIG_THING';
}

export function isBigBackFrontMode() {
  return editor.type === 'BIG_THING' && editor.subType === 'BACK + FRONT';
}

export function isBigTransformingMode() {
  return editor.type === 'BIG_THING' && editor.subType === 'TRANSFORMING';
}

export function isBigSingleCellMode() {
  return editor.type === 'BIG_THING' && (editor.subType === 'BIG THING' || editor.subType === 'VERY BIG THING');
}

export function getEditorCelPolicy() {
  return getCelPolicy(editor.type, editor.subType);
}

export function isEditorSingleCelMode() {
  return getEditorCelPolicy().single;
}

export function reframePixelsCentered(src, oldSize, newSize) {
  if (!Array.isArray(src)) return createEmptyPixels(newSize);
  if (oldSize === newSize && src.length === newSize * newSize) return src.slice();
  const out = createEmptyPixels(newSize);
  const offX = Math.floor((newSize - oldSize) * 0.5);
  const offY = Math.floor((newSize - oldSize) * 0.5);
  for (let y = 0; y < oldSize; y++) {
    const ny = y + offY;
    if (ny < 0 || ny >= newSize) continue;
    const srcRow = y * oldSize;
    const dstRow = ny * newSize;
    for (let x = 0; x < oldSize; x++) {
      const nx = x + offX;
      if (nx >= 0 && nx < newSize) out[dstRow + nx] = src[srcRow + x] || null;
    }
  }
  return out;
}


export function syncActiveFramesFromState() {
  if (!isBodyRigMode()) return;
  if (!Array.isArray(editor.stateFrames[editor.bodyState]) || editor.stateFrames[editor.bodyState].length === 0) {
    editor.stateFrames[editor.bodyState] = [createEmptyPixels(editor.size)];
  }
  editor.frames = editor.stateFrames[editor.bodyState];
  editor.frameIdx = clamp(editor.frameIdx, 0, editor.frames.length - 1);
}

export function updateBodyStateTabDots() {
  if (!isBodyRigMode()) return;
  bodyStateTabs.querySelectorAll('button[data-bstate]').forEach(btn => {
    const st = btn.dataset.bstate;
    const list = editor.stateFrames[st];
    const hasArt = Array.isArray(list) && list.some(f => hasAnyPixel(f));
    btn.classList.toggle('active', st === editor.bodyState);
    btn.classList.toggle('has-art', hasArt);
  });
  const isBlink = editor.bodyState === 'BLINK';
  const isTalk = editor.bodyState === 'TALK';
  const isCreate = editor.bodyState === 'CREATE';
  const isRun = editor.bodyState === 'RUN';
  const showMode = isBlink || isTalk;
  const showPanel = showMode || isCreate || isRun;
  const curMode = (showMode || isRun) ? getEditorBodyCelMode(editor.bodyState) : 'REPLACE';
  const standLen = Array.isArray(editor.stateFrames.STAND) ? Math.max(1, editor.stateFrames.STAND.length) : 1;
  const curLen = Array.isArray(editor.frames) ? Math.max(1, editor.frames.length) : 1;
  const hasRunArt = isRun && Array.isArray(editor.frames) && editor.frames.some(f => hasAnyPixel(f));
  const hasWalkArt = Array.isArray(editor.stateFrames.WALK) && editor.stateFrames.WALK.some(f => hasAnyPixel(f));
  const hideSeg = isCreate || (isRun && (!hasRunArt || curLen > 1));

  if (bodyCelModePanel) {
    bodyCelModePanel.classList.toggle('visible', showPanel);
    bodyCelModePanel.classList.toggle('is-talk', isTalk);
    bodyCelModePanel.classList.toggle('is-create', isCreate);
    bodyCelModePanel.classList.toggle('is-run', isRun);
    bodyCelModePanel.classList.toggle('hide-seg', hideSeg);
  }
  if (isRun) {
    if (bodyCelModeOverlayBtn) {
      bodyCelModeOverlayBtn.textContent = 'ALT WALK';
      bodyCelModeOverlayBtn.dataset.tip = 'Alternate 1-cel Run with Walk frame 1 (falls back to Stand if Walk is blank)';
      bodyCelModeOverlayBtn.classList.toggle('active', curMode === 'WALK');
    }
    if (bodyCelModeSyncBtn) {
      bodyCelModeSyncBtn.textContent = 'ALT STAND';
      bodyCelModeSyncBtn.dataset.tip = 'Alternate 1-cel Run with Stand frame 1 (like 1-cel Walk)';
      bodyCelModeSyncBtn.classList.toggle('active', curMode === 'STAND');
    }
    if (bodyCelModeReplaceBtn) {
      bodyCelModeReplaceBtn.textContent = 'HOLD';
      bodyCelModeReplaceBtn.dataset.tip = 'Hold this single Run pose steadily while sprinting (great for dash or glide poses)';
      bodyCelModeReplaceBtn.classList.toggle('active', curMode === 'HOLD');
    }
  } else {
    if (bodyCelModeOverlayBtn) {
      bodyCelModeOverlayBtn.textContent = 'OVERLAY';
      bodyCelModeOverlayBtn.dataset.tip = 'Draw just the blinking eyes or talking mouth over Stand (auto-follows animated Stand and plays all blink cels)';
      bodyCelModeOverlayBtn.classList.toggle('active', curMode === 'OVERLAY');
    }
    if (bodyCelModeSyncBtn) {
      bodyCelModeSyncBtn.textContent = 'SYNC';
      bodyCelModeSyncBtn.dataset.tip = '1-to-1 per-frame overlay locked to each animated Stand frame (draw custom eyes/mouth for every idle frame)';
      bodyCelModeSyncBtn.classList.toggle('active', curMode === 'SYNC');
    }
    if (bodyCelModeReplaceBtn) {
      bodyCelModeReplaceBtn.textContent = 'FULL';
      bodyCelModeReplaceBtn.dataset.tip = 'Draw an entirely separate full sprite instead of drawing over Stand';
      bodyCelModeReplaceBtn.classList.toggle('active', curMode === 'REPLACE');
    }
  }
  if (bodyMatchStandBtn) {
    const showMatch = showMode && curMode === 'SYNC' && standLen > 1 && curLen < standLen;
    bodyMatchStandBtn.classList.toggle('visible', showMatch);
    if (showMatch) bodyMatchStandBtn.textContent = `MATCH STAND (${standLen})`;
  }
  if (bodyCopyStandBtn) {
    const showCopy = (showMode && curMode === 'REPLACE') || isCreate || isRun;
    bodyCopyStandBtn.classList.toggle('visible', showCopy);
    if (isRun) {
      bodyCopyStandBtn.textContent = hasWalkArt ? 'COPY WALK' : 'COPY STAND';
      bodyCopyStandBtn.dataset.tip = hasWalkArt
        ? 'Copy your Walk pose into this frame as a starting point'
        : 'Copy your Stand pose into this frame as a starting point';
    } else {
      bodyCopyStandBtn.textContent = 'COPY STAND';
      bodyCopyStandBtn.dataset.tip = 'Copy your Stand pose into this frame as a starting point';
    }
  }

  blinkGuideHint.classList.toggle('visible', showPanel);
  blinkGuideHint.classList.toggle('is-talk', isTalk);
  blinkGuideHint.classList.toggle('is-create', isCreate);
  blinkGuideHint.classList.toggle('is-run', isRun);
  if (isRun) {
    if (!hasRunArt) {
      blinkGuideHint.textContent = 'Optional — hold Shift to run. Leave blank to auto-speed Walk with a forward lean.';
    } else if (curLen > 1) {
      blinkGuideHint.textContent = `Playing custom ${curLen}-cel run cycle when holding Shift.`;
    } else if (curMode === 'HOLD') {
      blinkGuideHint.textContent = '1-cel Run holds steadily while sprinting (add cels for a custom loop).';
    } else if (curMode === 'STAND') {
      blinkGuideHint.textContent = '1-cel Run alternates with Stand 1 while sprinting (add cels for a custom loop).';
    } else {
      blinkGuideHint.textContent = hasWalkArt
        ? '1-cel Run alternates with Walk 1 while sprinting (add cels for a custom loop).'
        : '1-cel Run alternates with Stand 1 until Walk is drawn (add cels for a custom loop).';
    }
  } else if (isCreate) {
    blinkGuideHint.textContent = 'Shown while creating. 1 cel flips left & right; add cels for custom animation.';
  } else if (isTalk) {
    if (curMode === 'REPLACE') {
      blinkGuideHint.textContent = 'Full sprite — replaces Stand while talking (plays all cels).';
    } else if (curMode === 'SYNC') {
      const matchIdx = (editor.frameIdx % standLen) + 1;
      blinkGuideHint.textContent = standLen > 1
        ? `1:1 Stand Sync — cel ${editor.frameIdx + 1} overlays Stand ${matchIdx}/${standLen}.`
        : '1:1 Stand Sync — add frames to Stand to draw matching mouth overlays per frame.';
    } else {
      blinkGuideHint.textContent = standLen > 1
        ? 'Auto-follows animated Stand! Add cels to animate talking mouth.'
        : 'Draw only the talking mouth over Stand.';
    }
  } else {
    if (curMode === 'REPLACE') {
      blinkGuideHint.textContent = 'Full sprite — replaces Stand when blinking (plays all cels).';
    } else if (curMode === 'SYNC') {
      const matchIdx = (editor.frameIdx % standLen) + 1;
      blinkGuideHint.textContent = standLen > 1
        ? `1:1 Stand Sync — cel ${editor.frameIdx + 1} overlays Stand ${matchIdx}/${standLen}.`
        : '1:1 Stand Sync — add frames to Stand to draw matching blink overlays per frame.';
    } else {
      blinkGuideHint.textContent = standLen > 1
        ? 'Auto-follows animated Stand! Add cels for multi-frame blink.'
        : 'Draw blinking eyes over Stand. Add cels to animate the blink.';
    }
  }
}

export function getEditorBodyCelMode(st = editor.bodyState) {
  const raw = editor.stateModes && editor.stateModes[st];
  if (st === 'RUN') {
    return raw === 'STAND' ? 'STAND' : (raw === 'HOLD' ? 'HOLD' : 'WALK');
  }
  if (st !== 'BLINK' && st !== 'TALK') return 'REPLACE';
  return raw === 'REPLACE' ? 'REPLACE' : (raw === 'SYNC' ? 'SYNC' : 'OVERLAY');
}

export function setEditorBodyCelMode(mode) {
  if (!isBodyRigMode()) return;
  const st = editor.bodyState;
  if (st !== 'BLINK' && st !== 'TALK' && st !== 'RUN') return;
  const next = st === 'RUN'
    ? (mode === 'STAND' ? 'STAND' : (mode === 'HOLD' ? 'HOLD' : 'WALK'))
    : (mode === 'REPLACE' ? 'REPLACE' : (mode === 'SYNC' ? 'SYNC' : 'OVERLAY'));
  if (!editor.stateModes || typeof editor.stateModes !== 'object') {
    editor.stateModes = defaultBodyStateModes();
  }
  if (editor.stateModes[st] === next) return;
  editor.stateModes[st] = next;
  updateBodyStateTabDots();
  markEditorDirty();
  refreshEditorAll();
}

export function selectBodyState(st) {
  if (!isBodyRigMode() || !BODY_STATES.includes(st)) return;
  clearEditorSelection(true);
  editor.bodyState = st;
  syncActiveFramesFromState();
  editor.frameIdx = 0;
  editor.previewIdx = 0;
  editor.previewAcc = 0;
  editor.previewTick = 0;
  updateBodyStateTabDots();
  updatePreviewHeaderUI();
  emitWorldEvent('editor:fx-frame-switched');
  emitWorldEvent('editor:canvas-changed', { stroke: false });
  refreshEditorAll();
}

export function getEditorActiveFps() {
  if (isBodyRigMode()) {
    return clamp(Math.round(editor.stateFps[editor.bodyState] || editor.fps || 6), 1, 24);
  }
  return clamp(Math.round(editor.fps || 6), 1, 24);
}

export function setEditorActiveFps(val) {
  const next = clamp(Math.round(val), 1, 24);
  if (isBodyRigMode()) {
    editor.stateFps[editor.bodyState] = next;
  } else {
    editor.fps = next;
  }
  updatePreviewHeaderUI();
  markEditorDirty();
}

export function setEditorAnimMode(mode) {
  editor.animMode = TILE_ANIM_MODES.includes(mode) ? mode : 'LOOP';
  updatePreviewHeaderUI();
}

export function setEditorPreviewTileMode(mode) {
  editor.previewTileMode = mode === '3x3' ? '3x3' : '1x1';
  previewTile1Btn.classList.toggle('active', editor.previewTileMode === '1x1');
  previewTile3Btn.classList.toggle('active', editor.previewTileMode === '3x3');
  renderEditorPreview();
}


export function isBodyRigMode() {
  return editor.type === 'BODY' && editor.subType !== 'MOTION';
}

export function isLightGlowMode() {
  return editor.type === 'LIGHT' && editor.subType === 'LIGHT GLOW';
}

export function getEditorLightColor() {
  if (Array.isArray(editor.palette) && editor.palette.length > 0) {
    const first = stripHexAlpha(editor.palette[0]);
    if (first) return first;
  }
  return stripHexAlpha(editor.color) || '#f28c38';
}

export const lightGlowScratchCanvas = document.createElement('canvas');
lightGlowScratchCanvas.width = LIGHT_GLOW_SIZE;
lightGlowScratchCanvas.height = LIGHT_GLOW_SIZE;
export const lightGlowScratchCtx = lightGlowScratchCanvas.getContext('2d');
let lightGlowScratchHasPixels = false;

export function getLightGlowPreviewCanvas() {
  if (editor.glowPreviewDirty) {
    editor.glowPreviewDirty = false;
    lightGlowScratchCtx.clearRect(0, 0, LIGHT_GLOW_SIZE, LIGHT_GLOW_SIZE);
    const px = editor.glowPixels;
    let hasAny = false;
    if (px) {
      for (let y = 0; y < LIGHT_GLOW_SIZE; y++) {
        const row = y * LIGHT_GLOW_SIZE;
        for (let x = 0; x < LIGHT_GLOW_SIZE; x++) {
          const hex = px[row + x];
          if (hex) {
            lightGlowScratchCtx.fillStyle = hex;
            lightGlowScratchCtx.fillRect(x, y, 1, 1);
            hasAny = true;
          }
        }
      }
    }
    lightGlowScratchHasPixels = hasAny;
  }
  return lightGlowScratchHasPixels ? lightGlowScratchCanvas : null;
}

export function syncLightGlowBuffers(markDirty = true) {
  if (!isLightGlowMode()) return;
  const cur = editor.frames && editor.frames[0];
  if (!cur) return;
  if (editor.lightGlowCell === 1 && cur.length === LIGHT_GLOW_SIZE * LIGHT_GLOW_SIZE) {
    editor.glowPixels = editor.floating ? getCompositeFramePixels(cur) : cur;
    if (markDirty) editor.glowPreviewDirty = true;
  } else if (editor.lightGlowCell === 0 && cur.length === TILE * TILE) {
    editor.baseLightPixels = editor.floating ? getCompositeFramePixels(cur) : cur;
  }
}

export function isSymmetryActive() {
  const sym = editor.symmetry;
  return Boolean(sym && sym.enabled && (sym.h || sym.v || sym.d1 || sym.d2));
}

export function resetSymmetryCenter() {
  if (!editor.symmetry) return;
  editor.symmetry.x = editor.size * 0.5;
  editor.symmetry.y = editor.size * 0.5;
}

/* Compute deduplicated mirrored coordinates for all enabled symmetry axes (H, V, \, /) */
export function getSymmetryPoints(x, y, s = editor.size) {
  const sym = editor.symmetry;
  if (!sym || !sym.enabled || (!sym.h && !sym.v && !sym.d1 && !sym.d2)) {
    return [[x, y]];
  }
  const ax = Number.isFinite(sym.x) ? sym.x : s * 0.5;
  const ay = Number.isFinite(sym.y) ? sym.y : s * 0.5;
  const hSum = Math.round(2 * ax - 1);
  const vSum = Math.round(2 * ay - 1);
  const d1Off = Math.round(ax - ay);
  const d2Sum = Math.round(ax + ay - 1);

  const pts = [[x, y]];
  const seen = new Set([`${x},${y}`]);
  const add = (px, py) => {
    const k = `${px},${py}`;
    if (!seen.has(k)) {
      seen.add(k);
      pts.push([px, py]);
    }
  };

  // Sequential reflection passes generate exact 2-way, 4-way, or 8-way dihedral symmetry without off-center drift
  const applyAxis = fn => {
    const count = pts.length;
    for (let i = 0; i < count; i++) {
      const [px, py] = pts[i];
      const [nx, ny] = fn(px, py);
      add(nx, ny);
    }
  };

  if (sym.h) applyAxis((px, py) => [hSum - px, py]);
  if (sym.v) applyAxis((px, py) => [px, vSum - py]);
  if (sym.d1) applyAxis((px, py) => [py + d1Off, px - d1Off]);
  if (sym.d2) applyAxis((px, py) => [d2Sum - py, d2Sum - px]);
  // Close H/V across newly generated diagonal reflections (e.g., H + \ or V + /)
  if ((sym.d1 || sym.d2) && (sym.h || sym.v)) {
    if (sym.h) applyAxis((px, py) => [hSum - px, py]);
    if (sym.v) applyAxis((px, py) => [px, vSum - py]);
  }
  return pts;
}

export function selectLightGlowCell(cellIdx, refit = false) {
  if (!isLightGlowMode()) return;
  clearEditorSelection(true);
  syncLightGlowBuffers();
  if (!editor.baseLightPixels || editor.baseLightPixels.length !== TILE * TILE) {
    editor.baseLightPixels = createEmptyPixels(TILE);
  }
  if (!editor.glowPixels || editor.glowPixels.length !== LIGHT_GLOW_SIZE * LIGHT_GLOW_SIZE) {
    editor.glowPixels = createEmptyPixels(LIGHT_GLOW_SIZE);
  }
  editor.glowPreviewDirty = true;
  editor.lightGlowCell = cellIdx === 1 ? 1 : 0;
  editor.size = editor.lightGlowCell === 1 ? LIGHT_GLOW_SIZE : TILE;
  resetSymmetryCenter();
  updateSymmetryUI();
  editor.frames = [editor.lightGlowCell === 1 ? editor.glowPixels : editor.baseLightPixels];
  editor.frameIdx = 0;
  sizeValInput.value = String(editor.size);
  sizeValInput2.value = String(editor.size);
  updatePreviewHeaderUI();
  emitWorldEvent('editor:fx-frame-switched');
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

