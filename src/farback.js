import {
  defaultLightOpts,
  FARBACK_CORE_RADIUS,
  FARBACK_PROXIMITY_RADIUS,
  FARBACK_WIDE_CORE_RADIUS,
  FARBACK_WIDE_PROXIMITY_RADIUS,
  LIGHT_CORE_RADIUS,
  LIGHT_PROXIMITY_RADIUS,
  SCENERY_H,
  SCENERY_W,
  TILE
} from './constants.js';
import { wCtx } from './dom.js';
import { envSys } from './environment.js';
import {
  camera,
  getBgEffectFadeIn,
  getBgEffectFadeOut,
  getBgEffectIndex,
  player,
  state,
  viewport,
  worldFX
} from './state.js';
import { decodeFrame } from './storage.js';
import { addLightBlendSample, clamp, createLightBlendBucket, evalLightProximityWeights, hexToRgb, resetLightBlendBucket, resolveLightBlendBucket } from './utils.js';

/* =========================================================================
   WORLD SCENERY PARALLAX ENGINE (WIDE-CANVAS BACKDROPS & ATMOSPHERIC TINT)
   Renders each world's painted panoramic scenery layers back-to-front by
   depth (0.05..0.65) with automatic sky-color atmospheric blending, automatic
   depth perspective scaling, seamless horizontal tiling, and wind drift.
   ========================================================================= */

const layerCacheMap = new WeakMap();

function getOrCreateCache(layer) {
  let entry = layerCacheMap.get(layer);
  if (!entry) {
    const rawCanvas = document.createElement('canvas');
    rawCanvas.width = layer.w || SCENERY_W;
    rawCanvas.height = layer.h || SCENERY_H;
    const rawCtx = rawCanvas.getContext('2d');
    rawCtx.imageSmoothingEnabled = false;

    const tintedCanvas = document.createElement('canvas');
    tintedCanvas.width = rawCanvas.width;
    tintedCanvas.height = rawCanvas.height;
    const tintedCtx = tintedCanvas.getContext('2d');
    tintedCtx.imageSmoothingEnabled = false;

    entry = {
      rawCanvas,
      rawCtx,
      tintedCanvas,
      tintedCtx,
      pixelsRef: null,
      version: 0,
      tintSig: '',
      hasArt: false,
      artMinY: 0,
      artMaxY: -1
    };
    layerCacheMap.set(layer, entry);
  }
  return entry;
}

function writePixelsToCanvas(ctx, w, h, pixels) {
  const img = ctx.createImageData(w, h);
  const data = img.data;
  let hasArt = false;
  let artMinY = h;
  let artMaxY = -1;
  const total = Math.min(w * h, Array.isArray(pixels) ? pixels.length : 0);
  for (let i = 0; i < total; i++) {
    const hex = pixels[i];
    if (!hex) continue;
    const rgb = hexToRgb(hex);
    const a255 = Math.round(clamp(rgb.a, 0, 1) * 255);
    if (a255 <= 0) continue;
    const off = i * 4;
    data[off] = rgb.r;
    data[off + 1] = rgb.g;
    data[off + 2] = rgb.b;
    data[off + 3] = a255;
    hasArt = true;
    const y = (i / w) | 0;
    if (y < artMinY) artMinY = y;
    if (y > artMaxY) artMaxY = y;
  }
  ctx.putImageData(img, 0, 0);
  return { hasArt, artMinY, artMaxY };
}

export function invalidateSceneryLayerCache(layer) {
  if (!layer) return;
  const entry = layerCacheMap.get(layer);
  if (entry) {
    entry.pixelsRef = null;
    entry.tintSig = '';
    entry.version++;
  }
}

/* Fast direct pixel buffer sync while painting inside the Scenery Studio (zero RLE decode lag) */
export function syncSceneryLayerCanvasFromPixels(layer, pixels) {
  if (!layer) return null;
  const w = layer.w || SCENERY_W;
  const h = layer.h || SCENERY_H;
  const entry = getOrCreateCache(layer);
  if (entry.rawCanvas.width !== w || entry.rawCanvas.height !== h) {
    entry.rawCanvas.width = w;
    entry.rawCanvas.height = h;
    entry.tintedCanvas.width = w;
    entry.tintedCanvas.height = h;
  }
  const bounds = writePixelsToCanvas(entry.rawCtx, w, h, pixels);
  entry.hasArt = bounds.hasArt;
  entry.artMinY = bounds.artMinY;
  entry.artMaxY = bounds.artMaxY;
  entry.pixelsRef = layer.pixels;
  entry.version++;
  entry.tintSig = '';
  return entry;
}

export function getSceneryLayerCache(layer) {
  if (!layer) return null;
  const w = layer.w || SCENERY_W;
  const h = layer.h || SCENERY_H;
  const entry = getOrCreateCache(layer);
  if (entry.pixelsRef !== layer.pixels || entry.rawCanvas.width !== w || entry.rawCanvas.height !== h) {
    if (entry.rawCanvas.width !== w || entry.rawCanvas.height !== h) {
      entry.rawCanvas.width = w;
      entry.rawCanvas.height = h;
      entry.tintedCanvas.width = w;
      entry.tintedCanvas.height = h;
    }
    const decoded = decodeFrame(layer.pixels, w, h);
    const bounds = writePixelsToCanvas(entry.rawCtx, w, h, decoded);
    entry.hasArt = bounds.hasArt;
    entry.artMinY = bounds.artMinY;
    entry.artMaxY = bounds.artMaxY;
    entry.pixelsRef = layer.pixels;
    entry.version++;
    entry.tintSig = '';
  }
  return entry;
}

export function getSceneryLayerRawCanvas(layer) {
  const entry = getSceneryLayerCache(layer);
  return entry ? entry.rawCanvas : null;
}

/* Automatic depth-weighted atmospheric tinting toward the world's live sky color */
export function computeAtmosphericTintStrength(layer) {
  const atmoPct = clamp(Number(layer.atmoTint ?? 60), 0, 100) / 100;
  if (atmoPct <= 0.001) return 0;
  const depth = clamp(Number(layer.depth) || 0.22, 0.05, 0.65);
  // Farther layers (depth 0.05..0.18) pick up strong horizon haze; near layers (0.50..0.65) stay crisp & bold
  const distFactor = clamp((0.72 - depth) / 0.67, 0.06, 1.0);
  return clamp(atmoPct * distFactor * 0.68, 0, 0.72);
}

export function getSceneryLayerRenderData(layer, skyRgb) {
  const entry = getSceneryLayerCache(layer);
  if (!entry || !entry.hasArt) return null;

  const strength = computeAtmosphericTintStrength(layer);
  const useTint = Boolean(skyRgb && strength > 0.008);
  const bottomFade = Boolean(layer.bottomFade);

  if (!useTint && !bottomFade) {
    return { canvas: entry.rawCanvas };
  }

  const r = useTint ? clamp(Math.round(skyRgb.r), 0, 255) : 0;
  const g = useTint ? clamp(Math.round(skyRgb.g), 0, 255) : 0;
  const b = useTint ? clamp(Math.round(skyRgb.b), 0, 255) : 0;
  const sKey = useTint ? Math.round(strength * 100) : 0;
  const sig = `${entry.version}|${r},${g},${b}|${sKey}|bf${bottomFade ? 1 : 0}|${entry.artMinY},${entry.artMaxY}`;

  if (entry.tintSig !== sig) {
    const w = entry.rawCanvas.width;
    const h = entry.rawCanvas.height;
    const tCtx = entry.tintedCtx;
    tCtx.setTransform(1, 0, 0, 1, 0, 0);
    tCtx.globalCompositeOperation = 'source-over';
    tCtx.globalAlpha = 1;
    tCtx.imageSmoothingEnabled = false;
    tCtx.clearRect(0, 0, w, h);
    tCtx.drawImage(entry.rawCanvas, 0, 0);

    if (useTint) {
      tCtx.globalCompositeOperation = 'source-atop';
      tCtx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(sKey / 100).toFixed(2)})`;
      tCtx.fillRect(0, 0, w, h);
    }

    // Smooth non-destructive bottom fade using destination-out over the lower ~36% of painted art
    // (leaves everything above fadeStart 100% opaque and works even when art sits above the canvas bottom)
    if (bottomFade && h > 4 && entry.artMaxY >= entry.artMinY) {
      const fadeEnd = Math.min(h, entry.artMaxY + 1);
      const artSpan = Math.max(1, fadeEnd - entry.artMinY);
      if (artSpan >= 3) {
        const fadeH = Math.max(2, Math.min(artSpan - 1, clamp(Math.round(artSpan * 0.36), 3, Math.floor(h * 0.44))));
        const fadeStart = Math.max(0, fadeEnd - fadeH);
        tCtx.globalCompositeOperation = 'destination-out';
        const fadeGrad = tCtx.createLinearGradient(0, fadeStart, 0, fadeEnd);
        fadeGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
        fadeGrad.addColorStop(0.28, 'rgba(0, 0, 0, 0.14)');
        fadeGrad.addColorStop(0.58, 'rgba(0, 0, 0, 0.48)');
        fadeGrad.addColorStop(0.84, 'rgba(0, 0, 0, 0.84)');
        fadeGrad.addColorStop(1, 'rgba(0, 0, 0, 1)');
        tCtx.fillStyle = fadeGrad;
        tCtx.fillRect(0, fadeStart, w, fadeH);
      }
    }

    tCtx.globalCompositeOperation = 'source-over';
    entry.tintSig = sig;
  }

  return { canvas: entry.tintedCanvas };
}

export function getTintedSceneryLayerCanvas(layer, skyRgb) {
  const data = getSceneryLayerRenderData(layer, skyRgb);
  return data ? data.canvas : null;
}

/* Sample the active world's live sky tone (TOP LIGHT / FILL LIGHT / LIGHT over dark studio abyss) */
const _skyColorCache = { world: null, sig: '', result: null };
const _skyStdBucket = createLightBlendBucket();
const _skyTopBucket = createLightBlendBucket();
const _skyFillBucket = createLightBlendBucket();
export function sampleWorldSkyColor(world) {
  const customBg = (world && world.backdropColor) ? hexToRgb(world.backdropColor) : null;
  const baseR = customBg ? customBg.r : 19;
  const baseG = customBg ? customBg.g : 24;
  const baseB = customBg ? customBg.b : 36;
  const bgIdx = getBgEffectIndex(world);
  const lights = bgIdx ? bgIdx.bgLights : null;
  const hasFadeOuts = worldFX.bgFadeOuts.length > 0;
  if ((!lights || lights.length === 0) && !hasFadeOuts) {
    if (customBg) {
      return {
        top: { r: Math.min(255, baseR + 4), g: Math.min(255, baseG + 4), b: Math.min(255, baseB + 3) },
        horizon: { r: baseR, g: baseG, b: baseB },
        tint: { r: baseR, g: baseG, b: baseB }
      };
    }
    return {
      top: { r: 15, g: 20, b: 31 },
      horizon: { r: 29, g: 38, b: 56 },
      tint: { r: 30, g: 40, b: 60 }
    };
  }

  const refX = state.mode === 'PLAY' ? (player.x + player.w * 0.5) : camera.x;
  const refY = state.mode === 'PLAY' ? (player.y + player.h * 0.5) : camera.y;
  const hasActiveFade = hasFadeOuts || worldFX.bgFadeIns.size > 0;
  const bgVer = bgIdx ? bgIdx.version : 0;
  if (!hasActiveFade) {
    const sig = `${bgVer}|${Math.round(refX * 0.125)},${Math.round(refY * 0.125)}`;
    if (_skyColorCache.world === world && _skyColorCache.sig === sig && _skyColorCache.result) {
      return _skyColorCache.result;
    }
  }

  const stdBucket = resetLightBlendBucket(_skyStdBucket);
  const topBucket = resetLightBlendBucket(_skyTopBucket);
  const fillBucket = resetLightBlendBucket(_skyFillBucket);

  const consider = (sp, tx, ty, fade) => {
    if (!sp || sp.type !== 'LIGHT' || fade <= 0.002) return;
    if (sp.subType === 'LIGHT GLOW' || sp.subType === 'SURROUND LIGHT') return;
    const wt = evalLightProximityWeights(tx, ty, refX, refY, LIGHT_CORE_RADIUS, LIGHT_PROXIMITY_RADIUS, fade);
    if (!wt) return;
    const rgb = hexToRgb(sp.lightColor || (sp.palette && sp.palette[0]) || '#f28c38');
    const opts = sp.lightOpts || defaultLightOpts();
    const srcId = sp.id || `${rgb.r},${rgb.g},${rgb.b}`;

    if (sp.subType === 'TOP LIGHT') {
      addLightBlendSample(topBucket, srcId, rgb, wt.w, wt.cw);
    } else if (sp.subType === 'FILL LIGHT') {
      addLightBlendSample(fillBucket, srcId, rgb, wt.w, wt.cw);
    } else {
      const mult = opts.thick ? 0.62 : 0.38;
      addLightBlendSample(stdBucket, srcId, rgb, wt.w * mult, wt.cw);
    }
  };

  if (lights) {
    for (let i = 0; i < lights.length; i++) {
      const e = lights[i];
      consider(e.sp, e.tx, e.ty, getBgEffectFadeIn(e.key));
    }
  }
  if (hasFadeOuts) {
    for (let i = 0; i < worldFX.bgFadeOuts.length; i++) {
      const e = worldFX.bgFadeOuts[i];
      consider(e.sp, e.tx, e.ty, getBgEffectFadeOut(e));
    }
  }

  let skyR = baseR;
  let skyG = baseG;
  let skyB = baseB;

  const stdRes = resolveLightBlendBucket(stdBucket);
  if (stdRes) {
    const blend = clamp(stdRes.strength, 0, 0.72);
    skyR = Math.round(skyR * (1 - blend) + stdRes.r * blend);
    skyG = Math.round(skyG * (1 - blend) + stdRes.g * blend);
    skyB = Math.round(skyB * (1 - blend) + stdRes.b * blend);
  }
  const fillRes = resolveLightBlendBucket(fillBucket);
  if (fillRes) {
    const blend = clamp(fillRes.strength * 0.78, 0, 0.82);
    skyR = Math.round(skyR * (1 - blend) + fillRes.r * blend);
    skyG = Math.round(skyG * (1 - blend) + fillRes.g * blend);
    skyB = Math.round(skyB * (1 - blend) + fillRes.b * blend);
  }

  let topCol = { r: skyR, g: skyG, b: skyB };
  const topRes = resolveLightBlendBucket(topBucket);
  if (topRes) {
    const blend = clamp(topRes.strength * 0.78, 0, 0.85);
    topCol = {
      r: Math.round(skyR * (1 - blend) + topRes.r * blend),
      g: Math.round(skyG * (1 - blend) + topRes.g * blend),
      b: Math.round(skyB * (1 - blend) + topRes.b * blend)
    };
  }

  const horizon = {
    r: Math.round(skyR * 0.68 + topCol.r * 0.32),
    g: Math.round(skyG * 0.68 + topCol.g * 0.32),
    b: Math.round(skyB * 0.68 + topCol.b * 0.32)
  };
  const tint = {
    r: Math.round(horizon.r * 0.65 + topCol.r * 0.35),
    g: Math.round(horizon.g * 0.65 + topCol.g * 0.35),
    b: Math.round(horizon.b * 0.65 + topCol.b * 0.35)
  };
  const result = { top: topCol, horizon, tint };
  if (!hasActiveFade) {
    _skyColorCache.world = world;
    _skyColorCache.sig = `${bgVer}|${Math.round(refX * 0.125)},${Math.round(refY * 0.125)}`;
    _skyColorCache.result = result;
  }
  return result;
}

export function drawScenerySkyBackdrop(ctx, w, h, world) {
  const sky = sampleWorldSkyColor(world);
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, `rgb(${sky.top.r}, ${sky.top.g}, ${sky.top.b})`);
  grad.addColorStop(0.68, `rgb(${sky.horizon.r}, ${sky.horizon.g}, ${sky.horizon.b})`);
  grad.addColorStop(1, `rgb(${Math.max(8, sky.horizon.r - 10)}, ${Math.max(9, sky.horizon.g - 11)}, ${Math.max(12, sky.horizon.b - 14)})`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  return sky;
}

function computeLayerDriftPx(layer, timeSec) {
  if (!layer || layer.drift === 'NONE') return 0;
  const depth = clamp(Number(layer.depth) || 0.22, 0.05, 0.65);
  const speed = 7 + depth * 22;
  if (layer.drift === 'LEFT') return timeSec * speed;
  if (layer.drift === 'RIGHT') return -timeSec * speed;
  if (layer.drift === 'WIND') {
    const wVel = Number.isFinite(envSys.windX) && Math.abs(envSys.windX) > 1 ? envSys.windX : 16;
    return -timeSec * wVel * (0.14 + depth * 0.34);
  }
  return 0;
}

function drawSceneryLayer(ctx, vpW, vpH, layer, renderData, params) {
  if (!renderData || !renderData.canvas) return;
  const img = renderData.canvas;
  const {
    camX,
    camY,
    cx,
    cy,
    timeSec,
    masterAlpha,
    hasExplicitUnit,
    refUnit,
    zoomRatio
  } = params;

  const depth = clamp(Number(layer.depth) || 0.22, 0.05, 0.65);
  const depthNorm = clamp((depth - 0.05) / 0.60, 0, 1);
  const autoScaleMult = layer.autoScale !== false ? (0.72 + depthNorm * 0.74) : 1.0;
  // Depth-damped optical zoom: horizon barely scales, near layers respond gently; zero drift at screen center
  const zoomResponse = 0.22 + depth * 0.65;
  const layerZoomMult = hasExplicitUnit ? 1.0 : Math.pow(zoomRatio, zoomResponse);
  const pxScale = Math.max(0.5, refUnit * autoScaleMult * layerZoomMult);

  // Express camera offset in zoom-invariant layer pixels anchored at screen center (cx, cy)
  const driftPx = computeLayerDriftPx(layer, timeSec);
  const scrollRateX = (depth * 0.50) / autoScaleMult;
  const scrollRateY = (depth * 0.24) / autoScaleMult;
  const layerCenterX = camX * scrollRateX + driftPx;
  const layerCenterY = camY * scrollRateY - (Number(layer.yOffset) || 0) * 0.55;
  const layerAlpha = clamp((layer.opacity ?? 95) / 100, 0.05, 1) * masterAlpha;

  // Snap tiled & untiled copies directly to integer physical backing-store pixels (e.g. under fractional DPR 1.25/1.5)
  // so adjacent tile boundaries never land on half-pixels (eliminating 1px AA sky-bleed seams and alpha double-blends).
  const tr = ctx.getTransform ? ctx.getTransform() : null;
  const canSnapPhys = !tr || (Math.abs(tr.b) < 1e-6 && Math.abs(tr.c) < 1e-6 && tr.a > 0 && tr.d > 0);
  if (canSnapPhys) {
    const scaleX = tr ? tr.a : 1;
    const scaleY = tr ? tr.d : 1;
    const offX = tr ? tr.e : 0;
    const offY = tr ? tr.f : 0;
    const physVpW = vpW * scaleX;
    const physVpH = vpH * scaleY;
    const physDrawW = Math.max(8, Math.round(img.width * pxScale * scaleX));
    const physDrawH = Math.max(4, Math.round(img.height * pxScale * scaleY));
    const physDrawY = Math.round(offY + (cy - (img.height * 0.5 + layerCenterY) * pxScale) * scaleY);
    if (physDrawY + physDrawH <= offY - 16 * scaleY || physDrawY >= offY + physVpH + 16 * scaleY) return;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = layerAlpha;

    if (layer.tileX !== false) {
      const wrappedCenterX = (((img.width * 0.5 + layerCenterX) % img.width) + img.width) % img.width;
      const anchorPhysX = offX + cx * scaleX - (wrappedCenterX / img.width) * physDrawW;
      const relAnchor = (((anchorPhysX - offX) % physDrawW) + physDrawW) % physDrawW;
      let startPhysX = Math.round(offX + relAnchor) - physDrawW;
      const minLeft = Math.floor(offX);
      while (startPhysX > minLeft) startPhysX -= physDrawW;
      const endPhysX = Math.ceil(offX + physVpW) + physDrawW;
      for (let px = startPhysX; px < endPhysX; px += physDrawW) {
        if (px + physDrawW <= minLeft) continue;
        ctx.drawImage(img, px, physDrawY, physDrawW, physDrawH);
      }
    } else {
      const physDrawX = Math.round(offX + (cx - (img.width * 0.5 + layerCenterX) * pxScale) * scaleX);
      if (physDrawX + physDrawW >= offX - 16 * scaleX && physDrawX <= offX + physVpW + 16 * scaleX) {
        ctx.drawImage(img, physDrawX, physDrawY, physDrawW, physDrawH);
      }
    }

    ctx.restore();
    return;
  }

  const drawW = Math.max(8, Math.round(img.width * pxScale));
  const drawH = Math.max(4, Math.round(img.height * pxScale));
  const drawY = Math.round(cy - (img.height * 0.5 + layerCenterY) * pxScale);
  const imgVisibleY = drawY + drawH > -16 && drawY < vpH + 16;
  if (!imgVisibleY) return;

  ctx.save();
  ctx.globalAlpha = layerAlpha;
  if (layer.tileX !== false) {
    const wrappedCenterX = (((img.width * 0.5 + layerCenterX) % img.width) + img.width) % img.width;
    const anchorScrX = cx - (wrappedCenterX / img.width) * drawW;
    const startX = Math.round(((anchorScrX % drawW) + drawW) % drawW) - drawW;
    for (let x = startX; x < vpW + drawW; x += drawW) {
      if (x + drawW <= 0) continue;
      ctx.drawImage(img, x, drawY, drawW, drawH);
    }
  } else {
    const drawX = Math.round(cx - (img.width * 0.5 + layerCenterX) * pxScale);
    if (drawX + drawW >= -16 && drawX <= vpW + 16) {
      ctx.drawImage(img, drawX, drawY, drawW, drawH);
    }
  }
  ctx.restore();
}

/* Shared multi-depth parallax composite pass (used by live world, Studio preview & Worlds thumbnails) */
export function renderSceneryComposite(ctx, vpW, vpH, layers, opts = {}) {
  if (!Array.isArray(layers) || layers.length === 0) return false;

  const camX = Number.isFinite(opts.camX) ? opts.camX : 0;
  const camY = Number.isFinite(opts.camY) ? opts.camY : 0;
  const zoom = Number.isFinite(opts.zoom) ? opts.zoom : 3.0;
  const cx = Number.isFinite(opts.cx) ? opts.cx : vpW * 0.5;
  const cy = Number.isFinite(opts.cy) ? opts.cy : vpH * 0.5;
  const timeSec = Number.isFinite(opts.timeSec) ? opts.timeSec : 0;
  const skyRgb = opts.skyRgb || null;
  const masterAlpha = Number.isFinite(opts.masterAlpha) ? clamp(opts.masterAlpha, 0, 1) : 1;
  if (masterAlpha <= 0.004) return false;
  const hasExplicitUnit = Number.isFinite(opts.baseUnit);
  const refUnit = hasExplicitUnit ? opts.baseUnit : clamp(vpH / 185, 2.2, 5.5);
  const zoomRatio = clamp(zoom / 3.0, 0.25, 2.5);

  const sorted = [];
  for (let i = 0; i < layers.length; i++) {
    const layer = layers[i];
    if (!layer || layer.visible === false) continue;
    const renderData = getSceneryLayerRenderData(layer, skyRgb);
    if (!renderData || !renderData.canvas) continue;
    sorted.push({
      layer,
      renderData,
      depth: clamp(Number(layer.depth) || 0.22, 0.05, 0.65),
      idx: i
    });
  }
  if (sorted.length === 0) return false;

  // Back-to-front by parallax depth (0.05 horizon first -> 0.65 near last)
  sorted.sort((a, b) => {
    if (Math.abs(a.depth - b.depth) > 0.0001) return a.depth - b.depth;
    return a.idx - b.idx;
  });

  const doClouds = Boolean(opts.interleaveClouds && envSys.levels && envSys.levels.CLOUDS > 0.002);
  const drawParams = { camX, camY, cx, cy, timeSec, masterAlpha, hasExplicitUnit, refUnit, zoomRatio };
  const cloudOpts = doClouds
    ? { vpW, vpH, camX, camY, cx, cy, zoom, baseUnit: hasExplicitUnit ? opts.baseUnit : undefined }
    : null;

  ctx.save();
  ctx.imageSmoothingEnabled = false;

  if (!doClouds) {
    for (let i = 0; i < sorted.length; i++) {
      drawSceneryLayer(ctx, vpW, vpH, sorted[i].layer, sorted[i].renderData, drawParams);
    }
    ctx.restore();
    return false;
  }

  // Merge-interleave canonical fixed cloud bands with Farback layers by depth so cloud positions never jump
  const bandDepths = envSys.cloudBandDepths || [0.06, 0.19, 0.35, 0.56];
  let nextBand = 0;
  for (let i = 0; i < sorted.length; i++) {
    const it = sorted[i];
    while (nextBand < bandDepths.length && bandDepths[nextBand] <= it.depth) {
      envSys.drawCloudBand(ctx, nextBand, bandDepths.length, bandDepths[nextBand], cloudOpts);
      nextBand++;
    }
    drawSceneryLayer(ctx, vpW, vpH, it.layer, it.renderData, drawParams);
  }
  while (nextBand < bandDepths.length) {
    envSys.drawCloudBand(ctx, nextBand, bandDepths.length, bandDepths[nextBand], cloudOpts);
    nextBand++;
  }

  ctx.restore();
  return true;
}

export function computeFarbackProximity(subType, tx, ty, refX, refY) {
  if (subType === 'WORLD-WIDE') return 1;
  const isWide = subType === 'WIDE ZONE';
  const core = isWide ? FARBACK_WIDE_CORE_RADIUS : FARBACK_CORE_RADIUS;
  const outer = isWide ? FARBACK_WIDE_PROXIMITY_RADIUS : FARBACK_PROXIMITY_RADIUS;
  const wx = tx * TILE + TILE * 0.5;
  const wy = ty * TILE + TILE * 0.5;
  const dist = Math.hypot(wx - refX, wy - refY);
  if (dist >= outer) return 0;
  if (dist <= core) return 1;
  const t = 1 - (dist - core) / Math.max(1, outer - core);
  return t * t * (3 - 2 * t);
}

/* Render a compact static panoramic composite for sidebar cards, editor inspector & BUILD badges */
export function renderFarbackPreviewToCanvas(ctx, w, h, layers, world = null) {
  if (!ctx || w <= 0 || h <= 0) return false;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = false;
  const sky = world ? drawScenerySkyBackdrop(ctx, w, h, world) : (() => {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#141b2b');
    grad.addColorStop(0.7, '#222f47');
    grad.addColorStop(1, '#121723');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    return { tint: { r: 30, g: 40, b: 60 } };
  })();
  if (!Array.isArray(layers) || layers.length === 0) return false;

  const sorted = [];
  for (let i = 0; i < layers.length; i++) {
    const l = layers[i];
    if (!l || l.visible === false) continue;
    sorted.push({ layer: l, idx: i });
  }
  sorted.sort((a, b) => {
    const da = Number(a.layer.depth) || 0.22;
    const db = Number(b.layer.depth) || 0.22;
    if (Math.abs(da - db) > 0.0001) return da - db;
    return a.idx - b.idx;
  });

  let drewAny = false;
  for (let i = 0; i < sorted.length; i++) {
    const layer = sorted[i].layer;
    const img = getTintedSceneryLayerCanvas(layer, sky.tint) || getSceneryLayerRawCanvas(layer);
    if (!img) continue;
    ctx.globalAlpha = clamp((layer.opacity ?? 95) / 100, 0.05, 1);
    ctx.drawImage(img, 0, 0, w, h);
    drewAny = true;
  }
  ctx.globalAlpha = 1;
  return drewAny;
}

/* Collect proximity-weighted placed FARBACK objects (deduplicated per sprite ID for seamless biome zones) */
export function collectActiveFarbacks(world, refX, refY, includeFades = true) {
  const bgIdx = getBgEffectIndex(world);
  const entries = bgIdx ? bgIdx.farbacks : null;
  const hasEntries = Boolean(entries && entries.length > 0);
  const hasFades = Boolean(includeFades && worldFX.bgFadeOuts.length > 0);
  const legacyLayers = (world && world.scenery && Array.isArray(world.scenery.layers) && world.scenery.layers.length > 0)
    ? world.scenery.layers
    : null;
  if (!hasEntries && !hasFades && !legacyLayers) return [];

  const bySprite = new Map();
  const consider = (sp, tx, ty, fade, order) => {
    if (!sp || sp.type !== 'FARBACK' || fade <= 0.004) return;
    const layers = sp.farbackOpts && Array.isArray(sp.farbackOpts.layers) ? sp.farbackOpts.layers : null;
    if (!layers || layers.length === 0) return;
    const prox = computeFarbackProximity(sp.subType, tx, ty, refX, refY);
    const w = prox * fade;
    if (w <= 0.004) return;
    const isWorldWide = sp.subType === 'WORLD-WIDE';
    const layerOver = Boolean(sp.farbackOpts && sp.farbackOpts.layerOver);
    const prev = bySprite.get(sp.id);
    if (!prev) {
      bySprite.set(sp.id, { sp, layers, w, order, isWorldWide, layerOver });
    } else {
      if (w > prev.w) prev.w = w;
      if (order > prev.order) prev.order = order;
    }
  };

  if (hasEntries) {
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const fade = includeFades ? getBgEffectFadeIn(e.key) : 1;
      consider(e.sp, e.tx, e.ty, fade, e.order);
    }
  }
  if (hasFades) {
    for (let i = 0; i < worldFX.bgFadeOuts.length; i++) {
      const e = worldFX.bgFadeOuts[i];
      if (e.sp && e.sp.type === 'FARBACK') {
        consider(e.sp, e.tx, e.ty, getBgEffectFadeOut(e), e.order);
      }
    }
  }

  let maxOverrideZoneW = 0;
  for (const item of bySprite.values()) {
    if (!item.isWorldWide && !item.layerOver && item.w > maxOverrideZoneW) {
      maxOverrideZoneW = item.w;
    }
  }

  const out = [];
  if (legacyLayers) {
    const legW = clamp(1 - maxOverrideZoneW, 0, 1);
    if (legW > 0.004) {
      out.push({ layers: legacyLayers, alpha: legW, isWorldWide: true, order: -1 });
    }
  }

  for (const item of bySprite.values()) {
    const alpha = item.isWorldWide ? clamp(item.w * (1 - maxOverrideZoneW), 0, 1) : clamp(item.w, 0, 1);
    if (alpha <= 0.004) continue;
    out.push({ layers: item.layers, alpha, isWorldWide: item.isWorldWide, order: item.order });
  }

  out.sort((a, b) => {
    if (a.isWorldWide !== b.isWorldWide) return a.isWorldWide ? -1 : 1;
    return a.order - b.order;
  });
  return out;
}

/* Main World Renderer Pass: renders proximity-blended placed FARBACK objects behind bg tiles.
   When CLOUDS environmental is active, interleaves depth-matched cloud bands behind, between,
   and in front of every background parallax layer and returns true so drawBackdrop skips flat clouds. */
export function renderWorldScenery(world) {
  if (!world) return false;
  const refX = state.mode === 'PLAY' ? (player.x + player.w * 0.5) : camera.x;
  const refY = state.mode === 'PLAY' ? (player.y + player.h * 0.5) : camera.y;
  const activeList = collectActiveFarbacks(world, refX, refY, true);
  if (activeList.length === 0) return false;

  const vpW = viewport.width;
  const vpH = viewport.height;
  const cx = vpW * 0.5 - camera.offsetX;
  const cy = vpH * 0.5 + camera.offsetY;
  const tNow = state.mode === 'PLAY' ? state.simTime : state.uiTime;
  const sky = sampleWorldSkyColor(world);

  // Gather all visible layers that contain painted art across active farbacks
  const items = [];
  for (let fi = 0; fi < activeList.length; fi++) {
    const fb = activeList[fi];
    if (!fb || fb.alpha <= 0.004 || !Array.isArray(fb.layers)) continue;
    for (let li = 0; li < fb.layers.length; li++) {
      const layer = fb.layers[li];
      if (!layer || layer.visible === false) continue;
      const renderData = getSceneryLayerRenderData(layer, sky.tint);
      if (!renderData || !renderData.canvas) continue;
      items.push({
        layer,
        renderData,
        depth: clamp(Number(layer.depth) || 0.22, 0.05, 0.65),
        masterAlpha: fb.alpha,
        fbIdx: fi,
        layerIdx: li
      });
    }
  }
  if (items.length === 0) return false;

  // Sort back-to-front by parallax depth across all active farbacks
  items.sort((a, b) => {
    if (Math.abs(a.depth - b.depth) > 0.0001) return a.depth - b.depth;
    if (a.fbIdx !== b.fbIdx) return a.fbIdx - b.fbIdx;
    return a.layerIdx - b.layerIdx;
  });

  const refUnit = clamp(vpH / 185, 2.2, 5.5);
  const zoomRatio = clamp(camera.zoom / 3.0, 0.25, 2.5);
  const doClouds = Boolean(envSys.levels && envSys.levels.CLOUDS > 0.002);

  wCtx.save();
  wCtx.setTransform(viewport.dpr, 0, 0, viewport.dpr, 0, 0);
  wCtx.imageSmoothingEnabled = false;

  if (!doClouds) {
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      drawSceneryLayer(wCtx, vpW, vpH, it.layer, it.renderData, {
        camX: camera.x,
        camY: camera.y,
        cx,
        cy,
        timeSec: tNow,
        masterAlpha: it.masterAlpha,
        hasExplicitUnit: false,
        refUnit,
        zoomRatio
      });
    }
    wCtx.restore();
    return false;
  }

  // Merge-interleave the exact same canonical fixed cloud bands by depth so clouds stay 100% locked
  // in place as Farback zones fade in/out or get placed/erased (zero cloud cuts or position pops!)
  const bandDepths = envSys.cloudBandDepths || [0.06, 0.19, 0.35, 0.56];
  const cloudOpts = { vpW, vpH, camX: camera.x, camY: camera.y, cx, cy, zoom: camera.zoom };
  let nextBand = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    while (nextBand < bandDepths.length && bandDepths[nextBand] <= it.depth) {
      envSys.drawCloudBand(wCtx, nextBand, bandDepths.length, bandDepths[nextBand], cloudOpts);
      nextBand++;
    }
    drawSceneryLayer(wCtx, vpW, vpH, it.layer, it.renderData, {
      camX: camera.x,
      camY: camera.y,
      cx,
      cy,
      timeSec: tNow,
      masterAlpha: it.masterAlpha,
      hasExplicitUnit: false,
      refUnit,
      zoomRatio
    });
  }
  while (nextBand < bandDepths.length) {
    envSys.drawCloudBand(wCtx, nextBand, bandDepths.length, bandDepths[nextBand], cloudOpts);
    nextBand++;
  }

  wCtx.restore();
  return true;
}

export const renderFarBacks = renderWorldScenery;
