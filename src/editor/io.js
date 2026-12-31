import { SFX } from '../audio.js';
import {
  BASE_PALETTE,
  BODY_STATES,
  defaultActOpts,
  defaultBackOpts,
  defaultBigOpts,
  defaultBodyStateModes,
  defaultCamOpts,
  defaultChangingOpts,
  defaultDynamicOpts,
  defaultEnvOpts,
  defaultFarbackOpts,
  defaultHarmOpts,
  defaultHolderOpts,
  defaultInstrumentOpts,
  defaultInteractOpts,
  defaultLightOpts,
  defaultLiquidOpts,
  defaultMotionOpts,
  defaultMusicOpts,
  defaultSoundOpts,
  defaultThingOpts,
  getTypeDef,
  isDynamicCompanion,
  isGearType,
  isHoldableInstrument,
  LIGHT_GLOW_SIZE,
  sanitizeActOpts,
  sanitizeBackOpts,
  sanitizeBigOpts,
  sanitizeBodyStateModes,
  sanitizeCamOpts,
  sanitizeChangingOpts,
  sanitizeDynamicOpts,
  sanitizeEnvOpts,
  sanitizeFarbackOpts,
  sanitizeHarmOpts,
  sanitizeHolderOpts,
  sanitizeInstrumentOpts,
  sanitizeInteractOpts,
  sanitizeLightOpts,
  sanitizeLiquidOpts,
  sanitizeMotionOpts,
  sanitizeMusicOpts,
  sanitizePoseAction,
  sanitizeSoundOpts,
  sanitizeSurfaceSound,
  sanitizeThingOpts,
  supportsBehindPlayer,
  supportsPoseAction,
  supportsSurfaceSound,
  TILE
} from '../constants.js';
import {
  edBrushHud,
  edDraftStatus,
  editorModal,
  editorStageScroll,
  fitPasteCheck,
  onionBtn,
  removeBgPasteCheck,
  showToast,
  spriteNameInput,
  stripBar,
  stripFrameWidthInput,
  stripInfo,
  uiTooltip
} from '../dom.js';
import {
  clearEditorDraft,
  editorHasDraftableContent,
  flushEditorDraftNow,
  markEditorDirty,
  renderDraftBar
} from './draft.js';
import { closeDynamicStudio, closeTextStudio } from './dynamicUI.js';
import { closeInteractingStudio } from './interactingUI.js';
import { closeSoundStudio } from './soundUI.js';
import { closeInstrumentStudio, closeMusicStudio } from './musicUI.js';
import { closeSceneryModal } from '../ui/scenery.js';
import { applyEditorFx, cancelEditorFx, isEditorFxOpen } from './fx.js';
import { rebuildPaletteFromEditorArt, renderPaletteSwatches, setEditorColor } from './palette.js';
import {
  refreshEditorAll,
  setEditorSize,
  setEditorType,
  updateLightOptionsUI,
  updatePreviewHeaderUI
} from './render.js';
import { commitFloatingSelection, ensureFloatingTransformSource, updateSelectionUI } from './selection.js';
import {
  editor,
  getEditorLightColor,
  isBodyRigMode,
  isEditorSingleCelMode,
  isInteractingFixedTwoMode,
  isLightGlowMode,
  isMotionMode,
  resetSymmetryCenter,
  selectLightGlowCell,
  setEditorAnimMode,
  setEditorMsg,
  setEditorPreviewTileMode,
  syncLightGlowBuffers,
  updateEditorRightsUI,
  updateEditorSaveControls
} from './state.js';
import {
  canCloneSprite,
  canEditSprite,
  getCurrentCreatorId,
  getCurrentCreatorName,
  getSpriteCreatorLabel,
  isOwnedByCurrentUser
} from '../integrity.js';
import { pushUndo, setEditorTool, updateBrushUI, updateShapeFillBtnUI, updateSymmetryUI } from './tools.js';
import { closeTypePicker } from './ui.js';
import { emitWorldEvent } from '../events.js';
import {
  equipWearableSprite,
  getActiveWorld,
  getSpriteById,
  invalidateBgEffectIndex,
  isWearableEquipped,
  rebuildSpriteIndex,
  runtime,
  state,
  unequipWearableSprite,
  worldFX
} from '../state.js';
import {
  decodeFrame,
  encodeFrame,
  markWorldEdited,
  rebuildSpriteCanvases,
  sanitizeSprite,
  savePrefsNow,
  saveSpritesNow,
  saveWorldsNow
} from '../storage.js';
import { renderSidebar, setSidebarLibrary } from '../ui/sidebar.js';
import { closeInstrumentDock } from '../ui/instrumentPlay.js';
import { pruneMotionBars } from '../ui/motionBar.js';
import { closeOpenCustomSelect } from '../ui/selects.js';
import { notifyPixoEvent } from '../ui/pixo.js';
import { syncWorldToolCursorClass, updateTopUI } from '../ui/topbar.js';
import {
  clamp,
  createEmptyPixels,
  generateUniqueName,
  getSpriteStateFps,
  getTileFxColors,
  hasAnyPixel,
  layerForType,
  parseTileKey,
  rgbaToHex
} from '../utils.js';
import {
  cleanupRuntimeSpriteRefs,
  clearWorldHistory,
  pruneSpriteFromWorldHistory,
  resetBrushOrient,
  syncRuntimeEntities
} from '../world.js';

/* =========================================================================
   UNIVERSAL PIXEL-ART IMAGE IMPORT / CLIPBOARD PASTE + STRIP SLICER
   Supports external pixel-art editors, PNG exports, clipboard images,
   browser Copy Image, PNG/BMP/WebP/GIF/SVG files, and drag-and-drop.
   ========================================================================= */
const IMAGE_MIME_PRIORITY = [
  'image/png',
  'image/webp',
  'image/gif',
  'image/svg+xml',
  'image/jpeg',
  'image/bmp',
  'image/x-ms-bmp'
];

export function rankImageMime(type) {
  const t = String(type || '').toLowerCase();
  if (!t.startsWith('image/')) return 999;
  const idx = IMAGE_MIME_PRIORITY.indexOf(t);
  return idx >= 0 ? idx : 50;
}

export function isLikelyImageFile(file) {
  if (!file) return false;
  if (file.type && file.type.toLowerCase().startsWith('image/')) return true;
  const name = String(file.name || '').toLowerCase();
  return /\.(png|bmp|dib|webp|gif|jpe?g|svg|ico)$/.test(name);
}

export function extractDataImageUrlFromText(str) {
  if (typeof str !== 'string' || !str) return null;
  const trimmed = str.trim();
  if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(trimmed)) {
    return trimmed;
  }
  const match = str.match(/src\s*=\s*["'](data:image\/[^"']+)["']/i);
  return match ? match[1] : null;
}

function measureOpaqueBounds(img, sx, sy, sw, sh) {
  const probe = document.createElement('canvas');
  probe.width = sw;
  probe.height = sh;
  const pCtx = probe.getContext('2d');
  pCtx.imageSmoothingEnabled = false;
  pCtx.clearRect(0, 0, sw, sh);
  pCtx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
  const data = pCtx.getImageData(0, 0, sw, sh).data;
  let minX = sw, maxX = -1, minY = sh, maxY = -1;
  for (let y = 0; y < sh; y++) {
    const row = y * sw;
    for (let x = 0; x < sw; x++) {
      if (data[(row + x) * 4 + 3] >= 4) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return null;
  return { x: sx + minX, y: sy + minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

function extractPhotoCutoutPixels(img, sx, sy, sw, sh, targetSize, fitScale) {
  const MAX_WORK = 384;
  const maxDim = Math.max(sw, sh, 1);
  const workScale = maxDim > MAX_WORK ? (MAX_WORK / maxDim) : 1;
  const ww = Math.max(1, Math.round(sw * workScale));
  const wh = Math.max(1, Math.round(sh * workScale));

  const work = document.createElement('canvas');
  work.width = ww;
  work.height = wh;
  const wCtx = work.getContext('2d');
  wCtx.imageSmoothingEnabled = workScale < 1;
  if (workScale < 1) wCtx.imageSmoothingQuality = 'high';
  wCtx.clearRect(0, 0, ww, wh);
  wCtx.drawImage(img, sx, sy, sw, sh, 0, 0, ww, wh);

  const imgData = wCtx.getImageData(0, 0, ww, wh);
  const data = imgData.data;
  const totalPx = ww * wh;

  // 1. Inspect outer border to detect solid/studio backgrounds (skip if already transparent PNG)
  const borderIndices = [];
  let borderTrans = 0;
  for (let x = 0; x < ww; x++) {
    borderIndices.push(x);
    if (wh > 1) borderIndices.push((wh - 1) * ww + x);
  }
  for (let y = 1; y < wh - 1; y++) {
    borderIndices.push(y * ww);
    if (ww > 1) borderIndices.push(y * ww + (ww - 1));
  }
  for (let i = 0; i < borderIndices.length; i++) {
    if (data[borderIndices[i] * 4 + 3] < 32) borderTrans++;
  }

  if (borderIndices.length > 0 && borderTrans / borderIndices.length < 0.35) {
    // Quantize border pixels to find dominant background color (extra weight on 4 corners)
    const buckets = new Map();
    const cornerSet = new Set([0, ww - 1, (wh - 1) * ww, totalPx - 1]);
    for (let i = 0; i < borderIndices.length; i++) {
      const idx = borderIndices[i];
      const o = idx * 4;
      if (data[o + 3] < 32) continue;
      const key = ((data[o] >> 4) << 8) | ((data[o + 1] >> 4) << 4) | (data[o + 2] >> 4);
      const weight = cornerSet.has(idx) ? 4 : 1;
      buckets.set(key, (buckets.get(key) || 0) + weight);
    }

    let bestKey = -1;
    let bestWeight = -1;
    buckets.forEach((wgt, k) => {
      if (wgt > bestWeight) {
        bestWeight = wgt;
        bestKey = k;
      }
    });

    if (bestKey >= 0) {
      const seedR = ((bestKey >> 8) & 15) * 16 + 8;
      const seedG = ((bestKey >> 4) & 15) * 16 + 8;
      const seedB = (bestKey & 15) * 16 + 8;
      let sumR = 0, sumG = 0, sumB = 0, cnt = 0;
      for (let i = 0; i < borderIndices.length; i++) {
        const o = borderIndices[i] * 4;
        if (data[o + 3] < 32) continue;
        const d = Math.hypot(data[o] - seedR, data[o + 1] - seedG, data[o + 2] - seedB);
        if (d <= 36) {
          sumR += data[o];
          sumG += data[o + 1];
          sumB += data[o + 2];
          cnt++;
        }
      }
      const bgR = cnt > 0 ? sumR / cnt : seedR;
      const bgG = cnt > 0 ? sumG / cnt : seedG;
      const bgB = cnt > 0 ? sumB / cnt : seedB;

      // Measure border backdrop variance so softly lit studio gradients clear cleanly
      let spreadSum = 0;
      let spreadCnt = 0;
      for (let i = 0; i < borderIndices.length; i++) {
        const o = borderIndices[i] * 4;
        if (data[o + 3] < 32) continue;
        const d = Math.hypot(data[o] - bgR, data[o + 1] - bgG, data[o + 2] - bgB);
        if (d <= 56) {
          spreadSum += d;
          spreadCnt++;
        }
      }
      const borderSpread = spreadCnt > 0 ? (spreadSum / spreadCnt) : 6;
      const tol = clamp(34 + borderSpread * 1.45, 36, 66);
      const gradMaxTol = tol * 1.55;

      // 4-neighbor outer-edge BFS flood fill (preserves enclosed inner pixels like eyes/keys)
      const bgMask = new Uint8Array(totalPx);
      const queue = new Int32Array(totalPx);
      let qHead = 0;
      let qTail = 0;

      for (let i = 0; i < borderIndices.length; i++) {
        const idx = borderIndices[i];
        if (bgMask[idx]) continue;
        const o = idx * 4;
        const a = data[o + 3];
        if (a < 24 || Math.hypot(data[o] - bgR, data[o + 1] - bgG, data[o + 2] - bgB) <= tol) {
          bgMask[idx] = 1;
          queue[qTail++] = idx;
        }
      }

      let removedCount = qTail;
      while (qHead < qTail) {
        const cur = queue[qHead++];
        const cx = cur % ww;
        const cy = (cur - cx) / ww;
        const co = cur * 4;
        const cr = data[co], cg = data[co + 1], cb = data[co + 2];

        const tryPush = (nx, ny) => {
          const nIdx = ny * ww + nx;
          if (bgMask[nIdx]) return;
          const no = nIdx * 4;
          const na = data[no + 3];
          if (na < 24) {
            bgMask[nIdx] = 1;
            queue[qTail++] = nIdx;
            removedCount++;
            return;
          }
          const dBg = Math.hypot(data[no] - bgR, data[no + 1] - bgG, data[no + 2] - bgB);
          if (dBg <= tol || (dBg <= gradMaxTol && Math.hypot(data[no] - cr, data[no + 1] - cg, data[no + 2] - cb) <= 18)) {
            bgMask[nIdx] = 1;
            queue[qTail++] = nIdx;
            removedCount++;
          }
        };

        if (cx > 0) tryPush(cx - 1, cy);
        if (cx + 1 < ww) tryPush(cx + 1, cy);
        if (cy > 0) tryPush(cx, cy - 1);
        if (cy + 1 < wh) tryPush(cx, cy + 1);
      }

      // Safety guard: only commit cutout if a meaningful foreground subject remains
      if (removedCount > 0 && removedCount < totalPx * 0.98) {
        for (let i = 0; i < totalPx; i++) {
          if (bgMask[i]) data[i * 4 + 3] = 0;
        }
        // 1px anti-aliased halo cleanup along the outer cutout boundary
        const fringeTol = tol * 1.25;
        for (let y = 0; y < wh; y++) {
          const row = y * ww;
          for (let x = 0; x < ww; x++) {
            const idx = row + x;
            if (bgMask[idx]) continue;
            const touchesBg = (x > 0 && bgMask[idx - 1])
              || (x + 1 < ww && bgMask[idx + 1])
              || (y > 0 && bgMask[idx - ww])
              || (y + 1 < wh && bgMask[idx + ww]);
            if (!touchesBg) continue;
            const o = idx * 4;
            const dBg = Math.hypot(data[o] - bgR, data[o + 1] - bgG, data[o + 2] - bgB);
            if (dBg <= fringeTol) {
              data[o + 3] = 0;
            }
          }
        }
      }
    }
  }

  // 2. Measure tight foreground bounding box
  let minX = ww, maxX = -1, minY = wh, maxY = -1;
  for (let y = 0; y < wh; y++) {
    const row = y * ww;
    for (let x = 0; x < ww; x++) {
      if (data[(row + x) * 4 + 3] >= 36) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) {
    minX = 0; minY = 0; maxX = ww - 1; maxY = wh - 1;
  }
  const boxW = maxX - minX + 1;
  const boxH = maxY - minY + 1;

  // 3. Preserve native 1:1 pixels if the cutout already fits inside targetSize
  const fitsNatively = boxW <= targetSize && boxH <= targetSize && workScale === 1;
  const out = createEmptyPixels(targetSize);

  if (fitsNatively || !fitScale) {
    const dx = Math.floor((targetSize - boxW) * 0.5);
    const dy = Math.floor((targetSize - boxH) * 0.5);
    for (let y = 0; y < boxH; y++) {
      const ty = dy + y;
      if (ty < 0 || ty >= targetSize) continue;
      for (let x = 0; x < boxW; x++) {
        const tx = dx + x;
        if (tx < 0 || tx >= targetSize) continue;
        const o = ((minY + y) * ww + (minX + x)) * 4;
        const a = data[o + 3];
        if (a >= 112) {
          out[ty * targetSize + tx] = rgbaToHex(data[o], data[o + 1], data[o + 2], 1);
        }
      }
    }
    return out;
  }

  // 4. Exact alpha-weighted area downscale into targetSize x targetSize (zero halo fringes!)
  const scale = Math.min(targetSize / boxW, targetSize / boxH);
  const dw = Math.max(1, Math.round(boxW * scale));
  const dh = Math.max(1, Math.round(boxH * scale));
  const dx = Math.floor((targetSize - dw) * 0.5);
  const dy = Math.floor((targetSize - dh) * 0.5);

  for (let oy = 0; oy < dh; oy++) {
    const fy0 = (oy * boxH) / dh;
    const fy1 = ((oy + 1) * boxH) / dh;
    const iy0 = Math.floor(fy0);
    const iy1 = Math.min(boxH - 1, Math.ceil(fy1) - 1);
    for (let ox = 0; ox < dw; ox++) {
      const fx0 = (ox * boxW) / dw;
      const fx1 = ((ox + 1) * boxW) / dw;
      const ix0 = Math.floor(fx0);
      const ix1 = Math.min(boxW - 1, Math.ceil(fx1) - 1);

      let totalArea = 0;
      let alphaAcc = 0;
      let rAcc = 0, gAcc = 0, bAcc = 0, wAcc = 0;

      for (let iy = iy0; iy <= iy1; iy++) {
        const wy = Math.min(fy1, iy + 1) - Math.max(fy0, iy);
        if (wy <= 0) continue;
        const rowOff = (minY + iy) * ww + minX;
        for (let ix = ix0; ix <= ix1; ix++) {
          const wx = Math.min(fx1, ix + 1) - Math.max(fx0, ix);
          if (wx <= 0) continue;
          const area = wx * wy;
          totalArea += area;
          const o = (rowOff + ix) * 4;
          const a = data[o + 3] / 255;
          alphaAcc += a * area;
          if (a >= 0.12) {
            const w = a * area;
            rAcc += data[o] * w;
            gAcc += data[o + 1] * w;
            bAcc += data[o + 2] * w;
            wAcc += w;
          }
        }
      }

      const coverage = totalArea > 0 ? (alphaAcc / totalArea) : 0;
      if (coverage >= 0.42 && wAcc > 0) {
        let r = rAcc / wAcc;
        let g = gAcc / wAcc;
        let b = bAcc / wAcc;
        // Gentle contrast + saturation lift so tiny pixelated photo cutouts stay crisp & readable
        r = (r - 128) * 1.07 + 128;
        g = (g - 128) * 1.07 + 128;
        b = (b - 128) * 1.07 + 128;
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        r = clamp(Math.round(lum + (r - lum) * 1.10), 0, 255);
        g = clamp(Math.round(lum + (g - lum) * 1.10), 0, 255);
        b = clamp(Math.round(lum + (b - lum) * 1.10), 0, 255);
        out[(dy + oy) * targetSize + (dx + ox)] = rgbaToHex(r, g, b, 1);
      }
    }
  }

  return out;
}

export function extractPixelsFromImageRect(img, sx, sy, sw, sh, targetSize, fitScale = true, removeBg = false) {
  if (removeBg) {
    return extractPhotoCutoutPixels(img, sx, sy, sw, sh, targetSize, fitScale);
  }
  const tmp = document.createElement('canvas');
  tmp.width = targetSize;
  tmp.height = targetSize;
  const tCtx = tmp.getContext('2d');
  tCtx.imageSmoothingEnabled = false;
  tCtx.clearRect(0, 0, targetSize, targetSize);

  let srcX = sx;
  let srcY = sy;
  let srcW = sw;
  let srcH = sh;

  // If image exceeds canvas solely due to transparent margins, trim margins first to preserve 1:1 native pixels!
  if ((srcW > targetSize || srcH > targetSize) && srcW <= 2048 && srcH <= 2048) {
    const bounds = measureOpaqueBounds(img, sx, sy, sw, sh);
    if (bounds && bounds.w <= targetSize && bounds.h <= targetSize) {
      srcX = bounds.x;
      srcY = bounds.y;
      srcW = bounds.w;
      srcH = bounds.h;
    }
  }

  // Never upscale small pixel art (e.g. 16x16 into 19x19) — preserve exact 1:1 native pixels!
  const fitsNatively = srcW <= targetSize && srcH <= targetSize;
  if (fitScale && !fitsNatively) {
    const scale = Math.min(targetSize / srcW, targetSize / srcH);
    const dw = Math.max(1, Math.round(srcW * scale));
    const dh = Math.max(1, Math.round(srcH * scale));
    const dx = Math.floor((targetSize - dw) * 0.5);
    const dy = Math.floor((targetSize - dh) * 0.5);
    tCtx.drawImage(img, srcX, srcY, srcW, srcH, dx, dy, dw, dh);
  } else {
    // Exact 1:1 pixel placement centered on canvas (zero mixels / resampling)
    const dx = Math.floor((targetSize - srcW) * 0.5);
    const dy = Math.floor((targetSize - srcH) * 0.5);
    tCtx.drawImage(img, srcX, srcY, srcW, srcH, dx, dy, srcW, srcH);
  }

  const imgData = tCtx.getImageData(0, 0, targetSize, targetSize).data;
  const out = createEmptyPixels(targetSize);
  for (let i = 0; i < targetSize * targetSize; i++) {
    const a = imgData[i * 4 + 3];
    if (a >= 4) {
      out[i] = rgbaToHex(imgData[i * 4], imgData[i * 4 + 1], imgData[i * 4 + 2], a / 255);
    }
  }
  return out;
}

export function pastePixelsAsFloatingSelection(extracted, successMsg) {
  if (isEditorFxOpen()) cancelEditorFx(true);
  commitFloatingSelection(true);
  const s = editor.size;
  const total = s * s;
  const floated = createEmptyPixels(s);
  const mask = new Uint8Array(total);
  let count = 0;
  let paletteChanged = false;

  for (let i = 0; i < total; i++) {
    const hex = extracted[i];
    if (!hex) continue; // Never copy or overwrite with transparent space
    floated[i] = hex;
    mask[i] = 1;
    count++;
    if (editor.palette.length < 64 && !editor.palette.includes(hex)) {
      editor.palette.push(hex);
      paletteChanged = true;
    }
  }

  if (count === 0) {
    setEditorMsg('EMPTY IMAGE');
    SFX.playError();
    return false;
  }

  pushUndo();
  editor.floating = {
    pixels: floated,
    ox: 0,
    oy: 0,
    startOx: 0,
    startOy: 0,
    baseMask: mask.slice(),
    hadPriorSelection: false,
    preLiftFrame: null,
    undoPushed: true,
    transformActive: false
  };
  ensureFloatingTransformSource(editor.floating);
  editor.selection = mask;
  if (paletteChanged) {
    renderPaletteSwatches();
    updateLightOptionsUI();
  }
  syncLightGlowBuffers();
  updateSelectionUI();
  refreshEditorAll();
  markEditorDirty();
  setEditorMsg(successMsg);
  return true;
}

export function importImageIntoEditor(img) {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (!w || !h) return false;

  const removeBg = Boolean(removeBgPasteCheck && removeBgPasteCheck.checked);
  // Detect horizontal spritesheet strip only for multi-cel creation types (skip when cutting out a photo)
  const looksLikeStrip = !removeBg && !isEditorSingleCelMode() && !isLightGlowMode() && w >= h * 2 && h >= 8 && w >= 24 && (w % h === 0 || w >= h * 3);
  if (looksLikeStrip) {
    editor.pendingStripImg = img;
    const guessW = h;
    stripFrameWidthInput.value = String(clamp(guessW, 1, w));
    const count = Math.max(1, Math.floor(w / guessW));
    stripInfo.textContent = `STRIP ${w}x${h} (${count}F)`;
    stripBar.classList.add('visible');
    setEditorMsg('HORIZONTAL STRIP DETECTED');
    return true;
  }

  stripBar.classList.remove('visible');
  editor.pendingStripImg = null;
  const extracted = extractPixelsFromImageRect(img, 0, 0, w, h, editor.size, fitPasteCheck.checked, removeBg);
  return pastePixelsAsFloatingSelection(extracted, `${removeBg ? 'CUTOUT' : 'PASTED'} ${w}x${h}`);
}

export function loadImageSource(srcUrl) {
  return new Promise(resolve => {
    if (!srcUrl) {
      resolve(false);
      return;
    }
    const img = new Image();
    img.onload = () => {
      resolve(Boolean(importImageIntoEditor(img)));
    };
    img.onerror = () => {
      resolve(false);
    };
    img.src = srcUrl;
  });
}

export function loadImageBlob(blob) {
  return new Promise(resolve => {
    if (!blob) {
      resolve(false);
      return;
    }
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(Boolean(importImageIntoEditor(img)));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(false);
    };
    img.src = url;
  });
}

export async function loadImageBlobCandidates(blobs) {
  for (let i = 0; i < blobs.length; i++) {
    const ok = await loadImageBlob(blobs[i]);
    if (ok) {
      editor.clipboardPreferInternal = false;
      return true;
    }
  }
  return false;
}

export async function readSystemClipboardIntoEditor(allowInternalFallback = true) {
  try {
    if (navigator.clipboard && navigator.clipboard.read) {
      const items = await navigator.clipboard.read();
      let sawInternalStamp = false;
      const imageBlobs = [];
      let htmlDataUrl = null;
      let textDataUrl = null;

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const types = Array.from(item.types || []);

        if (types.includes('text/plain')) {
          try {
            const tb = await item.getType('text/plain');
            const txt = await tb.text();
            if (editor.clipboard && txt && txt.trim() === editor.clipboard.stamp) {
              sawInternalStamp = true;
            } else if (!textDataUrl) {
              textDataUrl = extractDataImageUrlFromText(txt);
            }
          } catch (_) {}
        }

        const imgTypes = types
          .filter(t => t.toLowerCase().startsWith('image/'))
          .sort((a, b) => rankImageMime(a) - rankImageMime(b));
        for (let j = 0; j < imgTypes.length; j++) {
          try {
            const b = await item.getType(imgTypes[j]);
            if (b && b.size > 0) imageBlobs.push(b);
          } catch (_) {}
        }

        if (!htmlDataUrl && types.includes('text/html')) {
          try {
            const hb = await item.getType('text/html');
            htmlDataUrl = extractDataImageUrlFromText(await hb.text());
          } catch (_) {}
        }
      }

      if (sawInternalStamp && editor.clipboard) {
        return { handled: true, source: 'internal' };
      }
      if (imageBlobs.length > 0 && await loadImageBlobCandidates(imageBlobs)) {
        return { handled: true, source: 'image' };
      }
      const dataUrl = htmlDataUrl || textDataUrl;
      if (dataUrl && await loadImageSource(dataUrl)) {
        editor.clipboardPreferInternal = false;
        return { handled: true, source: 'dataUrl' };
      }
    }
  } catch (_) {
    // Clipboard API may be restricted or user-denied; fall back gracefully
  }
  return { handled: false, allowInternalFallback };
}

export function openEditor(spriteId = null, launchOpts = null) {
  cancelEditorFx(true);
  closeInstrumentDock(true);
  if (SFX.isCustomMusicPlaying()) SFX.stopCustomMusic();
  editor.hydrating = true;
  stripBar.classList.remove('visible');
  editor.pendingStripImg = null;
  editor.undoStack.length = 0;
  editor.redoStack.length = 0;
  editor.panX = 0;
  editor.panY = 0;
  editor.panning = false;
  editor.modShift = false;
  editor.modAlt = false;
  editor.modCtrl = false;
  editor.activeStrokeTool = null;
  editor.lastX = null;
  editor.lastY = null;
  editor.hoverX = null;
  editor.hoverY = null;
  editor.selection = null;
  editor.floating = null;
  editor.selDragPoints = [];
  editor.brushPreviewUntil = 0;
  if (edBrushHud) edBrushHud.classList.remove('show');
  if (edDraftStatus) edDraftStatus.classList.remove('show');
  editorStageScroll.classList.remove('panning', 'rmb-erasing', 'dragging-move');
  editor.playing = true;
  editor.previewAcc = 0;
  editor.dirty = false;
  setEditorMsg('');

  const existing = (spriteId && typeof spriteId === 'object')
    ? spriteId
    : (spriteId ? getSpriteById(spriteId) : null);
  if (existing && !canEditSprite(existing) && !canCloneSprite(existing)) {
    SFX.playError();
    showToast(`LOCKED BY ${getSpriteCreatorLabel(existing)}`);
    editor.hydrating = false;
    return;
  }
  if (existing) {
    const remixingForeign = !isOwnedByCurrentUser(existing);
    editor.editingId = remixingForeign ? null : existing.id;
    editor.isRemixing = remixingForeign;
    editor.allowClone = remixingForeign ? true : Boolean(existing.allowClone);
    editor.creatorId = remixingForeign ? getCurrentCreatorId() : (existing.creatorId || getCurrentCreatorId());
    editor.creatorName = remixingForeign ? getCurrentCreatorName() : (existing.creatorName || getCurrentCreatorName());
    if (remixingForeign) {
      editor.originId = existing.originId || existing.id;
      editor.originName = existing.originName || existing.name || 'CREATION';
      editor.originCreatorId = existing.originCreatorId || existing.creatorId || '';
      editor.originCreatorName = existing.originCreatorName || existing.creatorName || getSpriteCreatorLabel(existing);
    } else {
      editor.originId = existing.originId || '';
      editor.originName = existing.originName || '';
      editor.originCreatorId = existing.originCreatorId || '';
      editor.originCreatorName = existing.originCreatorName || '';
    }
    editor.size = existing.size;
    editor.type = existing.type;
    editor.subType = existing.subType || getTypeDef(existing.type).subTypes[0];
    editor.customText = existing.customText || '';
    editor.lightOpts = sanitizeLightOpts(existing.lightOpts);
    editor.envOpts = sanitizeEnvOpts(existing.envOpts);
    editor.liquidOpts = sanitizeLiquidOpts(existing.liquidOpts);
    editor.harmOpts = sanitizeHarmOpts(existing.harmOpts);
    editor.actOpts = sanitizeActOpts(existing.actOpts);
    editor.camOpts = sanitizeCamOpts(existing.camOpts, existing.subType);
    editor.backOpts = sanitizeBackOpts(existing.backOpts);
    editor.thingOpts = sanitizeThingOpts(existing.thingOpts);
    editor.changingOpts = sanitizeChangingOpts(existing.changingOpts);
    editor.farbackOpts = sanitizeFarbackOpts(existing.farbackOpts);
    editor.bigOpts = sanitizeBigOpts(existing.bigOpts);
    editor.motionOpts = sanitizeMotionOpts(existing.motionOpts);
    editor.dynamicOpts = sanitizeDynamicOpts(existing.dynamicOpts, existing.subType);
    editor.dynStudioTab = 'visual';
    editor.dynPreviewMarker = 'DEFAULT';
    editor.dynPickingPivot = false;
    editor.interactOpts = sanitizeInteractOpts(existing.interactOpts);
    editor.interactStudioTab = 'builder';
    editor.soundOpts = sanitizeSoundOpts(existing.soundOpts);
    editor.instrumentOpts = sanitizeInstrumentOpts(existing.instrumentOpts);
    editor.musicOpts = sanitizeMusicOpts(existing.musicOpts);
    editor.holderOpts = sanitizeHolderOpts(existing.holderOpts);
    editor.surfaceSound = sanitizeSurfaceSound(existing.surfaceSound);
    editor.poseAction = sanitizePoseAction(existing.poseAction);
    editor.behindPlayer = Boolean(existing.behindPlayer);
    editor.soundTouched = true;
    editor.poseTouched = true;
    editor.lightGlowCell = 0;
    editor.baseLightPixels = (existing.type === 'LIGHT' && existing.subType === 'LIGHT GLOW')
      ? decodeFrame(existing.frames[0], TILE)
      : createEmptyPixels(TILE);
    editor.glowPixels = (existing.type === 'LIGHT' && existing.subType === 'LIGHT GLOW' && existing.glowFrame)
      ? decodeFrame(existing.glowFrame, LIGHT_GLOW_SIZE)
      : createEmptyPixels(LIGHT_GLOW_SIZE);
    editor.animMode = existing.animMode || 'LOOP';
    editor.fps = existing.fps || 6;
    spriteNameInput.value = !isOwnedByCurrentUser(existing)
      ? generateUniqueName(existing.name, state.sprites.map(s => s.name), 20, false)
      : existing.name;

    if (existing.type === 'BODY' && existing.subType !== 'MOTION') {
      editor.stateFrames = {};
      editor.stateFps = {};
      editor.stateModes = sanitizeBodyStateModes(existing.stateModes);
      for (const st of BODY_STATES) {
        const src = existing.states && existing.states[st];
        if (Array.isArray(src) && src.length > 0) {
          editor.stateFrames[st] = src.map(f => decodeFrame(f, existing.size));
        } else if (st === 'STAND') {
          editor.stateFrames.STAND = existing.frames.map(f => decodeFrame(f, existing.size));
        } else {
          editor.stateFrames[st] = [createEmptyPixels(existing.size)];
        }
        editor.stateFps[st] = getSpriteStateFps(existing, st);
      }
      editor.bodyState = 'STAND';
      editor.frames = editor.stateFrames.STAND;
    } else if (existing.type === 'LIGHT' && existing.subType === 'LIGHT GLOW') {
      editor.size = TILE;
      editor.frames = [editor.baseLightPixels];
      editor.stateFps = {};
      editor.stateModes = defaultBodyStateModes();
    } else if (existing.type === 'BODY' && existing.subType === 'MOTION') {
      const dec = existing.frames.map(f => decodeFrame(f, existing.size));
      const f0 = dec[0] || createEmptyPixels(existing.size);
      const f1 = dec[1] || createEmptyPixels(existing.size);
      const keepEffect = dec.length >= 3 && ((existing.motionOpts && existing.motionOpts.v === 2) || dec.length === 3);
      const f2 = keepEffect ? dec[2] : createEmptyPixels(existing.size);
      editor.frames = [f0, f1, f2];
      editor.stateFps = {};
      editor.stateModes = defaultBodyStateModes();
    } else if (existing.type === 'INTERACTING' && existing.subType !== 'TOGGLE' && existing.subType !== 'CYCLE') {
      const dec = existing.frames.map(f => decodeFrame(f, existing.size));
      editor.frames = [
        dec[0] || createEmptyPixels(existing.size),
        dec[1] || createEmptyPixels(existing.size)
      ];
      editor.stateFps = {};
      editor.stateModes = defaultBodyStateModes();
    } else {
      editor.frames = existing.frames.map(f => decodeFrame(f, existing.size));
      editor.stateFps = {};
      editor.stateModes = defaultBodyStateModes();
    }
  } else {
    editor.editingId = null;
    editor.isRemixing = false;
    editor.allowClone = false;
    editor.creatorId = getCurrentCreatorId();
    editor.creatorName = getCurrentCreatorName();
    editor.originId = '';
    editor.originName = '';
    editor.originCreatorId = '';
    editor.originCreatorName = '';
    const initType = launchOpts && typeof launchOpts.initialType === 'string' ? launchOpts.initialType : 'SOLID';
    const initTd = getTypeDef(initType);
    const safeType = initTd ? initTd.id : 'SOLID';
    const safeSub = (launchOpts && launchOpts.initialSubType) || (initTd && initTd.subTypes && initTd.subTypes[0]) || 'SOLID';
    const initSize = (safeType === 'DYNAMIC' || safeType === 'BODY') ? 29 : 19;
    editor.size = initSize;
    editor.type = safeType;
    editor.subType = safeSub;
    editor.customText = '';
    editor.lightOpts = defaultLightOpts();
    editor.envOpts = defaultEnvOpts();
    editor.liquidOpts = defaultLiquidOpts();
    editor.harmOpts = defaultHarmOpts();
    editor.actOpts = defaultActOpts();
    editor.camOpts = defaultCamOpts();
    editor.backOpts = defaultBackOpts();
    editor.thingOpts = defaultThingOpts();
    editor.changingOpts = defaultChangingOpts();
    editor.farbackOpts = defaultFarbackOpts();
    editor.bigOpts = defaultBigOpts();
    editor.motionOpts = defaultMotionOpts();
    editor.dynamicOpts = defaultDynamicOpts();
    editor.dynStudioTab = 'visual';
    editor.dynPreviewMarker = 'DEFAULT';
    editor.dynPickingPivot = false;
    editor.interactOpts = defaultInteractOpts();
    editor.interactStudioTab = 'builder';
    editor.soundOpts = defaultSoundOpts();
    editor.instrumentOpts = defaultInstrumentOpts();
    editor.musicOpts = defaultMusicOpts();
    editor.holderOpts = defaultHolderOpts();
    editor.surfaceSound = 'DEFAULT';
    editor.poseAction = 'NONE';
    editor.behindPlayer = false;
    editor.soundTouched = false;
    editor.poseTouched = false;
    editor.lightGlowCell = 0;
    editor.baseLightPixels = createEmptyPixels(TILE);
    editor.glowPixels = createEmptyPixels(LIGHT_GLOW_SIZE);
    editor.animMode = 'LOOP';
    editor.fps = 6;
    editor.bodyState = 'STAND';
    editor.frames = [createEmptyPixels(editor.size)];
    editor.stateFrames = {};
    editor.stateFps = {};
    editor.stateModes = defaultBodyStateModes();
    const baseDefaultName = editor.type === 'DYNAMIC'
      ? 'DYNAMIC'
      : (editor.type === 'BODY' && editor.subType === 'MOTION' ? 'MOTION' : 'SPRITE');
    spriteNameInput.value = generateUniqueName(baseDefaultName, state.sprites.map(s => s.name), 20, true);
  }

  editor.frameIdx = 0;
  editor.previewIdx = 0;
  editor.previewTick = 0;
  editor.transparent = false;
  editor.color = '#ffffff';
  setEditorType(editor.type, editor.subType, true);
  const savedPal = existing
    ? (Array.isArray(existing.palette) && existing.palette.length
        ? existing.palette
        : (existing.type === 'LIGHT' && existing.lightColor ? [existing.lightColor, ...BASE_PALETTE] : null))
    : null;
  rebuildPaletteFromEditorArt(savedPal);
  setEditorColor(editor.color);
  setEditorAnimMode(editor.animMode);
  setEditorTool('pencil');
  updateSelectionUI();
  updateBrushUI();
  updateShapeFillBtnUI();
  resetSymmetryCenter();
  updateSymmetryUI();
  onionBtn.classList.toggle('active', editor.onionSkin);
  const initTilePreview = (!existing && launchOpts && launchOpts.tilePreview === '3x3') ? '3x3' : '1x1';
  setEditorPreviewTileMode(initTilePreview);
  updatePreviewHeaderUI();
  updateEditorSaveControls();
  updateEditorRightsUI();
  editor.hydrating = false;
  editorModal.classList.add('open');
  state.editorOpen = true;
  emitWorldEvent('editor:state-changed', { open: true });
  notifyPixoEvent('editorOpen');
  // Compute best integer zoom after modal is visible
  requestAnimationFrame(() => {
    if (isLightGlowMode()) selectLightGlowCell(editor.lightGlowCell, true);
    else setEditorSize(editor.size, true);
  });
}

export function migrateSpritePlacementsAcrossWorlds(spriteId, newType, newSubType, newBigOpts = null, prevVisual = null) {
  if (!spriteId) return 0;
  const isNonPlaceableGear = isGearType(newType) || isDynamicCompanion({ type: newType, subType: newSubType }) || isHoldableInstrument({ type: newType, subType: newSubType });
  const targetLayer = isNonPlaceableGear ? null : layerForType(newType, newSubType, newBigOpts);
  const activeWorld = getActiveWorld();
  let migratedTotal = 0;
  let migratedActive = false;
  let dissolvedActive = 0;

  for (let i = 0; i < state.worlds.length; i++) {
    const w = state.worlds[i];
    if (!w || !w.layers) continue;
    const isAct = w === activeWorld;
    let migratedInWorld = false;

    for (const layer of ['bg', 'main', 'fg']) {
      if (layer === targetLayer) continue;
      const map = w.layers[layer];
      if (!map) continue;
      const keysToMove = [];
      for (const k in map) {
        if (map[k] === spriteId) keysToMove.push(k);
      }
      for (let j = 0; j < keysToMove.length; j++) {
        const k = keysToMove[j];
        const prevOrient = (w.orient && w.orient[layer] && w.orient[layer][k]) || 0;
        delete map[k];
        if (w.orient && w.orient[layer]) delete w.orient[layer][k];
        if (targetLayer && w.layers[targetLayer]) {
          delete w.layers[targetLayer][k];
          w.layers[targetLayer][k] = spriteId;
          if (w.orient && w.orient[targetLayer]) {
            if (prevOrient) w.orient[targetLayer][k] = prevOrient;
            else delete w.orient[targetLayer][k];
          }
        }
        if (layer === 'main' && targetLayer !== 'main') {
          if (Array.isArray(w.wires) && w.wires.length > 0) {
            w.wires = w.wires.filter(wire => wire.from !== k && wire.to !== k);
          }
          if (Array.isArray(w.joints) && w.joints.length > 0) {
            w.joints = w.joints.filter(joint => joint.a !== k && joint.b !== k);
          }
        }
        migratedTotal++;
        migratedInWorld = true;
        if (isAct) {
          migratedActive = true;
          runtime.crumbling.delete(k);
          runtime.flexOffsets.delete(k);
          runtime.thingMotion.delete(`${layer}:${k}`);
          runtime.activators.delete(k);
          runtime.activatedTiles.delete(k);
          runtime.switchOverlap.delete(k);
          runtime.doorsOpen.delete(k);
          runtime.doorAnim.delete(k);
          runtime.pistons.delete(k);
          runtime.platePressed.delete(k);
          runtime.timerOn.delete(k);
          runtime.proxActive.delete(k);
          runtime.switchTimers.delete(k);
          runtime.gateOutputs.delete(k);
          runtime.relayTimers.delete(k);
          runtime.exploded.delete(k);
          runtime.explosiveFuses.delete(k);
          runtime.collected.delete(k);
          runtime.interactFrames.delete(k);
          runtime.transforming.delete(`${layer}:${k}`);
          worldFX.tileTriggers.delete(`${layer}:${k}`);
          worldFX.buildPops.delete(`${layer}:${k}`);
          if (layer === 'bg') {
            worldFX.bgPlaceOrder.delete(k);
            worldFX.bgFadeIns.delete(k);
            for (let f = worldFX.bgFadeOuts.length - 1; f >= 0; f--) {
              if (worldFX.bgFadeOuts[f].key === k && worldFX.bgFadeOuts[f].id === spriteId) {
                worldFX.bgFadeOuts.splice(f, 1);
              }
            }
          }
          if (targetLayer === 'bg') {
            worldFX.bgPlaceOrder.set(k, ++worldFX.bgOrderCounter);
          }
          // When converting a placed object into non-placeable gear (BODY / WEARABLE / HOLDABLE), play a crisp dissolve puff
          if (isNonPlaceableGear && dissolvedActive < 48) {
            const pt = parseTileKey(k);
            if (pt) {
              const fxCols = (prevVisual && prevVisual.fxColors) || null;
              worldFX.buildDissolves.push({
                tx: pt.tx,
                ty: pt.ty,
                startUiTime: state.uiTime + Math.min(0.08, dissolvedActive * 0.008),
                duration: 0.24,
                canvas: (prevVisual && prevVisual.canvas) || null,
                size: (prevVisual && prevVisual.canvas && prevVisual.canvas.width) || TILE,
                orient: prevOrient,
                color: (fxCols && fxCols.main) || '#f28c38',
                secondaryColor: (fxCols && fxCols.secondary) || '#ffd48c',
                kind: 'erase'
              });
              dissolvedActive++;
            }
          }
        }
      }
    }
    if (migratedInWorld) markWorldEdited(w);
  }

  if (isNonPlaceableGear) {
    // Scrub only this sprite's ID from undo/redo history so Ctrl+Z can never resurrect a BODY/WEARABLE/HOLDABLE
    pruneSpriteFromWorldHistory(spriteId);
  } else if (migratedActive) {
    clearWorldHistory();
  }
  if (migratedTotal > 0) {
    invalidateBgEffectIndex();
  }
  return migratedTotal;
}

function buildDefaultSoundIconPixels(size = TILE) {
  const s = Math.max(8, Math.round(Number(size) || TILE));
  const px = createEmptyPixels(s);
  const put = (x, y, hex) => {
    if (x < 0 || y < 0 || x >= s || y >= s) return;
    px[y * s + x] = hex;
  };
  const cx = Math.floor(s * 0.5);
  const cy = Math.floor(s * 0.5);
  // Crisp speaker cone + sound waves centered on any canvas size
  for (let dy = -2; dy <= 2; dy++) {
    put(cx - 5, cy + dy, '#d4cdc4');
    put(cx - 4, cy + dy, '#f4eee6');
    put(cx - 3, cy + dy, '#f4eee6');
  }
  for (let dy = -4; dy <= 4; dy++) {
    put(cx - 2, cy + dy, Math.abs(dy) >= 3 ? '#d4cdc4' : '#f4eee6');
  }
  for (let dy = -5; dy <= 5; dy++) {
    put(cx - 1, cy + dy, Math.abs(dy) >= 4 ? '#a8a098' : '#f4eee6');
    put(cx, cy + dy, '#e8dfd4');
  }
  // Warm accent soundwave arcs
  for (let dy = -2; dy <= 2; dy++) put(cx + 2, cy + dy, '#f28c38');
  put(cx + 3, cy - 3, '#f28c38');
  put(cx + 3, cy + 3, '#f28c38');
  for (let dy = -4; dy <= 4; dy++) {
    if (Math.abs(dy) <= 3) put(cx + 5, cy + dy, '#ffd48c');
  }
  put(cx + 4, cy - 4, '#ffd48c');
  put(cx + 4, cy + 4, '#ffd48c');
  return px;
}

function buildDefaultInstrumentIconPixels(size = TILE) {
  const s = Math.max(8, Math.round(Number(size) || TILE));
  const px = createEmptyPixels(s);
  const put = (x, y, hex) => {
    if (x < 0 || y < 0 || x >= s || y >= s) return;
    px[y * s + x] = hex;
  };
  const cx = Math.floor(s * 0.5);
  const cy = Math.floor(s * 0.5);
  // Crisp pixel keyboard deck with white & black keys + warm wooden frame
  for (let x = cx - 7; x <= cx + 7; x++) {
    put(x, cy - 4, '#b86832');
    put(x, cy + 5, '#7a4020');
  }
  for (let y = cy - 3; y <= cy + 4; y++) {
    put(cx - 7, y, '#9c5228');
    put(cx + 7, y, '#9c5228');
    for (let x = cx - 6; x <= cx + 6; x++) {
      put(x, y, y === cy + 4 ? '#d4cdc4' : '#f4eee6');
    }
  }
  // Key dividers & black keys
  for (const dx of [-3, 0, 3]) {
    for (let y = cy - 3; y <= cy + 4; y++) put(cx + dx, y, '#bfb8ae');
  }
  for (const bx of [-4, -1, 2, 4]) {
    for (let y = cy - 3; y <= cy + 1; y++) {
      put(cx + bx, y, '#1b1f29');
      if (bx !== 4) put(cx + bx + 1, y, '#292f3d');
    }
  }
  return px;
}

function buildDefaultMusicIconPixels(size = TILE) {
  const s = Math.max(8, Math.round(Number(size) || TILE));
  const px = createEmptyPixels(s);
  const put = (x, y, hex) => {
    if (x < 0 || y < 0 || x >= s || y >= s) return;
    px[y * s + x] = hex;
  };
  const cx = Math.floor(s * 0.5);
  const cy = Math.floor(s * 0.5);
  // Crisp beaming eighth-notes in warm amber & cream
  for (let x = cx - 2; x <= cx + 5; x++) {
    put(x, cy - 6, '#ffd48c');
    put(x, cy - 5, '#f28c38');
  }
  for (let y = cy - 5; y <= cy + 3; y++) {
    put(cx - 2, y, '#f28c38');
    put(cx - 1, y, '#ffd48c');
  }
  for (let y = cy - 5; y <= cy + 2; y++) {
    put(cx + 4, y, '#f28c38');
    put(cx + 5, y, '#ffd48c');
  }
  for (let dy = 2; dy <= 5; dy++) {
    for (let dx = -5; dx <= -1; dx++) {
      if ((dx === -5 || dx === -1) && (dy === 2 || dy === 5)) continue;
      put(cx + dx, cy + dy, dy <= 3 ? '#ffd48c' : '#f28c38');
    }
  }
  for (let dy = 1; dy <= 4; dy++) {
    for (let dx = 1; dx <= 5; dx++) {
      if ((dx === 1 || dx === 5) && (dy === 1 || dy === 4)) continue;
      put(cx + dx, cy + dy, dy <= 2 ? '#ffd48c' : '#f28c38');
    }
  }
  return px;
}

export function saveCurrentSprite(asCopy = false) {
  if (isEditorFxOpen()) applyEditorFx();
  commitFloatingSelection(false);
  syncLightGlowBuffers();
  const existingOriginal = editor.editingId ? getSpriteById(editor.editingId) : null;
  const rawName = (spriteNameInput.value || '').trim().toUpperCase();
  let name;
  if (asCopy) {
    const baseForCopy = rawName || (existingOriginal ? existingOriginal.name : 'SPRITE');
    const nameTaken = state.sprites.some(s => s.name === baseForCopy);
    name = nameTaken
      ? generateUniqueName(baseForCopy, state.sprites.map(s => s.name), 20, false)
      : baseForCopy.slice(0, 20);
  } else {
    const fallbackName = generateUniqueName('SPRITE', state.sprites.map(s => s.name), 20, true);
    name = (rawName || fallbackName).slice(0, 20);
  }
  const customText = String(editor.customText || '').replace(/\r\n/g, '\n').trim().slice(0, 240);

  let encodedFrames;
  let encodedStates;
  let savedStateFps;
  let savedStateModes;
  let savedSize = editor.size;
  let savedLightColor;
  let savedLightOpts;
  let savedGlowFrame;

  if (isBodyRigMode()) {
    encodedStates = {};
    savedStateFps = {};
    for (const st of BODY_STATES) {
      const list = editor.stateFrames[st];
      if (st === 'STAND') {
        const standList = (Array.isArray(list) && list.length > 0) ? list : [createEmptyPixels(editor.size)];
        encodedStates.STAND = standList.map(encodeFrame);
      } else if (Array.isArray(list) && list.some(f => hasAnyPixel(f))) {
        encodedStates[st] = list.map(encodeFrame);
      }
      savedStateFps[st] = clamp(Math.round(editor.stateFps[st] || editor.fps || 6), 1, 24);
    }
    const cleanModes = sanitizeBodyStateModes(editor.stateModes);
    if (cleanModes.BLINK !== 'OVERLAY' || cleanModes.TALK !== 'OVERLAY' || cleanModes.RUN !== 'WALK') {
      savedStateModes = cleanModes;
    }
    encodedFrames = encodedStates.STAND;
  } else if (isLightGlowMode()) {
    savedSize = TILE;
    encodedFrames = [encodeFrame(editor.baseLightPixels)];
    savedGlowFrame = encodeFrame(editor.glowPixels);
    savedLightColor = getEditorLightColor();
    savedLightOpts = sanitizeLightOpts(editor.lightOpts);
  } else if (editor.type === 'CHANGING') {
    savedSize = TILE;
    const f0 = editor.frames[0] || createEmptyPixels(TILE);
    const f1 = editor.frames[1] || createEmptyPixels(TILE);
    encodedFrames = [encodeFrame(f0), encodeFrame(f1)];
  } else if (isMotionMode()) {
    const f0 = editor.frames[0] || createEmptyPixels(editor.size);
    const f1 = editor.frames[1] || createEmptyPixels(editor.size);
    const f2 = editor.frames[2] || createEmptyPixels(editor.size);
    encodedFrames = [encodeFrame(f0), encodeFrame(f1), encodeFrame(f2)];
    if (editor.motionOpts && typeof editor.motionOpts.sound === 'string' && editor.motionOpts.sound.startsWith('custom:')) {
      const sndSp = getSpriteById(editor.motionOpts.sound.slice(7));
      if (sndSp && sndSp.type === 'SOUND' && sndSp.soundOpts) {
        editor.motionOpts.soundSnap = sanitizeSoundOpts(sndSp.soundOpts);
      }
    }
  } else if (isInteractingFixedTwoMode()) {
    const f0 = editor.frames[0] || createEmptyPixels(editor.size);
    const f1 = editor.frames[1] || createEmptyPixels(editor.size);
    encodedFrames = [encodeFrame(f0), encodeFrame(f1)];
  } else {
    let primaryFrame = editor.frames[0] || createEmptyPixels(editor.size);
    if (!hasAnyPixel(primaryFrame)) {
      if (editor.type === 'SOUND') primaryFrame = buildDefaultSoundIconPixels(editor.size);
      else if (editor.type === 'INSTRUMENT') primaryFrame = buildDefaultInstrumentIconPixels(editor.size);
      else if (editor.type === 'MUSIC') primaryFrame = buildDefaultMusicIconPixels(editor.size);
    }
    encodedFrames = isEditorSingleCelMode()
      ? [encodeFrame(primaryFrame)]
      : editor.frames.map(encodeFrame);
    if (editor.type === 'LIGHT') {
      savedLightColor = getEditorLightColor();
      savedLightOpts = sanitizeLightOpts(editor.lightOpts);
    }
  }

  const baseFps = isBodyRigMode() ? (savedStateFps.STAND || editor.fps || 6) : editor.fps;
  const savedPalette = editor.palette.slice(0, 64);

  let saveNote = '';
  let editedSpriteId = null;
  let editedSpriteMigrated = false;

  if (editor.editingId && !asCopy) {
    const target = getSpriteById(editor.editingId);
    if (target) {
      if (!canEditSprite(target)) {
        SFX.playError();
        showToast(`LOCKED BY ${getSpriteCreatorLabel(target)}`);
        return;
      }
      const prevVisual = {
        canvas: (target._canvases && target._canvases[0]) || null,
        fxColors: getTileFxColors(target, '#f28c38')
      };
      target.name = name;
      target.creatorId = target.creatorId || getCurrentCreatorId();
      target.creatorName = target.creatorName || getCurrentCreatorName();
      target.allowClone = Boolean(editor.allowClone);
      target.originId = target.originId || editor.originId || undefined;
      target.originName = target.originName || editor.originName || undefined;
      target.originCreatorId = target.originCreatorId || editor.originCreatorId || undefined;
      target.originCreatorName = target.originCreatorName || editor.originCreatorName || undefined;
      target.type = editor.type;
      target.subType = editor.subType;
      target.customText = customText;
      target.size = savedSize;
      target.fps = baseFps;
      target.stateFps = isBodyRigMode() ? savedStateFps : undefined;
      target.stateModes = isBodyRigMode() ? savedStateModes : undefined;
      target.animMode = editor.animMode;
      target.frames = encodedFrames;
      target.states = isBodyRigMode() ? encodedStates : undefined;
      target.palette = savedPalette;
      target.lightColor = editor.type === 'LIGHT' ? savedLightColor : undefined;
      target.lightOpts = editor.type === 'LIGHT' ? savedLightOpts : undefined;
      target.glowFrame = isLightGlowMode() ? savedGlowFrame : undefined;
      target.envOpts = editor.type === 'ENVIRONMENT' ? sanitizeEnvOpts(editor.envOpts) : undefined;
      target.liquidOpts = editor.type === 'LIQUID' ? sanitizeLiquidOpts(editor.liquidOpts) : undefined;
      target.harmOpts = editor.type === 'HARMFUL' ? sanitizeHarmOpts(editor.harmOpts) : undefined;
      target.actOpts = editor.type === 'ACTIVATOR' ? sanitizeActOpts(editor.actOpts) : undefined;
      target.camOpts = editor.type === 'CAMERA' ? sanitizeCamOpts(editor.camOpts, editor.subType) : undefined;
      target.backOpts = editor.type === 'BACK' ? sanitizeBackOpts(editor.backOpts) : undefined;
      target.thingOpts = editor.type === 'THING' ? sanitizeThingOpts(editor.thingOpts) : undefined;
      target.changingOpts = editor.type === 'CHANGING' ? sanitizeChangingOpts(editor.changingOpts) : undefined;
      target.farbackOpts = editor.type === 'FARBACK' ? sanitizeFarbackOpts(editor.farbackOpts) : undefined;
      target._fbBadgeSig = '';
      target.bigOpts = editor.type === 'BIG_THING' ? sanitizeBigOpts(editor.bigOpts) : undefined;
      target.motionOpts = (editor.type === 'BODY' && editor.subType === 'MOTION') ? sanitizeMotionOpts(editor.motionOpts) : undefined;
      target.dynamicOpts = editor.type === 'DYNAMIC' ? sanitizeDynamicOpts(editor.dynamicOpts, editor.subType) : undefined;
      target.interactOpts = editor.type === 'INTERACTING' ? sanitizeInteractOpts(editor.interactOpts) : undefined;
      target.soundOpts = editor.type === 'SOUND' ? sanitizeSoundOpts(editor.soundOpts) : undefined;
      target.instrumentOpts = editor.type === 'INSTRUMENT' ? sanitizeInstrumentOpts(editor.instrumentOpts) : undefined;
      target.musicOpts = editor.type === 'MUSIC' ? sanitizeMusicOpts(editor.musicOpts) : undefined;
      target.holderOpts = editor.type === 'HOLDER' ? sanitizeHolderOpts(editor.holderOpts) : undefined;
      const savedSnd = supportsSurfaceSound(editor.type, editor.subType) ? sanitizeSurfaceSound(editor.surfaceSound) : 'DEFAULT';
      target.surfaceSound = savedSnd !== 'DEFAULT' ? savedSnd : undefined;
      const savedPose = supportsPoseAction(editor.type) ? sanitizePoseAction(editor.poseAction) : 'NONE';
      target.poseAction = savedPose !== 'NONE' ? savedPose : undefined;
      target.behindPlayer = (supportsBehindPlayer(editor.type) && editor.behindPlayer) ? true : undefined;
      target.updatedAt = Date.now();
      rebuildSpriteCanvases(target);
      const migratedCount = migrateSpritePlacementsAcrossWorlds(
        target.id,
        target.type,
        target.subType,
        target.type === 'THING' ? target.thingOpts : target.bigOpts,
        prevVisual
      );
      editedSpriteId = target.id;
      editedSpriteMigrated = migratedCount > 0;
      const rtClean = cleanupRuntimeSpriteRefs(target.id, target);
      if ((target.type !== 'BODY' || target.subType === 'MOTION') && state.equippedBodyId === target.id) {
        state.equippedBodyId = null;
        savePrefsNow();
      }
      if ((target.type !== 'BODY' || target.subType !== 'MOTION') && state.activeMotionId === target.id) {
        state.activeMotionId = null;
      }
      if (target.type !== 'WEARABLE' && isWearableEquipped(target.id)) {
        unequipWearableSprite(target.id);
        savePrefsNow();
      } else if (target.type === 'WEARABLE' && isWearableEquipped(target.id)) {
        equipWearableSprite(target);
        savePrefsNow();
      }
      if (target.type !== 'HOLDABLE' && state.equippedHoldableId === target.id) {
        state.equippedHoldableId = null;
        savePrefsNow();
      }
      if (!isDynamicCompanion(target) && state.equippedDynamicId === target.id) {
        state.equippedDynamicId = null;
        runtime.companionDyn = null;
        savePrefsNow();
      }
      if ((isGearType(target.type) || isDynamicCompanion(target)) && state.selectedSpriteId === target.id) {
        state.selectedSpriteId = null;
        resetBrushOrient(0);
        syncWorldToolCursorClass();
      }
      if (migratedCount > 0) {
        saveWorldsNow(false, { touchEdit: false, notifyCloud: true });
      }
      if (isGearType(target.type)) {
        if (migratedCount > 0 && rtClean.dismounted) {
          saveNote = ` (REMOVED ${migratedCount} & DISMOUNTED)`;
        } else if (migratedCount > 0) {
          saveNote = ` (REMOVED ${migratedCount} FROM WORLD)`;
        } else if (rtClean.dismounted) {
          saveNote = ' (DISMOUNTED)';
        }
      } else if (rtClean.dismounted) {
        saveNote = ' (DISMOUNTED)';
      }
      rebuildSpriteIndex();
      syncRuntimeEntities(getActiveWorld(), true);
    }
  } else {
    let maxCreatedAt = 0;
    for (let i = 0; i < state.sprites.length; i++) {
      const t = Number(state.sprites[i].createdAt) || 0;
      if (t > maxCreatedAt) maxCreatedAt = t;
    }
    const createdAt = Math.max(Date.now(), maxCreatedAt + 1);
    const hasRemixOrigin = Boolean(editor.originCreatorName || (asCopy && existingOriginal && !isOwnedByCurrentUser(existingOriginal)));
    const resolvedOriginId = editor.originId || (asCopy && existingOriginal && !isOwnedByCurrentUser(existingOriginal) ? (existingOriginal.originId || existingOriginal.id) : undefined);
    const resolvedOriginName = editor.originName || (asCopy && existingOriginal && !isOwnedByCurrentUser(existingOriginal) ? (existingOriginal.originName || existingOriginal.name) : undefined);
    const resolvedOriginCreatorId = editor.originCreatorId || (asCopy && existingOriginal && !isOwnedByCurrentUser(existingOriginal) ? (existingOriginal.originCreatorId || existingOriginal.creatorId || '') : undefined);
    const resolvedOriginCreatorName = editor.originCreatorName || (asCopy && existingOriginal && !isOwnedByCurrentUser(existingOriginal) ? (existingOriginal.originCreatorName || existingOriginal.creatorName || getSpriteCreatorLabel(existingOriginal)) : undefined);
    const created = sanitizeSprite({
      id: 'sp_' + createdAt + '_' + Math.floor(Math.random() * 9999),
      createdAt,
      creatorId: getCurrentCreatorId(),
      creatorName: getCurrentCreatorName(),
      allowClone: Boolean(editor.allowClone),
      originId: hasRemixOrigin ? resolvedOriginId : undefined,
      originName: hasRemixOrigin ? resolvedOriginName : undefined,
      originCreatorId: hasRemixOrigin ? resolvedOriginCreatorId : undefined,
      originCreatorName: hasRemixOrigin ? resolvedOriginCreatorName : undefined,
      name,
      type: editor.type,
      subType: editor.subType,
      customText,
      size: savedSize,
      fps: baseFps,
      stateFps: isBodyRigMode() ? savedStateFps : undefined,
      stateModes: isBodyRigMode() ? savedStateModes : undefined,
      animMode: editor.animMode,
      frames: encodedFrames,
      states: isBodyRigMode() ? encodedStates : undefined,
      palette: savedPalette,
      lightColor: editor.type === 'LIGHT' ? savedLightColor : undefined,
      lightOpts: editor.type === 'LIGHT' ? savedLightOpts : undefined,
      glowFrame: isLightGlowMode() ? savedGlowFrame : undefined,
      envOpts: editor.type === 'ENVIRONMENT' ? sanitizeEnvOpts(editor.envOpts) : undefined,
      liquidOpts: editor.type === 'LIQUID' ? sanitizeLiquidOpts(editor.liquidOpts) : undefined,
      harmOpts: editor.type === 'HARMFUL' ? sanitizeHarmOpts(editor.harmOpts) : undefined,
      actOpts: editor.type === 'ACTIVATOR' ? sanitizeActOpts(editor.actOpts) : undefined,
      camOpts: editor.type === 'CAMERA' ? sanitizeCamOpts(editor.camOpts, editor.subType) : undefined,
      backOpts: editor.type === 'BACK' ? sanitizeBackOpts(editor.backOpts) : undefined,
      thingOpts: editor.type === 'THING' ? sanitizeThingOpts(editor.thingOpts) : undefined,
      changingOpts: editor.type === 'CHANGING' ? sanitizeChangingOpts(editor.changingOpts) : undefined,
      farbackOpts: editor.type === 'FARBACK' ? sanitizeFarbackOpts(editor.farbackOpts) : undefined,
      bigOpts: editor.type === 'BIG_THING' ? sanitizeBigOpts(editor.bigOpts) : undefined,
      motionOpts: (editor.type === 'BODY' && editor.subType === 'MOTION') ? sanitizeMotionOpts(editor.motionOpts) : undefined,
      dynamicOpts: editor.type === 'DYNAMIC' ? sanitizeDynamicOpts(editor.dynamicOpts, editor.subType) : undefined,
      interactOpts: editor.type === 'INTERACTING' ? sanitizeInteractOpts(editor.interactOpts) : undefined,
      soundOpts: editor.type === 'SOUND' ? sanitizeSoundOpts(editor.soundOpts) : undefined,
      instrumentOpts: editor.type === 'INSTRUMENT' ? sanitizeInstrumentOpts(editor.instrumentOpts) : undefined,
      musicOpts: editor.type === 'MUSIC' ? sanitizeMusicOpts(editor.musicOpts) : undefined,
      holderOpts: editor.type === 'HOLDER' ? sanitizeHolderOpts(editor.holderOpts) : undefined,
      surfaceSound: (supportsSurfaceSound(editor.type, editor.subType) && sanitizeSurfaceSound(editor.surfaceSound) !== 'DEFAULT')
        ? sanitizeSurfaceSound(editor.surfaceSound)
        : undefined,
      poseAction: (supportsPoseAction(editor.type) && sanitizePoseAction(editor.poseAction) !== 'NONE')
        ? sanitizePoseAction(editor.poseAction)
        : undefined,
      behindPlayer: (supportsBehindPlayer(editor.type) && editor.behindPlayer) ? true : undefined
    });
    if (created) {
      state.sprites.push(created);
      rebuildSpriteIndex();
      // Do NOT auto-equip BODY, WEARABLE, HOLDABLE, Holdable INSTRUMENT, or Companion DYNAMIC; arm newly created placeable tiles right away
      if (!isGearType(created.type) && !isDynamicCompanion(created) && !isHoldableInstrument(created)) {
        state.selectedSpriteId = created.id;
        syncWorldToolCursorClass();
      }
    }
  }

  saveSpritesNow();
  if (editedSpriteId) {
    emitWorldEvent('world:sprite-edited', { spriteId: editedSpriteId, migrated: editedSpriteMigrated });
  }
  const savedWasRemix = Boolean(!editedSpriteId && editor.isRemixing && editor.originCreatorName);
  const savedOriginCreator = editor.originCreatorName || '';
  pruneMotionBars();
  clearEditorDraft();
  updateTopUI();
  setSidebarLibrary('CREATIONS');
  closeEditor(true);
  notifyPixoEvent('editorSave');
  SFX.playCreateSuccess();
}

export function closeEditor(fromSave = false) {
  if (!fromSave && isEditorFxOpen()) cancelEditorFx(true);
  if (!fromSave && editor.dirty && editorHasDraftableContent()) {
    flushEditorDraftNow(false);
  }
  clearTimeout(editor.draftTimer);
  editor.draftTimer = null;
  editor.dirty = false;
  editor.isRemixing = false;
  editor.selection = null;
  editor.floating = null;
  editor.selDragPoints = [];
  updateSelectionUI();
  closeOpenCustomSelect(false);
  closeDynamicStudio(true);
  closeInteractingStudio(true);
  closeSoundStudio(true);
  closeInstrumentStudio(true);
  closeMusicStudio(true);
  if (SFX.getCustomMusicId() === '__inspector_preview__') SFX.stopCustomMusic();
  closeTextStudio(true);
  closeSceneryModal(true);
  closeTypePicker();
  editor.playing = false;
  editor.spacePan = false;
  editor.panning = false;
  editor.lastX = null;
  editor.lastY = null;
  editor.hoverX = null;
  editor.hoverY = null;
  editorStageScroll.classList.remove('panning', 'pan-ready', 'rmb-erasing', 'dragging-move');
  editor.pendingStripImg = null;
  stripBar.classList.remove('visible');
  uiTooltip.classList.remove('show');
  if (edDraftStatus) edDraftStatus.classList.remove('show');
  editorModal.classList.remove('open');
  state.editorOpen = false;
  emitWorldEvent('editor:state-changed', { open: false, saved: Boolean(fromSave) });
  renderDraftBar();
  if (!fromSave) notifyPixoEvent('editorClose');
}
