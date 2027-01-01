import { SFX } from '../audio.js';
import { AUTOTILE_16_SLOTS, farbackHasArt, getLiquidOpacity, getTypeDef, getWearableSlot, isAnimatedHarmSubType, isDynamicCompanion, isGearType, isHoldableInstrument, isMotionBarEligible, isSingleCelType, MAX_TILESETS, TILE, WEARABLE_SLOTS } from '../constants.js';
import { renderFarbackPreviewToCanvas } from '../farback.js';
import {
  buildsCountBadge,
  buildsSubBar,
  buildsSubStructuresBtn,
  buildsSubTilesetsBtn,
  captureStructureBtn,
  collectionCountBadge,
  collectDropOverlay,
  collectDropSub,
  collectDropTitle,
  dragRemixGhost,
  dragRemixName,
  dragRemixTag,
  dragRemixThumb,
  emptyState,
  filterBar,
  heldPickupBar,
  heldPickupCollectBtn,
  heldPickupDropBtn,
  heldPickupMeta,
  heldPickupName,
  heldPickupThumb,
  isAnyModalOpen,
  libraryTabBar,
  newTilesetBtn,
  openCreateBtn,
  openCreateBtnLabel,
  showToast,
  sidebarCountLabel,
  sidebarEl,
  spriteCount,
  spriteGrid,
  spriteListWrap,
  spriteSearchClearBtn,
  spriteSearchInput,
  tabBuildsBtn,
  tabCollectionBtn,
  tabCreationsBtn,
  tilesetPaletteDock,
  wireframeResetBtn,
  worldCanvas
} from '../dom.js';
import { openEditor } from '../editor/io.js';
import { isBuiltinHubSpriteId } from '../hubworld.js';
import { canCloneSprite, canEditSprite, getRemixOriginLabel, getSpriteCreatorLabel, isCollectedSprite, isOwnedByCurrentUser, isRemixSprite } from '../integrity.js';
import { closeInstrumentDock } from './instrumentPlay.js';
import { emitWorldEvent } from '../events.js';
import { drawDynamicSpriteToThumb, shouldAnimateDynamicThumb } from '../dynamicEngine.js';
import { evalInteractingAutoFrame } from '../interactingEngine.js';
import { getMotionFrameDuration, hasCanvasPixels } from '../motionEngine.js';
import { pruneMotionBars, renderMotionBar, stopActiveMotion, triggerPlayerMotion } from './motionBar.js';
import { captureCompanionVisual, captureCurrentCharVisual, triggerBodyAnim, triggerGearAnim } from '../renderer.js';
import {
  camera,
  clearAllWearables,
  getActiveWorld,
  getEquippedWearableSprites,
  getSpriteById,
  invalidateBgEffectIndex,
  isWearableEquipped,
  pointer,
  rebuildSpriteIndex,
  runtime,
  startBgEffectFadeOut,
  state,
  toggleWearableSprite,
  unequipWearableSprite,
  worldFX
} from '../state.js';
import { markWorldEdited, sanitizeSprite, savePrefsNow, saveSpritesNow, saveWorldsNow, serializeSprite } from '../storage.js';
import { MAX_SAVED_STRUCTURES, renderStructureThumb } from '../structures.js';
import { exportTilesetAsPng, getTilesetById, getTilesetFilledCount, renderTilesetThumb } from '../tilesets.js';
import { openTilesetStudio } from './tilesetStudio.js';
import { setBuildTool, setMode, syncWorldToolCursorClass, updateTopUI } from './topbar.js';
import { evalLivelyFrameIndex, evalSparklingFadeAlpha, generateUniqueName, getCameraGadgetCanvas, spriteHasCustomPixels } from '../utils.js';
import {
  cleanupRuntimeSpriteRefs,
  deselectHeldBlock,
  pruneSpriteFromWorldHistory,
  resetBrushOrient,
  syncRuntimeEntities
} from '../world.js';

/* =========================================================================
   SAVED SPRITES SIDEBAR DOCK (FILTER, EQUIP, EDIT, DUPLICATE, DELETE)
   ========================================================================= */

/* =========================================================================
   PICKED-UP HELD ITEM BAR & DRAG-TO-+CREATE REMIX SYSTEM
   - Double-clicking any placed item picks it up freely so you can place it.
   - Dragging any item (from world, held bar, or sidebar) onto +CREATE opens
     Remix Mode if it is cloneable/remixable (or Edit for your own items).
   ========================================================================= */
let activeDragToCreate = null;
let carriedGhostSpriteId = null;
let carriedGhostMode = 'create';
let justCollectedSpriteId = null;
let justCollectedTimer = null;
let htmlDragSpriteId = null;
let suppressCreateClickUntil = 0;
let suppressNextCardClickUntil = 0;

function drawSpriteMiniThumb(canvas, sp) {
  if (!canvas || !sp) return;
  const isFarback = sp.type === 'FARBACK' && farbackHasArt(sp.farbackOpts);
  const sz = isFarback
    ? 32
    : (sp.type === 'CAMERA' ? TILE : ((sp._canvases && sp._canvases[0]) ? sp._canvases[0].width : (sp.size || TILE)));
  canvas.width = sz;
  canvas.height = isFarback ? 19 : sz;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (isFarback) {
    renderFarbackPreviewToCanvas(canvas, sp.farbackOpts, 1);
  } else if (sp.type === 'CAMERA') {
    ctx.drawImage(getCameraGadgetCanvas(sp.subType === 'MOVIE CAMERA'), 0, 0);
  } else if (sp.type === 'DYNAMIC' && sp._canvases && sp._canvases.length > 0) {
    drawDynamicSpriteToThumb(ctx, sp, state.uiTime);
  } else if (sp._canvases && sp._canvases[0]) {
    ctx.drawImage(sp._canvases[0], 0, 0);
  }
}

export function getActiveHeldForeignSprite() {
  if (!state.selectedSpriteId) return null;
  if (runtime.heldForeignSprite && runtime.heldForeignSprite.id === state.selectedSpriteId) {
    return runtime.heldForeignSprite;
  }
  const sp = getSpriteById(state.selectedSpriteId);
  if (sp && !isOwnedByCurrentUser(sp)) return sp;
  return null;
}

function getCarriedWorldSprite() {
  if (!state.selectedSpriteId) return null;
  const foreign = getActiveHeldForeignSprite();
  if (foreign) return foreign;
  if (runtime.worldPickedSpriteId && runtime.worldPickedSpriteId === state.selectedSpriteId) {
    return getSpriteById(state.selectedSpriteId);
  }
  return null;
}

function canCollectSprite(sp) {
  if (!sp || sp._builtinHub || isBuiltinHubSpriteId(sp.id)) return false;
  return !isOwnedByCurrentUser(sp);
}

function findExistingCollectedSprite(sp) {
  if (!sp) return null;
  for (let i = 0; i < state.sprites.length; i++) {
    const s = state.sprites[i];
    if (!s) continue;
    if (s.id === sp.id && isCollectedSprite(s)) return s;
    if (sp.originId && isCollectedSprite(s) && s.originId === sp.originId && s.creatorId && s.creatorId === sp.creatorId) {
      return s;
    }
  }
  return null;
}

let editingStructureId = null;

export function startCaptureStructureMode() {
  if (state.mode !== 'BUILD') {
    setMode('BUILD', true);
    if (state.mode !== 'BUILD') return;
  }
  state.selectedSpriteId = null;
  state.selectedStructureId = null;
  state.structureFlipX = false;
  state.selectedTilesetId = null;
  state.selectedTilesetSlot = -1;
  setBuildTool('CAPTURE');
  SFX.playButton('soft');
  renderSidebar();
  showToast('DRAG OVER BLOCKS TO SAVE BUILD');
}

export function setBuildsSubTab(sub) {
  state.buildsSubTab = sub === 'TILESETS' ? 'TILESETS' : 'STRUCTURES';
  if (buildsSubStructuresBtn) {
    const isSt = state.buildsSubTab === 'STRUCTURES';
    buildsSubStructuresBtn.classList.toggle('active', isSt);
    buildsSubStructuresBtn.setAttribute('aria-selected', isSt ? 'true' : 'false');
  }
  if (buildsSubTilesetsBtn) {
    const isTs = state.buildsSubTab === 'TILESETS';
    buildsSubTilesetsBtn.classList.toggle('active', isTs);
    buildsSubTilesetsBtn.setAttribute('aria-selected', isTs ? 'true' : 'false');
  }
  renderSidebar();
}

export function setSidebarLibrary(lib) {
  const next = (lib === 'COLLECTION' || lib === 'BUILDS') ? lib : 'CREATIONS';
  state.sidebarLibrary = next;
  if (tabCreationsBtn) {
    tabCreationsBtn.classList.toggle('active', next === 'CREATIONS');
    tabCreationsBtn.setAttribute('aria-selected', next === 'CREATIONS' ? 'true' : 'false');
  }
  if (tabBuildsBtn) {
    tabBuildsBtn.classList.toggle('active', next === 'BUILDS');
    tabBuildsBtn.setAttribute('aria-selected', next === 'BUILDS' ? 'true' : 'false');
  }
  if (tabCollectionBtn) {
    tabCollectionBtn.classList.toggle('active', next === 'COLLECTION');
    tabCollectionBtn.setAttribute('aria-selected', next === 'COLLECTION' ? 'true' : 'false');
  }
  renderSidebar();
}

export function collectForeignSprite(sp) {
  if (!canCollectSprite(sp)) return null;
  hideDragGhost();
  setCreateBtnDropState(null, false);
  setCollectDropState(null, false);

  const creatorName = getSpriteCreatorLabel(sp) || 'CREATOR';
  const existing = findExistingCollectedSprite(sp);
  if (existing) {
    justCollectedSpriteId = existing.id;
    clearTimeout(justCollectedTimer);
    justCollectedTimer = setTimeout(() => {
      justCollectedSpriteId = null;
      renderSidebar();
    }, 1500);
    runtime.heldForeignSprite = null;
    runtime.worldPickedSpriteId = null;
    state.selectedSpriteId = existing.id;
    syncWorldToolCursorClass();
    setSidebarLibrary('COLLECTION');
    if (spriteListWrap) spriteListWrap.scrollTop = 0;
    SFX.playButton('soft');
    showToast(`ALREADY IN COLLECTION: ${existing.name}`);
    return existing;
  }

  const now = Date.now();
  const safeCreatorId = (typeof sp.creatorId === 'string' && sp.creatorId.trim())
    ? sp.creatorId.trim()
    : ('cr_ext_' + creatorName.toLowerCase().replace(/[^a-z0-9]+/g, '_'));
  const hasIdCollision = state.sprites.some(s => s && s.id === sp.id);
  const targetId = hasIdCollision ? ('sp_' + now + '_' + Math.floor(Math.random() * 9999)) : sp.id;

  const ser = serializeSprite(sp);
  const saved = sanitizeSprite({
    ...ser,
    id: targetId,
    creatorId: safeCreatorId,
    creatorName,
    allowClone: Boolean(sp.allowClone),
    collected: true,
    collectedAt: now,
    originId: sp.originId || undefined,
    originName: sp.originName || undefined,
    originCreatorId: sp.originCreatorId || undefined,
    originCreatorName: sp.originCreatorName || undefined
  });
  if (!saved) {
    SFX.playError();
    showToast('COULD NOT COLLECT ITEM');
    return null;
  }

  state.sprites.push(saved);
  rebuildSpriteIndex();
  saveSpritesNow();

  justCollectedSpriteId = saved.id;
  clearTimeout(justCollectedTimer);
  justCollectedTimer = setTimeout(() => {
    justCollectedSpriteId = null;
    renderSidebar();
  }, 1600);

  runtime.heldForeignSprite = null;
  runtime.worldPickedSpriteId = null;
  state.selectedSpriteId = saved.id;
  syncWorldToolCursorClass();
  setSidebarLibrary('COLLECTION');
  if (spriteListWrap) spriteListWrap.scrollTop = 0;
  SFX.playCollect();
  showToast(`COLLECTED ${saved.name} · BY ${creatorName}`, { tone: 'success' });
  return saved;
}

function populateDragGhost(sp, mode = 'create') {
  if (!dragRemixGhost || !sp) return;
  const owned = isOwnedByCurrentUser(sp);
  const remixable = !owned && canCloneSprite(sp);
  const collectMode = mode === 'collect' && !owned;
  const alreadySaved = collectMode && Boolean(findExistingCollectedSprite(sp));
  carriedGhostMode = collectMode ? 'collect' : 'create';

  drawSpriteMiniThumb(dragRemixThumb, sp);
  if (dragRemixName) dragRemixName.textContent = sp.name || 'Item';
  if (dragRemixTag) {
    if (collectMode) {
      dragRemixTag.textContent = alreadySaved ? 'Saved' : 'Collect';
    } else {
      dragRemixTag.textContent = owned ? 'Edit' : (remixable ? 'Remix' : 'Locked');
    }
  }
  dragRemixGhost.classList.toggle('is-collectible', collectMode && !alreadySaved);
  dragRemixGhost.classList.toggle('is-remixable', (!collectMode && remixable) || alreadySaved);
  dragRemixGhost.classList.toggle('is-locked', !collectMode && !owned && !remixable);
  dragRemixGhost.classList.add('visible');
}

function hideDragGhost() {
  carriedGhostSpriteId = null;
  carriedGhostMode = 'create';
  if (dragRemixGhost) dragRemixGhost.classList.remove('visible', 'is-remixable', 'is-collectible', 'is-locked');
}

function setCollectDropState(sp, hovering = false) {
  const active = Boolean(sp && canCollectSprite(sp));
  if (sidebarEl) sidebarEl.classList.toggle('drop-collect-active', active);
  if (spriteListWrap) spriteListWrap.classList.toggle('drop-collect-hover', active && hovering);
  if (tabCollectionBtn) tabCollectionBtn.classList.toggle('drop-collect-target', active);
  if (collectDropOverlay) {
    const already = active && Boolean(findExistingCollectedSprite(sp));
    collectDropOverlay.classList.toggle('is-saved', already);
    collectDropOverlay.setAttribute('aria-hidden', active ? 'false' : 'true');
    if (active) {
      const by = getSpriteCreatorLabel(sp);
      if (collectDropTitle) collectDropTitle.textContent = already ? 'Already in Collection' : '+ Drop to Collect';
      if (collectDropSub) collectDropSub.textContent = already
        ? `${sp.name || 'Item'} · by ${by}`
        : `Save ${sp.name || 'Item'} · by ${by}`;
    }
  }
}

function isPointOverSidebarCollectZone(clientX, clientY) {
  if (state.menusHidden || !sidebarEl) return false;
  if (isPointOverCreateBtn(clientX, clientY)) return false;
  const r = sidebarEl.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0 || r.left >= window.innerWidth) return false;
  return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
}

function setCreateBtnDropState(sp, hovering = false) {
  if (!openCreateBtn) return;
  openCreateBtn.classList.remove('drop-remix', 'drop-edit', 'drop-locked', 'drop-hover');
  if (!sp) {
    if (openCreateBtnLabel) openCreateBtnLabel.textContent = 'Create';
    return;
  }
  const owned = isOwnedByCurrentUser(sp);
  const remixable = !owned && canCloneSprite(sp);
  if (owned) {
    openCreateBtn.classList.add('drop-edit');
    if (openCreateBtnLabel) openCreateBtnLabel.textContent = 'Drop to Edit';
  } else if (remixable) {
    openCreateBtn.classList.add('drop-remix');
    if (openCreateBtnLabel) openCreateBtnLabel.textContent = 'Drop to Remix';
  } else {
    openCreateBtn.classList.add('drop-locked');
    if (openCreateBtnLabel) openCreateBtnLabel.textContent = 'Locked · No Remix';
  }
  if (hovering) openCreateBtn.classList.add('drop-hover');
}

function isPointOverCreateBtn(clientX, clientY) {
  if (!openCreateBtn) return false;
  const r = openCreateBtn.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return false;
  const pad = 6;
  return clientX >= (r.left - pad) && clientX <= (r.right + pad) && clientY >= (r.top - pad) && clientY <= (r.bottom + pad);
}

function positionDragGhost(clientX, clientY) {
  if (!dragRemixGhost) return;
  const gw = dragRemixGhost.offsetWidth || 168;
  const gh = dragRemixGhost.offsetHeight || 32;
  const vw = window.innerWidth || document.documentElement.clientWidth || 1024;
  const vh = window.innerHeight || document.documentElement.clientHeight || 720;
  let gx = clientX + 14;
  if (gx + gw > vw - 6) {
    gx = clientX - gw - 12;
  }
  gx = Math.min(vw - gw - 6, Math.max(6, gx));
  let gy = clientY + 14;
  if (gy + gh > vh - 6) {
    gy = clientY - gh - 12;
  }
  gy = Math.min(vh - gh - 6, Math.max(6, gy));
  dragRemixGhost.style.transform = `translate3d(${Math.round(gx)}px, ${Math.round(gy)}px, 0)`;
}

function dropSpriteOntoCreate(sp) {
  if (!sp) return false;
  hideDragGhost();
  setCollectDropState(null, false);
  runtime.worldPickedSpriteId = null;
  const owned = isOwnedByCurrentUser(sp);
  if (owned) {
    if (state.selectedSpriteId === sp.id) {
      deselectHeldBlock(false);
    }
    openEditor(sp.id);
    return true;
  }
  if (canCloneSprite(sp)) {
    if (state.selectedSpriteId === sp.id) {
      deselectHeldBlock(false);
    }
    openEditor(sp);
    return true;
  }
  SFX.playError();
  showToast(`LOCKED BY ${getSpriteCreatorLabel(sp)} — DRAG INTO MENU TO COLLECT & PLACE`);
  return true;
}

function teardownSpriteDrag() {
  if (!activeDragToCreate) return;
  window.removeEventListener('pointermove', activeDragToCreate.moveFn, true);
  window.removeEventListener('pointerup', activeDragToCreate.upFn, true);
  window.removeEventListener('pointercancel', activeDragToCreate.upFn, true);
  activeDragToCreate = null;
  runtime.spriteDragActive = false;
  hideDragGhost();
  setCreateBtnDropState(null, false);
  setCollectDropState(null, false);
}

export function beginSpriteDragToCreate(sp, startX, startY, opts = null) {
  if (!sp) return;
  teardownSpriteDrag();
  const threshold = Number.isFinite(opts && opts.threshold) ? opts.threshold : 6;
  const fromCard = Boolean(opts && opts.fromCard);
  const canCollectDrop = !fromCard && canCollectSprite(sp);

  const drag = {
    sp,
    startX,
    startY,
    threshold,
    active: false,
    fromCard,
    canCollectDrop,
    moveFn: null,
    upFn: null
  };

  drag.moveFn = e => {
    if (!activeDragToCreate || activeDragToCreate !== drag) return;
    if (!drag.active) {
      if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < drag.threshold) return;
      drag.active = true;
      runtime.spriteDragActive = true;
      populateDragGhost(sp, 'create');
    }
    const overCreate = isPointOverCreateBtn(e.clientX, e.clientY);
    const overCollect = drag.canCollectDrop && isPointOverSidebarCollectZone(e.clientX, e.clientY);
    const desiredMode = overCollect ? 'collect' : 'create';
    if (carriedGhostMode !== desiredMode) {
      populateDragGhost(sp, desiredMode);
    }
    positionDragGhost(e.clientX, e.clientY);
    setCreateBtnDropState(sp, overCreate);
    setCollectDropState(drag.canCollectDrop ? sp : null, overCollect);
  };

  drag.upFn = e => {
    if (!activeDragToCreate || activeDragToCreate !== drag) return;
    const wasActive = drag.active;
    const overCreate = wasActive && isPointOverCreateBtn(e.clientX, e.clientY);
    const overCollect = wasActive && drag.canCollectDrop && isPointOverSidebarCollectZone(e.clientX, e.clientY);
    teardownSpriteDrag();
    if (wasActive) {
      if (fromCard) suppressNextCardClickUntil = performance.now() + 200;
      if (overCreate) {
        suppressCreateClickUntil = performance.now() + 250;
        dropSpriteOntoCreate(sp);
      } else if (overCollect) {
        collectForeignSprite(sp);
      }
    }
  };

  activeDragToCreate = drag;
  window.addEventListener('pointermove', drag.moveFn, true);
  window.addEventListener('pointerup', drag.upFn, true);
  window.addEventListener('pointercancel', drag.upFn, true);
}

export function handleCreateButtonClick() {
  if (performance.now() < suppressCreateClickUntil) return true;
  const carried = getCarriedWorldSprite();
  if (carried) {
    setCreateBtnDropState(null, false);
    dropSpriteOntoCreate(carried);
    return true;
  }
  return false;
}

export function syncHeldPickupBar() {
  if (!activeDragToCreate && carriedGhostSpriteId && !getCarriedWorldSprite()) {
    hideDragGhost();
    setCreateBtnDropState(null, false);
    setCollectDropState(null, false);
  }
  if (!heldPickupBar) return;
  const held = getActiveHeldForeignSprite();
  if (!held) {
    heldPickupBar.classList.remove('visible', 'is-remixable', 'is-locked');
    return;
  }
  const remixable = canCloneSprite(held);
  const alreadySaved = Boolean(findExistingCollectedSprite(held));
  heldPickupBar.classList.add('visible');
  heldPickupBar.classList.toggle('is-remixable', remixable);
  heldPickupBar.classList.toggle('is-locked', !remixable);
  drawSpriteMiniThumb(heldPickupThumb, held);
  if (heldPickupName) heldPickupName.textContent = held.name || 'ITEM';
  if (heldPickupMeta) {
    const by = getSpriteCreatorLabel(held);
    heldPickupMeta.textContent = remixable
      ? `BY ${by} · DRAG TO COLLECT / REMIX`
      : `BY ${by} · DRAG TO COLLECT`;
  }
  if (heldPickupCollectBtn) {
    heldPickupCollectBtn.textContent = alreadySaved ? 'SAVED' : 'COLLECT';
    heldPickupCollectBtn.classList.toggle('is-saved', alreadySaved);
    heldPickupCollectBtn.title = alreadySaved
      ? 'Already in your Collection — click to view'
      : 'Save this creation to your Collection';
  }
}

export function initSidebarUI() {
  // Keep picked-up viewport items floating cleanly OVER the sidebar/topbar menus when carried toward +CREATE or Collection
  window.addEventListener('pointermove', e => {
    if (activeDragToCreate && activeDragToCreate.active) return;
    const carried = !isAnyModalOpen() ? getCarriedWorldSprite() : null;
    const overWorldCanvas = Boolean(worldCanvas && (e.target === worldCanvas || worldCanvas.contains(e.target)));
    if (!carried || overWorldCanvas) {
      if (carriedGhostSpriteId) {
        hideDragGhost();
        if (!activeDragToCreate) {
          setCreateBtnDropState(null, false);
          setCollectDropState(null, false);
        }
      }
      return;
    }
    const overCreate = isPointOverCreateBtn(e.clientX, e.clientY);
    const canCollectHere = canCollectSprite(carried) && !findExistingCollectedSprite(carried);
    const overCollect = canCollectSprite(carried) && isPointOverSidebarCollectZone(e.clientX, e.clientY);
    const desiredMode = overCollect ? 'collect' : 'create';
    if (carriedGhostSpriteId !== carried.id || carriedGhostMode !== desiredMode || !dragRemixGhost.classList.contains('visible')) {
      carriedGhostSpriteId = carried.id;
      populateDragGhost(carried, desiredMode);
    }
    positionDragGhost(e.clientX, e.clientY);
    setCreateBtnDropState(carried, overCreate);
    setCollectDropState(canCollectHere || overCollect ? carried : null, overCollect);
  }, { passive: true });

  window.addEventListener('blur', () => {
    if (carriedGhostSpriteId) {
      hideDragGhost();
      setCreateBtnDropState(null, false);
      setCollectDropState(null, false);
    }
  });
  document.addEventListener('pointerleave', () => {
    if (carriedGhostSpriteId) {
      hideDragGhost();
      setCreateBtnDropState(null, false);
      setCollectDropState(null, false);
    }
  });

  if (heldPickupCollectBtn) {
    heldPickupCollectBtn.addEventListener('click', e => {
      e.stopPropagation();
      const held = getActiveHeldForeignSprite();
      if (held) collectForeignSprite(held);
    });
  }
  if (collectDropOverlay) {
    collectDropOverlay.addEventListener('click', e => {
      e.stopPropagation();
      const carried = getCarriedWorldSprite();
      if (carried && canCollectSprite(carried)) {
        collectForeignSprite(carried);
      }
    });
  }
  if (spriteListWrap) {
    spriteListWrap.addEventListener('click', e => {
      if (activeDragToCreate || e.target.closest('.sprite-card')) return;
      const carried = getCarriedWorldSprite();
      if (carried && canCollectSprite(carried) && !findExistingCollectedSprite(carried)) {
        e.stopPropagation();
        collectForeignSprite(carried);
      }
    });
  }
  if (captureStructureBtn) {
    captureStructureBtn.addEventListener('click', () => {
      startCaptureStructureMode();
    });
  }
  if (newTilesetBtn) {
    newTilesetBtn.addEventListener('click', () => {
      openTilesetStudio(null);
    });
  }
  if (buildsSubBar) {
    buildsSubBar.addEventListener('click', e => {
      const btn = e.target.closest('button[data-bsub]');
      if (!btn) return;
      const next = btn.dataset.bsub === 'TILESETS' ? 'TILESETS' : 'STRUCTURES';
      if (next === state.buildsSubTab) return;
      SFX.playButton('soft');
      setBuildsSubTab(next);
    });
  }
  if (libraryTabBar) {
    libraryTabBar.addEventListener('click', e => {
      const btn = e.target.closest('button[data-lib]');
      if (!btn) return;
      const rawLib = btn.dataset.lib;
      const lib = (rawLib === 'COLLECTION' || rawLib === 'BUILDS') ? rawLib : 'CREATIONS';
      if (lib === 'COLLECTION') {
        const carried = getCarriedWorldSprite();
        if (carried && canCollectSprite(carried) && !findExistingCollectedSprite(carried)) {
          collectForeignSprite(carried);
          return;
        }
      }
      if (lib === state.sidebarLibrary) return;
      SFX.playLibraryTab(lib);
      setSidebarLibrary(lib);
    });
  }

  if (heldPickupDropBtn) {
    heldPickupDropBtn.addEventListener('click', e => {
      e.stopPropagation();
      deselectHeldBlock(false);
    });
  }
  if (heldPickupBar) {
    heldPickupBar.addEventListener('pointerdown', e => {
      if (e.button !== 0 || e.target.closest('button')) return;
      const held = getActiveHeldForeignSprite();
      if (!held) return;
      e.preventDefault();
      beginSpriteDragToCreate(held, e.clientX, e.clientY, { threshold: 5 });
    });
  }
  if (openCreateBtn) {
    openCreateBtn.addEventListener('pointerenter', () => {
      if (activeDragToCreate) return;
      const carried = getCarriedWorldSprite();
      if (carried) setCreateBtnDropState(carried, true);
    });
    openCreateBtn.addEventListener('pointerleave', () => {
      if (activeDragToCreate) return;
      setCreateBtnDropState(null, false);
    });
    // Also support HTML5 drag-drop onto +CREATE for draggable MOTION cards
    openCreateBtn.addEventListener('dragover', e => {
      if (!htmlDragSpriteId) return;
      e.preventDefault();
      const sp = getSpriteById(htmlDragSpriteId);
      if (sp) setCreateBtnDropState(sp, true);
    });
    openCreateBtn.addEventListener('dragleave', () => {
      if (!htmlDragSpriteId) return;
      setCreateBtnDropState(null, false);
    });
    openCreateBtn.addEventListener('drop', e => {
      const id = (e.dataTransfer && e.dataTransfer.getData('text/spritelab-id')) || htmlDragSpriteId;
      htmlDragSpriteId = null;
      setCreateBtnDropState(null, false);
      if (!id) return;
      e.preventDefault();
      const sp = getSpriteById(id);
      if (sp) dropSpriteOntoCreate(sp);
    });
  }

  filterBar.addEventListener('click', e => {
    const btn = e.target.closest('button[data-filter]');
    if (!btn) return;
    state.sidebarFilter = btn.dataset.filter;
    filterBar.querySelectorAll('button').forEach(b => b.classList.toggle('active', b === btn));
    renderSidebar();
  });

  if (spriteSearchInput) {
    const syncSearch = () => {
      state.sidebarSearch = spriteSearchInput.value || '';
      if (spriteSearchClearBtn) {
        spriteSearchClearBtn.classList.toggle('visible', state.sidebarSearch.trim().length > 0);
      }
      renderSidebar();
    };
    spriteSearchInput.addEventListener('input', syncSearch);
    spriteSearchInput.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (spriteSearchInput.value) {
          spriteSearchInput.value = '';
          syncSearch();
        }
        spriteSearchInput.blur();
      }
    });
    if (spriteSearchClearBtn) {
      spriteSearchClearBtn.addEventListener('click', () => {
        spriteSearchInput.value = '';
        syncSearch();
        spriteSearchInput.focus();
      });
    }
  }

  wireframeResetBtn.addEventListener('click', () => {
    const hadBody = Boolean(state.equippedBodyId || state.activeMotionId);
    const prevVis = hadBody ? captureCurrentCharVisual() : null;
    const prevWorn = getEquippedWearableSprites();
    const prevHold = state.equippedHoldableId ? getSpriteById(state.equippedHoldableId) : null;
    const prevComp = state.equippedDynamicId ? getSpriteById(state.equippedDynamicId) : null;
    const prevCompVis = prevComp ? captureCompanionVisual(prevComp) : null;

    state.equippedBodyId = null;
    stopActiveMotion(true);
    clearAllWearables();
    state.equippedHoldableId = null;
    state.equippedDynamicId = null;
    runtime.companionDyn = null;

    let playedSfx = false;
    if (hadBody) {
      triggerBodyAnim('unequip', prevVis);
      playedSfx = true;
    }
    for (let i = 0; i < WEARABLE_SLOTS.length; i++) {
      const sk = WEARABLE_SLOTS[i];
      if (prevWorn[sk]) {
        triggerGearAnim(sk, 'unequip', { prevSprite: prevWorn[sk], silent: playedSfx });
        playedSfx = true;
      }
    }
    if (prevHold) {
      triggerGearAnim('HOLD', 'unequip', { prevSprite: prevHold, silent: playedSfx });
      playedSfx = true;
    }
    if (prevCompVis) {
      triggerGearAnim('COMPANION', 'unequip', { prevVis: prevCompVis, silent: playedSfx });
      playedSfx = true;
    }

    savePrefsNow();
    emitWorldEvent('player:body-change', { bodyId: null });
    if (state.motionBarOpen) renderMotionBar();
    updateTopUI();
    renderSidebar();
  });
}

export function duplicateSprite(spriteId) {
  const src = getSpriteById(spriteId);
  if (!src) return;
  if (!canCloneSprite(src)) {
    SFX.playError();
    showToast(`LOCKED BY ${getSpriteCreatorLabel(src)}`);
    return;
  }
  const owned = isOwnedByCurrentUser(src);
  const nextName = generateUniqueName(src.name, state.sprites.map(s => s.name), 20, false);
  let maxCreatedAt = 0;
  for (let i = 0; i < state.sprites.length; i++) {
    const t = Number(state.sprites[i].createdAt) || 0;
    if (t > maxCreatedAt) maxCreatedAt = t;
  }
  const createdAt = Math.max(Date.now(), maxCreatedAt + 1);
  const serialized = JSON.parse(JSON.stringify(serializeSprite(src)));
  const copy = sanitizeSprite({
    ...serialized,
    id: 'sp_' + createdAt + '_' + Math.floor(Math.random() * 9999),
    createdAt,
    updatedAt: undefined,
    creatorId: src.creatorId || undefined,
    creatorName: src.creatorName || undefined,
    originId: owned ? (src.originId || undefined) : (src.originId || src.id),
    originName: owned ? (src.originName || undefined) : (src.originName || src.name),
    originCreatorId: owned ? (src.originCreatorId || undefined) : (src.originCreatorId || src.creatorId || undefined),
    originCreatorName: owned ? (src.originCreatorName || undefined) : (src.originCreatorName || src.creatorName || getSpriteCreatorLabel(src)),
    allowClone: Boolean(src.allowClone),
    name: nextName
  });
  if (!copy) return;
  state.sprites.push(copy);
  rebuildSpriteIndex();
  saveSpritesNow();
  renderSidebar();
}

export function deleteSprite(spriteId) {
  const delSp = getSpriteById(spriteId);
  const wasEquippedBody = state.equippedBodyId === spriteId || state.activeMotionId === spriteId;
  const prevVis = wasEquippedBody ? captureCurrentCharVisual() : null;
  const wasEquippedWear = Boolean(delSp && delSp.type === 'WEARABLE' && isWearableEquipped(spriteId));
  const delWearSlot = wasEquippedWear ? getWearableSlot(delSp) : null;
  const wasEquippedHold = state.equippedHoldableId === spriteId;
  const wasEquippedComp = state.equippedDynamicId === spriteId;
  const prevCompVis = (wasEquippedComp && delSp) ? captureCompanionVisual(delSp) : null;

  state.sprites = state.sprites.filter(s => s.id !== spriteId);
  rebuildSpriteIndex();
  if (state.selectedSpriteId === spriteId) {
    state.selectedSpriteId = null;
    syncWorldToolCursorClass();
  }
  if (state.equippedBodyId === spriteId) state.equippedBodyId = null;
  if (state.activeMotionId === spriteId) stopActiveMotion(true);
  unequipWearableSprite(spriteId);
  if (state.equippedHoldableId === spriteId) state.equippedHoldableId = null;
  if (state.equippedDynamicId === spriteId) {
    state.equippedDynamicId = null;
    runtime.companionDyn = null;
  }
  // Remove deleted sprite from any HOLDER item slots so shelves never hold dead IDs
  for (let i = 0; i < state.sprites.length; i++) {
    const hSp = state.sprites[i];
    if (hSp && hSp.type === 'HOLDER' && hSp.holderOpts && Array.isArray(hSp.holderOpts.items)) {
      const idx = hSp.holderOpts.items.indexOf(spriteId);
      if (idx !== -1) hSp.holderOpts.items.splice(idx, 1);
    }
  }
  if (wasEquippedBody) triggerBodyAnim('unequip', prevVis);
  else if (wasEquippedWear && delWearSlot) triggerGearAnim(delWearSlot, 'unequip', { prevSprite: delSp });
  else if (wasEquippedHold && delSp) triggerGearAnim('HOLD', 'unequip', { prevSprite: delSp });
  else if (wasEquippedComp && prevCompVis) triggerGearAnim('COMPANION', 'unequip', { prevVis: prevCompVis });
  pruneMotionBars();
  savePrefsNow();
  // Clean references across saved worlds, wires, joints, runtime & undo history
  const activeWorld = getActiveWorld();
  let removedAny = false;
  for (const w of state.worlds) {
    let removedInWorld = false;
    for (const layer of ['bg', 'main', 'fg']) {
      for (const k in w.layers[layer]) {
        if (w.layers[layer][k] === spriteId) {
          if (w === activeWorld && layer === 'bg') {
            const comma = k.indexOf(',');
            startBgEffectFadeOut(parseInt(k.slice(0, comma), 10), parseInt(k.slice(comma + 1), 10), spriteId);
            worldFX.bgPlaceOrder.delete(k);
          }
          delete w.layers[layer][k];
          if (w.orient && w.orient[layer]) delete w.orient[layer][k];
          if (layer === 'main') {
            if (Array.isArray(w.wires) && w.wires.length > 0) {
              w.wires = w.wires.filter(wire => wire.from !== k && wire.to !== k);
            }
            if (Array.isArray(w.joints) && w.joints.length > 0) {
              w.joints = w.joints.filter(joint => joint.a !== k && joint.b !== k);
            }
          }
          removedAny = true;
          removedInWorld = true;
        }
      }
    }
    if (removedInWorld) markWorldEdited(w);
  }
  pruneSpriteFromWorldHistory(spriteId);
  cleanupRuntimeSpriteRefs(spriteId, null);
  closeInstrumentDock(true);
  if (removedAny) invalidateBgEffectIndex();
  saveSpritesNow();
  if (removedAny) saveWorldsNow(false, { touchEdit: false, notifyCloud: true });
  SFX.playDelete();
  emitWorldEvent('storage:sprite-deleted', { spriteId });
  syncRuntimeEntities(activeWorld, true);
  updateTopUI();
  renderSidebar();
}

export const animatedDockThumbs = []; // [{ canvas, ctx, spriteId, lastFrame }]

function renderBuildsSidebar(rawQuery) {
  const allBuilds = Array.isArray(state.structures) ? state.structures : [];
  const tokens = rawQuery ? rawQuery.split(/\s+/).filter(Boolean) : [];
  const filtered = allBuilds
    .filter(st => {
      if (!st) return false;
      if (tokens.length === 0) return true;
      const hay = `${st.name} ${st.w}X${st.h}`.toUpperCase();
      for (let i = 0; i < tokens.length; i++) {
        if (!hay.includes(tokens[i])) return false;
      }
      return true;
    })
    .slice()
    .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));

  spriteCount.textContent = String(filtered.length);

  if (filtered.length === 0) {
    emptyState.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.className = 'struct-empty-wrap';
    const msg = document.createElement('span');
    msg.textContent = allBuilds.length > 0
      ? 'No matching builds'
      : 'Save groups of blocks to stamp whole structures';
    wrap.appendChild(msg);
    if (allBuilds.length === 0) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn primary struct-capture-cta';
      btn.textContent = '+ Capture Build';
      btn.addEventListener('click', () => startCaptureStructureMode());
      wrap.appendChild(btn);
    }
    emptyState.appendChild(wrap);
    emptyState.style.display = 'flex';
    spriteGrid.style.display = 'none';
    spriteGrid.innerHTML = '';
    return;
  }

  emptyState.style.display = 'none';
  spriteGrid.style.display = 'grid';
  spriteGrid.innerHTML = '';

  for (let i = 0; i < filtered.length; i++) {
    const st = filtered[i];
    const isSelected = state.selectedStructureId === st.id;
    const card = document.createElement('div');
    card.className = 'sprite-card' + (isSelected ? ' selected' : '');

    const thumbBox = document.createElement('div');
    thumbBox.className = 'sprite-thumb-box';
    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = 56;
    thumbCanvas.height = 56;
    renderStructureThumb(thumbCanvas, st);
    thumbBox.appendChild(thumbCanvas);

    const meta = document.createElement('div');
    meta.className = 'sprite-meta';

    if (editingStructureId === st.id) {
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.className = 'struct-rename-input';
      inp.maxLength = 24;
      inp.value = st.name || 'BUILD';
      inp.spellcheck = false;
      const commitRename = () => {
        const nextName = inp.value.replace(/[\r\n]+/g, ' ').trim().toUpperCase().slice(0, 24);
        if (nextName && nextName !== st.name) {
          st.name = nextName;
          st.updatedAt = Date.now();
        }
        editingStructureId = null;
        savePrefsNow();
        renderSidebar();
      };
      inp.addEventListener('click', e => e.stopPropagation());
      inp.addEventListener('keydown', e => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          e.preventDefault();
          commitRename();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          editingStructureId = null;
          renderSidebar();
        }
      });
      inp.addEventListener('blur', commitRename);
      meta.appendChild(inp);
      setTimeout(() => {
        try {
          inp.focus();
          inp.select();
        } catch (_) {}
      }, 10);
    } else {
      const nameEl = document.createElement('div');
      nameEl.className = 'sprite-name';
      nameEl.textContent = st.name;
      meta.appendChild(nameEl);
    }

    const tagsEl = document.createElement('div');
    tagsEl.className = 'sprite-tags';
    const dimTag = document.createElement('span');
    dimTag.className = 'type-tag';
    dimTag.textContent = `${st.w}×${st.h} · ${st.tiles.length}`;
    tagsEl.appendChild(dimTag);
    meta.appendChild(tagsEl);

    const acts = document.createElement('div');
    acts.className = 'card-actions';

    const renBtn = document.createElement('button');
    renBtn.type = 'button';
    renBtn.className = 'mini-act';
    renBtn.title = 'Rename Build';
    renBtn.innerHTML = '<svg class="px-ico" style="width:11px;height:11px" viewBox="0 0 12 12"><rect x="5" y="1" width="3" height="1"/><rect x="4" y="2" width="5" height="1"/><rect x="3" y="3" width="7" height="1"/><rect x="4" y="4" width="7" height="1"/><rect x="8" y="5" width="3" height="1"/><rect x="9" y="6" width="1" height="1"/><rect x="5" y="5" width="2" height="1"/><rect x="4" y="6" width="2" height="1"/><rect x="3" y="7" width="2" height="1"/><rect x="2" y="8" width="2" height="1"/><rect x="1" y="9" width="2" height="2"/></svg>';
    renBtn.addEventListener('click', e => {
      e.stopPropagation();
      SFX.playButton('soft');
      editingStructureId = st.id;
      renderSidebar();
    });

    const dupBtn = document.createElement('button');
    dupBtn.type = 'button';
    dupBtn.className = 'mini-act';
    dupBtn.title = 'Duplicate Build';
    dupBtn.innerHTML = '<svg class="px-ico" style="width:11px;height:11px" viewBox="0 0 12 12"><rect x="1" y="1" width="7" height="7"/><rect x="2" y="2" width="5" height="5" fill="#16181d"/><rect x="4" y="4" width="7" height="7"/><rect x="5" y="5" width="5" height="5" fill="#16181d"/></svg>';
    dupBtn.addEventListener('click', e => {
      e.stopPropagation();
      if ((state.structures || []).length >= MAX_SAVED_STRUCTURES) {
        SFX.playError();
        showToast(`MAX ${MAX_SAVED_STRUCTURES} SAVED BUILDS`);
        return;
      }
      const nowCopy = Date.now();
      const copy = {
        ...st,
        id: 'st_' + nowCopy + '_' + Math.floor(Math.random() * 9999),
        name: generateUniqueName(st.name, state.structures.map(x => x.name), 24, false),
        tiles: st.tiles.map(t => ({ ...t })),
        wires: (st.wires || []).map(w => ({ ...w })),
        joints: (st.joints || []).map(j => ({ ...j })),
        createdAt: nowCopy,
        updatedAt: nowCopy
      };
      state.structures.push(copy);
      savePrefsNow();
      SFX.playButton('soft');
      renderSidebar();
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'mini-act danger';
    delBtn.title = 'Delete Build';
    delBtn.innerHTML = '<svg class="px-ico" style="width:11px;height:11px" viewBox="0 0 12 12"><rect x="2" y="2" width="2" height="2"/><rect x="4" y="4" width="4" height="4"/><rect x="8" y="2" width="2" height="2"/><rect x="2" y="8" width="2" height="2"/><rect x="8" y="8" width="2" height="2"/></svg>';
    delBtn.addEventListener('click', e => {
      e.stopPropagation();
      if (delBtn.dataset.armed !== '1') {
        delBtn.dataset.armed = '1';
        card.classList.add('confirming-del');
        delBtn.textContent = '?';
        setTimeout(() => {
          if (delBtn.isConnected && delBtn.dataset.armed === '1') {
            delBtn.dataset.armed = '';
            card.classList.remove('confirming-del');
            delBtn.innerHTML = '<svg class="px-ico" style="width:11px;height:11px" viewBox="0 0 12 12"><rect x="2" y="2" width="2" height="2"/><rect x="4" y="4" width="4" height="4"/><rect x="8" y="2" width="2" height="2"/><rect x="2" y="8" width="2" height="2"/><rect x="8" y="8" width="2" height="2"/></svg>';
          }
        }, 2600);
        return;
      }
      state.structures = (state.structures || []).filter(x => x && x.id !== st.id);
      if (state.selectedStructureId === st.id) {
        state.selectedStructureId = null;
        state.structureFlipX = false;
        syncWorldToolCursorClass();
      }
      savePrefsNow();
      SFX.playDelete();
      renderSidebar();
    });

    acts.appendChild(renBtn);
    acts.appendChild(dupBtn);
    acts.appendChild(delBtn);

    card.appendChild(thumbBox);
    card.appendChild(meta);
    card.appendChild(acts);

    card.addEventListener('click', () => {
      if (editingStructureId === st.id) return;
      if (state.selectedStructureId === st.id) {
        state.selectedStructureId = null;
        state.structureFlipX = false;
        SFX.playDeselect();
      } else {
        state.selectedStructureId = st.id;
        state.structureFlipX = false;
        state.selectedTilesetId = null;
        state.selectedTilesetSlot = -1;
        state.selectedSpriteId = null;
        runtime.heldForeignSprite = null;
        runtime.worldPickedSpriteId = null;
        if (state.mode === 'BUILD' && state.buildTool !== 'STAMP') {
          setBuildTool('STAMP');
        }
        SFX.playButton('soft');
      }
      syncWorldToolCursorClass();
      renderSidebar();
    });

    spriteGrid.appendChild(card);
  }
}

function renderActiveTilesetPaletteDock(showDock) {
  if (!tilesetPaletteDock) return;
  const ts = showDock && state.selectedTilesetId ? getTilesetById(state.selectedTilesetId) : null;
  if (!ts) {
    tilesetPaletteDock.classList.remove('visible');
    tilesetPaletteDock.innerHTML = '';
    return;
  }

  tilesetPaletteDock.classList.add('visible');
  tilesetPaletteDock.innerHTML = '';

  const head = document.createElement('div');
  head.className = 'ts-palette-dock-head';

  const title = document.createElement('span');
  title.className = 'ts-palette-dock-title';
  title.textContent = ts.name;
  head.appendChild(title);

  const acts = document.createElement('div');
  acts.className = 'ts-palette-dock-acts';

  if (ts.mode === 'AUTOTILE') {
    const autoBtn = document.createElement('button');
    autoBtn.type = 'button';
    autoBtn.className = 'btn ts-palette-auto-btn' + (state.selectedTilesetSlot === -1 ? ' active' : '');
    autoBtn.textContent = 'AUTO';
    autoBtn.title = 'Live 16-tile Auto-Tile brush';
    autoBtn.addEventListener('click', () => {
      state.selectedTilesetSlot = -1;
      state.selectedSpriteId = null;
      state.selectedStructureId = null;
      if (state.mode === 'BUILD' && (state.buildTool === 'ERASE' || state.buildTool === 'SPAWN' || state.buildTool === 'CAPTURE')) {
        setBuildTool('STAMP');
      }
      SFX.playButton('soft');
      syncWorldToolCursorClass();
      renderSidebar();
    });
    acts.appendChild(autoBtn);
  }

  const editBtn = document.createElement('button');
  editBtn.type = 'button';
  editBtn.className = 'btn ts-palette-auto-btn';
  editBtn.textContent = 'Edit';
  editBtn.title = 'Edit tileset in Tileset Studio';
  editBtn.addEventListener('click', () => openTilesetStudio(ts.id));
  acts.appendChild(editBtn);

  head.appendChild(acts);
  tilesetPaletteDock.appendChild(head);

  const grid = document.createElement('div');
  grid.className = 'ts-palette-mini-grid';
  const cols = ts.mode === 'AUTOTILE' ? 4 : Math.max(2, Math.min(6, ts.cols || 4));
  grid.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;

  for (let i = 0; i < ts.slots.length; i++) {
    const sid = ts.slots[i];
    const sp = sid ? getSpriteById(sid) : null;
    const isActiveTile = Boolean(sp && state.selectedTilesetSlot === i && state.selectedSpriteId === sp.id);

    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = 'ts-palette-cell' + (isActiveTile ? ' active' : '') + (!sp ? ' empty' : '');
    const autoMeta = ts.mode === 'AUTOTILE' ? AUTOTILE_16_SLOTS[i] : null;
    cell.title = sp
      ? `${autoMeta ? autoMeta.label : `Tile ${i + 1}`} · Click to stamp manually`
      : (autoMeta ? `${autoMeta.label} (empty)` : `Slot ${i + 1} (empty)`);

    if (autoMeta) {
      const tag = document.createElement('span');
      tag.className = 'ts-palette-cell-tag';
      tag.textContent = autoMeta.key;
      cell.appendChild(tag);
    }

    if (sp && sp._canvases && sp._canvases[0]) {
      const c = document.createElement('canvas');
      c.width = sp.size || TILE;
      c.height = sp.size || TILE;
      const cCtx = c.getContext('2d');
      cCtx.imageSmoothingEnabled = false;
      cCtx.drawImage(sp._canvases[0], 0, 0);
      cell.appendChild(c);

      cell.addEventListener('click', () => {
        state.selectedTilesetId = ts.id;
        state.selectedTilesetSlot = i;
        state.selectedSpriteId = sp.id;
        state.selectedStructureId = null;
        state.structureFlipX = false;
        resetBrushOrient(0);
        if (state.mode === 'BUILD' && (state.buildTool === 'ERASE' || state.buildTool === 'SPAWN' || state.buildTool === 'CAPTURE')) {
          setBuildTool('STAMP');
        }
        SFX.playButton('soft');
        syncWorldToolCursorClass();
        renderSidebar();
      });
    } else {
      cell.disabled = true;
    }

    grid.appendChild(cell);
  }

  tilesetPaletteDock.appendChild(grid);
}

function renderTilesetsSidebar(rawQuery) {
  const allSets = Array.isArray(state.tilesets) ? state.tilesets : [];
  const tokens = rawQuery ? rawQuery.split(/\s+/).filter(Boolean) : [];
  const filtered = allSets
    .filter(ts => {
      if (!ts) return false;
      if (tokens.length === 0) return true;
      const hay = `${ts.name} ${ts.mode} ${ts.tileType} ${ts.tileSubType}`.toUpperCase();
      for (let i = 0; i < tokens.length; i++) {
        if (!hay.includes(tokens[i])) return false;
      }
      return true;
    })
    .slice()
    .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));

  spriteCount.textContent = String(filtered.length);

  if (filtered.length === 0) {
    emptyState.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.className = 'struct-empty-wrap';
    const msg = document.createElement('span');
    msg.textContent = allSets.length > 0
      ? 'No matching tilesets'
      : 'Build auto-tiling terrain & tile palettes like Aseprite or GameMaker';
    wrap.appendChild(msg);
    if (allSets.length === 0) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn primary struct-capture-cta';
      btn.textContent = '+ New Tileset';
      btn.addEventListener('click', () => openTilesetStudio(null));
      wrap.appendChild(btn);
    }
    emptyState.appendChild(wrap);
    emptyState.style.display = 'flex';
    spriteGrid.style.display = 'none';
    spriteGrid.innerHTML = '';
    return;
  }

  emptyState.style.display = 'none';
  spriteGrid.style.display = 'grid';
  spriteGrid.innerHTML = '';

  for (let i = 0; i < filtered.length; i++) {
    const ts = filtered[i];
    const isSelected = state.selectedTilesetId === ts.id;
    const filled = getTilesetFilledCount(ts);
    const card = document.createElement('div');
    card.className = 'sprite-card' + (isSelected ? ' selected' : '');

    const thumbBox = document.createElement('div');
    thumbBox.className = 'sprite-thumb-box';
    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = 56;
    thumbCanvas.height = 56;
    renderTilesetThumb(thumbCanvas, ts);
    thumbBox.appendChild(thumbCanvas);

    const meta = document.createElement('div');
    meta.className = 'sprite-meta';
    const nameEl = document.createElement('div');
    nameEl.className = 'sprite-name';
    nameEl.textContent = ts.name;
    meta.appendChild(nameEl);

    const tagsEl = document.createElement('div');
    tagsEl.className = 'sprite-tags';
    const modeTag = document.createElement('span');
    modeTag.className = 'type-tag';
    modeTag.textContent = ts.mode === 'AUTOTILE'
      ? `AUTO · ${filled}/16`
      : `GRID · ${filled}`;
    tagsEl.appendChild(modeTag);
    meta.appendChild(tagsEl);

    const acts = document.createElement('div');
    acts.className = 'card-actions';

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'mini-act';
    editBtn.title = 'Edit Tileset';
    editBtn.innerHTML = '<svg class="px-ico" style="width:11px;height:11px" viewBox="0 0 12 12"><rect x="5" y="1" width="3" height="1"/><rect x="4" y="2" width="5" height="1"/><rect x="3" y="3" width="7" height="1"/><rect x="4" y="4" width="7" height="1"/><rect x="8" y="5" width="3" height="1"/><rect x="9" y="6" width="1" height="1"/><rect x="5" y="5" width="2" height="1"/><rect x="4" y="6" width="2" height="1"/><rect x="3" y="7" width="2" height="1"/><rect x="2" y="8" width="2" height="1"/><rect x="1" y="9" width="2" height="2"/></svg>';
    editBtn.addEventListener('click', e => {
      e.stopPropagation();
      openTilesetStudio(ts.id);
    });

    const expBtn = document.createElement('button');
    expBtn.type = 'button';
    expBtn.className = 'mini-act';
    expBtn.title = 'Export Tileset PNG Sheet';
    expBtn.innerHTML = '<svg class="px-ico" style="width:11px;height:11px" viewBox="0 0 12 12"><rect x="5" y="1" width="2" height="6"/><rect x="3" y="5" width="6" height="1"/><rect x="4" y="6" width="4" height="1"/><rect x="5" y="7" width="2" height="1"/><rect x="1" y="9" width="10" height="2"/></svg>';
    expBtn.addEventListener('click', e => {
      e.stopPropagation();
      const info = exportTilesetAsPng(ts);
      if (info) {
        SFX.playCreateSuccess();
        showToast(`EXPORTED ${info.width}×${info.height} TILESET PNG`, { tone: 'success' });
      } else {
        SFX.playError();
        showToast('TILESET IS EMPTY');
      }
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'mini-act danger';
    delBtn.title = 'Delete Tileset';
    delBtn.innerHTML = '<svg class="px-ico" style="width:11px;height:11px" viewBox="0 0 12 12"><rect x="2" y="2" width="2" height="2"/><rect x="4" y="4" width="4" height="4"/><rect x="8" y="2" width="2" height="2"/><rect x="2" y="8" width="2" height="2"/><rect x="8" y="8" width="2" height="2"/></svg>';
    delBtn.addEventListener('click', e => {
      e.stopPropagation();
      if (delBtn.dataset.armed !== '1') {
        delBtn.dataset.armed = '1';
        card.classList.add('confirming-del');
        delBtn.textContent = '?';
        setTimeout(() => {
          if (delBtn.isConnected && delBtn.dataset.armed === '1') {
            delBtn.dataset.armed = '';
            card.classList.remove('confirming-del');
            delBtn.innerHTML = '<svg class="px-ico" style="width:11px;height:11px" viewBox="0 0 12 12"><rect x="2" y="2" width="2" height="2"/><rect x="4" y="4" width="4" height="4"/><rect x="8" y="2" width="2" height="2"/><rect x="2" y="8" width="2" height="2"/><rect x="8" y="8" width="2" height="2"/></svg>';
          }
        }, 2600);
        return;
      }
      state.tilesets = (state.tilesets || []).filter(x => x && x.id !== ts.id);
      if (state.selectedTilesetId === ts.id) {
        state.selectedTilesetId = null;
        state.selectedTilesetSlot = -1;
        state.selectedSpriteId = null;
        syncWorldToolCursorClass();
      }
      // Safely prune unused backing sprites owned exclusively by this deleted tileset
      // (keep any tile still placed in a world or referenced by a saved structure/other tileset)
      const ownedIds = state.sprites
        .filter(s => s && s.fromTilesetId === ts.id)
        .map(s => s.id);
      if (ownedIds.length > 0) {
        const usedIds = new Set();
        for (let wi = 0; wi < state.worlds.length; wi++) {
          const w = state.worlds[wi];
          if (!w || !w.layers) continue;
          for (const lname of ['bg', 'main', 'fg']) {
            const map = w.layers[lname];
            if (!map) continue;
            for (const k in map) usedIds.add(map[k]);
          }
        }
        for (let si = 0; si < (state.structures || []).length; si++) {
          const st = state.structures[si];
          if (!st || !Array.isArray(st.tiles)) continue;
          for (let ti = 0; ti < st.tiles.length; ti++) {
            if (st.tiles[ti] && st.tiles[ti].id) usedIds.add(st.tiles[ti].id);
          }
        }
        for (let ti = 0; ti < (state.tilesets || []).length; ti++) {
          const other = state.tilesets[ti];
          if (!other || !Array.isArray(other.slots)) continue;
          for (let si = 0; si < other.slots.length; si++) {
            if (other.slots[si]) usedIds.add(other.slots[si]);
          }
        }
        const toPrune = ownedIds.filter(id => !usedIds.has(id));
        if (toPrune.length > 0) {
          const pruneSet = new Set(toPrune);
          state.sprites = state.sprites.filter(s => s && !pruneSet.has(s.id));
          if (state.selectedSpriteId && pruneSet.has(state.selectedSpriteId)) {
            state.selectedSpriteId = null;
          }
          rebuildSpriteIndex();
          saveSpritesNow();
          for (let pi = 0; pi < toPrune.length; pi++) {
            emitWorldEvent('storage:sprite-deleted', { spriteId: toPrune[pi] });
          }
        }
      }
      savePrefsNow();
      SFX.playDelete();
      renderSidebar();
    });

    acts.appendChild(editBtn);
    acts.appendChild(expBtn);
    acts.appendChild(delBtn);

    card.appendChild(thumbBox);
    card.appendChild(meta);
    card.appendChild(acts);

    card.addEventListener('click', () => {
      if (state.selectedTilesetId === ts.id) {
        state.selectedTilesetId = null;
        state.selectedTilesetSlot = -1;
        state.selectedSpriteId = null;
        SFX.playDeselect();
      } else {
        state.selectedTilesetId = ts.id;
        state.selectedStructureId = null;
        state.structureFlipX = false;
        runtime.heldForeignSprite = null;
        runtime.worldPickedSpriteId = null;
        if (ts.mode === 'AUTOTILE') {
          state.selectedTilesetSlot = -1;
          state.selectedSpriteId = null;
        } else {
          const firstIdx = (ts.slots || []).findIndex(sid => sid && getSpriteById(sid));
          state.selectedTilesetSlot = firstIdx >= 0 ? firstIdx : 0;
          state.selectedSpriteId = firstIdx >= 0 ? ts.slots[firstIdx] : null;
        }
        if (state.mode === 'BUILD' && (state.buildTool === 'ERASE' || state.buildTool === 'SPAWN' || state.buildTool === 'CAPTURE')) {
          setBuildTool('STAMP');
        }
        SFX.playButton('soft');
      }
      syncWorldToolCursorClass();
      renderSidebar();
    });

    spriteGrid.appendChild(card);
  }
}

export function renderSidebar() {
  syncHeldPickupBar();
  animatedDockThumbs.length = 0;
  const activeLib = (state.sidebarLibrary === 'COLLECTION' || state.sidebarLibrary === 'BUILDS')
    ? state.sidebarLibrary
    : 'CREATIONS';
  const buildsSub = state.buildsSubTab === 'TILESETS' ? 'TILESETS' : 'STRUCTURES';

  if (tabCreationsBtn) {
    tabCreationsBtn.classList.toggle('active', activeLib === 'CREATIONS');
    tabCreationsBtn.setAttribute('aria-selected', activeLib === 'CREATIONS' ? 'true' : 'false');
  }
  if (tabBuildsBtn) {
    tabBuildsBtn.classList.toggle('active', activeLib === 'BUILDS');
    tabBuildsBtn.setAttribute('aria-selected', activeLib === 'BUILDS' ? 'true' : 'false');
  }
  if (tabCollectionBtn) {
    tabCollectionBtn.classList.toggle('active', activeLib === 'COLLECTION');
    tabCollectionBtn.setAttribute('aria-selected', activeLib === 'COLLECTION' ? 'true' : 'false');
  }
  if (buildsSubBar) {
    buildsSubBar.classList.toggle('visible', activeLib === 'BUILDS');
  }
  if (buildsSubStructuresBtn) {
    buildsSubStructuresBtn.classList.toggle('active', buildsSub === 'STRUCTURES');
    buildsSubStructuresBtn.setAttribute('aria-selected', buildsSub === 'STRUCTURES' ? 'true' : 'false');
  }
  if (buildsSubTilesetsBtn) {
    buildsSubTilesetsBtn.classList.toggle('active', buildsSub === 'TILESETS');
    buildsSubTilesetsBtn.setAttribute('aria-selected', buildsSub === 'TILESETS' ? 'true' : 'false');
  }

  let totalOwned = 0;
  let totalCollected = 0;
  for (let i = 0; i < state.sprites.length; i++) {
    const sp = state.sprites[i];
    if (isCollectedSprite(sp)) totalCollected++;
    else if (!sp.fromTilesetId) totalOwned++;
  }
  const totalBuilds = (state.structures || []).length + (state.tilesets || []).length;
  if (buildsCountBadge) buildsCountBadge.textContent = String(totalBuilds);
  if (collectionCountBadge) collectionCountBadge.textContent = String(totalCollected);
  if (sidebarCountLabel) {
    sidebarCountLabel.textContent = activeLib === 'BUILDS'
      ? (buildsSub === 'TILESETS' ? 'Tilesets' : 'Structures')
      : (activeLib === 'COLLECTION' ? 'Collection' : 'Creations');
  }
  if (filterBar) filterBar.style.display = activeLib === 'BUILDS' ? 'none' : '';
  if (captureStructureBtn) captureStructureBtn.style.display = (activeLib === 'BUILDS' && buildsSub === 'STRUCTURES') ? 'inline-flex' : 'none';
  if (newTilesetBtn) newTilesetBtn.style.display = (activeLib === 'BUILDS' && buildsSub === 'TILESETS') ? 'inline-flex' : 'none';
  if (wireframeResetBtn) wireframeResetBtn.style.display = activeLib === 'BUILDS' ? 'none' : '';

  renderActiveTilesetPaletteDock(activeLib === 'BUILDS' && buildsSub === 'TILESETS');

  const rawQuery = String(state.sidebarSearch || '').trim().toUpperCase();
  if (activeLib === 'BUILDS') {
    if (buildsSub === 'TILESETS') {
      renderTilesetsSidebar(rawQuery);
    } else {
      renderBuildsSidebar(rawQuery);
    }
    return;
  }

  const tokens = rawQuery ? rawQuery.split(/\s+/).filter(Boolean) : [];

  const matched = [];
  for (let idx = 0; idx < state.sprites.length; idx++) {
    const sp = state.sprites[idx];
    const inCollection = isCollectedSprite(sp);
    if (activeLib === 'COLLECTION' && !inCollection) continue;
    if (activeLib === 'CREATIONS' && (inCollection || sp.fromTilesetId)) continue;

    const isCharItem = isGearType(sp.type) || isDynamicCompanion(sp) || isHoldableInstrument(sp);
    if (state.sidebarFilter === 'TILES' && isCharItem) continue;
    if (state.sidebarFilter === 'BODIES' && !isCharItem) continue;
    if (tokens.length > 0) {
      const def = getTypeDef(sp.type);
      const creatorStr = getSpriteCreatorLabel(sp) || '';
      const haystack = `${sp.name} ${creatorStr} ${sp.type} ${def.label} ${sp.subType || ''} ${sp.type === 'BODY' && sp.subType === 'MOTION' ? 'MOTION' : ''} ${sp.customText || ''}`.toUpperCase();
      let ok = true;
      for (let t = 0; t < tokens.length; t++) {
        if (!haystack.includes(tokens[t])) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
    }
    matched.push({ sp, idx });
  }

  // Sort creations top-to-bottom from most recently created (or collected) to oldest
  matched.sort((a, b) => {
    const ta = activeLib === 'COLLECTION'
      ? (Number(a.sp.collectedAt) || Number(a.sp.createdAt) || 0)
      : (Number(a.sp.createdAt) || 0);
    const tb = activeLib === 'COLLECTION'
      ? (Number(b.sp.collectedAt) || Number(b.sp.createdAt) || 0)
      : (Number(b.sp.createdAt) || 0);
    if (tb !== ta) return tb - ta;
    return b.idx - a.idx;
  });

  const filtered = matched.map(entry => entry.sp);

  spriteCount.textContent = String(filtered.length);
  if (filtered.length === 0) {
    if (activeLib === 'COLLECTION') {
      emptyState.textContent = totalCollected > 0
        ? 'No matching collected creations'
        : "Drag other players' blocks here to collect them!";
    } else {
      emptyState.textContent = totalOwned > 0 ? 'No matching creations' : 'Draw your first sprite!';
    }
    emptyState.style.display = 'flex';
    spriteGrid.style.display = 'none';
    spriteGrid.innerHTML = '';
    return;
  }

  emptyState.style.display = 'none';
  spriteGrid.style.display = 'grid';
  spriteGrid.innerHTML = '';

  for (const sp of filtered) {
    const card = document.createElement('div');
    const isSelected = state.selectedSpriteId === sp.id;
    const isEquipped = (
      state.equippedBodyId === sp.id ||
      state.activeMotionId === sp.id ||
      isWearableEquipped(sp.id) ||
      state.equippedHoldableId === sp.id ||
      state.equippedDynamicId === sp.id
    );
    const isJustCollected = justCollectedSpriteId === sp.id;
    card.className = 'sprite-card' + (isSelected ? ' selected' : '') + (isEquipped ? ' equipped' : '') + (isJustCollected ? ' just-collected' : '');
    if (isMotionBarEligible(sp)) {
      card.draggable = true;
      card.addEventListener('dragstart', e => {
        htmlDragSpriteId = sp.id;
        if (e.dataTransfer) {
          e.dataTransfer.setData('text/spritelab-id', sp.id);
          e.dataTransfer.effectAllowed = 'copy';
        }
      });
      card.addEventListener('dragend', () => {
        htmlDragSpriteId = null;
        setCreateBtnDropState(null, false);
      });
    } else {
      card.addEventListener('pointerdown', e => {
        if (e.button !== 0 || e.target.closest('.card-actions')) return;
        beginSpriteDragToCreate(sp, e.clientX, e.clientY, { threshold: 6, fromCard: true });
      });
    }

    const thumbBox = document.createElement('div');
    thumbBox.className = 'sprite-thumb-box';
    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = sp.size;
    thumbCanvas.height = sp.size;
    thumbCanvas.dataset.spriteId = sp.id;
    const tCtx = thumbCanvas.getContext('2d');
    tCtx.imageSmoothingEnabled = false;
    if (sp.type === 'FARBACK' && farbackHasArt(sp.farbackOpts)) {
      thumbCanvas.width = 48;
      thumbCanvas.height = 24;
      renderFarbackPreviewToCanvas(tCtx, 48, 24, sp.farbackOpts.layers, getActiveWorld());
    } else if (sp.type === 'CAMERA' && !spriteHasCustomPixels(sp)) {
      thumbCanvas.width = TILE;
      thumbCanvas.height = TILE;
      tCtx.drawImage(getCameraGadgetCanvas(sp.subType === 'MOVIE CAMERA'), 0, 0);
    } else if (sp.type === 'DYNAMIC' && sp._canvases && sp._canvases.length > 0) {
      drawDynamicSpriteToThumb(tCtx, sp, state.uiTime);
      if (shouldAnimateDynamicThumb(sp)) {
        animatedDockThumbs.push({ canvas: thumbCanvas, ctx: tCtx, cardEl: card, spriteId: sp.id, lastFrame: -1 });
      }
    } else if (sp.type === 'BODY' && sp.subType === 'MOTION' && sp._canvases && sp._canvases.length > 0) {
      const f0 = hasCanvasPixels(sp._canvases[0]) ? sp._canvases[0] : null;
      const f1 = hasCanvasPixels(sp._canvases[1]) ? sp._canvases[1] : null;
      const f2 = hasCanvasPixels(sp._canvases[2]) ? sp._canvases[2] : null;
      const initialCanvas = f0 || f1 || f2 || sp._canvases[0];
      if (initialCanvas) tCtx.drawImage(initialCanvas, 0, 0);
      if (f0 && f1) {
        animatedDockThumbs.push({ canvas: thumbCanvas, ctx: tCtx, cardEl: card, spriteId: sp.id, lastFrame: 0 });
      }
    } else if (sp.type === 'INTERACTING' && sp._canvases && sp._canvases.length > 0) {
      const f0 = hasCanvasPixels(sp._canvases[0]) ? sp._canvases[0] : null;
      const f1 = hasCanvasPixels(sp._canvases[1]) ? sp._canvases[1] : null;
      const initialCanvas = f0 || f1 || sp._canvases[0];
      if (initialCanvas) tCtx.drawImage(initialCanvas, 0, 0);
      if (f0 && f1 && sp.subType !== 'TOGGLE' && sp.subType !== 'CYCLE') {
        animatedDockThumbs.push({ canvas: thumbCanvas, ctx: tCtx, cardEl: card, spriteId: sp.id, lastFrame: 0 });
      }
    } else if (sp._canvases && sp._canvases[0]) {
      const thumbAlpha = sp.type === 'LIQUID' ? Math.max(0.15, getLiquidOpacity(sp)) : 1;
      if (thumbAlpha < 0.999) tCtx.globalAlpha = thumbAlpha;
      tCtx.drawImage(sp._canvases[0], 0, 0);
      if (sp.type === 'BIG_THING' && sp.subType === 'BACK + FRONT' && sp._canvases[1]) {
        tCtx.drawImage(sp._canvases[1], 0, 0);
      } else if (!isSingleCelType(sp.type, sp.subType) && sp._canvases.length > 1) {
        animatedDockThumbs.push({ canvas: thumbCanvas, ctx: tCtx, cardEl: card, spriteId: sp.id, lastFrame: 0 });
      }
      if (thumbAlpha < 0.999) tCtx.globalAlpha = 1;
    }
    thumbBox.appendChild(thumbCanvas);
    if (sp.allowClone) {
      const cl = document.createElement('span');
      cl.className = 'clone-badge';
      cl.textContent = 'Remix';
      cl.title = 'Remixable — others can double-click to pick up and remix with credit';
      thumbBox.appendChild(cl);
    }

    const meta = document.createElement('div');
    meta.className = 'sprite-meta';
    const nameEl = document.createElement('div');
    nameEl.className = 'sprite-name';
    nameEl.textContent = sp.name;

    const tagsEl = document.createElement('div');
    tagsEl.className = 'sprite-tags';
    const typeTag = document.createElement('span');
    typeTag.className = 'type-tag';
    typeTag.textContent = sp.type === 'BODY' && sp.subType === 'MOTION'
      ? 'Motion'
      : (isDynamicCompanion(sp)
        ? (sp.subType === 'ATTACHABLE' ? 'Attach' : 'Follow')
        : getTypeDef(sp.type).label);
    tagsEl.appendChild(typeTag);

    if (isEquipped) {
      const eq = document.createElement('span');
      eq.className = 'eq-badge';
      eq.textContent = 'ON';
      tagsEl.appendChild(eq);
    }

    meta.appendChild(nameEl);
    if (!isOwnedByCurrentUser(sp)) {
      const byEl = document.createElement('div');
      byEl.className = 'sprite-creator-tag';
      byEl.textContent = `by ${getSpriteCreatorLabel(sp)}`;
      byEl.title = isRemixSprite(sp)
        ? `by ${getSpriteCreatorLabel(sp)} · ${getRemixOriginLabel(sp)}`
        : byEl.textContent;
      meta.appendChild(byEl);
    } else if (isRemixSprite(sp)) {
      const rxEl = document.createElement('div');
      rxEl.className = 'sprite-creator-tag is-remix';
      rxEl.textContent = getRemixOriginLabel(sp, true);
      rxEl.title = getRemixOriginLabel(sp, false);
      meta.appendChild(rxEl);
    }
    meta.appendChild(tagsEl);

    const acts = document.createElement('div');
    acts.className = 'card-actions';

    const editable = canEditSprite(sp);
    const cloneable = canCloneSprite(sp);

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'mini-act' + (!editable && !cloneable ? ' is-locked-act' : '');
    editBtn.title = editable
      ? 'Edit Sprite'
      : (cloneable ? `Remix Copy (by ${getSpriteCreatorLabel(sp)})` : `Locked by ${getSpriteCreatorLabel(sp)}`);
    editBtn.innerHTML = !editable && !cloneable
      ? '<svg class="px-ico" style="width:11px;height:11px" viewBox="0 0 12 12"><rect x="4" y="1" width="4" height="2"/><rect x="3" y="2" width="1" height="3"/><rect x="8" y="2" width="1" height="3"/><rect x="2" y="5" width="8" height="6"/></svg>'
      : '<svg class="px-ico" style="width:11px;height:11px" viewBox="0 0 12 12"><rect x="5" y="1" width="3" height="1"/><rect x="4" y="2" width="5" height="1"/><rect x="3" y="3" width="7" height="1"/><rect x="4" y="4" width="7" height="1"/><rect x="8" y="5" width="3" height="1"/><rect x="9" y="6" width="1" height="1"/><rect x="5" y="5" width="2" height="1"/><rect x="4" y="6" width="2" height="1"/><rect x="3" y="7" width="2" height="1"/><rect x="2" y="8" width="2" height="1"/><rect x="1" y="9" width="2" height="2"/></svg>';
    editBtn.addEventListener('click', e => {
      e.stopPropagation();
      openEditor(sp.id);
    });

    const dupBtn = document.createElement('button');
    dupBtn.type = 'button';
    dupBtn.className = 'mini-act' + (!cloneable ? ' is-locked-act' : '');
    dupBtn.title = cloneable ? 'Duplicate Sprite' : `Locked by ${getSpriteCreatorLabel(sp)}`;
    dupBtn.innerHTML = '<svg class="px-ico" style="width:11px;height:11px" viewBox="0 0 12 12"><rect x="1" y="1" width="6" height="6"/><rect x="5" y="5" width="6" height="6"/></svg>';
    dupBtn.addEventListener('click', e => {
      e.stopPropagation();
      duplicateSprite(sp.id);
    });

    const isCollected = isCollectedSprite(sp);
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'mini-act';
    delBtn.title = isCollected ? 'Remove from Collection' : 'Delete Sprite';
    const delXSvg = '<svg class="px-ico px-ico-12" style="width:11px;height:11px" viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="2" width="2" height="2"/><rect x="4" y="4" width="4" height="4"/><rect x="8" y="2" width="2" height="2"/><rect x="2" y="8" width="2" height="2"/><rect x="8" y="8" width="2" height="2"/></svg>';
    delBtn.innerHTML = delXSvg;
    delBtn.addEventListener('click', e => {
      e.stopPropagation();
      if (delBtn.dataset.armed === '1') {
        deleteSprite(sp.id);
      } else {
        delBtn.dataset.armed = '1';
        delBtn.classList.add('del-armed');
        delBtn.textContent = isCollected ? 'REM?' : 'DEL?';
        card.classList.add('confirming-del');
        setTimeout(() => {
          if (delBtn.isConnected && delBtn.dataset.armed === '1') {
            delBtn.dataset.armed = '';
            delBtn.classList.remove('del-armed');
            delBtn.innerHTML = delXSvg;
            card.classList.remove('confirming-del');
          }
        }, 2200);
      }
    });

    acts.appendChild(editBtn);
    acts.appendChild(dupBtn);
    acts.appendChild(delBtn);

    card.appendChild(thumbBox);
    card.appendChild(meta);
    card.appendChild(acts);

    card.addEventListener('click', () => {
      if (performance.now() < suppressNextCardClickUntil) return;
      if (document.activeElement && typeof document.activeElement.blur === 'function') {
        document.activeElement.blur();
      }
      if (sp.type === 'BODY') {
        const prevVis = captureCurrentCharVisual();
        if (sp.subType === 'MOTION') {
          triggerPlayerMotion(sp.id, { toggleIfActive: true });
        } else if (state.equippedBodyId === sp.id) {
          state.equippedBodyId = null;
          stopActiveMotion(true);
          triggerBodyAnim('unequip', prevVis, 'body', { sprite: sp });
          savePrefsNow({ touchPrefs: true });
          emitWorldEvent('player:body-change', { bodyId: null });
          if (state.motionBarOpen) renderMotionBar();
        } else {
          const kind = state.equippedBodyId ? 'swap' : 'equip';
          state.equippedBodyId = sp.id;
          stopActiveMotion(true);
          triggerBodyAnim(kind, prevVis, 'body', { sprite: sp });
          savePrefsNow({ touchPrefs: true });
          emitWorldEvent('player:body-change', { bodyId: sp.id });
          if (state.motionBarOpen) renderMotionBar();
        }
        updateTopUI();
        renderSidebar();
        return;
      }

      if (sp.type === 'WEARABLE') {
        const wSlot = getWearableSlot(sp);
        const prevSlotId = state.equippedWearables && state.equippedWearables[wSlot];
        const prevSlotSp = prevSlotId ? getSpriteById(prevSlotId) : null;
        const res = toggleWearableSprite(sp);
        const animKind = !res.equipped ? 'unequip' : (prevSlotSp && prevSlotSp.id !== sp.id ? 'swap' : 'equip');
        triggerGearAnim(res.slot || wSlot, animKind, {
          prevSprite: animKind === 'unequip' ? sp : (animKind === 'swap' ? prevSlotSp : null),
          nextSprite: res.equipped ? sp : null
        });
        savePrefsNow({ touchPrefs: true });
        emitWorldEvent('player:gear-change', { slot: res.slot, sprite: res.equipped ? sp : null });
        updateTopUI();
        renderSidebar();
        return;
      }

      if (sp.type === 'HOLDABLE' || isHoldableInstrument(sp)) {
        const prevHold = state.equippedHoldableId ? getSpriteById(state.equippedHoldableId) : null;
        const equipping = state.equippedHoldableId !== sp.id;
        state.equippedHoldableId = equipping ? sp.id : null;
        const animKind = !equipping ? 'unequip' : (prevHold && prevHold.id !== sp.id ? 'swap' : 'equip');
        triggerGearAnim('HOLD', animKind, {
          prevSprite: animKind === 'unequip' ? (prevHold || sp) : (animKind === 'swap' ? prevHold : null),
          nextSprite: equipping ? sp : null
        });
        savePrefsNow({ touchPrefs: true });
        updateTopUI();
        renderSidebar();
        return;
      }

      if (isDynamicCompanion(sp)) {
        const prevComp = state.equippedDynamicId ? getSpriteById(state.equippedDynamicId) : null;
        const prevCompVis = prevComp ? captureCompanionVisual(prevComp) : null;
        const equipping = state.equippedDynamicId !== sp.id;
        state.equippedDynamicId = equipping ? sp.id : null;
        runtime.companionDyn = null;
        const animKind = !equipping ? 'unequip' : (prevComp && prevComp.id !== sp.id ? 'swap' : 'equip');
        triggerGearAnim('COMPANION', animKind, {
          prevVis: animKind === 'equip' ? null : prevCompVis,
          nextSprite: equipping ? sp : null
        });
        savePrefsNow({ touchPrefs: true });
        emitWorldEvent('player:dynamic-change', { dynamicId: state.equippedDynamicId, sprite: equipping ? sp : null });
        if (state.motionBarOpen) renderMotionBar();
        updateTopUI();
        renderSidebar();
        return;
      }

      // Tile brushes can be equipped directly in PLAY or BUILD mode for instant placement
      if (state.selectedSpriteId === sp.id) {
        deselectHeldBlock(pointer.inWorld);
      } else {
        state.selectedSpriteId = sp.id;
        state.selectedStructureId = null;
        state.structureFlipX = false;
        state.selectedTilesetId = null;
        state.selectedTilesetSlot = -1;
        runtime.worldPickedSpriteId = null;
        if (isOwnedByCurrentUser(sp)) runtime.heldForeignSprite = null;
        hideDragGhost();
        setCreateBtnDropState(null, false);
        setCollectDropState(null, false);
        resetBrushOrient(0);
        if (state.mode === 'BUILD' && (state.buildTool === 'ERASE' || state.buildTool === 'SPAWN' || state.buildTool === 'CAPTURE')) {
          setBuildTool('STAMP');
        }
        syncWorldToolCursorClass();
        renderSidebar();
      }
    });

    spriteGrid.appendChild(card);
  }
}

let lastDockAnimAt = 0;

export function updateDockThumbAnimations() {
  if (state.menusHidden || animatedDockThumbs.length === 0) return;
  const nowMs = performance.now();
  if (nowMs - lastDockAnimAt < 50) return;
  lastDockAnimAt = nowMs;
  const scrollParent = spriteGrid ? spriteGrid.parentElement : null;
  const viewTop = scrollParent ? (scrollParent.scrollTop - 72) : -Infinity;
  const viewBot = scrollParent ? (scrollParent.scrollTop + scrollParent.clientHeight + 72) : Infinity;
  for (let i = 0; i < animatedDockThumbs.length; i++) {
    const entry = animatedDockThumbs[i];
    if (entry.cardEl && scrollParent) {
      const top = entry.cardEl.offsetTop;
      if (top > viewBot || (top + 96) < viewTop) continue;
    }
    const sp = getSpriteById(entry.spriteId);
    if (!sp || !sp._canvases || sp._canvases.length === 0) continue;
    if (sp.type === 'DYNAMIC') {
      drawDynamicSpriteToThumb(entry.ctx, sp, state.uiTime);
      continue;
    }
    if (sp._canvases.length <= 1) continue;
    if (sp.type === 'HARMFUL' && !isAnimatedHarmSubType(sp.subType)) continue;
    if (sp.type === 'BIG_THING' && sp.subType === 'BACK + FRONT') continue;
    const rate = (sp.type === 'BIG_THING' && sp.subType === 'TRANSFORMING') ? 0.85 : (sp.fps || 6);
    if (sp.type === 'CHANGING' && sp.subType === 'SPARKLING') {
      const sparkA = evalSparklingFadeAlpha(camera.x, camera.y, i * 3.7, rate);
      const q = Math.round(sparkA * 24);
      if (entry.lastFrame === q) continue;
      entry.lastFrame = q;
      entry.ctx.imageSmoothingEnabled = false;
      entry.ctx.clearRect(0, 0, entry.canvas.width, entry.canvas.height);
      entry.ctx.globalAlpha = 1;
      entry.ctx.drawImage(sp._canvases[0], 0, 0);
      if (sparkA > 0.01) {
        entry.ctx.globalAlpha = sparkA;
        entry.ctx.drawImage(sp._canvases[1], 0, 0);
        entry.ctx.globalAlpha = 1;
      }
      continue;
    }
    let idx;
    if (sp.type === 'BODY' && sp.subType === 'MOTION') {
      const dur = getMotionFrameDuration(sp.motionOpts);
      idx = Math.floor(state.uiTime / Math.max(0.08, dur)) % 2;
    } else if (sp.type === 'INTERACTING') {
      idx = evalInteractingAutoFrame(sp.interactOpts, state.uiTime, i * 1.7);
    } else if (sp.type === 'CHANGING' && sp.subType === 'LIVELY THING') {
      idx = evalLivelyFrameIndex(sp._canvases.length, state.uiTime, rate, i * 3.7);
    } else {
      idx = Math.floor(state.uiTime * rate) % sp._canvases.length;
    }
    if (entry.lastFrame === idx) continue;
    entry.lastFrame = idx;
    entry.ctx.imageSmoothingEnabled = false;
    entry.ctx.clearRect(0, 0, entry.canvas.width, entry.canvas.height);
    const thumbAlpha = sp.type === 'LIQUID' ? Math.max(0.15, getLiquidOpacity(sp)) : 1;
    entry.ctx.globalAlpha = thumbAlpha;
    entry.ctx.drawImage(sp._canvases[idx], 0, 0);
    if (thumbAlpha < 0.999) entry.ctx.globalAlpha = 1;
  }
}
