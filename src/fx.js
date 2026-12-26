import { SFX } from './audio.js';
import { getWearableSlot, isHoldableInstrument, PLAYER_CAM_Y_OFFSET, STARTER_TILE_ID, SURFACE_PARTICLE_COLORS, TILE } from './constants.js';
import { dialogueBox, showToast } from './dom.js';
import { emitWorldEvent } from './events.js';
import { HUB_HOME_DEST_TOKEN } from './hubworld.js';
import { interactWithTile } from './interactingRuntime.js';
import { stepMotionEffectList } from './motionEngine.js';
import { capturePlayerVisualSnapshot, spawnCharDepartureGhost, triggerGearAnim, triggerPlayerTransition } from './renderer.js';
import {
  camera,
  equipWearableSprite,
  findLandmarkByName,
  getActiveWorld,
  getHomePersonalWorld,
  getSpriteById,
  isWearableEquipped,
  keys,
  player,
  pointer,
  resolveWarpDestination,
  runtime,
  state,
  worldFX
} from './state.js';
import { savePrefsNow } from './storage.js';
import { renderSidebar } from './ui/sidebar.js';
import { openInstrumentDock } from './ui/instrumentPlay.js';
import { updateTopUI } from './ui/topbar.js';
import { clamp, getTileFxColors, orientToTransform, transformOrientVec } from './utils.js';
import {
  findNearbySeat,
  findSafeTeleportTile,
  getMainTileInfo,
  getMainTileType,
  getTileOrient,
  hideDialogue,
  isFullSolidAt,
  openViewable,
  resolveTransformingBigCell,
  screenToWorld,
  showDialogue,
  tileKey
} from './world.js';

function surfaceDustColor(matOrSlip, blockColor = null, fallback = '#8a94a8') {
  if (blockColor) return blockColor;
  if (typeof matOrSlip === 'boolean') return matOrSlip ? '#b4d6f5' : fallback;
  return (matOrSlip && SURFACE_PARTICLE_COLORS[matOrSlip]) || fallback;
}

/* =========================================================================
   PARTICLE & TILE ANIMATION FX HELPERS
   ========================================================================= */
export function spawnParticle(x, y, vx, vy, maxLife, color, size = 1.5, gravity = 180, opts = null) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(maxLife) || maxLife <= 0) return;
  if (worldFX.particles.length > 420) {
    worldFX.particles.shift();
  }
  worldFX.particles.push({
    x,
    y,
    vx: Number.isFinite(vx) ? vx : 0,
    vy: Number.isFinite(vy) ? vy : 0,
    life: maxLife,
    maxLife,
    color,
    highlight: (opts && opts.highlight) || null,
    size,
    gravity: Number.isFinite(gravity) ? gravity : 0,
    noDrag: Boolean(opts && opts.noDrag),
    streak: Boolean(opts && opts.streak),
    bubble: Boolean(opts && opts.bubble),
    airBubble: Boolean(opts && opts.airBubble),
    glimmer: Boolean(opts && opts.glimmer),
    zzz: Boolean(opts && opts.zzz),
    heart: Boolean(opts && opts.heart),
    note: Boolean(opts && opts.note),
    phase: (opts && Number.isFinite(opts.phase)) ? opts.phase : (Math.random() * Math.PI * 2)
  });
}

export function spawnBurstParticles(x, y, color, count = 8, speed = 60, secondaryColor = null) {
  for (let i = 0; i < count; i++) {
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
    const spd = speed * (0.45 + Math.random() * 0.65);
    const col = (secondaryColor && (i % 3 === 1)) ? secondaryColor : color;
    spawnParticle(
      x + (Math.random() - 0.5) * 3,
      y + (Math.random() - 0.5) * 3,
      Math.cos(angle) * spd,
      Math.sin(angle) * spd - 14,
      0.22 + Math.random() * 0.22,
      col,
      Math.random() > 0.5 ? 2 : 1.5,
      150
    );
  }
}

export function spawnRunDust(x, y, moveDir, surfaceSound = 'DEFAULT', isKick = false, blockColor = null) {
  const count = isKick ? 4 : 2;
  const color = surfaceDustColor(surfaceSound, blockColor, '#8a94a8');
  const dir = moveDir || 1;
  for (let i = 0; i < count; i++) {
    spawnParticle(
      x + (Math.random() - 0.5) * 4,
      y - 1 - Math.random() * 2,
      -dir * (14 + Math.random() * (isKick ? 32 : 20)) + (Math.random() - 0.5) * 10,
      -(12 + Math.random() * (isKick ? 26 : 16)),
      0.18 + Math.random() * 0.16,
      color,
      Math.random() > 0.45 ? 2 : 1,
      85
    );
  }
}

export function spawnLandingDust(x, y, impact = 0.5, surfaceSound = 'DEFAULT', blockColor = null) {
  const count = Math.round(4 + impact * 6);
  const color = surfaceDustColor(surfaceSound, blockColor, '#9aa4b8');
  for (let i = 0; i < count; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const spread = 18 + Math.random() * (34 + impact * 28);
    spawnParticle(
      x + side * (2 + Math.random() * 4),
      y - 1,
      side * spread,
      -(14 + Math.random() * (26 + impact * 18)),
      0.22 + Math.random() * 0.2,
      color,
      Math.random() > 0.4 ? 2 : 1.5,
      140
    );
  }
}

/* Grant an item attached to a TRANSFORMING Big Thing (HOLDABLE or WEARABLE) */
export function grantBigThingReward(sp, layer, key, tx, ty, fromInteract = false) {
  if (!sp || sp.type !== 'BIG_THING' || sp.subType !== 'TRANSFORMING') return false;
  const giveId = sp.bigOpts && sp.bigOpts.giveItemId;
  if (!giveId) return false;
  const rewardSp = getSpriteById(giveId);
  if (!rewardSp || (rewardSp.type !== 'HOLDABLE' && rewardSp.type !== 'WEARABLE')) return false;

  const info = resolveTransformingBigCell(sp, layer, key);
  const len = (sp._canvases && sp._canvases.length) || 1;
  const isRewardCell = len <= 1 || info.cellIdx === len - 1;
  if (!fromInteract && !isRewardCell) return false;
  if (!fromInteract && info.entry && info.entry.grantedCycle === info.cycleNum) return false;

  const alreadyEquipped = rewardSp.type === 'HOLDABLE'
    ? state.equippedHoldableId === rewardSp.id
    : isWearableEquipped(rewardSp.id);
  if (!fromInteract && alreadyEquipped) {
    if (info.entry) info.entry.grantedCycle = info.cycleNum;
    return false;
  }

  if (rewardSp.type === 'HOLDABLE') {
    const prevHold = state.equippedHoldableId ? getSpriteById(state.equippedHoldableId) : null;
    state.equippedHoldableId = rewardSp.id;
    triggerGearAnim('HOLD', prevHold && prevHold.id !== rewardSp.id ? 'swap' : 'equip', {
      prevSprite: prevHold && prevHold.id !== rewardSp.id ? prevHold : null,
      nextSprite: rewardSp,
      silent: true
    });
  } else {
    const wSlot = getWearableSlot(rewardSp);
    const prevWearId = state.equippedWearables && state.equippedWearables[wSlot];
    const prevWear = prevWearId ? getSpriteById(prevWearId) : null;
    equipWearableSprite(rewardSp);
    triggerGearAnim(wSlot, prevWear && prevWear.id !== rewardSp.id ? 'swap' : 'equip', {
      prevSprite: prevWear && prevWear.id !== rewardSp.id ? prevWear : null,
      nextSprite: rewardSp,
      silent: true
    });
  }
  if (info.entry) info.entry.grantedCycle = info.cycleNum;

  const fxCols = getTileFxColors(rewardSp, '#f28c38');
  spawnBurstParticles(tx * TILE + TILE * 0.5, ty * TILE, fxCols.bright, 10, 58, fxCols.main);
  SFX.playCollect();
  showToast('RECEIVED ' + rewardSp.name);
  savePrefsNow();
  updateTopUI();
  renderSidebar();
  return true;
}

export function catchThrownHoldable(holdSp, wx, wy) {
  if (!holdSp || holdSp.type !== 'HOLDABLE') return false;
  const prevHold = state.equippedHoldableId ? getSpriteById(state.equippedHoldableId) : null;
  state.equippedHoldableId = holdSp.id;
  triggerGearAnim('HOLD', prevHold && prevHold.id !== holdSp.id ? 'swap' : 'equip', {
    prevSprite: prevHold && prevHold.id !== holdSp.id ? prevHold : null,
    nextSprite: holdSp,
    silent: true
  });
  const fxCols = getTileFxColors(holdSp, '#f28c38');
  spawnBurstParticles(wx, wy, fxCols.bright, 10, 56, fxCols.main);
  SFX.playCollect();
  savePrefsNow();
  updateTopUI();
  renderSidebar();
  return true;
}

export function unequipHeldItem() {
  if (!state.equippedHoldableId) return false;
  const holdSp = getSpriteById(state.equippedHoldableId);
  state.equippedHoldableId = null;
  runtime.swingLine = null;
  runtime.holdSwingTimer = 0;
  triggerGearAnim('HOLD', 'unequip', { prevSprite: holdSp });
  savePrefsNow();
  updateTopUI();
  renderSidebar();
  return true;
}

export function engageSeat(seat) {
  if (!seat) return false;
  const flipSeat = orientToTransform(seat.orient || 0).flip;
  const seatFacing = seat.orient ? (flipSeat ? -1 : 1) : player.facing;
  const seatSp = seat.id && seat.id !== STARTER_TILE_ID ? getSpriteById(seat.id) : null;
  const seatFx = getTileFxColors(seatSp || seat.id, '#f6e4d2');
  runtime.seated = {
    tx: seat.tx,
    ty: seat.ty,
    layer: seat.layer,
    key: seat.key,
    id: seat.id,
    mode: seat.mode,
    facing: seatFacing,
    solidTop: seat.solidTop,
    baseY: typeof seat.baseY === 'number' ? seat.baseY : seat.seatY
  };
  runtime.swingLine = null;
  runtime.mount = null;
  player.x = seat.seatX;
  player.y = seat.seatY;
  player.prevX = player.x;
  player.prevY = player.y;
  player.vx = 0;
  player.vy = 0;
  player.facing = seatFacing;
  player.grounded = true;
  player.climbing = false;
  player.onWalkableBack = false;
  player.sitting = seat.mode === 'SIT';
  player.laying = seat.mode === 'LAY';
  player.sleepZTimer = 0.6;
  player.scaleX = 1.14;
  player.scaleY = 0.86;
  SFX.playSit(seat.mode === 'LAY');
  spawnBurstParticles(player.x + player.w * 0.5, player.y + player.h * 0.75, seatFx.light, 5, 34, seatFx.main);
  return true;
}

export function releaseSeat(withHop = false) {
  if (!runtime.seated) return false;
  const prevSeated = runtime.seated;
  runtime.seated = null;
  runtime.seatCd = 0.35;
  runtime.seatNeedsDownRelease = Boolean(keys.down);
  player.sitting = false;
  player.laying = false;
  player.scaleX = 0.90;
  player.scaleY = 1.12;
  if (!withHop && typeof prevSeated.baseY === 'number' && player.y < prevSeated.baseY) {
    player.y = prevSeated.baseY;
    player.prevY = player.y;
  }
  if (withHop) {
    player.vy = -85;
    player.grounded = false;
  }
  return true;
}

export function triggerTileAnim(layer, tx, ty, expectedMode, fromRemote = false) {
  const world = getActiveWorld();
  const key = tileKey(tx, ty);
  const id = world.layers[layer] && world.layers[layer][key];
  if (!id || id === STARTER_TILE_ID) return false;
  const sp = getSpriteById(id);
  if (!sp || !sp._canvases || sp._canvases.length <= 1) return false;
  if (sp.animMode !== expectedMode) return false;
  const trigKey = `${layer}:${key}`;
  if (!worldFX.tileTriggers.has(trigKey)) {
    worldFX.tileTriggers.set(trigKey, { startTime: state.simTime });
    if (!fromRemote && expectedMode === 'INTERACT') {
      emitWorldEvent('mp:action', { kind: 'tile_anim', layer, tx, ty });
    }
  }
  return true;
}

export function toggleActivatorSwitch(world, tx, ty, opts = null) {
  const fromRemote = Boolean(opts && opts.fromRemote);
  const silent = Boolean(opts && opts.silent);
  const hasForce = Boolean(opts && typeof opts.forceState === 'boolean');
  const key = tileKey(tx, ty);
  const swInfo = getMainTileInfo(world, tx, ty);
  const actOpts = swInfo && swInfo.sp && swInfo.sp.actOpts;
  const mode = (actOpts && actOpts.switchMode) || 'TOGGLE';
  let nextOn;
  if (mode === 'TIMED') {
    nextOn = hasForce ? opts.forceState : true;
    runtime.activators.set(key, nextOn);
    if (nextOn) runtime.switchTimers.set(key, Math.max(0.5, Number(actOpts.duration) || 3));
    else runtime.switchTimers.delete(key);
  } else if (mode === 'PULSE') {
    nextOn = hasForce ? opts.forceState : true;
    runtime.activators.set(key, nextOn);
    if (nextOn) runtime.switchTimers.set(key, 0.35);
    else runtime.switchTimers.delete(key);
  } else {
    nextOn = hasForce ? opts.forceState : !Boolean(runtime.activators.get(key));
    runtime.activators.set(key, nextOn);
    runtime.switchTimers.delete(key);
  }
  if (!silent) {
    SFX.playSwitch(nextOn);
    const swFx = getTileFxColors(swInfo, nextOn ? '#f28c38' : '#8b94a6');
    spawnBurstParticles(
      tx * TILE + TILE * 0.5,
      ty * TILE + TILE * 0.5,
      nextOn ? swFx.light : swFx.main,
      7,
      50,
      swFx.secondary
    );
  }
  if (!fromRemote) {
    emitWorldEvent('mp:action', { kind: 'switch', tx, ty, on: nextOn });
  }

  // If this switch has explicit wires in world.wires, let the wire network drive ONLY its wired targets
  const hasExplicitWires = Array.isArray(world.wires) && world.wires.some(w => w.from === key);
  if (hasExplicitWires) return;

  const wiredTargets = new Set();
  if (Array.isArray(world.wires)) {
    for (let i = 0; i < world.wires.length; i++) wiredTargets.add(world.wires[i].to);
  }

  // Legacy unwired switch fallback: toggle nearby unwired DOOR & CHANGE tiles within 14 tiles
  for (const k in world.layers.main) {
    if (wiredTargets.has(k)) continue;
    const id = world.layers.main[k];
    if (!id || id === STARTER_TILE_ID) continue;
    const sp = getSpriteById(id);
    if (!sp || sp.type !== 'ACTIVATOR') continue;
    if (sp.subType !== 'DOOR' && sp.subType !== 'CHANGE') continue;
    const comma = k.indexOf(',');
    if (comma === -1) continue;
    const dtx = parseInt(k.slice(0, comma), 10);
    const dty = parseInt(k.slice(comma + 1), 10);
    if (Math.hypot(dtx - tx, dty - ty) <= 14) {
      if (sp.subType === 'DOOR') {
        if (nextOn) runtime.doorsOpen.add(k);
        else runtime.doorsOpen.delete(k);
      } else {
        if (nextOn) runtime.activatedTiles.add(k);
        else runtime.activatedTiles.delete(k);
      }
      const dFx = getTileFxColors(sp, nextOn ? '#f6e4d2' : '#5d6575');
      spawnBurstParticles(
        dtx * TILE + TILE * 0.5,
        dty * TILE + TILE * 0.5,
        nextOn ? dFx.light : dFx.main,
        5,
        38,
        dFx.secondary
      );
    }
  }
}

export function spawnWaterBubble(x, y, vx = 0, vy = -26, maxLife = 0.72, liquidCols = null) {
  const baseCol = liquidCols ? liquidCols.main : '#7ec3e8';
  const lightCol = liquidCols ? liquidCols.light : '#8ed2f5';
  const hiCol = liquidCols ? liquidCols.bright : '#eef9ff';
  spawnParticle(
    x,
    y,
    vx + (Math.random() - 0.5) * 10,
    vy - Math.random() * 14,
    maxLife * (0.75 + Math.random() * 0.5),
    Math.random() > 0.4 ? lightCol : baseCol,
    Math.random() > 0.45 ? 2 : 1.5,
    -34,
    { bubble: true, noDrag: false, highlight: hiCol }
  );
}

export function spawnLiquidSplash(x, y, exiting = false, impact = 0.65, mode = 'surface', liquidCols = null) {
  const imp = clamp(impact, 0.3, 1.2);
  const baseCol = liquidCols ? liquidCols.main : '#7ec3e8';
  const lightCol = liquidCols ? liquidCols.light : '#b2e1fa';
  const brightCol = liquidCols ? liquidCols.bright : '#eef9ff';

  // Only emit top waterline wave ripples & splash crowns when actually breaking the top surface
  if (mode === 'surface') {
    if (worldFX.waterRipples.length >= 16) worldFX.waterRipples.shift();
    worldFX.waterRipples.push({
      x,
      y,
      timer: 0,
      maxTimer: exiting ? (0.30 + imp * 0.12) : (0.36 + imp * 0.16),
      maxRx: exiting ? (9 + imp * 8) : (11 + imp * 11),
      crownH: exiting ? (4 + imp * 3.5) : (6 + imp * 5.5),
      color: baseCol,
      waveColor: lightCol,
      crownColor: brightCol
    });
  }

  // Lightweight crisp pixel splash droplets oriented to the actual entry/exit surface
  const isBottom = mode === 'bottom';
  const isSide = mode === 'side';
  const dropCount = isBottom || isSide
    ? Math.round(4 + imp * 3)
    : Math.round((exiting ? 6 : 8) + imp * (exiting ? 3 : 4));

  for (let i = 0; i < dropCount; i++) {
    const side = (i / Math.max(1, dropCount - 1)) * 2 - 1;
    const isFoam = i % 3 === 0;
    let spreadX;
    let launchY;
    let spawnY = y;

    if (isBottom) {
      spreadX = side * (22 + imp * 26) + (Math.random() - 0.5) * 12;
      launchY = (exiting ? 18 : 6) + Math.random() * (24 + imp * 18);
      spawnY = y + Math.random() * 2;
    } else if (isSide) {
      spreadX = side * (16 + imp * 22) + (Math.random() - 0.5) * 10;
      launchY = -(12 + Math.random() * 24);
      spawnY = y + (Math.random() - 0.5) * 6;
    } else {
      spreadX = side * (20 + imp * 36) + (Math.random() - 0.5) * 14;
      const centerLift = 1 - Math.abs(side) * 0.38;
      launchY = -((exiting ? 42 : 50) + imp * (exiting ? 38 : 50)) * centerLift * (0.72 + Math.random() * 0.4);
      spawnY = y - Math.random() * 2;
    }

    spawnParticle(
      x + side * (3 + Math.random() * 3),
      spawnY,
      spreadX,
      launchY,
      0.24 + Math.random() * (0.18 + imp * 0.1),
      isFoam ? brightCol : (i % 2 === 0 ? baseCol : lightCol),
      isFoam ? 1.5 : (Math.random() > 0.5 ? 2 : 1.5),
      235,
      { noDrag: true }
    );
  }

  // On plunge/underwater entry, pull a few light bubbles inside the liquid to drift upward
  if (!exiting) {
    const bCount = Math.round(2 + imp * 2);
    const bubbleBaseY = isBottom ? (y - 5) : (y + 3);
    for (let i = 0; i < bCount; i++) {
      spawnWaterBubble(
        x + (Math.random() - 0.5) * 9,
        bubbleBaseY + (isBottom ? -Math.random() * 5 : Math.random() * (5 + imp * 4)),
        (Math.random() - 0.5) * 14,
        -(12 + Math.random() * 14),
        0.48 + Math.random() * 0.35,
        liquidCols
      );
    }
  }
}

export function teleportPlayerToTile(world, rawTx, rawTy, opts = null) {
  if (!world) return false;
  const safe = (opts && opts.exact) ? { tx: Math.round(rawTx), ty: Math.round(rawTy) } : findSafeTeleportTile(world, rawTx, rawTy);
  const fxColor = (opts && opts.color) || '#f28c38';
  const fxLight = (opts && opts.light) || '#ffd7a8';

  const fromX = player.x;
  const fromY = player.y;
  const departSnap = capturePlayerVisualSnapshot();
  spawnCharDepartureGhost('warp_out', departSnap, { color: fxColor, light: fxLight, showNameplate: false, silent: true });
  spawnBurstParticles(player.x + player.w * 0.5, player.y + player.h * 0.5, fxColor, 10, 62, fxLight);
  player.x = safe.tx * TILE;
  player.y = safe.ty * TILE;
  player.prevX = player.x;
  player.prevY = player.y;
  player.vx = 0;
  player.vy = 0;
  player.grounded = false;
  player.climbing = false;
  player.sitting = false;
  player.laying = false;
  player.fallTimer = 0;
  player.fallStartY = player.y;
  player.fallDist = 0;
  player.lastSafePos = { x: player.x, y: player.y, valid: true };
  runtime.swingLine = null;
  runtime.seated = null;
  runtime.teleportCd = 0.65;
  world.playerPos = { x: player.x, y: player.y };

  camera.x = player.x + player.w * 0.5;
  camera.y = player.y + player.h * 0.5 - PLAYER_CAM_Y_OFFSET;
  camera.lookAheadX = 0;
  camera.buildRecenter = false;

  if (!opts || opts.playSfx !== false) SFX.playPortal();
  triggerPlayerTransition('warp_in', { color: fxColor, light: fxLight, silent: true });
  spawnBurstParticles(player.x + player.w * 0.5, player.y + player.h * 0.5, fxLight, 12, 74, fxColor);
  worldFX.interactRings.push({ x: player.x + player.w * 0.5, y: player.y + player.h * 0.5, timer: 0, maxTimer: 0.34 });
  emitWorldEvent('mp:peer-fx', {
    kind: 'warp',
    fromX: Math.round(fromX),
    fromY: Math.round(fromY),
    toX: Math.round(player.x),
    toY: Math.round(player.y),
    color: fxColor,
    light: fxLight
  });
  if (opts && opts.toast) showToast(opts.toast);
  return true;
}

export function teleportFromPortal(world, srcTx, srcTy, portalId, subType = 'PORTAL') {
  const srcKey = tileKey(srcTx, srcTy);
  // Wireable TRANSPORTING portals stay locked until powered when wired
  if (runtime.wiredTargets && runtime.wiredTargets.has(srcKey) && !runtime.poweredTargets.has(srcKey)) {
    runtime.teleportCd = 0.45;
    SFX.playError();
    showToast('PORTAL LOCKED (NEEDS POWER)');
    return false;
  }

  const portalSp = getSpriteById(portalId);
  const pFx = getTileFxColors(portalSp, '#f28c38');
  const rawDest = String((portalSp && portalSp.customText) || '').replace(/\r?\n/g, ' ').trim();

  // Built-in Hubworld "Home Portal" returns the player to their latest personal world
  if (rawDest === HUB_HOME_DEST_TOKEN) {
    const home = getHomePersonalWorld();
    if (home) {
      runtime.teleportCd = 0.85;
      spawnBurstParticles(player.x + player.w * 0.5, player.y + player.h * 0.5, pFx.main, 12, 68, pFx.light);
      emitWorldEvent('world:warp-request', {
        worldId: home.id,
        isPortal: true,
        fromWorldId: world.id,
        fromWorldName: world.name,
        fxColors: pFx,
        toast: `RETURNED HOME · ${home.name}`
      });
      return true;
    }
  }

  // Cross-area / Subarea / Named Landmark destination via customText
  if (rawDest) {
    const resolved = resolveWarpDestination(rawDest, world);
    if (!resolved || !resolved.world) {
      runtime.teleportCd = 0.5;
      SFX.playError();
      showToast(`DESTINATION NOT FOUND: ${rawDest.toUpperCase().slice(0, 22)}`);
      return false;
    }

    if (resolved.world.id === world.id) {
      if (resolved.landmark) {
        const lm = findLandmarkByName(world, resolved.landmark);
        if (!lm) {
          runtime.teleportCd = 0.5;
          SFX.playError();
          showToast(`PLACE NOT FOUND: ${resolved.landmark.toUpperCase().slice(0, 22)}`);
          return false;
        }
        teleportPlayerToTile(world, lm.tx, lm.ty, {
          color: pFx.main,
          light: pFx.light,
          toast: `WARPED TO ${lm.name}`
        });
        return true;
      }
      // Same world with no landmark falls through to paired portal linking below
    } else {
      runtime.teleportCd = 0.85;
      spawnBurstParticles(player.x + player.w * 0.5, player.y + player.h * 0.5, pFx.main, 12, 68, pFx.light);
      emitWorldEvent('world:warp-request', {
        worldId: resolved.world.id,
        landmark: resolved.landmark || '',
        portalId,
        isPortal: true,
        subType,
        fromWorldId: world.id,
        fromWorldName: world.name,
        fxColors: pFx
      });
      return true;
    }
  }

  const portals = [];
  for (const k in world.layers.main) {
    if (world.layers.main[k] === portalId) {
      const comma = k.indexOf(',');
      portals.push({
        key: k,
        tx: parseInt(k.slice(0, comma), 10),
        ty: parseInt(k.slice(comma + 1), 10)
      });
    }
  }
  if (portals.length < 2) {
    SFX.playError();
    showToast('PLACE 2+ PORTALS OR SET DESTINATION');
    return false;
  }

  // Canonical portal rule: prefer the nearest linked portal within 25 tiles; fall back to cycling all linked portals
  const others = portals.filter(p => !(p.tx === srcTx && p.ty === srcTy));
  let dest = null;
  let bestDist = Infinity;
  for (let i = 0; i < others.length; i++) {
    const d = Math.hypot(others[i].tx - srcTx, others[i].ty - srcTy);
    if (d <= 25 && d < bestDist) {
      bestDist = d;
      dest = others[i];
    }
  }
  if (!dest) {
    portals.sort((a, b) => (a.tx - b.tx) || (a.ty - b.ty));
    const idx = portals.findIndex(p => p.tx === srcTx && p.ty === srcTy);
    dest = portals[(idx + 1) % portals.length];
  }

  const fromX = player.x;
  const fromY = player.y;
  const departSnap = capturePlayerVisualSnapshot();
  const srcFxX = player.x + player.w * 0.5;
  const srcFxY = player.y + player.h * 0.5;
  spawnCharDepartureGhost('warp_out', departSnap, { color: pFx.main, light: pFx.light, showNameplate: false, silent: true });
  spawnBurstParticles(srcFxX, srcFxY, pFx.main, 10, 62, pFx.light);
  player.x = dest.tx * TILE;
  player.y = dest.ty * TILE;
  player.prevX = player.x;
  player.prevY = player.y;
  runtime.swingLine = null;

  if (subType === 'DIRECTIONAL') {
    const destOrient = getTileOrient(world, 'main', dest.key);
    const launch = transformOrientVec(0, -1, destOrient);
    player.vx = launch.x * 245;
    player.vy = launch.y !== 0 ? launch.y * 245 : -68;
    player.grounded = false;
    player.scaleX = launch.y !== 0 ? 0.82 : 1.22;
    player.scaleY = launch.y !== 0 ? 1.22 : 0.82;
  } else {
    player.vx *= 0.35;
    player.vy = 0;
  }

  runtime.teleportCd = 0.65;
  SFX.playPortal();
  triggerPlayerTransition('warp_in', { color: pFx.main, light: pFx.light, silent: true });
  const dstFxX = player.x + player.w * 0.5;
  const dstFxY = player.y + player.h * 0.5;
  spawnBurstParticles(dstFxX, dstFxY, pFx.light, 12, 74, pFx.main);
  worldFX.interactRings.push({ x: dstFxX, y: dstFxY, timer: 0, maxTimer: 0.3 });
  emitWorldEvent('mp:peer-fx', {
    kind: 'warp',
    fromX: Math.round(fromX),
    fromY: Math.round(fromY),
    toX: Math.round(player.x),
    toY: Math.round(player.y),
    color: pFx.main,
    light: pFx.light
  });
  return true;
}

function getHoldableAimUnit(cx, cy) {
  if (pointer.inWorld) {
    const wp = screenToWorld(pointer.screenX, pointer.screenY);
    const dx = wp.wx - cx;
    const dy = wp.wy - cy;
    const len = Math.hypot(dx, dy);
    if (len > 2) return { x: dx / len, y: dy / len };
  }
  return { x: player.facing, y: -0.1 };
}

function tryLatchSwingLine(world, cx, cy) {
  let aim = getHoldableAimUnit(cx, cy);
  if (!pointer.inWorld || aim.y > 0.25) {
    aim = { x: player.facing * 0.64, y: -0.77 };
    const norm = Math.hypot(aim.x, aim.y);
    aim.x /= norm;
    aim.y /= norm;
  }
  const maxDist = TILE * 8.5;
  const step = 3.5;
  for (let d = TILE * 0.8; d <= maxDist; d += step) {
    const rx = cx + aim.x * d;
    const ry = cy + aim.y * d;
    const tx = Math.floor(rx / TILE);
    const ty = Math.floor(ry / TILE);
    if (isFullSolidAt(world, tx, ty)) {
      const hitFx = getTileFxColors(getMainTileInfo(world, tx, ty), '#f5e2cf');
      runtime.swingLine = {
        ax: rx,
        ay: ry,
        tx,
        ty,
        len: clamp(d, TILE * 1.4, maxDist)
      };
      player.grounded = false;
      player.climbing = false;
      player.sitting = false;
      player.laying = false;
      SFX.playEmit();
      spawnBurstParticles(rx, ry, hitFx.light, 7, 48, hitFx.main);
      return true;
    }
  }
  return false;
}

export function interactNearby() {
  // If dialogue box is open, Space dismisses it cleanly
  if (dialogueBox.classList.contains('show')) {
    hideDialogue();
    return;
  }

  const world = getActiveWorld();
  const cx = player.x + player.w * 0.5;
  const cy = player.y + player.h * 0.5;
  const emitInteractPulse = () => {
    player.actTimer = 0.22;
    worldFX.interactRings.push({ x: cx, y: cy, timer: 0, maxTimer: 0.22 });
  };

  // Stand up cleanly if currently sitting or laying on furniture
  if (runtime.seated) {
    releaseSeat(false);
    return;
  }

  // Release active SWING LINE grapple on Space
  if (runtime.swingLine) {
    const swFx = getTileFxColors(getMainTileInfo(world, runtime.swingLine.tx, runtime.swingLine.ty), '#f28c38');
    spawnBurstParticles(runtime.swingLine.ax, runtime.swingLine.ay, swFx.light, 6, 40, swFx.main);
    runtime.swingLine = null;
    player.vy = Math.min(player.vy, -125);
    SFX.playJump(false);
    return;
  }

  // Dismount if currently riding a MOUNTABLE
  if (runtime.mount) {
    const mSp = getSpriteById(runtime.mount.id);
    const mFx = getTileFxColors(mSp, '#f5e2cf');
    spawnBurstParticles(cx, cy, mFx.light, 6, 42, mFx.main);
    triggerGearAnim('MOUNT', 'unequip', { prevSprite: mSp, wx: cx, wy: player.y + player.h });
    runtime.mount = null;
    player.vy = -110;
    return;
  }

  // Active equipped HOLDABLE actions (EMITTER, AIMABLE, CONSUMABLE, SWING LINE)
  let swingMissed = false;
  const holdSp = state.equippedHoldableId ? getSpriteById(state.equippedHoldableId) : null;
  if (holdSp && holdSp.type === 'HOLDABLE') {
    const hFx = getTileFxColors(holdSp, '#f28c38');
    if (holdSp.subType === 'EMITTER') {
      runtime.holdSwingTimer = 0.22;
      player.actTimer = 0.22;
      SFX.playEmit();
      const prj = {
        x: cx + player.facing * 10,
        y: cy - 1,
        vx: player.facing * 210,
        vy: -24,
        life: 1.4,
        color: hFx.main,
        bounces: 2
      };
      runtime.projectiles.push(prj);
      emitWorldEvent('mp:action', { kind: 'projectile', ...prj });
      return;
    }
    if (holdSp.subType === 'AIMABLE') {
      const aim = getHoldableAimUnit(cx, cy);
      if (Math.abs(aim.x) > 0.15) player.facing = aim.x >= 0 ? 1 : -1;
      runtime.holdSwingTimer = 0.22;
      player.actTimer = 0.22;
      SFX.playEmit();
      const prj = {
        x: cx + aim.x * 11,
        y: cy + aim.y * 11,
        vx: aim.x * 240,
        vy: aim.y * 240,
        life: 1.5,
        color: hFx.main,
        bounces: 1
      };
      runtime.projectiles.push(prj);
      emitWorldEvent('mp:action', { kind: 'projectile', ...prj });
      return;
    }
    if (holdSp.subType === 'CONSUMABLE') {
      if (runtime.consumeCd <= 0) {
        runtime.holdSwingTimer = 0.22;
        player.actTimer = 0.22;
        runtime.consumeCd = 0.55;
        const prevHp = player.health;
        const prevBr = player.breath;
        player.health = Math.min(player.maxHealth, player.health + 30);
        player.breath = Math.min(player.maxBreath, player.breath + 4);
        if (player.health > prevHp) player.healthFullDelay = 0.9;
        if (player.breath > prevBr) player.breathFullDelay = 0.7;
        player.scaleX = 1.15;
        player.scaleY = 0.88;
        SFX.playCollect();
        const bx = cx + player.facing * 4;
        const by = cy - 3;
        spawnBurstParticles(bx, by, hFx.main, 9, 52, hFx.light);
        emitWorldEvent('mp:action', { kind: 'swing', burst: true, x: Math.round(bx), y: Math.round(by), color: hFx.main, light: hFx.light });
      }
      return;
    }
    if (holdSp.subType === 'SWING LINE') {
      if (tryLatchSwingLine(world, cx, cy)) {
        runtime.holdSwingTimer = 0.22;
        player.actTimer = 0.22;
        return;
      }
      swingMissed = true;
    }
  }

  const ptx = Math.floor(cx / TILE);
  const pty = Math.floor(cy / TILE);

  // Trigger INTERACT animation tiles around player (track whether any tile actually reacted)
  let triggeredAnim = false;
  for (const layer of ['bg', 'main', 'fg']) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (triggerTileAnim(layer, ptx + dx, pty + dy, 'INTERACT')) {
          triggeredAnim = true;
        }
      }
    }
  }

  // Check nearby SITTABLE / LAYABLE furniture (chairs, couches, toilets, beds) before generic props
  const nearSeat = findNearbySeat(world);
  if (nearSeat) {
    emitInteractPulse();
    engageSeat(nearSeat);
    return;
  }

  // Check overlapping TRANSFORMING Big Things that grant a Holdable or Wearable item
  for (const layer of ['bg', 'fg']) {
    const map = world.layers[layer];
    if (!map) continue;
    for (let dy = -1; dy <= 2; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const tx = ptx + dx;
        const ty = pty + dy;
        const key = tileKey(tx, ty);
        const id = map[key];
        if (!id || id === STARTER_TILE_ID) continue;
        const sp = getSpriteById(id);
        if (!sp || sp.type !== 'BIG_THING' || sp.subType !== 'TRANSFORMING') continue;
        if (!(sp.bigOpts && sp.bigOpts.giveItemId)) continue;
        const dw = TILE * 2;
        const dh = TILE * 2;
        const bx = tx * TILE - (dw - TILE) * 0.5;
        const by = ty * TILE - (dh - TILE);
        if (player.x + player.w > bx && player.x < bx + dw && player.y + player.h > by && player.y < by + dh) {
          if (grantBigThingReward(sp, layer, key, tx, ty, true)) {
            emitInteractPulse();
            return;
          }
        }
      }
    }
  }

  // Search nearby interactive world objects (closest first)
  const candidates = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const tx = ptx + dx;
      const ty = pty + dy;
      const info = getMainTileInfo(world, tx, ty);
      if (!info || !info.sp) continue;
      const dist = Math.hypot((tx + 0.5) * TILE - cx, (ty + 0.5) * TILE - cy);
      candidates.push({ tx, ty, info, dist });
    }
  }
  candidates.sort((a, b) => a.dist - b.dist);

  for (const c of candidates) {
    const { tx, ty, info } = c;
    const sp = info.sp;

    if (sp.type === 'TRANSPORTING') {
      if (runtime.teleportCd <= 0 && teleportFromPortal(world, tx, ty, sp.id, sp.subType)) {
        player.actTimer = 0.26;
        return;
      }
    } else if (sp.type === 'ACTIVATOR' && sp.subType === 'SWITCH') {
      emitInteractPulse();
      toggleActivatorSwitch(world, tx, ty);
      return;
    } else if (sp.type === 'MOUNTABLE') {
      const mFx = getTileFxColors(sp, '#f28c38');
      emitInteractPulse();
      runtime.mount = { tx, ty, id: sp.id, subType: sp.subType || 'GROUND' };
      player.x = tx * TILE;
      player.y = ty * TILE;
      player.vy = 0;
      triggerGearAnim('MOUNT', 'equip', { nextSprite: sp });
      spawnBurstParticles(tx * TILE + TILE * 0.5, ty * TILE + TILE * 0.5, mFx.main, 8, 52, mFx.light);
      return;
    } else if (sp.type === 'TEXTUAL') {
      emitInteractPulse();
      showDialogue(sp.name, sp.customText || sp.name, tx, ty);
      return;
    } else if (sp.type === 'VIEWABLE') {
      emitInteractPulse();
      openViewable(sp);
      return;
    } else if (sp.type === 'HOLDER') {
      emitInteractPulse();
      emitWorldEvent('holder:open', { sprite: sp, page: 1, onlyPage: false });
      return;
    } else if (sp.type === 'INTERACTING') {
      emitInteractPulse();
      interactWithTile(world, tx, ty, info);
      return;
    } else if (sp.type === 'SOUND') {
      emitInteractPulse();
      if (sp.soundOpts) SFX.playCustomSound(sp.soundOpts);
      const sFx = getTileFxColors(sp, '#f28c38');
      worldFX.interactRings.push({ x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE, timer: 0, maxTimer: 0.28 });
      spawnBurstParticles((tx + 0.5) * TILE, (ty + 0.5) * TILE, sFx.main, 6, 44, sFx.light);
      emitWorldEvent('mp:action', { kind: 'sound_tile', tx, ty });
      return;
    } else if (sp.type === 'INSTRUMENT') {
      emitInteractPulse();
      openInstrumentDock(sp, tx, ty);
      return;
    } else if (sp.type === 'MUSIC') {
      emitInteractPulse();
      const mKey = info.key || tileKey(tx, ty);
      const mFx = getTileFxColors(sp, '#8ec8f6');
      if (SFX.isCustomMusicPlaying() && SFX.getCustomMusicId() === mKey) {
        SFX.stopCustomMusic();
        if (runtime.activeWorldMusicKey === mKey) runtime.activeWorldMusicKey = null;
        emitWorldEvent('mp:action', { kind: 'music_tile', tx, ty, playing: false });
      } else if (sp.musicOpts) {
        SFX.startCustomMusic(sp.musicOpts, mKey);
        runtime.activeWorldMusicKey = mKey;
        worldFX.interactRings.push({ x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE, timer: 0, maxTimer: 0.34 });
        spawnBurstParticles((tx + 0.5) * TILE, (ty + 0.5) * TILE, mFx.light, 9, 52, mFx.main);
        emitWorldEvent('mp:action', { kind: 'music_tile', tx, ty, playing: true });
      }
      return;
    }
  }

  // Friendly arm's-length Space reach (up to ~2.4 tiles) for nearby INSTRUMENTs
  {
    let bestInst = null;
    let bestInstDist = 2.4 * TILE;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const tx = ptx + dx;
        const ty = pty + dy;
        const info = getMainTileInfo(world, tx, ty);
        if (!info || !info.sp || info.sp.type !== 'INSTRUMENT') continue;
        const d = Math.hypot((tx + 0.5) * TILE - cx, (ty + 0.5) * TILE - cy);
        if (d <= bestInstDist) {
          bestInstDist = d;
          bestInst = { tx, ty, sp: info.sp };
        }
      }
    }
    if (bestInst) {
      emitInteractPulse();
      openInstrumentDock(bestInst.sp, bestInst.tx, bestInst.ty);
      return;
    }
  }

  // Friendly arm's-length Space reach (up to ~2.6 tiles) for INTERACTING NPCs & machines
  if (runtime.interactors && runtime.interactors.length > 0) {
    let bestInt = null;
    let bestDist = 2.6 * TILE;
    for (let i = 0; i < runtime.interactors.length; i++) {
      const it = runtime.interactors[i];
      const d = Math.hypot((it.tx + 0.5) * TILE - cx, (it.ty + 0.5) * TILE - cy);
      if (d <= bestDist) {
        const info = getMainTileInfo(world, it.tx, it.ty);
        if (info && info.sp && info.sp.type === 'INTERACTING') {
          bestDist = d;
          bestInt = { tx: it.tx, ty: it.ty, info };
        }
      }
    }
    if (bestInt) {
      emitInteractPulse();
      interactWithTile(world, bestInt.tx, bestInt.ty, bestInt.info);
      return;
    }
  }

  if (triggeredAnim) {
    emitInteractPulse();
    return;
  }

  // Trigger ACTION state marker on an equipped ACTIONABLE companion Dynamic
  if (state.equippedDynamicId && runtime.companionDyn) {
    const dynSp = getSpriteById(state.equippedDynamicId);
    if (dynSp && dynSp.type === 'DYNAMIC' && dynSp.dynamicOpts && dynSp.dynamicOpts.actionable) {
      runtime.companionDyn.actionTimer = 1.1;
      runtime.companionDyn.marker = 'ACTION';
      runtime.companionDyn.markerStart = state.simTime;
      runtime.companionDyn.lastSoundKey = null;
      runtime.companionDyn.lastSayKey = null;
      emitInteractPulse();
      SFX.playEmit();
      emitWorldEvent('player:dynamic-action', { spriteId: dynSp.id, name: dynSp.name });
      return;
    }
  }

  // Equipped HOLDABLE INSTRUMENT: press Space anywhere to open the live playable keyboard dock!
  if (holdSp && isHoldableInstrument(holdSp)) {
    emitInteractPulse();
    openInstrumentDock(holdSp, ptx, pty);
    return;
  }

  // Passive equipped HOLDABLE (ITEM / LIGHT): gentle hand swing when used in open space
  if (holdSp && holdSp.type === 'HOLDABLE' && (holdSp.subType === 'ITEM' || holdSp.subType === 'LIGHT')) {
    runtime.holdSwingTimer = 0.22;
    player.actTimer = 0.22;
    emitWorldEvent('mp:action', { kind: 'swing' });
    emitWorldEvent('player:event', { sub: 'uses', value: holdSp.name });
  } else if (swingMissed) {
    SFX.playError();
  } else {
    emitWorldEvent('player:event', { sub: 'acts', value: '' });
  }
  // Otherwise: nothing equipped & no interactive object nearby -> do nothing at all
}

export function updateWorldFX(dt) {
  if (!Number.isFinite(dt) || dt <= 0) return;
  const world = getActiveWorld();
  for (let i = worldFX.particles.length - 1; i >= 0; i--) {
    const p = worldFX.particles[i];
    p.life -= dt;
    if (!(p.life > 0)) {
      worldFX.particles.splice(i, 1);
      continue;
    }
    if (p.bubble) {
      p.vy = Math.max(-52, p.vy + p.gravity * dt);
      p.vx *= Math.exp(-3.2 * dt);
      p.x += (p.vx + Math.sin(state.uiTime * 10 + p.phase) * 10) * dt;
      p.y += p.vy * dt;
      // Pop underwater bubbles cleanly when they reach open air above the liquid (keep airBubble alive)
      if (!p.airBubble) {
        const bTx = Math.floor(p.x / TILE);
        const bTy = Math.floor(p.y / TILE);
        if (getMainTileType(world, bTx, bTy) !== 'LIQUID') {
          worldFX.particles.splice(i, 1);
          continue;
        }
      }
    } else {
      p.vy += p.gravity * dt;
      if (!p.noDrag) p.vx *= Math.exp(-3.5 * dt);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
  }

  for (let i = worldFX.waterRipples.length - 1; i >= 0; i--) {
    const r = worldFX.waterRipples[i];
    r.timer += dt;
    if (r.timer >= r.maxTimer) {
      worldFX.waterRipples.splice(i, 1);
    }
  }

  for (let i = worldFX.interactRings.length - 1; i >= 0; i--) {
    const r = worldFX.interactRings[i];
    r.timer += dt;
    if (r.timer >= r.maxTimer) {
      worldFX.interactRings.splice(i, 1);
    }
  }

  for (const [k, rem] of worldFX.bounceTimers.entries()) {
    const next = rem - dt;
    if (next <= 0) worldFX.bounceTimers.delete(k);
    else worldFX.bounceTimers.set(k, next);
  }

  for (let i = runtime.shockwaves.length - 1; i >= 0; i--) {
    const sw = runtime.shockwaves[i];
    sw.timer += dt;
    sw.r = 3 + (sw.maxR - 3) * (1 - Math.pow(1 - clamp(sw.timer / sw.maxTimer, 0, 1), 3));
    if (sw.timer >= sw.maxTimer) runtime.shockwaves.splice(i, 1);
  }

  if (runtime.motionEffects && runtime.motionEffects.length > 0) {
    stepMotionEffectList(runtime.motionEffects, dt);
  }

  if (runtime.motionFxProjectiles.length > 0) {
    for (let i = runtime.motionFxProjectiles.length - 1; i >= 0; i--) {
      const p = runtime.motionFxProjectiles[i];
      p.life -= dt;
      if (p.life <= 0) {
        runtime.motionFxProjectiles.splice(i, 1);
        continue;
      }
      p.vy += 120 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.omega * dt;
    }
  }

  if (runtime.speechBubbles.length > 0) {
    for (let i = runtime.speechBubbles.length - 1; i >= 0; i--) {
      const b = runtime.speechBubbles[i];
      if ((state.uiTime - b.createdAt) >= b.duration) {
        runtime.speechBubbles.splice(i, 1);
      }
    }
  }
}
