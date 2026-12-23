import { SFX } from '../audio.js';
import { isHoldableInstrument, WEARABLE_SLOTS } from '../constants.js';
import { pocketBar, pocketBarSlots, pocketWornStrip } from '../dom.js';
import { onWorldEvent } from '../events.js';
import { triggerGearAnim } from '../renderer.js';
import {
  getEquippedWearableSprites,
  getSpriteById,
  runtime,
  state,
  unequipWearableSprite
} from '../state.js';
import { savePrefsNow } from '../storage.js';
import { isInstrumentDockOpen } from './instrumentPlay.js';
import { renderSidebar } from './sidebar.js';
import { updateTopUI } from './topbar.js';

/* =========================================================================
   PLAY-MODE POCKET / HOTBAR & MULTI-SLOT WORN BADGES
   ========================================================================= */
const MAX_POCKET_SLOTS = 9;
const SLOT_SHORT = { BACK: 'BCK', BODY: 'BDY', FACE: 'FAC', HAT: 'HAT' };

let renderedSlots = [];
let lastPocketSig = '';

function resolveSpriteByName(name) {
  const low = String(name || '').trim().toLowerCase();
  if (!low) return null;
  for (let i = 0; i < state.sprites.length; i++) {
    const sp = state.sprites[i];
    if (sp && sp.name.toLowerCase() === low) return sp;
  }
  return null;
}

function buildHotbarEntries() {
  const entries = [];
  const usedSpriteIds = new Set();

  // 1. Gathered / Holder / Quest Pocket Items (stackable)
  if (runtime.pocketItems && runtime.pocketItems.size > 0) {
    for (const item of runtime.pocketItems.values()) {
      if (!item || item.count <= 0) continue;
      let sp = item.spriteId ? getSpriteById(item.spriteId) : resolveSpriteByName(item.name);
      if (sp) usedSpriteIds.add(sp.id);
      entries.push({
        kind: 'pocket',
        key: item.key,
        name: item.name,
        count: item.count,
        sp,
        active: runtime.activePocketKey === item.key && !state.equippedHoldableId
      });
      if (entries.length >= MAX_POCKET_SLOTS) return entries;
    }
  }

  // 2. Active Holdable first, then other Holdables & Holdable Instruments
  const holdables = [];
  for (let i = 0; i < state.sprites.length; i++) {
    const sp = state.sprites[i];
    if (!sp || usedSpriteIds.has(sp.id)) continue;
    if (sp.type === 'HOLDABLE' || isHoldableInstrument(sp)) {
      holdables.push(sp);
    }
  }
  holdables.sort((a, b) => {
    if (a.id === state.equippedHoldableId && b.id !== state.equippedHoldableId) return -1;
    if (b.id === state.equippedHoldableId && a.id !== state.equippedHoldableId) return 1;
    return (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0);
  });

  for (let i = 0; i < holdables.length && entries.length < MAX_POCKET_SLOTS; i++) {
    const sp = holdables[i];
    entries.push({
      kind: 'holdable',
      key: sp.id,
      name: sp.name,
      count: 0,
      sp,
      active: state.equippedHoldableId === sp.id
    });
  }

  return entries;
}

export function addPocketItem({ name, spriteId = null, count = 1, source = 'gather' }) {
  const cleanName = String(name || '').trim().toUpperCase().slice(0, 24);
  if (!cleanName) return;
  const key = cleanName.toLowerCase();
  const prev = runtime.pocketItems.get(key);
  const addQty = Math.max(1, parseInt(count, 10) || 1);
  if (prev) {
    prev.count += addQty;
    if (!prev.spriteId && spriteId) prev.spriteId = spriteId;
  } else {
    runtime.pocketItems.set(key, {
      key,
      name: cleanName,
      spriteId: spriteId || (resolveSpriteByName(cleanName)?.id || null),
      count: addQty,
      source
    });
  }
  runtime.playerPossessions.add(key);
  if (!runtime.activePocketKey && !state.equippedHoldableId) {
    runtime.activePocketKey = key;
  }
  renderPocketBar();
}

export function consumePocketItem(key, qty = 1) {
  const low = String(key || '').trim().toLowerCase();
  if (!low) return false;
  const entry = runtime.pocketItems.get(low);
  if (!entry) return false;
  entry.count -= Math.max(1, parseInt(qty, 10) || 1);
  if (entry.count <= 0) {
    runtime.pocketItems.delete(low);
    runtime.playerPossessions.delete(low);
    if (runtime.activePocketKey === low) runtime.activePocketKey = null;
  }
  renderPocketBar();
  return true;
}

export function activatePocketSlot(index) {
  if (state.mode !== 'PLAY') return false;
  if (index < 0 || index >= renderedSlots.length) return false;
  const slot = renderedSlots[index];
  if (!slot) return false;

  if (slot.kind === 'holdable' && slot.sp) {
    const prevHold = state.equippedHoldableId ? getSpriteById(state.equippedHoldableId) : null;
    const equipping = state.equippedHoldableId !== slot.sp.id;
    state.equippedHoldableId = equipping ? slot.sp.id : null;
    if (equipping) runtime.activePocketKey = null;
    const animKind = !equipping ? 'unequip' : (prevHold && prevHold.id !== slot.sp.id ? 'swap' : 'equip');
    triggerGearAnim('HOLD', animKind, {
      prevSprite: animKind === 'unequip' ? (prevHold || slot.sp) : (animKind === 'swap' ? prevHold : null),
      nextSprite: equipping ? slot.sp : null
    });
    savePrefsNow();
    updateTopUI();
    renderSidebar();
    renderPocketBar();
    return true;
  }

  if (slot.kind === 'pocket') {
    const selecting = runtime.activePocketKey !== slot.key || Boolean(state.equippedHoldableId);
    if (selecting) {
      if (state.equippedHoldableId) {
        const prevHold = getSpriteById(state.equippedHoldableId);
        state.equippedHoldableId = null;
        if (prevHold) triggerGearAnim('HOLD', 'unequip', { prevSprite: prevHold, silent: true });
        savePrefsNow();
        updateTopUI();
        renderSidebar();
      }
      runtime.activePocketKey = slot.key;
      SFX.playButton('soft');
    } else {
      runtime.activePocketKey = null;
      SFX.playButton('soft');
    }
    renderPocketBar();
    return true;
  }

  return false;
}

export function renderPocketBar() {
  if (!pocketBar || !pocketBarSlots) return;

  const hiddenByOverlay =
    state.mode !== 'PLAY' ||
    state.chatOpen ||
    state.motionBarOpen ||
    isInstrumentDockOpen();

  renderedSlots = buildHotbarEntries();
  const worn = getEquippedWearableSprites();
  const wornList = [];
  for (let i = 0; i < WEARABLE_SLOTS.length; i++) {
    const sk = WEARABLE_SLOTS[i];
    if (worn[sk]) wornList.push({ slot: sk, sp: worn[sk] });
  }

  if (hiddenByOverlay || (renderedSlots.length === 0 && wornList.length === 0)) {
    lastPocketSig = 'hidden';
    pocketBar.classList.remove('open');
    return;
  }

  let sig = 'open|';
  for (let i = 0; i < renderedSlots.length; i++) {
    const it = renderedSlots[i];
    sig += `${it.kind}:${it.key}:${it.name}:${it.count}:${it.active ? 1 : 0}:${it.sp ? (it.sp.updatedAt || it.sp.createdAt || 0) : 0};`;
  }
  sig += '|w:';
  for (let i = 0; i < wornList.length; i++) {
    const w = wornList[i];
    sig += `${w.slot}:${w.sp.id}:${w.sp.name}:${w.sp.updatedAt || w.sp.createdAt || 0};`;
  }
  if (sig === lastPocketSig && pocketBar.classList.contains('open')) {
    return;
  }
  lastPocketSig = sig;

  pocketBar.classList.add('open');
  pocketBarSlots.innerHTML = '';

  for (let i = 0; i < renderedSlots.length; i++) {
    const item = renderedSlots[i];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pocket-slot' + (item.active ? ' active' : '');
    const hint = item.kind === 'holdable'
      ? `${item.name} — Click or press ${i + 1} to ${item.active ? 'stow' : 'hold'}`
      : `${item.name} (x${item.count}) — Press ${i + 1} to select, Space near an NPC to give`;
    btn.dataset.tip = hint;
    btn.setAttribute('aria-label', hint);

    const keyTag = document.createElement('span');
    keyTag.className = 'pocket-slot-key';
    keyTag.textContent = String(i + 1);
    btn.appendChild(keyTag);

    if (item.sp && item.sp._canvases && item.sp._canvases[0]) {
      const c = document.createElement('canvas');
      const src = item.sp._canvases[0];
      c.width = src.width;
      c.height = src.height;
      const cCtx = c.getContext('2d');
      cCtx.imageSmoothingEnabled = false;
      cCtx.drawImage(src, 0, 0);
      btn.appendChild(c);
    } else {
      const tok = document.createElement('span');
      tok.className = 'pocket-slot-token';
      tok.textContent = item.name.slice(0, 2);
      btn.appendChild(tok);
    }

    if (item.count > 1) {
      const qty = document.createElement('span');
      qty.className = 'pocket-slot-qty';
      qty.textContent = `x${item.count}`;
      btn.appendChild(qty);
    }

    btn.addEventListener('click', () => activatePocketSlot(i));
    pocketBarSlots.appendChild(btn);
  }

  if (pocketWornStrip) {
    pocketWornStrip.innerHTML = '';
    if (wornList.length === 0) {
      pocketWornStrip.style.display = 'none';
    } else {
      pocketWornStrip.style.display = 'inline-flex';
      for (let i = 0; i < wornList.length; i++) {
        const w = wornList[i];
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = 'pocket-worn-pill';
        pill.dataset.tip = `Wearing ${w.sp.name} (${w.slot}) — Click to remove`;
        pill.setAttribute('aria-label', `Remove ${w.sp.name}`);
        if (w.sp._canvases && w.sp._canvases[0]) {
          const c = document.createElement('canvas');
          const src = w.sp._canvases[0];
          c.width = src.width;
          c.height = src.height;
          const cCtx = c.getContext('2d');
          cCtx.imageSmoothingEnabled = false;
          cCtx.drawImage(src, 0, 0);
          pill.appendChild(c);
        }
        const tag = document.createElement('span');
        tag.className = 'pocket-worn-tag';
        tag.textContent = SLOT_SHORT[w.slot] || w.slot.slice(0, 3);
        pill.appendChild(tag);
        pill.addEventListener('click', () => {
          unequipWearableSprite(w.sp.id);
          triggerGearAnim(w.slot, 'unequip', { prevSprite: w.sp });
          savePrefsNow();
          updateTopUI();
          renderSidebar();
          renderPocketBar();
        });
        pocketWornStrip.appendChild(pill);
      }
    }
  }
}

export function initPocketBarUI() {
  onWorldEvent('pocket:add', payload => {
    if (payload && payload.name) addPocketItem(payload);
  });
  onWorldEvent('pocket:consume', payload => {
    if (payload && payload.key) consumePocketItem(payload.key, payload.qty || 1);
  });
  onWorldEvent('pocket:sync', () => renderPocketBar());
  onWorldEvent('player:gear-change', () => renderPocketBar());
  onWorldEvent('player:body-change', () => renderPocketBar());
  onWorldEvent('world:changed', () => renderPocketBar());
  renderPocketBar();
}
