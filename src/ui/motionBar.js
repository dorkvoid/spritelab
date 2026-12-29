import { SFX } from '../audio.js';
import {
  isDynamicCompanion,
  isMotionBarEligible,
  MOTION_BAR_SLOTS,
  sanitizeMotionOpts,
  TILE
} from '../constants.js';
import {
  isAnyModalOpen,
  motionBar,
  motionBarBodyName,
  motionBarCloseBtn,
  motionBarHint,
  motionBarSlots,
  motionPickerList,
  motionPickerPop,
  showToast,
  worldCanvas
} from '../dom.js';
import { emitWorldEvent, onWorldEvent } from '../events.js';
import { drawDynamicSpriteToThumb } from '../dynamicEngine.js';
import { spawnBurstParticles, spawnParticle } from '../fx.js';
import { getMotionEffectCanvas, getMotionPlayDuration, getMotionSpokenDuration, hasCanvasPixels, resolveMotionSoundPayload, tickMotionEmitter } from '../motionEngine.js';
import { captureCompanionVisual, captureCurrentCharVisual, triggerBodyAnim, triggerGearAnim } from '../renderer.js';
import { getSpriteById, player, runtime, state } from '../state.js';
import { savePrefsNow } from '../storage.js';
import { renderSidebar } from './sidebar.js';
import { updateTopUI } from './topbar.js';
import { clamp, getTileFxColors } from '../utils.js';

let pickerSlotIdx = -1;

/* =========================================================================
   PER-BODY MOTION BAR & ENHANCED BODY MOTION PLAYBACK
   Press Down/S while idle on ground to open, Left/Right to pick slot,
   Space/Enter or 1-8 to trigger, Up/W/Esc to exit.
   Stores eligible Body Motions & Attachable/Follows Dynamics per Body.
   ========================================================================= */
export function getActiveBodyBarKey() {
  return state.equippedBodyId || '__wireframe__';
}

export function getBodyMotionSlots(bodyKey = getActiveBodyBarKey()) {
  if (!state.bodyMotionBars || typeof state.bodyMotionBars !== 'object') {
    state.bodyMotionBars = {};
  }
  const raw = state.bodyMotionBars[bodyKey];
  const slots = new Array(MOTION_BAR_SLOTS).fill(null);
  if (Array.isArray(raw)) {
    for (let i = 0; i < Math.min(MOTION_BAR_SLOTS, raw.length); i++) {
      const id = raw[i];
      if (!id) continue;
      const sp = getSpriteById(id);
      if (isMotionBarEligible(sp)) slots[i] = id;
    }
  }
  state.bodyMotionBars[bodyKey] = slots;
  return slots;
}

export function pruneMotionBars() {
  if (!state.bodyMotionBars || typeof state.bodyMotionBars !== 'object') return;
  let changed = false;
  for (const [bKey, arr] of Object.entries(state.bodyMotionBars)) {
    if (bKey !== '__wireframe__' && !getSpriteById(bKey)) {
      delete state.bodyMotionBars[bKey];
      changed = true;
      continue;
    }
    if (!Array.isArray(arr)) {
      delete state.bodyMotionBars[bKey];
      changed = true;
      continue;
    }
    for (let i = 0; i < arr.length; i++) {
      if (arr[i] && !isMotionBarEligible(getSpriteById(arr[i]))) {
        arr[i] = null;
        changed = true;
      }
    }
  }
  if (changed && state.motionBarOpen) {
    renderMotionBar();
  }
}

export function assignMotionSlot(slotIdx, spriteId) {
  const idx = clamp(Math.floor(slotIdx), 0, MOTION_BAR_SLOTS - 1);
  const slots = getBodyMotionSlots();
  if (!spriteId) {
    slots[idx] = null;
    savePrefsNow();
    renderMotionBar();
    return true;
  }
  const sp = getSpriteById(spriteId);
  if (!isMotionBarEligible(sp)) {
    SFX.playError();
    showToast('ONLY MOTIONS & ATTACHABLE DYNAMICS FIT HERE');
    return false;
  }
  // Move cleanly if already assigned to another slot on this body
  const prevIdx = slots.indexOf(spriteId);
  if (prevIdx >= 0 && prevIdx !== idx) slots[prevIdx] = null;
  slots[idx] = spriteId;
  state.motionBarSlot = idx;
  savePrefsNow();
  SFX.playPickup();
  renderMotionBar();
  return true;
}

export function spawnMotionParticleBurstAt(kind, cx, topY, facing = 1, sp = null) {
  if (!kind || kind === 'NONE') return;
  if (!Number.isFinite(cx) || !Number.isFinite(topY)) return;
  const dir = facing < 0 ? -1 : 1;
  const fxCols = getTileFxColors(sp, '#f28c38');

  if (kind === 'HEARTS') {
    for (let i = 0; i < 4; i++) {
      spawnParticle(
        cx + (Math.random() - 0.5) * 14,
        topY - 3 - Math.random() * 6,
        (Math.random() - 0.5) * 18,
        -(20 + Math.random() * 20),
        0.78 + Math.random() * 0.32,
        i % 2 === 0 ? '#ff6b8b' : '#ff9cb5',
        2.4,
        -10,
        { noDrag: true, heart: true, highlight: '#ffe2eb' }
      );
    }
  } else if (kind === 'SPARKLES') {
    for (let i = 0; i < 7; i++) {
      const ang = (Math.PI * 2 * i) / 7 + Math.random() * 0.35;
      const spd = 20 + Math.random() * 28;
      spawnParticle(
        cx + Math.cos(ang) * 7,
        topY + TILE * 0.45 + Math.sin(ang) * 7,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd - 8,
        0.48 + Math.random() * 0.28,
        i % 2 === 0 ? '#fff2b2' : fxCols.bright,
        1.8,
        8,
        { glimmer: true }
      );
    }
  } else if (kind === 'SWEAT') {
    for (let i = 0; i < 4; i++) {
      spawnParticle(
        cx + dir * (5 + Math.random() * 4),
        topY + Math.random() * 4,
        dir * (18 + Math.random() * 20),
        -(26 + Math.random() * 20),
        0.52 + Math.random() * 0.2,
        i % 2 === 0 ? '#8ec8f6' : '#dff2ff',
        1.8,
        220
      );
    }
  } else if (kind === 'NOTES') {
    const noteCols = ['#ffd48c', '#8ec8f6', '#b8f0a8', '#ff9ec2'];
    for (let i = 0; i < 4; i++) {
      spawnParticle(
        cx + (Math.random() - 0.5) * 14,
        topY - 3 - Math.random() * 5,
        (Math.random() - 0.5) * 20,
        -(20 + Math.random() * 20),
        0.82 + Math.random() * 0.30,
        noteCols[i % noteCols.length],
        2.2,
        -8,
        { noDrag: true, note: true }
      );
    }
  } else if (kind === 'POOF') {
    spawnBurstParticles(cx, topY + TILE * 0.5, '#dfe6f2', 11, 56, '#9aa6bc');
  }
}

export function spawnMotionLaunchProjectileAt(cx, topY, facing = 1, sp = null) {
  if (!sp || !sp._canvases || !sp._canvases[0]) return;
  if (!Number.isFinite(cx) || !Number.isFinite(topY)) return;
  const dir = facing < 0 ? -1 : 1;
  if (runtime.motionFxProjectiles.length >= 12) runtime.motionFxProjectiles.shift();
  runtime.motionFxProjectiles.push({
    x: cx + dir * 8,
    y: topY + TILE * 0.42,
    vx: dir * 148,
    vy: -42,
    life: 0.95,
    maxLife: 0.95,
    canvas: sp._canvases[sp._canvases.length - 1] || sp._canvases[0],
    size: clamp(Math.round(sp.size * 0.55), 10, 18),
    rot: 0,
    omega: dir * 5.2
  });
}

export function canMotionContinueOnMove() {
  if (!state.activeMotionId) return false;
  if (runtime.activeMotion && runtime.activeMotion.id === state.activeMotionId) {
    return Boolean(runtime.activeMotion.allowMove);
  }
  const sp = getSpriteById(state.activeMotionId);
  if (!sp || sp.type !== 'BODY' || sp.subType !== 'MOTION') return false;
  return Boolean(sanitizeMotionOpts(sp.motionOpts).allowMove);
}

export function stopActiveMotion(silent = false, broadcast = true) {
  const hadActive = Boolean(state.activeMotionId || runtime.activeMotion);
  if (!hadActive) return false;
  state.activeMotionId = null;
  runtime.activeMotion = null;
  if (state.motionBarOpen) renderMotionBar();
  if (!silent) SFX.playDeselect();
  if (broadcast) {
    emitWorldEvent('mp:action', { kind: 'motion_stop' });
    emitWorldEvent('player:motion', { spriteId: null, name: '', sprite: null });
  }
  return true;
}

export function triggerPlayerMotion(spriteId, opts = null) {
  const sp = getSpriteById(spriteId);
  if (!sp || sp.type !== 'BODY' || sp.subType !== 'MOTION') return false;

  const mOpts = sanitizeMotionOpts(sp.motionOpts);
  const toggleOff = Boolean(opts && opts.toggleIfActive);
  if (toggleOff && state.activeMotionId === sp.id) {
    const prevVis = mOpts.equipAnim ? captureCurrentCharVisual() : null;
    stopActiveMotion(true, true);
    if (mOpts.equipAnim && prevVis) {
      triggerBodyAnim('unequip', prevVis, 'body', { sprite: sp, isMotion: true });
    }
    return true;
  }

  const forcedQuick = Boolean(opts && opts.forceQuick);
  const hasTwoFrames = Boolean(
    sp._canvases && sp._canvases.length >= 2 &&
    hasCanvasPixels(sp._canvases[0]) && hasCanvasPixels(sp._canvases[1])
  );
  const duration = forcedQuick
    ? getMotionSpokenDuration(mOpts, hasTwoFrames)
    : getMotionPlayDuration(mOpts, hasTwoFrames);

  const prevVis = mOpts.equipAnim ? captureCurrentCharVisual() : null;
  const emitter = { started: false, fxTick: 0 };
  state.activeMotionId = sp.id;
  runtime.activeMotion = {
    id: sp.id,
    startTime: state.simTime,
    duration,
    replacesBody: mOpts.replacesBody !== false,
    allowMove: Boolean(mOpts.allowMove),
    equipAnim: Boolean(mOpts.equipAnim),
    emitter
  };

  // Optional body equip/transform animation (OFF by default for snappy instant poses)
  if (mOpts.equipAnim && prevVis) {
    if (mOpts.replacesBody !== false) {
      triggerBodyAnim('equip', prevVis, 'body', { sprite: sp, isMotion: true });
    } else {
      SFX.playBodyEquip('equip');
    }
  }

  const cx = player.x + player.w * 0.5;
  const footY = player.y + player.h;
  const effCanvas = getMotionEffectCanvas(sp);
  if (effCanvas) {
    tickMotionEmitter(emitter, effCanvas, sp.size, mOpts, runtime.motionEffects, cx, footY, player.facing, 0, 0);
  }

  // Play optional activation sound locally (custom SOUND creation or built-in SFX) and share with same-area peers.
  // Keep single-frame world_action broadcasts compact: inline small synth/dynamic soundOpts directly,
  // while large recorded CLIP payloads fall back to the chunked avatar sprite (motionOpts.soundSnap).
  const sndPayload = resolveMotionSoundPayload(mOpts, getSpriteById);
  let inlineSoundOpts = null;
  let hasLargeCustomSound = false;
  if (sndPayload) {
    if (sndPayload.kind === 'custom' && sndPayload.soundOpts) {
      SFX.playCustomSound(sndPayload.soundOpts);
      try {
        if (JSON.stringify(sndPayload.soundOpts).length <= 24000) {
          inlineSoundOpts = sndPayload.soundOpts;
        } else {
          hasLargeCustomSound = true;
        }
      } catch (_) {
        hasLargeCustomSound = true;
      }
    } else if (sndPayload.kind === 'builtin' && sndPayload.soundName) {
      SFX.playInteractSound(sndPayload.soundName);
    }
  }

  emitWorldEvent('player:motion', { spriteId: sp.id, name: sp.name, sprite: sp });
  emitWorldEvent('mp:action', {
    kind: 'motion_fx',
    spriteId: sp.id,
    x: Math.round(cx),
    y: Math.round(footY),
    facing: player.facing,
    equipAnim: Boolean(mOpts.equipAnim),
    duration: Number.isFinite(duration) ? Math.round(duration * 100) / 100 : 0,
    ...(inlineSoundOpts ? { soundOpts: inlineSoundOpts } : {}),
    ...(hasLargeCustomSound ? { hasCustomSound: true } : {}),
    ...(sndPayload && sndPayload.kind === 'builtin' ? { soundName: sndPayload.soundName } : {})
  });
  if (state.motionBarOpen) renderMotionBar();
  return true;
}

export function stepActiveMotion(dt) {
  if (!state.activeMotionId) {
    runtime.activeMotion = null;
    return;
  }

  const sp = getSpriteById(state.activeMotionId);
  if (!sp || sp.type !== 'BODY' || sp.subType !== 'MOTION') {
    stopActiveMotion(true, true);
    return;
  }

  const mOpts = sanitizeMotionOpts(sp.motionOpts);
  if (!runtime.activeMotion || runtime.activeMotion.id !== sp.id) {
    const hasTwoFrames = Boolean(
      sp._canvases && sp._canvases.length >= 2 &&
      hasCanvasPixels(sp._canvases[0]) && hasCanvasPixels(sp._canvases[1])
    );
    runtime.activeMotion = {
      id: sp.id,
      startTime: state.simTime,
      duration: getMotionPlayDuration(mOpts, hasTwoFrames),
      replacesBody: mOpts.replacesBody !== false,
      allowMove: Boolean(mOpts.allowMove),
      equipAnim: Boolean(mOpts.equipAnim),
      emitter: { started: false, fxTick: 0 }
    };
  }

  const am = runtime.activeMotion;
  const elapsed = Math.max(0, state.simTime - am.startTime);
  if (Number.isFinite(am.duration) && elapsed >= am.duration) {
    const prevVis = am.equipAnim ? captureCurrentCharVisual() : null;
    stopActiveMotion(true, true);
    if (am.equipAnim && prevVis) {
      triggerBodyAnim('unequip', prevVis, 'body', { sprite: sp, isMotion: true });
    }
    return;
  }

  if (!am.emitter) am.emitter = { started: false, fxTick: 0 };
  const effCanvas = getMotionEffectCanvas(sp);
  if (effCanvas) {
    tickMotionEmitter(
      am.emitter,
      effCanvas,
      sp.size,
      mOpts,
      runtime.motionEffects,
      player.x + player.w * 0.5,
      player.y + player.h,
      player.facing,
      dt,
      elapsed
    );
  }
}

function closeMotionPicker() {
  pickerSlotIdx = -1;
  if (motionPickerPop) motionPickerPop.classList.remove('open');
}

function openMotionPickerForSlot(slotIdx) {
  if (!motionPickerPop || !motionPickerList) return;
  pickerSlotIdx = slotIdx;
  const eligible = state.sprites.filter(isMotionBarEligible);
  motionPickerList.innerHTML = '';

  if (eligible.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'motion-picker-empty';
    empty.textContent = 'Create a Motion or Attachable Dynamic first!';
    motionPickerList.appendChild(empty);
  } else {
    for (const sp of eligible) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn motion-picker-item';
      const c = document.createElement('canvas');
      c.width = sp.size;
      c.height = sp.size;
      const cCtx = c.getContext('2d');
      cCtx.imageSmoothingEnabled = false;
      if (sp.type === 'DYNAMIC' && sp._canvases) {
        drawDynamicSpriteToThumb(cCtx, sp, 0);
      } else if (sp._canvases && sp._canvases.length > 0) {
        const iconC = (sp.type === 'BODY' && sp.subType === 'MOTION')
          ? (sp._canvases.find(hasCanvasPixels) || sp._canvases[0])
          : sp._canvases[0];
        if (iconC) cCtx.drawImage(iconC, 0, 0);
      }
      const lbl = document.createElement('span');
      lbl.textContent = sp.name;
      btn.appendChild(c);
      btn.appendChild(lbl);
      btn.addEventListener('click', e => {
        e.stopPropagation();
        assignMotionSlot(slotIdx, sp.id);
        closeMotionPicker();
      });
      motionPickerList.appendChild(btn);
    }
  }

  motionPickerPop.classList.add('open');
}

export function renderMotionBar() {
  if (!motionBar || !motionBarSlots) return;
  const bodySp = state.equippedBodyId ? getSpriteById(state.equippedBodyId) : null;
  if (motionBarBodyName) {
    motionBarBodyName.textContent = bodySp ? bodySp.name : 'WIREFRAME';
  }

  const slots = getBodyMotionSlots();
  if (motionBarHint) {
    const selIdx = clamp(state.motionBarSlot || 0, 0, MOTION_BAR_SLOTS - 1);
    const selSp = slots[selIdx] ? getSpriteById(slots[selIdx]) : null;
    if (selSp) {
      const activeTag = (state.activeMotionId === selSp.id || state.equippedDynamicId === selSp.id) ? ' · ON' : '';
      motionBarHint.textContent = `${selIdx + 1}. ${selSp.name}${activeTag} · SPACE USE`;
    } else {
      motionBarHint.textContent = 'A/D PICK · SPACE USE · S/ESC CLOSE';
    }
  }
  motionBarSlots.innerHTML = '';

  for (let i = 0; i < MOTION_BAR_SLOTS; i++) {
    const sid = slots[i];
    const sp = sid ? getSpriteById(sid) : null;
    const isSel = state.motionBarSlot === i;
    const isActive = Boolean(sp && (state.activeMotionId === sp.id || state.equippedDynamicId === sp.id));

    const slot = document.createElement('div');
    slot.className = 'motion-slot'
      + (isSel ? ' selected' : '')
      + (isActive ? ' active' : '')
      + (sp ? ' filled' : ' empty');
    slot.dataset.slot = String(i);
    slot.title = sp
      ? `${sp.name} (Click or Space to play)`
      : `Empty slot ${i + 1} (Click or drop a Motion here)`;

    const num = document.createElement('span');
    num.className = 'motion-slot-num';
    num.textContent = String(i + 1);
    slot.appendChild(num);

    if (sp) {
      const c = document.createElement('canvas');
      c.width = sp.size;
      c.height = sp.size;
      c.className = 'px-art';
      const cCtx = c.getContext('2d');
      cCtx.imageSmoothingEnabled = false;
      if (sp.type === 'DYNAMIC' && sp._canvases) {
        drawDynamicSpriteToThumb(cCtx, sp, 0);
      } else if (sp._canvases && sp._canvases.length > 0) {
        const iconC = (sp.type === 'BODY' && sp.subType === 'MOTION')
          ? (sp._canvases.find(hasCanvasPixels) || sp._canvases[0])
          : sp._canvases[0];
        if (iconC) cCtx.drawImage(iconC, 0, 0);
      }
      slot.appendChild(c);

      const clr = document.createElement('button');
      clr.type = 'button';
      clr.className = 'motion-slot-clear';
      clr.setAttribute('aria-label', 'Remove from slot');
      clr.innerHTML = '<svg class="px-ico px-ico-12" style="width:10px;height:10px" viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="2" width="2" height="2"/><rect x="4" y="4" width="4" height="4"/><rect x="8" y="2" width="2" height="2"/><rect x="2" y="8" width="2" height="2"/><rect x="8" y="8" width="2" height="2"/></svg>';
      clr.title = 'Remove from slot';
      clr.addEventListener('click', e => {
        e.stopPropagation();
        assignMotionSlot(i, null);
      });
      slot.appendChild(clr);
    } else {
      const plus = document.createElement('span');
      plus.className = 'motion-slot-plus';
      plus.innerHTML = '<svg class="px-ico px-ico-12" viewBox="0 0 12 12" aria-hidden="true"><rect x="5" y="2" width="2" height="8"/><rect x="2" y="5" width="8" height="2"/></svg>';
      slot.appendChild(plus);
    }

    slot.addEventListener('click', e => {
      e.stopPropagation();
      state.motionBarSlot = i;
      if (sp) {
        closeMotionPicker();
        triggerSlotSprite(sp);
      } else {
        renderMotionBar();
        openMotionPickerForSlot(i);
      }
    });

    slot.addEventListener('dragover', e => {
      e.preventDefault();
      slot.classList.add('drag-over');
    });
    slot.addEventListener('dragleave', () => {
      slot.classList.remove('drag-over');
    });
    slot.addEventListener('drop', e => {
      e.preventDefault();
      slot.classList.remove('drag-over');
      const droppedId = e.dataTransfer ? e.dataTransfer.getData('text/spritelab-id') : '';
      if (droppedId) {
        closeMotionPicker();
        assignMotionSlot(i, droppedId);
      }
    });

    motionBarSlots.appendChild(slot);
  }
}

function triggerSlotSprite(sp) {
  if (!sp) return false;
  if (sp.type === 'BODY' && sp.subType === 'MOTION') {
    const ok = triggerPlayerMotion(sp.id, { toggleIfActive: true });
    closeMotionBar(true);
    return ok;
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
    updateTopUI();
    renderSidebar();
    closeMotionBar(true);
    return true;
  }
  return false;
}

export function openMotionBar() {
  if (!motionBar) return false;
  if (state.mode !== 'PLAY' || isAnyModalOpen() || player.dead) return false;
  state.motionBarOpen = true;
  closeMotionPicker();
  renderMotionBar();
  motionBar.classList.add('open');
  emitWorldEvent('pocket:sync');
  SFX.playMotionBar(true);
  return true;
}

export function closeMotionBar(silent = false) {
  closeMotionPicker();
  if (!motionBar) return false;
  const wasOpen = Boolean(state.motionBarOpen || motionBar.classList.contains('open'));
  state.motionBarOpen = false;
  motionBar.classList.remove('open');
  if (wasOpen) emitWorldEvent('pocket:sync');
  if (wasOpen && !silent) SFX.playMotionBar(false);
  return wasOpen;
}

export function navigateMotionBar(delta) {
  if (!state.motionBarOpen) return;
  closeMotionPicker();
  state.motionBarSlot = (state.motionBarSlot + delta + MOTION_BAR_SLOTS) % MOTION_BAR_SLOTS;
  SFX.playButton('soft');
  renderMotionBar();
}

export function triggerSelectedMotionSlot(explicitIdx = null) {
  const idx = explicitIdx !== null
    ? clamp(Math.floor(explicitIdx), 0, MOTION_BAR_SLOTS - 1)
    : clamp(state.motionBarSlot || 0, 0, MOTION_BAR_SLOTS - 1);
  state.motionBarSlot = idx;
  const slots = getBodyMotionSlots();
  const sid = slots[idx];
  const sp = sid ? getSpriteById(sid) : null;
  if (!sp) {
    renderMotionBar();
    openMotionPickerForSlot(idx);
    return false;
  }
  return triggerSlotSprite(sp);
}

function matchSpokenMotion(normalizedText) {
  if (!normalizedText) return null;
  const checkSprite = sp => {
    if (!sp || sp.type !== 'BODY' || sp.subType !== 'MOTION') return false;
    const mOpts = sanitizeMotionOpts(sp.motionOpts);
    if (!mOpts.spoken) return false;
    const rawKeywords = (mOpts.keywords || '').trim();
    const words = rawKeywords
      ? rawKeywords.toLowerCase().split(',').map(w => w.trim()).filter(Boolean)
      : [String(sp.name || '').toLowerCase().trim()].filter(Boolean);
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      if (!w) continue;
      if (normalizedText === w) return true;
      const escaped = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const isAlphaNum = /^[a-z0-9]/.test(w) && /[a-z0-9]$/.test(w);
      if (isAlphaNum) {
        if (new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i').test(normalizedText)) {
          return true;
        }
      } else if (new RegExp(`(^|\\s)${escaped}(\\s|$)`, 'i').test(normalizedText)) {
        return true;
      }
    }
    return false;
  };

  // Prioritize motions equipped on the active Body's Motion Bar
  const slots = getBodyMotionSlots();
  for (let i = 0; i < slots.length; i++) {
    const sp = slots[i] ? getSpriteById(slots[i]) : null;
    if (checkSprite(sp)) return sp;
  }
  // Fall back to any saved Spoken Motion
  for (let i = 0; i < state.sprites.length; i++) {
    if (checkSprite(state.sprites[i])) return state.sprites[i];
  }
  return null;
}

export function initMotionBarUI() {
  if (motionBarCloseBtn) {
    motionBarCloseBtn.addEventListener('click', e => {
      e.stopPropagation();
      closeMotionBar();
    });
  }

  document.addEventListener('pointerdown', e => {
    if (!motionBar) return;
    if (pickerSlotIdx >= 0 && motionPickerPop && !motionPickerPop.contains(e.target) && !motionBar.contains(e.target)) {
      closeMotionPicker();
      return;
    }
    if (state.motionBarOpen && worldCanvas && e.target === worldCanvas && !motionBar.contains(e.target)) {
      closeMotionBar(false);
    }
  });

  // Automatically trigger Spoken Motions when player chats matching keywords
  onWorldEvent('player:say', payload => {
    if (!payload || !payload.normalized || state.mode !== 'PLAY' || player.dead) return;
    const hit = matchSpokenMotion(payload.normalized);
    if (hit) {
      triggerPlayerMotion(hit.id, { forceQuick: true, quietToast: true });
    }
  });
}
