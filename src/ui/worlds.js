import { SFX } from '../audio.js';
import { defaultLightOpts, formatGravityLabel, getBigThingTileMult, getLiquidOpacity, getSpriteWorldDrawSize, isDynamicCompanion, isGearType, LIGHT_CORE_RADIUS, LIGHT_FILL_MODES, LIGHT_PROXIMITY_RADIUS, PLAYER_CAM_Y_OFFSET, sanitizeMotionBarIds, sanitizeProfileCard, sanitizeStructuresList, sanitizeTilesetsList, sanitizeWorldGravity, STARTER_TILE_ID, TILE, WEARABLE_SLOTS } from '../constants.js';
import {
  closeWorldsBtn,
  closeWorldsX,
  exportDataBtn,
  importDataBtn,
  importFileInput,
  newWorldBtn,
  openWorldsBtn,
  showToast,
  warpFadeLabel,
  warpFadeOverlay,
  worldsCountBadge,
  worldSearchClearBtn,
  worldSearchInput,
  worldsList,
  worldsModal,
  worldSortSelect
} from '../dom.js';
import { emitWorldEvent, onWorldEvent } from '../events.js';
import { isHubWorld } from '../hubworld.js';
import { isBrowserOnline, isCloudSignedIn } from '../integrity.js';
import { spawnBurstParticles, teleportPlayerToTile } from '../fx.js';
import { loadWorldPlayerPos } from '../physics.js';
import { collectActiveFarbacks, renderSceneryComposite, sampleWorldSkyColor } from '../farback.js';
import { renderWorld, triggerPlayerTransition } from '../renderer.js';
import {
  camera,
  clearAllWearables,
  equipWearableSprite,
  findLandmarkByName,
  findPortalsInWorld,
  getActiveWorld,
  getRootWorld,
  getSpriteById,
  getSubareasOf,
  getWorldById,
  getWorldDisplayName,
  invalidateBgEffectIndex,
  isVisitingWorld,
  player,
  rebuildSpriteIndex,
  resolveWarpDestination,
  runtime,
  state,
  worldFX
} from '../state.js';
import {
  createStarterWorld,
  markWorldEdited,
  migrateLegacyWorldSceneryToFarbacks,
  normalizeWorldHierarchy,
  sanitizeSprite,
  sanitizeWorld,
  savePrefsNow,
  saveSpritesNow,
  saveWorldsNow,
  serializeSprite,
  serializeSprites
} from '../storage.js';
import { hideLoadingScreen, setLoadingProgress, showLoadingScreen, yieldFrame } from './loading.js';
import { pruneMotionBars, renderMotionBar } from './motionBar.js';
import { closeOpenCustomSelect, syncCustomSelect } from './selects.js';
import { renderSidebar } from './sidebar.js';
import { setMode, updateTopUI } from './topbar.js';
import { addLightBlendSample, clamp, createLightBlendBucket, evalLightProximityWeights, generateUniqueName, hexToRgb, orientToTransform, resolveLightBlendBucket, starterTileCanvas, transformOrientVec } from '../utils.js';
import { clearWorldHistory, findSafeTeleportTile, getTileOrient } from '../world.js';

/* =========================================================================
   SAVED WORLDS GALLERY & LIVE PIXEL-ART WORLD PREVIEW RENDERER
   ========================================================================= */
const PREVIEW_W = 240;
const PREVIEW_H = 136;

let worldSearchQuery = '';
let worldSortMode = 'RECENT';
let isSwitchingWorld = false;

export function countWorldTiles(w) {
  let total = 0;
  for (const layer of ['bg', 'main', 'fg']) {
    const map = w && w.layers && w.layers[layer];
    if (!map) continue;
    for (const k in map) {
      const id = map[k];
      if (!id) continue;
      if (id === STARTER_TILE_ID) { total++; continue; }
      const sp = getSpriteById(id);
      if (sp && !isGearType(sp.type)) total++;
    }
  }
  return total;
}

function formatWorldTime(ts) {
  const stamp = Number.isFinite(ts) ? ts : Date.now();
  const diffSec = Math.max(0, Math.floor((Date.now() - stamp) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return diffMin + 'm ago';
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return diffHr + 'h ago';
  const dt = new Date(stamp);
  return dt.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function parseWorldTileLayer(world, layerName) {
  const src = (world.layers && world.layers[layerName]) || {};
  const entries = [];
  for (const key of Object.keys(src)) {
    const id = src[key];
    if (!id) continue;
    const sep = key.indexOf(',');
    if (sep <= 0) continue;
    const tx = parseInt(key.slice(0, sep), 10);
    const ty = parseInt(key.slice(sep + 1), 10);
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) continue;
    const isStarter = id === STARTER_TILE_ID;
    const sp = isStarter ? null : getSpriteById(id);
    if (!isStarter && (!sp || isGearType(sp.type))) continue;
    entries.push({
      key,
      tx,
      ty,
      id,
      sp,
      orient: getTileOrient(world, layerName, key)
    });
  }
  return entries;
}

function drawPreviewTile(ctx, img, dx, dy, dw, dh, orient, alpha = 1) {
  if (!img) return;
  const x0 = Math.round(dx);
  const y0 = Math.round(dy);
  const x1 = Math.round(dx + dw);
  const y1 = Math.round(dy + dh);
  const w = Math.max(1, x1 - x0);
  const h = Math.max(1, y1 - y0);

  if (!orient && alpha >= 0.999) {
    ctx.drawImage(img, x0, y0, w, h);
    return;
  }

  ctx.save();
  if (alpha < 0.999) ctx.globalAlpha = clamp(alpha, 0, 1);
  if (!orient) {
    ctx.drawImage(img, x0, y0, w, h);
  } else {
    const { flip, rot } = orientToTransform(orient);
    const drawW = (rot & 1) ? h : w;
    const drawH = (rot & 1) ? w : h;
    ctx.translate(x0 + w * 0.5, y0 + h * 0.5);
    if (rot) ctx.rotate(rot * Math.PI * 0.5);
    if (flip) ctx.scale(-1, 1);
    ctx.drawImage(img, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
  }
  ctx.restore();
}

function drawPreviewBackdropLights(ctx, bgEntries, camTx, camTy, tilePx, originX, originY) {
  const stdBucket = createLightBlendBucket();
  const topBucket = createLightBlendBucket();
  const fillBuckets = new Map();
  let stdBaseASum = 0;
  let stdSx = 0;
  let stdSy = 0;
  let stdInstCW = 0;

  const refX = camTx * TILE;
  const refY = camTy * TILE;

  for (let i = 0; i < bgEntries.length; i++) {
    const e = bgEntries[i];
    if (!e.sp || e.sp.type !== 'LIGHT') continue;
    const sub = e.sp.subType;
    if (sub === 'LIGHT GLOW' || sub === 'SURROUND LIGHT') continue;

    const wt = evalLightProximityWeights(e.tx, e.ty, refX, refY, LIGHT_CORE_RADIUS, LIGHT_PROXIMITY_RADIUS, 1);
    if (!wt) continue;
    const rgb = hexToRgb(e.sp.lightColor || (e.sp.palette && e.sp.palette[0]) || '#f28c38');
    const opts = e.sp.lightOpts || defaultLightOpts();
    const srcId = e.sp.id || `${rgb.r},${rgb.g},${rgb.b}`;

    if (sub === 'TOP LIGHT') {
      addLightBlendSample(topBucket, srcId, rgb, wt.w, wt.cw);
    } else if (sub === 'FILL LIGHT') {
      const mode = opts.fillMode || 'FULL SCREEN';
      let fb = fillBuckets.get(mode);
      if (!fb) {
        fb = createLightBlendBucket();
        fillBuckets.set(mode, fb);
      }
      addLightBlendSample(fb, srcId, rgb, wt.w, wt.cw);
    } else {
      const baseA = opts.thick ? 0.54 : 0.30;
      addLightBlendSample(stdBucket, srcId, rgb, wt.w, wt.cw);
      stdBaseASum += baseA * wt.cw;
      stdSx += clamp(originX + (e.tx + 0.5) * tilePx, -PREVIEW_W * 0.2, PREVIEW_W * 1.2) * wt.cw;
      stdSy += clamp(originY + (e.ty + 0.5) * tilePx, -PREVIEW_H * 0.2, PREVIEW_H * 1.2) * wt.cw;
      stdInstCW += wt.cw;
    }
  }

  const stdRes = stdInstCW > 1e-6 ? resolveLightBlendBucket(stdBucket) : null;
  if (stdRes) {
    const { r, g, b, strength } = stdRes;
    const effA = (stdBaseASum / stdInstCW) * strength;
    const cx = clamp(stdSx / stdInstCW, 0, PREVIEW_W);
    const cy = clamp(stdSy / stdInstCW, 0, PREVIEW_H);
    const maxR = Math.hypot(PREVIEW_W, PREVIEW_H) * 0.78;
    const peakA = clamp(effA * 1.1, 0, 0.74);
    const ambA = clamp(effA * 0.58, 0, 0.48);
    const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, maxR);
    grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${peakA})`);
    grad.addColorStop(0.5, `rgba(${r}, ${g}, ${b}, ${ambA})`);
    grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, ${ambA * 0.45})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, PREVIEW_W, PREVIEW_H);
  }

  if (fillBuckets.size > 0) {
    for (let mi = 0; mi < LIGHT_FILL_MODES.length; mi++) {
      const m = LIGHT_FILL_MODES[mi];
      const fb = fillBuckets.get(m);
      if (!fb) continue;
      const res = resolveLightBlendBucket(fb);
      if (!res) continue;
      const { r, g, b, strength } = res;
      const fillA = clamp(strength * 0.78, 0, 0.84);
      if (m === 'TOP HALF') {
        const grad = ctx.createLinearGradient(0, 0, 0, PREVIEW_H * 0.62);
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${fillA})`);
        grad.addColorStop(0.75, `rgba(${r}, ${g}, ${b}, ${fillA * 0.9})`);
        grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, PREVIEW_W, Math.ceil(PREVIEW_H * 0.64));
      } else if (m === 'BOTTOM HALF') {
        const grad = ctx.createLinearGradient(0, PREVIEW_H * 0.38, 0, PREVIEW_H);
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0)`);
        grad.addColorStop(0.25, `rgba(${r}, ${g}, ${b}, ${fillA * 0.9})`);
        grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, ${fillA})`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, Math.floor(PREVIEW_H * 0.38), PREVIEW_W, Math.ceil(PREVIEW_H * 0.64));
      } else if (m === 'LEFT HALF') {
        const grad = ctx.createLinearGradient(0, 0, PREVIEW_W * 0.62, 0);
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${fillA})`);
        grad.addColorStop(0.75, `rgba(${r}, ${g}, ${b}, ${fillA * 0.9})`);
        grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, Math.ceil(PREVIEW_W * 0.64), PREVIEW_H);
      } else if (m === 'RIGHT HALF') {
        const grad = ctx.createLinearGradient(PREVIEW_W * 0.38, 0, PREVIEW_W, 0);
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0)`);
        grad.addColorStop(0.25, `rgba(${r}, ${g}, ${b}, ${fillA * 0.9})`);
        grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, ${fillA})`);
        ctx.fillStyle = grad;
        ctx.fillRect(Math.floor(PREVIEW_W * 0.38), 0, Math.ceil(PREVIEW_W * 0.64), PREVIEW_H);
      } else if (m === 'CENTER BAND') {
        const grad = ctx.createLinearGradient(0, PREVIEW_H * 0.16, 0, PREVIEW_H * 0.84);
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0)`);
        grad.addColorStop(0.2, `rgba(${r}, ${g}, ${b}, ${fillA})`);
        grad.addColorStop(0.8, `rgba(${r}, ${g}, ${b}, ${fillA})`);
        grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, Math.floor(PREVIEW_H * 0.16), PREVIEW_W, Math.ceil(PREVIEW_H * 0.68));
      } else {
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${fillA})`;
        ctx.fillRect(0, 0, PREVIEW_W, PREVIEW_H);
      }
    }
  }

  const topRes = resolveLightBlendBucket(topBucket);
  if (topRes) {
    const { r, g, b, strength: w } = topRes;
    const mixLight = c => Math.min(255, Math.round(c + (255 - c) * 0.22));
    const grad = ctx.createLinearGradient(0, 0, 0, PREVIEW_H * 0.82);
    grad.addColorStop(0, `rgba(${mixLight(r)}, ${mixLight(g)}, ${mixLight(b)}, ${clamp(w * 0.78, 0, 0.85)})`);
    grad.addColorStop(0.35, `rgba(${r}, ${g}, ${b}, ${clamp(w * 0.48, 0, 0.58)})`);
    grad.addColorStop(0.70, `rgba(${r}, ${g}, ${b}, ${clamp(w * 0.16, 0, 0.24)})`);
    grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, PREVIEW_W, PREVIEW_H * 0.84);
  }
}

function drawPreviewEnvHints(ctx, bgEntries, camTx, camTy) {
  let hasStars = false;
  let hasClouds = false;
  let hasRain = false;
  let hasSnow = false;
  let hasMist = false;
  let hasHeat = false;

  for (let i = 0; i < bgEntries.length; i++) {
    const e = bgEntries[i];
    if (!e.sp || e.sp.type !== 'ENVIRONMENT') continue;
    if (Math.hypot(e.tx - camTx, e.ty - camTy) > 28) continue;
    const sub = e.sp.subType;
    if (sub === 'STARS') hasStars = true;
    else if (sub === 'CLOUDS') hasClouds = true;
    else if (sub === 'RAIN') hasRain = true;
    else if (sub === 'SNOW') hasSnow = true;
    else if (sub === 'MIST' || sub === 'STEAM') hasMist = true;
    else if (sub === 'RISING HEAT') hasHeat = true;
  }

  if (hasStars) {
    for (let i = 0; i < 26; i++) {
      const sx = ((i * 53 + 17) % (PREVIEW_W - 8)) + 4;
      const sy = ((i * 29 + 7) % Math.floor(PREVIEW_H * 0.62)) + 3;
      ctx.fillStyle = i % 4 === 0 ? 'rgba(255, 240, 200, 0.72)' : 'rgba(215, 230, 255, 0.55)';
      ctx.fillRect(sx, sy, 1, 1);
    }
  }
  if (hasClouds) {
    ctx.fillStyle = 'rgba(210, 224, 242, 0.14)';
    ctx.fillRect(18, 16, 44, 7);
    ctx.fillRect(26, 12, 26, 4);
    ctx.fillRect(114, 22, 54, 8);
    ctx.fillRect(126, 18, 30, 4);
    ctx.fillRect(186, 13, 36, 6);
  }
  if (hasRain) {
    ctx.fillStyle = 'rgba(130, 186, 238, 0.36)';
    for (let i = 0; i < 24; i++) {
      const rx = ((i * 37 + 11) % PREVIEW_W);
      const ry = ((i * 43 + 5) % PREVIEW_H);
      ctx.fillRect(rx, ry, 1, 5);
    }
  }
  if (hasSnow) {
    ctx.fillStyle = 'rgba(235, 245, 255, 0.62)';
    for (let i = 0; i < 22; i++) {
      const fx = ((i * 47 + 9) % PREVIEW_W);
      const fy = ((i * 31 + 13) % PREVIEW_H);
      ctx.fillRect(fx, fy, i % 3 === 0 ? 2 : 1, 1);
    }
  }
  if (hasMist) {
    const grad = ctx.createLinearGradient(0, PREVIEW_H * 0.55, 0, PREVIEW_H);
    grad.addColorStop(0, 'rgba(190, 208, 224, 0)');
    grad.addColorStop(1, 'rgba(190, 208, 224, 0.22)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, PREVIEW_H * 0.55, PREVIEW_W, PREVIEW_H * 0.45);
  }
  if (hasHeat) {
    const grad = ctx.createLinearGradient(0, PREVIEW_H * 0.62, 0, PREVIEW_H);
    grad.addColorStop(0, 'rgba(245, 132, 62, 0)');
    grad.addColorStop(1, 'rgba(245, 132, 62, 0.22)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, PREVIEW_H * 0.62, PREVIEW_W, PREVIEW_H * 0.38);
  }
}

export function renderWorldPreviewCanvas(world, canvas) {
  canvas.width = PREVIEW_W;
  canvas.height = PREVIEW_H;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  // Base backdrop (dark-studio abyss by default, or blank-white transit grid for Hub)
  ctx.fillStyle = (world && world.backdropColor) || '#0d0e11';
  ctx.fillRect(0, 0, PREVIEW_W, PREVIEW_H);
  if (world && world.backdropStyle === 'terminal') {
    for (let gx = 12; gx < PREVIEW_W; gx += 12) {
      ctx.fillStyle = gx % 48 === 0 ? 'rgba(130, 144, 166, 0.24)' : 'rgba(154, 166, 184, 0.14)';
      ctx.fillRect(gx, 0, 1, PREVIEW_H);
    }
    for (let gy = 12; gy < PREVIEW_H; gy += 12) {
      ctx.fillStyle = gy % 48 === 0 ? 'rgba(130, 144, 166, 0.24)' : 'rgba(154, 166, 184, 0.14)';
      ctx.fillRect(0, gy, PREVIEW_W, 1);
    }
  }

  const bgEntries = parseWorldTileLayer(world, 'bg');
  const mainEntries = parseWorldTileLayer(world, 'main');
  const fgEntries = parseWorldTileLayer(world, 'fg');
  const allEntries = [...bgEntries, ...mainEntries, ...fgEntries];

  // Determine anchor from playerPos or spawn
  const rawAnchor = world.playerPos || world.spawn || { x: 0, y: 0 };
  const anchorTx = (Number.isFinite(rawAnchor.x) ? rawAnchor.x : 0) / TILE + 0.45;
  const anchorTy = (Number.isFinite(rawAnchor.y) ? rawAnchor.y : 0) / TILE + 0.45;

  let minTx = Infinity, maxTx = -Infinity, minTy = Infinity, maxTy = -Infinity;
  for (let i = 0; i < allEntries.length; i++) {
    const e = allEntries[i];
    let x0 = e.tx;
    let x1 = e.tx + 1;
    let y0 = e.ty;
    let y1 = e.ty + 1;
    if (e.sp && e.sp.type === 'BIG_THING') {
      const mult = getBigThingTileMult(e.sp);
      x0 = e.tx - (mult - 1) * 0.5;
      x1 = x0 + mult;
      y0 = e.ty - (mult - 1);
      y1 = y0 + mult;
    }
    if (x0 < minTx) minTx = x0;
    if (x1 > maxTx) maxTx = x1;
    if (y0 < minTy) minTy = y0;
    if (y1 > maxTy) maxTy = y1;
  }

  let tilePx = 12;
  let camTx = anchorTx;
  let camTy = anchorTy;

  if (allEntries.length > 0 && Number.isFinite(minTx)) {
    const spanX = Math.max(1, maxTx - minTx);
    const spanY = Math.max(1, maxTy - minTy);

    if (spanX <= 30 && spanY <= 17) {
      // Compact/medium build: frame entire world cleanly with comfortable breathing room
      const fitPx = Math.min(PREVIEW_W / (spanX + 3.0), PREVIEW_H / (spanY + 2.6));
      tilePx = Math.max(6, Math.round(clamp(fitPx, 6, 15)));
      camTx = (minTx + maxTx) * 0.5;
      camTy = (minTy + maxTy) * 0.5;
    } else {
      // Large/sprawling world: frame a crisp viewport around the player/spawn neighborhood
      let nearCount = 0;
      let sumX = 0;
      let sumY = 0;
      for (let i = 0; i < allEntries.length; i++) {
        const e = allEntries[i];
        if (Math.abs(e.tx + 0.5 - anchorTx) <= 14 && Math.abs(e.ty + 0.5 - anchorTy) <= 9) {
          nearCount++;
          sumX += e.tx + 0.5;
          sumY += e.ty + 0.5;
        }
      }
      if (isHubWorld(world)) {
        tilePx = 7;
        camTx = 0.5;
        camTy = -2.8;
      } else if (nearCount >= 2) {
        tilePx = 10;
        const cx = sumX / nearCount;
        const cy = sumY / nearCount;
        camTx = anchorTx * 0.55 + cx * 0.45;
        camTy = anchorTy * 0.55 + cy * 0.45;
      } else {
        const fitPx = Math.min(PREVIEW_W / (spanX + 2), PREVIEW_H / (spanY + 2));
        tilePx = Math.max(3, Math.floor(clamp(fitPx, 3, 12)));
        camTx = (minTx + maxTx) * 0.5;
        camTy = (minTy + maxTy) * 0.5;
      }
    }
  }

  const originX = Math.round(PREVIEW_W * 0.5 - camTx * tilePx);
  const originY = Math.round(PREVIEW_H * 0.5 - camTy * tilePx);

  // Subtle dark-studio grid lines behind tiles (just like the workspace viewport)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.024)';
  const step = Math.max(8, tilePx);
  const gxStart = ((originX % step) + step) % step;
  const gyStart = ((originY % step) + step) % step;
  for (let x = gxStart; x < PREVIEW_W; x += step) {
    ctx.fillRect(x, 0, 1, PREVIEW_H);
  }
  for (let y = gyStart; y < PREVIEW_H; y += step) {
    ctx.fillRect(0, y, PREVIEW_W, 1);
  }

  // 1. Background Lights (LIGHT / TOP LIGHT / FILL LIGHT)
  drawPreviewBackdropLights(ctx, bgEntries, camTx, camTy, tilePx, originX, originY);

  // 2. Subtle Environment Atmosphere Hints (STARS / CLOUDS / RAIN / SNOW / MIST / HEAT)
  drawPreviewEnvHints(ctx, bgEntries, camTx, camTy);

  // 2b. Placeable FARBACK Parallax Backdrops (proximity-blended around camera)
  const previewFarbacks = collectActiveFarbacks(world, camTx * TILE, camTy * TILE, false);
  if (previewFarbacks.length > 0) {
    const sky = sampleWorldSkyColor(world);
    for (let fi = 0; fi < previewFarbacks.length; fi++) {
      const fb = previewFarbacks[fi];
      renderSceneryComposite(ctx, PREVIEW_W, PREVIEW_H, fb.layers, {
        camX: camTx * TILE,
        camY: camTy * TILE,
        zoom: 2.0,
        cx: PREVIEW_W * 0.5,
        cy: PREVIEW_H * 0.5,
        timeSec: 0,
        skyRgb: sky.tint,
        baseUnit: 0.72,
        masterAlpha: fb.alpha
      });
    }
  }

  const isInFrame = (dx, dy, dw, dh) =>
    (dx + dw) >= -tilePx && dx <= (PREVIEW_W + tilePx) &&
    (dy + dh) >= -tilePx && dy <= (PREVIEW_H + tilePx);

  const frontBigPass = [];
  const lightGlows = [];
  let surroundLight = null;

  // 3. BG Layer (FAR BACK, BACK, BIG_THING back cell, LIGHT fixtures)
  for (let i = 0; i < bgEntries.length; i++) {
    const e = bgEntries[i];
    const sp = e.sp;
    if (!sp) continue;

    if (sp.type === 'FARBACK') continue;
    if (sp.type === 'LIGHT' && sp.subType === 'SURROUND LIGHT') {
      const dist = Math.hypot(e.tx + 0.5 - camTx, e.ty + 0.5 - camTy);
      if (dist < 26 && (!surroundLight || dist < surroundLight.dist)) {
        surroundLight = { sp, dist };
      }
    }
    if (sp.type === 'LIGHT' && sp.subType === 'LIGHT GLOW') {
      lightGlows.push(e);
    }
    if (sp.type === 'BIG_THING' && sp.subType === 'BACK + FRONT' && sp._canvases && sp._canvases[1]) {
      frontBigPass.push(e);
    }

    const canvasImg = sp._canvases && sp._canvases[0];
    if (!canvasImg) continue;

    const mult = getSpriteWorldDrawSize(sp) / TILE;
    const dw = tilePx * mult;
    const dh = tilePx * mult;
    const dx = originX + (e.tx + 0.5) * tilePx - dw * 0.5;
    const dy = originY + (e.ty + 1) * tilePx - dh;
    let alpha = 1;

    if (sp.type === 'BACK' && sp.subType === 'FAR BACK') {
      alpha = 0.55;
    } else if (sp.type === 'LIGHT' && sp.subType !== 'LIGHT GLOW') {
      alpha = 0.52;
    } else if (sp.type === 'ENVIRONMENT') {
      alpha = 0.42;
    }

    if (!isInFrame(dx, dy, dw, dh)) continue;
    drawPreviewTile(ctx, canvasImg, dx, dy, dw, dh, e.orient, alpha);
  }

  // Build quick liquid lookup for crisp exposed top-row waterline accents
  const mainLayerMap = (world.layers && world.layers.main) || {};

  // 4. MAIN Layer (starter blocks + all placed sprites with exact orientation)
  for (let i = 0; i < mainEntries.length; i++) {
    const e = mainEntries[i];
    if (e.sp && e.sp.type === 'CAMERA' && (!e.sp.camOpts || e.sp.camOpts.hideInPlay !== false)) {
      continue;
    }
    const img = e.id === STARTER_TILE_ID
      ? starterTileCanvas
      : (e.sp && e.sp._canvases && e.sp._canvases[0]);
    if (!img) continue;

    const mult = e.sp ? (getSpriteWorldDrawSize(e.sp) / TILE) : 1;
    const dw = tilePx * mult;
    const dh = tilePx * mult;
    const dx = originX + (e.tx + 0.5) * tilePx - dw * 0.5;
    const dy = originY + (e.ty + 1) * tilePx - dh;
    if (!isInFrame(dx, dy, dw, dh)) continue;

    const liqAlpha = (e.sp && e.sp.type === 'LIQUID') ? getLiquidOpacity(e.sp) : 1;
    if (liqAlpha <= 0.001) continue;
    drawPreviewTile(ctx, img, dx, dy, dw, dh, e.orient, liqAlpha);

    // Subtle crisp water surface crest on exposed top-row LIQUID tiles
    if (e.sp && e.sp.type === 'LIQUID') {
      const aboveId = mainLayerMap[`${e.tx},${e.ty - 1}`];
      const aboveSp = aboveId && aboveId !== STARTER_TILE_ID ? getSpriteById(aboveId) : null;
      if (!aboveSp || aboveSp.type !== 'LIQUID') {
        ctx.fillStyle = `rgba(235, 248, 255, ${(0.34 * liqAlpha).toFixed(3)})`;
        ctx.fillRect(Math.round(dx), Math.round(dy), Math.max(1, Math.round(dw)), 1);
      }
    }
  }

  // 5. BIG_THING BACK + FRONT (Cell 2 overlay in front of main)
  for (let i = 0; i < frontBigPass.length; i++) {
    const e = frontBigPass[i];
    const sp = e.sp;
    const img = sp._canvases[1];
    const mult = 2;
    const dw = tilePx * mult;
    const dh = tilePx * mult;
    const dx = originX + (e.tx - 0.5) * tilePx;
    const dy = originY + (e.ty - 1) * tilePx;
    if (!isInFrame(dx, dy, dw, dh)) continue;
    drawPreviewTile(ctx, img, dx, dy, dw, dh, e.orient, 1);
  }

  // 6. FG Layer
  for (let i = 0; i < fgEntries.length; i++) {
    const e = fgEntries[i];
    const sp = e.sp;
    const img = sp && sp._canvases && sp._canvases[0];
    if (!img) continue;
    const mult = getSpriteWorldDrawSize(sp) / TILE;
    const dw = tilePx * mult;
    const dh = tilePx * mult;
    const dx = originX + (e.tx + 0.5) * tilePx - dw * 0.5;
    const dy = originY + (e.ty + 1) * tilePx - dh;
    if (!isInFrame(dx, dy, dw, dh)) continue;
    drawPreviewTile(ctx, img, dx, dy, dw, dh, e.orient, 1);
  }

  // 7. LIGHT GLOW Halos & 38x38 Glow Sprites
  for (let i = 0; i < lightGlows.length; i++) {
    const e = lightGlows[i];
    const sp = e.sp;
    const cx = originX + (e.tx + 0.5) * tilePx;
    const cy = originY + (e.ty + 0.5) * tilePx;
    const glowSz = tilePx * 2;
    if (!isInFrame(cx - glowSz, cy - glowSz, glowSz * 2, glowSz * 2)) continue;
    const rgb = hexToRgb(sp.lightColor || (sp.palette && sp.palette[0]) || '#f28c38');
    const haloR = glowSz * 0.95;
    const grad = ctx.createRadialGradient(cx, cy, 1, cx, cy, haloR);
    grad.addColorStop(0, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.34)`);
    grad.addColorStop(0.55, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.14)`);
    grad.addColorStop(1, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0)`);
    ctx.fillStyle = grad;
    ctx.fillRect(cx - haloR, cy - haloR, haloR * 2, haloR * 2);
    if (sp._glowCanvas) {
      drawPreviewTile(ctx, sp._glowCanvas, cx - glowSz * 0.5, cy - glowSz * 0.5, glowSz, glowSz, e.orient, 0.65);
    }
  }

  // 8. SURROUND LIGHT Perimeter Vignette
  if (surroundLight) {
    const sp = surroundLight.sp;
    const rgb = hexToRgb(sp.lightColor || (sp.palette && sp.palette[0]) || '#000000');
    const cx = PREVIEW_W * 0.5;
    const cy = PREVIEW_H * 0.5;
    const grad = ctx.createRadialGradient(cx, cy, PREVIEW_H * 0.22, cx, cy, Math.hypot(cx, cy));
    grad.addColorStop(0, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0)`);
    grad.addColorStop(0.65, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.28)`);
    grad.addColorStop(1, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.72)`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, PREVIEW_W, PREVIEW_H);
  }

  // Empty world crisp spawn crosshair marker so blank worlds look intentional
  if (allEntries.length === 0) {
    const cx = Math.round(PREVIEW_W * 0.5);
    const cy = Math.round(PREVIEW_H * 0.5);
    ctx.fillStyle = 'rgba(242, 140, 56, 0.55)';
    ctx.fillRect(cx - 8, cy, 5, 1);
    ctx.fillRect(cx + 4, cy, 5, 1);
    ctx.fillRect(cx, cy - 8, 1, 5);
    ctx.fillRect(cx, cy + 4, 1, 5);
    ctx.fillStyle = '#f28c38';
    ctx.fillRect(cx - 1, cy - 1, 3, 3);
  }
}

const VEIL_FADE_IN_MS = 260;
const VEIL_MIN_HOLD_MS = 460;

function waitMs(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function openWorldVeil(title) {
  if (warpFadeLabel) warpFadeLabel.textContent = String(title || '').toUpperCase();
  if (warpFadeOverlay) {
    warpFadeOverlay.classList.remove('open');
    void warpFadeOverlay.offsetWidth;
    warpFadeOverlay.classList.add('open');
  }
  await waitMs(VEIL_FADE_IN_MS);
  return performance.now();
}

async function settleAndCloseWorldVeil(veilReadyAt) {
  const elapsed = performance.now() - veilReadyAt;
  const rem = VEIL_MIN_HOLD_MS - elapsed;
  if (rem > 0) await waitMs(rem);
  await yieldFrame();
  if (warpFadeOverlay) warpFadeOverlay.classList.remove('open');
}

export async function switchWorld(worldId) {
  if (isSwitchingWorld) return;
  if (isHubWorld(worldId)) {
    if (!isBrowserOnline()) {
      SFX.playError();
      showToast('NO INTERNET — HUB NEEDS CONNECTION');
      return;
    }
    if (!isCloudSignedIn()) {
      SFX.playButton('soft');
      closeWorldsModal();
      emitWorldEvent('discover:open', {
        tab: 'account',
        prompt: 'SIGN IN TO ENTER SPRITELAB HUB',
        afterAuth: 'hub'
      });
      return;
    }
  }
  if (worldId === state.activeWorldId) {
    closeWorldsModal();
    return;
  }
  const target = getWorldById(worldId);
  if (!target) return;

  isSwitchingWorld = true;
  closeWorldsModal();
  try {
    triggerPlayerTransition('leave', { holdHiddenAfter: true });
    emitWorldEvent('world:will-leave', { targetWorldId: target.id, kind: 'leave' });
    await waitMs(230);

    const veilReadyAt = await openWorldVeil(getWorldDisplayName(target));

    const prevWorld = getActiveWorld();
    if (prevWorld && !isHubWorld(prevWorld) && !isVisitingWorld(prevWorld)) state.lastPersonalWorldId = prevWorld.id;
    saveWorldsNow(false);

    state.activeWorldId = target.id;
    if (!isHubWorld(target) && !isVisitingWorld(target)) state.lastPersonalWorldId = target.id;
    if ((isHubWorld(target) || isVisitingWorld(target)) && state.mode === 'BUILD') setMode('PLAY', false);
    clearWorldHistory();
    invalidateBgEffectIndex();
    worldFX.tileTriggers.clear();
    worldFX.bounceTimers.clear();
    worldFX.buildPops.clear();
    worldFX.particles.length = 0;
    if (worldFX.peerTransitions) worldFX.peerTransitions.length = 0;

    loadWorldPlayerPos(target);
    savePrefsNow();
    updateTopUI();
    renderWorld(1);
    renderWorldsModal();
    emitWorldEvent('world:changed', { worldId: target.id, arrivalKind: 'enter' });

    await settleAndCloseWorldVeil(veilReadyAt);
    triggerPlayerTransition('enter');
  } finally {
    if (warpFadeOverlay) warpFadeOverlay.classList.remove('open');
    if (worldFX.charTransition && worldFX.charTransition.holdHiddenAfter) worldFX.charTransition = null;
    isSwitchingWorld = false;
  }
}

export function createSubareaForWorld(parentWorld, customName = '') {
  const root = getRootWorld(parentWorld);
  if (!root) return null;
  saveWorldsNow(false);
  const siblings = getSubareasOf(root.id).map(s => s.name);
  const base = String(customName || '').trim().toUpperCase().slice(0, 24);
  const nextName = base
    ? (siblings.includes(base) ? generateUniqueName(base, siblings, 24, false) : base)
    : generateUniqueName('SUBAREA', siblings, 24, true);
  const created = createStarterWorld(nextName, root.id, true);
  state.worlds.push(created);
  markWorldEdited(root);
  saveWorldsNow(true);
  updateTopUI();
  return created;
}

function findReturnPortalInWorld(targetWorld, portalId, fromWorldId, fromWorldName) {
  const portals = findPortalsInWorld(targetWorld);
  if (portals.length === 0) return null;
  // 1. Prefer a portal explicitly pointing back to the departing area (or PARENT when returning to root)
  const fromLower = String(fromWorldName || '').trim().toLowerCase();
  for (let i = 0; i < portals.length; i++) {
    const p = portals[i];
    if (!p.dest) continue;
    const res = resolveWarpDestination(p.dest, targetWorld);
    if (res && res.world && res.world.id === fromWorldId) return p;
    if (fromLower && p.dest.toLowerCase() === fromLower) return p;
  }
  // 2. Fallback: a portal using the exact same portal sprite ID
  if (portalId) {
    const sameSprite = portals.find(p => p.id === portalId);
    if (sameSprite) return sameSprite;
  }
  return null;
}

/* Snappy cross-area / subarea / map-click warp with dark-studio veil transition */
export async function warpToWorld(worldId, opts = null) {
  if (isHubWorld(worldId)) {
    if (!isBrowserOnline()) {
      SFX.playError();
      showToast('NO INTERNET — HUB NEEDS CONNECTION');
      return false;
    }
    if (!isCloudSignedIn()) {
      SFX.playButton('soft');
      closeWorldsModal();
      emitWorldEvent('discover:open', {
        tab: 'account',
        prompt: 'SIGN IN TO ENTER SPRITELAB HUB',
        afterAuth: 'hub'
      });
      return false;
    }
  }
  const target = getWorldById(worldId);
  if (!target) return false;
  const o = opts || {};

  // Same-world instant warp (skipped when forceReload is set, e.g. switching from one published world visit to another)
  if (target.id === state.activeWorldId && !o.forceReload) {
    if (o.landmark) {
      const lm = findLandmarkByName(target, o.landmark);
      if (lm) {
        teleportPlayerToTile(target, lm.tx, lm.ty, {
          color: o.fxColors && o.fxColors.main,
          light: o.fxColors && o.fxColors.light,
          toast: o.toast || `WARPED TO ${lm.name}`
        });
        saveWorldsNow(false);
        return true;
      }
    }
    if (Number.isFinite(o.tx) && Number.isFinite(o.ty)) {
      teleportPlayerToTile(target, o.tx, o.ty, {
        color: o.fxColors && o.fxColors.main,
        light: o.fxColors && o.fxColors.light,
        toast: o.toast || `WARPED TO (${o.tx}, ${o.ty})`
      });
      saveWorldsNow(false);
      return true;
    }
    if (o.useSpawn) {
      teleportPlayerToTile(target, target.spawn.x, target.spawn.y, {
        toast: o.toast || `WARPED TO ${target.name} SPAWN`
      });
      saveWorldsNow(false);
      return true;
    }
    return true;
  }

  if (isSwitchingWorld) return false;
  isSwitchingWorld = true;
  closeWorldsModal();

  const isPortalWarp = Boolean(o.isPortal || o.portalId || o.fromWorldId);
  const departKind = o.departureKind || (isPortalWarp ? 'warp_out' : 'leave');
  const arriveKind = isPortalWarp ? 'warp_in' : 'enter';
  const fxMain = (o.fxColors && o.fxColors.main) || (isPortalWarp ? '#f28c38' : '#7ce0d6');
  const fxLight = (o.fxColors && o.fxColors.light) || (isPortalWarp ? '#ffd7a8' : '#dff8ff');

  try {
    if (!o.skipDepartureAnim) {
      if (isPortalWarp) SFX.playPortal();
      triggerPlayerTransition(departKind, {
        holdHiddenAfter: true,
        color: fxMain,
        light: fxLight,
        silent: isPortalWarp
      });
      emitWorldEvent('world:will-leave', {
        targetWorldId: target.id,
        kind: departKind,
        color: fxMain,
        light: fxLight
      });
      await waitMs(230);
    }

    const veilReadyAt = await openWorldVeil(getWorldDisplayName(target));

    const prevWorld = getActiveWorld();
    if (prevWorld && !isHubWorld(prevWorld) && !isVisitingWorld(prevWorld)) state.lastPersonalWorldId = prevWorld.id;
    saveWorldsNow(false);
    state.activeWorldId = target.id;
    if (!isHubWorld(target) && !isVisitingWorld(target)) state.lastPersonalWorldId = target.id;
    if ((isHubWorld(target) || isVisitingWorld(target)) && state.mode === 'BUILD') setMode('PLAY', false);
    clearWorldHistory();
    invalidateBgEffectIndex();
    worldFX.tileTriggers.clear();
    worldFX.bounceTimers.clear();
    worldFX.buildPops.clear();
    worldFX.particles.length = 0;
    if (worldFX.peerTransitions) worldFX.peerTransitions.length = 0;

    loadWorldPlayerPos(target);

    // Choose exact arrival tile (landmark > explicit map coords > paired return portal > spawn)
    let destTx = target.spawn.x;
    let destTy = target.spawn.y;
    let landedPortal = null;
    let arrivalLabel = getWorldDisplayName(target);

    if (o.landmark) {
      const lm = findLandmarkByName(target, o.landmark);
      if (lm) {
        destTx = lm.tx;
        destTy = lm.ty;
        arrivalLabel = `${target.name} @ ${lm.name}`;
      }
    } else if (Number.isFinite(o.tx) && Number.isFinite(o.ty)) {
      destTx = Math.round(o.tx);
      destTy = Math.round(o.ty);
    } else if (!o.useSpawn && (o.portalId || o.fromWorldId)) {
      landedPortal = findReturnPortalInWorld(target, o.portalId, o.fromWorldId, o.fromWorldName);
      if (landedPortal) {
        destTx = landedPortal.tx;
        destTy = landedPortal.ty;
      }
    }

    const safe = findSafeTeleportTile(target, destTx, destTy);
    player.x = safe.tx * TILE;
    player.y = safe.ty * TILE;
    player.prevX = player.x;
    player.prevY = player.y;
    player.lastSafePos = { x: player.x, y: player.y, valid: true };
    target.playerPos = { x: player.x, y: player.y };
    camera.x = player.x + player.w * 0.5;
    camera.y = player.y + player.h * 0.5 - PLAYER_CAM_Y_OFFSET;
    camera.lookAheadX = 0;
    camera.buildRecenter = false;
    runtime.teleportCd = 0.85;

    if (landedPortal && o.subType === 'DIRECTIONAL') {
      const destOrient = getTileOrient(target, 'main', landedPortal.key);
      const launch = transformOrientVec(0, -1, destOrient);
      player.vx = launch.x * 245;
      player.vy = launch.y !== 0 ? launch.y * 245 : -68;
      player.grounded = false;
    }

    savePrefsNow();
    saveWorldsNow(false);
    updateTopUI();
    renderWorld(1);
    if (worldsModal.classList.contains('open')) renderWorldsModal();

    emitWorldEvent('world:changed', {
      worldId: target.id,
      arrivalKind: arriveKind,
      color: fxMain,
      light: fxLight
    });

    await settleAndCloseWorldVeil(veilReadyAt);
    triggerPlayerTransition(arriveKind, { color: fxMain, light: fxLight });
    spawnBurstParticles(player.x + player.w * 0.5, player.y + player.h * 0.5, fxLight, 14, 78, fxMain);
    worldFX.interactRings.push({ x: player.x + player.w * 0.5, y: player.y + player.h * 0.5, timer: 0, maxTimer: 0.36 });
    if (o.toast) showToast(o.toast);
    return true;
  } finally {
    if (warpFadeOverlay) warpFadeOverlay.classList.remove('open');
    if (worldFX.charTransition && worldFX.charTransition.holdHiddenAfter) worldFX.charTransition = null;
    isSwitchingWorld = false;
  }
}

function getFilteredSortedRootWorlds() {
  const q = worldSearchQuery.trim().toLowerCase();
  const activeRoot = getRootWorld(getActiveWorld());
  const roots = state.worlds.filter(w => w && !w.parentWorldId);

  const list = roots.filter(w => {
    if (!q) return true;
    if (String(w.name || '').toLowerCase().includes(q)) return true;
    const subs = getSubareasOf(w.id);
    return subs.some(s => String(s.name || '').toLowerCase().includes(q));
  });

  const totalFamilyTiles = w => {
    let t = countWorldTiles(w);
    const subs = getSubareasOf(w.id);
    for (let i = 0; i < subs.length; i++) t += countWorldTiles(subs[i]);
    return t;
  };
  const latestFamilyTime = w => {
    let ts = w.updatedAt || 0;
    const subs = getSubareasOf(w.id);
    for (let i = 0; i < subs.length; i++) {
      if ((subs[i].updatedAt || 0) > ts) ts = subs[i].updatedAt || 0;
    }
    return ts;
  };

  const sorted = [...list];
  if (worldSortMode === 'NAME') {
    sorted.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { numeric: true }));
  } else if (worldSortMode === 'TILES') {
    sorted.sort((a, b) => {
      const diff = totalFamilyTiles(b) - totalFamilyTiles(a);
      if (diff !== 0) return diff;
      return latestFamilyTime(b) - latestFamilyTime(a);
    });
  } else if (worldSortMode === 'OLDEST') {
    sorted.sort((a, b) => (a.updatedAt || 0) - (b.updatedAt || 0));
  } else {
    sorted.sort((a, b) => {
      const aActive = Boolean(activeRoot && a.id === activeRoot.id);
      const bActive = Boolean(activeRoot && b.id === activeRoot.id);
      if (aActive && !bActive) return -1;
      if (bActive && !aActive) return 1;
      return latestFamilyTime(b) - latestFamilyTime(a);
    });
  }
  return sorted;
}

function startInlineWorldRename(w, nameEl) {
  const inp = document.createElement('input');
  inp.type = 'text';
  inp.className = 'inline-rename-input';
  inp.maxLength = 24;
  inp.value = w.name;
  nameEl.replaceWith(inp);
  inp.focus();
  inp.select();

  let done = false;
  const commit = saveChange => {
    if (done) return;
    done = true;
    if (saveChange) {
      const val = (inp.value || '').trim().toUpperCase().slice(0, 24);
      if (!val) {
        SFX.playError();
        showToast('WORLD NAME CANNOT BE EMPTY');
      } else if (val !== w.name) {
        w.name = val;
        markWorldEdited(w);
        saveWorldsNow(true);
        updateTopUI();
        if (w.id === state.activeWorldId) {
          emitWorldEvent('world:meta-changed', { kind: 'rename', name: val });
        }
      }
    }
    renderWorldsModal();
  };

  inp.addEventListener('blur', () => commit(true));
  inp.addEventListener('keydown', ev => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      ev.stopPropagation();
      commit(true);
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      commit(false);
    }
  });
  inp.addEventListener('click', ev => ev.stopPropagation());
}

export function renderWorldsModal() {
  const allRoots = state.worlds.filter(w => w && !w.parentWorldId);
  const subCount = state.worlds.length - allRoots.length;
  const visible = getFilteredSortedRootWorlds();
  const qLower = worldSearchQuery.trim().toLowerCase();

  if (worldsCountBadge) {
    if (qLower) {
      worldsCountBadge.textContent = `${visible.length} / ${allRoots.length}`;
    } else if (subCount > 0) {
      worldsCountBadge.textContent = `${allRoots.length} ${allRoots.length === 1 ? 'world' : 'worlds'} · ${subCount} ${subCount === 1 ? 'subarea' : 'subareas'}`;
    } else {
      worldsCountBadge.textContent = `${allRoots.length} ${allRoots.length === 1 ? 'world' : 'worlds'}`;
    }
  }
  if (worldSearchClearBtn) {
    worldSearchClearBtn.classList.toggle('visible', worldSearchQuery.length > 0);
  }

  worldsList.innerHTML = '';

  if (visible.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'worlds-empty';
    const msg = document.createElement('div');
    msg.textContent = `No worlds matching "${worldSearchQuery.trim()}"`;
    const clrBtn = document.createElement('button');
    clrBtn.type = 'button';
    clrBtn.className = 'btn';
    clrBtn.textContent = 'Clear Search';
    clrBtn.addEventListener('click', () => {
      worldSearchQuery = '';
      if (worldSearchInput) worldSearchInput.value = '';
      renderWorldsModal();
      if (worldSearchInput) worldSearchInput.focus();
    });
    empty.appendChild(msg);
    empty.appendChild(clrBtn);
    worldsList.appendChild(empty);
    return;
  }

  for (const w of visible) {
    const subs = getSubareasOf(w.id);
    const isDirectActive = w.id === state.activeWorldId;
    const activeSub = subs.find(s => s.id === state.activeWorldId) || null;
    const isActive = isDirectActive || Boolean(activeSub);
    const tiles = countWorldTiles(w);
    const bgmSp = w.bgmSpriteId ? getSpriteById(w.bgmSpriteId) : null;

    const card = document.createElement('div');
    card.className = 'world-card' + (isActive ? ' active' : '');
    card.dataset.worldId = w.id;

    // Top: crisp live pixel-art preview stage
    const stage = document.createElement('div');
    stage.className = 'world-preview-stage';

    const previewCanvas = document.createElement('canvas');
    previewCanvas.className = 'world-preview-canvas';
    renderWorldPreviewCanvas(w, previewCanvas);
    stage.appendChild(previewCanvas);

    if (isActive) {
      const activeBadge = document.createElement('span');
      activeBadge.className = 'world-badge-active';
      activeBadge.textContent = activeSub ? `In: ${activeSub.name.slice(0, 10)}` : 'Active';
      stage.appendChild(activeBadge);
    }

    const openBadge = document.createElement('span');
    openBadge.className = 'world-badge-open';
    openBadge.textContent = isDirectActive ? 'Resume' : 'Enter';
    stage.appendChild(openBadge);

    if (bgmSp && bgmSp.type === 'MUSIC') {
      const bgmBadge = document.createElement('span');
      bgmBadge.className = 'world-badge-bgm';
      bgmBadge.textContent = `♪ ${bgmSp.name}`;
      stage.appendChild(bgmBadge);
    }

    const tileBadge = document.createElement('span');
    tileBadge.className = 'world-badge-tiles';
    const wGrav = sanitizeWorldGravity(w.gravityScale);
    const gravTag = wGrav !== 1 ? ` · ${formatGravityLabel(wGrav)}` : '';
    tileBadge.textContent = `${tiles} ${tiles === 1 ? 'tile' : 'tiles'}${gravTag}`;
    stage.appendChild(tileBadge);

    // Bottom: name, updated timestamp, and compact actions
    const footer = document.createElement('div');
    footer.className = 'world-card-footer';

    const head = document.createElement('div');
    head.className = 'world-card-head';

    const nameEl = document.createElement('div');
    nameEl.className = 'world-card-name';
    nameEl.textContent = w.name;
    nameEl.title = w.name + ' (Double-click to rename)';
    nameEl.addEventListener('dblclick', e => {
      e.stopPropagation();
      startInlineWorldRename(w, nameEl);
    });

    const timeEl = document.createElement('span');
    timeEl.className = 'world-card-time';
    timeEl.textContent = formatWorldTime(w.updatedAt);

    head.appendChild(nameEl);
    head.appendChild(timeEl);

    const acts = document.createElement('div');
    acts.className = 'world-card-actions';

    const mapBtn = document.createElement('button');
    mapBtn.type = 'button';
    mapBtn.className = 'btn world-act-btn';
    mapBtn.textContent = 'Map';
    mapBtn.dataset.tip = 'Open interactive World Map & click-to-teleport';
    mapBtn.addEventListener('click', e => {
      e.stopPropagation();
      closeWorldsModal();
      emitWorldEvent('world:open-map', { worldId: w.id });
    });

    const renBtn = document.createElement('button');
    renBtn.type = 'button';
    renBtn.className = 'btn world-act-btn';
    renBtn.textContent = 'Ren';
    renBtn.dataset.tip = 'Rename world';
    renBtn.addEventListener('click', e => {
      e.stopPropagation();
      startInlineWorldRename(w, nameEl);
    });

    const dupBtn = document.createElement('button');
    dupBtn.type = 'button';
    dupBtn.className = 'btn world-act-btn';
    dupBtn.textContent = 'Dup';
    dupBtn.dataset.tip = 'Duplicate world (and its subareas)';
    dupBtn.addEventListener('click', e => {
      e.stopPropagation();
      const copyName = generateUniqueName(w.name, state.worlds.map(item => item.name), 24, false);
      const copyId = 'w_' + Date.now() + '_' + Math.floor(Math.random() * 9999);
      const nowDup = Date.now();
      const copy = sanitizeWorld({
        ...JSON.parse(JSON.stringify(w)),
        id: copyId,
        parentWorldId: null,
        name: copyName,
        updatedAt: nowDup,
        editedAt: nowDup
      }, state.worlds.length + 1);
      state.worlds.push(copy);
      for (let si = 0; si < subs.length; si++) {
        const subCopy = sanitizeWorld({
          ...JSON.parse(JSON.stringify(subs[si])),
          id: 'w_' + nowDup + '_' + Math.floor(Math.random() * 9999) + '_' + si,
          parentWorldId: copyId,
          updatedAt: nowDup,
          editedAt: nowDup
        }, state.worlds.length + 1);
        state.worlds.push(subCopy);
      }
      saveWorldsNow(true);
      renderWorldsModal();
      showToast('DUPLICATED AS ' + copy.name);
    });

    const expBtn = document.createElement('button');
    expBtn.type = 'button';
    expBtn.className = 'btn world-act-btn';
    expBtn.textContent = 'Exp';
    expBtn.dataset.tip = 'Export this world (with subareas & sprites) as JSON';
    expBtn.addEventListener('click', e => {
      e.stopPropagation();
      exportSingleWorld(w);
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn world-act-btn';
    delBtn.textContent = 'Del';
    delBtn.dataset.tip = subs.length > 0 ? `Delete world + ${subs.length} subarea(s) (click twice)` : 'Delete world (click twice)';
    if (allRoots.length <= 1) {
      delBtn.style.opacity = '0.38';
      delBtn.classList.add('disabled-soft');
      delBtn.dataset.tip = 'Keep at least 1 world';
    }
    delBtn.addEventListener('click', e => {
      e.stopPropagation();
      if (allRoots.length <= 1) {
        SFX.playError();
        showToast('CANNOT DELETE LAST WORLD');
        return;
      }
      if (delBtn.dataset.armed === '1') {
        const dropIds = new Set([w.id, ...subs.map(s => s.id)]);
        const wasActive = dropIds.has(state.activeWorldId);
        state.worlds = state.worlds.filter(item => !dropIds.has(item.id));
        if (wasActive) {
          const fallback = state.worlds.find(item => !item.parentWorldId) || state.worlds[0];
          state.activeWorldId = fallback.id;
          clearWorldHistory();
          loadWorldPlayerPos(getActiveWorld());
        }
        saveWorldsNow(true);
        savePrefsNow();
        SFX.playDelete();
        emitWorldEvent('storage:world-deleted', { worldIds: Array.from(dropIds) });
        if (wasActive) emitWorldEvent('world:changed', { worldId: state.activeWorldId });
        updateTopUI();
        renderWorldsModal();
        showToast(subs.length > 0 ? `DELETED ${w.name} (+${subs.length} SUBAREAS)` : `DELETED ${w.name}`);
      } else {
        delBtn.dataset.armed = '1';
        delBtn.classList.add('danger-confirm');
        delBtn.textContent = subs.length > 0 ? `+${subs.length}?` : 'Sure?';
        setTimeout(() => {
          if (delBtn.isConnected && delBtn.dataset.armed === '1') {
            delBtn.dataset.armed = '';
            delBtn.classList.remove('danger-confirm');
            delBtn.textContent = 'Del';
          }
        }, 2200);
      }
    });

    acts.appendChild(mapBtn);
    acts.appendChild(renBtn);
    acts.appendChild(dupBtn);
    acts.appendChild(expBtn);
    acts.appendChild(delBtn);

    footer.appendChild(head);
    footer.appendChild(acts);

    // Attached Subareas Strip (always visible with + SUB button)
    const subStrip = document.createElement('div');
    subStrip.className = 'world-subareas-strip';
    subStrip.addEventListener('click', e => e.stopPropagation());

    const subHead = document.createElement('div');
    subHead.className = 'world-subareas-head';
    const subLbl = document.createElement('span');
    subLbl.className = 'world-subareas-lbl';
    subLbl.textContent = subs.length > 0 ? `Subareas (${subs.length})` : 'Subareas';

    const addSubBtn = document.createElement('button');
    addSubBtn.type = 'button';
    addSubBtn.className = 'btn world-add-sub-btn';
    addSubBtn.textContent = '+ Sub';
    addSubBtn.dataset.tip = `Create a subarea inside ${w.name} (like an interior, cave, or secret room)`;
    addSubBtn.addEventListener('click', e => {
      e.stopPropagation();
      const created = createSubareaForWorld(w);
      if (created) {
        renderWorldsModal();
        showToast(`ADDED SUBAREA ${created.name}`);
      }
    });
    subHead.appendChild(subLbl);
    subHead.appendChild(addSubBtn);
    subStrip.appendChild(subHead);

    if (subs.length > 0) {
      const chipsWrap = document.createElement('div');
      chipsWrap.className = 'world-subareas-chips';
      for (let si = 0; si < subs.length; si++) {
        const sub = subs[si];
        const isSubActive = sub.id === state.activeWorldId;
        const isHit = Boolean(qLower && sub.name.toLowerCase().includes(qLower));
        const chip = document.createElement('div');
        chip.className = 'world-subarea-chip' + (isSubActive ? ' active' : '') + (isHit ? ' search-hit' : '');
        chip.title = `Click to enter ${w.name} / ${sub.name} (double-click name to rename)`;

        const sName = document.createElement('span');
        sName.className = 'world-subarea-name';
        sName.textContent = sub.name;
        sName.addEventListener('dblclick', ev => {
          ev.stopPropagation();
          startInlineWorldRename(sub, sName);
        });

        const sDel = document.createElement('button');
        sDel.type = 'button';
        sDel.className = 'world-subarea-del';
        sDel.textContent = '×';
        sDel.title = `Delete subarea ${sub.name} (click twice)`;
        sDel.addEventListener('click', ev => {
          ev.stopPropagation();
          if (sDel.dataset.armed === '1') {
            const wasSubActive = sub.id === state.activeWorldId;
            state.worlds = state.worlds.filter(item => item.id !== sub.id);
            if (wasSubActive) {
              state.activeWorldId = w.id;
              clearWorldHistory();
              loadWorldPlayerPos(w);
            }
            saveWorldsNow(true);
            savePrefsNow();
            SFX.playDelete();
            emitWorldEvent('storage:world-deleted', { worldIds: [sub.id] });
            if (wasSubActive) emitWorldEvent('world:changed', { worldId: state.activeWorldId });
            updateTopUI();
            renderWorldsModal();
            showToast(`DELETED SUBAREA ${sub.name}`);
          } else {
            sDel.dataset.armed = '1';
            sDel.classList.add('armed');
            sDel.textContent = '?';
            setTimeout(() => {
              if (sDel.isConnected && sDel.dataset.armed === '1') {
                sDel.dataset.armed = '';
                sDel.classList.remove('armed');
                sDel.textContent = '×';
              }
            }, 2200);
          }
        });

        chip.appendChild(sName);
        chip.appendChild(sDel);
        chip.addEventListener('click', () => switchWorld(sub.id));
        chipsWrap.appendChild(chip);
      }
      subStrip.appendChild(chipsWrap);
    }

    card.appendChild(stage);
    card.appendChild(footer);
    card.appendChild(subStrip);
    card.addEventListener('click', () => switchWorld(w.id));
    worldsList.appendChild(card);
  }
}

export function openWorldsModal() {
  saveWorldsNow(false);
  worldSearchQuery = '';
  if (worldSearchInput) worldSearchInput.value = '';
  if (worldSortSelect) {
    worldSortSelect.value = worldSortMode;
    syncCustomSelect(worldSortSelect);
  }
  renderWorldsModal();
  worldsModal.classList.add('open');
}

export function closeWorldsModal() {
  closeOpenCustomSelect(false);
  worldsModal.classList.remove('open');
}

/* =========================================================================
   INDIVIDUAL WORLD EXPORT & SAFE MERGE IMPORT (SELF-CONTAINED WORLD PACKS)
   Bundles only the sprites referenced by that world (including nested item
   references from Item Throwers & Transforming Big Things) and merges cleanly
   into existing libraries on import without overwriting existing worlds.
   ========================================================================= */
function collectReferencedSpritesForWorlds(worldList) {
  const seenIds = new Set();
  const queue = [];
  const enqueue = id => {
    if (typeof id !== 'string' || !id || id === STARTER_TILE_ID || seenIds.has(id)) return;
    seenIds.add(id);
    queue.push(id);
  };

  for (let wi = 0; wi < worldList.length; wi++) {
    const world = worldList[wi];
    if (!world) continue;
    if (world.bgmSpriteId) enqueue(world.bgmSpriteId);
    if (world.layers) {
      for (const layerName of ['bg', 'main', 'fg']) {
        const map = world.layers[layerName];
        if (!map) continue;
        for (const k in map) enqueue(map[k]);
      }
    }
  }

  const out = [];
  for (let i = 0; i < queue.length; i++) {
    const sp = getSpriteById(queue[i]);
    if (!sp) continue;
    out.push(serializeSprite(sp));
    if (sp.changingOpts && sp.changingOpts.throwItemId) {
      enqueue(sp.changingOpts.throwItemId);
    }
    if (sp.bigOpts && sp.bigOpts.giveItemId) {
      enqueue(sp.bigOpts.giveItemId);
    }
    if (sp.interactOpts && Array.isArray(sp.interactOpts.refs)) {
      for (let ri = 0; ri < sp.interactOpts.refs.length; ri++) {
        enqueue(sp.interactOpts.refs[ri] && sp.interactOpts.refs[ri].id);
      }
    }
    if (sp.holderOpts && Array.isArray(sp.holderOpts.items)) {
      for (let hi = 0; hi < sp.holderOpts.items.length; hi++) {
        enqueue(sp.holderOpts.items[hi]);
      }
    }
    if (sp.actOpts && sp.actOpts.spawnSpriteId) {
      enqueue(sp.actOpts.spawnSpriteId);
    }
  }
  return out;
}

function spriteSemanticSig(sp) {
  const s = serializeSprite(sp);
  delete s.createdAt;
  return JSON.stringify(s);
}

function makeWorldExportFilename(name) {
  const slug = String(name || 'world')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28) || 'world';
  return `spritelab_world_${slug}.json`;
}

export function exportSingleWorld(world) {
  if (!world) return;
  saveWorldsNow(false);
  const subs = !world.parentWorldId ? getSubareasOf(world.id) : [];
  const bundleList = [world, ...subs];
  const bundledSprites = collectReferencedSpritesForWorlds(bundleList);
  const payload = {
    format: 'spritelab_world',
    version: 3,
    exportedAt: new Date().toISOString(),
    world: JSON.parse(JSON.stringify(world)),
    subareas: subs.length > 0 ? JSON.parse(JSON.stringify(subs)) : undefined,
    sprites: bundledSprites
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = makeWorldExportFilename(world.name);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  const subNote = subs.length > 0 ? ` + ${subs.length} SUB` : '';
  showToast(`EXPORTED ${world.name}${subNote} (${bundledSprites.length} ${bundledSprites.length === 1 ? 'SPRITE' : 'SPRITES'})`);
}

function isSingleWorldExportPayload(data) {
  if (!data || typeof data !== 'object') return false;
  if (data.format === 'spritelab_world' && data.world && typeof data.world === 'object') return true;
  if (data.world && typeof data.world === 'object' && !Array.isArray(data.worlds)) return true;
  return false;
}

async function importWorldsAdditive(rawWorlds, rawSprites) {
  closeWorldsModal();
  const isMulti = rawWorlds.length > 1;
  showLoadingScreen(isMulti ? 'IMPORTING WORLDS...' : 'IMPORTING WORLD...', 8);
  await yieldFrame();

  const existingById = new Map();
  for (let i = 0; i < state.sprites.length; i++) {
    existingById.set(state.sprites[i].id, state.sprites[i]);
  }
  const usedIds = new Set(existingById.keys());
  const idRemap = new Map();
  const addedSprites = [];

  const listSp = Array.isArray(rawSprites) ? rawSprites : [];
  const totalSp = listSp.length;
  const chunk = Math.max(8, Math.ceil(totalSp / 5));

  for (let i = 0; i < totalSp; i++) {
    const sp = sanitizeSprite(listSp[i]);
    if (!sp) continue;
    const origId = sp.id;
    const existing = existingById.get(origId);
    if (existing) {
      if (spriteSemanticSig(existing) !== spriteSemanticSig(sp)) {
        let nextId = '';
        let guard = 0;
        do {
          nextId = `sp_${Date.now()}_${Math.floor(Math.random() * 99999)}_${guard++}`;
        } while (usedIds.has(nextId));
        sp.id = nextId;
        idRemap.set(origId, nextId);
        usedIds.add(nextId);
        state.sprites.push(sp);
        addedSprites.push(sp);
      }
    } else {
      usedIds.add(origId);
      state.sprites.push(sp);
      addedSprites.push(sp);
    }

    if ((i + 1) % chunk === 0 || i === totalSp - 1) {
      setLoadingProgress(14 + Math.round(((i + 1) / Math.max(1, totalSp)) * 38), `MERGING SPRITES (${i + 1}/${totalSp})...`);
      await yieldFrame();
    }
  }

  // Apply sprite ID remaps to nested sprite references (Item Throwers & Transforming Big Things)
  if (idRemap.size > 0) {
    for (let i = 0; i < addedSprites.length; i++) {
      const sp = addedSprites[i];
      if (sp.changingOpts && sp.changingOpts.throwItemId && idRemap.has(sp.changingOpts.throwItemId)) {
        sp.changingOpts.throwItemId = idRemap.get(sp.changingOpts.throwItemId);
      }
      if (sp.bigOpts && sp.bigOpts.giveItemId && idRemap.has(sp.bigOpts.giveItemId)) {
        sp.bigOpts.giveItemId = idRemap.get(sp.bigOpts.giveItemId);
      }
      if (sp.holderOpts && Array.isArray(sp.holderOpts.items)) {
        sp.holderOpts.items = sp.holderOpts.items.map(hid => idRemap.has(hid) ? idRemap.get(hid) : hid);
      }
    }
  }

  rebuildSpriteIndex();

  const existingWorldIds = new Set(state.worlds.map(w => w.id));
  const worldIdRemap = new Map();
  const importedWorlds = [];
  for (let i = 0; i < rawWorlds.length; i++) {
    const clone = JSON.parse(JSON.stringify(rawWorlds[i] || {}));
    const origWorldId = (typeof clone.id === 'string' && clone.id.trim()) ? clone.id.trim() : '';
    if (idRemap.size > 0 && clone.layers && typeof clone.layers === 'object') {
      for (const layerName of ['bg', 'main', 'fg']) {
        const map = clone.layers[layerName];
        if (!map || typeof map !== 'object') continue;
        for (const k in map) {
          if (idRemap.has(map[k])) map[k] = idRemap.get(map[k]);
        }
      }
    }
    if (idRemap.size > 0 && clone.bgmSpriteId && idRemap.has(clone.bgmSpriteId)) {
      clone.bgmSpriteId = idRemap.get(clone.bgmSpriteId);
    }

    let wId = origWorldId;
    if (!wId || existingWorldIds.has(wId)) {
      let guard = 0;
      do {
        wId = `w_${Date.now()}_${Math.floor(Math.random() * 99999)}_${guard++}`;
      } while (existingWorldIds.has(wId));
    }
    existingWorldIds.add(wId);
    if (origWorldId) worldIdRemap.set(origWorldId, wId);
    clone.id = wId;

    const rawName = (typeof clone.name === 'string' && clone.name.trim()) ? clone.name.trim().toUpperCase().slice(0, 24) : `WORLD ${state.worlds.length + 1}`;
    if (!clone.parentWorldId) {
      const takenNames = state.worlds.filter(item => !item.parentWorldId).map(item => item.name);
      clone.name = takenNames.includes(rawName) ? generateUniqueName(rawName, takenNames, 24, false) : rawName;
    } else {
      clone.name = rawName;
    }
    const nowImp = Date.now();
    clone.updatedAt = nowImp;
    clone.editedAt = nowImp;

    const sanitized = sanitizeWorld(clone, state.worlds.length + 1);
    state.worlds.push(sanitized);
    importedWorlds.push(sanitized);

    setLoadingProgress(56 + Math.round(((i + 1) / Math.max(1, rawWorlds.length)) * 22), `IMPORTING ${sanitized.name}...`);
    await yieldFrame();
  }

  for (let i = 0; i < importedWorlds.length; i++) {
    const iw = importedWorlds[i];
    if (iw.parentWorldId && worldIdRemap.has(iw.parentWorldId)) {
      iw.parentWorldId = worldIdRemap.get(iw.parentWorldId);
    }
  }
  normalizeWorldHierarchy(state.worlds);

  if (importedWorlds.length === 0) {
    hideLoadingScreen(true);
    SFX.playError();
    showToast('NO WORLD FOUND IN FILE');
    return;
  }

  state.activeWorldId = importedWorlds[0].id;
  migrateLegacyWorldSceneryToFarbacks();
  setLoadingProgress(84, `SYNCING ${importedWorlds[0].name}...`);
  clearWorldHistory();
  invalidateBgEffectIndex();
  loadWorldPlayerPos(getActiveWorld());
  saveSpritesNow();
  saveWorldsNow(true);
  savePrefsNow();
  emitWorldEvent('world:changed', { worldId: state.activeWorldId });
  updateTopUI();
  await yieldFrame();

  setLoadingProgress(94, 'BUILDING SPRITE DOCK...');
  renderSidebar();
  renderWorldsModal();
  renderWorld(1);
  setLoadingProgress(100, 'READY');
  await yieldFrame();
  hideLoadingScreen(false);

  const spNote = addedSprites.length > 0 ? ` (+${addedSprites.length} ${addedSprites.length === 1 ? 'SPRITE' : 'SPRITES'})` : '';
  if (importedWorlds.length === 1) {
    showToast(`IMPORTED ${importedWorlds[0].name}${spNote}`);
  } else {
    showToast(`IMPORTED ${importedWorlds.length} WORLDS${spNote}`);
  }
}

export function initWorldsUI() {
  onWorldEvent('world:warp-request', payload => {
    if (payload && payload.worldId) {
      warpToWorld(payload.worldId, payload);
    }
  });
  onWorldEvent('world:switch-request', payload => {
    if (payload && payload.worldId) {
      warpToWorld(payload.worldId, payload);
    }
  });

  openWorldsBtn.addEventListener('click', openWorldsModal);
  closeWorldsX.addEventListener('click', closeWorldsModal);
  closeWorldsBtn.addEventListener('click', closeWorldsModal);
  worldsModal.addEventListener('click', e => {
    if (e.target === worldsModal) closeWorldsModal();
  });

  if (worldSearchInput) {
    worldSearchInput.addEventListener('input', () => {
      worldSearchQuery = worldSearchInput.value || '';
      renderWorldsModal();
    });
  }

  if (worldSearchClearBtn) {
    worldSearchClearBtn.addEventListener('click', () => {
      worldSearchQuery = '';
      if (worldSearchInput) {
        worldSearchInput.value = '';
        worldSearchInput.focus();
      }
      renderWorldsModal();
    });
  }

  if (worldSortSelect) {
    worldSortSelect.addEventListener('change', () => {
      worldSortMode = worldSortSelect.value || 'RECENT';
      renderWorldsModal();
    });
  }

  newWorldBtn.addEventListener('click', () => {
    saveWorldsNow(false);
    const nextName = generateUniqueName('WORLD', state.worlds.map(w => w.name), 24, true);
    const created = createStarterWorld(nextName, null, true);
    state.worlds.push(created);
    state.activeWorldId = created.id;
    clearWorldHistory();
    loadWorldPlayerPos(created);
    saveWorldsNow(true);
    savePrefsNow();
    emitWorldEvent('world:changed', { worldId: created.id });
    updateTopUI();
    worldSearchQuery = '';
    if (worldSearchInput) worldSearchInput.value = '';
    renderWorldsModal();
    showToast('CREATED ' + created.name);
  });

  exportDataBtn.addEventListener('click', () => {
    saveWorldsNow(false);
    const payload = {
      version: 3,
      exportedAt: new Date().toISOString(),
      sprites: serializeSprites(),
      worlds: state.worlds,
      bodyMotionBars: state.bodyMotionBars || {},
      structures: sanitizeStructuresList(state.structures),
      tilesets: sanitizeTilesetsList(state.tilesets),
      profileCard: sanitizeProfileCard(state.profileCard)
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'spritelab_backup.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    showToast('EXPORTED JSON');
  });

  importDataBtn.addEventListener('click', () => {
    importFileInput.value = '';
    importFileInput.click();
  });

  importFileInput.addEventListener('change', e => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const data = JSON.parse(String(reader.result || '{}'));
        if (isSingleWorldExportPayload(data)) {
          const pack = [data.world, ...(Array.isArray(data.subareas) ? data.subareas : [])];
          await importWorldsAdditive(pack, data.sprites || []);
          return;
        }
        closeWorldsModal();
        showLoadingScreen('IMPORTING BACKUP...', 8);
        await yieldFrame();

        if (Array.isArray(data.sprites)) {
          const total = data.sprites.length;
          const imported = [];
          const chunk = Math.max(8, Math.ceil(total / 5));
          for (let i = 0; i < total; i++) {
            const sp = sanitizeSprite(data.sprites[i]);
            if (sp) imported.push(sp);
            if ((i + 1) % chunk === 0 || i === total - 1) {
              setLoadingProgress(12 + Math.round(((i + 1) / Math.max(1, total)) * 42), `IMPORTING SPRITES (${i + 1}/${total})...`);
              await yieldFrame();
            }
          }
          state.sprites = imported;
          rebuildSpriteIndex();

          // Re-validate equipped gear & selection against imported sprite library
          if (state.selectedSpriteId && !getSpriteById(state.selectedSpriteId)) {
            state.selectedSpriteId = null;
          }
          const eqBody = state.equippedBodyId ? getSpriteById(state.equippedBodyId) : null;
          if (!eqBody || eqBody.type !== 'BODY' || eqBody.subType === 'MOTION') {
            state.equippedBodyId = null;
          }
          const eqHold = state.equippedHoldableId ? getSpriteById(state.equippedHoldableId) : null;
          if (!eqHold || !(eqHold.type === 'HOLDABLE' || (eqHold.type === 'INSTRUMENT' && eqHold.subType === 'HOLDABLE'))) {
            state.equippedHoldableId = null;
          }
          const eqDyn = state.equippedDynamicId ? getSpriteById(state.equippedDynamicId) : null;
          if (!eqDyn || !isDynamicCompanion(eqDyn)) {
            state.equippedDynamicId = null;
          }
          const prevWear = state.equippedWearables ? { ...state.equippedWearables } : {};
          clearAllWearables();
          for (let i = 0; i < WEARABLE_SLOTS.length; i++) {
            const wid = prevWear[WEARABLE_SLOTS[i]];
            const wsp = wid ? getSpriteById(wid) : null;
            if (wsp && wsp.type === 'WEARABLE') equipWearableSprite(wsp);
          }
          if (data.bodyMotionBars && typeof data.bodyMotionBars === 'object') {
            const cleanBars = {};
            for (const [bKey, arr] of Object.entries(data.bodyMotionBars)) {
              const slots = sanitizeMotionBarIds(arr, sid => Boolean(getSpriteById(sid)));
              if (slots.length > 0) cleanBars[bKey] = slots;
            }
            state.bodyMotionBars = cleanBars;
          } else {
            pruneMotionBars();
          }
        }
        if (Array.isArray(data.structures)) {
          state.structures = sanitizeStructuresList(data.structures);
          state.selectedStructureId = null;
          state.structureFlipX = false;
        }
        if (Array.isArray(data.tilesets)) {
          state.tilesets = sanitizeTilesetsList(data.tilesets);
          state.selectedTilesetId = null;
          state.selectedTilesetSlot = -1;
        }
        if (data.profileCard && typeof data.profileCard === 'object') {
          state.profileCard = sanitizeProfileCard(data.profileCard);
          emitWorldEvent('cloud:profile-updated');
        }
        if (Array.isArray(data.worlds) && data.worlds.length > 0) {
          const totalW = data.worlds.length;
          const importedWorlds = [];
          for (let i = 0; i < totalW; i++) {
            const impW = sanitizeWorld(data.worlds[i], i + 1);
            markWorldEdited(impW);
            importedWorlds.push(impW);
            setLoadingProgress(56 + Math.round(((i + 1) / totalW) * 20), `IMPORTING WORLDS (${i + 1}/${totalW})...`);
            await yieldFrame();
          }
          state.worlds = importedWorlds;
          normalizeWorldHierarchy(state.worlds);
          const firstRoot = state.worlds.find(w => !w.parentWorldId) || state.worlds[0];
          state.activeWorldId = firstRoot.id;
        }
        migrateLegacyWorldSceneryToFarbacks();
        setLoadingProgress(82, 'SYNCING IMPORTED WORLD...');
        clearWorldHistory();
        invalidateBgEffectIndex();
        loadWorldPlayerPos(getActiveWorld());
        saveSpritesNow();
        saveWorldsNow(true);
        savePrefsNow();
        emitWorldEvent('world:changed', { worldId: state.activeWorldId });
        updateTopUI();
        await yieldFrame();

        setLoadingProgress(94, 'BUILDING SPRITE DOCK...');
        renderSidebar();
        if (state.motionBarOpen) renderMotionBar();
        emitWorldEvent('pocket:sync');
        renderWorldsModal();
        renderWorld(1);
        setLoadingProgress(100, 'READY');
        await yieldFrame();
        hideLoadingScreen(false);
        showToast('IMPORTED DATA');
      } catch (_) {
        hideLoadingScreen(true);
        SFX.playError();
        showToast('INVALID JSON FILE');
      }
    };
    reader.readAsText(file);
  });
}
