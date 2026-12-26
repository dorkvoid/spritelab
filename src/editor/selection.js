import { SFX } from '../audio.js';
import {
  deselectBtn,
  edFxBar,
  editorCanvas,
  rotAlgoFastBtn,
  rotAlgoRotSpriteBtn,
  selRotCommitGroup,
  selRotSlider,
  selRotVal,
  selTransformBar
} from '../dom.js';
import { emitWorldEvent } from '../events.js';
import { markEditorDirty } from './draft.js';
import { drawEditorCanvas, refreshEditorAll, renderEditorPreview } from './render.js';
import { normalizeAngleDeg, rotateSpriteBuffer } from './rotsprite.js';
import { editor, setEditorMsg, syncLightGlowBuffers } from './state.js';
import { pushUndo } from './tools.js';
import { clamp, createEmptyPixels } from '../utils.js';

export function isSelectionTool(tool) {
  return tool === 'marquee' || tool === 'lasso' || tool === 'wand';
}

export function hasAnySelectedCell(mask) {
  if (!mask) return false;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i]) return true;
  }
  return false;
}

export function editorHasSelection() {
  return Boolean(editor.floating || hasAnySelectedCell(editor.selection));
}

function extractTightSourceFromGrid(grid, s) {
  let minX = s;
  let maxX = -1;
  let minY = s;
  let maxY = -1;
  for (let y = 0; y < s; y++) {
    const row = y * s;
    for (let x = 0; x < s; x++) {
      if (!grid[row + x]) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < minX || maxY < minY) {
    return { pixels: [], w: 0, h: 0, minX: 0, minY: 0 };
  }
  const w = maxX - minX + 1;
  const h = maxY - minY + 1;
  const pixels = new Array(w * h).fill(null);
  for (let y = 0; y < h; y++) {
    const sRow = (minY + y) * s + minX;
    const dRow = y * w;
    for (let x = 0; x < w; x++) {
      pixels[dRow + x] = grid[sRow + x];
    }
  }
  return { pixels, w, h, minX, minY };
}

export function ensureFloatingTransformSource(fl = editor.floating) {
  if (!fl) return null;
  if (Array.isArray(fl.srcPixels) && Number.isFinite(fl.srcW)) {
    return fl;
  }
  const s = editor.size;
  const ext = extractTightSourceFromGrid(fl.pixels || createEmptyPixels(s), s);
  fl.srcPixels = ext.pixels;
  fl.srcW = ext.w;
  fl.srcH = ext.h;
  fl.srcMinX = ext.minX;
  fl.srcMinY = ext.minY;
  fl.angle = Number(fl.angle) || 0;
  fl.rotMode = fl.rotMode || editor.rotMode || 'rotsprite';
  fl.rotPixels = ext.pixels.slice();
  fl.rotW = ext.w;
  fl.rotH = ext.h;
  fl.rotOx = 0;
  fl.rotOy = 0;
  fl.rotCache = null;
  return fl;
}

export function rebuildFloatingRotatedPixels(fl = editor.floating) {
  if (!fl) return false;
  ensureFloatingTransformSource(fl);
  if (!fl.srcW || !fl.srcH) {
    fl.rotPixels = [];
    fl.rotW = 0;
    fl.rotH = 0;
    fl.rotOx = 0;
    fl.rotOy = 0;
    return false;
  }
  const mode = fl.rotMode || editor.rotMode || 'rotsprite';
  const res = rotateSpriteBuffer(fl.srcPixels, fl.srcW, fl.srcH, fl.angle || 0, mode, fl.rotCache);
  fl.rotPixels = res.pixels;
  fl.rotW = res.w;
  fl.rotH = res.h;
  fl.rotOx = res.offsetX;
  fl.rotOy = res.offsetY;
  fl.rotCache = res.cache;
  return true;
}

export function syncFloatingSelectionMask() {
  const fl = editor.floating;
  if (!fl) return;
  const s = editor.size;
  const angle = Number(fl.angle) || 0;
  if (Math.abs(angle) < 0.001 && fl.baseMask) {
    editor.selection = shiftSelectionMask(fl.baseMask, fl.ox || 0, fl.oy || 0, s);
    return;
  }
  ensureFloatingTransformSource(fl);
  const mask = new Uint8Array(s * s);
  let any = false;
  if (fl.rotPixels && fl.rotW > 0 && fl.rotH > 0) {
    const baseX = fl.srcMinX + fl.rotOx + (fl.ox || 0);
    const baseY = fl.srcMinY + fl.rotOy + (fl.oy || 0);
    for (let y = 0; y < fl.rotH; y++) {
      const ny = baseY + y;
      if (ny < 0 || ny >= s) continue;
      const srcRow = y * fl.rotW;
      const dstRow = ny * s;
      for (let x = 0; x < fl.rotW; x++) {
        if (!fl.rotPixels[srcRow + x]) continue;
        const nx = baseX + x;
        if (nx >= 0 && nx < s) {
          mask[dstRow + nx] = 1;
          any = true;
        }
      }
    }
  }
  editor.selection = any ? mask : null;
}

export function updateSelectionUI() {
  const hasSel = editorHasSelection();
  if (deselectBtn) {
    deselectBtn.classList.toggle('disabled-soft', !hasSel);
    deselectBtn.classList.toggle('active', hasSel);
  }
  const fxOpen = Boolean(edFxBar && edFxBar.classList.contains('visible'));
  if (selTransformBar) {
    selTransformBar.classList.toggle('visible', hasSel && !fxOpen);
  }
  const curAngle = editor.floating ? Math.round(normalizeAngleDeg(editor.floating.angle || 0)) : 0;
  if (selRotSlider) {
    selRotSlider.value = String(curAngle);
  }
  if (selRotVal) {
    selRotVal.textContent = `${curAngle}°`;
  }
  const mode = editor.rotMode || 'rotsprite';
  if (rotAlgoRotSpriteBtn) rotAlgoRotSpriteBtn.classList.toggle('active', mode !== 'nearest');
  if (rotAlgoFastBtn) rotAlgoFastBtn.classList.toggle('active', mode === 'nearest');
  if (selRotCommitGroup) {
    selRotCommitGroup.style.display = editor.floating ? 'inline-flex' : 'none';
  }
}

export function getCompositeFramePixels(framePixels = null) {
  const base = framePixels || editor.frames[editor.frameIdx];
  if (!base) return createEmptyPixels(editor.size);
  const fl = editor.floating;
  if (!fl) return base;

  const s = editor.size;
  const out = base.slice();
  const ox = fl.ox || 0;
  const oy = fl.oy || 0;

  if (Array.isArray(fl.rotPixels) && Number.isFinite(fl.rotW) && Number.isFinite(fl.rotH)) {
    const baseX = fl.srcMinX + fl.rotOx + ox;
    const baseY = fl.srcMinY + fl.rotOy + oy;
    for (let y = 0; y < fl.rotH; y++) {
      const ny = baseY + y;
      if (ny < 0 || ny >= s) continue;
      const srcRow = y * fl.rotW;
      const dstRow = ny * s;
      for (let x = 0; x < fl.rotW; x++) {
        const hex = fl.rotPixels[srcRow + x];
        if (!hex) continue;
        const nx = baseX + x;
        if (nx >= 0 && nx < s) out[dstRow + nx] = hex;
      }
    }
    return out;
  }

  if (!fl.pixels) return out;
  const fp = fl.pixels;
  for (let y = 0; y < s; y++) {
    const ny = y + oy;
    if (ny < 0 || ny >= s) continue;
    const srcRow = y * s;
    const dstRow = ny * s;
    for (let x = 0; x < s; x++) {
      const hex = fp[srcRow + x];
      if (!hex) continue;
      const nx = x + ox;
      if (nx >= 0 && nx < s) out[dstRow + nx] = hex;
    }
  }
  return out;
}

export function commitFloatingSelection(markDirty = true) {
  if (!editor.floating) return false;
  editor.frames[editor.frameIdx] = getCompositeFramePixels();
  editor.floating = null;
  editor.hoverTransformHandle = null;
  syncLightGlowBuffers();
  updateSelectionUI();
  if (markDirty) markEditorDirty();
  return true;
}

export function cancelFloatingSelection(showMsg = true) {
  const fl = editor.floating;
  if (!fl) return false;
  if (fl.preLiftFrame) {
    editor.frames[editor.frameIdx] = fl.preLiftFrame.slice();
    editor.selection = fl.baseMask ? fl.baseMask.slice() : null;
    if (fl.undoPushed && editor.undoStack.length > 0) {
      editor.undoStack.pop();
    }
  } else {
    editor.selection = null;
  }
  editor.floating = null;
  editor.hoverTransformHandle = null;
  syncLightGlowBuffers();
  updateSelectionUI();
  refreshEditorAll();
  if (showMsg) setEditorMsg('TRANSFORM CANCELED');
  return true;
}

export function clearEditorSelection(commit = true, showMsg = false) {
  const hadSel = editorHasSelection();
  if (commit) commitFloatingSelection(true);
  else editor.floating = null;
  editor.selection = null;
  editor.selDragPoints = [];
  editor.hoverTransformHandle = null;
  updateSelectionUI();
  if (hadSel) {
    refreshEditorAll();
    if (showMsg) setEditorMsg('DESELECTED');
  }
  return hadSel;
}

export function shiftSelectionMask(mask, dx, dy, s) {
  if (!mask) return null;
  const out = new Uint8Array(s * s);
  let any = false;
  for (let y = 0; y < s; y++) {
    const ny = y + dy;
    if (ny < 0 || ny >= s) continue;
    const srcRow = y * s;
    const dstRow = ny * s;
    for (let x = 0; x < s; x++) {
      if (!mask[srcRow + x]) continue;
      const nx = x + dx;
      if (nx >= 0 && nx < s) {
        out[dstRow + nx] = 1;
        any = true;
      }
    }
  }
  return any ? out : null;
}

export function liftSelectionToFloating(opts = null) {
  if (editor.floating) {
    ensureFloatingTransformSource(editor.floating);
    return true;
  }
  if (!hasAnySelectedCell(editor.selection)) return false;
  const s = editor.size;
  const cur = editor.frames[editor.frameIdx];
  const preLiftFrame = cur.slice();
  const floated = createEmptyPixels(s);
  const remaining = cur.slice();
  let hasPixels = false;
  for (let i = 0; i < s * s; i++) {
    if (editor.selection[i] && cur[i]) {
      floated[i] = cur[i];
      remaining[i] = null;
      hasPixels = true;
    }
  }
  if (opts && opts.requirePixels && !hasPixels) {
    return false;
  }
  const ext = extractTightSourceFromGrid(floated, s);
  editor.frames[editor.frameIdx] = remaining;
  editor.floating = {
    pixels: floated,
    ox: 0,
    oy: 0,
    startOx: 0,
    startOy: 0,
    baseMask: editor.selection.slice(),
    preLiftFrame,
    undoPushed: Boolean(opts && opts.undoPushed),
    srcPixels: ext.pixels,
    srcW: ext.w,
    srcH: ext.h,
    srcMinX: ext.minX,
    srcMinY: ext.minY,
    angle: 0,
    rotMode: editor.rotMode || 'rotsprite',
    rotPixels: ext.pixels.slice(),
    rotW: ext.w,
    rotH: ext.h,
    rotOx: 0,
    rotOy: 0,
    rotCache: null
  };
  updateSelectionUI();
  return true;
}

export function setFloatingRotation(angleDeg, showMsg = true) {
  if (!editorHasSelection()) return false;
  if (!editor.floating) {
    pushUndo();
    const ok = liftSelectionToFloating({ undoPushed: true, requirePixels: true });
    if (!ok) {
      editor.undoStack.pop();
      setEditorMsg('SELECTION EMPTY');
      SFX.playError();
      return false;
    }
  }
  const fl = ensureFloatingTransformSource(editor.floating);
  if (!fl.srcW || !fl.srcH) {
    setEditorMsg('SELECTION EMPTY');
    SFX.playError();
    return false;
  }
  const norm = normalizeAngleDeg(angleDeg);
  fl.angle = norm;
  fl.rotMode = editor.rotMode || 'rotsprite';
  rebuildFloatingRotatedPixels(fl);
  syncFloatingSelectionMask();
  syncLightGlowBuffers();
  updateSelectionUI();
  drawEditorCanvas();
  renderEditorPreview();
  markEditorDirty();
  if (showMsg) {
    const label = fl.rotMode === 'nearest' ? 'FAST' : 'ROTSPRITE';
    setEditorMsg(`${label} ${Math.round(norm)}°`);
  }
  return true;
}

export function stepFloatingRotation(deltaDeg) {
  const cur = editor.floating ? (editor.floating.angle || 0) : 0;
  return setFloatingRotation(normalizeAngleDeg(cur + deltaDeg), true);
}

export function setEditorRotMode(mode) {
  const next = mode === 'nearest' ? 'nearest' : 'rotsprite';
  editor.rotMode = next;
  if (editor.floating) {
    const fl = ensureFloatingTransformSource(editor.floating);
    fl.rotMode = next;
    rebuildFloatingRotatedPixels(fl);
    syncFloatingSelectionMask();
    syncLightGlowBuffers();
    drawEditorCanvas();
    renderEditorPreview();
    markEditorDirty();
    setEditorMsg(`${next === 'nearest' ? 'FAST' : 'ROTSPRITE'} ${Math.round(fl.angle || 0)}°`);
  } else {
    setEditorMsg(next === 'nearest' ? 'ROTATE MODE: FAST' : 'ROTATE MODE: ROTSPRITE');
  }
  updateSelectionUI();
}

export function getSelectionTransformGeometry() {
  if (!editorHasSelection()) return null;
  const s = editor.size;
  const z = editor.zoom;
  const cw = s * z;
  const ch = s * z;
  const fl = editor.floating;

  let minX;
  let minY;
  let maxX;
  let maxY;
  let angle = 0;

  if (fl) {
    ensureFloatingTransformSource(fl);
    if (fl.srcW > 0 && fl.srcH > 0) {
      minX = fl.srcMinX + (fl.ox || 0);
      minY = fl.srcMinY + (fl.oy || 0);
      maxX = minX + fl.srcW - 1;
      maxY = minY + fl.srcH - 1;
      angle = Number(fl.angle) || 0;
    }
  }

  if (minX === undefined) {
    const mask = editor.selection;
    if (!hasAnySelectedCell(mask)) return null;
    minX = s;
    maxX = -1;
    minY = s;
    maxY = -1;
    for (let y = 0; y < s; y++) {
      const row = y * s;
      for (let x = 0; x < s; x++) {
        if (!mask[row + x]) continue;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    if (maxX < minX || maxY < minY) return null;
  }

  const x0 = minX * z;
  const y0 = minY * z;
  const x1 = (maxX + 1) * z;
  const y1 = (maxY + 1) * z;
  const cx = (x0 + x1) * 0.5;
  const cy = (y0 + y1) * 0.5;
  const rad = (angle * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const rotPt = (px, py) => {
    const dx = px - cx;
    const dy = py - cy;
    return {
      x: cx + dx * cos - dy * sin,
      y: cy + dx * sin + dy * cos
    };
  };

  const rawCorners = [
    rotPt(x0, y0),
    rotPt(x1, y0),
    rotPt(x1, y1),
    rotPt(x0, y1)
  ];

  // Clamp visible corner handle knobs safely inside editorCanvas so they stay grabbable even on Select All
  const handlePad = 6;
  const cornerHandles = rawCorners.map(pt => {
    const vx = pt.x - cx;
    const vy = pt.y - cy;
    const len = Math.hypot(vx, vy) || 1;
    const hx = pt.x + (vx / len) * 6;
    const hy = pt.y + (vy / len) * 6;
    return {
      x: clamp(hx, handlePad, Math.max(handlePad, cw - handlePad)),
      y: clamp(hy, handlePad, Math.max(handlePad, ch - handlePad))
    };
  });

  // Top-center rotation lollipop knob along the rotated upward normal
  const topMid = rotPt(cx, y0);
  const upNx = sin;
  const upNy = -cos;
  let stemEndX = topMid.x + upNx * 16;
  let stemEndY = topMid.y + upNy * 16;
  const topPad = 8;
  // If top edge is flush with the canvas ceiling, tuck the lollipop handle just inside the top edge so it stays grabbable
  if (stemEndY < topPad && Math.abs(angle) < 35 && y0 < 14) {
    stemEndY = Math.min(ch - topPad, Math.max(topPad, y0 + 12));
  }
  const topHandle = {
    x: clamp(stemEndX, topPad, Math.max(topPad, cw - topPad)),
    y: clamp(stemEndY, topPad, Math.max(topPad, ch - topPad))
  };

  return {
    minX,
    minY,
    maxX,
    maxY,
    x0,
    y0,
    x1,
    y1,
    cx,
    cy,
    angle,
    rad,
    cos,
    sin,
    corners: rawCorners,
    cornerHandles,
    topMid,
    topHandle,
    isFloating: Boolean(fl)
  };
}

export function hitTestSelectionHandle(clientX, clientY) {
  if (!editorCanvas || !editorHasSelection()) return null;
  const geom = getSelectionTransformGeometry();
  if (!geom) return null;
  const rect = editorCanvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  const px = ((clientX - rect.left) / rect.width) * editorCanvas.width;
  const py = ((clientY - rect.top) / rect.height) * editorCanvas.height;

  const knobRadius = 11;
  if (Math.hypot(px - geom.topHandle.x, py - geom.topHandle.y) <= knobRadius) {
    return { kind: 'rotate-top', geom, px, py };
  }
  for (let i = 0; i < geom.cornerHandles.length; i++) {
    const ch = geom.cornerHandles[i];
    if (Math.hypot(px - ch.x, py - ch.y) <= knobRadius) {
      return { kind: 'rotate-corner', idx: i, geom, px, py };
    }
  }

  if (editor.floating) {
    // Inverse-rotate pointer into local unrotated box to allow smooth repositioning
    const dx = px - geom.cx;
    const dy = py - geom.cy;
    const lx = geom.cx + dx * geom.cos + dy * geom.sin;
    const ly = geom.cy - dx * geom.sin + dy * geom.cos;
    if (lx >= geom.x0 && lx <= geom.x1 && ly >= geom.y0 && ly <= geom.y1) {
      return { kind: 'move', geom, px, py };
    }
  }
  return null;
}

export function buildRectMask(x0, y0, x1, y1, s) {
  const mask = new Uint8Array(s * s);
  const rawMinX = Math.min(x0, x1);
  const rawMaxX = Math.max(x0, x1);
  const rawMinY = Math.min(y0, y1);
  const rawMaxY = Math.max(y0, y1);
  if (rawMaxX < 0 || rawMinX >= s || rawMaxY < 0 || rawMinY >= s) return mask;
  const minX = clamp(rawMinX, 0, s - 1);
  const maxX = clamp(rawMaxX, 0, s - 1);
  const minY = clamp(rawMinY, 0, s - 1);
  const maxY = clamp(rawMaxY, 0, s - 1);
  for (let y = minY; y <= maxY; y++) {
    const row = y * s;
    for (let x = minX; x <= maxX; x++) {
      mask[row + x] = 1;
    }
  }
  return mask;
}

export function rasterMaskSegment(mask, x0, y0, x1, y1, s) {
  let dx = Math.abs(x1 - x0);
  let dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  let cx = x0, cy = y0;
  let guard = 0;
  while (guard++ < 2048) {
    if (cx >= 0 && cx < s && cy >= 0 && cy < s) mask[cy * s + cx] = 1;
    if (cx === x1 && cy === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; cx += sx; }
    if (e2 < dx) { err += dx; cy += sy; }
  }
}

export function buildLassoMask(points, s) {
  const mask = new Uint8Array(s * s);
  if (!points || points.length === 0) return mask;
  if (points.length === 1) {
    const p = points[0];
    if (p.x >= 0 && p.x < s && p.y >= 0 && p.y < s) mask[p.y * s + p.x] = 1;
    return mask;
  }

  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    rasterMaskSegment(mask, a.x, a.y, b.x, b.y, s);
  }

  let minX = s, maxX = -1, minY = s, maxY = -1;
  for (let i = 0; i < points.length; i++) {
    if (points[i].x < minX) minX = points[i].x;
    if (points[i].x > maxX) maxX = points[i].x;
    if (points[i].y < minY) minY = points[i].y;
    if (points[i].y > maxY) maxY = points[i].y;
  }
  if (maxX < 0 || minX >= s || maxY < 0 || minY >= s) return mask;
  minX = clamp(minX, 0, s - 1);
  maxX = clamp(maxX, 0, s - 1);
  minY = clamp(minY, 0, s - 1);
  maxY = clamp(maxY, 0, s - 1);

  const n = points.length;
  for (let y = minY; y <= maxY; y++) {
    const py = y + 0.5;
    for (let x = minX; x <= maxX; x++) {
      if (mask[y * s + x]) continue;
      const px = x + 0.5;
      let inside = false;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const xi = points[i].x + 0.5, yi = points[i].y + 0.5;
        const xj = points[j].x + 0.5, yj = points[j].y + 0.5;
        const intersect = ((yi > py) !== (yj > py)) &&
          (px < ((xj - xi) * (py - yi)) / (yj - yi) + xi);
        if (intersect) inside = !inside;
      }
      if (inside) mask[y * s + x] = 1;
    }
  }
  return mask;
}

export function buildWandMask(pixels, sx, sy, s) {
  const mask = new Uint8Array(s * s);
  if (sx < 0 || sx >= s || sy < 0 || sy >= s) return mask;
  const target = pixels[sy * s + sx];
  const stack = [[sx, sy]];
  const visited = new Uint8Array(s * s);
  while (stack.length > 0) {
    const [x, y] = stack.pop();
    if (x < 0 || x >= s || y < 0 || y >= s) continue;
    const idx = y * s + x;
    if (visited[idx] || pixels[idx] !== target) continue;
    visited[idx] = 1;
    mask[idx] = 1;
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return mask;
}

export function applySelectionMaskOp(nextMask, mode = 'replace') {
  const s = editor.size;
  const total = s * s;
  const out = new Uint8Array(total);
  const prev = (editor.selection && editor.selection.length === total) ? editor.selection : null;
  let count = 0;

  for (let i = 0; i < total; i++) {
    const a = prev ? prev[i] : 0;
    const b = nextMask ? nextMask[i] : 0;
    let v = 0;
    if (mode === 'add') v = (a || b) ? 1 : 0;
    else if (mode === 'sub') v = (a && !b) ? 1 : 0;
    else v = b ? 1 : 0;
    out[i] = v;
    if (v) count++;
  }

  editor.selection = count > 0 ? out : null;
  editor.hoverTransformHandle = null;
  updateSelectionUI();
  drawEditorCanvas();
  return count;
}

export function selectAllEditorPixels() {
  commitFloatingSelection(true);
  const s = editor.size;
  const mask = new Uint8Array(s * s);
  mask.fill(1);
  editor.selection = mask;
  editor.hoverTransformHandle = null;
  updateSelectionUI();
  drawEditorCanvas();
  setEditorMsg('SELECTED ALL');
}

export function deleteSelectedPixels() {
  if (!editorHasSelection()) {
    SFX.playError();
    return false;
  }
  pushUndo();
  if (editor.floating) {
    editor.floating = null;
    editor.hoverTransformHandle = null;
    syncLightGlowBuffers();
    updateSelectionUI();
    refreshEditorAll();
    markEditorDirty();
    setEditorMsg('CLEARED SELECTION');
    return true;
  }
  const s = editor.size;
  const cur = editor.frames[editor.frameIdx];
  let changed = false;
  for (let i = 0; i < s * s; i++) {
    if (editor.selection[i] && cur[i]) {
      cur[i] = null;
      changed = true;
    }
  }
  if (!changed) {
    editor.undoStack.pop();
    setEditorMsg('SELECTION EMPTY');
    SFX.playError();
    return false;
  }
  syncLightGlowBuffers();
  refreshEditorAll();
  markEditorDirty();
  setEditorMsg('CLEARED SELECTION');
  return true;
}

export function writeStampToSystemClipboard(stamp) {
  if (!stamp) return;
  editor.writingClipboard = true;
  try {
    const cb = editor.clipboard;
    if (cb && cb.pixels && navigator.clipboard && navigator.clipboard.write && typeof ClipboardItem !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = cb.w;
      c.height = cb.h;
      const ctx = c.getContext('2d');
      ctx.imageSmoothingEnabled = false;
      for (let y = 0; y < cb.h; y++) {
        for (let x = 0; x < cb.w; x++) {
          const hex = cb.pixels[y * cb.w + x];
          if (hex) {
            ctx.fillStyle = hex;
            ctx.fillRect(x, y, 1, 1);
          }
        }
      }
      c.toBlob(pngBlob => {
        if (!pngBlob) return;
        try {
          const textBlob = new Blob([stamp], { type: 'text/plain' });
          navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob, 'text/plain': textBlob })]).catch(() => {});
        } catch (_) {}
      }, 'image/png');
    }

    const prevFocus = document.activeElement;
    const ta = document.createElement('textarea');
    ta.value = stamp;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.top = '0';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    if (prevFocus && prevFocus !== document.body && typeof prevFocus.focus === 'function') {
      prevFocus.focus({ preventScroll: true });
    }
  } catch (_) {
    // Internal editor.clipboard remains available even if OS clipboard is restricted
  } finally {
    editor.writingClipboard = false;
  }
}

export function copyEditorSelection(isCut = false) {
  const s = editor.size;
  const src = getCompositeFramePixels();
  const mask = hasAnySelectedCell(editor.selection) ? editor.selection : null;

  let minX = s, maxX = -1, minY = s, maxY = -1;
  for (let y = 0; y < s; y++) {
    const row = y * s;
    for (let x = 0; x < s; x++) {
      const idx = row + x;
      if (mask && !mask[idx]) continue;
      if (!src[idx]) continue; // Never copy transparent space
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  if (maxX < minX || maxY < minY) {
    setEditorMsg('NOTHING TO COPY');
    SFX.playError();
    return null;
  }

  const w = maxX - minX + 1;
  const h = maxY - minY + 1;
  const pixels = new Array(w * h).fill(null);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (minY + y) * s + (minX + x);
      if (mask && !mask[idx]) continue;
      if (src[idx]) pixels[y * w + x] = src[idx];
    }
  }

  const stamp = 'SPRITELAB_CLIP:' + Date.now();
  editor.clipboard = { w, h, ox: minX, oy: minY, pixels, stamp };
  editor.clipboardPreferInternal = true;

  if (isCut) {
    pushUndo();
    if (editor.floating) {
      editor.floating = null;
      editor.selection = null;
      editor.hoverTransformHandle = null;
      updateSelectionUI();
    } else {
      const cur = editor.frames[editor.frameIdx];
      for (let i = 0; i < s * s; i++) {
        if (!mask || mask[i]) cur[i] = null;
      }
    }
    syncLightGlowBuffers();
    refreshEditorAll();
    markEditorDirty();
    setEditorMsg(`CUT ${w}x${h}`);
  } else {
    setEditorMsg(`COPIED ${w}x${h}`);
  }
  return stamp;
}

export function pasteEditorClipboard() {
  if (!editor.clipboard || !editor.clipboard.pixels) {
    setEditorMsg('NOTHING TO PASTE');
    SFX.playError();
    return false;
  }
  emitWorldEvent('editor:fx-cancel-before-mutate');
  commitFloatingSelection(true);
  pushUndo();

  const s = editor.size;
  const cb = editor.clipboard;
  const floated = createEmptyPixels(s);
  const mask = new Uint8Array(s * s);

  const baseOx = (cb.ox + cb.w <= s && cb.oy + cb.h <= s)
    ? cb.ox
    : Math.floor((s - cb.w) * 0.5);
  const baseOy = (cb.ox + cb.w <= s && cb.oy + cb.h <= s)
    ? cb.oy
    : Math.floor((s - cb.h) * 0.5);

  let count = 0;
  for (let y = 0; y < cb.h; y++) {
    const ty = baseOy + y;
    if (ty < 0 || ty >= s) continue;
    for (let x = 0; x < cb.w; x++) {
      const hex = cb.pixels[y * cb.w + x];
      if (!hex) continue;
      const tx = baseOx + x;
      if (tx < 0 || tx >= s) continue;
      const idx = ty * s + tx;
      floated[idx] = hex;
      mask[idx] = 1;
      count++;
    }
  }

  if (count === 0) {
    editor.undoStack.pop();
    setEditorMsg('NOTHING TO PASTE');
    SFX.playError();
    return false;
  }

  const ext = extractTightSourceFromGrid(floated, s);
  editor.floating = {
    pixels: floated,
    ox: 0,
    oy: 0,
    startOx: 0,
    startOy: 0,
    baseMask: mask.slice(),
    preLiftFrame: null,
    undoPushed: true,
    srcPixels: ext.pixels,
    srcW: ext.w,
    srcH: ext.h,
    srcMinX: ext.minX,
    srcMinY: ext.minY,
    angle: 0,
    rotMode: editor.rotMode || 'rotsprite',
    rotPixels: ext.pixels.slice(),
    rotW: ext.w,
    rotH: ext.h,
    rotOx: 0,
    rotOy: 0,
    rotCache: null
  };
  editor.selection = mask;
  syncLightGlowBuffers();
  updateSelectionUI();
  refreshEditorAll();
  markEditorDirty();
  setEditorMsg(`PASTED ${cb.w}x${cb.h} (MOVE, ROTATE OR ENTER)`);
  return true;
}

export function transformSelectedPixels(kind) {
  if (kind === 'rotate') {
    return stepFloatingRotation(90);
  }

  commitFloatingSelection(true);
  const s = editor.size;
  const mask = editor.selection;
  if (!hasAnySelectedCell(mask)) return false;

  let minX = s, maxX = -1, minY = s, maxY = -1;
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      if (mask[y * s + x]) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return false;

  pushUndo();
  const cur = editor.frames[editor.frameIdx];
  const nextPx = cur.slice();
  const nextMask = new Uint8Array(s * s);

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (mask[y * s + x]) nextPx[y * s + x] = null;
    }
  }

  if (kind === 'flipH' || kind === 'flipV') {
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (!mask[y * s + x]) continue;
        const nx = kind === 'flipH' ? (minX + maxX - x) : x;
        const ny = kind === 'flipV' ? (minY + maxY - y) : y;
        nextPx[ny * s + nx] = cur[y * s + x];
        nextMask[ny * s + nx] = 1;
      }
    }
  }

  editor.frames[editor.frameIdx] = nextPx;
  editor.selection = hasAnySelectedCell(nextMask) ? nextMask : null;
  syncLightGlowBuffers();
  updateSelectionUI();
  refreshEditorAll();
  markEditorDirty();
  return true;
}
