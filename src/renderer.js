import { SFX } from './audio.js';
import {
  defaultCamOpts,
  defaultDynamicOpts,
  defaultLightOpts,
  farbackHasArt,
  findLayMotionSprite,
  getLiquidOpacity,
  getSpriteWorldDrawRect,
  getSpriteWorldDrawSize,
  getWireNodeMeta,
  isDynamicCompanion,
  isDynamicThingSubType,
  isEmergingHarmSubType,
  isGearType,
  isMovingHarmSubType,
  isSingleCelType,
  isSmartBackSprite,
  isWireSourceInfo,
  isWireTargetInfo,
  LIGHT_CORE_RADIUS,
  LIGHT_FILL_MODES,
  LIGHT_GLOW_SIZE,
  LIGHT_PROXIMITY_RADIUS,
  PHYS,
  STARTER_TILE_ID,
  TILE
} from './constants.js';
import { isAnyModalOpen, wCtx, zoomReadoutBtn } from './dom.js';
import { compileDynamicProgram, evaluateDynamicFrame, getDynamicDuration } from './dynamicEngine.js';
import { envSys } from './environment.js';
import { renderFarBacks, renderFarbackPreviewToCanvas } from './farback.js';
import {
  compileInteractingProgram,
  evalInteractingAutoFrame,
  interactingShouldAutoAnimate,
  resolveInteractingFacingOrient
} from './interactingEngine.js';
import { getActiveMediaInfo, setMediaBadgeScreenRect } from './mediaPlayer.js';
import { drawMotionEffectList, hasCanvasPixels, resolveSpriteMotionFrameState } from './motionEngine.js';
import { countTilesInBox, drawStructureGhost, getStructureById, MAX_STRUCTURE_SPAN } from './structures.js';
import { drawAutoTileGhost, getTilesetById } from './tilesets.js';
import {
  camera,
  collectVisibleLayerTiles,
  getActiveWorld,
  getBgEffectFadeIn,
  getBgEffectFadeOut,
  getBgEffectIndex,
  getEquippedWearableSprites,
  getSpriteById,
  getWorldCanonicalAreaKey,
  isBgEffectType,
  player,
  pointer,
  pruneBgEffectFades,
  runtime,
  state,
  viewport,
  worldFX,
  worldTileCache
} from './state.js';
import { addLightBlendSample, clamp, createLightBlendBucket, evalEmergingHazard, evalLightProximityWeights, evalLivelyFrameIndex, evalSparklingFadeAlpha, getCameraGadgetCanvas, getSpriteStateFps, getTileFxColors, hexToRgb, orientToTransform, resetLightBlendBucket, resolveLightBlendBucket, seedFromTileKey, spriteHasCustomPixels, starterTileCanvas, transformOrientVec } from './utils.js';
import {
  findNearbySeat,
  getMainTileInfo,
  getMainTileType,
  getTileMeta,
  getTileOrient,
  getWireCurvePoints,
  getWireEndpointWorldCenter,
  getWireTileInfo,
  getWorldLineTiles,
  getWorldRectTiles,
  resolveTransformingBigCell,
  screenToWorld,
  worldToScreen
} from './world.js';

const _breathPopMap = new Map();

function drawOrientedCanvas(ctx, img, cx, cy, w, h, orient) {
  if (!orient) {
    ctx.drawImage(img, cx - w * 0.5, cy - h * 0.5, w, h);
    return;
  }
  const { flip, rot } = orientToTransform(orient);
  const drawW = (rot & 1) ? h : w;
  const drawH = (rot & 1) ? w : h;
  ctx.save();
  ctx.translate(cx, cy);
  if (rot) ctx.rotate(rot * Math.PI * 0.5);
  if (flip) ctx.scale(-1, 1);
  ctx.drawImage(img, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
  ctx.restore();
}

function drawAnimatedBrushSprite(ctx, img, cx, cy, sz, angle, scaleX, scaleY = 1) {
  ctx.save();
  ctx.translate(cx, cy);
  if (Math.abs(angle) > 0.001) ctx.rotate(angle);
  const sx = Math.abs(scaleX) < 0.04 ? (scaleX < 0 ? -0.04 : 0.04) : scaleX;
  if (Math.abs(sx - 1) > 0.001 || Math.abs(scaleY - 1) > 0.001) {
    ctx.scale(sx, scaleY);
  }
  ctx.drawImage(img, -sz * 0.5, -sz * 0.5, sz, sz);
  ctx.restore();
}

function drawPixelBrackets(ctx, x, y, w, h, armLen) {
  const a = Math.min(armLen, w * 0.45, h * 0.45);
  ctx.beginPath();
  ctx.moveTo(x, y + a);
  ctx.lineTo(x, y);
  ctx.lineTo(x + a, y);
  ctx.moveTo(x + w - a, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + a);
  ctx.moveTo(x + w, y + h - a);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + w - a, y + h);
  ctx.moveTo(x + a, y + h);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + h - a);
  ctx.stroke();
}

export function drawCursorFX() {
  const invZ = 1 / camera.zoom;

  // 1. Crisp 4-corner lock-on brackets + corner glints on Alt-click / double-click tile pickup
  if (worldFX.cursorPickup) {
    const p = (state.uiTime - worldFX.cursorPickup.startUiTime) / 0.28;
    if (p >= 1) {
      worldFX.cursorPickup = null;
    } else {
      const ease = 1 - Math.pow(1 - p, 3);
      const pad = (1 - ease) * 6.5 - Math.sin(p * Math.PI) * 0.8;
      const bx = worldFX.cursorPickup.tx * TILE - pad;
      const by = worldFX.cursorPickup.ty * TILE - pad;
      const bw = TILE + pad * 2;
      const bh = TILE + pad * 2;
      wCtx.save();
      wCtx.globalAlpha = (1 - p * p) * 0.92;
      wCtx.strokeStyle = p < 0.35 ? '#fff2de' : (worldFX.cursorPickup.color || '#f28c38');
      wCtx.lineWidth = (1.5 - p * 0.35) * invZ;
      drawPixelBrackets(wCtx, bx, by, bw, bh, 4.5);

      // Subtle corner pixel glints radiating outward as the block snaps to cursor
      const cx = worldFX.cursorPickup.tx * TILE + TILE * 0.5;
      const cy = worldFX.cursorPickup.ty * TILE + TILE * 0.5;
      const glintR = TILE * 0.54 + ease * 5.5;
      wCtx.globalAlpha = (1 - p) * (1 - p) * 0.9;
      wCtx.fillStyle = '#ffd48c';
      for (let c = 0; c < 4; c++) {
        const ang = Math.PI * 0.25 + c * Math.PI * 0.5;
        const gx = cx + Math.cos(ang) * glintR;
        const gy = cy + Math.sin(ang) * glintR;
        wCtx.fillRect(gx - 0.75, gy - 0.75, 1.5, 1.5);
      }
      wCtx.restore();
    }
  }

  // 2. Smooth middle-mouse / Esc block deselect ("tuck-away pop" with bracket pulse & eased dust motes)
  if (worldFX.cursorDeselects.length > 0) {
    wCtx.save();
    wCtx.imageSmoothingEnabled = false;
    for (let i = worldFX.cursorDeselects.length - 1; i >= 0; i--) {
      const fx = worldFX.cursorDeselects[i];
      const dur = fx.duration || 0.28;
      const p = (state.uiTime - fx.startUiTime) / dur;
      if (p >= 1) {
        worldFX.cursorDeselects.splice(i, 1);
        continue;
      }

      // Phase 1 (0..0.24): crisp anticipation pop; Phase 2 (0.24..1): smooth tuck-away shrink + arc drop
      let sc;
      let alpha;
      let tuckSpin;
      if (p < 0.24) {
        const q = p / 0.24;
        const easeOut = 1 - Math.pow(1 - q, 2);
        sc = 1 + easeOut * 0.14;
        alpha = 0.82;
        tuckSpin = -0.07 * easeOut;
      } else {
        const q = (p - 0.24) / 0.76;
        const easeIn = q * q * q;
        sc = Math.max(0.08, 1.14 * (1 - easeIn * 0.92));
        alpha = 0.82 * Math.pow(1 - q, 1.35);
        tuckSpin = -0.07 + easeIn * 0.42;
      }
      const arcY = -Math.sin(p * Math.PI) * 2.8 + p * p * 4.2;
      const cx = fx.wx;
      const cy = fx.wy + arcY;
      const sz = TILE * sc;

      // Expanding soft corner brackets fading away cleanly from the dismissed tile
      const brEase = 1 - Math.pow(1 - p, 3);
      const brPad = 1 + brEase * 6.5;
      const brFade = (1 - p) * (1 - p);
      if (brFade > 0.02) {
        wCtx.globalAlpha = brFade * 0.72;
        wCtx.strokeStyle = p < 0.25 ? '#ffd48c' : (fx.color || '#f28c38');
        wCtx.lineWidth = 1.2 * invZ;
        drawPixelBrackets(
          wCtx,
          fx.wx - TILE * 0.5 - brPad,
          fx.wy - TILE * 0.5 - brPad,
          TILE + brPad * 2,
          TILE + brPad * 2,
          3.8
        );
      }

      if (fx.canvas && alpha > 0.01) {
        wCtx.globalAlpha = alpha;
        const baseAngle = Number.isFinite(fx.angle) ? fx.angle : 0;
        const baseScaleX = Number.isFinite(fx.scaleX) ? fx.scaleX : 1;
        drawAnimatedBrushSprite(wCtx, fx.canvas, cx, cy, sz, baseAngle + tuckSpin, baseScaleX, 1);
      }

      // Eased pixel dust motes decelerating outward with gentle drift
      for (let j = 0; j < fx.sparks.length; j++) {
        const spk = fx.sparks[j];
        const spP = clamp((p - (spk.delay || 0)) / Math.max(0.1, 1 - (spk.delay || 0)), 0, 1);
        if (spP <= 0 || spP >= 1) continue;
        const ease = 1 - Math.pow(1 - spP, 3);
        const fade = (1 - spP) * (1 - spP);
        const mx = fx.wx + Math.cos(spk.ang) * spk.dist * ease;
        const my = fx.wy + Math.sin(spk.ang) * spk.dist * ease + spP * spP * 3.8 + (spk.rise || 0) * ease;
        const mSz = (spk.size || 1.5) * (1 - spP * 0.35);
        wCtx.globalAlpha = fade * 0.92;
        wCtx.fillStyle = spk.color || fx.color || '#f28c38';
        wCtx.fillRect(mx - mSz * 0.5, my - mSz * 0.5, mSz, mSz);
      }
    }
    wCtx.restore();
  }
}

/* =========================================================================
   LIGHTING, LIQUID SURFACE, LAYER TILES, RUNTIME ENTITIES & PLAYER RENDERING
   ========================================================================= */
export function getLightRefPoint() {
  if (state.mode === 'PLAY') {
    return { x: player.x + player.w * 0.5, y: player.y + player.h * 0.5 };
  }
  return { x: camera.x, y: camera.y };
}

export function getAtmosphereProximity(tx, ty, refX, refY, coreR, maxR) {
  const wx = tx * TILE + TILE * 0.5;
  const wy = ty * TILE + TILE * 0.5;
  const dist = Math.hypot(wx - refX, wy - refY);
  if (dist >= maxR) return 0;
  if (dist <= coreR) return 1;
  const t = 1 - (dist - coreR) / Math.max(1, maxR - coreR);
  return t * t * (3 - 2 * t);
}

/* Cached pre-baked 64x64 radial halo sprites (eliminates per-lantern createRadialGradient every frame) */
const _radialHaloCache = new Map();
function getRadialHaloSprite(r, g, b, midStop = 0.45, midRatio = 0.42) {
  const qr = (r & 252);
  const qg = (g & 252);
  const qb = (b & 252);
  const key = `${qr},${qg},${qb}|${midStop}|${midRatio}`;
  let c = _radialHaloCache.get(key);
  if (c) return c;
  if (_radialHaloCache.size >= 96) _radialHaloCache.clear();
  c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const gctx = c.getContext('2d');
  const grad = gctx.createRadialGradient(32, 32, 2.5, 32, 32, 32);
  grad.addColorStop(0, `rgba(${qr}, ${qg}, ${qb}, 1)`);
  grad.addColorStop(midStop, `rgba(${qr}, ${qg}, ${qb}, ${midRatio})`);
  grad.addColorStop(1, `rgba(${qr}, ${qg}, ${qb}, 0)`);
  gctx.fillStyle = grad;
  gctx.fillRect(0, 0, 64, 64);
  _radialHaloCache.set(key, c);
  return c;
}

export function drawLightGlowOverlay(ctx, glowCanvas, cx, cy, drawSize, opts, tNow, seed = 0, haloRgb = null, orient = 0) {
  if (!glowCanvas) return;
  const behavior = (opts && opts.glowBehavior) || 'PULSATING';
  const style = (opts && opts.glowStyle) || 'TRANSLUCENT';

  let alpha = style === 'SOFT HAZE' ? 0.50 : (style === 'ADDITIVE GLOW' ? 0.80 : 0.64);
  let scale = 1;
  let rot = 0;
  let energy = 1;

  if (behavior === 'PULSATING') {
    const wave = 0.5 + 0.5 * Math.sin(tNow * 2.3 + seed);
    const smoothWave = wave * wave * (3 - 2 * wave);
    energy = 0.66 + smoothWave * 0.44;
    alpha *= energy;
    scale = 0.94 + smoothWave * 0.13;
  } else if (behavior === 'FLICKERING') {
    const f1 = Math.sin(tNow * 14.7 + seed * 3.1);
    const f2 = Math.sin(tNow * 27.3 + seed * 1.7);
    const f3 = Math.sin(tNow * 43.1 + seed * 5.3);
    energy = clamp(0.76 + f1 * 0.15 + f2 * 0.09 + f3 * 0.06, 0.44, 1.08);
    alpha *= energy;
    scale = 0.96 + energy * 0.06;
  } else if (behavior === 'SPINNING') {
    rot = tNow * 0.85 + seed;
  }

  ctx.save();
  ctx.translate(cx, cy);

  // Luminous soft radial halo behind the crisp 38x38 pixel glow art (pre-baked cached halo sprite)
  if (haloRgb) {
    const haloR = drawSize * (style === 'SOFT HAZE' ? 1.15 : (style === 'ADDITIVE GLOW' ? 1.05 : 0.82)) * scale;
    const haloCoreA = clamp(
      (style === 'ADDITIVE GLOW' ? 0.42 : (style === 'SOFT HAZE' ? 0.30 : 0.22)) * energy,
      0,
      0.75
    );
    const haloImg = getRadialHaloSprite(haloRgb.r, haloRgb.g, haloRgb.b, 0.45, 0.42);
    ctx.save();
    if (style !== 'TRANSLUCENT') ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = ctx.globalAlpha * haloCoreA;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(haloImg, -haloR, -haloR, haloR * 2, haloR * 2);
    ctx.restore();
  }

  const oTr = orient ? orientToTransform(orient) : null;
  const totalRot = rot + (oTr ? oTr.rot * Math.PI * 0.5 : 0);
  if (totalRot !== 0) ctx.rotate(totalRot);
  if (oTr && oTr.flip) ctx.scale(-1, 1);
  if (style === 'ADDITIVE GLOW') ctx.globalCompositeOperation = 'lighter';
  ctx.imageSmoothingEnabled = false;
  ctx.globalAlpha = clamp(alpha, 0, 1);
  const s = drawSize * scale;
  ctx.drawImage(glowCanvas, -s * 0.5, -s * 0.5, s, s);
  ctx.restore();
}

function isLightTileEnabled(key) {
  return !runtime.wiredTargets.has(key) || runtime.poweredTargets.has(key);
}

/* Reusable scratch light-blending buckets (zero per-frame Map allocations) */
const _stdLightBucket = createLightBlendBucket();
const _topLightBucket = createLightBlendBucket();
const _surLightBucket = createLightBlendBucket();
const _fillLightPool = new Map();
const _activeFillModes = new Set();

export function drawBackgroundLights(world) {
  const bgIdx = getBgEffectIndex(world);
  const entries = bgIdx.bgLights;
  const hasFadeOuts = worldFX.bgFadeOuts.length > 0;
  if (entries.length === 0 && !hasFadeOuts) return;

  const ref = getLightRefPoint();

  // Continuous proximity-weighted blending buckets (zero winner-take-all snaps, zero flicker,
  // seamless continuation up to coreR + maxR tiles apart, smooth color crossfades)
  const stdBucket = resetLightBlendBucket(_stdLightBucket);
  const topBucket = resetLightBlendBucket(_topLightBucket);
  _activeFillModes.clear();
  let stdBaseASum = 0;
  let stdScrX = 0;
  let stdScrY = 0;
  let stdInstCW = 0;

  const consider = (sp, tx, ty, fade) => {
    if (!sp || sp.type !== 'LIGHT' || fade <= 0.002) return;
    const sub = sp.subType;
    if (sub === 'LIGHT GLOW' || sub === 'SURROUND LIGHT') return;
    const wt = evalLightProximityWeights(tx, ty, ref.x, ref.y, LIGHT_CORE_RADIUS, LIGHT_PROXIMITY_RADIUS, fade);
    if (!wt) return;

    const { w, cw } = wt;
    const rgb = hexToRgb(sp.lightColor || (sp.palette && sp.palette[0]) || '#f28c38');
    const opts = sp.lightOpts || defaultLightOpts();
    const srcId = sp.id || `${rgb.r},${rgb.g},${rgb.b}`;

    if (sub === 'TOP LIGHT') {
      addLightBlendSample(topBucket, srcId, rgb, w, cw);
    } else if (sub === 'FILL LIGHT') {
      const mode = opts.fillMode || 'FULL SCREEN';
      let fb = _fillLightPool.get(mode);
      if (!fb) {
        fb = createLightBlendBucket();
        _fillLightPool.set(mode, fb);
      } else if (!_activeFillModes.has(mode)) {
        resetLightBlendBucket(fb);
      }
      _activeFillModes.add(mode);
      addLightBlendSample(fb, srcId, rgb, w, cw);
    } else {
      const seed = tx * 0.7 + ty * 1.1;
      const pulse = opts.pulsating ? (0.64 + 0.36 * (0.5 + 0.5 * Math.sin(state.uiTime * 2.1 + seed))) : 1;
      const baseA = opts.thick ? 0.56 : 0.30;
      addLightBlendSample(stdBucket, srcId, rgb, w, cw);
      // Smoothly average brightness & centroid with pure spatial cw so pulsating lights never clash or whip colors
      stdBaseASum += (baseA * pulse) * cw;
      const scr = worldToScreen(tx * TILE + TILE * 0.5, ty * TILE + TILE * 0.5);
      stdScrX += clamp(scr.sx, -viewport.width * 0.25, viewport.width * 1.25) * cw;
      stdScrY += clamp(scr.sy, -viewport.height * 0.25, viewport.height * 1.25) * cw;
      stdInstCW += cw;
    }
  };

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (!isLightTileEnabled(e.key)) continue;
    consider(e.sp, e.tx, e.ty, getBgEffectFadeIn(e.key));
  }
  for (let i = 0; i < worldFX.bgFadeOuts.length; i++) {
    const e = worldFX.bgFadeOuts[i];
    consider(e.sp, e.tx, e.ty, getBgEffectFadeOut(e));
  }

  const stdRes = stdInstCW > 1e-6 ? resolveLightBlendBucket(stdBucket) : null;
  const topRes = resolveLightBlendBucket(topBucket);
  if (!stdRes && !topRes && _activeFillModes.size === 0) return;

  wCtx.save();
  wCtx.setTransform(viewport.dpr, 0, 0, viewport.dpr, 0, 0);

  // 1. Standard LIGHT blended atmospheric glow (radiates smoothly from light centroid + soft room wash)
  if (stdRes) {
    const { r, g, b, strength } = stdRes;
    const effAlpha = (stdBaseASum / stdInstCW) * strength;
    const cx = clamp(stdScrX / stdInstCW, 0, viewport.width);
    const cy = clamp(stdScrY / stdInstCW, 0, viewport.height);
    const maxR = Math.hypot(viewport.width, viewport.height) * 0.78;
    const peakA = clamp(effAlpha * 1.12, 0, 0.78);
    const ambA = clamp(effAlpha * 0.62, 0, 0.52);

    const grad = wCtx.createRadialGradient(cx, cy, 8, cx, cy, maxR);
    grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${peakA})`);
    grad.addColorStop(0.45, `rgba(${r}, ${g}, ${b}, ${ambA * 1.15})`);
    grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, ${ambA * 0.55})`);
    wCtx.fillStyle = grad;
    wCtx.fillRect(0, 0, viewport.width, viewport.height);
  }

  // 2. FILL LIGHT (smooth per-mode blending in deterministic order — zero order-snapping or radius fighting)
  if (_activeFillModes.size > 0) {
    const vw = viewport.width;
    const vh = viewport.height;
    for (let mi = 0; mi < LIGHT_FILL_MODES.length; mi++) {
      const m = LIGHT_FILL_MODES[mi];
      if (!_activeFillModes.has(m)) continue;
      const fb = _fillLightPool.get(m);
      if (!fb) continue;
      const res = resolveLightBlendBucket(fb);
      if (!res) continue;
      const { r, g, b, strength } = res;
      const fillA = clamp(strength * 0.80, 0, 0.88);
      if (m === 'TOP HALF') {
        const grad = wCtx.createLinearGradient(0, 0, 0, vh * 0.62);
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${fillA})`);
        grad.addColorStop(0.76, `rgba(${r}, ${g}, ${b}, ${fillA * 0.92})`);
        grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
        wCtx.fillStyle = grad;
        wCtx.fillRect(0, 0, vw, Math.ceil(vh * 0.64));
      } else if (m === 'BOTTOM HALF') {
        const grad = wCtx.createLinearGradient(0, vh * 0.38, 0, vh);
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0)`);
        grad.addColorStop(0.24, `rgba(${r}, ${g}, ${b}, ${fillA * 0.92})`);
        grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, ${fillA})`);
        wCtx.fillStyle = grad;
        wCtx.fillRect(0, Math.floor(vh * 0.38), vw, Math.ceil(vh * 0.64));
      } else if (m === 'LEFT HALF') {
        const grad = wCtx.createLinearGradient(0, 0, vw * 0.62, 0);
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${fillA})`);
        grad.addColorStop(0.76, `rgba(${r}, ${g}, ${b}, ${fillA * 0.92})`);
        grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
        wCtx.fillStyle = grad;
        wCtx.fillRect(0, 0, Math.ceil(vw * 0.64), vh);
      } else if (m === 'RIGHT HALF') {
        const grad = wCtx.createLinearGradient(vw * 0.38, 0, vw, 0);
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0)`);
        grad.addColorStop(0.24, `rgba(${r}, ${g}, ${b}, ${fillA * 0.92})`);
        grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, ${fillA})`);
        wCtx.fillStyle = grad;
        wCtx.fillRect(Math.floor(vw * 0.38), 0, Math.ceil(vw * 0.64), vh);
      } else if (m === 'CENTER BAND') {
        const grad = wCtx.createLinearGradient(0, vh * 0.16, 0, vh * 0.84);
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0)`);
        grad.addColorStop(0.18, `rgba(${r}, ${g}, ${b}, ${fillA})`);
        grad.addColorStop(0.82, `rgba(${r}, ${g}, ${b}, ${fillA})`);
        grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
        wCtx.fillStyle = grad;
        wCtx.fillRect(0, Math.floor(vh * 0.16), vw, Math.ceil(vh * 0.68));
      } else {
        wCtx.fillStyle = `rgba(${r}, ${g}, ${b}, ${fillA})`;
        wCtx.fillRect(0, 0, vw, vh);
      }
    }
  }

  // 3. TOP LIGHT blended atmospheric sky dome (smooth color crossfade, seamless continuation)
  if (topRes) {
    const { r, g, b, strength: w } = topRes;
    const mixLight = c => Math.min(255, Math.round(c + (255 - c) * 0.22));
    const grad = wCtx.createLinearGradient(0, 0, 0, viewport.height * 0.80);
    grad.addColorStop(0, `rgba(${mixLight(r)}, ${mixLight(g)}, ${mixLight(b)}, ${clamp(w * 0.78, 0, 0.86)})`);
    grad.addColorStop(0.32, `rgba(${r}, ${g}, ${b}, ${clamp(w * 0.50, 0, 0.60)})`);
    grad.addColorStop(0.68, `rgba(${r}, ${g}, ${b}, ${clamp(w * 0.18, 0, 0.26)})`);
    grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
    wCtx.fillStyle = grad;
    wCtx.fillRect(0, 0, viewport.width, viewport.height * 0.82);
  }

  wCtx.restore();
}

export function drawSurroundLights(world) {
  const bgIdx = getBgEffectIndex(world);
  const entries = bgIdx.surroundLights;
  const hasFadeOuts = worldFX.bgFadeOuts.length > 0;
  if (entries.length === 0 && !hasFadeOuts) return;

  const ref = getLightRefPoint();
  const surBucket = resetLightBlendBucket(_surLightBucket);

  const consider = (sp, tx, ty, fade) => {
    if (!sp || sp.type !== 'LIGHT' || sp.subType !== 'SURROUND LIGHT' || fade <= 0.002) return;
    const wt = evalLightProximityWeights(tx, ty, ref.x, ref.y, LIGHT_CORE_RADIUS, LIGHT_PROXIMITY_RADIUS, fade);
    if (!wt) return;
    const rgb = hexToRgb(sp.lightColor || (sp.palette && sp.palette[0]) || '#f28c38');
    const thick = (sp.lightOpts && sp.lightOpts.surroundThick) || 'NORMAL';
    const inner = thick === 'VERY THICK' ? 0.18 : (thick === 'THICK' ? 0.34 : 0.50);
    const edge = thick === 'VERY THICK' ? 0.84 : (thick === 'THICK' ? 0.68 : 0.54);
    addLightBlendSample(surBucket, sp.id || `${rgb.r},${rgb.g},${rgb.b}`, rgb, wt.w, wt.cw, inner, edge);
  };

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (!isLightTileEnabled(e.key)) continue;
    consider(e.sp, e.tx, e.ty, getBgEffectFadeIn(e.key));
  }
  for (let i = 0; i < worldFX.bgFadeOuts.length; i++) {
    const e = worldFX.bgFadeOuts[i];
    consider(e.sp, e.tx, e.ty, getBgEffectFadeOut(e));
  }
  const res = resolveLightBlendBucket(surBucket);
  if (!res) return;

  const { r, g, b, strength, extraA: innerFrac, extraB: baseEdge } = res;
  const breath = 0.97 + 0.03 * Math.sin(state.uiTime * 1.4);
  const edgeA = clamp(baseEdge * strength * breath, 0, 0.9);
  const playW = Math.max(1, viewport.width - (state.menusHidden ? 0 : viewport.sidebarW));
  const cx = playW * 0.5;
  const cy = viewport.height * 0.5;
  const rx = Math.max(1, cx * 1.18);
  const aspectY = viewport.height / playW;

  wCtx.save();
  wCtx.setTransform(viewport.dpr, 0, 0, viewport.dpr, 0, 0);
  // Elliptical viewport-matched vignette frames widescreen & square displays evenly
  wCtx.translate(cx, cy);
  wCtx.scale(1, aspectY);
  const grad = wCtx.createRadialGradient(0, 0, rx * innerFrac, 0, 0, rx);
  grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0)`);
  grad.addColorStop(0.55, `rgba(${r}, ${g}, ${b}, ${edgeA * 0.28})`);
  grad.addColorStop(0.82, `rgba(${r}, ${g}, ${b}, ${edgeA * 0.68})`);
  grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, ${edgeA})`);
  wCtx.fillStyle = grad;
  wCtx.fillRect(-rx, -rx, rx * 2, rx * 2);
  wCtx.restore();
}

/* Pixel-Art Breath Bar (10 bubbles, right-to-left depletion) */
export function drawPixelBubble(ctx, x, y, px, stateKind, urgentTint = false) {
  // Crisp 9x9 pixel bubble rendered at integer pixel scale
  const p = (dx, dy, w, h, col) => {
    ctx.fillStyle = col;
    ctx.fillRect(x + dx * px, y + dy * px, w * px, h * px);
  };

  if (stateKind === 'pop') {
    // Bursting bubble ring + snapping droplets
    const rim = urgentTint ? '#f08a8a' : '#7fd3fc';
    const core = urgentTint ? '#ffd6d6' : '#e6f9ff';
    p(3, 0, 3, 1, rim);
    p(3, 8, 3, 1, rim);
    p(0, 3, 1, 3, rim);
    p(8, 3, 1, 3, rim);
    p(1, 1, 1, 1, core);
    p(7, 1, 1, 1, core);
    p(1, 7, 1, 1, core);
    p(7, 7, 1, 1, core);
    p(2, 2, 1, 1, rim);
    p(6, 2, 1, 1, rim);
    p(2, 6, 1, 1, rim);
    p(6, 6, 1, 1, rim);
    return;
  }

  if (stateKind === 'empty') {
    // Subtle translucent empty slot outline so remaining bubbles read clearly
    const dim = 'rgba(126, 195, 232, 0.16)';
    p(2, 1, 5, 1, dim);
    p(2, 7, 5, 1, dim);
    p(1, 2, 1, 5, dim);
    p(7, 2, 1, 5, dim);
    return;
  }

  // Drop shadow for legibility over bright lights & water
  const sh = 'rgba(8, 12, 20, 0.58)';
  p(2, 2, 6, 6, sh);
  p(3, 8, 4, 1, sh);

  const outline = urgentTint ? '#7c2430' : '#17426b';
  const mid = urgentTint ? '#c94c5b' : '#2e83c7';
  const light = urgentTint ? '#f28c97' : '#65c2f5';
  const glint = '#ffffff';
  const subGlint = urgentTint ? '#ffdbe0' : '#c9f1ff';

  // Outer pixel ring
  p(2, 0, 5, 1, outline);
  p(2, 8, 5, 1, outline);
  p(0, 2, 1, 5, outline);
  p(8, 2, 1, 5, outline);
  p(1, 1, 1, 1, outline);
  p(7, 1, 1, 1, outline);
  p(1, 7, 1, 1, outline);
  p(7, 7, 1, 1, outline);

  // Translucent aqua interior
  p(2, 1, 5, 7, mid);
  p(1, 2, 7, 5, mid);

  // Lighter inner body highlight
  p(2, 2, 4, 4, light);
  p(3, 6, 3, 1, light);

  // Crisp top-left white specular shine
  p(2, 2, 2, 1, glint);
  p(2, 3, 1, 1, glint);
  p(3, 3, 1, 1, subGlint);
  p(5, 6, 1, 1, subGlint);
}

/* Crisp 9x9 pixel heart (supports full, half, empty & damage flash) */
export function drawPixelHeart(ctx, x, y, px, fillKind, flash = false) {
  const p = (dx, dy, w, h, col) => {
    ctx.fillStyle = col;
    ctx.fillRect(x + dx * px, y + dy * px, w * px, h * px);
  };

  const outline = flash ? '#ffffff' : '#2a0f14';
  const emptyBg = 'rgba(42, 18, 24, 0.55)';
  const fillCol = flash ? '#ff8a8a' : '#d63b47';
  const shadeCol = flash ? '#ff6464' : '#9c2230';
  const shineCol = '#ffd6dc';

  // Outer pixel heart silhouette
  p(1, 0, 2, 1, outline);
  p(6, 0, 2, 1, outline);
  p(0, 1, 1, 3, outline);
  p(8, 1, 1, 3, outline);
  p(3, 1, 1, 1, outline);
  p(5, 1, 1, 1, outline);
  p(4, 2, 1, 1, outline);
  p(1, 4, 1, 1, outline);
  p(7, 4, 1, 1, outline);
  p(2, 5, 1, 1, outline);
  p(6, 5, 1, 1, outline);
  p(3, 6, 1, 1, outline);
  p(5, 6, 1, 1, outline);
  p(4, 7, 1, 1, outline);

  // Interior cavity
  p(1, 1, 2, 3, emptyBg);
  p(6, 1, 2, 3, emptyBg);
  p(3, 2, 1, 4, emptyBg);
  p(5, 2, 1, 4, emptyBg);
  p(4, 3, 1, 4, emptyBg);
  p(2, 4, 1, 1, emptyBg);
  p(6, 4, 1, 1, emptyBg);

  if (fillKind === 'empty') return;

  // Left half of heart (drawn for both 'half' and 'full')
  p(1, 1, 2, 3, fillCol);
  p(3, 2, 1, 4, fillCol);
  p(2, 4, 1, 1, fillCol);
  p(4, 3, 1, 4, shadeCol);
  p(2, 1, 1, 1, shineCol);
  p(1, 2, 1, 1, shineCol);

  if (fillKind === 'full') {
    p(6, 1, 2, 3, fillCol);
    p(5, 2, 1, 4, fillCol);
    p(6, 4, 1, 1, shadeCol);
    p(7, 2, 1, 2, shadeCol);
    p(4, 3, 1, 4, fillCol);
    p(4, 6, 1, 1, shadeCol);
  }
}

/* Minimal flat 9x8 pixel-art Heart icon aligned cleanly with the 8px Health bar */
function drawHudHeartIcon(ctx, x, y, flash, lowHp, empty) {
  const p = (dx, dy, w, h, col) => {
    ctx.fillStyle = col;
    ctx.fillRect(x + dx, y + dy, w, h);
  };
  const outline = flash ? '#ffd9df' : '#0d0e11';
  const fill = empty ? '#2b242c' : (flash ? '#ffffff' : (lowHp ? '#eb5244' : '#e5485d'));

  // Clean 9x8 dark outline
  p(1, 0, 2, 1, outline); p(6, 0, 2, 1, outline);
  p(0, 1, 1, 3, outline); p(8, 1, 1, 3, outline);
  p(3, 1, 1, 1, outline); p(5, 1, 1, 1, outline);
  p(4, 2, 1, 1, outline);
  p(1, 4, 1, 1, outline); p(7, 4, 1, 1, outline);
  p(2, 5, 1, 1, outline); p(6, 5, 1, 1, outline);
  p(3, 6, 1, 1, outline); p(5, 6, 1, 1, outline);
  p(4, 7, 1, 1, outline);

  // Clean flat heart fill
  p(1, 1, 2, 3, fill);
  p(6, 1, 2, 3, fill);
  p(3, 2, 1, 4, fill);
  p(5, 2, 1, 4, fill);
  p(4, 3, 1, 4, fill);
  p(2, 4, 1, 1, fill);
  p(6, 4, 1, 1, fill);
}

/* Minimal flat 8x8 pixel-art Bubble icon aligned cleanly with the 8px Breath bar */
function drawHudBubbleIcon(ctx, x, y, urgent, empty) {
  const p = (dx, dy, w, h, col) => {
    ctx.fillStyle = col;
    ctx.fillRect(x + dx, y + dy, w, h);
  };
  const outline = urgent ? '#5e1c27' : '#0d0e11';
  const fill = empty ? '#233040' : (urgent ? '#eb5668' : '#4ec2f5');
  const glint = empty ? '#40536b' : '#ffffff';

  // Clean 8x8 dark outline
  p(2, 0, 4, 1, outline); p(2, 7, 4, 1, outline);
  p(0, 2, 1, 4, outline); p(7, 2, 1, 4, outline);
  p(1, 1, 1, 1, outline); p(6, 1, 1, 1, outline);
  p(1, 6, 1, 1, outline); p(6, 6, 1, 1, outline);

  // Clean flat bubble fill + single crisp glint
  p(2, 1, 4, 6, fill);
  p(1, 2, 6, 4, fill);
  p(2, 2, 2, 1, glint);
  p(2, 3, 1, 1, glint);
}

export function drawBreathBar(alpha = 1) {
  if (state.mode !== 'PLAY') return;
  const showBreath = player.breathHudAlpha > 0.01 && !player.dead;
  const showHealth = player.healthHudAlpha > 0.01 || player.dead;
  if (!showBreath && !showHealth) return;

  const total = player.maxBreath; // 10 segments
  const segW = 6;                 // 6px clean flat cell
  const segGap = 1;               // 1px crisp gap
  const innerW = total * segW + (total - 1) * segGap; // 69px
  const innerH = 6;               // 6px sleek fill track
  const barW = innerW + 2;        // 71px including 1px border
  const barH = innerH + 2;        // 8px total bar height
  const iconW = 9;
  const iconGap = 4;
  const rowW = iconW + iconGap + barW; // 84px compact width
  const rowH = barH;              // 8px height
  const rowGap = 4;

  // Interpolated player head screen anchor (accounts for 29x29 BODY height vs 19x19 wireframe)
  const pX = player.prevX + (player.x - player.prevX) * alpha;
  const pY = player.prevY + (player.y - player.prevY) * alpha;
  const footCx = pX + player.w * 0.5;
  const footY = pY + player.h;
  const bodySp = state.equippedBodyId ? getSpriteById(state.equippedBodyId) : null;
  const spriteH = (bodySp && !player.dead) ? Math.max(TILE, bodySp.size || TILE) : TILE;
  const headScr = worldToScreen(footCx, footY - spriteH);

  wCtx.save();
  wCtx.setTransform(viewport.dpr, 0, 0, viewport.dpr, 0, 0);
  wCtx.imageSmoothingEnabled = false;

  const maxBoxW = rowW;
  const stackH = (showHealth ? rowH : 0)
    + (showBreath ? (rowH + (showHealth ? rowGap : 0)) : 0);

  const leftBound = 10;
  const rightBound = Math.max(leftBound + maxBoxW, viewport.width - (state.menusHidden ? 10 : Math.round(camera.offsetX * 2 + 10)));
  const topBound = state.menusHidden ? 10 : (viewport.topbarH + 8);
  const bottomBound = viewport.height - 16;

  const anchorCx = Math.round(clamp(headScr.sx, leftBound + maxBoxW * 0.5, rightBound - maxBoxW * 0.5));
  const desiredBottom = Math.round(headScr.sy - 12);
  const stackBottom = clamp(desiredBottom, topBound + stackH, bottomBound);

  const rowLeft = Math.round(anchorCx - rowW * 0.5);
  const barX = rowLeft + iconW + iconGap;
  let cursorBottom = stackBottom;

  let healthRowY = 0;
  if (showHealth) {
    healthRowY = cursorBottom - rowH;
    cursorBottom = healthRowY - rowGap;
  }
  let breathRowY = 0;
  if (showBreath) {
    breathRowY = cursorBottom - rowH;
    cursorBottom = breathRowY - rowGap;
  }

  // 1. Minimal Flat Health Bar + 9x8 Heart Icon (closest above player head)
  if (showHealth) {
    const lowHp = !player.dead && player.health <= 25;
    const flashing = player.damageFlashTimer > 0 && Math.floor(state.uiTime * 26) % 2 === 0;
    const hpFrac = clamp(player.health / Math.max(1, player.maxHealth), 0, 1);
    const trailFrac = clamp((Number.isFinite(player.healthTrail) ? player.healthTrail : player.health) / Math.max(1, player.maxHealth), hpFrac, 1);

    const innerX = barX + 1;
    const innerY = healthRowY + 1;

    wCtx.save();
    wCtx.globalAlpha = clamp(player.dead ? 1 : player.healthHudAlpha, 0, 1);

    // Crisp 1px flat dark frame & trough
    wCtx.fillStyle = flashing ? '#ffd9df' : ((lowHp || player.dead) ? '#6e222e' : '#0d0e11');
    wCtx.fillRect(barX, healthRowY, barW, barH);
    wCtx.fillStyle = 'rgba(15, 17, 23, 0.88)';
    wCtx.fillRect(innerX, innerY, innerW, innerH);

    // Smooth flat amber damage-drain trail
    const trailPx = Math.round(innerW * trailFrac);
    const fillPx = Math.round(innerW * hpFrac);
    if (trailPx > fillPx) {
      wCtx.fillStyle = '#e6a65c';
      wCtx.fillRect(innerX + fillPx, innerY, trailPx - fillPx, innerH);
    }

    // Clean flat ruby health fill + subtle 1px top highlight
    if (fillPx > 0) {
      wCtx.fillStyle = flashing ? '#ff9ca8' : (lowHp ? '#eb5244' : '#e5485d');
      wCtx.fillRect(innerX, innerY, fillPx, innerH);
      wCtx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      wCtx.fillRect(innerX, innerY, fillPx, 1);
    }

    const heartPulseY = (lowHp && Math.sin(state.uiTime * 9) > 0.72) ? -1 : 0;
    drawHudHeartIcon(wCtx, rowLeft, healthRowY + heartPulseY, flashing, lowHp, player.health <= 0);

    wCtx.restore();
  }

  // 2. Minimal Flat 10-Segment Breath Bar + 8x8 Bubble Icon (stacked cleanly above Health Bar)
  if (showBreath) {
    const fullBubbles = Math.floor(player.breath);
    const frac = player.breath - fullBubbles;
    const criticalAir = player.submerged && player.breath <= 1.5;

    _breathPopMap.clear();
    const popMap = _breathPopMap;
    for (let i = 0; i < player.breathPopFx.length; i++) {
      popMap.set(player.breathPopFx[i].slot, player.breathPopFx[i]);
    }

    const innerX = barX + 1;
    const innerY = breathRowY + 1;

    wCtx.save();
    wCtx.globalAlpha = clamp(player.breathHudAlpha, 0, 1);

    // Crisp 1px flat dark frame & trough
    wCtx.fillStyle = criticalAir ? '#6e222e' : '#0d0e11';
    wCtx.fillRect(barX, breathRowY, barW, barH);
    wCtx.fillStyle = 'rgba(12, 18, 28, 0.88)';
    wCtx.fillRect(innerX, innerY, innerW, innerH);

    // 10 crisp flat aqua pips
    for (let i = 0; i < total; i++) {
      const cx = innerX + i * (segW + segGap);
      const isUrgentCell = criticalAir && i === 0;
      const cellCol = isUrgentCell ? '#eb5668' : '#4ec2f5';

      if (i < fullBubbles) {
        wCtx.fillStyle = cellCol;
        wCtx.fillRect(cx, innerY, segW, innerH);
        wCtx.fillStyle = 'rgba(255, 255, 255, 0.24)';
        wCtx.fillRect(cx, innerY, segW, 1);
      } else if (i === fullBubbles && frac > 0.001) {
        const fillH = Math.max(1, Math.round(innerH * frac));
        const offY = innerH - fillH;
        wCtx.fillStyle = cellCol;
        wCtx.fillRect(cx, innerY + offY, segW, fillH);
        if (fillH >= 2) {
          wCtx.fillStyle = 'rgba(255, 255, 255, 0.24)';
          wCtx.fillRect(cx, innerY + offY, segW, 1);
        }
      } else {
        wCtx.fillStyle = 'rgba(78, 194, 245, 0.14)';
        wCtx.fillRect(cx, innerY, segW, innerH);
      }

      // Single quiet 2x2 rising pop dot above a newly emptied segment
      if (popMap.has(i)) {
        const fx = popMap.get(i);
        const p = clamp(fx.timer / fx.maxTimer, 0, 1);
        const rise = Math.round(p * 7);
        wCtx.save();
        wCtx.globalAlpha *= (1 - p);
        wCtx.fillStyle = criticalAir ? '#ffc4cc' : '#c9f3ff';
        wCtx.fillRect(cx + 2, breathRowY - 3 - rise, 2, 2);
        wCtx.restore();
      }
    }

    drawHudBubbleIcon(wCtx, rowLeft + 1, breathRowY, criticalAir, player.breath <= 0.01);

    wCtx.restore();
  }

  wCtx.restore();
}

export function drawLightsAndLabels(world, minTx, maxTx, minTy, maxTy) {
  setMediaBadgeScreenRect(null);
  const bgIdx = getBgEffectIndex(world);

  // 1a. Localized world-space radial illumination pools around placed standard LIGHT tiles (single batched blend state)
  const bgLights = bgIdx.bgLights;
  let lightPoolOpen = false;
  for (let i = 0; i < bgLights.length; i++) {
    const e = bgLights[i];
    if (!e.sp || e.sp.subType !== 'LIGHT') continue;
    if (!isLightTileEnabled(e.key)) continue;
    if (e.tx < minTx - 7 || e.tx > maxTx + 7 || e.ty < minTy - 7 || e.ty > maxTy + 7) continue;
    const fade = getBgEffectFadeIn(e.key);
    if (fade <= 0.002) continue;
    const opts = e.sp.lightOpts || defaultLightOpts();
    const seed = e.tx * 0.7 + e.ty * 1.1;
    const pulse = opts.pulsating ? (0.64 + 0.36 * (0.5 + 0.5 * Math.sin(state.uiTime * 2.1 + seed))) : 1;
    const rgb = hexToRgb(e.sp.lightColor || (e.sp.palette && e.sp.palette[0]) || '#f28c38');
    const lx = e.tx * TILE + TILE * 0.5;
    const ly = e.ty * TILE + TILE * 0.5;
    const radius = TILE * (opts.thick ? 5.2 : 3.7) * (0.94 + pulse * 0.08);
    const coreA = clamp((opts.thick ? 0.30 : 0.22) * fade * pulse, 0, 0.45);
    const haloImg = getRadialHaloSprite(rgb.r, rgb.g, rgb.b, 0.45, 0.38);
    if (!lightPoolOpen) {
      wCtx.save();
      wCtx.globalCompositeOperation = 'lighter';
      wCtx.imageSmoothingEnabled = true;
      lightPoolOpen = true;
    }
    wCtx.globalAlpha = coreA;
    wCtx.drawImage(haloImg, lx - radius, ly - radius, radius * 2, radius * 2);
  }
  if (lightPoolOpen) wCtx.restore();

  // 1b. Placed 38x38 LIGHT GLOW overlays with dominant-color halo bloom
  const glows = bgIdx.lightGlows;
  for (let i = 0; i < glows.length; i++) {
    const e = glows[i];
    if (e.tx < minTx - 3 || e.tx > maxTx + 3 || e.ty < minTy - 3 || e.ty > maxTy + 3) continue;
    if (!e.sp._glowCanvas) continue;
    if (!isLightTileEnabled(e.key)) continue;
    const fade = getBgEffectFadeIn(e.key);
    if (fade <= 0.002) continue;
    wCtx.save();
    wCtx.globalAlpha = fade;
    drawLightGlowOverlay(
      wCtx,
      e.sp._glowCanvas,
      e.tx * TILE + TILE * 0.5,
      e.ty * TILE + TILE * 0.5,
      LIGHT_GLOW_SIZE,
      e.sp.lightOpts,
      state.uiTime,
      e.tx * 0.7 + e.ty * 1.3,
      e.sp._glowHaloRgb || null,
      getTileOrient(world, 'bg', e.key)
    );
    wCtx.restore();
  }

  // Fading-out LIGHT GLOW overlays
  for (let i = 0; i < worldFX.bgFadeOuts.length; i++) {
    const e = worldFX.bgFadeOuts[i];
    if (!e.sp || e.sp.type !== 'LIGHT' || e.sp.subType !== 'LIGHT GLOW' || !e.sp._glowCanvas) continue;
    const fade = getBgEffectFadeOut(e);
    if (fade <= 0.002) continue;
    wCtx.save();
    wCtx.globalAlpha = fade;
    drawLightGlowOverlay(
      wCtx,
      e.sp._glowCanvas,
      e.tx * TILE + TILE * 0.5,
      e.ty * TILE + TILE * 0.5,
      LIGHT_GLOW_SIZE,
      e.sp.lightOpts,
      state.uiTime,
      e.tx * 0.7 + e.ty * 1.3,
      e.sp._glowHaloRgb || null,
      getTileOrient(world, 'bg', e.key)
    );
    wCtx.restore();
  }

  // 2. Equipped HOLDABLE (LIGHT) handheld lantern halo (colored from the holdable's actual pixels)
  if (state.equippedHoldableId && !player.dead) {
    const hSp = getSpriteById(state.equippedHoldableId);
    if (hSp && hSp.type === 'HOLDABLE' && hSp.subType === 'LIGHT') {
      const swingOff = runtime.holdSwingTimer > 0 ? Math.sin((runtime.holdSwingTimer / 0.22) * Math.PI) * 5 : 0;
      const lx = player.x + player.w * 0.5 + player.facing * (8 + swingOff);
      const ly = player.y + player.h * 0.44 - swingOff * 0.35;
      const flick = 0.94 + 0.06 * Math.sin(state.uiTime * 6.5) + 0.03 * Math.sin(state.uiTime * 17.2);
      const r = TILE * 4.2 * flick;
      const rgb = hSp._glowHaloRgb || { r: 255, g: 214, b: 146 };
      const haloImg = getRadialHaloSprite(
        Math.min(255, Math.round(rgb.r + (255 - rgb.r) * 0.22)),
        Math.min(255, Math.round(rgb.g + (255 - rgb.g) * 0.22)),
        Math.min(255, Math.round(rgb.b + (255 - rgb.b) * 0.22)),
        0.38,
        0.50
      );
      wCtx.save();
      wCtx.globalCompositeOperation = 'lighter';
      wCtx.globalAlpha = clamp(0.40 * flick, 0, 0.75);
      wCtx.imageSmoothingEnabled = true;
      wCtx.drawImage(haloImg, lx - r, ly - r, r * 2, r * 2);
      wCtx.restore();
    }
  }

  // 2b. Remote peers' equipped HOLDABLE (LIGHT) handheld lanterns illuminate dark worlds for everyone!
  if (runtime.remotePeers && runtime.remotePeers.size > 0) {
    const myArea = getWorldCanonicalAreaKey(world);
    for (const peer of runtime.remotePeers.values()) {
      if (!peer || peer.dead || peer.areaName !== myArea || !peer.holdId) continue;
      const pHold = getSpriteById(peer.holdId);
      if (!pHold || pHold.type !== 'HOLDABLE' || pHold.subType !== 'LIGHT') continue;
      const swingOff = peer.swingTimer > 0 ? Math.sin((peer.swingTimer / 0.22) * Math.PI) * 5 : 0;
      const pf = peer.facing < 0 ? -1 : 1;
      const lx = peer.x + TILE * 0.5 + pf * (8 + swingOff);
      const ly = peer.y + TILE * 0.44 - swingOff * 0.35;
      const flick = 0.94 + 0.06 * Math.sin(state.uiTime * 6.5 + (peer.x * 0.1)) + 0.03 * Math.sin(state.uiTime * 17.2);
      const r = TILE * 4.2 * flick;
      const rgb = pHold._glowHaloRgb || { r: 255, g: 214, b: 146 };
      const haloImg = getRadialHaloSprite(
        Math.min(255, Math.round(rgb.r + (255 - rgb.r) * 0.22)),
        Math.min(255, Math.round(rgb.g + (255 - rgb.g) * 0.22)),
        Math.min(255, Math.round(rgb.b + (255 - rgb.b) * 0.22)),
        0.38,
        0.50
      );
      wCtx.save();
      wCtx.globalCompositeOperation = 'lighter';
      wCtx.globalAlpha = clamp(0.38 * flick, 0, 0.72);
      wCtx.imageSmoothingEnabled = true;
      wCtx.drawImage(haloImg, lx - r, ly - r, r * 2, r * 2);
      wCtx.restore();
    }
  }

  // 3. PLACES proximity floating labels
  const places = bgIdx.places;
  if (places.length > 0) {
    const px = player.x + player.w * 0.5;
    const py = player.y + player.h * 0.5;
    for (let i = 0; i < places.length; i++) {
      const e = places[i];
      if (e.tx < minTx - 2 || e.tx > maxTx + 2 || e.ty < minTy - 2 || e.ty > maxTy + 2) continue;
      const text = (e.sp.customText || e.sp.name || '').trim();
      if (!text) continue;
      let displayText = text;
      if (e.sp.subType === 'POINTER') {
        const pv = transformOrientVec(1, 0, getTileOrient(world, 'bg', e.key));
        const arrow = pv.y < 0 ? '^ ' : (pv.y > 0 ? 'v ' : (pv.x < 0 ? '< ' : '> '));
        displayText = pv.x > 0 ? `${text} >` : `${arrow}${text}`;
      }
      const pSz = e.sp.size || TILE;
      const topY = (e.ty + 1) * TILE - pSz;
      const wx = e.tx * TILE + TILE * 0.5;
      const wy = topY;
      const dist = Math.hypot(wx - px, (topY + pSz * 0.5) - py);
      const alpha = state.mode === 'BUILD' ? 0.85 : clamp(1 - (dist - TILE * 3) / (TILE * 4), 0, 1);
      if (alpha <= 0.02) continue;

      const pos = worldToScreen(wx, wy - 6);
      wCtx.save();
      wCtx.setTransform(viewport.dpr, 0, 0, viewport.dpr, 0, 0);
      wCtx.globalAlpha = alpha * getBgEffectFadeIn(e.key);
      wCtx.font = '16px "Pixellari", monospace';
      const tw = Math.ceil(wCtx.measureText(displayText).width);
      const bw = tw + 12;
      const bh = 22;
      const bx = Math.round(pos.sx - bw * 0.5);
      const by = Math.round(pos.sy - bh);
      wCtx.fillStyle = 'rgba(13, 14, 17, 0.88)';
      wCtx.fillRect(bx, by, bw, bh);
      wCtx.strokeStyle = e.sp.subType === 'POINTER' ? '#f28c38' : '#3a404f';
      wCtx.lineWidth = 1;
      wCtx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
      wCtx.fillStyle = '#f6e4d2';
      wCtx.textBaseline = 'middle';
      wCtx.fillText(displayText, bx + 6, Math.round(by + bh * 0.5));
      wCtx.restore();
    }
  }

  // 4. Overhead miniature preview when standing right in front of a VIEWABLE tile
  if (state.mode === 'PLAY' && !player.dead && !isAnyModalOpen()) {
    const pCx = player.x + player.w * 0.5;
    const pCy = player.y + player.h * 0.5;
    const ptx = Math.floor(pCx / TILE);
    const pty = Math.floor(pCy / TILE);
    let bestView = null;
    let bestDist = TILE * 2.1;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const info = getMainTileInfo(world, ptx + dx, pty + dy);
        if (!info || info.type !== 'VIEWABLE' || !info.sp || !info.sp._canvases || !info.sp._canvases.length) continue;
        const d = Math.hypot((ptx + dx + 0.5) * TILE - pCx, (pty + dy + 0.5) * TILE - pCy);
        if (d < bestDist) {
          bestDist = d;
          bestView = { tx: ptx + dx, ty: pty + dy, sp: info.sp };
        }
      }
    }
    if (bestView) {
      const sp = bestView.sp;
      const frames = sp._canvases;
      const fIdx = frames.length > 1 ? (Math.floor(state.uiTime * (sp.fps || 6)) % frames.length) : 0;
      const img = frames[fIdx] || frames[0];
      const vTopY = (bestView.ty + 1) * TILE - getSpriteWorldDrawSize(sp);
      const pos = worldToScreen(bestView.tx * TILE + TILE * 0.5, vTopY - 4);
      const artSz = 56;
      const pad = 6;
      wCtx.save();
      wCtx.setTransform(viewport.dpr, 0, 0, viewport.dpr, 0, 0);
      wCtx.imageSmoothingEnabled = false;
      wCtx.font = '16px "Pixellari", monospace';
      const promptW = Math.ceil(wCtx.measureText('SPACE VIEW').width);
      const cardW = Math.max(artSz + pad * 2, promptW + 12);
      const cardH = artSz + pad * 2 + 18;
      const bx = clamp(Math.round(pos.sx - cardW * 0.5), 8, viewport.width - cardW - 8);
      const by = clamp(Math.round(pos.sy - cardH - 6), 46, viewport.height - cardH - 8);
      const artX = Math.round(bx + (cardW - artSz) * 0.5);
      wCtx.fillStyle = 'rgba(13, 14, 17, 0.94)';
      wCtx.fillRect(bx, by, cardW, cardH);
      wCtx.strokeStyle = '#f28c38';
      wCtx.lineWidth = 1;
      wCtx.strokeRect(bx + 0.5, by + 0.5, cardW - 1, cardH - 1);
      wCtx.fillStyle = '#1a1d24';
      wCtx.fillRect(artX, by + pad, artSz, artSz);
      wCtx.drawImage(img, artX, by + pad, artSz, artSz);
      wCtx.fillStyle = '#f6e4d2';
      wCtx.textAlign = 'center';
      wCtx.textBaseline = 'middle';
      wCtx.fillText('SPACE VIEW', Math.round(bx + cardW * 0.5), by + cardH - 10);
      wCtx.textAlign = 'start';
      wCtx.restore();
    }
  }

  // 5. Crisp compact prompt chip when standing next to a SITTABLE / LAYABLE object
  if (state.mode === 'PLAY' && !player.dead && !runtime.seated && !runtime.mount && !isAnyModalOpen()) {
    const nearSeat = findNearbySeat(world);
    if (nearSeat) {
      const label = nearSeat.mode === 'LAY' ? 'LAY (SPACE)' : 'SIT (SPACE)';
      const seatTop = nearSeat.sp
        ? ((nearSeat.ty + 1) * TILE - getSpriteWorldDrawSize(nearSeat.sp) - 4)
        : (nearSeat.ty * TILE - 4);
      const anchorY = nearSeat.solidTop ? Math.min((nearSeat.ty - 1) * TILE - 4, seatTop) : seatTop;
      const pos = worldToScreen(nearSeat.tx * TILE + TILE * 0.5, anchorY);
      wCtx.save();
      wCtx.setTransform(viewport.dpr, 0, 0, viewport.dpr, 0, 0);
      wCtx.font = '16px "Pixellari", monospace';
      const tw = Math.ceil(wCtx.measureText(label).width);
      const bw = tw + 12;
      const bh = 22;
      const bx = clamp(Math.round(pos.sx - bw * 0.5), 8, viewport.width - bw - 8);
      const by = clamp(Math.round(pos.sy - bh), 46, viewport.height - bh - 8);
      wCtx.fillStyle = 'rgba(13, 14, 17, 0.90)';
      wCtx.fillRect(bx, by, bw, bh);
      wCtx.strokeStyle = '#f28c38';
      wCtx.lineWidth = 1;
      wCtx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
      wCtx.fillStyle = '#f6e4d2';
      wCtx.textBaseline = 'middle';
      wCtx.fillText(label, bx + 6, Math.round(by + bh * 0.5));
      wCtx.restore();
    }
  }

  // 6. Pure-canvas In-World Radio / Media Indicator directly above the active INTERACTING tile
  //    (Zero DOM or iframe over the canvas -> zero Windows DirectComposition / MPO UI flickering!)
  const activeMedia = getActiveMediaInfo();
  if (activeMedia && !isAnyModalOpen()) {
    let anchorTx = null;
    let anchorTy = null;
    let anchorSp = null;
    if (Number.isFinite(activeMedia.sourceTx) && Number.isFinite(activeMedia.sourceTy) && activeMedia.sourceKey) {
      const k = activeMedia.sourceKey;
      const mId = (world.layers.main && world.layers.main[k]) || (world.layers.bg && world.layers.bg[k]);
      const sp = mId ? getSpriteById(mId) : null;
      if (sp && sp.type === 'INTERACTING') {
        anchorTx = activeMedia.sourceTx;
        anchorTy = activeMedia.sourceTy;
        anchorSp = sp;
      }
    }
    if (!anchorSp && runtime.interactors && runtime.interactors.length > 0) {
      const needle = String(activeMedia.url || '').toLowerCase();
      for (let i = 0; i < runtime.interactors.length; i++) {
        const it = runtime.interactors[i];
        const sp = getSpriteById(it.id);
        const script = sp && sp.interactOpts && sp.interactOpts.script ? String(sp.interactOpts.script).toLowerCase() : '';
        if (sp && script && (
          (needle && script.includes(needle)) ||
          (activeMedia.mediaKey && activeMedia.mediaKey.startsWith('yt:') && script.includes(activeMedia.mediaKey.slice(3).toLowerCase())) ||
          (activeMedia.mediaKey && activeMedia.mediaKey.startsWith('sp:') && script.includes(activeMedia.mediaKey.split(':').pop().toLowerCase()))
        )) {
          anchorTx = it.tx;
          anchorTy = it.ty;
          anchorSp = sp;
          break;
        }
      }
    }

    if (anchorSp && anchorTx >= minTx - 3 && anchorTx <= maxTx + 3 && anchorTy >= minTy - 3 && anchorTy <= maxTy + 3) {
      const sprSz = getSpriteWorldDrawSize(anchorSp);
      const wx = anchorTx * TILE + TILE * 0.5;
      const topY = (anchorTy + 1) * TILE - sprSz;
      const isSpotify = activeMedia.kind === 'spotify';
      const isAudio = activeMedia.kind === 'audio' || activeMedia.kind === 'video';
      const accent = isSpotify ? '#4ce388' : (isAudio ? '#67d2ff' : '#f28c38');
      const accentSoft = isSpotify ? '#a6f7c6' : (isAudio ? '#bceaff' : '#ffd4a3');

      // Floating dark-studio world badge anchored directly above the INTERACTING tile (never stuck to screen corners!)
      const sideW = state.menusHidden ? 0 : viewport.sidebarW;
      const maxViewX = Math.max(120, viewport.width - sideW);
      const pos = worldToScreen(wx, topY - 5);
      if (pos.sx >= -36 && pos.sx <= maxViewX + 36 && pos.sy >= 24 && pos.sy <= viewport.height + 24) {
        const isHovered = Boolean(pointer.hoverMediaBadge && state.mode === 'PLAY' && !state.selectedSpriteId);
        const labelText = isHovered
          ? (isSpotify ? 'OPEN SPOTIFY' : (activeMedia.kind === 'audio' ? 'AUDIO MENU' : 'WATCH VIDEO'))
          : `${activeMedia.sourceName} · ${activeMedia.provider}`;

        wCtx.save();
        wCtx.setTransform(viewport.dpr, 0, 0, viewport.dpr, 0, 0);
        wCtx.imageSmoothingEnabled = false;
        wCtx.font = '12px "ArkPixel12", monospace';
        const tw = Math.ceil(wCtx.measureText(labelText).width);
        const eqW = 14;
        const padX = 7;
        const bw = padX + eqW + 6 + tw + padX;
        const bh = 22;
        const bx = Math.round(clamp(pos.sx - bw * 0.5, 8, Math.max(8, maxViewX - bw - 8)));
        const by = Math.round(clamp(pos.sy - bh - 5, 48, viewport.height - bh - 12));

        // Subtle pixel drop shadow
        wCtx.fillStyle = 'rgba(0, 0, 0, 0.45)';
        wCtx.fillRect(bx + 2, by + 2, bw, bh);

        // Panel background & crisp border
        wCtx.fillStyle = isHovered ? 'rgba(24, 28, 38, 0.96)' : 'rgba(13, 15, 20, 0.90)';
        wCtx.fillRect(bx, by, bw, bh);
        wCtx.strokeStyle = isHovered ? accentSoft : accent;
        wCtx.lineWidth = 1;
        wCtx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);

        // Tiny pointer notch pointing straight down at the interacting object
        const tipX = Math.round(clamp(pos.sx, bx + 8, bx + bw - 8));
        wCtx.fillStyle = isHovered ? 'rgba(24, 28, 38, 0.96)' : 'rgba(13, 15, 20, 0.90)';
        wCtx.fillRect(tipX - 3, by + bh - 1, 6, 2);
        wCtx.fillStyle = isHovered ? accentSoft : accent;
        wCtx.fillRect(tipX - 3, by + bh, 1, 1);
        wCtx.fillRect(tipX + 2, by + bh, 1, 1);
        wCtx.fillRect(tipX - 2, by + bh + 1, 4, 1);
        wCtx.fillRect(tipX - 1, by + bh + 2, 2, 1);

        // Pure-canvas 4-bar animated pixel equalizer
        const eqBaseY = by + bh - 5;
        const eqX = bx + padX;
        for (let b = 0; b < 4; b++) {
          const barH = activeMedia.paused
            ? 2
            : Math.max(2, Math.min(10, Math.round(2 + (0.5 + 0.5 * Math.sin(state.uiTime * (6.2 + b * 1.4) + b * 1.3)) * 8)));
          wCtx.fillStyle = b % 2 === 0 ? accent : accentSoft;
          wCtx.fillRect(eqX + b * 3, eqBaseY - barH, 2, barH);
        }

        // Crisp label text
        wCtx.fillStyle = isHovered ? '#ffffff' : '#f4e6d7';
        wCtx.textAlign = 'left';
        wCtx.textBaseline = 'middle';
        wCtx.fillText(labelText, eqX + eqW + 5, Math.round(by + bh * 0.5 + 0.5));

        // Gentle rising crisp pixel musical notes drifting cleanly above the badge (never overlaps text at any zoom!)
        if (!activeMedia.paused) {
          for (let n = 0; n < 3; n++) {
            const phase = ((state.uiTime * 0.40 + n * 0.333) % 1 + 1) % 1;
            const noteAlpha = Math.sin(phase * Math.PI) * 0.85;
            if (noteAlpha <= 0.04) continue;
            const nx = Math.round(bx + bw * (0.24 + n * 0.26) + Math.sin(phase * Math.PI * 2 + n * 1.9) * 6);
            const ny = Math.round(by - 5 - phase * 18);
            wCtx.globalAlpha = noteAlpha;
            wCtx.fillStyle = n % 2 === 0 ? accentSoft : accent;
            wCtx.fillRect(nx - 2, ny + 2, 4, 3);
            wCtx.fillRect(nx + 1, ny - 4, 2, 7);
            wCtx.fillRect(nx + 3, ny - 4, 3, 2);
          }
          wCtx.globalAlpha = 1;
        }
        wCtx.restore();

        setMediaBadgeScreenRect({ x: bx, y: by, w: bw, h: bh + 4 });
      }
    }
  }
}

export function resolveTileFrameCanvas(sp, layer, key) {
  if (!sp || !sp._canvases || sp._canvases.length === 0) return null;
  if (sp._canvases.length === 1 || isSingleCelType(sp.type, sp.subType)) return sp._canvases[0];

  if (sp.type === 'INTERACTING') {
    const hasManual = runtime.interactFrames.has(key);
    if (!hasManual && sp._canvases.length >= 2 && hasCanvasPixels(sp._canvases[1])) {
      const src = String((sp.interactOpts && sp.interactOpts.script) || '');
      let prog = null;
      if (src) {
        if (!sp._interactProgram || sp._interactProgram.source !== src) {
          sp._interactProgram = compileInteractingProgram(src);
        }
        prog = sp._interactProgram;
      }
      if (interactingShouldAutoAnimate(sp, prog, false)) {
        const tInt = state.mode === 'PLAY' ? state.simTime : state.uiTime;
        const autoIdx = evalInteractingAutoFrame(sp.interactOpts, tInt, seedFromTileKey(key));
        return sp._canvases[autoIdx];
      }
    }
    const idx = (runtime.interactFrames.get(key) || 0) % sp._canvases.length;
    return sp._canvases[idx];
  }

  if (sp.type === 'ACTIVATOR' && sp.subType === 'CHANGE') {
    if (!runtime.activatedTiles.has(key)) return sp._canvases[0];
    if (sp._canvases.length === 2) return sp._canvases[1];
    const tAct = state.mode === 'PLAY' ? state.simTime : state.uiTime;
    return sp._canvases[1 + (Math.floor(tAct * (sp.fps || 6)) % (sp._canvases.length - 1))];
  }

  if (sp.type === 'BIG_THING' && sp.subType === 'TRANSFORMING') {
    const tr = resolveTransformingBigCell(sp, layer, key);
    return sp._canvases[tr.cellIdx % sp._canvases.length];
  }

  if (sp.type === 'CHANGING') {
    const tChg = state.mode === 'PLAY' ? state.simTime : state.uiTime;
    const chgFps = sp.fps || 6;
    const chgLen = Math.min(2, sp._canvases.length);
    if (sp.subType === 'SPARKLING') {
      // Cell 1 is always drawn solidly; Cell 2 smoothly fades on top in drawLayerTiles as the camera moves
      return sp._canvases[0];
    }
    if (sp.subType === 'LIVELY THING') {
      const idx = evalLivelyFrameIndex(chgLen, tChg, chgFps, seedFromTileKey(key));
      return sp._canvases[idx];
    }
    if (sp.subType === 'CHANGING ON TOUCH' || sp.subType === 'ITEM THROWER') {
      const trigKey = `${layer}:${key}`;
      const trig = worldFX.tileTriggers.get(trigKey);
      if (trig && Number.isFinite(trig.holdUntil)) {
        if (state.simTime < trig.holdUntil) {
          return sp._canvases[Math.min(1, chgLen - 1)];
        }
        worldFX.tileTriggers.delete(trigKey);
      }
      return sp._canvases[0];
    }
    // Default CHANGING THING: loops infinitely between Cell 1 and Cell 2
    return sp._canvases[Math.floor(tChg * chgFps) % chgLen];
  }

  const fps = sp.fps || 6;
  const len = sp._canvases.length;
  const t = state.mode === 'PLAY' ? state.simTime : state.uiTime;

  if (sp.animMode === 'TOUCH' || sp.animMode === 'INTERACT') {
    const trigKey = `${layer}:${key}`;
    const trig = worldFX.tileTriggers.get(trigKey);
    if (!trig) return sp._canvases[0];
    const frameIdx = Math.floor((state.simTime - trig.startTime) * fps);
    if (frameIdx >= len) {
      worldFX.tileTriggers.delete(trigKey);
      return sp._canvases[0];
    }
    return sp._canvases[clamp(frameIdx, 0, len - 1)];
  }

  if (sp.animMode === 'PING-PONG') {
    const span = len * 2 - 2;
    const step = Math.floor(t * fps) % span;
    return sp._canvases[step < len ? step : span - step];
  }

  return sp._canvases[Math.floor(t * fps) % len];
}

/* Shared-edge device-pixel snapping eliminates sub-pixel hairline gaps & double-alpha seams between adjacent tiles */
const LIQUID_PAD_TOP = 4;
const liquidScratchCanvas = document.createElement('canvas');
liquidScratchCanvas.width = TILE;
liquidScratchCanvas.height = TILE + LIQUID_PAD_TOP;
const liquidScratchCtx = liquidScratchCanvas.getContext('2d');
liquidScratchCtx.imageSmoothingEnabled = false;

const liquidOrientCanvas = document.createElement('canvas');
liquidOrientCanvas.width = TILE;
liquidOrientCanvas.height = TILE;
const liquidOrientCtx = liquidOrientCanvas.getContext('2d');
liquidOrientCtx.imageSmoothingEnabled = false;

function drawSnappedWorldImage(ctx, img, wx, wy, ww, wh, originX, originY, scale) {
  const px0 = Math.round(originX + wx * scale);
  const py0 = Math.round(originY + wy * scale);
  const px1 = Math.round(originX + (wx + ww) * scale);
  const py1 = Math.round(originY + (wy + wh) * scale);
  const pw = px1 - px0;
  const ph = py1 - py0;
  if (pw > 0 && ph > 0) {
    ctx.drawImage(img, px0, py0, pw, ph);
  }
}

function drawSnappedOrientedWorldImage(ctx, img, wx, wy, ww, wh, orient, originX, originY, scale) {
  if (!orient) {
    drawSnappedWorldImage(ctx, img, wx, wy, ww, wh, originX, originY, scale);
    return;
  }
  const px0 = Math.round(originX + wx * scale);
  const py0 = Math.round(originY + wy * scale);
  const px1 = Math.round(originX + (wx + ww) * scale);
  const py1 = Math.round(originY + (wy + wh) * scale);
  const pw = px1 - px0;
  const ph = py1 - py0;
  if (pw <= 0 || ph <= 0) return;
  const { flip, rot } = orientToTransform(orient);
  const drawW = (rot & 1) ? ph : pw;
  const drawH = (rot & 1) ? pw : ph;
  ctx.save();
  ctx.translate((px0 + px1) * 0.5, (py0 + py1) * 0.5);
  if (rot) ctx.rotate(rot * Math.PI * 0.5);
  if (flip) ctx.scale(-1, 1);
  ctx.drawImage(img, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
  ctx.restore();
}

const THING_PAD_X = 20;
const THING_PAD_Y = 18;
const thingScratchCanvas = document.createElement('canvas');
thingScratchCanvas.width = TILE + THING_PAD_X * 2;
thingScratchCanvas.height = TILE + THING_PAD_Y * 2;
const thingScratchCtx = thingScratchCanvas.getContext('2d');
thingScratchCtx.imageSmoothingEnabled = false;

const thingClothCanvas = document.createElement('canvas');
thingClothCanvas.width = TILE + THING_PAD_X * 2;
thingClothCanvas.height = TILE + THING_PAD_Y * 2;
const thingClothCtx = thingClothCanvas.getContext('2d');
thingClothCtx.imageSmoothingEnabled = false;
const _clothRowSlopes = new Float32Array(64);

/* Crisp 1:1 pixel-strip deformation, parting, eddy swirl & fold shading for FURRY, DRIFTY & CLOTHY */
function drawDynamicThingTile(ctx, canvas, sp, layer, key, tx, ty, orient, originX, originY, scale, alpha = 1) {
  const sub = sp.subType;
  const opts = sp.thingOpts || {};
  const { dx: baseWorldX, dy: baseWorldY, dw: baseSz } = getSpriteWorldDrawRect(sp, tx, ty);
  let srcCanvas = canvas;
  if (orient) {
    const sw = canvas.width;
    const sh = canvas.height;
    if (liquidOrientCanvas.width !== sw || liquidOrientCanvas.height !== sh) {
      liquidOrientCanvas.width = sw;
      liquidOrientCanvas.height = sh;
    }
    liquidOrientCtx.setTransform(1, 0, 0, 1, 0, 0);
    liquidOrientCtx.imageSmoothingEnabled = false;
    liquidOrientCtx.clearRect(0, 0, sw, sh);
    drawOrientedCanvas(liquidOrientCtx, canvas, sw * 0.5, sh * 0.5, sw, sh, orient);
    srcCanvas = liquidOrientCanvas;
  }

  const srcW = srcCanvas.width;
  const srcH = srcCanvas.height;
  const t = state.mode === 'PLAY' ? state.simTime : state.uiTime;
  const seed = tx * 1.37 + ty * 2.19;
  const windNorm = clamp((envSys.windX || 0) / 85, -1.6, 1.6);
  const m = runtime.thingMotion.get(`${layer}:${key}`) || null;

  const padW = baseSz + THING_PAD_X * 2;
  const padH = baseSz + THING_PAD_Y * 2;
  if (thingScratchCanvas.width < padW || thingScratchCanvas.height < padH) {
    thingScratchCanvas.width = Math.max(thingScratchCanvas.width, padW);
    thingScratchCanvas.height = Math.max(thingScratchCanvas.height, padH);
  }
  if (thingClothCanvas.width < padW || thingClothCanvas.height < padH) {
    thingClothCanvas.width = Math.max(thingClothCanvas.width, padW);
    thingClothCanvas.height = Math.max(thingClothCanvas.height, padH);
  }
  thingScratchCtx.setTransform(1, 0, 0, 1, 0, 0);
  thingScratchCtx.globalAlpha = 1;
  thingScratchCtx.globalCompositeOperation = 'source-over';
  thingScratchCtx.clearRect(0, 0, padW, padH);
  thingScratchCtx.imageSmoothingEnabled = false;

  let drawAlpha = alpha;
  const upVec = orient ? transformOrientVec(0, -1, orient) : { x: 0, y: -1 };
  const invSpan = 1 / Math.max(1, baseSz - 1);

  if (sub === 'FURRY') {
    // Furry: root-anchored elastic bending, footstep squash/rebound & true outward tuft parting
    const anchorTop = upVec.y > 0.5;
    const layout = opts.layout || 'SINGLE';
    const style = opts.style || 'NORMAL';
    const idleSway = Math.sin(t * 2.3 + seed) * 0.65 + windNorm * (1.85 + Math.sin(t * 4.2 + seed) * 0.5);
    const reactBend = m ? m.bend : 0;
    const reactPushX = m ? m.pushX : 0;
    const reactPushY = m ? m.pushY : 0;
    const reactRip = m ? m.ripple : 0;
    const reactPart = m ? (m.partX || 0) : 0;
    const reactSq = m ? (m.squash || 0) : 0;
    const energy = m ? m.energy : 0;
    const bowDir = anchorTop ? -1 : 1;

    const stampFurry = (baseOx, baseOy, extraBend, copySeed, copyScale = 1, sideSpread = 0) => {
      const sqY = clamp(1 - reactSq * 0.34, 0.72, 1.18);
      const sqX = clamp(1 + reactSq * 0.16, 0.9, 1.16);
      const dstW = Math.max(4, Math.round(baseSz * copyScale * sqX));
      const dstH = Math.max(4, Math.round(baseSz * copyScale * sqY));
      const rowInv = 1 / Math.max(1, dstH - 1);
      const partOffsetX = sideSpread * reactPart * 2.4;
      const localX0 = Math.round(THING_PAD_X + (baseSz - dstW) * 0.5 + baseOx + partOffsetX);
      const localY0 = Math.round(THING_PAD_Y + (anchorTop ? 0 : (baseSz - dstH)) + baseOy);
      const weedJitter = style === 'WEEDY' ? Math.sin(t * 3.1 + copySeed * 2.1) * (0.95 + energy * 1.35) : 0;
      const partBend = sideSpread * reactPart * 3.1;
      const tipShift = clamp(idleSway + reactBend + extraBend + partBend + weedJitter, -10.2, 10.2);
      const absTip = Math.abs(tipShift);
      for (let y = 0; y < dstH; y++) {
        const u = anchorTop ? (y * rowInv) : (1 - y * rowInv);
        const sy = clamp(Math.floor((y / dstH) * srcH), 0, srcH - 1);
        const rustle = (energy > 0.04 || Math.abs(reactRip) > 0.04)
          ? Math.sin(t * 9.5 + copySeed + y * 0.62) * (energy * 0.72 + Math.abs(reactRip) * 0.32) * u * u
          : 0;
        // True circular arc drop: bending sharply sideways pulls tips naturally toward the ground
        const curveX = tipShift * (0.28 * u + 0.72 * u * u);
        const shiftX = Math.round(clamp(curveX + rustle, -THING_PAD_X + 1, THING_PAD_X - 1));
        const bowY = absTip > 1.4
          ? Math.round(u * u * Math.min(3.8, (absTip * absTip) * 0.055)) * bowDir
          : 0;
        // On SINGLE layout, subtly flare/part top pixels slightly when pressed down
        const rowFlare = (layout === 'SINGLE' && reactPart > 0.08) ? Math.round(reactPart * u * 1.4) : 0;
        thingScratchCtx.drawImage(
          srcCanvas,
          0, sy, srcW, 1,
          localX0 + shiftX - Math.floor(rowFlare * 0.5),
          localY0 + y + bowY,
          dstW + rowFlare, 1
        );
      }
    };

    if (layout === 'CLUSTER' || layout === 'SPARSE') {
      const offsets = layout === 'SPARSE' ? [-6, 0, 6] : [-8, -4, 0, 4, 8];
      const halfSpan = Math.max(1, (offsets.length - 1) * 0.5);
      for (let ci = 0; ci < offsets.length; ci++) {
        const ox = offsets[ci];
        const sideNorm = (ci - halfSpan) / halfSpan; // -1 (left) .. +1 (right)
        const cSeed = seed + ci * 1.43;
        const microBend = Math.sin(t * 2.8 + cSeed) * 0.62 + sideNorm * 0.45;
        const oy = (ci & 1) === 1 ? -1 : 0;
        stampFurry(ox + reactPushX, oy + reactPushY, microBend, cSeed, 0.76, sideNorm);
      }
    } else if (layout === 'ROUND') {
      const spin = t * 0.72 + reactRip * 0.42 + reactBend * 0.16;
      const rad = 3.8 + clamp(Math.abs(reactBend) * 0.45 + energy * 1.85 + reactPart * 1.9, 0, 5.6);
      for (let ci = 0; ci < 5; ci++) {
        const ang = spin + (ci * Math.PI * 2) / 5;
        const ox = Math.round(Math.cos(ang) * rad);
        const oy = Math.round(Math.sin(ang) * rad * 0.72);
        stampFurry(ox + reactPushX, oy + reactPushY, Math.cos(ang) * (1.1 + energy * 1.5), seed + ci * 1.7, 0.7, Math.cos(ang));
      }
    } else {
      stampFurry(reactPushX, reactPushY, 0, seed, 1, 0);
    }
  } else if (sub === 'DRIFTY') {
    // Drifty: silky 2D buoyant displacement, eddy tilt, wake breath & translucent trailing after-wisp echo
    const lw = opts.lightweight ? 1.28 : 1.04;
    const pushX = m ? m.pushX : 0;
    const pushY = m ? m.pushY : 0;
    const pushVx = m ? m.pushVx : 0;
    const pushVy = m ? m.pushVy : 0;
    const swirl = m ? m.bend : 0;
    const tilt = m ? (m.tilt || 0) : 0;
    const sq = m ? (m.squash || 0) : 0;
    const energy = m ? m.energy : 0;

    const driftX = (Math.sin(t * 1.18 + seed) * 2.5 + Math.cos(t * 0.59 + seed * 1.7) * 0.95) * lw + windNorm * 2.6 * lw + pushX;
    const driftY = (Math.sin(t * 1.65 + seed * 1.3) * 2.3 + Math.cos(t * 0.82 + seed * 0.6) * 0.75) * lw + pushY;
    const baseDx = clamp(driftX, -THING_PAD_X + 3, THING_PAD_X - 3);
    const baseDy = clamp(driftY, -THING_PAD_Y + 3, THING_PAD_Y - 3);
    drawAlpha *= 0.86 + 0.14 * Math.sin(t * 1.9 + seed);

    const drawDriftyPass = (offX, offY, passTilt, passAlpha, wispAmp) => {
      thingClothCtx.setTransform(1, 0, 0, 1, 0, 0);
      thingClothCtx.clearRect(0, 0, padW, padH);
      thingClothCtx.imageSmoothingEnabled = false;
      for (let y = 0; y < baseSz; y++) {
        const u = y * invSpan - 0.5;
        const sy = clamp(Math.floor((y / baseSz) * srcH), 0, srcH - 1);
        const wisp = Math.sin(t * (2.6 + energy * 1.8) + seed + y * 0.36) * wispAmp + swirl * u * 0.82;
        const sxOff = Math.round(clamp(wisp, -THING_PAD_X + 2, THING_PAD_X - 2));
        thingClothCtx.drawImage(srcCanvas, 0, sy, srcW, 1, THING_PAD_X + sxOff, THING_PAD_Y + y, baseSz, 1);
      }

      const cx = THING_PAD_X + baseSz * 0.5 + offX;
      const cy = THING_PAD_Y + baseSz * 0.5 + offY;
      const breath = 1 + Math.sin(t * 2.1 + seed) * 0.035 + sq * 0.14;
      const stretchX = clamp(breath + Math.min(0.14, Math.abs(pushVx) * 0.0018), 0.9, 1.18);
      const stretchY = clamp(breath + Math.min(0.12, Math.abs(pushVy) * 0.0016), 0.9, 1.16);

      thingScratchCtx.save();
      thingScratchCtx.globalAlpha = passAlpha;
      thingScratchCtx.imageSmoothingEnabled = false;
      thingScratchCtx.translate(Math.round(cx), Math.round(cy));
      if (Math.abs(passTilt) > 0.008) thingScratchCtx.rotate(passTilt);
      if (Math.abs(stretchX - 1) > 0.02 || Math.abs(stretchY - 1) > 0.02) {
        thingScratchCtx.scale(stretchX, stretchY);
      }
      thingScratchCtx.drawImage(thingClothCanvas, 0, 0, padW, padH, -Math.round(THING_PAD_X + baseSz * 0.5), -Math.round(THING_PAD_Y + baseSz * 0.5), padW, padH);
      thingScratchCtx.restore();
    };

    // Dreamy translucent after-wisp trail behind actively swept Drifty tiles
    const moveSpd = Math.hypot(pushVx, pushVy);
    if (energy > 0.14 || moveSpd > 8) {
      const trailAlpha = clamp(energy * 0.24 + moveSpd * 0.004, 0.08, 0.36);
      const trailDx = clamp(baseDx - pushVx * 0.1 - pushX * 0.18, -THING_PAD_X + 2, THING_PAD_X - 2);
      const trailDy = clamp(baseDy - pushVy * 0.1 - pushY * 0.18, -THING_PAD_Y + 2, THING_PAD_Y - 2);
      drawDriftyPass(trailDx, trailDy, tilt * 0.65, trailAlpha, 1.1 + energy * 0.75);
    }
    const idleTilt = Math.sin(t * 1.1 + seed) * 0.06 * lw;
    drawDriftyPass(baseDx, baseDy, tilt + idleTilt, 1, 0.68 + energy * 0.58);
  } else {
    // Clothy: tear-free 8-connected pendulum billow, gapless hem lift & pixel-masked fold shading
    const layout = opts.layout || 'SINGLE';
    const lw = opts.lightweight ? 1.24 : 1.0;
    const reactBend = m ? m.bend : 0;
    const reactPushX = m ? m.pushX : 0;
    const reactPushY = m ? m.pushY : 0;
    const reactRip = m ? m.ripple : 0;
    const reactPart = m ? (m.partX || 0) : 0;
    const energy = m ? m.energy : 0;
    const swing = windNorm * 2.6 * lw + reactBend * 0.86 + Math.sin(t * 1.85 + seed) * 0.72 * lw;
    const waveAmp = (0.78 + Math.abs(windNorm) * 0.95 + energy * 1.45) * lw;

    const stampCloth = (baseOx, baseOy, extraSkew, copySeed, copyScale = 1, sideSpread = 0) => {
      const dstW = Math.max(4, Math.round(baseSz * copyScale));
      const dstH = Math.max(4, Math.round(baseSz * copyScale));
      const partOff = sideSpread * reactPart * 2.2;
      const localX0 = Math.round(THING_PAD_X + (baseSz - dstW) * 0.5 + baseOx + partOff);
      const localY0 = Math.round(THING_PAD_Y + (baseSz - dstH) * 0.5 + baseOy);

      // Compute smooth monotonic vertical hem lift (compresses height cleanly with ZERO horizontal row gaps!)
      const panelSwing = swing + sideSpread * reactPart * 2.5 + reactPushX * 0.65;
      const maxSwingAbs = Math.abs(panelSwing) + waveAmp * 0.45;
      const arcLift = Math.min(3.2, (maxSwingAbs * maxSwingAbs) / Math.max(14, dstH * 2.8));
      const upLift = reactPushY < 0 ? Math.min(2.2, -reactPushY * 0.42) : 0;
      const liftPx = Math.round(clamp(arcLift + upLift, 0, Math.min(3, Math.floor(dstH * 0.2))));
      const effH = Math.max(4, dstH - liftPx);
      const rowInv = 1 / Math.max(1, effH - 1);
      // Gentle downward tug moves the whole panel intact by at most 1px instead of splitting rows apart
      const downNudge = reactPushY > 0.8 ? Math.min(1, Math.round(reactPushY * 0.25)) : 0;

      // Isolate each cloth panel in thingClothCanvas so fold highlights/shadows mask cleanly via source-atop!
      thingClothCtx.setTransform(1, 0, 0, 1, 0, 0);
      thingClothCtx.globalCompositeOperation = 'source-over';
      thingClothCtx.globalAlpha = 1;
      thingClothCtx.clearRect(0, 0, padW, padH);
      thingClothCtx.imageSmoothingEnabled = false;

      const rowSlopes = effH <= _clothRowSlopes.length ? _clothRowSlopes : new Float32Array(effH);
      let prevRawShift = 0;
      let prevShiftX = 0;

      for (let oy = 0; oy < effH; oy++) {
        const u = oy * rowInv;
        const sy = clamp(Math.floor((oy / effH) * srcH), 0, srcH - 1);
        // Pin top edge cleanly (weight = 0 at u = 0) and build smooth graceful S-wave toward bottom hem
        const weight = Math.pow(u, 1.22);
        const travelWave = Math.sin(t * 3.6 - u * 3.2 + copySeed) * waveAmp
          + Math.sin(t * 6.2 - u * 4.8 + copySeed * 1.7) * (0.20 + energy * 0.36) * lw;
        const disturbWave = Math.abs(reactRip) > 0.03
          ? Math.sin(t * 8.4 - u * 4.2 + copySeed) * reactRip * 1.08
          : 0;
        const rawShift = (panelSwing + travelWave + disturbWave) * weight + extraSkew * u * 0.7;
        const slope = oy === 0 ? 0 : (rawShift - prevRawShift);
        prevRawShift = rawShift;
        rowSlopes[oy] = slope;

        // Enforce strict 8-connected pixel continuity (|ΔshiftX| <= 1 per row) so pixel art NEVER tears!
        let shiftX = Math.round(clamp(rawShift, -THING_PAD_X + 2, THING_PAD_X - 2));
        if (oy === 0) {
          shiftX = 0;
        } else if (shiftX > prevShiftX + 1) {
          shiftX = prevShiftX + 1;
        } else if (shiftX < prevShiftX - 1) {
          shiftX = prevShiftX - 1;
        }
        prevShiftX = shiftX;

        const drawY = localY0 + downNudge + oy;
        // Draw every row at exact un-pinched dstW so zero columns of pixels are dropped!
        thingClothCtx.drawImage(srcCanvas, 0, sy, srcW, 1, localX0 + shiftX, drawY, dstW, 1);
      }

      // Crisp pixel-masked 3D cloth fold highlights & shadows (strictly clipped to opaque cloth pixels)
      if (energy > 0.08 || Math.abs(swing) > 1.0) {
        thingClothCtx.globalCompositeOperation = 'source-atop';
        for (let oy = 1; oy < effH; oy++) {
          const sl = rowSlopes[oy];
          if (Math.abs(sl) < 0.22) continue;
          const intensity = clamp((Math.abs(sl) - 0.20) * 0.14, 0, 0.21);
          thingClothCtx.fillStyle = sl > 0
            ? `rgba(255, 252, 240, ${intensity.toFixed(3)})`
            : `rgba(8, 10, 18, ${(intensity * 1.22).toFixed(3)})`;
          thingClothCtx.fillRect(0, localY0 + downNudge + oy, padW, 1);
        }
        thingClothCtx.globalCompositeOperation = 'source-over';
      }

      thingScratchCtx.drawImage(thingClothCanvas, 0, 0, padW, padH, 0, 0, padW, padH);
    };

    if (layout === 'CLUSTER') {
      // Clothy 5-panel square cluster with outward curtain parting when brushed through
      const pts = [
        { ox: -5, oy: -4, sk: -1.4, side: -1 },
        { ox: 5, oy: -4, sk: 1.4, side: 1 },
        { ox: -5, oy: 4, sk: 1.2, side: -1 },
        { ox: 5, oy: 4, sk: -1.2, side: 1 },
        { ox: 0, oy: 0, sk: 0, side: 0 }
      ];
      for (let ci = 0; ci < pts.length; ci++) {
        const pt = pts[ci];
        stampCloth(pt.ox, pt.oy, pt.sk, seed + ci * 1.31, 0.7, pt.side);
      }
    } else {
      stampCloth(0, 0, 0, seed, 1, 0);
    }
  }

  const px0 = Math.round(originX + (baseWorldX - THING_PAD_X) * scale);
  const py0 = Math.round(originY + (baseWorldY - THING_PAD_Y) * scale);
  const px1 = Math.round(originX + (baseWorldX - THING_PAD_X + padW) * scale);
  const py1 = Math.round(originY + (baseWorldY - THING_PAD_Y + padH) * scale);
  const pw = px1 - px0;
  const ph = py1 - py0;
  if (pw > 0 && ph > 0) {
    if (drawAlpha < 0.999) {
      ctx.globalAlpha = clamp(drawAlpha, 0, 1);
      ctx.drawImage(thingScratchCanvas, 0, 0, padW, padH, px0, py0, pw, ph);
      ctx.globalAlpha = 1;
    } else {
      ctx.drawImage(thingScratchCanvas, 0, 0, padW, padH, px0, py0, pw, ph);
    }
  }
}

/* Crisp sprite-copy particles for DRIFTY (rising/swirling wisps) & FURRY (land-ripped tufts) */
function drawThingParticles(targetLayer) {
  const list = runtime.thingParticles;
  if (!list || list.length === 0) return;
  wCtx.save();
  wCtx.imageSmoothingEnabled = false;
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    if (p.layer !== targetLayer) continue;
    const sp = getSpriteById(p.spriteId);
    if (!sp || !sp._canvases || !sp._canvases[0]) continue;
    const img = sp._canvases[0];
    const progress = clamp(p.life / Math.max(0.1, p.maxLife), 0, 1);
    let a = 1;
    let dynScale = p.scale || 0.7;
    if (p.kind === 'drifty') {
      const fadeIn = clamp(progress / 0.16, 0, 1);
      const fadeOut = clamp((1 - progress) / 0.52, 0, 1);
      a = fadeIn * fadeOut * 0.78;
      // Gently bloom as it floats upward and dissolves
      dynScale *= 0.85 + 0.32 * progress;
    } else {
      a = clamp((1 - progress) / 0.42, 0, 1) * 0.94;
    }
    if (a <= 0.02) continue;
    const drawSz = Math.max(4, Math.round(getSpriteWorldDrawSize(sp) * dynScale));
    const { flip, rot } = orientToTransform(p.orient || 0);
    wCtx.save();
    wCtx.globalAlpha = a;
    wCtx.translate(p.x, p.y);
    const totalRot = rot * Math.PI * 0.5 + (p.rot || 0);
    if (Math.abs(totalRot) > 0.002) wCtx.rotate(totalRot);
    if (flip) wCtx.scale(-1, 1);
    wCtx.drawImage(img, -drawSz * 0.5, -drawSz * 0.5, drawSz, drawSz);
    wCtx.restore();
  }
  wCtx.restore();
}

const _liqTopY = new Int16Array(64);
const _liqCrest = new Float32Array(64);

/* Gently bobbing pixel water surface for exposed top-row LIQUID tiles */
export function drawLiquidSurfaceTile(ctx, canvas, tx, ty, sp, originX, originY, scale, orient = 0) {
  const rawLiqAlpha = getLiquidOpacity(sp);
  const buildGhost = state.mode === 'BUILD' && rawLiqAlpha < 0.06;
  if (rawLiqAlpha <= 0.001 && !buildGhost) return;
  const effLiqAlpha = buildGhost ? 0.14 : rawLiqAlpha;

  let srcCanvas = canvas;
  if (orient) {
    const sw = canvas.width;
    const sh = canvas.height;
    if (liquidOrientCanvas.width !== sw || liquidOrientCanvas.height !== sh) {
      liquidOrientCanvas.width = sw;
      liquidOrientCanvas.height = sh;
    }
    liquidOrientCtx.setTransform(1, 0, 0, 1, 0, 0);
    liquidOrientCtx.imageSmoothingEnabled = false;
    liquidOrientCtx.clearRect(0, 0, sw, sh);
    drawOrientedCanvas(liquidOrientCtx, canvas, sw * 0.5, sh * 0.5, sw, sh, orient);
    srcCanvas = liquidOrientCanvas;
  }
  const { dx: baseX, dy: baseY, dw: baseSz } = getSpriteWorldDrawRect(sp, tx, ty);
  const srcW = srcCanvas.width;
  const srcH = srcCanvas.height;
  const t = state.mode === 'PLAY' ? state.simTime : state.uiTime;
  const cols = sp._liquidColors || {
    crest: 'rgba(148, 204, 236, 0.44)',
    edge: 'rgba(116, 184, 224, 0.24)',
    veil: 'rgba(130, 194, 230, 0.16)',
    sub: 'rgba(104, 174, 218, 0.15)',
    glint: 'rgba(196, 232, 250, 0.52)'
  };

  // Couple active splashes & swim wake ripples on the waterline
  let rippleEnergy = 0;
  for (let i = 0; i < worldFX.waterRipples.length; i++) {
    const r = worldFX.waterRipples[i];
    if (Math.abs(r.y - baseY) > baseSz * 1.4) continue;
    const dx = Math.abs(r.x - (baseX + baseSz * 0.5));
    if (dx < TILE * 3.2) {
      const p = clamp(r.timer / r.maxTimer, 0, 1);
      rippleEnergy += (1 - p) * (1 - dx / (TILE * 3.2)) * 1.45;
    }
  }

  // Composite all softly rolling pixel columns at 1:1 integer pixels without vertical stretching or harsh top crust
  const totalH = LIQUID_PAD_TOP + baseSz;
  if (liquidScratchCanvas.width < baseSz || liquidScratchCanvas.height < totalH) {
    liquidScratchCanvas.width = Math.max(liquidScratchCanvas.width, baseSz);
    liquidScratchCanvas.height = Math.max(liquidScratchCanvas.height, totalH);
  }
  liquidScratchCtx.clearRect(0, 0, baseSz, totalH);
  liquidScratchCtx.imageSmoothingEnabled = false;

  const hasRipple = rippleEnergy > 0.02;
  const clampedRip = hasRipple ? Math.min(1.45, rippleEnergy) : 0;
  const tWave1 = t * 1.65;
  const tWave2 = -t * 1.15 + 1.3;
  const tRip = -t * 10.5;
  const tGlint = t * 2.2;

  if (baseSz <= 64 && srcW === baseSz && srcH === baseSz) {
    // Fast horizontal-run batched path (typically 2-4 drawImage calls instead of 19-38 per water tile!)
    for (let cx = 0; cx < baseSz; cx++) {
      const worldPx = baseX + cx;
      const wave1 = Math.sin(worldPx * 0.13 + tWave1);
      const wave2 = Math.sin(worldPx * 0.24 + tWave2);
      const splashWave = hasRipple ? Math.sin(worldPx * 0.52 + tRip) * clampedRip : 0;
      const crestAmt = wave1 * 0.56 + wave2 * 0.32 + splashWave;
      const bob = -Math.round(clamp(crestAmt, -1.5, 1.5));
      _liqCrest[cx] = crestAmt;
      _liqTopY[cx] = clamp(LIQUID_PAD_TOP + 1 + bob, 1, totalH - 1);
    }

    let runX = 0;
    while (runX < baseSz) {
      const localTopY = _liqTopY[runX];
      let runEnd = runX + 1;
      while (runEnd < baseSz && _liqTopY[runEnd] === localTopY) runEnd++;
      const runW = runEnd - runX;
      const remainH = totalH - localTopY;
      const visibleH = Math.min(baseSz, remainH);
      liquidScratchCtx.drawImage(srcCanvas, runX, 0, runW, visibleH, runX, localTopY, runW, visibleH);
      if (remainH > visibleH) {
        liquidScratchCtx.drawImage(srcCanvas, runX, srcH - 1, runW, 1, runX, localTopY + visibleH, runW, remainH - visibleH);
      }
      runX = runEnd;
    }

    let lastStyle = '';
    for (let cx = 0; cx < baseSz; cx++) {
      const localTopY = _liqTopY[cx];
      const crestAmt = _liqCrest[cx];
      const remainH = totalH - localTopY;
      const topCol = (crestAmt > 0.64 && ((Math.floor((baseX + cx) * 0.5 + tGlint)) % 9 === 0))
        ? cols.glint
        : (crestAmt > 0.15 ? cols.crest : cols.edge);
      if (topCol !== lastStyle) {
        liquidScratchCtx.fillStyle = topCol;
        lastStyle = topCol;
      }
      liquidScratchCtx.fillRect(cx, localTopY, 1, 1);
      if (remainH > 2 && crestAmt > 0.05) {
        if (cols.sub !== lastStyle) {
          liquidScratchCtx.fillStyle = cols.sub;
          lastStyle = cols.sub;
        }
        liquidScratchCtx.fillRect(cx, localTopY + 1, 1, 1);
      }
    }
  } else {
    const stepW = baseSz / srcW;
    for (let cx = 0; cx < baseSz; cx++) {
      const worldPx = baseX + cx;
      const wave1 = Math.sin(worldPx * 0.13 + tWave1);
      const wave2 = Math.sin(worldPx * 0.24 + tWave2);
      const splashWave = hasRipple ? Math.sin(worldPx * 0.52 + tRip) * clampedRip : 0;
      const crestAmt = wave1 * 0.56 + wave2 * 0.32 + splashWave;
      const bob = -Math.round(clamp(crestAmt, -1.5, 1.5));
      const localTopY = clamp(LIQUID_PAD_TOP + 1 + bob, 1, totalH - 1);
      const remainH = totalH - localTopY;
      const visibleH = Math.min(baseSz, remainH);
      const sx = clamp(Math.floor(cx / stepW), 0, srcW - 1);
      const srcSliceH = clamp(Math.round((visibleH / baseSz) * srcH), 1, srcH);

      liquidScratchCtx.drawImage(srcCanvas, sx, 0, 1, srcSliceH, cx, localTopY, 1, visibleH);
      if (remainH > visibleH) {
        liquidScratchCtx.drawImage(srcCanvas, sx, srcH - 1, 1, 1, cx, localTopY + visibleH, 1, remainH - visibleH);
      }

      liquidScratchCtx.fillStyle = crestAmt > 0.15 ? cols.crest : cols.edge;
      liquidScratchCtx.fillRect(cx, localTopY, 1, 1);
      if (remainH > 2 && crestAmt > 0.05) {
        liquidScratchCtx.fillStyle = cols.sub;
        liquidScratchCtx.fillRect(cx, localTopY + 1, 1, 1);
      }
      if (crestAmt > 0.64 && ((Math.floor(worldPx * 0.5 + tGlint)) % 9 === 0)) {
        liquidScratchCtx.fillStyle = cols.glint;
        liquidScratchCtx.fillRect(cx, localTopY, 1, 1);
      }
    }
  }

  const px0 = Math.round(originX + baseX * scale);
  const py0 = Math.round(originY + (baseY - LIQUID_PAD_TOP) * scale);
  const px1 = Math.round(originX + (baseX + baseSz) * scale);
  const py1 = Math.round(originY + (baseY + baseSz) * scale);
  if (px1 > px0 && py1 > py0) {
    if (effLiqAlpha < 0.999) {
      const prevA = ctx.globalAlpha;
      ctx.globalAlpha = prevA * effLiqAlpha;
      ctx.drawImage(liquidScratchCanvas, 0, 0, baseSz, totalH, px0, py0, px1 - px0, py1 - py0);
      ctx.globalAlpha = prevA;
    } else {
      ctx.drawImage(liquidScratchCanvas, 0, 0, baseSz, totalH, px0, py0, px1 - px0, py1 - py0);
    }
  }
}

function drawEmergingHazardTile(ctx, sp, tx, ty, orient, originX, originY, scale) {
  const isBuild = state.mode === 'BUILD';
  const tNow = isBuild ? state.uiTime : state.simTime;
  const em = evalEmergingHazard(tx, ty, sp.harmOpts, orient, tNow, true);
  const canvases = sp._canvases;
  if (!canvases || canvases.length === 0) return;
  const { dx: baseDx, dy: baseDy, dw, dh } = getSpriteWorldDrawRect(sp, tx, ty);

  if (canvases.length > 1) {
    // Multi-frame DEADLY EMERGING: frame 0 retracted/shaking -> intermediate -> last frame emerged
    const maxIdx = canvases.length - 1;
    const fIdx = (em.phase === 'hidden' || em.phase === 'shake')
      ? 0
      : clamp(Math.round(em.amount * maxIdx), 0, maxIdx);
    const frameC = canvases[fIdx] || canvases[0];
    drawSnappedOrientedWorldImage(
      ctx,
      frameC,
      baseDx + em.shakeX,
      baseDy + em.shakeY,
      dw,
      dh,
      orient,
      originX,
      originY,
      scale
    );
    return;
  }

  // Single-frame DEADLY EMERGING: clipped slide out from base edge (ghosted in BUILD when hidden so editable)
  const px0 = Math.round(originX + baseDx * scale);
  const py0 = Math.round(originY + baseDy * scale);
  const px1 = Math.round(originX + (baseDx + dw) * scale);
  const py1 = Math.round(originY + (baseDy + dh) * scale);
  const pw = px1 - px0;
  const ph = py1 - py0;
  if (pw <= 0 || ph <= 0) return;

  if (em.amount <= 0.01) {
    if (isBuild) {
      ctx.save();
      ctx.globalAlpha = 0.34;
      drawSnappedOrientedWorldImage(ctx, canvases[0], baseDx, baseDy, dw, dh, orient, originX, originY, scale);
      ctx.restore();
    }
    return;
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(px0, py0, pw, ph);
  ctx.clip();
  const slideOff = (1 - em.amount) * dw;
  const dx = baseDx - em.dirX * slideOff + em.shakeX;
  const dy = baseDy - em.dirY * slideOff + em.shakeY;
  drawSnappedOrientedWorldImage(ctx, canvases[0], dx, dy, dw, dh, orient, originX, originY, scale);
  if (em.phase === 'shake') {
    ctx.globalAlpha = 0.72;
    ctx.fillStyle = '#f28c38';
    const edgePx = Math.max(1, Math.round(scale));
    if (em.dirY < 0) ctx.fillRect(px0, py1 - edgePx, pw, edgePx);
    else if (em.dirY > 0) ctx.fillRect(px0, py0, pw, edgePx);
    else if (em.dirX < 0) ctx.fillRect(px1 - edgePx, py0, edgePx, ph);
    else ctx.fillRect(px0, py0, edgePx, ph);
  }
  ctx.restore();
}

function isPlaceableTileId(id) {
  if (!id) return false;
  if (id === STARTER_TILE_ID) return true;
  const sp = getSpriteById(id);
  return Boolean(sp && !isGearType(sp.type));
}

/* Smart-Fill BACK: auto-fills behind foreground objects surrounded by BACK tiles (memoized per world edit) */
function resolveSmartFillBack(world, tx, ty, keyOpt = null) {
  const bg = world.layers.bg;
  if (!bg) return null;
  if (!getBgEffectIndex(world).hasBackTiles) return null;

  const cacheKey = keyOpt || `${tx},${ty}`;
  if (worldTileCache.world === world && !worldTileCache.dirty) {
    const cached = worldTileCache.smartFillCache.get(cacheKey);
    if (cached !== undefined) return cached;
  }

  const probe = (nx, ny) => {
    const k = `${nx},${ny}`;
    const id = bg[k];
    if (!id || id === STARTER_TILE_ID) return null;
    const sp = getSpriteById(id);
    if (!isSmartBackSprite(sp)) return null;
    return { id, sp, orient: getTileOrient(world, 'bg', k) };
  };

  const nTop = probe(tx, ty - 1);
  const nBot = probe(tx, ty + 1);
  const nLft = probe(tx - 1, ty);
  const nRgt = probe(tx + 1, ty);
  const orthCount = (nTop ? 1 : 0) + (nBot ? 1 : 0) + (nLft ? 1 : 0) + (nRgt ? 1 : 0);

  // Smart-fill when 3+ orthogonal BACKs surround the cell, OR 2 opposite BACKs bridge across it,
  // OR 2 adjacent orthogonal BACKs + 2+ diagonal BACKs enclose an interior corner cleanly.
  let qualified = orthCount >= 3 || Boolean(nLft && nRgt) || Boolean(nTop && nBot);
  if (!qualified && orthCount === 2) {
    const diagCount = (probe(tx - 1, ty - 1) ? 1 : 0)
      + (probe(tx + 1, ty - 1) ? 1 : 0)
      + (probe(tx - 1, ty + 1) ? 1 : 0)
      + (probe(tx + 1, ty + 1) ? 1 : 0);
    if (diagCount >= 2) qualified = true;
  }
  let best = null;
  if (qualified) {
    // Deterministic majority vote among orthogonal BACK neighbors
    const list = [];
    if (nTop) list.push(nTop);
    if (nLft) list.push(nLft);
    if (nRgt) list.push(nRgt);
    if (nBot) list.push(nBot);

    best = list[0];
    let bestVotes = 0;
    for (let i = 0; i < list.length; i++) {
      let votes = 0;
      for (let j = 0; j < list.length; j++) {
        if (list[j].id === list[i].id) votes++;
      }
      if (votes > bestVotes) {
        bestVotes = votes;
        best = list[i];
      }
    }
  }
  if (worldTileCache.world === world && !worldTileCache.dirty) {
    if (worldTileCache.smartFillCache.size > 16384) worldTileCache.smartFillCache.clear();
    worldTileCache.smartFillCache.set(cacheKey, best);
  }
  return best;
}

function isSolidMainTile(id, sp, key) {
  if (id === STARTER_TILE_ID) return true;
  if (!sp) return false;
  if (sp.behindPlayer) return false;
  if (sp.type === 'SOLID' || sp.type === 'SLOPE' || sp.type === 'BOUNCY' || sp.type === 'SLIDEY') {
    return true;
  }
  if (sp.type === 'CRUMBLING') {
    if (sp.subType === 'FLEXIBLE' || state.mode === 'BUILD') return true;
    const c = runtime.crumbling.get(key);
    return !(c && (c.state === 'gone' || c.state === 'fadein'));
  }
  if (sp.type === 'PUSHING' && sp.subType === 'CONVEYOR') return true;
  if (sp.type === 'ACTIVATOR') {
    if (sp.subType === 'DOOR') {
      return !(runtime.doorsOpen.has(key) || runtime.poweredTargets.has(key));
    }
    if (sp.subType === 'PISTON') return true;
    if (sp.subType === 'CHANGE') {
      const solidMode = sp.actOpts && sp.actOpts.changeSolid;
      const isOn = runtime.activatedTiles.has(key) || runtime.poweredTargets.has(key);
      if (solidMode === 'SOLID WHEN ON') return isOn;
      if (solidMode === 'SOLID WHEN OFF') return !isOn;
    }
  }
  if (sp.type === 'HARMFUL' && !isMovingHarmSubType(sp.subType)) {
    return Boolean(sp.harmOpts && sp.harmOpts.solid);
  }
  if (sp.type === 'INTERACTING') {
    if (!(sp.interactOpts && sp.interactOpts.solid)) return false;
    const iMem = runtime.interactMem && runtime.interactMem.get(key);
    if (iMem && iMem.activeDynamic && iMem.activeDynamic.replaces) return false;
    return true;
  }
  return false;
}

const CRUMBLE_CRACK_PATHS = [
  // Stage 1: top crack -> Stage 2: left/right forks -> Stage 3: deep fissure + bottom chips
  [[9, 1], [9, 2], [8, 3], [8, 4], [9, 5], [10, 6], [10, 7], [9, 8], [8, 9], [7, 9], [11, 8], [12, 9], [9, 10], [9, 11], [10, 12], [10, 13], [9, 14], [8, 15], [8, 16], [11, 14], [12, 15], [7, 17]],
  [[6, 1], [7, 2], [7, 3], [8, 4], [8, 5], [7, 6], [6, 7], [8, 6], [9, 7], [10, 8], [11, 9], [11, 10], [10, 11], [9, 12], [9, 13], [10, 14], [11, 15], [12, 16], [6, 8], [5, 9], [8, 14], [7, 16]],
  [[12, 1], [11, 2], [11, 3], [10, 4], [9, 5], [9, 6], [10, 7], [11, 8], [12, 9], [8, 7], [7, 8], [6, 9], [9, 9], [8, 10], [8, 11], [9, 12], [10, 13], [10, 14], [9, 15], [8, 16], [11, 15], [12, 17]],
  [[10, 1], [10, 2], [11, 3], [10, 4], [9, 5], [8, 6], [7, 7], [7, 8], [10, 6], [11, 7], [12, 8], [13, 9], [8, 9], [9, 10], [9, 11], [8, 12], [7, 13], [7, 14], [8, 15], [9, 16], [11, 12], [12, 13]]
];

function getCrumbleRenderState(key, tx, ty) {
  if (state.mode === 'BUILD') return null;
  const c = runtime.crumbling.get(key);
  if (!c) return null;
  if (c.state === 'gone') return { skip: true, dx: 0, dy: 0, alpha: 0, crack: 0 };
  if (c.state === 'fadein') {
    const dur = Math.max(0.05, c.duration || 0.50);
    const fp = clamp(1 - c.timer / dur, 0, 1);
    let ease = fp * fp * (3 - 2 * fp);
    if (c.waitingClear) ease = Math.min(ease, 0.34);
    return { skip: false, dx: 0, dy: (1 - ease) * 1.6, alpha: ease, crack: 0 };
  }
  if (c.state === 'shake') {
    const dur = Math.max(0.05, c.duration || 0.62);
    const progress = clamp(1 - c.timer / dur, 0, 1);
    const amp = 0.55 + progress * progress * 1.35;
    const dx = Math.sin(state.simTime * (52 + progress * 44) + tx * 2.3 + ty * 1.1) * amp;
    const sag = progress > 0.7 ? ((progress - 0.7) / 0.3) * 1.2 : 0;
    const dy = Math.cos(state.simTime * (44 + progress * 34) + ty * 1.9 + tx * 0.7) * (0.3 + progress * 0.65) + sag;
    return { skip: false, dx, dy, alpha: 1, crack: progress };
  }
  return null;
}

function drawCrumbleCracks(ctx, dx, dy, tx, ty, progress, originX, originY, scale, dw = TILE, dh = TILE) {
  if (progress < 0.14) return;
  const path = CRUMBLE_CRACK_PATHS[(tx * 31 + ty * 17) & 3];
  const count = progress >= 0.72
    ? path.length
    : (progress >= 0.42 ? Math.min(path.length, 13) : Math.min(path.length, 6));
  const pxSz = Math.max(1, Math.round(scale));
  const rx = dw / TILE;
  const ry = dh / TILE;
  ctx.save();
  // Subtle light fracture rim (keeps cracks visible on dark sprites)
  ctx.fillStyle = 'rgba(255, 250, 240, 0.28)';
  for (let i = 0; i < count; i++) {
    const sx = Math.round(originX + (dx + path[i][0] * rx + 1) * scale);
    const sy = Math.round(originY + (dy + path[i][1] * ry) * scale);
    ctx.fillRect(sx, sy, pxSz, pxSz);
  }
  // Crisp dark fracture fissure pixels
  ctx.fillStyle = `rgba(10, 12, 16, ${(0.58 + progress * 0.28).toFixed(2)})`;
  for (let i = 0; i < count; i++) {
    const sx = Math.round(originX + (dx + path[i][0] * rx) * scale);
    const sy = Math.round(originY + (dy + path[i][1] * ry) * scale);
    ctx.fillRect(sx, sy, pxSz, pxSz);
  }
  ctx.restore();
}

const _frontWorldDynamics = [];
const _seenSmartBack = new Set();
const _visBg = [];
const _visMain = [];
const _visFg = [];
const _visFallback = [];
let _frameVisReady = false;

function evaluateWorldDynamic(world, sp, key) {
  const opts = sp.dynamicOpts || defaultDynamicOpts('WORLD');
  const prog = sp._dynProgram || compileDynamicProgram(opts.script || '');
  const celCount = Math.max(1, (sp._canvases && sp._canvases.length) || 1);
  const dSize = sp.size || 29;
  const startsOnTouch = Boolean(opts.startsOnTouch);
  const shouldLoop = typeof opts.loop === 'boolean' ? opts.loop : !startsOnTouch;
  const dur = getDynamicDuration(prog, 'DEFAULT', opts.loopSec);
  let t = 0;
  if (state.mode === 'PLAY') {
    const isWired = runtime.wiredTargets.has(key);
    const powered = !isWired || runtime.poweredTargets.has(key);
    if (powered) {
      const trig = runtime.dynamicTriggers.get(key);
      if (startsOnTouch) {
        if (trig && trig.active) {
          const elapsed = Math.max(0, state.simTime - trig.startTime);
          if (!shouldLoop && elapsed >= dur) {
            trig.active = false;
            trig.finished = true;
            t = 0;
          } else {
            t = elapsed;
          }
        } else {
          t = 0;
        }
      } else if (shouldLoop) {
        t = state.simTime;
      } else if (trig) {
        if (trig.active) {
          const elapsed = Math.max(0, state.simTime - trig.startTime);
          if (elapsed >= dur) {
            trig.active = false;
            trig.finished = true;
            t = 0;
          } else {
            t = elapsed;
          }
        } else {
          t = 0;
        }
      } else {
        t = (!isWired && state.simTime < dur) ? state.simTime : 0;
      }
    }
  }
  return evaluateDynamicFrame(prog, 'DEFAULT', t, celCount, dSize, opts.pivots, {
    name: (runtime.onlineRoom && runtime.onlineRoom.name) || 'PLAYER',
    area: (world && world.name) || 'WORLD',
    noLoop: !shouldLoop
  });
}

function drawLayeredDynamic(ctx, sp, evalRes, footCx, footY, cfg = null) {
  if (!sp || !evalRes || !Array.isArray(evalRes.cels) || evalRes.cels.length === 0) return;
  const s = sp.size || 29;
  const alphaMul = cfg && Number.isFinite(cfg.alpha) ? cfg.alpha : 1;
  const facing = cfg && cfg.facing < 0 ? -1 : 1;
  const orient = (cfg && cfg.orient) || 0;
  const shadowOnly = Boolean(cfg && cfg.shadowOnly);
  const popScale = (cfg && Number.isFinite(cfg.popScale)) ? cfg.popScale : 1;
  const baseLeft = footCx - s * 0.5;
  const baseTop = footY - s;
  const centerX = footCx;
  const centerY = footY - s * 0.5;
  const oTr = orient ? orientToTransform(orient) : null;

  // Resolve exact physical-pixel transform so axis-aligned Dynamic cels & adjacent Dynamic tiles
  // snap seamlessly to integer device pixels (zero 1px hairline seams under fractional DPR/zoom).
  let canSnapTransform = false;
  let trScaleX = 1;
  let trScaleY = 1;
  let trOriginX = 0;
  let trOriginY = 0;
  if (cfg && cfg.useScreenTransform) {
    if (Number.isFinite(cfg.scale) && cfg.scale > 0 && Number.isFinite(cfg.originX) && Number.isFinite(cfg.originY)) {
      canSnapTransform = true;
      trScaleX = cfg.scale;
      trScaleY = cfg.scale;
      trOriginX = cfg.originX;
      trOriginY = cfg.originY;
    }
  } else if (ctx.getTransform) {
    const curTr = ctx.getTransform();
    if (curTr && Math.abs(curTr.b) < 1e-6 && Math.abs(curTr.c) < 1e-6 && curTr.a > 0 && curTr.d > 0) {
      canSnapTransform = true;
      trScaleX = curTr.a;
      trScaleY = curTr.d;
      trOriginX = curTr.e;
      trOriginY = curTr.f;
    }
  }

  ctx.save();
  if (cfg && cfg.useScreenTransform) {
    ctx.setTransform(cfg.scale, 0, 0, cfg.scale, cfg.originX, cfg.originY);
  }
  ctx.imageSmoothingEnabled = false;

  if (Math.abs(popScale - 1) > 0.002) {
    ctx.translate(centerX, centerY);
    ctx.scale(popScale, popScale);
    ctx.translate(-centerX, -centerY);
  }

  let flippedTotal = false;
  if (oTr) {
    ctx.translate(centerX, centerY);
    if (oTr.rot) ctx.rotate(oTr.rot * Math.PI * 0.5);
    if (oTr.flip) {
      ctx.scale(-1, 1);
      flippedTotal = !flippedTotal;
    }
    ctx.translate(-centerX, -centerY);
  }

  if (facing < 0) {
    ctx.translate(footCx, 0);
    ctx.scale(-1, 1);
    ctx.translate(-footCx, 0);
    flippedTotal = !flippedTotal;
  }

  const canSnapPop = canSnapTransform && Math.abs(popScale - 1) <= 0.002;
  const oRot = oTr ? (oTr.rot & 3) : 0;

  for (let i = 0; i < evalRes.cels.length; i++) {
    const cState = evalRes.cels[i];
    if (!cState || (cState.opacity <= 0.004 && !cState.text && !cState.light)) continue;
    const canvas = (cState.opacity > 0.004 && sp._canvases) ? sp._canvases[cState.idx] : null;
    if (!canvas && !cState.text && !cState.light) continue;
    if (shadowOnly && !canvas) continue;

    ctx.save();
    ctx.globalAlpha = clamp((cState.opacity > 0.004 ? cState.opacity : 1) * alphaMul, 0, 1);
    if (!shadowOnly && cState.bright) ctx.globalCompositeOperation = 'lighter';
    ctx.translate(baseLeft + cState.pivotX + cState.x, baseTop + cState.pivotY + cState.y);
    if (Math.abs(cState.rot) > 0.01) ctx.rotate((cState.rot * Math.PI) / 180);
    const sx = (cState.flipH ? -1 : 1) * cState.scale;
    const sy = (cState.flipV ? -1 : 1) * cState.scale;
    if (Math.abs(sx - 1) > 0.002 || Math.abs(sy - 1) > 0.002) ctx.scale(sx, sy);

    if (!shadowOnly && cState.light) {
      const lr = Array.isArray(cState.light) ? cState.light[0] : (cState.light.r ?? 255);
      const lg = Array.isArray(cState.light) ? cState.light[1] : (cState.light.g ?? 226);
      const lb = Array.isArray(cState.light) ? cState.light[2] : (cState.light.b ?? 160);
      const glowRad = Math.max(12, s * 0.68);
      const haloImg = getRadialHaloSprite(lr, lg, lb, 0.50, 0.50);
      const prevSmooth = ctx.imageSmoothingEnabled;
      const prevAlpha = ctx.globalAlpha;
      ctx.imageSmoothingEnabled = true;
      ctx.globalAlpha = prevAlpha * 0.42;
      ctx.drawImage(haloImg, -glowRad, -glowRad, glowRad * 2, glowRad * 2);
      ctx.globalAlpha = prevAlpha;
      ctx.imageSmoothingEnabled = prevSmooth;
    }

    if (canvas) {
      const normRot = ((cState.rot % 360) + 360) % 360;
      const isZeroRot = normRot <= 0.01 || normRot >= 359.99;
      if (canSnapPop && isZeroRot && Math.abs(cState.scale) > 0.002) {
        const lpX = cState.pivotX - s * 0.5;
        const lpY = cState.pivotY - s * 0.5;
        const xa = lpX + cState.x + (-cState.pivotX) * sx;
        const xb = lpX + cState.x + (s - cState.pivotX) * sx;
        const ya = lpY + cState.y + (-cState.pivotY) * sy;
        const yb = lpY + cState.y + (s - cState.pivotY) * sy;
        let lx0 = Math.min(xa, xb);
        let lx1 = Math.max(xa, xb);
        let ly0 = Math.min(ya, yb);
        let ly1 = Math.max(ya, yb);
        let effFlipH = sx < 0;
        const effFlipV = sy < 0;

        if (facing < 0) {
          const n0 = -lx1;
          const n1 = -lx0;
          lx0 = n0;
          lx1 = n1;
          effFlipH = !effFlipH;
        }
        if (oTr && oTr.flip) {
          const n0 = -lx1;
          const n1 = -lx0;
          lx0 = n0;
          lx1 = n1;
          effFlipH = !effFlipH;
        }

        let rx0, rx1, ry0, ry1;
        if (oRot === 1) {
          rx0 = -ly1; rx1 = -ly0;
          ry0 = lx0;  ry1 = lx1;
        } else if (oRot === 2) {
          rx0 = -lx1; rx1 = -lx0;
          ry0 = -ly1; ry1 = -ly0;
        } else if (oRot === 3) {
          rx0 = ly0;  rx1 = ly1;
          ry0 = -lx1; ry1 = -lx0;
        } else {
          rx0 = lx0;  rx1 = lx1;
          ry0 = ly0;  ry1 = ly1;
        }

        const px0 = Math.round(trOriginX + (centerX + rx0) * trScaleX);
        const py0 = Math.round(trOriginY + (centerY + ry0) * trScaleY);
        const px1 = Math.round(trOriginX + (centerX + rx1) * trScaleX);
        const py1 = Math.round(trOriginY + (centerY + ry1) * trScaleY);
        const pw = px1 - px0;
        const ph = py1 - py0;
        if (pw > 0 && ph > 0) {
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.imageSmoothingEnabled = false;
          if (!oRot && !effFlipH && !effFlipV) {
            ctx.drawImage(canvas, px0, py0, pw, ph);
          } else {
            const drawW = (oRot & 1) ? ph : pw;
            const drawH = (oRot & 1) ? pw : ph;
            ctx.translate((px0 + px1) * 0.5, (py0 + py1) * 0.5);
            if (oRot) ctx.rotate(oRot * Math.PI * 0.5);
            if (effFlipH || effFlipV) ctx.scale(effFlipH ? -1 : 1, effFlipV ? -1 : 1);
            ctx.drawImage(canvas, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
          }
          ctx.restore();
        }
      } else {
        ctx.drawImage(canvas, -cState.pivotX, -cState.pivotY, s, s);
      }
    }

    if (!shadowOnly && cState.text) {
      const fnt = String(cState.font || 'white').toLowerCase();
      const isBlack = fnt.includes('black');
      const isSmall = fnt.includes('small');
      const txtScale = isSmall ? 0.34 : 0.48;
      const cellFlip = cState.flipH ? !flippedTotal : flippedTotal;
      ctx.save();
      if (cellFlip) ctx.scale(-1, 1);
      ctx.scale(txtScale, txtScale);
      ctx.font = '16px "Pixellari", monospace';
      ctx.textAlign = cState.align === 'left' ? 'left' : (cState.align === 'right' ? 'right' : 'center');
      ctx.textBaseline = 'middle';
      ctx.fillStyle = isBlack ? 'rgba(255, 255, 255, 0.55)' : 'rgba(13, 14, 17, 0.72)';
      ctx.fillText(cState.text, 1, 1);
      ctx.fillStyle = isBlack ? '#0d0e11' : '#f4eee6';
      ctx.fillText(cState.text, 0, 0);
      ctx.restore();
    }
    ctx.restore();
  }

  ctx.restore();
}

function drawFrontWorldDynamics(world, originX, originY, scale) {
  if (_frontWorldDynamics.length === 0) return;
  for (let i = 0; i < _frontWorldDynamics.length; i++) {
    const item = _frontWorldDynamics[i];
    let evalRes;
    if (Number.isFinite(item.customT)) {
      const opts = item.sp.dynamicOpts || defaultDynamicOpts('WORLD');
      const prog = item.sp._dynProgram || compileDynamicProgram(opts.script || '');
      const celCount = Math.max(1, (item.sp._canvases && item.sp._canvases.length) || 1);
      evalRes = evaluateDynamicFrame(prog, 'DEFAULT', item.customT, celCount, item.sp.size || 29, opts.pivots, {
        name: 'Player',
        area: (world && world.name) || 'WORLD'
      });
    } else {
      evalRes = evaluateWorldDynamic(world, item.sp, item.key);
    }
    drawLayeredDynamic(wCtx, item.sp, evalRes, item.tx * TILE + TILE * 0.5, (item.ty + 1) * TILE, {
      orient: item.orient,
      alpha: item.alpha,
      popScale: item.popScale,
      useScreenTransform: true,
      originX,
      originY,
      scale
    });
  }
  _frontWorldDynamics.length = 0;
}

function drawCompanionDynamic(world, alpha, behindPass) {
  if (!state.equippedDynamicId || player.dead) return;
  const sp = getSpriteById(state.equippedDynamicId);
  if (!sp || !isDynamicCompanion(sp)) return;
  const opts = sp.dynamicOpts || defaultDynamicOpts(sp.subType);
  const isBehind = Boolean(opts.behind);
  if (isBehind !== behindPass) return;

  const comp = runtime.companionDyn;
  let fx;
  let fy;
  let facing;
  let marker = 'DEFAULT';
  let t = 0;
  if (comp && comp.id === sp.id) {
    if (sp.subType === 'ATTACHABLE') {
      const px = player.prevX + (player.x - player.prevX) * alpha;
      const py = player.prevY + (player.y - player.prevY) * alpha;
      fx = px + player.w * 0.5;
      fy = py + player.h;
      facing = player.facing;
    } else {
      fx = (comp.prevX !== undefined ? comp.prevX : comp.x) + (comp.x - (comp.prevX !== undefined ? comp.prevX : comp.x)) * alpha;
      fy = (comp.prevY !== undefined ? comp.prevY : comp.y) + (comp.y - (comp.prevY !== undefined ? comp.prevY : comp.y)) * alpha;
      facing = comp.facing || player.facing;
    }
    marker = comp.marker || 'DEFAULT';
    t = state.mode === 'PLAY' ? Math.max(0, state.simTime - (comp.markerStart || 0)) : 0;
  } else {
    const px = player.prevX + (player.x - player.prevX) * alpha;
    const py = player.prevY + (player.y - player.prevY) * alpha;
    fx = px + player.w * 0.5 + (sp.subType === 'ATTACHABLE' ? 0 : -player.facing * 20);
    fy = py + player.h + (sp.subType === 'FOLLOWS' ? -12 : 0);
    facing = player.facing;
  }

  const prog = sp._dynProgram || compileDynamicProgram(opts.script || '');
  const celCount = Math.max(1, (sp._canvases && sp._canvases.length) || 1);
  const evalRes = evaluateDynamicFrame(prog, marker, t, celCount, sp.size || 29, opts.pivots, {
    name: 'Player',
    area: (world && world.name) || 'WORLD'
  });

  // Elastic spring-in summon animation when a Dynamic Companion is newly equipped / swapped
  const compAnim = getActiveGearAnim('COMPANION', false);
  if (compAnim && (compAnim.kind === 'equip' || compAnim.kind === 'swap')) {
    const p = clamp((state.uiTime - compAnim.startUiTime) / compAnim.duration, 0, 1);
    const delay = compAnim.kind === 'swap' ? 0.14 : 0;
    const q = clamp((p - delay) / Math.max(0.1, 1 - delay), 0, 1);
    if (q <= 0.001) return;
    const back = easeOutBackVal(q, 1.85);
    const scX = clamp(0.18 + back * 0.82 + Math.sin(q * Math.PI) * 0.14, 0.12, 1.38);
    const scY = clamp(0.24 + back * 0.76 - Math.sin(q * Math.PI) * 0.10, 0.12, 1.38);
    const liftY = -Math.sin(q * Math.PI) * 6.5;
    const rot = -facing * Math.pow(1 - q, 2) * 0.34 + facing * Math.sin(q * Math.PI * 1.5) * 0.08 * (1 - q);
    wCtx.save();
    wCtx.translate(fx, fy + liftY);
    if (Math.abs(rot) > 0.002) wCtx.rotate(rot);
    wCtx.scale(scX, scY);
    wCtx.globalAlpha *= clamp(q * 3.2, 0, 1);
    drawLayeredDynamic(wCtx, sp, evalRes, 0, 0, { facing });
    wCtx.restore();

    // Sprite-tinted pixel sparkles blooming around the summoned companion
    if (compAnim.sparks && compAnim.sparks.length > 0) {
      wCtx.save();
      const cy = fy - (sp.size || 24) * 0.48;
      for (let i = 0; i < compAnim.sparks.length; i++) {
        const spk = compAnim.sparks[i];
        const spP = clamp((q - (spk.delay || 0)) / Math.max(0.2, 1 - (spk.delay || 0)), 0, 1);
        if (spP <= 0 || spP >= 1) continue;
        const ease = 1 - Math.pow(1 - spP, 3);
        const fade = (1 - spP) * (1 - spP);
        const ang = spk.ang + ease * 0.55;
        const mx = fx + Math.cos(ang) * spk.dist * ease;
        const my = cy + Math.sin(ang) * spk.dist * 0.78 * ease + spk.rise * ease;
        wCtx.globalAlpha = fade * 0.96;
        drawPixelSparkle(wCtx, mx, my, spk.size * (1 - spP * 0.28), spk.color, spk.shape);
      }
      wCtx.restore();
    }
    return;
  }

  drawLayeredDynamic(wCtx, sp, evalRes, fx, fy, { facing });
}

export function drawLayerTiles(world, layer, minTx, maxTx, minTy, maxTy, originX, originY, scale, inFrontPass = false, subPass = 'all') {
  const map = world.layers[layer];
  if (!map) return false;

  const entries = _frameVisReady
    ? (layer === 'bg' ? _visBg : (layer === 'main' ? _visMain : _visFg))
    : collectVisibleLayerTiles(world, layer, minTx, maxTx, minTy, maxTy, _visFallback);

  const isBgBackPass = layer === 'bg' && !inFrontPass && subPass === 'back';
  const isBgPropsPass = layer === 'bg' && !inFrontPass && subPass === 'props';
  const isMainNonSolidPass = layer === 'main' && !inFrontPass && subPass === 'nonSolid';
  const isMainSolidPass = layer === 'main' && !inFrontPass && subPass === 'solid';

  let hasInFront = false;
  wCtx.save();
  wCtx.setTransform(1, 0, 0, 1, 0, 0);
  wCtx.imageSmoothingEnabled = false;

  for (let ei = 0; ei < entries.length; ei++) {
    const entry = entries[ei];
    const key = entry.key;
    const id = entry.id;
    const tx = entry.tx;
    const ty = entry.ty;
    const orient = getTileOrient(world, layer, key);

    if (id === STARTER_TILE_ID) {
      if (inFrontPass || isMainNonSolidPass) continue;
      let sdx = tx * TILE;
      let sdy = ty * TILE;
      let sdw = TILE;
      let sdh = TILE;
      let sAlpha = 1;
      const sPopKey = `${layer}:${key}`;
      const sPop = worldFX.buildPops.get(sPopKey);
      if (sPop !== undefined) {
        const startT = typeof sPop === 'number' ? sPop : sPop.startUiTime;
        const dur = (typeof sPop === 'object' && sPop.duration) ? sPop.duration : 0.14;
        const p = (state.uiTime - startT) / dur;
        if (p < 0) continue;
        if (p >= 1) {
          worldFX.buildPops.delete(sPopKey);
        } else {
          const isHist = typeof sPop === 'object' && (sPop.kind === 'undo' || sPop.kind === 'redo');
          let sc;
          if (isHist) {
            const c1 = 1.70158;
            const c3 = c1 + 1;
            const easeBack = 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
            sc = 0.34 + easeBack * 0.66;
            sAlpha = clamp(p * 2.2, 0, 1);
          } else {
            sc = 0.72 + (1 - Math.pow(1 - p, 3)) * 0.28;
          }
          sdw = TILE * sc;
          sdh = TILE * sc;
          sdx += (TILE - sdw) * 0.5;
          sdy += (TILE - sdh) * 0.5;
        }
      }
      if (sAlpha < 0.999) {
        wCtx.globalAlpha = sAlpha;
        drawSnappedOrientedWorldImage(wCtx, starterTileCanvas, sdx, sdy, sdw, sdh, orient, originX, originY, scale);
        wCtx.globalAlpha = 1;
      } else {
        drawSnappedOrientedWorldImage(wCtx, starterTileCanvas, sdx, sdy, sdw, sdh, orient, originX, originY, scale);
      }
      continue;
    }

    const sp = getSpriteById(id);
    if (!sp || isGearType(sp.type) || isDynamicCompanion(sp)) continue;

    // Physics & runtime entities are drawn by drawRuntimeEntities()
    if (layer === 'main' && (sp.type === 'MOVING' || sp.type === 'LIVING' || sp.type === 'PHYSICS' || (sp.type === 'HARMFUL' && isMovingHarmSubType(sp.subType)))) {
      continue;
    }
    if (layer === 'bg') {
      const isBackFront = sp.type === 'BIG_THING' && sp.subType === 'BACK + FRONT';
      if (isBackFront) hasInFront = true;
      if (inFrontPass && !isBackFront) continue;
      // Split bg rendering into 'back' (BACK tiles + Smart-Fill walls) and 'props' (THING, BIG_THING, effects)
      // so unified stage object shadows render cleanly on BACK surfaces underneath all props & tiles!
      if (isBgBackPass) {
        if (sp.type !== 'BACK') {
          if (!isBgEffectType(sp.type)) {
            const sf = resolveSmartFillBack(world, tx, ty);
            if (sf && sf.sp._canvases && sf.sp._canvases[0]) {
              drawSnappedOrientedWorldImage(wCtx, sf.sp._canvases[0], tx * TILE, ty * TILE, TILE, TILE, sf.orient, originX, originY, scale);
            }
          }
          continue;
        }
      } else if (isBgPropsPass) {
        if (sp.type === 'BACK') continue;
      } else if (!inFrontPass && sp.type !== 'BACK' && !isBgEffectType(sp.type)) {
        // Smart-fill BACK cleanly underneath transparent pixels of non-BACK bg props (THING / BIG_THING)
        const sf = resolveSmartFillBack(world, tx, ty);
        if (sf && sf.sp._canvases && sf.sp._canvases[0]) {
          drawSnappedOrientedWorldImage(wCtx, sf.sp._canvases[0], tx * TILE, ty * TILE, TILE, TILE, sf.orient, originX, originY, scale);
        }
      }
    }
    if (layer === 'main') {
      const isFrontMain = sp.type === 'LIQUID' || (sp.type === 'HARMFUL' && Boolean(sp.harmOpts && sp.harmOpts.inFront));
      if (isFrontMain) hasInFront = true;
      if (inFrontPass !== isFrontMain) continue;
      if (!inFrontPass && (isMainNonSolidPass || isMainSolidPass)) {
        const isSolid = isSolidMainTile(id, sp, key);
        if (isMainSolidPass !== isSolid) continue;
      }
    }
    if (layer === 'main' && sp.type === 'GATHERABLE' && runtime.collected.has(key)) {
      continue;
    }
    if (layer === 'main' && sp.type === 'MOUNTABLE' && isMountTileOccupied(world, tx, ty)) {
      continue;
    }
    if (layer === 'main' && sp.type === 'CAMERA') {
      const cOpts = sp.camOpts || defaultCamOpts(sp.subType);
      if (state.mode === 'PLAY' && cOpts.hideInPlay !== false) {
        continue;
      }
      const isMovie = sp.subType === 'MOVIE CAMERA';
      const hasCustomCam = spriteHasCustomPixels(sp);
      const camImg = hasCustomCam ? resolveTileFrameCanvas(sp, layer, key) : getCameraGadgetCanvas(isMovie);
      if (camImg) {
        const cr = hasCustomCam ? getSpriteWorldDrawRect(sp, tx, ty) : { dx: tx * TILE, dy: ty * TILE, dw: TILE, dh: TILE };
        drawSnappedOrientedWorldImage(wCtx, camImg, cr.dx, cr.dy, cr.dw, cr.dh, orient, originX, originY, scale);
      }
      continue;
    }
    if (layer === 'main' && sp.type === 'SOUND' && state.mode === 'PLAY' && sp.soundOpts && sp.soundOpts.hideInPlay) {
      continue;
    }
    if (layer === 'main' && sp.type === 'MUSIC' && state.mode === 'PLAY' && sp.musicOpts && sp.musicOpts.hideInPlay) {
      continue;
    }

    // Rhythmic DEADLY EMERGING traps (single-frame clipped slide or multi-frame retracted/emerged cels)
    if (layer === 'main' && sp.type === 'HARMFUL' && isEmergingHarmSubType(sp.subType) && !worldFX.buildPops.has(`${layer}:${key}`)) {
      drawEmergingHazardTile(wCtx, sp, tx, ty, orient, originX, originY, scale);
      continue;
    }

    // Layered multi-cel WORLD Dynamics (honors behind flag: behind player vs in front of player, ALWAYS behind solids!)
    if (layer === 'main' && sp.type === 'DYNAMIC') {
      let dAlpha = 1;
      let dPopScale = 1;
      const popKey = `main:${key}`;
      const popEntry = worldFX.buildPops.get(popKey);
      if (popEntry !== undefined) {
        const startT = typeof popEntry === 'number' ? popEntry : popEntry.startUiTime;
        const dur = (typeof popEntry === 'object' && popEntry.duration) ? popEntry.duration : 0.17;
        const p = (state.uiTime - startT) / dur;
        if (p < 0) continue;
        if (p >= 1) worldFX.buildPops.delete(popKey);
        else {
          dPopScale = 0.74 + (1 - Math.pow(1 - p, 3)) * 0.26;
          dAlpha = clamp(p * 2.2, 0, 1);
        }
      }
      if (sp.dynamicOpts && sp.dynamicOpts.behind) {
        const evalRes = evaluateWorldDynamic(world, sp, key);
        drawLayeredDynamic(wCtx, sp, evalRes, tx * TILE + TILE * 0.5, (ty + 1) * TILE, {
          orient,
          alpha: dAlpha,
          popScale: dPopScale,
          useScreenTransform: true,
          originX,
          originY,
          scale
        });
      } else {
        _frontWorldDynamics.push({ key, tx, ty, sp, orient, alpha: dAlpha, popScale: dPopScale });
      }
      continue;
    }

    // Active Dynamic triggered on an INTERACTING tile (REPLACES hides base tile while running!)
    if (layer === 'main' && sp.type === 'INTERACTING') {
      const iMem = runtime.interactMem && runtime.interactMem.get(key);
      if (iMem && iMem.activeDynamic) {
        const dynSp = getSpriteById(iMem.activeDynamic.id);
        if (dynSp && dynSp.type === 'DYNAMIC') {
          const customT = Math.max(0, state.simTime - iMem.activeDynamic.startTime);
          const dynTy = (sp.interactOpts && sp.interactOpts.affectsBelow) ? (ty + 1) : ty;
          if (dynSp.dynamicOpts && dynSp.dynamicOpts.behind) {
            const dOpts = dynSp.dynamicOpts || defaultDynamicOpts('WORLD');
            const prog = dynSp._dynProgram || compileDynamicProgram(dOpts.script || '');
            const celCount = Math.max(1, (dynSp._canvases && dynSp._canvases.length) || 1);
            const evalRes = evaluateDynamicFrame(prog, 'DEFAULT', customT, celCount, dynSp.size || 29, dOpts.pivots, {
              name: 'Player',
              area: (world && world.name) || 'WORLD'
            });
            drawLayeredDynamic(wCtx, dynSp, evalRes, tx * TILE + TILE * 0.5, (dynTy + 1) * TILE, {
              orient,
              alpha: 1,
              popScale: 1,
              useScreenTransform: true,
              originX,
              originY,
              scale
            });
          } else {
            _frontWorldDynamics.push({ key, tx, ty: dynTy, sp: dynSp, orient, alpha: 1, popScale: 1, customT });
          }
          if (iMem.activeDynamic.replaces) {
            continue;
          }
        }
      }
    }

    let canvas = resolveTileFrameCanvas(sp, layer, key);
    if (layer === 'bg' && sp.type === 'BIG_THING' && sp.subType === 'BACK + FRONT') {
      canvas = inFrontPass ? (sp._canvases[1] || null) : (sp._canvases[0] || null);
    }
    if (!canvas) continue;

    // Placeable FARBACK biome emitters: invisible in PLAY mode (pure seamless atmosphere), crisp badge in BUILD mode!
    if (layer === 'bg' && sp.type === 'FARBACK') {
      if (state.mode !== 'BUILD') continue;
      const fadeIn = getBgEffectFadeIn(key);
      const px0 = Math.round(originX + tx * TILE * scale);
      const py0 = Math.round(originY + ty * TILE * scale);
      const px1 = Math.round(originX + (tx + 1) * TILE * scale);
      const py1 = Math.round(originY + (ty + 1) * TILE * scale);
      const pw = Math.max(2, px1 - px0);
      const ph = Math.max(2, py1 - py0);
      wCtx.save();
      wCtx.globalAlpha = 0.86 * fadeIn;
      wCtx.fillStyle = 'rgba(18, 25, 40, 0.84)';
      wCtx.fillRect(px0, py0, pw, ph);
      if (farbackHasArt(sp.farbackOpts)) {
        if (!sp._fbBadgeCanvas) {
          const bc = document.createElement('canvas');
          bc.width = 32;
          bc.height = 16;
          sp._fbBadgeCanvas = bc;
          sp._fbBadgeSig = '';
        }
        const sig = sp.farbackOpts.layers.map(l => l && l.pixels ? (l.pixels.p.length + ':' + l.pixels.d.length) : '').join('|');
        if (sp._fbBadgeSig !== sig) {
          renderFarbackPreviewToCanvas(sp._fbBadgeCanvas.getContext('2d'), 32, 16, sp.farbackOpts.layers, world);
          sp._fbBadgeSig = sig;
        }
        const innerPad = Math.max(1, Math.round(scale * 1.5));
        const bw = Math.max(2, pw - innerPad * 2);
        const bh = Math.max(2, Math.round(bw * 0.5));
        wCtx.drawImage(sp._fbBadgeCanvas, px0 + innerPad, py0 + Math.round((ph - bh) * 0.5), bw, bh);
      } else {
        // Minimal crisp mountain-horizon emblem for empty/custom FARBACK anchor
        wCtx.fillStyle = '#7c96b8';
        wCtx.fillRect(px0 + Math.round(pw * 0.14), py0 + Math.round(ph * 0.62), Math.round(pw * 0.72), Math.max(1, Math.round(ph * 0.18)));
        wCtx.fillStyle = '#b3c6de';
        wCtx.fillRect(px0 + Math.round(pw * 0.24), py0 + Math.round(ph * 0.44), Math.round(pw * 0.26), Math.max(1, Math.round(ph * 0.20)));
        wCtx.fillRect(px0 + Math.round(pw * 0.50), py0 + Math.round(ph * 0.34), Math.round(pw * 0.28), Math.max(1, Math.round(ph * 0.30)));
      }
      if (canvas) {
        wCtx.globalAlpha = 0.72 * fadeIn;
        drawSnappedOrientedWorldImage(wCtx, canvas, tx * TILE, ty * TILE, TILE, TILE, orient, originX, originY, scale);
      }
      wCtx.globalAlpha = 0.92 * fadeIn;
      wCtx.strokeStyle = sp.subType === 'WORLD-WIDE' ? '#7fd3fc' : '#f28c38';
      wCtx.lineWidth = Math.max(1, viewport.dpr);
      wCtx.setLineDash([Math.max(2, Math.round(3 * viewport.dpr)), Math.max(2, Math.round(2 * viewport.dpr))]);
      wCtx.strokeRect(px0 + 0.5, py0 + 0.5, Math.max(1, pw - 1), Math.max(1, ph - 1));
      wCtx.setLineDash([]);
      wCtx.restore();
      continue;
    }

    // Exposed top-row LIQUID tiles get a gently bobbing water surface; stacked liquid underneath stays flush
    if (layer === 'main' && sp.type === 'LIQUID' && getMainTileType(world, tx, ty - 1) !== 'LIQUID' && !worldFX.buildPops.has(`${layer}:${key}`)) {
      drawLiquidSurfaceTile(wCtx, canvas, tx, ty, sp, originX, originY, scale, orient);
      continue;
    }

    // Dynamic pixel-strip THING props: FURRY (grass/fur bend), DRIFTY (autonomous float), CLOTHY (rippling fabric)
    if (sp.type === 'THING' && isDynamicThingSubType(sp.subType) && !worldFX.buildPops.has(`${layer}:${key}`)) {
      drawDynamicThingTile(wCtx, canvas, sp, layer, key, tx, ty, orient, originX, originY, scale, 1);
      continue;
    }

    const baseRect = getSpriteWorldDrawRect(sp, tx, ty);
    let dx = baseRect.dx;
    let dy = baseRect.dy;
    let dw = baseRect.dw;
    let dh = baseRect.dh;
    let alpha = 1;
    let crumbleCrack = 0;
    let dynRot = 0;

    if (sp.type === 'LIQUID') {
      const rawLiqAlpha = getLiquidOpacity(sp);
      const buildGhost = state.mode === 'BUILD' && rawLiqAlpha < 0.06;
      if (rawLiqAlpha <= 0.001 && !buildGhost) continue;
      alpha *= buildGhost ? 0.14 : rawLiqAlpha;
    }

    if (sp.type === 'BIG_THING') {
      const bFx = (sp.bigOpts && sp.bigOpts.fx) || 'NONE';
      const tBig = state.mode === 'PLAY' ? state.simTime : state.uiTime;
      if (bFx === 'SWAY') {
        const windBias = clamp((envSys.windX || 0) * 0.014, -1.6, 1.6);
        dx += Math.sin(tBig * 2.1 + tx * 0.8 + ty * 0.5) * 1.15 + windBias;
      } else if (bFx === 'FADE') {
        if (sp.subType === 'TRANSFORMING') {
          alpha = resolveTransformingBigCell(sp, layer, key).fadeAlpha;
        } else {
          alpha = 0.72 + Math.sin(tBig * 2.0 + tx * 0.6 + ty * 0.4) * 0.24;
        }
      } else if (bFx === 'GLOW' && !inFrontPass) {
        const gCols = getTileFxColors(sp, '#f28c38');
        const gRgb = hexToRgb(gCols.bright || gCols.main);
        const cxScr = Math.round(originX + (dx + dw * 0.5) * scale);
        const cyScr = Math.round(originY + (dy + dh * 0.5) * scale);
        const radScr = Math.max(4, Math.round(dw * 0.62 * scale));
        const pulse = 0.16 + Math.sin(tBig * 2.6 + tx * 0.7) * 0.06;
        const haloImg = getRadialHaloSprite(gRgb.r, gRgb.g, gRgb.b, 0.5, 0.35);
        wCtx.save();
        wCtx.globalAlpha = pulse;
        wCtx.imageSmoothingEnabled = true;
        wCtx.drawImage(haloImg, cxScr - radScr, cyScr - radScr, radScr * 2, radScr * 2);
        wCtx.restore();
      }
    } else if (sp.type === 'PLACES') {
      alpha = getBgEffectFadeIn(key);
    } else if (sp.type === 'BACK' && sp.subType === 'FAR BACK') {
      alpha = 0.58;
    } else if (layer === 'bg' && isBgEffectType(sp.type)) {
      const fadeIn = getBgEffectFadeIn(key);
      const lightVis = state.mode === 'BUILD' ? 0.78 : 0.58;
      alpha = (sp.type === 'LIGHT' && sp.subType !== 'LIGHT GLOW') ? (lightVis * fadeIn) : fadeIn;
    } else if (sp.type === 'CRUMBLING') {
      if (sp.subType === 'FLEXIBLE') {
        const fl = runtime.flexOffsets.get(key);
        if (fl) dy += fl.y;
      } else {
        const cr = getCrumbleRenderState(key, tx, ty);
        if (cr) {
          if (cr.skip) continue;
          dx += cr.dx;
          dy += cr.dy;
          alpha *= cr.alpha;
          crumbleCrack = cr.crack;
        }
      }
    } else if (sp.type === 'ACTIVATOR' && sp.subType === 'DOOR') {
      const openP = runtime.doorAnim.get(key) || (runtime.doorsOpen.has(key) ? 1 : 0);
      if (openP > 0.002) {
        alpha = 1 - openP * 0.76;
        const lift = openP * 3.5;
        dy -= lift;
      }
    } else if (sp.type === 'HOLDER') {
      dy += Math.sin(state.uiTime * 2.6 + tx * 0.7) * 1.2;
    } else if (sp.type === 'GATHERABLE') {
      const bobT = state.mode === 'PLAY' ? state.simTime : state.uiTime;
      dy += Math.sin(bobT * 3.4 + tx * 0.9 + ty * 0.6) * 1.3;
    }

    // Bouncy spring squash animation (aligned with spring's rotated base axis)
    const bounceRem = worldFX.bounceTimers.get(key);
    if (bounceRem > 0) {
      const sq = Math.sin((bounceRem / 0.24) * Math.PI);
      const hShrink = sq * 4.5;
      const wGrow = sq * 2.5;
      const upVec = transformOrientVec(0, -1, orient);
      if (upVec.y > 0) {
        // Upside-down ceiling spring: anchored to top edge, squashes up into ceiling
        dx -= wGrow * 0.5;
        dw += wGrow;
        dh -= hShrink;
      } else if (upVec.x > 0) {
        // Right-facing wall spring: anchored to left edge, squashes left into wall
        dy -= wGrow * 0.5;
        dh += wGrow;
        dw -= hShrink;
      } else if (upVec.x < 0) {
        // Left-facing wall spring: anchored to right edge, squashes right into wall
        dy -= wGrow * 0.5;
        dh += wGrow;
        dx += hShrink;
        dw -= hShrink;
      } else {
        // Upright floor spring: anchored to bottom edge, squashes down into floor
        dx -= wGrow * 0.5;
        dw += wGrow;
        dy += hShrink;
        dh -= hShrink;
      }
    }

    // Build placement & smooth Undo/Redo pop-in animation
    const popKey = `${layer}:${key}`;
    const popEntry = worldFX.buildPops.get(popKey);
    let popGlow = null;
    if (popEntry !== undefined) {
      const startT = typeof popEntry === 'number' ? popEntry : popEntry.startUiTime;
      const dur = (typeof popEntry === 'object' && popEntry.duration) ? popEntry.duration : 0.17;
      const p = (state.uiTime - startT) / dur;
      if (p < 0) continue; // Staggered wave delay before tile materializes
      if (p >= 1) {
        worldFX.buildPops.delete(popKey);
      } else {
        const isHist = typeof popEntry === 'object' && (popEntry.kind === 'undo' || popEntry.kind === 'redo');
        let sc;
        if (isHist) {
          // Smooth elastic ease-out-back settle + soft fade-in for viewport Undo/Redo
          const c1 = 1.65;
          const c3 = c1 + 1;
          const easeBack = 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
          sc = 0.34 + easeBack * 0.66;
          alpha *= clamp(p * 2.2, 0, 1);
          popGlow = { color: popEntry.color || '#f28c38', alpha: (1 - p) * (1 - p) * 0.72 };
        } else {
          // Crisp tactile elastic snap-in overshoot on tile stamp
          const c1 = 1.35;
          const c3 = c1 + 1;
          const easeBack = 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
          sc = 0.74 + easeBack * 0.26;
        }
        const nw = dw * sc;
        const nh = dh * sc;
        dx += (dw - nw) * 0.5;
        dy += (dh - nh) * 0.5;
        dw = nw;
        dh = nh;
      }
    }

    const drawOrient = (layer === 'main' && sp.type === 'INTERACTING')
      ? resolveInteractingFacingOrient(
          tx,
          ty,
          sp,
          orient,
          player.x + player.w * 0.5,
          player.y + player.h * 0.5,
          state.mode === 'PLAY' && !player.dead,
          TILE
        )
      : orient;

    if (Math.abs(dynRot) > 0.001) {
      const cxScr = Math.round(originX + (dx + dw * 0.5) * scale);
      const cyScr = Math.round(originY + (dy + dh * 0.5) * scale);
      const pw = Math.max(1, Math.round(dw * scale));
      const ph = Math.max(1, Math.round(dh * scale));
      const oTr = orientToTransform(drawOrient);
      wCtx.save();
      if (alpha < 0.999) wCtx.globalAlpha = alpha;
      wCtx.translate(cxScr, cyScr);
      wCtx.rotate(oTr.rot * Math.PI * 0.5 + dynRot);
      if (oTr.flip) wCtx.scale(-1, 1);
      wCtx.drawImage(canvas, -pw * 0.5, -ph * 0.5, pw, ph);
      wCtx.restore();
    } else if (alpha < 0.999) {
      wCtx.globalAlpha = alpha;
      drawSnappedOrientedWorldImage(wCtx, canvas, dx, dy, dw, dh, drawOrient, originX, originY, scale);
      wCtx.globalAlpha = 1;
    } else {
      drawSnappedOrientedWorldImage(wCtx, canvas, dx, dy, dw, dh, drawOrient, originX, originY, scale);
    }

    // CHANGING (SPARKLING): smoothly fade Cell 2 on top of Cell 1 as the camera moves
    if (sp.type === 'CHANGING' && sp.subType === 'SPARKLING' && sp._canvases && sp._canvases.length > 1) {
      const sparkA = evalSparklingFadeAlpha(camera.x, camera.y, seedFromTileKey(key), sp.fps || 6);
      if (sparkA > 0.01) {
        wCtx.globalAlpha = alpha * sparkA;
        drawSnappedOrientedWorldImage(wCtx, sp._canvases[1], dx, dy, dw, dh, orient, originX, originY, scale);
        wCtx.globalAlpha = 1;
      }
    }

    if (sp.type === 'HOLDER' && sp.holderOpts && sp.holderOpts.showFloat !== false && Array.isArray(sp.holderOpts.items) && sp.holderOpts.items.length > 0) {
      const firstSp = getSpriteById(sp.holderOpts.items[0]);
      if (firstSp && firstSp._canvases && firstSp._canvases[0]) {
        const fIdx = firstSp._canvases.length > 1
          ? (Math.floor(state.uiTime * (firstSp.fps || 6)) % firstSp._canvases.length)
          : 0;
        const bob = Math.sin(state.uiTime * 2.8 + tx * 0.7) * 1.4;
        const itemDim = clamp(firstSp.size || 14, 10, 16);
        const ix = dx + (dw - itemDim) * 0.5;
        const iy = dy - itemDim * 0.78 + bob;
        drawSnappedOrientedWorldImage(wCtx, firstSp._canvases[fIdx], ix, iy, itemDim, itemDim, 0, originX, originY, scale);
      }
    }

    if (crumbleCrack > 0.14) {
      drawCrumbleCracks(wCtx, dx, dy, tx, ty, crumbleCrack, originX, originY, scale, dw, dh);
    }

    if (popGlow && popGlow.alpha > 0.02) {
      const px0 = Math.round(originX + dx * scale);
      const py0 = Math.round(originY + dy * scale);
      const px1 = Math.round(originX + (dx + dw) * scale);
      const py1 = Math.round(originY + (dy + dh) * scale);
      wCtx.globalAlpha = popGlow.alpha;
      wCtx.strokeStyle = popGlow.color;
      wCtx.lineWidth = Math.max(1, viewport.dpr);
      wCtx.strokeRect(px0 + 0.5, py0 + 0.5, Math.max(1, px1 - px0 - 1), Math.max(1, py1 - py0 - 1));
      wCtx.globalAlpha = 1;
    }
  }

  // Smart-Fill BACK pass: auto-fill empty bg cells behind visible main/fg objects surrounded by BACK tiles (O(visible chunks), zero full-world scan!)
  if (layer === 'bg' && !inFrontPass && !isBgPropsPass && getBgEffectIndex(world).hasBackTiles) {
    const bgMap = world.layers.bg;
    _seenSmartBack.clear();
    const fillForegroundEntries = fgEntries => {
      if (!fgEntries || fgEntries.length === 0) return;
      for (let fi = 0; fi < fgEntries.length; fi++) {
        const fe = fgEntries[fi];
        const fKey = fe.key;
        if (!isPlaceableTileId(fe.id) || bgMap[fKey] || _seenSmartBack.has(fKey)) continue;
        const feSp = getSpriteById(fe.id);
        if (feSp && feSp.type === 'INTERACTING' && feSp.interactOpts && feSp.interactOpts.noAutoBack) continue;
        _seenSmartBack.add(fKey);
        const sf = resolveSmartFillBack(world, fe.tx, fe.ty, fKey);
        if (sf && sf.sp._canvases && sf.sp._canvases[0]) {
          drawSnappedOrientedWorldImage(
            wCtx,
            sf.sp._canvases[0],
            fe.tx * TILE,
            fe.ty * TILE,
            TILE,
            TILE,
            sf.orient,
            originX,
            originY,
            scale
          );
        }
      }
    };
    const mainVis = _frameVisReady ? _visMain : collectVisibleLayerTiles(world, 'main', minTx, maxTx, minTy, maxTy, _visFallback);
    fillForegroundEntries(mainVis);
    const fgVis = _frameVisReady ? _visFg : collectVisibleLayerTiles(world, 'fg', minTx, maxTx, minTy, maxTy, _visFallback);
    fillForegroundEntries(fgVis);
  }

  // Smooth fade-out sprites for recently erased background lights/effects
  if (layer === 'bg' && !isBgBackPass && worldFX.bgFadeOuts.length > 0) {
    for (let i = 0; i < worldFX.bgFadeOuts.length; i++) {
      const e = worldFX.bgFadeOuts[i];
      if (e.tx < minTx || e.tx > maxTx || e.ty < minTy || e.ty > maxTy) continue;
      const fade = getBgEffectFadeOut(e);
      if (fade <= 0.002 || !e.sp || !e.sp._canvases || !e.sp._canvases[0]) continue;
      if (e.sp.type === 'FARBACK' && state.mode !== 'BUILD') continue;
      const fr = getSpriteWorldDrawRect(e.sp, e.tx, e.ty);
      wCtx.globalAlpha = (e.sp.type === 'LIGHT' && e.sp.subType !== 'LIGHT GLOW') ? (0.5 * fade) : fade;
      drawSnappedWorldImage(wCtx, e.sp._canvases[0], fr.dx, fr.dy, fr.dw, fr.dh, originX, originY, scale);
    }
    wCtx.globalAlpha = 1;
  }

  wCtx.restore();
  return hasInFront;
}

export function drawRuntimeEntities(world, alpha = 1, passMode = 'all', originX = null, originY = null, scale = null) {
  const mode = passMode === true ? 'front' : (passMode === false ? 'all' : passMode);
  const drawNonSolid = mode === 'all' || mode === 'nonSolid';
  const drawSolid = mode === 'all' || mode === 'solid';
  const drawFront = mode === 'front';
  let hasInFront = false;

  // Snap axis-aligned moving platforms, physics rigid bodies & critters to exact integer device pixels
  // so multi-tile MOVING bridges and stacked/adjacent PHYSICS crates share seamless zero-gap boundaries.
  let useSnap = Number.isFinite(originX) && Number.isFinite(originY) && Number.isFinite(scale) && scale > 0;
  let snapOx = originX;
  let snapOy = originY;
  let snapScale = scale;
  if (!useSnap && wCtx.getTransform) {
    const tr = wCtx.getTransform();
    if (tr && Math.abs(tr.b) < 1e-6 && Math.abs(tr.c) < 1e-6 && tr.a > 0 && Math.abs(tr.a - tr.d) < 1e-5) {
      useSnap = true;
      snapOx = tr.e;
      snapOy = tr.f;
      snapScale = tr.a;
    }
  }
  const drawSnappedEntity = (img, wx, wy, ww, wh, orient = 0, flipH = false) => {
    if (!useSnap) {
      if (flipH) {
        wCtx.save();
        wCtx.translate(wx + ww * 0.5, wy + wh * 0.5);
        wCtx.scale(-1, 1);
        wCtx.drawImage(img, -ww * 0.5, -wh * 0.5, ww, wh);
        wCtx.restore();
      } else if (orient) {
        drawOrientedCanvas(wCtx, img, wx + ww * 0.5, wy + wh * 0.5, ww, wh, orient);
      } else {
        wCtx.drawImage(img, wx, wy, ww, wh);
      }
      return;
    }
    wCtx.save();
    wCtx.setTransform(1, 0, 0, 1, 0, 0);
    wCtx.imageSmoothingEnabled = false;
    drawSnappedOrientedWorldImage(wCtx, img, wx, wy, ww, wh, (flipH && !orient) ? 4 : orient, snapOx, snapOy, snapScale);
    wCtx.restore();
  };

  // Patrolling DEADLY MOVING hazards (supports IN FRONT / SOLID / behind-player rendering order + orientation)
  for (const dm of runtime.deadlyMoving.values()) {
    const sp = getSpriteById(dm.id);
    if (!sp || isGearType(sp.type)) continue;
    const isFront = Boolean(sp.harmOpts && sp.harmOpts.inFront);
    if (isFront) hasInFront = true;
    if (drawFront) {
      if (!isFront) continue;
    } else {
      if (isFront) continue;
      const isSolid = Boolean(sp.harmOpts && sp.harmOpts.solid);
      if (isSolid ? !drawSolid : !drawNonSolid) continue;
    }
    const c = resolveTileFrameCanvas(sp, 'main', dm.key);
    if (!c) continue;
    const dmx = (dm.prevX !== undefined ? dm.prevX : dm.x) + (dm.x - (dm.prevX !== undefined ? dm.prevX : dm.x)) * alpha;
    const dmy = (dm.prevY !== undefined ? dm.prevY : dm.y) + (dm.y - (dm.prevY !== undefined ? dm.prevY : dm.y)) * alpha;
    const dmSz = getSpriteWorldDrawSize(sp);
    drawSnappedEntity(c, dmx + (TILE - dmSz) * 0.5, dmy + TILE - dmSz, dmSz, dmSz, dm.orient || 0);
  }
  if (drawFront) return hasInFront;

  // 1. LIVING critters / NPCs (non-solid; render behind player & solids)
  if (drawNonSolid) {
    for (const lv of runtime.living.values()) {
      const sp = getSpriteById(lv.id);
      if (!sp || isGearType(sp.type)) continue;
      const c = (lv.subType === 'CHANGING' && sp._canvases && sp._canvases.length > 0)
        ? sp._canvases[(lv.frameIdx || 0) % sp._canvases.length]
        : resolveTileFrameCanvas(sp, 'main', lv.key);
      if (!c) continue;
      const lx = (lv.prevX !== undefined ? lv.prevX : lv.x) + (lv.x - (lv.prevX !== undefined ? lv.prevX : lv.x)) * alpha;
      const ly = (lv.prevY !== undefined ? lv.prevY : lv.y) + (lv.y - (lv.prevY !== undefined ? lv.prevY : lv.y)) * alpha;
      const isMoving = lv.subType === 'WANDER' && Math.abs(lv.vx) > 2 && Math.abs(lv.vy) < 4;
      const hopY = isMoving ? -Math.abs(Math.sin(state.simTime * 10 + (lv.hopPhase || 0))) * 1.15 : 0;
      const lSz = getSpriteWorldDrawSize(sp);
      drawSnappedEntity(c, lx + (TILE - lSz) * 0.5, ly + TILE - lSz + hopY, lSz, lSz, 0, lv.facing < 0);
    }
  }

  // 2. MOVING solid platforms (render in front of player by default, or behind player when behindPlayer is toggled)
  for (const m of runtime.moving.values()) {
    const sp = getSpriteById(m.id);
    if (!sp || isGearType(sp.type)) continue;
    const isBehind = Boolean(sp.behindPlayer);
    if (isBehind ? !drawNonSolid : !drawSolid) continue;
    const c = resolveTileFrameCanvas(sp, 'main', m.key);
    if (!c) continue;
    const mx = (m.prevX !== undefined ? m.prevX : m.x) + (m.x - (m.prevX !== undefined ? m.prevX : m.x)) * alpha;
    const my = (m.prevY !== undefined ? m.prevY : m.y) + (m.y - (m.prevY !== undefined ? m.prevY : m.y)) * alpha;
    const mSz = getSpriteWorldDrawSize(sp);
    drawSnappedEntity(c, mx + (TILE - mSz) * 0.5, my + TILE - mSz, mSz, mSz, m.orient || 0);
  }

  if (!drawSolid) return hasInFront;

  // 3. DYNAMIC solid crates, balls, heavy metal, wheels, thrusters & explosives
  for (const dyn of runtime.dynamics.values()) {
    if (dyn.exploded) continue;
    const sp = getSpriteById(dyn.id);
    if (!sp || isGearType(sp.type)) continue;
    const c = resolveTileFrameCanvas(sp, 'main', dyn.key);
    if (!c) continue;
    const dx = (dyn.prevX !== undefined ? dyn.prevX : dyn.x) + (dyn.x - (dyn.prevX !== undefined ? dyn.prevX : dyn.x)) * alpha;
    const dy = (dyn.prevY !== undefined ? dyn.prevY : dyn.y) + (dyn.y - (dyn.prevY !== undefined ? dyn.prevY : dyn.y)) * alpha;
    const dSz = getSpriteWorldDrawSize(sp);
    const drawLeft = dx - (dSz - TILE) * 0.5;
    const drawTop = dy - (dSz - TILE);
    const sx = dyn.scaleX || 1;
    const sy = dyn.scaleY || 1;
    const rot = (dyn.prevRot !== undefined ? dyn.prevRot : (dyn.rot || 0))
      + ((dyn.rot || 0) - (dyn.prevRot !== undefined ? dyn.prevRot : (dyn.rot || 0))) * alpha;
    if (Math.abs(rot) > 0.004 || Math.abs(sx - 1) > 0.004 || Math.abs(sy - 1) > 0.004) {
      const dynTr = dyn.orient ? orientToTransform(dyn.orient) : null;
      const totalRot = rot + (dynTr ? dynTr.rot * Math.PI * 0.5 : 0);
      wCtx.save();
      wCtx.translate(dx + TILE * 0.5, dy + TILE);
      wCtx.scale(sx, sy);
      wCtx.translate(0, -dSz * 0.5);
      if (Math.abs(totalRot) > 0.004) wCtx.rotate(totalRot);
      if (dynTr && dynTr.flip) wCtx.scale(-1, 1);
      wCtx.drawImage(c, -dSz * 0.5, -dSz * 0.5, dSz, dSz);
      wCtx.restore();
    } else {
      drawSnappedEntity(c, drawLeft, drawTop, dSz, dSz, dyn.orient || 0);
    }

    // Cyan pin corners on frozen mid-air PHYSICS rigid bodies
    if (dyn.frozen) {
      wCtx.save();
      wCtx.fillStyle = '#6fe6ff';
      wCtx.fillRect(drawLeft, drawTop, 3, 1); wCtx.fillRect(drawLeft, drawTop, 1, 3);
      wCtx.fillRect(drawLeft + dSz - 3, drawTop, 3, 1); wCtx.fillRect(drawLeft + dSz - 1, drawTop, 1, 3);
      wCtx.fillRect(drawLeft, drawTop + dSz - 1, 3, 1); wCtx.fillRect(drawLeft, drawTop + dSz - 3, 1, 3);
      wCtx.fillRect(drawLeft + dSz - 3, drawTop + dSz - 1, 3, 1); wCtx.fillRect(drawLeft + dSz - 1, drawTop + dSz - 3, 1, 3);
      wCtx.restore();
    }

    // Subtle grab-hand corner highlight when hovering or dragging a DYNAMIC object in PLAY mode
    const isGrabbed = Boolean(runtime.grabbedDyn && runtime.grabbedDyn.key === dyn.key);
    const isHovered = state.mode === 'PLAY' && runtime.hoverDynKey === dyn.key && !state.selectedSpriteId;
    if (isGrabbed || isHovered) {
      wCtx.save();
      wCtx.strokeStyle = isGrabbed ? '#ffb86b' : 'rgba(242, 140, 56, 0.78)';
      wCtx.lineWidth = (isGrabbed ? 1.5 : 1.0) / camera.zoom;
      wCtx.strokeRect(drawLeft - 0.5, drawTop - 0.5, dSz + 1, dSz + 1);
      wCtx.restore();
    }
  }

  // 4. HOLDABLE emitter / aimable / ITEM THROWER catchable projectiles
  if (runtime.projectiles.length > 0) {
    wCtx.save();
    wCtx.imageSmoothingEnabled = false;
    for (let i = 0; i < runtime.projectiles.length; i++) {
      const pr = runtime.projectiles[i];
      const thrownSp = pr.holdableId ? getSpriteById(pr.holdableId) : null;
      if (thrownSp && thrownSp._canvases && thrownSp._canvases[0]) {
        const c = thrownSp._canvases[0];
        const sz = getSpriteWorldDrawSize(thrownSp);
        wCtx.save();
        wCtx.translate(pr.x, pr.y);
        if (pr.spin) wCtx.rotate(pr.spin);
        wCtx.drawImage(c, -sz * 0.5, -sz * 0.5, sz, sz);
        wCtx.restore();
        // Subtle catchable glimmer dot so players spot thrown items immediately
        if (Math.floor(state.uiTime * 10 + i * 3) % 2 === 0) {
          wCtx.fillStyle = '#fff5dc';
          wCtx.fillRect(pr.x - 1, pr.y - sz * 0.55, 2, 2);
        }
      } else {
        wCtx.fillStyle = pr.color || '#f28c38';
        wCtx.fillRect(pr.x - 1.5, pr.y - 1.5, 3, 3);
        wCtx.fillStyle = '#ffffff';
        wCtx.fillRect(pr.x - 0.5, pr.y - 0.5, 1, 1);
      }
    }
    wCtx.restore();
  }

  // 5. Active HOLDABLE (SWING LINE) grapple rope + anchor pin
  if (runtime.swingLine && !player.dead) {
    const sw = runtime.swingLine;
    const px = player.prevX + (player.x - player.prevX) * alpha + player.w * 0.5;
    const py = player.prevY + (player.y - player.prevY) * alpha + player.h * 0.42;
    wCtx.save();
    wCtx.strokeStyle = '#0d0e11';
    wCtx.lineWidth = 2.4 / camera.zoom;
    wCtx.beginPath();
    wCtx.moveTo(sw.ax, sw.ay);
    wCtx.lineTo(px, py);
    wCtx.stroke();
    wCtx.strokeStyle = '#f5e2cf';
    wCtx.lineWidth = 1.15 / camera.zoom;
    wCtx.beginPath();
    wCtx.moveTo(sw.ax, sw.ay);
    wCtx.lineTo(px, py);
    wCtx.stroke();
    wCtx.fillStyle = '#f28c38';
    wCtx.fillRect(sw.ax - 2, sw.ay - 2, 4, 4);
    wCtx.fillStyle = '#fff2de';
    wCtx.fillRect(sw.ax - 1, sw.ay - 1, 2, 2);
    wCtx.restore();
  }
  return hasInFront;
}

export function drawMachinesAndLinks(world, alpha, minTx, maxTx, minTy, maxTy) {
  const tAnim = state.mode === 'PLAY' ? state.simTime : state.uiTime;

  // 1. Extended ACTIVATOR (PISTON) hydraulic rods + CONVEYOR chevrons + live signal LEDs (O(machines) cached list!)
  const overlays = runtime.machineOverlays;
  if (overlays.length > 0) {
    wCtx.save();
    for (let i = 0; i < overlays.length; i++) {
      const m = overlays[i];
      const tx = m.tx;
      const ty = m.ty;
      if (tx < minTx - 2 || tx > maxTx + 2 || ty < minTy - 2 || ty > maxTy + 2) continue;
      const key = m.key;
      const orient = m.orient || 0;

      if (m.type === 'PUSHING' && m.subType === 'CONVEYOR') {
        const isBeltActive = !runtime.wiredTargets.has(key) || runtime.poweredTargets.has(key);
        const cv = transformOrientVec(1, 0, orient);
        const scroll = isBeltActive ? (((tAnim * 28) % 6 + 6) % 6) : 0;
        wCtx.fillStyle = isBeltActive ? 'rgba(242, 140, 56, 0.78)' : 'rgba(130, 140, 160, 0.36)';
        const dir = cv.x >= 0 ? 1 : -1;
        for (let k = 0; k < 3; k++) {
          const px = tx * TILE + ((k * 6 + (dir > 0 ? scroll : (6 - scroll))) % (TILE - 3)) + 1;
          wCtx.fillRect(px, ty * TILE + 1, 2, 1.5);
        }
      } else if (m.type === 'PUSHING') {
        const isWindActive = !runtime.wiredTargets.has(key) || runtime.poweredTargets.has(key);
        if (isWindActive) {
          let bx = 0;
          let by = -1;
          if (m.subType === 'RIGHT') { bx = 1; by = 0; }
          else if (m.subType === 'LEFT') { bx = -1; by = 0; }
          else if (m.subType === 'DOWN') { bx = 0; by = 1; }
          const pv = transformOrientVec(bx, by, orient);
          const horiz = Math.abs(pv.x) >= Math.abs(pv.y);
          const dir = horiz ? (pv.x >= 0 ? 1 : -1) : (pv.y >= 0 ? 1 : -1);
          const speed = 34;
          const baseX = tx * TILE;
          const baseY = ty * TILE;
          for (let k = 0; k < 3; k++) {
            const lane = 3 + k * 6;
            const raw = ((tAnim * speed + k * 7.3 + (tx * 3 + ty * 5)) % TILE + TILE) % TILE;
            const prog = dir > 0 ? raw : (TILE - raw);
            const alphaS = Math.sin((raw / TILE) * Math.PI) * 0.58;
            if (alphaS <= 0.04) continue;
            wCtx.fillStyle = `rgba(214, 240, 255, ${alphaS.toFixed(2)})`;
            if (horiz) {
              const sx = clamp(baseX + prog - (dir > 0 ? 4 : 0), baseX + 1, baseX + TILE - 4);
              wCtx.fillRect(sx, baseY + lane, 4, 1);
            } else {
              const sy = clamp(baseY + prog - (dir > 0 ? 4 : 0), baseY + 1, baseY + TILE - 4);
              wCtx.fillRect(baseX + lane, sy, 1, 4);
            }
          }
        }
      } else if (m.type === 'ACTIVATOR') {
        if (m.subType === 'PISTON') {
          const pst = runtime.pistons.get(key);
          const ext = pst ? ((pst.prevExt || 0) + ((pst.ext || 0) - (pst.prevExt || 0)) * alpha) : 0;
          if (ext > 0.015) {
            const dir = transformOrientVec(0, -1, orient);
            const baseCx = tx * TILE + TILE * 0.5;
            const baseCy = ty * TILE + TILE * 0.5;
            const reach = ext * TILE;
            const headCx = baseCx + dir.x * reach;
            const headCy = baseCy + dir.y * reach;
            // Mechanical shaft
            wCtx.strokeStyle = '#0d0e11';
            wCtx.lineWidth = 5;
            wCtx.beginPath();
            wCtx.moveTo(baseCx, baseCy);
            wCtx.lineTo(headCx, headCy);
            wCtx.stroke();
            wCtx.strokeStyle = '#a5b0c4';
            wCtx.lineWidth = 3;
            wCtx.beginPath();
            wCtx.moveTo(baseCx, baseCy);
            wCtx.lineTo(headCx, headCy);
            wCtx.stroke();
            // Crisp pusher plate cap
            const horiz = Math.abs(dir.x) > 0.5;
            const pw = horiz ? 5 : TILE - 2;
            const ph = horiz ? TILE - 2 : 5;
            const px = headCx - pw * 0.5 + dir.x * (TILE * 0.5 - 2.5);
            const py = headCy - ph * 0.5 + dir.y * (TILE * 0.5 - 2.5);
            wCtx.fillStyle = '#0d0e11';
            wCtx.fillRect(px - 1, py - 1, pw + 2, ph + 2);
            wCtx.fillStyle = '#f28c38';
            wCtx.fillRect(px, py, pw, ph);
            wCtx.fillStyle = '#ffe1be';
            if (horiz) wCtx.fillRect(px + (dir.x > 0 ? pw - 1.5 : 0), py + 1, 1.5, ph - 2);
            else wCtx.fillRect(px + 1, py + (dir.y < 0 ? 0 : ph - 1.5), pw - 2, 1.5);
          }
        } else if (m.subType === 'COUNTER') {
          const sp = getSpriteById(m.id);
          const tgt = Math.max(1, Math.min(20, Number(sp && sp.actOpts && sp.actOpts.targetCount) || 3));
          const cSt = runtime.counterStates.get(key);
          const cur = cSt ? cSt.count : 0;
          const isOn = Boolean(cSt && cSt.out);
          const frac = clamp(cur / tgt, 0, 1);
          wCtx.fillStyle = '#0d0e11';
          wCtx.fillRect(tx * TILE + 2, ty * TILE + 2, TILE - 4, 3);
          wCtx.fillStyle = isOn ? '#66f2a8' : '#f28c38';
          if (frac > 0) wCtx.fillRect(tx * TILE + 2.5, ty * TILE + 2.5, (TILE - 5) * frac, 2);
        } else if (m.subType === 'SPAWNER') {
          const isPow = runtime.poweredTargets.has(key);
          const dir = transformOrientVec(0, -1, orient);
          const cx = tx * TILE + TILE * 0.5 + dir.x * (TILE * 0.34);
          const cy = ty * TILE + TILE * 0.5 + dir.y * (TILE * 0.34);
          wCtx.fillStyle = isPow ? '#66f2a8' : '#58d4ff';
          wCtx.fillRect(cx - 1.5, cy - 1.5, 3, 3);
        } else {
          const isOn = Boolean(
            runtime.activators.get(key) ||
            runtime.platePressed.has(key) ||
            runtime.timerOn.has(key) ||
            runtime.proxActive.has(key) ||
            runtime.gateOutputs.get(key)
          );
          wCtx.fillStyle = isOn ? '#f28c38' : '#3f4759';
          wCtx.fillRect(tx * TILE + TILE - 4, ty * TILE + 2, 2.5, 2.5);
          if (isOn) {
            wCtx.fillStyle = '#fff2de';
            wCtx.fillRect(tx * TILE + TILE - 3.5, ty * TILE + 2.5, 1.2, 1.2);
          }
        }
      }
    }
    wCtx.restore();
  }

  // 2. Physical Joints (ROPE, ROD, SPRING) - always visible in PLAY and BUILD!
  const joints = Array.isArray(world.joints) ? world.joints : [];
  if (joints.length > 0) {
    wCtx.save();
    for (let i = 0; i < joints.length; i++) {
      const j = joints[i];
      const pa = getWireEndpointWorldCenter(world, j.a, alpha);
      const pb = getWireEndpointWorldCenter(world, j.b, alpha);
      if (!pa || !pb) continue;
      const dx = pb.x - pa.x;
      const dy = pb.y - pa.y;
      const dist = Math.hypot(dx, dy) || 0.001;

      if (j.kind === 'ROD') {
        wCtx.strokeStyle = '#0d0e11';
        wCtx.lineWidth = 3.2 / camera.zoom;
        wCtx.beginPath(); wCtx.moveTo(pa.x, pa.y); wCtx.lineTo(pb.x, pb.y); wCtx.stroke();
        wCtx.strokeStyle = '#aeb9cc';
        wCtx.lineWidth = 1.6 / camera.zoom;
        wCtx.beginPath(); wCtx.moveTo(pa.x, pa.y); wCtx.lineTo(pb.x, pb.y); wCtx.stroke();
      } else if (j.kind === 'SPRING') {
        const coils = Math.max(5, Math.min(14, Math.round(j.len / 6)));
        const nx = -dy / dist;
        const ny = dx / dist;
        const amp = 2.6;
        wCtx.strokeStyle = '#8ec8f6';
        wCtx.lineWidth = 1.3 / camera.zoom;
        wCtx.beginPath();
        wCtx.moveTo(pa.x, pa.y);
        for (let k = 1; k < coils; k++) {
          const frac = k / coils;
          const side = (k % 2 === 0 ? 1 : -1) * amp;
          wCtx.lineTo(pa.x + dx * frac + nx * side, pa.y + dy * frac + ny * side);
        }
        wCtx.lineTo(pb.x, pb.y);
        wCtx.stroke();
      } else {
        // ROPE: slightly bowed sag when slack, crisp taut cable when pulled
        const slack = Math.max(0, (j.len || dist) - dist);
        const sag = Math.min(14, slack * 0.45);
        const mx = (pa.x + pb.x) * 0.5;
        const my = (pa.y + pb.y) * 0.5 + sag;
        wCtx.strokeStyle = '#0d0e11';
        wCtx.lineWidth = 2.4 / camera.zoom;
        wCtx.beginPath(); wCtx.moveTo(pa.x, pa.y); wCtx.quadraticCurveTo(mx, my, pb.x, pb.y); wCtx.stroke();
        wCtx.strokeStyle = '#dfc398';
        wCtx.lineWidth = 1.2 / camera.zoom;
        wCtx.beginPath(); wCtx.moveTo(pa.x, pa.y); wCtx.quadraticCurveTo(mx, my, pb.x, pb.y); wCtx.stroke();
      }

      // Rivet / anchor caps
      wCtx.fillStyle = j.kind === 'SPRING' ? '#8ec8f6' : (j.kind === 'ROD' ? '#e6eaf2' : '#f28c38');
      wCtx.fillRect(pa.x - 1.5, pa.y - 1.5, 3, 3);
      wCtx.fillRect(pb.x - 1.5, pb.y - 1.5, 3, 3);
    }
    wCtx.restore();
  }

  // 3. Signal Wires (hidden in normal BUILD & PLAY by default; shown ONLY in Blueprint WIRE mode or when Show Wires in PLAY is ON)
  const wires = Array.isArray(world.wires) ? world.wires : [];
  const bp = camera.blueprintAlpha || 0;
  const showPlayWires = state.mode === 'PLAY' && state.showWiresInPlay;
  if (wires.length > 0 && showPlayWires && bp <= 0.01) {
    wCtx.save();
    for (let i = 0; i < wires.length; i++) {
      const w = wires[i];
      const pa = getWireEndpointWorldCenter(world, w.from, alpha);
      const pb = getWireEndpointWorldCenter(world, w.to, alpha);
      if (!pa || !pb) continue;
      const curve = getWireCurvePoints(pa, pb);
      const active = runtime.poweredWires.has(i);
      const isInv = Boolean(w.invert);
      wCtx.globalAlpha = 0.56;
      wCtx.strokeStyle = '#0d0e11';
      wCtx.lineWidth = 2.4 / camera.zoom;
      wCtx.beginPath(); wCtx.moveTo(pa.x, pa.y); wCtx.quadraticCurveTo(curve.cx, curve.cy, pb.x, pb.y); wCtx.stroke();

      wCtx.strokeStyle = active ? (isInv ? '#ff6ea8' : '#f28c38') : '#4e607a';
      wCtx.lineWidth = (active ? 1.4 : 1.0) / camera.zoom;
      wCtx.beginPath(); wCtx.moveTo(pa.x, pa.y); wCtx.quadraticCurveTo(curve.cx, curve.cy, pb.x, pb.y); wCtx.stroke();

      if (active) {
        const pFrac = ((tAnim * 1.9 + i * 0.27) % 1 + 1) % 1;
        const omt = 1 - pFrac;
        const bx = omt * omt * pa.x + 2 * omt * pFrac * curve.cx + pFrac * pFrac * pb.x;
        const by = omt * omt * pa.y + 2 * omt * pFrac * curve.cy + pFrac * pFrac * pb.y;
        wCtx.globalAlpha = 0.95;
        wCtx.fillStyle = isInv ? '#ffe0ee' : '#fff4df';
        wCtx.fillRect(bx - 1.3, by - 1.3, 2.6, 2.6);
      }
    }
    wCtx.restore();
  }

  // 4. PLAY-mode Physics Grab Hand elastic tether line
  if (runtime.grabbedDyn && state.mode === 'PLAY') {
    const g = runtime.grabbedDyn;
    const dyn = runtime.dynamics.get(g.key);
    if (dyn && !dyn.exploded) {
      const dx = (dyn.prevX !== undefined ? dyn.prevX : dyn.x) + (dyn.x - (dyn.prevX !== undefined ? dyn.prevX : dyn.x)) * alpha;
      const dy = (dyn.prevY !== undefined ? dyn.prevY : dyn.y) + (dyn.y - (dyn.prevY !== undefined ? dyn.prevY : dyn.y)) * alpha;
      const gx = dx + g.offX;
      const gy = dy + g.offY;
      wCtx.save();
      wCtx.strokeStyle = 'rgba(242, 140, 56, 0.85)';
      wCtx.lineWidth = 1.4 / camera.zoom;
      wCtx.setLineDash([3 / camera.zoom, 2 / camera.zoom]);
      wCtx.beginPath();
      wCtx.moveTo(gx, gy);
      wCtx.lineTo(g.wx, g.wy);
      wCtx.stroke();
      wCtx.setLineDash([]);
      wCtx.fillStyle = '#fff4df';
      wCtx.fillRect(gx - 1.3, gy - 1.3, 2.6, 2.6);
      wCtx.fillStyle = '#f28c38';
      wCtx.fillRect(g.wx - 1.5, g.wy - 1.5, 3, 3);
      wCtx.restore();
    }
  }

  // 5. Expanding explosion / heavy-slam pixel shockwave rings
  if (runtime.shockwaves.length > 0) {
    wCtx.save();
    for (let i = 0; i < runtime.shockwaves.length; i++) {
      const sw = runtime.shockwaves[i];
      const rem = 1 - clamp(sw.timer / sw.maxTimer, 0, 1);
      wCtx.globalAlpha = rem * 0.85;
      wCtx.strokeStyle = sw.color || '#ffb86b';
      wCtx.lineWidth = Math.max(1, rem * 3.2) / camera.zoom;
      wCtx.beginPath();
      wCtx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
      wCtx.stroke();
    }
    wCtx.restore();
  }
}

/* Reusable scratch canvas for pixel-accurate sprite damage/drown tinting (zero floating square artifacts) */
const playerTintCanvas = document.createElement('canvas');
const playerTintCtx = playerTintCanvas.getContext('2d');
playerTintCtx.imageSmoothingEnabled = false;

function drawSpriteWithOptionalTint(ctx, srcCanvas, dx, dy, dw, dh, tintColor) {
  if (!tintColor) {
    ctx.drawImage(srcCanvas, dx, dy, dw, dh);
    return;
  }
  const sw = srcCanvas.width;
  const sh = srcCanvas.height;
  if (playerTintCanvas.width !== sw || playerTintCanvas.height !== sh) {
    playerTintCanvas.width = sw;
    playerTintCanvas.height = sh;
  }
  playerTintCtx.save();
  playerTintCtx.setTransform(1, 0, 0, 1, 0, 0);
  playerTintCtx.imageSmoothingEnabled = false;
  playerTintCtx.clearRect(0, 0, sw, sh);
  playerTintCtx.globalCompositeOperation = 'source-over';
  playerTintCtx.drawImage(srcCanvas, 0, 0);
  playerTintCtx.globalCompositeOperation = 'source-atop';
  playerTintCtx.fillStyle = tintColor;
  playerTintCtx.fillRect(0, 0, sw, sh);
  playerTintCtx.restore();
  ctx.drawImage(playerTintCanvas, dx, dy, dw, dh);
}

function drawMotionOverlayLayer(ctx, mOv, facing, tint = null, isShadow = false) {
  if (!mOv || (!mOv.canvas && !mOv.canvasB)) return;
  const mDim = mOv.size || TILE;
  const dx = isShadow ? -Math.floor(mDim * 0.5) : (-mDim * 0.5);
  const drawOne = (canvas, a) => {
    if (!canvas || !(a > 0.01)) return;
    ctx.save();
    if (a < 0.999) ctx.globalAlpha *= clamp(a, 0, 1);
    if (facing < 0) ctx.scale(-1, 1);
    if (isShadow) {
      ctx.drawImage(canvas, dx, -mDim, mDim, mDim);
    } else {
      drawSpriteWithOptionalTint(ctx, canvas, dx, -mDim, mDim, mDim, tint);
    }
    ctx.restore();
  };
  drawOne(mOv.canvas, mOv.alphaA ?? 1);
  if (mOv.canvasB && (mOv.alphaB || 0) > 0.01) {
    drawOne(mOv.canvasB, mOv.alphaB);
  }
}

/* Measure & cache exact back-edge and body-center offsets so rotated laying poses rest flush without sinking */
function getSpriteLayMetrics(canvas, drawDim) {
  const dim = drawDim || TILE;
  if (!canvas || !canvas.width || !canvas.height) {
    const sc = dim / TILE;
    return { backDist: 7.5 * sc, centerOffY: 7.5 * sc };
  }
  if (canvas._layMetricsNorm) {
    return {
      backDist: canvas._layMetricsNorm.back * dim,
      centerOffY: canvas._layMetricsNorm.centerY * dim
    };
  }
  let back = 0.38;
  let centerY = 0.5;
  try {
    const cw = canvas.width;
    const ch = canvas.height;
    const tCtx = canvas.getContext('2d');
    const data = tCtx && tCtx.getImageData(0, 0, cw, ch).data;
    if (data) {
      let minX = cw;
      let minY = ch;
      let maxY = -1;
      for (let y = 0; y < ch; y++) {
        const row = y * cw;
        for (let x = 0; x < cw; x++) {
          if (data[(row + x) * 4 + 3] > 16) {
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (minX < cw) {
        back = clamp(0.5 - minX / cw, -0.25, 0.5);
      }
      if (maxY >= minY) {
        const midY = (minY + maxY + 1) * 0.5;
        centerY = clamp(1 - midY / ch, 0.15, 0.85);
      }
    }
  } catch (_) {
    back = 0.38;
    centerY = 0.5;
  }
  canvas._layMetricsNorm = { back, centerY };
  return { backDist: back * dim, centerOffY: centerY * dim };
}

export function resolveBodyPose(sp) {
  // When laying on a LAYABLE bed/object, automatically play a SLEEP/LAY motion if one exists
  if (player.laying) {
    const layMotion = findLayMotionSprite(state.sprites);
    if (layMotion && layMotion._canvases && layMotion._canvases.length > 0) {
      const layState = resolveSpriteMotionFrameState(layMotion, state.simTime);
      if (layState && layState.canvasA) {
        return {
          canvas: layState.canvasA,
          blinkOverlay: null,
          talkOverlay: null,
          flipClimb: false,
          size: layState.size,
          customLayMotion: true
        };
      }
    }
  }

  // Active MOTION sprite: 2 pose frames with timing, STOPS, SOFTLY APPEARS, and REPLACES BODY
  let motionOverlay = null;
  let hideBaseBody = false;
  let baseBodyAlpha = 1;
  const hideGear = false;
  if (state.activeMotionId) {
    const mSp = getSpriteById(state.activeMotionId);
    if (mSp && mSp._canvases && mSp._canvases.length > 0) {
      const am = runtime.activeMotion && runtime.activeMotion.id === mSp.id ? runtime.activeMotion : null;
      const elapsed = am ? Math.max(0, state.simTime - am.startTime) : 0;
      const totalDur = am && Number.isFinite(am.duration) ? am.duration : Infinity;
      const mState = resolveSpriteMotionFrameState(mSp, elapsed, totalDur);
      if (mState) {
        motionOverlay = {
          canvas: mState.canvasA,
          alphaA: mState.alphaA,
          canvasB: mState.canvasB,
          alphaB: mState.alphaB,
          size: mState.size,
          overallAlpha: mState.overallAlpha,
          replacesBody: mState.replacesBody
        };
        if (mState.replacesBody) {
          hideBaseBody = mState.overallAlpha >= 0.99;
          baseBodyAlpha = clamp(1 - mState.overallAlpha, 0, 1);
        }
      }
    }
  }

  if (!sp || !sp._stateCanvases) {
    if (motionOverlay || hideBaseBody || hideGear) {
      return {
        canvas: null,
        blinkOverlay: null,
        talkOverlay: null,
        motionOverlay,
        hideBaseBody,
        baseBodyAlpha,
        hideGear,
        flipClimb: false,
        size: motionOverlay ? motionOverlay.size : TILE
      };
    }
    return null;
  }
  const sc = sp._stateCanvases;
  const standList = (sc.STAND && sc.STAND.length) ? sc.STAND : sp._canvases;

  const isCreating = Boolean(state.editorOpen && !player.dead);
  let pose = 'STAND';
  if (player.dead || runtime.hurtFlash > 0) {
    pose = 'SIT';
  } else if (isCreating) {
    pose = 'CREATE';
  } else if (player.laying) {
    // Fallback when no SLEEP/LAY motion exists: idle STAND sprite rotated 90 deg horizontally
    pose = 'STAND';
  } else if (player.climbing) {
    pose = 'CLIMB';
  } else if (player.inLiquid) {
    // Only play WALK cycle in liquid while actively swimming; rest in STAND when floating idle
    pose = player.swimming ? 'WALK' : 'STAND';
  } else if (player.sitting) {
    pose = 'SIT';
  } else if (!(player.grounded || player.onWalkableBack)) {
    pose = player.vy < 0 ? 'JUMP' : 'FALL';
  } else if ((player.onWalkableBack ? Math.hypot(player.vx, player.vy) : Math.abs(player.vx)) > 8) {
    pose = player.running ? 'RUN' : 'WALK';
  }

  const hasCustomCreate = Boolean(sc.CREATE && sc.CREATE.length);
  const hasCustomRun = Boolean(sc.RUN && sc.RUN.length);
  const list = (sc[pose] && sc[pose].length)
    ? sc[pose]
    : (pose === 'RUN' && sc.WALK && sc.WALK.length ? sc.WALK : standList);
  const fps = getSpriteStateFps(sp, pose);
  const standFps = getSpriteStateFps(sp, 'STAND');
  const standIdx = standList.length > 1 ? (Math.floor(state.simTime * standFps) % standList.length) : 0;
  let canvas = list[0];
  let flipClimb = false;
  let fallbackRunLean = false;

  if (pose === 'RUN') {
    if (hasCustomRun) {
      if (list.length > 1) {
        canvas = list[Math.floor(state.simTime * fps) % list.length];
      } else {
        const runMode = (sp.stateModes && sp.stateModes.RUN) || 'WALK';
        if (runMode === 'HOLD') {
          canvas = list[0];
        } else if (runMode === 'STAND') {
          canvas = (Math.floor(state.simTime * fps) % 2 === 0) ? list[0] : standList[0];
        } else {
          const walkAlt = (sc.WALK && sc.WALK.length) ? sc.WALK[0] : standList[0];
          canvas = (Math.floor(state.simTime * fps) % 2 === 0) ? list[0] : walkAlt;
        }
      }
    } else {
      const fastWalkFps = getSpriteStateFps(sp, 'WALK') * 1.45;
      fallbackRunLean = true;
      if (list.length > 1) {
        canvas = list[Math.floor(state.simTime * fastWalkFps) % list.length];
      } else {
        canvas = (Math.floor(state.simTime * fastWalkFps) % 2 === 0) ? list[0] : standList[0];
      }
    }
  } else if (pose === 'WALK') {
    if (list.length > 1) {
      canvas = list[Math.floor(state.simTime * fps) % list.length];
    } else {
      canvas = (Math.floor(state.simTime * fps) % 2 === 0) ? list[0] : standList[0];
    }
  } else if (pose === 'CLIMB') {
    if (list.length > 1) {
      canvas = list[Math.floor(player.climbAnimAcc) % list.length];
    } else {
      canvas = list[0];
      flipClimb = (Math.floor(player.climbAnimAcc) % 2 === 1);
    }
  } else if (pose === 'CREATE' && hasCustomCreate) {
    const rate = (player.createBoostUntil || 0) > state.uiTime ? fps : Math.max(1.6, fps * 0.45);
    const dtUi = Math.min(0.1, Math.max(0, state.uiTime - (player._lastCreateUiTime || state.uiTime)));
    player._lastCreateUiTime = state.uiTime;
    player.createAnimAcc = (player.createAnimAcc || 0) + dtUi * rate;
    const tick = Math.floor(player.createAnimAcc);
    if (list.length > 1) {
      canvas = list[tick % list.length];
    } else {
      canvas = list[0];
      flipClimb = (tick % 2 === 1);
    }
  } else if (list === standList) {
    canvas = standList[standIdx];
  } else if (list.length > 1) {
    canvas = list[Math.floor(state.simTime * fps) % list.length];
  }

  // BLINK & TALK modes: OVERLAY (auto-follows animated STAND + animates all cels), SYNC (1:1 per STAND frame), or REPLACE (full standalone sprite)
  const usingStandBase = (pose === 'STAND') || (pose === 'SIT' && !(sc.SIT && sc.SIT.length)) || (pose === 'CREATE' && !hasCustomCreate);
  const blinkMode = (sp.stateModes && sp.stateModes.BLINK) || 'OVERLAY';
  const talkMode = (sp.stateModes && sp.stateModes.TALK) || 'OVERLAY';
  const blinkReplace = blinkMode === 'REPLACE';
  const talkReplace = talkMode === 'REPLACE';

  const shouldBlink = !player.dead && usingStandBase && (player.laying || player.blinkDur > 0 || state.windowUnfocused);
  const blinkList = sc.BLINK;
  let blinkFrame = null;
  let blinkOffX = 0;
  let blinkOffY = 0;
  if (shouldBlink && blinkList && blinkList.length > 0) {
    if (blinkMode === 'SYNC') {
      blinkFrame = blinkList[standIdx % blinkList.length];
    } else {
      if (player.laying || state.windowUnfocused) {
        const closedIdx = blinkList.length > 1 ? Math.floor(blinkList.length / 2) : 0;
        blinkFrame = blinkList[closedIdx];
      } else if (blinkList.length > 1) {
        const blinkFps = getSpriteStateFps(sp, 'BLINK');
        const maxDur = player.blinkMaxDur || (blinkList.length / blinkFps);
        const elapsed = Math.max(0, maxDur - player.blinkDur);
        const bIdx = clamp(Math.floor(elapsed * blinkFps), 0, blinkList.length - 1);
        blinkFrame = blinkList[bIdx];
      } else {
        blinkFrame = blinkList[0];
      }
      if (blinkMode === 'OVERLAY' && sp._stateFollowOffsets && sp._stateFollowOffsets.BLINK) {
        const off = sp._stateFollowOffsets.BLINK[standIdx];
        if (off) {
          blinkOffX = off.dx || 0;
          blinkOffY = off.dy || 0;
        }
      }
    }
  }

  const shouldTalk = !player.dead && !player.laying && usingStandBase && player.talkTimer > 0;
  const talkList = sc.TALK;
  let talkFrame = null;
  let talkOffX = 0;
  let talkOffY = 0;
  if (shouldTalk && talkList && talkList.length > 0) {
    const talkFps = getSpriteStateFps(sp, 'TALK');
    const talkTick = Math.floor(state.simTime * talkFps);
    if (talkMode === 'SYNC') {
      talkFrame = (talkTick % 2 === 0) ? talkList[standIdx % talkList.length] : null;
    } else {
      talkFrame = talkList.length > 1
        ? talkList[talkTick % talkList.length]
        : ((talkTick % 2 === 0) ? talkList[0] : null);
      if (talkFrame && talkMode === 'OVERLAY' && sp._stateFollowOffsets && sp._stateFollowOffsets.TALK) {
        const off = sp._stateFollowOffsets.TALK[standIdx];
        if (off) {
          talkOffX = off.dx || 0;
          talkOffY = off.dy || 0;
        }
      }
    }
  }

  let blinkOverlay = null;
  let talkOverlay = null;
  if (talkFrame && talkReplace) {
    canvas = talkFrame;
  } else {
    if (blinkFrame && blinkReplace) {
      canvas = blinkFrame;
    } else if (blinkFrame) {
      blinkOverlay = blinkFrame;
    }
    if (talkFrame) {
      talkOverlay = talkFrame;
    }
  }

  return {
    canvas,
    blinkOverlay,
    blinkOffX,
    blinkOffY,
    talkOverlay,
    talkOffX,
    talkOffY,
    motionOverlay,
    hideBaseBody,
    baseBodyAlpha,
    hideGear,
    flipClimb,
    fallbackRunLean,
    size: (motionOverlay && motionOverlay.replacesBody) ? motionOverlay.size : sp.size,
    customLayMotion: false
  };
}

/* Crisp integer 19x19 translucent 2D pixel wireframe square fallback (zero per-frame allocs) */
const WF_DIM = 19;
const wireframeCanvas = document.createElement('canvas');
wireframeCanvas.width = WF_DIM;
wireframeCanvas.height = WF_DIM;
const wireframeCtx = wireframeCanvas.getContext('2d');
wireframeCtx.imageSmoothingEnabled = false;
const wireframeGrid = new Uint8Array(WF_DIM * WF_DIM);
let lastWireframeKey = '';

const WF_PALETTE = [
  null,
  'rgba(16, 24, 38, 0.14)',   // 1: whisper-faint translucent hollow interior
  'rgba(218, 234, 252, 0.42)',// 2: reserved inner wire accent
  'rgba(226, 238, 252, 0.65)',// 3: soft wire highlight
  'rgba(238, 246, 255, 0.90)',// 4: crisp 2D wireframe square edges
  'rgba(255, 255, 255, 0.98)',// 5: bright 1px corner vertices & minimal pixel eyes
  'rgba(15, 22, 34, 0.42)'    // 6: crisp 1px exterior contrast hairline for bright skies & white terminal space
];

function rasterizeDefaultWireframe(facing, blinking, pose, step, hurt) {
  const f = facing < 0 ? -1 : 1;
  const isCreate = pose === 'CREATE';
  const isRun = pose === 'RUN';
  const eyePose = pose === 'DEAD' ? 'D' : ((pose === 'JUMP' || pose === 'CLIMB' || isCreate) ? 'U' : (pose === 'FALL' ? 'F' : (pose === 'SIT' ? 'S' : (isRun ? 'R' : 'N'))));
  const animBit = (isCreate || isRun) ? (step & 1) : 0;
  const key = `${f}|${blinking ? 1 : 0}|${eyePose}|${hurt ? 1 : 0}|${isCreate ? 1 : 0}|${isRun ? 1 : 0}|${animBit}`;
  if (key === lastWireframeKey) return;
  lastWireframeKey = key;

  const S = WF_DIM;
  wireframeGrid.fill(0);
  const px = (x, y, code) => {
    const mx = f < 0 ? (S - 1 - x) : x;
    if (mx >= 0 && mx < S && y >= 0 && y < S) wireframeGrid[y * S + mx] = code;
  };
  const hLine = (x0, x1, y, code) => {
    for (let x = x0; x <= x1; x++) px(x, y, code);
  };
  const vLine = (x, y0, y1, code) => {
    for (let y = y0; y <= y1; y++) px(x, y, code);
  };
  const fillBox = (x0, y0, x1, y1, code) => {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) px(x, y, code);
    }
  };

  // Flat 2D 15x15 hollow wireframe square (grounded flush on y=18; compresses 3px cleanly when sitting)
  const sit = pose === 'SIT';
  const fx0 = 2;
  const fx1 = 16;
  const fy0 = sit ? 7 : 4;
  const fy1 = 18;

  // 1. Faint translucent hollow interior inside the square
  fillBox(fx0 + 1, fy0 + 1, fx1 - 1, fy1 - 1, 1);

  // 2. Crisp 1px 2D wireframe square perimeter
  hLine(fx0, fx1, fy0, 4);
  hLine(fx0, fx1, fy1, 4);
  vLine(fx0, fy0, fy1, 4);
  vLine(fx1, fy0, fy1, 4);

  // 3. Bright 1px corner vertex pins
  px(fx0, fy0, 5);
  px(fx1, fy0, 5);
  px(fx0, fy1, 5);
  px(fx1, fy1, 5);

  // 4. Minimal crisp pixel eyes shifted cleanly toward facing side
  const baseEyeY = sit ? 11 : 9;
  if (pose === 'DEAD') {
    const ey = baseEyeY;
    px(6, ey, 5); px(8, ey, 5);
    px(7, ey + 1, 5);
    px(6, ey + 2, 5); px(8, ey + 2, 5);
    px(10, ey, 5); px(12, ey, 5);
    px(11, ey + 1, 5);
    px(10, ey + 2, 5); px(12, ey + 2, 5);
  } else {
    const ey = (pose === 'JUMP' || pose === 'CLIMB' || isCreate)
      ? (baseEyeY - 1)
      : (pose === 'FALL' ? (baseEyeY + 1) : baseEyeY);
    if (hurt) {
      px(8, ey, 5); px(9, ey + 1, 5);
      px(12, ey + 1, 5); px(13, ey, 5);
    } else if (blinking) {
      px(8, ey + 1, 5); px(9, ey + 1, 5);
      px(12, ey + 1, 5); px(13, ey + 1, 5);
    } else {
      const exOff = isRun ? 1 : 0;
      px(9 + exOff, ey, 5); px(9 + exOff, ey + 1, 5);
      px(13 + exOff, ey, 5); px(13 + exOff, ey + 1, 5);
    }
    // Subtle alternating pixel spark above the wireframe when creating
    if (isCreate) {
      const sx = animBit ? 13 : 5;
      px(sx, 2, 5);
      px(sx + 1, 1, 3);
    } else if (isRun) {
      // Crisp trailing speed pixel behind wireframe while sprinting
      px(0, animBit ? 10 : 14, 5);
      px(1, animBit ? 10 : 14, 3);
    }
  }

  // 5. Subtle 1px dark contrast hairline ONLY on empty exterior neighbors of outer wire edges
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const idx = y * S + x;
      if (wireframeGrid[idx] !== 0) continue;
      const up = y > 0 ? wireframeGrid[idx - S] : 0;
      const dn = y < S - 1 ? wireframeGrid[idx + S] : 0;
      const lt = x > 0 ? wireframeGrid[idx - 1] : 0;
      const rt = x < S - 1 ? wireframeGrid[idx + 1] : 0;
      if ((up >= 4 && up <= 5) || (dn >= 4 && dn <= 5) || (lt >= 4 && lt <= 5) || (rt >= 4 && rt <= 5)) {
        wireframeGrid[idx] = 6;
      }
    }
  }

  // 6. Blit exact integer pixels onto reusable 19x19 wireframe canvas
  wireframeCtx.clearRect(0, 0, S, S);
  for (let y = 0; y < S; y++) {
    const row = y * S;
    for (let x = 0; x < S; x++) {
      const col = WF_PALETTE[wireframeGrid[row + x]];
      if (col) {
        wireframeCtx.fillStyle = col;
        wireframeCtx.fillRect(x, y, 1, 1);
      }
    }
  }
}

export function drawDefaultWireframe(ctx, w, h, facing, blinking, tintColor = null, sitting = false, poseOpts = null) {
  const pose = (poseOpts && poseOpts.pose) ? poseOpts.pose : (sitting ? 'SIT' : 'STAND');
  const step = (poseOpts && Number.isFinite(poseOpts.step)) ? poseOpts.step : 0;
  const hurt = Boolean(poseOpts && poseOpts.hurt);
  rasterizeDefaultWireframe(facing, blinking, pose, step, hurt);
  drawSpriteWithOptionalTint(ctx, wireframeCanvas, 0, 0, w, h, tintColor);
}

/* Crisp 1px hollow wireframe silhouette for backdrop shadows (omits translucent exterior contrast halo & hollow fill) */
function drawWireframeShadowSilhouette(ctx, facing, blinking, sitting = false, poseOpts = null) {
  const pose = (poseOpts && poseOpts.pose) ? poseOpts.pose : (sitting ? 'SIT' : 'STAND');
  const hurt = Boolean(poseOpts && poseOpts.hurt);
  const f = facing < 0 ? -1 : 1;
  const sit = pose === 'SIT';
  const fx0 = 2;
  const fx1 = 16;
  const fy0 = sit ? 7 : 4;
  const fy1 = 18;

  ctx.fillStyle = '#ffffff';
  // Crisp 1px perimeter of the 15x15 wireframe square (no outer halo, no hazy interior)
  ctx.fillRect(fx0, fy0, fx1 - fx0 + 1, 1);
  ctx.fillRect(fx0, fy1, fx1 - fx0 + 1, 1);
  ctx.fillRect(fx0, fy0 + 1, 1, fy1 - fy0 - 1);
  ctx.fillRect(fx1, fy0 + 1, 1, fy1 - fy0 - 1);

  const px = (x, y) => {
    const mx = f < 0 ? (WF_DIM - 1 - x) : x;
    if (mx >= 0 && mx < WF_DIM && y >= 0 && y < WF_DIM) ctx.fillRect(mx, y, 1, 1);
  };
  const baseEyeY = sit ? 11 : 9;
  if (pose === 'DEAD') {
    const ey = baseEyeY;
    px(6, ey); px(8, ey); px(7, ey + 1); px(6, ey + 2); px(8, ey + 2);
    px(10, ey); px(12, ey); px(11, ey + 1); px(10, ey + 2); px(12, ey + 2);
  } else {
    const ey = (pose === 'JUMP' || pose === 'CLIMB')
      ? (baseEyeY - 1)
      : (pose === 'FALL' ? (baseEyeY + 1) : baseEyeY);
    if (hurt) {
      px(8, ey); px(9, ey + 1); px(12, ey + 1); px(13, ey);
    } else if (blinking) {
      px(8, ey + 1); px(9, ey + 1); px(12, ey + 1); px(13, ey + 1);
    } else {
      px(9, ey); px(9, ey + 1); px(13, ey); px(13, ey + 1);
    }
  }
}

function easeOutBackVal(t, overshoot = 1.7) {
  const q = clamp(t, 0, 1);
  const c3 = overshoot + 1;
  return 1 + c3 * Math.pow(q - 1, 3) + overshoot * Math.pow(q - 1, 2);
}

function drawPixelSparkle(ctx, x, y, size, color, shape = 'dot') {
  const s = Math.max(0.9, size || 1.4);
  if (shape === 'plus') {
    const arm = Math.max(1.3, s * 1.15);
    const thick = Math.max(0.85, s * 0.52);
    ctx.fillStyle = color;
    ctx.fillRect(x - arm, y - thick * 0.5, arm * 2, thick);
    ctx.fillRect(x - thick * 0.5, y - arm, thick, arm * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x - thick * 0.45, y - thick * 0.45, thick * 0.9, thick * 0.9);
  } else {
    ctx.fillStyle = color;
    ctx.fillRect(x - s * 0.5, y - s * 0.5, s, s);
  }
}

function buildEquipSparkPalette(kind, fxColors) {
  if (kind === 'unequip') {
    return [
      '#eaf3ff',
      (fxColors && fxColors.light) || '#b5d0ee',
      '#8fb4de',
      (fxColors && fxColors.main) || '#7c93b0'
    ];
  }
  if (kind === 'swap') {
    return [
      '#fff7e6',
      (fxColors && fxColors.bright) || '#ffd996',
      (fxColors && fxColors.main) || '#f28c38',
      '#9ad2ff'
    ];
  }
  return [
    '#fff7e6',
    (fxColors && fxColors.bright) || '#ffd996',
    (fxColors && fxColors.main) || '#f28c38',
    (fxColors && fxColors.light) || '#ffe4b3'
  ];
}

function createEquipSparks(kind, slotKey, count, fxColors) {
  const cols = buildEquipSparkPalette(kind, fxColors);
  const sk = String(slotKey || 'BODY').toUpperCase();
  const isBody = sk === 'BODY_TRANSFORM';
  const sparks = [];
  for (let i = 0; i < count; i++) {
    let ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.34;
    let dist = (isBody ? 13 : 8.5) + Math.random() * (isBody ? 12 : 7.5);
    let rise = kind === 'unequip' ? -(9 + Math.random() * 9) : -(3.5 + Math.random() * 7.5);

    if (sk === 'HAT') {
      // Lateral brim burst on equip, buoyant upward pop on unequip
      ang = kind === 'unequip'
        ? (-Math.PI * 0.5 + (Math.random() - 0.5) * 1.45)
        : (i % 2 === 0 ? -0.25 + (Math.random() - 0.5) * 0.65 : Math.PI + 0.25 + (Math.random() - 0.5) * 0.65);
      dist = 7 + Math.random() * 8;
      rise = kind === 'unequip' ? -(8 + Math.random() * 6) : -(2 + Math.random() * 4);
    } else if (sk === 'FACE') {
      ang = -0.35 + (i / Math.max(1, count)) * 1.45 - 0.35;
      dist = 5.5 + Math.random() * 6.5;
      rise = -(2 + Math.random() * 3.5);
    } else if (sk === 'BACK') {
      // Sweeping ribbon trail behind the shoulders
      ang = Math.PI + (Math.random() - 0.5) * 1.35;
      dist = 9 + Math.random() * 9;
      rise = -(2 + Math.random() * 6);
    } else if (sk === 'HOLD') {
      // Flick sparks off the blade / tool arc
      ang = -0.85 + (i / Math.max(1, count)) * 1.7 + (Math.random() - 0.5) * 0.25;
      dist = 7.5 + Math.random() * 8.5;
      rise = kind === 'unequip' ? (2 + Math.random() * 4) : -(3 + Math.random() * 5);
    } else if (sk === 'MOUNT') {
      ang = i % 2 === 0 ? (Math.random() * 0.45 - 0.2) : (Math.PI - Math.random() * 0.45 + 0.2);
      dist = 9 + Math.random() * 8;
      rise = -(2 + Math.random() * 4);
    }

    sparks.push({
      ang,
      dist,
      rise,
      size: i % 3 === 0 ? 1.9 : 1.35,
      shape: (i % 3 === 0 || (sk === 'FACE' && i % 2 === 0) || (sk === 'COMPANION' && i % 2 === 0)) ? 'plus' : 'dot',
      delay: (i % 4) * 0.036,
      color: cols[i % cols.length],
      inward: isBody && kind === 'equip' && (i % 3 === 1)
    });
  }
  return sparks;
}

export function captureSpriteVisual(sp) {
  if (!sp || !sp._canvases || !sp._canvases[0]) return null;
  const len = sp._canvases.length;
  const idx = (sp.type === 'DYNAMIC' || len <= 1)
    ? 0
    : (Math.floor(state.uiTime * (sp.fps || 6)) % len);
  return {
    spriteId: sp.id,
    canvas: sp._canvases[idx] || sp._canvases[0],
    size: sp.size || TILE,
    subType: sp.subType || '',
    colors: getTileFxColors(sp, '#f28c38')
  };
}

export function captureCompanionVisual(sp) {
  const vis = captureSpriteVisual(sp);
  if (!vis) return null;
  const comp = runtime.companionDyn;
  let wx;
  let wy;
  let facing = player.facing;
  if (comp && comp.id === sp.id) {
    if (sp.subType === 'ATTACHABLE') {
      wx = player.x + player.w * 0.5;
      wy = player.y + player.h;
      facing = player.facing;
    } else {
      wx = comp.x;
      wy = comp.y;
      facing = comp.facing || player.facing;
    }
  } else {
    wx = player.x + player.w * 0.5 + (sp.subType === 'ATTACHABLE' ? 0 : -player.facing * 20);
    wy = player.y + player.h + (sp.subType === 'FOLLOWS' ? -12 : 0);
  }
  vis.wx = wx;
  vis.wy = wy;
  vis.facing = facing;
  return vis;
}

export function captureCurrentCharVisual() {
  const bodySp = state.equippedBodyId ? getSpriteById(state.equippedBodyId) : null;
  if (bodySp) {
    const resolved = resolveBodyPose(bodySp);
    if (resolved && resolved.canvas) {
      return {
        isWireframe: false,
        canvas: resolved.canvas,
        size: resolved.size,
        colors: getTileFxColors(bodySp, '#f28c38')
      };
    }
  }
  return {
    isWireframe: true,
    canvas: null,
    size: TILE,
    colors: { main: '#8ec8f6', light: '#d6ecff', bright: '#ffffff' }
  };
}

function getActiveGearAnim(slotKey, prune = false) {
  const list = worldFX.gearAnims;
  if (!list || list.length === 0) return null;
  const sk = String(slotKey || '').toUpperCase();
  const now = state.uiTime;
  let found = null;
  for (let i = list.length - 1; i >= 0; i--) {
    const g = list[i];
    const expired = (now - g.startUiTime) >= g.duration;
    if (expired) {
      if (prune) list.splice(i, 1);
      continue;
    }
    if (!found && g.slot === sk) {
      found = g;
    }
  }
  return found;
}

function pruneExpiredEquipAnims() {
  const now = state.uiTime;
  if (worldFX.bodyAnim && (now - worldFX.bodyAnim.startUiTime) >= worldFX.bodyAnim.duration) {
    worldFX.bodyAnim = null;
  }
  if (worldFX.charReact && (now - worldFX.charReact.startUiTime) >= worldFX.charReact.duration) {
    worldFX.charReact = null;
  }
  const list = worldFX.gearAnims;
  if (list && list.length > 0) {
    for (let i = list.length - 1; i >= 0; i--) {
      if ((now - list[i].startUiTime) >= list[i].duration) {
        list.splice(i, 1);
      }
    }
  }
}

export function triggerGearAnim(slot, kind = 'equip', opts = null) {
  const sk = String(slot || 'BODY').toUpperCase();
  const prevVis = (opts && opts.prevVis) || (opts && opts.prevSprite ? captureSpriteVisual(opts.prevSprite) : null);
  const nextVis = (opts && opts.nextVis) || (opts && opts.nextSprite ? captureSpriteVisual(opts.nextSprite) : null);
  const colors = (kind === 'unequip'
    ? (prevVis && prevVis.colors)
    : ((nextVis && nextVis.colors) || (prevVis && prevVis.colors))) || { main: '#f28c38', light: '#ffe0b0', bright: '#fff6e4' };

  const durTable = {
    HAT: { equip: 0.42, swap: 0.46, unequip: 0.34 },
    FACE: { equip: 0.36, swap: 0.40, unequip: 0.30 },
    BODY: { equip: 0.38, swap: 0.42, unequip: 0.32 },
    BACK: { equip: 0.44, swap: 0.46, unequip: 0.36 },
    HOLD: { equip: 0.36, swap: 0.40, unequip: 0.30 },
    COMPANION: { equip: 0.46, swap: 0.48, unequip: 0.38 },
    MOUNT: { equip: 0.40, swap: 0.40, unequip: 0.34 }
  };
  const slotDur = durTable[sk] || durTable.BODY;
  const duration = slotDur[kind] || slotDur.equip;
  const sparkCount = sk === 'COMPANION' ? 11 : (sk === 'FACE' ? 6 : 8);

  if (!Array.isArray(worldFX.gearAnims)) worldFX.gearAnims = [];
  // Replace only an existing animation on this same slot so other slots keep animating smoothly!
  for (let i = worldFX.gearAnims.length - 1; i >= 0; i--) {
    if (worldFX.gearAnims[i].slot === sk) {
      worldFX.gearAnims.splice(i, 1);
    }
  }

  const entry = {
    slot: sk,
    kind,
    startUiTime: state.uiTime,
    duration,
    prev: prevVis,
    next: nextVis,
    colors,
    sparks: createEquipSparks(kind, sk, sparkCount, colors),
    wx: (opts && Number.isFinite(opts.wx)) ? opts.wx : (prevVis && Number.isFinite(prevVis.wx) ? prevVis.wx : (player.x + player.w * 0.5)),
    wy: (opts && Number.isFinite(opts.wy)) ? opts.wy : (prevVis && Number.isFinite(prevVis.wy) ? prevVis.wy : (player.y + player.h)),
    facing: (prevVis && prevVis.facing) || player.facing
  };
  worldFX.gearAnims.push(entry);

  // Expressive whole-character posture reaction (unless a full Body transform is already driving posture)
  if (!worldFX.bodyAnim) {
    worldFX.charReact = {
      slot: sk,
      kind,
      startUiTime: state.uiTime,
      duration: Math.min(0.36, duration * 0.92),
      facing: player.facing
    };
  }

  if (!(opts && opts.silent)) {
    SFX.playGearEquip(sk, kind);
  }
}

export function triggerBodyAnim(kind, prevVis, slot = 'body', opts = null) {
  const lowSlot = String(slot || 'body').toLowerCase();
  if (lowSlot === 'wear' || lowSlot === 'hat' || lowSlot === 'face' || lowSlot === 'back' || lowSlot === 'hold' || lowSlot === 'companion' || lowSlot === 'mount') {
    const mappedSlot = lowSlot === 'wear'
      ? ((opts && opts.wearSlot) || 'BODY')
      : lowSlot.toUpperCase();
    triggerGearAnim(mappedSlot, kind, opts);
    return;
  }

  const bodySp = (opts && opts.sprite) || (state.equippedBodyId ? getSpriteById(state.equippedBodyId) : null);
  const fxColors = (kind === 'unequip' && prevVis && prevVis.colors)
    ? prevVis.colors
    : (bodySp ? getTileFxColors(bodySp, '#f28c38') : ((prevVis && prevVis.colors) || { main: '#f28c38', light: '#ffe0b0', bright: '#fff6e4' }));
  const isMotion = Boolean(opts && opts.isMotion);
  const duration = isMotion
    ? 0.30
    : (kind === 'equip' ? 0.50 : (kind === 'swap' ? 0.48 : 0.46));

  worldFX.bodyAnim = {
    kind,
    slot: 'body',
    isMotion,
    startUiTime: state.uiTime,
    duration,
    prev: prevVis || null,
    colors: fxColors,
    sparks: createEquipSparks(kind, 'BODY_TRANSFORM', isMotion ? 10 : 16, fxColors)
  };
  // Clear smaller gear react so the body transform owns character posture cleanly
  worldFX.charReact = null;

  if (!(opts && opts.silent)) {
    SFX.playBodyEquip(kind);
  }
}

/* =========================================================================
   UNIFIED PIXEL-ART CHARACTER TRANSITION ANIMATIONS
   Distinct, crisp pixel-art animations for WARP (out/in), ENTER WORLD,
   LEAVE WORLD, and LOG OFF (logout or browser close) — shared across both
   the local player and online remote peers.
   ========================================================================= */
const TRANSITION_DURATIONS = {
  warp_out: 0.46,
  warp_in: 0.50,
  enter: 0.58,
  leave: 0.54,
  logoff: 0.68
};

function defaultTransitionPalette(kind, accentColor = null) {
  if (kind === 'logoff') {
    return { main: accentColor || '#8ec8f6', light: '#d8ecff', bright: '#ffffff', alt: '#f28c38' };
  }
  if (kind === 'enter' || kind === 'leave') {
    return { main: accentColor || '#7ce0d6', light: '#dff8ff', bright: '#fff7e0', alt: '#ffd48c' };
  }
  return { main: accentColor || '#f28c38', light: '#ffd48c', bright: '#fff6e4', alt: '#8ec8f6' };
}

function createTransitionSparks(kind, pal) {
  const count = kind === 'logoff' ? 10 : (kind === 'warp_out' || kind === 'warp_in' ? 14 : 12);
  const sparks = [];
  for (let i = 0; i < count; i++) {
    const t = i / count;
    const ang = t * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
    const col = i % 3 === 0 ? pal.bright : (i % 3 === 1 ? pal.light : (i % 4 === 2 ? pal.alt : pal.main));
    sparks.push({
      ang,
      dist: 9 + Math.random() * 14,
      rise: kind === 'warp_out' || kind === 'leave'
        ? -(14 + Math.random() * 18)
        : (kind === 'logoff' ? -(8 + Math.random() * 14) : -(5 + Math.random() * 11)),
      delay: Math.random() * 0.16,
      size: i % 4 === 0 ? 3 : 2,
      shape: i % 3 === 0 ? 'plus' : (i % 3 === 1 ? 'diamond' : 'dot'),
      color: col
    });
  }
  return sparks;
}

function createLogoffPixels(pal) {
  const pixels = [];
  for (let i = 0; i < 16; i++) {
    const col = i % 4 === 0 ? pal.bright : (i % 4 === 1 ? pal.light : (i % 4 === 2 ? pal.main : pal.alt));
    pixels.push({
      ox: (Math.random() - 0.5) * 18,
      oy: (Math.random() - 0.5) * 14,
      vx: (Math.random() - 0.5) * 26,
      vy: -(12 + Math.random() * 24),
      size: i % 3 === 0 ? 2.2 : 1.6,
      delay: 0.42 + Math.random() * 0.16,
      color: col
    });
  }
  return pixels;
}

function evalCharTransitionPose(kind, p, drawDim, facing) {
  const f = facing < 0 ? -1 : 1;
  const pose = {
    scX: 1,
    scY: 1,
    offX: 0,
    offY: 0,
    rot: 0,
    alpha: 1,
    tint: null,
    centerAnchor: false,
    hidden: false,
    beamAlpha: 0,
    beamW: 0,
    beamH: 0,
    ringRx: 0,
    ringRy: 0,
    ringAlpha: 0,
    scanBarAlpha: 0,
    scanBarW: 0,
    scanBarH: 0,
    scanBarY: -drawDim * 0.46,
    starAlpha: 0,
    starSize: 0
  };

  if (kind === 'warp_out') {
    if (p < 0.18) {
      const q = p / 0.18;
      const e = 1 - Math.pow(1 - q, 2);
      pose.scX = 1 + e * 0.24;
      pose.scY = 1 - e * 0.25;
      pose.tint = `rgba(255, 228, 176, ${(e * 0.42).toFixed(3)})`;
      pose.ringRx = 5 + e * 7;
      pose.ringRy = 2.4 + e * 1.4;
      pose.ringAlpha = e * 0.72;
    } else if (p < 0.72) {
      const q = (p - 0.18) / 0.54;
      const e = q * q;
      pose.scX = clamp(1.24 - e * 1.12, 0.12, 1.3);
      pose.scY = 0.75 + e * 1.35;
      pose.offY = -e * 17;
      pose.alpha = clamp(1 - Math.pow(q, 1.55), 0, 1);
      pose.tint = `rgba(255, 240, 200, ${clamp(0.42 + q * 0.54, 0, 0.94).toFixed(3)})`;
      pose.beamAlpha = Math.sin(q * Math.PI) * 0.88;
      pose.beamW = Math.max(2, (1 - q * 0.82) * (drawDim * 0.58));
      pose.beamH = drawDim * 2.15 + q * 14;
      pose.ringRx = Math.max(1, (1 - q) * 13);
      pose.ringRy = Math.max(0.8, (1 - q) * 3.8);
      pose.ringAlpha = (1 - q) * 0.75;
    } else {
      const q = (p - 0.72) / 0.28;
      pose.hidden = true;
      pose.alpha = 0;
      pose.beamAlpha = (1 - q) * 0.45;
      pose.beamW = Math.max(1, (1 - q) * 2.6);
      pose.beamH = drawDim * 2.3;
    }
    return pose;
  }

  if (kind === 'warp_in') {
    if (p < 0.18) {
      const q = p / 0.18;
      pose.scX = 0.14 + q * 0.42;
      pose.scY = 2.05 - q * 0.65;
      pose.offY = -(1 - q) * 15;
      pose.alpha = clamp(0.18 + q * 0.72, 0, 1);
      pose.tint = `rgba(255, 242, 206, ${(0.92 - q * 0.22).toFixed(3)})`;
      pose.beamAlpha = 0.86;
      pose.beamW = 3 + q * (drawDim * 0.42);
      pose.beamH = drawDim * 2.2;
      pose.ringRx = 2 + q * 8;
      pose.ringRy = 1.5 + q * 2.0;
      pose.ringAlpha = 0.65 + q * 0.25;
    } else if (p < 0.66) {
      const q = (p - 0.18) / 0.48;
      const back = easeOutBackVal(q, 1.8);
      const squash = Math.sin(Math.min(1, q * 1.45) * Math.PI) * (1 - q * 0.65);
      pose.scX = clamp(0.56 + back * 0.44 + squash * 0.20, 0.4, 1.30);
      pose.scY = clamp(1.40 - back * 0.40 - squash * 0.18, 0.76, 1.45);
      pose.offY = -(1 - clamp(q * 2.4, 0, 1)) * 3.5;
      pose.alpha = 1;
      pose.tint = q < 0.68 ? `rgba(255, 236, 194, ${(Math.pow(1 - q / 0.68, 2) * 0.72).toFixed(3)})` : null;
      pose.beamAlpha = Math.pow(1 - q, 1.8) * 0.72;
      pose.beamW = Math.max(1.5, (1 - q) * (drawDim * 0.56));
      pose.beamH = drawDim * 2.0;
      pose.ringRx = 10 + q * (drawDim * 0.62);
      pose.ringRy = 3.5 + q * 2.6;
      pose.ringAlpha = (1 - q) * (1 - q) * 0.82;
    } else {
      const q = (p - 0.66) / 0.34;
      const settle = Math.sin(q * Math.PI) * (1 - q) * 0.05;
      pose.scX = 1 - settle;
      pose.scY = 1 + settle;
      pose.alpha = 1;
    }
    return pose;
  }

  if (kind === 'enter') {
    if (p < 0.24) {
      const q = p / 0.24;
      const e = 1 - Math.pow(1 - q, 2.2);
      pose.scX = 0.42 + e * 0.48;
      pose.scY = 1.36 - e * 0.30;
      pose.offY = -(1 - e) * 9.5;
      pose.alpha = clamp(e * 0.86, 0, 1);
      pose.tint = `rgba(218, 248, 255, ${(0.76 - e * 0.22).toFixed(3)})`;
      pose.beamAlpha = e * 0.48;
      pose.beamW = drawDim * (0.42 + e * 0.28);
      pose.beamH = drawDim * 1.75;
      pose.ringRx = 3 + e * (drawDim * 0.44);
      pose.ringRy = 1.8 + e * 2.2;
      pose.ringAlpha = e * 0.78;
    } else if (p < 0.74) {
      const q = (p - 0.24) / 0.50;
      const back = easeOutBackVal(q, 1.55);
      const land = Math.sin(Math.min(1, q * 1.35) * Math.PI) * (1 - q * 0.6);
      pose.scX = clamp(0.90 + back * 0.10 + land * 0.12, 0.78, 1.18);
      pose.scY = clamp(1.06 - back * 0.06 - land * 0.11, 0.84, 1.16);
      pose.offY = -(1 - clamp(q * 2.2, 0, 1)) * 1.8;
      pose.alpha = clamp(0.86 + q * 0.4, 0, 1);
      pose.tint = q < 0.7 ? `rgba(224, 248, 255, ${(Math.pow(1 - q / 0.7, 2) * 0.54).toFixed(3)})` : null;
      pose.beamAlpha = Math.pow(1 - q, 1.7) * 0.46;
      pose.beamW = drawDim * (0.70 - q * 0.44);
      pose.beamH = drawDim * 1.65;
      pose.ringRx = drawDim * 0.44 + q * (drawDim * 0.46);
      pose.ringRy = 4.0 + q * 1.8;
      pose.ringAlpha = (1 - q) * (1 - q) * 0.72;
    } else {
      pose.alpha = 1;
    }
    return pose;
  }

  if (kind === 'leave') {
    if (p < 0.26) {
      const q = p / 0.26;
      const e = 1 - Math.pow(1 - q, 2);
      pose.scX = 1 - e * 0.12;
      pose.scY = 1 + e * 0.12;
      pose.offY = -e * 5.2;
      pose.rot = f * e * 0.06;
      pose.tint = `rgba(218, 246, 255, ${(e * 0.44).toFixed(3)})`;
      pose.ringRx = drawDim * (0.48 - e * 0.06);
      pose.ringRy = 3.8;
      pose.ringAlpha = e * 0.68;
      pose.beamAlpha = e * 0.36;
      pose.beamW = drawDim * 0.60;
      pose.beamH = drawDim * 1.55;
    } else if (p < 0.82) {
      const q = (p - 0.26) / 0.56;
      const e = q * q;
      pose.scX = clamp(0.88 - e * 0.74, 0.12, 1);
      pose.scY = clamp(1.12 - e * 0.90, 0.18, 1.2);
      pose.offY = -5.2 - q * 11.5;
      pose.rot = f * (0.06 + q * 0.18);
      pose.alpha = clamp(1 - Math.pow(q, 1.35), 0, 1);
      pose.tint = `rgba(226, 248, 255, ${clamp(0.44 + q * 0.52, 0, 0.92).toFixed(3)})`;
      pose.ringRx = Math.max(1, (1 - q) * drawDim * 0.44);
      pose.ringRy = Math.max(0.8, (1 - q) * 3.6);
      pose.ringAlpha = (1 - q) * 0.64;
      pose.beamAlpha = (1 - q) * 0.38;
      pose.beamW = Math.max(1.5, (1 - q) * drawDim * 0.54);
      pose.beamH = drawDim * 1.65;
    } else {
      pose.hidden = true;
      pose.alpha = 0;
    }
    return pose;
  }

  // 'logoff': Crisp retro CRT / pixel-studio power-down collapse + pixel ember dissolve
  pose.centerAnchor = true;
  if (p < 0.22) {
    const q = p / 0.22;
    const flick = Math.sin(p * 86);
    pose.offX = flick * 1.15 * (0.3 + q * 0.7);
    pose.alpha = flick > 0.35 ? 0.82 : 1;
    pose.tint = `rgba(148, 198, 255, ${(0.18 + q * 0.34).toFixed(3)})`;
    pose.ringRx = drawDim * 0.42;
    pose.ringRy = 3.0;
    pose.ringAlpha = q * 0.45;
  } else if (p < 0.58) {
    const q = (p - 0.22) / 0.36;
    const e = q * q * (3 - 2 * q);
    pose.scX = 1 + Math.sin(q * Math.PI * 0.7) * 0.30;
    pose.scY = clamp(1 - e * 0.92, 0.07, 1);
    pose.alpha = clamp(1 - Math.max(0, q - 0.65) * 1.8, 0.25, 1);
    pose.tint = `rgba(210, 236, 255, ${clamp(0.52 + q * 0.44, 0, 0.95).toFixed(3)})`;
    pose.scanBarAlpha = clamp((q - 0.35) / 0.65, 0, 1) * 0.92;
    pose.scanBarW = drawDim * (1.28 - Math.max(0, q - 0.7) * 0.4);
    pose.scanBarH = Math.max(1.6, 3.0 - q * 1.2);
    pose.ringRx = Math.max(1, (1 - q) * drawDim * 0.42);
    pose.ringRy = Math.max(0.8, (1 - q) * 3.0);
    pose.ringAlpha = (1 - q) * 0.45;
  } else if (p < 0.84) {
    const q = (p - 0.58) / 0.26;
    const pinch = 1 - Math.pow(1 - q, 2.2);
    pose.hidden = true;
    pose.alpha = 0;
    pose.scanBarAlpha = (1 - q) * 0.95;
    pose.scanBarW = Math.max(2, (1 - pinch) * drawDim * 1.18);
    pose.scanBarH = Math.max(1.2, 2.0 - q * 0.7);
    pose.starAlpha = Math.sin(q * Math.PI) * 0.95;
    pose.starSize = 2.5 + Math.sin(q * Math.PI) * 2.5;
  } else {
    pose.hidden = true;
    pose.alpha = 0;
  }
  return pose;
}

function drawCharTransitionBackdrop(ctx, pose, drawDim, color, light) {
  if (pose.ringAlpha > 0.01 && pose.ringRx > 0.5) {
    ctx.save();
    ctx.globalAlpha = pose.ringAlpha * 0.82;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(0, -1, pose.ringRx, pose.ringRy, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = pose.ringAlpha * 0.52;
    ctx.fillStyle = light;
    ctx.fillRect(-pose.ringRx * 0.55, -1.6, pose.ringRx * 1.1, 1.2);
    ctx.restore();
  }
  if (pose.beamAlpha > 0.01 && pose.beamW > 0.5) {
    ctx.save();
    const bw = pose.beamW;
    const bh = pose.beamH || (drawDim * 1.8);
    ctx.globalAlpha = pose.beamAlpha * 0.34;
    ctx.fillStyle = color;
    ctx.fillRect(-bw * 0.5, -bh, bw, bh);
    ctx.globalAlpha = pose.beamAlpha * 0.62;
    ctx.fillStyle = light;
    ctx.fillRect(-bw * 0.22, -bh, bw * 0.44, bh);
    ctx.restore();
  }
}

function drawCharTransitionForeground(ctx, tr, pose, p, drawDim) {
  const pal = tr.pal || defaultTransitionPalette(tr.kind, tr.color);

  // CRT scanline collapse bar & pinpoint star flash for LOG OFF
  if (pose.scanBarAlpha > 0.01 && pose.scanBarW > 0.5) {
    const sy = pose.scanBarY;
    ctx.save();
    ctx.globalAlpha = pose.scanBarAlpha * 0.45;
    ctx.fillStyle = pal.main;
    ctx.fillRect(-pose.scanBarW * 0.55, sy - pose.scanBarH, pose.scanBarW * 1.1, pose.scanBarH * 2);
    ctx.globalAlpha = pose.scanBarAlpha;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-pose.scanBarW * 0.5, sy - pose.scanBarH * 0.5, pose.scanBarW, pose.scanBarH);
    ctx.restore();
  }
  if (pose.starAlpha > 0.01 && pose.starSize > 0.5) {
    ctx.save();
    ctx.globalAlpha = pose.starAlpha;
    drawPixelSparkle(ctx, 0, pose.scanBarY, pose.starSize, '#ffffff', 'plus');
    ctx.restore();
  }

  // Rising pixel-block embers during LOG OFF dissolve
  if (tr.pixels && tr.pixels.length > 0 && p >= 0.40) {
    const cy = -drawDim * 0.46;
    ctx.save();
    for (let i = 0; i < tr.pixels.length; i++) {
      const px = tr.pixels[i];
      const ep = clamp((p - px.delay) / Math.max(0.18, 1 - px.delay), 0, 1);
      if (ep <= 0 || ep >= 1) continue;
      const ease = 1 - Math.pow(1 - ep, 2.2);
      const fade = (1 - ep) * (1 - ep);
      const mx = px.ox + px.vx * ease * 0.65;
      const my = cy + px.oy * (1 - ease * 0.35) + px.vy * ease;
      const sz = px.size * (1 - ep * 0.35);
      ctx.globalAlpha = fade * 0.94;
      ctx.fillStyle = px.color;
      ctx.fillRect(mx - sz * 0.5, my - sz * 0.5, sz, sz);
    }
    ctx.restore();
  }

  // Crisp pixel sparkles for WARP / ENTER / LEAVE / LOGOFF
  if (tr.sparks && tr.sparks.length > 0) {
    const originY = -drawDim * 0.5;
    const isOut = tr.kind === 'warp_out' || tr.kind === 'leave' || tr.kind === 'logoff';
    const sparkStart = tr.kind === 'logoff' ? 0.48 : (tr.kind === 'warp_out' ? 0.14 : 0.04);
    ctx.save();
    for (let i = 0; i < tr.sparks.length; i++) {
      const spk = tr.sparks[i];
      const spP = clamp((p - sparkStart - (spk.delay || 0)) / Math.max(0.22, 1 - sparkStart - (spk.delay || 0)), 0, 1);
      if (spP <= 0 || spP >= 1) continue;
      const ease = 1 - Math.pow(1 - spP, 2.8);
      const fade = (1 - spP) * (1 - spP);
      const swirl = (tr.kind === 'warp_out' || tr.kind === 'warp_in' ? 1.05 : 0.45) * ease;
      const distMult = isOut ? (0.35 + ease * 0.95) : (1.15 - ease * 0.35);
      const mx = Math.cos(spk.ang + swirl) * spk.dist * distMult * ease;
      const my = originY + Math.sin(spk.ang + swirl) * spk.dist * 0.65 * ease + spk.rise * ease;
      ctx.globalAlpha = fade * 0.95;
      drawPixelSparkle(ctx, mx, my, spk.size * (1 - spP * 0.28), spk.color, spk.shape);
    }
    ctx.restore();
  }
}

export function capturePlayerVisualSnapshot(overrideFootCx = null, overrideFootY = null) {
  const bodySp = state.equippedBodyId ? getSpriteById(state.equippedBodyId) : null;
  const resolved = (bodySp || state.activeMotionId || player.laying) ? resolveBodyPose(bodySp) : null;
  const wearSlots = getEquippedWearableSprites();
  const holdSp = state.equippedHoldableId ? getSpriteById(state.equippedHoldableId) : null;
  const mountSp = (runtime.mount && runtime.mount.id) ? getSpriteById(runtime.mount.id) : null;
  const activeW = getActiveWorld();
  return {
    wx: Number.isFinite(overrideFootCx) ? overrideFootCx : (player.x + player.w * 0.5),
    wy: Number.isFinite(overrideFootY) ? overrideFootY : (player.y + player.h),
    facing: player.facing < 0 ? -1 : 1,
    areaName: activeW ? getWorldCanonicalAreaKey(activeW) : '',
    name: (runtime.onlineRoom && runtime.onlineRoom.name) || 'YOU',
    color: (runtime.onlineRoom && runtime.onlineRoom.color) || '#ffd48c',
    drawDim: resolved ? (resolved.size || TILE) : TILE,
    bodyCanvas: (resolved && !resolved.hideBaseBody && resolved.canvas) ? resolved.canvas : null,
    blinkCanvas: (resolved && !resolved.hideBaseBody && resolved.blinkOverlay) ? resolved.blinkOverlay : null,
    motionCanvas: (resolved && resolved.motionOverlay && resolved.motionOverlay.canvas) ? resolved.motionOverlay.canvas : null,
    motionSize: (resolved && resolved.motionOverlay && resolved.motionOverlay.size) || TILE,
    hideBaseBody: Boolean(resolved && resolved.hideBaseBody),
    wfTint: null,
    wearBack: wearSlots.BACK || null,
    wearBody: wearSlots.BODY || null,
    wearFace: wearSlots.FACE || null,
    wearHat: wearSlots.HAT || null,
    holdSp: holdSp || null,
    mountSp: mountSp || null
  };
}

export function capturePeerVisualSnapshot(peer, fallbackPayload = null) {
  const src = peer || fallbackPayload || {};
  const sx = Number.isFinite(Number(src.x)) ? Number(src.x) : 0;
  const sy = Number.isFinite(Number(src.y)) ? Number(src.y) : 0;
  const bodySp = src.bodyId ? getSpriteById(src.bodyId) : null;
  const resolved = (peer && (bodySp || peer.motionId)) ? resolvePeerBodyPose(bodySp, peer) : null;
  const wearMap = src.wear || {};
  const pColor = src.color || '#7be098';
  const rgb = hexToRgb(pColor);
  const wfTint = rgb ? `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.42)` : 'rgba(123, 224, 152, 0.42)';
  return {
    wx: sx + TILE * 0.5,
    wy: sy + TILE,
    facing: src.facing < 0 ? -1 : 1,
    areaName: String(src.areaName || '').slice(0, 48),
    name: String(src.name || 'PLAYER').slice(0, 20),
    color: pColor,
    drawDim: resolved ? (resolved.size || TILE) : (bodySp ? (bodySp.size || TILE) : TILE),
    bodyCanvas: (resolved && !resolved.hideBaseBody && resolved.canvas)
      ? resolved.canvas
      : ((bodySp && bodySp._canvases && bodySp._canvases[0]) ? bodySp._canvases[0] : null),
    blinkCanvas: (resolved && !resolved.hideBaseBody && resolved.blinkOverlay) ? resolved.blinkOverlay : null,
    motionCanvas: (resolved && resolved.motionOverlay && resolved.motionOverlay.canvas) ? resolved.motionOverlay.canvas : null,
    motionSize: (resolved && resolved.motionOverlay && resolved.motionOverlay.size) || TILE,
    hideBaseBody: Boolean(resolved && resolved.hideBaseBody),
    wfTint,
    wearBack: wearMap.BACK ? getSpriteById(wearMap.BACK) : null,
    wearBody: wearMap.BODY ? getSpriteById(wearMap.BODY) : null,
    wearFace: wearMap.FACE ? getSpriteById(wearMap.FACE) : null,
    wearHat: wearMap.HAT ? getSpriteById(wearMap.HAT) : null,
    holdSp: src.holdId ? getSpriteById(src.holdId) : null,
    mountSp: src.mountId ? getSpriteById(src.mountId) : null
  };
}

export function renderCharacterPortraitToCanvas(targetCanvas, opts = null) {
  if (!targetCanvas) return false;
  const ctx = targetCanvas.getContext('2d');
  if (!ctx) return false;
  const w = targetCanvas.width || 58;
  const h = targetCanvas.height || 58;
  ctx.clearRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = false;

  const o = opts || {};
  let bodySp = null;
  let wearBack = null;
  let wearBody = null;
  let wearFace = null;
  let wearHat = null;
  let holdSp = null;
  let wfTint = null;

  if (o.peer) {
    const p = o.peer;
    bodySp = p.bodyId ? getSpriteById(p.bodyId) : null;
    const wm = p.wear || {};
    wearBack = wm.BACK ? getSpriteById(wm.BACK) : null;
    wearBody = wm.BODY ? getSpriteById(wm.BODY) : null;
    wearFace = wm.FACE ? getSpriteById(wm.FACE) : null;
    wearHat = wm.HAT ? getSpriteById(wm.HAT) : null;
    holdSp = p.holdId ? getSpriteById(p.holdId) : null;
    const rgb = hexToRgb(p.color || o.color || '#7be098');
    wfTint = rgb ? `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.48)` : 'rgba(123, 224, 152, 0.48)';
  } else if (o.isSelf) {
    bodySp = state.equippedBodyId ? getSpriteById(state.equippedBodyId) : null;
    const ws = getEquippedWearableSprites();
    wearBack = ws.BACK || null;
    wearBody = ws.BODY || null;
    wearFace = ws.FACE || null;
    wearHat = ws.HAT || null;
    holdSp = state.equippedHoldableId ? getSpriteById(state.equippedHoldableId) : null;
    if (o.color) {
      const rgb = hexToRgb(o.color);
      if (rgb) wfTint = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.42)`;
    }
  } else {
    const rgb = hexToRgb(o.color || '#f28c38');
    wfTint = rgb ? `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.44)` : 'rgba(242, 140, 56, 0.44)';
  }

  let bodyCanvas = null;
  let drawDim = TILE;
  if (bodySp) {
    const sc = bodySp._stateCanvases;
    if (sc && sc.STAND && sc.STAND.length && sc.STAND[0]) {
      bodyCanvas = sc.STAND[0];
    } else if (bodySp._canvases && bodySp._canvases[0]) {
      bodyCanvas = bodySp._canvases[0];
    }
    drawDim = bodySp.size || TILE;
  }

  const pad = Math.max(4, Math.round(h * 0.1));
  const scale = Math.max(1, Math.floor(Math.min((w - pad * 2) / drawDim, (h - pad * 2) / drawDim)));
  const footCx = Math.round(w * 0.5);
  const footY = Math.round(h - Math.max(3, Math.floor((h - drawDim * scale) * 0.42)));

  ctx.save();
  ctx.translate(footCx, footY);
  ctx.scale(scale, scale);

  if (wearBack && wearBack.type === 'WEARABLE' && wearBack._canvases && wearBack._canvases[0]) {
    drawAnimatedWearableSlot(ctx, 'BACK', wearBack, drawDim, 1, null, false);
  }
  if (bodyCanvas) {
    ctx.drawImage(bodyCanvas, -drawDim * 0.5, -drawDim, drawDim, drawDim);
  } else {
    ctx.save();
    ctx.translate(-TILE * 0.5, -TILE);
    drawDefaultWireframe(ctx, TILE, TILE, 1, false, wfTint, false, { pose: 'STAND', step: 0 });
    ctx.restore();
  }
  if (wearBody && wearBody.type === 'WEARABLE' && wearBody._canvases && wearBody._canvases[0]) {
    drawAnimatedWearableSlot(ctx, 'BODY', wearBody, drawDim, 1, null, false);
  }
  if (wearFace && wearFace.type === 'WEARABLE' && wearFace._canvases && wearFace._canvases[0]) {
    drawAnimatedWearableSlot(ctx, 'FACE', wearFace, drawDim, 1, null, false);
  }
  if (wearHat && wearHat.type === 'WEARABLE' && wearHat._canvases && wearHat._canvases[0]) {
    drawAnimatedWearableSlot(ctx, 'HAT', wearHat, drawDim, 1, null, false);
  }
  if (holdSp && holdSp._canvases && holdSp._canvases[0]) {
    drawAnimatedHoldable(ctx, holdSp, drawDim, 1, null, false, { isRemote: true, swingTimer: 0 });
  }
  ctx.restore();
  return true;
}

export function triggerPlayerTransition(kind = 'enter', opts = null) {
  const k = TRANSITION_DURATIONS[kind] ? kind : 'enter';
  const o = opts || {};
  const pal = defaultTransitionPalette(k, o.color || null);
  if (o.light) pal.light = o.light;
  const duration = Number.isFinite(o.duration) ? o.duration : TRANSITION_DURATIONS[k];
  worldFX.charTransition = {
    kind: k,
    startUiTime: state.uiTime,
    duration,
    holdHiddenAfter: Boolean(o.holdHiddenAfter),
    color: pal.main,
    light: pal.light,
    pal,
    sparks: createTransitionSparks(k, pal),
    pixels: k === 'logoff' ? createLogoffPixels(pal) : null,
    onComplete: typeof o.onComplete === 'function' ? o.onComplete : null
  };
  if (!o.silent) {
    SFX.playPeerTransition(k, 0.92);
  }
}

export function spawnCharDepartureGhost(kind = 'leave', snapshot = null, opts = null) {
  if (!snapshot) return null;
  const k = (kind === 'warp_out' || kind === 'logoff' || kind === 'leave') ? kind : 'leave';
  const o = opts || {};
  const pal = defaultTransitionPalette(k, o.color || snapshot.color || null);
  if (o.light) pal.light = o.light;
  const duration = Number.isFinite(o.duration) ? o.duration : TRANSITION_DURATIONS[k];
  if (!Array.isArray(worldFX.peerTransitions)) worldFX.peerTransitions = [];
  if (worldFX.peerTransitions.length >= 16) worldFX.peerTransitions.shift();
  const entry = {
    kind: k,
    startUiTime: state.uiTime,
    duration,
    wx: snapshot.wx,
    wy: snapshot.wy,
    facing: snapshot.facing < 0 ? -1 : 1,
    areaName: snapshot.areaName || '',
    name: snapshot.name || '',
    showNameplate: o.showNameplate !== false && Boolean(snapshot.name),
    color: pal.main,
    light: pal.light,
    pal,
    visual: snapshot,
    sparks: createTransitionSparks(k, pal),
    pixels: k === 'logoff' ? createLogoffPixels(pal) : null
  };
  worldFX.peerTransitions.push(entry);
  if (!o.silent) {
    const distTiles = Math.hypot(snapshot.wx - (player.x + player.w * 0.5), snapshot.wy - (player.y + player.h)) / TILE;
    if (distTiles < 40) {
      const vol = distTiles <= 14 ? 0.85 : Math.max(0.22, 0.85 - (distTiles - 14) * 0.024);
      SFX.playPeerTransition(k, vol);
    }
  }
  return entry;
}

export function triggerPeerArrivalAnim(peer, kind = 'enter', opts = null) {
  if (!peer) return;
  const k = kind === 'warp_in' ? 'warp_in' : 'enter';
  const o = opts || {};
  const now = state.uiTime;
  if (!o.force && peer.lastEnterFxAt && (now - peer.lastEnterFxAt) < 0.75 && peer.arriveAnim && peer.arriveAnim.kind === k) {
    return;
  }
  const pal = defaultTransitionPalette(k, o.color || peer.color || null);
  if (o.light) pal.light = o.light;
  peer.lastEnterFxAt = now;
  peer.arriveAnim = {
    kind: k,
    startUiTime: now,
    duration: Number.isFinite(o.duration) ? o.duration : TRANSITION_DURATIONS[k],
    color: pal.main,
    light: pal.light,
    pal,
    sparks: createTransitionSparks(k, pal),
    pixels: null
  };
  if (!o.silent) {
    const distTiles = Math.hypot((peer.x + TILE * 0.5) - (player.x + player.w * 0.5), (peer.y + TILE) - (player.y + player.h)) / TILE;
    if (distTiles < 40) {
      const vol = distTiles <= 14 ? 0.82 : Math.max(0.22, 0.82 - (distTiles - 14) * 0.024);
      SFX.playPeerTransition(k, vol);
    }
  }
}

function drawCharDepartureGhosts(world) {
  const list = worldFX.peerTransitions;
  if (!list || list.length === 0) return;
  const myArea = world ? getWorldCanonicalAreaKey(world) : '';
  const now = state.uiTime;

  for (let i = list.length - 1; i >= 0; i--) {
    const g = list[i];
    const p = (now - g.startUiTime) / Math.max(0.1, g.duration || 0.54);
    if (p >= 1) {
      list.splice(i, 1);
      continue;
    }
    if (g.areaName && myArea && g.areaName !== myArea) continue;

    const vis = g.visual;
    const drawDim = (vis && vis.drawDim) || TILE;
    const pf = g.facing < 0 ? -1 : 1;
    const pose = evalCharTransitionPose(g.kind, clamp(p, 0, 1), drawDim, pf);

    wCtx.save();
    wCtx.translate(g.wx, g.wy);
    drawCharTransitionBackdrop(wCtx, pose, drawDim, g.color, g.light);

    if (!pose.hidden && pose.alpha > 0.01 && vis) {
      wCtx.save();
      wCtx.globalAlpha *= pose.alpha;
      if (pose.centerAnchor) {
        const anchorY = -drawDim * 0.46;
        wCtx.translate(pose.offX, anchorY + pose.offY);
        if (Math.abs(pose.rot) > 0.002) wCtx.rotate(pose.rot);
        wCtx.scale(pose.scX, pose.scY);
        wCtx.translate(0, -anchorY);
      } else {
        wCtx.translate(pose.offX, pose.offY);
        if (Math.abs(pose.rot) > 0.002) {
          wCtx.translate(0, -drawDim * 0.5);
          wCtx.rotate(pose.rot);
          wCtx.translate(0, drawDim * 0.5);
        }
        wCtx.scale(pose.scX, pose.scY);
      }

      // 1. Mountable underneath ghost
      if (vis.mountSp && vis.mountSp.type === 'MOUNTABLE' && vis.mountSp._canvases && vis.mountSp._canvases[0]) {
        const mSz = getSpriteWorldDrawSize(vis.mountSp);
        wCtx.save();
        if (pf < 0) wCtx.scale(-1, 1);
        drawSpriteWithOptionalTint(wCtx, vis.mountSp._canvases[0], -mSz * 0.5, -mSz, mSz, mSz, pose.tint);
        wCtx.restore();
        wCtx.translate(0, -Math.round(mSz * 0.26));
      }

      // 2. BACK wearable
      if (vis.wearBack && vis.wearBack.type === 'WEARABLE' && vis.wearBack._canvases && vis.wearBack._canvases[0]) {
        drawAnimatedWearableSlot(wCtx, 'BACK', vis.wearBack, drawDim, pf, null, false);
      }

      // 3. Body or Wireframe
      if (!vis.hideBaseBody) {
        if (vis.bodyCanvas) {
          wCtx.save();
          if (pf < 0) wCtx.scale(-1, 1);
          drawSpriteWithOptionalTint(wCtx, vis.bodyCanvas, -drawDim * 0.5, -drawDim, drawDim, drawDim, pose.tint);
          if (vis.blinkCanvas) {
            drawSpriteWithOptionalTint(wCtx, vis.blinkCanvas, -drawDim * 0.5, -drawDim, drawDim, drawDim, pose.tint);
          }
          wCtx.restore();
        } else {
          wCtx.save();
          wCtx.translate(-TILE * 0.5, -TILE);
          drawDefaultWireframe(wCtx, TILE, TILE, pf, g.kind === 'logoff', pose.tint || vis.wfTint, false, { pose: 'STAND', step: 0 });
          wCtx.restore();
        }
      }

      // 4. Overlay motion
      if (vis.motionCanvas) {
        const mDim = vis.motionSize || drawDim;
        wCtx.save();
        if (pf < 0) wCtx.scale(-1, 1);
        drawSpriteWithOptionalTint(wCtx, vis.motionCanvas, -mDim * 0.5, -mDim, mDim, mDim, pose.tint);
        wCtx.restore();
      }

      // 5. Front wearables + holdable
      if (vis.wearBody && vis.wearBody.type === 'WEARABLE' && vis.wearBody._canvases && vis.wearBody._canvases[0]) {
        drawAnimatedWearableSlot(wCtx, 'BODY', vis.wearBody, drawDim, pf, null, false);
      }
      if (vis.wearFace && vis.wearFace.type === 'WEARABLE' && vis.wearFace._canvases && vis.wearFace._canvases[0]) {
        drawAnimatedWearableSlot(wCtx, 'FACE', vis.wearFace, drawDim, pf, null, false);
      }
      if (vis.wearHat && vis.wearHat.type === 'WEARABLE' && vis.wearHat._canvases && vis.wearHat._canvases[0]) {
        drawAnimatedWearableSlot(wCtx, 'HAT', vis.wearHat, drawDim, pf, null, false);
      }
      if (vis.holdSp && vis.holdSp._canvases && vis.holdSp._canvases[0]) {
        drawAnimatedHoldable(wCtx, vis.holdSp, drawDim, pf, null, false, { isRemote: true, swingTimer: 0 });
      }

      wCtx.restore();
    }

    drawCharTransitionForeground(wCtx, g, pose, clamp(p, 0, 1), drawDim);
    wCtx.restore();
  }
}

/* Shared character equip/unequip transform evaluator (keeps player sprite & stage drop-shadow in lockstep) */
function evalCharEquipTransform() {
  const res = {
    scaleX: player.scaleX,
    scaleY: player.scaleY,
    liftY: 0,
    tilt: 0,
    alpha: 1,
    tint: null,
    equipBlink: false,
    showPrevBody: false,
    prevBodyAlpha: 0,
    prevBodyLiftY: 0,
    prevBodyTilt: 0,
    prevBodyScaleX: 1,
    prevBodyScaleY: 1,
    prevBodyTint: null,
    gearLiftY: 0,
    gearScaleX: player.scaleX,
    gearScaleY: player.scaleY,
    gearTilt: 0,
    ba: null,
    animProg: 1
  };

  const now = state.uiTime;
  const f = player.facing < 0 ? -1 : 1;

  // 1. Full Body / Motion transformation choreography
  const ba = worldFX.bodyAnim;
  if (ba) {
    const p = clamp((now - ba.startUiTime) / ba.duration, 0, 1);
    if (p < 1) {
      res.ba = ba;
      res.animProg = p;

      if (ba.kind === 'swap' && ba.prev) {
        // Expressive spin-tuck hop swap (Phase 1: nimble tuck-hop 0..0.34; Phase 2: elastic bloom & land 0.34..1)
        if (p < 0.34) {
          const q = p / 0.34;
          const tuck = Math.cos(q * Math.PI * 0.5);
          res.showPrevBody = true;
          res.prevBodyScaleX = Math.max(0.08, tuck);
          res.prevBodyScaleY = 1 + Math.sin(q * Math.PI) * 0.16;
          res.prevBodyLiftY = -Math.sin(q * Math.PI * 0.5) * 5.6;
          res.prevBodyTilt = -f * Math.sin(q * Math.PI * 0.5) * 0.16;
          res.prevBodyAlpha = 1;
          res.prevBodyTint = q > 0.25 ? `rgba(255, 234, 188, ${clamp((q - 0.25) * 1.05, 0, 0.72)})` : null;
          res.alpha = 0;
          // Wearables & holdables stay smoothly riding the hop instead of blinking out!
          res.gearLiftY = res.prevBodyLiftY;
          res.gearTilt = res.prevBodyTilt * 0.7;
          res.gearScaleX = player.scaleX * (0.86 + tuck * 0.14);
          res.gearScaleY = player.scaleY * res.prevBodyScaleY;
        } else {
          const q = (p - 0.34) / 0.66;
          const back = easeOutBackVal(q, 1.75);
          const hop = Math.sin(Math.min(1, q * 1.18) * Math.PI);
          const landSquash = q > 0.58 ? Math.sin(((q - 0.58) / 0.42) * Math.PI) : 0;
          res.scaleX *= clamp(Math.max(0.14, back) + landSquash * 0.12, 0.14, 1.32);
          res.scaleY *= clamp(1 + hop * 0.16 - landSquash * 0.11, 0.76, 1.32);
          res.liftY = -Math.pow(1 - q, 1.65) * 6.4 - hop * 1.4;
          res.tilt = f * Math.pow(1 - q, 2) * 0.14 - f * landSquash * 0.03;
          if (q < 0.52) {
            res.tint = `rgba(255, 232, 184, ${Math.pow(1 - q / 0.52, 2) * 0.68})`;
          }
          res.gearLiftY = res.liftY;
          res.gearTilt = res.tilt;
          res.gearScaleX = res.scaleX;
          res.gearScaleY = res.scaleY;
        }
      } else if (ba.kind === 'equip') {
        // Anticipation crouch-charge (0..0.26), then joyful spring hop & elastic settle (0.26..1)
        if (p < 0.26 && ba.prev) {
          const q = p / 0.26;
          const ease = q * q;
          res.showPrevBody = true;
          res.prevBodyScaleX = 1 + ease * 0.24;
          res.prevBodyScaleY = 1 - ease * 0.26;
          res.prevBodyLiftY = 0;
          res.prevBodyTilt = f * ease * 0.06;
          res.prevBodyAlpha = 1 - ease * 0.18;
          res.prevBodyTint = `rgba(255, 224, 158, ${0.18 + ease * 0.62})`;
          res.alpha = 0;
          res.equipBlink = q > 0.35;
          res.gearLiftY = ease * 1.6;
          res.gearScaleX = player.scaleX * res.prevBodyScaleX;
          res.gearScaleY = player.scaleY * res.prevBodyScaleY;
          res.gearTilt = res.prevBodyTilt;
        } else {
          const q = ba.prev ? (p - 0.26) / 0.74 : p;
          const back = easeOutBackVal(q, 1.85);
          const hop = Math.sin(Math.min(1, q * 1.25) * Math.PI);
          const landSquash = q > 0.60 ? Math.sin(((q - 0.60) / 0.40) * Math.PI) : 0;
          res.scaleX *= clamp(0.72 + back * 0.28 - hop * 0.10 + landSquash * 0.15, 0.58, 1.32);
          res.scaleY *= clamp(1.18 - back * 0.18 + hop * 0.16 - landSquash * 0.14, 0.72, 1.34);
          res.liftY = -hop * (ba.isMotion ? 4.2 : 7.4);
          res.tilt = -f * Math.sin(q * Math.PI * 1.5) * 0.085 * (1 - q);
          if (q < 0.58) {
            res.tint = `rgba(255, 236, 190, ${Math.pow(1 - q / 0.58, 2) * 0.74})`;
          }
          res.gearLiftY = res.liftY;
          res.gearTilt = res.tilt;
          res.gearScaleX = res.scaleX;
          res.gearScaleY = res.scaleY;
        }
      } else if (ba.kind === 'unequip') {
        // Outgoing Body lifts gently upward like shedding a costume while wireframe blooms smoothly inside
        if (p < 0.46 && ba.prev) {
          const q = p / 0.46;
          const ease = 1 - Math.pow(1 - q, 2.2);
          res.showPrevBody = true;
          res.prevBodyScaleX = 1 - ease * 0.22;
          res.prevBodyScaleY = 1 + ease * 0.18;
          res.prevBodyLiftY = -ease * 8.4;
          res.prevBodyTilt = -f * ease * 0.11;
          res.prevBodyAlpha = Math.pow(1 - q, 1.35);
          res.prevBodyTint = `rgba(182, 218, 250, ${0.20 + q * 0.64})`;
          res.alpha = clamp(0.18 + q * 0.68, 0, 0.86);
          res.scaleX *= 0.86 + q * 0.14;
          res.scaleY *= 1.12 - q * 0.12;
          res.liftY = -Math.sin(q * Math.PI) * 2.2;
          res.gearLiftY = res.liftY;
          res.gearScaleX = res.scaleX;
          res.gearScaleY = res.scaleY;
        } else {
          const q = ba.prev ? (p - 0.46) / 0.54 : p;
          const pop = Math.sin(q * Math.PI);
          res.alpha = 0.86 + q * 0.14;
          res.scaleX *= 1 + pop * 0.11;
          res.scaleY *= 1 - pop * 0.09;
          res.tilt = f * Math.sin(q * Math.PI * 2) * 0.045 * (1 - q);
          res.equipBlink = q > 0.22 && q < 0.58;
          res.gearScaleX = res.scaleX;
          res.gearScaleY = res.scaleY;
          res.gearTilt = res.tilt;
        }
      }
      return res;
    }
  }

  // 2. Expressive slot-specific character posture reaction when equipping/unequipping gear
  const cr = worldFX.charReact;
  if (cr) {
    const p = clamp((now - cr.startUiTime) / cr.duration, 0, 1);
    if (p < 1) {
      const sk = cr.slot;
      const isUn = cr.kind === 'unequip';
      const rf = cr.facing < 0 ? -1 : 1;

      if (sk === 'HAT') {
        if (isUn) {
          // Brisk head flick
          const flick = Math.sin(p * Math.PI * 1.5) * (1 - p);
          res.tilt += -rf * flick * 0.11;
          res.liftY += -Math.sin(p * Math.PI) * 1.4;
          res.scaleX *= 1 - Math.sin(p * Math.PI) * 0.05;
          res.scaleY *= 1 + Math.sin(p * Math.PI) * 0.06;
        } else {
          // Anticipation lift -> proud micro-nod & settle squash as hat touches down
          const land = p > 0.28 ? Math.sin(((p - 0.28) / 0.72) * Math.PI) : 0;
          const pre = p <= 0.28 ? Math.sin((p / 0.28) * Math.PI) : 0;
          res.liftY += -pre * 1.8;
          res.scaleX *= 1 - pre * 0.06 + land * 0.11;
          res.scaleY *= 1 + pre * 0.07 - land * 0.10;
          res.tilt += rf * (pre * -0.05 + land * 0.065);
          res.equipBlink = p > 0.30 && p < 0.58;
        }
      } else if (sk === 'FACE') {
        const nod = Math.sin(p * Math.PI) * (1 - p * 0.35);
        res.tilt += (isUn ? -rf : rf) * nod * 0.085;
        res.scaleX *= 1 + nod * (isUn ? 0.05 : -0.04);
        res.scaleY *= 1 + nod * (isUn ? -0.04 : 0.05);
        if (!isUn && p > 0.26 && p < 0.56) res.equipBlink = true;
      } else if (sk === 'BODY') {
        if (isUn) {
          // Playful shoulder-shrug wiggle
          res.tilt += rf * Math.sin(p * Math.PI * 3) * 0.085 * (1 - p);
          res.scaleX *= 1 + Math.sin(p * Math.PI) * 0.09;
          res.scaleY *= 1 - Math.sin(p * Math.PI) * 0.07;
        } else {
          // Snappy chest-puff micro-hop
          const hop = Math.sin(p * Math.PI);
          const settle = p > 0.52 ? Math.sin(((p - 0.52) / 0.48) * Math.PI) : 0;
          res.liftY += -hop * 2.5;
          res.scaleX *= 1 - hop * 0.10 + settle * 0.12;
          res.scaleY *= 1 + hop * 0.12 - settle * 0.10;
        }
      } else if (sk === 'BACK') {
        // Heroic lean-in then proud cape/wings unfurl
        const arc = Math.sin(p * Math.PI);
        res.liftY += isUn ? -arc * 1.0 : -arc * 2.1;
        res.tilt += (isUn ? -rf : rf) * Math.sin(p * Math.PI * 1.35) * 0.095 * (1 - p * 0.35);
        res.scaleX *= 1 + (isUn ? 0.06 : -0.07) * arc;
        res.scaleY *= 1 + (isUn ? -0.05 : 0.09) * arc;
      } else if (sk === 'HOLD') {
        if (isUn) {
          // Relaxed holster settle
          const tuck = Math.sin(p * Math.PI);
          res.tilt += -rf * tuck * 0.065;
          res.scaleX *= 1 + tuck * 0.07;
          res.scaleY *= 1 - tuck * 0.06;
        } else {
          // Ready-stance draw lean + snappy hop
          const surge = Math.sin(Math.min(1, p * 1.35) * Math.PI);
          res.liftY += -surge * 1.8;
          res.tilt += rf * Math.sin(p * Math.PI * 1.3) * 0.11 * (1 - p * 0.35);
          res.scaleX *= 1 - surge * 0.07 + (p > 0.55 ? Math.sin(((p - 0.55) / 0.45) * Math.PI) * 0.08 : 0);
          res.scaleY *= 1 + surge * 0.09 - (p > 0.55 ? Math.sin(((p - 0.55) / 0.45) * Math.PI) * 0.07 : 0);
        }
      } else if (sk === 'COMPANION') {
        const hop = Math.sin(p * Math.PI);
        res.liftY += isUn ? -hop * 1.0 : -hop * 2.4;
        res.tilt += -rf * hop * 0.075;
        res.scaleX *= 1 - hop * 0.06;
        res.scaleY *= 1 + hop * 0.07;
      } else if (sk === 'MOUNT') {
        if (isUn) {
          const hop = Math.sin(p * Math.PI);
          res.scaleX *= 1 - hop * 0.12;
          res.scaleY *= 1 + hop * 0.14;
        } else {
          // Leap into saddle + cozy compression on landing
          const land = p > 0.32 ? Math.sin(((p - 0.32) / 0.68) * Math.PI) : 0;
          const jump = p <= 0.32 ? Math.sin((p / 0.32) * Math.PI) : 0;
          res.liftY += -jump * 4.5;
          res.scaleX *= 1 - jump * 0.09 + land * 0.15;
          res.scaleY *= 1 + jump * 0.11 - land * 0.14;
        }
      }
      res.gearLiftY = res.liftY;
      res.gearTilt = res.tilt;
      res.gearScaleX = res.scaleX;
      res.gearScaleY = res.scaleY;
    }
  }

  return res;
}

function getWearableBaseOffsetY(slotKey, drawDim, spSize) {
  if (slotKey === 'HAT') return -(drawDim + spSize * 0.25);
  if (slotKey === 'FACE') return -Math.round(drawDim * 0.96);
  return -spSize;
}

function drawAnimatedWearableSlot(ctx, slotKey, wSp, drawDim, facing, anim, allowTint = true) {
  if (!wSp || !wSp._canvases || !wSp._canvases[0]) return;
  const wIdx = Math.floor(state.uiTime * (wSp.fps || 6)) % wSp._canvases.length;
  const src = wSp._canvases[wIdx];
  const sz = wSp.size || TILE;
  const wyOff = getWearableBaseOffsetY(slotKey, drawDim, sz);

  ctx.save();
  if (facing < 0) ctx.scale(-1, 1);

  if (anim && (anim.kind === 'equip' || anim.kind === 'swap')) {
    const p = clamp((state.uiTime - anim.startUiTime) / anim.duration, 0, 1);
    const delay = anim.kind === 'swap' ? 0.14 : 0;
    const q = clamp((p - delay) / Math.max(0.1, 1 - delay), 0, 1);
    if (q <= 0.001) {
      ctx.restore();
      return;
    }
    const back = easeOutBackVal(q, 1.75);
    const cx = 0;
    const cy = wyOff + sz * 0.5;
    let dx = 0;
    let dy = 0;
    let rot = 0;
    let scX = 1;
    let scY = 1;
    let alpha = clamp(q * 3.8, 0, 1);
    let tint = null;

    if (slotKey === 'HAT') {
      // Drops in from above with jaunty angle, then squashes snugly onto head!
      const drop = 1 - Math.min(1, q / 0.58);
      const landP = q > 0.48 ? clamp((q - 0.48) / 0.52, 0, 1) : 0;
      const squash = Math.sin(landP * Math.PI);
      dy = -drop * drop * 14.5 + squash * 1.4;
      dx = -drop * 2.5;
      rot = -drop * 0.34 + Math.sin(landP * Math.PI * 1.3) * 0.09 * (1 - landP);
      scX = clamp(0.84 + q * 0.16 + squash * 0.22, 0.7, 1.32);
      scY = clamp(1.16 - q * 0.16 - squash * 0.20, 0.72, 1.28);
      if (q > 0.36 && q < 0.82) {
        const g = Math.sin(((q - 0.36) / 0.46) * Math.PI);
        tint = `rgba(255, 240, 198, ${(g * 0.56).toFixed(3)})`;
      }
    } else if (slotKey === 'FACE') {
      // Slides smoothly into place from front with a crisp glasses/mask glint!
      const inv = 1 - back;
      dx = inv * 8.5;
      dy = -Math.max(0, 1 - q * 1.6) * 3.4;
      rot = inv * 0.18;
      scX = clamp(0.74 + back * 0.26, 0.5, 1.22);
      scY = clamp(0.82 + back * 0.18, 0.5, 1.22);
      if (q > 0.38 && q < 0.84) {
        const g = Math.sin(((q - 0.38) / 0.46) * Math.PI);
        tint = `rgba(255, 250, 224, ${(g * 0.68).toFixed(3)})`;
      }
    } else if (slotKey === 'BACK') {
      // Unfurls heroically outward from behind shoulders like a cape or wings!
      const inv = 1 - back;
      dx = -Math.max(0, 1 - q * 1.35) * 9.0 + Math.sin(q * Math.PI) * 1.2;
      dy = -Math.sin(q * Math.PI) * 2.4;
      rot = -inv * 0.36;
      scX = clamp(0.28 + back * 0.72, 0.22, 1.26);
      scY = clamp(0.76 + back * 0.24, 0.5, 1.20);
      if (q < 0.56) {
        tint = `rgba(255, 236, 192, ${(Math.pow(1 - q / 0.56, 2) * 0.52).toFixed(3)})`;
      }
    } else {
      // BODY wearable: zips & blooms snugly around torso
      const settle = Math.sin(q * Math.PI);
      dy = -(1 - Math.min(1, q * 1.6)) * 3.5;
      scX = clamp(1.30 - back * 0.30 + settle * 0.08, 0.7, 1.36);
      scY = clamp(0.68 + back * 0.32 - settle * 0.06, 0.6, 1.24);
      if (q < 0.58) {
        tint = `rgba(255, 236, 192, ${(Math.pow(1 - q / 0.58, 2) * 0.58).toFixed(3)})`;
      }
    }

    ctx.globalAlpha *= alpha;
    ctx.translate(cx + dx, cy + dy);
    if (Math.abs(rot) > 0.002) ctx.rotate(rot);
    ctx.scale(scX, scY);
    if (allowTint && tint) {
      drawSpriteWithOptionalTint(ctx, src, -sz * 0.5, -sz * 0.5, sz, sz, tint);
    } else {
      ctx.drawImage(src, -sz * 0.5, -sz * 0.5, sz, sz);
    }
  } else {
    ctx.drawImage(src, -sz * 0.5, wyOff, sz, sz);
  }
  ctx.restore();
}

function drawOutgoingGearVisual(ctx, ga, drawDim, facing) {
  if (!ga || !ga.prev || !ga.prev.canvas) return;
  if (ga.kind !== 'unequip' && ga.kind !== 'swap') return;
  const p = clamp((state.uiTime - ga.startUiTime) / ga.duration, 0, 1);
  // During swap, outgoing completes cleanly in the first ~55% while incoming takes over
  const outSpan = ga.kind === 'swap' ? 0.56 : 1.0;
  if (p >= outSpan) return;
  const q = clamp(p / outSpan, 0, 1);
  const ease = 1 - Math.pow(1 - q, 2.2);
  const fade = Math.pow(1 - q, 1.35);
  if (fade <= 0.01) return;

  const pv = ga.prev;
  const sz = pv.size || TILE;
  const sk = ga.slot;

  ctx.save();
  if (facing < 0) ctx.scale(-1, 1);
  ctx.globalAlpha *= fade;

  if (sk === 'HOLD') {
    // Flip-up & tidy holster tuck back toward the hip/pocket
    const baseX = drawDim * 0.34;
    const baseY = -drawDim * 0.42;
    const dx = -drawDim * 0.30 * ease;
    const dy = -Math.sin(q * Math.PI) * 5.2 + q * q * 6.8;
    const rot = -1.25 * ease;
    const sc = clamp(1 - ease * 0.68, 0.22, 1.1);
    const tint = `rgba(186, 220, 252, ${(0.14 + q * 0.52).toFixed(3)})`;
    ctx.translate(baseX + dx, baseY + dy);
    ctx.rotate(rot);
    ctx.scale(sc, sc);
    drawSpriteWithOptionalTint(ctx, pv.canvas, -sz * 0.35, -sz * 0.65, sz, sz, tint);
    ctx.restore();
    return;
  }

  const wyOff = getWearableBaseOffsetY(sk, drawDim, sz);
  const cy = wyOff + sz * 0.5;
  let dx = 0;
  let dy = 0;
  let rot = 0;
  let scX = 1;
  let scY = 1;
  const tint = `rgba(186, 220, 252, ${(0.16 + q * 0.54).toFixed(3)})`;

  if (sk === 'HAT') {
    // Playful parabolic pop-off toss upward & slightly back
    dx = -ease * 6.5;
    dy = -Math.sin(q * Math.PI * 0.72) * 11.5 - ease * 4.5;
    rot = -ease * 0.62;
    scX = 1 - ease * 0.28;
    scY = 1 - ease * 0.22;
  } else if (sk === 'FACE') {
    dx = ease * 9.0;
    dy = -ease * 5.5;
    rot = ease * 0.28;
    scX = 1 - ease * 0.26;
    scY = 1 - ease * 0.26;
  } else if (sk === 'BACK') {
    dx = -ease * 12.0;
    dy = -ease * 6.0;
    rot = -ease * 0.42;
    scX = 1 - ease * 0.38;
    scY = 1 - ease * 0.16;
  } else {
    // BODY wearable lifts & puffs outward cleanly
    dy = -ease * 7.2;
    scX = 1 + ease * 0.26;
    scY = 1 - ease * 0.16;
  }

  ctx.translate(dx, cy + dy);
  if (Math.abs(rot) > 0.002) ctx.rotate(rot);
  ctx.scale(scX, scY);
  drawSpriteWithOptionalTint(ctx, pv.canvas, -sz * 0.5, -sz * 0.5, sz, sz, tint);
  ctx.restore();
}

function isMountTileOccupied(world, tx, ty) {
  if (runtime.mount && runtime.mount.tx === tx && runtime.mount.ty === ty) return true;
  if (!runtime.remotePeers || runtime.remotePeers.size === 0) return false;
  const myArea = getWorldCanonicalAreaKey(world);
  for (const peer of runtime.remotePeers.values()) {
    if (peer && !peer.dead && peer.areaName === myArea && peer.mountId && peer.mountTx === tx && peer.mountTy === ty) {
      return true;
    }
  }
  return false;
}

function drawAnimatedHoldable(ctx, holdSp, drawDim, facing, anim, allowTint = true, opts = null) {
  if (!holdSp || !holdSp._canvases || !holdSp._canvases[0]) return;
  const hIdx = Math.floor(state.uiTime * (holdSp.fps || 6)) % holdSp._canvases.length;
  const src = holdSp._canvases[hIdx];
  const sz = holdSp.size || TILE;
  const isRemote = Boolean(opts && opts.isRemote);
  const swingT = isRemote ? (Number(opts.swingTimer) || 0) : runtime.holdSwingTimer;
  const swing = swingT > 0 ? Math.sin((swingT / 0.22) * Math.PI) * 0.85 : 0;

  let drawX = drawDim * 0.34;
  let drawY = -drawDim * 0.42;
  let extraDx = 0;
  let extraDy = 0;
  let extraRot = 0;
  let scX = 1;
  let scY = 1;
  let alpha = 1;
  let tint = null;
  let smearEcho = null;

  if (anim && (anim.kind === 'equip' || anim.kind === 'swap')) {
    const p = clamp((state.uiTime - anim.startUiTime) / anim.duration, 0, 1);
    const delay = anim.kind === 'swap' ? 0.14 : 0;
    const q = clamp((p - delay) / Math.max(0.1, 1 - delay), 0, 1);
    if (q <= 0.001) return;
    const back = easeOutBackVal(q, 1.85);
    const inv = 1 - back;
    // Whip-out flourish arc from hip/pocket into hand!
    extraDx = -Math.max(0, 1 - q * 1.45) * (drawDim * 0.28) + Math.sin(q * Math.PI) * 2.2;
    extraDy = (1 - Math.min(1, q * 1.55)) * 5.8 - Math.sin(q * Math.PI) * 3.4;
    extraRot = -inv * 1.38;
    scX = clamp(0.42 + back * 0.58, 0.3, 1.24);
    scY = clamp(0.46 + back * 0.54, 0.3, 1.24);
    alpha = clamp(q * 4.0, 0, 1);
    if (q > 0.36 && q < 0.78) {
      const g = Math.sin(((q - 0.36) / 0.42) * Math.PI);
      tint = `rgba(255, 244, 206, ${(g * 0.64).toFixed(3)})`;
    }
    if (allowTint && q > 0.10 && q < 0.52) {
      const eq = Math.max(0, q - 0.09);
      const eBack = easeOutBackVal(eq, 1.85);
      smearEcho = {
        dx: -Math.max(0, 1 - eq * 1.45) * (drawDim * 0.28) + Math.sin(eq * Math.PI) * 2.2,
        dy: (1 - Math.min(1, eq * 1.55)) * 5.8 - Math.sin(eq * Math.PI) * 3.4,
        rot: -(1 - eBack) * 1.38,
        sc: clamp(0.42 + eBack * 0.58, 0.3, 1.15),
        alpha: Math.sin(((q - 0.10) / 0.42) * Math.PI) * 0.34
      };
    }
  }

  ctx.save();
  const isAim = !isRemote && holdSp.subType === 'AIMABLE' && state.mode === 'PLAY' && pointer.inWorld;
  let baseRot = swing;
  let ox = -sz * 0.35;
  let oy = -sz * 0.65;
  if (isAim) {
    const wp = screenToWorld(pointer.screenX, pointer.screenY);
    const aimX = wp.wx - (player.x + player.w * 0.5);
    const aimY = wp.wy - (player.y + player.h * 0.5);
    const aimFlip = aimX < 0 ? -1 : 1;
    const localAng = Math.atan2(aimY, Math.abs(aimX));
    if (aimFlip < 0) ctx.scale(-1, 1);
    baseRot = localAng - swing * 0.35;
    oy = -sz * 0.5;
  } else {
    if (facing < 0) ctx.scale(-1, 1);
  }

  if (smearEcho && smearEcho.alpha > 0.02) {
    ctx.save();
    ctx.globalAlpha *= smearEcho.alpha;
    ctx.translate(drawX + smearEcho.dx, drawY + smearEcho.dy);
    ctx.rotate(baseRot + smearEcho.rot);
    ctx.scale(smearEcho.sc, smearEcho.sc);
    drawSpriteWithOptionalTint(ctx, src, ox, oy, sz, sz, 'rgba(255, 240, 198, 0.62)');
    ctx.restore();
  }

  ctx.globalAlpha *= alpha;
  ctx.translate(drawX + extraDx, drawY + extraDy);
  if (Math.abs(baseRot + extraRot) > 0.002) ctx.rotate(baseRot + extraRot);
  ctx.scale(scX, scY);
  if (allowTint && tint) {
    drawSpriteWithOptionalTint(ctx, src, ox, oy, sz, sz, tint);
  } else {
    ctx.drawImage(src, ox, oy, sz, sz);
  }
  ctx.restore();
}

function drawGearAnimSparks(ctx, ga, drawDim, facing) {
  if (!ga || !ga.sparks || ga.sparks.length === 0) return;
  if (ga.slot === 'COMPANION') return; // Drawn directly at companion world position
  const p = clamp((state.uiTime - ga.startUiTime) / ga.duration, 0, 1);
  if (p >= 1) return;

  const f = facing < 0 ? -1 : 1;
  let ox = 0;
  let oy = -drawDim * 0.52;
  if (ga.slot === 'HAT') {
    oy = -(drawDim + 2);
  } else if (ga.slot === 'FACE') {
    ox = f * (drawDim * 0.24);
    oy = -drawDim * 0.78;
  } else if (ga.slot === 'BACK') {
    ox = -f * (drawDim * 0.30);
    oy = -drawDim * 0.52;
  } else if (ga.slot === 'HOLD') {
    ox = f * (drawDim * 0.44);
    oy = -drawDim * 0.48;
  } else if (ga.slot === 'MOUNT') {
    oy = -3;
  }

  const startDelay = (ga.kind === 'equip' && ga.slot === 'HAT') ? 0.24 : (ga.kind === 'swap' ? 0.14 : 0.02);
  ctx.save();
  for (let i = 0; i < ga.sparks.length; i++) {
    const spk = ga.sparks[i];
    const spP = clamp((p - startDelay - (spk.delay || 0)) / Math.max(0.18, 1 - startDelay - (spk.delay || 0)), 0, 1);
    if (spP <= 0 || spP >= 1) continue;
    const ease = 1 - Math.pow(1 - spP, 3);
    const fade = (1 - spP) * (1 - spP);
    const dirX = Math.cos(spk.ang) * (ga.slot === 'BACK' || ga.slot === 'HOLD' || ga.slot === 'FACE' ? f : 1);
    const dirY = Math.sin(spk.ang);
    const mx = ox + dirX * spk.dist * ease;
    const my = oy + dirY * spk.dist * 0.72 * ease + spk.rise * ease;
    ctx.globalAlpha = fade * 0.96;
    drawPixelSparkle(ctx, mx, my, spk.size * (1 - spP * 0.28), spk.color, spk.shape);
  }
  ctx.restore();
}

/* Reusable 80x80 logical-pixel scratch buffers for backdrop-masked character drop-shadow */
const CHAR_SHADOW_BOX = 80;
const CHAR_SHADOW_OFF_X = 3;
const CHAR_SHADOW_OFF_Y = 2;
const charShadowCanvas = document.createElement('canvas');
charShadowCanvas.width = CHAR_SHADOW_BOX;
charShadowCanvas.height = CHAR_SHADOW_BOX;
const charShadowCtx = charShadowCanvas.getContext('2d');
charShadowCtx.imageSmoothingEnabled = false;

const charShadowMaskCanvas = document.createElement('canvas');
charShadowMaskCanvas.width = CHAR_SHADOW_BOX;
charShadowMaskCanvas.height = CHAR_SHADOW_BOX;
const charShadowMaskCtx = charShadowMaskCanvas.getContext('2d');
charShadowMaskCtx.imageSmoothingEnabled = false;

/* Reusable viewport-sized logical-pixel buffers for unified stage object shadows on BACK tiles */
const objShadowCanvas = document.createElement('canvas');
objShadowCanvas.width = 512;
objShadowCanvas.height = 320;
const objShadowCtx = objShadowCanvas.getContext('2d');
objShadowCtx.imageSmoothingEnabled = false;

const objShadowMaskCanvas = document.createElement('canvas');
objShadowMaskCanvas.width = 512;
objShadowMaskCanvas.height = 320;
const objShadowMaskCtx = objShadowMaskCanvas.getContext('2d');
objShadowMaskCtx.imageSmoothingEnabled = false;

function ensureObjShadowBufferSize(reqW, reqH) {
  const safeW = clamp(reqW, 64, 2560);
  const safeH = clamp(reqH, 64, 1600);
  if (objShadowCanvas.width < safeW || objShadowCanvas.height < safeH) {
    const nextW = Math.max(objShadowCanvas.width, Math.ceil(safeW / 64) * 64);
    const nextH = Math.max(objShadowCanvas.height, Math.ceil(safeH / 64) * 64);
    objShadowCanvas.width = nextW;
    objShadowCanvas.height = nextH;
    objShadowMaskCanvas.width = nextW;
    objShadowMaskCanvas.height = nextH;
    objShadowCtx.imageSmoothingEnabled = false;
    objShadowMaskCtx.imageSmoothingEnabled = false;
  }
  return { w: safeW, h: safeH };
}

const objShadowCache = {
  world: null,
  mode: '',
  tileVer: -1,
  bgVer: -1,
  doorsOpenCount: -1,
  vpOx: 0,
  vpOy: 0,
  vpEx: 0,
  vpEy: 0,
  ox: 0,
  oy: 0,
  w: 0,
  h: 0,
  hasCaster: false,
  hasAnimated: false,
  hasFastCaster: false,
  hadFastDynamics: false,
  bakedAtMs: 0
};

const _shadowReceivers = [];
const _shadowBgProps = [];

/* Stage drop-shadow for all world objects (main, runtime, bg props, fg) onto BACK walls */
export function drawObjectBackdropShadows(world, alpha, minTx, maxTx, minTy, maxTy, topLeft, botRight) {
  if (!world || !world.layers) return;
  const bgMap = world.layers.bg;
  if (!bgMap) return;

  // Fast O(1) check: skip entire shadow pass if zero BACK wall tiles exist in this world
  const bgIdx = getBgEffectIndex(world);
  if (!bgIdx.hasBackTiles) return;

  const vpMinX = Math.floor(topLeft.wx) - 4;
  const vpMinY = Math.floor(topLeft.wy) - 4;
  const vpMaxX = Math.ceil(botRight.wx) + 4;
  const vpMaxY = Math.ceil(botRight.wy) + 4;

  const nowMs = performance.now();
  const sameWorldAndTiles =
    objShadowCache.world === world &&
    objShadowCache.mode === state.mode &&
    objShadowCache.tileVer === worldTileCache.version &&
    objShadowCache.bgVer === bgIdx.version &&
    objShadowCache.doorsOpenCount === runtime.doorsOpen.size;
  const insideCachedBounds =
    vpMinX >= objShadowCache.vpOx &&
    vpMinY >= objShadowCache.vpOy &&
    vpMaxX <= objShadowCache.vpEx &&
    vpMaxY <= objShadowCache.vpEy;

  let hasActiveDynTrigger = false;
  if (state.mode === 'PLAY') {
    if (runtime.dynamicTriggers.size > 0) {
      for (const rec of runtime.dynamicTriggers.values()) {
        if (rec && rec.active) {
          hasActiveDynTrigger = true;
          break;
        }
      }
    }
    if (!hasActiveDynTrigger && runtime.interactMem.size > 0) {
      for (const m of runtime.interactMem.values()) {
        if (m && m.activeDynamic) {
          hasActiveDynTrigger = true;
          break;
        }
      }
    }
  }

  // Only force 60fps shadow rebakes when entities that actually moved/changed overlap visible BACK walls!
  const hasBackArea = objShadowCache.w > 0 && objShadowCache.h > 0;
  const shMinX = hasBackArea ? (objShadowCache.ox - 64) : (vpMinX - 48);
  const shMaxX = hasBackArea ? (objShadowCache.ox + objShadowCache.w + 64) : (vpMaxX + 48);
  const shMinY = hasBackArea ? (objShadowCache.oy - 64) : (vpMinY - 48);
  const shMaxY = hasBackArea ? (objShadowCache.oy + objShadowCache.h + 64) : (vpMaxY + 48);

  let hasFastExternal =
    worldFX.buildPops.size > 0 ||
    worldFX.bounceTimers.size > 0 ||
    runtime.crumbling.size > 0 ||
    runtime.flexOffsets.size > 0 ||
    hasActiveDynTrigger;

  if (!hasFastExternal && runtime.doorAnim.size > 0) {
    for (const v of runtime.doorAnim.values()) {
      if (v > 0.002 && v < 0.998) { hasFastExternal = true; break; }
    }
  }
  if (!hasFastExternal && runtime.pistons.size > 0) {
    for (const st of runtime.pistons.values()) {
      if (st && Math.abs((st.ext || 0) - (st.prevExt || 0)) > 0.0005) { hasFastExternal = true; break; }
    }
  }
  if (!hasFastExternal && hasBackArea && runtime.moving.size > 0) {
    for (const m of runtime.moving.values()) {
      if (m.x >= shMinX && m.x <= shMaxX && m.y >= shMinY && m.y <= shMaxY) { hasFastExternal = true; break; }
    }
  }
  if (!hasFastExternal && hasBackArea && runtime.deadlyMoving.size > 0) {
    for (const dm of runtime.deadlyMoving.values()) {
      if (dm.x >= shMinX && dm.x <= shMaxX && dm.y >= shMinY && dm.y <= shMaxY) { hasFastExternal = true; break; }
    }
  }
  if (!hasFastExternal && hasBackArea && runtime.living.size > 0) {
    for (const lv of runtime.living.values()) {
      if (lv.x < shMinX || lv.x > shMaxX || lv.y < shMinY || lv.y > shMaxY) continue;
      if (lv.subType === 'CHANGING' || Math.abs(lv.x - (lv.prevX ?? lv.x)) > 0.005 || Math.abs(lv.y - (lv.prevY ?? lv.y)) > 0.005) {
        hasFastExternal = true;
        break;
      }
    }
  }
  if (!hasFastExternal && hasBackArea && runtime.dynamics.size > 0) {
    for (const d of runtime.dynamics.values()) {
      if (d.exploded || d.x < shMinX || d.x > shMaxX || d.y < shMinY || d.y > shMaxY) continue;
      if (
        Math.abs(d.x - (d.prevX ?? d.x)) > 0.005 ||
        Math.abs(d.y - (d.prevY ?? d.y)) > 0.005 ||
        Math.abs((d.rot || 0) - (d.prevRot ?? (d.rot || 0))) > 0.002 ||
        Math.abs((d.scaleX || 1) - 1) > 0.004 ||
        Math.abs((d.scaleY || 1) - 1) > 0.004
      ) {
        hasFastExternal = true;
        break;
      }
    }
  }
  if (!hasFastExternal && hasBackArea && state.equippedDynamicId && !player.dead) {
    const comp = runtime.companionDyn;
    const cx = (comp && comp.id === state.equippedDynamicId && Number.isFinite(comp.x)) ? comp.x : (player.x + player.w * 0.5);
    const cy = (comp && comp.id === state.equippedDynamicId && Number.isFinite(comp.y)) ? comp.y : (player.y + player.h);
    if (cx >= shMinX && cx <= shMaxX && cy >= shMinY && cy <= shMaxY) {
      hasFastExternal = true;
    }
  }

  const hasFastDynamics = hasFastExternal || objShadowCache.hasFastCaster;

  // Force one clean final rebake the exact frame fast motion stops (e.g. ON TOUCH Dynamic finishes & resets to 0s!)
  const needsFinalResetBake = !hasFastDynamics && objShadowCache.hadFastDynamics;
  const hasSlowAmbient = objShadowCache.hasAnimated;

  if (
    sameWorldAndTiles &&
    insideCachedBounds &&
    !hasFastDynamics &&
    !needsFinalResetBake &&
    (!hasSlowAmbient || (nowMs - objShadowCache.bakedAtMs) < 33)
  ) {
    if (objShadowCache.hasCaster && objShadowCache.w > 0 && objShadowCache.h > 0) {
      wCtx.drawImage(objShadowCanvas, 0, 0, objShadowCache.w, objShadowCache.h, objShadowCache.ox, objShadowCache.oy, objShadowCache.w, objShadowCache.h);
    }
    return;
  }

  // Pass 1: Collect ONLY visible BACK + Smart-Fill receiver surfaces and compute tight world-space bounds!
  // This avoids clearing/compositing the entire viewport when zero or only a small patch of BACK walls are visible.
  const bgEntries = _frameVisReady ? _visBg : collectVisibleLayerTiles(world, 'bg', minTx, maxTx, minTy, maxTy, _visBg);
  const mainEntries = _frameVisReady ? _visMain : collectVisibleLayerTiles(world, 'main', minTx, maxTx, minTy, maxTy, _visMain);
  const fgEntries = _frameVisReady ? _visFg : collectVisibleLayerTiles(world, 'fg', minTx, maxTx, minTy, maxTy, _visFg);

  const receivers = _shadowReceivers;
  const bgPropsVisible = _shadowBgProps;
  receivers.length = 0;
  bgPropsVisible.length = 0;
  let minRx = Infinity;
  let minRy = Infinity;
  let maxRx = -Infinity;
  let maxRy = -Infinity;

  for (let i = 0; i < bgEntries.length; i++) {
    const e = bgEntries[i];
    const id = e.id;
    if (!id || id === STARTER_TILE_ID) continue;
    const sp = getSpriteById(id);
    if (!sp || isGearType(sp.type) || isDynamicCompanion(sp)) continue;
    if (sp.type === 'BACK') {
      const c = resolveTileFrameCanvas(sp, 'bg', e.key);
      if (!c) continue;
      const orient = getTileOrient(world, 'bg', e.key);
      const br = getSpriteWorldDrawRect(sp, e.tx, e.ty);
      receivers.push({ c, dx: br.dx, dy: br.dy, dw: br.dw, dh: br.dh, orient });
      if (br.dx < minRx) minRx = br.dx;
      if (br.dy < minRy) minRy = br.dy;
      if (br.dx + br.dw > maxRx) maxRx = br.dx + br.dw;
      if (br.dy + br.dh > maxRy) maxRy = br.dy + br.dh;
    } else if (!isBgEffectType(sp.type)) {
      bgPropsVisible.push({ key: e.key, tx: e.tx, ty: e.ty, sp });
      const sf = resolveSmartFillBack(world, e.tx, e.ty, e.key);
      if (sf && sf.sp._canvases && sf.sp._canvases[0]) {
        const wx = e.tx * TILE;
        const wy = e.ty * TILE;
        receivers.push({ c: sf.sp._canvases[0], dx: wx, dy: wy, dw: TILE, dh: TILE, orient: sf.orient });
        if (wx < minRx) minRx = wx;
        if (wy < minRy) minRy = wy;
        if (wx + TILE > maxRx) maxRx = wx + TILE;
        if (wy + TILE > maxRy) maxRy = wy + TILE;
      }
    }
  }

  _seenSmartBack.clear();
  const collectSmartReceivers = list => {
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!isPlaceableTileId(e.id) || bgMap[e.key] || _seenSmartBack.has(e.key)) continue;
      _seenSmartBack.add(e.key);
      const sf = resolveSmartFillBack(world, e.tx, e.ty, e.key);
      if (sf && sf.sp._canvases && sf.sp._canvases[0]) {
        const wx = e.tx * TILE;
        const wy = e.ty * TILE;
        receivers.push({ c: sf.sp._canvases[0], dx: wx, dy: wy, dw: TILE, dh: TILE, orient: sf.orient });
        if (wx < minRx) minRx = wx;
        if (wy < minRy) minRy = wy;
        if (wx + TILE > maxRx) maxRx = wx + TILE;
        if (wy + TILE > maxRy) maxRy = wy + TILE;
      }
    }
  };
  collectSmartReceivers(mainEntries);
  collectSmartReceivers(fgEntries);

  if (receivers.length === 0) {
    objShadowCache.world = world;
    objShadowCache.mode = state.mode;
    objShadowCache.tileVer = worldTileCache.version;
    objShadowCache.bgVer = bgIdx.version;
    objShadowCache.doorsOpenCount = runtime.doorsOpen.size;
    objShadowCache.vpOx = Math.floor((vpMinX - 24) / 16) * 16;
    objShadowCache.vpOy = Math.floor((vpMinY - 24) / 16) * 16;
    objShadowCache.vpEx = Math.ceil((vpMaxX + 24) / 16) * 16;
    objShadowCache.vpEy = Math.ceil((vpMaxY + 24) / 16) * 16;
    objShadowCache.ox = 0;
    objShadowCache.oy = 0;
    objShadowCache.w = 0;
    objShadowCache.h = 0;
    objShadowCache.hasCaster = false;
    objShadowCache.hasAnimated = false;
    objShadowCache.hasFastCaster = false;
    objShadowCache.hadFastDynamics = false;
    objShadowCache.bakedAtMs = nowMs;
    bgPropsVisible.length = 0;
    return;
  }

  // Pad shadow rect slightly within the 3-tile _vis margin so gentle camera movement reuses the baked buffer
  const padMinX = Math.floor((vpMinX - 24) / 16) * 16;
  const padMinY = Math.floor((vpMinY - 24) / 16) * 16;
  const padMaxX = Math.ceil((vpMaxX + 24) / 16) * 16;
  const padMaxY = Math.ceil((vpMaxY + 24) / 16) * 16;
  const originX = Math.max(padMinX, Math.floor(minRx) - 2);
  const originY = Math.max(padMinY, Math.floor(minRy) - 2);
  const endX = Math.min(padMaxX, Math.ceil(maxRx) + 2);
  const endY = Math.min(padMaxY, Math.ceil(maxRy) + 2);
  if (endX <= originX || endY <= originY) {
    receivers.length = 0;
    bgPropsVisible.length = 0;
    return;
  }

  const { w: logW, h: logH } = ensureObjShadowBufferSize(endX - originX, endY - originY);
  const viewR = originX + logW;
  const viewB = originY + logH;
  let foundAnimatedCaster = false;
  let foundFastCaster = false;

  // Rasterize opaque alpha of visible BACK receivers strictly inside the tight cropped rect
  objShadowMaskCtx.save();
  objShadowMaskCtx.setTransform(1, 0, 0, 1, 0, 0);
  objShadowMaskCtx.imageSmoothingEnabled = false;
  objShadowMaskCtx.clearRect(0, 0, logW, logH);
  objShadowMaskCtx.translate(-originX, -originY);

  for (let i = 0; i < receivers.length; i++) {
    const r = receivers[i];
    drawOrientedCanvas(objShadowMaskCtx, r.c, r.dx + r.dw * 0.5, r.dy + r.dh * 0.5, r.dw, r.dh, r.orient);
  }
  objShadowMaskCtx.restore();

  // Pass 2: Rasterize ALL foreground object silhouettes at (+3, +2) offset onto ONE unified shadow buffer
  objShadowCtx.save();
  objShadowCtx.setTransform(1, 0, 0, 1, 0, 0);
  objShadowCtx.imageSmoothingEnabled = false;
  objShadowCtx.clearRect(0, 0, logW, logH);
  objShadowCtx.globalCompositeOperation = 'source-over';
  objShadowCtx.translate(-originX + CHAR_SHADOW_OFF_X, -originY + CHAR_SHADOW_OFF_Y);

  let hasCaster = false;
  const tNow = state.mode === 'PLAY' ? state.simTime : state.uiTime;

  const applyBuildPop = (popKey, dx, dy, dw, dh) => {
    const popEntry = worldFX.buildPops.get(popKey);
    if (popEntry === undefined) return { dx, dy, dw, dh, alpha: 1, skip: false };
    const startT = typeof popEntry === 'number' ? popEntry : popEntry.startUiTime;
    const dur = (typeof popEntry === 'object' && popEntry.duration) ? popEntry.duration : 0.17;
    const p = (state.uiTime - startT) / dur;
    if (p < 0) return { dx, dy, dw, dh, alpha: 0, skip: true };
    if (p >= 1) return { dx, dy, dw, dh, alpha: 1, skip: false };
    const isHist = typeof popEntry === 'object' && (popEntry.kind === 'undo' || popEntry.kind === 'redo');
    const c1 = isHist ? 1.65 : 1.35;
    const c3 = c1 + 1;
    const easeBack = 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
    const sc = isHist ? (0.34 + easeBack * 0.66) : (0.74 + easeBack * 0.26);
    const nw = dw * sc;
    const nh = dh * sc;
    return {
      dx: dx + (dw - nw) * 0.5,
      dy: dy + (dh - nh) * 0.5,
      dw: nw,
      dh: nh,
      alpha: isHist ? clamp(p * 2.2, 0, 1) : 1,
      skip: false
    };
  };

  // 2a. Non-BACK bg props (THING BEHIND, BIG_THING BEHIND & BACK + FRONT)
  for (let i = 0; i < bgPropsVisible.length; i++) {
    const { key, tx, ty, sp } = bgPropsVisible[i];
    const orient = getTileOrient(world, 'bg', key);
    const baseRect = getSpriteWorldDrawRect(sp, tx, ty);
    let dx = baseRect.dx;
    let dy = baseRect.dy;
    let dw = baseRect.dw;
    let dh = baseRect.dh;
    let tAlpha = 1;

    if (sp.type === 'BIG_THING') {
      const bFx = (sp.bigOpts && sp.bigOpts.fx) || 'NONE';
      if (bFx === 'SWAY') {
        foundAnimatedCaster = true;
        const windBias = clamp((envSys.windX || 0) * 0.014, -1.6, 1.6);
        dx += Math.sin(tNow * 2.1 + tx * 0.8 + ty * 0.5) * 1.15 + windBias;
      } else if (bFx === 'FADE') {
        foundAnimatedCaster = true;
        tAlpha = sp.subType === 'TRANSFORMING'
          ? resolveTransformingBigCell(sp, 'bg', key).fadeAlpha
          : (0.72 + Math.sin(tNow * 2.0 + tx * 0.6 + ty * 0.4) * 0.24);
      }
    }

    const popped = applyBuildPop(`bg:${key}`, dx, dy, dw, dh);
    if (popped.skip) continue;
    dx = popped.dx; dy = popped.dy; dw = popped.dw; dh = popped.dh; tAlpha *= popped.alpha;
    if (tAlpha <= 0.02) continue;

    if (sp.type === 'BIG_THING' && sp.subType === 'BACK + FRONT') {
      const c0 = sp._canvases && sp._canvases[0];
      const c1 = sp._canvases && sp._canvases[1];
      if (tAlpha < 0.999) objShadowCtx.globalAlpha = tAlpha;
      if (c0) { drawOrientedCanvas(objShadowCtx, c0, dx + dw * 0.5, dy + dh * 0.5, dw, dh, orient); hasCaster = true; }
      if (c1) { drawOrientedCanvas(objShadowCtx, c1, dx + dw * 0.5, dy + dh * 0.5, dw, dh, orient); hasCaster = true; }
      if (tAlpha < 0.999) objShadowCtx.globalAlpha = 1;
    } else {
      const c = resolveTileFrameCanvas(sp, 'bg', key);
      if (!c) continue;
      if (tAlpha < 0.999) objShadowCtx.globalAlpha = tAlpha;
      drawOrientedCanvas(objShadowCtx, c, dx + dw * 0.5, dy + dh * 0.5, dw, dh, orient);
      if (tAlpha < 0.999) objShadowCtx.globalAlpha = 1;
      hasCaster = true;
    }
  }

  // 2b. Main layer static tiles (from pre-collected visible chunks, culled to tight shadow bounds)
  const castMinX = originX - CHAR_SHADOW_OFF_X - TILE;
  const castMaxX = viewR - CHAR_SHADOW_OFF_X + TILE;
  const castMinY = originY - CHAR_SHADOW_OFF_Y - TILE;
  const castMaxY = viewB - CHAR_SHADOW_OFF_Y + TILE;
  for (let ei = 0; ei < mainEntries.length; ei++) {
    const entry = mainEntries[ei];
    const key = entry.key;
    const id = entry.id;
    const tx = entry.tx;
    const ty = entry.ty;
    const wx = tx * TILE;
    const wy = ty * TILE;
    if (wx + TILE * 4 < castMinX || wx - TILE * 3 > castMaxX || wy + TILE * 4 < castMinY || wy - TILE * 3 > castMaxY) continue;
    const orient = getTileOrient(world, 'main', key);

      if (id === STARTER_TILE_ID) {
        const popped = applyBuildPop(`main:${key}`, tx * TILE, ty * TILE, TILE, TILE);
        if (popped.skip) continue;
        if (popped.alpha < 0.999) objShadowCtx.globalAlpha = popped.alpha;
        drawOrientedCanvas(objShadowCtx, starterTileCanvas, popped.dx + popped.dw * 0.5, popped.dy + popped.dh * 0.5, popped.dw, popped.dh, orient);
        if (popped.alpha < 0.999) objShadowCtx.globalAlpha = 1;
        hasCaster = true;
        continue;
      }

      const sp = getSpriteById(id);
      if (!sp || isGearType(sp.type) || sp.type === 'LIQUID') continue;
      if (sp.type === 'MOVING' || sp.type === 'LIVING' || sp.type === 'PHYSICS' || (sp.type === 'HARMFUL' && isMovingHarmSubType(sp.subType))) continue;
      if (sp.type === 'GATHERABLE' && runtime.collected.has(key)) continue;
      if (sp.type === 'MOUNTABLE' && isMountTileOccupied(world, tx, ty)) continue;

      if (sp.type === 'HARMFUL' && isEmergingHarmSubType(sp.subType) && !worldFX.buildPops.has(`main:${key}`)) {
        foundFastCaster = true;
        const em = evalEmergingHazard(tx, ty, sp.harmOpts, orient, tNow, true);
        if (em.amount <= 0.01 || !sp._canvases || !sp._canvases[0]) continue;
        const er = getSpriteWorldDrawRect(sp, tx, ty);
        if (sp._canvases.length > 1) {
          const fIdx = clamp(Math.round(em.amount * (sp._canvases.length - 1)), 0, sp._canvases.length - 1);
          const fc = sp._canvases[fIdx] || sp._canvases[0];
          drawOrientedCanvas(objShadowCtx, fc, er.dx + em.shakeX + er.dw * 0.5, er.dy + em.shakeY + er.dh * 0.5, er.dw, er.dh, orient);
        } else {
          const slideOff = (1 - em.amount) * er.dw;
          objShadowCtx.save();
          objShadowCtx.beginPath();
          objShadowCtx.rect(er.dx, er.dy, er.dw, er.dh);
          objShadowCtx.clip();
          drawOrientedCanvas(
            objShadowCtx,
            sp._canvases[0],
            er.dx - em.dirX * slideOff + em.shakeX + er.dw * 0.5,
            er.dy - em.dirY * slideOff + em.shakeY + er.dh * 0.5,
            er.dw,
            er.dh,
            orient
          );
          objShadowCtx.restore();
        }
        hasCaster = true;
        continue;
      }

      if (sp.type === 'DYNAMIC') {
        if (!isDynamicCompanion(sp)) {
          const evalRes = evaluateWorldDynamic(world, sp, key);
          drawLayeredDynamic(objShadowCtx, sp, evalRes, tx * TILE + TILE * 0.5, (ty + 1) * TILE, {
            orient,
            shadowOnly: true
          });
          hasCaster = true;
          if (state.mode === 'PLAY') {
            const dOpts = sp.dynamicOpts || {};
            const dStartsTouch = Boolean(dOpts.startsOnTouch);
            const dLoop = typeof dOpts.loop === 'boolean' ? dOpts.loop : !dStartsTouch;
            const dTrig = runtime.dynamicTriggers.get(key);
            const dWired = Boolean(Array.isArray(world.wires) && world.wires.some(w => w.to === key));
            const dPowered = !dWired || runtime.poweredTargets.has(key);
            if (dPowered) {
              const dDur = evalRes.loopLen || getDynamicDuration(sp._dynProgram || compileDynamicProgram(dOpts.script || ''), 'DEFAULT', dOpts.loopSec);
              const isPlayingNow = dStartsTouch
                ? Boolean(dTrig && dTrig.active)
                : (dLoop || Boolean(dTrig && dTrig.active) || (!dTrig && !dWired && state.simTime < dDur));
              if (isPlayingNow) foundFastCaster = true;
            }
          }
        }
        continue;
      }

      if (sp.type === 'INTERACTING') {
        const iOpts = sp.interactOpts || {};
        if ((sp._canvases && sp._canvases.length >= 2 && hasCanvasPixels(sp._canvases[1])) || (!iOpts.nonFlipping && state.mode === 'PLAY')) {
          foundAnimatedCaster = true;
        }
        const iMem = runtime.interactMem.get(key);
        if (iMem && iMem.activeDynamic) {
          const dynSp = getSpriteById(iMem.activeDynamic.id);
          if (dynSp && dynSp.type === 'DYNAMIC') {
            const customT = Math.max(0, state.simTime - iMem.activeDynamic.startTime);
            const dOpts = dynSp.dynamicOpts || defaultDynamicOpts('WORLD');
            const prog = dynSp._dynProgram || compileDynamicProgram(dOpts.script || '');
            const celCount = Math.max(1, (dynSp._canvases && dynSp._canvases.length) || 1);
            const evalRes = evaluateDynamicFrame(prog, 'DEFAULT', customT, celCount, dynSp.size || 29, dOpts.pivots, {
              name: (runtime.onlineRoom && runtime.onlineRoom.name) || 'PLAYER',
              area: (world && world.name) || 'WORLD'
            });
            const dynTy = (sp.interactOpts && sp.interactOpts.affectsBelow) ? (ty + 1) : ty;
            drawLayeredDynamic(objShadowCtx, dynSp, evalRes, tx * TILE + TILE * 0.5, (dynTy + 1) * TILE, {
              orient,
              shadowOnly: true
            });
            hasCaster = true;
            foundFastCaster = true;
            if (iMem.activeDynamic.replaces) continue;
          }
        }
      }

      const c = resolveTileFrameCanvas(sp, 'main', key);
      if (!c) continue;

      const baseRect = getSpriteWorldDrawRect(sp, tx, ty);
      let dx = baseRect.dx;
      let dy = baseRect.dy;
      let dw = baseRect.dw;
      let dh = baseRect.dh;
      let tAlpha = 1;
      let dynRot = 0;

      if (sp.type === 'CRUMBLING') {
        if (sp.subType === 'FLEXIBLE') {
          const fl = runtime.flexOffsets.get(key);
          if (fl) dy += fl.y;
        } else {
          const cr = getCrumbleRenderState(key, tx, ty);
          if (cr) {
            if (cr.skip) continue;
            dx += cr.dx;
            dy += cr.dy;
            tAlpha *= cr.alpha;
          }
        }
      } else if (sp.type === 'ACTIVATOR' && sp.subType === 'DOOR') {
        const openP = runtime.doorAnim.get(key) || (runtime.doorsOpen.has(key) ? 1 : 0);
        if (openP > 0.002) {
          tAlpha = 1 - openP * 0.76;
          dy -= openP * 3.5;
        }
      } else if (sp.type === 'HOLDER') {
        foundAnimatedCaster = true;
        dy += Math.sin(state.uiTime * 2.6 + tx * 0.7) * 1.2;
      } else if (sp.type === 'GATHERABLE') {
        foundAnimatedCaster = true;
        dy += Math.sin(tNow * 3.4 + tx * 0.9 + ty * 0.6) * 1.3;
      }

      const bounceRem = worldFX.bounceTimers.get(key);
      if (bounceRem > 0) {
        const sq = Math.sin((bounceRem / 0.24) * Math.PI);
        const hShrink = sq * 4.5;
        const wGrow = sq * 2.5;
        const upVec = transformOrientVec(0, -1, orient);
        if (upVec.y > 0) {
          dx -= wGrow * 0.5; dw += wGrow; dh -= hShrink;
        } else if (upVec.x > 0) {
          dy -= wGrow * 0.5; dh += wGrow; dw -= hShrink;
        } else if (upVec.x < 0) {
          dy -= wGrow * 0.5; dh += wGrow; dx += hShrink; dw -= hShrink;
        } else {
          dx -= wGrow * 0.5; dw += wGrow; dy += hShrink; dh -= hShrink;
        }
      }

      const popped = applyBuildPop(`main:${key}`, dx, dy, dw, dh);
      if (popped.skip) continue;
      dx = popped.dx; dy = popped.dy; dw = popped.dw; dh = popped.dh; tAlpha *= popped.alpha;
      if (tAlpha <= 0.02) continue;

      const shadowOrient = sp.type === 'INTERACTING'
        ? resolveInteractingFacingOrient(
            tx,
            ty,
            sp,
            orient,
            player.x + player.w * 0.5,
            player.y + player.h * 0.5,
            state.mode === 'PLAY' && !player.dead,
            TILE
          )
        : orient;

      if (tAlpha < 0.999) objShadowCtx.globalAlpha = tAlpha;
      if (Math.abs(dynRot) > 0.001) {
        const oTr = orientToTransform(shadowOrient);
        objShadowCtx.save();
        objShadowCtx.translate(dx + dw * 0.5, dy + dh * 0.5);
        objShadowCtx.rotate(oTr.rot * Math.PI * 0.5 + dynRot);
        if (oTr.flip) objShadowCtx.scale(-1, 1);
        objShadowCtx.drawImage(c, -dw * 0.5, -dh * 0.5, dw, dh);
        objShadowCtx.restore();
      } else {
        drawOrientedCanvas(objShadowCtx, c, dx + dw * 0.5, dy + dh * 0.5, dw, dh, shadowOrient);
      }
      if (tAlpha < 0.999) objShadowCtx.globalAlpha = 1;
      hasCaster = true;
  }

  // 2c. Runtime entities (MOVING, DYNAMIC, LIVING, DEADLY MOVING)
  for (const dm of runtime.deadlyMoving.values()) {
    const sp = getSpriteById(dm.id);
    if (!sp || isGearType(sp.type)) continue;
    const sz = getSpriteWorldDrawSize(sp);
    const dmx = (dm.prevX !== undefined ? dm.prevX : dm.x) + (dm.x - (dm.prevX !== undefined ? dm.prevX : dm.x)) * alpha;
    const dmy = (dm.prevY !== undefined ? dm.prevY : dm.y) + (dm.y - (dm.prevY !== undefined ? dm.prevY : dm.y)) * alpha;
    const left = dmx - (sz - TILE) * 0.5;
    const top = dmy - (sz - TILE);
    if (left + sz <= originX || left >= viewR || top + sz <= originY || top >= viewB) continue;
    const c = resolveTileFrameCanvas(sp, 'main', dm.key);
    if (c) {
      drawOrientedCanvas(objShadowCtx, c, dmx + TILE * 0.5, dmy + TILE - sz * 0.5, sz, sz, dm.orient || 0);
      hasCaster = true;
    }
  }
  for (const m of runtime.moving.values()) {
    const sp = getSpriteById(m.id);
    if (!sp || isGearType(sp.type)) continue;
    const sz = getSpriteWorldDrawSize(sp);
    const mx = (m.prevX !== undefined ? m.prevX : m.x) + (m.x - (m.prevX !== undefined ? m.prevX : m.x)) * alpha;
    const my = (m.prevY !== undefined ? m.prevY : m.y) + (m.y - (m.prevY !== undefined ? m.prevY : m.y)) * alpha;
    const left = mx - (sz - TILE) * 0.5;
    const top = my - (sz - TILE);
    if (left + sz <= originX || left >= viewR || top + sz <= originY || top >= viewB) continue;
    const c = resolveTileFrameCanvas(sp, 'main', m.key);
    if (c) {
      drawOrientedCanvas(objShadowCtx, c, mx + TILE * 0.5, my + TILE - sz * 0.5, sz, sz, m.orient || 0);
      hasCaster = true;
    }
  }
  for (const lv of runtime.living.values()) {
    const sp = getSpriteById(lv.id);
    if (!sp || isGearType(sp.type)) continue;
    const sz = getSpriteWorldDrawSize(sp);
    const lx = (lv.prevX !== undefined ? lv.prevX : lv.x) + (lv.x - (lv.prevX !== undefined ? lv.prevX : lv.x)) * alpha;
    const ly = (lv.prevY !== undefined ? lv.prevY : lv.y) + (lv.y - (lv.prevY !== undefined ? lv.prevY : lv.y)) * alpha;
    const left = lx - (sz - TILE) * 0.5;
    const top = ly - (sz - TILE);
    if (left + sz <= originX || left >= viewR || top + sz <= originY || top >= viewB) continue;
    const c = (lv.subType === 'CHANGING' && sp._canvases && sp._canvases.length > 0)
      ? sp._canvases[(lv.frameIdx || 0) % sp._canvases.length]
      : resolveTileFrameCanvas(sp, 'main', lv.key);
    if (!c) continue;
    const isMoving = lv.subType === 'WANDER' && Math.abs(lv.vx) > 2 && Math.abs(lv.vy) < 4;
    const hopY = isMoving ? -Math.abs(Math.sin(state.simTime * 10 + (lv.hopPhase || 0))) * 1.15 : 0;
    objShadowCtx.save();
    objShadowCtx.translate(lx + TILE * 0.5, ly + TILE - sz * 0.5 + hopY);
    if (lv.facing < 0) objShadowCtx.scale(-1, 1);
    objShadowCtx.drawImage(c, -sz * 0.5, -sz * 0.5, sz, sz);
    objShadowCtx.restore();
    hasCaster = true;
  }
  for (const dyn of runtime.dynamics.values()) {
    if (dyn.exploded) continue;
    const sp = getSpriteById(dyn.id);
    if (!sp || isGearType(sp.type)) continue;
    const sz = getSpriteWorldDrawSize(sp);
    const dx = (dyn.prevX !== undefined ? dyn.prevX : dyn.x) + (dyn.x - (dyn.prevX !== undefined ? dyn.prevX : dyn.x)) * alpha;
    const dy = (dyn.prevY !== undefined ? dyn.prevY : dyn.y) + (dyn.y - (dyn.prevY !== undefined ? dyn.prevY : dyn.y)) * alpha;
    const left = dx - (sz - TILE) * 0.5;
    const top = dy - (sz - TILE);
    if (left + sz <= originX || left >= viewR || top + sz <= originY || top >= viewB) continue;
    const c = resolveTileFrameCanvas(sp, 'main', dyn.key);
    if (!c) continue;
    const sx = dyn.scaleX || 1;
    const sy = dyn.scaleY || 1;
    const rot = (dyn.prevRot !== undefined ? dyn.prevRot : (dyn.rot || 0))
      + ((dyn.rot || 0) - (dyn.prevRot !== undefined ? dyn.prevRot : (dyn.rot || 0))) * alpha;
    const dynTr = dyn.orient ? orientToTransform(dyn.orient) : null;
    const totalRot = rot + (dynTr ? dynTr.rot * Math.PI * 0.5 : 0);
    if (Math.abs(totalRot) > 0.004 || Math.abs(sx - 1) > 0.004 || Math.abs(sy - 1) > 0.004 || (dynTr && dynTr.flip)) {
      objShadowCtx.save();
      objShadowCtx.translate(dx + TILE * 0.5, dy + TILE);
      objShadowCtx.scale(sx, sy);
      objShadowCtx.translate(0, -sz * 0.5);
      if (Math.abs(totalRot) > 0.004) objShadowCtx.rotate(totalRot);
      if (dynTr && dynTr.flip) objShadowCtx.scale(-1, 1);
      objShadowCtx.drawImage(c, -sz * 0.5, -sz * 0.5, sz, sz);
      objShadowCtx.restore();
    } else {
      objShadowCtx.drawImage(c, left, top, sz, sz);
    }
    hasCaster = true;
  }

  // 2c-bis. Equipped Companion DYNAMIC backdrop shadow on BACK walls
  if (state.equippedDynamicId && !player.dead) {
    const compSp = getSpriteById(state.equippedDynamicId);
    if (compSp && isDynamicCompanion(compSp)) {
      const comp = runtime.companionDyn;
      let fx;
      let fy;
      let facing = player.facing;
      let marker = 'DEFAULT';
      let t = 0;
      if (comp && comp.id === compSp.id) {
        if (compSp.subType === 'ATTACHABLE') {
          const px = player.prevX + (player.x - player.prevX) * alpha;
          const py = player.prevY + (player.y - player.prevY) * alpha;
          fx = px + player.w * 0.5;
          fy = py + player.h;
        } else {
          fx = (comp.prevX !== undefined ? comp.prevX : comp.x) + (comp.x - (comp.prevX !== undefined ? comp.prevX : comp.x)) * alpha;
          fy = (comp.prevY !== undefined ? comp.prevY : comp.y) + (comp.y - (comp.prevY !== undefined ? comp.prevY : comp.y)) * alpha;
          facing = comp.facing || player.facing;
        }
        marker = comp.marker || 'DEFAULT';
        t = state.mode === 'PLAY' ? Math.max(0, state.simTime - (comp.markerStart || 0)) : 0;
      } else {
        const px = player.prevX + (player.x - player.prevX) * alpha;
        const py = player.prevY + (player.y - player.prevY) * alpha;
        fx = px + player.w * 0.5;
        fy = py + player.h;
      }
      const opts = compSp.dynamicOpts || defaultDynamicOpts(compSp.subType);
      const prog = compSp._dynProgram || compileDynamicProgram(opts.script || '');
      const evalRes = evaluateDynamicFrame(prog, marker, t, Math.max(1, (compSp._canvases && compSp._canvases.length) || 1), compSp.size || 29, opts.pivots, {
        name: 'Player',
        area: (world && world.name) || 'WORLD'
      });
      drawLayeredDynamic(objShadowCtx, compSp, evalRes, fx, fy, { facing, shadowOnly: true });
      hasCaster = true;
    }
  }

  // 2d. Foreground layer tiles (from pre-collected visible chunks)
  for (let ei = 0; ei < fgEntries.length; ei++) {
    const entry = fgEntries[ei];
    const key = entry.key;
    const id = entry.id;
    if (!id || id === STARTER_TILE_ID) continue;
    const tx = entry.tx;
    const ty = entry.ty;
    const sp = getSpriteById(id);
    if (!sp || isGearType(sp.type)) continue;
    const isBig = sp.type === 'BIG_THING';
    const baseRect = getSpriteWorldDrawRect(sp, tx, ty);
    let dx = baseRect.dx;
    let dy = baseRect.dy;
    let dw = baseRect.dw;
    let dh = baseRect.dh;
    if (dx + dw < castMinX || dx > castMaxX || dy + dh < castMinY || dy > castMaxY) continue;
    const c = resolveTileFrameCanvas(sp, 'fg', key);
    if (!c) continue;
    const orient = getTileOrient(world, 'fg', key);
    let tAlpha = 1;
    if (isBig) {
      const bFx = (sp.bigOpts && sp.bigOpts.fx) || 'NONE';
      if (bFx === 'SWAY') {
        foundAnimatedCaster = true;
        const windBias = clamp((envSys.windX || 0) * 0.014, -1.6, 1.6);
        dx += Math.sin(tNow * 2.1 + tx * 0.8 + ty * 0.5) * 1.15 + windBias;
      } else if (bFx === 'FADE') {
        foundAnimatedCaster = true;
        tAlpha = sp.subType === 'TRANSFORMING'
          ? resolveTransformingBigCell(sp, 'fg', key).fadeAlpha
          : (0.72 + Math.sin(tNow * 2.0 + tx * 0.6 + ty * 0.4) * 0.24);
      }
    }
    const popped = applyBuildPop(`fg:${key}`, dx, dy, dw, dh);
    if (popped.skip) continue;
    dx = popped.dx; dy = popped.dy; dw = popped.dw; dh = popped.dh; tAlpha *= popped.alpha;
    if (tAlpha <= 0.02) continue;
    if (tAlpha < 0.999) objShadowCtx.globalAlpha = tAlpha;
    drawOrientedCanvas(objShadowCtx, c, dx + dw * 0.5, dy + dh * 0.5, dw, dh, orient);
    if (tAlpha < 0.999) objShadowCtx.globalAlpha = 1;
    hasCaster = true;
  }

  objShadowCache.world = world;
  objShadowCache.mode = state.mode;
  objShadowCache.tileVer = worldTileCache.version;
  objShadowCache.bgVer = bgIdx.version;
  objShadowCache.doorsOpenCount = runtime.doorsOpen.size;
  objShadowCache.vpOx = padMinX;
  objShadowCache.vpOy = padMinY;
  objShadowCache.vpEx = padMaxX;
  objShadowCache.vpEy = padMaxY;
  objShadowCache.ox = originX;
  objShadowCache.oy = originY;
  objShadowCache.w = logW;
  objShadowCache.h = logH;
  objShadowCache.hasCaster = hasCaster;
  objShadowCache.hasAnimated = foundAnimatedCaster;
  objShadowCache.hasFastCaster = foundFastCaster;
  objShadowCache.hadFastDynamics = hasFastExternal || foundFastCaster;
  objShadowCache.bakedAtMs = nowMs;
  receivers.length = 0;
  bgPropsVisible.length = 0;

  if (!hasCaster) {
    objShadowCtx.restore();
    return;
  }

  // Pass 3: Convert unified caster silhouettes to cool ink shadow & mask strictly onto BACK walls
  objShadowCtx.setTransform(1, 0, 0, 1, 0, 0);
  objShadowCtx.globalAlpha = 1;
  objShadowCtx.globalCompositeOperation = 'source-in';
  objShadowCtx.fillStyle = 'rgba(8, 10, 18, 0.34)';
  objShadowCtx.fillRect(0, 0, logW, logH);

  objShadowCtx.globalCompositeOperation = 'destination-in';
  objShadowCtx.drawImage(objShadowMaskCanvas, 0, 0, logW, logH, 0, 0, logW, logH);
  objShadowCtx.restore();

  // Pass 4: Crisp integer-pixel blit onto world canvas directly over BACK surfaces
  wCtx.drawImage(objShadowCanvas, 0, 0, logW, logH, originX, originY, logW, logH);
}

function resolveWireframePoseState() {
  let wfPose = 'STAND';
  let wfStep = 0;
  if (state.editorOpen && !player.dead) {
    wfPose = 'CREATE';
    wfStep = Math.floor(state.uiTime * 3.5) & 1;
  } else if (player.climbing) {
    wfPose = 'CLIMB';
    wfStep = Math.floor(player.climbAnimAcc) & 1;
  } else if (player.inLiquid && player.swimming) {
    wfPose = 'SWIM';
    wfStep = Math.floor(player.swimCycle * 1.4) & 1;
  } else if (player.sitting) {
    wfPose = 'SIT';
  } else if (!(player.grounded || player.onWalkableBack) && !player.inLiquid) {
    wfPose = player.vy < 0 ? 'JUMP' : 'FALL';
  } else if ((player.onWalkableBack ? Math.hypot(player.vx, player.vy) : Math.abs(player.vx)) > 8 && !player.laying) {
    wfPose = player.running ? 'RUN' : 'WALK';
    wfStep = Math.floor(state.simTime * (player.running ? 16 : 11)) & 3;
  }
  return { wfPose, wfStep };
}

/* Shared Pass 1: Rasterize opaque alpha of behind-player surfaces in the local 80x80 neighborhood */
function rasterizeCharShadowMask(world, footCx, footY) {
  const boxX = Math.floor(footCx - CHAR_SHADOW_BOX * 0.5);
  const boxY = Math.floor(footY - CHAR_SHADOW_BOX * 0.58);
  const boxR = boxX + CHAR_SHADOW_BOX;
  const boxB = boxY + CHAR_SHADOW_BOX;

  const ptx = Math.floor(footCx / TILE);
  const pty = Math.floor((footY - TILE * 0.5) / TILE);

  charShadowMaskCtx.save();
  charShadowMaskCtx.setTransform(1, 0, 0, 1, 0, 0);
  charShadowMaskCtx.imageSmoothingEnabled = false;
  charShadowMaskCtx.clearRect(0, 0, CHAR_SHADOW_BOX, CHAR_SHADOW_BOX);
  charShadowMaskCtx.translate(-boxX, -boxY);

  let hasSurface = false;
  const bgMap = world.layers.bg;
  const mainMap = world.layers.main;
  const fgMap = world.layers.fg;

  // 1a. Near-plane BG layer (BACK, WALKABLE, Smart-Fill, THING BEHIND, BIG_THING BEHIND / BACK+FRONT cell 0)
  // Explicitly excludes open sky, LIGHT, ENVIRONMENT, PLACES, and distant parallax FAR BACKs
  if (bgMap) {
    for (let ty = pty - 3; ty <= pty + 3; ty++) {
      for (let tx = ptx - 3; tx <= ptx + 3; tx++) {
        const key = `${tx},${ty}`;
        const id = bgMap[key];
        if (!id) continue;
        const sp = getSpriteById(id);
        if (!sp || isGearType(sp.type) || isBgEffectType(sp.type, sp.subType)) continue;
        const orient = getTileOrient(world, 'bg', key);

        // Smart-fill BACK behind non-BACK bg props (e.g. THING / BIG_THING windows & paintings)
        if (sp.type !== 'BACK' && tx >= ptx - 2 && tx <= ptx + 2 && ty >= pty - 2 && ty <= pty + 2) {
          const sf = resolveSmartFillBack(world, tx, ty);
          if (sf && sf.sp._canvases && sf.sp._canvases[0]) {
            drawOrientedCanvas(charShadowMaskCtx, sf.sp._canvases[0], tx * TILE + TILE * 0.5, ty * TILE + TILE * 0.5, TILE, TILE, sf.orient);
            hasSurface = true;
          }
        }

        const c = (sp.type === 'BIG_THING' && sp.subType === 'BACK + FRONT')
          ? (sp._canvases && sp._canvases[0])
          : resolveTileFrameCanvas(sp, 'bg', key);
        if (!c) continue;

        const br = getSpriteWorldDrawRect(sp, tx, ty);
        if (br.dx + br.dw <= boxX || br.dx >= boxR || br.dy + br.dh <= boxY || br.dy >= boxB) continue;
        drawOrientedCanvas(charShadowMaskCtx, c, br.dx + br.dw * 0.5, br.dy + br.dh * 0.5, br.dw, br.dh, orient);
        hasSurface = true;
      }
    }
  }

  // 1b. Smart-Fill BACK cells behind main/fg objects + Non-solid main-layer behind-player props
  // Explicitly excludes all solid terrain/blocks so shadows NEVER bleed onto solid ground/walls
  for (let ty = pty - 2; ty <= pty + 2; ty++) {
    for (let tx = ptx - 2; tx <= ptx + 2; tx++) {
      const key = `${tx},${ty}`;
      const hasFg = Boolean((mainMap && isPlaceableTileId(mainMap[key])) || (fgMap && isPlaceableTileId(fgMap[key])));
      if (hasFg && (!bgMap || !bgMap[key])) {
        const sf = resolveSmartFillBack(world, tx, ty);
        if (sf && sf.sp._canvases && sf.sp._canvases[0]) {
          drawOrientedCanvas(charShadowMaskCtx, sf.sp._canvases[0], tx * TILE + TILE * 0.5, ty * TILE + TILE * 0.5, TILE, TILE, sf.orient);
          hasSurface = true;
        }
      }

      const id = mainMap ? mainMap[key] : null;
      if (!id || id === STARTER_TILE_ID) continue;

      const sp = getSpriteById(id);
      if (!sp || isGearType(sp.type) || sp.type === 'LIQUID') continue;
      if (sp.type === 'MOVING' || sp.type === 'LIVING' || sp.type === 'PHYSICS' || sp.type === 'DYNAMIC' || (sp.type === 'HARMFUL' && isMovingHarmSubType(sp.subType))) continue;
      if (sp.type === 'HARMFUL' && sp.harmOpts && sp.harmOpts.inFront) continue;
      if (isSolidMainTile(id, sp, key)) continue;
      if (sp.type === 'GATHERABLE' && runtime.collected.has(key)) continue;
      if (sp.type === 'MOUNTABLE' && isMountTileOccupied(world, tx, ty)) continue;
      const orient = getTileOrient(world, 'main', key);
      if (sp.type === 'HARMFUL' && isEmergingHarmSubType(sp.subType)) {
        const em = evalEmergingHazard(tx, ty, sp.harmOpts, orient, state.mode === 'PLAY' ? state.simTime : state.uiTime, true);
        if (em.phase === 'hidden' || em.amount <= 0.02) continue;
      }

      const c = resolveTileFrameCanvas(sp, 'main', key);
      if (!c) continue;
      const mr = getSpriteWorldDrawRect(sp, tx, ty);
      let dy = mr.dy;
      let tileAlpha = 1;
      if (sp.type === 'ACTIVATOR' && sp.subType === 'DOOR') {
        const openP = runtime.doorAnim.get(key) || (runtime.doorsOpen.has(key) ? 1 : 0);
        if (openP > 0.002) {
          tileAlpha = 1 - openP * 0.76;
          dy -= openP * 3.5;
        }
      }
      if (tileAlpha < 0.999) charShadowMaskCtx.globalAlpha = tileAlpha;
      drawOrientedCanvas(charShadowMaskCtx, c, mr.dx + mr.dw * 0.5, dy + mr.dh * 0.5, mr.dw, mr.dh, orient);
      if (tileAlpha < 0.999) charShadowMaskCtx.globalAlpha = 1;
      hasSurface = true;
    }
  }

  charShadowMaskCtx.restore();
  return { boxX, boxY, hasSurface };
}

/* Shared Pass 3: Convert silhouette into cool ink stage shadow, mask to behind-player surfaces, and blit */
function blitMaskedCharShadow(boxX, boxY, shadowAlpha = 1) {
  charShadowCtx.setTransform(1, 0, 0, 1, 0, 0);
  charShadowCtx.globalAlpha = 1;
  charShadowCtx.globalCompositeOperation = 'source-in';
  charShadowCtx.fillStyle = 'rgba(8, 10, 18, 0.38)';
  charShadowCtx.fillRect(0, 0, CHAR_SHADOW_BOX, CHAR_SHADOW_BOX);

  charShadowCtx.globalCompositeOperation = 'destination-in';
  charShadowCtx.drawImage(charShadowMaskCanvas, 0, 0);
  charShadowCtx.restore();

  if (shadowAlpha < 0.999) {
    wCtx.save();
    wCtx.globalAlpha *= clamp(shadowAlpha, 0, 1);
    wCtx.drawImage(charShadowCanvas, boxX, boxY, CHAR_SHADOW_BOX, CHAR_SHADOW_BOX);
    wCtx.restore();
  } else {
    wCtx.drawImage(charShadowCanvas, boxX, boxY, CHAR_SHADOW_BOX, CHAR_SHADOW_BOX);
  }
}

/* Stage drop-shadow: masks player silhouette strictly onto behind-player tiles & props */
export function drawPlayerBackdropShadow(world, alpha) {
  if (!world || !world.layers) return;
  const ct = worldFX.charTransition;
  if (ct) {
    const cp = (state.uiTime - ct.startUiTime) / Math.max(0.1, ct.duration || 0.5);
    if (cp >= 1 && ct.holdHiddenAfter) return;
    if (cp >= 0 && cp < 1) {
      const cPose = evalCharTransitionPose(ct.kind, cp, TILE, player.facing);
      if (cPose.hidden || cPose.alpha < 0.25) return;
    }
  }

  const px = player.prevX + (player.x - player.prevX) * alpha;
  const py = player.prevY + (player.y - player.prevY) * alpha;
  const footCx = px + player.w * 0.5;
  const footY = py + player.h;

  const mask = rasterizeCharShadowMask(world, footCx, footY);
  if (!mask.hasSurface) return;
  const { boxX, boxY } = mask;

  // Pass 2: Rasterize the exact player silhouette (+ mount, multi-slot wearables, holdable) at (+3, +2) shadow offset
  const bodySp = state.equippedBodyId ? getSpriteById(state.equippedBodyId) : null;
  const wearSlots = getEquippedWearableSprites();
  const holdSp = state.equippedHoldableId ? getSpriteById(state.equippedHoldableId) : null;
  const resolved = (bodySp || state.activeMotionId || player.laying) ? resolveBodyPose(bodySp) : null;
  const drawDim = resolved ? resolved.size : TILE;

  charShadowCtx.save();
  charShadowCtx.setTransform(1, 0, 0, 1, 0, 0);
  charShadowCtx.imageSmoothingEnabled = false;
  charShadowCtx.clearRect(0, 0, CHAR_SHADOW_BOX, CHAR_SHADOW_BOX);
  charShadowCtx.globalCompositeOperation = 'source-over';

  if (player.dead) {
    const centerX = Math.round(px + player.w * 0.5) - boxX + CHAR_SHADOW_OFF_X;
    const centerY = Math.round(py + player.h * 0.5) - boxY + CHAR_SHADOW_OFF_Y;
    const baseAlpha = clamp(0.55 + (player.deathTimer / Math.max(0.1, player.deathMaxTimer)) * 0.45, 0.45, 1);
    charShadowCtx.translate(centerX, centerY);
    charShadowCtx.rotate(player.deathAngle);
    charShadowCtx.scale(player.scaleX, player.scaleY);
    charShadowCtx.globalAlpha = baseAlpha;
    if (resolved && resolved.canvas) {
      if (player.facing < 0) charShadowCtx.scale(-1, 1);
      charShadowCtx.drawImage(resolved.canvas, -Math.floor(drawDim * 0.5), -Math.round(drawDim - player.h * 0.5), drawDim, drawDim);
    } else {
      charShadowCtx.translate(-Math.floor(TILE * 0.5), -Math.floor(TILE * 0.5));
      drawWireframeShadowSilhouette(charShadowCtx, player.facing, true, false, { pose: 'DEAD' });
    }
  } else {
    const snapFootX = Math.round(footCx);
    const snapFootY = Math.round(footY);
    const swimBobY = (player.inLiquid && player.swimming && runtime.hurtFlash <= 0)
      ? Math.round(Math.sin(player.swimCycle * 2) * 0.9)
      : 0;
    charShadowCtx.translate(snapFootX - boxX + CHAR_SHADOW_OFF_X, snapFootY - boxY + CHAR_SHADOW_OFF_Y + swimBobY);
    const rotatedLay = player.laying && !(resolved && resolved.customLayMotion);
    if (rotatedLay) {
      const lay = getSpriteLayMetrics(resolved && resolved.canvas, drawDim);
      const breath = 1 + Math.sin(state.simTime * 2.2) * 0.018;
      charShadowCtx.translate(0, -Math.round(lay.backDist * breath));
      charShadowCtx.rotate(player.facing >= 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
      charShadowCtx.scale(breath, 1 / breath);
      charShadowCtx.translate(0, Math.round(lay.centerOffY));
    } else {
      const runTilt = (resolved && resolved.fallbackRunLean) ? (player.facing * 0.065) : 0;
      const bodyTilt = player.swimTilt + player.hurtAngle + runTilt;
      if (Math.abs(bodyTilt) > 0.004) {
        charShadowCtx.translate(0, -Math.floor(player.h * 0.5));
        charShadowCtx.rotate(bodyTilt);
        charShadowCtx.translate(0, Math.floor(player.h * 0.5));
      }
    }

    const shadowEquip = evalCharEquipTransform();
    if (shadowEquip.liftY !== 0) charShadowCtx.translate(0, Math.round(shadowEquip.liftY));
    if (Math.abs(shadowEquip.tilt) > 0.004) {
      charShadowCtx.translate(0, -Math.floor(player.h * 0.5));
      charShadowCtx.rotate(shadowEquip.tilt);
      charShadowCtx.translate(0, Math.floor(player.h * 0.5));
    }

    if (runtime.mount) {
      const mSp = getSpriteById(runtime.mount.id);
      if (mSp && mSp.type === 'MOUNTABLE' && mSp._canvases && mSp._canvases[0]) {
        const mIdx = Math.floor(state.simTime * (mSp.fps || 6)) % mSp._canvases.length;
        const mSz = getSpriteWorldDrawSize(mSp);
        charShadowCtx.save();
        if (player.facing < 0) charShadowCtx.scale(-1, 1);
        charShadowCtx.drawImage(mSp._canvases[mIdx], -Math.floor(mSz * 0.5), -mSz, mSz, mSz);
        charShadowCtx.restore();
        charShadowCtx.translate(0, -Math.round(mSz * 0.26));
      }
    }

    charShadowCtx.scale(shadowEquip.scaleX, shadowEquip.scaleY);

    if (wearSlots.BACK && wearSlots.BACK._canvases && wearSlots.BACK._canvases[0]) {
      drawAnimatedWearableSlot(charShadowCtx, 'BACK', wearSlots.BACK, drawDim, player.facing, getActiveGearAnim('BACK', false), false);
    }

    if (!(resolved && resolved.hideBaseBody)) {
      const baseA = resolved && Number.isFinite(resolved.baseBodyAlpha) ? resolved.baseBodyAlpha : 1;
      if (baseA > 0.01) {
        charShadowCtx.save();
        if (baseA < 0.999) charShadowCtx.globalAlpha *= baseA;
        if (resolved && resolved.canvas) {
          charShadowCtx.save();
          const flipH = resolved.flipClimb ? (player.facing > 0 ? -1 : 1) : (player.facing < 0 ? -1 : 1);
          if (flipH < 0) charShadowCtx.scale(-1, 1);
          charShadowCtx.drawImage(resolved.canvas, -Math.floor(drawDim * 0.5), -drawDim, drawDim, drawDim);
          charShadowCtx.restore();
        } else {
          const { wfPose, wfStep } = resolveWireframePoseState();
          const wfDx = Math.round(footCx - TILE * 0.5) - snapFootX;
          charShadowCtx.save();
          charShadowCtx.translate(wfDx, -TILE);
          drawWireframeShadowSilhouette(
            charShadowCtx,
            player.facing,
            player.laying || player.blinkDur > 0 || shadowEquip.equipBlink || state.windowUnfocused,
            player.sitting,
            { pose: wfPose, step: wfStep, hurt: runtime.hurtFlash > 0 }
          );
          charShadowCtx.restore();
        }
        charShadowCtx.restore();
      }
    }
    if (resolved && resolved.motionOverlay) {
      drawMotionOverlayLayer(charShadowCtx, resolved.motionOverlay, player.facing, null, true);
    }

    for (const slotKey of ['BODY', 'FACE', 'HAT']) {
      const wSp = wearSlots[slotKey];
      if (!wSp || !wSp._canvases || !wSp._canvases[0]) continue;
      drawAnimatedWearableSlot(charShadowCtx, slotKey, wSp, drawDim, player.facing, getActiveGearAnim(slotKey, false), false);
    }

    if (holdSp && holdSp._canvases && holdSp._canvases[0]) {
      drawAnimatedHoldable(charShadowCtx, holdSp, drawDim, player.facing, getActiveGearAnim('HOLD', false), false);
    }
  }

  blitMaskedCharShadow(boxX, boxY, 1);
}

/* Stage drop-shadows for live remote peers: mirrors drawPlayerBackdropShadow strictly onto behind-player surfaces */
function drawRemotePeersBackdropShadows(world, topLeft, botRight) {
  if (!world || !world.layers || !runtime.remotePeers || runtime.remotePeers.size === 0) return;
  const myArea = getWorldCanonicalAreaKey(world);

  for (const peer of runtime.remotePeers.values()) {
    if (!peer || peer.areaName !== myArea) continue;

    const footCx = peer.x + TILE * 0.5;
    const footY = peer.y + TILE;
    if (topLeft && botRight && (
      footCx + CHAR_SHADOW_BOX < topLeft.wx ||
      footCx - CHAR_SHADOW_BOX > botRight.wx ||
      footY + CHAR_SHADOW_BOX < topLeft.wy ||
      footY - CHAR_SHADOW_BOX > botRight.wy
    )) {
      continue;
    }

    const bodySp = peer.bodyId ? getSpriteById(peer.bodyId) : null;
    const resolved = (bodySp || peer.motionId) ? resolvePeerBodyPose(bodySp, peer) : null;
    const drawDim = resolved ? (resolved.size || TILE) : TILE;
    const pf = peer.facing < 0 ? -1 : 1;

    let pArrPose = null;
    if (peer.arriveAnim) {
      const pArrProg = (state.uiTime - peer.arriveAnim.startUiTime) / Math.max(0.1, peer.arriveAnim.duration || 0.55);
      if (pArrProg >= 0 && pArrProg < 1) {
        pArrPose = evalCharTransitionPose(peer.arriveAnim.kind, pArrProg, drawDim, pf);
        if (pArrPose.hidden || pArrPose.alpha < 0.25) continue;
      }
    }

    const mask = rasterizeCharShadowMask(world, footCx, footY);
    if (!mask.hasSurface) continue;
    const { boxX, boxY } = mask;

    const wearMap = peer.wear || {};
    const wearBack = wearMap.BACK ? getSpriteById(wearMap.BACK) : null;
    const wearBody = wearMap.BODY ? getSpriteById(wearMap.BODY) : null;
    const wearFace = wearMap.FACE ? getSpriteById(wearMap.FACE) : null;
    const wearHat = wearMap.HAT ? getSpriteById(wearMap.HAT) : null;
    const holdSp = peer.holdId ? getSpriteById(peer.holdId) : null;
    const mountSp = peer.mountId ? getSpriteById(peer.mountId) : null;

    charShadowCtx.save();
    charShadowCtx.setTransform(1, 0, 0, 1, 0, 0);
    charShadowCtx.imageSmoothingEnabled = false;
    charShadowCtx.clearRect(0, 0, CHAR_SHADOW_BOX, CHAR_SHADOW_BOX);
    charShadowCtx.globalCompositeOperation = 'source-over';

    const snapFootX = Math.round(footCx);
    const snapFootY = Math.round(footY);
    const rotatedLay = !peer.dead && peer.laying && !(resolved && resolved.customLayMotion);
    const swimBobY = (!peer.dead && !rotatedLay && peer.swimming)
      ? Math.round(Math.sin(state.uiTime * 8) * 0.9)
      : 0;
    charShadowCtx.translate(snapFootX - boxX + CHAR_SHADOW_OFF_X, snapFootY - boxY + CHAR_SHADOW_OFF_Y + swimBobY);

    if (pArrPose) {
      charShadowCtx.translate(Math.round(pArrPose.offX), Math.round(pArrPose.offY));
      if (Math.abs(pArrPose.rot) > 0.002) {
        charShadowCtx.translate(0, -Math.floor(drawDim * 0.5));
        charShadowCtx.rotate(pArrPose.rot);
        charShadowCtx.translate(0, Math.floor(drawDim * 0.5));
      }
      charShadowCtx.scale(pArrPose.scX, pArrPose.scY);
    }

    if (peer.dead) {
      charShadowCtx.translate(0, -Math.floor(TILE * 0.5));
      charShadowCtx.rotate(pf * 0.45);
      charShadowCtx.translate(0, Math.floor(TILE * 0.5));
    } else if (rotatedLay) {
      const lay = getSpriteLayMetrics(resolved && resolved.canvas, drawDim);
      const breath = 1 + Math.sin(state.uiTime * 2.2) * 0.018;
      charShadowCtx.translate(0, -Math.round(lay.backDist * breath));
      charShadowCtx.rotate(pf >= 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
      charShadowCtx.scale(breath, 1 / breath);
      charShadowCtx.translate(0, Math.round(lay.centerOffY));
    }

    // 1. Ridden MOUNTABLE underneath remote peer
    if (!peer.dead && mountSp && mountSp.type === 'MOUNTABLE' && mountSp._canvases && mountSp._canvases[0]) {
      const mIdx = Math.floor(state.uiTime * (mountSp.fps || 6)) % mountSp._canvases.length;
      const mSz = getSpriteWorldDrawSize(mountSp);
      charShadowCtx.save();
      if (pf < 0) charShadowCtx.scale(-1, 1);
      charShadowCtx.drawImage(mountSp._canvases[mIdx], -Math.floor(mSz * 0.5), -mSz, mSz, mSz);
      charShadowCtx.restore();
      charShadowCtx.translate(0, -Math.round(mSz * 0.26));
    }

    // 2. BACK Wearable behind body
    const peerHideGear = Boolean(resolved && resolved.hideGear);
    if (!peer.dead && !peerHideGear && wearBack && wearBack.type === 'WEARABLE' && wearBack._canvases && wearBack._canvases[0]) {
      drawAnimatedWearableSlot(charShadowCtx, 'BACK', wearBack, drawDim, pf, null, false);
    }

    // 3. Base BODY rig or crisp 1px hollow wireframe silhouette
    if (!(resolved && resolved.hideBaseBody)) {
      const baseA = resolved && Number.isFinite(resolved.baseBodyAlpha) ? resolved.baseBodyAlpha : 1;
      if (baseA > 0.01) {
        charShadowCtx.save();
        if (baseA < 0.999) charShadowCtx.globalAlpha *= baseA;
        if (resolved && resolved.canvas) {
          charShadowCtx.save();
          const flipH = resolved.flipClimb ? (pf > 0 ? -1 : 1) : pf;
          if (flipH < 0) charShadowCtx.scale(-1, 1);
          charShadowCtx.drawImage(resolved.canvas, -Math.floor(drawDim * 0.5), -drawDim, drawDim, drawDim);
          charShadowCtx.restore();
        } else {
          const dxMove = Math.abs((peer.targetX !== undefined ? peer.targetX : peer.x) - peer.x);
          const peerRun = peer.pose === 'RUN' || Math.abs(peer.vx || 0) > PHYS.walkMax + 16;
          const wfPose = peer.dead
            ? 'DEAD'
            : ((peer.creating || peer.pose === 'CREATE') ? 'CREATE' : (peer.climbing ? 'CLIMB' : (peer.swimming ? 'SWIM' : (peer.sitting ? 'SIT' : (!peer.grounded ? (peer.vy < 0 ? 'JUMP' : 'FALL') : (peerRun ? 'RUN' : (dxMove > 0.35 ? 'WALK' : 'STAND')))))));
          const wfStep = wfPose === 'CREATE' ? (Math.floor(state.uiTime * 3.5) & 1) : (Math.floor(state.uiTime * (wfPose === 'RUN' ? 16 : 11)) & 3);
          const wfDx = Math.round(footCx - TILE * 0.5) - snapFootX;
          charShadowCtx.save();
          charShadowCtx.translate(wfDx, -TILE);
          drawWireframeShadowSilhouette(
            charShadowCtx,
            pf,
            Boolean(peer.laying || peer.blinking),
            Boolean(peer.sitting),
            { pose: wfPose, step: wfStep, hurt: Boolean(peer.hurt) }
          );
          charShadowCtx.restore();
        }
        charShadowCtx.restore();
      }
    }

    // 4. Active Motion frames
    if (!peer.dead && resolved && resolved.motionOverlay) {
      drawMotionOverlayLayer(charShadowCtx, resolved.motionOverlay, pf, null, true);
    }

    // 5. Front Wearables (BODY -> FACE -> HAT) & HOLDABLE
    if (!peer.dead && !peerHideGear) {
      if (wearBody && wearBody.type === 'WEARABLE' && wearBody._canvases && wearBody._canvases[0]) {
        drawAnimatedWearableSlot(charShadowCtx, 'BODY', wearBody, drawDim, pf, null, false);
      }
      if (wearFace && wearFace.type === 'WEARABLE' && wearFace._canvases && wearFace._canvases[0]) {
        drawAnimatedWearableSlot(charShadowCtx, 'FACE', wearFace, drawDim, pf, null, false);
      }
      if (wearHat && wearHat.type === 'WEARABLE' && wearHat._canvases && wearHat._canvases[0]) {
        drawAnimatedWearableSlot(charShadowCtx, 'HAT', wearHat, drawDim, pf, null, false);
      }
      if (holdSp && holdSp._canvases && holdSp._canvases[0]) {
        drawAnimatedHoldable(charShadowCtx, holdSp, drawDim, pf, null, false, {
          isRemote: true,
          swingTimer: peer.swingTimer || 0
        });
      }
    }

    const shadowAlpha = (peer.dead ? 0.62 : 1) * (pArrPose ? pArrPose.alpha : 1);
    blitMaskedCharShadow(boxX, boxY, shadowAlpha);
  }
}

export function drawPlayer(alpha) {
  const px = player.prevX + (player.x - player.prevX) * alpha;
  const py = player.prevY + (player.y - player.prevY) * alpha;
  const footCx = px + player.w * 0.5;
  const footY = py + player.h;

  const bodySp = state.equippedBodyId ? getSpriteById(state.equippedBodyId) : null;
  const wearSlots = getEquippedWearableSprites();
  const holdSp = state.equippedHoldableId ? getSpriteById(state.equippedHoldableId) : null;
  const resolved = (bodySp || state.activeMotionId || player.laying) ? resolveBodyPose(bodySp) : null;
  const drawDim = resolved ? resolved.size : TILE;

  // Evaluate active character transition (warp_out, warp_in, enter, leave, logoff)
  let ct = worldFX.charTransition;
  let ctProg = 1;
  let ctPose = null;
  if (ct) {
    ctProg = (state.uiTime - ct.startUiTime) / Math.max(0.1, ct.duration || 0.5);
    if (ctProg >= 1) {
      if (ct.holdHiddenAfter) {
        return;
      }
      const onDone = ct.onComplete;
      worldFX.charTransition = null;
      ct = null;
      if (typeof onDone === 'function') onDone();
    } else if (ctProg >= 0) {
      ctPose = evalCharTransitionPose(ct.kind, ctProg, drawDim, player.facing);
    }
  }

  // Dedicated Death Animation rendering during the 3-second revival countdown (intact SIT cel, clean pixel-masked flash)
  if (player.dead) {
    const centerX = px + player.w * 0.5;
    const centerY = py + player.h * 0.5;
    const revivePulse = player.deathTimer < 0.45 ? (0.55 + 0.45 * Math.sin(state.uiTime * 22)) : 1;
    const baseAlpha = clamp(0.55 + (player.deathTimer / Math.max(0.1, player.deathMaxTimer)) * 0.45, 0.45, 1);
    const flashTint = player.damageFlashTimer > 0
      ? (player.damageFlashKind === 'drown' ? 'rgba(116, 204, 245, 0.42)' : 'rgba(225, 78, 78, 0.48)')
      : null;

    wCtx.save();
    wCtx.translate(centerX, centerY);
    wCtx.rotate(player.deathAngle);
    wCtx.scale(player.scaleX, player.scaleY);
    wCtx.globalAlpha = clamp(baseAlpha * revivePulse, 0.08, 1);

    if (resolved && resolved.canvas) {
      const flipH = player.facing < 0 ? -1 : 1;
      if (flipH < 0) wCtx.scale(-1, 1);
      // Feet-aligned local offset prevents 29x29 BODY sprites from popping down or burying into the floor on death
      const localY = -(drawDim - player.h * 0.5);
      drawSpriteWithOptionalTint(wCtx, resolved.canvas, -drawDim * 0.5, localY, drawDim, drawDim, flashTint);
    } else {
      wCtx.save();
      wCtx.translate(-TILE * 0.5, -TILE * 0.5);
      drawDefaultWireframe(wCtx, TILE, TILE, player.facing, true, flashTint, false, { pose: 'DEAD' });
      wCtx.restore();
    }

    wCtx.restore();
    return;
  }

  wCtx.save();
  wCtx.translate(footCx, footY);

  if (ct && ctPose) {
    drawCharTransitionBackdrop(wCtx, ctPose, drawDim, ct.color, ct.light);
    if (ctPose.hidden || ctPose.alpha <= 0.01) {
      drawCharTransitionForeground(wCtx, ct, ctPose, clamp(ctProg, 0, 1), drawDim);
      wCtx.restore();
      return;
    }
  }

  // Apply active character transition transform cleanly around feet (or center for CRT logoff)
  if (ct && ctPose) {
    wCtx.save();
    wCtx.globalAlpha *= ctPose.alpha;
    if (ctPose.centerAnchor) {
      const anchorY = -drawDim * 0.46;
      wCtx.translate(ctPose.offX, anchorY + ctPose.offY);
      if (Math.abs(ctPose.rot) > 0.002) wCtx.rotate(ctPose.rot);
      wCtx.scale(ctPose.scX, ctPose.scY);
      wCtx.translate(0, -anchorY);
    } else {
      wCtx.translate(ctPose.offX, ctPose.offY);
      if (Math.abs(ctPose.rot) > 0.002) {
        wCtx.translate(0, -drawDim * 0.5);
        wCtx.rotate(ctPose.rot);
        wCtx.translate(0, drawDim * 0.5);
      }
      wCtx.scale(ctPose.scX, ctPose.scY);
    }
  }

  // Gentle swimming bob & stroke tilt (combined smoothly with hurt knockback tilt & laying/sleeping 90 deg rotation)
  if (player.inLiquid && player.swimming && runtime.hurtFlash <= 0) {
    wCtx.translate(0, Math.sin(player.swimCycle * 2) * 0.9);
  }
  const rotatedLay = player.laying && !(resolved && resolved.customLayMotion);
  if (rotatedLay) {
    // Rotate idle sprite horizontally 90 deg with pixel-exact back alignment so character rests cleanly above the floor
    const lay = getSpriteLayMetrics(resolved && resolved.canvas, drawDim);
    const breath = 1 + Math.sin(state.simTime * 2.2) * 0.018;
    wCtx.translate(0, -(lay.backDist * breath));
    wCtx.rotate(player.facing >= 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
    wCtx.scale(breath, 1 / breath);
    wCtx.translate(0, lay.centerOffY);
  } else {
    const runTilt = (resolved && resolved.fallbackRunLean) ? (player.facing * 0.065) : 0;
    const bodyTilt = player.swimTilt + player.hurtAngle + runTilt;
    if (Math.abs(bodyTilt) > 0.004) {
      wCtx.translate(0, -player.h * 0.5);
      wCtx.rotate(bodyTilt);
      wCtx.translate(0, player.h * 0.5);
    }
  }

  // Pixel-masked impact tint during damage flash, followed by a gentle invulnerability shimmer
  const aliveFlashTint = player.damageFlashTimer > 0
    ? (player.damageFlashKind === 'drown' ? 'rgba(116, 204, 245, 0.42)' : 'rgba(225, 78, 78, 0.48)')
    : null;
  if (runtime.hurtFlash > 0 && player.damageFlashTimer <= 0) {
    wCtx.globalAlpha = 0.78 + 0.16 * Math.sin(state.uiTime * 28);
  }

  // Prune completed equip/unequip choreography once per player draw
  pruneExpiredEquipAnims();

  // Draw ridden MOUNTABLE underneath player (with juicy suspension squash-rebound when freshly mounted!)
  const mountAnim = getActiveGearAnim('MOUNT', false);
  if (runtime.mount) {
    const mSp = getSpriteById(runtime.mount.id);
    if (mSp && mSp.type === 'MOUNTABLE' && mSp._canvases && mSp._canvases[0]) {
      const mIdx = Math.floor(state.simTime * (mSp.fps || 6)) % mSp._canvases.length;
      let mScX = 1;
      let mScY = 1;
      let mTint = null;
      if (mountAnim && mountAnim.kind === 'equip') {
        const mp = clamp((state.uiTime - mountAnim.startUiTime) / mountAnim.duration, 0, 1);
        const bounce = mp > 0.22 ? Math.sin(((mp - 0.22) / 0.78) * Math.PI * 1.4) * (1 - mp) : 0;
        mScX = clamp(1 + bounce * 0.26, 0.82, 1.28);
        mScY = clamp(1 - bounce * 0.24, 0.74, 1.18);
        if (mp < 0.45) mTint = `rgba(255, 236, 192, ${(Math.pow(1 - mp / 0.45, 2) * 0.42).toFixed(3)})`;
      }
      const mSz = getSpriteWorldDrawSize(mSp);
      wCtx.save();
      wCtx.scale(mScX, mScY);
      if (player.facing < 0) wCtx.scale(-1, 1);
      drawSpriteWithOptionalTint(wCtx, mSp._canvases[mIdx], -mSz * 0.5, -mSz, mSz, mSz, mTint);
      wCtx.restore();
      wCtx.translate(0, -Math.round(mSz * 0.26));
    }
  }

  // Multi-channel Body Equip / Swap / Unequip & Gear transformation choreography
  const charTr = evalCharEquipTransform();
  const ba = charTr.ba;
  const animProg = charTr.animProg;
  const backAnim = getActiveGearAnim('BACK', false);
  const bodyWearAnim = getActiveGearAnim('BODY', false);
  const faceAnim = getActiveGearAnim('FACE', false);
  const hatAnim = getActiveGearAnim('HAT', false);
  const holdAnim = getActiveGearAnim('HOLD', false);

  // Pixel-masked golden respawn shimmer blended cleanly onto sprite pixels (zero square artifacts)
  let respawnTint = null;
  if (player.respawnTimer > 0) {
    const rp = clamp(1 - player.respawnTimer / 0.42, 0, 1);
    respawnTint = `rgba(255, 226, 168, ${Math.pow(1 - rp, 2) * 0.64})`;
  }
  const effectiveCharTint = aliveFlashTint || (ctPose && ctPose.tint) || charTr.tint || respawnTint;

  // BACK wearables (incoming + outgoing) render behind the body and stay attached during Body swaps!
  const hideMotionGear = Boolean(resolved && resolved.hideGear);
  if (!hideMotionGear && (wearSlots.BACK || (backAnim && backAnim.prev))) {
    wCtx.save();
    if (charTr.gearLiftY !== 0) wCtx.translate(0, charTr.gearLiftY);
    if (Math.abs(charTr.gearTilt) > 0.002) {
      wCtx.translate(0, -player.h * 0.5);
      wCtx.rotate(charTr.gearTilt);
      wCtx.translate(0, player.h * 0.5);
    }
    wCtx.scale(charTr.gearScaleX, charTr.gearScaleY);
    if (backAnim && backAnim.prev) {
      drawOutgoingGearVisual(wCtx, backAnim, drawDim, player.facing);
    }
    if (wearSlots.BACK && wearSlots.BACK._canvases && wearSlots.BACK._canvases[0]) {
      drawAnimatedWearableSlot(wCtx, 'BACK', wearSlots.BACK, drawDim, player.facing, backAnim, true);
    }
    wCtx.restore();
  }

  // Draw current player body / wireframe (when visible during transform)
  if (charTr.alpha > 0.01) {
    wCtx.save();
    if (charTr.liftY !== 0) wCtx.translate(0, charTr.liftY);
    if (Math.abs(charTr.tilt) > 0.002) {
      wCtx.translate(0, -player.h * 0.5);
      wCtx.rotate(charTr.tilt);
      wCtx.translate(0, player.h * 0.5);
    }
    wCtx.scale(charTr.scaleX, charTr.scaleY);
    if (charTr.alpha < 0.999) wCtx.globalAlpha *= charTr.alpha;

    // Main Character Sprite or Bare Translucent Wireframe Fallback
    if (!(resolved && resolved.hideBaseBody)) {
      const baseA = resolved && Number.isFinite(resolved.baseBodyAlpha) ? resolved.baseBodyAlpha : 1;
      if (baseA > 0.01) {
        wCtx.save();
        if (baseA < 0.999) wCtx.globalAlpha *= baseA;
        if (resolved && resolved.canvas) {
          wCtx.save();
          const flipH = resolved.flipClimb ? (player.facing > 0 ? -1 : 1) : (player.facing < 0 ? -1 : 1);
          if (flipH < 0) wCtx.scale(-1, 1);
          drawSpriteWithOptionalTint(wCtx, resolved.canvas, -drawDim * 0.5, -drawDim, drawDim, drawDim, effectiveCharTint);
          if (resolved.blinkOverlay) {
            drawSpriteWithOptionalTint(
              wCtx,
              resolved.blinkOverlay,
              -drawDim * 0.5 + (resolved.blinkOffX || 0),
              -drawDim + (resolved.blinkOffY || 0),
              drawDim,
              drawDim,
              effectiveCharTint
            );
          }
          if (resolved.talkOverlay) {
            drawSpriteWithOptionalTint(
              wCtx,
              resolved.talkOverlay,
              -drawDim * 0.5 + (resolved.talkOffX || 0),
              -drawDim + (resolved.talkOffY || 0),
              drawDim,
              drawDim,
              effectiveCharTint
            );
          }
          wCtx.restore();
        } else {
          const { wfPose, wfStep } = resolveWireframePoseState();
          wCtx.save();
          wCtx.translate(-TILE * 0.5, -TILE);
          drawDefaultWireframe(
            wCtx,
            TILE,
            TILE,
            player.facing,
            player.laying || player.blinkDur > 0 || charTr.equipBlink || state.windowUnfocused,
            effectiveCharTint,
            player.sitting,
            { pose: wfPose, step: wfStep, hurt: runtime.hurtFlash > 0 }
          );
          wCtx.restore();
        }
        wCtx.restore();
      }
    }

    // Active Body Motion frames (supports REPLACES BODY, overlay layering & SOFTLY APPEARS crossfade)
    if (resolved && resolved.motionOverlay) {
      drawMotionOverlayLayer(wCtx, resolved.motionOverlay, player.facing, effectiveCharTint, false);
    }

    wCtx.restore();
  }

  // Draw outgoing previous body / wireframe cleanly during Phase 1 of equip / swap / unequip
  if (charTr.showPrevBody && ba && ba.prev && charTr.prevBodyAlpha > 0.01) {
    const pv = ba.prev;
    const pDim = pv.size || TILE;
    wCtx.save();
    wCtx.globalAlpha *= charTr.prevBodyAlpha;
    if (charTr.prevBodyLiftY !== 0) wCtx.translate(0, charTr.prevBodyLiftY);
    if (Math.abs(charTr.prevBodyTilt) > 0.002) {
      wCtx.translate(0, -player.h * 0.5);
      wCtx.rotate(charTr.prevBodyTilt);
      wCtx.translate(0, player.h * 0.5);
    }
    wCtx.scale(charTr.prevBodyScaleX, charTr.prevBodyScaleY);
    if (!pv.isWireframe && pv.canvas) {
      if (player.facing < 0) wCtx.scale(-1, 1);
      drawSpriteWithOptionalTint(wCtx, pv.canvas, -pDim * 0.5, -pDim, pDim, pDim, charTr.prevBodyTint);
    } else {
      wCtx.translate(-TILE * 0.5, -TILE);
      drawDefaultWireframe(wCtx, TILE, TILE, player.facing, charTr.equipBlink, charTr.prevBodyTint);
    }
    wCtx.restore();
  }

  // Front wearables (BODY -> FACE -> HAT) & HOLDABLE stay smoothly attached through Body swaps AND play independent item animations!
  if (!hideMotionGear) {
    wCtx.save();
    if (charTr.gearLiftY !== 0) wCtx.translate(0, charTr.gearLiftY);
    if (Math.abs(charTr.gearTilt) > 0.002) {
      wCtx.translate(0, -player.h * 0.5);
      wCtx.rotate(charTr.gearTilt);
      wCtx.translate(0, player.h * 0.5);
    }
    wCtx.scale(charTr.gearScaleX, charTr.gearScaleY);

    const frontWearSpecs = [
      ['BODY', bodyWearAnim],
      ['FACE', faceAnim],
      ['HAT', hatAnim]
    ];
    for (let i = 0; i < frontWearSpecs.length; i++) {
      const [slotKey, wAnim] = frontWearSpecs[i];
      if (wAnim && wAnim.prev) {
        drawOutgoingGearVisual(wCtx, wAnim, drawDim, player.facing);
      }
      const wSp = wearSlots[slotKey];
      if (wSp && wSp._canvases && wSp._canvases[0]) {
        drawAnimatedWearableSlot(wCtx, slotKey, wSp, drawDim, player.facing, wAnim, true);
      }
    }

    // Outgoing stowed / swapped HOLDABLE + active incoming / held HOLDABLE
    if (holdAnim && holdAnim.prev) {
      drawOutgoingGearVisual(wCtx, holdAnim, drawDim, player.facing);
    }
    if (holdSp && holdSp._canvases && holdSp._canvases[0]) {
      drawAnimatedHoldable(wCtx, holdSp, drawDim, player.facing, holdAnim, true);
    }
    wCtx.restore();
  }

  // Crisp foot-level respawn ring + rising golden pixel motes on spawn / revival
  if (player.respawnTimer > 0) {
    const rp = clamp(1 - player.respawnTimer / 0.42, 0, 1);
    const ease = 1 - Math.pow(1 - rp, 3);
    const fade = (1 - rp) * (1 - rp);
    wCtx.save();
    const ringW = 6 + ease * (drawDim * 1.15);
    wCtx.globalAlpha = fade * 0.82;
    wCtx.fillStyle = '#ffd59a';
    wCtx.fillRect(-ringW * 0.5, -1.2, ringW, 1.4);
    wCtx.fillStyle = '#fff6e4';
    wCtx.fillRect(-ringW * 0.28, -1.2, ringW * 0.56, 1.0);
    for (let i = 0; i < 6; i++) {
      const ang = (Math.PI * 2 * i) / 6 + rp * 0.8;
      const rad = (drawDim * 0.22) + ease * 7;
      const mx = Math.cos(ang) * rad;
      const my = -2 - ease * (drawDim * 0.85 + (i % 3) * 3.5);
      wCtx.globalAlpha = fade * 0.9;
      wCtx.fillStyle = i % 2 === 0 ? '#ffd59a' : '#ffffff';
      wCtx.fillRect(mx - 0.7, my - 0.7, 1.4, 1.4);
    }
    wCtx.restore();
  }

  // Crisp ground aura ring, charge motes & sprite-colored pixel `+` sparkles for Body transform
  if (ba) {
    const p = animProg;
    const isUnequip = ba.kind === 'unequip';
    const originY = -drawDim * 0.52;
    const accent = (ba.colors && ba.colors.main) || '#f28c38';
    const bright = (ba.colors && ba.colors.bright) || '#fff4de';

    wCtx.save();
    // Double expanding pixel dust / aura ring at feet on takeoff / reveal
    const ringStart = ba.kind === 'equip' ? 0.24 : (ba.kind === 'swap' ? 0.30 : 0.04);
    const ringP = clamp((p - ringStart) / Math.max(0.2, 1 - ringStart), 0, 1);
    if (ringP > 0 && ringP < 1) {
      const rEase = 1 - Math.pow(1 - ringP, 3);
      const rFade = (1 - ringP) * (1 - ringP);
      const rw = 6 + rEase * (drawDim * 1.24);
      wCtx.globalAlpha = rFade * 0.82;
      wCtx.fillStyle = isUnequip ? '#9cc2e8' : accent;
      wCtx.fillRect(-rw * 0.5, -1.2, rw, 1.5);
      wCtx.fillStyle = isUnequip ? '#eaf3ff' : bright;
      wCtx.fillRect(-rw * 0.28, -1.2, rw * 0.56, 1.0);
      // Tiny outward dust kicks on both sides of the feet
      const dustX = 4 + rEase * (drawDim * 0.62);
      const dustY = -1.5 - Math.sin(ringP * Math.PI) * 2.4;
      wCtx.globalAlpha = rFade * 0.75;
      wCtx.fillStyle = isUnequip ? '#d4e6fa' : bright;
      wCtx.fillRect(-dustX - 0.7, dustY - 0.7, 1.4, 1.4);
      wCtx.fillRect(dustX - 0.7, dustY - 0.7, 1.4, 1.4);
    }

    // Eased pixel motes & `+` glints (with brief inward charge-gather during Phase 1 of equip!)
    const moteStart = (ba.kind === 'equip' && ba.prev) ? 0.24 : (ba.kind === 'swap' ? 0.30 : 0.04);
    for (let i = 0; i < ba.sparks.length; i++) {
      const spk = ba.sparks[i];
      if (spk.inward && ba.prev && p < 0.32) {
        const ip = clamp(p / 0.28, 0, 1);
        const rad = spk.dist * (1 - ip * ip);
        const mx = Math.cos(spk.ang + ip * 0.7) * rad;
        const my = originY + Math.sin(spk.ang + ip * 0.7) * rad * 0.75;
        wCtx.globalAlpha = Math.sin(ip * Math.PI) * 0.85;
        drawPixelSparkle(wCtx, mx, my, spk.size * 0.85, spk.color, 'dot');
        continue;
      }
      const spP = clamp((p - moteStart - (spk.delay || 0)) / Math.max(0.18, 1 - moteStart - (spk.delay || 0)), 0, 1);
      if (spP <= 0 || spP >= 1) continue;
      const ease = 1 - Math.pow(1 - spP, 3);
      const fade = (1 - spP) * (1 - spP);
      const swirl = (ba.kind === 'swap' ? 0.55 : 0.22) * ease;
      const mx = Math.cos(spk.ang + swirl) * spk.dist * ease;
      const my = originY + Math.sin(spk.ang + swirl) * spk.dist * 0.74 * ease + spk.rise * ease;
      wCtx.globalAlpha = fade * 0.96;
      drawPixelSparkle(wCtx, mx, my, spk.size * (1 - spP * 0.3), spk.color, spk.shape);
    }
    wCtx.restore();
  }

  // Independent per-slot gear sparkles (HAT, FACE, BODY, BACK, HOLD, MOUNT)
  if (worldFX.gearAnims && worldFX.gearAnims.length > 0) {
    for (let i = 0; i < worldFX.gearAnims.length; i++) {
      drawGearAnimSparks(wCtx, worldFX.gearAnims[i], drawDim, player.facing);
    }
  }

  if (ct && ctPose) {
    wCtx.restore();
    drawCharTransitionForeground(wCtx, ct, ctPose, clamp(ctProg, 0, 1), drawDim);
  }

  wCtx.restore();
}

export function drawWorldFX() {
  const invZ = 1 / camera.zoom;

  // 0. Harmless decorative launched Motion FX sprites
  if (runtime.motionFxProjectiles.length > 0) {
    wCtx.save();
    wCtx.imageSmoothingEnabled = false;
    for (let i = 0; i < runtime.motionFxProjectiles.length; i++) {
      const p = runtime.motionFxProjectiles[i];
      if (!p.canvas) continue;
      const fade = clamp(p.life / Math.max(0.1, p.maxLife), 0, 1);
      wCtx.save();
      wCtx.globalAlpha = Math.min(1, fade * 1.4);
      wCtx.translate(p.x, p.y);
      wCtx.rotate(p.rot || 0);
      wCtx.drawImage(p.canvas, -p.size * 0.5, -p.size * 0.5, p.size, p.size);
      wCtx.restore();
    }
    wCtx.restore();
  }

  // 0b. World-space outgoing Dynamic Companion dismiss & Mountable dismount spring-off visuals
  if (worldFX.gearAnims && worldFX.gearAnims.length > 0) {
    for (let i = 0; i < worldFX.gearAnims.length; i++) {
      const ga = worldFX.gearAnims[i];
      if (!ga || (ga.slot !== 'COMPANION' && ga.slot !== 'MOUNT')) continue;
      if ((ga.kind !== 'unequip' && ga.kind !== 'swap') || !ga.prev || !ga.prev.canvas) continue;
      const p = clamp((state.uiTime - ga.startUiTime) / ga.duration, 0, 1);
      const outSpan = ga.kind === 'swap' ? 0.58 : 1.0;
      if (p >= outSpan) continue;
      const q = clamp(p / outSpan, 0, 1);
      const ease = 1 - Math.pow(1 - q, 2.2);
      const fade = Math.pow(1 - q, 1.35);
      if (fade <= 0.01) continue;

      const pv = ga.prev;
      const sz = pv.size || TILE;
      const wx = Number.isFinite(ga.wx) ? ga.wx : (player.x + player.w * 0.5);
      const wy = Number.isFinite(ga.wy) ? ga.wy : (player.y + player.h);
      const f = (ga.facing || 1) < 0 ? -1 : 1;

      wCtx.save();
      wCtx.imageSmoothingEnabled = false;
      if (ga.slot === 'COMPANION') {
        const liftY = -ease * 9.5;
        const sc = clamp(1 - ease * 0.65, 0.2, 1.1);
        const rot = f * ease * 0.75;
        const tint = `rgba(186, 222, 255, ${(0.22 + q * 0.58).toFixed(3)})`;
        wCtx.globalAlpha = fade;
        wCtx.translate(wx, wy - sz * 0.5 + liftY);
        wCtx.rotate(rot);
        wCtx.scale(f * sc, sc);
        drawSpriteWithOptionalTint(wCtx, pv.canvas, -sz * 0.5, -sz * 0.5, sz, sz, tint);
        wCtx.restore();

        // Swirling dismiss pixel sparkles at the companion's departure point
        if (ga.sparks && ga.sparks.length > 0) {
          wCtx.save();
          for (let s = 0; s < ga.sparks.length; s++) {
            const spk = ga.sparks[s];
            const spP = clamp((q - (spk.delay || 0)) / Math.max(0.2, 1 - (spk.delay || 0)), 0, 1);
            if (spP <= 0 || spP >= 1) continue;
            const sEase = 1 - Math.pow(1 - spP, 3);
            const sFade = (1 - spP) * (1 - spP);
            const ang = spk.ang + sEase * 0.9;
            const mx = wx + Math.cos(ang) * spk.dist * sEase;
            const my = (wy - sz * 0.5) + Math.sin(ang) * spk.dist * 0.75 * sEase + spk.rise * sEase;
            wCtx.globalAlpha = sFade * 0.94;
            drawPixelSparkle(wCtx, mx, my, spk.size * (1 - spP * 0.3), spk.color, spk.shape);
          }
          wCtx.restore();
        }
      } else {
        // Dismounted MOUNTABLE rebounds elastically and fades cleanly
        const scX = 1 - Math.sin(q * Math.PI) * 0.14;
        const scY = 1 + Math.sin(q * Math.PI) * 0.16;
        wCtx.globalAlpha = fade * 0.85;
        wCtx.translate(wx, wy);
        wCtx.scale(f * scX, scY);
        drawSpriteWithOptionalTint(wCtx, pv.canvas, -sz * 0.5, -sz, sz, sz, `rgba(216, 232, 250, ${(q * 0.45).toFixed(3)})`);
        wCtx.restore();
      }
    }
  }

  // 1. Build dissolve & smooth Undo/Redo vanish tiles (crisp micro-tilt crumble + corner brackets, zero harsh border box)
  if (worldFX.buildDissolves.length > 0) {
    wCtx.save();
    wCtx.imageSmoothingEnabled = false;
    wCtx.lineWidth = 1.2 * invZ;
    for (let i = worldFX.buildDissolves.length - 1; i >= 0; i--) {
      const d = worldFX.buildDissolves[i];
      const dur = d.duration || 0.21;
      const p = (state.uiTime - d.startUiTime) / dur;
      if (p >= 1) {
        worldFX.buildDissolves.splice(i, 1);
        continue;
      }
      const baseSz = d.size || TILE;
      const cx = d.tx * TILE + TILE * 0.5;
      const cy = d.ty * TILE + TILE - baseSz * 0.5;
      if (p < 0) {
        // Hold outgoing sprite smoothly until its staggered wave slice starts shrinking
        if (d.canvas) {
          wCtx.globalAlpha = 0.92;
          drawOrientedCanvas(wCtx, d.canvas, cx, cy, baseSz, baseSz, d.orient || 0);
        }
        continue;
      }
      const easeOut = 1 - Math.pow(1 - p, 3);
      const easeIn = p * p * p;
      const fade = Math.pow(1 - p, 1.5);
      const isErase = d.kind === 'erase';
      if (d.canvas) {
        const popBump = p < 0.2 ? Math.sin((p / 0.2) * Math.PI * 0.5) * 0.08 : 0;
        const sc = Math.max(0.12, (1 + popBump) * (1 - easeIn * 0.84));
        const sz = baseSz * sc;
        const tilt = isErase ? ((((d.tx * 7 + d.ty * 13) & 1) ? 1 : -1) * easeIn * 0.22) : 0;
        const dropY = isErase ? easeIn * 2.5 : 0;
        wCtx.globalAlpha = fade * 0.94;
        if (Math.abs(tilt) > 0.002) {
          const oTr = orientToTransform(d.orient || 0);
          drawAnimatedBrushSprite(wCtx, d.canvas, cx, cy + dropY, sz, oTr.rot * Math.PI * 0.5 + tilt, oTr.flip ? -1 : 1, 1);
        } else {
          drawOrientedCanvas(wCtx, d.canvas, cx, cy + dropY, sz, sz, d.orient || 0);
        }
        if (isErase) {
          // 4 tiny crisp pixel crumbs popping outward in the erased block's dominant colors
          wCtx.globalAlpha = fade * 0.88;
          const colA = d.color || '#d8a557';
          const colB = d.secondaryColor || colA;
          for (let c = 0; c < 4; c++) {
            const ang = Math.PI * 0.25 + c * Math.PI * 0.5 + ((d.tx + d.ty) & 3) * 0.18;
            const dist = 3.5 + easeOut * 6.5;
            const px = cx + Math.cos(ang) * dist;
            const py = cy + Math.sin(ang) * dist + p * p * 3.2;
            wCtx.fillStyle = (c & 1) === 0 ? colA : colB;
            wCtx.fillRect(px - 0.75, py - 0.75, 1.5, 1.5);
          }
        } else {
          // Clean corner brackets for Undo/Redo dissolve
          wCtx.globalAlpha = fade * 0.65;
          wCtx.strokeStyle = d.color || '#8ec8f6';
          drawPixelBrackets(wCtx, cx - sz * 0.5, cy - sz * 0.5, sz, sz, Math.max(2, sz * 0.24));
        }
      } else {
        const pad = easeOut * 4;
        wCtx.globalAlpha = fade * 0.8;
        wCtx.strokeStyle = d.color || '#cf5959';
        drawPixelBrackets(wCtx, d.tx * TILE + pad, d.ty * TILE + pad, Math.max(2, TILE - pad * 2), Math.max(2, TILE - pad * 2), 3.5);
      }
    }
    wCtx.restore();
  }

  // 2. Water surface splash ripples & crowns (single batched save/restore)
  if (worldFX.waterRipples.length > 0) {
    wCtx.save();
    for (let i = 0; i < worldFX.waterRipples.length; i++) {
      const r = worldFX.waterRipples[i];
      const p = clamp(r.timer / r.maxTimer, 0, 1);
      const ease = 1 - Math.pow(1 - p, 3);
      const rx = Math.max(2, r.maxRx * ease);
      const alpha = (1 - p) * (1 - p);

      // Main crisp expanding waterline wave (tinted to the liquid's dominant color)
      wCtx.globalAlpha = alpha * 0.9;
      wCtx.fillStyle = r.waveColor || '#e4f7ff';
      wCtx.fillRect(r.x - rx, r.y - 0.5, rx * 2, 1.2);
      // Outer wave crests
      wCtx.fillStyle = r.color || '#7ec3e8';
      wCtx.fillRect(r.x - rx - 1.5, r.y - 1.2, 2, 1.2);
      wCtx.fillRect(r.x + rx - 0.5, r.y - 1.2, 2, 1.2);

      // Brief splash crown plume on impact
      if (p < 0.45 && r.crownH > 2) {
        const cp = p / 0.45;
        const ch = r.crownH * Math.sin(cp * Math.PI);
        const cw = 3 + ease * 5;
        wCtx.globalAlpha = (1 - cp) * 0.78;
        wCtx.fillStyle = r.crownColor || '#d6f2ff';
        wCtx.fillRect(r.x - cw - 1, r.y - ch, 1.5, ch);
        wCtx.fillRect(r.x + cw - 0.5, r.y - ch, 1.5, ch);
        wCtx.fillRect(r.x - cw * 0.45, r.y - ch * 0.7, 1.5, ch * 0.7);
        wCtx.fillRect(r.x + cw * 0.45 - 1, r.y - ch * 0.7, 1.5, ch * 0.7);
      }
    }
    wCtx.restore();
  }

  // 3. Spacebar interact pulse (simple, subtle expanding ring)
  if (worldFX.interactRings.length > 0) {
    wCtx.save();
    wCtx.strokeStyle = '#ffffff';
    wCtx.lineWidth = 1 * invZ;
    for (let i = 0; i < worldFX.interactRings.length; i++) {
      const r = worldFX.interactRings[i];
      const p = clamp(r.timer / r.maxTimer, 0, 1);
      const ease = 1 - Math.pow(1 - p, 2);
      const fade = (1 - p) * (1 - p);
      const rad = 5 + ease * 9;
      wCtx.globalAlpha = fade * 0.52;
      wCtx.beginPath();
      wCtx.arc(r.x, r.y, rad, 0, Math.PI * 2);
      wCtx.stroke();
    }
    wCtx.restore();
  }

  // 4. World pixel particles (dust, splashes, bubbles, bounce sparks — single batched save/restore)
  if (worldFX.particles.length > 0) {
    wCtx.save();
    for (let i = 0; i < worldFX.particles.length; i++) {
      const pt = worldFX.particles[i];
      wCtx.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1);
      if (pt.zzz) {
        // Tiny crisp 3x4 pixel 'Z' sleep mote floating up from sleeping characters
        const zx = Math.round(pt.x);
        const zy = Math.round(pt.y);
        wCtx.fillStyle = pt.color || '#c9e4ff';
        wCtx.fillRect(zx - 1.5, zy - 2, 3, 0.9);
        wCtx.fillRect(zx + 0.3, zy - 1.1, 1.1, 0.9);
        wCtx.fillRect(zx - 0.8, zy - 0.2, 1.2, 0.9);
        wCtx.fillRect(zx - 1.5, zy + 0.7, 3, 0.9);
      } else if (pt.heart) {
        // Tiny crisp 5x4 pixel heart mote for Motion FX
        const hx = Math.round(pt.x);
        const hy = Math.round(pt.y);
        wCtx.fillStyle = pt.color || '#ff6b8b';
        wCtx.fillRect(hx - 2, hy - 1, 2, 2);
        wCtx.fillRect(hx + 1, hy - 1, 2, 2);
        wCtx.fillRect(hx - 1, hy, 3, 2);
        wCtx.fillRect(hx, hy + 2, 1, 1);
        if (pt.highlight) {
          wCtx.fillStyle = pt.highlight;
          wCtx.fillRect(hx - 1, hy - 1, 1, 1);
        }
      } else if (pt.note) {
        // Tiny crisp 4x5 pixel eighth-note mote for Motion FX
        const nx = Math.round(pt.x);
        const ny = Math.round(pt.y);
        wCtx.fillStyle = pt.color || '#ffd48c';
        wCtx.fillRect(nx - 1, ny + 1, 2, 2);
        wCtx.fillRect(nx + 1, ny - 2, 1, 4);
        wCtx.fillRect(nx + 2, ny - 2, 1, 2);
      } else if (pt.glimmer) {
        const baseA = clamp(pt.life / pt.maxLife, 0, 1);
        const tw = Math.sin(baseA * Math.PI);
        const gx = Math.round(pt.x);
        const gy = Math.round(pt.y);
        wCtx.globalAlpha = tw * 0.95;
        wCtx.fillStyle = '#ffffff';
        wCtx.fillRect(gx, gy, 1, 1);
        if (tw > 0.35) {
          const arm = tw > 0.72 && pt.size >= 1.4 ? 2 : 1;
          wCtx.globalAlpha = tw * 0.72;
          wCtx.fillStyle = pt.color || '#ffe8b8';
          wCtx.fillRect(gx - arm, gy, arm * 2 + 1, 1);
          wCtx.fillRect(gx, gy - arm, 1, arm * 2 + 1);
        }
      } else if (pt.bubble) {
        const baseA = clamp(pt.life / pt.maxLife, 0, 1);
        wCtx.globalAlpha = baseA * 0.55;
        wCtx.fillStyle = pt.color || '#7ec3e8';
        wCtx.fillRect(pt.x - pt.size * 0.5, pt.y - pt.size * 0.5, pt.size, pt.size);
        wCtx.globalAlpha = baseA;
        wCtx.fillStyle = pt.highlight || '#eef9ff';
        wCtx.fillRect(pt.x - pt.size * 0.5, pt.y - pt.size * 0.5, Math.max(0.8, pt.size * 0.5), Math.max(0.8, pt.size * 0.5));
      } else {
        wCtx.fillStyle = pt.color;
        if (pt.streak) {
          wCtx.fillRect(pt.x, pt.y, 1, 2);
          wCtx.fillRect(pt.x - 0.6, pt.y + 2, 1, 2);
        } else {
          wCtx.fillRect(pt.x - pt.size * 0.5, pt.y - pt.size * 0.5, pt.size, pt.size);
        }
      }
    }
    wCtx.restore();
  }
}

export function drawLocalizedBuildGrid() {
  if (camera.blueprintAlpha > 0.5) return;
  const alpha = camera.gridAlpha * camera.gridCursorAlpha * (1 - camera.blueprintAlpha);
  if (alpha < 0.01) return;

  const radius = 5;
  const centerTx = pointer.tileX;
  const centerTy = pointer.tileY;

  // Batch cells into 4 radial alpha rings (4 stroke calls instead of 121 individual strokeRect + string allocs)
  const ringMax = [1.5, 2.8, 4.1, 5.35];
  const ringAlpha = [0.22, 0.13, 0.065, 0.025];

  wCtx.save();
  wCtx.lineWidth = 1 / camera.zoom;
  wCtx.strokeStyle = '#e6eaf2';

  for (let r = 0; r < 4; r++) {
    const lo = r === 0 ? -1 : ringMax[r - 1];
    const hi = ringMax[r];
    const a = ringAlpha[r] * alpha;
    if (a < 0.008) continue;
    wCtx.globalAlpha = a;
    wCtx.beginPath();
    for (let ty = centerTy - radius; ty <= centerTy + radius; ty++) {
      for (let tx = centerTx - radius; tx <= centerTx + radius; tx++) {
        const dist = Math.hypot(tx - centerTx, ty - centerTy);
        if (dist > lo && dist <= hi) {
          wCtx.rect(tx * TILE, ty * TILE, TILE, TILE);
        }
      }
    }
    wCtx.stroke();
  }
  wCtx.restore();
}

export function drawBrushDimBadge(text, wx, wy, isErase = false) {
  const pos = worldToScreen(wx, wy);
  wCtx.save();
  wCtx.setTransform(viewport.dpr, 0, 0, viewport.dpr, 0, 0);
  wCtx.font = '16px "Pixellari", monospace';
  const padX = 8;
  const tw = Math.ceil(wCtx.measureText(text).width);
  const bw = tw + padX * 2;
  const bh = 24;
  const bx = clamp(Math.round(pos.sx + 10), 8, viewport.width - bw - 8);
  const by = clamp(Math.round(pos.sy - bh - 10), 46, viewport.height - bh - 8);

  wCtx.fillStyle = 'rgba(13, 14, 17, 0.94)';
  wCtx.fillRect(bx, by, bw, bh);
  wCtx.strokeStyle = isErase ? '#cf5959' : '#f28c38';
  wCtx.lineWidth = 1;
  wCtx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
  wCtx.fillStyle = isErase ? '#f2a4a4' : '#f6e4d2';
  wCtx.textBaseline = 'middle';
  wCtx.fillText(text, bx + padX, Math.round(by + bh * 0.5));
  wCtx.restore();
}

export function drawSpawnMarker(world) {
  if (state.mode !== 'BUILD' || camera.gridAlpha < 0.02) return;
  const sx = world.spawn.x * TILE;
  const sy = world.spawn.y * TILE;
  wCtx.save();
  wCtx.globalAlpha = 0.8 * camera.gridAlpha;
  wCtx.strokeStyle = '#f28c38';
  wCtx.lineWidth = 1 / camera.zoom;
  wCtx.strokeRect(sx + 2, sy + 2, TILE - 4, TILE - 4);
  wCtx.beginPath();
  wCtx.moveTo(sx + TILE * 0.5, sy - 2);
  wCtx.lineTo(sx + TILE * 0.5, sy + TILE + 2);
  wCtx.moveTo(sx - 2, sy + TILE * 0.5);
  wCtx.lineTo(sx + TILE + 2, sy + TILE * 0.5);
  wCtx.stroke();
  wCtx.restore();
}

/* =========================================================================
   ARCHITECTURAL BLUEPRINT SCHEMATIC OVERLAY (ACTIVE ONLY IN WIRE TOOL)
   Transforms the viewport into a crisp blueprint table displaying drafting
   grids, machine/logic IN & OUT connector pins, sensor rings, and live
   interactive wires. Smoothly fades out & hides everything when off WIRE.
   ========================================================================= */
function drawBlueprintOverlay(world, alpha, minTx, maxTx, minTy, maxTy) {
  const bp = camera.blueprintAlpha || 0;
  if (bp <= 0.004) return;

  const invZ = 1 / Math.max(0.5, camera.zoom);
  const tAnim = state.uiTime;
  const topLeft = screenToWorld(0, 0);
  const botRight = screenToWorld(viewport.width, viewport.height);

  wCtx.save();

  // 1. Deep architectural blueprint wash over the world canvas
  wCtx.fillStyle = `rgba(6, 23, 47, ${0.74 * bp})`;
  wCtx.fillRect(topLeft.wx - TILE, topLeft.wy - TILE, (botRight.wx - topLeft.wx) + TILE * 2, (botRight.wy - topLeft.wy) + TILE * 2);

  // 2. Full-viewport Blueprint Drafting Grid (1-tile fine + 4-tile major + crosshairs)
  const gMinX = Math.floor(topLeft.wx / TILE) - 1;
  const gMaxX = Math.ceil(botRight.wx / TILE) + 1;
  const gMinY = Math.floor(topLeft.wy / TILE) - 1;
  const gMaxY = Math.ceil(botRight.wy / TILE) + 1;

  wCtx.strokeStyle = `rgba(88, 194, 255, ${0.15 * bp})`;
  wCtx.lineWidth = invZ;
  wCtx.beginPath();
  for (let gx = gMinX; gx <= gMaxX; gx++) {
    if (gx % 4 === 0) continue;
    const wx = gx * TILE;
    wCtx.moveTo(wx, gMinY * TILE);
    wCtx.lineTo(wx, gMaxY * TILE);
  }
  for (let gy = gMinY; gy <= gMaxY; gy++) {
    if (gy % 4 === 0) continue;
    const wy = gy * TILE;
    wCtx.moveTo(gMinX * TILE, wy);
    wCtx.lineTo(gMaxX * TILE, wy);
  }
  wCtx.stroke();

  wCtx.strokeStyle = `rgba(126, 218, 255, ${0.32 * bp})`;
  wCtx.lineWidth = 1.15 * invZ;
  wCtx.beginPath();
  for (let gx = gMinX; gx <= gMaxX; gx++) {
    if (gx % 4 !== 0) continue;
    const wx = gx * TILE;
    wCtx.moveTo(wx, gMinY * TILE);
    wCtx.lineTo(wx, gMaxY * TILE);
  }
  for (let gy = gMinY; gy <= gMaxY; gy++) {
    if (gy % 4 !== 0) continue;
    const wy = gy * TILE;
    wCtx.moveTo(gMinX * TILE, wy);
    wCtx.lineTo(gMaxX * TILE, wy);
  }
  wCtx.stroke();

  // 3. Highlight every wireable node with Blueprint frame, IN/OUT sockets, sensor rings & badges
  const dragKey = pointer.wireStartKey || pointer.wirePickKey;
  let dragInfo = null;
  if (dragKey) {
    const dSep = dragKey.indexOf(',');
    if (dSep > 0) {
      dragInfo = getWireTileInfo(world, parseInt(dragKey.slice(0, dSep), 10), parseInt(dragKey.slice(dSep + 1), 10));
    }
  }
  const dragCanOut = isWireSourceInfo(dragInfo);
  const dragCanIn = isWireTargetInfo(dragInfo);

  const hoverWire = (pointer.hoverWireIdx >= 0 && Array.isArray(world.wires))
    ? world.wires[pointer.hoverWireIdx]
    : null;

  const visibleNodes = [];
  const seenNodeKeys = new Set();

  const bpMainEntries = collectVisibleLayerTiles(world, 'main', minTx - 2, maxTx + 2, minTy - 2, maxTy + 2, _visFallback);
  for (let i = 0; i < bpMainEntries.length; i++) {
    const e = bpMainEntries[i];
    const key = e.key;
    const id = e.id;
    if (!id || id === STARTER_TILE_ID) continue;
    const tx = e.tx;
    const ty = e.ty;
    const info = getMainTileInfo(world, tx, ty);
    const meta = getWireNodeMeta(info);
    if (!meta) continue;
    seenNodeKeys.add(key);

    const dyn = runtime.dynamics.get(key);
    const nx = (dyn && !dyn.exploded) ? dyn.x : (tx * TILE);
    const ny = (dyn && !dyn.exploded) ? dyn.y : (ty * TILE);
    const outOn = Boolean(
      runtime.activators.get(key) ||
      runtime.platePressed.has(key) ||
      runtime.timerOn.has(key) ||
      runtime.proxActive.has(key) ||
      (runtime.interactFrames.get(key) || 0) > 0 ||
      runtime.gateOutputs.get(key)
    );
    const inOn = runtime.poweredTargets.has(key);
    const isLit = outOn || inOn;
    const isDragStart = key === dragKey;
    const isCompatTarget = Boolean(
      dragKey && key !== dragKey &&
      ((dragCanOut && meta.canIn) || (dragCanIn && meta.canOut))
    );
    const isHoverWireEnd = Boolean(hoverWire && (hoverWire.from === key || hoverWire.to === key));

    visibleNodes.push({ key, tx, ty, nx, ny, info, meta, outOn, inOn, isLit, isDragStart, isCompatTarget, isHoverWireEnd });
  }

  // Also expose wireable bg-layer LIGHT tiles in Blueprint mode (O(visible chunks))!
  const bpBgEntries = collectVisibleLayerTiles(world, 'bg', minTx - 2, maxTx + 2, minTy - 2, maxTy + 2, _visFallback);
  for (let i = 0; i < bpBgEntries.length; i++) {
    const e = bpBgEntries[i];
    const key = e.key;
    if (seenNodeKeys.has(key)) continue;
    const id = e.id;
    if (!id || id === STARTER_TILE_ID) continue;
    const sp = getSpriteById(id);
    if (!sp || sp.type !== 'LIGHT') continue;
    const tx = e.tx;
    const ty = e.ty;
    const info = { tx, ty, key, id, sp, type: 'LIGHT', subType: sp.subType || 'LIGHT', orient: getTileOrient(world, 'bg', key), layer: 'bg' };
    const meta = getWireNodeMeta(info);
    if (!meta) continue;
    const inOn = runtime.poweredTargets.has(key);
    const isLit = isLightTileEnabled(key);
    const isDragStart = key === dragKey;
    const isCompatTarget = Boolean(dragKey && key !== dragKey && dragCanOut && meta.canIn);
    const isHoverWireEnd = Boolean(hoverWire && (hoverWire.from === key || hoverWire.to === key));
    visibleNodes.push({ key, tx, ty, nx: tx * TILE, ny: ty * TILE, info, meta, outOn: false, inOn, isLit, isDragStart, isCompatTarget, isHoverWireEnd });
  }

  // Pass 3a: PROXIMITY sensor rings beneath nodes
  for (let i = 0; i < visibleNodes.length; i++) {
    const n = visibleNodes[i];
    if (n.info.type === 'ACTIVATOR' && n.info.subType === 'PROXIMITY') {
      const rng = ((n.info.sp && n.info.sp.actOpts && n.info.sp.actOpts.range) || 4) * TILE;
      const cx = n.nx + TILE * 0.5;
      const cy = n.ny + TILE * 0.5;
      wCtx.save();
      wCtx.globalAlpha = bp * (n.outOn ? 0.85 : 0.48);
      wCtx.strokeStyle = n.outOn ? '#ffb85c' : '#56c7ff';
      wCtx.lineWidth = 1.15 * invZ;
      wCtx.setLineDash([4 * invZ, 3 * invZ]);
      wCtx.beginPath();
      wCtx.arc(cx, cy, rng, 0, Math.PI * 2);
      wCtx.stroke();
      wCtx.fillStyle = n.outOn ? 'rgba(255, 184, 92, 0.08)' : 'rgba(86, 199, 255, 0.05)';
      wCtx.fill();
      wCtx.restore();
    }
  }

  // Pass 3b: Node blueprint frames, subtle highlight fills & IN / OUT connector sockets
  for (let i = 0; i < visibleNodes.length; i++) {
    const n = visibleNodes[i];
    const roleCol = n.meta.role === 'SRC' ? '#ffba5a' : (n.meta.role === 'GATE' ? '#c59bff' : '#58d4ff');
    const borderCol = n.isDragStart
      ? '#ffffff'
      : (n.isHoverWireEnd ? '#ffe6a3' : (n.isLit ? '#66f2a8' : roleCol));

    wCtx.globalAlpha = bp * (n.isLit ? 0.24 : 0.14);
    wCtx.fillStyle = borderCol;
    wCtx.fillRect(n.nx, n.ny, TILE, TILE);

    wCtx.globalAlpha = bp * (n.isCompatTarget ? (0.72 + Math.sin(tAnim * 9) * 0.24) : 0.94);
    wCtx.strokeStyle = n.isCompatTarget ? '#7ef2ff' : borderCol;
    wCtx.lineWidth = ((n.isDragStart || n.isCompatTarget || n.isHoverWireEnd) ? 1.8 : 1.25) * invZ;
    wCtx.strokeRect(n.nx + 0.5, n.ny + 0.5, TILE - 1, TILE - 1);

    // Left IN connector socket
    if (n.meta.canIn) {
      const px = n.nx;
      const py = n.ny + TILE * 0.5;
      wCtx.globalAlpha = bp;
      wCtx.fillStyle = '#07172d';
      wCtx.fillRect(px - 2.6, py - 2.6, 5.2, 5.2);
      wCtx.fillStyle = n.inOn ? '#66f2a8' : '#58d4ff';
      wCtx.fillRect(px - 1.7, py - 1.7, 3.4, 3.4);
    }

    // Right OUT connector socket
    if (n.meta.canOut) {
      const px = n.nx + TILE;
      const py = n.ny + TILE * 0.5;
      wCtx.globalAlpha = bp;
      wCtx.fillStyle = '#07172d';
      wCtx.fillRect(px - 2.6, py - 2.6, 5.2, 5.2);
      wCtx.fillStyle = n.outOn ? '#ffdf85' : '#ff9d42';
      wCtx.fillRect(px - 1.7, py - 1.7, 3.4, 3.4);
    }
  }

  // 4. Crisp Blueprint Circuit Wires (curved traces, directional chevrons, pulse beads & clickable midpoint badges)
  const wires = Array.isArray(world.wires) ? world.wires : [];
  for (let i = 0; i < wires.length; i++) {
    const w = wires[i];
    const pa = getWireEndpointWorldCenter(world, w.from, alpha);
    const pb = getWireEndpointWorldCenter(world, w.to, alpha);
    if (!pa || !pb) continue;
    const curve = getWireCurvePoints(pa, pb);
    const isHov = pointer.hoverWireIdx === i;
    const isInv = Boolean(w.invert);
    const active = runtime.poweredWires.has(i);

    const strokeCol = isHov
      ? '#ffffff'
      : (active ? (isInv ? '#ff70b0' : '#ffba52') : (isInv ? '#b85086' : '#52b8f2'));

    // Dark blueprint casing for razor contrast over bright sprites
    wCtx.globalAlpha = bp * (isHov ? 0.96 : 0.86);
    wCtx.strokeStyle = '#061529';
    wCtx.lineWidth = (isHov ? 4.4 : 3.2) * invZ;
    wCtx.beginPath();
    wCtx.moveTo(pa.x, pa.y);
    wCtx.quadraticCurveTo(curve.cx, curve.cy, pb.x, pb.y);
    wCtx.stroke();

    // Main blueprint signal trace
    wCtx.globalAlpha = bp * (isHov || active ? 1 : 0.85);
    wCtx.strokeStyle = strokeCol;
    wCtx.lineWidth = (isHov ? 2.2 : (active ? 1.85 : 1.35)) * invZ;
    if (isInv) wCtx.setLineDash([4.5 * invZ, 2.5 * invZ]);
    wCtx.beginPath();
    wCtx.moveTo(pa.x, pa.y);
    wCtx.quadraticCurveTo(curve.cx, curve.cy, pb.x, pb.y);
    wCtx.stroke();
    wCtx.setLineDash([]);

    // Traveling luminous pulse beads when live signal flows
    if (active) {
      for (let b = 0; b < 2; b++) {
        const pFrac = ((tAnim * 1.35 + i * 0.23 + b * 0.5) % 1 + 1) % 1;
        const omt = 1 - pFrac;
        const bx = omt * omt * pa.x + 2 * omt * pFrac * curve.cx + pFrac * pFrac * pb.x;
        const by = omt * omt * pa.y + 2 * omt * pFrac * curve.cy + pFrac * pFrac * pb.y;
        wCtx.globalAlpha = bp;
        wCtx.fillStyle = isInv ? '#ffe3f1' : '#fff8e2';
        wCtx.fillRect(bx - 1.5, by - 1.5, 3, 3);
      }
    }

    // Directional arrowhead at t = 0.68 along curve
    const tArr = 0.68;
    const omtA = 1 - tArr;
    const ax = omtA * omtA * pa.x + 2 * omtA * tArr * curve.cx + tArr * tArr * pb.x;
    const ay = omtA * omtA * pa.y + 2 * omtA * tArr * curve.cy + tArr * tArr * pb.y;
    const txDir = 2 * omtA * (curve.cx - pa.x) + 2 * tArr * (pb.x - curve.cx);
    const tyDir = 2 * omtA * (curve.cy - pa.y) + 2 * tArr * (pb.y - curve.cy);
    const ang = Math.atan2(tyDir, txDir);
    const aSz = 3.2;
    wCtx.globalAlpha = bp;
    wCtx.fillStyle = strokeCol;
    wCtx.beginPath();
    wCtx.moveTo(ax + Math.cos(ang) * aSz, ay + Math.sin(ang) * aSz);
    wCtx.lineTo(ax + Math.cos(ang + 2.45) * aSz, ay + Math.sin(ang + 2.45) * aSz);
    wCtx.lineTo(ax + Math.cos(ang - 2.45) * aSz, ay + Math.sin(ang - 2.45) * aSz);
    wCtx.closePath();
    wCtx.fill();

    // Midpoint interactive node chip (shows '!' when inverted or glowing dot on hover)
    if (isInv || isHov) {
      wCtx.globalAlpha = bp;
      const chipR = isInv ? 3.8 : 2.8;
      wCtx.fillStyle = isInv ? '#4e1939' : '#0b294c';
      wCtx.fillRect(curve.mx - chipR, curve.my - chipR, chipR * 2, chipR * 2);
      wCtx.strokeStyle = isInv ? '#ff70b0' : '#ffffff';
      wCtx.lineWidth = invZ;
      wCtx.strokeRect(curve.mx - chipR, curve.my - chipR, chipR * 2, chipR * 2);
      if (isInv) {
        wCtx.fillStyle = '#ffe5f2';
        wCtx.fillRect(curve.mx - 0.6, curve.my - 2.4, 1.2, 2.8);
        wCtx.fillRect(curve.mx - 0.6, curve.my + 1.2, 1.2, 1.2);
      }
    }
  }

  // Pass 3c: Crisp 1:1 native 16px Pixellari node tags above each wireable block (screen-space aligned)
  if (camera.zoom >= 1.6) {
    wCtx.save();
    wCtx.setTransform(viewport.dpr, 0, 0, viewport.dpr, 0, 0);
    wCtx.textAlign = 'center';
    wCtx.textBaseline = 'middle';
    wCtx.font = '16px "Pixellari", monospace';
    for (let i = 0; i < visibleNodes.length; i++) {
      const n = visibleNodes[i];
      let label = n.meta.tag;
      if (n.info.type === 'ACTIVATOR' && n.info.subType === 'OR / RELAY') {
        const dly = n.info.sp && n.info.sp.actOpts && n.info.sp.actOpts.delay;
        if (dly > 0) label = `DLY ${dly}S`;
      } else if (n.info.type === 'ACTIVATOR' && n.info.subType === 'COUNTER') {
        const tgt = (n.info.sp && n.info.sp.actOpts && n.info.sp.actOpts.targetCount) || 3;
        const cSt = runtime.counterStates.get(n.key);
        label = `CNT ${cSt ? cSt.count : 0}/${tgt}`;
      } else if (n.info.type === 'ACTIVATOR' && n.info.subType === 'RANDOMIZER') {
        const ch = (n.info.sp && n.info.sp.actOpts && n.info.sp.actOpts.chance) || 50;
        label = `RND ${ch}%`;
      }
      const pos = worldToScreen(n.nx + TILE * 0.5, n.ny);
      const tw = Math.ceil(wCtx.measureText(label).width) + 10;
      const th = 20;
      const bx = Math.round(pos.sx - tw * 0.5);
      const by = Math.round(pos.sy - th - 4);
      wCtx.globalAlpha = bp * 0.92;
      wCtx.fillStyle = '#071b36';
      wCtx.fillRect(bx, by, tw, th);
      wCtx.strokeStyle = n.isLit ? '#66f2a8' : '#4fb7f2';
      wCtx.lineWidth = 1;
      wCtx.strokeRect(bx + 0.5, by + 0.5, tw - 1, th - 1);
      wCtx.fillStyle = n.isLit ? '#baffd8' : '#d6f1ff';
      wCtx.fillText(label, Math.round(bx + tw * 0.5), Math.round(by + th * 0.5));
    }
    wCtx.restore();
  }

  wCtx.restore();
}

function drawBlueprintScreenFrame() {
  const bp = camera.blueprintAlpha || 0;
  if (bp <= 0.004) return;
  const pad = 10;
  const len = 18;
  const sideW = state.menusHidden ? 0 : viewport.sidebarW;
  const topH = state.menusHidden ? 0 : viewport.topbarH;
  const x0 = pad;
  const y0 = topH + pad;
  const x1 = Math.max(x0 + 40, viewport.width - sideW - pad);
  const y1 = Math.max(y0 + 40, viewport.height - pad);

  wCtx.save();
  wCtx.setTransform(viewport.dpr, 0, 0, viewport.dpr, 0, 0);
  wCtx.globalAlpha = bp * 0.65;
  wCtx.strokeStyle = '#56c7ff';
  wCtx.lineWidth = 1.5;
  wCtx.beginPath();
  // Top-left
  wCtx.moveTo(x0, y0 + len); wCtx.lineTo(x0, y0); wCtx.lineTo(x0 + len, y0);
  // Top-right
  wCtx.moveTo(x1 - len, y0); wCtx.lineTo(x1, y0); wCtx.lineTo(x1, y0 + len);
  // Bottom-left
  wCtx.moveTo(x0, y1 - len); wCtx.lineTo(x0, y1); wCtx.lineTo(x0 + len, y1);
  // Bottom-right
  wCtx.moveTo(x1 - len, y1); wCtx.lineTo(x1, y1); wCtx.lineTo(x1, y1 - len);
  wCtx.stroke();
  wCtx.restore();
}

export function drawBrushPreview() {
  if (!pointer.inWorld || isAnyModalOpen() || runtime.spriteDragActive) return;
  if (state.mode === 'PLAY' && !pointer.action && !pointer.ctrlKey && pointer.hoverPeer) return;
  const activeAutoTs = (state.selectedTilesetId && state.selectedTilesetSlot === -1)
    ? (() => {
        const ts = getTilesetById(state.selectedTilesetId);
        return (ts && ts.mode === 'AUTOTILE') ? ts : null;
      })()
    : null;
  const playQuickEdit = state.mode === 'PLAY' && (Boolean(state.selectedSpriteId || state.selectedStructureId || activeAutoTs) || pointer.ctrlKey || pointer.action === 'erase');
  if (state.mode !== 'BUILD' && !playQuickEdit) return;
  if (pointer.action === 'pan') return;

  // Smoothly animate held brush rotation & horizontal card flip
  const anim = state.brushAnim;
  const dtUi = clamp(state.uiTime - (anim.lastUiTime || state.uiTime), 0, 0.05);
  anim.lastUiTime = state.uiTime;
  const rotK = 1 - Math.exp(-22 * dtUi);
  anim.angle += (anim.targetAngle - anim.angle) * rotK;
  if (Math.abs(anim.targetAngle - anim.angle) < 0.002) anim.angle = anim.targetAngle;
  const flipK = 1 - Math.exp(-20 * dtUi);
  anim.scaleX += (anim.targetScaleX - anim.scaleX) * flipK;
  if (Math.abs(anim.targetScaleX - anim.scaleX) < 0.004) anim.scaleX = anim.targetScaleX;

  const meta = getTileMeta(state.selectedSpriteId);

  // BUILD mode CAPTURE structure drag selection marquee
  if (pointer.action === 'captureBox') {
    const minX = Math.min(pointer.dragStartTx, pointer.tileX);
    const maxX = Math.max(pointer.dragStartTx, pointer.tileX);
    const minY = Math.min(pointer.dragStartTy, pointer.tileY);
    const maxY = Math.max(pointer.dragStartTy, pointer.tileY);
    const wTiles = maxX - minX + 1;
    const hTiles = maxY - minY + 1;
    const tooBig = wTiles > MAX_STRUCTURE_SPAN || hTiles > MAX_STRUCTURE_SPAN;
    const cnt = tooBig ? 0 : countTilesInBox(getActiveWorld(), minX, minY, maxX, maxY);

    wCtx.save();
    wCtx.fillStyle = tooBig ? 'rgba(207, 89, 89, 0.18)' : 'rgba(111, 211, 255, 0.16)';
    wCtx.fillRect(minX * TILE, minY * TILE, wTiles * TILE, hTiles * TILE);
    wCtx.strokeStyle = tooBig ? '#cf5959' : '#6fd3ff';
    wCtx.lineWidth = 1.5 / Math.max(0.5, camera.zoom);
    wCtx.setLineDash([4 / Math.max(0.5, camera.zoom), 3 / Math.max(0.5, camera.zoom)]);
    wCtx.strokeRect(minX * TILE, minY * TILE, wTiles * TILE, hTiles * TILE);
    wCtx.setLineDash([]);
    wCtx.restore();

    const badge = tooBig
      ? `MAX ${MAX_STRUCTURE_SPAN}×${MAX_STRUCTURE_SPAN}`
      : `CAPTURE ${wTiles}×${hTiles} · ${cnt}`;
    drawBrushDimBadge(badge, (maxX + 1) * TILE, minY * TILE, tooBig);
    return;
  }

  // BUILD mode active drag previews (RECT, LINE, ERASE BOX)
  if (pointer.action === 'eraseBox') {
    const minX = Math.min(pointer.dragStartTx, pointer.tileX);
    const maxX = Math.max(pointer.dragStartTx, pointer.tileX);
    const minY = Math.min(pointer.dragStartTy, pointer.tileY);
    const maxY = Math.max(pointer.dragStartTy, pointer.tileY);
    const wTiles = maxX - minX + 1;
    const hTiles = maxY - minY + 1;

    wCtx.save();
    wCtx.fillStyle = 'rgba(207, 89, 89, 0.22)';
    wCtx.fillRect(minX * TILE, minY * TILE, wTiles * TILE, hTiles * TILE);
    wCtx.strokeStyle = '#cf5959';
    wCtx.lineWidth = 1.5 / camera.zoom;
    wCtx.strokeRect(minX * TILE, minY * TILE, wTiles * TILE, hTiles * TILE);
    wCtx.restore();

    drawBrushDimBadge(`ERASE ${wTiles}x${hTiles}`, (maxX + 1) * TILE, minY * TILE, true);
    return;
  }

  if (pointer.action === 'rect' && activeAutoTs) {
    const pts = getWorldRectTiles(pointer.dragStartTx, pointer.dragStartTy, pointer.tileX, pointer.tileY, pointer.shiftKey);
    drawAutoTileGhost(wCtx, activeAutoTs, pts, drawBrushDimBadge);
    return;
  }

  if (pointer.action === 'rect' && meta && meta.canvas) {
    const pts = getWorldRectTiles(pointer.dragStartTx, pointer.dragStartTy, pointer.tileX, pointer.tileY, pointer.shiftKey);
    const minX = Math.min(pointer.dragStartTx, pointer.tileX);
    const maxX = Math.max(pointer.dragStartTx, pointer.tileX);
    const minY = Math.min(pointer.dragStartTy, pointer.tileY);
    const maxY = Math.max(pointer.dragStartTy, pointer.tileY);
    const wTiles = maxX - minX + 1;
    const hTiles = maxY - minY + 1;
    const brushSz = meta.sprite ? getSpriteWorldDrawSize(meta.sprite) : TILE;

    wCtx.save();
    wCtx.globalAlpha = 0.55;
    for (const [tx, ty] of pts) {
      drawAnimatedBrushSprite(wCtx, meta.canvas, tx * TILE + TILE * 0.5, ty * TILE + TILE - brushSz * 0.5, brushSz, anim.angle, anim.scaleX);
    }
    wCtx.globalAlpha = 0.9;
    wCtx.strokeStyle = '#f28c38';
    wCtx.lineWidth = 1.2 / camera.zoom;
    wCtx.strokeRect(minX * TILE, minY * TILE, wTiles * TILE, hTiles * TILE);
    wCtx.restore();

    drawBrushDimBadge(`${wTiles}x${hTiles}${pointer.shiftKey ? ' BOX' : ''}`, (maxX + 1) * TILE, minY * TILE, false);
    return;
  }

  if (pointer.action === 'line' && activeAutoTs) {
    const pts = getWorldLineTiles(pointer.dragStartTx, pointer.dragStartTy, pointer.tileX, pointer.tileY);
    drawAutoTileGhost(wCtx, activeAutoTs, pts, drawBrushDimBadge);
    return;
  }

  if (pointer.action === 'line' && meta && meta.canvas) {
    const pts = getWorldLineTiles(pointer.dragStartTx, pointer.dragStartTy, pointer.tileX, pointer.tileY);
    const brushSz = meta.sprite ? getSpriteWorldDrawSize(meta.sprite) : TILE;
    wCtx.save();
    wCtx.globalAlpha = 0.55;
    for (const [tx, ty] of pts) {
      drawAnimatedBrushSprite(wCtx, meta.canvas, tx * TILE + TILE * 0.5, ty * TILE + TILE - brushSz * 0.5, brushSz, anim.angle, anim.scaleX);
    }
    wCtx.globalAlpha = 0.85;
    wCtx.strokeStyle = '#f28c38';
    wCtx.lineWidth = 1 / camera.zoom;
    for (const [tx, ty] of pts) {
      wCtx.strokeRect(tx * TILE, ty * TILE, TILE, TILE);
    }
    wCtx.restore();

    drawBrushDimBadge(`LINE ${pts.length}`, (pointer.tileX + 1) * TILE, pointer.tileY * TILE, false);
    return;
  }

  // Idle hover preview in BUILD or live PLAY quick-place mode
  const tx = pointer.tileX;
  const ty = pointer.tileY;
  const effectiveTool = state.mode === 'BUILD' ? state.buildTool : 'STAMP';
  wCtx.save();
  if (effectiveTool === 'ERASE' || pointer.ctrlKey || pointer.action === 'erase') {
    wCtx.fillStyle = 'rgba(207, 89, 89, 0.22)';
    wCtx.fillRect(tx * TILE, ty * TILE, TILE, TILE);
    wCtx.strokeStyle = '#cf5959';
    wCtx.lineWidth = 1.25 / camera.zoom;
    wCtx.strokeRect(tx * TILE, ty * TILE, TILE, TILE);
    if (pointer.ctrlKey && state.selectedSpriteId && effectiveTool !== 'ERASE') {
      // Tiny diagonal delete mark so Ctrl+LeftClick erase is unmistakable while holding a block
      wCtx.globalAlpha = 0.72;
      wCtx.beginPath();
      wCtx.moveTo(tx * TILE + 4, ty * TILE + 4);
      wCtx.lineTo(tx * TILE + TILE - 4, ty * TILE + TILE - 4);
      wCtx.moveTo(tx * TILE + TILE - 4, ty * TILE + 4);
      wCtx.lineTo(tx * TILE + 4, ty * TILE + TILE - 4);
      wCtx.stroke();
    }
  } else if (effectiveTool === 'SPAWN') {
    wCtx.strokeStyle = '#f28c38';
    wCtx.lineWidth = 1.2 / camera.zoom;
    wCtx.strokeRect(tx * TILE + 2, ty * TILE + 2, TILE - 4, TILE - 4);
    wCtx.beginPath();
    wCtx.moveTo(tx * TILE + TILE * 0.5, ty * TILE);
    wCtx.lineTo(tx * TILE + TILE * 0.5, ty * TILE + TILE);
    wCtx.moveTo(tx * TILE, ty * TILE + TILE * 0.5);
    wCtx.lineTo(tx * TILE + TILE, ty * TILE + TILE * 0.5);
    wCtx.stroke();
  } else if (effectiveTool === 'WIRE' || effectiveTool === 'LINK') {
    const isWire = effectiveTool === 'WIRE';
    const isInvWire = isWire && Boolean(state.wireInvertMode);
    const accentCol = isWire ? (isInvWire ? '#ff70b0' : '#58d4ff') : '#8ec8f6';
    const startKey = isWire ? (pointer.wireStartKey || pointer.wirePickKey) : pointer.jointStartKey;
    if (startKey) {
      const sep = startKey.indexOf(',');
      const stx = parseInt(startKey.slice(0, sep), 10);
      const sty = parseInt(startKey.slice(sep + 1), 10);
      const sx = stx * TILE + TILE * 0.5;
      const sy = sty * TILE + TILE * 0.5;
      const ex = tx * TILE + TILE * 0.5;
      const ey = ty * TILE + TILE * 0.5;
      wCtx.strokeStyle = accentCol;
      wCtx.lineWidth = 1.8 / camera.zoom;
      wCtx.setLineDash([4 / camera.zoom, 2 / camera.zoom]);
      wCtx.beginPath();
      if (isWire) {
        const crv = getWireCurvePoints({ x: sx, y: sy }, { x: ex, y: ey });
        wCtx.moveTo(sx, sy);
        wCtx.quadraticCurveTo(crv.cx, crv.cy, ex, ey);
      } else {
        wCtx.moveTo(sx, sy);
        wCtx.lineTo(ex, ey);
      }
      wCtx.stroke();
      wCtx.setLineDash([]);
      wCtx.strokeRect(stx * TILE + 1, sty * TILE + 1, TILE - 2, TILE - 2);
    }
    wCtx.strokeStyle = accentCol;
    wCtx.lineWidth = 1.3 / camera.zoom;
    wCtx.strokeRect(tx * TILE + 1, ty * TILE + 1, TILE - 2, TILE - 2);
    wCtx.restore();
    let badgeTxt = isWire ? (isInvWire ? 'WIRE !' : 'WIRE') : `LINK: ${state.jointKind}`;
    if (isWire && !startKey && pointer.hoverWireIdx >= 0) {
      badgeTxt = 'LMB: INVERT | RMB: CUT';
    }
    drawBrushDimBadge(badgeTxt, (tx + 1) * TILE, ty * TILE, isInvWire);
    return;
  } else if (effectiveTool === 'CAPTURE') {
    wCtx.strokeStyle = '#6fd3ff';
    wCtx.lineWidth = 1.3 / Math.max(0.5, camera.zoom);
    wCtx.setLineDash([3 / Math.max(0.5, camera.zoom), 2 / Math.max(0.5, camera.zoom)]);
    wCtx.strokeRect(tx * TILE + 1, ty * TILE + 1, TILE - 2, TILE - 2);
    wCtx.setLineDash([]);
    wCtx.restore();
    drawBrushDimBadge('DRAG TO CAPTURE', (tx + 1) * TILE, ty * TILE, false);
    return;
  } else if (state.selectedStructureId) {
    const struct = getStructureById(state.selectedStructureId);
    wCtx.restore();
    if (struct) {
      drawStructureGhost(wCtx, struct, tx, ty, Boolean(state.structureFlipX), drawBrushDimBadge);
    }
    return;
  } else if (activeAutoTs) {
    wCtx.restore();
    drawAutoTileGhost(wCtx, activeAutoTs, [[tx, ty]], drawBrushDimBadge);
    return;
  } else if (meta && meta.canvas) {
    // Draw translucent preview frame (or crisp Farback horizon badge when placing a FARBACK emitter)
    if (meta.type === 'FARBACK') {
      wCtx.save();
      wCtx.globalAlpha = 0.76;
      wCtx.fillStyle = 'rgba(18, 25, 40, 0.82)';
      wCtx.fillRect(tx * TILE + 1, ty * TILE + 1, TILE - 2, TILE - 2);
      wCtx.strokeStyle = meta.subType === 'WORLD-WIDE' ? '#7fd3fc' : '#f28c38';
      wCtx.lineWidth = 1.2 / camera.zoom;
      wCtx.setLineDash([3 / camera.zoom, 2 / camera.zoom]);
      wCtx.strokeRect(tx * TILE + 1, ty * TILE + 1, TILE - 2, TILE - 2);
      wCtx.setLineDash([]);
      wCtx.fillStyle = '#b3c6de';
      wCtx.fillRect(tx * TILE + 3, ty * TILE + 12, 13, 3);
      wCtx.fillRect(tx * TILE + 5, ty * TILE + 9, 5, 3);
      wCtx.fillRect(tx * TILE + 10, ty * TILE + 7, 5, 5);
      wCtx.restore();
    } else if (meta.type === 'CAMERA' && meta.sprite) {
      drawSingleCameraGizmo(tx, ty, meta.sprite, false, 0.92);
    }
    // Scale-pop cursor preview right after pickup or rotate/flip
    let sc = 1;
    if (worldFX.cursorPickup) {
      const p = clamp((state.uiTime - worldFX.cursorPickup.startUiTime) / 0.2, 0, 1);
      sc += Math.sin(p * Math.PI) * 0.24;
    }
    const rotPopP = clamp((state.uiTime - anim.popStart) / 0.19, 0, 1);
    const rotPop = rotPopP < 1 ? Math.sin(rotPopP * Math.PI) : 0;
    sc += rotPop * 0.16;

    // Subtle mid-flip depth lift while card-flipping horizontally
    const flipMid = 1 - Math.min(1, Math.abs(anim.scaleX));
    const scaleY = 1 + flipMid * 0.10;
    const isBigBrush = meta.type === 'BIG_THING';
    const isDynBrush = meta.type === 'DYNAMIC' && meta.sprite && !isDynamicCompanion(meta.sprite);
    const isDefaultCamBrush = meta.type === 'CAMERA' && meta.sprite && !spriteHasCustomPixels(meta.sprite);
    const baseSz = (meta.sprite && !isDefaultCamBrush) ? getSpriteWorldDrawSize(meta.sprite) : TILE;
    const sz = baseSz * sc;
    const isOversize = baseSz !== TILE;
    const baseDx = tx * TILE - (baseSz - TILE) * 0.5;
    const baseDy = ty * TILE - (baseSz - TILE);
    const cx = baseDx + baseSz * 0.5;
    const cy = baseDy + baseSz * 0.5;
    const ox = cx - sz * 0.5;
    const oy = cy - sz * 0.5;
    const drawAngle = isBigBrush ? 0 : anim.angle;

    wCtx.globalAlpha = meta.type === 'LIQUID' && meta.sprite
      ? 0.68 * Math.max(0.18, getLiquidOpacity(meta.sprite))
      : 0.68;
    if (isDynBrush && meta.sprite._canvases) {
      for (let ci = 0; ci < meta.sprite._canvases.length; ci++) {
        if (meta.sprite._canvases[ci]) {
          drawAnimatedBrushSprite(wCtx, meta.sprite._canvases[ci], cx, cy, sz, drawAngle, anim.scaleX, scaleY);
        }
      }
    } else {
      const brushCanvas = (meta.type === 'CAMERA' && meta.sprite && !spriteHasCustomPixels(meta.sprite))
        ? getCameraGadgetCanvas(meta.subType === 'MOVIE CAMERA')
        : meta.canvas;
      drawAnimatedBrushSprite(wCtx, brushCanvas, cx, cy, sz, drawAngle, anim.scaleX, scaleY);
      if (isBigBrush && meta.subType === 'BACK + FRONT' && meta.sprite && meta.sprite._canvases && meta.sprite._canvases[1]) {
        drawAnimatedBrushSprite(wCtx, meta.sprite._canvases[1], cx, cy, sz, drawAngle, anim.scaleX, scaleY);
      }
    }

    wCtx.globalAlpha = 0.9;
    const isFlippedSide = state.brushOrient >= 4;
    wCtx.strokeStyle = (rotPop > 0.05 && isFlippedSide) ? '#7fd3fc' : '#f28c38';
    wCtx.lineWidth = (1 + rotPop * 0.5) / camera.zoom;
    wCtx.strokeRect(ox, oy, sz, sz);
    if (isOversize) {
      wCtx.globalAlpha = 0.55;
      wCtx.strokeStyle = '#ffffff';
      wCtx.lineWidth = 0.9 / camera.zoom;
      wCtx.strokeRect(tx * TILE + 1, ty * TILE + 1, TILE - 2, TILE - 2);
    }

    // Crisp micro-sparks radiating around the block on each rotate / flip click
    if (anim.sparks && anim.sparks.length > 0) {
      let alive = 0;
      for (let i = 0; i < anim.sparks.length; i++) {
        const spk = anim.sparks[i];
        const spP = (state.uiTime - spk.startUiTime) / 0.22;
        if (spP >= 1 || spP < 0) continue;
        alive++;
        const ease = 1 - Math.pow(1 - spP, 3);
        const rad = TILE * 0.45 + spk.dist * ease;
        const sx = cx + Math.cos(spk.ang + ease * 0.7) * rad;
        const sy = cy + Math.sin(spk.ang + ease * 0.7) * rad;
        wCtx.globalAlpha = (1 - spP) * 0.92;
        wCtx.fillStyle = spk.color || '#f28c38';
        wCtx.fillRect(sx - 0.8, sy - 0.8, 1.6, 1.6);
      }
      if (alive === 0) anim.sparks.length = 0;
    }

    wCtx.restore();

    // Floating orientation pill right above cursor while rotating / flipping
    if (state.uiTime < anim.labelUntil && anim.labelText) {
      drawBrushDimBadge(anim.labelText, (tx + 1) * TILE, ty * TILE, false);
    }
    return;
  } else {
    wCtx.strokeStyle = 'rgba(230, 234, 242, 0.45)';
    wCtx.lineWidth = 1 / camera.zoom;
    wCtx.strokeRect(tx * TILE, ty * TILE, TILE, TILE);
  }
  wCtx.restore();
}

function parseSpeechRuns(rawText) {
  const runs = [];
  const parts = String(rawText || '').split(/(\*\*[^*]+\*\*)/g);
  for (let i = 0; i < parts.length; i++) {
    const seg = parts[i];
    if (!seg) continue;
    if (seg.startsWith('**') && seg.endsWith('**') && seg.length > 4) {
      runs.push({ text: seg.slice(2, -2).toUpperCase(), emph: true });
    } else {
      runs.push({ text: seg, emph: false });
    }
  }
  return runs;
}

function wrapSpeechText(ctx, rawText, maxW) {
  const runs = parseSpeechRuns(rawText);
  const words = [];
  for (let i = 0; i < runs.length; i++) {
    const tokens = runs[i].text.split(/(\s+)/);
    for (let j = 0; j < tokens.length; j++) {
      if (tokens[j]) words.push({ text: tokens[j], emph: runs[i].emph });
    }
  }
  const lines = [];
  let cur = [];
  let curW = 0;
  for (let i = 0; i < words.length; i++) {
    const tok = words[i];
    const tw = ctx.measureText(tok.text).width;
    if (tw > maxW && tok.text.trim().length > 1) {
      // Break overly long unbroken words so text never overflows the speech box or viewport
      if (cur.length > 0) {
        lines.push({ runs: cur, width: curW });
        cur = [];
        curW = 0;
      }
      let chunk = '';
      let chunkW = 0;
      for (let c = 0; c < tok.text.length; c++) {
        const ch = tok.text[c];
        const cw = ctx.measureText(ch).width;
        if (chunk.length > 0 && chunkW + cw > maxW) {
          lines.push({ runs: [{ text: chunk, emph: tok.emph }], width: chunkW });
          chunk = ch;
          chunkW = cw;
        } else {
          chunk += ch;
          chunkW += cw;
        }
      }
      if (chunk.length > 0) {
        cur = [{ text: chunk, emph: tok.emph }];
        curW = chunkW;
      }
      continue;
    }
    if (cur.length > 0 && curW + tw > maxW && tok.text.trim().length > 0) {
      lines.push({ runs: cur, width: curW });
      cur = [tok];
      curW = tw;
    } else {
      if (cur.length === 0 && !tok.text.trim()) continue;
      cur.push(tok);
      curW += tw;
    }
  }
  if (cur.length > 0) lines.push({ runs: cur, width: curW });
  return lines.length > 0 ? lines : [{ runs: [{ text: String(rawText || ''), emph: false }], width: ctx.measureText(String(rawText || '')).width }];
}

let speechScratchCanvas = null;
let speechScratchCtx = null;

function renderSpeechBubbleArt(ctx, ox, oy, bw, bh, lines, padY, lineH, colors, maxChars = Infinity) {
  const { bg, border, fg, emph } = colors;

  // Crisp pixel drop shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
  ctx.fillRect(ox + 3, oy + 3, bw, bh);

  // Speech box body fill
  ctx.fillStyle = bg;
  ctx.fillRect(ox, oy, bw, bh);

  // Crisp 2px pixel border on all 4 sides
  ctx.fillStyle = border;
  ctx.fillRect(ox, oy, bw, 2); // top
  ctx.fillRect(ox, oy + bh - 2, bw, 2); // bottom
  ctx.fillRect(ox, oy, 2, bh); // left
  ctx.fillRect(ox + bw - 2, oy, 2, bh); // right

  // Crisp 24px Pixellari text lines (revealed progressively like a typewriter)
  ctx.font = '24px "Pixellari", monospace';
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  let remaining = maxChars;
  for (let l = 0; l < lines.length && remaining > 0; l++) {
    const line = lines[l];
    let tx = Math.round(ox + (bw - line.width) * 0.5);
    const ty = Math.round(oy + padY + l * lineH);
    for (let r = 0; r < line.runs.length && remaining > 0; r++) {
      const run = line.runs[r];
      const txt = remaining >= run.text.length ? run.text : run.text.slice(0, remaining);
      remaining -= txt.length;
      if (txt.length > 0) {
        ctx.fillStyle = run.emph ? emph : fg;
        ctx.fillText(txt, tx, ty);
      }
      tx += ctx.measureText(run.text).width;
    }
  }
}

function drawTypingDotsBubble(ctx, scrX, scrY, playW, clipTopY, borderColor, now) {
  const bw = 60;
  const bh = 30;
  const minX = 10;
  const maxX = Math.max(minX, playW - 10 - bw);
  const bx = Math.round(clamp(scrX - bw * 0.5, minX, maxX));
  const minHoldY = clipTopY + 10;
  const by = Math.round(clamp(scrY - bh - 10, minHoldY, viewport.height - bh - 16));
  if (by + bh + 6 < clipTopY || by > viewport.height + 20) return;

  // Pixel drop shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
  ctx.fillRect(bx + 3, by + 3, bw, bh);

  // Dark-studio speech box fill & crisp 2px border
  ctx.fillStyle = 'rgba(18, 20, 26, 0.96)';
  ctx.fillRect(bx, by, bw, bh);
  ctx.fillStyle = borderColor || '#e8dfd4';
  ctx.fillRect(bx, by, bw, 2);
  ctx.fillRect(bx, by + bh - 2, bw, 2);
  ctx.fillRect(bx, by, 2, bh);
  ctx.fillRect(bx + bw - 2, by, 2, bh);

  // 3 animated bouncing pixel dots
  const dotSize = 5;
  const gap = 8;
  const totalW = dotSize * 3 + gap * 2;
  const startX = Math.round(bx + (bw - totalW) * 0.5);
  const baseY = Math.round(by + (bh - dotSize) * 0.5 + 2);
  for (let d = 0; d < 3; d++) {
    const wave = Math.max(0, Math.sin(now * 6.8 - d * 1.15));
    const lift = Math.round(wave * 4);
    ctx.fillStyle = wave > 0.45 ? '#ffffff' : (wave > 0.12 ? '#ffd48c' : '#8b94a6');
    ctx.fillRect(startX + d * (dotSize + gap), baseY - lift, dotSize, dotSize);
  }
}

function drawLiveCreationBubble(ctx, scrX, scrY, playW, clipTopY, peer, now) {
  const live = peer && peer.createLive ? peer.createLive : null;
  const wellSize = 64;
  const pad = 5;
  const headH = 18;
  const bw = wellSize + pad * 2;
  const bh = headH + wellSize + pad;
  const bob = Math.round(Math.sin(now * 2.4 + (peer.id ? peer.id.charCodeAt(0) : 0)) * 1.5);
  const age = live && Number.isFinite(live.startedAt) ? Math.max(0, now - live.startedAt) : 1;
  const popIn = clamp(age / 0.2, 0, 1);
  const popEase = 1 - Math.pow(1 - popIn, 3);
  const popLift = Math.round((1 - popEase) * 6);
  // Pure world-anchored position directly above the creator (never clamped/stuck to screen edges)
  const bx = Math.round(scrX - bw * 0.5);
  const by = Math.round(scrY - bh - 10) + bob + popLift;
  if (bx + bw + 6 < 0 || bx - 4 > playW || by + bh + 6 < clipTopY || by - 4 > viewport.height) return;

  const strokeAge = live && Number.isFinite(live.updatedAt) ? Math.max(0, now - live.updatedAt) : 9;
  const strokePulse = strokeAge < 0.38 ? (1 - strokeAge / 0.38) : 0;

  ctx.save();
  if (popEase < 0.995) ctx.globalAlpha = popEase;

  // Crisp pixel drop shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
  ctx.fillRect(bx + 3, by + 3, bw, bh);

  // Dark-studio card frame
  ctx.fillStyle = 'rgba(18, 20, 26, 0.96)';
  ctx.fillRect(bx, by, bw, bh);
  const borderCol = strokePulse > 0.25 ? '#f28c38' : (peer.color || '#d98a2b');
  ctx.fillStyle = borderCol;
  ctx.fillRect(bx, by, bw, 2);
  ctx.fillRect(bx, by + bh - 2, bw, 2);
  ctx.fillRect(bx, by, 2, bh);
  ctx.fillRect(bx + bw - 2, by, 2, bh);

  // Header strip: pulsing live amber dot + object type label
  const dotPulse = 0.55 + 0.45 * Math.sin(now * 5.2);
  ctx.fillStyle = strokePulse > 0.2 ? '#ffd48c' : (dotPulse > 0.65 ? '#f28c38' : '#b86824');
  ctx.fillRect(bx + 6, by + 7, 4, 4);

  const label = (live && live.type) ? live.type.replace(/_/g, ' ').slice(0, 8) : 'CREATE';
  ctx.font = '12px "ArkPixel12", monospace';
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillStyle = strokePulse > 0.25 ? '#ffe1b0' : '#cfd6e4';
  ctx.save();
  ctx.beginPath();
  ctx.rect(bx + 13, by + 2, bw - 17, headH - 2);
  ctx.clip();
  ctx.fillText(label, bx + 13, by + 4);
  ctx.restore();

  // Checkerboard pixel preview well (64x64 CSS px -> exact integer 3x for 19px, 2x for 29px & 32px)
  const wx0 = bx + pad;
  const wy0 = by + headH;
  const chk = 8;
  for (let cy = 0; cy < wellSize; cy += chk) {
    for (let cx = 0; cx < wellSize; cx += chk) {
      ctx.fillStyle = (((cx / chk) + (cy / chk)) & 1) === 0 ? '#151820' : '#1c202b';
      ctx.fillRect(wx0 + cx, wy0 + cy, chk, chk);
    }
  }

  // Subtle well inner hairline border
  ctx.fillStyle = strokePulse > 0.25 ? 'rgba(242, 140, 56, 0.55)' : '#2c3242';
  ctx.fillRect(wx0 - 1, wy0 - 1, wellSize + 2, 1);
  ctx.fillRect(wx0 - 1, wy0 + wellSize, wellSize + 2, 1);
  ctx.fillRect(wx0 - 1, wy0, 1, wellSize);
  ctx.fillRect(wx0 + wellSize, wy0, 1, wellSize);

  if (live && live.canvas && live.hasPixels) {
    const srcW = Math.max(1, live.w || live.canvas.width || TILE);
    const srcH = Math.max(1, live.h || live.canvas.height || TILE);
    const maxDim = Math.max(srcW, srcH);
    const intScale = maxDim <= 32 ? Math.max(1, Math.floor(wellSize / maxDim)) : 0;
    const drawW = intScale ? (srcW * intScale) : Math.max(8, Math.round((srcW / maxDim) * wellSize));
    const drawH = intScale ? (srcH * intScale) : Math.max(8, Math.round((srcH / maxDim) * wellSize));
    const dx = wx0 + Math.floor((wellSize - drawW) * 0.5);
    const dy = wy0 + Math.floor((wellSize - drawH) * 0.5);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(live.canvas, dx, dy, drawW, drawH);
  } else {
    // Clean minimal animated drafting dots before the first brushstroke lands
    const dSz = 4;
    const gap = 7;
    const tot = dSz * 3 + gap * 2;
    const sx = wx0 + Math.round((wellSize - tot) * 0.5);
    const sy = wy0 + Math.round((wellSize - dSz) * 0.5) + 1;
    for (let d = 0; d < 3; d++) {
      const wave = Math.max(0, Math.sin(now * 5.4 - d * 1.1));
      const lift = Math.round(wave * 3);
      ctx.fillStyle = wave > 0.45 ? '#ffd48c' : (wave > 0.15 ? '#f28c38' : '#586175');
      ctx.fillRect(sx + d * (dSz + gap), sy - lift, dSz, dSz);
    }
  }

  ctx.restore();
}

function drawSpeechBubbles(alpha) {
  const now = state.uiTime;
  if (runtime.speechBubbles && runtime.speechBubbles.length > 0) {
    for (let i = runtime.speechBubbles.length - 1; i >= 0; i--) {
      if ((now - runtime.speechBubbles[i].createdAt) >= runtime.speechBubbles[i].duration) {
        runtime.speechBubbles.splice(i, 1);
      }
    }
  }

  const selfTyping = Boolean(!state.editorOpen && state.chatOpen && state.mode === 'PLAY' && !player.dead);
  const activeWorld = getActiveWorld();
  const myArea = activeWorld ? getWorldCanonicalAreaKey(activeWorld) : '';
  let anyPeerTyping = false;
  let anyPeerCreating = false;
  const showLiveCreate = state.showLiveCreateView !== false;
  if (runtime.remotePeers && runtime.remotePeers.size > 0) {
    for (const peer of runtime.remotePeers.values()) {
      if (!peer || peer.dead || peer.areaName !== myArea) continue;
      if (peer.typing) anyPeerTyping = true;
      if (showLiveCreate && peer.creating && peer.createLiveOn) anyPeerCreating = true;
    }
  }

  const hasBubbles = Boolean(runtime.speechBubbles && runtime.speechBubbles.length > 0);
  if (!hasBubbles && !selfTyping && !anyPeerTyping && !anyPeerCreating) return;

  const px = player.prevX + (player.x - player.prevX) * alpha;
  const py = player.prevY + (player.y - player.prevY) * alpha;
  const bodySp = state.equippedBodyId ? getSpriteById(state.equippedBodyId) : null;
  const playerTopOff = bodySp ? Math.max(TILE, bodySp.size) : TILE;
  const sideW = state.menusHidden ? 0 : viewport.sidebarW;
  const playW = Math.max(180, viewport.width - sideW);
  const clipTopY = state.menusHidden ? 0 : viewport.topbarH;
  const maxWrapW = Math.min(360, Math.max(140, playW - 56));
  const dpr = viewport.dpr || 1;

  wCtx.save();
  wCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  wCtx.imageSmoothingEnabled = false;
  // Clip cleanly below topbar & left of sidebar so floating bubbles fade softly out at the viewport boundary
  wCtx.beginPath();
  wCtx.rect(0, clipTopY, playW, Math.max(1, viewport.height - clipTopY));
  wCtx.clip();
  wCtx.font = '24px "Pixellari", monospace';
  wCtx.textBaseline = 'top';
  wCtx.textAlign = 'left';

  for (let i = 0; i < (runtime.speechBubbles ? runtime.speechBubbles.length : 0); i++) {
    const b = runtime.speechBubbles[i];
    const age = Math.max(0, now - b.createdAt);
    const holdDur = Number.isFinite(b.holdDur) ? b.holdDur : Math.max(1.2, b.duration - 1.45);
    const driftDur = Number.isFinite(b.driftDur) ? b.driftDur : 1.45;
    const fadeIn = clamp(age / 0.14, 0, 1);
    const driftT = age > holdDur ? clamp((age - holdDur) / Math.max(0.2, driftDur), 0, 1) : 0;
    // Smoothstep fade-out stays readable as the bubble lifts, then dissolves cleanly to 0
    const fadeOut = 1 - (driftT * driftT * (3 - 2 * driftT));
    const visAlpha = Math.min(fadeIn, fadeOut);
    if (visAlpha <= 0.01) continue;

    // Follow speaker smoothly while anchored (hold phase); freeze exact world origin on detach with zero jump
    let wx;
    let wy;
    if (!b.detached && driftT === 0) {
      if (b.target === 'player') {
        wx = px + player.w * 0.5;
        wy = py + player.h - playerTopOff - 8;
        b.anchorWx = wx;
        b.anchorWy = wy;
        b.anchorReady = true;
      } else if (b.target === 'peer') {
        const peer = b.peerId && runtime.remotePeers ? runtime.remotePeers.get(b.peerId) : null;
        if (peer) {
          const pBody = peer.bodyId ? getSpriteById(peer.bodyId) : null;
          const pTopOff = pBody ? Math.max(TILE, pBody.size || TILE) : TILE;
          wx = peer.x + TILE * 0.5;
          wy = peer.y + TILE - pTopOff - 8;
          b.anchorWx = wx;
          b.anchorWy = wy;
          b.anchorReady = true;
        } else {
          wx = Number.isFinite(b.anchorWx) ? b.anchorWx : b.wx;
          wy = Number.isFinite(b.anchorWy) ? b.anchorWy : (b.wy - 8);
        }
      } else {
        wx = Number.isFinite(b.anchorWx) ? b.anchorWx : b.wx;
        wy = Number.isFinite(b.anchorWy) ? b.anchorWy : (b.wy - 8);
        b.anchorReady = true;
      }
    } else {
      if (!b.detached) {
        b.detached = true;
      }
      if (!b.anchorReady) {
        if (b.target === 'player') {
          b.anchorWx = px + player.w * 0.5;
          b.anchorWy = py + player.h - playerTopOff - 8;
        } else if (b.target === 'peer') {
          const peer = b.peerId && runtime.remotePeers ? runtime.remotePeers.get(b.peerId) : null;
          if (peer) {
            const pBody = peer.bodyId ? getSpriteById(peer.bodyId) : null;
            const pTopOff = pBody ? Math.max(TILE, pBody.size || TILE) : TILE;
            b.anchorWx = peer.x + TILE * 0.5;
            b.anchorWy = peer.y + TILE - pTopOff - 8;
          } else {
            b.anchorWx = b.wx;
            b.anchorWy = b.wy - 8;
          }
        } else {
          b.anchorWx = b.wx;
          b.anchorWy = b.wy - 8;
        }
        b.anchorReady = true;
      }
      wx = Number.isFinite(b.anchorWx) ? b.anchorWx : b.wx;
      wy = Number.isFinite(b.anchorWy) ? b.anchorWy : (b.wy - 8);
    }
    const scr = worldToScreen(wx, wy);

    let wrap = b._wrapCache;
    if (!wrap || wrap.text !== b.text || wrap.maxWrapW !== maxWrapW) {
      const lines = wrapSpeechText(wCtx, b.text, maxWrapW);
      let maxLineW = 0;
      let totalChars = 0;
      for (let l = 0; l < lines.length; l++) {
        if (lines[l].width > maxLineW) maxLineW = lines[l].width;
        for (let r = 0; r < lines[l].runs.length; r++) {
          totalChars += lines[l].runs[r].text.length;
        }
      }
      wrap = { text: b.text, maxWrapW, lines, maxLineW, totalChars };
      b._wrapCache = wrap;
    }
    const { lines, maxLineW, totalChars } = wrap;

    const padX = 16;
    const padY = 10;
    const lineH = 28;
    const bw = Math.max(56, Math.ceil(maxLineW) + padX * 2);
    const bh = lines.length * lineH + padY * 2 - 4;

    const typeDur = Number.isFinite(b.typeDur) ? b.typeDur : clamp(totalChars * 0.036, 0.25, 2.6);
    const maxChars = (!b.detached && typeDur > 0 && age < typeDur)
      ? Math.max(1, Math.ceil((age / typeDur) * totalChars))
      : Infinity;

    // Ease-out pop-in lift + smooth bump-up when stacked + pure gentle upward ease-out float-away
    const popEase = 1 - Math.pow(1 - fadeIn, 3);
    const popLift = (1 - popEase) * 6;
    const bumpT = b.bumpStartAt > 0 ? clamp((now - b.bumpStartAt) / 0.22, 0, 1) : 1;
    const bumpEase = 1 - Math.pow(1 - bumpT, 3);
    const bumpY = (b.bumpStartY || 0) + ((b.bumpTargetY || 0) - (b.bumpStartY || 0)) * bumpEase;
    const floatEase = 1 - Math.pow(1 - driftT, 2);
    const floatY = -floatEase * 38;

    const minX = 10;
    const maxX = Math.max(minX, playW - 10 - bw);
    const bx = Math.round(clamp(scr.sx - bw * 0.5, minX, maxX));
    const minHoldY = clipTopY + 10;
    const baseBy = clamp(scr.sy - bh - 10, minHoldY, viewport.height - bh - 16);
    const by = Math.round(baseBy + popLift + bumpY + floatY);
    if (by + bh + 10 < clipTopY || by > viewport.height + 24) continue;

    const isThought = b.style === 'thought';
    const bFont = String(b.font || 'BLACKWHITE').toUpperCase();
    let bubbleBg = isThought ? 'rgba(20, 26, 38, 0.96)' : 'rgba(18, 20, 26, 0.96)';
    let bubbleBorder = b.accentColor || (isThought ? '#8ec8f6' : '#e8dfd4');
    let bubbleFg = isThought ? '#cde8ff' : '#f4eee6';
    let bubbleEmph = '#ffd48c';
    if (!isThought && bFont !== 'BLACKWHITE') {
      if (bFont === 'ACTION' || bFont === 'WILD') {
        bubbleBg = 'rgba(26, 16, 14, 0.96)';
        bubbleBorder = '#f28c38';
        bubbleFg = '#ffe7c4';
        bubbleEmph = '#ffb25c';
      } else if (bFont === 'BLACK' || bFont === 'INVERTED') {
        bubbleBg = 'rgba(240, 234, 224, 0.96)';
        bubbleBorder = '#1c2028';
        bubbleFg = '#14171d';
        bubbleEmph = '#b84c14';
      } else if (bFont === 'CUTE' || bFont === 'MELODIC') {
        bubbleBg = 'rgba(32, 20, 34, 0.95)';
        bubbleBorder = '#f09dc6';
        bubbleFg = '#ffe6f3';
        bubbleEmph = '#ffc6e3';
      } else if (bFont === 'FAINT') {
        bubbleBg = 'rgba(18, 20, 26, 0.72)';
        bubbleBorder = 'rgba(232, 223, 212, 0.52)';
        bubbleFg = '#b8c0cc';
      }
    }

    const colors = { bg: bubbleBg, border: bubbleBorder, fg: bubbleFg, emph: bubbleEmph };

    if (visAlpha >= 0.995) {
      renderSpeechBubbleArt(wCtx, bx, by, bw, bh, lines, padY, lineH, colors, maxChars);
    } else {
      // Composite box + shadow + text on one reusable scratch canvas so fading has ZERO shadow bleed-through
      const padS = 2;
      const needW = bw + padS * 2 + 4;
      const needH = bh + padS * 2 + 4;
      const pxW = Math.ceil(needW * dpr);
      const pxH = Math.ceil(needH * dpr);
      if (!speechScratchCanvas) {
        speechScratchCanvas = document.createElement('canvas');
        speechScratchCtx = speechScratchCanvas.getContext('2d');
      }
      if (speechScratchCanvas.width < pxW || speechScratchCanvas.height < pxH) {
        speechScratchCanvas.width = Math.max(speechScratchCanvas.width, pxW);
        speechScratchCanvas.height = Math.max(speechScratchCanvas.height, pxH);
      }
      speechScratchCtx.setTransform(1, 0, 0, 1, 0, 0);
      speechScratchCtx.clearRect(0, 0, pxW, pxH);
      speechScratchCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      speechScratchCtx.imageSmoothingEnabled = false;
      renderSpeechBubbleArt(speechScratchCtx, padS, padS, bw, bh, lines, padY, lineH, colors, maxChars);

      wCtx.save();
      wCtx.globalAlpha = visAlpha;
      wCtx.drawImage(speechScratchCanvas, 0, 0, pxW, pxH, bx - padS, by - padS, needW, needH);
      wCtx.restore();
    }
  }

  // Live 3-dot typing indicators sit steadily right above the speaker's head (older bubbles glide cleanly upward)
  if (selfTyping) {
    const scr = worldToScreen(px + player.w * 0.5, py + player.h - playerTopOff - 8);
    drawTypingDotsBubble(wCtx, scr.sx, scr.sy, playW, clipTopY, '#e8dfd4', now);
  }
  if (anyPeerTyping) {
    for (const peer of runtime.remotePeers.values()) {
      if (!peer || !peer.typing || peer.creating || peer.dead || peer.areaName !== myArea) continue;
      const pBody = peer.bodyId ? getSpriteById(peer.bodyId) : null;
      const pTopOff = pBody ? Math.max(TILE, pBody.size || TILE) : TILE;
      const scr = worldToScreen(peer.x + TILE * 0.5, peer.y + TILE - pTopOff - 8);
      drawTypingDotsBubble(wCtx, scr.sx, scr.sy, playW, clipTopY, peer.color || '#7be098', now);
    }
  }
  if (anyPeerCreating && showLiveCreate) {
    for (const peer of runtime.remotePeers.values()) {
      if (!peer || !peer.creating || !peer.createLiveOn || peer.dead || peer.areaName !== myArea) continue;
      const pBody = peer.bodyId ? getSpriteById(peer.bodyId) : null;
      const pTopOff = pBody ? Math.max(TILE, pBody.size || TILE) : TILE;
      const scr = worldToScreen(peer.x + TILE * 0.5, peer.y + TILE - pTopOff - 8);
      drawLiveCreationBubble(wCtx, scr.sx, scr.sy, playW, clipTopY, peer, now);
    }
  }

  wCtx.restore();
}

function drawSingleCameraGizmo(tx, ty, sp, isWired, emphasis = 0.5) {
  if (!sp || sp.type !== 'CAMERA') return;
  const opts = sp.camOpts || defaultCamOpts(sp.subType);
  const isMovie = sp.subType === 'MOVIE CAMERA';
  const accent = isMovie ? '#f28c38' : '#58d4ff';
  const invZ = 1 / Math.max(0.5, camera.zoom);

  const gx = (tx + 0.5) * TILE;
  const gy = (ty + 0.5) * TILE;
  const offX = Number(opts.offsetX) || 0;
  const offY = Number(opts.offsetY) || 0;
  const fx = (tx + 0.5 + offX) * TILE;
  const fy = (ty + 0.5 + offY) * TILE;

  const sideW = state.menusHidden ? 0 : viewport.sidebarW;
  const playW = Math.max(160, viewport.width - sideW);
  const playH = Math.max(120, viewport.height - (state.menusHidden ? 0 : viewport.topbarH));
  const camZoom = clamp(Number(opts.zoom) || 2.2, 1.0, 5.0);
  const frameW = playW / camZoom;
  const frameH = playH / camZoom;
  const left = fx - frameW * 0.5;
  const top = fy - frameH * 0.5;

  wCtx.save();

  // 1. Proximity trigger zone (hidden when controlled by Blueprint Wire)
  if (!isWired) {
    const rng = Math.max(2, Number(opts.range) || 8) * TILE;
    wCtx.globalAlpha = emphasis * 0.58;
    wCtx.strokeStyle = accent;
    wCtx.lineWidth = 1.15 * invZ;
    wCtx.setLineDash([5 * invZ, 4 * invZ]);
    if (opts.zoneShape === 'BOX') {
      wCtx.strokeRect(gx - rng, gy - rng, rng * 2, rng * 2);
      if (emphasis > 0.7) {
        wCtx.globalAlpha = 0.055;
        wCtx.fillStyle = accent;
        wCtx.fillRect(gx - rng, gy - rng, rng * 2, rng * 2);
      }
    } else {
      wCtx.beginPath();
      wCtx.arc(gx, gy, rng, 0, Math.PI * 2);
      wCtx.stroke();
      if (emphasis > 0.7) {
        wCtx.globalAlpha = 0.055;
        wCtx.fillStyle = accent;
        wCtx.fill();
      }
    }
    wCtx.setLineDash([]);
  }

  // 2. Aim vector line if framing center is offset from gadget tile
  if (offX !== 0 || offY !== 0) {
    wCtx.globalAlpha = emphasis * 0.85;
    wCtx.strokeStyle = '#ffd28a';
    wCtx.lineWidth = 1.1 * invZ;
    wCtx.setLineDash([3 * invZ, 3 * invZ]);
    wCtx.beginPath();
    wCtx.moveTo(gx, gy);
    wCtx.lineTo(fx, fy);
    wCtx.stroke();
    wCtx.setLineDash([]);
  }

  // 3. Camera Viewfinder Framing Rectangle (exact live viewport preview at target zoom)
  wCtx.globalAlpha = emphasis * 0.45;
  wCtx.strokeStyle = accent;
  wCtx.lineWidth = 1 * invZ;
  wCtx.setLineDash([4 * invZ, 4 * invZ]);
  wCtx.strokeRect(left, top, frameW, frameH);
  wCtx.setLineDash([]);

  // Optional cinema letterbox preview strips inside viewfinder
  if (opts.letterbox) {
    const lbH = frameH * 0.115;
    wCtx.globalAlpha = emphasis * 0.24;
    wCtx.fillStyle = '#08090c';
    wCtx.fillRect(left, top, frameW, lbH);
    wCtx.fillRect(left, top + frameH - lbH, frameW, lbH);
  }

  // Crisp viewfinder corner L-brackets
  const corner = Math.min(frameW * 0.16, frameH * 0.2, 20 * invZ);
  wCtx.globalAlpha = clamp(emphasis * 1.1, 0, 0.96);
  wCtx.strokeStyle = emphasis > 0.75 ? '#ffffff' : accent;
  wCtx.lineWidth = 1.8 * invZ;
  wCtx.beginPath();
  wCtx.moveTo(left, top + corner); wCtx.lineTo(left, top); wCtx.lineTo(left + corner, top);
  wCtx.moveTo(left + frameW - corner, top); wCtx.lineTo(left + frameW, top); wCtx.lineTo(left + frameW, top + corner);
  wCtx.moveTo(left, top + frameH - corner); wCtx.lineTo(left, top + frameH); wCtx.lineTo(left + corner, top + frameH);
  wCtx.moveTo(left + frameW - corner, top + frameH); wCtx.lineTo(left + frameW, top + frameH); wCtx.lineTo(left + frameW, top + frameH - corner);
  wCtx.stroke();

  // Center framing reticle crosshair
  const ret = 5 * invZ;
  wCtx.globalAlpha = emphasis * 0.85;
  wCtx.strokeStyle = accent;
  wCtx.lineWidth = 1.1 * invZ;
  wCtx.beginPath();
  wCtx.moveTo(fx - ret, fy); wCtx.lineTo(fx + ret, fy);
  wCtx.moveTo(fx, fy - ret); wCtx.lineTo(fx, fy + ret);
  wCtx.stroke();

  wCtx.restore();

  // Crisp screen-space label chip anchored directly above the camera gadget tile (always visible even for wide vistas)
  if (emphasis >= 0.45) {
    const pos = worldToScreen(gx, ty * TILE - 4);
    const kindTag = isMovie ? 'MOVIE' : 'CAM';
    const trigTag = isWired ? 'WIRED' : `R:${opts.range || 8}`;
    const label = `${kindTag} ${camZoom.toFixed(1)}X · ${trigTag}`;
    wCtx.save();
    wCtx.setTransform(viewport.dpr, 0, 0, viewport.dpr, 0, 0);
    wCtx.globalAlpha = clamp(emphasis * 1.05, 0, 0.96);
    wCtx.font = '16px "Pixellari", monospace';
    const tw = Math.ceil(wCtx.measureText(label).width);
    const bw = tw + 10;
    const bh = 20;
    const minBx = 8;
    const maxBx = Math.max(minBx, playW - bw - 8);
    const minBy = state.menusHidden ? 8 : (viewport.topbarH + 6);
    const maxBy = Math.max(minBy, viewport.height - bh - 8);
    const bx = Math.round(clamp(pos.sx - bw * 0.5, minBx, maxBx));
    const by = Math.round(clamp(pos.sy - bh, minBy, maxBy));
    wCtx.fillStyle = 'rgba(13, 15, 20, 0.92)';
    wCtx.fillRect(bx, by, bw, bh);
    wCtx.strokeStyle = accent;
    wCtx.lineWidth = 1;
    wCtx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
    wCtx.fillStyle = '#f4eee6';
    wCtx.textBaseline = 'middle';
    wCtx.fillText(label, bx + 5, Math.round(by + bh * 0.5));
    wCtx.restore();
  }
}

function drawCameraGizmos(world) {
  if (state.mode !== 'BUILD' && camera.gridAlpha < 0.08) return;
  const cams = runtime.cameras;
  if (!cams || cams.length === 0) return;

  for (let i = 0; i < cams.length; i++) {
    const cam = cams[i];
    const sp = getSpriteById(cam.id);
    if (!sp || sp.type !== 'CAMERA') continue;
    const isHovered = pointer.inWorld && pointer.tileX === cam.tx && pointer.tileY === cam.ty;
    const isSelected = state.selectedSpriteId === cam.id;
    const isWired = runtime.wiredTargets.has(cam.key);
    const emphasis = isHovered ? 0.95 : (isSelected ? 0.68 : (cams.length <= 3 ? 0.46 : 0.28));
    drawSingleCameraGizmo(cam.tx, cam.ty, sp, isWired, emphasis);
  }
}

function drawCameraLetterbox() {
  const a = camera.letterboxAlpha || 0;
  if (a <= 0.004) return;
  const ease = 1 - Math.pow(1 - clamp(a, 0, 1), 3);
  const topY = state.menusHidden ? 0 : viewport.topbarH;
  const viewH = Math.max(120, viewport.height - topY);
  const barH = Math.round(clamp(viewH * 0.115, 24, 84) * ease);
  if (barH <= 0) return;

  // Span full canvas width (and top from y=0 behind opaque topbar/sidebar) so bars never show a gap or clip at any screen/DPI size or TAB slide
  const fullW = viewport.width;
  const topBarBottom = topY + barH;

  wCtx.save();
  wCtx.setTransform(viewport.dpr, 0, 0, viewport.dpr, 0, 0);
  wCtx.fillStyle = '#08090c';
  wCtx.fillRect(0, 0, fullW, topBarBottom);
  wCtx.fillRect(0, viewport.height - barH, fullW, barH);
  wCtx.fillStyle = 'rgba(242, 140, 56, 0.28)';
  wCtx.fillRect(0, topBarBottom - 1, fullW, 1);
  wCtx.fillRect(0, viewport.height - barH, fullW, 1);

  if (barH >= 20 && camera.activeCamSubType === 'MOVIE CAMERA' && camera.activeCamName && ease > 0.45) {
    wCtx.globalAlpha = ease * 0.78;
    wCtx.font = '16px "Pixellari", monospace';
    wCtx.fillStyle = '#d8dee9';
    wCtx.textBaseline = 'middle';
    wCtx.fillText(camera.activeCamName, 16, topY + Math.round(barH * 0.5));
  }
  wCtx.restore();
}

/* =========================================================================
   REALTIME HANGOUT REMOTE PEER AVATARS & SCREEN-SPACE NAME / CHAT OVERLAYS
   ========================================================================= */
function resolvePeerBodyPose(bodySp, peer) {
  let motionOverlay = null;
  let hideBaseBody = false;
  let baseBodyAlpha = 1;
  const hideGear = false;

  if (peer.motionId && !peer.dead) {
    const mSp = getSpriteById(peer.motionId);
    if (mSp && mSp._canvases && mSp._canvases.length > 0) {
      const elapsed = Math.max(0, state.uiTime - (peer.motionStartAt || 0));
      const totalDur = (peer.motionDuration > 0) ? peer.motionDuration : Infinity;
      const mState = resolveSpriteMotionFrameState(mSp, elapsed, totalDur);
      if (mState) {
        motionOverlay = {
          canvas: mState.canvasA,
          alphaA: mState.alphaA,
          canvasB: mState.canvasB,
          alphaB: mState.alphaB,
          size: mState.size,
          overallAlpha: mState.overallAlpha,
          replacesBody: mState.replacesBody
        };
        if (mState.replacesBody) {
          hideBaseBody = mState.overallAlpha >= 0.99;
          baseBodyAlpha = clamp(1 - mState.overallAlpha, 0, 1);
        }
      }
    }
  }

  if (!bodySp || !bodySp._stateCanvases) {
    if (motionOverlay || hideBaseBody || hideGear) {
      return {
        canvas: null,
        blinkOverlay: null,
        talkOverlay: null,
        motionOverlay,
        hideBaseBody,
        baseBodyAlpha,
        hideGear,
        flipClimb: false,
        size: motionOverlay ? motionOverlay.size : TILE
      };
    }
    return null;
  }

  const sc = bodySp._stateCanvases;
  const standList = (sc.STAND && sc.STAND.length) ? sc.STAND : bodySp._canvases;
  const dxMove = Math.abs((peer.targetX !== undefined ? peer.targetX : peer.x) - peer.x);

  let pose = 'STAND';
  if (peer.dead || peer.hurt) {
    pose = 'SIT';
  } else if (peer.creating || peer.pose === 'CREATE') {
    pose = 'CREATE';
  } else if (peer.laying) {
    pose = 'STAND';
  } else if (peer.climbing || peer.pose === 'CLIMB') {
    pose = 'CLIMB';
  } else if (peer.swimming || peer.pose === 'SWIM') {
    pose = 'WALK';
  } else if (peer.sitting || peer.pose === 'SIT') {
    pose = 'SIT';
  } else if (peer.pose === 'JUMP' || (!peer.grounded && peer.vy < -6)) {
    pose = 'JUMP';
  } else if (peer.pose === 'FALL' || (!peer.grounded && peer.vy >= -6)) {
    pose = 'FALL';
  } else if (peer.pose === 'RUN' || Math.abs(peer.vx || 0) > PHYS.walkMax + 16) {
    pose = 'RUN';
  } else if (peer.pose === 'WALK' || Math.abs(peer.vx || 0) > 8 || dxMove > 0.35) {
    pose = 'WALK';
  }

  const hasCustomCreate = Boolean(sc.CREATE && sc.CREATE.length);
  const hasCustomRun = Boolean(sc.RUN && sc.RUN.length);
  const list = (sc[pose] && sc[pose].length)
    ? sc[pose]
    : (pose === 'RUN' && sc.WALK && sc.WALK.length ? sc.WALK : standList);
  const fps = getSpriteStateFps(bodySp, pose);
  const standFps = getSpriteStateFps(bodySp, 'STAND');
  const standIdx = standList.length > 1 ? (Math.floor(state.uiTime * standFps) % standList.length) : 0;
  let canvas = list[0];
  let flipClimb = false;
  let fallbackRunLean = false;

  if (pose === 'RUN') {
    if (hasCustomRun) {
      if (list.length > 1) {
        canvas = list[Math.floor(state.uiTime * fps) % list.length];
      } else {
        const runMode = (bodySp.stateModes && bodySp.stateModes.RUN) || 'WALK';
        if (runMode === 'HOLD') {
          canvas = list[0];
        } else if (runMode === 'STAND') {
          canvas = (Math.floor(state.uiTime * fps) % 2 === 0) ? list[0] : standList[0];
        } else {
          const walkAlt = (sc.WALK && sc.WALK.length) ? sc.WALK[0] : standList[0];
          canvas = (Math.floor(state.uiTime * fps) % 2 === 0) ? list[0] : walkAlt;
        }
      }
    } else {
      const fastWalkFps = getSpriteStateFps(bodySp, 'WALK') * 1.45;
      fallbackRunLean = true;
      if (list.length > 1) {
        canvas = list[Math.floor(state.uiTime * fastWalkFps) % list.length];
      } else {
        canvas = (Math.floor(state.uiTime * fastWalkFps) % 2 === 0) ? list[0] : standList[0];
      }
    }
  } else if (pose === 'WALK') {
    if (list.length > 1) {
      canvas = list[Math.floor(state.uiTime * fps) % list.length];
    } else {
      canvas = (Math.floor(state.uiTime * fps) % 2 === 0) ? list[0] : standList[0];
    }
  } else if (pose === 'CLIMB') {
    const acc = Math.floor(peer.climbAnimAcc || 0);
    if (list.length > 1) {
      canvas = list[acc % list.length];
    } else {
      canvas = list[0];
      flipClimb = (acc % 2 === 1);
    }
  } else if (pose === 'CREATE' && hasCustomCreate) {
    const acc = Math.floor(peer.createAnimAcc || 0);
    if (list.length > 1) {
      canvas = list[acc % list.length];
    } else {
      canvas = list[0];
      flipClimb = (acc % 2 === 1);
    }
  } else if (list === standList) {
    canvas = standList[standIdx];
  } else if (list.length > 1) {
    canvas = list[Math.floor(state.uiTime * fps) % list.length];
  }

  const usingStandBase = (pose === 'STAND') || (pose === 'SIT' && !(sc.SIT && sc.SIT.length)) || (pose === 'CREATE' && !hasCustomCreate);
  const blinkMode = (bodySp.stateModes && bodySp.stateModes.BLINK) || 'OVERLAY';
  const talkMode = (bodySp.stateModes && bodySp.stateModes.TALK) || 'OVERLAY';
  const blinkReplace = blinkMode === 'REPLACE';
  const talkReplace = talkMode === 'REPLACE';

  const shouldBlink = !peer.dead && usingStandBase && (peer.laying || peer.blinking);
  const blinkList = sc.BLINK;
  let blinkFrame = null;
  let blinkOffX = 0;
  let blinkOffY = 0;
  if (shouldBlink && blinkList && blinkList.length > 0) {
    if (blinkMode === 'SYNC') {
      blinkFrame = blinkList[standIdx % blinkList.length];
    } else {
      if (peer.laying) {
        const closedIdx = blinkList.length > 1 ? Math.floor(blinkList.length / 2) : 0;
        blinkFrame = blinkList[closedIdx];
      } else if (blinkList.length > 1) {
        const blinkFps = getSpriteStateFps(bodySp, 'BLINK');
        const elapsed = Math.max(0, state.uiTime - (peer.blinkStartedAt || state.uiTime));
        const bIdx = clamp(Math.floor(elapsed * blinkFps), 0, blinkList.length - 1);
        blinkFrame = blinkList[bIdx];
      } else {
        blinkFrame = blinkList[0];
      }
      if (blinkMode === 'OVERLAY' && bodySp._stateFollowOffsets && bodySp._stateFollowOffsets.BLINK) {
        const off = bodySp._stateFollowOffsets.BLINK[standIdx];
        if (off) {
          blinkOffX = off.dx || 0;
          blinkOffY = off.dy || 0;
        }
      }
    }
  }

  const shouldTalk = !peer.dead && !peer.laying && usingStandBase && (Boolean(peer.talking) || (peer.talkUntil || 0) > state.uiTime);
  const talkList = sc.TALK;
  let talkFrame = null;
  let talkOffX = 0;
  let talkOffY = 0;
  if (shouldTalk && talkList && talkList.length > 0) {
    const talkFps = getSpriteStateFps(bodySp, 'TALK');
    const talkTick = Math.floor(state.uiTime * talkFps);
    if (talkMode === 'SYNC') {
      talkFrame = (talkTick % 2 === 0) ? talkList[standIdx % talkList.length] : null;
    } else {
      talkFrame = talkList.length > 1
        ? talkList[talkTick % talkList.length]
        : ((talkTick % 2 === 0) ? talkList[0] : null);
      if (talkFrame && talkMode === 'OVERLAY' && bodySp._stateFollowOffsets && bodySp._stateFollowOffsets.TALK) {
        const off = bodySp._stateFollowOffsets.TALK[standIdx];
        if (off) {
          talkOffX = off.dx || 0;
          talkOffY = off.dy || 0;
        }
      }
    }
  }

  let blinkOverlay = null;
  let talkOverlay = null;
  if (talkFrame && talkReplace) {
    canvas = talkFrame;
  } else {
    if (blinkFrame && blinkReplace) {
      canvas = blinkFrame;
    } else if (blinkFrame) {
      blinkOverlay = blinkFrame;
    }
    if (talkFrame) {
      talkOverlay = talkFrame;
    }
  }

  return {
    canvas,
    blinkOverlay,
    blinkOffX,
    blinkOffY,
    talkOverlay,
    talkOffX,
    talkOffY,
    motionOverlay,
    hideBaseBody,
    baseBodyAlpha,
    hideGear,
    flipClimb,
    fallbackRunLean,
    size: (motionOverlay && motionOverlay.replacesBody) ? motionOverlay.size : bodySp.size
  };
}

function drawPeerCompanionDynamic(world, peer, behindPass) {
  if (!peer || peer.dead || !peer.compId) return;
  const sp = getSpriteById(peer.compId);
  if (!sp || !isDynamicCompanion(sp)) return;
  const opts = sp.dynamicOpts || defaultDynamicOpts(sp.subType);
  if (Boolean(opts.behind) !== behindPass) return;

  const pf = peer.facing < 0 ? -1 : 1;
  let fx;
  let fy;
  let facing;
  if (sp.subType === 'ATTACHABLE') {
    fx = peer.x + TILE * 0.5;
    fy = peer.y + TILE;
    facing = pf;
  } else {
    fx = Number.isFinite(peer.compX) ? peer.compX : (peer.x + TILE * 0.5 - pf * 20);
    fy = Number.isFinite(peer.compY) ? peer.compY : (peer.y + TILE - 12);
    facing = peer.compFacing < 0 ? -1 : 1;
  }

  const marker = peer.compMarker || 'DEFAULT';
  const t = Math.max(0, state.uiTime - (peer.compMarkerStart || 0));
  const prog = sp._dynProgram || compileDynamicProgram(opts.script || '');
  const celCount = Math.max(1, (sp._canvases && sp._canvases.length) || 1);
  const evalRes = evaluateDynamicFrame(prog, marker, t, celCount, sp.size || 29, opts.pivots, {
    name: peer.name || 'PLAYER',
    area: (world && world.name) || 'WORLD'
  });
  drawLayeredDynamic(wCtx, sp, evalRes, fx, fy, { facing });
}

function drawRemotePeers(world) {
  if (!runtime.remotePeers || runtime.remotePeers.size === 0) return;
  const myArea = getWorldCanonicalAreaKey(world);

  for (const peer of runtime.remotePeers.values()) {
    if (!peer || peer.areaName !== myArea) continue;

    // Behind-layer equipped Dynamic Companion
    drawPeerCompanionDynamic(world, peer, true);

    const bodySp = peer.bodyId ? getSpriteById(peer.bodyId) : null;
    const resolved = (bodySp || peer.motionId) ? resolvePeerBodyPose(bodySp, peer) : null;
    const drawDim = resolved ? (resolved.size || TILE) : TILE;
    const pf = peer.facing < 0 ? -1 : 1;
    const footCx = peer.x + TILE * 0.5;
    const footY = peer.y + TILE;

    const wearMap = peer.wear || {};
    const wearBack = wearMap.BACK ? getSpriteById(wearMap.BACK) : null;
    const wearBody = wearMap.BODY ? getSpriteById(wearMap.BODY) : null;
    const wearFace = wearMap.FACE ? getSpriteById(wearMap.FACE) : null;
    const wearHat = wearMap.HAT ? getSpriteById(wearMap.HAT) : null;
    const holdSp = peer.holdId ? getSpriteById(peer.holdId) : null;
    const mountSp = peer.mountId ? getSpriteById(peer.mountId) : null;

    const hurtTint = peer.hurt ? 'rgba(225, 78, 78, 0.44)' : null;

    let pArr = peer.arriveAnim || null;
    let pArrProg = 1;
    let pArrPose = null;
    if (pArr) {
      pArrProg = (state.uiTime - pArr.startUiTime) / Math.max(0.1, pArr.duration || 0.55);
      if (pArrProg >= 1) {
        peer.arriveAnim = null;
        pArr = null;
      } else if (pArrProg >= 0) {
        pArrPose = evalCharTransitionPose(pArr.kind, pArrProg, drawDim, pf);
      }
    }
    const peerTint = hurtTint || (pArrPose && pArrPose.tint) || null;

    wCtx.save();

    wCtx.globalAlpha = peer.dead ? 0.62 : 1;
    wCtx.translate(footCx, footY);

    if (pArr && pArrPose) {
      drawCharTransitionBackdrop(wCtx, pArrPose, drawDim, pArr.color, pArr.light);
      wCtx.save();
      wCtx.globalAlpha *= pArrPose.alpha;
      wCtx.translate(pArrPose.offX, pArrPose.offY);
      if (Math.abs(pArrPose.rot) > 0.002) {
        wCtx.translate(0, -drawDim * 0.5);
        wCtx.rotate(pArrPose.rot);
        wCtx.translate(0, drawDim * 0.5);
      }
      wCtx.scale(pArrPose.scX, pArrPose.scY);
    }

    if (peer.dead) {
      wCtx.translate(0, -TILE * 0.5);
      wCtx.rotate(pf * 0.45);
      wCtx.translate(0, TILE * 0.5);
    } else if (peer.laying && !(resolved && resolved.customLayMotion)) {
      const lay = getSpriteLayMetrics(resolved && resolved.canvas, drawDim);
      const breath = 1 + Math.sin(state.uiTime * 2.2) * 0.018;
      wCtx.translate(0, -(lay.backDist * breath));
      wCtx.rotate(pf >= 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
      wCtx.scale(breath, 1 / breath);
      wCtx.translate(0, lay.centerOffY);
    } else if (peer.swimming) {
      wCtx.translate(0, Math.sin(state.uiTime * 8) * 0.9);
    } else if (resolved && resolved.fallbackRunLean) {
      wCtx.translate(0, -TILE * 0.5);
      wCtx.rotate(pf * 0.065);
      wCtx.translate(0, TILE * 0.5);
    }

    // 1. Ridden MOUNTABLE underneath remote peer
    if (!peer.dead && mountSp && mountSp.type === 'MOUNTABLE' && mountSp._canvases && mountSp._canvases[0]) {
      const mIdx = Math.floor(state.uiTime * (mountSp.fps || 6)) % mountSp._canvases.length;
      const mSz = getSpriteWorldDrawSize(mountSp);
      wCtx.save();
      if (pf < 0) wCtx.scale(-1, 1);
      wCtx.drawImage(mountSp._canvases[mIdx], -mSz * 0.5, -mSz, mSz, mSz);
      wCtx.restore();
      wCtx.translate(0, -Math.round(mSz * 0.26));
    }

    // 2. BACK Wearable behind body
    const peerHideGear = Boolean(resolved && resolved.hideGear);
    if (!peer.dead && !peerHideGear && wearBack && wearBack.type === 'WEARABLE' && wearBack._canvases && wearBack._canvases[0]) {
      drawAnimatedWearableSlot(wCtx, 'BACK', wearBack, drawDim, pf, null, false);
    }

    // 3. Full BODY rig (or bare colored wireframe fallback when peer has no Body equipped)
    if (!(resolved && resolved.hideBaseBody)) {
      const baseA = resolved && Number.isFinite(resolved.baseBodyAlpha) ? resolved.baseBodyAlpha : 1;
      if (baseA > 0.01) {
        wCtx.save();
        if (baseA < 0.999) wCtx.globalAlpha *= baseA;
        if (resolved && resolved.canvas) {
          wCtx.save();
          const flipH = resolved.flipClimb ? (pf > 0 ? -1 : 1) : pf;
          if (flipH < 0) wCtx.scale(-1, 1);
          drawSpriteWithOptionalTint(wCtx, resolved.canvas, -drawDim * 0.5, -drawDim, drawDim, drawDim, peerTint);
          if (resolved.blinkOverlay) {
            drawSpriteWithOptionalTint(
              wCtx,
              resolved.blinkOverlay,
              -drawDim * 0.5 + (resolved.blinkOffX || 0),
              -drawDim + (resolved.blinkOffY || 0),
              drawDim,
              drawDim,
              peerTint
            );
          }
          if (resolved.talkOverlay) {
            drawSpriteWithOptionalTint(
              wCtx,
              resolved.talkOverlay,
              -drawDim * 0.5 + (resolved.talkOffX || 0),
              -drawDim + (resolved.talkOffY || 0),
              drawDim,
              drawDim,
              peerTint
            );
          }
          wCtx.restore();
        } else {
          const rgb = hexToRgb(peer.color || '#7be098');
          const wfTint = peerTint || (rgb ? `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.42)` : 'rgba(123, 224, 152, 0.42)');
          const dxMove = Math.abs((peer.targetX !== undefined ? peer.targetX : peer.x) - peer.x);
          const peerRun = peer.pose === 'RUN' || Math.abs(peer.vx || 0) > PHYS.walkMax + 16;
          const wfPose = peer.dead
            ? 'DEAD'
            : ((peer.creating || peer.pose === 'CREATE') ? 'CREATE' : (peer.climbing ? 'CLIMB' : (peer.swimming ? 'SWIM' : (peer.sitting ? 'SIT' : (!peer.grounded ? (peer.vy < 0 ? 'JUMP' : 'FALL') : (peerRun ? 'RUN' : (dxMove > 0.35 ? 'WALK' : 'STAND')))))));
          const wfStep = wfPose === 'CREATE' ? (Math.floor(state.uiTime * 3.5) & 1) : (Math.floor(state.uiTime * (wfPose === 'RUN' ? 16 : 11)) & 3);
          wCtx.save();
          wCtx.translate(-TILE * 0.5, -TILE);
          drawDefaultWireframe(
            wCtx,
            TILE,
            TILE,
            pf,
            Boolean(peer.laying || peer.blinking),
            wfTint,
            Boolean(peer.sitting),
            { pose: wfPose, step: wfStep, hurt: Boolean(peer.hurt) }
          );
          wCtx.restore();
        }
        wCtx.restore();
      }
    }

    // 4. Active Motion frames
    if (!peer.dead && resolved && resolved.motionOverlay) {
      drawMotionOverlayLayer(wCtx, resolved.motionOverlay, pf, peerTint, false);
    }

    // 5. Front Wearables (BODY -> FACE -> HAT)
    if (!peer.dead && !peerHideGear) {
      if (wearBody && wearBody.type === 'WEARABLE' && wearBody._canvases && wearBody._canvases[0]) {
        drawAnimatedWearableSlot(wCtx, 'BODY', wearBody, drawDim, pf, null, false);
      }
      if (wearFace && wearFace.type === 'WEARABLE' && wearFace._canvases && wearFace._canvases[0]) {
        drawAnimatedWearableSlot(wCtx, 'FACE', wearFace, drawDim, pf, null, false);
      }
      if (wearHat && wearHat.type === 'WEARABLE' && wearHat._canvases && wearHat._canvases[0]) {
        drawAnimatedWearableSlot(wCtx, 'HAT', wearHat, drawDim, pf, null, false);
      }

      // 6. Equipped HOLDABLE in hand (with live swing!)
      if (holdSp && holdSp._canvases && holdSp._canvases[0]) {
        drawAnimatedHoldable(wCtx, holdSp, drawDim, pf, null, false, {
          isRemote: true,
          swingTimer: peer.swingTimer || 0
        });
      }
    }

    if (pArr && pArrPose) {
      wCtx.restore();
      drawCharTransitionForeground(wCtx, pArr, pArrPose, clamp(pArrProg, 0, 1), drawDim);
    }

    wCtx.restore();

    // Front-layer equipped Dynamic Companion
    drawPeerCompanionDynamic(world, peer, false);
  }
}

const _nameplateCanvasCache = new Map();
const _gridMinorXs = [];
const _gridMajorXs = [];
const _gridMinorYs = [];
const _gridMajorYs = [];

const NAMEPLATE_FONT = '16px "Pixellari", monospace';
const NAMEPLATE_ALPHA = 0.82;

function getNameplateSprite(label, dpr) {
  const fontReady = !(document.fonts && typeof document.fonts.check === 'function') || document.fonts.check(NAMEPLATE_FONT);
  const key = `${label}|${dpr}|${fontReady ? 1 : 0}`;
  let entry = _nameplateCanvasCache.get(key);
  if (entry) return entry;

  wCtx.font = NAMEPLATE_FONT;
  const tw = Math.max(1, Math.ceil(wCtx.measureText(label).width));
  const padX = 6;
  const padY = 5;
  const cssW = tw + padX * 2;
  const cssH = 18 + padY * 2;

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(cssW * dpr));
  canvas.height = Math.max(1, Math.ceil(cssH * dpr));
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.font = NAMEPLATE_FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#000000';
    ctx.strokeText(label, cssW * 0.5, cssH * 0.5);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, cssW * 0.5, cssH * 0.5);
  }

  entry = { canvas, cssW, cssH, padY };
  if (_nameplateCanvasCache.size >= 96) _nameplateCanvasCache.clear();
  _nameplateCanvasCache.set(key, entry);
  return entry;
}

function drawPlayerNameplate(footSx, footSy, rawName, _accentColor, maxViewX, hovered = false, outRect = null) {
  const label = String(rawName || 'PLAYER').trim().slice(0, 20);
  if (!label) return false;
  const dpr = viewport.dpr || 1;
  const sprite = getNameplateSprite(label, dpr);
  const bx = Math.round(clamp(footSx - sprite.cssW * 0.5, 4, maxViewX - sprite.cssW - 4));
  const by = Math.round(footSy + 5 - sprite.padY);
  if (by > viewport.height + 28 || by + sprite.cssH < -28) return false;

  if (outRect) {
    outRect.x = bx;
    outRect.y = by;
    outRect.w = sprite.cssW;
    outRect.h = sprite.cssH;
    outRect.valid = true;
  }

  const prevAlpha = wCtx.globalAlpha;
  wCtx.globalAlpha = hovered ? prevAlpha : (prevAlpha * NAMEPLATE_ALPHA);
  wCtx.drawImage(sprite.canvas, 0, 0, sprite.canvas.width, sprite.canvas.height, bx, by, sprite.cssW, sprite.cssH);
  if (hovered) {
    const ux = bx + 5;
    const uw = Math.max(8, sprite.cssW - 10);
    const uy = by + sprite.cssH - 2;
    wCtx.fillStyle = '#000000';
    wCtx.fillRect(ux - 1, uy - 1, uw + 2, 4);
    wCtx.fillStyle = '#ffd48c';
    wCtx.fillRect(ux, uy, uw, 2);
  }
  wCtx.globalAlpha = prevAlpha;
  return true;
}

function drawOnlinePlayerOverlays(world, alpha) {
  const inOnlineServer = Boolean(runtime.onlineRoom && runtime.onlineRoom.active);
  const hasPeers = Boolean(runtime.remotePeers && runtime.remotePeers.size > 0);
  const hasGhosts = Boolean(worldFX.peerTransitions && worldFX.peerTransitions.length > 0);
  if (!inOnlineServer && !hasPeers && !hasGhosts) return;

  const myArea = getWorldCanonicalAreaKey(world);
  const sideW = state.menusHidden ? 0 : viewport.sidebarW;
  const maxViewX = Math.max(120, viewport.width - sideW);

  wCtx.save();
  wCtx.setTransform(viewport.dpr, 0, 0, viewport.dpr, 0, 0);
  wCtx.imageSmoothingEnabled = false;
  wCtx.textAlign = 'left';
  wCtx.textBaseline = 'middle';

  // Remote peer under-foot nameplates + above-head notes & chat bubbles
  if (hasPeers) {
    for (const peer of runtime.remotePeers.values()) {
      if (!peer) continue;
      if (peer._nameRect) peer._nameRect.valid = false;
      if (peer.areaName !== myArea) continue;
      const pColor = peer.color || '#7be098';
      const pBody = peer.bodyId ? getSpriteById(peer.bodyId) : null;
      const pTopOff = pBody ? Math.max(TILE, pBody.size || TILE) : TILE;
      const footScr = worldToScreen(peer.x + TILE * 0.5, peer.y + TILE);
      const headScr = worldToScreen(peer.x + TILE * 0.5, peer.y + TILE - pTopOff - 4);
      if (footScr.sx < -120 || footScr.sx > maxViewX + 120 || footScr.sy < -100 || headScr.sy > viewport.height + 100) continue;

      if (inOnlineServer) {
        if (!peer._nameRect) peer._nameRect = { x: 0, y: 0, w: 0, h: 0, valid: false };
        const isPeerHovered = Boolean(pointer.inWorld && pointer.hoverPeerId && pointer.hoverPeerId === peer.id);
        drawPlayerNameplate(footScr.sx, footScr.sy, peer.name || 'PLAYER', pColor, maxViewX, isPeerHovered, peer._nameRect);
      }

      wCtx.font = '16px "Pixellari", monospace';
      let nextTopY = Math.round(headScr.sy - 2);

      if (peer.noteUntil > state.uiTime && peer.noteText) {
        const rem = clamp(peer.noteUntil - state.uiTime, 0, 1.4);
        const lift = (1.4 - rem) * 14;
        const nAlpha = clamp(rem / 0.45, 0, 1);
        const nTxt = `♪ ${peer.noteText}`;
        const nw = Math.ceil(wCtx.measureText(nTxt).width) + 10;
        const nx = Math.round(headScr.sx - nw * 0.5);
        const ny = Math.round(nextTopY - 20 - lift);
        wCtx.save();
        wCtx.globalAlpha = nAlpha;
        wCtx.fillStyle = 'rgba(20, 24, 34, 0.92)';
        wCtx.fillRect(nx, ny, nw, 20);
        wCtx.strokeStyle = '#ffd48c';
        wCtx.strokeRect(nx + 0.5, ny + 0.5, nw - 1, 19);
        wCtx.fillStyle = '#ffd48c';
        wCtx.fillText(nTxt, nx + 5, ny + 10);
        wCtx.restore();
        nextTopY -= 24;
      }
    }
  }

  // Fading nameplates for departing remote peer ghosts (warp / leave / logoff)
  if (hasGhosts && inOnlineServer) {
    for (let i = 0; i < worldFX.peerTransitions.length; i++) {
      const g = worldFX.peerTransitions[i];
      if (!g || !g.showNameplate || !g.name) continue;
      if (g.areaName && myArea && g.areaName !== myArea) continue;
      const gp = clamp((state.uiTime - g.startUiTime) / Math.max(0.1, g.duration || 0.54), 0, 1);
      const fade = Math.pow(1 - gp, 1.4);
      if (fade <= 0.02) continue;
      const footScr = worldToScreen(g.wx, g.wy);
      if (footScr.sx < -120 || footScr.sx > maxViewX + 120) continue;
      wCtx.save();
      wCtx.globalAlpha = fade;
      drawPlayerNameplate(footScr.sx, footScr.sy, g.name, g.kind === 'logoff' ? '#8c99ad' : (g.color || '#7be098'), maxViewX);
      wCtx.restore();
    }
  }

  // Local player's own nameplate underneath feet when live in an online server
  const localCt = worldFX.charTransition;
  let selfPlateAlpha = 1;
  if (localCt) {
    const lp = (state.uiTime - localCt.startUiTime) / Math.max(0.1, localCt.duration || 0.5);
    if (lp >= 1 && localCt.holdHiddenAfter) selfPlateAlpha = 0;
    else if (lp >= 0 && lp < 1) {
      selfPlateAlpha = (localCt.kind === 'warp_out' || localCt.kind === 'leave' || localCt.kind === 'logoff')
        ? clamp(1 - lp * 1.4, 0, 1)
        : clamp(lp * 2.2, 0, 1);
    }
  }
  if (inOnlineServer && !player.dead && selfPlateAlpha > 0.02) {
    const px = player.prevX + (player.x - player.prevX) * alpha;
    const py = player.prevY + (player.y - player.prevY) * alpha;
    const selfFoot = worldToScreen(px + player.w * 0.5, py + player.h);
    if (selfFoot.sx >= -120 && selfFoot.sx <= maxViewX + 120) {
      wCtx.save();
      wCtx.globalAlpha = selfPlateAlpha;
      const isSelfHovered = Boolean(pointer.inWorld && pointer.hoverPeerId === '__self__');
      drawPlayerNameplate(selfFoot.sx, selfFoot.sy, runtime.onlineRoom.name, runtime.onlineRoom.color, maxViewX, isSelfHovered);
      wCtx.restore();
    }
  }

  wCtx.restore();
}

function drawWorldBackdrop(world) {
  const vw = viewport.width;
  const vh = viewport.height;
  if (!world || !world.backdropColor) {
    wCtx.fillStyle = '#0d0e11';
    wCtx.fillRect(0, 0, vw, vh);
    return;
  }

  if (world.backdropStyle === 'terminal') {
    // Calm, flat, hollow off-white canvas (simple, open, non-glaring)
    wCtx.fillStyle = world.backdropColor;
    wCtx.fillRect(0, 0, vw, vh);

    // Dual-plane drafting-paper grid anchored strictly at the camera viewport center (cx, cy).
    // Coordinates project directly from zoom-invariant integer cell indices onto exact device
    // pixels so scrolling/zooming expands & contracts smoothly from screen center with zero
    // phase jumps, zero backwards drift, and razor-sharp 1px hairlines at every zoom level.
    const dpr = viewport.dpr || 1;
    const pw = Math.round(vw * dpr);
    const ph = Math.round(vh * dpr);
    const cx = vw * 0.5 - camera.offsetX;
    const cy = vh * 0.5 + camera.offsetY;
    const refZoom = 3.0;
    const zoom = clamp(camera.zoom || refZoom, 0.5, 8);
    const zoomRatio = zoom / refZoom;
    const lineW = Math.max(1, Math.round(dpr));

    wCtx.save();
    wCtx.setTransform(1, 0, 0, 1, 0, 0);

    const drawGridPlane = (par, baseCellPx, zoomExp, minorStyle, majorEvery, majorStyle, dotStyle) => {
      const stepPx = baseCellPx * Math.pow(zoomRatio, zoomExp);
      if (stepPx < 8) return;

      // World size of one grid cell on this plane at refZoom so `par` is exact screen parallax ratio
      const cellWorld = baseCellPx / refZoom;
      const camCellX = (camera.x * par) / cellWorld;
      const camCellY = (camera.y * par) / cellWorld;

      const minK = Math.floor(camCellX - cx / stepPx) - 1;
      const maxK = Math.ceil(camCellX + (vw - cx) / stepPx) + 1;
      const minJ = Math.floor(camCellY - cy / stepPx) - 1;
      const maxJ = Math.ceil(camCellY + (vh - cy) / stepPx) + 1;

      _gridMinorXs.length = 0;
      _gridMajorXs.length = 0;
      for (let k = minK; k <= maxK; k++) {
        const isMajor = majorEvery > 0 && (((k % majorEvery) + majorEvery) % majorEvery === 0);
        const sx = cx + (k - camCellX) * stepPx;
        const px = Math.round(sx * dpr);
        if (px < -lineW || px > pw + lineW) continue;
        if (isMajor) _gridMajorXs.push(px);
        else _gridMinorXs.push(px);
      }

      _gridMinorYs.length = 0;
      _gridMajorYs.length = 0;
      for (let j = minJ; j <= maxJ; j++) {
        const isMajor = majorEvery > 0 && (((j % majorEvery) + majorEvery) % majorEvery === 0);
        const sy = cy + (j - camCellY) * stepPx;
        const py = Math.round(sy * dpr);
        if (py < -lineW || py > ph + lineW) continue;
        if (isMajor) _gridMajorYs.push(py);
        else _gridMinorYs.push(py);
      }

      if (_gridMinorXs.length || _gridMinorYs.length) {
        wCtx.fillStyle = minorStyle;
        for (let i = 0; i < _gridMinorXs.length; i++) wCtx.fillRect(_gridMinorXs[i], 0, lineW, ph);
        for (let i = 0; i < _gridMinorYs.length; i++) wCtx.fillRect(0, _gridMinorYs[i], pw, lineW);
      }
      if (majorStyle && (_gridMajorXs.length || _gridMajorYs.length)) {
        wCtx.fillStyle = majorStyle;
        for (let i = 0; i < _gridMajorXs.length; i++) wCtx.fillRect(_gridMajorXs[i], 0, lineW, ph);
        for (let i = 0; i < _gridMajorYs.length; i++) wCtx.fillRect(0, _gridMajorYs[i], pw, lineW);
      }

      // Subtle darkened 1-unit node right where major lines intersect (clean graph-paper feel)
      if (dotStyle && _gridMajorXs.length && _gridMajorYs.length) {
        wCtx.fillStyle = dotStyle;
        for (let xi = 0; xi < _gridMajorXs.length; xi++) {
          const px = _gridMajorXs[xi];
          for (let yi = 0; yi < _gridMajorYs.length; yi++) {
            wCtx.fillRect(px, _gridMajorYs[yi], lineW, lineW);
          }
        }
      }
    };

    // Far whisper-quiet depth grid (large open squares, gentle parallax & zoom depth)
    drawGridPlane(
      0.10,
      128,
      0.26,
      'rgba(164, 175, 192, 0.11)',
      0,
      null,
      null
    );

    // Primary crisp drafting-paper grid (minor + every-4th major line + crisp intersection node)
    drawGridPlane(
      0.24,
      36,
      0.58,
      'rgba(154, 166, 184, 0.16)',
      4,
      'rgba(130, 144, 166, 0.25)',
      'rgba(104, 118, 140, 0.38)'
    );

    wCtx.restore();
    return;
  }

  wCtx.fillStyle = world.backdropColor;
  wCtx.fillRect(0, 0, vw, vh);
}

function drawPortalInteractHint(world) {
  if (!world || state.mode !== 'PLAY' || player.dead || state.chatOpen || state.motionBarOpen || isAnyModalOpen()) return;
  const cx = player.x + player.w * 0.5;
  const cy = player.y + player.h * 0.5;
  const ptx = Math.floor(cx / TILE);
  const pty = Math.floor(cy / TILE);

  let best = null;
  let bestDist = Infinity;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const tx = ptx + dx;
      const ty = pty + dy;
      const info = getMainTileInfo(world, tx, ty);
      if (!info || !info.sp || info.type !== 'TRANSPORTING' || info.subType !== 'PORTAL') continue;
      const dist = Math.hypot((tx + 0.5) * TILE - cx, (ty + 0.5) * TILE - cy);
      if (dist <= TILE * 1.18 && dist < bestDist) {
        bestDist = dist;
        best = { tx, ty, info };
      }
    }
  }
  if (!best) return;

  const sp = best.info.sp;
  const locked = Boolean(runtime.wiredTargets && runtime.wiredTargets.has(best.info.key) && !runtime.poweredTargets.has(best.info.key));
  const rawDest = String((sp && sp.customText) || '').replace(/\r?\n/g, ' ').trim();
  let label = 'SPACE';
  if (locked) {
    label = 'LOCKED';
  } else if (rawDest === '__HOME_WORLD__' || sp.id === '__hub_portal_home__') {
    label = 'SPACE · HOME';
  } else if (rawDest) {
    label = `SPACE · ${rawDest.toUpperCase().slice(0, 14)}`;
  }

  const drawSz = getSpriteWorldDrawSize(sp);
  const anchor = worldToScreen((best.tx + 0.5) * TILE, (best.ty + 1) * TILE - drawSz - 6);
  const sideW = state.menusHidden ? 0 : viewport.sidebarW;
  const topH = state.menusHidden ? 0 : viewport.topbarH;
  const playW = Math.max(160, viewport.width - sideW);
  const bob = Math.round(Math.sin(state.uiTime * 3.4) * 1.5);

  wCtx.save();
  wCtx.setTransform(viewport.dpr, 0, 0, viewport.dpr, 0, 0);
  wCtx.imageSmoothingEnabled = false;
  wCtx.font = '12px "ArkPixel12", monospace';
  wCtx.textBaseline = 'middle';
  wCtx.textAlign = 'center';

  const tw = Math.ceil(wCtx.measureText(label).width);
  const bw = tw + 14;
  const bh = 22;
  const bx = Math.round(clamp(anchor.sx - bw * 0.5, 8, Math.max(8, playW - bw - 8)));
  const by = Math.round(clamp(anchor.sy - bh - 4, topH + 8, Math.max(topH + 8, viewport.height - bh - 8))) + bob;

  wCtx.fillStyle = 'rgba(0, 0, 0, 0.52)';
  wCtx.fillRect(bx + 2, by + 2, bw, bh);
  wCtx.fillStyle = 'rgba(18, 20, 26, 0.94)';
  wCtx.fillRect(bx, by, bw, bh);
  wCtx.fillStyle = locked ? '#d96b6b' : '#f28c38';
  wCtx.fillRect(bx, by, bw, 2);
  wCtx.fillRect(bx, by + bh - 2, bw, 2);
  wCtx.fillRect(bx, by, 2, bh);
  wCtx.fillRect(bx + bw - 2, by, 2, bh);

  wCtx.fillStyle = locked ? '#f6c2c2' : '#f6efe6';
  wCtx.fillText(label, bx + bw * 0.5, by + bh * 0.5 + 0.5);
  wCtx.restore();
}

export function renderWorld(alpha) {
  const world = getActiveWorld();
  pruneBgEffectFades();

  wCtx.setTransform(viewport.dpr, 0, 0, viewport.dpr, 0, 0);
  wCtx.imageSmoothingEnabled = false;

  // Base backdrop (dark studio abyss by default, or blank-white transit terminal canvas for Hub)
  drawWorldBackdrop(world);

  // Background Lighting Pass (LIGHT, FILL LIGHT, TOP LIGHT)
  drawBackgroundLights(world);

  // Extreme Deep-Sky Celestial Pass (STARS: distant nebula, starfield & shooting stars — strictly behind all Farbacks & Clouds)
  envSys.drawDeepSky();

  // Multi-Depth Parallax Far Backs (Sculpted Landscapes & Deep Parallax Landmarks; interleaves CLOUDS per layer)
  const cloudsInterleaved = renderFarBacks(world);

  // Mid-Sky Environmentals Backdrop (3-layer CLOUDS when no Farback is active + VILLAGE DUST sunbeams)
  envSys.drawBackdrop(Boolean(cloudsInterleaved));

  const cx = viewport.width * 0.5 - camera.offsetX;
  const cy = viewport.height * 0.5 + camera.offsetY;
  const worldScale = viewport.dpr * camera.zoom;
  let shakeX = 0;
  let shakeY = 0;
  if (runtime.screenShake > 0.005) {
    const mag = runtime.screenShake * 10 * viewport.dpr;
    shakeX = (Math.sin(state.uiTime * 88) * 0.7 + (Math.random() - 0.5) * 0.6) * mag;
    shakeY = (Math.cos(state.uiTime * 74) * 0.7 + (Math.random() - 0.5) * 0.6) * mag;
  }
  const worldOriginX = Math.round(cx * viewport.dpr - camera.x * worldScale + shakeX);
  const worldOriginY = Math.round(cy * viewport.dpr - camera.y * worldScale + shakeY);

  wCtx.save();
  wCtx.setTransform(worldScale, 0, 0, worldScale, worldOriginX, worldOriginY);
  wCtx.imageSmoothingEnabled = false;

  // Visible world bounds for sparse culling
  const topLeft = screenToWorld(0, 0);
  const botRight = screenToWorld(viewport.width, viewport.height);
  const minTx = Math.floor(topLeft.wx / TILE) - 3;
  const maxTx = Math.ceil(botRight.wx / TILE) + 3;
  const minTy = Math.floor(topLeft.wy / TILE) - 3;
  const maxTy = Math.ceil(botRight.wy / TILE) + 3;

  // Single spatial chunk query per layer for the entire frame (O(visible chunks), zero full-world scans!)
  collectVisibleLayerTiles(world, 'bg', minTx, maxTx, minTy, maxTy, _visBg);
  collectVisibleLayerTiles(world, 'main', minTx, maxTx, minTy, maxTy, _visMain);
  collectVisibleLayerTiles(world, 'fg', minTx, maxTx, minTy, maxTy, _visFg);
  _frameVisReady = true;

  // Layer order: BACK walls -> object shadows on BACK -> bg/non-solid props -> player shadow -> behind companion -> player -> front companion/dynamics -> SOLIDS (always in front of player/objects/shadows!) -> water/front/fg!
  _frontWorldDynamics.length = 0;
  drawLayerTiles(world, 'bg', minTx, maxTx, minTy, maxTy, worldOriginX, worldOriginY, worldScale, false, 'back');
  drawObjectBackdropShadows(world, alpha, minTx, maxTx, minTy, maxTy, topLeft, botRight);
  const hasBgFront = drawLayerTiles(world, 'bg', minTx, maxTx, minTy, maxTy, worldOriginX, worldOriginY, worldScale, false, 'props');
  drawThingParticles('bg');
  const hasMainFront1 = drawLayerTiles(world, 'main', minTx, maxTx, minTy, maxTy, worldOriginX, worldOriginY, worldScale, false, 'nonSolid');
  const hasRtFront1 = drawRuntimeEntities(world, alpha, 'nonSolid', worldOriginX, worldOriginY, worldScale);
  drawRemotePeersBackdropShadows(world, topLeft, botRight);
  drawPlayerBackdropShadow(world, alpha);
  drawCompanionDynamic(world, alpha, true);
  drawMotionEffectList(wCtx, runtime.motionEffects, true);
  drawRemotePeers(world);
  drawCharDepartureGhosts(world);
  drawPlayer(alpha);
  drawCompanionDynamic(world, alpha, false);
  drawMotionEffectList(wCtx, runtime.motionEffects, false);
  drawFrontWorldDynamics(world, worldOriginX, worldOriginY, worldScale);
  const hasMainFront2 = drawLayerTiles(world, 'main', minTx, maxTx, minTy, maxTy, worldOriginX, worldOriginY, worldScale, false, 'solid');
  const hasRtFront2 = drawRuntimeEntities(world, alpha, 'solid', worldOriginX, worldOriginY, worldScale);
  if (hasBgFront) drawLayerTiles(world, 'bg', minTx, maxTx, minTy, maxTy, worldOriginX, worldOriginY, worldScale, true);
  if (hasMainFront1 || hasMainFront2) drawLayerTiles(world, 'main', minTx, maxTx, minTy, maxTy, worldOriginX, worldOriginY, worldScale, true);
  if (hasRtFront1 || hasRtFront2) drawRuntimeEntities(world, alpha, 'front', worldOriginX, worldOriginY, worldScale);
  drawLayerTiles(world, 'fg', minTx, maxTx, minTy, maxTy, worldOriginX, worldOriginY, worldScale, false);
  _frameVisReady = false;
  drawThingParticles('fg');
  drawMachinesAndLinks(world, alpha, minTx, maxTx, minTy, maxTy);
  drawWorldFX();
  envSys.drawWorldParticles();
  drawLightsAndLabels(world, minTx, maxTx, minTy, maxTy);
  drawSpawnMarker(world);
  drawCameraGizmos(world);
  drawBlueprintOverlay(world, alpha, minTx, maxTx, minTy, maxTy);
  drawLocalizedBuildGrid();
  drawBrushPreview();
  drawCursorFX();

  wCtx.restore();

  // Low-lying MIST fog banks, Blueprint CAD corner brackets & SURROUND LIGHT vignette
  envSys.drawMistOverlay();
  drawSurroundLights(world);
  drawBlueprintScreenFrame();
  drawCameraLetterbox();
  drawSpeechBubbles(alpha);
  drawOnlinePlayerOverlays(world, alpha);
  drawPortalInteractHint(world);
  drawBreathBar(alpha);

  // Guard zoom readout DOM write so it only mutates when formatted zoom changes
  const zoomText = `${camera.zoom.toFixed(1)}X`;
  if (zoomText !== camera.lastZoomText) {
    camera.lastZoomText = zoomText;
    zoomReadoutBtn.textContent = zoomText;
  }
}
