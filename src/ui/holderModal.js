import { SFX } from '../audio.js';
import {
  defaultHolderOpts,
  getTypeDef,
  getWearableSlot,
  HOLDER_PAGE_SIZE,
  isDynamicCompanion,
  isGearType,
  isHoldableInstrument
} from '../constants.js';
import {
  closeHolderBtn,
  closeHolderX,
  holderEditBtn,
  holderModal,
  holderModalGrid,
  holderModalTitle,
  holderNextPageBtn,
  holderPageBadge,
  holderPrevPageBtn,
  holderSubtypeBadge,
  showToast
} from '../dom.js';
import { openEditor } from '../editor/io.js';
import { emitWorldEvent, onWorldEvent } from '../events.js';
import { canCloneSprite, canEditSprite, getSpriteCreatorLabel, isOwnedByCurrentUser } from '../integrity.js';
import { captureCompanionVisual, captureCurrentCharVisual, triggerBodyAnim, triggerGearAnim } from '../renderer.js';
import {
  getSpriteById,
  isWearableEquipped,
  rebuildSpriteIndex,
  runtime,
  state,
  toggleWearableSprite
} from '../state.js';
import { sanitizeSprite, savePrefsNow, saveSpritesNow, serializeSprite } from '../storage.js';
import { openViewable, showDialogue } from '../world.js';
import { renderSidebar } from './sidebar.js';
import { updateTopUI } from './topbar.js';

/* =========================================================================
   INTERACTIVE HOLDER SHOWCASE / SHELF / CHEST / BOOK MODAL
   ========================================================================= */
let activeHolderId = null;
let currentPage = 1;
let lockedSinglePage = false;

function getActiveHolderSprite() {
  if (!activeHolderId) return null;
  const sp = getSpriteById(activeHolderId);
  return (sp && sp.type === 'HOLDER') ? sp : null;
}

function getHolderItems(holderSp) {
  const opts = (holderSp && holderSp.holderOpts) || defaultHolderOpts();
  const ids = Array.isArray(opts.items) ? opts.items : [];
  const out = [];
  for (let i = 0; i < ids.length; i++) {
    const sp = getSpriteById(ids[i]);
    if (sp) out.push(sp);
  }
  return out;
}

function getActionMeta(itemSp, allowTake) {
  if (!itemSp) return null;
  if (itemSp.type === 'VIEWABLE') return { label: 'VIEW', kind: 'view', active: false };
  if (itemSp.type === 'TEXTUAL') return { label: 'READ', kind: 'read', active: false };
  if (itemSp.type === 'SOUND') return { label: 'PLAY', kind: 'sound', active: false };
  if (itemSp.type === 'MUSIC') {
    const playing = SFX.isCustomMusicPlaying() && SFX.getCustomMusicId() === '__holder_' + itemSp.id;
    return { label: playing ? 'STOP' : 'PLAY', kind: 'music', active: playing };
  }
  if (!allowTake) return null;

  if (itemSp.type === 'WEARABLE') {
    const worn = isWearableEquipped(itemSp.id);
    return { label: worn ? 'REMOVE' : 'WEAR', kind: 'wear', active: worn };
  }
  if (itemSp.type === 'HOLDABLE' || isHoldableInstrument(itemSp)) {
    const held = state.equippedHoldableId === itemSp.id;
    return { label: held ? 'STOW' : 'HOLD', kind: 'hold', active: held };
  }
  if (itemSp.type === 'BODY' && itemSp.subType !== 'MOTION') {
    const embodied = state.equippedBodyId === itemSp.id;
    return { label: embodied ? 'REMOVE' : 'EMBODY', kind: 'body', active: embodied };
  }
  if (isDynamicCompanion(itemSp)) {
    const active = state.equippedDynamicId === itemSp.id;
    return { label: active ? 'REMOVE' : 'EQUIP', kind: 'dyn', active };
  }
  return { label: 'TAKE', kind: 'pocket', active: false };
}

function runItemAction(itemSp, action) {
  if (!itemSp || !action) return;
  if (action.kind === 'view') {
    closeHolderModal();
    openViewable(itemSp);
    return;
  }
  if (action.kind === 'read') {
    closeHolderModal();
    showDialogue(itemSp.name, itemSp.customText || itemSp.name);
    return;
  }
  if (action.kind === 'sound') {
    if (itemSp.soundOpts) {
      SFX.playCustomSound(itemSp.soundOpts);
      emitWorldEvent('mp:action', { kind: 'holder_sound', soundOpts: itemSp.soundOpts });
    }
    return;
  }
  if (action.kind === 'music') {
    const trackKey = '__holder_' + itemSp.id;
    if (SFX.isCustomMusicPlaying() && SFX.getCustomMusicId() === trackKey) {
      SFX.stopCustomMusic();
      emitWorldEvent('mp:action', { kind: 'holder_music', trackKey, playing: false });
    } else if (itemSp.musicOpts) {
      SFX.startCustomMusic(itemSp.musicOpts, trackKey);
      emitWorldEvent('mp:action', { kind: 'holder_music', trackKey, playing: true, musicOpts: itemSp.musicOpts });
    }
    renderHolderModal();
    return;
  }
  if (action.kind === 'wear') {
    const wSlot = getWearableSlot(itemSp);
    const prevSlotId = state.equippedWearables && state.equippedWearables[wSlot];
    const prevSlotSp = prevSlotId ? getSpriteById(prevSlotId) : null;
    const res = toggleWearableSprite(itemSp);
    const animKind = !res.equipped ? 'unequip' : (prevSlotSp && prevSlotSp.id !== itemSp.id ? 'swap' : 'equip');
    triggerGearAnim(res.slot || wSlot, animKind, {
      prevSprite: animKind === 'unequip' ? itemSp : (animKind === 'swap' ? prevSlotSp : null),
      nextSprite: res.equipped ? itemSp : null
    });
    savePrefsNow();
    emitWorldEvent('player:gear-change', { slot: res.slot, sprite: res.equipped ? itemSp : null });
    updateTopUI();
    renderSidebar();
    renderHolderModal();
    return;
  }
  if (action.kind === 'hold') {
    const prevHold = state.equippedHoldableId ? getSpriteById(state.equippedHoldableId) : null;
    const equipping = state.equippedHoldableId !== itemSp.id;
    state.equippedHoldableId = equipping ? itemSp.id : null;
    const animKind = !equipping ? 'unequip' : (prevHold && prevHold.id !== itemSp.id ? 'swap' : 'equip');
    triggerGearAnim('HOLD', animKind, {
      prevSprite: animKind === 'unequip' ? (prevHold || itemSp) : (animKind === 'swap' ? prevHold : null),
      nextSprite: equipping ? itemSp : null
    });
    savePrefsNow();
    emitWorldEvent('player:gear-change', { slot: 'HOLD', sprite: equipping ? itemSp : null });
    updateTopUI();
    renderSidebar();
    renderHolderModal();
    return;
  }
  if (action.kind === 'body') {
    const prevVis = captureCurrentCharVisual();
    const equipping = state.equippedBodyId !== itemSp.id;
    const kind = !equipping ? 'unequip' : (state.equippedBodyId ? 'swap' : 'equip');
    state.equippedBodyId = equipping ? itemSp.id : null;
    triggerBodyAnim(kind, prevVis, 'body', { sprite: itemSp });
    savePrefsNow();
    emitWorldEvent('player:body-change', { bodyId: state.equippedBodyId });
    updateTopUI();
    renderSidebar();
    renderHolderModal();
    return;
  }
  if (action.kind === 'dyn') {
    const prevComp = state.equippedDynamicId ? getSpriteById(state.equippedDynamicId) : null;
    const prevCompVis = prevComp ? captureCompanionVisual(prevComp) : null;
    const equipping = state.equippedDynamicId !== itemSp.id;
    state.equippedDynamicId = equipping ? itemSp.id : null;
    runtime.companionDyn = null;
    const animKind = !equipping ? 'unequip' : (prevComp && prevComp.id !== itemSp.id ? 'swap' : 'equip');
    triggerGearAnim('COMPANION', animKind, {
      prevVis: animKind === 'equip' ? null : prevCompVis,
      nextSprite: equipping ? itemSp : null
    });
    savePrefsNow();
    emitWorldEvent('player:dynamic-change', { dynamicId: state.equippedDynamicId, sprite: equipping ? itemSp : null });
    updateTopUI();
    renderSidebar();
    renderHolderModal();
    return;
  }
  if (action.kind === 'pocket') {
    SFX.playPickup();
    emitWorldEvent('pocket:add', { name: itemSp.name, spriteId: itemSp.id, count: 1, source: 'holder' });
  }
}

export function renderHolderModal() {
  const holderSp = getActiveHolderSprite();
  if (!holderSp || !holderModalGrid) return;

  const opts = holderSp.holderOpts || defaultHolderOpts();
  const items = getHolderItems(holderSp);
  const totalPages = Math.max(1, Math.ceil(items.length / HOLDER_PAGE_SIZE));
  currentPage = Math.max(1, Math.min(totalPages, currentPage));

  if (holderModalTitle) {
    const customTitle = String(holderSp.customText || '').replace(/\r?\n/g, ' ').trim();
    holderModalTitle.textContent = (customTitle || holderSp.name || 'HOLDER').toUpperCase().slice(0, 32);
  }
  if (holderSubtypeBadge) {
    holderSubtypeBadge.textContent = holderSp.subType || 'DISPLAY';
  }
  if (holderPageBadge) {
    holderPageBadge.textContent = `PAGE ${currentPage} / ${totalPages}`;
  }
  if (holderPrevPageBtn) {
    holderPrevPageBtn.disabled = lockedSinglePage || currentPage <= 1;
    holderPrevPageBtn.style.opacity = holderPrevPageBtn.disabled ? '0.4' : '1';
  }
  if (holderNextPageBtn) {
    holderNextPageBtn.disabled = lockedSinglePage || currentPage >= totalPages;
    holderNextPageBtn.style.opacity = holderNextPageBtn.disabled ? '0.4' : '1';
  }
  if (holderEditBtn) {
    holderEditBtn.style.display = canEditSprite(holderSp) ? '' : 'none';
  }

  holderModalGrid.innerHTML = '';
  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'holder-empty';
    const msg = document.createElement('div');
    msg.textContent = 'THIS HOLDER IS EMPTY.';
    const sub = document.createElement('div');
    sub.className = 'lbl';
    sub.textContent = 'CLICK "EDIT ITEMS" BELOW TO LOAD HATS, TOOLS, ARTWORKS, OR COLLECTIBLES.';
    empty.appendChild(msg);
    empty.appendChild(sub);
    holderModalGrid.appendChild(empty);
    return;
  }

  const start = (currentPage - 1) * HOLDER_PAGE_SIZE;
  const pageItems = items.slice(start, start + HOLDER_PAGE_SIZE);

  for (let i = 0; i < pageItems.length; i++) {
    const sp = pageItems[i];
    const action = getActionMeta(sp, opts.allowTake !== false);
    const card = document.createElement('div');
    card.className = 'holder-card' + (action && action.active ? ' equipped' : '');

    const stage = document.createElement('div');
    stage.className = 'holder-card-stage';
    const c = document.createElement('canvas');
    const srcCanvas = sp._canvases && sp._canvases[0];
    c.width = srcCanvas ? srcCanvas.width : (sp.size || 19);
    c.height = srcCanvas ? srcCanvas.height : (sp.size || 19);
    const cCtx = c.getContext('2d');
    cCtx.imageSmoothingEnabled = false;
    if (srcCanvas) cCtx.drawImage(srcCanvas, 0, 0);
    stage.appendChild(c);

    const nameEl = document.createElement('div');
    nameEl.className = 'holder-card-name';
    nameEl.textContent = sp.name;
    nameEl.title = sp.name;

    const def = getTypeDef(sp.type);
    const typeEl = document.createElement('div');
    typeEl.className = 'holder-card-type';
    typeEl.textContent = sp.subType && sp.subType !== sp.type ? `${def.label} · ${sp.subType}` : def.label;

    card.appendChild(stage);
    card.appendChild(nameEl);
    card.appendChild(typeEl);

    const foreign = !isOwnedByCurrentUser(sp);
    if (foreign) {
      const creditEl = document.createElement('div');
      creditEl.className = 'holder-card-credit' + (sp.allowClone ? ' cloneable' : '');
      creditEl.textContent = `BY ${getSpriteCreatorLabel(sp)} · ${sp.allowClone ? 'REMIXABLE' : 'LOCKED'}`;
      card.appendChild(creditEl);
    }

    if (action) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn holder-card-act' + (action.active ? ' active' : ' primary');
      btn.textContent = action.label;
      btn.addEventListener('click', () => runItemAction(sp, action));
      card.appendChild(btn);
    }

    if (foreign && !isGearType(sp.type) && !isDynamicCompanion(sp)) {
      const pickBtn = document.createElement('button');
      pickBtn.type = 'button';
      pickBtn.className = 'btn holder-card-act';
      pickBtn.textContent = 'PICK UP';
      pickBtn.addEventListener('click', () => {
        const serialized = serializeSprite(sp);
        const creatorLabel = getSpriteCreatorLabel(sp);
        const heldCopy = sanitizeSprite({
          ...serialized,
          id: sp.id,
          creatorId: sp.creatorId || '',
          creatorName: sp.creatorName || creatorLabel,
          originId: sp.originId || undefined,
          originName: sp.originName || undefined,
          originCreatorId: sp.originCreatorId || undefined,
          originCreatorName: sp.originCreatorName || undefined,
          allowClone: Boolean(sp.allowClone)
        });
        if (!heldCopy) return;
        heldCopy._remoteLocked = !heldCopy.allowClone;
        runtime.heldForeignSprite = heldCopy;
        state.selectedSpriteId = heldCopy.id;
        closeHolderModal();
        renderSidebar();
        SFX.playPickup();
        showToast(
          heldCopy.allowClone
            ? `PICKED UP ${sp.name} · DRAG TO +CREATE TO REMIX`
            : `PICKED UP ${sp.name} · BY ${creatorLabel}`
        );
      });
      card.appendChild(pickBtn);
    }

    holderModalGrid.appendChild(card);
  }
}

export function isHolderModalOpen() {
  return Boolean(holderModal && holderModal.classList.contains('open'));
}

export function openHolderModal(holderSp, page = 1, onlyPage = false) {
  if (!holderModal || !holderSp || holderSp.type !== 'HOLDER') return false;
  activeHolderId = holderSp.id;
  currentPage = Math.max(1, parseInt(page, 10) || 1);
  lockedSinglePage = Boolean(onlyPage);
  renderHolderModal();
  holderModal.classList.add('open');
  SFX.playMenuSwipe(false);
  return true;
}

export function closeHolderModal() {
  if (!holderModal || !holderModal.classList.contains('open')) return false;
  holderModal.classList.remove('open');
  const curId = SFX.getCustomMusicId();
  if (curId && curId.startsWith('__holder_')) SFX.stopCustomMusic();
  activeHolderId = null;
  lockedSinglePage = false;
  return true;
}

export function stepHolderModalPage(delta) {
  if (!isHolderModalOpen() || lockedSinglePage) return;
  const holderSp = getActiveHolderSprite();
  if (!holderSp) return;
  const totalPages = Math.max(1, Math.ceil(getHolderItems(holderSp).length / HOLDER_PAGE_SIZE));
  const next = Math.max(1, Math.min(totalPages, currentPage + delta));
  if (next !== currentPage) {
    currentPage = next;
    renderHolderModal();
  }
}

export function initHolderModalUI() {
  onWorldEvent('holder:open', payload => {
    if (payload && payload.sprite) {
      openHolderModal(payload.sprite, payload.page || 1, Boolean(payload.onlyPage));
    }
  });

  if (closeHolderX) closeHolderX.addEventListener('click', closeHolderModal);
  if (closeHolderBtn) closeHolderBtn.addEventListener('click', closeHolderModal);
  if (holderModal) {
    holderModal.addEventListener('click', e => {
      if (e.target === holderModal) closeHolderModal();
    });
  }
  if (holderPrevPageBtn) holderPrevPageBtn.addEventListener('click', () => stepHolderModalPage(-1));
  if (holderNextPageBtn) holderNextPageBtn.addEventListener('click', () => stepHolderModalPage(1));
  if (holderEditBtn) {
    holderEditBtn.addEventListener('click', () => {
      const id = activeHolderId;
      closeHolderModal();
      if (id) openEditor(id);
    });
  }
}
