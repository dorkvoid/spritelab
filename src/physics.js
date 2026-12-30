import { SFX } from './audio.js';
import {
  getPhysicsSpec,
  getHarmDamage,
  isDeadlyHarmSubType,
  isDynamicCompanion,
  isDynamicThingSubType,
  isEmergingHarmSubType,
  isGearType,
  isMovingHarmSubType,
  isSlideySlopeSubType,
  isUpLeftSlopeSubType,
  PHYS,
  PLAYER_CAM_Y_OFFSET,
  resolveSurfaceSound,
  sanitizeWorldGravity,
  STARTER_TILE_ID,
  TILE
} from './constants.js';
import { dialogueBox } from './dom.js';
import { envSys } from './environment.js';
import { notifyInteractingHit, stepInteractingTiles } from './interactingRuntime.js';
import {
  catchThrownHoldable,
  engageSeat,
  grantBigThingReward,
  releaseSeat,
  spawnBurstParticles,
  spawnLandingDust,
  spawnLiquidSplash,
  spawnParticle,
  spawnRunDust,
  spawnWaterBubble,
  teleportFromPortal,
  toggleActivatorSwitch,
  updateWorldFX
} from './fx.js';
import { isHubWorld } from './hubworld.js';
import { isMediaPlayerActive } from './mediaPlayer.js';
import {
  camera,
  getActiveWorld,
  getSpriteById,
  getWorldCanonicalAreaKey,
  isVisitingWorld,
  keys,
  player,
  runtime,
  seedBgPlaceOrder,
  state,
  viewport,
  worldFX
} from './state.js';
import { clamp, evalEmergingHazard, getDeadlyMovingParams, getSpriteStateFps, getTileFxColors, orientToTransform, parseTileKey, transformOrientVec } from './utils.js';
import { emitWorldEvent } from './events.js';
import { compileDynamicProgram, evaluateDynamicFrame, getDynamicDuration } from './dynamicEngine.js';
import { savePrefsNow } from './storage.js';
import { closeChatBar, pushSpeechBubble } from './ui/chat.js';
import { closeInstrumentDock } from './ui/instrumentPlay.js';
import { canMotionContinueOnMove, closeMotionBar, stepActiveMotion, stopActiveMotion } from './ui/motionBar.js';
import { notifyPixoEvent } from './ui/pixo.js';
import { renderSidebar } from './ui/sidebar.js';
import { updateTopUI } from './ui/topbar.js';
import {
  deselectHeldBlock,
  findNearbySeat,
  getAbyssKillY,
  getMainTileInfo,
  getMainTileType,
  getTileOrient,
  getWalkableBackInfoAt,
  hideDialogue,
  isClimbableAt,
  isClimbableBigThingAt,
  isFullSolidAt,
  isOneWayCeilingAt,
  isOneWaySupportAt,
  isOneWayWallLeftAt,
  isOneWayWallRightAt,
  isWalkableBackAt,
  resetRuntimeWorld,
  screenToWorld,
  tileKey,
  worldHasPendingArrivalMedia
} from './world.js';

function getBouncyLaunchVec(info) {
  let bx = 0;
  let by = -1;
  if (info.subType === 'LEFT') { bx = -0.62; by = -1; }
  else if (info.subType === 'RIGHT') { bx = 0.62; by = -1; }
  return transformOrientVec(bx, by, info.orient || 0);
}

const MAX_THING_PARTICLES = 96;

function ensureThingMotion(mKey, sub, layer, tKey) {
  let m = runtime.thingMotion.get(mKey);
  if (!m) {
    m = {
      subType: sub,
      layer,
      tileKey: tKey,
      bend: 0,
      bendVel: 0,
      pushX: 0,
      pushVx: 0,
      pushY: 0,
      pushVy: 0,
      ripple: 0,
      rippleVel: 0,
      squash: 0,
      squashVel: 0,
      partX: 0,
      partVel: 0,
      tilt: 0,
      tiltVel: 0,
      energy: 0,
      ripCd: 0,
      burstCd: 0
    };
    runtime.thingMotion.set(mKey, m);
  }
  m.subType = sub;
  return m;
}

function spawnThingSpriteParticle(p) {
  if (runtime.thingParticles.length >= MAX_THING_PARTICLES) {
    runtime.thingParticles.shift();
  }
  runtime.thingParticles.push(p);
}

function pushThingParticlesNear(ax, ay, vx, vy, radius, dt, strength = 1.0, burstSpeed = 0) {
  const list = runtime.thingParticles;
  if (list.length === 0) return;
  const spd = Math.hypot(vx, vy);
  if (spd <= 4 && burstSpeed <= 0) return;
  const r2 = radius * radius;
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    const rx = p.x - ax;
    const ry = p.y - ay;
    const d2 = rx * rx + ry * ry;
    if (d2 > r2) continue;
    const dist = Math.sqrt(d2);
    const falloff = dist < TILE * 0.7 ? 1.0 : Math.pow(1 - (dist - TILE * 0.7) / Math.max(1, radius - TILE * 0.7), 1.3);
    const nx = dist > 0.5 ? rx / dist : (vx >= 0 ? 1 : -1);
    const ny = dist > 0.5 ? ry / dist : -1;
    const eff = falloff * strength;
    if (burstSpeed > 0) {
      p.vx += nx * burstSpeed * eff;
      p.vy += (ny * burstSpeed - burstSpeed * 0.28) * eff;
      p.vRot += (nx >= 0 ? 1 : -1) * 1.4 * eff;
    } else {
      const radial = (28 + spd * 0.34) * eff;
      const swirlX = -ny * clamp(spd * 0.14, 0, 18) * eff * (vx >= 0 ? 1 : -1);
      const swirlY = nx * clamp(spd * 0.12, 0, 15) * eff * (vx >= 0 ? 1 : -1);
      const targetVx = nx * radial + vx * 0.44 * eff + swirlX;
      const targetVy = ny * radial * 0.85 + vy * 0.36 * eff + swirlY;
      const blend = Math.min(1, dt * 11);
      p.vx += (targetVx - p.vx * 0.45) * blend;
      p.vy += (targetVy - p.vy * 0.45) * blend;
      p.vRot += clamp((vx * 0.018 + nx * 0.9) * eff, -2.5, 2.5) * dt * 5;
    }
  }
}

function disturbThingsNearActor(world, ax, ay, vx, vy, radius, dt, strength = 1.0, allowPresencePart = false) {
  if (!runtime.hasDynamicThings) return;
  const spd = Math.hypot(vx, vy);
  if (spd <= 4 && !allowPresencePart) return;
  const minTx = Math.floor((ax - radius) / TILE);
  const maxTx = Math.floor((ax + radius) / TILE);
  const minTy = Math.floor((ay - radius) / TILE);
  const maxTy = Math.floor((ay + radius) / TILE);
  const r2 = radius * radius;

  for (let li = 0; li < 2; li++) {
    const layer = li === 0 ? 'bg' : 'fg';
    const map = world.layers[layer];
    if (!map) continue;
    for (let ty = minTy; ty <= maxTy; ty++) {
      const tileCy = ty * TILE + TILE * 0.5;
      const ry = tileCy - ay;
      if (ry * ry > r2) continue;
      for (let tx = minTx; tx <= maxTx; tx++) {
        const key = tileKey(tx, ty);
        const id = map[key];
        if (!id || id === STARTER_TILE_ID) continue;
        const sp = getSpriteById(id);
        if (!sp || sp.type !== 'THING' || !isDynamicThingSubType(sp.subType)) continue;

        const tileCx = tx * TILE + TILE * 0.5;
        const rx = tileCx - ax;
        const d2 = rx * rx + ry * ry;
        if (d2 > r2) continue;
        const dist = Math.sqrt(d2);
        const direct = dist < TILE * 0.85;
        const falloff = direct ? 1.0 : Math.pow(1 - (dist - TILE * 0.85) / Math.max(1, radius - TILE * 0.85), 1.35);
        const eff = falloff * strength;
        if (eff <= 0.01) continue;

        const nx = dist > 0.5 ? rx / dist : (vx >= 0 ? 1 : -1);
        const ny = dist > 0.5 ? ry / dist : -1;
        const sub = sp.subType;
        const opts = sp.thingOpts || {};
        const mKey = `${layer}:${key}`;
        const m = ensureThingMotion(mKey, sub, layer, key);

        if (spd <= 4) {
          // Gentle presence parting when player stands directly inside grass, cloth, or drifty clouds
          if (allowPresencePart && dist < TILE * 0.84) {
            const pFall = 1 - dist / (TILE * 0.84);
            const partSign = rx >= 0 ? 1 : -1;
            if (sub === 'FURRY') {
              const tgt = partSign * (1.65 + pFall * 1.35);
              m.bendVel += (tgt - m.bend) * 16 * dt;
              m.partVel += (0.55 + pFall * 0.75 - m.partX) * 14 * dt;
              m.squashVel += (0.14 * pFall - m.squash) * 16 * dt;
            } else if (sub === 'CLOTHY') {
              const tgt = partSign * (2.15 + pFall * 1.45);
              m.bendVel += (tgt - m.bend) * 13 * dt;
              m.pushVx += (partSign * 2.8 * pFall - m.pushX) * 7 * dt;
              m.partVel += (0.65 + pFall * 0.85 - m.partX) * 12 * dt;
            } else if (sub === 'DRIFTY') {
              m.pushVx += (nx * 4.4 * pFall - m.pushX) * 6 * dt;
              m.pushVy += (ny * 3.4 * pFall - m.pushY) * 6 * dt;
              m.tiltVel += (partSign * 0.16 * pFall - m.tilt) * 8 * dt;
            }
          }
          continue;
        }

        if (sub === 'FURRY') {
          // Furry: elastic curved bend, outward tuft parting, footstep squash & tactile micro-specks
          const style = opts.style || 'NORMAL';
          const skewMult = style === 'EXTRA SKEW' ? 1.52 : (style === 'SMALL PUSH' ? 0.52 : 1.12);
          let dirPush = clamp(vx / 34, -3.8, 3.8);
          const partPush = nx * clamp(spd / 74, 0.45, 2.35);
          if (Math.abs(vx) < 16) {
            dirPush = partPush;
          } else if (!direct) {
            dirPush = dirPush * 0.6 + partPush * 0.58;
          }
          if (style === 'WEEDY') {
            const weedSign = Math.sin(tx * 4.3 + ty * 6.1 + state.simTime * 2.6) >= 0 ? 1 : -1;
            dirPush = dirPush * 0.7 + weedSign * clamp(spd / 64, 0.55, 2.4) * 0.75;
          }
          const targetBend = clamp(dirPush * 2.15 * eff * skewMult, -8.8, 8.8);
          m.bendVel += (targetBend - m.bend) * (direct ? 36 : 24) * dt;
          const targetPart = clamp((direct ? 1.15 : 0.65) * clamp(spd / 95, 0.3, 1.4) * eff, 0, 1.55);
          m.partVel += (targetPart - m.partX) * 24 * dt;
          if (direct) {
            const targetSq = clamp((0.16 + Math.abs(vy) / 380 + spd / 420) * eff, 0, 0.34);
            m.squashVel += (targetSq - m.squash) * 28 * dt;
          }
          if (style === 'SMALL PUSH') {
            const pTgtX = clamp((vx / 44 + nx * 0.9) * 2.5 * eff, -5.2, 5.2);
            const pTgtY = clamp((vy / 66 + ny * 0.45) * 1.8 * eff, -3.6, 3.6);
            m.pushVx += (pTgtX - m.pushX) * 28 * dt;
            m.pushVy += (pTgtY - m.pushY) * 24 * dt;
          }
          const rustleKick = (dirPush !== 0 ? Math.sign(dirPush) : 1) * clamp(spd / 74, 0.35, 2.2) * eff;
          m.rippleVel += rustleKick * (opts.layout === 'ROUND' ? 26 : 16) * dt;
          m.energy = Math.min(2.0, Math.max(m.energy, clamp(spd / 74, 0.32, 1.7) * eff));
          // Tactile pollen/leaf micro-specks when brushing quickly through FURRY tufts
          if (direct && spd > 64 && m.burstCd <= 0) {
            m.burstCd = 0.28 + Math.random() * 0.14;
            const cols = getTileFxColors(sp, '#8ec97a');
            const moteCount = spd > 125 ? 2 : 1;
            for (let mi = 0; mi < moteCount; mi++) {
              spawnParticle(
                tileCx + (Math.random() - 0.5) * 10,
                tileCy - 3 + (Math.random() - 0.5) * 5,
                vx * 0.24 + (Math.random() - 0.5) * 26,
                -18 - Math.random() * 24,
                0.42 + Math.random() * 0.28,
                mi === 0 ? cols.light : cols.main,
                1.5,
                68
              );
            }
          }
        } else if (sub === 'DRIFTY') {
          // Drifty: silky 2D fluid displacement, buoyant eddy tilt, wake stretch & interactive wisp burst
          const lw = opts.lightweight ? 1.42 : 1.08;
          const radialX = nx * (34 + spd * 0.3) * eff * lw;
          const radialY = ny * (28 + spd * 0.24) * eff * lw;
          const wakeVx = clamp(vx * 0.44, -68, 68) * eff * lw;
          const wakeVy = clamp(vy * 0.34, -56, 56) * eff * lw;
          const swirlSign = vx >= 0 ? 1 : -1;
          const swirlX = -ny * clamp(spd * 0.19, 0, 22) * eff * swirlSign;
          const swirlY = nx * clamp(spd * 0.15, 0, 18) * eff * swirlSign;
          const blend = Math.min(1, dt * 10.5);
          m.pushVx += (radialX + wakeVx + swirlX - m.pushVx * 1.05) * blend;
          m.pushVy += (radialY + wakeVy + swirlY - m.pushVy * 1.05) * blend;
          const swirlBend = clamp((vx / 44 + nx * 1.15) * eff * 2.6 * lw, -6.2, 6.2);
          m.bendVel += (swirlBend - m.bend) * 18 * dt;
          const targetTilt = clamp((vx / 145 + nx * 0.24) * eff * lw, -0.46, 0.46);
          m.tiltVel += (targetTilt - m.tilt) * 16 * dt;
          m.squashVel += (clamp((spd / 320) * eff, 0, 0.24) - m.squash) * 14 * dt;
          m.energy = Math.min(2.0, Math.max(m.energy, clamp(spd / 58, 0.42, 1.85) * eff * lw));
          // Interactive swirling baby wisp copy when dashing through DRIFTY
          if (direct && spd > 56 && opts.driftyParticles !== false && m.burstCd <= 0) {
            m.burstCd = 0.34 + Math.random() * 0.18;
            const orient = getTileOrient(world, layer, key);
            spawnThingSpriteParticle({
              kind: 'drifty',
              spriteId: id,
              layer,
              orient,
              x: tileCx + m.pushX * 0.65 + (Math.random() - 0.5) * 6,
              y: tileCy + m.pushY * 0.65 + (Math.random() - 0.5) * 6,
              vx: vx * 0.32 + nx * 24 + (Math.random() - 0.5) * 14,
              vy: vy * 0.22 - 14 - Math.random() * 12,
              rot: m.tilt * 0.6,
              vRot: swirlSign * (0.9 + Math.random() * 1.1),
              life: 0,
              maxLife: 1.55 + Math.random() * 0.65,
              scale: 0.48 + Math.random() * 0.24,
              floatUp: true,
              seed: Math.random() * 16
            });
          }
        } else {
          // Clothy: silky tear-free curtain billow, pendulum lift, smooth S-wave & outward panel parting
          const lw = opts.lightweight ? 1.3 : 1.02;
          let dirPush = clamp(vx / 34, -3.6, 3.6);
          const partPush = nx * clamp(spd / 76, 0.45, 2.3);
          if (Math.abs(vx) < 16) {
            dirPush = partPush;
          } else if (!direct) {
            dirPush = dirPush * 0.62 + partPush * 0.54;
          }
          const targetBend = clamp(dirPush * 2.25 * eff * lw, -7.8, 7.8);
          m.bendVel += (targetBend - m.bend) * (direct ? 24 : 18) * dt;
          const pTgtX = clamp((vx / 44 + nx * 1.25) * 1.85 * eff * lw, -5.4, 5.4);
          const pTgtY = clamp((vy / 64 + ny * 0.6 - Math.abs(vx) / 160) * 1.55 * eff * lw, -4.4, 2.2);
          m.pushVx += (pTgtX - m.pushX) * 20 * dt;
          m.pushVy += (pTgtY - m.pushY) * 16 * dt;
          const targetPart = clamp((direct ? 1.1 : 0.62) * clamp(spd / 92, 0.32, 1.4) * eff * lw, 0, 1.45);
          m.partVel += (targetPart - m.partX) * 18 * dt;
          const ripKick = (dirPush !== 0 ? Math.sign(dirPush) : 1) * clamp(spd / 66, 0.45, 2.2) * eff * lw;
          m.rippleVel += ripKick * 21 * dt;
          m.squashVel += (clamp((Math.abs(vx) / 300) * eff, 0, 0.22) - m.squash) * 16 * dt;
          m.energy = Math.min(1.8, Math.max(m.energy, clamp(spd / 66, 0.42, 1.65) * eff * lw));
          // Subtle fabric dust/glint motes on vigorous curtain sweep
          if (direct && spd > 88 && m.burstCd <= 0) {
            m.burstCd = 0.36 + Math.random() * 0.2;
            const cols = getTileFxColors(sp, '#e6c59c');
            spawnParticle(
              tileCx + m.pushX * 0.5 + (Math.random() - 0.5) * 8,
              tileCy + (Math.random() - 0.5) * 8,
              vx * 0.22 + nx * 12,
              -10 - Math.random() * 14,
              0.46 + Math.random() * 0.25,
              cols.light,
              1.3,
              22
            );
          }
        }
      }
    }
  }
}

function emitThingGust(world, ax, ay, imp, kind = 'land') {
  if (!runtime.hasDynamicThings && runtime.thingParticles.length === 0) return;
  const radius = TILE * 2.75;
  const minTx = Math.floor((ax - radius) / TILE);
  const maxTx = Math.floor((ax + radius) / TILE);
  const minTy = Math.floor((ay - radius) / TILE);
  const maxTy = Math.floor((ay + radius) / TILE);
  const r2 = radius * radius;
  const gust = clamp(imp, 0.22, 1.15);

  for (let li = 0; li < 2; li++) {
    const layer = li === 0 ? 'bg' : 'fg';
    const map = world.layers[layer];
    if (!map) continue;
    for (let ty = minTy; ty <= maxTy; ty++) {
      const tileCy = ty * TILE + TILE * 0.5;
      const ry = tileCy - ay;
      if (ry * ry > r2) continue;
      for (let tx = minTx; tx <= maxTx; tx++) {
        const key = tileKey(tx, ty);
        const id = map[key];
        if (!id || id === STARTER_TILE_ID) continue;
        const sp = getSpriteById(id);
        if (!sp || sp.type !== 'THING' || !isDynamicThingSubType(sp.subType)) continue;

        const tileCx = tx * TILE + TILE * 0.5;
        const rx = tileCx - ax;
        const d2 = rx * rx + ry * ry;
        if (d2 > r2) continue;
        const dist = Math.sqrt(d2);
        const falloff = dist < TILE * 0.85 ? 1.0 : Math.pow(1 - (dist - TILE * 0.85) / Math.max(1, radius - TILE * 0.85), 1.35);
        const nx = dist > 0.5 ? rx / dist : ((tx & 1) ? 1 : -1);
        const ny = dist > 0.5 ? ry / dist : -1;
        const sub = sp.subType;
        const opts = sp.thingOpts || {};
        const mKey = `${layer}:${key}`;
        const m = ensureThingMotion(mKey, sub, layer, key);

        if (sub === 'FURRY') {
          m.bendVel += nx * (28 + gust * 22) * falloff;
          m.rippleVel += nx * (18 + gust * 15) * falloff;
          m.partVel += (4.8 + gust * 5.2) * falloff;
          m.squashVel += (kind === 'land' ? (2.6 + gust * 2.4) : -(1.6 + gust * 1.5)) * falloff;
          m.energy = Math.min(2.0, Math.max(m.energy, (0.65 + gust * 0.95) * falloff));
          // Furry landing mechanic: landing on it rips a falling/floating particle of the sprite unless Unrippable
          if (kind === 'land' && dist < TILE * 1.4 && opts.ripMode !== 'NONE' && m.ripCd <= 0) {
            m.ripCd = 0.52;
            const ripCount = gust > 0.72 ? 2 : 1;
            const orient = getTileOrient(world, layer, key);
            const floatUp = opts.ripMode === 'FLOAT';
            for (let ri = 0; ri < ripCount; ri++) {
              const side = ripCount === 2 ? (ri === 0 ? -1 : 1) : (nx >= 0 ? 1 : -1);
              spawnThingSpriteParticle({
                kind: 'furryRip',
                spriteId: id,
                layer,
                orient,
                x: tileCx + (Math.random() - 0.5) * 6,
                y: tileCy - 2 + (Math.random() - 0.5) * 4,
                vx: side * (16 + Math.random() * 24) + player.vx * 0.18,
                vy: floatUp ? (-18 - Math.random() * 14) : (-28 - Math.random() * 22 * gust),
                rot: (Math.random() - 0.5) * 0.4,
                vRot: side * (1.8 + Math.random() * 2.2),
                life: 0,
                maxLife: floatUp ? (1.45 + Math.random() * 0.65) : (0.85 + Math.random() * 0.42),
                scale: 0.58 + Math.random() * 0.22,
                floatUp,
                seed: Math.random() * 12
              });
            }
          }
        } else if (sub === 'DRIFTY') {
          const lw = opts.lightweight ? 1.42 : 1.08;
          m.pushVx += nx * (46 + gust * 46) * falloff * lw;
          m.pushVy += (ny * (34 + gust * 34) - 24 * gust) * falloff * lw;
          m.bendVel += nx * (18 + gust * 18) * falloff * lw;
          m.tiltVel += nx * (1.6 + gust * 1.4) * falloff * lw;
          m.squashVel += (1.2 + gust * 1.2) * falloff;
          m.energy = Math.min(2.1, Math.max(m.energy, (0.75 + gust * 1.0) * falloff * lw));
          if (dist < TILE * 1.75 && opts.driftyParticles !== false && m.burstCd <= 0) {
            m.burstCd = 0.35;
            const orient = getTileOrient(world, layer, key);
            const cnt = gust > 0.65 ? 2 : 1;
            for (let di = 0; di < cnt; di++) {
              spawnThingSpriteParticle({
                kind: 'drifty',
                spriteId: id,
                layer,
                orient,
                x: tileCx + (Math.random() - 0.5) * 8,
                y: tileCy + (Math.random() - 0.5) * 6,
                vx: nx * (26 + gust * 22) + (Math.random() - 0.5) * 18,
                vy: -20 - gust * 18 - Math.random() * 12,
                rot: (Math.random() - 0.5) * 0.4,
                vRot: (nx >= 0 ? 1 : -1) * (1.1 + Math.random() * 1.2),
                life: 0,
                maxLife: 1.75 + Math.random() * 0.65,
                scale: 0.5 + Math.random() * 0.26,
                floatUp: true,
                seed: Math.random() * 16
              });
            }
          }
        } else {
          const lw = opts.lightweight ? 1.44 : 1.08;
          m.bendVel += nx * (34 + gust * 28) * falloff * lw;
          m.pushVx += nx * (28 + gust * 24) * falloff * lw;
          m.pushVy += (-24 * gust + ny * 16 * gust) * falloff * lw;
          m.rippleVel += nx * (24 + gust * 22) * falloff * lw;
          m.partVel += (4.4 + gust * 4.5) * falloff * lw;
          m.squashVel += (1.4 + gust * 1.3) * falloff;
          m.energy = Math.min(2.2, Math.max(m.energy, (0.75 + gust * 1.05) * falloff * lw));
        }
      }
    }
  }

  pushThingParticlesNear(ax, ay, 0, kind === 'jump' ? -68 : -36, radius, 0.16, gust, 48 * gust);
}

function triggerBouncyContact(info, tx, ty, hitFace) {
  if (!info || info.type !== 'BOUNCY') return false;
  const vec = getBouncyLaunchVec(info);
  const absBounce = Math.abs(PHYS.bounceVel);
  const absHighBounce = Math.abs(PHYS.bounceHighVel);
  const bFx = getTileFxColors(info, '#f28c38');
  const holdUp = Boolean(keys.up || player.jumpBufTimer > 0);

  if (hitFace === 'top') {
    if (vec.y >= -0.15) return false;
    const scaleY = Math.min(1, Math.abs(vec.y));
    const baseVy = PHYS.bounceVel * scaleY;
    const highVy = PHYS.bounceHighVel * scaleY;
    player.grounded = false;
    player.climbing = false;
    player.climbCooldown = 0.16;
    player.onWalkableBack = false;
    player.walkableJumpCd = 0.16;
    player.airFromJump = true;
    player.jumpCutDone = true;
    player.jumpBufTimer = 0;
    player.coyoteTimer = 0;
    if (holdUp) {
      player.vy = highVy;
      player.bounceBoostTimer = 0;
      player.bounceBoostVecY = 0;
      player.scaleX = 0.78;
      player.scaleY = 1.30;
    } else {
      player.vy = baseVy;
      player.bounceBoostTimer = PHYS.bounceBoostWindow;
      player.bounceBoostVecY = highVy - baseVy;
      player.scaleX = 0.82;
      player.scaleY = 1.24;
    }
    if (Math.abs(vec.x) > 0.15) {
      player.vx = Math.sign(vec.x) * PHYS.walkMax * 1.45;
    }
    worldFX.bounceTimers.set(info.key, 0.24);
    SFX.playBounce(holdUp);
    spawnBurstParticles(tx * TILE + TILE * 0.5, ty * TILE, bFx.main, holdUp ? 10 : 7, holdUp ? 68 : 56, bFx.light);
    emitWorldEvent('mp:action', { kind: 'bounce', tx, ty, boost: holdUp, color: bFx.main, light: bFx.light });
    return true;
  }

  if (hitFace === 'bottom') {
    if (vec.y <= 0.15) return false;
    player.grounded = false;
    player.climbing = false;
    player.climbCooldown = 0.16;
    player.onWalkableBack = false;
    player.walkableJumpCd = 0.16;
    player.jumpCutDone = true;
    player.bounceBoostTimer = 0;
    player.bounceBoostVecY = 0;
    player.vy = absBounce * 0.88 * Math.min(1, Math.abs(vec.y));
    if (Math.abs(vec.x) > 0.15) {
      player.vx = Math.sign(vec.x) * PHYS.walkMax * 1.45;
    }
    player.scaleX = 1.24;
    player.scaleY = 0.78;
    worldFX.bounceTimers.set(info.key, 0.24);
    SFX.playBounce(false);
    spawnBurstParticles(tx * TILE + TILE * 0.5, (ty + 1) * TILE, bFx.main, 7, 56, bFx.light);
    emitWorldEvent('mp:action', { kind: 'bounce', tx, ty, boost: false, color: bFx.main, light: bFx.light });
    return true;
  }

  if (hitFace === 'left' || hitFace === 'right') {
    const dir = hitFace === 'left' ? -1 : 1;
    if (dir < 0 ? (vec.x >= -0.15) : (vec.x <= 0.15)) return false;
    player.grounded = false;
    player.climbing = false;
    player.climbCooldown = 0.16;
    player.onWalkableBack = false;
    player.walkableJumpCd = 0.16;
    player.airFromJump = true;
    player.jumpCutDone = true;
    player.jumpBufTimer = 0;
    player.coyoteTimer = 0;
    player.vx = dir * absBounce * 0.86 * Math.min(1, Math.abs(vec.x));
    let boostedSide = false;
    if (vec.y < -0.15) {
      const baseVy = -absBounce * 0.72;
      const highVy = -absHighBounce * 0.78;
      if (holdUp) {
        player.vy = highVy;
        player.bounceBoostTimer = 0;
        player.bounceBoostVecY = 0;
        boostedSide = true;
      } else {
        player.vy = baseVy;
        player.bounceBoostTimer = PHYS.bounceBoostWindow;
        player.bounceBoostVecY = highVy - baseVy;
      }
    } else if (vec.y > 0.15) {
      player.vy = absBounce * 0.72;
      player.bounceBoostTimer = 0;
      player.bounceBoostVecY = 0;
    } else {
      const baseVy = -110;
      const highVy = -155;
      if (holdUp) {
        player.vy = Math.min(player.vy, highVy);
        player.bounceBoostTimer = 0;
        player.bounceBoostVecY = 0;
        boostedSide = true;
      } else {
        player.vy = Math.min(player.vy, baseVy);
        player.bounceBoostTimer = PHYS.bounceBoostWindow;
        player.bounceBoostVecY = highVy - baseVy;
      }
    }
    player.scaleX = boostedSide ? 0.72 : 0.76;
    player.scaleY = boostedSide ? 1.28 : 1.22;
    worldFX.bounceTimers.set(info.key, 0.24);
    SFX.playBounce(boostedSide);
    const fxX = hitFace === 'left' ? tx * TILE : (tx + 1) * TILE;
    spawnBurstParticles(fxX, ty * TILE + TILE * 0.5, bFx.main, boostedSide ? 10 : 7, boostedSide ? 68 : 56, bFx.light);
    emitWorldEvent('mp:action', { kind: 'bounce', tx, ty, boost: boostedSide, color: bFx.main, light: bFx.light });
    return true;
  }

  return false;
}

let lastLoadedWorldId = null;

export function loadWorldPlayerPos(world) {
  const isSameWorld = Boolean(world && world.id && world.id === lastLoadedWorldId);
  lastLoadedWorldId = world && world.id ? world.id : null;
  const px = world.playerPos && Number.isFinite(world.playerPos.x) ? world.playerPos.x : world.spawn.x * TILE;
  const py = world.playerPos && Number.isFinite(world.playerPos.y) ? world.playerPos.y : world.spawn.y * TILE;
  state.gravityScale = sanitizeWorldGravity(world && world.gravityScale);
  if (isHubWorld(world) || isVisitingWorld(world)) {
    state.timeScale = 1.0;
  }
  player.x = px;
  player.y = py;
  player.prevX = px;
  player.prevY = py;
  player.vx = 0;
  player.vy = 0;
  player.grounded = false;
  player.onSlip = false;
  player.onSticky = false;
  player.surfaceSound = 'DEFAULT';
  player.surfaceColor = null;
  player.climbing = false;
  player.climbCooldown = 0;
  player.onWalkableBack = false;
  player.walkableJumpCd = 0;
  player.bounceBoostTimer = 0;
  player.bounceBoostVecY = 0;
  player.inLiquid = false;
  player.inThickLiquid = false;
  player.swimming = false;
  player.swimCycle = 0;
  player.swimTilt = 0;
  player.swimBubbleTimer = 0;
  player.diveBubbleTimer = 0;
  player.liquidExitCd = 0;
  player.skipExitSplashTimer = 0;
  player.liquidHazardTickTimer = 0;
  player.lastLiquidSurfaceY = py + player.h;
  player.lastLiquidColors = null;
  player.coyoteTimer = 0;
  player.jumpBufTimer = 0;
  player.jumpCutDone = false;
  player.airFromJump = false;
  player.landTimer = 0;
  player.jumpTimer = 0;
  player.actTimer = 0;
  player.respawnTimer = 0;
  player.runDustTimer = 0;
  player.stepTimer = 0;
  player.climbSoundTimer = 0;
  player.swimSoundTimer = 0;
  player.sitting = false;
  player.laying = false;
  player.running = false;
  player.sleepZTimer = 0;
  player.blinkTimer = 2.8 + Math.random() * 2.2;
  player.blinkDur = 0;
  player.blinkMaxDur = 0.14;
  player.talkTimer = 0;
  player.climbAnimAcc = 0;
  player.scaleX = 1;
  player.scaleY = 1;
  player.breath = player.maxBreath;
  player.health = player.maxHealth;
  player.healthTrail = player.maxHealth;
  player.submerged = false;
  player.inBreathableLiquid = false;
  player.breathHudAlpha = 0;
  player.breathFullDelay = 0;
  player.breathPopFx.length = 0;
  player.healthHudAlpha = 0;
  player.healthFullDelay = 0;
  player.healthRegenDelay = 0;
  player.drownTickTimer = 0;
  player.damageFlashTimer = 0;
  player.damageFlashKind = 'hurt';
  player.hurtAngle = 0;
  player.hurtAngVel = 0;
  player.fallTimer = 0;
  player.fallStartY = py;
  player.fallDist = 0;
  player.dead = false;
  player.deathTimer = 0;
  player.deathCause = null;
  player.deathAngle = 0;
  player.deathAngVel = 0;
  player.deathFallRagdoll = false;
  player.lastSafePos = { x: px, y: py, valid: true };

  camera.x = px + player.w * 0.5;
  camera.y = py + player.h * 0.5 - PLAYER_CAM_Y_OFFSET;
  camera.lookAheadX = 0;
  camera.initialized = true;
  camera.buildRecenter = false;
  closeInstrumentDock(true);
  closeChatBar(true);
  closeMotionBar(true);
  worldFX.bgFadeIns.clear();
  worldFX.bgFadeOuts.length = 0;
  worldFX.waterRipples.length = 0;
  seedBgPlaceOrder(world);
  envSys.reset();
  resetRuntimeWorld(world, { sameWorld: isSameWorld, keepMedia: isSameWorld });
}

export function respawnPlayer(withFx = true, playRespawnSfx = false) {
  const world = getActiveWorld();
  const sx = world.spawn.x * TILE;
  const sy = world.spawn.y * TILE;
  player.x = sx;
  player.y = sy;
  player.prevX = sx;
  player.prevY = sy;
  player.vx = 0;
  player.vy = 0;
  player.grounded = false;
  player.onSlip = false;
  player.onSticky = false;
  player.surfaceSound = 'DEFAULT';
  player.surfaceColor = null;
  player.climbing = false;
  player.climbCooldown = 0;
  player.onWalkableBack = false;
  player.walkableJumpCd = 0;
  player.bounceBoostTimer = 0;
  player.bounceBoostVecY = 0;
  player.inLiquid = false;
  player.inThickLiquid = false;
  player.swimming = false;
  player.swimCycle = 0;
  player.swimTilt = 0;
  player.swimBubbleTimer = 0;
  player.diveBubbleTimer = 0;
  player.liquidExitCd = 0;
  player.skipExitSplashTimer = 0;
  player.liquidHazardTickTimer = 0;
  player.lastLiquidSurfaceY = sy + player.h;
  player.lastLiquidColors = null;
  player.coyoteTimer = 0;
  player.jumpBufTimer = 0;
  player.airFromJump = false;
  player.sitting = false;
  player.laying = false;
  player.running = false;
  player.sleepZTimer = 0;
  player.scaleX = 0.88;
  player.scaleY = 1.14;
  player.breath = player.maxBreath;
  player.health = player.maxHealth;
  player.healthTrail = player.maxHealth;
  player.submerged = false;
  player.inBreathableLiquid = false;
  player.breathHudAlpha = 0;
  player.breathFullDelay = 0;
  player.breathPopFx.length = 0;
  player.healthHudAlpha = 0;
  player.healthFullDelay = 0;
  player.healthRegenDelay = 0;
  player.drownTickTimer = 0;
  player.damageFlashTimer = 0;
  player.damageFlashKind = 'hurt';
  player.hurtAngle = 0;
  player.hurtAngVel = 0;
  player.fallTimer = 0;
  player.fallStartY = sy;
  player.fallDist = 0;
  player.dead = false;
  player.deathTimer = 0;
  player.deathCause = null;
  player.deathAngle = 0;
  player.deathAngVel = 0;
  player.deathFallRagdoll = false;
  player.lastSafePos = { x: sx, y: sy, valid: true };
  stopActiveMotion(true);
  closeMotionBar(true);
  closeChatBar(true);
  closeInstrumentDock(true);
  if (state.mode === 'PLAY' && state.selectedSpriteId) deselectHeldBlock(false);
  resetRuntimeWorld(world, { sameWorld: true, keepMedia: true });
  // Prevent a switch sitting directly on the spawn tile from immediately toggling ON on frame 1
  {
    const padX = PHYS.bodyPadX;
    const padTop = PHYS.bodyPadTop;
    const pLeft = Math.floor((player.x + padX + 0.5) / TILE);
    const pRight = Math.floor((player.x + player.w - padX - 0.501) / TILE);
    const pTop = Math.floor((player.y + padTop + 0.5) / TILE);
    const pBot = Math.floor((player.y + player.h - 1.5) / TILE);
    for (let ty = pTop; ty <= pBot; ty++) {
      for (let tx = pLeft; tx <= pRight; tx++) {
        const swInfo = getMainTileInfo(world, tx, ty);
        if (swInfo && swInfo.type === 'ACTIVATOR' && swInfo.subType === 'SWITCH') {
          runtime.switchOverlap.add(swInfo.key);
        }
      }
    }
  }
  if (withFx) {
    player.respawnTimer = 0.34;
    spawnBurstParticles(sx + player.w * 0.5, sy + player.h * 0.5, '#f28c38', 10, 65);
    if (playRespawnSfx) SFX.playRespawn();
  }
}

/* Find the safest dry ground location closest to where the player died */
export function findSafestRevivePos(world, refX, refY) {
  const refCx = refX + player.w * 0.5;
  const refCy = refY + player.h * 0.5;
  let best = null;
  let bestScore = Infinity;

  const main = world.layers && world.layers.main;
  if (main) {
    for (const key in main) {
      const comma = key.indexOf(',');
      if (comma === -1) continue;
      const tx = parseInt(key.slice(0, comma), 10);
      const ty = parseInt(key.slice(comma + 1), 10);
      const sup = getMainTileInfo(world, tx, ty);
      if (!sup) continue;

      // Valid stable support: starter block, solid, one-way platform, slope, or slidey ice
      const isSafeSupport = (
        sup.type === 'SOLID' ||
        sup.type === 'SLIDEY' ||
        sup.type === 'SLOPE'
      );
      if (!isSafeSupport) continue;

      // Space directly above support must be dry open air (not solid, liquid, harmful, or crumbling)
      const standTx = tx;
      const standTy = ty - 1;
      if (isFullSolidAt(world, standTx, standTy)) continue;
      const standInfo = getMainTileInfo(world, standTx, standTy);
      if (standInfo) {
        if (
          standInfo.type === 'HARMFUL' ||
          standInfo.type === 'LIQUID' ||
          standInfo.type === 'CRUMBLING' ||
          standInfo.type === 'BOUNCY'
        ) continue;
      }

      // Compute safety penalty so truly safe ledges beat tight/hazardous spots
      let penalty = 0;
      const headInfo = getMainTileInfo(world, standTx, standTy - 1);
      if (isFullSolidAt(world, standTx, standTy - 1)) penalty += 4.5;
      else if (headInfo && (headInfo.type === 'HARMFUL' || headInfo.type === 'LIQUID')) penalty += 12;

      // Check immediate neighbors for nearby hazards or water
      for (let dx = -1; dx <= 1; dx += 2) {
        const adj = getMainTileInfo(world, standTx + dx, standTy);
        const adjFloor = getMainTileInfo(world, standTx + dx, ty);
        if (adj && adj.type === 'HARMFUL') penalty += 5.5;
        if (adjFloor && adjFloor.type === 'HARMFUL') penalty += 3.0;
        if (adj && adj.type === 'LIQUID') penalty += 0.6;
        if (!adjFloor || adjFloor.type === 'LIQUID' || adjFloor.type === 'HARMFUL') {
          penalty += 0.35; // Slight preference for inland footing over cliff/pool lip
        }
      }
      if (sup.type === 'SLIDEY') penalty += 1.4;
      else if (sup.type === 'SOLID' && sup.subType === 'ONE-WAY') penalty += 0.35;

      const candCx = (standTx + 0.5) * TILE;
      const candCy = (standTy + 0.5) * TILE;
      const distTiles = Math.hypot(candCx - refCx, candCy - refCy) / TILE;
      const score = distTiles + penalty;

      if (score < bestScore) {
        bestScore = score;
        best = { x: standTx * TILE, y: standTy * TILE };
      }
    }
  }

  if (best) return best;
  if (player.lastSafePos && player.lastSafePos.valid) {
    return { x: player.lastSafePos.x, y: player.lastSafePos.y };
  }
  return { x: world.spawn.x * TILE, y: world.spawn.y * TILE };
}

export function triggerPlayerDeath(cause, isRagdoll = false, knockDir = 0) {
  if (player.dead) return;
  player.dead = true;
  player.health = 0;
  player.deathCause = cause;
  player.deathMaxTimer = 3.0;
  player.deathTimer = 3.0;
  player.deathFallRagdoll = Boolean(isRagdoll);
  player.deathX = player.x;
  player.deathY = player.y;
  player.deathAngle = player.hurtAngle || 0;
  player.hurtAngle = 0;
  player.hurtAngVel = 0;
  player.damageFlashTimer = cause === 'drown' ? 0.30 : 0.35;
  player.damageFlashKind = cause === 'drown' ? 'drown' : 'hurt';
  player.healthHudAlpha = 1;
  player.climbing = false;
  player.onWalkableBack = false;
  player.walkableJumpCd = 0;
  player.sitting = false;
  player.laying = false;
  player.running = false;
  player.sleepZTimer = 0;
  player.swimming = false;
  player.swimTilt = 0;
  player.fallTimer = 0;
  if (cause !== 'fall' && cause !== 'abyss') {
    player.fallStartY = player.y;
    player.fallDist = 0;
  }
  stopActiveMotion(true);
  closeMotionBar(true);
  closeChatBar(true);
  closeInstrumentDock(true);
  emitWorldEvent('player:death', { cause });
  runtime.mount = null;
  runtime.seated = null;
  runtime.seatCd = 0;
  runtime.seatNeedsDownRelease = false;
  runtime.swingLine = null;
  hideDialogue();

  const cx = player.x + player.w * 0.5;
  const cy = player.y + player.h * 0.5;

  if (player.deathFallRagdoll) {
    const spinDir = Math.abs(player.vx) > 8 ? Math.sign(player.vx) : player.facing;
    player.vx = clamp(player.vx + spinDir * 24, -170, 170);
    player.vy = Math.max(player.vy, 95);
    player.deathAngVel = spinDir * (6.8 + Math.random() * 3.8);
    spawnBurstParticles(cx, cy, '#d8a557', 10, 72);
    SFX.playDeath('abyss');
  } else if (cause === 'drown') {
    // Gentle underwater slump (never pop upward out of shallow water)
    player.vx *= 0.22;
    player.vy = Math.max(4, Math.min(player.vy, 14));
    player.deathAngVel = 0;
    for (let i = 0; i < 8; i++) {
      spawnWaterBubble(cx + (Math.random() - 0.5) * 10, cy + (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 20, -28);
    }
    spawnBurstParticles(cx, cy, '#a8dff8', 5, 28);
    SFX.playDeath('drown');
  } else {
    // Tumble-fall in sitting cel away from the HARMFUL / DEADLY hazard
    const knock = knockDir !== 0 ? Math.sign(knockDir) : -player.facing;
    player.vx = knock * (78 + Math.random() * 28);
    player.vy = -148;
    player.deathAngVel = knock * (8.2 + Math.random() * 3.0);
    player.scaleX = 0.86;
    player.scaleY = 1.16;
    spawnBurstParticles(cx, cy, '#cf5959', 12, 74);
    SFX.playDeath('deadly');
  }
}

export function revivePlayerNearDeath() {
  const world = getActiveWorld();
  // Restore any crumbled blocks first so nearby safe ledges are solid
  runtime.crumbling.clear();

  // For abyss fall deaths, anchor search to where they fell off; otherwise nearest safe spot to body
  const refX = player.deathCause === 'abyss' ? player.deathX : player.x;
  const refY = player.deathCause === 'abyss' ? player.deathY : player.y;
  const safe = findSafestRevivePos(world, refX, refY);

  player.x = safe.x;
  player.y = safe.y;
  player.prevX = safe.x;
  player.prevY = safe.y;
  player.vx = 0;
  player.vy = 0;
  player.grounded = false;
  player.airFromJump = false;
  player.onSlip = false;
  player.onSticky = false;
  player.surfaceSound = 'DEFAULT';
  player.climbing = false;
  player.climbCooldown = 0;
  player.onWalkableBack = false;
  player.walkableJumpCd = 0;
  player.bounceBoostTimer = 0;
  player.bounceBoostVecY = 0;
  player.inLiquid = false;
  player.inThickLiquid = false;
  player.swimming = false;
  player.swimTilt = 0;
  player.liquidHazardTickTimer = 0;
  player.sitting = false;
  player.laying = false;
  player.running = false;
  player.sleepZTimer = 0;
  player.fallTimer = 0;
  player.fallStartY = player.y;
  player.fallDist = 0;
  player.dead = false;
  player.deathTimer = 0;
  player.deathCause = null;
  player.deathAngle = 0;
  player.deathAngVel = 0;
  player.deathFallRagdoll = false;
  player.hurtAngle = 0;
  player.hurtAngVel = 0;
  player.health = player.maxHealth;
  player.healthTrail = player.maxHealth;
  player.breath = player.maxBreath;
  player.submerged = false;
  player.inBreathableLiquid = false;
  player.breathHudAlpha = 0;
  player.breathFullDelay = 0;
  player.healthFullDelay = 0.9;
  player.healthRegenDelay = 0;
  player.drownTickTimer = 0;
  player.damageFlashTimer = 0;
  player.damageFlashKind = 'hurt';
  player.breathPopFx.length = 0;
  player.respawnTimer = 0.42;
  player.scaleX = 0.86;
  player.scaleY = 1.18;
  runtime.hurtCd = 1.1;
  runtime.hurtFlash = 0;

  // If camera drifted very far down into the abyss during ragdoll, ease it near the revive spot
  const camDist = Math.hypot((safe.x + player.w * 0.5) - camera.x, (safe.y + player.h * 0.5) - camera.y);
  if (camDist > 220) {
    const pull = 1 - 150 / camDist;
    camera.x += ((safe.x + player.w * 0.5) - camera.x) * pull;
    camera.y += ((safe.y + player.h * 0.5) - camera.y) * pull;
  }

  const rcx = safe.x + player.w * 0.5;
  const rcy = safe.y + player.h * 0.5;
  worldFX.interactRings.push({ x: rcx, y: rcy, timer: 0, maxTimer: 0.34 });
  spawnBurstParticles(rcx, rcy, '#f28c38', 12, 68);
  SFX.playRespawn();
}

export function stepDeathAnimation(world, dt) {
  player.deathTimer = Math.max(0, player.deathTimer - dt);
  if (player.damageFlashTimer > 0) player.damageFlashTimer = Math.max(0, player.damageFlashTimer - dt);
  if (player.healthTrail > 0 && player.damageFlashTimer <= 0.14) {
    player.healthTrail = Math.max(0, player.healthTrail - Math.max(36, player.healthTrail * 4.2) * dt);
  }
  player.healthHudAlpha = 1;

  if (player.deathCause === 'drown') {
    // Calm underwater collapse: gently drifts & sinks in sitting cel with full wall/floor collision
    player.vx *= Math.exp(-5.0 * dt);
    player.vy += (18 - player.vy) * (1 - Math.exp(-3.4 * dt));

    // Horizontal move & solid wall stop
    player.x += player.vx * dt;
    const hTop = Math.floor((player.y + 2) / TILE);
    const hBot = Math.floor((player.y + player.h - 2) / TILE);
    if (player.vx > 0) {
      const rTx = Math.floor((player.x + player.w - 0.001) / TILE);
      for (let ty = hTop; ty <= hBot; ty++) {
        if (isFullSolidAt(world, rTx, ty)) {
          player.x = rTx * TILE - player.w;
          player.vx = 0;
          break;
        }
      }
    } else if (player.vx < 0) {
      const lTx = Math.floor(player.x / TILE);
      for (let ty = hTop; ty <= hBot; ty++) {
        if (isFullSolidAt(world, lTx, ty)) {
          player.x = (lTx + 1) * TILE;
          player.vx = 0;
          break;
        }
      }
    }

    // Vertical sink & full-width floor/one-way stop
    let restingOnFloor = false;
    const prevBot = player.y + player.h;
    player.y += player.vy * dt;
    const vLeft = Math.floor((player.x + 2) / TILE);
    const vRight = Math.floor((player.x + player.w - 3) / TILE);
    if (player.vy >= 0) {
      const footTy = Math.floor((player.y + player.h - 0.001) / TILE);
      for (let tx = vLeft; tx <= vRight; tx++) {
        const hitSolid = isFullSolidAt(world, tx, footTy);
        const hitOneWay = isOneWaySupportAt(world, tx, footTy) && prevBot <= footTy * TILE + 6;
        if (hitSolid || hitOneWay) {
          player.y = footTy * TILE - player.h;
          player.vy = 0;
          player.vx *= Math.exp(-10 * dt);
          restingOnFloor = true;
          break;
        }
      }
    }

    const baseAng = player.facing * (Math.PI * 0.5);
    const sway = restingOnFloor ? 0 : Math.sin(state.uiTime * 2.4) * 0.07;
    player.deathAngle += ((baseAng + sway) - player.deathAngle) * (1 - Math.exp(-4.8 * dt));
    if (Math.random() < dt * 2.6) {
      spawnWaterBubble(player.x + player.w * 0.5 + (Math.random() - 0.5) * 6, player.y + player.h * 0.35, 0, -22);
    }
  } else {
    // Unified sitting-cel tumble-fall physics for fall/abyss AND harmful/deadly deaths
    const gravScale = (player.deathFallRagdoll ? 1.05 : 1.0) * sanitizeWorldGravity(world && world.gravityScale);
    const maxSpd = player.deathFallRagdoll ? PHYS.maxFall * 1.45 : PHYS.maxFall * 1.15;
    player.vy = Math.min(maxSpd, player.vy + PHYS.gravity * gravScale * dt);
    player.vx *= Math.exp(-0.55 * dt);
    if (player.deathFallRagdoll && player.vy > 20) {
      if (!Number.isFinite(player.fallStartY) || player.y < player.fallStartY) {
        player.fallStartY = player.y;
      }
      player.fallDist = Math.max(player.fallDist || 0, player.y - player.fallStartY);
    } else if (player.vy <= 20) {
      player.fallStartY = player.y;
      player.fallDist = 0;
    }

    // Horizontal move & solid wall bounce
    player.x += player.vx * dt;
    const hTop = Math.floor((player.y + 2) / TILE);
    const hBot = Math.floor((player.y + player.h - 2) / TILE);
    if (player.vx > 0) {
      const rTx = Math.floor((player.x + player.w - 0.001) / TILE);
      for (let ty = hTop; ty <= hBot; ty++) {
        if (isFullSolidAt(world, rTx, ty)) {
          const wallImp = Math.abs(player.vx);
          player.x = rTx * TILE - player.w;
          player.vx = -player.vx * 0.48;
          if (wallImp > 35) {
            player.deathAngVel = -player.deathAngVel * 0.65 + (Math.random() - 0.5) * 3.5;
            player.scaleX = 0.84;
            player.scaleY = 1.16;
          }
          break;
        }
      }
    } else if (player.vx < 0) {
      const lTx = Math.floor(player.x / TILE);
      for (let ty = hTop; ty <= hBot; ty++) {
        if (isFullSolidAt(world, lTx, ty)) {
          const wallImp = Math.abs(player.vx);
          player.x = (lTx + 1) * TILE;
          player.vx = -player.vx * 0.48;
          if (wallImp > 35) {
            player.deathAngVel = -player.deathAngVel * 0.65 + (Math.random() - 0.5) * 3.5;
            player.scaleX = 0.84;
            player.scaleY = 1.16;
          }
          break;
        }
      }
    }

    // Vertical move, floor bounce (solid + one-way) & ceiling bounce
    let restingOnFloor = false;
    const prevBot = player.y + player.h;
    player.y += player.vy * dt;
    const vLeft = Math.floor((player.x + 2) / TILE);
    const vRight = Math.floor((player.x + player.w - 3) / TILE);
    if (player.vy >= 0) {
      const footTy = Math.floor((player.y + player.h - 0.001) / TILE);
      for (let tx = vLeft; tx <= vRight; tx++) {
        const hitSolid = isFullSolidAt(world, tx, footTy);
        const hitOneWay = isOneWaySupportAt(world, tx, footTy) && prevBot <= footTy * TILE + 6;
        if (hitSolid || hitOneWay) {
          const impSpd = Math.abs(player.vy);
          player.y = footTy * TILE - player.h;
          if (impSpd > 62) {
            player.vy = -impSpd * 0.38;
            player.vx *= 0.72;
            const spinSign = Math.abs(player.vx) > 6 ? Math.sign(player.vx) : (Math.sign(player.deathAngVel) || player.facing);
            player.deathAngVel = spinSign * clamp(impSpd * 0.042, 3.0, 10.5);
            player.scaleX = 1.22;
            player.scaleY = 0.78;
            const imp = clamp(impSpd / 240, 0.25, 1.0);
            const floorFx = getTileFxColors(getMainTileInfo(world, tx, footTy), '#9aa4b8');
            spawnLandingDust(player.x + player.w * 0.5, player.y + player.h, imp, false, floorFx.main);
            SFX.playLand(imp * 0.8, false);
          } else {
            player.vy = 0;
            player.vx *= Math.exp(-9.5 * dt);
            player.deathAngVel *= Math.exp(-8.5 * dt);
            restingOnFloor = true;
          }
          break;
        }
      }
    } else {
      const headTy = Math.floor(player.y / TILE);
      for (let tx = vLeft; tx <= vRight; tx++) {
        if (isFullSolidAt(world, tx, headTy)) {
          player.y = (headTy + 1) * TILE;
          player.vy = -player.vy * 0.32;
          player.deathAngVel *= 0.75;
          break;
        }
      }
    }

    player.deathAngle += player.deathAngVel * dt;
    if (restingOnFloor && Math.abs(player.deathAngVel) < 2.2) {
      // Flop gently onto nearest flat sideways angle (±π/2, ±3π/2, ...) once settled
      const restAngle = Math.floor(player.deathAngle / Math.PI) * Math.PI + Math.PI * 0.5;
      player.deathAngle += (restAngle - player.deathAngle) * (1 - Math.exp(-8.5 * dt));
    }

    if (player.deathFallRagdoll && Math.abs(player.vy) > 125 && Math.random() < dt * 12) {
      spawnParticle(
        player.x + player.w * 0.5 + (Math.random() - 0.5) * 10,
        player.y + player.h * 0.5 + (Math.random() - 0.5) * 10,
        (Math.random() - 0.5) * 14,
        -22,
        0.24,
        '#9aa4b8',
        1.2,
        0
      );
    }
  }

  const scK = 1 - Math.exp(-12 * dt);
  player.scaleX += (1 - player.scaleX) * scK;
  player.scaleY += (1 - player.scaleY) * scK;

  if (player.deathTimer <= 0) {
    revivePlayerNearDeath();
  }
}

const CRUMBLE_GONE_SEC = 2.25;
const CRUMBLE_FADE_SEC = 0.50;

function spawnCrumbleDebris(tx, ty, info) {
  const crFx = getTileFxColors(info, '#8b94a6');
  const bx = tx * TILE;
  const by = ty * TILE;
  // Tumbling pixel chunks shed directly across the shattered 19x19 tile face
  for (let i = 0; i < 10; i++) {
    const px = bx + 2 + (i % 4) * 4.5 + (Math.random() - 0.5) * 2.5;
    const py = by + 2 + Math.floor(i / 4) * 5.5 + (Math.random() - 0.5) * 2.5;
    const vx = ((px - (bx + TILE * 0.5)) * 3.8) + (Math.random() - 0.5) * 24;
    const vy = -(10 + Math.random() * 28) + Math.floor(i / 4) * 9;
    const col = i % 3 === 0 ? crFx.main : (i % 3 === 1 ? crFx.secondary : crFx.dark);
    spawnParticle(
      px,
      py,
      vx,
      vy,
      0.34 + Math.random() * 0.24,
      col,
      i < 6 ? (2 + Math.random() * 1.2) : 1.4,
      250
    );
  }
  // Fine settling dust puff
  spawnBurstParticles(bx + TILE * 0.5, by + TILE * 0.5, crFx.light, 5, 36, crFx.main);
}

function shatterCrumblingTile(world, tx, ty, info, goneSec = CRUMBLE_GONE_SEC, playSound = true) {
  if (!info || info.type !== 'CRUMBLING' || info.subType === 'FLEXIBLE') return false;
  const cur = runtime.crumbling.get(info.key);
  if (cur && (cur.state === 'gone' || cur.state === 'fadein')) return false;
  runtime.crumbling.set(info.key, {
    state: 'gone',
    timer: goneSec,
    duration: goneSec,
    waitingClear: false
  });
  spawnCrumbleDebris(tx, ty, info);
  if (playSound) SFX.playCrumbleBreak();
  return true;
}

function triggerCrumblingStep(world, tx, ty, info, wasGrounded, preImpactVy) {
  if (!info || info.type !== 'CRUMBLING') return;
  if (info.subType === 'FLEXIBLE') {
    const fl = runtime.flexOffsets.get(info.key) || { y: 0, vy: 0 };
    if (!wasGrounded && preImpactVy > 35) {
      fl.vy += clamp(preImpactVy * 0.42, 22, 85);
    }
    fl.y = Math.max(fl.y, 1.8);
    runtime.flexOffsets.set(info.key, fl);
    return;
  }
  if (runtime.crumbling.has(info.key)) return;
  const delay = info.subType === 'INSTANT' ? 0.10 : (info.subType === 'FAST' ? 0.30 : 0.62);
  runtime.crumbling.set(info.key, {
    state: 'shake',
    timer: delay,
    duration: delay,
    waitingClear: false
  });
  emitWorldEvent('mp:action', { kind: 'crumble', tx, ty });
  SFX.playCrumbleShake();
  const crFx = getTileFxColors(info, '#8b94a6');
  for (let i = 0; i < 3; i++) {
    spawnParticle(
      tx * TILE + 3 + Math.random() * (TILE - 6),
      (ty + 1) * TILE - 1,
      (Math.random() - 0.5) * 18,
      8 + Math.random() * 14,
      0.22 + Math.random() * 0.14,
      i === 0 ? crFx.main : crFx.secondary,
      1.4,
      175
    );
  }
}

function isTileBlockedByActor(tx, ty) {
  const bx0 = tx * TILE + 1;
  const by0 = ty * TILE + 1;
  const bx1 = (tx + 1) * TILE - 1;
  const by1 = (ty + 1) * TILE - 1;
  if (!player.dead) {
    if (player.x + player.w > bx0 && player.x < bx1 && player.y + player.h > by0 && player.y < by1) {
      return true;
    }
  }
  if (runtime.dynamics.size > 0) {
    for (const dyn of runtime.dynamics.values()) {
      if (dyn.exploded) continue;
      if (dyn.x + TILE > bx0 && dyn.x < bx1 && dyn.y + TILE > by0 && dyn.y < by1) {
        return true;
      }
    }
  }
  return false;
}

export function detonateExplosive(world, dyn, fromRemote = false) {
  if (!dyn || dyn.exploded) return;
  dyn.exploded = true;
  dyn.vx = 0;
  dyn.vy = 0;
  runtime.exploded.add(dyn.key);
  runtime.explosiveFuses.delete(dyn.key);
  if (runtime.grabbedDyn && runtime.grabbedDyn.key === dyn.key) {
    runtime.grabbedDyn = null;
  }

  const cx = dyn.x + TILE * 0.5;
  const cy = dyn.y + TILE * 0.5;
  const sp = getSpriteById(dyn.id);
  const fx = getTileFxColors(sp, '#f28c38');
  const blastR = TILE * 4.8;

  if (!fromRemote) {
    emitWorldEvent('mp:action', {
      kind: 'explode',
      key: dyn.key,
      x: Math.round(cx),
      y: Math.round(cy),
      color: fx.main,
      bright: fx.bright || '#ffd48c'
    });
  }

  SFX.playExplosion(1.0);
  runtime.screenShake = Math.min(0.45, (runtime.screenShake || 0) + 0.30);
  if (runtime.shockwaves.length >= 12) runtime.shockwaves.shift();
  runtime.shockwaves.push({
    x: cx,
    y: cy,
    r: 3,
    maxR: blastR,
    timer: 0,
    maxTimer: 0.34,
    color: fx.bright || '#ffd48c'
  });

  // Fiery flash core + smoke + colored debris particles
  spawnBurstParticles(cx, cy, '#fff4df', 8, 95, '#ffb44c');
  spawnBurstParticles(cx, cy, fx.main, 12, 130, '#e85a34');
  for (let i = 0; i < 8; i++) {
    const ang = Math.random() * Math.PI * 2;
    const spd = 25 + Math.random() * 55;
    spawnParticle(cx, cy, Math.cos(ang) * spd, Math.sin(ang) * spd - 22, 0.45 + Math.random() * 0.35, '#4c5261', 2.5, -24);
  }

  // Blast nearby DYNAMIC bodies radially & trigger chain explosions
  for (const other of runtime.dynamics.values()) {
    if (other === dyn || other.exploded) continue;
    const ox = other.x + TILE * 0.5;
    const oy = other.y + TILE * 0.5;
    const dx = ox - cx;
    const dy = oy - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > blastR) continue;
    const falloff = 1 - dist / blastR;
    const invD = dist > 0.5 ? 1 / dist : 1;
    const nx = dist > 0.5 ? dx * invD : (Math.random() - 0.5);
    const ny = dist > 0.5 ? dy * invD : -1;
    if (dist < TILE * 2.5) other.frozen = false;
    if (!other.frozen) {
      const imp = (340 * falloff) / Math.max(0.55, other.mass || 1);
      other.vx += nx * imp;
      other.vy += ny * imp - 95 * falloff;
      other.omega = (other.omega || 0) + nx * 12 * falloff;
      other.grounded = false;
      other.scaleX = 1.18;
      other.scaleY = 0.84;
    }
    if (other.subType === 'EXPLOSIVE' && dist < TILE * 3.6 && !runtime.explosiveFuses.has(other.key)) {
      runtime.explosiveFuses.set(other.key, 0.08 + (dist / (TILE * 3.6)) * 0.09);
    }
  }

  // Shatter CRUMBLING blocks within inner blast radius
  const crRad = 3;
  const cTx = Math.floor(cx / TILE);
  const cTy = Math.floor(cy / TILE);
  for (let dy = -crRad; dy <= crRad; dy++) {
    for (let dx = -crRad; dx <= crRad; dx++) {
      if (Math.hypot(dx, dy) > 3.2) continue;
      const info = getMainTileInfo(world, cTx + dx, cTy + dy);
      if (info && info.type === 'CRUMBLING' && info.subType !== 'FLEXIBLE') {
        shatterCrumblingTile(world, cTx + dx, cTy + dy, info, 2.5, false);
      }
    }
  }

  // Launch player with blast shockwave
  if (!player.dead) {
    const px = player.x + player.w * 0.5;
    const py = player.y + player.h * 0.5;
    const dx = px - cx;
    const dy = py - cy;
    const dist = Math.hypot(dx, dy);
    if (dist < blastR) {
      if (runtime.seated) releaseSeat(false);
      const falloff = 1 - dist / blastR;
      const nx = dist > 0.5 ? dx / dist : player.facing;
      const ny = dist > 0.5 ? dy / dist : -1;
      const imp = 290 * falloff;
      player.vx += nx * imp;
      player.vy = Math.min(player.vy, ny * imp - 125 * falloff);
      player.grounded = false;
      player.climbing = false;
      player.onWalkableBack = false;
      player.walkableJumpCd = 0.16;
      player.hurtAngVel = nx * 9 * falloff;
      player.scaleX = 0.84;
      player.scaleY = 1.18;
    }
  }
}

function resolveJointEndpoint(world, key) {
  const dyn = runtime.dynamics.get(key);
  if (dyn && !dyn.exploded) {
    return {
      isDyn: true,
      dyn,
      x: dyn.x + TILE * 0.5,
      y: dyn.y + TILE * 0.5,
      invMass: dyn.frozen ? 0 : (1 / Math.max(0.3, dyn.mass || 1))
    };
  }
  const sep = key.indexOf(',');
  if (sep <= 0) return null;
  const tx = parseInt(key.slice(0, sep), 10);
  const ty = parseInt(key.slice(sep + 1), 10);
  if (!world.layers.main[key] && !world.layers.bg[key] && !world.layers.fg[key]) return null;
  return {
    isDyn: false,
    dyn: null,
    x: tx * TILE + TILE * 0.5,
    y: ty * TILE + TILE * 0.5,
    invMass: 0
  };
}

/* Reusable scratch containers (eliminates 60Hz per-tick Set/Map GC churn) */
const _wiredTargets = new Set();
const _wiredSources = new Set();
const _incomingByTarget = new Map();
const _prevPlates = new Set();
const _liveLogicKeys = new Set();
const _gateState = new Map();
const _unwiredSources = [];
const _curSwitches = new Set();
const _curChangingTouch = new Set();
const _wireArrPool = [];

/* =========================================================================
   MULTI-HOP MACHINE SIGNAL & LOGIC GATE EVALUATOR
   Supports SWITCH (Toggle/Timed/Pulse), PRESSURE PLATE, TIMER, PROXIMITY,
   NOT GATE, AND GATE, OR / RELAY (with optional delay), & inverted wires.
   Runs both at 60Hz in PLAY and live-preview in BUILD Blueprint Wire mode.
   ========================================================================= */
export function evaluateWireNetwork(world, dt = 0, blueprintPreview = false) {
  const wires = Array.isArray(world.wires) ? world.wires : [];
  _wiredTargets.clear();
  _wiredSources.clear();
  if (_incomingByTarget.size > 0) {
    for (const arr of _incomingByTarget.values()) {
      arr.length = 0;
      _wireArrPool.push(arr);
    }
    _incomingByTarget.clear();
  }
  runtime.wiredTargets.clear();
  for (let i = 0; i < wires.length; i++) {
    const w = wires[i];
    _wiredSources.add(w.from);
    _wiredTargets.add(w.to);
    runtime.wiredTargets.add(w.to);
    let list = _incomingByTarget.get(w.to);
    if (!list) {
      list = _wireArrPool.length > 0 ? _wireArrPool.pop() : [];
      _incomingByTarget.set(w.to, list);
    }
    list.push(w);
  }

  // Decrement TIMED / PULSE switches
  if (dt > 0 && runtime.switchTimers.size > 0) {
    for (const [k, rem] of runtime.switchTimers.entries()) {
      const next = rem - dt;
      if (next <= 0) {
        runtime.switchTimers.delete(k);
        runtime.activators.set(k, false);
        if (!blueprintPreview) SFX.playSwitch(false);
      } else {
        runtime.switchTimers.set(k, next);
      }
    }
  }

  _prevPlates.clear();
  for (const pk of runtime.platePressed) _prevPlates.add(pk);
  runtime.platePressed.clear();
  runtime.timerOn.clear();
  runtime.proxActive.clear();
  _unwiredSources.length = 0;
  const clockT = blueprintPreview ? state.uiTime : state.simTime;

  // Iterate ONLY cached ACTIVATOR sources (O(sources) instead of O(world tiles)!)
  const sources = runtime.actSources;
  for (let i = 0; i < sources.length; i++) {
    const src = sources[i];
    const sp = getSpriteById(src.id);
    if (!sp) continue;
    const key = src.key;
    const tx = src.tx;
    const ty = src.ty;
    const opts = sp.actOpts || {};

    if (src.subType === 'PRESSURE PLATE') {
      const cx = (tx + 0.5) * TILE;
      let pressed = false;
      if (!player.dead) {
        const px = player.x + player.w * 0.5;
        const py = player.y + player.h - 2;
        if (Math.abs(px - cx) <= TILE * 0.78 && py >= ty * TILE - 3 && player.y <= (ty + 1) * TILE) {
          pressed = true;
        }
      }
      if (!pressed) {
        for (const dyn of runtime.dynamics.values()) {
          if (dyn.exploded) continue;
          const dx = dyn.x + TILE * 0.5;
          const dy = dyn.y + TILE - 2;
          if (Math.abs(dx - cx) <= TILE * 0.8 && dy >= ty * TILE - 3 && dyn.y <= (ty + 1) * TILE) {
            pressed = true;
            break;
          }
        }
      }
      if (pressed) {
        runtime.platePressed.add(key);
        if (!_wiredSources.has(key)) _unwiredSources.push({ tx, ty, radius: 6 });
      }
      if (!blueprintPreview && pressed !== _prevPlates.has(key)) {
        SFX.playSwitch(pressed);
      }
    } else if (src.subType === 'TIMER') {
      const period = Math.max(0.4, Number(opts.interval) || 1.5);
      const phase = Math.floor((clockT + (tx * 0.17 + ty * 0.11)) / period) % 2 === 1;
      if (phase) {
        runtime.timerOn.add(key);
        if (!_wiredSources.has(key)) _unwiredSources.push({ tx, ty, radius: 6 });
      }
    } else if (src.subType === 'PROXIMITY') {
      const rngPx = (Number(opts.range) || 4) * TILE;
      const cx = (tx + 0.5) * TILE;
      const cy = (ty + 0.5) * TILE;
      let detected = false;
      if (!player.dead) {
        if (Math.hypot((player.x + player.w * 0.5) - cx, (player.y + player.h * 0.5) - cy) <= rngPx) {
          detected = true;
        }
      }
      if (!detected) {
        for (const dyn of runtime.dynamics.values()) {
          if (dyn.exploded) continue;
          if (Math.hypot((dyn.x + TILE * 0.5) - cx, (dyn.y + TILE * 0.5) - cy) <= rngPx) {
            detected = true;
            break;
          }
        }
      }
      if (detected) {
        runtime.proxActive.add(key);
        if (!_wiredSources.has(key)) _unwiredSources.push({ tx, ty, radius: Number(opts.range) || 4 });
      }
    } else if (src.subType === 'SWITCH') {
      if (runtime.activators.get(key) && !_wiredSources.has(key)) {
        _unwiredSources.push({ tx, ty, radius: 14 });
      }
    }
  }

  // Prune stale gate outputs / relay timers for removed tiles
  const logicNodes = runtime.actLogic;
  _liveLogicKeys.clear();
  for (let i = 0; i < logicNodes.length; i++) _liveLogicKeys.add(logicNodes[i].key);
  if (runtime.gateOutputs.size > _liveLogicKeys.size) {
    for (const k of runtime.gateOutputs.keys()) if (!_liveLogicKeys.has(k)) runtime.gateOutputs.delete(k);
  }
  if (runtime.relayTimers.size > _liveLogicKeys.size) {
    for (const k of runtime.relayTimers.keys()) if (!_liveLogicKeys.has(k)) runtime.relayTimers.delete(k);
  }
  if (runtime.counterStates.size > _liveLogicKeys.size) {
    for (const k of runtime.counterStates.keys()) if (!_liveLogicKeys.has(k)) runtime.counterStates.delete(k);
  }
  if (runtime.randomStates.size > _liveLogicKeys.size) {
    for (const k of runtime.randomStates.keys()) if (!_liveLogicKeys.has(k)) runtime.randomStates.delete(k);
  }

  const isBaseSourceOn = key => Boolean(
    runtime.activators.get(key) ||
    runtime.platePressed.has(key) ||
    runtime.timerOn.has(key) ||
    runtime.proxActive.has(key) ||
    runtime.interactWireActive.has(key) ||
    (runtime.interactFrames.get(key) || 0) > 0
  );

  // Iterative fixed-point propagation through chained logic gates (up to 6 hops)
  _gateState.clear();
  for (const [k, v] of runtime.gateOutputs.entries()) _gateState.set(k, v);

  if (logicNodes.length > 0) {
    for (let pass = 0; pass < 6; pass++) {
      let changed = false;
      for (let i = 0; i < logicNodes.length; i++) {
        const node = logicNodes[i];
        const sp = getSpriteById(node.id);
        const delay = (sp && sp.actOpts && Number(sp.actOpts.delay)) || 0;
        const inc = _incomingByTarget.get(node.key);
        let anyOn = false;
        let allOn = Boolean(inc && inc.length > 0);
        if (inc) {
          for (let j = 0; j < inc.length; j++) {
            const w = inc[j];
            const rawSrc = isBaseSourceOn(w.from) || Boolean(_gateState.get(w.from));
            const sig = w.invert ? !rawSrc : rawSrc;
            if (sig) anyOn = true;
            else allOn = false;
          }
        }
        let outVal = false;
        if (node.subType === 'NOT GATE') {
          outVal = !anyOn;
        } else if (node.subType === 'AND GATE') {
          outVal = allOn;
        } else if (node.subType === 'COUNTER') {
          let cSt = runtime.counterStates.get(node.key);
          if (!cSt) {
            cSt = { count: 0, prevIn: false, nextIn: anyOn, out: false };
            runtime.counterStates.set(node.key, cSt);
          }
          cSt.nextIn = anyOn;
          outVal = Boolean(cSt.out);
        } else if (node.subType === 'RANDOMIZER') {
          let rSt = runtime.randomStates.get(node.key);
          if (!rSt) {
            rSt = { prevIn: false, nextIn: anyOn, out: false };
            runtime.randomStates.set(node.key, rSt);
          }
          rSt.nextIn = anyOn;
          outVal = Boolean(rSt.out);
        } else {
          if (delay > 0 && dt > 0) {
            let rSt = runtime.relayTimers.get(node.key);
            if (!rSt) {
              rSt = { target: anyOn, timer: 0, out: false, nextIn: anyOn };
              runtime.relayTimers.set(node.key, rSt);
            }
            rSt.nextIn = anyOn;
            outVal = rSt.out;
          } else {
            outVal = anyOn;
          }
        }
        if (Boolean(_gateState.get(node.key)) !== outVal) {
          _gateState.set(node.key, outVal);
          changed = true;
        }
      }
      if (!changed && pass >= 1) break;
    }

    // Advance delayed OR / RELAY timers and edge-triggered COUNTER / RANDOMIZER gates once per step
    if (dt > 0) {
      for (let i = 0; i < logicNodes.length; i++) {
        const node = logicNodes[i];
        const sp = getSpriteById(node.id);
        const opts = (sp && sp.actOpts) || {};
        if (node.subType === 'OR / RELAY') {
          const delay = Number(opts.delay) || 0;
          if (delay <= 0) continue;
          const rSt = runtime.relayTimers.get(node.key);
          if (!rSt) continue;
          const desired = Boolean(rSt.nextIn);
          if (desired !== rSt.target) {
            rSt.target = desired;
            rSt.timer = delay;
          }
          if (rSt.out !== rSt.target) {
            rSt.timer -= dt;
            if (rSt.timer <= 0) {
              rSt.out = rSt.target;
              rSt.timer = 0;
              _gateState.set(node.key, rSt.out);
            }
          }
        } else if (node.subType === 'COUNTER') {
          const cSt = runtime.counterStates.get(node.key);
          if (!cSt) continue;
          const target = Math.max(1, Math.min(20, Math.round(Number(opts.targetCount) || 3)));
          const autoReset = Boolean(opts.autoReset);
          const rising = Boolean(cSt.nextIn) && !cSt.prevIn;
          cSt.prevIn = Boolean(cSt.nextIn);
          if (rising) {
            if (cSt.out && autoReset) {
              cSt.count = 0;
              cSt.out = false;
            } else {
              cSt.count = Math.min(target, cSt.count + 1);
              cSt.out = cSt.count >= target;
            }
            if (!blueprintPreview) SFX.playSwitch(cSt.out);
            _gateState.set(node.key, cSt.out);
          }
        } else if (node.subType === 'RANDOMIZER') {
          const rSt = runtime.randomStates.get(node.key);
          if (!rSt) continue;
          const chance = Math.max(10, Math.min(90, Number(opts.chance) || 50));
          const rising = Boolean(rSt.nextIn) && !rSt.prevIn;
          rSt.prevIn = Boolean(rSt.nextIn);
          if (rising) {
            rSt.out = (Math.random() * 100) < chance;
            if (!blueprintPreview) SFX.playSwitch(rSt.out);
            _gateState.set(node.key, rSt.out);
          }
        }
      }
    }
  }

  runtime.gateOutputs.clear();
  for (const [k, v] of _gateState.entries()) runtime.gateOutputs.set(k, v);

  if (!blueprintPreview) {
    runtime.prevPoweredTargets.clear();
    for (const pk of runtime.poweredTargets) runtime.prevPoweredTargets.add(pk);
  }
  runtime.poweredTargets.clear();
  runtime.poweredWires.clear();

  for (let i = 0; i < wires.length; i++) {
    const w = wires[i];
    const srcOn = isBaseSourceOn(w.from) || Boolean(runtime.gateOutputs.get(w.from));
    const sig = w.invert ? !srcOn : srcOn;
    if (sig) {
      runtime.poweredWires.add(i);
      runtime.poweredTargets.add(w.to);
    }
  }

  // Unwired plates / timers / switches / proximity drive nearby unwired DOOR / PISTON / CHANGE / TNT
  if (_unwiredSources.length > 0 && runtime.actProxTargets.length > 0) {
    const proxTargets = runtime.actProxTargets;
    for (let ti = 0; ti < proxTargets.length; ti++) {
      const tgt = proxTargets[ti];
      if (_wiredTargets.has(tgt.key)) continue;
      for (let i = 0; i < _unwiredSources.length; i++) {
        const s = _unwiredSources[i];
        if (Math.hypot(tgt.tx - s.tx, tgt.ty - s.ty) <= s.radius) {
          runtime.poweredTargets.add(tgt.key);
          break;
        }
      }
    }
  }

  // Sync wired DOOR & CHANGE states cleanly with poweredTargets
  for (const k of _wiredTargets) {
    const pt = parseTileKey(k);
    if (!pt) continue;
    const info = getMainTileInfo(world, pt.tx, pt.ty);
    if (!info || info.type !== 'ACTIVATOR') continue;
    const isOn = runtime.poweredTargets.has(k);
    if (info.subType === 'DOOR') {
      if (isOn) runtime.doorsOpen.add(k);
      else runtime.doorsOpen.delete(k);
    } else if (info.subType === 'CHANGE') {
      if (isOn) runtime.activatedTiles.add(k);
      else runtime.activatedTiles.delete(k);
    }
  }

  return { wires, wiredTargets: _wiredTargets, wiredSources: _wiredSources, pistonEntries: runtime.actPistons };
}

export function updateRuntimeObjects(world, dt) {
  if (runtime.teleportCd > 0) runtime.teleportCd = Math.max(0, runtime.teleportCd - dt);
  if (runtime.hurtCd > 0) runtime.hurtCd = Math.max(0, runtime.hurtCd - dt);
  if (runtime.hurtFlash > 0) runtime.hurtFlash = Math.max(0, runtime.hurtFlash - dt);
  if (runtime.holdSwingTimer > 0) runtime.holdSwingTimer = Math.max(0, runtime.holdSwingTimer - dt);
  if (runtime.dropThruTimer > 0) runtime.dropThruTimer = Math.max(0, runtime.dropThruTimer - dt);
  if (runtime.consumeCd > 0) runtime.consumeCd = Math.max(0, runtime.consumeCd - dt);
  if (runtime.screenShake > 0) runtime.screenShake = Math.max(0, runtime.screenShake - dt * 1.4);

  // Tick Movie Camera timed hold durations strictly in PLAY simulation time
  if (runtime.cameraTimers.size > 0) {
    for (const [ck, st] of runtime.cameraTimers.entries()) {
      if (st && st.state === 'holding') {
        st.rem -= dt;
        if (st.rem <= 0) {
          st.state = 'cooldown';
          st.rem = 0;
        }
      }
    }
  }

  // Step explosive chain-detonation fuses
  if (runtime.explosiveFuses.size > 0) {
    const toBlow = [];
    for (const [k, rem] of runtime.explosiveFuses.entries()) {
      const next = rem - dt;
      if (next <= 0) toBlow.push(k);
      else runtime.explosiveFuses.set(k, next);
    }
    for (let i = 0; i < toBlow.length; i++) {
      runtime.explosiveFuses.delete(toBlow[i]);
      const d = runtime.dynamics.get(toBlow[i]);
      if (d && !d.exploded) detonateExplosive(world, d);
    }
  }

  // Evaluate Signal Sources (SWITCH, PRESSURE PLATE, TIMER, PROXIMITY, INTERACTING), Logic Gates & Wire Network
  const { wiredTargets, pistonEntries } = evaluateWireNetwork(world, dt);

  // Step ACTIVATOR (SPAWNER) object emitters on rising wire edge
  const spawners = runtime.actSpawners;
  for (let i = 0; i < spawners.length; i++) {
    const spw = spawners[i];
    const isPow = runtime.poweredTargets.has(spw.key);
    const wasPow = runtime.prevPoweredTargets.has(spw.key);
    if (!isPow || wasPow) continue;
    const spwSp = getSpriteById(spw.id);
    const opts = (spwSp && spwSp.actOpts) || {};
    const targetSp = opts.spawnSpriteId ? getSpriteById(opts.spawnSpriteId) : null;
    if (!targetSp || isGearType(targetSp.type)) continue;

    const maxLive = Math.max(1, Math.min(8, Math.round(Number(opts.maxSpawn) || 3)));
    let list = runtime.spawnerCounts.get(spw.key);
    if (!list) {
      list = [];
      runtime.spawnerCounts.set(spw.key, list);
    }
    // Prune vanished or exploded spawned items
    for (let j = list.length - 1; j >= 0; j--) {
      const entry = list[j];
      if (entry.kind === 'living') {
        if (!runtime.living.has(entry.key)) list.splice(j, 1);
      } else {
        const d = runtime.dynamics.get(entry.key);
        if (!d || d.exploded) list.splice(j, 1);
      }
    }
    while (list.length >= maxLive) {
      const oldest = list.shift();
      if (oldest.kind === 'living') {
        const lv = runtime.living.get(oldest.key);
        if (lv) spawnBurstParticles(lv.x + TILE * 0.5, lv.y + TILE * 0.5, '#9aa4b8', 5);
        runtime.living.delete(oldest.key);
      } else {
        const od = runtime.dynamics.get(oldest.key);
        if (od) spawnBurstParticles(od.x + TILE * 0.5, od.y + TILE * 0.5, '#9aa4b8', 5);
        runtime.dynamics.delete(oldest.key);
      }
    }

    const dir = transformOrientVec(0, -1, spw.orient || 0);
    const sx = (spw.tx + dir.x) * TILE;
    const sy = (spw.ty + dir.y) * TILE;
    const instKey = `spw_${spw.key}_${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`;

    if (targetSp.type === 'LIVING') {
      const facing = dir.x < 0 ? -1 : 1;
      runtime.living.set(instKey, {
        key: instKey,
        tx: spw.tx + Math.round(dir.x),
        ty: spw.ty + Math.round(dir.y),
        id: targetSp.id,
        subType: targetSp.subType || 'WANDER',
        orient: 0,
        x: sx,
        y: sy,
        prevX: sx,
        prevY: sy,
        vx: dir.x * 55,
        vy: dir.y < 0 ? -115 : -40,
        facing,
        dir: facing,
        turnCd: 0,
        hopPhase: Math.random() * 6,
        flipTimer: 1.6,
        changeTimer: 1.0,
        frameIdx: 0,
        spawnedBy: spw.key
      });
      list.push({ kind: 'living', key: instKey });
    } else {
      const physSub = targetSp.type === 'PHYSICS' ? (targetSp.subType || 'CRATE') : 'CRATE';
      const spec = getPhysicsSpec(physSub);
      runtime.dynamics.set(instKey, {
        key: instKey,
        tx: spw.tx + Math.round(dir.x),
        ty: spw.ty + Math.round(dir.y),
        id: targetSp.id,
        subType: physSub,
        orient: 0,
        x: sx,
        y: sy,
        prevX: sx,
        prevY: sy,
        vx: dir.x * 135,
        vy: dir.y < 0 ? -175 : (dir.y > 0 ? 45 : -65),
        rot: 0,
        prevRot: 0,
        omega: dir.x * 2.5,
        scaleX: 0.72,
        scaleY: 1.24,
        grounded: false,
        inLiquid: false,
        mass: spec.mass,
        frozen: false,
        exploded: false,
        powered: false,
        flameTimer: 0,
        spawnedBy: spw.key
      });
      list.push({ kind: 'dyn', key: instKey });
    }
    const cols = getTileFxColors(targetSp.id, '#f28c38');
    spawnBurstParticles(sx + TILE * 0.5, sy + TILE * 0.5, cols.main || '#f28c38', 9);
    SFX.playPiston(true);
  }

  // Step ACTIVATOR (PISTON) extension, retraction, and forceful launching of player & dynamic bodies
  for (let i = 0; i < pistonEntries.length; i++) {
    const p = pistonEntries[i];
    const isPow = runtime.poweredTargets.has(p.key);
    let st = runtime.pistons.get(p.key);
    if (!st) {
      st = { ext: 0, prevExt: 0, powered: false };
      runtime.pistons.set(p.key, st);
    }
    if (isPow !== st.powered) {
      st.powered = isPow;
      SFX.playPiston(isPow);
    }
    st.prevExt = st.ext;
    if (isPow) st.ext = Math.min(1, st.ext + dt * 10.5);
    else st.ext = Math.max(0, st.ext - dt * 5.8);

    const dir = transformOrientVec(0, -1, p.orient || 0);
    const extendingNow = st.ext > st.prevExt + 0.005;
    if (st.ext >= 0.20) {
      const headX = p.tx * TILE + dir.x * st.ext * TILE;
      const headY = p.ty * TILE + dir.y * st.ext * TILE;
      const headTx = p.tx + Math.round(dir.x);
      const headTy = p.ty + Math.round(dir.y);

      // Shatter crumbling blocks in piston's push cell
      if (extendingNow) {
        const crInfo = getMainTileInfo(world, headTx, headTy);
        if (crInfo && crInfo.type === 'CRUMBLING' && crInfo.subType !== 'FLEXIBLE') {
          shatterCrumblingTile(world, headTx, headTy, crInfo, 2.3, true);
        }
      }

      // Push / launch DYNAMIC bodies hit by piston head
      for (const dyn of runtime.dynamics.values()) {
        if (dyn.exploded || dyn.frozen) continue;
        if (
          dyn.x + TILE > headX + 1 && dyn.x < headX + TILE - 1 &&
          dyn.y + TILE > headY + 1 && dyn.y < headY + TILE - 1
        ) {
          if (extendingNow) {
            const pImp = 285 / Math.max(0.6, dyn.mass || 1);
            dyn.vx = dir.x !== 0 ? dir.x * pImp : dyn.vx;
            dyn.vy = dir.y !== 0 ? dir.y * pImp : Math.min(dyn.vy, -58);
            dyn.grounded = false;
            dyn.scaleX = dir.x !== 0 ? 0.82 : 1.18;
            dyn.scaleY = dir.y !== 0 ? 1.20 : 0.86;
          }
          if (dir.y < 0) dyn.y = Math.min(dyn.y, headY - TILE);
          else if (dir.y > 0) dyn.y = Math.max(dyn.y, headY + TILE);
          else if (dir.x > 0) dyn.x = Math.max(dyn.x, headX + TILE);
          else if (dir.x < 0) dyn.x = Math.min(dyn.x, headX - TILE);
        }
      }

      // Push / launch player hit by piston head
      if (
        !player.dead &&
        player.x + player.w > headX + 1 && player.x < headX + TILE - 1 &&
        player.y + player.h > headY + 1 && player.y < headY + TILE - 1
      ) {
        if (runtime.seated) releaseSeat(false);
        if (extendingNow) {
          if (dir.y < 0) {
            player.vy = -318;
            player.grounded = false;
            player.scaleX = 0.82;
            player.scaleY = 1.22;
          } else if (dir.y > 0) {
            player.vy = Math.max(player.vy, 210);
          } else {
            player.vx = dir.x * 268;
            player.vy = Math.min(player.vy, -95);
            player.grounded = false;
          }
        }
        if (dir.y < 0) player.y = Math.min(player.y, headY - player.h);
        else if (dir.y > 0) player.y = Math.max(player.y, headY + TILE);
        else if (dir.x > 0) player.x = Math.max(player.x, headX + TILE);
        else if (dir.x < 0) player.x = Math.min(player.x, headX - player.w);
      }
    }
  }

  // Spring-damper sag recovery for CRUMBLING (FLEXIBLE) tiles
  stepActiveMotion(dt);
  for (const [fKey, fl] of runtime.flexOffsets.entries()) {
    const acc = -140 * fl.y - 14 * fl.vy;
    fl.vy += acc * dt;
    fl.y = clamp(fl.y + fl.vy * dt, -2.5, 4.5);
    if (Math.abs(fl.y) < 0.02 && Math.abs(fl.vy) < 0.05) {
      runtime.flexOffsets.delete(fKey);
    }
  }

  // Let moving physics props (crates/balls), living critters & projectiles influence nearby FURRY / DRIFTY / CLOTHY tiles & particles
  for (const dyn of runtime.dynamics.values()) {
    const spd = Math.hypot(dyn.vx, dyn.vy);
    if (spd < 10) continue;
    const dcx = dyn.x + TILE * 0.5;
    const dcy = dyn.y + TILE * 0.5;
    disturbThingsNearActor(world, dcx, dcy, dyn.vx, dyn.vy, TILE * 1.9, dt, 0.72, false);
    pushThingParticlesNear(dcx, dcy, dyn.vx, dyn.vy, TILE * 2.0, dt, 0.72, 0);
  }
  for (const lv of runtime.living.values()) {
    const spd = Math.hypot(lv.vx || 0, lv.vy || 0);
    if (spd < 8) continue;
    const lcx = lv.x + TILE * 0.5;
    const lcy = lv.y + TILE * 0.5;
    disturbThingsNearActor(world, lcx, lcy, lv.vx || 0, lv.vy || 0, TILE * 1.65, dt, 0.58, false);
    pushThingParticlesNear(lcx, lcy, lv.vx || 0, lv.vy || 0, TILE * 1.75, dt, 0.58, 0);
  }
  for (let pi = 0; pi < runtime.projectiles.length; pi++) {
    const pr = runtime.projectiles[pi];
    disturbThingsNearActor(world, pr.x, pr.y, pr.vx || 0, pr.vy || 0, TILE * 1.45, dt, 0.52, false);
    pushThingParticlesNear(pr.x, pr.y, pr.vx || 0, pr.vy || 0, TILE * 1.55, dt, 0.52, 0);
  }
  if (runtime.hasDynamicThings && runtime.remotePeers && runtime.remotePeers.size > 0) {
    const myArea = getWorldCanonicalAreaKey(world);
    for (const peer of runtime.remotePeers.values()) {
      if (!peer || peer.dead || peer.areaName !== myArea) continue;
      const rcx = peer.x + TILE * 0.5;
      const rcy = peer.y + TILE * 0.5;
      const rvx = peer.vx || 0;
      const rvy = peer.vy || 0;
      disturbThingsNearActor(world, rcx, rcy, rvx, rvy, TILE * 2.2, dt, 0.88, true);
      if (Math.hypot(rvx, rvy) > 4 && runtime.thingParticles.length > 0) {
        pushThingParticlesNear(rcx, rcy, rvx, rvy, TILE * 2.3, dt, 0.88, 0);
      }
    }
  }

  // Spring-damper, 2D drift push, elastic parting & fabric wave recovery for FURRY / DRIFTY / CLOTHY THING tiles
  for (const [mKey, m] of runtime.thingMotion.entries()) {
    if (m.ripCd > 0) m.ripCd = Math.max(0, m.ripCd - dt);
    if (m.burstCd > 0) m.burstCd = Math.max(0, m.burstCd - dt);
    const spId = world.layers[m.layer] && world.layers[m.layer][m.tileKey];
    const sp = spId ? getSpriteById(spId) : null;
    const lw = Boolean(sp && sp.thingOpts && sp.thingOpts.lightweight);

    if (m.subType === 'CLOTHY') {
      const kB = lw ? 14 : 21;
      const dB = lw ? 2.15 : 2.85;
      m.bendVel += (-kB * m.bend - dB * m.bendVel) * dt;
      m.bend = clamp(m.bend + m.bendVel * dt, -8.4, 8.4);
      m.pushVx += (-(lw ? 15 : 23) * m.pushX - (lw ? 2.8 : 3.8) * m.pushVx) * dt;
      m.pushVy += (-(lw ? 17 : 25) * m.pushY - (lw ? 3.0 : 4.0) * m.pushVy) * dt;
      m.pushX = clamp(m.pushX + m.pushVx * dt, -5.8, 5.8);
      m.pushY = clamp(m.pushY + m.pushVy * dt, -4.8, 2.4);
      m.rippleVel += (-(lw ? 34 : 46) * m.ripple - (lw ? 2.5 : 3.2) * m.rippleVel) * dt;
      m.ripple = clamp(m.ripple + m.rippleVel * dt, -3.6, 3.6);
      m.partVel += (-26 * m.partX - 4.4 * m.partVel) * dt;
      m.partX = clamp(m.partX + m.partVel * dt, -0.35, 1.6);
      m.squashVel += (-34 * m.squash - 4.8 * m.squashVel) * dt;
      m.squash = clamp(m.squash + m.squashVel * dt, -0.2, 0.28);
      m.energy *= Math.exp(-(lw ? 1.2 : 1.55) * dt);
      if (
        m.burstCd <= 0 &&
        Math.abs(m.bend) < 0.015 && Math.abs(m.bendVel) < 0.04 &&
        Math.abs(m.pushX) < 0.015 && Math.abs(m.pushVx) < 0.04 &&
        Math.abs(m.pushY) < 0.015 && Math.abs(m.pushVy) < 0.04 &&
        Math.abs(m.ripple) < 0.015 && Math.abs(m.rippleVel) < 0.04 &&
        Math.abs(m.partX) < 0.015 && Math.abs(m.squash) < 0.01 &&
        m.energy < 0.015
      ) {
        runtime.thingMotion.delete(mKey);
      }
    } else if (m.subType === 'DRIFTY') {
      // Silky buoyant glide & eddy tilt return so pushed Driftys drift freely & swirl softly back
      const kP = lw ? 3.8 : 6.0;
      const dP = lw ? 1.75 : 2.4;
      m.pushVx += (-kP * m.pushX - dP * m.pushVx) * dt;
      m.pushVy += (-kP * m.pushY - dP * m.pushVy) * dt;
      const maxPush = lw ? 15.8 : 13.2;
      m.pushX = clamp(m.pushX + m.pushVx * dt, -maxPush, maxPush);
      m.pushY = clamp(m.pushY + m.pushVy * dt, -maxPush * 0.88, maxPush * 0.88);
      m.bendVel += (-9.5 * m.bend - 2.8 * m.bendVel) * dt;
      m.bend = clamp(m.bend + m.bendVel * dt, -6.8, 6.8);
      m.tiltVel += (-8.5 * m.tilt - 2.6 * m.tiltVel) * dt;
      m.tilt = clamp(m.tilt + m.tiltVel * dt, -0.58, 0.58);
      m.squashVel += (-18 * m.squash - 3.6 * m.squashVel) * dt;
      m.squash = clamp(m.squash + m.squashVel * dt, -0.22, 0.3);
      m.energy *= Math.exp(-(lw ? 1.05 : 1.42) * dt);
      if (
        m.burstCd <= 0 &&
        Math.abs(m.bend) < 0.015 && Math.abs(m.bendVel) < 0.04 &&
        Math.abs(m.pushX) < 0.02 && Math.abs(m.pushVx) < 0.05 &&
        Math.abs(m.pushY) < 0.02 && Math.abs(m.pushVy) < 0.05 &&
        Math.abs(m.tilt) < 0.01 && Math.abs(m.squash) < 0.01 &&
        m.energy < 0.015
      ) {
        runtime.thingMotion.delete(mKey);
      }
    } else {
      // FURRY: snappy elastic spring-back with playful overshoot on bend, parting & squash
      m.bendVel += (-58 * m.bend - 5.6 * m.bendVel) * dt;
      m.bend = clamp(m.bend + m.bendVel * dt, -9.2, 9.2);
      m.pushVx += (-54 * m.pushX - 6.8 * m.pushVx) * dt;
      m.pushVy += (-54 * m.pushY - 6.8 * m.pushVy) * dt;
      m.pushX = clamp(m.pushX + m.pushVx * dt, -5.8, 5.8);
      m.pushY = clamp(m.pushY + m.pushVy * dt, -4.0, 4.0);
      m.rippleVel += (-62 * m.ripple - 4.2 * m.rippleVel) * dt;
      m.ripple = clamp(m.ripple + m.rippleVel * dt, -4.6, 4.6);
      m.partVel += (-42 * m.partX - 5.2 * m.partVel) * dt;
      m.partX = clamp(m.partX + m.partVel * dt, -0.35, 1.8);
      m.squashVel += (-64 * m.squash - 6.0 * m.squashVel) * dt;
      m.squash = clamp(m.squash + m.squashVel * dt, -0.24, 0.38);
      m.energy *= Math.exp(-2.25 * dt);
      if (
        m.ripCd <= 0 && m.burstCd <= 0 &&
        Math.abs(m.bend) < 0.015 && Math.abs(m.bendVel) < 0.04 &&
        Math.abs(m.pushX) < 0.015 && Math.abs(m.pushVx) < 0.04 &&
        Math.abs(m.pushY) < 0.015 && Math.abs(m.pushVy) < 0.04 &&
        Math.abs(m.ripple) < 0.015 && Math.abs(m.rippleVel) < 0.04 &&
        Math.abs(m.partX) < 0.015 && Math.abs(m.squash) < 0.01 &&
        m.energy < 0.015
      ) {
        runtime.thingMotion.delete(mKey);
      }
    }
  }

  // DRIFTY rising/fading sprite-copy particle emitters (culled to visible viewport)
  if (runtime.driftyTiles.length > 0) {
    const topLeft = screenToWorld(0, 0);
    const botRight = screenToWorld(viewport.width, viewport.height);
    const padPx = TILE * 4;
    const minWx = topLeft.wx - padPx;
    const maxWx = botRight.wx + padPx;
    const minWy = topLeft.wy - padPx;
    const maxWy = botRight.wy + padPx;
    const windVel = (envSys.wind || 0) * 0.22;
    for (let i = 0; i < runtime.driftyTiles.length; i++) {
      const dr = runtime.driftyTiles[i];
      const wx = dr.tx * TILE + TILE * 0.5;
      const wy = dr.ty * TILE + TILE * 0.5;
      if (wx < minWx || wx > maxWx || wy < minWy || wy > maxWy) continue;
      const sp = getSpriteById(dr.id);
      if (!sp || sp.type !== 'THING' || sp.subType !== 'DRIFTY') continue;
      if (sp.thingOpts && sp.thingOpts.driftyParticles === false) continue;
      dr.emitTimer -= dt;
      if (dr.emitTimer <= 0) {
        const lw = Boolean(sp.thingOpts && sp.thingOpts.lightweight);
        dr.emitTimer = (lw ? 0.54 : 0.72) + Math.random() * 0.52;
        const m = runtime.thingMotion.get(`${dr.layer}:${dr.key}`);
        const px = wx + (m ? m.pushX : 0) + (Math.random() - 0.5) * 9;
        const py = wy + (m ? m.pushY : 0) + (Math.random() - 0.5) * 7;
        spawnThingSpriteParticle({
          kind: 'drifty',
          spriteId: dr.id,
          layer: dr.layer,
          orient: dr.orient || 0,
          x: px,
          y: py,
          vx: (m ? m.pushVx * 0.35 : 0) + windVel + (Math.random() - 0.5) * 9,
          vy: (m ? m.pushVy * 0.35 : 0) - (lw ? 13.5 : 10.5) - Math.random() * 6.5,
          rot: 0,
          vRot: (Math.random() - 0.5) * 0.35,
          life: 0,
          maxLife: (lw ? 2.3 : 1.95) + Math.random() * 0.85,
          scale: 0.56 + Math.random() * 0.32,
          floatUp: true,
          seed: Math.random() * 16
        });
      }
    }
  }

  // Step active DRIFTY floating sprite copies & FURRY land-ripped sprite particles
  if (runtime.thingParticles.length > 0) {
    const windVel = (envSys.wind || 0) * 0.28;
    for (let i = runtime.thingParticles.length - 1; i >= 0; i--) {
      const p = runtime.thingParticles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        runtime.thingParticles.splice(i, 1);
        continue;
      }
      if (p.kind === 'drifty') {
        const swayX = Math.sin(state.simTime * 2.1 + p.seed) * 7.5 + windVel;
        const targetVy = -11.5 + Math.cos(state.simTime * 1.6 + p.seed) * 3.0;
        p.vx += (swayX - p.vx) * Math.min(1, dt * 1.95);
        p.vy += (targetVy - p.vy) * Math.min(1, dt * 1.85);
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vRot * dt;
        p.vRot *= Math.exp(-2.2 * dt);
      } else {
        // FURRY ripped sprite copy: tumbles downward a short distance (or floats gently upward if Rips Float Away)
        if (p.floatUp) {
          const flutterX = Math.sin(state.simTime * 4.2 + p.seed) * 14 + windVel * 0.9;
          p.vx += (flutterX - p.vx) * Math.min(1, dt * 2.4);
          p.vy += (-13 - p.vy) * Math.min(1, dt * 2.0);
        } else {
          const flutterX = Math.sin(state.simTime * 6.5 + p.seed) * 12 + windVel * 0.55;
          p.vx += (flutterX - p.vx) * Math.min(1, dt * 2.1);
          p.vy = Math.min(92, p.vy + 128 * dt);
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vRot * dt;
        p.vRot *= Math.exp(-1.5 * dt);
      }
    }
  }

  if (runtime.dialogueSource && dialogueBox.classList.contains('show')) {
    const d = Math.hypot(
      (runtime.dialogueSource.tx + 0.5) * TILE - (player.x + player.w * 0.5),
      (runtime.dialogueSource.ty + 0.5) * TILE - (player.y + player.h * 0.5)
    );
    if (d > TILE * 4.5) hideDialogue();
  }

  // 1. CRUMBLING blocks (shake + crumbs -> destroy/fall-through -> fade smoothly back in after ~2.25s)
  for (const [key, c] of runtime.crumbling.entries()) {
    const comma = key.indexOf(',');
    const tx = parseInt(key.slice(0, comma), 10);
    const ty = parseInt(key.slice(comma + 1), 10);
    const info = getMainTileInfo(world, tx, ty);
    if (!info || info.type !== 'CRUMBLING' || info.subType === 'FLEXIBLE') {
      runtime.crumbling.delete(key);
      continue;
    }

    if (c.state === 'shake') {
      c.timer -= dt;
      const dur = Math.max(0.05, c.duration || 0.62);
      const progress = clamp(1 - c.timer / dur, 0, 1);
      // Accelerating dust & crumbling chips falling from beneath the shaking block
      if (Math.random() < dt * (9 + progress * 24)) {
        const crFx = getTileFxColors(info, '#8b94a6');
        spawnParticle(
          tx * TILE + 2 + Math.random() * (TILE - 4),
          (ty + 1) * TILE - 1,
          (Math.random() - 0.5) * (14 + progress * 22),
          10 + Math.random() * (14 + progress * 20),
          0.26 + Math.random() * 0.22,
          Math.random() > 0.35 ? crFx.main : crFx.secondary,
          progress > 0.55 && Math.random() > 0.5 ? 1.8 : 1.2,
          175
        );
      }
      if (c.timer <= 0) {
        c.state = 'gone';
        c.duration = CRUMBLE_GONE_SEC;
        c.timer = CRUMBLE_GONE_SEC;
        c.waitingClear = false;
        spawnCrumbleDebris(tx, ty, info);
        SFX.playCrumbleBreak();
      }
    } else if (c.state === 'gone') {
      c.timer -= dt;
      if (c.timer <= 0) {
        c.state = 'fadein';
        c.duration = CRUMBLE_FADE_SEC;
        c.timer = CRUMBLE_FADE_SEC;
        c.waitingClear = false;
      }
    } else if (c.state === 'fadein') {
      const dur = Math.max(0.05, c.duration || CRUMBLE_FADE_SEC);
      const blocked = isTileBlockedByActor(tx, ty);
      c.waitingClear = blocked;
      if (blocked) {
        // Hold smoothly as a translucent non-solid ghost while player/crate occupies the tile
        const holdTimer = dur * 0.66;
        c.timer = Math.max(c.timer - dt * 0.5, holdTimer);
      } else {
        c.timer -= dt;
        if (c.timer <= 0) {
          runtime.crumbling.delete(key);
          const crFx = getTileFxColors(info, '#8b94a6');
          spawnBurstParticles(tx * TILE + TILE * 0.5, ty * TILE + TILE * 0.5, crFx.light, 4, 24, crFx.main);
          SFX.playCrumbleReform();
        }
      }
    }
  }

  // Smooth ACTIVATOR (DOOR) open/close transition progress (0 closed -> 1 open)
  const doorK = 1 - Math.exp(-10 * dt);
  for (const key of runtime.doorsOpen) {
    const cur = runtime.doorAnim.get(key) || 0;
    const next = cur + (1 - cur) * doorK;
    runtime.doorAnim.set(key, next > 0.995 ? 1 : next);
  }
  for (const [key, val] of runtime.doorAnim.entries()) {
    if (runtime.doorsOpen.has(key)) continue;
    const next = val + (0 - val) * doorK;
    if (next < 0.005) runtime.doorAnim.delete(key);
    else runtime.doorAnim.set(key, next);
  }

  // 2. MOVING platforms (axis transforms with tile rotation & flip; wired MOVING platforms only run while powered!)
  const moveSpan = TILE * 2.5;
  for (const m of runtime.moving.values()) {
    m.prevX = m.x;
    m.prevY = m.y;
    const isWired = wiredTargets.has(m.key);
    const activeMov = !isWired || runtime.poweredTargets.has(m.key);
    if (m.phase === undefined) m.phase = m.tx * 0.7 + m.ty * 0.5;
    if (activeMov) m.phase += dt * 1.45;
    const wave = Math.sin(m.phase);
    const baseX = m.subType === 'VERT' ? 0 : 1;
    const baseY = m.subType === 'VERT' ? 1 : 0;
    const axis = transformOrientVec(baseX, baseY, m.orient || 0);
    m.x = m.tx * TILE + wave * moveSpan * axis.x;
    m.y = m.ty * TILE + wave * moveSpan * axis.y;
    m.dx = m.x - m.prevX;
    m.dy = m.y - m.prevY;
  }

  // 2b. DEADLY MOVING patrolling hazards (axis & speed respect harmOpts + tile rotation/flip)
  for (const dm of runtime.deadlyMoving.values()) {
    const sp = getSpriteById(dm.id);
    const opts = (sp && sp.harmOpts) || {};
    const mp = getDeadlyMovingParams(opts);
    dm.prevX = dm.x;
    dm.prevY = dm.y;
    const wave = Math.sin(state.simTime * mp.freq + (dm.tx * 0.7 + dm.ty * 0.5));
    const baseX = opts.moveAxis === 'VERT' ? 0 : 1;
    const baseY = opts.moveAxis === 'VERT' ? 1 : 0;
    const axis = transformOrientVec(baseX, baseY, dm.orient || 0);
    dm.x = dm.tx * TILE + wave * mp.span * axis.x;
    dm.y = dm.ty * TILE + wave * mp.span * axis.y;
    dm.dx = dm.x - dm.prevX;
    dm.dy = dm.y - dm.prevY;
  }

  // 3. LIVING critters / NPCs (WANDER patrols, FLIPPING glances/faces player, CHANGING shifts organically)
  const pCx = player.x + player.w * 0.5;
  const pCy = player.y + player.h * 0.5;
  for (const lv of runtime.living.values()) {
    lv.prevX = lv.x;
    lv.prevY = lv.y;
    if (lv.subType === 'FLIPPING') {
      const dist = Math.hypot((lv.x + TILE * 0.5) - pCx, (lv.y + TILE * 0.5) - pCy);
      if (dist <= TILE * 6) {
        lv.facing = pCx < lv.x + TILE * 0.5 ? -1 : 1;
      } else {
        lv.flipTimer = (lv.flipTimer !== undefined ? lv.flipTimer : 2.0) - dt;
        if (lv.flipTimer <= 0) {
          lv.facing = -lv.facing;
          lv.flipTimer = 1.6 + Math.random() * 2.6;
        }
      }
      continue;
    }
    if (lv.subType === 'CHANGING') {
      const sp = getSpriteById(lv.id);
      const count = sp && sp._canvases ? sp._canvases.length : 1;
      if (count > 1) {
        lv.changeTimer = (lv.changeTimer !== undefined ? lv.changeTimer : 1.2) - dt;
        if (lv.changeTimer <= 0) {
          lv.frameIdx = ((lv.frameIdx || 0) + 1 + Math.floor(Math.random() * (count - 1))) % count;
          lv.changeTimer = 0.85 + Math.random() * 1.45;
        }
      }
      continue;
    }
    if (lv.subType === 'STILL') continue;

    if (lv.turnCd > 0) lv.turnCd = Math.max(0, lv.turnCd - dt);
    lv.vx = lv.dir * 34;
    lv.facing = lv.dir;
    const nextX = lv.x + lv.vx * dt;
    const probeTx = lv.dir > 0 ? Math.floor((nextX + TILE) / TILE) : Math.floor(nextX / TILE);
    const midTy = Math.floor((lv.y + TILE * 0.5) / TILE);
    const belowTy = Math.floor((lv.y + TILE + 2) / TILE);

    const wallAhead = isFullSolidAt(world, probeTx, midTy);
    const floorAhead = isFullSolidAt(world, probeTx, belowTy) || isOneWaySupportAt(world, probeTx, belowTy);
    const tooFar = Math.abs(nextX - lv.tx * TILE) > TILE * 5;

    if ((wallAhead || !floorAhead || tooFar) && lv.turnCd <= 0) {
      lv.dir = -lv.dir;
      lv.facing = lv.dir;
      lv.turnCd = 0.25;
    } else if (!wallAhead) {
      lv.x = nextX;
    }

    lv.vy = Math.min(PHYS.maxFall, lv.vy + PHYS.gravity * dt);
    lv.y += lv.vy * dt;
    const footTy = Math.floor((lv.y + TILE - 0.001) / TILE);
    const cTx = Math.floor((lv.x + TILE * 0.5) / TILE);
    if (isFullSolidAt(world, cTx, footTy) || isOneWaySupportAt(world, cTx, footTy)) {
      lv.y = footTy * TILE - TILE;
      lv.vy = 0;
    }
  }

  // 4. DYNAMIC rigid-body physics (CRATE, BOUNCY BALL, HEAVY METAL, WHEEL, THRUSTER, EXPLOSIVE)
  // Full water buoyancy, slopes, conveyors, moving platforms, grab-hand fling, body stacking & physical joints!
  const dynScK = 1 - Math.exp(-14 * dt);
  const effGrav = PHYS.gravity * sanitizeWorldGravity(world && world.gravityScale);
  const activeDyns = [];

  for (const dyn of runtime.dynamics.values()) {
    if (dyn.exploded) continue;
    activeDyns.push(dyn);
    dyn.prevX = dyn.x;
    dyn.prevY = dyn.y;
    dyn.prevRot = dyn.rot || 0;

    const spec = getPhysicsSpec(dyn.subType);
    dyn.mass = spec.mass;
    const isBall = spec.isBall;
    const isGrabbed = Boolean(runtime.grabbedDyn && runtime.grabbedDyn.key === dyn.key);
    const isWired = wiredTargets.has(dyn.key);
    const isPowered = isWired ? runtime.poweredTargets.has(dyn.key) : true;
    const risingPower = isPowered && !runtime.prevPoweredTargets.has(dyn.key);
    dyn.powered = isPowered;

    // Wired EXPLOSIVE detonates immediately on rising signal edge!
    if (spec.isExplosive && isWired && risingPower) {
      detonateExplosive(world, dyn);
      continue;
    }

    // Frozen rigid body stays pinned in mid-air until unfrozen or dragged
    if (dyn.frozen && !isGrabbed) {
      dyn.vx = 0;
      dyn.vy = 0;
      dyn.omega = 0;
      dyn.scaleX = (dyn.scaleX || 1) + (1 - (dyn.scaleX || 1)) * dynScK;
      dyn.scaleY = (dyn.scaleY || 1) + (1 - (dyn.scaleY || 1)) * dynScK;
      continue;
    }

    if (isGrabbed) {
      const g = runtime.grabbedDyn;
      const targetX = g.wx - g.offX;
      const targetY = g.wy - g.offY;
      dyn.vx = clamp((targetX - dyn.x) * 18, -420, 420);
      dyn.vy = clamp((targetY - dyn.y) * 18, -420, 420);
      g.vx = g.vx * 0.55 + dyn.vx * 0.45;
      g.vy = g.vy * 0.55 + dyn.vy * 0.45;
      dyn.grounded = false;
    } else {
      // Atmospheric wind
      if (Math.abs(envSys.windX) > 14) {
        dyn.vx += (envSys.windX * (isBall ? 0.55 : 0.18) / spec.mass) * dt;
      }

      // Motorized THRUSTER jet propulsion along rotated orientation
      if (spec.isThruster && isPowered) {
        const tv = transformOrientVec(0, -1, dyn.orient || 0);
        const thrustAcc = 420 / spec.mass;
        dyn.vx += tv.x * thrustAcc * dt;
        dyn.vy += tv.y * thrustAcc * dt;
        dyn.flameTimer = (dyn.flameTimer || 0) - dt;
        if (dyn.flameTimer <= 0) {
          dyn.flameTimer = 0.035;
          const exX = dyn.x + TILE * 0.5 - tv.x * (TILE * 0.52);
          const exY = dyn.y + TILE * 0.5 - tv.y * (TILE * 0.52);
          spawnParticle(
            exX + (Math.random() - 0.5) * 3,
            exY + (Math.random() - 0.5) * 3,
            -tv.x * (95 + Math.random() * 50) + (Math.random() - 0.5) * 26,
            -tv.y * (95 + Math.random() * 50) + (Math.random() - 0.5) * 26,
            0.18 + Math.random() * 0.14,
            Math.random() > 0.35 ? '#ffb44c' : '#fff2de',
            Math.random() > 0.5 ? 2.2 : 1.5,
            -18
          );
        }
      }

      // Motorized WHEEL rotational drive
      if (spec.isWheel && isPowered) {
        const wDir = orientToTransform(dyn.orient || 0).flip ? -1 : 1;
        const targetVx = wDir * 124;
        if (dyn.grounded) {
          dyn.vx += (targetVx - dyn.vx) * (1 - Math.exp(-9.5 * dt));
        } else {
          dyn.omega = wDir * 11;
        }
      }

      // PUSHING directional wind gusts (smooth, steady breeze force)
      const dMidInfo = getMainTileInfo(world, Math.floor((dyn.x + TILE * 0.5) / TILE), Math.floor((dyn.y + TILE * 0.5) / TILE));
      const dpv = getActivePushWindVec(dMidInfo);
      if (dpv) {
        const massInv = 1 / Math.max(0.45, spec.mass);
        if (Math.abs(dpv.x) > 0.1) {
          const tgtX = dpv.x * 115;
          dyn.vx += (tgtX - dyn.vx) * Math.min(1, 6 * massInv * dt);
        }
        if (Math.abs(dpv.y) > 0.1) {
          const tgtY = dpv.y < 0 ? -125 : 145;
          dyn.vy += (tgtY - dyn.vy) * Math.min(1, 7 * massInv * dt);
        }
      }

      // EXPLOSIVE contact with active HARMFUL / DEADLY tiles detonates immediately
      if (spec.isExplosive && dMidInfo && dMidInfo.type === 'HARMFUL') {
        const harmAct = !isEmergingHarmSubType(dMidInfo.subType)
          || evalEmergingHazard(Math.floor((dyn.x + TILE * 0.5) / TILE), Math.floor((dyn.y + TILE * 0.5) / TILE), dMidInfo.sp && dMidInfo.sp.harmOpts, dMidInfo.orient, state.simTime).active;
        if (harmAct) {
          detonateExplosive(world, dyn);
          continue;
        }
      }

      // LIQUID buoyancy, splashes & fluid drag for dynamic rigid bodies
      const wasLiq = Boolean(dyn.inLiquid);
      const inLiq = Boolean(dMidInfo && dMidInfo.type === 'LIQUID');
      dyn.inLiquid = inLiq;
      if (inLiq) {
        const lCols = getTileFxColors(dMidInfo, '#4fa4d8');
        if (!wasLiq && Math.hypot(dyn.vx, dyn.vy) > 32) {
          const imp = clamp(Math.hypot(dyn.vx * 0.35, dyn.vy) / 185, 0.3, 1.0);
          spawnLiquidSplash(dyn.x + TILE * 0.5, Math.floor((dyn.y + TILE * 0.5) / TILE) * TILE + 2, false, imp, 'surface', lCols);
          SFX.playSplash(false, imp * 0.72, Boolean(dMidInfo.sp && dMidInfo.sp.liquidOpts && dMidInfo.sp.liquidOpts.thick));
        }
        if (spec.isExplosive && dMidInfo.sp && dMidInfo.sp.liquidOpts && dMidInfo.sp.liquidOpts.hazard !== 'NONE') {
          detonateExplosive(world, dyn);
          continue;
        }
        dyn.vx *= Math.exp(-3.4 * dt);
        dyn.vy *= Math.exp(-2.8 * dt);
        if (spec.floats) {
          dyn.vy -= (PHYS.gravity * 1.18) * dt;
          dyn.vy = clamp(dyn.vy, -82, 95);
        } else {
          // HEAVY METAL sinks steadily in liquid with rising bubbles
          dyn.vy += (effGrav * 0.32 - dyn.vy * 1.8) * dt;
          if (Math.random() < dt * 3.5) {
            spawnWaterBubble(dyn.x + TILE * 0.5 + (Math.random() - 0.5) * 8, dyn.y + 3, 0, -24, 0.65, lCols);
          }
        }
      } else {
        const horizDrag = dyn.grounded ? spec.drag : (spec.drag * 0.14);
        dyn.vx *= Math.exp(-horizDrag * dt);
        if (Math.abs(dyn.vx) < 0.8 && dyn.grounded) dyn.vx = 0;
        dyn.vy = clamp(dyn.vy + effGrav * dt, -460, PHYS.maxFall * 1.45);
      }

      // Player pushing dynamic objects horizontally (mass-aware; standable crates don't fling sideways when walked on top)
      if (
        !player.dead &&
        player.x + player.w > dyn.x + 1 && player.x < dyn.x + TILE - 1 &&
        player.y + player.h > dyn.y + 5 && player.y < dyn.y + TILE - 2
      ) {
        const pushDir = (player.x + player.w * 0.5) < (dyn.x + TILE * 0.5) ? 1 : -1;
        const massScale = 1 / Math.max(0.65, spec.mass);
        const pushSpd = Math.max(Math.abs(player.vx) * (isBall ? 1.25 : 0.85), isBall ? 90 : 54) * clamp(massScale, 0.28, 1.45);
        dyn.vx = pushDir * pushSpd;
        if (isBall && !spec.isWheel && dyn.grounded) {
          dyn.vy = -86;
          dyn.scaleX = 0.86;
          dyn.scaleY = 1.16;
        }
      }
    }

    // Horizontal movement & solid wall bounce
    const preVx = dyn.vx;
    dyn.x += dyn.vx * dt;
    if (isBall) {
      dyn.rot = (dyn.rot || 0) + (dyn.vx / (TILE * 0.5)) * dt + (dyn.omega || 0) * dt;
      dyn.omega = (dyn.omega || 0) * Math.exp(-4.5 * dt);
    } else if (Math.abs(dyn.omega || 0) > 0.05) {
      dyn.rot = (dyn.rot || 0) + dyn.omega * dt;
      dyn.omega *= Math.exp((dyn.grounded ? -10 : -3.5) * dt);
      if (dyn.grounded) dyn.rot += (Math.round(dyn.rot / (Math.PI * 0.5)) * (Math.PI * 0.5) - dyn.rot) * (1 - Math.exp(-10 * dt));
    }

    const dMidTy = Math.floor((dyn.y + TILE * 0.5) / TILE);
    if (dyn.vx > 0) {
      const rTx = Math.floor((dyn.x + TILE - 0.001) / TILE);
      if (isFullSolidAt(world, rTx, dMidTy)) {
        dyn.x = rTx * TILE - TILE;
        if (spec.isExplosive && Math.abs(preVx) > 205) {
          detonateExplosive(world, dyn);
          continue;
        }
        if (Math.abs(preVx) > 35 && spec.restitution > 0.2) {
          dyn.scaleX = 0.84;
          dyn.scaleY = 1.16;
        }
        dyn.vx = -dyn.vx * spec.restitution;
      }
    } else if (dyn.vx < 0) {
      const lTx = Math.floor(dyn.x / TILE);
      if (isFullSolidAt(world, lTx, dMidTy)) {
        dyn.x = (lTx + 1) * TILE;
        if (spec.isExplosive && Math.abs(preVx) > 205) {
          detonateExplosive(world, dyn);
          continue;
        }
        if (Math.abs(preVx) > 35 && spec.restitution > 0.2) {
          dyn.scaleX = 0.84;
          dyn.scaleY = 1.16;
        }
        dyn.vx = -dyn.vx * spec.restitution;
      }
    }

    // Vertical movement, floors, BOUNCY pads, CONVEYOR belts, CRUMBLING smash & MOVING carry
    const preVy = dyn.vy;
    const prevDynBot = dyn.y + TILE;
    dyn.y += dyn.vy * dt;
    dyn.grounded = false;
    const dCenterTx = Math.floor((dyn.x + TILE * 0.5) / TILE);
    if (dyn.vy >= 0) {
      const dFootTy = Math.floor((dyn.y + TILE - 0.001) / TILE);
      if (isFullSolidAt(world, dCenterTx, dFootTy) || (isOneWaySupportAt(world, dCenterTx, dFootTy) && prevDynBot <= dFootTy * TILE + 5)) {
        dyn.y = dFootTy * TILE - TILE;
        const dFloorInfo = getMainTileInfo(world, dCenterTx, dFootTy);
        if (spec.isExplosive && preVy > 205) {
          detonateExplosive(world, dyn);
          continue;
        }
        if (spec.isHeavy && preVy > 145) {
          runtime.screenShake = Math.max(runtime.screenShake || 0, 0.14);
          SFX.playLand(0.95, 'METAL');
          spawnLandingDust(dyn.x + TILE * 0.5, dyn.y + TILE, 0.9, 'METAL');
          if (dFloorInfo && dFloorInfo.type === 'CRUMBLING' && dFloorInfo.subType !== 'FLEXIBLE') {
            shatterCrumblingTile(world, dCenterTx, dFootTy, dFloorInfo, 2.4, true);
          }
        }
        if (dFloorInfo && dFloorInfo.type === 'BOUNCY') {
          const bv = getBouncyLaunchVec(dFloorInfo);
          if (bv.y < -0.15) {
            dyn.vy = PHYS.bounceVel * (isBall ? 0.96 : 0.78) * Math.min(1, Math.abs(bv.y)) / Math.sqrt(spec.mass);
            if (Math.abs(bv.x) > 0.15) dyn.vx = Math.sign(bv.x) * 145;
            dyn.scaleX = 0.80;
            dyn.scaleY = 1.24;
            worldFX.bounceTimers.set(dFloorInfo.key, 0.24);
            SFX.playBounce();
            const dBFx = getTileFxColors(dFloorInfo, '#f28c38');
            spawnBurstParticles(dCenterTx * TILE + TILE * 0.5, dFootTy * TILE, dBFx.main, 5, 44, dBFx.light);
          } else {
            dyn.vy = 0;
            dyn.grounded = true;
          }
        } else if (spec.restitution >= 0.45 && preVy > 46) {
          const imp = clamp(preVy / 200, 0.25, 1);
          dyn.scaleX = 1 + imp * 0.22;
          dyn.scaleY = 1 - imp * 0.20;
          dyn.vy = -preVy * spec.restitution;
        } else {
          dyn.vy = 0;
          dyn.grounded = true;
          // Motorized CONVEYOR belt carries dynamic bodies cleanly!
          if (dFloorInfo && dFloorInfo.type === 'PUSHING' && dFloorInfo.subType === 'CONVEYOR') {
            const cWired = wiredTargets.has(dFloorInfo.key);
            if (!cWired || runtime.poweredTargets.has(dFloorInfo.key)) {
              const cv = transformOrientVec(1, 0, dFloorInfo.orient || 0);
              dyn.vx += (cv.x * 68 - dyn.vx) * (1 - Math.exp(-8 * dt));
            }
          }
        }
      } else if (runtime.moving.size > 0) {
        // Ride MOVING platforms cleanly
        for (const m of runtime.moving.values()) {
          if (
            dyn.x + TILE > m.x + 1 && dyn.x < m.x + TILE - 1 &&
            prevDynBot <= m.prevY + 5 && dyn.y + TILE >= m.y
          ) {
            dyn.y = m.y - TILE;
            dyn.x += m.dx;
            dyn.vy = 0;
            dyn.grounded = true;
            break;
          }
        }
      }
    } else {
      const dHeadTy = Math.floor(dyn.y / TILE);
      if (isFullSolidAt(world, dCenterTx, dHeadTy)) {
        dyn.y = (dHeadTy + 1) * TILE;
        if (spec.isExplosive && Math.abs(preVy) > 205) {
          detonateExplosive(world, dyn);
          continue;
        }
        dyn.vy = -dyn.vy * spec.restitution;
      }
    }

    // 45-degree SLOPE rolling & sliding for dynamic rigid bodies
    const dFootCx = dyn.x + TILE * 0.5;
    const dSlopeTx = Math.floor(dFootCx / TILE);
    const dSlopeTy = Math.floor((dyn.y + TILE - 1) / TILE);
    const dSlopeInfo = getMainTileInfo(world, dSlopeTx, dSlopeTy);
    if (dSlopeInfo && dSlopeInfo.type === 'SLOPE' && dyn.vy >= 0) {
      const baseNx = isUpLeftSlopeSubType(dSlopeInfo.subType) ? 1 : -1;
      const sn = transformOrientVec(baseNx, -1, dSlopeInfo.orient || 0);
      if (sn.y < 0) {
        const localX = clamp(dFootCx - dSlopeTx * TILE, 0, TILE);
        const surfOff = sn.x > 0 ? localX : (TILE - localX);
        const targetY = dSlopeTy * TILE + surfOff - TILE;
        if (dyn.y >= targetY - 5) {
          dyn.y = targetY;
          dyn.vy = 0;
          dyn.grounded = true;
          const slideAccel = (isBall || isSlideySlopeSubType(dSlopeInfo.subType)) ? 210 : 95;
          dyn.vx += Math.sign(sn.x) * slideAccel * dt;
        }
      }
    }

    dyn.scaleX = (dyn.scaleX || 1) + (1 - (dyn.scaleX || 1)) * dynScK;
    dyn.scaleY = (dyn.scaleY || 1) + (1 - (dyn.scaleY || 1)) * dynScK;

    // Reset fallen dynamic props back to their placed home tile
    if (dyn.y > getAbyssKillY(world)) {
      dyn.x = dyn.tx * TILE;
      dyn.y = dyn.ty * TILE;
      dyn.prevX = dyn.x;
      dyn.prevY = dyn.y;
      dyn.vx = 0;
      dyn.vy = 0;
      dyn.rot = 0;
      dyn.prevRot = 0;
      dyn.omega = 0;
      dyn.scaleX = 1;
      dyn.scaleY = 1;
    }
  }

  // 4b. Rigid-Body vs Rigid-Body Collisions & Stacking (3 solver iterations for rock-steady towers!)
  if (activeDyns.length > 1) {
    for (let iter = 0; iter < 3; iter++) {
      for (let i = 0; i < activeDyns.length; i++) {
        const a = activeDyns[i];
        if (a.exploded) continue;
        const invA = a.frozen ? 0 : (1 / Math.max(0.3, a.mass || 1));
        for (let j = i + 1; j < activeDyns.length; j++) {
          const b = activeDyns[j];
          if (b.exploded) continue;
          const invB = b.frozen ? 0 : (1 / Math.max(0.3, b.mass || 1));
          const invSum = invA + invB;
          if (invSum <= 0) continue;

          const dx = (b.x + TILE * 0.5) - (a.x + TILE * 0.5);
          const dy = (b.y + TILE * 0.5) - (a.y + TILE * 0.5);
          const ox = TILE - Math.abs(dx);
          const oy = TILE - Math.abs(dy);
          if (ox <= 0 || oy <= 0) continue;

          const specA = getPhysicsSpec(a.subType);
          const specB = getPhysicsSpec(b.subType);
          const e = Math.max(specA.restitution, specB.restitution);

          if (ox < oy) {
            const nx = dx >= 0 ? 1 : -1;
            const sep = ox * 0.88;
            a.x -= nx * sep * (invA / invSum);
            b.x += nx * sep * (invB / invSum);
            const rvx = b.vx - a.vx;
            const velAlongN = rvx * nx;
            if (velAlongN < 0) {
              const jImp = -(1 + e) * velAlongN / invSum;
              a.vx -= jImp * invA * nx;
              b.vx += jImp * invB * nx;
            }
          } else {
            const ny = dy >= 0 ? 1 : -1;
            const sep = oy * 0.95;
            a.y -= ny * sep * (invA / invSum);
            b.y += ny * sep * (invB / invSum);
            const rvy = b.vy - a.vy;
            const velAlongN = rvy * ny;
            if (velAlongN < 0) {
              const jImp = -(1 + e) * velAlongN / invSum;
              a.vy -= jImp * invA * ny;
              b.vy += jImp * invB * ny;
            }
            if (ny > 0) {
              // a is resting cleanly on top of b
              a.grounded = true;
              if (!a.frozen && !b.frozen) {
                a.vx += (b.vx - a.vx) * 0.14;
              }
            } else {
              // b is resting cleanly on top of a
              b.grounded = true;
              if (!a.frozen && !b.frozen) {
                b.vx += (a.vx - b.vx) * 0.14;
              }
            }
          }
        }
      }
    }
  }

  // 4c. Physical Joint Constraints Solver (ROPE, ROD, SPRING — pendulums, vehicles, catapults!)
  const joints = Array.isArray(world.joints) ? world.joints : [];
  if (joints.length > 0) {
    for (let iter = 0; iter < 4; iter++) {
      for (let i = 0; i < joints.length; i++) {
        const jnt = joints[i];
        const ea = resolveJointEndpoint(world, jnt.a);
        const eb = resolveJointEndpoint(world, jnt.b);
        if (!ea || !eb) continue;
        const invSum = ea.invMass + eb.invMass;
        if (invSum <= 0) continue;

        const dx = eb.x - ea.x;
        const dy = eb.y - ea.y;
        const dist = Math.hypot(dx, dy) || 0.0001;
        const nx = dx / dist;
        const ny = dy / dist;
        const targetLen = jnt.len || TILE * 2;

        if (jnt.kind === 'SPRING') {
          if (iter === 0) {
            const stretch = dist - targetLen;
            const rvx = (eb.isDyn ? eb.dyn.vx : 0) - (ea.isDyn ? ea.dyn.vx : 0);
            const rvy = (eb.isDyn ? eb.dyn.vy : 0) - (ea.isDyn ? ea.dyn.vy : 0);
            const relV = rvx * nx + rvy * ny;
            const force = stretch * 34 + relV * 3.4;
            if (ea.isDyn && ea.invMass > 0) {
              ea.dyn.vx += nx * force * ea.invMass * dt;
              ea.dyn.vy += ny * force * ea.invMass * dt;
            }
            if (eb.isDyn && eb.invMass > 0) {
              eb.dyn.vx -= nx * force * eb.invMass * dt;
              eb.dyn.vy -= ny * force * eb.invMass * dt;
            }
          }
          continue;
        }

        // ROPE pulls taut only when stretched; ROD enforces both stretch and compression!
        if (jnt.kind === 'ROPE' && dist <= targetLen) continue;
        const diff = dist - targetLen;
        const corr = diff * (jnt.kind === 'ROD' ? 0.85 : 0.92);
        if (ea.isDyn && ea.invMass > 0) {
          const shareA = ea.invMass / invSum;
          ea.dyn.x += nx * corr * shareA;
          ea.dyn.y += ny * corr * shareA;
        }
        if (eb.isDyn && eb.invMass > 0) {
          const shareB = eb.invMass / invSum;
          eb.dyn.x -= nx * corr * shareB;
          eb.dyn.y -= ny * corr * shareB;
        }
        // Remove separating velocity along joint axis so pendulums & rods conserve momentum cleanly
        const rvx = (eb.isDyn ? eb.dyn.vx : 0) - (ea.isDyn ? ea.dyn.vx : 0);
        const rvy = (eb.isDyn ? eb.dyn.vy : 0) - (ea.isDyn ? ea.dyn.vy : 0);
        const relN = rvx * nx + rvy * ny;
        if ((jnt.kind === 'ROD' && Math.abs(relN) > 0.1) || (jnt.kind === 'ROPE' && relN > 0)) {
          const damp = jnt.kind === 'ROD' ? 0.55 : 0.72;
          const jImp = (relN * damp) / invSum;
          if (ea.isDyn && ea.invMass > 0) {
            ea.dyn.vx += nx * jImp * ea.invMass;
            ea.dyn.vy += ny * jImp * ea.invMass;
          }
          if (eb.isDyn && eb.invMass > 0) {
            eb.dyn.vx -= nx * jImp * eb.invMass;
            eb.dyn.vy -= ny * jImp * eb.invMass;
          }
        }
      }
    }
  }

  // 5. HOLDABLE emitter & ITEM THROWER projectiles (catchable Holdables + physics/hazard interactions)
  for (let i = runtime.projectiles.length - 1; i >= 0; i--) {
    const pr = runtime.projectiles[i];
    pr.life -= dt;
    if (pr.life <= 0) {
      runtime.projectiles.splice(i, 1);
      continue;
    }
    pr.age = (pr.age || 0) + dt;
    if (pr.holdableId) {
      pr.spin = (pr.spin || 0) + (pr.vx >= 0 ? 1 : -1) * dt * 6.5;
    }
    pr.vy += PHYS.gravity * (pr.holdableId ? 0.42 : 0.25) * dt;
    const nx = pr.x + pr.vx * dt;
    const ny = pr.y + pr.vy * dt;

    // Catchable Holdable items thrown by CHANGING (ITEM THROWER)
    if (pr.catchable && pr.holdableId && pr.age >= 0.08 && !player.dead) {
      if (
        nx >= player.x - 4 &&
        nx <= player.x + player.w + 4 &&
        ny >= player.y - 4 &&
        ny <= player.y + player.h + 4
      ) {
        const holdSp = getSpriteById(pr.holdableId);
        if (holdSp && holdSp.type === 'HOLDABLE') {
          catchThrownHoldable(holdSp, nx, ny);
        }
        runtime.projectiles.splice(i, 1);
        continue;
      }
    }

    const pTx = Math.floor(nx / TILE);
    const pTy = Math.floor(ny / TILE);
    const hitInfo = getMainTileInfo(world, pTx, pTy);

    // Disappear immediately on LIQUID contact
    if (hitInfo && hitInfo.type === 'LIQUID') {
      const lFx = getTileFxColors(hitInfo, '#8ec8f6');
      spawnBurstParticles(nx, ny, lFx.main, 5, 36, lFx.bright);
      runtime.projectiles.splice(i, 1);
      continue;
    }

    // Disappear immediately on active HARMFUL / DEADLY tile contact (solid or passable)
    if (hitInfo && hitInfo.type === 'HARMFUL' && !isMovingHarmSubType(hitInfo.subType)) {
      const harmActive = !isEmergingHarmSubType(hitInfo.subType)
        || evalEmergingHazard(pTx, pTy, hitInfo.sp && hitInfo.sp.harmOpts, hitInfo.orient, state.simTime).active;
      if (harmActive) {
        const hFx = getTileFxColors(hitInfo, '#cf5959');
        spawnBurstParticles(nx, ny, hFx.main, 6, 46, hFx.light);
        runtime.projectiles.splice(i, 1);
        continue;
      }
    }

    // Disappear immediately on live DEADLY MOVING hazard contact
    let hitMovingHazard = false;
    if (runtime.deadlyMoving.size > 0) {
      for (const dm of runtime.deadlyMoving.values()) {
        if (nx >= dm.x && nx <= dm.x + TILE && ny >= dm.y && ny <= dm.y + TILE) {
          const dmFx = getTileFxColors(getSpriteById(dm.id), '#cf5959');
          spawnBurstParticles(nx, ny, dmFx.main, 6, 46, dmFx.light);
          runtime.projectiles.splice(i, 1);
          hitMovingHazard = true;
          break;
        }
      }
    }
    if (hitMovingHazard) continue;

    // Knock live DYNAMIC rigid bodies & detonate EXPLOSIVEs on projectile impact!
    let hitDyn = false;
    for (const dyn of runtime.dynamics.values()) {
      if (dyn.exploded) continue;
      if (nx >= dyn.x && nx <= dyn.x + TILE && ny >= dyn.y && ny <= dyn.y + TILE) {
        if (dyn.subType === 'EXPLOSIVE') {
          detonateExplosive(world, dyn);
        } else if (!dyn.frozen) {
          const invM = 1 / Math.max(0.55, dyn.mass || 1);
          dyn.vx += pr.vx * 0.34 * invM;
          dyn.vy += pr.vy * 0.25 * invM - 28 * invM;
          dyn.scaleX = 1.12;
          dyn.scaleY = 0.90;
        }
        spawnBurstParticles(nx, ny, pr.color || '#f28c38', 5, 42);
        runtime.projectiles.splice(i, 1);
        hitDyn = true;
        break;
      }
    }
    if (hitDyn) continue;

    // Projectiles can flip ACTIVATOR (SWITCH) levers remotely!
    if (hitInfo && hitInfo.type === 'ACTIVATOR' && hitInfo.subType === 'SWITCH') {
      toggleActivatorSwitch(world, pTx, pTy, { fromRemote: Boolean(pr.fromRemote) });
      runtime.projectiles.splice(i, 1);
      continue;
    }

    // Disintegrate CRUMBLING blocks immediately on impact (FLEXIBLE bends & bounces instead)
    if (hitInfo && hitInfo.type === 'CRUMBLING') {
      if (hitInfo.subType === 'FLEXIBLE') {
        const fl = runtime.flexOffsets.get(hitInfo.key) || { y: 0, vy: 0 };
        fl.vy += 65;
        runtime.flexOffsets.set(hitInfo.key, fl);
      } else if (shatterCrumblingTile(world, pTx, pTy, hitInfo, CRUMBLE_GONE_SEC, true)) {
        runtime.projectiles.splice(i, 1);
        continue;
      }
    }

    // Super-bounce projectiles off BOUNCY blocks along the rotated launch vector
    if (hitInfo && hitInfo.type === 'BOUNCY') {
      const bv = getBouncyLaunchVec(hitInfo);
      const spd = Math.max(185, Math.hypot(pr.vx, pr.vy));
      const blen = Math.hypot(bv.x, bv.y) || 1;
      pr.vx = (bv.x / blen) * spd;
      pr.vy = (bv.y / blen) * spd;
      worldFX.bounceTimers.set(hitInfo.key, 0.24);
      SFX.playBounce();
      const bFx = getTileFxColors(hitInfo, '#f28c38');
      spawnBurstParticles(pr.x, pr.y, bFx.main, 5, 48, bFx.light);
      continue;
    }

    if (isFullSolidAt(world, pTx, pTy)) {
      if (hitInfo && hitInfo.type === 'INTERACTING') {
        notifyInteractingHit(world, pTx, pTy, pr.itemName || '');
      }
      if (pr.bounces > 0) {
        pr.bounces--;
        pr.vx = -pr.vx * 0.65;
        pr.vy = -Math.abs(pr.vy) * 0.5 - 40;
        spawnBurstParticles(pr.x, pr.y, pr.color || '#f28c38', 4, 40);
      } else {
        spawnBurstParticles(pr.x, pr.y, pr.color || '#f28c38', 6, 48);
        runtime.projectiles.splice(i, 1);
      }
    } else {
      pr.x = nx;
      pr.y = ny;
    }
  }

  // 6. CHANGING (SPARKLING) shimmers purely via camera-driven Cell 1 <-> Cell 2 switches in renderer.js

  // 6a. BIG_THING (FX: SPARKLE) decorative pixel sparkles across its 2x2 / 3x3 footprint
  if (runtime.bigSparklers.length > 0 && Math.random() < dt * 16) {
    const topLeft = screenToWorld(0, 0);
    const botRight = screenToWorld(viewport.width, viewport.height);
    const minTx = Math.floor(topLeft.wx / TILE) - 3;
    const maxTx = Math.ceil(botRight.wx / TILE) + 3;
    const minTy = Math.floor(topLeft.wy / TILE) - 3;
    const maxTy = Math.ceil(botRight.wy / TILE) + 3;

    for (let i = 0; i < runtime.bigSparklers.length; i++) {
      if (Math.random() > 0.34) continue;
      const bs = runtime.bigSparklers[i];
      if (bs.tx < minTx || bs.tx > maxTx || bs.ty < minTy || bs.ty > maxTy) continue;
      const bSp = getSpriteById(bs.id);
      const bFx = getTileFxColors(bSp, '#ffe6b3');
      const dw = TILE * (bs.mult || 2);
      const dh = TILE * (bs.mult || 2);
      const bx = bs.tx * TILE - (dw - TILE) * 0.5;
      const by = bs.ty * TILE - (dh - TILE);
      spawnParticle(
        bx + Math.random() * dw,
        by + Math.random() * dh,
        (Math.random() - 0.5) * 14,
        -16 - Math.random() * 14,
        0.52,
        Math.random() > 0.45 ? bFx.bright : bFx.light,
        1.5,
        0
      );
    }
  }

  // 6b. CHANGING (ITEM THROWER) spawns & throws designated HOLDABLE item (wired rising pulse OR periodic)
  if (runtime.itemThrowers.length > 0 && runtime.projectiles.length < 48) {
    for (let i = 0; i < runtime.itemThrowers.length; i++) {
      const th = runtime.itemThrowers[i];
      const thSp = getSpriteById(th.id);
      const chgOpts = thSp && thSp.changingOpts;
      const throwInterval = Math.max(0.8, Number(chgOpts && chgOpts.throwInterval) || 2.5);
      const isWired = wiredTargets.has(th.key);
      let shouldFire = false;
      if (isWired) {
        shouldFire = runtime.poweredTargets.has(th.key) && !runtime.prevPoweredTargets.has(th.key);
      } else {
        th.timer -= dt;
        if (th.timer <= 0) {
          th.timer = throwInterval;
          shouldFire = true;
        }
      }
      if (!shouldFire) continue;
      const wx = th.tx * TILE + TILE * 0.5;
      const wy = th.ty * TILE + TILE * 0.5;
      if (Math.hypot(wx - camera.x, wy - camera.y) > TILE * 28) continue;
      // Show Cell 2 throw frame briefly on launch
      worldFX.tileTriggers.set(`main:${th.key}`, { holdUntil: state.simTime + 0.35 });
      const dir = transformOrientVec(1, 0, (th.orient || 0) & 3);
      const rawThrowId = chgOpts && chgOpts.throwItemId;
      const throwSp = rawThrowId ? getSpriteById(rawThrowId) : null;
      const validHold = Boolean(throwSp && throwSp.type === 'HOLDABLE');
      const thFx = getTileFxColors(validHold ? throwSp : thSp, '#ffd48c');
      runtime.projectiles.push({
        x: wx + dir.x * (TILE * 0.55),
        y: wy + dir.y * (TILE * 0.55),
        vx: dir.x * (validHold ? 132 : 165),
        vy: dir.y !== 0 ? (dir.y * (validHold ? 155 : 165)) : (validHold ? -76 : -22),
        life: validHold ? 4.2 : 1.6,
        age: 0,
        spin: 0,
        color: thFx.main,
        bounces: validHold ? 2 : 1,
        holdableId: validHold ? throwSp.id : null,
        catchable: validHold
      });
      spawnBurstParticles(wx + dir.x * (TILE * 0.5), wy + dir.y * (TILE * 0.5), thFx.light, 4, 34, thFx.main);
    }
  }

  // 7. Layered DYNAMIC objects (World STARTS ON TOUCH triggers + Companion ATTACHABLE / FOLLOWS / CLOSELY FOLLOWS)
  stepDynamicObjects(world, dt);

  // 8. Smart INTERACTING objects (spatial triggers, queued dialogue, /places restore, REPLACES Dynamics & wire pulses)
  stepInteractingTiles(world, dt);

  // 9. Custom SOUND objects (ON TOUCH, AMBIENT repeat, and Blueprint wire rising-edge triggers)
  if (runtime.soundTiles && runtime.soundTiles.length > 0) {
    const px = player.x + player.w * 0.5;
    const py = player.y + player.h * 0.5;
    for (let i = 0; i < runtime.soundTiles.length; i++) {
      const st = runtime.soundTiles[i];
      const sp = getSpriteById(st.id);
      if (!sp || sp.type !== 'SOUND' || !sp.soundOpts) continue;
      let mem = runtime.soundState.get(st.key);
      if (!mem) {
        mem = { wasOverlap: false, nextAmbientAt: state.simTime + 0.5 };
        runtime.soundState.set(st.key, mem);
      }

      const cx = (st.tx + 0.5) * TILE;
      const cy = (st.ty + 0.5) * TILE;
      const wireRising = runtime.poweredTargets.has(st.key) && !runtime.prevPoweredTargets.has(st.key);
      let shouldPlay = wireRising;

      let touchedNow = false;
      if (!player.dead && st.subType === 'ON TOUCH') {
        const overlaps =
          player.x + player.w > st.tx * TILE && player.x < (st.tx + 1) * TILE &&
          player.y + player.h > st.ty * TILE && player.y < (st.ty + 1) * TILE;
        if (overlaps && !mem.wasOverlap) {
          shouldPlay = true;
          touchedNow = true;
        }
        mem.wasOverlap = overlaps;
      } else if (!player.dead && st.subType === 'AMBIENT') {
        const distTiles = Math.hypot(px - cx, py - cy) / TILE;
        if (distTiles <= 10 && state.simTime >= mem.nextAmbientAt) {
          shouldPlay = true;
          mem.nextAmbientAt = state.simTime + Math.max(1, Number(sp.soundOpts.repeatSec) || 3);
        }
      }

      if (shouldPlay) {
        SFX.playCustomSound(sp.soundOpts);
        if (!sp.soundOpts.hideInPlay) {
          worldFX.interactRings.push({ x: cx, y: cy, timer: 0, maxTimer: 0.28 });
        }
        if (touchedNow) {
          emitWorldEvent('mp:action', { kind: 'sound_tile', tx: st.tx, ty: st.ty });
        }
      }
    }
  }

  // 10. Custom MUSIC objects & Area BGM (skip starting/running built-in Area BGM while Interacting external media is active or pending arrival)
  if (isMediaPlayerActive() || (!player.dead && worldHasPendingArrivalMedia())) {
    if (SFX.isCustomMusicPlaying()) {
      SFX.stopCustomMusic();
      runtime.activeWorldMusicKey = null;
    }
    return;
  }

  const areaBgmKey = world ? ('__area_bgm_' + world.id) : null;
  const areaBgmSp = (world && world.bgmSpriteId) ? getSpriteById(world.bgmSpriteId) : null;
  const validAreaBgm = Boolean(
    areaBgmSp &&
    areaBgmSp.type === 'MUSIC' &&
    areaBgmSp.musicOpts &&
    SFX.cfg.musicEnabled &&
    !SFX.cfg.musicMuted
  );

  let activeMusId = SFX.isCustomMusicPlaying() ? SFX.getCustomMusicId() : null;
  const isAreaBgmPlaying = Boolean(activeMusId && activeMusId.startsWith('__area_bgm_'));
  if (isAreaBgmPlaying && (!validAreaBgm || activeMusId !== areaBgmKey)) {
    SFX.stopCustomMusic();
    if (runtime.activeWorldMusicKey === activeMusId) runtime.activeWorldMusicKey = null;
    activeMusId = null;
  }

  const isWorldMusicKey = Boolean(activeMusId && !activeMusId.startsWith('__') && !activeMusId.startsWith('int_'));
  if (isWorldMusicKey) {
    const stillExists = runtime.musicTiles && runtime.musicTiles.some(mt => mt.key === activeMusId);
    if (!stillExists) {
      SFX.stopCustomMusic();
      if (runtime.activeWorldMusicKey === activeMusId) runtime.activeWorldMusicKey = null;
      activeMusId = null;
    }
  }

  if (runtime.musicTiles && runtime.musicTiles.length > 0) {
    const px = player.x + player.w * 0.5;
    const py = player.y + player.h * 0.5;
    let bestAuto = null;
    let bestAutoDist = Infinity;
    let curAutoTile = null;

    for (let i = 0; i < runtime.musicTiles.length; i++) {
      const mt = runtime.musicTiles[i];
      const sp = getSpriteById(mt.id);
      if (!sp || sp.type !== 'MUSIC' || !sp.musicOpts) continue;
      const isWire = mt.subType === 'WIRE' || runtime.wiredTargets.has(mt.key);
      if (isWire) {
        const nowPow = runtime.poweredTargets.has(mt.key);
        const prevPow = runtime.prevPoweredTargets.has(mt.key);
        if (nowPow && !prevPow) {
          SFX.startCustomMusic(sp.musicOpts, mt.key);
          runtime.activeWorldMusicKey = mt.key;
        } else if (!nowPow && prevPow && SFX.getCustomMusicId() === mt.key) {
          SFX.stopCustomMusic();
          if (runtime.activeWorldMusicKey === mt.key) runtime.activeWorldMusicKey = null;
        }
      } else if (mt.subType === 'AUTO LOOP' && !player.dead) {
        const cx = (mt.tx + 0.5) * TILE;
        const cy = (mt.ty + 0.5) * TILE;
        const distTiles = Math.hypot(px - cx, py - cy) / TILE;
        const rng = Math.max(2, Number(sp.musicOpts.range) || 10);
        if (SFX.getCustomMusicId() === mt.key) curAutoTile = { mt, sp, distTiles, rng };
        const effDist = SFX.getCustomMusicId() === mt.key ? Math.max(0, distTiles - 1.5) : distTiles;
        if (distTiles <= rng && effDist < bestAutoDist) {
          bestAutoDist = effDist;
          bestAuto = { mt, sp };
        }
      }

      // Subtle rising musical sparkle particles above visible playing MUSIC jukeboxes
      if (SFX.isCustomMusicPlaying() && SFX.getCustomMusicId() === mt.key && !sp.musicOpts.hideInPlay) {
        if (Math.random() < dt * 2.2) {
          const cols = ['#ffd48c', '#8ec8f6', '#f09dc6', '#8ee6a8'];
          const col = cols[Math.floor(Math.random() * cols.length)];
          spawnParticle(
            (mt.tx + 0.25 + Math.random() * 0.5) * TILE,
            mt.ty * TILE - 1,
            (Math.random() - 0.5) * 14,
            -22 - Math.random() * 14,
            0.85,
            col,
            2,
            -10,
            { glimmer: true }
          );
        }
      }
    }

    if (bestAuto) {
      const curId = SFX.getCustomMusicId();
      const canOverride = !SFX.isCustomMusicPlaying()
        || (curAutoTile && curId !== bestAuto.mt.key)
        || (curId && curId.startsWith('__area_bgm_'));
      if (canOverride) {
        SFX.startCustomMusic(bestAuto.sp.musicOpts, bestAuto.mt.key);
        runtime.activeWorldMusicKey = bestAuto.mt.key;
      }
    } else if (curAutoTile && curAutoTile.distTiles > curAutoTile.rng + 2) {
      SFX.stopCustomMusic();
      if (runtime.activeWorldMusicKey === curAutoTile.mt.key) runtime.activeWorldMusicKey = null;
    }
  }

  // Fallback to Area BGM when no local MUSIC tile / Interacting song is playing
  if (validAreaBgm && !player.dead && !SFX.isCustomMusicPlaying()) {
    if (SFX.startCustomMusic(areaBgmSp.musicOpts, areaBgmKey)) {
      runtime.activeWorldMusicKey = areaBgmKey;
    }
  }
}

function stepDynamicObjects(world, dt) {
  const cx = player.x + player.w * 0.5;
  const footY = player.y + player.h;
  const ptx = Math.floor(cx / TILE);
  const pty = Math.floor((player.y + player.h * 0.5) / TILE);

  // 7a. World-placed DYNAMIC objects: sweep finished one-shot animations, check ON TOUCH activation & side effects
  if (world && world.layers && world.layers.main) {
    const mainMap = world.layers.main;
    const areaName = world.name || 'WORLD';
    const playerName = (runtime.onlineRoom && runtime.onlineRoom.name) || 'PLAYER';

    // Expire completed non-looping Dynamic triggers even if the player moved far away
    if (runtime.dynamicTriggers.size > 0) {
      for (const [tKey, rec] of runtime.dynamicTriggers.entries()) {
        const tid = mainMap[tKey];
        const tsp = tid && tid !== STARTER_TILE_ID ? getSpriteById(tid) : null;
        if (!tsp || tsp.type !== 'DYNAMIC' || isDynamicCompanion(tsp)) {
          runtime.dynamicTriggers.delete(tKey);
          continue;
        }
        if (Number.isFinite(rec.tx) && Number.isFinite(rec.ty)) {
          if (Math.abs(rec.tx - ptx) > 3 || Math.abs(rec.ty - pty) > 3) {
            rec.wasTouching = false;
          }
        }
        const topts = tsp.dynamicOpts || {};
        const tStartsOnTouch = Boolean(topts.startsOnTouch);
        const tLoop = typeof topts.loop === 'boolean' ? topts.loop : !tStartsOnTouch;
        const tWired = Array.isArray(world.wires) && world.wires.some(w => w.to === tKey);
        const tPowered = !tWired || runtime.poweredTargets.has(tKey);
        if (!tPowered) {
          rec.active = false;
          rec.finished = false;
          rec.wasPowered = false;
          rec.lastSoundKey = null;
          rec.lastSayKey = null;
          continue;
        }
        if (rec.active && !tLoop) {
          const tprog = tsp._dynProgram || compileDynamicProgram(topts.script || '');
          const tdur = getDynamicDuration(tprog, 'DEFAULT', topts.loopSec);
          if ((state.simTime - rec.startTime) >= tdur) {
            // One-shot animation finished: restart cleanly back to idle (0s) and wait for next trigger
            rec.active = false;
            rec.finished = true;
            rec.lastSoundKey = null;
            rec.lastSayKey = null;
          }
        }
      }
    }

    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const tx = ptx + dx;
        const ty = pty + dy;
        const key = `${tx},${ty}`;
        const id = mainMap[key];
        if (!id || id === STARTER_TILE_ID) continue;
        const sp = getSpriteById(id);
        if (!sp || sp.type !== 'DYNAMIC' || isDynamicCompanion(sp)) continue;

        const opts = sp.dynamicOpts || {};
        const startsOnTouch = Boolean(opts.startsOnTouch);
        const shouldLoop = typeof opts.loop === 'boolean' ? opts.loop : !startsOnTouch;
        const dSize = sp.size || 29;
        const bx = tx * TILE + TILE * 0.5 - dSize * 0.5;
        const by = (ty + 1) * TILE - dSize;

        const isWired = Array.isArray(world.wires) && world.wires.some(w => w.to === key);
        const powered = !isWired || runtime.poweredTargets.has(key);
        let trig = runtime.dynamicTriggers.get(key);

        if (!powered) {
          if (trig) {
            trig.active = false;
            trig.finished = false;
            trig.wasPowered = false;
            trig.lastSoundKey = null;
            trig.lastSayKey = null;
          }
          continue;
        }

        if (startsOnTouch) {
          const overlaps = !player.dead &&
            player.x + player.w > bx && player.x < bx + dSize &&
            player.y + player.h > by && player.y < by + dSize;
          if (overlaps) {
            // Trigger on fresh contact once idle (never re-loops endlessly while standing on it!)
            if (!trig || (!trig.active && !trig.wasTouching)) {
              trig = trig || {
                tx, ty,
                startTime: state.simTime,
                active: true,
                finished: false,
                wasTouching: true,
                wasPowered: true,
                lastSoundKey: null,
                lastSayKey: null
              };
              trig.tx = tx;
              trig.ty = ty;
              trig.startTime = state.simTime;
              trig.active = true;
              trig.finished = false;
              trig.wasTouching = true;
              trig.wasPowered = true;
              trig.lastSoundKey = null;
              trig.lastSayKey = null;
              runtime.dynamicTriggers.set(key, trig);
              emitWorldEvent('dynamic:activate', { key, tx, ty, name: sp.name, id: sp.id });
            }
          } else if (trig) {
            trig.wasTouching = false;
          }
        } else if (!shouldLoop) {
          // Non-touch, non-looping one-shot: plays once on load (or wire rising edge), then restarts to 0s
          if (!trig) {
            const prog0 = sp._dynProgram || compileDynamicProgram(opts.script || '');
            const dur0 = getDynamicDuration(prog0, 'DEFAULT', opts.loopSec);
            const startT = isWired ? state.simTime : 0;
            const stillRunning = (state.simTime - startT) < dur0;
            trig = {
              tx, ty,
              startTime: startT,
              active: stillRunning,
              finished: !stillRunning,
              wasTouching: false,
              wasPowered: true,
              lastSoundKey: null,
              lastSayKey: null
            };
            runtime.dynamicTriggers.set(key, trig);
          } else if (isWired && !trig.wasPowered) {
            trig.startTime = state.simTime;
            trig.active = true;
            trig.finished = false;
            trig.wasPowered = true;
            trig.lastSoundKey = null;
            trig.lastSayKey = null;
          }
        }

        // Check active say/sound side effects for running world Dynamics
        const running = startsOnTouch
          ? Boolean(trig && trig.active)
          : (shouldLoop || Boolean(trig && trig.active));
        if (!running) continue;

        const prog = sp._dynProgram || compileDynamicProgram(opts.script || '');
        const dur = getDynamicDuration(prog, 'DEFAULT', opts.loopSec);
        const t = (startsOnTouch || !shouldLoop) && trig
          ? Math.max(0, state.simTime - trig.startTime)
          : state.simTime;
        if (!shouldLoop && t >= dur) {
          if (trig) {
            trig.active = false;
            trig.finished = true;
            trig.lastSoundKey = null;
            trig.lastSayKey = null;
          }
          continue;
        }
        const res = evaluateDynamicFrame(prog, 'DEFAULT', t, (sp._canvases && sp._canvases.length) || 1, dSize, opts.pivots, {
          name: playerName,
          area: areaName,
          noLoop: !shouldLoop
        });

        if (res.activeSay || res.activeSoundKey) {
          let rec = trig;
          if (!rec) {
            rec = { tx, ty, startTime: 0, active: true, finished: false, wasTouching: false, wasPowered: true, lastSoundKey: null, lastSayKey: null };
            runtime.dynamicTriggers.set(key, rec);
          }
          if (res.activeSay && res.activeSay.key !== rec.lastSayKey) {
            rec.lastSayKey = res.activeSay.key;
            pushSpeechBubble({
              target: 'world',
              key: 'dyn_' + key,
              wx: tx * TILE + TILE * 0.5,
              wy: by,
              text: res.activeSay.text
            });
          }
          if (res.activeSoundKey && res.activeSoundKey !== rec.lastSoundKey) {
            rec.lastSoundKey = res.activeSoundKey;
            SFX.playPickup();
          }
        }
      }
    }
  }

  // 7b. Equipped Companion DYNAMIC (ATTACHABLE / FOLLOWS / CLOSELY FOLLOWS)
  if (!state.equippedDynamicId) {
    runtime.companionDyn = null;
    return;
  }
  const compSp = getSpriteById(state.equippedDynamicId);
  if (!compSp || !isDynamicCompanion(compSp)) {
    state.equippedDynamicId = null;
    runtime.companionDyn = null;
    return;
  }

  const opts = compSp.dynamicOpts || {};
  const prog = compSp._dynProgram || compileDynamicProgram(opts.script || '');
  if (!runtime.companionDyn || runtime.companionDyn.id !== compSp.id) {
    const hasStart = Boolean(prog.markers && prog.markers.START);
    runtime.companionDyn = {
      id: compSp.id,
      x: cx,
      y: footY,
      prevX: cx,
      prevY: footY,
      facing: player.facing,
      marker: hasStart ? 'START' : 'DEFAULT',
      markerStart: state.simTime,
      startDone: !hasStart,
      actionTimer: 0,
      lastSoundKey: null,
      lastSayKey: null
    };
  }

  const comp = runtime.companionDyn;
  comp.prevX = comp.x;
  comp.prevY = comp.y;

  const mode = compSp.subType || 'ATTACHABLE';
  if (mode === 'ATTACHABLE') {
    comp.x = cx;
    comp.y = footY;
    comp.facing = player.facing;
  } else if (mode === 'FOLLOWS') {
    const targetX = cx - player.facing * 24;
    const targetY = player.y - 6 + Math.sin(state.simTime * 2.8) * 3.5;
    const k = 1 - Math.exp(-5.2 * dt);
    comp.x += (targetX - comp.x) * k;
    comp.y += (targetY - comp.y) * k;
    if (Math.abs(cx - comp.x) > 4) {
      comp.facing = cx >= comp.x ? 1 : -1;
    }
  } else {
    // CLOSELY FOLLOWS: ground buddy trotting right behind player's feet
    const targetX = cx - player.facing * 18;
    const targetY = footY;
    const k = 1 - Math.exp(-9.5 * dt);
    const oldX = comp.x;
    comp.x += (targetX - comp.x) * k;
    comp.y += (targetY - comp.y) * k;
    if (Math.abs(comp.x - oldX) > 0.14) {
      comp.facing = comp.x > oldX ? 1 : -1;
    } else {
      comp.facing = player.facing;
    }
  }

  if (comp.actionTimer > 0) comp.actionTimer = Math.max(0, comp.actionTimer - dt);

  let desiredMarker = 'DEFAULT';
  if (!comp.startDone && prog.markers.START) {
    const startDur = Math.max(0.5, prog.markers.START.restartAt || 1.2);
    if ((state.simTime - comp.markerStart) >= startDur) {
      comp.startDone = true;
    } else {
      desiredMarker = 'START';
    }
  }
  if (comp.startDone) {
    if (comp.actionTimer > 0 && prog.markers.ACTION) desiredMarker = 'ACTION';
    else if (player.climbing && prog.markers.CLIMB) desiredMarker = 'CLIMB';
    else if (player.inLiquid && prog.markers.SWIM) desiredMarker = 'SWIM';
    else if (player.laying && prog.markers.LIE) desiredMarker = 'LIE';
    else if (player.sitting && prog.markers.SIT) desiredMarker = 'SIT';
    else if (!(player.grounded || player.onWalkableBack) && player.vy < -15 && prog.markers.RISE) desiredMarker = 'RISE';
    else if (!(player.grounded || player.onWalkableBack) && player.vy > 15 && prog.markers.FALL) desiredMarker = 'FALL';
    else if ((player.onWalkableBack ? Math.hypot(player.vx, player.vy) : Math.abs(player.vx)) > 10 && prog.markers.MOVE) desiredMarker = 'MOVE';
    else desiredMarker = 'DEFAULT';
  }

  if (desiredMarker !== comp.marker) {
    comp.marker = desiredMarker;
    comp.markerStart = state.simTime;
    comp.lastSoundKey = null;
    comp.lastSayKey = null;
  }

  const evalT = Math.max(0, state.simTime - comp.markerStart);
  const res = evaluateDynamicFrame(prog, comp.marker, evalT, (compSp._canvases && compSp._canvases.length) || 1, compSp.size || 29, opts.pivots, {
    name: 'Player',
    area: (world && world.name) || 'WORLD'
  });

  if (res.shouldRemove) {
    state.equippedDynamicId = null;
    runtime.companionDyn = null;
    savePrefsNow();
    updateTopUI();
    renderSidebar();
    return;
  }
  if (res.activeSay && res.activeSay.key !== comp.lastSayKey) {
    comp.lastSayKey = res.activeSay.key;
    pushSpeechBubble({
      target: 'world',
      key: 'comp_dyn',
      wx: comp.x,
      wy: comp.y - (compSp.size || 29),
      text: res.activeSay.text
    });
  }
  if (res.activeSoundKey && res.activeSoundKey !== comp.lastSoundKey) {
    comp.lastSoundKey = res.activeSoundKey;
    SFX.playPickup();
  }
}

function getActivePushWindVec(info) {
  if (!info || info.type !== 'PUSHING' || info.subType === 'CONVEYOR') return null;
  if (runtime.wiredTargets.has(info.key) && !runtime.poweredTargets.has(info.key)) return null;
  let bx = 0;
  let by = -1;
  if (info.subType === 'RIGHT') { bx = 1; by = 0; }
  else if (info.subType === 'LEFT') { bx = -1; by = 0; }
  else if (info.subType === 'DOWN') { bx = 0; by = 1; }
  return transformOrientVec(bx, by, info.orient || 0);
}

/* =========================================================================
   60 HZ FIXED-TIMESTEP PLAYER PHYSICS (LIQUID BUOYANCY, SWIMMING, SLOPES,
   CLIMBING, BOUNCY, CRUMBLING, MOVING PLATFORMS, MOUNTS & HAZARDS)
   ========================================================================= */
export function stepPhysics(dt) {
  const world = getActiveWorld();
  state.simTime += dt;
  player.prevX = player.x;
  player.prevY = player.y;

  updateRuntimeObjects(world, dt);
  updateWorldFX(dt);

  // During the 3-second death/ragdoll animation, step death physics and wait to revive
  if (player.dead) {
    stepDeathAnimation(world, dt);
    return;
  }

  if (player.coyoteTimer > 0) player.coyoteTimer = Math.max(0, player.coyoteTimer - dt);
  if (player.jumpBufTimer > 0) player.jumpBufTimer = Math.max(0, player.jumpBufTimer - dt);
  if (player.climbCooldown > 0) player.climbCooldown = Math.max(0, player.climbCooldown - dt);
  if (player.walkableJumpCd > 0) player.walkableJumpCd = Math.max(0, player.walkableJumpCd - dt);
  if (player.landTimer > 0) player.landTimer = Math.max(0, player.landTimer - dt);
  if (player.jumpTimer > 0) player.jumpTimer = Math.max(0, player.jumpTimer - dt);
  if (player.actTimer > 0) player.actTimer = Math.max(0, player.actTimer - dt);
  if (player.respawnTimer > 0) player.respawnTimer = Math.max(0, player.respawnTimer - dt);
  if (player.liquidExitCd > 0) player.liquidExitCd = Math.max(0, player.liquidExitCd - dt);
  if (player.skipExitSplashTimer > 0) player.skipExitSplashTimer = Math.max(0, player.skipExitSplashTimer - dt);
  if (player.splashCd > 0) player.splashCd = Math.max(0, player.splashCd - dt);
  if (player.damageFlashTimer > 0) player.damageFlashTimer = Math.max(0, player.damageFlashTimer - dt);
  if (runtime.seatCd > 0) runtime.seatCd = Math.max(0, runtime.seatCd - dt);
  if (!keys.down) runtime.seatNeedsDownRelease = false;

  // Smooth spring-damper tilt recovery after non-lethal hurt knockback
  if (Math.abs(player.hurtAngle) > 0.001 || Math.abs(player.hurtAngVel) > 0.001) {
    const stiff = player.grounded ? 68 : 34;
    const damp = player.grounded ? 12 : 6.2;
    const acc = -stiff * player.hurtAngle - damp * player.hurtAngVel;
    player.hurtAngVel += acc * dt;
    player.hurtAngle = clamp(player.hurtAngle + player.hurtAngVel * dt, -0.95, 0.95);
    if (Math.abs(player.hurtAngle) < 0.004 && Math.abs(player.hurtAngVel) < 0.02) {
      player.hurtAngle = 0;
      player.hurtAngVel = 0;
    }
  }

  // Periodic blink timer (dynamically fits multi-frame BLINK animations at their exact FPS)
  if (player.blinkDur > 0) {
    player.blinkDur = Math.max(0, player.blinkDur - dt);
  } else {
    player.blinkTimer -= dt;
    if (player.blinkTimer <= 0) {
      let dur = 0.14;
      const bodySp = state.equippedBodyId ? getSpriteById(state.equippedBodyId) : null;
      if (bodySp && bodySp._stateCanvases && Array.isArray(bodySp._stateCanvases.BLINK) && bodySp._stateCanvases.BLINK.length > 0) {
        const blinkMode = (bodySp.stateModes && bodySp.stateModes.BLINK) || 'OVERLAY';
        const blinkCount = bodySp._stateCanvases.BLINK.length;
        const blinkFps = getSpriteStateFps(bodySp, 'BLINK');
        if (blinkCount > 1 && blinkMode !== 'SYNC') {
          dur = clamp(blinkCount / blinkFps, 0.14, 2.5);
        } else if (blinkMode === 'SYNC') {
          dur = clamp(Math.max(0.14, 1 / blinkFps), 0.14, 0.65);
        }
      }
      player.blinkMaxDur = dur;
      player.blinkDur = dur;
      player.blinkTimer = 2.6 + Math.random() * 3.4;
    }
  }

  // Talking mouth cel timer (triggered when typing in chat or speaking)
  if (player.dead || player.laying) {
    player.talkTimer = 0;
  } else if (player.talkTimer > 0) {
    player.talkTimer = Math.max(0, player.talkTimer - dt);
  }

  const moveDir = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);

  // Ensure ridden mount still resolves to a valid MOUNTABLE sprite
  if (runtime.mount) {
    const mSp = getSpriteById(runtime.mount.id);
    if (!mSp || mSp.type !== 'MOUNTABLE') {
      runtime.mount = null;
    }
  }

  // Hands-free Sitting (Chair/Couch/Toilet) & Laying/Sleeping (Bed) posture loop
  if (runtime.seated) {
    const s = runtime.seated;
    const stillThere = world.layers[s.layer] && world.layers[s.layer][s.key] === s.id;
    const seatSp = s.id === STARTER_TILE_ID ? null : getSpriteById(s.id);
    const validSeat = Boolean(
      stillThere &&
      seatSp &&
      !isGearType(seatSp.type) &&
      (seatSp.poseAction === 'SIT' || seatSp.poseAction === 'LAY')
    );
    if (!validSeat) {
      releaseSeat(false);
    } else if (moveDir !== 0 || player.jumpBufTimer > 0) {
      const wantJump = player.jumpBufTimer > 0;
      releaseSeat(false);
      if (wantJump) {
        player.vy = PHYS.jumpVel * 0.92;
        player.grounded = false;
        player.jumpBufTimer = 0;
        player.jumpCutDone = false;
        SFX.playJump(false, player.surfaceSound);
      }
    } else {
      player.vx = 0;
      player.vy = 0;
      player.grounded = true;
      player.sitting = s.mode === 'SIT';
      player.laying = s.mode === 'LAY';
      player.running = false;
      player.facing = s.facing;
      // Soft drifting pixel Zzz motes when peacefully laying/sleeping
      if (player.laying) {
        player.sleepZTimer -= dt;
        if (player.sleepZTimer <= 0) {
          player.sleepZTimer = 1.15 + Math.random() * 0.55;
          const headOffX = player.facing >= 0 ? -6 : 6;
          spawnParticle(
            player.x + player.w * 0.5 + headOffX,
            player.y + player.h * 0.35,
            (Math.random() - 0.5) * 6,
            -14 - Math.random() * 6,
            1.25,
            '#c9e4ff',
            1.6,
            -4,
            { zzz: true, noDrag: true }
          );
        }
      }
      const scK = 1 - Math.exp(-14 * dt);
      player.scaleX += (1 - player.scaleX) * scK;
      player.scaleY += (1 - player.scaleY) * scK;
      return;
    }
  }

  if (moveDir !== 0) {
    player.facing = moveDir;
    if (!canMotionContinueOnMove()) stopActiveMotion(true);
  }

  // Check tile overlaps around player's tightened symmetric hitbox
  const padX = PHYS.bodyPadX;
  const padTop = PHYS.bodyPadTop;
  const pLeft = Math.floor((player.x + padX + 0.5) / TILE);
  const pRight = Math.floor((player.x + player.w - padX - 0.501) / TILE);
  const pTop = Math.floor((player.y + padTop + 0.5) / TILE);
  const pBot = Math.floor((player.y + player.h - 1.5) / TILE);
  const centerTx = Math.floor((player.x + player.w * 0.5) / TILE);
  const centerTy = Math.floor((player.y + (player.h + padTop) * 0.5) / TILE);

  let overlapLiquid = false;
  let overlapThickLiquid = false;
  let overlapLiquidColors = null;
  let liquidHazardLevel = 0; // 0 = NONE, 1 = HARMFUL, 2 = EXTRA HARMFUL
  let liquidTopTy = Infinity;
  let liquidBotTy = -Infinity;
  let liquidColTx = centerTx;
  let overlapClimb = false;
  let overlapWalkableBack = false;
  let walkableBackInfo = null;
  let overlapHarmful = false;
  let pushSumX = 0;
  let pushSumY = 0;
  let pushCount = 0;
  let pushColor = '#d8efff';
  _curSwitches.clear();
  const curSwitches = _curSwitches;

  const applyHarmfulContact = (info, hazardCx) => {
    if (!info || info.type !== 'HARMFUL') return false;
    const away = (player.x + player.w * 0.5) < hazardCx ? -1 : 1;
    if (isDeadlyHarmSubType(info.subType)) {
      triggerPlayerDeath('deadly', false, away);
      return true;
    }
    overlapHarmful = true;
    player.healthRegenDelay = Math.max(player.healthRegenDelay, 1.8);
    if (runtime.hurtCd <= 0) {
      const dmg = getHarmDamage(info.sp);
      const hasKnockback = !(info.sp && info.sp.harmOpts && info.sp.harmOpts.knockback === false);
      runtime.hurtCd = 0.65;
      runtime.hurtFlash = hasKnockback ? 0.44 : 0.28;
      player.damageFlashTimer = 0.26;
      player.damageFlashKind = 'hurt';
      player.healthRegenDelay = 2.2;
      player.healthFullDelay = 0.9;
      player.health = Math.max(0, player.health - dmg);
      if (hasKnockback) {
        player.vx = away * 145;
        player.vy = -165;
        player.grounded = false;
        player.climbing = false;
        player.climbCooldown = 0.22;
        player.hurtAngle = 0;
        player.hurtAngVel = away * 10.5;
        player.scaleX = 0.86;
        player.scaleY = 1.16;
      } else {
        player.scaleX = 1.09;
        player.scaleY = 0.91;
      }
      if (player.health <= 0) {
        triggerPlayerDeath('harmful', false, away);
        return true;
      }
      SFX.playHurt();
      const harmFx = getTileFxColors(info, '#cf5959');
      spawnBurstParticles(player.x + player.w * 0.5, player.y + player.h * 0.5, harmFx.main, hasKnockback ? 8 : 5, hasKnockback ? 60 : 42, '#cf5959');
    }
    return false;
  };

  _curChangingTouch.clear();
  const curChangingTouch = _curChangingTouch;
  for (let ty = pTop; ty <= pBot; ty++) {
    for (let tx = pLeft; tx <= pRight; tx++) {
      const info = getMainTileInfo(world, tx, ty);
      if (info) {
        if (info.type === 'LIQUID') {
          overlapLiquid = true;
          const lOpts = info.sp && info.sp.liquidOpts;
          if (lOpts && lOpts.thick) overlapThickLiquid = true;
          if (lOpts && lOpts.hazard === 'EXTRA HARMFUL') liquidHazardLevel = Math.max(liquidHazardLevel, 2);
          else if (lOpts && lOpts.hazard === 'HARMFUL') liquidHazardLevel = Math.max(liquidHazardLevel, 1);
          if (ty < liquidTopTy || (ty === liquidTopTy && tx === centerTx)) {
            liquidTopTy = ty;
            liquidColTx = tx;
            overlapLiquidColors = getTileFxColors(info, '#4fa4d8');
          } else if (!overlapLiquidColors) {
            overlapLiquidColors = getTileFxColors(info, '#4fa4d8');
          }
          if (ty > liquidBotTy) liquidBotTy = ty;
        } else if (info.type === 'CLIMBABLE' || (info.type === 'INTERACTING' && info.sp && info.sp.interactOpts && info.sp.interactOpts.climbable)) {
          overlapClimb = true;
        } else if (info.type === 'PUSHING' && info.subType !== 'CONVEYOR') {
          const pv = getActivePushWindVec(info);
          if (pv) {
            pushSumX += pv.x;
            pushSumY += pv.y;
            pushCount++;
            pushColor = getTileFxColors(info, '#d8efff').bright || '#d8efff';
          }
        } else if (info.type === 'GATHERABLE' && !runtime.collected.has(info.key)) {
          runtime.collected.add(info.key);
          SFX.playCollect();
          const gFx = getTileFxColors(info, '#f28c38');
          spawnBurstParticles(tx * TILE + TILE * 0.5, ty * TILE + TILE * 0.5, gFx.main, 10, 62, gFx.bright);
          emitWorldEvent('mp:action', { kind: 'collect', tx, ty, color: gFx.main, light: gFx.bright });
          if (info.sp) {
            emitWorldEvent('pocket:add', { name: info.sp.name, spriteId: info.id, count: 1, source: 'gather' });
          }
        } else if (info.type === 'CHANGING' && info.subType === 'CHANGING ON TOUCH') {
          curChangingTouch.add(info.key);
          worldFX.tileTriggers.set(`main:${info.key}`, { holdUntil: state.simTime + 0.45 });
          if (!runtime.changingTouchOverlap.has(info.key)) {
            const touchSnd = info.sp && info.sp.changingOpts && info.sp.changingOpts.touchSound;
            if (touchSnd && touchSnd !== 'NONE') {
              SFX.playChangingTouch(touchSnd);
            }
          }
        } else if (info.type === 'ACTIVATOR' && info.subType === 'SWITCH') {
          curSwitches.add(info.key);
          if (!runtime.switchOverlap.has(info.key)) {
            toggleActivatorSwitch(world, tx, ty);
          }
        } else if (info.type === 'TRANSPORTING' && (info.subType === 'ON TOUCH' || info.subType === 'DIRECTIONAL') && runtime.teleportCd <= 0) {
          teleportFromPortal(world, tx, ty, info.id, info.subType);
        } else if (info.type === 'HARMFUL' && !isMovingHarmSubType(info.subType)) {
          const harmActive = !isEmergingHarmSubType(info.subType)
            || evalEmergingHazard(tx, ty, info.sp && info.sp.harmOpts, info.orient, state.simTime).active;
          if (harmActive && applyHarmfulContact(info, tx * TILE + TILE * 0.5)) {
            return;
          }
        }
      }
    }
  }

  // BACK (WALKABLE) floor detection at the player's feet (separate from CLIMBABLE — walk/run on top of it!)
  const footWalkTy = Math.floor((player.y + player.h - 2) / TILE);
  for (let tx = pLeft; tx <= pRight; tx++) {
    const wbInfo = getWalkableBackInfoAt(world, tx, footWalkTy);
    if (wbInfo) {
      overlapWalkableBack = true;
      if (!walkableBackInfo || tx === centerTx) {
        walkableBackInfo = wbInfo;
      }
    }
  }

  runtime.changingTouchOverlap.clear();
  for (const ck of curChangingTouch) runtime.changingTouchOverlap.add(ck);

  // Climbable BACK + FRONT Big Things (full 38x38 2x2 area)
  if (!overlapClimb && isClimbableBigThingAt(world, player.x, player.y, player.w, player.h)) {
    overlapClimb = true;
  }

  // Influence reactive THING props (FURRY, DRIFTY, CLOTHY) & their floating sprite particles when moving ON or AROUND them
  {
    const pCenterX = player.x + player.w * 0.5;
    const pCenterY = player.y + player.h * 0.5;
    disturbThingsNearActor(world, pCenterX, pCenterY, player.vx, player.vy, TILE * 2.45, dt, 1.0, true);
    if (Math.hypot(player.vx, player.vy) > 4 && runtime.thingParticles.length > 0) {
      pushThingParticlesNear(pCenterX, pCenterY, player.vx, player.vy, TILE * 2.55, dt, 1.0, 0);
    }
  }

  // Transforming Big Things: auto-grant optional attached item during sequence while player is inside it
  for (const layer of ['bg', 'fg']) {
    const map = world.layers[layer];
    if (!map) continue;
    for (let ty = pTop; ty <= pBot + 1; ty++) {
      for (let tx = pLeft - 1; tx <= pRight + 1; tx++) {
        const key = tileKey(tx, ty);
        const id = map[key];
        if (!id || id === STARTER_TILE_ID) continue;
        const bSp = getSpriteById(id);
        if (!bSp || bSp.type !== 'BIG_THING' || bSp.subType !== 'TRANSFORMING') continue;
        if (!(bSp.bigOpts && bSp.bigOpts.giveItemId)) continue;
        const dw = TILE * 2;
        const dh = TILE * 2;
        const bx = tx * TILE - (dw - TILE) * 0.5;
        const by = ty * TILE - (dh - TILE);
        if (player.x + player.w > bx && player.x < bx + dw && player.y + player.h > by && player.y < by + dh) {
          grantBigThingReward(bSp, layer, key, tx, ty, false);
        }
      }
    }
  }

  // Check live DEADLY MOVING patrolling hazards (instant kill on contact)
  if (runtime.deadlyMoving.size > 0) {
    for (const dm of runtime.deadlyMoving.values()) {
      if (
        player.x + player.w - 2 > dm.x + 1 &&
        player.x + 2 < dm.x + TILE - 1 &&
        player.y + player.h - 2 > dm.y + 1 &&
        player.y + 2 < dm.y + TILE - 1
      ) {
        const away = (player.x + player.w * 0.5) < (dm.x + TILE * 0.5) ? -1 : 1;
        triggerPlayerDeath('deadly', false, away);
        return;
      }
    }
  }

  // Track highest contiguous liquid surface column above the player
  let surfaceY = player.lastLiquidSurfaceY;
  if (overlapLiquid) {
    let topTy = liquidTopTy;
    let guard = 0;
    const probeTx = getMainTileType(world, centerTx, topTy) === 'LIQUID' ? centerTx : liquidColTx;
    while (guard++ < 32 && getMainTileType(world, probeTx, topTy - 1) === 'LIQUID') {
      topTy--;
    }
    surfaceY = topTy * TILE;
    player.lastLiquidSurfaceY = surfaceY;
  }

  // Sync ACTIVATOR (SWITCH) overlap set so stepping off & back on re-toggles cleanly
  runtime.switchOverlap.clear();
  for (const sk of curSwitches) runtime.switchOverlap.add(sk);

  // Liquid entry & exit transitions with position-accurate, velocity-scaled splashes tinted to the liquid's dominant color
  const wasInLiquid = player.inLiquid;
  const wasThickLiquid = player.inThickLiquid;
  if (overlapLiquid && overlapLiquidColors) {
    player.lastLiquidColors = overlapLiquidColors;
  }
  const activeLiquidCols = overlapLiquidColors || player.lastLiquidColors;
  player.inLiquid = overlapLiquid;
  player.inThickLiquid = overlapLiquid && overlapThickLiquid;
  if (!wasInLiquid && player.inLiquid) {
    const plungeImp = clamp(Math.hypot(player.vx * 0.35, player.vy) / 210, 0.35, 1.15);
    if (player.splashCd <= 0) {
      const bottomEdgeY = (liquidBotTy + 1) * TILE;
      const enteredAtTop = (player.y + player.h * 0.35) <= (surfaceY + TILE * 0.75) && player.vy >= -30;
      const enteredFromBottom = !enteredAtTop && player.vy < -15 && player.y >= (bottomEdgeY - TILE * 0.65);
      const splX = player.x + player.w * 0.5;
      const splY = enteredAtTop ? (surfaceY + 2) : (enteredFromBottom ? (bottomEdgeY - 1) : (player.y + player.h * 0.5));
      const splMode = enteredAtTop ? 'surface' : (enteredFromBottom ? 'bottom' : 'side');
      const splImp = enteredAtTop ? plungeImp : (enteredFromBottom ? plungeImp * 0.78 : plungeImp * 0.72);
      spawnLiquidSplash(splX, splY, false, splImp, splMode, activeLiquidCols);
      emitWorldEvent('mp:action', { kind: 'splash', x: Math.round(splX), y: Math.round(splY), exiting: false, impact: Math.round(splImp * 100) / 100, mode: splMode });
      SFX.playSplash(false, enteredAtTop ? plungeImp : plungeImp * 0.72, player.inThickLiquid);
      player.splashCd = 0.16;
    }
    // Soften impact velocity so the player plunges smoothly before floating back up (prevent skipping/hopping on surface)
    if (player.vy > 10) {
      player.liquidExitCd = Math.max(player.liquidExitCd, 0.24);
      player.jumpBufTimer = 0;
    }
    player.vy *= player.inThickLiquid ? 0.28 : 0.42;
    player.vx *= player.inThickLiquid ? 0.48 : 0.68;
    player.climbing = false;
    player.sitting = false;
    player.laying = false;
    player.sleepZTimer = 0;
    runtime.swingLine = null;
    player.scaleX = 1.14;
    player.scaleY = 0.88;
  } else if (wasInLiquid && !player.inLiquid) {
    if (player.skipExitSplashTimer <= 0 && player.splashCd <= 0) {
      const exitImp = clamp(Math.hypot(player.vx * 0.4, player.vy) / 185, 0.35, 1.05);
      const exitedAtTop = (player.y + player.h) <= (player.lastLiquidSurfaceY + TILE * 0.9);
      const exX = player.x + player.w * 0.5;
      const exY = exitedAtTop ? (player.lastLiquidSurfaceY + 2) : (player.vy > 20 ? (player.y + 2) : (player.y + player.h * 0.5));
      const exMode = exitedAtTop ? 'surface' : (player.vy > 20 ? 'bottom' : 'side');
      const exImp = exitedAtTop ? exitImp : (player.vy > 20 ? exitImp * 0.72 : exitImp * 0.68);
      spawnLiquidSplash(exX, exY, true, exImp, exMode, activeLiquidCols);
      emitWorldEvent('mp:action', { kind: 'splash', x: Math.round(exX), y: Math.round(exY), exiting: true, impact: Math.round(exImp * 100) / 100, mode: exMode });
      SFX.playSplash(true, exitedAtTop ? exitImp : exitImp * 0.7, wasThickLiquid);
      player.splashCd = 0.16;
    }
    player.swimming = false;
    player.swimTilt = 0;
    player.liquidHazardTickTimer = 0;
  }

  // Harmful / Extra Harmful liquid contact damage (acid / lava)
  if (player.inLiquid && liquidHazardLevel > 0) {
    overlapHarmful = true;
    const dps = liquidHazardLevel === 2 ? 22 : 9;
    player.healthRegenDelay = 2.2;
    player.healthFullDelay = 0.9;
    player.health = Math.max(0, player.health - dps * dt);
    player.liquidHazardTickTimer -= dt;
    if (player.liquidHazardTickTimer <= 0 && player.health > 0) {
      player.liquidHazardTickTimer = liquidHazardLevel === 2 ? 0.55 : 0.85;
      player.damageFlashTimer = 0.24;
      player.damageFlashKind = 'hurt';
      runtime.hurtFlash = 0.24;
      SFX.playHurt();
      const hazCol = activeLiquidCols ? activeLiquidCols.main : (liquidHazardLevel === 2 ? '#ff6a33' : '#cf5959');
      const hazHi = activeLiquidCols ? activeLiquidCols.bright : '#ffd4a3';
      spawnBurstParticles(player.x + player.w * 0.5, player.y + player.h * 0.45, hazCol, 6, 46, hazHi);
    }
    if (player.health <= 0) {
      triggerPlayerDeath('harmful', false, -player.facing);
      return;
    }
  } else {
    player.liquidHazardTickTimer = 0;
  }

  // BACK (WALKABLE) floor entry / exit: stand, walk, and Shift-run on top of walkable background floors (NOT climbing!)
  let hasWalkableAboveFoot = false;
  if (overlapWalkableBack) {
    for (let tx = pLeft; tx <= pRight; tx++) {
      if (isWalkableBackAt(world, tx, footWalkTy - 1)) {
        hasWalkableAboveFoot = true;
        break;
      }
    }
  }
  const climbingOutOfWalkable = Boolean(overlapClimb && keys.up && !hasWalkableAboveFoot);
  const wasWalkableBack = player.onWalkableBack;
  const canWalkBack = Boolean(
    overlapWalkableBack &&
    !climbingOutOfWalkable &&
    !player.inLiquid &&
    !player.climbing &&
    !(runtime.mount && runtime.mount.subType === 'FLYING') &&
    !runtime.swingLine &&
    pushCount === 0 &&
    player.walkableJumpCd <= 0
  );
  if (canWalkBack) {
    player.onWalkableBack = true;
    player.climbing = false;
    player.sitting = false;
    player.laying = false;
    player.sleepZTimer = 0;
    player.fallTimer = 0;
    player.airFromJump = false;
    player.surfaceSound = resolveSurfaceSound(walkableBackInfo);
    player.surfaceColor = getTileFxColors(walkableBackInfo, '#8a94a8').main;
    if (!wasWalkableBack) {
      if (!player.grounded && player.vy > 65) {
        const imp = clamp((player.vy - 55) / 210, 0.2, 1.0);
        player.landTimer = 0.12;
        player.scaleX = 1 + imp * 0.18;
        player.scaleY = 1 - imp * 0.16;
        spawnLandingDust(player.x + player.w * 0.5, player.y + player.h, imp, player.surfaceSound, player.surfaceColor);
        emitThingGust(world, player.x + player.w * 0.5, player.y + player.h, imp, 'land');
        SFX.playLand(imp, player.surfaceSound);
      }
      player.vy = 0;
    }
  } else {
    if (wasWalkableBack && player.walkableJumpCd <= 0) {
      player.coyoteTimer = Math.max(player.coyoteTimer, PHYS.coyoteMax * 0.85);
    }
    player.onWalkableBack = false;
  }

  // Climbing entry / exit: auto-latch onto climbables (ladders, vines, climbable big things) when airborne,
  // or when pressing Up from ground; walking horizontally on ground or on a WALKABLE floor passes cleanly through.
  const wasClimbing = player.climbing;
  const wantsClimb = !(player.grounded || player.onWalkableBack) || keys.up;
  if (
    overlapClimb &&
    wantsClimb &&
    !player.onWalkableBack &&
    !player.inLiquid &&
    !runtime.mount &&
    !runtime.swingLine &&
    pushCount === 0 &&
    player.climbCooldown <= 0
  ) {
    player.climbing = true;
    player.grounded = false;
    player.sitting = false;
    player.laying = false;
    player.sleepZTimer = 0;
    player.fallTimer = 0;
    player.airFromJump = false;
    player.jumpBufTimer = 0;
    if (!wasClimbing) {
      if (player.vy > 45) {
        // Tactile catch grab when arresting a fall onto a climbable
        player.scaleX = 1.08;
        player.scaleY = 0.93;
        SFX.playClimbStep();
        player.climbSoundTimer = 0.24;
      }
      player.vy = 0;
    }
  } else {
    if (wasClimbing) {
      let exitedClimbTop = false;
      if (
        !overlapClimb &&
        keys.up &&
        !player.grounded &&
        !player.onWalkableBack &&
        !player.inLiquid &&
        !runtime.mount &&
        !runtime.swingLine &&
        pushCount === 0 &&
        player.climbCooldown <= 0
      ) {
        const footBelowTy = Math.floor((player.y + player.h + 2) / TILE);
        for (let tx = pLeft; tx <= pRight; tx++) {
          if (isClimbableAt(world, tx, footBelowTy)) {
            exitedClimbTop = true;
            break;
          }
        }
        if (!exitedClimbTop && isClimbableBigThingAt(world, player.x, player.y + 4, player.w, player.h)) {
          exitedClimbTop = true;
        }
      }

      if (exitedClimbTop) {
        const gScale = sanitizeWorldGravity(world && world.gravityScale);
        if (gScale > 0.01) {
          player.vy = PHYS.climbTopHop * Math.sqrt(gScale);
          player.airFromJump = true;
          player.jumpCutDone = true;
          player.jumpBufTimer = 0;
          player.coyoteTimer = 0;
          player.climbCooldown = 0.14;
          player.jumpTimer = 0.16;
          player.scaleX = 0.88;
          player.scaleY = 1.14;
          spawnRunDust(player.x + player.w * 0.5, player.y + player.h, player.facing, 'WOOD', true);
          SFX.playJump(false, 'WOOD');
        }
      } else {
        player.coyoteTimer = Math.max(player.coyoteTimer, PHYS.coyoteMax * 0.85);
      }
    }
    player.climbing = false;
  }

  // Flying mount movement
  if (runtime.mount && runtime.mount.subType === 'FLYING') {
    runtime.swingLine = null;
    const flySpeed = 148;
    const vDir = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
    player.vx += (moveDir * flySpeed - player.vx) * (1 - Math.exp(-8 * dt));
    player.vy += (vDir * flySpeed - player.vy) * (1 - Math.exp(-8 * dt));
    player.grounded = false;
    player.swimming = false;
  } else if (runtime.swingLine) {
    // Active HOLDABLE (SWING LINE) pendulum grapple physics
    const sw = runtime.swingLine;
    if (!isFullSolidAt(world, sw.tx, sw.ty) || player.inLiquid) {
      runtime.swingLine = null;
    } else {
      player.grounded = false;
      player.climbing = false;
      player.sitting = false;
  player.laying = false;
  player.running = false;
  player.sleepZTimer = 0;
      player.swimming = false;
      const reelDir = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
      if (reelDir !== 0) {
        sw.len = clamp(sw.len + reelDir * 72 * dt, TILE * 1.2, TILE * 8.5);
      }
      player.vy = Math.min(PHYS.maxFall * 1.15, player.vy + PHYS.gravity * 0.92 * dt);
      if (moveDir !== 0) {
        player.vx += moveDir * 225 * dt;
      }
      const pcx = player.x + player.w * 0.5;
      const pcy = player.y + player.h * 0.5;
      const rdx = pcx - sw.ax;
      const rdy = pcy - sw.ay;
      const dist = Math.hypot(rdx, rdy) || 0.001;
      if (dist >= sw.len) {
        const nx = rdx / dist;
        const ny = rdy / dist;
        const corr = dist - sw.len;
        player.x -= nx * corr;
        player.y -= ny * corr;
        const radialVel = player.vx * nx + player.vy * ny;
        if (radialVel > 0) {
          player.vx -= radialVel * nx;
          player.vy -= radialVel * ny;
        }
        player.vx *= Math.exp(-0.22 * dt);
        player.vy *= Math.exp(-0.22 * dt);
      }
      if (player.jumpBufTimer > 0) {
        runtime.swingLine = null;
        player.vy = Math.min(player.vy, PHYS.jumpVel * 0.86);
        player.airFromJump = true;
        player.jumpBufTimer = 0;
        player.jumpCutDone = false;
        player.scaleX = 0.86;
        player.scaleY = 1.16;
        SFX.playJump(false);
      }
    }
  } else if (player.inLiquid) {
    player.running = false;
    // Liquid physics: automatic buoyancy floats player cleanly to the top surface (viscous THICK sinks deeper & slower)
    const thick = player.inThickLiquid;
    const targetFloatY = surfaceY - (thick ? player.h * 0.06 : player.h * 0.24);
    const depthBelowSurface = player.y - targetFloatY;
    const nearSurface = depthBelowSurface <= (thick ? 6.5 : 5.5);

    // Active swimming check: walk cycle ONLY plays when actively swimming
    const activelySwimming = (moveDir !== 0) || keys.down || (keys.up && !nearSurface);
    player.swimming = activelySwimming;

    // Horizontal fluid swimming with gentle stroke surges
    const swimSpeedMult = thick ? 0.58 : 1.0;
    if (moveDir !== 0) {
      player.swimCycle += dt * (thick ? 5.0 : 7.2);
      const strokeSurge = 1 + 0.16 * Math.sin(player.swimCycle * 2);
      const targetVx = moveDir * PHYS.liquidMaxX * swimSpeedMult * strokeSurge;
      const accel = PHYS.liquidSwimAccelX * (thick ? 0.65 : 1.0) * dt;
      if (player.vx < targetVx) player.vx = Math.min(targetVx, player.vx + accel);
      else player.vx = Math.max(targetVx, player.vx - accel);
    } else {
      const drag = PHYS.liquidDragX * (thick ? 1.55 : 1.0) * dt;
      if (Math.abs(player.vx) <= drag) player.vx = 0;
      else player.vx -= Math.sign(player.vx) * drag;
    }

    // Vertical buoyancy, diving, upward swimming & clean breach-out leap (no bob-spring yank & no auto-pogo on hold)
    const pushingIntoBank = moveDir !== 0 && (() => {
      const sideTx = moveDir > 0
        ? Math.floor((player.x + player.w - padX + 2) / TILE)
        : Math.floor((player.x + padX - 2) / TILE);
      const bankTy = Math.floor((surfaceY + 4) / TILE);
      return (isFullSolidAt(world, sideTx, bankTy) || isOneWaySupportAt(world, sideTx, bankTy))
        && !isFullSolidAt(world, sideTx, bankTy - 1);
    })();
    const wantsBreach = nearSurface && player.liquidExitCd <= 0 && (
      player.jumpBufTimer > 0 || (keys.up && pushingIntoBank)
    );

    if (player.liquidExitCd > 0 && player.vy < 0 && !keys.down) {
      // Mid-breach leap clearing the top water tile: let upward arc carry cleanly without bob-spring drag
      player.vy = Math.min(PHYS.maxFall, player.vy + PHYS.gravity * 0.55 * dt);
    } else if (keys.down) {
      player.swimCycle += dt * (thick ? 4.8 : 6.5);
      player.vy += (PHYS.liquidDiveSpeed * swimSpeedMult - player.vy) * (1 - Math.exp(-5.5 * dt));
    } else if (wantsBreach) {
      // Single deliberate leap out of the water surface (or smooth bank climb-out)
      player.vy = PHYS.liquidExitHop * (thick ? 0.78 : 1.0);
      player.airFromJump = true;
      player.jumpBufTimer = 0;
      player.jumpCutDone = true;
      player.liquidExitCd = 0.34;
      player.skipExitSplashTimer = 0.34;
      player.jumpTimer = 0.20;
      player.scaleX = 0.86;
      player.scaleY = 1.18;
      spawnLiquidSplash(player.x + player.w * 0.5, surfaceY + 2, true, 0.88, 'surface', activeLiquidCols);
      emitWorldEvent('mp:action', { kind: 'splash', x: Math.round(player.x + player.w * 0.5), y: Math.round(surfaceY + 2), exiting: true, impact: 0.88, mode: 'surface' });
      SFX.playLiquidJump();
    } else if (keys.up && !nearSurface) {
      player.swimCycle += dt * (thick ? 5.2 : 7.6);
      player.vy = Math.max(PHYS.liquidSwimVel * swimSpeedMult, player.vy - PHYS.liquidSwimAccel * (thick ? 0.62 : 1.0) * dt);
    } else {
      // Slow, gentle automatic float-to-top buoyancy + calm bobbing at the waterline
      const floatSpeed = PHYS.liquidFloatSpeed * (thick ? 0.55 : 1.0);
      if (depthBelowSurface > 1.5) {
        if (player.vy > floatSpeed) {
          player.vy = Math.max(floatSpeed, player.vy - PHYS.liquidBuoyancy * (thick ? 0.55 : 1.0) * dt);
        } else {
          // Smooth water drag decelerating fast upward entry down to calm float speed
          player.vy += (floatSpeed - player.vy) * (1 - Math.exp(-4.5 * dt));
        }
      } else {
        const bobTarget = targetFloatY + Math.sin(state.simTime * (thick ? 1.8 : 2.6)) * (thick ? 0.7 : 1.15);
        const springVy = (bobTarget - player.y) * (thick ? 3.8 : 5.5);
        player.vy += (springVy - player.vy) * (1 - Math.exp(-6.0 * dt));
      }
    }

    // Smooth swimming body tilt
    let targetTilt = 0;
    if (activelySwimming) {
      if (keys.down) targetTilt = player.facing * 0.24;
      else if (keys.up && !nearSurface) targetTilt = -player.facing * 0.14;
      else if (moveDir !== 0) targetTilt = moveDir * 0.16;
    }
    player.swimTilt += (targetTilt - player.swimTilt) * (1 - Math.exp(-8 * dt));

    // Swimming sound strokes, underwater air bubbles & surface wake ripples
    if (activelySwimming) {
      player.swimSoundTimer -= dt;
      if (player.swimSoundTimer <= 0) {
        SFX.playSwimStroke(Boolean(keys.up && !nearSurface));
        player.swimSoundTimer = 0.34;
      }
      player.swimBubbleTimer -= dt;
      if (player.swimBubbleTimer <= 0) {
        player.swimBubbleTimer = 0.16 + Math.random() * 0.14;
        spawnWaterBubble(
          player.x + player.w * 0.5 - player.facing * 5,
          player.y + player.h * 0.55,
          -player.vx * 0.22,
          -22,
          0.72,
          activeLiquidCols
        );
        if (nearSurface && Math.abs(player.vx) > 20) {
          if (worldFX.waterRipples.length >= 16) worldFX.waterRipples.shift();
          worldFX.waterRipples.push({
            x: player.x + player.w * 0.5 - player.facing * 4,
            y: surfaceY + 1.5,
            timer: 0,
            maxTimer: 0.32,
            maxRx: 8.5,
            crownH: 0,
            color: activeLiquidCols ? activeLiquidCols.main : '#b2e1fa',
            waveColor: activeLiquidCols ? activeLiquidCols.light : '#e4f7ff',
            crownColor: activeLiquidCols ? activeLiquidCols.bright : '#d6f2ff'
          });
        }
      }
    } else {
      player.swimSoundTimer = 0;
      if (!nearSurface) {
        player.diveBubbleTimer -= dt;
        if (player.diveBubbleTimer <= 0) {
          player.diveBubbleTimer = 0.36 + Math.random() * 0.3;
          spawnWaterBubble(player.x + player.w * 0.5, player.y + 4, 0, -24, 0.72, activeLiquidCols);
        }
      }
    }
  } else if (player.onWalkableBack) {
    player.swimming = false;
    player.swimTilt += (0 - player.swimTilt) * (1 - Math.exp(-12 * dt));
    player.coyoteTimer = PHYS.coyoteMax;
    player.jumpCutDone = false;

    let hasWalkableAbove = false;
    let hasWalkableBelow = false;
    for (let tx = pLeft; tx <= pRight; tx++) {
      if (isWalkableBackAt(world, tx, footWalkTy - 1)) hasWalkableAbove = true;
      if (isWalkableBackAt(world, tx, footWalkTy + 1)) hasWalkableBelow = true;
    }
    const distFromTileTop = (player.y + player.h - 2) - footWalkTy * TILE;
    const atTopRim = !hasWalkableAbove && distFromTileTop <= 3.0;
    const isSingleRowBridge = !hasWalkableAbove && !hasWalkableBelow;

    const wantRun = Boolean(keys.run && !player.sitting && !player.laying);
    const maxSpd = (runtime.mount && runtime.mount.subType === 'GROUND')
      ? (wantRun ? PHYS.runMax * 1.18 : PHYS.walkMax * 1.48)
      : (wantRun ? PHYS.runMax : PHYS.walkMax);

    // Allow a crisp normal jump when tapping W on a single-row walkable bridge or right at the northern rim
    if (player.jumpBufTimer > 0 && !player.sitting && (isSingleRowBridge || (!hasWalkableAbove && distFromTileTop <= 4.5))) {
      const isRunJump = Boolean(wantRun && Math.hypot(player.vx, player.vy) > PHYS.walkMax * 0.95);
      player.vy = isRunJump ? (PHYS.jumpVel * PHYS.runJumpBoost) : PHYS.jumpVel;
      player.onWalkableBack = false;
      player.walkableJumpCd = 0.14;
      player.grounded = false;
      player.airFromJump = true;
      player.coyoteTimer = 0;
      player.jumpBufTimer = 0;
      player.jumpCutDone = false;
      player.jumpTimer = 0.16;
      player.scaleX = 0.86;
      player.scaleY = 1.16;
      if (!canMotionContinueOnMove()) stopActiveMotion(true);
      spawnRunDust(player.x + player.w * 0.5, player.y + player.h, player.facing, player.surfaceSound, true, player.surfaceColor);
      emitThingGust(world, player.x + player.w * 0.5, player.y + player.h, 0.78, 'jump');
      SFX.playJump(false, player.surfaceSound);
      notifyPixoEvent('jump');
      emitWorldEvent('player:jump', {
        x: player.x,
        y: player.y,
        facing: player.facing,
        surfaceSound: player.surfaceSound,
        color: player.surfaceColor,
        coyote: false
      });
    } else {
      player.jumpBufTimer = 0;
      let vDir = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
      if (vDir < 0 && atTopRim) vDir = 0;

      const invDiag = (moveDir !== 0 && vDir !== 0) ? Math.SQRT1_2 : 1;
      const accel = wantRun ? PHYS.runAccel : PHYS.groundAccel;
      const decel = PHYS.groundDecel;

      if (moveDir !== 0 && !player.sitting) {
        notifyPixoEvent('walk');
        const targetVx = moveDir * maxSpd * invDiag;
        const step = accel * dt;
        if (player.vx < targetVx) player.vx = Math.min(targetVx, player.vx + step);
        else player.vx = Math.max(targetVx, player.vx - step);
      } else {
        const step = decel * dt;
        if (Math.abs(player.vx) <= step) player.vx = 0;
        else player.vx -= Math.sign(player.vx) * step;
      }

      if (vDir !== 0 && !player.sitting) {
        notifyPixoEvent('walk');
        const targetVy = vDir * maxSpd * invDiag;
        const step = accel * dt;
        if (player.vy < targetVy) player.vy = Math.min(targetVy, player.vy + step);
        else player.vy = Math.max(targetVy, player.vy - step);
      } else {
        const step = decel * dt;
        if (Math.abs(player.vy) <= step) player.vy = 0;
        else player.vy -= Math.sign(player.vy) * step;
      }

      const walkSpd = Math.hypot(player.vx, player.vy);
      player.running = Boolean(
        !player.dead &&
        !player.sitting &&
        !player.laying &&
        ((wantRun && (moveDir !== 0 || vDir !== 0) && walkSpd > 42) || walkSpd > PHYS.walkMax + 16)
      );
    }
  } else if (player.climbing) {
    player.swimming = false;
    player.running = false;
    player.swimTilt = 0;
    const vDir = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
    player.vx = moveDir * PHYS.climbSpeed * 0.85;
    player.vy = vDir * PHYS.climbSpeed;
    player.jumpBufTimer = 0;
    if (vDir !== 0 || moveDir !== 0) {
      player.climbAnimAcc += dt * 6;
      player.climbSoundTimer -= dt;
      if (player.climbSoundTimer <= 0) {
        SFX.playClimbStep();
        player.climbSoundTimer = 0.24;
      }
    }
  } else {
    player.swimming = false;
    player.swimTilt += (0 - player.swimTilt) * (1 - Math.exp(-12 * dt));

    // Ground / Air horizontal motion (with Shift sprint, MOUNTABLE boost, SLIDEY ice friction & STICKY drag)
    const stickySlow = player.onSticky ? 0.40 : 1.0;
    const wantRun = Boolean(keys.run && !player.onSticky && !player.sitting && !player.laying);
    const baseMaxSpd = (runtime.mount && runtime.mount.subType === 'GROUND')
      ? (wantRun ? PHYS.runMax * 1.18 : PHYS.walkMax * 1.48)
      : (wantRun ? PHYS.runMax : PHYS.walkMax);
    const maxSpd = baseMaxSpd * stickySlow;
    const accel = player.grounded
      ? (player.onSlip ? PHYS.slipAccel : (player.onSticky ? PHYS.groundAccel * 0.55 : (wantRun ? PHYS.runAccel : PHYS.groundAccel)))
      : PHYS.airAccel;
    const decel = player.grounded
      ? (player.onSlip ? PHYS.slipDecel : (player.onSticky ? PHYS.groundDecel * 1.35 : PHYS.groundDecel))
      : PHYS.airDecel;

    if (moveDir !== 0 && !player.sitting) {
      notifyPixoEvent('walk');
      const targetVx = moveDir * maxSpd;
      const pushingWithExcess = Math.sign(player.vx) === moveDir && Math.abs(player.vx) > maxSpd;
      if (pushingWithExcess && (!player.grounded || player.onSlip)) {
        // Preserve parkour launch momentum (ice, conveyors, slopes, springs) when holding forward!
        const excessDrag = (player.grounded ? (PHYS.slipDecel * 0.45) : 32) * dt;
        const nextMag = Math.max(maxSpd, Math.abs(player.vx) - excessDrag);
        player.vx = moveDir * nextMag;
      } else {
        const step = accel * dt;
        if (player.vx < targetVx) player.vx = Math.min(targetVx, player.vx + step);
        else player.vx = Math.max(targetVx, player.vx - step);
      }
    } else {
      const step = decel * dt;
      if (Math.abs(player.vx) <= step) player.vx = 0;
      else player.vx -= Math.sign(player.vx) * step;
    }

    player.running = Boolean(
      !player.dead &&
      !player.inLiquid &&
      !player.climbing &&
      !player.sitting &&
      !player.laying &&
      !player.onSticky &&
      ((wantRun && moveDir !== 0 && Math.abs(player.vx) > 42) || Math.abs(player.vx) > PHYS.walkMax + 16)
    );

    // S/Down: drop through ONE-WAY platforms OR settle onto a SITTABLE / LAYABLE object (never sit on plain ground!)
    if (keys.down && player.grounded) {
      const footTy = Math.floor((player.y + player.h + 1) / TILE);
      const standingOneWay = isOneWaySupportAt(world, pLeft, footTy) || isOneWaySupportAt(world, pRight, footTy);
      const standingSolid = isFullSolidAt(world, pLeft, footTy) || isFullSolidAt(world, pRight, footTy);
      if (standingOneWay && !standingSolid) {
        runtime.dropThruTimer = 0.22;
        player.grounded = false;
        player.coyoteTimer = 0;
        player.y += 2;
      } else if (moveDir === 0 && runtime.seatCd <= 0 && !runtime.seatNeedsDownRelease && Math.abs(player.vx) < 35) {
        const seat = findNearbySeat(world);
        if (seat) {
          engageSeat(seat);
          return;
        }
      }
    }
    player.sitting = false;
    player.laying = false;
    player.sleepZTimer = 0;

    // Coyote time & buffered jump (STICKY surfaces slow movement & block jumping while touching)
    if (player.grounded && !player.onSticky) {
      player.coyoteTimer = PHYS.coyoteMax;
      player.jumpCutDone = false;
    } else if (player.onSticky) {
      player.coyoteTimer = 0;
    }

    const touchStickyLeft = !player.grounded && getMainTileInfo(world, Math.floor((player.x + padX - 1) / TILE), centerTy)?.subType === 'STICKY';
    const touchStickyRight = !player.grounded && getMainTileInfo(world, Math.floor((player.x + player.w - padX + 1) / TILE), centerTy)?.subType === 'STICKY';

    if (player.jumpBufTimer > 0) {
      if (player.onSticky || touchStickyLeft || touchStickyRight) {
        // Sticky blocks hold onto the player and prevent jumping until they step away
        player.jumpBufTimer = 0;
        player.scaleX = 1.12;
        player.scaleY = 0.88;
      } else if (player.coyoteTimer > 0) {
        const wasCoyote = !player.grounded;
        const isRunJump = Boolean(player.running && Math.abs(player.vx) > PHYS.walkMax * 0.95);
        player.vy = isRunJump ? (PHYS.jumpVel * PHYS.runJumpBoost) : PHYS.jumpVel;
        player.grounded = false;
        player.airFromJump = true;
        player.sitting = false;
        player.laying = false;
        player.sleepZTimer = 0;
        player.coyoteTimer = 0;
        player.jumpBufTimer = 0;
        player.jumpCutDone = false;
        player.jumpTimer = 0.16;
        player.scaleX = wasCoyote ? 0.84 : 0.86;
        player.scaleY = wasCoyote ? 1.18 : 1.16;
        if (!canMotionContinueOnMove()) stopActiveMotion(true);
        spawnRunDust(player.x + player.w * 0.5, player.y + player.h, player.facing, player.surfaceSound, true, player.surfaceColor);
        emitThingGust(world, player.x + player.w * 0.5, player.y + player.h, 0.78, 'jump');
        SFX.playJump(false, player.surfaceSound);
        notifyPixoEvent('jump');
        emitWorldEvent('player:jump', {
          x: player.x,
          y: player.y,
          facing: player.facing,
          surfaceSound: player.surfaceSound,
          color: player.surfaceColor,
          coyote: wasCoyote
        });
      }
    }

    // Post-contact grace window: pressing/holding Up right after bouncing on a BOUNCY block boosts you higher!
    if (player.bounceBoostTimer > 0) {
      player.bounceBoostTimer = Math.max(0, player.bounceBoostTimer - dt);
      if (keys.up && player.vy < 0 && player.bounceBoostVecY < 0) {
        player.vy += player.bounceBoostVecY;
        player.bounceBoostTimer = 0;
        player.bounceBoostVecY = 0;
        player.scaleX = 0.78;
        player.scaleY = 1.28;
        SFX.playBounceLift();
        spawnBurstParticles(player.x + player.w * 0.5, player.y + player.h, '#ffd48c', 5, 62, '#ffffff');
      } else if (player.bounceBoostTimer <= 0 || player.vy >= 0) {
        player.bounceBoostTimer = 0;
        player.bounceBoostVecY = 0;
      }
    }

    // Variable jump height cut on early release (never cut an active upward PUSHING gust)
    if (!keys.up && player.vy < -60 && !player.jumpCutDone && !(pushCount > 0 && pushSumY < -0.1)) {
      player.vy *= PHYS.jumpCutFactor;
      player.jumpCutDone = true;
    }

    // Gravity (world-owned gravityScale, subtle jump-apex hang-time control, slowed slide on STICKY walls, ZERO-G float)
    const gScale = sanitizeWorldGravity(world && world.gravityScale);
    state.gravityScale = gScale;
    if (gScale <= 0.01) {
      const vDir = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
      if (vDir !== 0) {
        player.vy += (vDir * 118 - player.vy) * (1 - Math.exp(-5 * dt));
      } else {
        player.vy *= Math.exp(-1.4 * dt);
      }
      player.fallTimer = 0;
    } else {
      const baseGrav = PHYS.gravity * gScale;
      const nearApex = !player.grounded && keys.up && Math.abs(player.vy) < PHYS.apexVyThreshold;
      const apexMult = nearApex ? PHYS.apexGravityMult : 1.0;
      const grav = (touchStickyLeft || touchStickyRight) && player.vy > 0
        ? baseGrav * 0.20
        : baseGrav * apexMult;
      player.vy = Math.min(PHYS.maxFall * Math.max(1, Math.sqrt(gScale)), player.vy + grav * dt);
    }
  }

  // Smooth, steady PUSHING wind current (firm enough to carry/resist without flinging the character)
  if (pushCount > 0) {
    const pLen = Math.hypot(pushSumX, pushSumY) || 1;
    const wx = pushSumX / pLen;
    const wy = pushSumY / pLen;
    player.sitting = false;
    player.laying = false;
    player.climbing = false;
    player.onWalkableBack = false;

    if (Math.abs(wx) > 0.15) {
      const dirX = Math.sign(wx);
      const targetSpdX = (moveDir === dirX ? 145 : (moveDir === -dirX ? 40 : 95)) * wx;
      const stepX = 620 * dt;
      if (dirX > 0) {
        if (player.vx < targetSpdX) player.vx = Math.min(targetSpdX, player.vx + stepX);
        else player.vx = Math.max(targetSpdX, player.vx - 320 * dt);
      } else {
        if (player.vx > targetSpdX) player.vx = Math.max(targetSpdX, player.vx - stepX);
        else player.vx = Math.min(targetSpdX, player.vx + 320 * dt);
      }
    }

    if (Math.abs(wy) > 0.15) {
      const dirY = Math.sign(wy);
      if (dirY < 0) {
        player.grounded = false;
        player.coyoteTimer = 0;
        player.fallTimer = 0;
        const targetSpdY = (keys.up ? -138 : (keys.down ? -55 : -112)) * Math.abs(wy);
        const stepY = 980 * dt;
        if (player.vy > targetSpdY) player.vy = Math.max(targetSpdY, player.vy - stepY);
        else player.vy = Math.min(targetSpdY, player.vy + 320 * dt);
      } else {
        player.jumpBufTimer = 0;
        player.coyoteTimer = 0;
        const targetSpdY = (keys.up ? 105 : 145) * Math.abs(wy);
        const stepY = 720 * dt;
        if (player.vy < targetSpdY) player.vy = Math.min(targetSpdY, player.vy + stepY);
        else player.vy = Math.max(targetSpdY, player.vy - 320 * dt);
      }
    }

    if (Math.random() < dt * 14) {
      spawnParticle(
        player.x + Math.random() * player.w,
        player.y + Math.random() * player.h,
        wx * (75 + Math.random() * 35) + (Math.random() - 0.5) * 14,
        wy * (75 + Math.random() * 35) + (Math.random() - 0.5) * 14,
        0.22 + Math.random() * 0.14,
        pushColor,
        1.5,
        0,
        { noDrag: true }
      );
    }
  }

  // Apply horizontal movement with tightened symmetric collider, directional one-way walls, full 3-face slopes & jump ledge-lip forgiveness
  const prevLeft = player.x + padX;
  const prevRight = player.x + player.w - padX;
  player.x += player.vx * dt;
  const hTop = Math.floor((player.y + padTop + 1) / TILE);
  // Use a tight 0.05px bottom epsilon so flat floors never snag while walking straight into a 1-tile gap always drops cleanly!
  const hBot = Math.floor((player.y + player.h - 0.05) / TILE);
  const getSlopeNormal = info => {
    const baseNx = isUpLeftSlopeSubType(info.subType) ? 1 : -1;
    return transformOrientVec(baseNx, -1, info.orient || 0);
  };
  const isAscendingSlopeInto = (hitTx, hitTy, dir) => {
    if (isFullSolidAt(world, hitTx, hitTy - 1)) return false;
    const aboveInfo = getMainTileInfo(world, hitTx, hitTy - 1);
    if (aboveInfo && aboveInfo.type === 'SLOPE' && getSlopeNormal(aboveInfo).y > 0) return false;
    const adjInfo = getMainTileInfo(world, hitTx - dir, hitTy);
    if (!adjInfo || adjInfo.type !== 'SLOPE') return false;
    const sn = getSlopeNormal(adjInfo);
    if (!(sn.y < 0 && Math.sign(sn.x) === -dir)) return false;
    // Only step cleanly over the top corner of hitTx when feet are actually near the ramp's top lip
    return (player.y + player.h) <= hitTy * TILE + 6.5;
  };
  const tryLedgeStepUp = (hitTx, hitTy) => {
    // Only offer ledge-lip step-up during an actual jump/launch — walking straight off a ledge into a 1-tile gap must drop!
    if (!player.airFromJump) return false;
    const ledgeY = hitTy * TILE;
    const footDepth = (player.y + player.h) - ledgeY;
    if (footDepth <= 0 || footDepth > PHYS.ledgeStepMax) return false;
    if (player.vy < -45 || player.vy > 95) return false;
    if (isFullSolidAt(world, hitTx, hitTy - 1)) return false;
    const hitInfo = getMainTileInfo(world, hitTx, hitTy);
    if (hitInfo && (hitInfo.type === 'HARMFUL' || hitInfo.type === 'BOUNCY' || (hitInfo.type === 'SOLID' && hitInfo.subType === 'STICKY'))) {
      return false;
    }
    // Confirm the popped-up head won't clip into a ceiling solid
    const nextTop = ledgeY - player.h + padTop;
    const nextHeadTy = Math.floor(nextTop / TILE);
    const nLeft = Math.floor((player.x + padX + 0.5) / TILE);
    const nRight = Math.floor((player.x + player.w - padX - 0.501) / TILE);
    for (let tx = nLeft; tx <= nRight; tx++) {
      if (isFullSolidAt(world, tx, nextHeadTy)) return false;
    }
    player.y = ledgeY - player.h;
    if (player.vy >= 0) player.vy = 12;
    return true;
  };

  if (player.vx > 0) {
    const rTx = Math.floor((player.x + player.w - padX - 0.001) / TILE);
    for (let ty = hTop; ty <= hBot; ty++) {
      const solid = isFullSolidAt(world, rTx, ty);
      const oneWayWall = !solid && isOneWayWallLeftAt(world, rTx, ty) && prevRight <= rTx * TILE + 3.5;
      if (solid || oneWayWall) {
        if (solid && ty === hBot && isAscendingSlopeInto(rTx, ty, 1)) {
          continue;
        }
        if (solid && ty === hBot && tryLedgeStepUp(rTx, ty)) {
          break;
        }
        player.x = rTx * TILE - (player.w - padX);
        player.vx = 0;
        if (solid) {
          const hitInfo = getMainTileInfo(world, rTx, ty);
          if (hitInfo && hitInfo.type === 'BOUNCY') {
            triggerBouncyContact(hitInfo, rTx, ty, 'left');
          } else if (hitInfo && hitInfo.type === 'HARMFUL') {
            if (applyHarmfulContact(hitInfo, rTx * TILE + TILE * 0.5)) return;
          }
        }
        break;
      }
      const rTileInfo = !solid ? getMainTileInfo(world, rTx, ty) : null;
      if (rTileInfo && rTileInfo.type === 'SLOPE') {
        const sn = getSlopeNormal(rTileInfo);
        const sx0 = rTx * TILE;
        const sy0 = ty * TILE;
        if (sn.x > 0) {
          // Solid vertical LEFT face of a `\` floor slope or upside-down `/` ceiling slope
          if (ty === hBot && isAscendingSlopeInto(rTx, ty, 1)) {
            continue;
          }
          if (ty === hBot && sn.y > 0 && tryLedgeStepUp(rTx, ty)) {
            break;
          }
          const hitsVerticalFace = prevRight <= sx0 + 4.5;
          if (hitsVerticalFace && (player.y + player.h) > sy0 + 0.5 && (player.y + padTop) < sy0 + TILE - 0.5) {
            player.x = sx0 - (player.w - padX);
            player.vx = 0;
            break;
          }
        } else if (sn.y > 0) {
          // Diagonal underside of an upside-down `\` ceiling slope (solid top-right triangle: ly <= lx)
          const ay0 = player.y + padTop;
          const ax1 = player.x + player.w - padX;
          if (ay0 < sy0 + TILE - 0.25 && (player.y + player.h) > sy0 + 0.25) {
            const ly = clamp(ay0 - sy0, 0, TILE);
            const diagX = sx0 + ly;
            if (ax1 > diagX) {
              player.x = diagX - (player.w - padX);
              player.vx = 0;
              break;
            }
          }
        }
      }
      const rPushVec = !solid ? getActivePushWindVec(rTileInfo) : null;
      if (rPushVec && rPushVec.x < -0.35 && prevRight <= rTx * TILE + 5) {
        player.x = rTx * TILE - (player.w - padX);
        player.vx = Math.min(player.vx, rPushVec.x * 40);
        spawnParticle(rTx * TILE, player.y + player.h * 0.5, -72, (Math.random() - 0.5) * 26, 0.2, '#e2f4ff', 1.4, 0, { noDrag: true });
        break;
      }
    }
  } else if (player.vx < 0) {
    const lTx = Math.floor((player.x + padX) / TILE);
    for (let ty = hTop; ty <= hBot; ty++) {
      const solid = isFullSolidAt(world, lTx, ty);
      const oneWayWall = !solid && isOneWayWallRightAt(world, lTx, ty) && prevLeft >= (lTx + 1) * TILE - 3.5;
      if (solid || oneWayWall) {
        if (solid && ty === hBot && isAscendingSlopeInto(lTx, ty, -1)) {
          continue;
        }
        if (solid && ty === hBot && tryLedgeStepUp(lTx, ty)) {
          break;
        }
        player.x = (lTx + 1) * TILE - padX;
        player.vx = 0;
        if (solid) {
          const hitInfo = getMainTileInfo(world, lTx, ty);
          if (hitInfo && hitInfo.type === 'BOUNCY') {
            triggerBouncyContact(hitInfo, lTx, ty, 'right');
          } else if (hitInfo && hitInfo.type === 'HARMFUL') {
            if (applyHarmfulContact(hitInfo, lTx * TILE + TILE * 0.5)) return;
          }
        }
        break;
      }
      const lTileInfo = !solid ? getMainTileInfo(world, lTx, ty) : null;
      if (lTileInfo && lTileInfo.type === 'SLOPE') {
        const sn = getSlopeNormal(lTileInfo);
        const sx0 = lTx * TILE;
        const sx1 = sx0 + TILE;
        const sy0 = ty * TILE;
        if (sn.x < 0) {
          // Solid vertical RIGHT face of a `/` floor slope or upside-down `\` ceiling slope
          if (ty === hBot && isAscendingSlopeInto(lTx, ty, -1)) {
            continue;
          }
          if (ty === hBot && sn.y > 0 && tryLedgeStepUp(lTx, ty)) {
            break;
          }
          const hitsVerticalFace = prevLeft >= sx1 - 4.5;
          if (hitsVerticalFace && (player.y + player.h) > sy0 + 0.5 && (player.y + padTop) < sy0 + TILE - 0.5) {
            player.x = sx1 - padX;
            player.vx = 0;
            break;
          }
        } else if (sn.y > 0) {
          // Diagonal underside of an upside-down `/` ceiling slope (solid top-left triangle: lx + ly <= TILE)
          const ay0 = player.y + padTop;
          const ax0 = player.x + padX;
          if (ay0 < sy0 + TILE - 0.25 && (player.y + player.h) > sy0 + 0.25) {
            const ly = clamp(ay0 - sy0, 0, TILE);
            const diagX = sx0 + (TILE - ly);
            if (ax0 < diagX) {
              player.x = diagX - padX;
              player.vx = 0;
              break;
            }
          }
        }
      }
      const lPushVec = !solid ? getActivePushWindVec(lTileInfo) : null;
      if (lPushVec && lPushVec.x > 0.35 && prevLeft >= (lTx + 1) * TILE - 5) {
        player.x = (lTx + 1) * TILE - padX;
        player.vx = Math.max(player.vx, lPushVec.x * 40);
        spawnParticle((lTx + 1) * TILE, player.y + player.h * 0.5, 72, (Math.random() - 0.5) * 26, 0.2, '#e2f4ff', 1.4, 0, { noDrag: true });
        break;
      }
    }
  }

  // Apply vertical movement with symmetric foot/head probes & forgiving overhead corner correction
  const wasGrounded = player.grounded;
  const preImpactVy = player.vy;
  const prevTop = player.y + padTop;
  const prevBottom = player.y + player.h;
  player.y += player.vy * dt;
  player.grounded = false;
  player.onSlip = false;
  player.onSticky = false;

  let vLeft = Math.floor((player.x + padX + 0.5) / TILE);
  let vRight = Math.floor((player.x + player.w - padX - 0.501) / TILE);

  if (player.vy >= 0) {
    const footTy = Math.floor((player.y + player.h - 0.001) / TILE);
    const centerFootTx = Math.floor((player.x + player.w * 0.5) / TILE);
    const centerFootInfo = getMainTileInfo(world, centerFootTx, footTy);
    const onRampCenter = Boolean(centerFootInfo && centerFootInfo.type === 'SLOPE' && getSlopeNormal(centerFootInfo).y < 0);
    let landedTileInfo = null;
    let bouncyHit = null;
    let conveyorHit = null;
    for (let tx = vLeft; tx <= vRight; tx++) {
      if (onRampCenter && tx !== centerFootTx && (player.y + player.h) > footTy * TILE + 1.5) {
        // Let the walkable slope smoothly carry the player up to the adjacent flat top instead of popping early
        continue;
      }
      const tileInfoAtFoot = getMainTileInfo(world, tx, footTy);
      const slopeTopTol = onRampCenter ? 1.5 : 2.5;
      const solidSlopeTop = Boolean(
        tileInfoAtFoot &&
        tileInfoAtFoot.type === 'SLOPE' &&
        getSlopeNormal(tileInfoAtFoot).y > 0 &&
        prevBottom <= footTy * TILE + slopeTopTol
      );
      const solid = isFullSolidAt(world, tx, footTy) || solidSlopeTop;
      const oneWayTol = player.airFromJump ? 3.5 : 0.25;
      const oneWay = runtime.dropThruTimer <= 0 && !player.climbing && !(player.onWalkableBack && keys.down) && isOneWaySupportAt(world, tx, footTy) && prevBottom <= footTy * TILE + oneWayTol;
      if (solid || oneWay) {
        if (!player.grounded) {
          player.y = footTy * TILE - player.h;
          player.vy = 0;
          player.grounded = true;
          player.airFromJump = false;
        }
        const tileInfo = getMainTileInfo(world, tx, footTy);
        if (!landedTileInfo || tx === centerFootTx) {
          landedTileInfo = tileInfo;
        }
        if (tileInfo && tileInfo.type === 'SLIDEY') player.onSlip = true;
        if (tileInfo && tileInfo.type === 'SOLID' && tileInfo.subType === 'STICKY') player.onSticky = true;
        if (tileInfo && tileInfo.type === 'CRUMBLING') {
          triggerCrumblingStep(world, tx, footTy, tileInfo, wasGrounded, preImpactVy);
        }
        if (!bouncyHit && tileInfo && tileInfo.type === 'BOUNCY') {
          bouncyHit = { info: tileInfo, tx };
        }
        if (!conveyorHit && tileInfo && tileInfo.type === 'PUSHING' && tileInfo.subType === 'CONVEYOR') {
          conveyorHit = tileInfo;
        }
        if (solid && tileInfo && tileInfo.type === 'HARMFUL') {
          if (applyHarmfulContact(tileInfo, tx * TILE + TILE * 0.5)) return;
        }
      } else if (player.vy > 0) {
        const dPushVec = getActivePushWindVec(getMainTileInfo(world, tx, footTy));
        if (dPushVec && dPushVec.y < -0.35 && prevBottom <= footTy * TILE + 6) {
          player.y = footTy * TILE - player.h;
          player.vy = Math.min(player.vy, dPushVec.y * 92);
          player.grounded = false;
          player.fallTimer = 0;
          spawnParticle(player.x + player.w * 0.5, footTy * TILE, (Math.random() - 0.5) * 26, -72, 0.2, '#e2f4ff', 1.4, 0, { noDrag: true });
          break;
        }
      }
    }
    if (player.grounded) {
      player.surfaceSound = resolveSurfaceSound(landedTileInfo);
      player.surfaceColor = getTileFxColors(landedTileInfo, '#8a94a8').main;
      if (bouncyHit) {
        triggerBouncyContact(bouncyHit.info, bouncyHit.tx, footTy, 'top');
      } else if (conveyorHit) {
        const cWired = runtime.wiredTargets.has(conveyorHit.key);
        if (!cWired || runtime.poweredTargets.has(conveyorHit.key)) {
          const cv = transformOrientVec(1, 0, conveyorHit.orient || 0);
          const beltVx = cv.x * 68;
          const nextBeltX = player.x + beltVx * dt;
          const probeX = cv.x > 0 ? (nextBeltX + player.w - padX - 0.001) : (nextBeltX + padX);
          const probeTx = Math.floor(probeX / TILE);
          const bTop = Math.floor((player.y + padTop + 1) / TILE);
          const bBot = Math.floor((player.y + player.h - 0.05) / TILE);
          let beltBlocked = false;
          for (let bty = bTop; bty <= bBot; bty++) {
            if (isFullSolidAt(world, probeTx, bty)) {
              beltBlocked = true;
              break;
            }
          }
          if (!beltBlocked) player.x = nextBeltX;
        }
      }
    }

    // Check MOVING platforms
    if (!player.grounded && runtime.moving.size > 0) {
      for (const m of runtime.moving.values()) {
        if (
          player.x + player.w - padX > m.x + 0.5 &&
          player.x + padX < m.x + TILE - 0.5 &&
          prevBottom <= m.prevY + 5 &&
          player.y + player.h >= m.y
        ) {
          player.y = m.y - player.h;
          player.x += m.dx;
          player.vy = 0;
          player.grounded = true;
          player.airFromJump = false;
          const mSp = getSpriteById(m.id);
          player.surfaceSound = resolveSurfaceSound(mSp ? { type: mSp.type, subType: mSp.subType, sp: mSp } : null);
          player.surfaceColor = getTileFxColors(mSp, '#8a94a8').main;
          break;
        }
      }
    }

    // Stand & ride on top of standable PHYSICS PROP bodies (crates, heavy metal, wheels, thrusters, vehicles!)
    if (!player.grounded && runtime.dynamics.size > 0) {
      for (const dyn of runtime.dynamics.values()) {
        if (dyn.exploded) continue;
        const dSpec = getPhysicsSpec(dyn.subType);
        if (!dSpec.standable) continue;
        if (
          player.x + player.w - padX > dyn.x + 0.5 &&
          player.x + padX < dyn.x + TILE - 0.5 &&
          prevBottom <= dyn.prevY + 6 &&
          player.y + player.h >= dyn.y
        ) {
          player.y = dyn.y - player.h;
          player.x += (dyn.x - dyn.prevX);
          player.vy = 0;
          player.grounded = true;
          player.airFromJump = false;
          const dSp = getSpriteById(dyn.id);
          player.surfaceSound = dSpec.isHeavy ? 'METAL' : 'WOOD';
          player.surfaceColor = getTileFxColors(dSp, '#8a94a8').main;
          break;
        }
      }
    }
  } else {
    const headTy = Math.floor((player.y + padTop) / TILE);
    // Overhead ceiling corner correction: if only one outer head corner clips a solid by <= cornerNudgeMax,
    // smoothly slide the player around the corner and preserve upward jump momentum!
    if (vLeft !== vRight) {
      const hitLeft = isFullSolidAt(world, vLeft, headTy);
      const hitRight = isFullSolidAt(world, vRight, headTy);
      const canShiftTo = nextX => {
        const chkTop = Math.floor((player.y + padTop + 1) / TILE);
        const chkBot = Math.floor((player.y + player.h - 1.5) / TILE);
        const cL = Math.floor((nextX + padX + 0.5) / TILE);
        const cR = Math.floor((nextX + player.w - padX - 0.501) / TILE);
        for (let ty = chkTop; ty <= chkBot; ty++) {
          if (isFullSolidAt(world, cL, ty) || isFullSolidAt(world, cR, ty)) return false;
        }
        return true;
      };
      if (hitLeft && !hitRight) {
        const overlap = (vLeft + 1) * TILE - (player.x + padX);
        if (overlap > 0 && overlap <= PHYS.cornerNudgeMax) {
          const nextX = (vLeft + 1) * TILE - padX;
          if (canShiftTo(nextX)) {
            player.x = nextX;
            vLeft = Math.floor((player.x + padX + 0.5) / TILE);
            vRight = Math.floor((player.x + player.w - padX - 0.501) / TILE);
          }
        }
      } else if (!hitLeft && hitRight) {
        const overlap = (player.x + player.w - padX) - (vRight * TILE);
        if (overlap > 0 && overlap <= PHYS.cornerNudgeMax) {
          const nextX = vRight * TILE - (player.w - padX);
          if (canShiftTo(nextX)) {
            player.x = nextX;
            vLeft = Math.floor((player.x + padX + 0.5) / TILE);
            vRight = Math.floor((player.x + player.w - padX - 0.501) / TILE);
          }
        }
      }
    }

    for (let tx = vLeft; tx <= vRight; tx++) {
      const headInfo = getMainTileInfo(world, tx, headTy);
      const solidSlopeBottom = Boolean(
        headInfo &&
        headInfo.type === 'SLOPE' &&
        getSlopeNormal(headInfo).y < 0 &&
        prevTop >= (headTy + 1) * TILE - 2.5
      );
      const solid = isFullSolidAt(world, tx, headTy) || solidSlopeBottom;
      const oneWayCeil = !solid && isOneWayCeilingAt(world, tx, headTy) && prevTop >= (headTy + 1) * TILE - 3.5;
      if (solid || oneWayCeil) {
        player.y = (headTy + 1) * TILE - padTop;
        player.vy = 0;
        if (solid && headInfo) {
          if (headInfo.type === 'BOUNCY') {
            triggerBouncyContact(headInfo, tx, headTy, 'bottom');
          } else if (headInfo.type === 'CRUMBLING' && headInfo.subType !== 'FLEXIBLE') {
            const upsideDown = transformOrientVec(0, -1, headInfo.orient || 0).y > 0;
            if ((headInfo.subType === 'INSTANT' || upsideDown) && !runtime.crumbling.has(headInfo.key)) {
              const cDur = headInfo.subType === 'INSTANT' ? 0.10 : 0.24;
              runtime.crumbling.set(headInfo.key, {
                state: 'shake',
                timer: cDur,
                duration: cDur,
                waitingClear: false
              });
              SFX.playCrumbleShake();
            }
          } else if (headInfo.type === 'HARMFUL') {
            if (applyHarmfulContact(headInfo, tx * TILE + TILE * 0.5)) return;
          }
        }
        break;
      }
      const uPushVec = !solid ? getActivePushWindVec(headInfo) : null;
      if (uPushVec && uPushVec.y > 0.35 && prevTop >= (headTy + 1) * TILE - 6) {
        player.y = (headTy + 1) * TILE - padTop;
        player.vy = Math.max(player.vy, uPushVec.y * 55);
        spawnParticle(player.x + player.w * 0.5, (headTy + 1) * TILE, (Math.random() - 0.5) * 26, 72, 0.2, '#e2f4ff', 1.4, 0, { noDrag: true });
        break;
      }
    }
  }

  // Stationary / continuous perimeter contact check for SOLID HARMFUL / SOLID DEADLY blocks on all 4 sides
  if (!player.dead) {
    const cLeft = Math.floor((player.x + padX + 0.5) / TILE);
    const cRight = Math.floor((player.x + player.w - padX - 0.501) / TILE);
    const cTop = Math.floor((player.y + padTop + 0.5) / TILE);
    const cBot = Math.floor((player.y + player.h - 2) / TILE);
    const edgeProbes = [
      [cLeft, Math.floor((player.y + player.h + 1) / TILE)],
      [cRight, Math.floor((player.y + player.h + 1) / TILE)],
      [cLeft, Math.floor((player.y + padTop - 1) / TILE)],
      [cRight, Math.floor((player.y + padTop - 1) / TILE)],
      [Math.floor((player.x + padX - 1) / TILE), cTop],
      [Math.floor((player.x + padX - 1) / TILE), cBot],
      [Math.floor((player.x + player.w - padX + 1) / TILE), cTop],
      [Math.floor((player.x + player.w - padX + 1) / TILE), cBot]
    ];
    for (let i = 0; i < edgeProbes.length; i++) {
      const [ptx, pty] = edgeProbes[i];
      if (!isFullSolidAt(world, ptx, pty)) continue;
      const pInfo = getMainTileInfo(world, ptx, pty);
      if (pInfo && pInfo.type === 'HARMFUL') {
        if (applyHarmfulContact(pInfo, ptx * TILE + TILE * 0.5)) return;
      }
    }
  }

  // 45-degree SLOPE & SLIDEY SLOPE diagonal collision (full-width AABB corner SAT for ramps + ceiling undersides)
  {
    const ax0 = player.x + padX;
    const ax1 = player.x + player.w - padX;
    const sLeftTx = Math.floor(ax0 / TILE);
    const sRightTx = Math.floor((ax1 - 0.001) / TILE);

    // 1. Walkable upright floor slopes (sn.y < 0)
    // Always prevent penetration (even while climbing or rising mid-jump), and snap smoothly when grounded/falling
    {
      const allowSnapDown = player.vy >= 0 && !player.climbing;
      const baseFootTy = Math.floor((player.y + player.h - 0.5) / TILE);
      let bestFloor = null;
      for (let sty = baseFootTy - 1; sty <= baseFootTy + 1; sty++) {
        for (let stx = sLeftTx; stx <= sRightTx; stx++) {
          const sInfo = getMainTileInfo(world, stx, sty);
          if (!sInfo || sInfo.type !== 'SLOPE') continue;
          const sn = getSlopeNormal(sInfo);
          if (sn.y >= 0) continue;
          const sx0 = stx * TILE;
          const sx1 = sx0 + TILE;
          const sy0 = sty * TILE;
          const sy1 = sy0 + TILE;
          if (ax1 <= sx0 + 0.01 || ax0 >= sx1 - 0.01) continue;
          // Never teleport upward onto a ramp if player came from strictly underneath it
          if (prevTop >= sy1 - 2.0 || prevBottom > sy1 + 6.5) continue;
          const px = sn.x < 0 ? ax1 : ax0;
          const localX = clamp(px - sx0, 0, TILE);
          const surfY = sy0 + (sn.x > 0 ? localX : (TILE - localX));
          const curBottom = player.y + player.h;
          const validContact = allowSnapDown
            ? (wasGrounded
              ? (curBottom >= surfY - 7.5 && curBottom <= sy1 + 5.5)
              : (prevBottom <= surfY + 5.5 && curBottom >= surfY - 1.0 && curBottom <= sy1 + 4.5))
            : (curBottom > surfY + 0.05 && curBottom <= sy1 + 4.5 && prevBottom <= sy1 + 4.5);
          if (!validContact) continue;
          const targetY = surfY - player.h;
          // Never pull downward into a flat solid floor the player is already standing on
          if (player.grounded && targetY > player.y + 0.05) continue;
          if (!bestFloor || targetY < bestFloor.targetY) {
            bestFloor = { targetY, info: sInfo, sn };
          }
        }
      }
      if (bestFloor) {
        // Verify lifting onto the ramp won't clip the player's head into a solid ceiling or ceiling slope
        let headBlocked = false;
        if (bestFloor.targetY < player.y - 0.05) {
          const nextAy0 = bestFloor.targetY + padTop;
          const nextHeadTy = Math.floor(nextAy0 / TILE);
          for (let tx = sLeftTx; tx <= sRightTx; tx++) {
            if (isFullSolidAt(world, tx, nextHeadTy)) {
              headBlocked = true;
              break;
            }
            const cInfo = getMainTileInfo(world, tx, nextHeadTy);
            if (cInfo && cInfo.type === 'SLOPE') {
              const csn = getSlopeNormal(cInfo);
              if (csn.y < 0 && prevTop >= (nextHeadTy + 1) * TILE - 2.5 && nextAy0 < (nextHeadTy + 1) * TILE - 0.5) {
                headBlocked = true;
                break;
              }
              if (csn.y > 0) {
                const cpx = csn.x < 0 ? ax1 : ax0;
                const clx = clamp(cpx - tx * TILE, 0, TILE);
                const cCeilY = nextHeadTy * TILE + (csn.x > 0 ? (TILE - clx) : clx);
                if (nextAy0 < cCeilY - 0.5) {
                  headBlocked = true;
                  break;
                }
              }
            }
          }
        }
        if (headBlocked) {
          player.x = prevLeft - padX;
          player.vx = 0;
        } else {
          player.y = bestFloor.targetY;
          if (allowSnapDown) {
            player.vy = 0;
            player.grounded = true;
            player.airFromJump = false;
            player.surfaceSound = resolveSurfaceSound(bestFloor.info);
            player.surfaceColor = getTileFxColors(bestFloor.info, '#8a94a8').main;
            if (isSlideySlopeSubType(bestFloor.info.subType)) {
              player.onSlip = true;
              player.vx = clamp(player.vx + Math.sign(bestFloor.sn.x) * 195 * dt, -PHYS.walkMax * 1.45, PHYS.walkMax * 1.45);
            }
          } else if (player.climbing && player.vy > 0) {
            player.vy = 0;
            player.grounded = true;
          }
        }
      }
    }

    // 2. Ceiling / upside-down slope undersides (sn.y > 0): push cleanly out along diagonal (never clip through floor or wedge!)
    {
      const cAx0 = player.x + padX;
      const cAx1 = player.x + player.w - padX;
      const cLeftTx = Math.floor(cAx0 / TILE);
      const cRightTx = Math.floor((cAx1 - 0.001) / TILE);
      const cTopTy = Math.floor((player.y + padTop) / TILE);
      const cBotTy = Math.floor((player.y + player.h - 0.5) / TILE);
      for (let cty = cTopTy; cty <= cBotTy; cty++) {
        for (let ctx = cLeftTx; ctx <= cRightTx; ctx++) {
          const cInfo = getMainTileInfo(world, ctx, cty);
          if (!cInfo || cInfo.type !== 'SLOPE') continue;
          const hsn = getSlopeNormal(cInfo);
          if (hsn.y <= 0) continue;
          const cx0 = ctx * TILE;
          const cx1 = cx0 + TILE;
          const cy0 = cty * TILE;
          const curAx0 = player.x + padX;
          const curAx1 = player.x + player.w - padX;
          if (curAx1 <= cx0 + 0.01 || curAx0 >= cx1 - 0.01) continue;
          // Skip if standing cleanly on top of this ceiling slope's flat top face
          if (prevBottom <= cy0 + 1.5 && (player.y + player.h) <= cy0 + 1.5) continue;
          const px = hsn.x < 0 ? curAx1 : curAx0;
          const localX = clamp(px - cx0, 0, TILE);
          const ceilY = cy0 + (hsn.x > 0 ? (TILE - localX) : localX);
          const curAy0 = player.y + padTop;
          if (curAy0 < ceilY - 0.05 && (player.y + player.h) > cy0 + 0.5) {
            const pushDown = ceilY - curAy0;
            // Check whether pushing vertically down would shove feet into a solid floor below
            let floorBlocked = player.grounded;
            if (!floorBlocked) {
              const nextFootTy = Math.floor((player.y + pushDown + player.h - 0.2) / TILE);
              for (let ftx = cLeftTx; ftx <= cRightTx; ftx++) {
                if (isFullSolidAt(world, ftx, nextFootTy)) {
                  floorBlocked = true;
                  break;
                }
              }
            }
            if (floorBlocked) {
              // Push horizontally cleanly along outward diagonal side (stops walking through ceiling slopes!)
              player.x += Math.sign(hsn.x) * pushDown;
              if (Math.sign(player.vx) === -Math.sign(hsn.x)) player.vx = 0;
            } else {
              player.y = ceilY - padTop;
              if (player.vy < 0) {
                player.vx += Math.sign(hsn.x) * Math.min(85, Math.abs(player.vy) * 0.28);
                player.vy = 0;
              }
            }
          }
        }
      }
    }
  }

  // Landing impact foley, dust & squash (layer deeper air-settle puff when dropping from considerable height)
  if (!wasGrounded && player.grounded && !player.inLiquid && !player.climbing && preImpactVy > 65) {
    const imp = clamp((preImpactVy - 55) / 210, 0.2, 1.0);
    const landedFallDist = player.fallDist || 0;
    const fallDepthNorm = clamp((landedFallDist - 4.5 * TILE) / (15.5 * TILE), 0, 1);
    player.landTimer = 0.12;
    player.scaleX = 1 + imp * 0.18 + fallDepthNorm * 0.06;
    player.scaleY = 1 - imp * 0.16 - fallDepthNorm * 0.05;
    spawnLandingDust(player.x + player.w * 0.5, player.y + player.h, Math.min(1, imp + fallDepthNorm * 0.25), player.surfaceSound, player.surfaceColor);
    emitThingGust(world, player.x + player.w * 0.5, player.y + player.h, Math.min(1, imp + fallDepthNorm * 0.25), 'land');
    SFX.playLand(imp, player.surfaceSound, fallDepthNorm);
  }

  // Running dust & material-aware footsteps (brisker cadence when sprinting; works on WALKABLE floors in all 4 directions!)
  const onWalkSurface = player.grounded || player.onWalkableBack;
  const surfaceMoveSpd = player.onWalkableBack ? Math.hypot(player.vx, player.vy) : Math.abs(player.vx);
  if (onWalkSurface && !player.inLiquid && !player.climbing && surfaceMoveSpd > 22) {
    const isSprinting = Boolean(player.running && surfaceMoveSpd > PHYS.walkMax * 0.85);
    player.runDustTimer -= dt;
    if (player.runDustTimer <= 0) {
      player.runDustTimer = isSprinting
        ? (player.onSlip ? 0.08 : 0.10)
        : (player.onSlip ? 0.12 : 0.18);
      const dustDir = Math.abs(player.vx) > 6 ? Math.sign(player.vx) : player.facing;
      spawnRunDust(player.x + player.w * 0.5, player.y + player.h, dustDir, player.surfaceSound, false, player.surfaceColor);
    }
    player.stepTimer -= dt;
    if (player.stepTimer <= 0) {
      SFX.playStep(player.surfaceSound);
      player.stepTimer = isSprinting
        ? (player.onSlip ? 0.17 : 0.19)
        : (player.onSlip ? 0.24 : 0.28);
    }
  } else {
    player.stepTimer = Math.min(player.stepTimer, 0.06);
  }

  // Smooth squash/stretch recovery
  const scK = 1 - Math.exp(-14 * dt);
  player.scaleX += (1 - player.scaleX) * scK;
  player.scaleY += (1 - player.scaleY) * scK;

  // Track last safe dry standing position as a fallback anchor
  if ((player.grounded || player.onWalkableBack) && !player.inLiquid && !player.onSlip && runtime.hurtCd <= 0) {
    if (player.onWalkableBack) {
      player.lastSafePos = { x: player.x, y: player.y, valid: true };
    } else {
      const standFloorTy = Math.floor((player.y + player.h + 1) / TILE);
      const standFloorTx = Math.floor((player.x + player.w * 0.5) / TILE);
      const fInfo = getMainTileInfo(world, standFloorTx, standFloorTy);
      if (fInfo && (fInfo.type === 'SOLID' || fInfo.type === 'SLOPE')) {
        player.lastSafePos = { x: player.x, y: player.y, valid: true };
      }
    }
  }

  // Track continuous airborne fall distance & duration (> 4 seconds triggers ragdoll fall death)
  const isFallingInAir = (
    !player.grounded &&
    !player.onWalkableBack &&
    !player.climbing &&
    !player.inLiquid &&
    !runtime.seated &&
    !(runtime.mount && runtime.mount.subType === 'FLYING') &&
    player.vy > 20
  );
  if (isFallingInAir) {
    if (player.fallTimer <= 0) {
      player.fallStartY = player.prevY;
    }
    player.fallTimer += dt;
    player.fallDist = Math.max(0, player.y - player.fallStartY);
    if (player.fallTimer >= 4.0) {
      triggerPlayerDeath('fall', true);
      return;
    }
  } else {
    player.fallTimer = 0;
    player.fallStartY = player.y;
    player.fallDist = 0;
  }

  // Falling off the map triggers ragdoll fall death (3s animation -> revive at safest nearby spot)
  if (player.y > getAbyssKillY(world)) {
    triggerPlayerDeath('abyss', true);
    return;
  }

  // Pixel-Art Breath Bar & Slow Drowning Health Depletion
  const headTx = Math.floor((player.x + player.w * 0.5) / TILE);
  const headTy = Math.floor((player.y + 3) / TILE);
  const headInfo = getMainTileInfo(world, headTx, headTy);
  const headInLiquid = Boolean(headInfo && headInfo.type === 'LIQUID');
  const headLiquidBreathable = Boolean(
    headInLiquid &&
    headInfo.sp &&
    ((headInfo.sp.liquidOpts && headInfo.sp.liquidOpts.breathable) || headInfo.sp.subType === 'BREATHABLE')
  );

  const wasSubmerged = player.submerged;
  player.inBreathableLiquid = headInLiquid && headLiquidBreathable;
  player.submerged = headInLiquid && !headLiquidBreathable && !runtime.playerCantDrown;

  if (player.submerged) {
    const prevBubbles = Math.ceil(player.breath);
    // Gentle underwater breath depletion: 10 bubbles over ~15 seconds
    player.breath = Math.max(0, player.breath - (player.maxBreath / 15) * dt);
    const nextBubbles = Math.ceil(player.breath);
    if (nextBubbles < prevBubbles) {
      for (let b = prevBubbles - 1; b >= Math.max(0, nextBubbles); b--) {
        player.breathPopFx.push({ slot: b, timer: 0, maxTimer: 0.22 });
      }
      if (nextBubbles > 0) {
        SFX.playBreathPop(nextBubbles);
      }
    }
    player.breathFullDelay = 0.65;
  } else {
    if (wasSubmerged && player.breath < player.maxBreath - 1.0) {
      SFX.playGasp();
    }
    if (player.breath < player.maxBreath) {
      player.breath = Math.min(player.maxBreath, player.breath + 4.5 * dt);
      player.breathFullDelay = 0.6;
    } else if (player.breathFullDelay > 0) {
      player.breathFullDelay = Math.max(0, player.breathFullDelay - dt);
    }
  }

  // Health acts independently of breathing unless actively out of breath (drowning) or touching harmfuls
  const isDrowning = player.submerged && player.breath <= 0;
  if (isDrowning) {
    player.healthRegenDelay = 2.4;
    player.healthFullDelay = 0.9;
    // ~15 HP/sec (~6.7s from full health to zero)
    player.health = Math.max(0, player.health - 15 * dt);
    player.drownTickTimer -= dt;
    if (player.drownTickTimer <= 0 && player.health > 0) {
      player.drownTickTimer = 0.85;
      player.damageFlashTimer = 0.24;
      player.damageFlashKind = 'drown';
      runtime.hurtFlash = 0.22;
      player.hurtAngVel = player.facing * 4.2;
      SFX.playDrownHurt();
      const cx = player.x + player.w * 0.5;
      const cy = player.y + player.h * 0.35;
      for (let i = 0; i < 3; i++) {
        spawnWaterBubble(cx + (Math.random() - 0.5) * 8, cy, (Math.random() - 0.5) * 18, -26, 0.72, activeLiquidCols);
      }
    }

    if (player.health <= 0) {
      triggerPlayerDeath('drown', false);
      return;
    }
  } else {
    player.drownTickTimer = 0;
    // Regenerate health smoothly once safely away from harmfuls, even while underwater with air remaining
    if (player.health < player.maxHealth) {
      if (overlapHarmful) {
        player.healthRegenDelay = Math.max(player.healthRegenDelay, 1.8);
      } else if (player.healthRegenDelay > 0) {
        player.healthRegenDelay = Math.max(0, player.healthRegenDelay - dt);
      } else if (runtime.playerAutoHeal !== false) {
        player.health = Math.min(player.maxHealth, player.health + 14 * dt);
      }
      player.healthFullDelay = 0.85;
    } else if (player.healthFullDelay > 0) {
      player.healthFullDelay = Math.max(0, player.healthFullDelay - dt);
    }
  }

  for (let i = player.breathPopFx.length - 1; i >= 0; i--) {
    const fx = player.breathPopFx[i];
    fx.timer += dt;
    if (fx.timer >= fx.maxTimer) player.breathPopFx.splice(i, 1);
  }

  const showBreathHud = player.submerged || player.breath < player.maxBreath - 0.01 || player.breathFullDelay > 0;
  const targetHudAlpha = showBreathHud ? 1 : 0;
  player.breathHudAlpha += (targetHudAlpha - player.breathHudAlpha) * (1 - Math.exp(-10 * dt));
  if (player.breathHudAlpha < 0.005 && targetHudAlpha === 0) player.breathHudAlpha = 0;

  const showHealthHud = (
    player.health < player.maxHealth - 0.01 ||
    player.healthTrail > player.health + 0.25 ||
    player.healthFullDelay > 0 ||
    (player.submerged && player.breath <= 0.5)
  );
  if (player.health >= player.healthTrail) {
    player.healthTrail = player.health;
  } else if (player.damageFlashTimer <= 0.08) {
    const diff = player.healthTrail - player.health;
    player.healthTrail = Math.max(player.health, player.healthTrail - Math.max(20, diff * 5.0) * dt);
  }
  const targetHealthAlpha = showHealthHud ? 1 : 0;
  player.healthHudAlpha += (targetHealthAlpha - player.healthHudAlpha) * (1 - Math.exp(-10 * dt));
  if (player.healthHudAlpha < 0.005 && targetHealthAlpha === 0) player.healthHudAlpha = 0;
}
