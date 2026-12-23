import { SFX } from '../audio.js';
import { farbackHasArt, getLiquidOpacity, getTypeDef, getWearableSlot, isAnimatedHarmSubType, isDynamicCompanion, isGearType, isHoldableInstrument, isMotionBarEligible, isSingleCelType, TILE, WEARABLE_SLOTS } from '../constants.js';
import { renderFarbackPreviewToCanvas } from '../farback.js';
import {
  dragRemixGhost,
  dragRemixName,
  dragRemixTag,
  dragRemixThumb,
  emptyState,
  filterBar,
  heldPickupBar,
  heldPickupDropBtn,
  heldPickupMeta,
  heldPickupName,
  heldPickupThumb,
  openCreateBtn,
  openCreateBtnLabel,
  showToast,
  spriteCount,
  spriteGrid,
  spriteSearchClearBtn,
  spriteSearchInput,
  wireframeResetBtn
} from '../dom.js';
import { openEditor } from '../editor/io.js';
import { canCloneSprite, canEditSprite, getRemixOriginLabel, getSpriteCreatorLabel, isOwnedByCurrentUser, isRemixSprite } from '../integrity.js';
import { closeInstrumentDock } from './instrumentPlay.js';
import { emitWorldEvent } from '../events.js';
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
import { sanitizeSprite, savePrefsNow, saveSpritesNow, saveWorldsNow, serializeSprite } from '../storage.js';
import { setBuildTool, syncWorldToolCursorClass, updateTopUI } from './topbar.js';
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

function setCreateBtnDropState(sp, hovering = false) {
  if (!openCreateBtn) return;
  openCreateBtn.classList.remove('drop-remix', 'drop-edit', 'drop-locked', 'drop-hover');
  if (!sp) {
    if (openCreateBtnLabel) openCreateBtnLabel.textContent = 'CREATE';
    return;
  }
  const owned = isOwnedByCurrentUser(sp);
  const remixable = !owned && canCloneSprite(sp);
  if (owned) {
    openCreateBtn.classList.add('drop-edit');
    if (openCreateBtnLabel) openCreateBtnLabel.textContent = 'DROP TO EDIT';
  } else if (remixable) {
    openCreateBtn.classList.add('drop-remix');
    if (openCreateBtnLabel) openCreateBtnLabel.textContent = 'DROP TO REMIX';
  } else {
    openCreateBtn.classList.add('drop-locked');
    if (openCreateBtnLabel) openCreateBtnLabel.textContent = 'LOCKED · NO REMIX';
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
  const gx = Math.min(window.innerWidth - 180, Math.max(6, clientX + 12));
  const gy = Math.min(window.innerHeight - 36, Math.max(6, clientY + 12));
  dragRemixGhost.style.transform = `translate3d(${Math.round(gx)}px, ${Math.round(gy)}px, 0)`;
}

function dropSpriteOntoCreate(sp) {
  if (!sp) return false;
  const owned = isOwnedByCurrentUser(sp);
  if (owned) {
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
  showToast(`LOCKED BY ${getSpriteCreatorLabel(sp)} — CAN PLACE, NOT REMIX`);
  return true;
}

function teardownSpriteDrag() {
  if (!activeDragToCreate) return;
  window.removeEventListener('pointermove', activeDragToCreate.moveFn, true);
  window.removeEventListener('pointerup', activeDragToCreate.upFn, true);
  window.removeEventListener('pointercancel', activeDragToCreate.upFn, true);
  activeDragToCreate = null;
  if (dragRemixGhost) dragRemixGhost.classList.remove('visible', 'is-remixable', 'is-locked');
  setCreateBtnDropState(null, false);
}

export function beginSpriteDragToCreate(sp, startX, startY, opts = null) {
  if (!sp) return;
  teardownSpriteDrag();
  const threshold = Number.isFinite(opts && opts.threshold) ? opts.threshold : 6;
  const fromCard = Boolean(opts && opts.fromCard);

  const drag = {
    sp,
    startX,
    startY,
    threshold,
    active: false,
    fromCard,
    moveFn: null,
    upFn: null
  };

  drag.moveFn = e => {
    if (!activeDragToCreate || activeDragToCreate !== drag) return;
    if (!drag.active) {
      if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < drag.threshold) return;
      drag.active = true;
      if (dragRemixGhost) {
        const owned = isOwnedByCurrentUser(sp);
        const remixable = !owned && canCloneSprite(sp);
        drawSpriteMiniThumb(dragRemixThumb, sp);
        if (dragRemixName) dragRemixName.textContent = sp.name || 'ITEM';
        if (dragRemixTag) {
          dragRemixTag.textContent = owned ? 'EDIT' : (remixable ? 'REMIX' : 'LOCKED');
        }
        dragRemixGhost.classList.toggle('is-remixable', remixable);
        dragRemixGhost.classList.toggle('is-locked', !owned && !remixable);
        dragRemixGhost.classList.add('visible');
      }
    }
    positionDragGhost(e.clientX, e.clientY);
    setCreateBtnDropState(sp, isPointOverCreateBtn(e.clientX, e.clientY));
  };

  drag.upFn = e => {
    if (!activeDragToCreate || activeDragToCreate !== drag) return;
    const wasActive = drag.active;
    const overCreate = wasActive && isPointOverCreateBtn(e.clientX, e.clientY);
    teardownSpriteDrag();
    if (wasActive) {
      if (fromCard) suppressNextCardClickUntil = performance.now() + 200;
      if (overCreate) {
        suppressCreateClickUntil = performance.now() + 250;
        dropSpriteOntoCreate(sp);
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
  const held = getActiveHeldForeignSprite();
  if (held) {
    setCreateBtnDropState(null, false);
    dropSpriteOntoCreate(held);
    return true;
  }
  return false;
}

export function syncHeldPickupBar() {
  if (!heldPickupBar) return;
  const held = getActiveHeldForeignSprite();
  if (!held) {
    heldPickupBar.classList.remove('visible', 'is-remixable', 'is-locked');
    return;
  }
  const remixable = canCloneSprite(held);
  heldPickupBar.classList.add('visible');
  heldPickupBar.classList.toggle('is-remixable', remixable);
  heldPickupBar.classList.toggle('is-locked', !remixable);
  drawSpriteMiniThumb(heldPickupThumb, held);
  if (heldPickupName) heldPickupName.textContent = held.name || 'ITEM';
  if (heldPickupMeta) {
    const by = getSpriteCreatorLabel(held);
    heldPickupMeta.textContent = remixable
      ? `BY ${by} · DRAG TO +CREATE`
      : `BY ${by} · PLACE ONLY (LOCKED)`;
  }
}

export function initSidebarUI() {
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
      const held = getActiveHeldForeignSprite();
      if (held) setCreateBtnDropState(held, true);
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
        }
      }
    }
  }
  pruneSpriteFromWorldHistory(spriteId);
  cleanupRuntimeSpriteRefs(spriteId, null);
  closeInstrumentDock(true);
  if (removedAny) invalidateBgEffectIndex();
  saveSpritesNow();
  saveWorldsNow(false);
  SFX.playDelete();
  emitWorldEvent('storage:sprite-deleted', { spriteId });
  syncRuntimeEntities(activeWorld, true);
  updateTopUI();
  renderSidebar();
}

export const animatedDockThumbs = []; // [{ canvas, ctx, spriteId, lastFrame }]

export function renderSidebar() {
  syncHeldPickupBar();
  animatedDockThumbs.length = 0;
  const rawQuery = String(state.sidebarSearch || '').trim().toUpperCase();
  const tokens = rawQuery ? rawQuery.split(/\s+/).filter(Boolean) : [];

  const matched = [];
  for (let idx = 0; idx < state.sprites.length; idx++) {
    const sp = state.sprites[idx];
    const isCharItem = isGearType(sp.type) || isDynamicCompanion(sp) || isHoldableInstrument(sp);
    if (state.sidebarFilter === 'TILES' && isCharItem) continue;
    if (state.sidebarFilter === 'BODIES' && !isCharItem) continue;
    if (tokens.length > 0) {
      const def = getTypeDef(sp.type);
      const haystack = `${sp.name} ${sp.type} ${def.label} ${sp.subType || ''} ${sp.type === 'BODY' && sp.subType === 'MOTION' ? 'MOTION' : ''} ${sp.customText || ''}`.toUpperCase();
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

  // Sort creations top-to-bottom from most recently created to oldest
  matched.sort((a, b) => {
    const ta = Number(a.sp.createdAt) || 0;
    const tb = Number(b.sp.createdAt) || 0;
    if (tb !== ta) return tb - ta;
    return b.idx - a.idx;
  });

  const filtered = matched.map(entry => entry.sp);

  spriteCount.textContent = String(filtered.length);
  if (filtered.length === 0) {
    emptyState.textContent = state.sprites.length > 0 ? 'NO MATCHING CREATIONS' : 'NO SPRITES YET';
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
    card.className = 'sprite-card' + (isSelected ? ' selected' : '') + (isEquipped ? ' equipped' : '');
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
      for (let ci = 0; ci < sp._canvases.length; ci++) {
        if (sp._canvases[ci]) tCtx.drawImage(sp._canvases[ci], 0, 0);
      }
    } else if (sp._canvases && sp._canvases[0]) {
      const thumbAlpha = sp.type === 'LIQUID' ? Math.max(0.15, getLiquidOpacity(sp)) : 1;
      if (thumbAlpha < 0.999) tCtx.globalAlpha = thumbAlpha;
      tCtx.drawImage(sp._canvases[0], 0, 0);
      if (sp.type === 'BIG_THING' && sp.subType === 'BACK + FRONT' && sp._canvases[1]) {
        tCtx.drawImage(sp._canvases[1], 0, 0);
      } else if (!isSingleCelType(sp.type, sp.subType) && sp._canvases.length > 1) {
        animatedDockThumbs.push({ canvas: thumbCanvas, ctx: tCtx, spriteId: sp.id, lastFrame: 0 });
      }
      if (thumbAlpha < 0.999) tCtx.globalAlpha = 1;
    }
    thumbBox.appendChild(thumbCanvas);
    if (sp.allowClone) {
      const cl = document.createElement('span');
      cl.className = 'clone-badge';
      cl.textContent = 'REMIX';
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
      ? 'MOTION'
      : (isDynamicCompanion(sp)
        ? (sp.subType === 'ATTACHABLE' ? 'ATTACH' : 'FOLLOW')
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
      byEl.textContent = `BY ${getSpriteCreatorLabel(sp)}`;
      byEl.title = isRemixSprite(sp)
        ? `BY ${getSpriteCreatorLabel(sp)} · ${getRemixOriginLabel(sp)}`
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

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'mini-act';
    delBtn.title = 'Delete Sprite';
    const delXSvg = '<svg class="px-ico px-ico-12" style="width:11px;height:11px" viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="2" width="2" height="2"/><rect x="4" y="4" width="4" height="4"/><rect x="8" y="2" width="2" height="2"/><rect x="2" y="8" width="2" height="2"/><rect x="8" y="8" width="2" height="2"/></svg>';
    delBtn.innerHTML = delXSvg;
    delBtn.addEventListener('click', e => {
      e.stopPropagation();
      if (delBtn.dataset.armed === '1') {
        deleteSprite(sp.id);
      } else {
        delBtn.dataset.armed = '1';
        delBtn.classList.add('del-armed');
        delBtn.textContent = 'DEL?';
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
          savePrefsNow();
          emitWorldEvent('player:body-change', { bodyId: null });
          if (state.motionBarOpen) renderMotionBar();
        } else {
          const kind = state.equippedBodyId ? 'swap' : 'equip';
          state.equippedBodyId = sp.id;
          stopActiveMotion(true);
          triggerBodyAnim(kind, prevVis, 'body', { sprite: sp });
          savePrefsNow();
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
        savePrefsNow();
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
        savePrefsNow();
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
        savePrefsNow();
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
        if (isOwnedByCurrentUser(sp)) runtime.heldForeignSprite = null;
        resetBrushOrient(0);
        if (state.mode === 'BUILD' && (state.buildTool === 'ERASE' || state.buildTool === 'SPAWN')) {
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
  for (let i = 0; i < animatedDockThumbs.length; i++) {
    const entry = animatedDockThumbs[i];
    const sp = getSpriteById(entry.spriteId);
    if (!sp || !sp._canvases || sp._canvases.length <= 1) continue;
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
    if (sp.type === 'CHANGING' && sp.subType === 'LIVELY THING') {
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
