import { SFX } from './audio.js';
import {
  defaultInteractOpts,
  getSpriteWorldDrawSize,
  getWearableSlot,
  isDynamicCompanion,
  isHoldableInstrument,
  TILE,
  WEARABLE_SLOTS
} from './constants.js';
import { showToast, warpFadeOverlay } from './dom.js';
import { emitWorldEvent, onWorldEvent } from './events.js';
import { spawnBurstParticles, spawnParticle, teleportPlayerToTile } from './fx.js';
import {
  compileInteractingProgram,
  createInteractingMemory,
  evaluateInteractingEvent,
  hasInteractingAmbientFx,
  resolveTextPlaceholders
} from './interactingEngine.js';
import {
  extractMediaUrlToken,
  getActiveMediaInfo,
  initMediaPlayer,
  isMediaDismissed,
  isMediaPlayerActive,
  isSameMediaPlaying,
  openMediaWatchModal,
  parseMediaLink,
  playMediaLink,
  stopMediaPlayer
} from './mediaPlayer.js';
import {
  captureCompanionVisual,
  captureCurrentCharVisual,
  triggerBodyAnim,
  triggerGearAnim
} from './renderer.js';
import {
  clearAllWearables,
  equipWearableSprite,
  findLandmarkByName,
  getActiveWorld,
  getEquippedWearableIds,
  getEquippedWearableSprites,
  getRootWorld,
  getSpriteById,
  invalidateWorldTileIndex,
  player,
  resolveWarpDestination,
  runtime,
  state
} from './state.js';
import { savePrefsNow } from './storage.js';
import { pushSpeechBubble } from './ui/chat.js';
import { triggerPlayerMotion } from './ui/motionBar.js';
import { renderSidebar } from './ui/sidebar.js';
import { updateTopUI } from './ui/topbar.js';
import { clamp, getTileFxColors, layerForType } from './utils.js';
import { getTileOrient, openViewable, setTileOrient, showDialogue, tileKey } from './world.js';

/* =========================================================================
   LIVE WORLD INTERACTING RUNTIME ENGINE
   Drives speech hearing, item giving/receiving, spatial triggers, states,
   numbers, /places, /bumps, /heals, /harms, /activates, REPLACES Dynamics,
   and @peer Interacting-to-Interacting communication.
   ========================================================================= */

let initialized = false;
let peerDispatchDepth = 0;

function getOrCreateMem(key) {
  let mem = runtime.interactMem.get(key);
  if (!mem) {
    mem = createInteractingMemory();
    runtime.interactMem.set(key, mem);
  }
  return mem;
}

function getProgram(sp) {
  if (!sp || sp.type !== 'INTERACTING') return null;
  const opts = sp.interactOpts || defaultInteractOpts();
  const src = String(opts.script || '');
  if (sp._interactProgram && sp._interactProgram.source === src) return sp._interactProgram;
  sp._interactProgram = compileInteractingProgram(src);
  return sp._interactProgram;
}

function resolveRefSprite(sp, needle) {
  const clean = String(needle || '').trim().toLowerCase();
  if (!clean) return null;
  const refs = (sp && sp.interactOpts && Array.isArray(sp.interactOpts.refs)) ? sp.interactOpts.refs : [];

  // 1. Exact name match inside linked References
  for (let i = 0; i < refs.length; i++) {
    const rSp = getSpriteById(refs[i].id);
    if (rSp && rSp.name.toLowerCase() === clean) return rSp;
  }
  // 2. Partial match inside linked References
  for (let i = 0; i < refs.length; i++) {
    const rSp = getSpriteById(refs[i].id);
    if (rSp && rSp.name.toLowerCase().includes(clean)) return rSp;
  }
  // 3. Friendly fallback: exact match across all saved sprites
  for (let i = 0; i < state.sprites.length; i++) {
    const cand = state.sprites[i];
    if (cand && cand.name.toLowerCase() === clean) return cand;
  }
  // 4. Partial fallback across all saved sprites
  for (let i = 0; i < state.sprites.length; i++) {
    const cand = state.sprites[i];
    if (cand && cand.name.toLowerCase().includes(clean)) return cand;
  }
  return null;
}

function buildLiveWorldCtx(world) {
  const holdSp = state.equippedHoldableId ? getSpriteById(state.equippedHoldableId) : null;
  const wornIds = getEquippedWearableIds();
  const wearNames = [];
  for (let i = 0; i < wornIds.length; i++) {
    const wsp = getSpriteById(wornIds[i]);
    if (wsp && wsp.name) wearNames.push(wsp.name);
  }
  const bodySp = state.equippedBodyId ? getSpriteById(state.equippedBodyId) : null;
  const mountSp = runtime.mount ? getSpriteById(runtime.mount.id) : null;
  const dynSp = state.equippedDynamicId ? getSpriteById(state.equippedDynamicId) : null;
  const rootW = getRootWorld(world);
  return {
    now: state.simTime,
    playerName: (runtime.onlineRoom && runtime.onlineRoom.name) || 'PLAYER',
    areaName: (world && world.name) || 'WORLD',
    mainAreaName: (rootW && rootW.name) || (world && world.name) || 'WORLD',
    playerStates: runtime.playerStates,
    playerNumbers: runtime.playerNumbers,
    possessions: runtime.playerPossessions,
    holdName: holdSp ? holdSp.name : '',
    wearName: wearNames[0] || '',
    wearNames,
    mountName: mountSp ? mountSp.name : '',
    bodyName: bodySp ? bodySp.name : '',
    attachedName: dynSp ? dynSp.name : '',
    sitting: Boolean(player.sitting),
    lying: Boolean(player.laying),
    playerVx: player.vx || 0,
    playerVy: player.vy || 0,
    musicPlaying: SFX.isCustomMusicPlaying() || isMediaPlayerActive()
  };
}

function applyNumberLimits(scope, varName, bag, memory) {
  const limMap = scope === 'player' ? runtime.playerNumberLimits : memory.limits;
  const lim = limMap && limMap[varName];
  if (!lim) return;
  let val = Number(bag[varName] || 0);
  if (val < lim.min) val = lim.min;
  if (val > lim.max) val = lim.max;
  bag[varName] = Math.round(val);
  if (lim.autoDisappears && val <= 0 && scope === 'player') {
    runtime.playerPossessions.delete(varName);
  }
}

function broadcastPeerEvent(world, sourceKey, sourceTx, sourceTy, sourceName, ev) {
  if (peerDispatchDepth >= 3) return;
  const list = runtime.interactors;
  if (!list || list.length <= 1) return;
  const maxDistPx = 12 * TILE;
  const sx = (sourceTx + 0.5) * TILE;
  const sy = (sourceTy + 0.5) * TILE;

  peerDispatchDepth++;
  try {
    let notified = 0;
    for (let i = 0; i < list.length && notified < 10; i++) {
      const it = list[i];
      if (it.key === sourceKey) continue;
      const dist = Math.hypot((it.tx + 0.5) * TILE - sx, (it.ty + 0.5) * TILE - sy);
      if (dist > maxDistPx) continue;
      const sp = getSpriteById(it.id);
      if (!sp) continue;
      const fired = dispatchInteractingEvent(world, it.key, it.tx, it.ty, sp, ev);
      if (fired) notified++;
    }
  } finally {
    peerDispatchDepth--;
  }
}

function grantReferencedSprite(sp, silent, originX, originY) {
  if (!sp) return;
  const fx = getTileFxColors(sp, '#f28c38');
  let changedPrefs = false;
  let playedAnimSfx = false;

  if (sp.type === 'HOLDABLE' || isHoldableInstrument(sp)) {
    const prevHold = state.equippedHoldableId ? getSpriteById(state.equippedHoldableId) : null;
    state.equippedHoldableId = sp.id;
    triggerGearAnim('HOLD', prevHold && prevHold.id !== sp.id ? 'swap' : 'equip', {
      prevSprite: prevHold && prevHold.id !== sp.id ? prevHold : null,
      nextSprite: sp,
      silent
    });
    playedAnimSfx = true;
    changedPrefs = true;
  } else if (sp.type === 'WEARABLE') {
    const wSlot = getWearableSlot(sp);
    const prevId = state.equippedWearables && state.equippedWearables[wSlot];
    const prevWear = prevId ? getSpriteById(prevId) : null;
    equipWearableSprite(sp);
    triggerGearAnim(wSlot, prevWear && prevWear.id !== sp.id ? 'swap' : 'equip', {
      prevSprite: prevWear && prevWear.id !== sp.id ? prevWear : null,
      nextSprite: sp,
      silent
    });
    playedAnimSfx = true;
    changedPrefs = true;
  } else if (sp.type === 'BODY' && sp.subType !== 'MOTION') {
    const prevVis = captureCurrentCharVisual();
    const kind = state.equippedBodyId && state.equippedBodyId !== sp.id ? 'swap' : 'equip';
    state.equippedBodyId = sp.id;
    triggerBodyAnim(kind, prevVis, 'body', { sprite: sp, silent });
    playedAnimSfx = true;
    changedPrefs = true;
  } else if (sp.type === 'BODY' && sp.subType === 'MOTION') {
    triggerPlayerMotion(sp.id);
    playedAnimSfx = true;
  } else if (sp.type === 'MOUNTABLE') {
    runtime.mount = {
      tx: Math.floor(player.x / TILE),
      ty: Math.floor(player.y / TILE),
      id: sp.id,
      subType: sp.subType || 'GROUND'
    };
    triggerGearAnim('MOUNT', 'equip', { nextSprite: sp, silent });
    playedAnimSfx = true;
  } else if (isDynamicCompanion(sp)) {
    const prevComp = state.equippedDynamicId ? getSpriteById(state.equippedDynamicId) : null;
    const prevCompVis = (prevComp && prevComp.id !== sp.id) ? captureCompanionVisual(prevComp) : null;
    state.equippedDynamicId = sp.id;
    runtime.companionDyn = null;
    triggerGearAnim('COMPANION', prevCompVis ? 'swap' : 'equip', {
      prevVis: prevCompVis,
      nextSprite: sp,
      silent
    });
    playedAnimSfx = true;
    changedPrefs = true;
  } else {
    emitWorldEvent('pocket:add', { name: sp.name, spriteId: sp.id, count: 1, source: 'npc' });
  }

  if (changedPrefs) {
    savePrefsNow();
    renderSidebar();
    updateTopUI();
  }
  spawnBurstParticles(player.x + player.w * 0.5, player.y + player.h * 0.4, fx.main, 9, 55, fx.light);
  if (!silent && !playedAnimSfx) SFX.playPickup();
  showToast('RECEIVED ' + sp.name);
}

function applyTemporaryPlacements(world, tx, ty, sp, act) {
  if (!world || !world.layers) return;
  const expiresAt = state.simTime + act.duration;

  for (let i = 0; i < act.specs.length; i++) {
    const spec = act.specs[i];
    const ptx = tx + spec.dx;
    const pty = ty + spec.dy;
    const pKey = tileKey(ptx, pty);
    const isNothing = spec.item.toLowerCase() === 'nothing';

    let targetSp = null;
    let layer = 'main';
    if (!isNothing) {
      targetSp = resolveRefSprite(sp, spec.item);
      if (!targetSp) continue;
      layer = layerForType(targetSp.type, targetSp.subType, targetSp.type === 'THING' ? targetSp.thingOpts : targetSp.bigOpts) || 'main';
    }
    const map = world.layers[layer];
    if (!map) continue;

    // Preserve original tile once (if another temp placement isn't already tracking this cell)
    const existingTemp = runtime.interactTempTiles.find(t => t.layer === layer && t.key === pKey);
    if (existingTemp) {
      existingTemp.expiresAt = Math.max(existingTemp.expiresAt, expiresAt);
    } else {
      runtime.interactTempTiles.push({
        layer,
        key: pKey,
        tx: ptx,
        ty: pty,
        prevId: map[pKey] || null,
        prevOrient: getTileOrient(world, layer, pKey)
      });
      runtime.interactTempTiles[runtime.interactTempTiles.length - 1].expiresAt = expiresAt;
    }

    if (isNothing) {
      delete map[pKey];
      setTileOrient(world, layer, pKey, 0);
    } else {
      map[pKey] = targetSp.id;
      setTileOrient(world, layer, pKey, 0);
    }
    invalidateWorldTileIndex();

    if (!act.visualFree) {
      const fx = getTileFxColors(targetSp, '#f28c38');
      spawnBurstParticles((ptx + 0.5) * TILE, (pty + 0.5) * TILE, fx.main, 6, 44, fx.light);
    }
  }
  if (!act.audioFree) SFX.playPlaceBlock();
}

export function restoreAllTempInteractTiles(world) {
  if (!world || !world.layers || !runtime.interactTempTiles || runtime.interactTempTiles.length === 0) return;
  for (let i = runtime.interactTempTiles.length - 1; i >= 0; i--) {
    const t = runtime.interactTempTiles[i];
    const map = world.layers[t.layer];
    if (map) {
      if (t.prevId) map[t.key] = t.prevId;
      else delete map[t.key];
      setTileOrient(world, t.layer, t.key, t.prevOrient || 0);
    }
  }
  runtime.interactTempTiles.length = 0;
  invalidateWorldTileIndex();
}

function executeLiveStep(world, key, tx, ty, sp, mem, step, triggerEv = null) {
  const opts = sp.interactOpts || defaultInteractOpts();
  const worldCtx = buildLiveWorldCtx(world);
  const wx = (tx + 0.5) * TILE;
  const wy = opts.affectsBelow ? (ty + 1) * TILE : ((ty + 1) * TILE - getSpriteWorldDrawSize(sp));
  const fx = getTileFxColors(sp, '#f28c38');
  const isArrival = Boolean(triggerEv && triggerEv.type === 'someone' && triggerEv.sub === 'arrives');
  const isPassive = isArrival || Boolean(
    triggerEv && (
      triggerEv.type === 'approaches' ||
      triggerEv.type === 'nears' ||
      triggerEv.type === 'reaches' ||
      triggerEv.type === 'entered' ||
      triggerEv.type === 'viewed'
    )
  );
  let fontOverride = null;
  let playedMedia = false;
  let passiveMediaNoOp = false;

  for (let i = 0; i < (step.actions || []).length; i++) {
    const act = step.actions[i];
    switch (act.type) {
      case 'set-state': {
        if (act.state === '*') {
          if (!act.set) mem.states.clear();
        } else if (act.set) {
          mem.states.add(act.state);
        } else {
          mem.states.delete(act.state);
        }
        break;
      }
      case 'clear-has': {
        if (act.item === '*') mem.has.clear();
        else mem.has.delete(act.item);
        break;
      }
      case 'they-are': {
        if (act.state === '*') {
          if (!act.set) runtime.playerStates.clear();
        } else if (act.set) {
          runtime.playerStates.add(act.state);
        } else {
          runtime.playerStates.delete(act.state);
        }
        break;
      }
      case 'they-possess': {
        const nm = act.item.toLowerCase();
        if (nm === '*') {
          if (!act.set) {
            runtime.playerPossessions.clear();
            runtime.pocketItems.clear();
            runtime.activePocketKey = null;
            emitWorldEvent('pocket:sync');
          }
        } else if (act.set) {
          emitWorldEvent('pocket:add', { name: act.item, count: 1, source: 'npc' });
          showToast('POCKET: ' + act.item.toUpperCase());
        } else {
          runtime.playerPossessions.delete(nm);
          runtime.pocketItems.delete(nm);
          if (runtime.activePocketKey === nm) runtime.activePocketKey = null;
          emitWorldEvent('pocket:sync');
        }
        break;
      }
      case 'math': {
        const rhsVal = Number(resolveTextPlaceholders(act.rhs, mem, worldCtx));
        if (Number.isFinite(rhsVal)) {
          const bag = act.scope === 'player' ? runtime.playerNumbers : mem.numbers;
          const cur = Number(bag[act.varName] || 0);
          let next = cur;
          if (act.op === '+') next = cur + rhsVal;
          else if (act.op === '-') next = cur - rhsVal;
          else if (act.op === '*') next = cur * rhsVal;
          else if (act.op === '/') next = rhsVal !== 0 ? cur / rhsVal : cur;
          else if (act.op === '=') next = rhsVal;
          bag[act.varName] = Math.round(next);
          if (act.scope === 'player' && bag[act.varName] > 0) {
            runtime.playerPossessions.add(act.varName);
          }
          applyNumberLimits(act.scope, act.varName, bag, mem);
          if (!act.effectsFree && act.scope === 'player') {
            spawnBurstParticles(player.x + player.w * 0.5, player.y, '#ffd48c', 5, 38, '#f28c38');
          }
        }
        break;
      }
      case 'limits': {
        const limMap = act.scope === 'player' ? runtime.playerNumberLimits : mem.limits;
        limMap[act.varName] = {
          min: Math.min(act.min, act.max),
          max: Math.max(act.min, act.max),
          autoDisappears: act.autoDisappears
        };
        const bag = act.scope === 'player' ? runtime.playerNumbers : mem.numbers;
        if (bag[act.varName] !== undefined) {
          applyNumberLimits(act.scope, act.varName, bag, mem);
        }
        break;
      }
      case 'gives': {
        const choice = act.items[Math.floor(Math.random() * act.items.length)] || '';
        const targetSp = resolveRefSprite(sp, choice);
        if (targetSp) {
          grantReferencedSprite(targetSp, act.silent, wx, wy);
        } else if (choice) {
          runtime.playerPossessions.add(choice.toLowerCase());
          if (!act.silent) SFX.playPickup();
          showToast('RECEIVED ' + choice.toUpperCase());
        }
        break;
      }
      case 'removes': {
        const tgt = act.target;
        let changed = false;
        let playedSfx = false;
        if (tgt === 'holdable' || tgt === '*') {
          if (state.equippedHoldableId) {
            const prevHold = getSpriteById(state.equippedHoldableId);
            state.equippedHoldableId = null;
            if (prevHold) {
              triggerGearAnim('HOLD', 'unequip', { prevSprite: prevHold, silent: playedSfx });
              playedSfx = true;
            }
            changed = true;
          }
        }
        if (tgt === 'wearable' || tgt === '*') {
          const prevWorn = getEquippedWearableSprites();
          if (clearAllWearables()) {
            for (let wi = 0; wi < WEARABLE_SLOTS.length; wi++) {
              const sk = WEARABLE_SLOTS[wi];
              if (prevWorn[sk]) {
                triggerGearAnim(sk, 'unequip', { prevSprite: prevWorn[sk], silent: playedSfx });
                playedSfx = true;
              }
            }
            changed = true;
          }
        }
        if (tgt === 'mountable' || tgt === '*') {
          if (runtime.mount) {
            const prevM = getSpriteById(runtime.mount.id);
            triggerGearAnim('MOUNT', 'unequip', { prevSprite: prevM, wx: player.x + player.w * 0.5, wy: player.y + player.h, silent: playedSfx });
            playedSfx = true;
          }
          runtime.mount = null;
        }
        if (tgt === 'dynamic' || tgt === '*') {
          if (state.equippedDynamicId) {
            const prevC = getSpriteById(state.equippedDynamicId);
            const prevCVis = prevC ? captureCompanionVisual(prevC) : null;
            state.equippedDynamicId = null;
            runtime.companionDyn = null;
            if (prevCVis) {
              triggerGearAnim('COMPANION', 'unequip', { prevVis: prevCVis, silent: playedSfx });
              playedSfx = true;
            }
            changed = true;
          }
        }
        if (tgt === 'body' || tgt === '*') {
          if (state.equippedBodyId) {
            const prevVis = captureCurrentCharVisual();
            state.equippedBodyId = null;
            triggerBodyAnim('unequip', prevVis, 'body', { silent: playedSfx });
            playedSfx = true;
            changed = true;
          }
        }
        if (changed) {
          savePrefsNow();
          renderSidebar();
          updateTopUI();
        }
        break;
      }
      case 'plays': {
        const resolvedTarget = resolveTextPlaceholders(act.sound || '', mem, worldCtx).trim();
        const mediaMode = act.mediaMode || 'auto';
        const looksLikeUrl = /(?:https?:\/\/|spotify:|youtu\.be\/|youtube\.com\/|open\.spotify\.com\/|\.(?:mp3|ogg|oga|wav|m4a|aac|flac|opus|weba|mp4|webm|ogv|mov|m4v)(?:$|[?#]))/i.test(resolvedTarget);
        const media = parseMediaLink(resolvedTarget, { preferAudio: mediaMode === 'radio' && looksLikeUrl });
        if (media) {
          playedMedia = true;
          if (isSameMediaPlaying(media)) {
            if (!isPassive && mediaMode === 'video') {
              playMediaLink(media, { sourceName: sp.name || 'RADIO', key, tx, ty, mode: 'video', silent: true });
            } else if (isPassive) {
              passiveMediaNoOp = true;
            }
            break;
          }
          if (isPassive && isMediaDismissed(media)) {
            passiveMediaNoOp = true;
            break;
          }
          playMediaLink(media, {
            sourceName: sp.name || 'RADIO',
            key,
            tx,
            ty,
            worldId: world && world.id,
            mode: mediaMode,
            passive: isPassive,
            deferMount: isArrival,
            silent: isArrival
          });
          if (!isArrival) {
            spawnBurstParticles(wx, wy + TILE * 0.25, '#42b2e6', 7, 46, '#ffffff');
          }
          // Only broadcast explicit user-triggered station changes to peers so arriving/approaching never interrupts others in the area
          if (!isPassive) {
            emitWorldEvent('mp:action', {
              kind: 'interact_media',
              tx,
              ty,
              url: media.url,
              mode: mediaMode,
              sourceName: String(sp.name || 'RADIO').slice(0, 24)
            });
          }
          break;
        }
        const sndSp = resolveRefSprite(sp, resolvedTarget);
        if (sndSp && sndSp.type === 'SOUND' && sndSp.soundOpts) {
          SFX.playCustomSound(sndSp.soundOpts);
          emitWorldEvent('mp:action', { kind: 'interact_sound', tx, ty, soundOpts: sndSp.soundOpts });
        } else if (sndSp && sndSp.type === 'MUSIC' && sndSp.musicOpts) {
          const trackKey = 'int_' + key;
          if (!(SFX.isCustomMusicPlaying() && SFX.getCustomMusicId() === trackKey)) {
            SFX.startCustomMusic(sndSp.musicOpts, trackKey);
            runtime.activeWorldMusicKey = trackKey;
            if (!isPassive) {
              emitWorldEvent('mp:action', { kind: 'interact_music', tx, ty, trackKey, musicOpts: sndSp.musicOpts });
            }
          }
        } else if (mediaMode === 'radio' || mediaMode === 'video') {
          if (!isPassive) {
            SFX.playError();
            showToast('UNSUPPORTED MEDIA LINK');
          }
          break;
        } else {
          SFX.playInteractSound(resolvedTarget);
          emitWorldEvent('mp:action', { kind: 'interact_sound', tx, ty, soundName: String(resolvedTarget || '').slice(0, 40) });
        }
        break;
      }
      case 'stops': {
        SFX.stopCustomMusic();
        stopMediaPlayer();
        runtime.activeWorldMusicKey = null;
        emitWorldEvent('mp:action', { kind: 'interact_stop_music', tx, ty });
        break;
      }
      case 'activates': {
        const nextOn = !runtime.interactWireActive.has(key);
        if (nextOn) runtime.interactWireActive.add(key);
        else runtime.interactWireActive.delete(key);
        mem.activatedWire = nextOn;
        SFX.playSwitch(nextOn);
        spawnBurstParticles(wx, wy + TILE * 0.5, nextOn ? '#5ee6a0' : '#f28c38', 6, 42, '#ffffff');
        emitWorldEvent('mp:action', { kind: 'interact_wire', tx, ty, on: nextOn });
        broadcastPeerEvent(world, key, tx, ty, sp.name, {
          type: 'peer-action',
          peerName: sp.name,
          action: 'activates'
        });
        break;
      }
      case 'frame': {
        const count = Math.max(1, (sp._canvases && sp._canvases.length) || 1);
        const idx = act.index % count;
        runtime.interactFrames.set(key, idx);
        emitWorldEvent('mp:action', { kind: 'interact_frame', tx, ty, frame: idx });
        break;
      }
      case 'frame-next': {
        const count = Math.max(1, (sp._canvases && sp._canvases.length) || 1);
        const cur = runtime.interactFrames.get(key) || 0;
        const nextIdx = (cur + 1) % count;
        runtime.interactFrames.set(key, nextIdx);
        emitWorldEvent('mp:action', { kind: 'interact_frame', tx, ty, frame: nextIdx });
        break;
      }
      case 'bumps': {
        if (!player.dead) {
          const rad = (act.deg * Math.PI) / 180;
          const speed = (act.force / 100) * 420;
          const bx = Math.cos(rad) * speed;
          const by = Math.sin(rad) * speed;
          if (act.absolute) {
            player.vx = bx;
            player.vy = by;
          } else {
            player.vx += bx;
            player.vy += by;
          }
          if (by < -20) player.grounded = false;
          SFX.playBounce(act.force >= 55);
          spawnBurstParticles(player.x + player.w * 0.5, player.y + player.h * 0.5, fx.main, 7, 56, fx.light);
        }
        break;
      }
      case 'transports': {
        if (!player.dead) {
          if (act.here) {
            player.x = tx * TILE;
            player.y = ty * TILE;
          } else {
            const rad = (act.deg * Math.PI) / 180;
            const distPx = (act.dist / 100) * (16 * TILE);
            player.x += Math.cos(rad) * distPx;
            player.y += Math.sin(rad) * distPx;
          }
          player.prevX = player.x;
          player.prevY = player.y;
          player.vx = 0;
          player.vy = 0;
          SFX.playPortal();
          spawnBurstParticles(player.x + player.w * 0.5, player.y + player.h * 0.5, '#8ec8f6', 10, 62, '#ffffff');
        }
        break;
      }
      case 'throws': {
        for (let t = 0; t < act.entries.length; t++) {
          const e = act.entries[t];
          const rad = (e.deg * Math.PI) / 180;
          const spd = (e.force / 100) * 280;
          const itemSp = resolveRefSprite(sp, e.item);
          const itemFx = getTileFxColors(itemSp, '#f28c38');
          runtime.projectiles.push({
            x: wx,
            y: wy + TILE * 0.35,
            vx: Math.cos(rad) * spd,
            vy: Math.sin(rad) * spd,
            life: 2.2,
            color: itemFx.main,
            bounces: 2,
            itemName: itemSp ? itemSp.name : e.item
          });
        }
        SFX.playEmit();
        break;
      }
      case 'rumbles': {
        runtime.screenShake = Math.max(runtime.screenShake || 0, clamp(act.seconds * 2.5, 2, 12));
        SFX.playInteractSound('rumble');
        break;
      }
      case 'harms': {
        if (!player.dead) {
          player.health = Math.max(0, player.health - act.amount);
          runtime.hurtFlash = 0.28;
          SFX.playHurt(clamp(act.amount / 60, 0.35, 1));
          spawnBurstParticles(player.x + player.w * 0.5, player.y + player.h * 0.5, '#ff6b6b', 8, 52, '#ffd48c');
        }
        break;
      }
      case 'heals': {
        if (!player.dead) {
          const prev = player.health;
          player.health = Math.min(player.maxHealth, player.health + act.amount);
          if (player.health > prev) player.healthFullDelay = 1.0;
          SFX.playInteractSound('heal');
          spawnBurstParticles(player.x + player.w * 0.5, player.y + player.h * 0.4, '#7be098', 8, 48, '#ffffff');
        }
        break;
      }
      case 'shows': {
        const refSp = resolveRefSprite(sp, act.target);
        if (refSp && refSp.type === 'HOLDER') {
          emitWorldEvent('holder:open', { sprite: refSp, page: act.page || 1, onlyPage: Boolean(act.page) });
        } else if (refSp && refSp.type === 'VIEWABLE') {
          openViewable(refSp);
        } else if (refSp && refSp.type === 'TEXTUAL') {
          showDialogue(refSp.name, refSp.customText || refSp.name, tx, ty);
        } else if (refSp) {
          showDialogue(refSp.name, refSp.customText || refSp.name, tx, ty);
        }
        break;
      }
      case 'timer': {
        mem.timerStart = state.simTime;
        break;
      }
      case 'countdown': {
        if (act.mode === '+') {
          if (runtime.interactCountdown) runtime.interactCountdown.remaining += act.seconds;
        } else if (act.mode === '-') {
          if (runtime.interactCountdown) runtime.interactCountdown.remaining = Math.max(0, runtime.interactCountdown.remaining - act.seconds);
        } else {
          runtime.interactCountdown = {
            remaining: act.seconds,
            lastWhole: act.seconds,
            invisible: act.invisible
          };
          if (!act.invisible) showToast(`COUNTDOWN: ${act.seconds}S`);
        }
        break;
      }
      case 'clear-countdown': {
        runtime.interactCountdown = null;
        break;
      }
      case 'places': {
        applyTemporaryPlacements(world, tx, ty, sp, act);
        break;
      }
      case 'font': {
        if (act.once) fontOverride = act.font;
        else mem.font = act.font;
        break;
      }
      case 'set-spawnpoint': {
        if (world && !player.dead) {
          world.spawn = { x: Math.round(player.x / TILE), y: Math.round(player.y / TILE) };
          showToast('CHECKPOINT SET');
          SFX.playCreateSuccess();
        }
        break;
      }
      case 'auto-heal': {
        runtime.playerAutoHeal = Boolean(act.enabled);
        break;
      }
      case 'cant-drown': {
        runtime.playerCantDrown = Boolean(act.enabled);
        break;
      }
      case 'they-motion': {
        const motSp = resolveRefSprite(sp, act.motion);
        if (motSp && motSp.type === 'BODY' && motSp.subType === 'MOTION') {
          triggerPlayerMotion(motSp.id);
        }
        break;
      }
      case 'to-area': {
        if (runtime.teleportCd > 0) break;
        const resolved = resolveWarpDestination(act.target, world);
        if (!resolved || !resolved.world) {
          SFX.playError();
          showToast(`AREA NOT FOUND: ${String(act.target || '').toUpperCase().slice(0, 20)}`);
          break;
        }
        if (resolved.world.id === world.id) {
          if (resolved.landmark) {
            const lm = findLandmarkByName(world, resolved.landmark);
            if (lm) {
              teleportPlayerToTile(world, lm.tx, lm.ty, {
                color: fx.main,
                light: fx.light,
                toast: `WARPED TO ${lm.name}`
              });
            } else {
              SFX.playError();
              showToast(`PLACE NOT FOUND: ${resolved.landmark.toUpperCase().slice(0, 20)}`);
            }
          } else {
            teleportPlayerToTile(world, world.spawn.x, world.spawn.y, {
              color: fx.main,
              light: fx.light,
              toast: `WARPED TO ${world.name}`
            });
          }
        } else {
          runtime.teleportCd = 0.85;
          emitWorldEvent('world:warp-request', {
            worldId: resolved.world.id,
            landmark: resolved.landmark || '',
            fromWorldId: world.id,
            fromWorldName: world.name,
            fxColors: fx
          });
        }
        break;
      }
      case 'trigger-motion': {
        const refSp = resolveRefSprite(sp, act.name);
        if (refSp && refSp.type === 'DYNAMIC') {
          const dur = (refSp.dynamicOpts && Number(refSp.dynamicOpts.loopSec)) || 3;
          mem.activeDynamic = {
            id: refSp.id,
            name: refSp.name,
            startTime: state.simTime,
            duration: dur,
            replaces: Boolean(refSp.dynamicOpts && refSp.dynamicOpts.replaces)
          };
          spawnBurstParticles(wx, wy + TILE * 0.5, fx.main, 6, 42, fx.light);
        }
        // Broadcast `@<thisName> <motion>` to neighboring Interactings (King + Advisors, Smith + Anvil!)
        broadcastPeerEvent(world, key, tx, ty, sp.name, {
          type: 'peer-action',
          peerName: sp.name,
          action: act.name
        });
        break;
      }
      default:
        break;
    }
  }

  let spoken = resolveTextPlaceholders(step.text || '', mem, worldCtx).trim();
  if (!playedMedia && spoken) {
    const urlToken = extractMediaUrlToken(spoken);
    if (urlToken) {
      const urlMedia = parseMediaLink(urlToken, { preferAudio: false });
      if (urlMedia) {
        playedMedia = true;
        spoken = spoken.replace(urlToken, '').replace(/\s{2,}/g, ' ').trim();
        if (isSameMediaPlaying(urlMedia)) {
          if (isPassive) passiveMediaNoOp = true;
        } else if (isPassive && isMediaDismissed(urlMedia)) {
          passiveMediaNoOp = true;
        } else {
          playMediaLink(urlMedia, {
            sourceName: sp.name || 'RADIO',
            key,
            tx,
            ty,
            worldId: world && world.id,
            mode: isArrival ? 'radio' : 'auto',
            passive: isPassive,
            deferMount: isArrival,
            silent: isArrival
          });
          if (!isArrival) {
            spawnBurstParticles(wx, wy + TILE * 0.25, '#42b2e6', 7, 46, '#ffffff');
          }
          if (!isPassive) {
            emitWorldEvent('mp:action', {
              kind: 'interact_media',
              tx,
              ty,
              url: urlMedia.url,
              mode: 'auto',
              sourceName: String(sp.name || 'RADIO').slice(0, 24)
            });
          }
        }
      }
    }
  }
  if (passiveMediaNoOp && isPassive) return;
  if (spoken) {
    const fnt = fontOverride || mem.font || opts.font || 'BLACKWHITE';
    if (step.thought) {
      pushSpeechBubble({
        target: 'player',
        key: '__player_thought__',
        text: spoken,
        style: 'thought',
        font: fnt
      });
    } else {
      const speakerLabel = opts.unnamed ? '' : (sp.name || 'NPC');
      pushSpeechBubble({
        target: 'world',
        key: 'int_' + key,
        wx,
        wy,
        text: spoken,
        speaker: speakerLabel,
        style: 'speech',
        font: fnt
      });
      SFX.playPixoVoice((spoken.length + Math.floor(state.uiTime * 10)) % 12);
      emitWorldEvent('mp:action', {
        kind: 'interact_say',
        key: 'int_' + key,
        wx: Math.round(wx),
        wy: Math.round(wy),
        text: spoken.slice(0, 120),
        speaker: String(speakerLabel).slice(0, 24),
        font: fnt
      });
      // Let neighboring Interactings hear `@"ThisName" <spoken>`!
      broadcastPeerEvent(world, key, tx, ty, sp.name, {
        type: 'hears',
        peerName: sp.name,
        text: spoken
      });
    }
  }
}

export function dispatchInteractingEvent(world, key, tx, ty, sp, ev) {
  const prog = getProgram(sp);
  if (!prog || prog.ruleCount === 0) return false;
  const mem = getOrCreateMem(key);

  if (ev.type === 'hears' && !ev.peerName) mem.lastHeard = ev.text || '';
  if (ev.type === 'gets' && ev.itemName) {
    mem.lastReceived = ev.itemName;
    mem.has.add(ev.itemName.toLowerCase());
  }

  const worldCtx = buildLiveWorldCtx(world);
  const res = evaluateInteractingEvent(prog, mem, ev, worldCtx);
  if (!res || res.segments.length === 0) return false;

  mem.queue.length = 0;
  executeLiveStep(world, key, tx, ty, sp, mem, res.segments[0], ev);
  let acc = res.segments[0].delayAfter || 2.0;
  for (let i = 1; i < res.segments.length; i++) {
    mem.queue.push({
      dueAt: state.simTime + acc,
      step: res.segments[i],
      triggerEv: ev
    });
    acc += res.segments[i].delayAfter || 2.0;
  }
  return true;
}

/* Called from fx.js:interactNearby() when Space/Action is pressed near an INTERACTING tile */
export function interactWithTile(world, tx, ty, info) {
  const sp = info && info.sp;
  if (!sp || sp.type !== 'INTERACTING') return false;
  const key = info.key;
  const prog = getProgram(sp);
  const fx = getTileFxColors(sp, '#f28c38');

  if (prog && prog.ruleCount > 0) {
    const holdSp = state.equippedHoldableId ? getSpriteById(state.equippedHoldableId) : null;
    const activePocket = (!holdSp && runtime.activePocketKey && runtime.pocketItems)
      ? runtime.pocketItems.get(runtime.activePocketKey)
      : null;
    const offerName = holdSp ? holdSp.name : (activePocket ? activePocket.name : '');
    if (offerName) {
      // Try `Gets <held or pocket item>` first (vending machine / trade NPC!), then `Touches <item>`
      if (dispatchInteractingEvent(world, key, tx, ty, sp, { type: 'gets', itemName: offerName })) {
        spawnBurstParticles((tx + 0.5) * TILE, (ty + 0.5) * TILE, fx.main, 6, 42, fx.light);
        if (activePocket) {
          emitWorldEvent('pocket:consume', { key: activePocket.key, qty: 1 });
          showToast(`GAVE ${activePocket.name} TO ${sp.name}`);
        }
        return true;
      }
      if (dispatchInteractingEvent(world, key, tx, ty, sp, { type: 'touches', itemName: offerName })) {
        spawnBurstParticles((tx + 0.5) * TILE, (ty + 0.5) * TILE, fx.main, 5, 40, fx.light);
        return true;
      }
    }
    if (dispatchInteractingEvent(world, key, tx, ty, sp, { type: 'act', itemName: offerName })) {
      spawnBurstParticles((tx + 0.5) * TILE, (ty + 0.5) * TILE, fx.main, 5, 40, fx.light);
      return true;
    }
  }

  // Pressing Space next to an active Radio / TV interacting opens its Watch Modal cleanly
  const activeMedia = getActiveMediaInfo();
  if (activeMedia && activeMedia.sourceKey === key) {
    SFX.playButton('soft');
    openMediaWatchModal();
    return true;
  }

  // Legacy TOGGLE / CYCLE frame step fallback (preserves 100% backward compatibility)
  const count = Math.max(2, (sp._canvases && sp._canvases.length) || 1);
  const cur = runtime.interactFrames.get(key) || 0;
  const next = sp.subType === 'CYCLE' ? ((cur + 1) % count) : (cur === 0 ? 1 : 0);
  runtime.interactFrames.set(key, next);
  spawnBurstParticles((tx + 0.5) * TILE, (ty + 0.5) * TILE, fx.main, 5, 40, fx.light);
  return true;
}

/* Notify nearby Interactings when a projectile hits a solid Interacting tile */
export function notifyInteractingHit(world, tx, ty, itemName) {
  const key = tileKey(tx, ty);
  const id = world && world.layers && world.layers.main ? world.layers.main[key] : null;
  if (!id) return false;
  const sp = getSpriteById(id);
  if (!sp || sp.type !== 'INTERACTING') return false;
  return dispatchInteractingEvent(world, key, tx, ty, sp, {
    type: 'hits',
    itemName: itemName || ''
  });
}

/* Per-tick 60Hz update called from physics.js */
export function stepInteractingTiles(world, dt) {
  if (!world) return;

  // 1. Restore expired temporary /places tiles
  if (runtime.interactTempTiles && runtime.interactTempTiles.length > 0) {
    for (let i = runtime.interactTempTiles.length - 1; i >= 0; i--) {
      const t = runtime.interactTempTiles[i];
      if (state.simTime >= t.expiresAt) {
        const map = world.layers[t.layer];
        if (map) {
          if (t.prevId) map[t.key] = t.prevId;
          else delete map[t.key];
          setTileOrient(world, t.layer, t.key, t.prevOrient || 0);
        }
        runtime.interactTempTiles.splice(i, 1);
        invalidateWorldTileIndex();
      }
    }
  }

  // 2. Step global /countdown timer
  if (runtime.interactCountdown) {
    const cd = runtime.interactCountdown;
    cd.remaining -= dt;
    const whole = Math.ceil(cd.remaining);
    if (whole < cd.lastWhole && whole > 0) {
      cd.lastWhole = whole;
      if (!cd.invisible) showToast(`COUNTDOWN: ${whole}S`);
      dispatchSomeoneEvent(world, 'at-countdown', String(whole), 24);
    }
    if (cd.remaining <= 0) {
      runtime.interactCountdown = null;
      dispatchSomeoneEvent(world, 'finishes-countdown', '', 24);
    }
  }

  const list = runtime.interactors;
  if (!list || list.length === 0) return;

  const px = player.x + player.w * 0.5;
  const py = player.y + player.h * 0.5;
  const veilOpen = Boolean(warpFadeOverlay && warpFadeOverlay.classList.contains('open'));

  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    const sp = getSpriteById(it.id);
    if (!sp || sp.type !== 'INTERACTING') continue;
    const opts = sp.interactOpts || defaultInteractOpts();
    const prog = getProgram(sp);
    const mem = runtime.interactMem.get(it.key);

    // Step queued double-space / waits steps
    if (mem && mem.queue.length > 0 && state.simTime >= mem.queue[0].dueAt) {
      const nextItem = mem.queue.shift();
      executeLiveStep(world, it.key, it.tx, it.ty, sp, mem, nextItem.step, nextItem.triggerEv || null);
    }

    // Expire active Dynamic & fire ENDS <name>
    if (mem && mem.activeDynamic) {
      if ((state.simTime - mem.activeDynamic.startTime) >= mem.activeDynamic.duration) {
        const endedName = mem.activeDynamic.name;
        mem.activeDynamic = null;
        if (mem.queue.length === 0 && prog && prog.ruleCount > 0) {
          dispatchInteractingEvent(world, it.key, it.tx, it.ty, sp, { type: 'ends', name: endedName });
        }
      }
    }

    // Gentle ambient particles (HOT, STEAMY, BUBBLY, SHINY, BRISTLING, DRIPPING) within nearby range
    if (hasInteractingAmbientFx(opts)) {
      const fxCx = (it.tx + 0.5) * TILE;
      const fxFootY = (it.ty + 1) * TILE;
      if (Math.hypot(px - fxCx, py - fxFootY) <= 26 * TILE) {
        it.fxAcc = (it.fxAcc || 0) + dt;
        if (it.fxAcc >= 0.24) {
          it.fxAcc = 0;
          const sz = getSpriteWorldDrawSize(sp);
          const topY = fxFootY - sz;
          const halfW = sz * 0.42;
          if (opts.fxHot && Math.random() < 0.72) {
            spawnParticle(
              fxCx + (Math.random() - 0.5) * halfW * 2,
              fxFootY - sz * (0.2 + Math.random() * 0.5),
              (Math.random() - 0.5) * 14,
              -(20 + Math.random() * 20),
              0.55 + Math.random() * 0.3,
              Math.random() < 0.5 ? '#ff6a2b' : '#ffd25a',
              1.6,
              -12,
              { noDrag: true }
            );
          }
          if (opts.fxSteamy && Math.random() < 0.55) {
            spawnParticle(
              fxCx + (Math.random() - 0.5) * halfW * 1.5,
              topY + sz * 0.2,
              (Math.random() - 0.5) * 8,
              -(12 + Math.random() * 12),
              0.9 + Math.random() * 0.4,
              'rgba(232, 239, 247, 0.55)',
              2.6,
              -4,
              { noDrag: true }
            );
          }
          if (opts.fxBubbly && Math.random() < 0.55) {
            spawnParticle(
              fxCx + (Math.random() - 0.5) * halfW * 1.8,
              fxFootY - sz * 0.25,
              (Math.random() - 0.5) * 10,
              -(16 + Math.random() * 14),
              0.85 + Math.random() * 0.4,
              '#7ec3e8',
              2.2,
              -8,
              { bubble: true, airBubble: true, highlight: '#eef9ff' }
            );
          }
          if (opts.fxShiny && Math.random() < 0.58) {
            spawnParticle(
              fxCx + (Math.random() - 0.5) * sz * 0.9,
              topY + Math.random() * sz * 0.85,
              0,
              -4,
              0.42 + Math.random() * 0.25,
              '#ffe8a3',
              1.5,
              0,
              { glimmer: true, noDrag: true }
            );
          }
          if (opts.fxBristling && Math.random() < 0.68) {
            const ang = Math.random() * Math.PI * 2;
            const rad = sz * 0.32;
            spawnParticle(
              fxCx + Math.cos(ang) * rad,
              topY + sz * 0.5 + Math.sin(ang) * rad,
              Math.cos(ang) * (24 + Math.random() * 18),
              Math.sin(ang) * (24 + Math.random() * 18),
              0.30 + Math.random() * 0.16,
              Math.random() < 0.5 ? '#ffd48c' : '#a8e6ff',
              1.4,
              0
            );
          }
          if (opts.fxDripping && Math.random() < 0.48) {
            const cols = getTileFxColors(sp, '#6ec6ff');
            spawnParticle(
              fxCx + (Math.random() - 0.5) * halfW * 1.5,
              topY + sz * 0.55,
              0,
              8,
              0.55 + Math.random() * 0.2,
              cols.bright || '#6ec6ff',
              1.5,
              150,
              { noDrag: true }
            );
          }
        }
      }
    }

    if (!prog || prog.ruleCount === 0) continue;

    // Blueprint incoming wire rising edge -> `activated` + `sees @<src> activates`
    if (runtime.poweredTargets.has(it.key) && !runtime.prevPoweredTargets.has(it.key)) {
      let srcName = 'activator';
      if (Array.isArray(world.wires)) {
        const w = world.wires.find(wire => wire && wire.to === it.key);
        if (w && world.layers && world.layers.main && world.layers.main[w.from]) {
          const sSp = getSpriteById(world.layers.main[w.from]);
          if (sSp) srcName = sSp.name;
        }
      }
      if (!dispatchInteractingEvent(world, it.key, it.tx, it.ty, sp, { type: 'activated' })) {
        if (!dispatchInteractingEvent(world, it.key, it.tx, it.ty, sp, { type: 'peer-action', peerName: srcName, action: 'activates' })) {
          dispatchInteractingEvent(world, it.key, it.tx, it.ty, sp, { type: 'someone', sub: 'activates', value: srcName });
        }
      }
    }

    // Area-wide `When someone arrives` triggers once per area visit after warp veil settles (anywhere in the area, never re-firing when walking around!)
    if (!player.dead && !veilOpen && prog.hasArrivesTrigger) {
      const mArr = mem || getOrCreateMem(it.key);
      if (!mArr.wasArrived) {
        mArr.wasArrived = true;
        dispatchInteractingEvent(world, it.key, it.tx, it.ty, sp, { type: 'someone', sub: 'arrives', value: '' });
      }
    }

    // Spatial triggers (only compute when player alive and program uses spatial rules)
    if (player.dead || !prog.hasSpatialTriggers) continue;

    const m = mem || getOrCreateMem(it.key);
    const cx = (it.tx + 0.5) * TILE;
    const cy = (it.ty + 0.5) * TILE;
    const distTiles = Math.hypot(px - cx, py - cy) / TILE;
    const nearR = clamp(Number(opts.range) || 4, 2, 10);
    const approachR = Math.max(6, nearR + 2.5);

    const isApproach = distTiles <= approachR;
    const isNear = distTiles <= nearR;
    const isReach =
      player.x + player.w > it.tx * TILE - 1 &&
      player.x < (it.tx + 1) * TILE + 1 &&
      player.y + player.h > it.ty * TILE - 1 &&
      player.y < (it.ty + 1) * TILE + 1;

    if (isApproach && !m.wasApproach) {
      dispatchInteractingEvent(world, it.key, it.tx, it.ty, sp, { type: 'approaches' });
    }
    if (isNear && !m.wasNear) {
      dispatchInteractingEvent(world, it.key, it.tx, it.ty, sp, { type: 'nears' });
    }
    if (isReach && !m.wasReach) {
      dispatchInteractingEvent(world, it.key, it.tx, it.ty, sp, { type: 'reaches' });
    }
    if (isReach && player.vy < -60 && !m.enteredCdUntil) {
      if (dispatchInteractingEvent(world, it.key, it.tx, it.ty, sp, { type: 'entered' })) {
        m.enteredCdUntil = state.simTime + 0.6;
      }
    }
    if (m.enteredCdUntil && state.simTime >= m.enteredCdUntil) {
      m.enteredCdUntil = 0;
    }

    if (isReach && Math.abs(player.vx) < 6 && Math.abs(player.vy) < 6 && player.grounded) {
      m.standStillTime += dt;
      if (m.standStillTime >= 0.7 && !m.viewedFired) {
        m.viewedFired = true;
        dispatchInteractingEvent(world, it.key, it.tx, it.ty, sp, { type: 'viewed' });
      }
    } else {
      m.standStillTime = 0;
      m.viewedFired = false;
    }

    m.wasApproach = isApproach;
    m.wasNear = isNear;
    m.wasReach = isReach;
  }
}

function dispatchSomeoneEvent(world, sub, value = '', maxTiles = 14) {
  const list = runtime.interactors;
  if (!list || list.length === 0) return;
  const px = player.x + player.w * 0.5;
  const py = player.y + player.h * 0.5;
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    const distTiles = Math.hypot((it.tx + 0.5) * TILE - px, (it.ty + 0.5) * TILE - py) / TILE;
    if (distTiles > maxTiles) continue;
    const sp = getSpriteById(it.id);
    if (!sp) continue;
    dispatchInteractingEvent(world, it.key, it.tx, it.ty, sp, { type: 'someone', sub, value });
  }
}

function handleBuiltInChatCommands(rawText) {
  const trimmed = String(rawText || '').trim();
  const low = trimmed.toLowerCase();

  if (low === 'mystates!') {
    const stList = Array.from(runtime.playerStates);
    const numList = Object.entries(runtime.playerNumbers).map(([k, v]) => `${k}=${v}`);
    const possList = Array.from(runtime.playerPossessions);
    const parts = [];
    parts.push(`STATES: ${stList.length ? stList.join(', ') : 'none'}`);
    if (numList.length) parts.push(`NUMS: ${numList.join(', ')}`);
    if (possList.length) parts.push(`ITEMS: ${possList.join(', ')}`);
    pushSpeechBubble({
      target: 'player',
      key: '__player_thought__',
      text: parts.join(' | '),
      style: 'thought'
    });
    return true;
  }

  let m = trimmed.match(/^theyare\s+(.+?)!$/i);
  if (m) {
    const st = m[1].trim().toLowerCase();
    if (st) {
      runtime.playerStates.add(st);
      showToast('STATE SET: ' + st.toUpperCase());
      return true;
    }
  }
  m = trimmed.match(/^theyarent\s+(.+?)!$/i);
  if (m) {
    const st = m[1].trim().toLowerCase();
    if (st === '*') runtime.playerStates.clear();
    else if (st) runtime.playerStates.delete(st);
    showToast('STATE CLEARED: ' + st.toUpperCase());
    return true;
  }
  m = trimmed.match(/^dontpossess\s+(.+?)!$/i);
  if (m) {
    const it = m[1].trim().toLowerCase();
    if (it === '*') runtime.playerPossessions.clear();
    else if (it) runtime.playerPossessions.delete(it);
    showToast('REMOVED POSSESSION: ' + it.toUpperCase());
    return true;
  }
  return false;
}

export function initInteractingRuntime() {
  if (initialized) return;
  initialized = true;
  initMediaPlayer();

  onWorldEvent('player:say', payload => {
    if (!payload || !payload.text || state.mode !== 'PLAY') return;
    const text = payload.text;
    if (handleBuiltInChatCommands(text)) return;

    const world = getActiveWorld();
    const list = runtime.interactors;
    if (!world || !list || list.length === 0) return;

    const px = player.x + player.w * 0.5;
    const py = player.y + player.h * 0.5;
    const isShout = text.length >= 3 && text === text.toUpperCase() && /[A-Z]/.test(text);

    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      const sp = getSpriteById(it.id);
      if (!sp) continue;
      const opts = sp.interactOpts || defaultInteractOpts();
      const rangeTiles = clamp(Number(opts.range) || 4, 2, 10);
      const distTiles = Math.hypot((it.tx + 0.5) * TILE - px, (it.ty + 0.5) * TILE - py) / TILE;

      let matched = false;
      if (distTiles <= rangeTiles + 1.5) {
        matched = dispatchInteractingEvent(world, it.key, it.tx, it.ty, sp, {
          type: 'hears',
          text
        });
      }
      if (!matched && distTiles <= 14) {
        if (isShout) {
          matched = dispatchInteractingEvent(world, it.key, it.tx, it.ty, sp, {
            type: 'someone',
            sub: 'shouts',
            value: text
          });
        }
        if (!matched) {
          dispatchInteractingEvent(world, it.key, it.tx, it.ty, sp, {
            type: 'someone',
            sub: 'says',
            value: text
          });
        }
      }
    }
  });

  onWorldEvent('player:motion', payload => {
    if (!payload || state.mode !== 'PLAY') return;
    const world = getActiveWorld();
    const name = payload.name || '';
    const list = runtime.interactors;
    if (!world || !list || list.length === 0) return;
    const px = player.x + player.w * 0.5;
    const py = player.y + player.h * 0.5;
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      const sp = getSpriteById(it.id);
      if (!sp) continue;
      const rangeTiles = clamp(Number((sp.interactOpts && sp.interactOpts.range) || 4), 2, 10);
      const distTiles = Math.hypot((it.tx + 0.5) * TILE - px, (it.ty + 0.5) * TILE - py) / TILE;
      if (distTiles <= rangeTiles + 2) {
        dispatchInteractingEvent(world, it.key, it.tx, it.ty, sp, { type: 'sees', verb: name });
      }
      if (distTiles <= 14) {
        dispatchInteractingEvent(world, it.key, it.tx, it.ty, sp, { type: 'someone', sub: 'does', value: name });
      }
    }
  });

  onWorldEvent('player:event', payload => {
    if (!payload || !payload.sub || state.mode !== 'PLAY') return;
    const world = getActiveWorld();
    if (!world) return;
    dispatchSomeoneEvent(world, payload.sub, payload.value || '', 14);
  });

  onWorldEvent('player:jump', () => {
    if (state.mode !== 'PLAY') return;
    const world = getActiveWorld();
    if (world) dispatchSomeoneEvent(world, 'jumps', '', 14);
  });

  onWorldEvent('player:death', () => {
    if (state.mode !== 'PLAY') return;
    const world = getActiveWorld();
    if (world) dispatchSomeoneEvent(world, 'dies', '', 18);
  });

  onWorldEvent('dynamic:activate', payload => {
    if (!payload || state.mode !== 'PLAY') return;
    const world = getActiveWorld();
    if (world) dispatchSomeoneEvent(world, 'activates', payload.name || '', 14);
  });

  onWorldEvent('player:play-note', payload => {
    if (!payload || state.mode !== 'PLAY') return;
    const world = getActiveWorld();
    const list = runtime.interactors;
    if (!world || !list || list.length === 0) return;

    const px = player.x + player.w * 0.5;
    const py = player.y + player.h * 0.5;
    const recentNotes = Array.isArray(payload.recentNotes) ? payload.recentNotes : [];
    const instName = payload.instrumentName || '';

    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      const sp = getSpriteById(it.id);
      if (!sp) continue;
      const opts = sp.interactOpts || defaultInteractOpts();
      const rangeTiles = clamp(Number(opts.range) || 4, 2, 10);
      const distTiles = Math.hypot((it.tx + 0.5) * TILE - px, (it.ty + 0.5) * TILE - py) / TILE;

      let matched = false;
      if (distTiles <= rangeTiles + 4) {
        matched = dispatchInteractingEvent(world, it.key, it.tx, it.ty, sp, {
          type: 'hears-notes',
          recentNotes,
          instrumentName: instName
        });
      }
      if (!matched && distTiles <= 14) {
        matched = dispatchInteractingEvent(world, it.key, it.tx, it.ty, sp, {
          type: 'someone',
          sub: 'plays-notes',
          recentNotes,
          value: recentNotes.map(n => n.note).join(' ')
        });
      }
      if (!matched && distTiles <= 14) {
        dispatchInteractingEvent(world, it.key, it.tx, it.ty, sp, {
          type: 'someone',
          sub: 'plays',
          value: instName
        });
      }
    }
  });
}
