import { SFX } from '../audio.js';
import {
  isDynamicCompanion,
  isMotionBarEligible,
  sanitizeMotionBarIds,
  sanitizeMotionOpts,
  TILE
} from '../constants.js';
import {
  isAnyModalOpen,
  motionBar,
  motionBarBodyName,
  motionBarCloseBtn,
  motionBarHint,
  motionBarScrollLeft,
  motionBarScrollRight,
  motionBarSlots,
  motionPickerCloseBtn,
  motionPickerList,
  motionPickerNewBtn,
  motionPickerPop,
  showToast,
  worldCanvas
} from '../dom.js';
import { openEditor } from '../editor/io.js';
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

let pickerOpen = false;
let hoverPreviewTimer = null;
let dragSlotFromIdx = -1;

/* =========================================================================
   PER-BODY MOTION BAR & ENHANCED BODY MOTION PLAYBACK (UNLIMITED SLOTS)
   Press Down/S while idle on ground to open, Left/Right to pick slot,
   Space/Enter or 1-9 to trigger, Ctrl+Click or × to remove, Up/W/Esc to close.
   Stores unlimited eligible Body Motions & Attachable/Follows Dynamics per Body.
   ========================================================================= */
export function getActiveBodyBarKey() {
  return state.equippedBodyId || '__wireframe__';
}

export function getBodyMotionSlots(bodyKey = getActiveBodyBarKey()) {
  if (!state.bodyMotionBars || typeof state.bodyMotionBars !== 'object') {
    state.bodyMotionBars = {};
  }
  const clean = sanitizeMotionBarIds(
    state.bodyMotionBars[bodyKey],
    id => isMotionBarEligible(getSpriteById(id))
  );
  state.bodyMotionBars[bodyKey] = clean;
  return clean;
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
    const cleaned = sanitizeMotionBarIds(arr, id => isMotionBarEligible(getSpriteById(id)));
    if (cleaned.length !== arr.length) {
      if (cleaned.length > 0) state.bodyMotionBars[bKey] = cleaned;
      else delete state.bodyMotionBars[bKey];
      changed = true;
    }
  }
  if (changed && state.motionBarOpen) {
    renderMotionBar();
  }
}

export function addMotionToBar(spriteId, insertIdx = -1, opts = null) {
  const silent = Boolean(opts && opts.silent);
  const sp = getSpriteById(spriteId);
  if (!isMotionBarEligible(sp)) {
    if (!silent) {
      SFX.playError();
      showToast('ONLY MOTIONS & ATTACHABLE DYNAMICS FIT HERE');
    }
    return false;
  }
  const slots = getBodyMotionSlots();
  const prevIdx = slots.indexOf(spriteId);
  let targetIdx = (Number.isInteger(insertIdx) && insertIdx >= 0 && insertIdx <= slots.length)
    ? insertIdx
    : slots.length;
  if (prevIdx >= 0) {
    slots.splice(prevIdx, 1);
    if (targetIdx > prevIdx) targetIdx = Math.max(0, targetIdx - 1);
  }
  targetIdx = clamp(targetIdx, 0, slots.length);
  slots.splice(targetIdx, 0, spriteId);
  state.motionBarSlot = targetIdx;
  savePrefsNow();
  if (!silent) SFX.playPickup();
  if (state.motionBarOpen) renderMotionBar(true);
  if (pickerOpen) renderMotionPickerList();
  return true;
}

export function removeSelectedMotionSlot() {
  if (!state.motionBarOpen) return false;
  const slots = getBodyMotionSlots();
  const idx = Math.floor(state.motionBarSlot || 0);
  if (idx < 0 || idx >= slots.length) return false;
  return removeMotionFromBar(idx);
}

export function removeMotionFromBar(slotIdx) {
  const slots = getBodyMotionSlots();
  const idx = Math.floor(slotIdx);
  if (idx < 0 || idx >= slots.length) return false;
  slots.splice(idx, 1);
  state.motionBarSlot = clamp(state.motionBarSlot || 0, 0, slots.length);
  savePrefsNow();
  SFX.playDeselect();
  renderMotionBar();
  if (pickerOpen) renderMotionPickerList();
  return true;
}

export function reorderMotionSlot(fromIdx, toIdx) {
  const slots = getBodyMotionSlots();
  const from = Math.floor(fromIdx);
  const to = clamp(Math.floor(toIdx), 0, Math.max(0, slots.length - 1));
  if (from < 0 || from >= slots.length || from === to) return false;
  const [moved] = slots.splice(from, 1);
  slots.splice(to, 0, moved);
  state.motionBarSlot = to;
  savePrefsNow();
  SFX.playButton('soft');
  renderMotionBar(true);
  return true;
}

export function assignMotionSlot(slotIdx, spriteId) {
  if (!spriteId) return removeMotionFromBar(slotIdx);
  return addMotionToBar(spriteId, Number.isInteger(slotIdx) ? slotIdx : -1);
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

function stopHoverPreview() {
  if (hoverPreviewTimer) {
    clearInterval(hoverPreviewTimer);
    hoverPreviewTimer = null;
  }
}

function drawMotionSpriteFrame(canvas, sp, frameIdx = 0) {
  if (!canvas || !sp) return;
  const cCtx = canvas.getContext('2d');
  if (!cCtx) return;
  cCtx.setTransform(1, 0, 0, 1, 0, 0);
  cCtx.imageSmoothingEnabled = false;
  cCtx.clearRect(0, 0, canvas.width, canvas.height);
  if (sp.type === 'DYNAMIC' && sp._canvases) {
    drawDynamicSpriteToThumb(cCtx, sp, frameIdx);
  } else if (sp._canvases && sp._canvases.length > 0) {
    if (sp.type === 'BODY' && sp.subType === 'MOTION') {
      const f0 = sp._canvases[0] && hasCanvasPixels(sp._canvases[0]) ? sp._canvases[0] : null;
      const f1 = sp._canvases[1] && hasCanvasPixels(sp._canvases[1]) ? sp._canvases[1] : null;
      const iconC = (frameIdx & 1) && f1 ? f1 : (f0 || f1 || sp._canvases[0]);
      if (iconC) cCtx.drawImage(iconC, 0, 0);
    } else {
      const iconC = sp._canvases[frameIdx % sp._canvases.length] || sp._canvases[0];
      if (iconC) cCtx.drawImage(iconC, 0, 0);
    }
  }
}

export function isMotionPickerOpen() {
  return Boolean(pickerOpen && motionPickerPop && motionPickerPop.classList.contains('open'));
}

export function closeMotionPicker() {
  const wasOpen = pickerOpen;
  pickerOpen = false;
  if (motionPickerPop) motionPickerPop.classList.remove('open');
  return wasOpen;
}

function renderMotionPickerList() {
  if (!motionPickerList) return;
  const eligible = state.sprites.filter(isMotionBarEligible);
  const currentIds = new Set(getBodyMotionSlots());
  motionPickerList.innerHTML = '';

  if (eligible.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'motion-picker-empty';
    empty.style.display = 'flex';
    empty.style.alignItems = 'center';
    empty.style.justifyContent = 'space-between';
    empty.style.gap = '10px';
    const msg = document.createElement('span');
    msg.textContent = 'No motions yet.';
    const makeBtn = document.createElement('button');
    makeBtn.type = 'button';
    makeBtn.className = 'btn primary';
    makeBtn.style.height = '26px';
    makeBtn.style.padding = '0 10px';
    makeBtn.textContent = '+ Create Motion';
    makeBtn.addEventListener('click', e => {
      e.stopPropagation();
      SFX.playButton('soft');
      closeMotionBar(true);
      openEditor(null, { initialType: 'BODY', initialSubType: 'MOTION' });
    });
    empty.appendChild(msg);
    empty.appendChild(makeBtn);
    motionPickerList.appendChild(empty);
    return;
  }

  for (let i = 0; i < eligible.length; i++) {
    const sp = eligible[i];
    const isAdded = currentIds.has(sp.id);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn motion-picker-item' + (isAdded ? ' is-added' : '');
    btn.title = isAdded ? `${sp.name} (Click to remove)` : `${sp.name} (Click to add)`;

    const c = document.createElement('canvas');
    c.width = sp.size;
    c.height = sp.size;
    drawMotionSpriteFrame(c, sp, 0);

    const lbl = document.createElement('span');
    lbl.textContent = sp.name;

    btn.appendChild(c);
    btn.appendChild(lbl);
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const slots = getBodyMotionSlots();
      const existingIdx = slots.indexOf(sp.id);
      if (existingIdx >= 0) {
        removeMotionFromBar(existingIdx);
      } else {
        addMotionToBar(sp.id);
      }
    });
    motionPickerList.appendChild(btn);
  }
}

function openMotionPicker() {
  if (!motionPickerPop || !motionPickerList) return;
  if (pickerOpen && motionPickerPop.classList.contains('open')) {
    closeMotionPicker();
    return;
  }
  pickerOpen = true;
  renderMotionPickerList();
  motionPickerPop.classList.add('open');
}

function updateMotionBarScrollArrows() {
  if (!motionBarSlots || !motionBarScrollLeft || !motionBarScrollRight) return;
  const maxScroll = Math.max(0, motionBarSlots.scrollWidth - motionBarSlots.clientWidth);
  const overflows = maxScroll > 4;
  motionBarScrollLeft.classList.toggle('visible', overflows);
  motionBarScrollRight.classList.toggle('visible', overflows);
  if (overflows) {
    motionBarScrollLeft.disabled = motionBarSlots.scrollLeft <= 2;
    motionBarScrollRight.disabled = motionBarSlots.scrollLeft >= maxScroll - 2;
  }
}

function setMotionBarLabel(sp, isAddSlot = false, totalCount = 0) {
  if (!motionBarHint) return;
  if (sp) {
    const activeTag = (state.activeMotionId === sp.id || state.equippedDynamicId === sp.id) ? ' · ON' : '';
    motionBarHint.textContent = `${sp.name}${activeTag}`;
  } else if (isAddSlot) {
    motionBarHint.textContent = totalCount > 0 ? 'ADD MOTION' : 'ADD OR DROP MOTIONS';
  } else {
    motionBarHint.textContent = 'MOTIONS';
  }
}

export function renderMotionBar(scrollSelectedIntoView = false) {
  if (!motionBar || !motionBarSlots) return;
  stopHoverPreview();

  const slots = getBodyMotionSlots();
  const totalItems = slots.length + 1; // all assigned motions + trailing '+' add tile
  const selIdx = clamp(state.motionBarSlot || 0, 0, totalItems - 1);
  state.motionBarSlot = selIdx;

  const bodySp = state.equippedBodyId ? getSpriteById(state.equippedBodyId) : null;
  if (motionBarBodyName) {
    const bName = bodySp ? bodySp.name : 'WIREFRAME';
    motionBarBodyName.textContent = slots.length > 0 ? `${bName} · ${slots.length}` : bName;
  }

  const selSp = selIdx < slots.length ? getSpriteById(slots[selIdx]) : null;
  setMotionBarLabel(selSp, selIdx === slots.length, slots.length);

  const prevScrollLeft = motionBarSlots.scrollLeft;
  motionBarSlots.innerHTML = '';

  let selectedEl = null;

  for (let i = 0; i < slots.length; i++) {
    const sid = slots[i];
    const sp = sid ? getSpriteById(sid) : null;
    if (!sp) continue;
    const isSel = selIdx === i;
    const isActive = Boolean(state.activeMotionId === sp.id || state.equippedDynamicId === sp.id);

    const slot = document.createElement('div');
    slot.className = 'motion-slot filled'
      + (isSel ? ' selected' : '')
      + (isActive ? ' active' : '');
    slot.dataset.slot = String(i);
    slot.draggable = true;
    slot.title = `${sp.name} · Click to play · Ctrl+Click to remove`;

    if (i < 9) {
      const num = document.createElement('span');
      num.className = 'motion-slot-num';
      num.textContent = String(i + 1);
      slot.appendChild(num);
    }

    const c = document.createElement('canvas');
    c.width = sp.size;
    c.height = sp.size;
    c.className = 'px-art';
    const intScale = Math.max(1, Math.floor(64 / Math.max(1, sp.size)));
    c.style.width = `${sp.size * intScale}px`;
    c.style.height = `${sp.size * intScale}px`;
    drawMotionSpriteFrame(c, sp, 0);
    slot.appendChild(c);

    const clr = document.createElement('button');
    clr.type = 'button';
    clr.className = 'motion-slot-clear';
    clr.setAttribute('aria-label', 'Remove motion');
    clr.innerHTML = '<svg class="px-ico px-ico-12" style="width:10px;height:10px" viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="2" width="2" height="2"/><rect x="4" y="4" width="4" height="4"/><rect x="8" y="2" width="2" height="2"/><rect x="2" y="8" width="2" height="2"/><rect x="8" y="8" width="2" height="2"/></svg>';
    clr.title = 'Remove (Ctrl+Click)';
    clr.addEventListener('click', e => {
      e.stopPropagation();
      removeMotionFromBar(i);
    });
    slot.appendChild(clr);

    const hasAnimFrames = Boolean(
      sp.type === 'BODY' && sp.subType === 'MOTION' &&
      sp._canvases && sp._canvases.length >= 2 &&
      hasCanvasPixels(sp._canvases[0]) && hasCanvasPixels(sp._canvases[1])
    );

    slot.addEventListener('mouseenter', () => {
      setMotionBarLabel(sp, false, slots.length);
      stopHoverPreview();
      if (hasAnimFrames) {
        let f = 1;
        drawMotionSpriteFrame(c, sp, f);
        hoverPreviewTimer = setInterval(() => {
          f ^= 1;
          drawMotionSpriteFrame(c, sp, f);
        }, 280);
      }
    });
    slot.addEventListener('mouseleave', () => {
      stopHoverPreview();
      if (hasAnimFrames) drawMotionSpriteFrame(c, sp, 0);
      const curSlots = getBodyMotionSlots();
      const curIdx = clamp(state.motionBarSlot || 0, 0, curSlots.length);
      const curSp = curIdx < curSlots.length ? getSpriteById(curSlots[curIdx]) : null;
      setMotionBarLabel(curSp, curIdx === curSlots.length, curSlots.length);
    });

    slot.addEventListener('click', e => {
      e.stopPropagation();
      if (e.ctrlKey || e.metaKey) {
        removeMotionFromBar(i);
        return;
      }
      state.motionBarSlot = i;
      closeMotionPicker();
      triggerSlotSprite(sp);
    });

    slot.addEventListener('dragstart', e => {
      dragSlotFromIdx = i;
      slot.classList.add('is-dragging');
      if (e.dataTransfer) {
        e.dataTransfer.setData('text/spritelab-motion-idx', String(i));
        e.dataTransfer.effectAllowed = 'move';
      }
    });
    slot.addEventListener('dragend', () => {
      dragSlotFromIdx = -1;
      slot.classList.remove('is-dragging');
    });

    slot.addEventListener('dragover', e => {
      e.preventDefault();
      e.stopPropagation();
      slot.classList.add('drag-over');
    });
    slot.addEventListener('dragleave', () => {
      slot.classList.remove('drag-over');
    });
    slot.addEventListener('drop', e => {
      e.preventDefault();
      e.stopPropagation();
      slot.classList.remove('drag-over');
      motionBarSlots.classList.remove('drag-over-rail');
      const fromRaw = e.dataTransfer ? e.dataTransfer.getData('text/spritelab-motion-idx') : '';
      if (fromRaw !== '') {
        reorderMotionSlot(parseInt(fromRaw, 10), i);
        return;
      }
      if (dragSlotFromIdx >= 0) {
        const src = dragSlotFromIdx;
        dragSlotFromIdx = -1;
        reorderMotionSlot(src, i);
        return;
      }
      const droppedId = e.dataTransfer ? e.dataTransfer.getData('text/spritelab-id') : '';
      if (droppedId) {
        closeMotionPicker();
        addMotionToBar(droppedId, i);
      }
    });

    if (isSel) selectedEl = slot;
    motionBarSlots.appendChild(slot);
  }

  // Always show one clean trailing '+' Add / Drop tile (unlimited motions!)
  const addSlot = document.createElement('div');
  const isAddSel = selIdx === slots.length;
  addSlot.className = 'motion-slot is-add' + (isAddSel ? ' selected' : '');
  addSlot.dataset.slot = String(slots.length);
  addSlot.title = 'Add motion (or drag from sidebar)';
  const plus = document.createElement('span');
  plus.className = 'motion-slot-plus';
  plus.innerHTML = '<svg class="px-ico" viewBox="0 0 12 12" aria-hidden="true"><rect x="5" y="2" width="2" height="8"/><rect x="2" y="5" width="8" height="2"/></svg>';
  addSlot.appendChild(plus);

  addSlot.addEventListener('mouseenter', () => {
    setMotionBarLabel(null, true, slots.length);
  });
  addSlot.addEventListener('mouseleave', () => {
    const curSlots = getBodyMotionSlots();
    const curIdx = clamp(state.motionBarSlot || 0, 0, curSlots.length);
    const curSp = curIdx < curSlots.length ? getSpriteById(curSlots[curIdx]) : null;
    setMotionBarLabel(curSp, curIdx === curSlots.length, curSlots.length);
  });
  addSlot.addEventListener('click', e => {
    e.stopPropagation();
    state.motionBarSlot = slots.length;
    openMotionPicker();
  });
  addSlot.addEventListener('dragover', e => {
    e.preventDefault();
    e.stopPropagation();
    addSlot.classList.add('drag-over');
  });
  addSlot.addEventListener('dragleave', () => {
    addSlot.classList.remove('drag-over');
  });
  addSlot.addEventListener('drop', e => {
    e.preventDefault();
    e.stopPropagation();
    addSlot.classList.remove('drag-over');
    motionBarSlots.classList.remove('drag-over-rail');
    const fromRaw = e.dataTransfer ? e.dataTransfer.getData('text/spritelab-motion-idx') : '';
    if (fromRaw !== '') {
      reorderMotionSlot(parseInt(fromRaw, 10), Math.max(0, slots.length - 1));
      return;
    }
    const droppedId = e.dataTransfer ? e.dataTransfer.getData('text/spritelab-id') : '';
    if (droppedId) {
      closeMotionPicker();
      addMotionToBar(droppedId);
    }
  });

  if (isAddSel) selectedEl = addSlot;
  motionBarSlots.appendChild(addSlot);

  motionBarSlots.scrollLeft = prevScrollLeft;
  if (scrollSelectedIntoView && selectedEl && typeof selectedEl.scrollIntoView === 'function') {
    try { selectedEl.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' }); } catch (_) {}
  }
  requestAnimationFrame(updateMotionBarScrollArrows);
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
  renderMotionBar(true);
  motionBar.classList.add('open');
  emitWorldEvent('pocket:sync');
  SFX.playMotionBar(true);
  return true;
}

export function closeMotionBar(silent = false) {
  stopHoverPreview();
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
  const totalItems = getBodyMotionSlots().length + 1;
  state.motionBarSlot = ((state.motionBarSlot || 0) + delta + totalItems) % totalItems;
  SFX.playButton('soft');
  renderMotionBar(true);
}

export function triggerSelectedMotionSlot(explicitIdx = null) {
  const slots = getBodyMotionSlots();
  if (explicitIdx !== null) {
    const idx = Math.floor(explicitIdx);
    if (idx < 0 || idx >= slots.length) return false;
    state.motionBarSlot = idx;
    const sp = getSpriteById(slots[idx]);
    return sp ? triggerSlotSprite(sp) : false;
  }
  const idx = clamp(state.motionBarSlot || 0, 0, slots.length);
  state.motionBarSlot = idx;
  if (idx >= slots.length) {
    openMotionPicker();
    return false;
  }
  const sp = getSpriteById(slots[idx]);
  if (!sp) {
    openMotionPicker();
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
  if (motionPickerNewBtn) {
    motionPickerNewBtn.addEventListener('click', e => {
      e.stopPropagation();
      SFX.playButton('soft');
      closeMotionBar(true);
      openEditor(null, { initialType: 'BODY', initialSubType: 'MOTION' });
    });
  }
  if (motionPickerCloseBtn) {
    motionPickerCloseBtn.addEventListener('click', e => {
      e.stopPropagation();
      SFX.playButton('soft');
      closeMotionPicker();
    });
  }
  if (motionBarScrollLeft && motionBarSlots) {
    motionBarScrollLeft.addEventListener('click', e => {
      e.stopPropagation();
      motionBarSlots.scrollBy({ left: -240, behavior: 'smooth' });
    });
  }
  if (motionBarScrollRight && motionBarSlots) {
    motionBarScrollRight.addEventListener('click', e => {
      e.stopPropagation();
      motionBarSlots.scrollBy({ left: 240, behavior: 'smooth' });
    });
  }
  if (motionBarSlots) {
    motionBarSlots.addEventListener('scroll', updateMotionBarScrollArrows, { passive: true });
    motionBarSlots.addEventListener('wheel', e => {
      if (motionBarSlots.scrollWidth <= motionBarSlots.clientWidth + 4) return;
      if (Math.abs(e.deltaY) >= Math.abs(e.deltaX)) {
        e.preventDefault();
        motionBarSlots.scrollLeft += e.deltaY;
      }
    }, { passive: false });
    motionBarSlots.addEventListener('dragover', e => {
      e.preventDefault();
      motionBarSlots.classList.add('drag-over-rail');
    });
    motionBarSlots.addEventListener('dragleave', e => {
      if (!motionBarSlots.contains(e.relatedTarget)) {
        motionBarSlots.classList.remove('drag-over-rail');
      }
    });
    motionBarSlots.addEventListener('drop', e => {
      e.preventDefault();
      motionBarSlots.classList.remove('drag-over-rail');
      const droppedId = e.dataTransfer ? e.dataTransfer.getData('text/spritelab-id') : '';
      if (droppedId) {
        closeMotionPicker();
        addMotionToBar(droppedId);
      }
    });
  }

  window.addEventListener('resize', () => {
    if (state.motionBarOpen) updateMotionBarScrollArrows();
  });

  document.addEventListener('pointerdown', e => {
    if (!motionBar) return;
    if (pickerOpen && motionPickerPop && !motionPickerPop.contains(e.target) && !motionBar.contains(e.target)) {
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
