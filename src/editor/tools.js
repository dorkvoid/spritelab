import { SFX } from '../audio.js';
import { BODY_STATES } from '../constants.js';
import {
  brushShapeBtn,
  brushSizeBtn,
  edBrushHud,
  edCursorCoord,
  editorCanvas,
  editorCanvasFrame,
  editorStageScroll,
  edToolStatus,
  edZoomLabel,
  mirrorXBtn,
  shapeFillBtn,
  symAxisD1Btn,
  symAxisD2Btn,
  symAxisHBtn,
  symAxisVBtn,
  symmetryBar,
  symXVal,
  symYVal
} from '../dom.js';
import { editorHasDraftableContent, markEditorDirty } from './draft.js';
import { notifyPixoEvent } from '../ui/pixo.js';
import { setDynamicPivotAt } from './dynamicUI.js';
import {
  cancelEditorFx,
  handleEditorFxCanvasPick,
  isEditorFxOpen,
  isEditorFxPicking,
  openEditorFx,
  quickReplaceColorAt
} from './fx.js';
import {
  ensureColorInPalette,
  renderPaletteSwatches,
  setEditorColor,
  setEditorTransparent,
  updateColorSwatchUI
} from './palette.js';
import { drawEditorCanvas, refreshEditorAll, renderEditorPreview, updatePreviewHeaderUI } from './render.js';
import { getResizeCursorClassForHandle } from './rotsprite.js';
import {
  applySelectionMaskOp,
  buildLassoMask,
  buildRectMask,
  buildWandMask,
  clearEditorSelection,
  commitFloatingSelection,
  editorHasSelection,
  getCompositeFramePixels,
  hasAnySelectedCell,
  hitTestSelectionHandle,
  isFloatingTransformed,
  isScaleTransformHandle,
  isSelectionTool,
  liftSelectionToFloating,
  setFloatingBoxTransform,
  setFloatingRotation,
  syncFloatingSelectionMask,
  updateSelectionUI
} from './selection.js';
import {
  editor,
  getSymmetryPoints,
  isBodyRigMode,
  isLightGlowMode,
  isSymmetryActive,
  selectLightGlowCell,
  setEditorMsg,
  syncActiveFramesFromState,
  syncLightGlowBuffers,
  updateBodyStateTabDots
} from './state.js';
import { state } from '../state.js';
import { clamp, createEmptyPixels } from '../utils.js';

export function applyEditorPanTransform() {
  editorCanvasFrame.style.transform = `translate(${Math.round(editor.panX)}px, ${Math.round(editor.panY)}px)`;
}

export function setEditorZoom(nextZoom, clientX = null, clientY = null) {
  const z = clamp(Math.round(nextZoom), 2, 48);
  if (z === editor.zoom && editorCanvas.width === editor.size * z) return;
  const oldZ = editor.zoom;
  if (clientX !== null && clientY !== null && oldZ > 0) {
    const rect = editorStageScroll.getBoundingClientRect();
    const relX = clientX - (rect.left + rect.width * 0.5) - editor.panX;
    const relY = clientY - (rect.top + rect.height * 0.5) - editor.panY;
    const ratio = z / oldZ;
    editor.panX -= relX * (ratio - 1);
    editor.panY -= relY * (ratio - 1);
  }
  editor.zoom = z;
  editorCanvas.width = editor.size * z;
  editorCanvas.height = editor.size * z;
  editorCanvas.style.width = editorCanvas.width + 'px';
  editorCanvas.style.height = editorCanvas.height + 'px';
  edZoomLabel.textContent = `${z}x`;
  applyEditorPanTransform();
  drawEditorCanvas();
}

export function fitEditorZoom() {
  const rect = editorStageScroll.getBoundingClientRect();
  const availW = Math.max(120, rect.width - 36);
  const availH = Math.max(120, rect.height - 36);
  const best = clamp(Math.floor(Math.min(availW, availH) / editor.size), 2, 32);
  editor.panX = 0;
  editor.panY = 0;
  editor.zoom = best;
  editorCanvas.width = editor.size * best;
  editorCanvas.height = editor.size * best;
  editorCanvas.style.width = editorCanvas.width + 'px';
  editorCanvas.style.height = editorCanvas.height + 'px';
  edZoomLabel.textContent = `${best}x`;
  applyEditorPanTransform();
  refreshEditorAll();
}

export function getEffectiveEditorTool() {
  if (
    editor.drawing &&
    (editor.activeStrokeTool === 'line' || editor.activeStrokeTool === 'rect' || editor.activeStrokeTool === 'circle')
  ) {
    return editor.activeStrokeTool;
  }
  if (editor.modCtrl) return 'move';
  if (isSelectionTool(editor.tool)) return editor.tool;
  if (editor.modShift) return 'eyedropper';
  if (editor.modAlt) return 'fill';
  return editor.tool;
}

function constrainShapeEndpoint(tool, x0, y0, x1, y1) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  if (dx === 0 && dy === 0) return { x: x1, y: y1 };
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);
  if (tool === 'line') {
    if (ady <= adx * 0.4142) return { x: x1, y: y0 };
    if (adx <= ady * 0.4142) return { x: x0, y: y1 };
    const d = Math.max(adx, ady);
    return { x: x0 + (dx < 0 ? -d : d), y: y0 + (dy < 0 ? -d : d) };
  }
  const d = Math.max(adx, ady);
  return { x: x0 + (dx < 0 ? -d : d), y: y0 + (dy < 0 ? -d : d) };
}

function setEditorStageCursorClass(cls, active) {
  if (editorStageScroll) editorStageScroll.classList.toggle(cls, active);
  if (editorCanvasFrame) editorCanvasFrame.classList.toggle(cls, active);
}

export function syncEditorModifierUI() {
  const eff = getEffectiveEditorTool();
  const displayCursor = (eff === 'pencil' && (editor.transparent || editor.alpha <= 0.002)) ? 'eraser' : eff;
  if (editorStageScroll) editorStageScroll.dataset.cursorTool = displayCursor;
  if (editorCanvasFrame) editorCanvasFrame.dataset.cursorTool = displayCursor;
  const activeHandle = (editor.drawing && editor.activeStrokeTool === 'scale' && editor.transformDrag)
    ? editor.transformDrag.handle
    : editor.hoverTransformHandle;
  const hoverRot = activeHandle === 'rotate-top' || activeHandle === 'rotate-corner';
  const hoverScale = isScaleTransformHandle(activeHandle);
  const hoverMove = activeHandle === 'move';
  const angleNow = editor.floating ? (Number(editor.floating.angle) || 0) : 0;
  const resizeCls = hoverScale ? getResizeCursorClassForHandle(activeHandle, angleNow) : null;
  setEditorStageCursorClass('rotate-cursor', hoverRot || (editor.drawing && editor.activeStrokeTool === 'rotate'));
  setEditorStageCursorClass('resize-ew', resizeCls === 'resize-ew');
  setEditorStageCursorClass('resize-ns', resizeCls === 'resize-ns');
  setEditorStageCursorClass('resize-nwse', resizeCls === 'resize-nwse');
  setEditorStageCursorClass('resize-nesw', resizeCls === 'resize-nesw');
  setEditorStageCursorClass('move-cursor', !hoverRot && !hoverScale && (eff === 'move' || hoverMove));
  setEditorStageCursorClass('eyedrop-cursor', !hoverRot && !hoverScale && eff === 'eyedropper');
  setEditorStageCursorClass('fill-cursor', !hoverRot && !hoverScale && eff === 'fill');
  setEditorStageCursorClass('select-cursor', !hoverRot && !hoverScale && !hoverMove && isSelectionTool(eff));
  document.querySelectorAll('.tool-btn[data-tool]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tool === eff);
  });
  if (edToolStatus) {
    const usesBrush = eff === 'pencil' || eff === 'eraser' || eff === 'line';
    const label = eff.charAt(0).toUpperCase() + eff.slice(1);
    edToolStatus.textContent = usesBrush
      ? `${label} ${editor.brushSize}px ${editor.brushShape === 'circle' ? 'Cir' : 'Sq'}`
      : label;
  }
}

export function setEditorTool(tool) {
  editor.tool = tool;
  if (tool === 'eraser') {
    editor.transparent = true;
    updateColorSwatchUI();
    renderPaletteSwatches();
  } else if (tool === 'pencil' && editor.transparent) {
    editor.transparent = false;
    updateColorSwatchUI();
    renderPaletteSwatches();
  }
  syncEditorModifierUI();
  drawEditorCanvas();
}

export function updateBrushUI() {
  brushSizeBtn.textContent = `${editor.brushSize}px`;
  brushShapeBtn.innerHTML = editor.brushShape === 'circle'
    ? '<svg class="px-ico" viewBox="0 0 16 16"><rect x="6" y="2" width="4" height="12"/><rect x="2" y="6" width="12" height="4"/><rect x="4" y="3" width="8" height="10"/><rect x="3" y="4" width="10" height="8"/></svg>'
    : '<svg class="px-ico" viewBox="0 0 16 16"><rect x="3" y="3" width="10" height="10"/></svg>';
  syncEditorModifierUI();
}

export function showBrushSizeHud() {
  edBrushHud.textContent = `${editor.brushSize}PX ${editor.brushShape.toUpperCase()}`;
  edBrushHud.classList.add('show');
  editor.brushPreviewUntil = state.uiTime + 0.85;
  drawEditorCanvas();
}

export function setEditorBrushSize(val, showHud = false) {
  const next = clamp(Math.round(val), 1, 12);
  editor.brushSize = next;
  updateBrushUI();
  if (showHud) showBrushSizeHud();
}

export function setEditorBrushShape(shape, showHud = false) {
  editor.brushShape = shape === 'circle' ? 'circle' : 'square';
  updateBrushUI();
  if (showHud) showBrushSizeHud();
}

export function updateShapeFillBtnUI() {
  shapeFillBtn.classList.toggle('active', editor.shapeFilled);
  shapeFillBtn.innerHTML = editor.shapeFilled
    ? '<svg class="px-ico" style="width:12px;height:12px" viewBox="0 0 16 16"><rect x="2" y="2" width="12" height="12"/></svg><span>FILL</span>'
    : '<svg class="px-ico" style="width:12px;height:12px" viewBox="0 0 16 16"><rect x="2" y="2" width="12" height="2"/><rect x="2" y="12" width="12" height="2"/><rect x="2" y="4" width="2" height="8"/><rect x="12" y="4" width="2" height="8"/></svg><span>OUT</span>';
}

function formatSymCoord(v) {
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

export function updateSymmetryUI() {
  const sym = editor.symmetry;
  const active = isSymmetryActive();
  editor.mirrorX = active;

  if (mirrorXBtn) {
    mirrorXBtn.classList.toggle('active', sym.enabled);
    // Render dynamic 16x16 icon reflecting currently selected symmetry axes
    let parts = '';
    if (!sym.enabled || (!sym.h && !sym.v && !sym.d1 && !sym.d2)) {
      parts =
        '<rect x="7" y="1" width="2" height="2"/><rect x="7" y="5" width="2" height="2"/><rect x="7" y="9" width="2" height="2"/><rect x="7" y="13" width="2" height="2"/>' +
        '<rect x="5" y="4" width="1" height="8"/><rect x="4" y="5" width="1" height="6"/><rect x="3" y="6" width="1" height="4"/><rect x="2" y="7" width="1" height="2"/>' +
        '<g opacity="0.5"><rect x="10" y="4" width="1" height="8"/><rect x="11" y="5" width="1" height="6"/><rect x="12" y="6" width="1" height="4"/><rect x="13" y="7" width="1" height="2"/></g>';
    } else {
      if (sym.h) parts += '<rect x="7" y="1" width="2" height="14"/>';
      if (sym.v) parts += '<rect x="1" y="7" width="14" height="2"/>';
      if (sym.d1) parts += '<rect x="2" y="2" width="2" height="2"/><rect x="4" y="4" width="2" height="2"/><rect x="6" y="6" width="2" height="2"/><rect x="8" y="8" width="2" height="2"/><rect x="10" y="10" width="2" height="2"/><rect x="12" y="12" width="2" height="2"/>';
      if (sym.d2) parts += '<rect x="12" y="2" width="2" height="2"/><rect x="10" y="4" width="2" height="2"/><rect x="8" y="6" width="2" height="2"/><rect x="6" y="8" width="2" height="2"/><rect x="4" y="10" width="2" height="2"/><rect x="2" y="12" width="2" height="2"/>';
      if (sym.h && !sym.v && !sym.d1 && !sym.d2) {
        parts += '<rect x="3" y="5" width="2" height="6"/><rect x="11" y="5" width="2" height="6"/>';
      } else if (sym.v && !sym.h && !sym.d1 && !sym.d2) {
        parts += '<rect x="5" y="3" width="6" height="2"/><rect x="5" y="11" width="6" height="2"/>';
      }
    }
    mirrorXBtn.innerHTML = `<svg class="px-ico" viewBox="0 0 16 16">${parts}</svg>`;
    mirrorXBtn.dataset.tip = 'Mirror (M)';
  }

  if (symmetryBar) symmetryBar.classList.toggle('visible', sym.enabled);
  if (symAxisHBtn) symAxisHBtn.classList.toggle('active', sym.h);
  if (symAxisVBtn) symAxisVBtn.classList.toggle('active', sym.v);
  if (symAxisD1Btn) symAxisD1Btn.classList.toggle('active', sym.d1);
  if (symAxisD2Btn) symAxisD2Btn.classList.toggle('active', sym.d2);
  if (symXVal) symXVal.textContent = formatSymCoord(sym.x);
  if (symYVal) symYVal.textContent = formatSymCoord(sym.y);
}

export function toggleSymmetryEnabled(forceState = null) {
  const sym = editor.symmetry;
  const next = forceState === null ? !sym.enabled : Boolean(forceState);
  sym.enabled = next;
  if (next && !sym.h && !sym.v && !sym.d1 && !sym.d2) {
    sym.h = true;
  }
  updateSymmetryUI();
  drawEditorCanvas();
}

export function toggleSymmetryAxis(axis) {
  const sym = editor.symmetry;
  if (!(axis in sym)) return;
  sym[axis] = !sym[axis];
  sym.enabled = true;
  updateSymmetryUI();
  drawEditorCanvas();
}

export function nudgeSymmetryAxis(coord, delta) {
  const sym = editor.symmetry;
  if (coord !== 'x' && coord !== 'y') return;
  const prev = sym[coord];
  const next = Math.round((prev + delta) * 2) * 0.5;
  sym[coord] = clamp(next, 1, Math.max(1, editor.size - 1));
  if (sym[coord] === prev) {
    SFX.playError();
    return;
  }
  updateSymmetryUI();
  drawEditorCanvas();
}

/* Editor Undo / Redo (body-state, all-poses, light-glow cell & all-frames FX aware) */
export function captureUndoSnapshot(scopeArg = false) {
  let allFrames = null;
  let allStateFrames = null;
  let lightGlowBoth = null;

  if (scopeArg === 'allBody' && isBodyRigMode()) {
    allStateFrames = {};
    for (const st of BODY_STATES) {
      const list = editor.stateFrames[st];
      if (Array.isArray(list) && list.length > 0) {
        allStateFrames[st] = list.map(f => f.slice());
      }
    }
  } else if (scopeArg === 'allLightGlow' && isLightGlowMode()) {
    syncLightGlowBuffers(false);
    lightGlowBoth = {
      cell0: editor.baseLightPixels.slice(),
      cell1: editor.glowPixels.slice()
    };
  } else if (scopeArg === true || scopeArg === 'pose') {
    allFrames = editor.frames.map(f => f.slice());
  }

  return {
    bodyState: isBodyRigMode() ? editor.bodyState : null,
    lightGlowCell: isLightGlowMode() ? editor.lightGlowCell : null,
    frameIdx: editor.frameIdx,
    size: editor.size,
    pixels: getCompositeFramePixels().slice(),
    allFrames,
    allStateFrames,
    lightGlowBoth,
    selection: editor.selection ? editor.selection.slice() : null
  };
}

export function applyUndoSnapshot(snap) {
  if (!snap) return;
  editor.floating = null;
  editor.hoverTransformHandle = null;
  editor.transformDrag = null;
  if (snap.lightGlowBoth && isLightGlowMode()) {
    editor.baseLightPixels = snap.lightGlowBoth.cell0.slice();
    editor.glowPixels = snap.lightGlowBoth.cell1.slice();
    editor.glowPreviewDirty = true;
    if (snap.lightGlowCell !== null && snap.lightGlowCell !== editor.lightGlowCell) {
      selectLightGlowCell(snap.lightGlowCell, true);
    } else {
      editor.frames = [editor.lightGlowCell === 1 ? editor.glowPixels : editor.baseLightPixels];
    }
    editor.selection = null;
    syncLightGlowBuffers();
    updateSelectionUI();
    refreshEditorAll();
    markEditorDirty();
    return;
  }

  if (snap.allStateFrames && isBodyRigMode() && snap.size === editor.size) {
    for (const st of BODY_STATES) {
      if (Array.isArray(snap.allStateFrames[st]) && snap.allStateFrames[st].length > 0) {
        editor.stateFrames[st] = snap.allStateFrames[st].map(f => f.slice());
      }
    }
    if (snap.bodyState && BODY_STATES.includes(snap.bodyState)) {
      editor.bodyState = snap.bodyState;
    }
    syncActiveFramesFromState();
    editor.frameIdx = clamp(snap.frameIdx, 0, editor.frames.length - 1);
    editor.selection = (snap.selection && snap.selection.length === snap.size * snap.size)
      ? snap.selection.slice()
      : null;
    updateBodyStateTabDots();
    updatePreviewHeaderUI();
    updateSelectionUI();
    refreshEditorAll();
    markEditorDirty();
    return;
  }

  if (isLightGlowMode() && snap.lightGlowCell !== null && snap.lightGlowCell !== editor.lightGlowCell) {
    selectLightGlowCell(snap.lightGlowCell, true);
  } else if (isBodyRigMode() && snap.bodyState && snap.bodyState !== editor.bodyState) {
    editor.bodyState = snap.bodyState;
    syncActiveFramesFromState();
    updateBodyStateTabDots();
    updatePreviewHeaderUI();
  }
  if (snap.size === editor.size) {
    if (Array.isArray(snap.allFrames) && snap.allFrames.length > 0) {
      const restored = snap.allFrames.map(f => f.slice());
      editor.frames = restored;
      if (isBodyRigMode()) editor.stateFrames[editor.bodyState] = restored;
      editor.frameIdx = clamp(snap.frameIdx, 0, editor.frames.length - 1);
    } else {
      editor.frameIdx = clamp(snap.frameIdx, 0, editor.frames.length - 1);
      editor.frames[editor.frameIdx] = snap.pixels.slice();
    }
    editor.selection = (snap.selection && snap.selection.length === snap.size * snap.size)
      ? snap.selection.slice()
      : null;
    syncLightGlowBuffers();
    updateSelectionUI();
    refreshEditorAll();
    markEditorDirty();
  }
}

function getUndoSnapScope(snap) {
  if (!snap) return false;
  if (snap.allStateFrames) return 'allBody';
  if (snap.lightGlowBoth) return 'allLightGlow';
  return Boolean(snap.allFrames);
}

export function pushUndo(scopeArg = false) {
  editor.undoStack.push(captureUndoSnapshot(scopeArg));
  if (editor.undoStack.length > 60) editor.undoStack.shift();
  editor.redoStack.length = 0;
}

export function doUndo() {
  if (isEditorFxOpen()) cancelEditorFx(true);
  if (editor.undoStack.length === 0) {
    setEditorMsg('NOTHING TO UNDO');
    SFX.playError();
    return;
  }
  const prev = editor.undoStack.pop();
  editor.redoStack.push(captureUndoSnapshot(getUndoSnapScope(prev)));
  applyUndoSnapshot(prev);
}

export function doRedo() {
  if (isEditorFxOpen()) cancelEditorFx(true);
  if (editor.redoStack.length === 0) {
    setEditorMsg('NOTHING TO REDO');
    SFX.playError();
    return;
  }
  const next = editor.redoStack.pop();
  editor.undoStack.push(captureUndoSnapshot(getUndoSnapScope(next)));
  applyUndoSnapshot(next);
}

/* Pixel Drawing, Brush Footprint, Flood Fill & Toroidal Wrap-Around Shift */
export function getBrushOffsets(size, shape) {
  const n = clamp(Math.round(size), 1, 12);
  const min = -Math.floor((n - 1) / 2);
  const max = min + n - 1;
  const offsets = [];
  if (shape === 'circle' && n >= 3) {
    const center = (min + max) * 0.5;
    // Pixel-art circle radius: 3px forms a crisp '+' cross (omits corners), 4px+ forms rounded pixel circles
    const r = n * 0.5 - 0.26;
    const rSq = r * r;
    for (let dy = min; dy <= max; dy++) {
      for (let dx = min; dx <= max; dx++) {
        const distSq = (dx - center) * (dx - center) + (dy - center) * (dy - center);
        if (distSq <= rSq) offsets.push([dx, dy]);
      }
    }
    return offsets;
  }
  for (let dy = min; dy <= max; dy++) {
    for (let dx = min; dx <= max; dx++) {
      offsets.push([dx, dy]);
    }
  }
  return offsets;
}

export function plotSinglePixel(pixels, x, y, hex, useSymmetry) {
  const s = editor.size;
  const mask = (!editor.floating && hasAnySelectedCell(editor.selection)) ? editor.selection : null;
  const pts = useSymmetry ? getSymmetryPoints(x, y, s) : [[x, y]];
  for (let i = 0; i < pts.length; i++) {
    const px = pts[i][0];
    const py = pts[i][1];
    if (px >= 0 && px < s && py >= 0 && py < s) {
      const idx = py * s + px;
      if (!mask || mask[idx]) pixels[idx] = hex;
    }
  }
}

export function stampBrushPixel(pixels, cx, cy, hex, mirrorX) {
  const offsets = getBrushOffsets(editor.brushSize, editor.brushShape);
  for (let i = 0; i < offsets.length; i++) {
    plotSinglePixel(pixels, cx + offsets[i][0], cy + offsets[i][1], hex, mirrorX);
  }
}

export function drawPixelLine(pixels, x0, y0, x1, y1, hex, mirrorX) {
  let dx = Math.abs(x1 - x0);
  let dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  let cx = x0, cy = y0;
  let guard = 0;
  while (guard++ < 2048) {
    stampBrushPixel(pixels, cx, cy, hex, mirrorX);
    if (cx === x1 && cy === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; cx += sx; }
    if (e2 < dx) { err += dx; cy += sy; }
  }
}

export function drawPixelRect(pixels, x0, y0, x1, y1, hex, filled, mirrorX) {
  const s = editor.size;
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1);
  const maxY = Math.max(y0, y1);
  const startY = mirrorX ? minY : Math.max(0, minY);
  const endY = mirrorX ? maxY : Math.min(s - 1, maxY);
  const startX = mirrorX ? minX : Math.max(0, minX);
  const endX = mirrorX ? maxX : Math.min(s - 1, maxX);
  for (let y = startY; y <= endY; y++) {
    for (let x = startX; x <= endX; x++) {
      if (filled || x === minX || x === maxX || y === minY || y === maxY) {
        plotSinglePixel(pixels, x, y, hex, mirrorX);
      }
    }
  }
}

export function drawPixelCircle(pixels, x0, y0, x1, y1, hex, filled, mirrorX) {
  const s = editor.size;
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1);
  const maxY = Math.max(y0, y1);
  const startY = mirrorX ? minY : Math.max(0, minY);
  const endY = mirrorX ? maxY : Math.min(s - 1, maxY);
  const startX = mirrorX ? minX : Math.max(0, minX);
  const endX = mirrorX ? maxX : Math.min(s - 1, maxX);
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const rx = Math.max(0.5, (maxX - minX) * 0.5 + 0.35);
  const ry = Math.max(0.5, (maxY - minY) * 0.5 + 0.35);

  for (let y = startY; y <= endY; y++) {
    for (let x = startX; x <= endX; x++) {
      const nx = (x - cx) / rx;
      const ny = (y - cy) / ry;
      const d = nx * nx + ny * ny;
      if (filled) {
        if (d <= 1.0) plotSinglePixel(pixels, x, y, hex, mirrorX);
      } else if (d <= 1.0) {
        const inX = Math.max(0.01, rx - 1.05);
        const inY = Math.max(0.01, ry - 1.05);
        const id = ((x - cx) / inX) ** 2 + ((y - cy) / inY) ** 2;
        if (id >= 1.0 || rx <= 1.2 || ry <= 1.2) {
          plotSinglePixel(pixels, x, y, hex, mirrorX);
        }
      }
    }
  }
}

export function floodFill(pixels, sx, sy, fillHex) {
  const s = editor.size;
  const mask = (!editor.floating && hasAnySelectedCell(editor.selection)) ? editor.selection : null;
  if (mask && !mask[sy * s + sx]) return false;
  const target = pixels[sy * s + sx];
  if (target === fillHex) return false;
  const stack = [[sx, sy]];
  const visited = new Uint8Array(s * s);
  let changed = false;
  while (stack.length > 0) {
    const [x, y] = stack.pop();
    if (x < 0 || x >= s || y < 0 || y >= s) continue;
    const idx = y * s + x;
    if (visited[idx] || pixels[idx] !== target) continue;
    if (mask && !mask[idx]) continue;
    visited[idx] = 1;
    pixels[idx] = fillHex;
    changed = true;
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return changed;
}

function applyFloodFillSegment(frame, x0, y0, x1, y1, fillHex) {
  const s = editor.size;
  const useSym = isSymmetryActive();
  let dx = Math.abs(x1 - x0);
  let dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  let cx = x0;
  let cy = y0;
  let guard = 0;
  let changed = false;

  while (guard++ < 2048) {
    if (cx >= 0 && cx < s && cy >= 0 && cy < s) {
      const curPx = frame[cy * s + cx];
      if (editor.fillDragTarget === undefined && curPx !== fillHex) {
        editor.fillDragTarget = curPx;
      }
      if (editor.fillDragTarget !== undefined && curPx === editor.fillDragTarget) {
        const seeds = useSym ? getSymmetryPoints(cx, cy, s) : [[cx, cy]];
        for (let i = 0; i < seeds.length; i++) {
          const px = seeds[i][0];
          const py = seeds[i][1];
          if (px >= 0 && px < s && py >= 0 && py < s && frame[py * s + px] === editor.fillDragTarget) {
            if (floodFill(frame, px, py, fillHex)) changed = true;
          }
        }
      }
    }
    if (cx === x1 && cy === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; cx += sx; }
    if (e2 < dx) { err += dx; cy += sy; }
  }
  return changed;
}

/* Seamless toroidal wrap-around shift (never clips or deletes pixels) */
export function shiftPixels(pixels, dx, dy) {
  const s = editor.size;
  const out = createEmptyPixels(s);
  const sx = ((dx % s) + s) % s;
  const sy = ((dy % s) + s) % s;
  for (let y = 0; y < s; y++) {
    const ny = (y + sy) % s;
    const srcRow = y * s;
    const dstRow = ny * s;
    for (let x = 0; x < s; x++) {
      out[dstRow + ((x + sx) % s)] = pixels[srcRow + x];
    }
  }
  return out;
}

export function nudgeEditorFrame(dx, dy) {
  if (editor.drawing) return;
  if (editorHasSelection()) {
    if (!editor.floating) {
      pushUndo();
      liftSelectionToFloating({ undoPushed: true });
    }
    editor.floating.ox += dx;
    editor.floating.oy += dy;
    syncFloatingSelectionMask();
    syncLightGlowBuffers();
    updateSelectionUI();
    drawEditorCanvas();
    renderEditorPreview();
    markEditorDirty();
    return;
  }
  pushUndo();
  editor.frames[editor.frameIdx] = shiftPixels(editor.frames[editor.frameIdx], dx, dy);
  syncLightGlowBuffers();
  refreshEditorAll();
  markEditorDirty();
}

function captureEditorPointer(pointerId) {
  const host = editorStageScroll || editorCanvas;
  try { if (host) host.setPointerCapture(pointerId); } catch (_) {}
}

function releaseEditorPointer(pointerId) {
  const host = editorStageScroll || editorCanvas;
  try { if (host) host.releasePointerCapture(pointerId); } catch (_) {}
}

function editorPixelsDiffer(a, b) {
  if (!a || !b || a.length !== b.length) return true;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return true;
  }
  return false;
}

export function getEditorCanvasCoords(e) {
  const rect = editorCanvas.getBoundingClientRect();
  const s = editor.size;
  const rawX = Math.floor(((e.clientX - rect.left) / Math.max(1, rect.width)) * s);
  const rawY = Math.floor(((e.clientY - rect.top) / Math.max(1, rect.height)) * s);
  const margin = Math.max(s * 2, 64);
  const x = clamp(rawX, -margin, s + margin);
  const y = clamp(rawY, -margin, s + margin);
  return {
    x,
    y,
    cx: clamp(x, 0, s - 1),
    cy: clamp(y, 0, s - 1),
    inBounds: x >= 0 && x < s && y >= 0 && y < s
  };
}

export function applyEditorStroke(x, y, isStart) {
  const tool = editor.activeStrokeTool || getEffectiveEditorTool();
  const isErase = editor.drawButton === 2 || tool === 'eraser' || editor.transparent || editor.alpha <= 0.002;
  const drawHex = isErase ? null : editor.color;

  if (tool === 'marquee') {
    if (x !== editor.selDragEndX || y !== editor.selDragEndY) editor.selDragMoved = true;
    editor.selDragEndX = x;
    editor.selDragEndY = y;
    drawEditorCanvas();
    return;
  }

  if (tool === 'lasso') {
    const pts = editor.selDragPoints;
    const last = pts[pts.length - 1];
    if (!last || last.x !== x || last.y !== y) {
      if (pts.length > 0) editor.selDragMoved = true;
      pts.push({ x, y });
      drawEditorCanvas();
    }
    return;
  }

  if (tool === 'move') {
    const dx = x - editor.startX;
    const dy = y - editor.startY;
    if (editor.floating) {
      editor.floating.ox = editor.floating.startOx + dx;
      editor.floating.oy = editor.floating.startOy + dy;
      syncFloatingSelectionMask();
      syncLightGlowBuffers();
      drawEditorCanvas();
      renderEditorPreview();
      markEditorDirty();
      return;
    }
    if (!editor.strokeBase) return;
    editor.frames[editor.frameIdx] = shiftPixels(editor.strokeBase, dx, dy);
    syncLightGlowBuffers();
    drawEditorCanvas();
    renderEditorPreview();
    markEditorDirty();
    return;
  }

  if (tool === 'fill') {
    const frame = editor.frames[editor.frameIdx];
    const fromX = (isStart || editor.lastX === null) ? x : editor.lastX;
    const fromY = (isStart || editor.lastY === null) ? y : editor.lastY;
    const didFill = applyFloodFillSegment(frame, fromX, fromY, x, y, drawHex);
    editor.lastX = x;
    editor.lastY = y;
    if (didFill) {
      editor.fillDragChanged = true;
      if (drawHex) ensureColorInPalette(drawHex);
      syncLightGlowBuffers();
      drawEditorCanvas();
      renderEditorPreview();
      markEditorDirty();
    }
    return;
  }

  if (tool === 'pencil' || tool === 'eraser') {
    const px = editor.frames[editor.frameIdx];
    if (isStart || editor.lastX === null || editor.lastY === null) {
      stampBrushPixel(px, x, y, drawHex, editor.mirrorX);
    } else {
      drawPixelLine(px, editor.lastX, editor.lastY, x, y, drawHex, editor.mirrorX);
    }
    editor.lastX = x;
    editor.lastY = y;
    if (drawHex && editorPixelsDiffer(editor.strokeBase, px)) ensureColorInPalette(drawHex);
    syncLightGlowBuffers();
    drawEditorCanvas();
    renderEditorPreview();
    return;
  }

  if (tool === 'line' || tool === 'rect' || tool === 'circle') {
    if (!editor.strokeBase) return;
    const pt = editor.modShift
      ? constrainShapeEndpoint(tool, editor.startX, editor.startY, x, y)
      : { x, y };
    const next = editor.strokeBase.slice();
    if (tool === 'line') {
      drawPixelLine(next, editor.startX, editor.startY, pt.x, pt.y, drawHex, editor.mirrorX);
    } else if (tool === 'rect') {
      drawPixelRect(next, editor.startX, editor.startY, pt.x, pt.y, drawHex, editor.shapeFilled, editor.mirrorX);
    } else {
      drawPixelCircle(next, editor.startX, editor.startY, pt.x, pt.y, drawHex, editor.shapeFilled, editor.mirrorX);
    }
    editor.frames[editor.frameIdx] = next;
    if (drawHex && editorPixelsDiffer(editor.strokeBase, next)) ensureColorInPalette(drawHex);
    syncLightGlowBuffers();
    drawEditorCanvas();
    renderEditorPreview();
  }
}

export function stopEditorDraw(e) {
  if (!editor.drawing) return;
  const activeTool = editor.activeStrokeTool;
  const wasEyedropper = activeTool === 'eyedropper';
  const wasSelection = activeTool === 'marquee' || activeTool === 'lasso';
  const wasRotate = activeTool === 'rotate';
  const wasScale = activeTool === 'scale';
  const wasFill = activeTool === 'fill';
  const wasPaintOrShape = activeTool === 'pencil' || activeTool === 'eraser' || activeTool === 'line' || activeTool === 'rect' || activeTool === 'circle';
  const fillChanged = editor.fillDragChanged;
  const prevBase = editor.strokeBase;
  editor.drawing = false;
  editor.strokeBase = null;
  editor.activeStrokeTool = null;
  editor.transformDrag = null;
  editor.lastX = null;
  editor.lastY = null;
  editor.fillDragTarget = undefined;
  editor.fillDragChanged = false;
  setEditorStageCursorClass('rmb-erasing', false);
  setEditorStageCursorClass('dragging-move', false);
  syncEditorModifierUI();
  if (e) {
    releaseEditorPointer(e.pointerId);
  }

  if (wasRotate || wasScale) {
    drawEditorCanvas();
    return;
  }

  if (wasFill && !fillChanged) {
    editor.undoStack.pop();
    drawEditorCanvas();
    return;
  }

  if (wasPaintOrShape && prevBase && !editorPixelsDiffer(prevBase, editor.frames[editor.frameIdx])) {
    editor.undoStack.pop();
    drawEditorCanvas();
    return;
  }

  if (activeTool === 'marquee') {
    if (!editor.selDragMoved && editor.selDragMode === 'replace' && editorHasSelection()) {
      clearEditorSelection(true, true);
    } else {
      const mask = buildRectMask(editor.startX, editor.startY, editor.selDragEndX, editor.selDragEndY, editor.size);
      const count = applySelectionMaskOp(mask, editor.selDragMode);
      setEditorMsg(count > 0 ? `SELECTED ${count} PX` : 'DESELECTED');
    }
    return;
  }

  if (activeTool === 'lasso') {
    const pts = editor.selDragPoints;
    editor.selDragPoints = [];
    if (!editor.selDragMoved && editor.selDragMode === 'replace' && editorHasSelection()) {
      clearEditorSelection(true, true);
    } else {
      const mask = buildLassoMask(pts, editor.size);
      const count = applySelectionMaskOp(mask, editor.selDragMode);
      setEditorMsg(count > 0 ? `SELECTED ${count} PX` : 'DESELECTED');
    }
    return;
  }

  syncLightGlowBuffers();
  refreshEditorAll();
  if (!wasEyedropper && !wasSelection) {
    markEditorDirty();
    if (editorHasDraftableContent()) {
      notifyPixoEvent('editorDraw');
    }
  }
}

export function initEditorCanvasEvents() {
  const pointerHost = editorStageScroll || editorCanvas;
  pointerHost.addEventListener('contextmenu', e => e.preventDefault());
  pointerHost.addEventListener('mousedown', e => {
    if (e.button === 1) e.preventDefault();
  });

  pointerHost.addEventListener('pointerdown', e => {
    if (e.button === 1 || (e.button === 0 && editor.spacePan)) return; // Middle mouse or Space+Drag handled by stage pan
    if (e.button !== 0 && e.button !== 2) return;
    e.preventDefault();

    editor.modShift = e.shiftKey;
    editor.modAlt = e.altKey;
    editor.modCtrl = e.ctrlKey || e.metaKey;
    syncEditorModifierUI();

    const { x, y, inBounds } = getEditorCanvasCoords(e);
    editor.hoverX = x;
    editor.hoverY = y;
    edCursorCoord.textContent = `${x}, ${y}`;

    // When Color FX live-preview bar is open, clicking the canvas samples colors (Replace / Outline Pick)
    if (isEditorFxOpen()) {
      if (e.button === 0 && isEditorFxPicking()) {
        if (inBounds) handleEditorFxCanvasPick(x, y);
      } else {
        setEditorMsg('CLICK APPLY OR CANCEL FX FIRST');
        SFX.playError();
      }
      return;
    }

    // Dynamic Studio clickable Pivot crosshair pick mode
    if (editor.type === 'DYNAMIC' && editor.dynPickingPivot) {
      if (e.button === 0) {
        if (inBounds) setDynamicPivotAt(x, y);
      } else {
        editor.dynPickingPivot = false;
        drawEditorCanvas();
      }
      return;
    }

    const effTool = getEffectiveEditorTool();

    // On-Canvas Free-Transform Handles (sides, corners, rotate knob, outer corner rotate & floating move)
    if (
      e.button === 0 &&
      editorHasSelection() &&
      (isSelectionTool(effTool) || effTool === 'move' || editor.floating)
    ) {
      const hit = hitTestSelectionHandle(e.clientX, e.clientY);
      if (hit && isScaleTransformHandle(hit.kind)) {
        if (!editor.floating) {
          pushUndo();
          const ok = liftSelectionToFloating({ undoPushed: true, requirePixels: true, transformActive: true });
          if (!ok) {
            editor.undoStack.pop();
            setEditorMsg('SELECTION EMPTY');
            SFX.playError();
            return;
          }
        }
        const fl = editor.floating;
        const startW = Math.max(1, Number(fl.dstW) || fl.srcW || 1);
        const startH = Math.max(1, Number(fl.dstH) || fl.srcH || 1);
        const startLeft = fl.srcMinX + (fl.ox || 0);
        const startTop = fl.srcMinY + (fl.oy || 0);
        const angle = Number(fl.angle) || 0;
        const rad = (angle * Math.PI) / 180;
        const z = Math.max(1, editor.zoom);
        editor.transformDrag = {
          handle: hit.kind,
          hx: hit.hx,
          hy: hit.hy,
          startPtrPx: hit.px / z,
          startPtrPy: hit.py / z,
          startLeft,
          startTop,
          startW,
          startH,
          startCx: startLeft + startW * 0.5,
          startCy: startTop + startH * 0.5,
          startFlipH: Boolean(fl.flipH),
          startFlipV: Boolean(fl.flipV),
          angle,
          cos: Math.cos(rad),
          sin: Math.sin(rad)
        };
        editor.drawing = true;
        editor.drawButton = e.button;
        editor.activeStrokeTool = 'scale';
        editor.hoverTransformHandle = hit.kind;
        syncEditorModifierUI();
        drawEditorCanvas();
        captureEditorPointer(e.pointerId);
        return;
      }
      if (hit && (hit.kind === 'rotate-top' || hit.kind === 'rotate-corner')) {
        if (!editor.floating) {
          pushUndo();
          const ok = liftSelectionToFloating({ undoPushed: true, requirePixels: true, transformActive: true });
          if (!ok) {
            editor.undoStack.pop();
            setEditorMsg('SELECTION EMPTY');
            SFX.playError();
            return;
          }
        }
        const geom = hit.geom;
        editor.rotDragStartPtrAngle = Math.atan2(hit.py - geom.cy, hit.px - geom.cx) * 180 / Math.PI;
        editor.rotDragStartAngle = Number(editor.floating.angle) || 0;
        editor.drawing = true;
        editor.drawButton = e.button;
        editor.activeStrokeTool = 'rotate';
        editor.hoverTransformHandle = hit.kind;
        syncEditorModifierUI();
        drawEditorCanvas();
        captureEditorPointer(e.pointerId);
        return;
      }
      if (hit && hit.kind === 'move' && editor.floating && !e.shiftKey && !e.altKey) {
        editor.floating.startOx = editor.floating.ox;
        editor.floating.startOy = editor.floating.oy;
        editor.drawing = true;
        editor.drawButton = e.button;
        editor.activeStrokeTool = 'move';
        setEditorStageCursorClass('dragging-move', true);
        editor.startX = x;
        editor.startY = y;
        captureEditorPointer(e.pointerId);
        return;
      }
    }

    // Magic Wand Selection (Shift+Click adds to current selection, Alt+Click subtracts)
    if (effTool === 'wand') {
      if (e.button === 2) {
        clearEditorSelection(true, true);
        return;
      }
      if (!inBounds) {
        if (!e.shiftKey && !e.altKey && editorHasSelection()) {
          clearEditorSelection(true, true);
        }
        return;
      }
      commitFloatingSelection(true);
      const mode = e.shiftKey ? 'add' : (e.altKey ? 'sub' : 'replace');
      const mask = buildWandMask(editor.frames[editor.frameIdx], x, y, editor.size);
      const count = applySelectionMaskOp(mask, mode);
      setEditorMsg(count > 0 ? `SELECTED ${count} PX` : 'DESELECTED');
      return;
    }

    // Marquee & Lasso Selection (supports starting in the stage margin around the canvas)
    if (effTool === 'marquee' || effTool === 'lasso') {
      if (e.button === 2) {
        clearEditorSelection(true, true);
        return;
      }
      commitFloatingSelection(true);
      editor.drawing = true;
      editor.drawButton = e.button;
      editor.activeStrokeTool = effTool;
      editor.selDragMode = e.shiftKey ? 'add' : (e.altKey ? 'sub' : 'replace');
      editor.startX = x;
      editor.startY = y;
      editor.selDragEndX = x;
      editor.selDragEndY = y;
      editor.selDragMoved = false;
      editor.selDragPoints = effTool === 'lasso' ? [{ x, y }] : [];
      drawEditorCanvas();
      captureEditorPointer(e.pointerId);
      return;
    }

    // Eyedropper (I or Shift hold): LMB picks color | Shift+LMB (in Eyedropper tool) quick-replaces color | RMB opens Replace Color
    if (effTool === 'eyedropper') {
      if (inBounds) {
        const comp = getCompositeFramePixels();
        const picked = comp[y * editor.size + x];
        if (e.button === 2 && editor.tool === 'eyedropper') {
          openEditorFx('replace', { fromSet: true, fromHex: picked || null });
          return;
        }
        if (e.button === 0 && editor.tool === 'eyedropper' && e.shiftKey) {
          quickReplaceColorAt(x, y);
          return;
        }
        if (picked) {
          setEditorColor(picked);
        } else {
          setEditorTransparent(true);
        }
      } else if (e.button === 2 && editor.tool === 'eyedropper') {
        return;
      }
      editor.drawing = true;
      editor.activeStrokeTool = 'eyedropper';
      captureEditorPointer(e.pointerId);
      return;
    }

    // Move Tool (V or Ctrl+Drag): lifts/drags active selection if present, else shifts whole frame
    if (effTool === 'move') {
      if (editorHasSelection()) {
        if (!editor.floating) {
          pushUndo();
          liftSelectionToFloating();
        }
        editor.floating.startOx = editor.floating.ox;
        editor.floating.startOy = editor.floating.oy;
        editor.drawing = true;
        editor.drawButton = e.button;
        editor.activeStrokeTool = 'move';
        setEditorStageCursorClass('dragging-move', true);
        editor.startX = x;
        editor.startY = y;
        captureEditorPointer(e.pointerId);
        return;
      }
      pushUndo();
      editor.drawing = true;
      editor.drawButton = e.button;
      editor.activeStrokeTool = 'move';
      setEditorStageCursorClass('dragging-move', true);
      editor.startX = x;
      editor.startY = y;
      editor.strokeBase = editor.frames[editor.frameIdx].slice();
      captureEditorPointer(e.pointerId);
      return;
    }

    // Commit any active floating selection before painting or filling
    // (When explicit Free Transform is active, clicking outside simply applies it without leaving a stray stroke.)
    if (editor.floating) {
      const wasExplicitTransform = Boolean(editor.floating.transformActive);
      commitFloatingSelection(true);
      if (wasExplicitTransform) {
        refreshEditorAll();
        setEditorMsg('APPLIED TRANSFORM');
        return;
      }
    }

    // Contiguous Flood Fill (tool or Alt hold) — click or drag across matching spaces (protects outlines, supports symmetry)
    if (effTool === 'fill') {
      const fillHex = (e.button === 2 || editor.transparent || editor.alpha <= 0.002) ? null : editor.color;
      pushUndo();
      editor.drawing = true;
      editor.drawButton = e.button;
      editor.activeStrokeTool = 'fill';
      setEditorStageCursorClass('rmb-erasing', e.button === 2);
      editor.startX = x;
      editor.startY = y;
      editor.lastX = x;
      editor.lastY = y;
      editor.fillDragChanged = false;
      if (inBounds) {
        const initPx = editor.frames[editor.frameIdx][y * editor.size + x];
        editor.fillDragTarget = initPx !== fillHex ? initPx : undefined;
        applyEditorStroke(x, y, true);
      } else {
        editor.fillDragTarget = undefined;
      }
      captureEditorPointer(e.pointerId);
      return;
    }

    pushUndo();
    editor.drawing = true;
    editor.drawButton = e.button;
    editor.activeStrokeTool = effTool;
    setEditorStageCursorClass('rmb-erasing', e.button === 2);
    editor.startX = x;
    editor.startY = y;
    editor.lastX = x;
    editor.lastY = y;
    editor.strokeBase = editor.frames[editor.frameIdx].slice();
    applyEditorStroke(x, y, true);
    captureEditorPointer(e.pointerId);
  });

  pointerHost.addEventListener('pointermove', e => {
    if (editor.panning) return;
    const { x, y, inBounds } = getEditorCanvasCoords(e);
    const moved = x !== editor.hoverX || y !== editor.hoverY;
    editor.hoverX = x;
    editor.hoverY = y;
    edCursorCoord.textContent = `${x}, ${y}`;

    if (editor.drawing) {
      if (editor.activeStrokeTool === 'scale' && editor.floating && editor.transformDrag) {
        editor.modShift = e.shiftKey;
        editor.modAlt = e.altKey;
        const rect = editorCanvas.getBoundingClientRect();
        const z = Math.max(1, editor.zoom);
        const curPtrPx = (((e.clientX - rect.left) / Math.max(1, rect.width)) * editorCanvas.width) / z;
        const curPtrPy = (((e.clientY - rect.top) / Math.max(1, rect.height)) * editorCanvas.height) / z;
        const td = editor.transformDrag;
        const fl = editor.floating;
        const dx = curPtrPx - td.startPtrPx;
        const dy = curPtrPy - td.startPtrPy;
        const dU = dx * td.cos + dy * td.sin;
        const dV = -dx * td.sin + dy * td.cos;
        const symMult = e.altKey ? 2 : 1;

        let signedW = td.hx !== 0 ? (td.startW + td.hx * dU * symMult) : td.startW;
        let signedH = td.hy !== 0 ? (td.startH + td.hy * dV * symMult) : td.startH;

        const flipH = td.hx !== 0 && signedW < 0 ? !td.startFlipH : td.startFlipH;
        const flipV = td.hy !== 0 && signedH < 0 ? !td.startFlipV : td.startFlipV;

        let newW = td.hx !== 0 ? Math.max(1, Math.round(Math.abs(signedW))) : td.startW;
        let newH = td.hy !== 0 ? Math.max(1, Math.round(Math.abs(signedH))) : td.startH;

        if (e.shiftKey && td.hx !== 0 && td.hy !== 0) {
          const scaleW = Math.abs(signedW) / Math.max(1, td.startW);
          const scaleH = Math.abs(signedH) / Math.max(1, td.startH);
          const bestScale = Math.abs(scaleW - 1) >= Math.abs(scaleH - 1) ? scaleW : scaleH;
          newW = Math.max(1, Math.round(bestScale * td.startW));
          newH = Math.max(1, Math.round(bestScale * td.startH));
        }

        let newCx = td.startCx;
        let newCy = td.startCy;
        if (!e.altKey) {
          const aLocalX = -td.hx * td.startW * 0.5;
          const aLocalY = -td.hy * td.startH * 0.5;
          const anchorWx = td.startCx + aLocalX * td.cos - aLocalY * td.sin;
          const anchorWy = td.startCy + aLocalX * td.sin + aLocalY * td.cos;
          const dirX = td.hx === 0 ? 0 : (signedW < 0 ? -td.hx : td.hx);
          const dirY = td.hy === 0 ? 0 : (signedH < 0 ? -td.hy : td.hy);
          const cLocalX = dirX * newW * 0.5;
          const cLocalY = dirY * newH * 0.5;
          newCx = anchorWx + cLocalX * td.cos - cLocalY * td.sin;
          newCy = anchorWy + cLocalX * td.sin + cLocalY * td.cos;
        }

        const newLeft = Math.round(newCx - newW * 0.5);
        const newTop = Math.round(newCy - newH * 0.5);
        setFloatingBoxTransform({
          ox: newLeft - fl.srcMinX,
          oy: newTop - fl.srcMinY,
          dstW: newW,
          dstH: newH,
          flipH,
          flipV
        }, true);
        return;
      }
      if (editor.activeStrokeTool === 'rotate' && editor.floating) {
        const rect = editorCanvas.getBoundingClientRect();
        const px = ((e.clientX - rect.left) / Math.max(1, rect.width)) * editorCanvas.width;
        const py = ((e.clientY - rect.top) / Math.max(1, rect.height)) * editorCanvas.height;
        const fl = editor.floating;
        const boxW = Math.max(1, Number(fl.dstW) || fl.srcW || 1);
        const boxH = Math.max(1, Number(fl.dstH) || fl.srcH || 1);
        const cx = (fl.srcMinX + boxW * 0.5 + (fl.ox || 0)) * editor.zoom;
        const cy = (fl.srcMinY + boxH * 0.5 + (fl.oy || 0)) * editor.zoom;
        const curPtrAngle = Math.atan2(py - cy, px - cx) * 180 / Math.PI;
        let nextAngle = editor.rotDragStartAngle + (curPtrAngle - editor.rotDragStartPtrAngle);
        if (e.shiftKey) {
          nextAngle = Math.round(nextAngle / 15) * 15;
        } else {
          nextAngle = Math.round(nextAngle);
        }
        setFloatingRotation(nextAngle, true);
        return;
      }
      if (editor.activeStrokeTool === 'eyedropper') {
        if (inBounds) {
          const comp = getCompositeFramePixels();
          const picked = comp[y * editor.size + x];
          if (picked) setEditorColor(picked);
          else setEditorTransparent(true);
        }
        return;
      }
      const shiftChanged = e.shiftKey !== editor.modShift;
      editor.modShift = e.shiftKey;
      const isShapeStroke = editor.activeStrokeTool === 'line' || editor.activeStrokeTool === 'rect' || editor.activeStrokeTool === 'circle';
      if (moved || (shiftChanged && isShapeStroke)) applyEditorStroke(x, y, false);
    } else {
      const eff = getEffectiveEditorTool();
      let nextHover = null;
      if (editorHasSelection() && (isSelectionTool(eff) || eff === 'move' || editor.floating)) {
        const hit = hitTestSelectionHandle(e.clientX, e.clientY);
        nextHover = hit ? hit.kind : null;
      }
      const hoverChanged = nextHover !== editor.hoverTransformHandle;
      if (hoverChanged) {
        editor.hoverTransformHandle = nextHover;
        syncEditorModifierUI();
      }
      if (moved || hoverChanged) {
        drawEditorCanvas();
      }
    }
  });

  pointerHost.addEventListener('pointerup', e => {
    if (editor.panning) return;
    stopEditorDraw(e);
  });
  pointerHost.addEventListener('pointercancel', e => {
    if (editor.panning) return;
    stopEditorDraw(e);
  });
  pointerHost.addEventListener('pointerleave', () => {
    editor.hoverX = null;
    editor.hoverY = null;
    if (!editor.drawing) drawEditorCanvas();
  });
  pointerHost.addEventListener('dblclick', e => {
    if (editor.floating && (editor.floating.transformActive || isFloatingTransformed(editor.floating))) {
      e.preventDefault();
      commitFloatingSelection(true);
      refreshEditorAll();
      SFX.playPlaceBlock();
      setEditorMsg('APPLIED TRANSFORM');
    }
  });
}
