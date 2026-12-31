import { SFX } from '../audio.js';
import { getLiquidOpacity, getSpriteWorldDrawSize, isGearType, STARTER_TILE_ID, TILE } from '../constants.js';
import {
  closeWorldMapBtn,
  closeWorldMapX,
  mapAddSubareaBtn,
  mapAreaBreadcrumb,
  mapAreaList,
  mapBgmSelect,
  mapCanvasStage,
  mapCenterPlayerBtn,
  mapCoverWorldName,
  mapEnterAreaBtn,
  mapFoldCenterCanvas,
  mapFoldRightCanvas,
  mapHoverCoord,
  mapHoverDesc,
  mapOpenWorldsBtn,
  mapTogglePinsBtn,
  mapWaypointCount,
  mapWaypointList,
  mapZoomInBtn,
  mapZoomLabel,
  mapZoomOutBtn,
  openMapBtn,
  showToast,
  worldMapBox,
  worldMapCanvas,
  worldMapModal
} from '../dom.js';
import { emitWorldEvent, onWorldEvent } from '../events.js';
import { HUB_HOME_DEST_TOKEN, isHubWorld } from '../hubworld.js';
import { sampleWorldSkyColor } from '../farback.js';
import { teleportPlayerToTile } from '../fx.js';
import {
  findPlaceLandmarks,
  findPortalsInWorld,
  getActiveWorld,
  getRootWorld,
  getSpriteById,
  getWorldById,
  getWorldDisplayName,
  getWorldFamily,
  isVisitingWorld,
  player,
  state
} from '../state.js';
import { markWorldEdited, saveWorldsNow } from '../storage.js';
import { clamp, getTileFxColors, orientToTransform, starterTileCanvas } from '../utils.js';
import { getTileOrient } from '../world.js';
import { closeOpenCustomSelect, syncCustomSelect } from './selects.js';
import { countWorldTiles, createSubareaForWorld, openWorldsModal, warpToWorld } from './worlds.js';

/* =========================================================================
   INTERACTIVE WORLD MAP (WORLD PREVIEW & CLICK-TO-TELEPORT)
   ========================================================================= */
const MIN_TILE_PX = 2;
const MAX_TILE_PX = 28;

let previewWorldId = null;
let showPins = true;
let cachedSnap = null;
let hoverTile = null;
let focusPulse = null; // { tx, ty, startUiTime }
let dragState = null;
let foldState = 'closed'; // 'closed' | 'opening' | 'open' | 'closing'
let foldAnimTimer = 0;
let foldOpenRaf = 0;
let lastPulseDrawTime = 0;

const TRIFOLD_OPEN_MS = 440;
const TRIFOLD_CLOSE_MS = 310;

const view = {
  camTx: 0,
  camTy: 0,
  tilePx: 10,
  width: 640,
  height: 460,
  dpr: 1
};

function formatPortalDestLabel(raw) {
  const s = String(raw || '').replace(/\r?\n/g, ' ').trim();
  if (!s) return '';
  return s === HUB_HOME_DEST_TOKEN ? 'HOME WORLD' : s.toUpperCase();
}

function getPreviewWorld() {
  return getWorldById(previewWorldId) || getActiveWorld();
}

function parseLayerForMap(world, layerName) {
  const src = (world && world.layers && world.layers[layerName]) || {};
  const out = [];
  for (const key in src) {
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
    out.push({
      key,
      tx,
      ty,
      id,
      sp,
      orient: getTileOrient(world, layerName, key),
      color: isStarter ? '#586073' : getTileFxColors(sp, '#7c869c').main
    });
  }
  return out;
}

function buildMapSnapshot(world) {
  const bg = parseLayerForMap(world, 'bg');
  const main = parseLayerForMap(world, 'main');
  const fg = parseLayerForMap(world, 'fg');
  const places = findPlaceLandmarks(world);
  const portals = findPortalsInWorld(world);
  const mainMap = (world && world.layers && world.layers.main) || {};

  const lookup = new Map();
  for (let i = 0; i < bg.length; i++) {
    const e = bg[i];
    if (!e.sp || e.sp.type === 'FARBACK') continue;
    if (e.sp.type === 'PLACES') {
      const lbl = (e.sp.customText || e.sp.name || 'PLACE').replace(/\r?\n/g, ' ').trim().toUpperCase();
      lookup.set(e.key, `PLACE: ${lbl}`);
    } else if (!lookup.has(e.key)) {
      lookup.set(e.key, e.sp.name);
    }
  }
  for (let i = 0; i < main.length; i++) {
    const e = main[i];
    if (e.id === STARTER_TILE_ID) {
      lookup.set(e.key, 'STARTER BLOCK');
    } else if (e.sp) {
      if (e.sp.type === 'TRANSPORTING') {
        const dest = formatPortalDestLabel(e.sp.customText);
        lookup.set(e.key, dest ? `PORTAL → ${dest}` : `${e.sp.name} (PORTAL)`);
      } else {
        lookup.set(e.key, e.sp.name);
      }
    }
  }
  for (let i = 0; i < fg.length; i++) {
    const e = fg[i];
    if (e.sp && !lookup.has(e.key)) lookup.set(e.key, e.sp.name);
  }

  let minTx = Infinity;
  let maxTx = -Infinity;
  let minTy = Infinity;
  let maxTy = -Infinity;

  const includeBounds = (x0, y0, x1, y1) => {
    if (x0 < minTx) minTx = x0;
    if (x1 > maxTx) maxTx = x1;
    if (y0 < minTy) minTy = y0;
    if (y1 > maxTy) maxTy = y1;
  };

  const all = [bg, main, fg];
  for (let li = 0; li < all.length; li++) {
    const arr = all[li];
    for (let i = 0; i < arr.length; i++) {
      const e = arr[i];
      if (e.sp) {
        const mult = getSpriteWorldDrawSize(e.sp) / TILE;
        const x0 = e.tx - (mult - 1) * 0.5;
        const y0 = e.ty - (mult - 1);
        includeBounds(x0, y0, x0 + mult, y0 + mult);
      } else {
        includeBounds(e.tx, e.ty, e.tx + 1, e.ty + 1);
      }
    }
  }

  const sx = (world && world.spawn && Number.isFinite(world.spawn.x)) ? world.spawn.x : 0;
  const sy = (world && world.spawn && Number.isFinite(world.spawn.y)) ? world.spawn.y : 0;
  includeBounds(sx, sy, sx + 1, sy + 1);

  if (world && world.id === state.activeWorldId) {
    const ptx = player.x / TILE;
    const pty = player.y / TILE;
    includeBounds(ptx, pty, ptx + 1, pty + 1);
  }

  if (!Number.isFinite(minTx)) {
    minTx = -8;
    maxTx = 8;
    minTy = -6;
    maxTy = 6;
  }

  const sky = sampleWorldSkyColor(world);
  return {
    worldId: world.id,
    bg,
    main,
    fg,
    mainMap,
    places,
    portals,
    lookup,
    skyRgb: sky && sky.tint ? sky.tint : null,
    minTx,
    maxTx,
    minTy,
    maxTy
  };
}

function resizeMapCanvas() {
  if (!mapCanvasStage || !worldMapCanvas) return;
  const cw = mapCanvasStage.clientWidth;
  const ch = mapCanvasStage.clientHeight;
  const rect = (!cw || !ch) ? mapCanvasStage.getBoundingClientRect() : null;
  view.width = Math.max(120, Math.floor(cw || (rect ? rect.width : 640)));
  view.height = Math.max(120, Math.floor(ch || (rect ? rect.height : 460)));
  view.dpr = Math.min(window.devicePixelRatio || 1, 2);
  const nextW = Math.floor(view.width * view.dpr);
  const nextH = Math.floor(view.height * view.dpr);
  if (worldMapCanvas.width !== nextW || worldMapCanvas.height !== nextH) {
    worldMapCanvas.width = nextW;
    worldMapCanvas.height = nextH;
  }
}

/* Copies the live rendered map ONCE at exact 1:1 DPR onto the 3D-folding Center & Right leaves
   so the GPU composites pixel-identical textures during the fold with zero handoff sharpness pop */
function syncTrifoldSlices() {
  if (!worldMapCanvas || !mapFoldCenterCanvas || !mapFoldRightCanvas) return;
  const fullW = worldMapCanvas.width;
  const fullH = worldMapCanvas.height;
  if (fullW < 2 || fullH < 2) return;
  const halfW = Math.floor(fullW * 0.5);
  const rightW = Math.max(1, fullW - halfW);

  if (mapFoldCenterCanvas.width !== halfW || mapFoldCenterCanvas.height !== fullH) {
    mapFoldCenterCanvas.width = halfW;
    mapFoldCenterCanvas.height = fullH;
  }
  if (mapFoldRightCanvas.width !== rightW || mapFoldRightCanvas.height !== fullH) {
    mapFoldRightCanvas.width = rightW;
    mapFoldRightCanvas.height = fullH;
  }

  const cCtx = mapFoldCenterCanvas.getContext('2d');
  if (cCtx) {
    cCtx.imageSmoothingEnabled = false;
    cCtx.clearRect(0, 0, halfW, fullH);
    cCtx.drawImage(worldMapCanvas, 0, 0, halfW, fullH, 0, 0, halfW, fullH);
  }

  const rCtx = mapFoldRightCanvas.getContext('2d');
  if (rCtx) {
    rCtx.imageSmoothingEnabled = false;
    rCtx.clearRect(0, 0, rightW, fullH);
    rCtx.drawImage(worldMapCanvas, halfW, 0, rightW, fullH, 0, 0, rightW, fullH);
  }
}

function releaseTrifoldSliceBuffers() {
  if (mapFoldCenterCanvas && (mapFoldCenterCanvas.width > 1 || mapFoldCenterCanvas.height > 1)) {
    mapFoldCenterCanvas.width = 1;
    mapFoldCenterCanvas.height = 1;
  }
  if (mapFoldRightCanvas && (mapFoldRightCanvas.width > 1 || mapFoldRightCanvas.height > 1)) {
    mapFoldRightCanvas.width = 1;
    mapFoldRightCanvas.height = 1;
  }
}

function updateZoomLabel() {
  if (!mapZoomLabel) return;
  mapZoomLabel.textContent = `${Math.round(view.tilePx)}PX`;
}

function fitMapToWorld() {
  if (!cachedSnap) return;
  const spanX = Math.max(10, cachedSnap.maxTx - cachedSnap.minTx);
  const spanY = Math.max(8, cachedSnap.maxTy - cachedSnap.minTy);
  const padX = Math.max(4, spanX * 0.14);
  const padY = Math.max(3, spanY * 0.16);
  const fitPx = Math.min(view.width / (spanX + padX * 2), view.height / (spanY + padY * 2));
  view.tilePx = clamp(Math.floor(fitPx * 2) / 2, MIN_TILE_PX, 18);
  view.camTx = (cachedSnap.minTx + cachedSnap.maxTx) * 0.5;
  view.camTy = (cachedSnap.minTy + cachedSnap.maxTy) * 0.5;
  updateZoomLabel();
  renderWorldMapCanvas();
}

function centerMapOnTile(tx, ty, pulse = true) {
  view.camTx = tx + 0.5;
  view.camTy = ty + 0.5;
  if (view.tilePx < 8) {
    view.tilePx = 12;
    updateZoomLabel();
  }
  if (pulse) {
    focusPulse = { tx, ty, startUiTime: state.uiTime };
  }
  renderWorldMapCanvas();
}

function screenToMapTile(sx, sy) {
  const worldTx = view.camTx + (sx - view.width * 0.5) / view.tilePx;
  const worldTy = view.camTy + (sy - view.height * 0.5) / view.tilePx;
  return { tx: Math.floor(worldTx), ty: Math.floor(worldTy) };
}

function tileToMapScreen(tx, ty) {
  return {
    x: view.width * 0.5 + (tx - view.camTx) * view.tilePx,
    y: view.height * 0.5 + (ty - view.camTy) * view.tilePx
  };
}

function drawOrientedTile(ctx, img, dx, dy, dw, dh, orient, alpha = 1) {
  if (!img) return;
  const x0 = Math.round(dx);
  const y0 = Math.round(dy);
  const w = Math.max(1, Math.round(dx + dw) - x0);
  const h = Math.max(1, Math.round(dy + dh) - y0);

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

function drawMapPill(ctx, cx, y, text, borderCol, bgCol, textCol, placedRects = null) {
  ctx.save();
  ctx.font = '16px "Pixellari", monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  const metrics = ctx.measureText(text);
  const pw = Math.ceil(metrics.width) + 10;
  const ph = 18;
  const rx = Math.round(clamp(cx - pw * 0.5, 6, view.width - pw - 6));
  let ry = Math.round(clamp(y - ph, 6, view.height - ph - 38));
  if (Array.isArray(placedRects)) {
    for (let attempt = 0; attempt < 5; attempt++) {
      let hit = false;
      for (let i = 0; i < placedRects.length; i++) {
        const r = placedRects[i];
        if (rx < r.x + r.w + 2 && rx + pw + 2 > r.x && ry < r.y + r.h + 2 && ry + ph + 2 > r.y) {
          hit = true;
          ry = Math.max(6, r.y - ph - 2);
          break;
        }
      }
      if (!hit) break;
    }
    placedRects.push({ x: rx, y: ry, w: pw, h: ph });
  }
  ctx.fillStyle = bgCol;
  ctx.fillRect(rx, ry, pw, ph);
  ctx.strokeStyle = borderCol;
  ctx.lineWidth = 1;
  ctx.strokeRect(rx + 0.5, ry + 0.5, pw - 1, ph - 1);
  ctx.fillStyle = textCol;
  ctx.fillText(text, rx + pw * 0.5, ry + ph * 0.5 + 1);
  ctx.restore();
}

export function renderWorldMapCanvas() {
  if (!worldMapModal || !worldMapModal.classList.contains('open')) return;
  if (!worldMapCanvas || !cachedSnap) return;
  const world = getPreviewWorld();
  if (!world) return;

  const ctx = worldMapCanvas.getContext('2d');
  ctx.save();
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  ctx.imageSmoothingEnabled = false;

  const W = view.width;
  const H = view.height;
  const tPx = view.tilePx;
  const originX = W * 0.5 - view.camTx * tPx;
  const originY = H * 0.5 - view.camTy * tPx;

  // 1. Dark-studio abyss + subtle sky tint
  ctx.fillStyle = '#0d0e11';
  ctx.fillRect(0, 0, W, H);
  if (cachedSnap.skyRgb) {
    const { r, g, b } = cachedSnap.skyRgb;
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.24)`);
    grad.addColorStop(0.6, `rgba(${r}, ${g}, ${b}, 0.08)`);
    grad.addColorStop(1, 'rgba(13, 14, 17, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  }

  // 2. Crisp pixel grid (adaptive density)
  const gridTiles = tPx >= 10 ? 1 : (tPx >= 4.5 ? 4 : 10);
  const stepPx = gridTiles * tPx;
  if (stepPx >= 8) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.032)';
    const gx0 = ((originX % stepPx) + stepPx) % stepPx;
    const gy0 = ((originY % stepPx) + stepPx) % stepPx;
    for (let x = gx0; x < W; x += stepPx) ctx.fillRect(Math.round(x), 0, 1, H);
    for (let y = gy0; y < H; y += stepPx) ctx.fillRect(0, Math.round(y), W, 1);
  }

  // Subtle origin axis cross (0, 0)
  ctx.fillStyle = 'rgba(242, 140, 56, 0.08)';
  if (originX >= 0 && originX <= W) ctx.fillRect(Math.round(originX), 0, 1, H);
  if (originY >= 0 && originY <= H) ctx.fillRect(0, Math.round(originY), W, 1);

  const inView = (dx, dy, dw, dh) => (dx + dw) >= -tPx && dx <= W + tPx && (dy + dh) >= -tPx && dy <= H + tPx;
  const macroMode = tPx < 5;

  // 3. BG Layer (BACK, BIG_THING back, LIGHT blobs, PLACES)
  const bg = cachedSnap.bg;
  for (let i = 0; i < bg.length; i++) {
    const e = bg[i];
    const sp = e.sp;
    if (!sp || sp.type === 'FARBACK') continue;

    if (sp.type === 'LIGHT') {
      const cx = originX + (e.tx + 0.5) * tPx;
      const cy = originY + (e.ty + 0.5) * tPx;
      const rad = Math.max(12, tPx * (sp.subType === 'LIGHT GLOW' ? 3.2 : 4.5));
      if (!inView(cx - rad, cy - rad, rad * 2, rad * 2)) continue;
      const col = sp.lightColor || (sp.palette && sp.palette[0]) || '#f28c38';
      ctx.save();
      ctx.globalAlpha = 0.16;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      continue;
    }

    const mult = getSpriteWorldDrawSize(sp) / TILE;
    const dw = tPx * mult;
    const dh = tPx * mult;
    const dx = originX + (e.tx + 0.5) * tPx - dw * 0.5;
    const dy = originY + (e.ty + 1) * tPx - dh;
    const alpha = sp.type === 'BACK' && sp.subType === 'FAR BACK' ? 0.5 : (sp.type === 'ENVIRONMENT' ? 0.35 : 0.82);
    if (!inView(dx, dy, dw, dh)) continue;

    if (macroMode) {
      ctx.save();
      ctx.globalAlpha = alpha * 0.72;
      ctx.fillStyle = e.color;
      ctx.fillRect(Math.round(dx), Math.round(dy), Math.max(1, Math.ceil(dw)), Math.max(1, Math.ceil(dh)));
      ctx.restore();
    } else {
      const img = sp._canvases && sp._canvases[0];
      if (img) drawOrientedTile(ctx, img, dx, dy, dw, dh, e.orient, alpha);
    }
  }

  // 4. MAIN Layer
  const main = cachedSnap.main;
  const mainMap = cachedSnap.mainMap;
  for (let i = 0; i < main.length; i++) {
    const e = main[i];
    if (e.sp && e.sp.type === 'CAMERA' && (!e.sp.camOpts || e.sp.camOpts.hideInPlay !== false)) continue;
    const mult = e.sp ? (getSpriteWorldDrawSize(e.sp) / TILE) : 1;
    const dw = tPx * mult;
    const dh = tPx * mult;
    const dx = originX + (e.tx + 0.5) * tPx - dw * 0.5;
    const dy = originY + (e.ty + 1) * tPx - dh;
    if (!inView(dx, dy, dw, dh)) continue;

    const liqAlpha = (e.sp && e.sp.type === 'LIQUID') ? getLiquidOpacity(e.sp) : 1;
    if (liqAlpha <= 0.001) continue;

    if (macroMode) {
      const prevA = ctx.globalAlpha;
      if (liqAlpha < 0.999) ctx.globalAlpha = prevA * liqAlpha;
      ctx.fillStyle = e.color;
      ctx.fillRect(Math.round(dx), Math.round(dy), Math.max(1, Math.ceil(dw)), Math.max(1, Math.ceil(dh)));
      if (liqAlpha < 0.999) ctx.globalAlpha = prevA;
    } else {
      const img = e.id === STARTER_TILE_ID ? starterTileCanvas : (e.sp && e.sp._canvases && e.sp._canvases[0]);
      if (img) drawOrientedTile(ctx, img, dx, dy, dw, dh, e.orient, liqAlpha);
    }

    if (e.sp && e.sp.type === 'LIQUID') {
      const aboveId = mainMap[`${e.tx},${e.ty - 1}`];
      const aboveSp = aboveId && aboveId !== STARTER_TILE_ID ? getSpriteById(aboveId) : null;
      if (!aboveSp || aboveSp.type !== 'LIQUID') {
        ctx.fillStyle = `rgba(235, 248, 255, ${(0.48 * liqAlpha).toFixed(3)})`;
        ctx.fillRect(Math.round(dx), Math.round(dy), Math.max(1, Math.ceil(dw)), Math.max(1, Math.round(tPx * 0.14)));
      }
    }
  }

  // 5. FG Layer
  const fg = cachedSnap.fg;
  for (let i = 0; i < fg.length; i++) {
    const e = fg[i];
    if (!e.sp) continue;
    const mult = getSpriteWorldDrawSize(e.sp) / TILE;
    const dw = tPx * mult;
    const dh = tPx * mult;
    const dx = originX + (e.tx + 0.5) * tPx - dw * 0.5;
    const dy = originY + (e.ty + 1) * tPx - dh;
    if (!inView(dx, dy, dw, dh)) continue;
    if (macroMode) {
      ctx.fillStyle = e.color;
      ctx.fillRect(Math.round(dx), Math.round(dy), Math.max(1, Math.ceil(dw)), Math.max(1, Math.ceil(dh)));
    } else {
      const img = e.sp._canvases && e.sp._canvases[0];
      if (img) drawOrientedTile(ctx, img, dx, dy, dw, dh, e.orient, 1);
    }
  }

  // 6. Interactive Waypoint Pins (Spawn, PLACES, TRANSPORTING Portals, Player)
  const placedPills = [];
  if (showPins) {
    // World Spawn Pin
    const sx = (world.spawn && Number.isFinite(world.spawn.x)) ? world.spawn.x : 0;
    const sy = (world.spawn && Number.isFinite(world.spawn.y)) ? world.spawn.y : 0;
    const spPos = tileToMapScreen(sx + 0.5, sy + 0.5);
    if (inView(spPos.x - 16, spPos.y - 16, 32, 32)) {
      const px = Math.round(spPos.x);
      const py = Math.round(spPos.y);
      ctx.fillStyle = '#0d0e11';
      ctx.fillRect(px - 5, py - 5, 10, 10);
      ctx.fillStyle = '#7be098';
      ctx.fillRect(px - 4, py - 1, 8, 2);
      ctx.fillRect(px - 1, py - 4, 2, 8);
      if (tPx >= 7) {
        drawMapPill(ctx, px, py - 8, 'SPAWN', '#488d5d', 'rgba(13, 18, 16, 0.9)', '#b5f3c8', placedPills);
      }
    }

    // TRANSPORTING Portals
    for (let i = 0; i < cachedSnap.portals.length; i++) {
      const p = cachedSnap.portals[i];
      const pos = tileToMapScreen(p.tx + 0.5, p.ty + 0.5);
      if (!inView(pos.x - 24, pos.y - 24, 48, 48)) continue;
      const px = Math.round(pos.x);
      const py = Math.round(pos.y);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(Math.PI * 0.25);
      ctx.fillStyle = '#0d0e11';
      ctx.fillRect(-5, -5, 10, 10);
      ctx.fillStyle = '#6fd3ff';
      ctx.fillRect(-3.5, -3.5, 7, 7);
      ctx.fillStyle = '#e7f8ff';
      ctx.fillRect(-1.5, -1.5, 3, 3);
      ctx.restore();

      const destLabel = formatPortalDestLabel(p.dest);
      const tag = destLabel ? `→ ${destLabel.slice(0, 16)}` : '';
      if (tag && tPx >= 5) {
        drawMapPill(ctx, px, py - 9, tag, '#4caad6', 'rgba(12, 20, 26, 0.92)', '#bcecff', placedPills);
      }
    }

    // PLACES Named Landmarks
    for (let i = 0; i < cachedSnap.places.length; i++) {
      const lm = cachedSnap.places[i];
      const pos = tileToMapScreen(lm.tx + 0.5, lm.ty + 0.5);
      if (!inView(pos.x - 40, pos.y - 32, 80, 64)) continue;
      const px = Math.round(pos.x);
      const py = Math.round(pos.y);
      ctx.fillStyle = '#0d0e11';
      ctx.fillRect(px - 4, py - 4, 8, 8);
      ctx.fillStyle = '#f28c38';
      ctx.fillRect(px - 3, py - 3, 6, 6);
      drawMapPill(ctx, px, py - 8, lm.name.slice(0, 20), '#f28c38', 'rgba(22, 20, 17, 0.92)', '#f6e4d2', placedPills);
    }
  }

  // 7. Pulsing Player Beacon ("YOU") on Active Area
  if (world.id === state.activeWorldId) {
    const ptx = (player.x + player.w * 0.5) / TILE;
    const pty = (player.y + player.h * 0.5) / TILE;
    const pos = tileToMapScreen(ptx, pty);
    const pulse = (state.uiTime * 1.9) % 1;
    const ringR = 5 + pulse * 14;
    ctx.save();
    ctx.strokeStyle = `rgba(242, 140, 56, ${(1 - pulse) * 0.85})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, ringR, 0, Math.PI * 2);
    ctx.stroke();

    const px = Math.round(pos.x);
    const py = Math.round(pos.y);
    ctx.fillStyle = '#0d0e11';
    ctx.fillRect(px - 5, py - 5, 10, 10);
    ctx.fillStyle = '#f28c38';
    ctx.fillRect(px - 4, py - 4, 8, 8);
    ctx.fillStyle = '#fff5e6';
    ctx.fillRect(px - 2, py - 2, 4, 4);
    ctx.restore();
    if (showPins) {
      drawMapPill(ctx, px, py - 10, 'YOU', '#f28c38', 'rgba(242, 140, 56, 0.96)', '#111215', placedPills);
    }
  }

  // 8. Waypoint Focus Pulse Ring
  if (focusPulse) {
    const age = state.uiTime - focusPulse.startUiTime;
    if (age >= 1.2) {
      focusPulse = null;
    } else {
      const p = age / 1.2;
      const pos = tileToMapScreen(focusPulse.tx + 0.5, focusPulse.ty + 0.5);
      ctx.save();
      ctx.strokeStyle = `rgba(255, 224, 168, ${(1 - p) * 0.95})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, 6 + p * 26, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 9. Hover Tile Target Reticle
  if (hoverTile && !dragState) {
    const hPos = tileToMapScreen(hoverTile.tx, hoverTile.ty);
    const sz = Math.max(6, Math.round(tPx));
    const rx = Math.round(tPx < 6 ? (hPos.x + tPx * 0.5 - sz * 0.5) : hPos.x);
    const ry = Math.round(tPx < 6 ? (hPos.y + tPx * 0.5 - sz * 0.5) : hPos.y);
    ctx.save();
    ctx.strokeStyle = '#ffbe7b';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(rx + 0.5, ry + 0.5, sz - 1, sz - 1);
    ctx.fillStyle = 'rgba(242, 140, 56, 0.16)';
    ctx.fillRect(rx, ry, sz, sz);
    ctx.restore();
  }

  ctx.restore();
}

function updateHoverHud() {
  if (!mapHoverCoord || !mapHoverDesc) return;
  const world = getPreviewWorld();
  if (!hoverTile || !cachedSnap) {
    mapHoverCoord.textContent = world ? world.name : 'MAP';
    mapHoverDesc.textContent = '';
    mapHoverDesc.style.display = 'none';
    return;
  }
  mapHoverCoord.textContent = `X:${hoverTile.tx} Y:${hoverTile.ty}`;
  const info = cachedSnap.lookup.get(`${hoverTile.tx},${hoverTile.ty}`);
  const isDiffArea = world && world.id !== state.activeWorldId;
  const desc = info || (isDiffArea ? `→ ${world.name}` : '');
  mapHoverDesc.textContent = desc;
  mapHoverDesc.style.display = desc ? '' : 'none';
}

function renderMapRail() {
  const world = getPreviewWorld();
  if (!world) return;
  const activeWorld = getActiveWorld();
  const family = getWorldFamily(world);
  const root = getRootWorld(world);

  if (mapAreaBreadcrumb) {
    mapAreaBreadcrumb.textContent = getWorldDisplayName(world);
  }
  if (mapCoverWorldName) {
    mapCoverWorldName.textContent = getWorldDisplayName(world);
  }
  if (mapEnterAreaBtn) {
    const isDifferent = world.id !== activeWorld.id;
    mapEnterAreaBtn.style.display = isDifferent ? 'inline-flex' : 'none';
    if (isDifferent) {
      mapEnterAreaBtn.textContent = `ENTER ${world.name.slice(0, 14)}`;
    }
  }
  if (mapCenterPlayerBtn) {
    mapCenterPlayerBtn.style.display = (world.id === activeWorld.id) ? 'inline-flex' : 'none';
  }
  const hubReadonly = isHubWorld(world);
  const visitingReadonly = isVisitingWorld(world);
  const readonlyArea = hubReadonly || visitingReadonly;
  if (mapAddSubareaBtn) {
    mapAddSubareaBtn.style.display = readonlyArea ? 'none' : '';
  }

  // 1. Areas & Subareas list
  if (mapAreaList) {
    mapAreaList.innerHTML = '';
    for (let i = 0; i < family.length; i++) {
      const area = family[i];
      const isSub = Boolean(area.parentWorldId);
      const isPreview = area.id === world.id;
      const isHere = area.id === activeWorld.id;
      const tiles = countWorldTiles(area);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'map-area-item' + (isSub ? ' subarea' : '') + (isPreview ? ' previewing' : '');
      btn.title = `${getWorldDisplayName(area)} (${tiles} tiles)`;

      const nameSpan = document.createElement('span');
      nameSpan.className = 'map-area-item-name';
      nameSpan.textContent = isSub ? `> ${area.name}` : area.name;

      const meta = document.createElement('span');
      meta.className = 'map-area-item-meta';
      if (isHere) {
        const dot = document.createElement('span');
        dot.className = 'map-here-dot';
        dot.title = 'You are here';
        meta.appendChild(dot);
      }
      const cnt = document.createElement('span');
      cnt.textContent = String(tiles);
      meta.appendChild(cnt);

      btn.appendChild(nameSpan);
      btn.appendChild(meta);
      btn.addEventListener('click', () => {
        if (area.id !== previewWorldId) {
          selectMapWorld(area.id);
        }
      });
      mapAreaList.appendChild(btn);
    }
  }

  // 2. Area BGM Picker
  if (mapBgmSelect) {
    const musicSprites = state.sprites.filter(sp => sp && sp.type === 'MUSIC');
    const activeBgmSp = (world && world.bgmSpriteId) ? getSpriteById(world.bgmSpriteId) : null;
    const isBuiltinBgm = Boolean(activeBgmSp && activeBgmSp.type === 'MUSIC' && !musicSprites.some(m => m.id === activeBgmSp.id));
    mapBgmSelect.innerHTML = '';
    const defOpt = document.createElement('option');
    defOpt.value = '';
    defOpt.textContent = 'DEFAULT AMBIENT';
    mapBgmSelect.appendChild(defOpt);
    if (isBuiltinBgm) {
      const bOpt = document.createElement('option');
      bOpt.value = activeBgmSp.id;
      bOpt.textContent = `♪ ${activeBgmSp.name}`;
      mapBgmSelect.appendChild(bOpt);
    }
    for (let i = 0; i < musicSprites.length; i++) {
      const m = musicSprites[i];
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = `♪ ${m.name}`;
      mapBgmSelect.appendChild(opt);
    }
    mapBgmSelect.value = (activeBgmSp && activeBgmSp.type === 'MUSIC') ? activeBgmSp.id : '';
    syncCustomSelect(mapBgmSelect);
  }

  // 3. Landmarks & Portals list
  if (mapWaypointList && cachedSnap) {
    mapWaypointList.innerHTML = '';
    const items = [];
    const sx = (world.spawn && Number.isFinite(world.spawn.x)) ? world.spawn.x : 0;
    const sy = (world.spawn && Number.isFinite(world.spawn.y)) ? world.spawn.y : 0;
    items.push({ kind: 'spawn', name: 'WORLD SPAWN', sub: `X:${sx} Y:${sy}`, tx: sx, ty: sy, toast: `WARPED TO ${world.name} SPAWN` });

    for (let i = 0; i < cachedSnap.places.length; i++) {
      const lm = cachedSnap.places[i];
      items.push({ kind: 'place', name: lm.name, sub: `PLACE · X:${lm.tx} Y:${lm.ty}`, tx: lm.tx, ty: lm.ty, toast: `WARPED TO ${lm.name}` });
    }
    for (let i = 0; i < cachedSnap.portals.length; i++) {
      const p = cachedSnap.portals[i];
      const destLabel = formatPortalDestLabel(p.dest);
      const destTxt = destLabel ? `→ ${destLabel}` : `PORTAL · X:${p.tx} Y:${p.ty}`;
      items.push({ kind: 'portal', name: p.sp.name, sub: destTxt, tx: p.tx, ty: p.ty, toast: `WARPED TO ${p.sp.name}` });
    }

    if (mapWaypointCount) mapWaypointCount.textContent = String(items.length - 1);

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const row = document.createElement('div');
      row.className = 'map-wp-row';

      const dot = document.createElement('span');
      dot.className = 'map-wp-dot ' + it.kind;

      const info = document.createElement('div');
      info.className = 'map-wp-info';
      const nEl = document.createElement('div');
      nEl.className = 'map-wp-name';
      nEl.textContent = it.name;
      const sEl = document.createElement('div');
      sEl.className = 'map-wp-sub';
      sEl.textContent = it.sub;
      info.appendChild(nEl);
      info.appendChild(sEl);

      const goBtn = document.createElement('button');
      goBtn.type = 'button';
      goBtn.className = 'btn map-wp-go';
      goBtn.textContent = 'GO';
      goBtn.title = `Teleport to ${it.name}`;
      goBtn.addEventListener('click', e => {
        e.stopPropagation();
        teleportFromMapTo(world, it.tx, it.ty, it.toast);
      });

      row.appendChild(dot);
      row.appendChild(info);
      row.appendChild(goBtn);
      row.addEventListener('click', () => centerMapOnTile(it.tx, it.ty, true));
      row.addEventListener('dblclick', () => teleportFromMapTo(world, it.tx, it.ty, it.toast));
      mapWaypointList.appendChild(row);
    }

    if (items.length === 1 && root) {
      const tip = document.createElement('div');
      tip.className = 'map-wp-empty';
      tip.textContent = 'NO LANDMARKS YET';
      mapWaypointList.appendChild(tip);
    }
  }
}

function teleportFromMapTo(world, tx, ty, customToast = null) {
  if (!world) return;
  closeWorldMap({ immediate: true });
  if (world.id === state.activeWorldId) {
    const label = customToast || `WARPED TO (${tx}, ${ty})`;
    teleportPlayerToTile(world, tx, ty, { toast: label });
    saveWorldsNow(false);
  } else {
    warpToWorld(world.id, {
      tx,
      ty,
      toast: customToast || `WARPED TO ${world.name} (${tx}, ${ty})`
    });
  }
}

export function selectMapWorld(worldId) {
  const target = getWorldById(worldId) || getActiveWorld();
  if (!target) return;
  previewWorldId = target.id;
  cachedSnap = buildMapSnapshot(target);
  hoverTile = null;
  focusPulse = null;
  renderMapRail();
  fitMapToWorld();
  updateHoverHud();
}

export function isWorldMapOpen() {
  return Boolean(worldMapModal && worldMapModal.classList.contains('open') && foldState !== 'closing');
}

function clearFoldTimers() {
  if (foldAnimTimer) {
    clearTimeout(foldAnimTimer);
    foldAnimTimer = 0;
  }
  if (foldOpenRaf) {
    cancelAnimationFrame(foldOpenRaf);
    foldOpenRaf = 0;
  }
}

export function openWorldMap(worldId = null) {
  if (!worldMapModal) return;
  clearFoldTimers();
  const target = (worldId ? getWorldById(worldId) : null) || getActiveWorld();
  previewWorldId = target.id;
  cachedSnap = buildMapSnapshot(target);
  hoverTile = null;
  focusPulse = null;
  dragState = null;
  foldState = 'opening';

  worldMapModal.classList.remove('is-closing');
  worldMapModal.classList.add('open', 'is-opening');
  if (worldMapBox) {
    worldMapBox.classList.remove('is-closing', 'is-flat');
    worldMapBox.classList.add('is-folding', 'is-folded-start');
  }
  if (mapTogglePinsBtn) mapTogglePinsBtn.classList.toggle('active', showPins);

  // Measure, render, and snapshot the static 1x fold slices ONCE before the 3D transition starts
  resizeMapCanvas();
  renderMapRail();
  fitMapToWorld();
  updateHoverHud();
  syncTrifoldSlices();
  if (worldMapBox) void worldMapBox.offsetWidth;

  // Start the pure GPU 3D fold on the next clean frame (zero canvas redraws during the fold!)
  foldOpenRaf = requestAnimationFrame(() => {
    foldOpenRaf = 0;
    if (foldState !== 'opening') return;
    worldMapModal.classList.remove('is-opening');
    if (worldMapBox) {
      worldMapBox.classList.remove('is-folded-start');
    }
    SFX.playMapFold(true);
    foldAnimTimer = setTimeout(() => {
      foldAnimTimer = 0;
      if (foldState !== 'opening') return;
      foldState = 'open';
      if (worldMapBox) {
        worldMapBox.classList.remove('is-folding');
        worldMapBox.classList.add('is-flat');
      }
      // worldMapCanvas already holds the exact pixel-identical frame shown on the fold slices;
      // let the 70ms crossfade finish seamlessly before resuming ambient beacon ring updates
      lastPulseDrawTime = state.uiTime + 0.08;
    }, TRIFOLD_OPEN_MS);
  });
}

export function closeWorldMap(opts = null) {
  if (!worldMapModal) return false;
  if (!worldMapModal.classList.contains('open')) return false;
  const immediate = Boolean(opts && typeof opts === 'object' && opts.immediate);
  if (!immediate && foldState === 'closing') return false;

  clearFoldTimers();
  closeOpenCustomSelect(false);
  dragState = null;
  const hadHover = Boolean(hoverTile);
  hoverTile = null;
  if (mapCanvasStage) mapCanvasStage.classList.remove('dragging');

  if (immediate || !worldMapBox) {
    foldState = 'closed';
    worldMapModal.classList.remove('open', 'is-opening', 'is-closing');
    if (worldMapBox) {
      worldMapBox.classList.remove('is-folding', 'is-folded-start', 'is-closing', 'is-flat');
    }
    releaseTrifoldSliceBuffers();
    return true;
  }

  // Snapshot the current pan/zoom ONCE at exact DPR onto the 3D leaves and fold cleanly back shut
  foldState = 'closing';
  if (hadHover) renderWorldMapCanvas();
  syncTrifoldSlices();
  worldMapModal.classList.remove('is-opening');
  worldMapBox.classList.remove('is-flat', 'is-folded-start');
  worldMapBox.classList.add('is-folding');
  void worldMapBox.offsetWidth;

  SFX.playMapFold(false);
  worldMapBox.classList.add('is-closing');
  worldMapModal.classList.add('is-closing');

  foldAnimTimer = setTimeout(() => {
    foldAnimTimer = 0;
    if (foldState !== 'closing') return;
    foldState = 'closed';
    worldMapModal.classList.remove('open', 'is-opening', 'is-closing');
    worldMapBox.classList.remove('is-folding', 'is-folded-start', 'is-closing', 'is-flat');
    releaseTrifoldSliceBuffers();
  }, TRIFOLD_CLOSE_MS);
  return true;
}

export function toggleWorldMap() {
  if (isWorldMapOpen()) closeWorldMap();
  else openWorldMap();
}

export function tickWorldMap() {
  // Never re-render canvas or upload GPU textures during 3D fold/unfold transitions!
  if (foldState !== 'open' || !isWorldMapOpen()) return;
  const world = getPreviewWorld();
  const hasLiveAnim = Boolean(focusPulse || (world && world.id === state.activeWorldId));
  if (!hasLiveAnim) return;
  if (state.uiTime - lastPulseDrawTime < 0.05) return;
  lastPulseDrawTime = state.uiTime;
  renderWorldMapCanvas();
}

export function initWorldMapUI() {
  if (openMapBtn) {
    openMapBtn.addEventListener('click', () => openWorldMap());
  }
  if (closeWorldMapX) closeWorldMapX.addEventListener('click', closeWorldMap);
  if (closeWorldMapBtn) closeWorldMapBtn.addEventListener('click', closeWorldMap);
  if (worldMapModal) {
    worldMapModal.addEventListener('click', e => {
      if (e.target === worldMapModal) closeWorldMap();
    });
  }

  onWorldEvent('world:open-map', payload => {
    openWorldMap(payload && payload.worldId ? payload.worldId : null);
  });

  if (mapZoomInBtn) {
    mapZoomInBtn.addEventListener('click', () => {
      view.tilePx = clamp(Math.round((view.tilePx * 1.35) * 2) / 2, MIN_TILE_PX, MAX_TILE_PX);
      updateZoomLabel();
      renderWorldMapCanvas();
    });
  }
  if (mapZoomOutBtn) {
    mapZoomOutBtn.addEventListener('click', () => {
      view.tilePx = clamp(Math.round((view.tilePx / 1.35) * 2) / 2, MIN_TILE_PX, MAX_TILE_PX);
      updateZoomLabel();
      renderWorldMapCanvas();
    });
  }
  if (mapZoomLabel) mapZoomLabel.addEventListener('click', fitMapToWorld);

  if (mapCenterPlayerBtn) {
    mapCenterPlayerBtn.addEventListener('click', () => {
      const w = getPreviewWorld();
      if (!w || w.id !== state.activeWorldId) return;
      centerMapOnTile(Math.floor((player.x + player.w * 0.5) / TILE), Math.floor((player.y + player.h * 0.5) / TILE), true);
    });
  }

  if (mapTogglePinsBtn) {
    mapTogglePinsBtn.addEventListener('click', () => {
      showPins = !showPins;
      mapTogglePinsBtn.classList.toggle('active', showPins);
      renderWorldMapCanvas();
    });
  }

  if (mapAddSubareaBtn) {
    mapAddSubareaBtn.addEventListener('click', () => {
      const cur = getPreviewWorld();
      if (isHubWorld(cur) || isVisitingWorld(cur)) return;
      const root = getRootWorld(cur);
      if (!root) return;
      const created = createSubareaForWorld(root);
      if (created) {
        selectMapWorld(created.id);
      }
    });
  }

  if (mapBgmSelect) {
    mapBgmSelect.addEventListener('change', () => {
      const w = getPreviewWorld();
      if (!w) return;
      if (isHubWorld(w) || isVisitingWorld(w)) {
        SFX.playError();
        showToast(isHubWorld(w) ? 'HUB MUSIC IS PROTECTED' : 'VISITED WORLD MUSIC IS PROTECTED');
        renderMapRail();
        return;
      }
      const val = mapBgmSelect.value || null;
      w.bgmSpriteId = val;
      markWorldEdited(w);
      saveWorldsNow(true);
      if (w.id === state.activeWorldId) {
        const curId = SFX.getCustomMusicId();
        if (curId && curId.startsWith('__area_bgm_')) SFX.stopCustomMusic();
        emitWorldEvent('world:bgm-changed', { worldId: w.id, bgmSpriteId: val });
      }
    });
  }

  if (mapEnterAreaBtn) {
    mapEnterAreaBtn.addEventListener('click', () => {
      const w = getPreviewWorld();
      if (!w || w.id === state.activeWorldId) return;
      closeWorldMap({ immediate: true });
      warpToWorld(w.id, { useSpawn: true });
    });
  }

  if (mapOpenWorldsBtn) {
    mapOpenWorldsBtn.addEventListener('click', () => {
      closeWorldMap({ immediate: true });
      openWorldsModal();
    });
  }

  if (worldMapCanvas) {
    worldMapCanvas.addEventListener('pointerdown', e => {
      if (foldState !== 'open' || !isWorldMapOpen()) return;
      if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
      e.preventDefault();
      worldMapCanvas.setPointerCapture(e.pointerId);
      const rect = worldMapCanvas.getBoundingClientRect();
      dragState = {
        pointerId: e.pointerId,
        button: e.button,
        startX: e.clientX - rect.left,
        startY: e.clientY - rect.top,
        startCamTx: view.camTx,
        startCamTy: view.camTy,
        moved: false
      };
    });

    worldMapCanvas.addEventListener('pointermove', e => {
      if (foldState !== 'open' || !isWorldMapOpen()) return;
      const rect = worldMapCanvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      if (dragState && dragState.pointerId === e.pointerId) {
        const dx = sx - dragState.startX;
        const dy = sy - dragState.startY;
        if (!dragState.moved && Math.hypot(dx, dy) > 5) {
          dragState.moved = true;
          if (mapCanvasStage) mapCanvasStage.classList.add('dragging');
        }
        if (dragState.moved) {
          view.camTx = dragState.startCamTx - dx / view.tilePx;
          view.camTy = dragState.startCamTy - dy / view.tilePx;
          renderWorldMapCanvas();
          return;
        }
      }
      const next = screenToMapTile(sx, sy);
      if (!hoverTile || hoverTile.tx !== next.tx || hoverTile.ty !== next.ty) {
        hoverTile = next;
        updateHoverHud();
        renderWorldMapCanvas();
      }
    });

    const finishDrag = e => {
      if (!dragState || dragState.pointerId !== e.pointerId) return;
      const wasMoved = dragState.moved;
      const btn = dragState.button;
      dragState = null;
      if (mapCanvasStage) mapCanvasStage.classList.remove('dragging');
      try { worldMapCanvas.releasePointerCapture(e.pointerId); } catch (_) {}
      if (foldState !== 'open' || !isWorldMapOpen()) return;

      if (!wasMoved && btn === 0) {
        const rect = worldMapCanvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const tile = screenToMapTile(sx, sy);
        const w = getPreviewWorld();
        if (w) {
          const hit = cachedSnap && cachedSnap.lookup.get(`${tile.tx},${tile.ty}`);
          const toast = hit && hit.startsWith('PLACE: ')
            ? `WARPED TO ${hit.slice(7)}`
            : (w.id === state.activeWorldId
              ? `WARPED TO (${tile.tx}, ${tile.ty})`
              : `WARPED TO ${w.name} (${tile.tx}, ${tile.ty})`);
          teleportFromMapTo(w, tile.tx, tile.ty, toast);
        }
      }
    };

    worldMapCanvas.addEventListener('pointerup', finishDrag);
    worldMapCanvas.addEventListener('pointercancel', finishDrag);
    worldMapCanvas.addEventListener('pointerleave', () => {
      if (!dragState && foldState === 'open') {
        hoverTile = null;
        updateHoverHud();
        renderWorldMapCanvas();
      }
    });
    worldMapCanvas.addEventListener('contextmenu', e => e.preventDefault());

    worldMapCanvas.addEventListener('wheel', e => {
      if (foldState !== 'open' || !isWorldMapOpen()) return;
      e.preventDefault();
      const rect = worldMapCanvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const beforeTx = view.camTx + (sx - view.width * 0.5) / view.tilePx;
      const beforeTy = view.camTy + (sy - view.height * 0.5) / view.tilePx;
      const factor = e.deltaY < 0 ? 1.22 : (1 / 1.22);
      const nextPx = clamp(view.tilePx * factor, MIN_TILE_PX, MAX_TILE_PX);
      if (Math.abs(nextPx - view.tilePx) < 0.01) return;
      view.tilePx = nextPx;
      view.camTx = beforeTx - (sx - view.width * 0.5) / view.tilePx;
      view.camTy = beforeTy - (sy - view.height * 0.5) / view.tilePx;
      updateZoomLabel();
      renderWorldMapCanvas();
    }, { passive: false });
  }

  window.addEventListener('resize', () => {
    if (isWorldMapOpen()) {
      resizeMapCanvas();
      renderWorldMapCanvas();
    }
  });
}
