import { SFX } from '../audio.js';
import {
  AUTOTILE_16_SLOTS,
  AUTOTILE_MASK_TO_INDEX,
  BASE_PALETTE,
  isDynamicCompanion,
  isGearType,
  isHoldableInstrument,
  MAX_TILESETS,
  MAX_TILESET_SLOTS,
  sanitizeTileset,
  TILE,
  TILESET_TILE_PRESETS
} from '../constants.js';
import {
  closeTilesetX,
  showToast,
  tilesetModal,
  tsAddRowBtn,
  tsAtlasCountLabel,
  tsAtlasGrid,
  tsClearTileBtn,
  tsColorHex,
  tsColorInput,
  tsColsDecBtn,
  tsColsIncBtn,
  tsColsVal,
  tsColsWrap,
  tsCopyTileBtn,
  tsExportSheetBtn,
  tsFlipHBtn,
  tsFlipVBtn,
  tsGridToggleBtn,
  tsImportSheetBtn,
  tsModeAutoBtn,
  tsModePaletteBtn,
  tsNameInput,
  tsPaintCanvas,
  tsPasteTileBtn,
  tsPickCloseBtn,
  tsPickCreationBtn,
  tsPickGrid,
  tsPickOverlay,
  tsPickSearch,
  tsRotBtn,
  tsSaveBtn,
  tsSeamCanvas,
  tsSeamTitle,
  tsSheetFileInput,
  tsSlotLabel,
  tsSwatchGrid,
  tsTestCanvas,
  tsTestClearBtn,
  tsTestDemoBtn,
  tsTestWrap,
  tsToolDropper,
  tsToolEraser,
  tsToolFill,
  tsToolPencil,
  tsTrimRowsBtn,
  tsTypeSelect,
  tsUndoBtn
} from '../dom.js';
import { emitWorldEvent } from '../events.js';
import { getCurrentCreatorId, getCurrentCreatorName } from '../integrity.js';
import { getActiveWorld, getSpriteById, rebuildSpriteIndex, state } from '../state.js';
import { decodeFrame, encodeFrame, rebuildSpriteCanvases, sanitizeSprite, savePrefsNow, saveSpritesNow, saveWorldsNow } from '../storage.js';
import { migrateSpritePlacementsAcrossWorlds } from '../editor/io.js';
import { syncRuntimeEntities } from '../world.js';
import { getTilesetById, nextDefaultTilesetName } from '../tilesets.js';
import { clamp, createEmptyPixels, downloadCanvasAsPng, hasAnyPixel, normalizeHex, pixelsToCanvas, rgbaToHex } from '../utils.js';
import { setBuildsSubTab, setSidebarLibrary } from './sidebar.js';
import { syncWorldToolCursorClass } from './topbar.js';

/* =========================================================================
   ASEPRITE / GAMEMAKER-STYLE TILESET STUDIO
   - 16-Tile GameMaker 4-Bit Auto-Tile Mode OR Custom Palette Grid Mode
   - Direct 19x19 pixel-art tile painter (Pencil, Eraser, Fill, Eyedropper,
     Flip H/V, Rotate 90°, Copy/Paste, Undo, Pixel Grid, Unified Palette)
   - Live 3x3 Neighbor Seam Preview & Interactive 7x4 Auto-Tile Test Pad
   - Pick any existing Creation OR slice/import & export PNG Tileset Sheets
   ========================================================================= */
const TEST_W = 7;
const TEST_H = 4;

const TILESET_DEFAULT_SWATCHES = [
  '#1b1e28', '#33394a', '#5a6378', '#8c96ad', '#c8d0e0', '#f4f0e8',
  '#3a241b', '#694330', '#9c6848', '#cfa074', '#e8c99a', '#f28c38',
  '#1e3a29', '#34633e', '#558f4b', '#84bd5a', '#b6dc74', '#ffd48c',
  '#1e3652', '#315c87', '#4f8ec2', '#7cc0eb', '#9e4747', '#d96b6b'
];

let editingTilesetId = null;
let draft = null;
// draft = { id, name, mode, cols, tileType, tileSubType, slots: [{ spriteId, pixels, dirty, linkedExisting }] }
let selectedIdx = 0;
let activeTool = 'pencil'; // 'pencil' | 'eraser' | 'fill' | 'eyedrop'
let brushColor = '#558f4b';
let showGrid = true;
let copiedPixels = null;
let undoStack = []; // [{ idx, pixels }]
let painting = false;
let paintEraseMode = false;
let lastPaintX = -1;
let lastPaintY = -1;

let testGrid = new Uint8Array(TEST_W * TEST_H);
let testPainting = false;
let testPaintVal = 1;

function seedDemoTestGrid() {
  testGrid.fill(0);
  // Classic platformer test terrain: 3x2 main ground, 1-tall floating bridge, 1-wide pillar, single island
  const coords = [
    // 3x2 block bottom-left
    [0, 2], [1, 2], [2, 2],
    [0, 3], [1, 3], [2, 3],
    // 1-tall horizontal bridge top-left
    [0, 0], [1, 0], [2, 0],
    // 1-wide vertical pillar middle-right
    [4, 1], [4, 2], [4, 3],
    // Isolated island top-right
    [6, 0],
    // 2x2 ledge bottom-right
    [5, 2], [6, 2], [5, 3], [6, 3]
  ];
  for (let i = 0; i < coords.length; i++) {
    testGrid[coords[i][1] * TEST_W + coords[i][0]] = 1;
  }
}

function getSpritePixels19(sp) {
  if (!sp) return createEmptyPixels(TILE);
  if (Array.isArray(sp.frames) && sp.frames[0]) {
    const srcSz = sp.size || TILE;
    const raw = decodeFrame(sp.frames[0], srcSz);
    if (srcSz === TILE) return raw;
    // Center-fit non-19px sprite cleanly into 19x19 tile buffer
    const out = createEmptyPixels(TILE);
    const off = Math.floor((TILE - srcSz) * 0.5);
    for (let y = 0; y < srcSz; y++) {
      const dy = y + off;
      if (dy < 0 || dy >= TILE) continue;
      for (let x = 0; x < srcSz; x++) {
        const dx = x + off;
        if (dx < 0 || dx >= TILE) continue;
        out[dy * TILE + dx] = raw[y * srcSz + x];
      }
    }
    return out;
  }
  return createEmptyPixels(TILE);
}

function makeEmptyDraftSlot() {
  return { spriteId: null, pixels: createEmptyPixels(TILE), dirty: false, linkedExisting: false };
}

function loadDraftFromTileset(ts) {
  if (ts) {
    editingTilesetId = ts.id;
    const mode = ts.mode === 'PALETTE' ? 'PALETTE' : 'AUTOTILE';
    const cols = mode === 'AUTOTILE' ? 4 : clamp(ts.cols || 4, 2, 8);
    const count = mode === 'AUTOTILE' ? 16 : Math.max(cols * 2, (ts.slots || []).length);
    const slots = [];
    for (let i = 0; i < count; i++) {
      const sid = (ts.slots && ts.slots[i]) || null;
      const sp = sid ? getSpriteById(sid) : null;
      if (sp) {
        slots.push({
          spriteId: sp.id,
          pixels: getSpritePixels19(sp),
          dirty: false,
          linkedExisting: sp.fromTilesetId !== ts.id
        });
      } else {
        slots.push(makeEmptyDraftSlot());
      }
    }
    draft = {
      id: ts.id,
      name: ts.name || 'TILESET',
      mode,
      cols,
      tileType: ts.tileType || 'SOLID',
      tileSubType: ts.tileSubType || 'SOLID',
      slots
    };
  } else {
    editingTilesetId = null;
    const slots = [];
    for (let i = 0; i < 16; i++) slots.push(makeEmptyDraftSlot());
    draft = {
      id: 'ts_' + Date.now() + '_' + Math.floor(Math.random() * 9999),
      name: nextDefaultTilesetName(),
      mode: 'AUTOTILE',
      cols: 4,
      tileType: 'SOLID',
      tileSubType: 'SOLID',
      slots
    };
  }
  selectedIdx = 0;
  undoStack = [];
  seedDemoTestGrid();
}

function getSelectedSlot() {
  if (!draft || !draft.slots || draft.slots.length === 0) return null;
  selectedIdx = clamp(selectedIdx, 0, draft.slots.length - 1);
  return draft.slots[selectedIdx];
}

function pushSlotUndo() {
  const sl = getSelectedSlot();
  if (!sl) return;
  undoStack.push({ idx: selectedIdx, pixels: sl.pixels.slice() });
  if (undoStack.length > 48) undoStack.shift();
}

function popSlotUndo() {
  if (!draft || undoStack.length === 0) return false;
  const entry = undoStack.pop();
  if (!entry || entry.idx < 0 || entry.idx >= draft.slots.length) return false;
  selectedIdx = entry.idx;
  const sl = draft.slots[selectedIdx];
  sl.pixels = entry.pixels;
  sl.dirty = true;
  if (sl.linkedExisting) {
    // Editing pixels detaches into a dedicated tileset tile so original Creation isn't mutated unexpectedly
    sl.spriteId = null;
    sl.linkedExisting = false;
  }
  SFX.playButton('soft');
  renderAllStudioViews();
  return true;
}

/* Miniature 3x3 SVG diagram illustrating cardinal bitmask connections (N=1, E=2, S=4, W=8) */
function buildMaskGlyphSvg(mask) {
  const on = '#8ea2c8';
  const core = '#f28c38';
  const off = '#252b38';
  const n = (mask & 1) ? on : off;
  const e = (mask & 2) ? on : off;
  const s = (mask & 4) ? on : off;
  const w = (mask & 8) ? on : off;
  const tl = ((mask & 1) && (mask & 8)) ? '#4d5a74' : off;
  const tr = ((mask & 1) && (mask & 2)) ? '#4d5a74' : off;
  const bl = ((mask & 4) && (mask & 8)) ? '#4d5a74' : off;
  const br = ((mask & 4) && (mask & 2)) ? '#4d5a74' : off;
  return `<svg class="ts-atlas-mask-glyph" viewBox="0 0 11 11" aria-hidden="true">
    <rect x="1" y="1" width="3" height="3" fill="${tl}"/>
    <rect x="4" y="1" width="3" height="3" fill="${n}"/>
    <rect x="7" y="1" width="3" height="3" fill="${tr}"/>
    <rect x="1" y="4" width="3" height="3" fill="${w}"/>
    <rect x="4" y="4" width="3" height="3" fill="${core}"/>
    <rect x="7" y="4" width="3" height="3" fill="${e}"/>
    <rect x="1" y="7" width="3" height="3" fill="${bl}"/>
    <rect x="4" y="7" width="3" height="3" fill="${s}"/>
    <rect x="7" y="7" width="3" height="3" fill="${br}"/>
  </svg>`;
}

function mirrorMaskH(mask) {
  return (mask & 1) | ((mask & 2) ? 8 : 0) | (mask & 4) | ((mask & 8) ? 2 : 0);
}

function popcount4(n) {
  return ((n & 1) ? 1 : 0) + ((n & 2) ? 1 : 0) + ((n & 4) ? 1 : 0) + ((n & 8) ? 1 : 0);
}

/* Resolves best draft slot { pixels, orient } for live auto-tile test pad & seam preview */
function resolveDraftAutoTile(mask) {
  if (!draft || !draft.slots) return null;
  const m = mask & 15;
  const exact = draft.slots[AUTOTILE_MASK_TO_INDEX[m]];
  if (exact && hasAnyPixel(exact.pixels)) {
    return { pixels: exact.pixels, orient: 0 };
  }
  const mir = mirrorMaskH(m);
  if (mir !== m) {
    const mirSl = draft.slots[AUTOTILE_MASK_TO_INDEX[mir]];
    if (mirSl && hasAnyPixel(mirSl.pixels)) {
      return { pixels: mirSl.pixels, orient: 4 };
    }
  }
  let best = null;
  let bestCost = Infinity;
  for (let i = 0; i < Math.min(16, draft.slots.length); i++) {
    const sl = draft.slots[i];
    if (!sl || !hasAnyPixel(sl.pixels)) continue;
    const cm0 = AUTOTILE_16_SLOTS[i].mask;
    const tries = [
      { cm: cm0, orient: 0, pen: 0 },
      ...(mirrorMaskH(cm0) !== cm0 ? [{ cm: mirrorMaskH(cm0), orient: 4, pen: 0.2 }] : [])
    ];
    for (let t = 0; t < tries.length; t++) {
      const diff = m ^ tries[t].cm;
      let cost = popcount4(diff) + tries[t].pen;
      if (diff & 1) cost += 3.5;
      if (diff & 4) cost += 1.2;
      if (tries[t].cm === 15 && (m & 1)) cost -= 0.15;
      if (cost < bestCost) {
        bestCost = cost;
        best = { pixels: sl.pixels, orient: tries[t].orient };
      }
    }
  }
  return best;
}

function drawPixelsOriented(ctx, pixels, x, y, drawSz, orient = 0) {
  if (!pixels || !hasAnyPixel(pixels)) return;
  const c = pixelsToCanvas(pixels, TILE);
  if (orient === 4) {
    ctx.save();
    ctx.translate(x + drawSz, y);
    ctx.scale(-1, 1);
    ctx.drawImage(c, 0, 0, drawSz, drawSz);
    ctx.restore();
  } else {
    ctx.drawImage(c, x, y, drawSz, drawSz);
  }
}

function renderAtlasGrid() {
  if (!draft || !tsAtlasGrid) return;
  const isAuto = draft.mode === 'AUTOTILE';
  const cols = isAuto ? 4 : clamp(draft.cols || 4, 2, 8);
  tsAtlasGrid.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
  tsAtlasGrid.innerHTML = '';

  let filled = 0;
  for (let i = 0; i < draft.slots.length; i++) {
    const sl = draft.slots[i];
    const hasArt = Boolean(sl && hasAnyPixel(sl.pixels));
    if (hasArt) filled++;

    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = 'ts-atlas-cell' + (i === selectedIdx ? ' selected' : '') + (hasArt ? ' filled' : '');
    const meta = isAuto ? AUTOTILE_16_SLOTS[i] : null;
    cell.title = meta ? `${i + 1}. ${meta.label}` : `Tile ${i + 1}`;

    const tag = document.createElement('span');
    tag.className = 'ts-atlas-tag';
    tag.textContent = meta ? meta.key : String(i + 1);
    cell.appendChild(tag);

    if (hasArt) {
      const c = pixelsToCanvas(sl.pixels, TILE);
      cell.appendChild(c);
    } else if (meta) {
      cell.insertAdjacentHTML('beforeend', buildMaskGlyphSvg(meta.mask));
    }

    cell.addEventListener('click', () => {
      selectedIdx = i;
      SFX.playButton('soft');
      renderAllStudioViews();
    });
    tsAtlasGrid.appendChild(cell);
  }

  if (tsAtlasCountLabel) {
    tsAtlasCountLabel.textContent = `Tiles (${filled} / ${draft.slots.length})`;
  }
  if (tsAddRowBtn) tsAddRowBtn.style.display = isAuto ? 'none' : 'inline-flex';
  if (tsTrimRowsBtn) {
    tsTrimRowsBtn.style.display = (!isAuto && draft.slots.length > cols) ? 'inline-flex' : 'none';
  }
  if (tsTestWrap) tsTestWrap.classList.toggle('hidden', !isAuto);
  if (tsColsWrap) tsColsWrap.classList.toggle('visible', !isAuto);
  if (tsColsVal) tsColsVal.textContent = String(cols);
  if (tsModeAutoBtn) tsModeAutoBtn.classList.toggle('active', isAuto);
  if (tsModePaletteBtn) tsModePaletteBtn.classList.toggle('active', !isAuto);
}

function renderPaintCanvas() {
  if (!tsPaintCanvas || !draft) return;
  const ctx = tsPaintCanvas.getContext('2d');
  if (!ctx) return;
  const sl = getSelectedSlot();
  const cw = tsPaintCanvas.width;
  const ch = tsPaintCanvas.height;
  const cell = cw / TILE;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, cw, ch);

  if (sl && sl.pixels) {
    for (let y = 0; y < TILE; y++) {
      const row = y * TILE;
      for (let x = 0; x < TILE; x++) {
        const hex = sl.pixels[row + x];
        if (!hex) continue;
        ctx.fillStyle = hex;
        ctx.fillRect(Math.round(x * cell), Math.round(y * cell), Math.ceil(cell), Math.ceil(cell));
      }
    }
  }

  if (showGrid) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < TILE; i++) {
      const p = Math.round(i * cell) + 0.5;
      ctx.moveTo(p, 0);
      ctx.lineTo(p, ch);
      ctx.moveTo(0, p);
      ctx.lineTo(cw, p);
    }
    ctx.stroke();
  }

  if (tsSlotLabel) {
    if (draft.mode === 'AUTOTILE' && AUTOTILE_16_SLOTS[selectedIdx]) {
      const m = AUTOTILE_16_SLOTS[selectedIdx];
      tsSlotLabel.textContent = `${selectedIdx + 1} · ${m.label}`;
    } else {
      tsSlotLabel.textContent = `Tile ${selectedIdx + 1}`;
    }
  }
}

function renderSeamPreview() {
  if (!tsSeamCanvas || !draft) return;
  const ctx = tsSeamCanvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, 57, 57);

  const sl = getSelectedSlot();
  if (!sl) return;

  if (draft.mode === 'AUTOTILE' && AUTOTILE_16_SLOTS[selectedIdx]) {
    if (tsSeamTitle) tsSeamTitle.textContent = 'Neighbor Seam Preview';
    const mask = AUTOTILE_16_SLOTS[selectedIdx].mask;
    // Center tile is the currently edited slot; surrounding connected cells show matching neighbor tiles
    const grid = [
      [0, (mask & 1) ? 1 : 0, 0],
      [(mask & 8) ? 1 : 0, 1, (mask & 2) ? 1 : 0],
      [0, (mask & 4) ? 1 : 0, 0]
    ];
    if ((mask & 1) && (mask & 8)) grid[0][0] = 1;
    if ((mask & 1) && (mask & 2)) grid[0][2] = 1;
    if ((mask & 4) && (mask & 8)) grid[2][0] = 1;
    if ((mask & 4) && (mask & 2)) grid[2][2] = 1;

    for (let gy = 0; gy < 3; gy++) {
      for (let gx = 0; gx < 3; gx++) {
        if (!grid[gy][gx]) continue;
        if (gx === 1 && gy === 1) {
          drawPixelsOriented(ctx, sl.pixels, TILE, TILE, TILE, 0);
          continue;
        }
        let nm = 0;
        if (gy > 0 && grid[gy - 1][gx]) nm |= 1;
        if (gx < 2 && grid[gy][gx + 1]) nm |= 2;
        if (gy < 2 && grid[gy + 1][gx]) nm |= 4;
        if (gx > 0 && grid[gy][gx - 1]) nm |= 8;
        const resolved = resolveDraftAutoTile(nm);
        if (resolved) {
          ctx.save();
          ctx.globalAlpha = 0.85;
          drawPixelsOriented(ctx, resolved.pixels, gx * TILE, gy * TILE, TILE, resolved.orient);
          ctx.restore();
        }
      }
    }
    // Crisp hairline around the center tile being edited
    ctx.strokeStyle = 'rgba(242, 140, 56, 0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(TILE + 0.5, TILE + 0.5, TILE - 1, TILE - 1);
  } else {
    if (tsSeamTitle) tsSeamTitle.textContent = '3×3 Tiling Preview';
    for (let gy = 0; gy < 3; gy++) {
      for (let gx = 0; gx < 3; gx++) {
        drawPixelsOriented(ctx, sl.pixels, gx * TILE, gy * TILE, TILE, 0);
      }
    }
  }
}

function renderTestPad() {
  if (!tsTestCanvas || !draft || draft.mode !== 'AUTOTILE') return;
  const ctx = tsTestCanvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, TEST_W * TILE, TEST_H * TILE);

  const hasAny = draft.slots.some(s => s && hasAnyPixel(s.pixels));
  for (let y = 0; y < TEST_H; y++) {
    for (let x = 0; x < TEST_W; x++) {
      if (!testGrid[y * TEST_W + x]) continue;
      if (!hasAny) {
        ctx.fillStyle = 'rgba(111, 211, 255, 0.25)';
        ctx.fillRect(x * TILE + 1, y * TILE + 1, TILE - 2, TILE - 2);
        continue;
      }
      let mask = 0;
      if (y > 0 && testGrid[(y - 1) * TEST_W + x]) mask |= 1;
      if (x < TEST_W - 1 && testGrid[y * TEST_W + (x + 1)]) mask |= 2;
      if (y < TEST_H - 1 && testGrid[(y + 1) * TEST_W + x]) mask |= 4;
      if (x > 0 && testGrid[y * TEST_W + (x - 1)]) mask |= 8;
      const res = resolveDraftAutoTile(mask);
      if (res) {
        drawPixelsOriented(ctx, res.pixels, x * TILE, y * TILE, TILE, res.orient);
      }
    }
  }
}

function renderPaletteSwatches() {
  if (!tsSwatchGrid) return;
  const colors = [];
  const seen = new Set();
  // First add colors already used in this tileset (up to 12) so tiles stay color-matched
  if (draft && draft.slots) {
    for (let i = 0; i < draft.slots.length && colors.length < 12; i++) {
      const px = draft.slots[i] && draft.slots[i].pixels;
      if (!px) continue;
      for (let p = 0; p < px.length && colors.length < 12; p++) {
        const norm = px[p] ? normalizeHex(px[p]) : null;
        if (norm && !seen.has(norm)) {
          seen.add(norm);
          colors.push(norm);
        }
      }
    }
  }
  const defaults = TILESET_DEFAULT_SWATCHES.concat(BASE_PALETTE);
  for (let i = 0; i < defaults.length && colors.length < 24; i++) {
    const norm = normalizeHex(defaults[i]);
    if (norm && !seen.has(norm)) {
      seen.add(norm);
      colors.push(norm);
    }
  }

  tsSwatchGrid.innerHTML = '';
  const activeNorm = normalizeHex(brushColor) || '#558f4b';
  for (let i = 0; i < colors.length; i++) {
    const hex = colors[i];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ts-swatch' + (hex === activeNorm ? ' active' : '');
    btn.style.background = hex;
    btn.title = hex.toUpperCase();
    btn.addEventListener('click', () => {
      setBrushColor(hex);
      if (activeTool === 'eraser' || activeTool === 'eyedrop') setActiveTool('pencil');
    });
    tsSwatchGrid.appendChild(btn);
  }
  if (tsColorInput) tsColorInput.value = activeNorm.slice(0, 7);
  if (tsColorHex) tsColorHex.textContent = activeNorm.toUpperCase();
}

function setBrushColor(hex) {
  const norm = normalizeHex(hex);
  if (!norm) return;
  brushColor = norm;
  renderPaletteSwatches();
}

function setActiveTool(tool) {
  activeTool = tool;
  const pairs = [
    [tsToolPencil, 'pencil'],
    [tsToolEraser, 'eraser'],
    [tsToolFill, 'fill'],
    [tsToolDropper, 'eyedrop']
  ];
  for (let i = 0; i < pairs.length; i++) {
    if (pairs[i][0]) pairs[i][0].classList.toggle('active', pairs[i][1] === tool);
  }
  if (tsPaintCanvas) {
    tsPaintCanvas.classList.toggle('tool-eraser', tool === 'eraser');
    tsPaintCanvas.classList.toggle('tool-fill', tool === 'fill');
    tsPaintCanvas.classList.toggle('tool-eyedrop', tool === 'eyedrop');
  }
}

function renderAllStudioViews() {
  renderAtlasGrid();
  renderPaintCanvas();
  renderSeamPreview();
  renderTestPad();
  renderPaletteSwatches();
}

function markSlotMutated(sl) {
  if (!sl) return;
  sl.dirty = true;
  if (sl.linkedExisting) {
    sl.spriteId = null;
    sl.linkedExisting = false;
  }
}

function paintPixelAt(sl, x, y, val) {
  if (!sl || x < 0 || x >= TILE || y < 0 || y >= TILE) return false;
  const idx = y * TILE + x;
  if (sl.pixels[idx] === val) return false;
  sl.pixels[idx] = val;
  markSlotMutated(sl);
  return true;
}

function paintLine(sl, x0, y0, x1, y1, val) {
  let changed = false;
  let dx = Math.abs(x1 - x0);
  let dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  let cx = x0;
  let cy = y0;
  while (true) {
    if (paintPixelAt(sl, cx, cy, val)) changed = true;
    if (cx === x1 && cy === y1) break;
    const e2 = err * 2;
    if (e2 > -dy) { err -= dy; cx += sx; }
    if (e2 < dx) { err += dx; cy += sy; }
  }
  return changed;
}

function floodFillSlot(sl, startX, startY, nextVal) {
  if (!sl || startX < 0 || startX >= TILE || startY < 0 || startY >= TILE) return false;
  const target = sl.pixels[startY * TILE + startX];
  if (target === nextVal) return false;
  const q = [[startX, startY]];
  const seen = new Uint8Array(TILE * TILE);
  seen[startY * TILE + startX] = 1;
  let changed = false;
  while (q.length > 0) {
    const [x, y] = q.pop();
    sl.pixels[y * TILE + x] = nextVal;
    changed = true;
    const neighbors = [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]];
    for (let i = 0; i < 4; i++) {
      const [nx, ny] = neighbors[i];
      if (nx < 0 || nx >= TILE || ny < 0 || ny >= TILE) continue;
      const ni = ny * TILE + nx;
      if (seen[ni] || sl.pixels[ni] !== target) continue;
      seen[ni] = 1;
      q.push([nx, ny]);
    }
  }
  if (changed) markSlotMutated(sl);
  return changed;
}

function getPaintCoordsFromEvent(e) {
  const rect = tsPaintCanvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  const x = Math.floor(((e.clientX - rect.left) / rect.width) * TILE);
  const y = Math.floor(((e.clientY - rect.top) / rect.height) * TILE);
  return { x: clamp(x, 0, TILE - 1), y: clamp(y, 0, TILE - 1) };
}

function transformCurrentSlot(kind) {
  const sl = getSelectedSlot();
  if (!sl || !hasAnyPixel(sl.pixels)) return;
  pushSlotUndo();
  const src = sl.pixels;
  const out = createEmptyPixels(TILE);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const v = src[y * TILE + x];
      if (!v) continue;
      if (kind === 'flipH') out[y * TILE + (TILE - 1 - x)] = v;
      else if (kind === 'flipV') out[(TILE - 1 - y) * TILE + x] = v;
      else if (kind === 'rot90') out[x * TILE + (TILE - 1 - y)] = v;
    }
  }
  sl.pixels = out;
  markSlotMutated(sl);
  SFX.playButton('soft');
  renderAllStudioViews();
}

function renderCreationPickerGrid() {
  if (!tsPickGrid) return;
  const q = String((tsPickSearch && tsPickSearch.value) || '').trim().toUpperCase();
  const DISALLOWED_PICK_TYPES = new Set(['BIG_THING', 'FARBACK', 'SOUND', 'MUSIC', 'LIGHT', 'ENVIRONMENT', 'CAMERA', 'HOLDER', 'PLACES']);
  const eligible = (state.sprites || []).filter(sp => {
    if (!sp || isGearType(sp.type) || isDynamicCompanion(sp) || isHoldableInstrument(sp)) return false;
    if (DISALLOWED_PICK_TYPES.has(sp.type)) return false;
    if ((sp.size || TILE) !== TILE) return false;
    if (sp.fromTilesetId && (!draft || sp.fromTilesetId !== draft.id)) return false;
    if (!q) return true;
    return `${sp.name} ${sp.type} ${sp.subType}`.toUpperCase().includes(q);
  });

  tsPickGrid.innerHTML = '';
  if (eligible.length === 0) {
    const empty = document.createElement('div');
    empty.style.gridColumn = '1 / -1';
    empty.style.padding = '16px 6px';
    empty.style.color = 'var(--text-muted)';
    empty.style.fontFamily = 'var(--font-px-sm)';
    empty.style.fontSize = '12px';
    empty.textContent = 'No matching tile creations found.';
    tsPickGrid.appendChild(empty);
    return;
  }

  for (let i = 0; i < eligible.length; i++) {
    const sp = eligible[i];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ts-pick-item';
    btn.title = sp.name;

    const c = document.createElement('canvas');
    c.width = sp.size || TILE;
    c.height = sp.size || TILE;
    const cCtx = c.getContext('2d');
    cCtx.imageSmoothingEnabled = false;
    if (sp._canvases && sp._canvases[0]) {
      cCtx.drawImage(sp._canvases[0], 0, 0);
    }

    const lbl = document.createElement('span');
    lbl.textContent = sp.name;
    btn.appendChild(c);
    btn.appendChild(lbl);
    btn.addEventListener('click', () => {
      const sl = getSelectedSlot();
      if (!sl) return;
      pushSlotUndo();
      sl.spriteId = sp.id;
      sl.pixels = getSpritePixels19(sp);
      sl.dirty = false;
      sl.linkedExisting = sp.fromTilesetId !== draft.id;
      closeCreationPicker();
      SFX.playPickup();
      renderAllStudioViews();
    });
    tsPickGrid.appendChild(btn);
  }
}

function openCreationPicker() {
  if (!tsPickOverlay) return;
  if (tsPickSearch) tsPickSearch.value = '';
  renderCreationPickerGrid();
  tsPickOverlay.classList.add('open');
  if (tsPickSearch) {
    setTimeout(() => { try { tsPickSearch.focus(); } catch (_) {} }, 15);
  }
}

function closeCreationPicker() {
  if (tsPickOverlay) tsPickOverlay.classList.remove('open');
}

/* Slice any Aseprite / GameMaker PNG tileset grid directly into tileset slots! */
function importSheetFileIntoDraft(file) {
  if (!file || !draft) return;
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      if (w < 8 || h < 8) {
        SFX.playError();
        showToast('IMAGE TOO SMALL');
        return;
      }

      // Infer tile cell size cleanly (supports exact 19px, 16px, 32px, 8px, or grid division by cols)
      let cols;
      let rows;
      let cellW;
      let cellH;
      if (draft.mode === 'AUTOTILE') {
        cols = 4;
        rows = 4;
        if (w % 19 === 0 && h % 19 === 0) {
          cols = Math.max(1, Math.min(4, Math.floor(w / 19)));
          rows = Math.max(1, Math.min(4, Math.floor(h / 19)));
          cellW = 19;
          cellH = 19;
        } else if (w % 16 === 0 && h % 16 === 0 && w / 16 <= 4 && h / 16 <= 4) {
          cols = Math.max(1, Math.floor(w / 16));
          rows = Math.max(1, Math.floor(h / 16));
          cellW = 16;
          cellH = 16;
        } else if (w % 32 === 0 && h % 32 === 0 && w / 32 <= 4 && h / 32 <= 4) {
          cols = Math.max(1, Math.floor(w / 32));
          rows = Math.max(1, Math.floor(h / 32));
          cellW = 32;
          cellH = 32;
        } else if (w % 4 === 0 && h % 4 === 0) {
          cellW = w / 4;
          cellH = h / 4;
        } else {
          const guess = (w % 3 === 0 && h % 3 === 0) ? 3 : 4;
          cols = guess;
          rows = guess;
          cellW = w / cols;
          cellH = h / rows;
        }
      } else {
        const prefCols = clamp(draft.cols || 4, 2, 8);
        if (w % 19 === 0 && h % 19 === 0) {
          cellW = 19;
          cellH = 19;
          cols = clamp(Math.floor(w / 19), 2, 8);
          rows = Math.max(1, Math.min(Math.floor(MAX_TILESET_SLOTS / cols), Math.floor(h / 19)));
        } else if (w % 16 === 0 && h % 16 === 0 && w / 16 <= 8) {
          cellW = 16;
          cellH = 16;
          cols = clamp(Math.floor(w / 16), 2, 8);
          rows = Math.max(1, Math.min(Math.floor(MAX_TILESET_SLOTS / cols), Math.floor(h / 16)));
        } else if (w % 32 === 0 && h % 32 === 0 && w / 32 <= 8) {
          cellW = 32;
          cellH = 32;
          cols = clamp(Math.floor(w / 32), 2, 8);
          rows = Math.max(1, Math.min(Math.floor(MAX_TILESET_SLOTS / cols), Math.floor(h / 32)));
        } else {
          cols = prefCols;
          cellW = w / cols;
          cellH = cellW;
          rows = Math.max(1, Math.min(Math.floor(MAX_TILESET_SLOTS / cols), Math.round(h / Math.max(1, cellH))));
        }
        draft.cols = cols;
        const needed = Math.min(MAX_TILESET_SLOTS, cols * rows);
        while (draft.slots.length < needed) draft.slots.push(makeEmptyDraftSlot());
      }

      const scratch = document.createElement('canvas');
      scratch.width = TILE;
      scratch.height = TILE;
      const sCtx = scratch.getContext('2d', { willReadFrequently: true });
      let importedCount = 0;

      // Map 3x3 auto-tile sheet straight into the 3x3 core slots of the 4x4 matrix!
      const map3x3To16 = [0, 1, 2, 4, 5, 6, 8, 9, 10];
      const use3x3Map = draft.mode === 'AUTOTILE' && cols === 3 && rows === 3;

      for (let ry = 0; ry < rows; ry++) {
        for (let rx = 0; rx < cols; rx++) {
          const targetIdx = use3x3Map ? map3x3To16[ry * 3 + rx] : (ry * cols + rx);
          if (targetIdx >= draft.slots.length) continue;
          sCtx.clearRect(0, 0, TILE, TILE);
          sCtx.imageSmoothingEnabled = false;
          sCtx.drawImage(img, rx * cellW, ry * cellH, cellW, cellH, 0, 0, TILE, TILE);
          const data = sCtx.getImageData(0, 0, TILE, TILE).data;
          const px = createEmptyPixels(TILE);
          let nonEmpty = false;
          for (let i = 0; i < TILE * TILE; i++) {
            const a = data[i * 4 + 3];
            if (a < 18) continue;
            px[i] = rgbaToHex(data[i * 4], data[i * 4 + 1], data[i * 4 + 2], a / 255);
            nonEmpty = true;
          }
          if (nonEmpty) {
            const sl = draft.slots[targetIdx];
            sl.pixels = px;
            sl.dirty = true;
            if (sl.linkedExisting) {
              sl.spriteId = null;
              sl.linkedExisting = false;
            }
            importedCount++;
          }
        }
      }

      if (importedCount > 0) {
        SFX.playCreateSuccess();
        showToast(`IMPORTED ${importedCount} TILES FROM SHEET`, { tone: 'success' });
        renderAllStudioViews();
      } else {
        SFX.playError();
        showToast('NO PIXELS FOUND IN SHEET');
      }
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
}

function exportDraftAsPng() {
  if (!draft) return;
  const cols = draft.mode === 'AUTOTILE' ? 4 : clamp(draft.cols || 4, 2, 8);
  const rows = draft.mode === 'AUTOTILE' ? 4 : Math.max(1, Math.ceil(draft.slots.length / cols));
  const sheet = document.createElement('canvas');
  sheet.width = cols * TILE;
  sheet.height = rows * TILE;
  const ctx = sheet.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  let any = false;
  for (let i = 0; i < draft.slots.length; i++) {
    const sl = draft.slots[i];
    if (!sl || !hasAnyPixel(sl.pixels)) continue;
    any = true;
    const gx = i % cols;
    const gy = Math.floor(i / cols);
    const c = pixelsToCanvas(sl.pixels, TILE);
    ctx.drawImage(c, gx * TILE, gy * TILE, TILE, TILE);
  }
  if (!any) {
    SFX.playError();
    showToast('DRAW AT LEAST 1 TILE BEFORE EXPORTING');
    return;
  }
  const safeName = ((tsNameInput && tsNameInput.value) || draft.name || 'tileset')
    .trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '_') || 'tileset';
  downloadCanvasAsPng(sheet, `${safeName}_tileset_${cols}x${rows}_${TILE}px.png`);
  SFX.playCreateSuccess();
  showToast(`EXPORTED ${sheet.width}×${sheet.height} TILESET PNG (${cols}×${rows})`, { tone: 'success' });
}

function saveTilesetDraft() {
  if (!draft) return;
  const cleanName = String((tsNameInput && tsNameInput.value) || draft.name || 'TILESET')
    .replace(/[\r\n]+/g, ' ').trim().toUpperCase().slice(0, 24) || nextDefaultTilesetName();
  draft.name = cleanName;

  const hasAnyTile = draft.slots.some(sl => sl && (hasAnyPixel(sl.pixels) || (sl.spriteId && getSpriteById(sl.spriteId))));
  if (!hasAnyTile) {
    SFX.playError();
    showToast('DRAW OR PICK AT LEAST 1 TILE');
    return;
  }

  const creatorId = getCurrentCreatorId();
  const creatorName = getCurrentCreatorName();
  const nowSave = Date.now();
  const finalSlotIds = [];
  const editedSpriteIds = [];
  let spritesMutated = false;
  let migratedWorldTiles = 0;

  for (let i = 0; i < draft.slots.length; i++) {
    const sl = draft.slots[i];
    if (!sl || !hasAnyPixel(sl.pixels)) {
      finalSlotIds.push(null);
      continue;
    }

    // Keep linked existing Creation untouched unless user painted over it
    if (sl.linkedExisting && sl.spriteId && !sl.dirty && getSpriteById(sl.spriteId)) {
      finalSlotIds.push(sl.spriteId);
      continue;
    }

    const encoded = encodeFrame(sl.pixels);
    const slotTag = (draft.mode === 'AUTOTILE' && AUTOTILE_16_SLOTS[i])
      ? AUTOTILE_16_SLOTS[i].key
      : String(i + 1);
    const tileSpriteName = `${cleanName.slice(0, 14)} ${slotTag}`.slice(0, 20);

    const existingOwned = (sl.spriteId && !sl.linkedExisting) ? getSpriteById(sl.spriteId) : null;
    if (existingOwned) {
      const prevType = existingOwned.type;
      const prevSubType = existingOwned.subType;
      existingOwned.name = tileSpriteName;
      existingOwned.type = draft.tileType;
      existingOwned.subType = draft.tileSubType;
      existingOwned.size = TILE;
      existingOwned.frames = [encoded];
      existingOwned.fromTilesetId = draft.id;
      existingOwned.updatedAt = nowSave;
      rebuildSpriteCanvases(existingOwned);
      if (prevType !== draft.tileType || prevSubType !== draft.tileSubType) {
        migratedWorldTiles += migrateSpritePlacementsAcrossWorlds(existingOwned.id, existingOwned.type, existingOwned.subType);
      }
      finalSlotIds.push(existingOwned.id);
      editedSpriteIds.push(existingOwned.id);
      spritesMutated = true;
    } else {
      const created = sanitizeSprite({
        id: 'sp_ts_' + nowSave + '_' + i + '_' + Math.floor(Math.random() * 9999),
        createdAt: nowSave,
        updatedAt: nowSave,
        name: tileSpriteName,
        type: draft.tileType,
        subType: draft.tileSubType,
        size: TILE,
        fps: 6,
        animMode: 'LOOP',
        frames: [encoded],
        creatorId,
        creatorName,
        allowClone: false,
        fromTilesetId: draft.id
      });
      if (created) {
        state.sprites.push(created);
        finalSlotIds.push(created.id);
        editedSpriteIds.push(created.id);
        spritesMutated = true;
      } else {
        finalSlotIds.push(null);
      }
    }
  }

  if (spritesMutated) {
    rebuildSpriteIndex();
    saveSpritesNow();
    if (migratedWorldTiles > 0) {
      saveWorldsNow(false, { touchEdit: false, notifyCloud: true });
    }
    syncRuntimeEntities(getActiveWorld(), true);
  }

  const saved = sanitizeTileset({
    id: draft.id,
    name: cleanName,
    mode: draft.mode,
    cols: draft.cols,
    tileType: draft.tileType,
    tileSubType: draft.tileSubType,
    slots: finalSlotIds,
    createdAt: nowSave,
    updatedAt: nowSave
  });
  if (!saved) {
    SFX.playError();
    showToast('COULD NOT SAVE TILESET');
    return;
  }

  if (!Array.isArray(state.tilesets)) state.tilesets = [];
  const existIdx = state.tilesets.findIndex(t => t && t.id === saved.id);
  if (existIdx >= 0) {
    saved.createdAt = state.tilesets[existIdx].createdAt || saved.createdAt;
    state.tilesets[existIdx] = saved;
  } else {
    if (state.tilesets.length >= MAX_TILESETS) {
      SFX.playError();
      showToast(`MAX ${MAX_TILESETS} TILESETS`);
      return;
    }
    state.tilesets.push(saved);
  }

  // Arm the saved tileset immediately so user can paint with it right away!
  state.selectedTilesetId = saved.id;
  state.selectedStructureId = null;
  state.structureFlipX = false;
  if (saved.mode === 'AUTOTILE') {
    state.selectedTilesetSlot = -1;
    state.selectedSpriteId = null;
  } else {
    const firstIdx = saved.slots.findIndex(sid => sid && getSpriteById(sid));
    state.selectedTilesetSlot = firstIdx >= 0 ? firstIdx : 0;
    state.selectedSpriteId = firstIdx >= 0 ? saved.slots[firstIdx] : null;
  }

  savePrefsNow();
  syncWorldToolCursorClass();
  setBuildsSubTab('TILESETS');
  setSidebarLibrary('BUILDS');
  for (let i = 0; i < editedSpriteIds.length; i++) {
    emitWorldEvent('world:sprite-edited', { spriteId: editedSpriteIds[i], tilesetId: saved.id, migrated: migratedWorldTiles > 0 });
  }
  closeTilesetStudio(true);
  SFX.playCreateSuccess();
  showToast(`SAVED TILESET ${saved.name}`, { tone: 'success' });
}

export function openTilesetStudio(tilesetId = null) {
  if (!tilesetModal) return;
  const existing = tilesetId ? getTilesetById(tilesetId) : null;
  loadDraftFromTileset(existing);

  if (tsNameInput) tsNameInput.value = draft.name;
  if (tsTypeSelect) {
    const key = `${draft.tileType}:${draft.tileSubType}`;
    tsTypeSelect.value = TILESET_TILE_PRESETS.some(p => p.id === key) ? key : TILESET_TILE_PRESETS[0].id;
  }
  closeCreationPicker();
  setActiveTool('pencil');
  renderAllStudioViews();
  tilesetModal.classList.add('open');
}

export function closeTilesetStudio(silent = false) {
  closeCreationPicker();
  painting = false;
  testPainting = false;
  if (tilesetModal && tilesetModal.classList.contains('open')) {
    tilesetModal.classList.remove('open');
    if (!silent) SFX.playButton('soft');
    return true;
  }
  return false;
}

export function handleTilesetStudioKeydown(e) {
  if (!tilesetModal || !tilesetModal.classList.contains('open')) return false;
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.code === 'KeyS') {
    e.preventDefault();
    if (!e.repeat) saveTilesetDraft();
    return true;
  }
  if (e.key === 'Escape') {
    e.preventDefault();
    if (tsPickOverlay && tsPickOverlay.classList.contains('open')) {
      closeCreationPicker();
    } else {
      closeTilesetStudio();
    }
    return true;
  }
  const tag = document.activeElement && document.activeElement.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;

  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
    e.preventDefault();
    popSlotUndo();
    return true;
  }
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyC') {
    e.preventDefault();
    const sl = getSelectedSlot();
    if (sl) {
      copiedPixels = sl.pixels.slice();
      SFX.playButton('soft');
    }
    return true;
  }
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyV') {
    e.preventDefault();
    const sl = getSelectedSlot();
    if (sl && copiedPixels) {
      pushSlotUndo();
      sl.pixels = copiedPixels.slice();
      markSlotMutated(sl);
      SFX.playPickup();
      renderAllStudioViews();
    }
    return true;
  }
  if (!e.ctrlKey && !e.metaKey && !e.altKey) {
    if (e.code === 'KeyB') { e.preventDefault(); setActiveTool('pencil'); return true; }
    if (e.code === 'KeyE') { e.preventDefault(); setActiveTool('eraser'); return true; }
    if (e.code === 'KeyG') { e.preventDefault(); setActiveTool('fill'); return true; }
    if (e.code === 'KeyI') { e.preventDefault(); setActiveTool('eyedrop'); return true; }
  }
  return true;
}

export function initTilesetStudioUI() {
  if (tsTypeSelect) {
    tsTypeSelect.innerHTML = '';
    for (let i = 0; i < TILESET_TILE_PRESETS.length; i++) {
      const p = TILESET_TILE_PRESETS[i];
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.label;
      tsTypeSelect.appendChild(opt);
    }
    tsTypeSelect.addEventListener('change', () => {
      if (!draft) return;
      const p = TILESET_TILE_PRESETS.find(x => x.id === tsTypeSelect.value) || TILESET_TILE_PRESETS[0];
      draft.tileType = p.type;
      draft.tileSubType = p.subType;
    });
  }

  if (tsNameInput) {
    tsNameInput.addEventListener('input', () => {
      if (draft) draft.name = tsNameInput.value.replace(/[\r\n]+/g, ' ').toUpperCase().slice(0, 24);
    });
  }

  if (tsModeAutoBtn) {
    tsModeAutoBtn.addEventListener('click', () => {
      if (!draft || draft.mode === 'AUTOTILE') return;
      draft.mode = 'AUTOTILE';
      draft.cols = 4;
      while (draft.slots.length < 16) draft.slots.push(makeEmptyDraftSlot());
      if (draft.slots.length > 16) draft.slots = draft.slots.slice(0, 16);
      selectedIdx = clamp(selectedIdx, 0, 15);
      renderAllStudioViews();
    });
  }
  if (tsModePaletteBtn) {
    tsModePaletteBtn.addEventListener('click', () => {
      if (!draft || draft.mode === 'PALETTE') return;
      draft.mode = 'PALETTE';
      draft.cols = clamp(draft.cols || 4, 2, 8);
      renderAllStudioViews();
    });
  }

  if (tsColsDecBtn) {
    tsColsDecBtn.addEventListener('click', () => {
      if (!draft || draft.mode !== 'PALETTE') return;
      draft.cols = clamp((draft.cols || 4) - 1, 2, 8);
      renderAtlasGrid();
    });
  }
  if (tsColsIncBtn) {
    tsColsIncBtn.addEventListener('click', () => {
      if (!draft || draft.mode !== 'PALETTE') return;
      draft.cols = clamp((draft.cols || 4) + 1, 2, 8);
      renderAtlasGrid();
    });
  }
  if (tsAddRowBtn) {
    tsAddRowBtn.addEventListener('click', () => {
      if (!draft || draft.mode !== 'PALETTE') return;
      const cols = clamp(draft.cols || 4, 2, 8);
      const nextLen = Math.min(MAX_TILESET_SLOTS, draft.slots.length + cols);
      while (draft.slots.length < nextLen) draft.slots.push(makeEmptyDraftSlot());
      renderAtlasGrid();
    });
  }
  if (tsTrimRowsBtn) {
    tsTrimRowsBtn.addEventListener('click', () => {
      if (!draft || draft.mode !== 'PALETTE') return;
      const cols = clamp(draft.cols || 4, 2, 8);
      if (draft.slots.length <= cols) return;
      const tail = draft.slots.slice(draft.slots.length - cols);
      if (tail.some(sl => sl && hasAnyPixel(sl.pixels))) {
        SFX.playError();
        showToast('CLEAR BOTTOM ROW BEFORE TRIMMING');
        return;
      }
      draft.slots.length = Math.max(cols, draft.slots.length - cols);
      selectedIdx = clamp(selectedIdx, 0, draft.slots.length - 1);
      renderAllStudioViews();
    });
  }

  if (tsImportSheetBtn && tsSheetFileInput) {
    tsImportSheetBtn.addEventListener('click', () => {
      tsSheetFileInput.value = '';
      tsSheetFileInput.click();
    });
    tsSheetFileInput.addEventListener('change', e => {
      const f = e.target.files && e.target.files[0];
      if (f) importSheetFileIntoDraft(f);
    });
  }
  if (tsExportSheetBtn) {
    tsExportSheetBtn.addEventListener('click', exportDraftAsPng);
  }
  if (tsSaveBtn) {
    tsSaveBtn.addEventListener('click', saveTilesetDraft);
  }
  if (closeTilesetX) {
    closeTilesetX.addEventListener('click', () => closeTilesetStudio());
  }
  if (tilesetModal) {
    tilesetModal.addEventListener('click', e => {
      if (e.target === tilesetModal) closeTilesetStudio();
    });
  }

  // Slot action buttons
  if (tsPickCreationBtn) tsPickCreationBtn.addEventListener('click', openCreationPicker);
  if (tsPickCloseBtn) tsPickCloseBtn.addEventListener('click', closeCreationPicker);
  if (tsPickSearch) tsPickSearch.addEventListener('input', renderCreationPickerGrid);

  if (tsCopyTileBtn) {
    tsCopyTileBtn.addEventListener('click', () => {
      const sl = getSelectedSlot();
      if (!sl) return;
      copiedPixels = sl.pixels.slice();
      showToast('COPIED TILE');
    });
  }
  if (tsPasteTileBtn) {
    tsPasteTileBtn.addEventListener('click', () => {
      const sl = getSelectedSlot();
      if (!sl || !copiedPixels) {
        SFX.playError();
        return;
      }
      pushSlotUndo();
      sl.pixels = copiedPixels.slice();
      markSlotMutated(sl);
      renderAllStudioViews();
    });
  }
  if (tsFlipHBtn) tsFlipHBtn.addEventListener('click', () => transformCurrentSlot('flipH'));
  if (tsFlipVBtn) tsFlipVBtn.addEventListener('click', () => transformCurrentSlot('flipV'));
  if (tsRotBtn) tsRotBtn.addEventListener('click', () => transformCurrentSlot('rot90'));
  if (tsClearTileBtn) {
    tsClearTileBtn.addEventListener('click', () => {
      const sl = getSelectedSlot();
      if (!sl) return;
      pushSlotUndo();
      sl.pixels = createEmptyPixels(TILE);
      sl.spriteId = null;
      sl.linkedExisting = false;
      sl.dirty = true;
      renderAllStudioViews();
    });
  }

  // Paint tool rail
  if (tsToolPencil) tsToolPencil.addEventListener('click', () => setActiveTool('pencil'));
  if (tsToolEraser) tsToolEraser.addEventListener('click', () => setActiveTool('eraser'));
  if (tsToolFill) tsToolFill.addEventListener('click', () => setActiveTool('fill'));
  if (tsToolDropper) tsToolDropper.addEventListener('click', () => setActiveTool('eyedrop'));
  if (tsGridToggleBtn) {
    tsGridToggleBtn.addEventListener('click', () => {
      showGrid = !showGrid;
      tsGridToggleBtn.classList.toggle('active', showGrid);
      renderPaintCanvas();
    });
  }
  if (tsUndoBtn) tsUndoBtn.addEventListener('click', popSlotUndo);
  if (tsColorInput) {
    tsColorInput.addEventListener('input', () => {
      setBrushColor(tsColorInput.value);
      if (activeTool === 'eraser' || activeTool === 'eyedrop') setActiveTool('pencil');
    });
  }

  // 19x19 Pixel Canvas Pointer Events
  if (tsPaintCanvas) {
    tsPaintCanvas.addEventListener('contextmenu', e => e.preventDefault());
    tsPaintCanvas.addEventListener('pointerdown', e => {
      if (!draft) return;
      if (e.button !== 0 && e.button !== 2) return;
      e.preventDefault();
      const pt = getPaintCoordsFromEvent(e);
      if (!pt) return;
      const sl = getSelectedSlot();
      if (!sl) return;

      if (e.altKey || activeTool === 'eyedrop') {
        const picked = sl.pixels[pt.y * TILE + pt.x];
        if (picked) {
          setBrushColor(picked);
          setActiveTool('pencil');
          SFX.playButton('soft');
        }
        return;
      }

      if (activeTool === 'fill' && e.button === 0) {
        pushSlotUndo();
        if (floodFillSlot(sl, pt.x, pt.y, brushColor)) {
          SFX.playButton('soft');
          renderAllStudioViews();
        }
        return;
      }

      pushSlotUndo();
      painting = true;
      paintEraseMode = (e.button === 2 || activeTool === 'eraser');
      lastPaintX = pt.x;
      lastPaintY = pt.y;
      try { tsPaintCanvas.setPointerCapture(e.pointerId); } catch (_) {}
      if (paintPixelAt(sl, pt.x, pt.y, paintEraseMode ? null : brushColor)) {
        renderPaintCanvas();
        renderSeamPreview();
      }
    });

    tsPaintCanvas.addEventListener('pointermove', e => {
      if (!painting || !draft) return;
      const pt = getPaintCoordsFromEvent(e);
      if (!pt) return;
      const sl = getSelectedSlot();
      if (!sl) return;
      if (paintLine(sl, lastPaintX, lastPaintY, pt.x, pt.y, paintEraseMode ? null : brushColor)) {
        renderPaintCanvas();
        renderSeamPreview();
      }
      lastPaintX = pt.x;
      lastPaintY = pt.y;
    });

    const endPaint = e => {
      if (!painting) return;
      painting = false;
      try { tsPaintCanvas.releasePointerCapture(e.pointerId); } catch (_) {}
      renderAllStudioViews();
    };
    tsPaintCanvas.addEventListener('pointerup', endPaint);
    tsPaintCanvas.addEventListener('pointercancel', endPaint);
  }

  // Interactive 7x4 Auto-Tile Test Pad Events
  if (tsTestCanvas) {
    const applyTestAt = (e, val) => {
      const rect = tsTestCanvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const tx = clamp(Math.floor(((e.clientX - rect.left) / rect.width) * TEST_W), 0, TEST_W - 1);
      const ty = clamp(Math.floor(((e.clientY - rect.top) / rect.height) * TEST_H), 0, TEST_H - 1);
      const idx = ty * TEST_W + tx;
      if (testGrid[idx] !== val) {
        testGrid[idx] = val;
        renderTestPad();
      }
    };
    tsTestCanvas.addEventListener('contextmenu', e => e.preventDefault());
    tsTestCanvas.addEventListener('pointerdown', e => {
      if (e.button !== 0 && e.button !== 2) return;
      e.preventDefault();
      testPainting = true;
      testPaintVal = e.button === 2 ? 0 : 1;
      try { tsTestCanvas.setPointerCapture(e.pointerId); } catch (_) {}
      applyTestAt(e, testPaintVal);
    });
    tsTestCanvas.addEventListener('pointermove', e => {
      if (!testPainting) return;
      applyTestAt(e, testPaintVal);
    });
    const endTest = e => {
      if (!testPainting) return;
      testPainting = false;
      try { tsTestCanvas.releasePointerCapture(e.pointerId); } catch (_) {}
    };
    tsTestCanvas.addEventListener('pointerup', endTest);
    tsTestCanvas.addEventListener('pointercancel', endTest);
  }

  if (tsTestDemoBtn) {
    tsTestDemoBtn.addEventListener('click', () => {
      seedDemoTestGrid();
      renderTestPad();
    });
  }
  if (tsTestClearBtn) {
    tsTestClearBtn.addEventListener('click', () => {
      testGrid.fill(0);
      renderTestPad();
    });
  }
}
