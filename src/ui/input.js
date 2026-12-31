import { SFX } from '../audio.js';
import { getWireNodeMeta, JOINT_KINDS, KEY_EDITOR_DRAFT, PHYS, TILE } from '../constants.js';
import { canEditWorldNow } from '../integrity.js';
import {
  creditsModal,
  dialogueBox,
  discoverModal,
  discoverSearchInput,
  editorModal,
  editorStageScroll,
  holderModal,
  isAnyModalOpen,
  loadingScreen,
  mediaWatchModal,
  profileModal,
  sceneryModal,
  sessionLockOverlay,
  showToast,
  tpSearchInput,
  typePickerModal,
  viewableModal,
  welcomeOverlay,
  worldCanvas,
  worldMapModal,
  worldSearchInput,
  worldsModal,
  worldStage
} from '../dom.js';
import { flushEditorDraftNow, renderDraftBar } from '../editor/draft.js';
import { closeDynamicStudio, closeTextStudio, isDynamicStudioOpen, isTextStudioOpen } from '../editor/dynamicUI.js';
import { closeInteractingStudio, handleInteractingStudioKeydown, isInteractingStudioOpen } from '../editor/interactingUI.js';
import { closeSoundStudio, handleSoundStudioKeydown, isSoundStudioOpen } from '../editor/soundUI.js';
import {
  clearInstrumentStudioShift,
  closeInstrumentStudio,
  closeMusicStudio,
  handleInstrumentStudioKeydown,
  handleInstrumentStudioKeyup,
  handleMusicStudioKeydown,
  isInstrumentStudioOpen,
  isMusicStudioOpen
} from '../editor/musicUI.js';
import { closeMediaWatchModal, hitTestMediaBadge, openMediaWatchModal } from '../mediaPlayer.js';
import { applyEditorFx, cancelEditorFx, isEditorFxOpen, openEditorFx } from '../editor/fx.js';
import { closeEditor, readSystemClipboardIntoEditor, saveCurrentSprite } from '../editor/io.js';
import { refreshEditorAll } from '../editor/render.js';
import {
  beginFreeTransform,
  cancelFloatingSelection,
  clearEditorSelection,
  commitFloatingSelection,
  copyEditorSelection,
  deleteSelectedPixels,
  editorHasSelection,
  isFloatingTransformed,
  pasteEditorClipboard,
  selectAllEditorPixels,
  writeStampToSystemClipboard
} from '../editor/selection.js';
import { editor, setEditorMsg } from '../editor/state.js';
import {
  applyEditorStroke,
  doRedo,
  doUndo,
  fitEditorZoom,
  nudgeEditorFrame,
  setEditorBrushSize,
  setEditorTool,
  setEditorZoom,
  syncEditorModifierUI,
  toggleSymmetryEnabled
} from '../editor/tools.js';
import { clearEditorCanvas, closeTypePicker } from '../editor/ui.js';
import { closeOpenCustomSelect, isCustomSelectOpen } from './selects.js';
import { emitWorldEvent } from '../events.js';
import { interactNearby, toggleActivatorSwitch, unequipHeldItem } from '../fx.js';
import { respawnPlayer } from '../physics.js';
import {
  camera,
  getActiveWorld,
  getSpriteById,
  getWorldCanonicalAreaKey,
  invalidateBgEffectIndex,
  keys,
  player,
  pointer,
  runtime,
  state,
  viewport,
  worldFX,
  worldHistory
} from '../state.js';
import { savePrefsNow, scheduleWorldAutoSave, sessionGuard } from '../storage.js';
import { captureWorldStructure, getStructureById, MAX_SAVED_STRUCTURES, placeStructureAt } from '../structures.js';
import { getTilesetById, placeAutoTileAt, placeAutoTileBatch, retileAutoTileNeighborsAround } from '../tilesets.js';
import { closeChatBar, openChatBar } from './chat.js';
import { closePlayerProfile, isWorldProfilePopoutOpen, openPlayerProfile } from './profileModal.js';
import {
  clearInstrumentDockShift,
  closeInstrumentDock,
  handleInstrumentDockKeydown,
  handleInstrumentDockKeyup,
  isInstrumentDockOpen
} from './instrumentPlay.js';
import { closeMotionBar, closeMotionPicker, isMotionPickerOpen, navigateMotionBar, openMotionBar, removeSelectedMotionSlot, stopActiveMotion, triggerSelectedMotionSlot } from './motionBar.js';
import { notifyPixoEvent } from './pixo.js';
import { closeSceneryModal, handleSceneryKeydown, handleSceneryKeyup } from './scenery.js';
import { handleTilesetStudioKeydown } from './tilesetStudio.js';
import { beginSpriteDragToCreate, renderSidebar, setSidebarLibrary } from './sidebar.js';
import { closeTopbarPopovers, setBuildTool, setMode, syncWorldToolCursorClass, toggleMenusHidden, updateBlueprintUI } from './topbar.js';
import { handleDiscoverEscape } from './discoverUI.js';
import { closeHolderModal, stepHolderModalPage } from './holderModal.js';
import { activatePocketSlot } from './pocketBar.js';
import { closeWorldMap, toggleWorldMap } from './worldMap.js';
import { closeWorldsModal } from './worlds.js';
import { clamp, normalizeWheelDelta } from '../utils.js';
import {
  beginWorldBatch,
  clearTileJoints,
  clearTileWires,
  closeViewable,
  commitWorldBatch,
  deselectHeldBlock,
  eraseTileAt,
  findNearbySeat,
  findWireNearWorldPos,
  getTileOrient,
  getWireTileInfo,
  getWorldLineTiles,
  getWorldRectTiles,
  hideDialogue,
  isFullSolidAt,
  isOneWaySupportAt,
  pickupTileAt,
  placeTileAt,
  redoWorldEdit,
  removeWireAt,
  rotateHeldBrush,
  screenToWorld,
  setTileOrient,
  tileKey,
  toggleWireInvert,
  toggleWorldJoint,
  toggleWorldWire,
  undoWorldEdit,
  updateCoordReadout,
  worldToScreen
} from '../world.js';

let lastManualRespawnUiTime = -10;

function getActiveAutoTileset() {
  if (!state.selectedTilesetId || state.selectedTilesetSlot !== -1) return null;
  const ts = getTilesetById(state.selectedTilesetId);
  return (ts && ts.mode === 'AUTOTILE') ? ts : null;
}

function deselectHeldTileset(playSfx = true) {
  if (!state.selectedTilesetId) return false;
  state.selectedTilesetId = null;
  state.selectedTilesetSlot = -1;
  syncWorldToolCursorClass();
  if (playSfx) SFX.playDeselect();
  renderSidebar();
  return true;
}

function eraseAndRetileAt(tx, ty, withFx = true) {
  const world = getActiveWorld();
  const k = tileKey(tx, ty);
  let removedId = null;
  if (world && world.layers) {
    if (world.layers.fg && world.layers.fg[k]) removedId = world.layers.fg[k];
    else if (world.layers.main && world.layers.main[k]) removedId = world.layers.main[k];
    else if (world.layers.bg && world.layers.bg[k]) removedId = world.layers.bg[k];
  }
  const erased = eraseTileAt(tx, ty, withFx);
  if (erased && removedId) {
    retileAutoTileNeighborsAround(tx, ty, [removedId]);
  }
  return erased;
}

function findDynamicAtWorld(wx, wy) {
  let best = null;
  let bestDist = Infinity;
  for (const dyn of runtime.dynamics.values()) {
    if (dyn.exploded) continue;
    if (wx >= dyn.x - 3 && wx <= dyn.x + TILE + 3 && wy >= dyn.y - 3 && wy <= dyn.y + TILE + 3) {
      const d = Math.hypot((dyn.x + TILE * 0.5) - wx, (dyn.y + TILE * 0.5) - wy);
      if (d < bestDist) {
        bestDist = d;
        best = dyn;
      }
    }
  }
  return best;
}

function findRemotePeerAtScreen(world, sx, sy) {
  if (!runtime.remotePeers || runtime.remotePeers.size === 0) return null;
  const myArea = getWorldCanonicalAreaKey(world);
  const inOnline = Boolean(runtime.onlineRoom && runtime.onlineRoom.active);
  const zoom = Math.max(0.5, camera.zoom || 1);
  let best = null;
  let bestScore = Infinity;

  for (const peer of runtime.remotePeers.values()) {
    if (!peer || peer.areaName !== myArea) continue;
    const bodySp = peer.bodyId ? getSpriteById(peer.bodyId) : null;
    const drawDim = bodySp ? (bodySp.size || TILE) : TILE;
    const mountSp = !peer.dead && peer.mountId ? getSpriteById(peer.mountId) : null;
    const mountLift = mountSp ? Math.round((mountSp.size || TILE) * 0.26) : 0;
    const hatLift = (!peer.dead && peer.wear && peer.wear.HAT) ? 8 : 0;

    const footCx = peer.x + TILE * 0.5;
    const footY = peer.y + TILE;
    const footScr = worldToScreen(footCx, footY);

    // Generous zoom-independent screen-pixel hitbox around character body (easy to click even when moving or zoomed out)
    const rawW = (peer.laying ? Math.max(drawDim * 1.15, TILE + 8) : Math.max(drawDim, TILE)) * zoom;
    const rawH = (Math.max(drawDim, TILE) + mountLift + hatLift) * zoom;
    const padX = 14;
    const padTop = 14;
    const padBot = 10;
    const halfW = Math.max(22, rawW * 0.5 + padX);
    const bodyH = Math.max(46, rawH + padTop + padBot);
    const bodyL = footScr.sx - halfW;
    const bodyR = footScr.sx + halfW;
    const bodyT = footScr.sy - (rawH + padTop);
    const bodyB = Math.max(footScr.sy + padBot, bodyT + bodyH);

    let hit = sx >= bodyL && sx <= bodyR && sy >= bodyT && sy <= bodyB;

    // Exact rendered nameplate hit box so clicking any part of any-length username opens their profile cleanly
    let hitName = false;
    if (!hit && inOnline) {
      const nr = peer._nameRect;
      if (nr && nr.valid) {
        hitName = sx >= nr.x - 8 && sx <= nr.x + nr.w + 8 && sy >= nr.y - 6 && sy <= nr.y + nr.h + 6;
      } else {
        hitName = sx >= footScr.sx - 44 && sx <= footScr.sx + 44 && sy >= footScr.sy - 2 && sy <= footScr.sy + 32;
      }
      if (hitName) hit = true;
    }

    if (!hit) continue;

    const cy = footScr.sy - rawH * 0.5;
    const score = Math.hypot(sx - footScr.sx, sy - cy) + (hitName ? 18 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = peer;
    }
  }
  return best;
}

function isSelfAtScreen(sx, sy) {
  if (player.dead) return false;
  const bodySp = state.equippedBodyId ? getSpriteById(state.equippedBodyId) : null;
  const drawDim = bodySp ? (bodySp.size || TILE) : TILE;
  const zoom = Math.max(0.5, camera.zoom || 1);
  const footScr = worldToScreen(player.x + player.w * 0.5, player.y + player.h);
  const rawW = Math.max(drawDim, TILE) * zoom;
  const rawH = Math.max(drawDim, TILE) * zoom;
  const halfW = Math.max(18, rawW * 0.5 + 8);
  const topY = footScr.sy - (rawH + 10);
  const botY = footScr.sy + 6;
  return sx >= footScr.sx - halfW && sx <= footScr.sx + halfW && sy >= topY && sy <= botY;
}

export function refreshWorldHoverState() {
  if (!pointer.inWorld || isAnyModalOpen()) {
    if (pointer.hoverMediaBadge || pointer.hoverPeer || pointer.hoverPeerId || runtime.hoverDynKey) {
      pointer.hoverMediaBadge = false;
      pointer.hoverPeer = false;
      pointer.hoverPeerId = null;
      runtime.hoverDynKey = null;
      worldStage.classList.remove('play-media-ready', 'play-peer-ready', 'play-grab-ready');
    }
    return;
  }
  if (state.mode === 'PLAY' && !pointer.action && !pointer.ctrlKey && !pointer.altKey) {
    const emptyHand = !state.selectedSpriteId && !state.selectedStructureId && !getActiveAutoTileset();
    const hitMedia = emptyHand && hitTestMediaBadge(pointer.screenX, pointer.screenY);
    pointer.hoverMediaBadge = hitMedia;
    worldStage.classList.toggle('play-media-ready', hitMedia);
    if (hitMedia) {
      pointer.hoverPeer = false;
      pointer.hoverPeerId = null;
      worldStage.classList.remove('play-peer-ready');
      runtime.hoverDynKey = null;
      worldStage.classList.remove('play-grab-ready');
    } else {
      const remoteHit = findRemotePeerAtScreen(getActiveWorld(), pointer.screenX, pointer.screenY);
      const selfHit = !remoteHit && emptyHand && isSelfAtScreen(pointer.screenX, pointer.screenY);
      const hPeer = Boolean(remoteHit || selfHit);
      pointer.hoverPeer = hPeer;
      pointer.hoverPeerId = remoteHit ? (remoteHit.id || null) : (selfHit ? '__self__' : null);
      worldStage.classList.toggle('play-peer-ready', hPeer);
      if (hPeer) {
        runtime.hoverDynKey = null;
        worldStage.classList.remove('play-grab-ready');
      } else if (emptyHand) {
        const wPos = screenToWorld(pointer.screenX, pointer.screenY);
        const hDyn = findDynamicAtWorld(wPos.wx, wPos.wy);
        runtime.hoverDynKey = hDyn ? hDyn.key : null;
        worldStage.classList.toggle('play-grab-ready', Boolean(hDyn));
      } else {
        runtime.hoverDynKey = null;
        worldStage.classList.remove('play-grab-ready');
      }
    }
  } else if (pointer.action !== 'grabDyn') {
    pointer.hoverMediaBadge = false;
    pointer.hoverPeer = false;
    pointer.hoverPeerId = null;
    worldStage.classList.remove('play-media-ready', 'play-peer-ready', 'play-grab-ready');
    runtime.hoverDynKey = null;
  }
}

export function updatePointerCoords(e) {
  pointer.screenX = e.clientX - (viewport.stageLeft || 0);
  pointer.screenY = e.clientY - (viewport.stageTop || 0);
  const w = screenToWorld(pointer.screenX, pointer.screenY);
  pointer.tileX = Math.floor(w.wx / TILE);
  pointer.tileY = Math.floor(w.wy / TILE);
  updateCoordReadout();
}

export function finishWorldPointer(e) {
  if (!pointer.action) return;
  const act = pointer.action;
  pointer.action = null;
  worldStage.classList.remove('panning', 'erasing', 'play-grabbing');
  if (e) {
    try { worldCanvas.releasePointerCapture(e.pointerId); } catch (_) {}
  }

  if (act === 'grabDyn') {
    const g = runtime.grabbedDyn;
    runtime.grabbedDyn = null;
    if (g) {
      const dyn = runtime.dynamics.get(g.key);
      if (dyn && !dyn.exploded && !dyn.frozen) {
        dyn.vx = clamp(g.vx, -360, 360);
        dyn.vy = clamp(g.vy, -360, 360);
      }
    }
    return;
  }

  if (act === 'wire') {
    const fromKey = pointer.wireStartKey;
    pointer.wireStartKey = null;
    const toKey = tileKey(pointer.tileX, pointer.tileY);
    const world = getActiveWorld();
    if (fromKey && fromKey !== toKey) {
      pointer.wirePickKey = null;
      toggleWorldWire(world, fromKey, toKey);
    } else if (fromKey && fromKey === toKey) {
      const info = getWireTileInfo(world, pointer.tileX, pointer.tileY);
      if (pointer.wirePickKey && pointer.wirePickKey !== toKey) {
        toggleWorldWire(world, pointer.wirePickKey, toKey);
        pointer.wirePickKey = null;
      } else if (info && info.type === 'ACTIVATOR' && info.subType === 'SWITCH') {
        toggleActivatorSwitch(world, pointer.tileX, pointer.tileY);
      } else if (getWireNodeMeta(info)) {
        pointer.wirePickKey = pointer.wirePickKey === toKey ? null : toKey;
      }
    }
    updateBlueprintUI();
    return;
  }

  if (act === 'joint') {
    const aKey = pointer.jointStartKey;
    pointer.jointStartKey = null;
    if (aKey) {
      toggleWorldJoint(getActiveWorld(), aKey, tileKey(pointer.tileX, pointer.tileY), state.jointKind);
    }
    return;
  }

  if (act === 'midPending') {
    // Single middle mouse click without drag -> deselect held block, structure, or tileset
    if (state.selectedSpriteId) {
      deselectHeldBlock(true);
    } else if (state.selectedStructureId) {
      state.selectedStructureId = null;
      state.structureFlipX = false;
      syncWorldToolCursorClass();
      SFX.playDeselect();
      renderSidebar();
    } else if (state.selectedTilesetId) {
      deselectHeldTileset(true);
    }
    return;
  }

  if (act === 'captureBox') {
    const res = captureWorldStructure(getActiveWorld(), pointer.dragStartTx, pointer.dragStartTy, pointer.tileX, pointer.tileY);
    if (!res.ok) {
      SFX.playError();
      showToast(res.reason || 'NO BLOCKS SELECTED');
    } else if ((state.structures || []).length >= MAX_SAVED_STRUCTURES) {
      SFX.playError();
      showToast(`MAX ${MAX_SAVED_STRUCTURES} SAVED BUILDS`);
    } else {
      if (!Array.isArray(state.structures)) state.structures = [];
      state.structures.push(res.structure);
      state.selectedSpriteId = null;
      state.selectedStructureId = res.structure.id;
      state.structureFlipX = false;
      savePrefsNow();
      setBuildTool('STAMP');
      setSidebarLibrary('BUILDS');
      syncWorldToolCursorClass();
      SFX.playCollect();
      showToast(`SAVED ${res.structure.name} (${res.structure.w}×${res.structure.h})`);
    }
    updateCoordReadout();
    return;
  }

  const autoTsFinish = getActiveAutoTileset();
  if (act === 'rect' && (state.selectedSpriteId || autoTsFinish)) {
    const pts = getWorldRectTiles(pointer.dragStartTx, pointer.dragStartTy, pointer.tileX, pointer.tileY, pointer.shiftKey);
    if (autoTsFinish) {
      if (placeAutoTileBatch(pts, autoTsFinish, true)) scheduleWorldAutoSave();
    } else {
      beginWorldBatch(true);
      let changed = false;
      for (const [tx, ty] of pts) {
        if (placeTileAt(tx, ty, state.selectedSpriteId, true)) changed = true;
      }
      commitWorldBatch();
      if (changed) scheduleWorldAutoSave();
    }
  } else if (act === 'line' && (state.selectedSpriteId || autoTsFinish)) {
    const pts = getWorldLineTiles(pointer.dragStartTx, pointer.dragStartTy, pointer.tileX, pointer.tileY);
    if (autoTsFinish) {
      if (placeAutoTileBatch(pts, autoTsFinish, true)) scheduleWorldAutoSave();
    } else {
      beginWorldBatch(true);
      let changed = false;
      for (const [tx, ty] of pts) {
        if (placeTileAt(tx, ty, state.selectedSpriteId, true)) changed = true;
      }
      commitWorldBatch();
      if (changed) scheduleWorldAutoSave();
    }
  } else if (act === 'eraseBox') {
    beginWorldBatch(true);
    const pts = getWorldRectTiles(pointer.dragStartTx, pointer.dragStartTy, pointer.tileX, pointer.tileY, false);
    let changed = false;
    for (const [tx, ty] of pts) {
      if (eraseAndRetileAt(tx, ty, true)) changed = true;
    }
    commitWorldBatch();
    if (changed) scheduleWorldAutoSave();
  } else if (act === 'stamp' || act === 'erase') {
    commitWorldBatch();
  }

  updateCoordReadout();
}

function recordLeftClickSnapshot(world, tx, ty, now, sx = 0, sy = 0) {
  const key = tileKey(tx, ty);
  pointer.lastLeftClick = {
    tx,
    ty,
    sx,
    sy,
    time: now,
    dragged: false,
    layers: {
      bg: world.layers.bg[key] || null,
      main: world.layers.main[key] || null,
      fg: world.layers.fg[key] || null
    },
    orient: {
      bg: getTileOrient(world, 'bg', key),
      main: getTileOrient(world, 'main', key),
      fg: getTileOrient(world, 'fg', key)
    }
  };
}

function tryDoubleClickPickup(world, tx, ty, now, worldPos = null, clientX = null, clientY = null) {
  const prev = pointer.lastLeftClick;
  if (!prev || prev.dragged || prev.tx !== tx || prev.ty !== ty || (now - prev.time) >= 360) {
    return false;
  }
  const key = tileKey(tx, ty);
  let restoredAny = false;
  const restoredOps = [];
  for (const layer of ['bg', 'main', 'fg']) {
    const curId = world.layers[layer][key] || null;
    const prevId = prev.layers[layer] || null;
    const curOri = getTileOrient(world, layer, key);
    const prevOri = prev.orient ? prev.orient[layer] : 0;
    if (curId !== prevId || curOri !== prevOri) {
      if (prevId) world.layers[layer][key] = prevId;
      else delete world.layers[layer][key];
      setTileOrient(world, layer, key, prevOri);
      restoredAny = true;
      restoredOps.push({
        action: prevId ? 'place' : 'erase',
        tx,
        ty,
        layer,
        spriteId: prevId || null,
        orient: prevOri
      });
    }
  }
  if (restoredAny) {
    invalidateBgEffectIndex();
    worldFX.bgFadeIns.delete(key);
    for (let i = worldFX.bgFadeOuts.length - 1; i >= 0; i--) {
      if (worldFX.bgFadeOuts[i].key === key) worldFX.bgFadeOuts.splice(i, 1);
    }
    // Discard the 1st-click undo entry so double-click pickup doesn't pollute history
    if (worldHistory.undo.length > 0) {
      const top = worldHistory.undo[worldHistory.undo.length - 1];
      if (top.length === 1 && top[0].key === key) {
        worldHistory.undo.pop();
      }
    }
    if (restoredOps.length > 0) {
      emitWorldEvent('world:tiles-batch-changed', { ops: restoredOps });
    }
  }
  worldHistory.activeBatch = null;
  pointer.lastLeftClick = null;
  pointer.action = null;
  if (pickupTileAt(tx, ty, worldPos)) {
    if (restoredAny) scheduleWorldAutoSave(false);
    if (Number.isFinite(clientX) && Number.isFinite(clientY)) {
      const pickedSp = getSpriteById(state.selectedSpriteId);
      if (pickedSp) beginSpriteDragToCreate(pickedSp, clientX, clientY, { threshold: 10 });
    }
    return true;
  }
  return false;
}

export function initWorldPointerEvents() {
  // Prevent browser middle-click auto-scroll on world canvas
  worldCanvas.addEventListener('mousedown', e => {
    if (e.button === 1) e.preventDefault();
  });
  worldCanvas.addEventListener('contextmenu', e => e.preventDefault());

  let wheelZoomSaveTimer = null;
  const scheduleZoomPrefsSave = () => {
    clearTimeout(wheelZoomSaveTimer);
    wheelZoomSaveTimer = setTimeout(() => {
      wheelZoomSaveTimer = null;
      savePrefsNow();
    }, 250);
  };

  worldCanvas.addEventListener('wheel', e => {
    if (isAnyModalOpen()) return;
    e.preventDefault();
    const { dx, dy } = normalizeWheelDelta(e);
    // In BUILD mode, Shift+Scroll or horizontal two-finger trackpad swipe pans the camera smoothly
    if (state.mode === 'BUILD' && !e.ctrlKey && !e.metaKey && (e.shiftKey || (Math.abs(dx) > 0.5 && Math.abs(dx) >= Math.abs(dy) * 0.65))) {
      camera.buildRecenter = false;
      const panX = e.shiftKey && Math.abs(dx) < 0.5 ? dy : dx;
      const panY = e.shiftKey && Math.abs(dx) < 0.5 ? 0 : dy;
      camera.x += panX / Math.max(0.5, camera.zoom);
      camera.y += panY / Math.max(0.5, camera.zoom);
      return;
    }
    // Smooth proportional zoom: responsive on mouse wheels AND silky on trackpad pinch/two-finger scroll
    const clampedDy = clamp(dy, -180, 180);
    if (Math.abs(clampedDy) < 0.01) return;
    const sensitivity = (e.ctrlKey || e.metaKey) ? 0.0052 : 0.0014;
    const factor = Math.exp(-clampedDy * sensitivity);
    camera.targetZoom = clamp(camera.targetZoom * factor, 1.0, 5.0);
    notifyPixoEvent('zoom');
    scheduleZoomPrefsSave();
  }, { passive: false });

  worldCanvas.addEventListener('pointerdown', e => {
    if (isAnyModalOpen()) return;
    pointer.inWorld = true;
    pointer.shiftKey = e.shiftKey;
    pointer.ctrlKey = Boolean(e.ctrlKey || e.metaKey);
    updatePointerCoords(e);

    // Live quick-place / rotate / erase / eyedrop / double-click pickup / physics grab-hand right inside PLAY mode
    if (state.mode !== 'BUILD') {
      if (e.button === 1) {
        e.preventDefault();
        if (state.selectedSpriteId) deselectHeldBlock(true);
        else if (state.selectedStructureId) {
          state.selectedStructureId = null;
          state.structureFlipX = false;
          syncWorldToolCursorClass();
          SFX.playDeselect();
          renderSidebar();
        } else if (state.selectedTilesetId) {
          deselectHeldTileset(true);
        }
        return;
      }
      if (e.button === 2) {
        // Right-click while dragging a physics body toggles People Playground mid-air FREEZE!
        if (pointer.action === 'grabDyn' && runtime.grabbedDyn) {
          const dyn = runtime.dynamics.get(runtime.grabbedDyn.key);
          if (dyn && !dyn.exploded) {
            dyn.frozen = !dyn.frozen;
            if (dyn.frozen) { dyn.vx = 0; dyn.vy = 0; dyn.omega = 0; }
            SFX.playFreeze(dyn.frozen);
          }
          return;
        }
        if (state.selectedStructureId) {
          state.structureFlipX = !state.structureFlipX;
          SFX.playRotate(true);
          return;
        }
        if (state.selectedSpriteId) {
          rotateHeldBrush();
        }
        return;
      }
      if (e.button !== 0) return;

      // Ctrl + Left click/drag erases live in PLAY mode
      if (e.ctrlKey || e.metaKey) {
        pointer.action = 'erase';
        worldStage.classList.add('erasing');
        pointer.lastTx = pointer.tileX;
        pointer.lastTy = pointer.tileY;
        pointer.lastLeftClick = null;
        beginWorldBatch();
        if (eraseAndRetileAt(pointer.tileX, pointer.tileY)) scheduleWorldAutoSave();
        try { worldCanvas.setPointerCapture(e.pointerId); } catch (_) {}
        return;
      }

      const wPos = screenToWorld(pointer.screenX, pointer.screenY);

      // Alt + Left click eyedrops any tile into cursor in PLAY mode (and supports Alt-dragging straight to +CREATE!)
      if (e.altKey) {
        if (pickupTileAt(pointer.tileX, pointer.tileY, wPos)) {
          const pickedSp = getSpriteById(state.selectedSpriteId);
          if (pickedSp) beginSpriteDragToCreate(pickedSp, e.clientX, e.clientY, { threshold: 10 });
        }
        return;
      }

      const playWorld = getActiveWorld();
      const playNow = performance.now();
      const playTx = pointer.tileX;
      const playTy = pointer.tileY;
      const playAutoTs = getActiveAutoTileset();

      // Empty-handed Left-Click over the in-world Media Badge above an active INTERACTING -> open Watch Modal!
      if (!state.selectedSpriteId && !state.selectedStructureId && !playAutoTs && hitTestMediaBadge(pointer.screenX, pointer.screenY)) {
        SFX.playButton('soft');
        openMediaWatchModal();
        return;
      }

      // Left-Click over another live player (body or nameplate) in PLAY mode -> open unfocused Profile Popup!
      const hitPeer = findRemotePeerAtScreen(playWorld, pointer.screenX, pointer.screenY);
      if (hitPeer) {
        SFX.playButton('soft');
        openPlayerProfile({
          userId: hitPeer.userId || '',
          peerId: hitPeer.id || '',
          name: hitPeer.name || 'PLAYER',
          color: hitPeer.color || '',
          peer: hitPeer,
          popout: true,
          toggleIfSame: true
        });
        return;
      }

      // Empty-handed Left-Click over your own character in PLAY mode -> open your own unfocused Profile Popup!
      if (!state.selectedSpriteId && !state.selectedStructureId && !playAutoTs && isSelfAtScreen(pointer.screenX, pointer.screenY)) {
        SFX.playButton('soft');
        openPlayerProfile({
          isSelf: true,
          popout: true,
          toggleIfSame: true
        });
        return;
      }

      // Double-click any placed block (or live physics prop) in PLAY mode picks it up just like BUILD mode!
      if (!state.selectedStructureId && !playAutoTs && tryDoubleClickPickup(playWorld, playTx, playTy, playNow, wPos, e.clientX, e.clientY)) {
        return;
      }
      recordLeftClickSnapshot(playWorld, playTx, playTy, playNow, pointer.screenX, pointer.screenY);

      // Held saved Structure in PLAY mode -> one-click auto-place!
      if (state.selectedStructureId) {
        const st = getStructureById(state.selectedStructureId);
        if (st) {
          const res = placeStructureAt(playTx, playTy, st, Boolean(state.structureFlipX));
          if (res.blockedReason) showToast(res.blockedReason);
          else if (res.placedCount > 0) scheduleWorldAutoSave();
        }
        return;
      }

      // Empty-handed Left-Click over any PHYSICS PROP body -> GRAB, LIFT & FLING!
      if (!state.selectedSpriteId && !playAutoTs) {
        const hitDyn = findDynamicAtWorld(wPos.wx, wPos.wy);
        if (hitDyn) {
          pointer.action = 'grabDyn';
          runtime.grabbedDyn = {
            key: hitDyn.key,
            offX: clamp(wPos.wx - hitDyn.x, 2, TILE - 2),
            offY: clamp(wPos.wy - hitDyn.y, 2, TILE - 2),
            wx: wPos.wx,
            wy: wPos.wy,
            vx: 0,
            vy: 0
          };
          runtime.hoverDynKey = hitDyn.key;
          worldStage.classList.add('play-grabbing');
          SFX.playPickup();
          try { worldCanvas.setPointerCapture(e.pointerId); } catch (_) {}
        }
        return;
      }

      // Left click/drag stamps held creation or auto-tileset directly into the live world
      // (In view-only visited worlds, allow double-clicking placed blocks to pick up without a spurious error buzz on click 1)
      const editGuard = canEditWorldNow(playWorld);
      if (!editGuard.allowed) {
        const k = tileKey(playTx, playTy);
        const hasTileHere = Boolean(
          (playWorld.layers.fg && playWorld.layers.fg[k]) ||
          (playWorld.layers.main && playWorld.layers.main[k]) ||
          (playWorld.layers.bg && playWorld.layers.bg[k])
        );
        if (hasTileHere) return;
      }
      pointer.action = 'stamp';
      pointer.lastTx = playTx;
      pointer.lastTy = playTy;
      beginWorldBatch();
      if (playAutoTs) {
        if (placeAutoTileAt(playTx, playTy, playAutoTs, true)) scheduleWorldAutoSave();
      } else if (placeTileAt(playTx, playTy, state.selectedSpriteId, true)) {
        scheduleWorldAutoSave();
      }
      try { worldCanvas.setPointerCapture(e.pointerId); } catch (_) {}
      return;
    }

    // Middle mouse button: BUILD mode single-click deselects, drag (> 4px) pans camera
    if (e.button === 1) {
      e.preventDefault();
      pointer.action = 'midPending';
      pointer.panStartScreenX = pointer.screenX;
      pointer.panStartScreenY = pointer.screenY;
      pointer.panStartCamX = camera.x;
      pointer.panStartCamY = camera.y;
      try { worldCanvas.setPointerCapture(e.pointerId); } catch (_) {}
      return;
    }

    // Space + Left drag pans camera in BUILD mode
    if (e.button === 0 && keys.space) {
      e.preventDefault();
      pointer.action = 'pan';
      pointer.panStartScreenX = pointer.screenX;
      pointer.panStartScreenY = pointer.screenY;
      pointer.panStartCamX = camera.x;
      pointer.panStartCamY = camera.y;
      camera.buildRecenter = false;
      worldStage.classList.add('panning');
      try { worldCanvas.setPointerCapture(e.pointerId); } catch (_) {}
      return;
    }

    // Right click: cancels active drag, handles WIRE/LINK tools, rotates/flips held block or structure, or erases when empty-handed
    if (e.button === 2) {
      if (pointer.action === 'rect' || pointer.action === 'line' || pointer.action === 'eraseBox' || pointer.action === 'captureBox' || pointer.action === 'wire' || pointer.action === 'joint') {
        worldHistory.activeBatch = null;
        pointer.action = null;
        pointer.wireStartKey = null;
        pointer.jointStartKey = null;
        updateCoordReadout();
        return;
      }
      if (state.buildTool === 'WIRE') {
        const w = getActiveWorld();
        const guard = canEditWorldNow(w);
        if (!guard.allowed) {
          SFX.playError();
          showToast(guard.reason);
          return;
        }
        const wPos = screenToWorld(pointer.screenX, pointer.screenY);
        const hIdx = findWireNearWorldPos(w, wPos.wx, wPos.wy, 7 / Math.max(0.75, camera.zoom * 0.45));
        if (hIdx >= 0) {
          removeWireAt(w, hIdx);
        } else {
          clearTileWires(w, tileKey(pointer.tileX, pointer.tileY));
        }
        pointer.wirePickKey = null;
        updateBlueprintUI();
        return;
      }
      if (state.buildTool === 'LINK') {
        const curIdx = JOINT_KINDS.indexOf(state.jointKind);
        state.jointKind = JOINT_KINDS[(curIdx + 1) % JOINT_KINDS.length];
        SFX.playRotate(false);
        return;
      }
      if (state.selectedStructureId && state.buildTool !== 'ERASE' && state.buildTool !== 'SPAWN' && state.buildTool !== 'CAPTURE') {
        state.structureFlipX = !state.structureFlipX;
        SFX.playRotate(true);
        return;
      }
      if (state.selectedSpriteId && state.buildTool !== 'ERASE' && state.buildTool !== 'SPAWN' && state.buildTool !== 'CAPTURE') {
        rotateHeldBrush();
        return;
      }
      pointer.action = 'erase';
      worldStage.classList.add('erasing');
      pointer.lastTx = pointer.tileX;
      pointer.lastTy = pointer.tileY;
      beginWorldBatch();
      if (eraseAndRetileAt(pointer.tileX, pointer.tileY)) scheduleWorldAutoSave();
      try { worldCanvas.setPointerCapture(e.pointerId); } catch (_) {}
      return;
    }

    if (e.button !== 0) return;

    // Ctrl + Left click: clears joints in LINK mode, clears wires in WIRE mode, or erases tiles
    if (e.ctrlKey || e.metaKey) {
      if (state.buildTool === 'LINK') {
        const w = getActiveWorld();
        const guard = canEditWorldNow(w);
        if (!guard.allowed) {
          SFX.playError();
          showToast(guard.reason);
          return;
        }
        clearTileJoints(w, tileKey(pointer.tileX, pointer.tileY));
        return;
      }
      if (state.buildTool === 'WIRE') {
        const w = getActiveWorld();
        const guard = canEditWorldNow(w);
        if (!guard.allowed) {
          SFX.playError();
          showToast(guard.reason);
          return;
        }
        const wPos = screenToWorld(pointer.screenX, pointer.screenY);
        const hIdx = findWireNearWorldPos(w, wPos.wx, wPos.wy, 7 / Math.max(0.75, camera.zoom * 0.45));
        if (hIdx >= 0) {
          removeWireAt(w, hIdx);
        } else {
          clearTileWires(w, tileKey(pointer.tileX, pointer.tileY));
        }
        pointer.wirePickKey = null;
        updateBlueprintUI();
        return;
      }
      pointer.action = 'erase';
      worldStage.classList.add('erasing');
      pointer.lastTx = pointer.tileX;
      pointer.lastTy = pointer.tileY;
      pointer.lastLeftClick = null;
      beginWorldBatch();
      if (eraseAndRetileAt(pointer.tileX, pointer.tileY)) scheduleWorldAutoSave();
      try { worldCanvas.setPointerCapture(e.pointerId); } catch (_) {}
      return;
    }

    // Alt + Left click eyedrops tile (with its orientation, and supports Alt-dragging to +CREATE)
    if (e.altKey) {
      if (pickupTileAt(pointer.tileX, pointer.tileY, screenToWorld(pointer.screenX, pointer.screenY))) {
        const pickedSp = getSpriteById(state.selectedSpriteId);
        if (pickedSp) beginSpriteDragToCreate(pickedSp, e.clientX, e.clientY, { threshold: 10 });
      }
      return;
    }

    const tx = pointer.tileX;
    const ty = pointer.tileY;
    const world = getActiveWorld();
    const buildAutoTs = getActiveAutoTileset();

    // BUILD mode double-click pickup (disabled in WIRE/CAPTURE mode or while stamping a saved Structure or Auto-Tileset)
    const now = performance.now();
    if (state.buildTool !== 'WIRE' && state.buildTool !== 'CAPTURE' && !state.selectedStructureId && !buildAutoTs && tryDoubleClickPickup(world, tx, ty, now, screenToWorld(pointer.screenX, pointer.screenY), e.clientX, e.clientY)) {
      return;
    }

    // Snapshot cell state before applying first click so a quick 2nd click can undo it cleanly
    const key = tileKey(tx, ty);
    recordLeftClickSnapshot(world, tx, ty, now, pointer.screenX, pointer.screenY);

    if (state.buildTool === 'CAPTURE') {
      pointer.action = 'captureBox';
      pointer.dragStartTx = tx;
      pointer.dragStartTy = ty;
      updateCoordReadout();
      try { worldCanvas.setPointerCapture(e.pointerId); } catch (_) {}
      return;
    }

    if (state.buildTool === 'SPAWN') {
      const guard = canEditWorldNow(world);
      if (!guard.allowed) {
        SFX.playError();
        showToast(guard.reason);
        return;
      }
      world.spawn = { x: tx, y: ty };
      scheduleWorldAutoSave();
      emitWorldEvent('world:meta-changed', { kind: 'spawn' });
      SFX.playButton('soft');
      showToast('SPAWN POINT SET');
      return;
    }

    if (state.buildTool === 'WIRE') {
      const guard = canEditWorldNow(world);
      if (!guard.allowed) {
        SFX.playError();
        showToast(guard.reason);
        return;
      }
      const nodeInfo = getWireTileInfo(world, tx, ty);
      if (getWireNodeMeta(nodeInfo)) {
        pointer.action = 'wire';
        pointer.wireStartKey = tileKey(tx, ty);
        try { worldCanvas.setPointerCapture(e.pointerId); } catch (_) {}
        return;
      }
      const wPos = screenToWorld(pointer.screenX, pointer.screenY);
      const hIdx = findWireNearWorldPos(world, wPos.wx, wPos.wy, 7 / Math.max(0.75, camera.zoom * 0.45));
      if (hIdx >= 0) {
        toggleWireInvert(world, hIdx);
        updateBlueprintUI();
        return;
      }
      if (pointer.wirePickKey) {
        pointer.wirePickKey = null;
        return;
      }
      if (nodeInfo) {
        SFX.playError();
        showToast('NOT A WIREABLE NODE');
      }
      return;
    }

    if (state.buildTool === 'LINK') {
      const guard = canEditWorldNow(world);
      if (!guard.allowed) {
        SFX.playError();
        showToast(guard.reason);
        return;
      }
      pointer.action = 'joint';
      pointer.jointStartKey = tileKey(tx, ty);
      try { worldCanvas.setPointerCapture(e.pointerId); } catch (_) {}
      return;
    }

    if (state.buildTool === 'ERASE') {
      pointer.action = 'eraseBox';
      worldStage.classList.add('erasing');
      pointer.dragStartTx = tx;
      pointer.dragStartTy = ty;
      updateCoordReadout();
      try { worldCanvas.setPointerCapture(e.pointerId); } catch (_) {}
      return;
    }

    // Held saved Structure -> one-click auto-place in STAMP / RECT / LINE tools!
    if (state.selectedStructureId) {
      const st = getStructureById(state.selectedStructureId);
      if (st) {
        const res = placeStructureAt(tx, ty, st, Boolean(state.structureFlipX));
        if (res.blockedReason) showToast(res.blockedReason);
        else if (res.placedCount > 0) scheduleWorldAutoSave();
      }
      return;
    }

    if (state.buildTool === 'RECT') {
      if (!state.selectedSpriteId && !buildAutoTs) {
        SFX.playError();
        showToast('SELECT A SPRITE FIRST');
        return;
      }
      pointer.action = 'rect';
      pointer.dragStartTx = tx;
      pointer.dragStartTy = ty;
      updateCoordReadout();
      try { worldCanvas.setPointerCapture(e.pointerId); } catch (_) {}
      return;
    }

    if (state.buildTool === 'LINE') {
      if (!state.selectedSpriteId && !buildAutoTs) {
        SFX.playError();
        showToast('SELECT A SPRITE FIRST');
        return;
      }
      pointer.action = 'line';
      pointer.dragStartTx = tx;
      pointer.dragStartTy = ty;
      updateCoordReadout();
      try { worldCanvas.setPointerCapture(e.pointerId); } catch (_) {}
      return;
    }

    // STAMP brush
    if (!state.selectedSpriteId && !buildAutoTs) {
      const hasTile = Boolean(world.layers.main[key] || world.layers.bg[key] || world.layers.fg[key]);
      if (!hasTile) {
        SFX.playError();
        showToast('SELECT A SPRITE FIRST');
      }
      return;
    }
    pointer.action = 'stamp';
    pointer.lastTx = tx;
    pointer.lastTy = ty;
    beginWorldBatch();
    if (buildAutoTs) {
      if (placeAutoTileAt(tx, ty, buildAutoTs, true)) scheduleWorldAutoSave();
    } else if (placeTileAt(tx, ty, state.selectedSpriteId, true)) {
      scheduleWorldAutoSave();
    }
    try { worldCanvas.setPointerCapture(e.pointerId); } catch (_) {}
  });

  worldCanvas.addEventListener('pointermove', e => {
    pointer.inWorld = true;
    pointer.shiftKey = e.shiftKey;
    pointer.ctrlKey = Boolean(e.ctrlKey || e.metaKey);
    pointer.altKey = Boolean(e.altKey);
    worldStage.classList.toggle('eyedrop-ready', Boolean(e.altKey && !pointer.action));
    worldStage.classList.toggle('ctrl-erase-ready', Boolean(pointer.ctrlKey && !pointer.action));
    const prevTx = pointer.tileX;
    const prevTy = pointer.tileY;
    updatePointerCoords(e);

    if (pointer.action === 'grabDyn' && runtime.grabbedDyn) {
      const wPos = screenToWorld(pointer.screenX, pointer.screenY);
      runtime.grabbedDyn.wx = wPos.wx;
      runtime.grabbedDyn.wy = wPos.wy;
      if (pointer.lastLeftClick && Math.hypot(pointer.screenX - (pointer.lastLeftClick.sx || 0), pointer.screenY - (pointer.lastLeftClick.sy || 0)) > 4) {
        pointer.lastLeftClick.dragged = true;
      }
      return;
    }

    // Highlight hovered in-world Media Badge, live player, or DYNAMIC physics body in PLAY mode
    refreshWorldHoverState();

    // Track hovered wire in Blueprint WIRE mode for click-to-invert & RMB single-wire cut
    if (state.mode === 'BUILD' && state.buildTool === 'WIRE' && !pointer.action) {
      const wPos = screenToWorld(pointer.screenX, pointer.screenY);
      pointer.hoverWireIdx = findWireNearWorldPos(getActiveWorld(), wPos.wx, wPos.wy, 7 / Math.max(0.75, camera.zoom * 0.45));
    } else {
      pointer.hoverWireIdx = -1;
    }

    if (pointer.action === 'midPending') {
      const dist = Math.hypot(pointer.screenX - pointer.panStartScreenX, pointer.screenY - pointer.panStartScreenY);
      if (dist > 4) {
        pointer.action = 'pan';
        camera.buildRecenter = false;
        worldStage.classList.add('panning');
      } else {
        return;
      }
    }

    if (pointer.action === 'pan') {
      camera.x = pointer.panStartCamX - (pointer.screenX - pointer.panStartScreenX) / camera.zoom;
      camera.y = pointer.panStartCamY - (pointer.screenY - pointer.panStartScreenY) / camera.zoom;
      return;
    }

    if (pointer.tileX !== prevTx || pointer.tileY !== prevTy) {
      if (pointer.lastLeftClick) pointer.lastLeftClick.dragged = true;
    }

    const dragAutoTs = getActiveAutoTileset();
    if (pointer.action === 'stamp' && (state.selectedSpriteId || dragAutoTs)) {
      const pts = getWorldLineTiles(pointer.lastTx, pointer.lastTy, pointer.tileX, pointer.tileY);
      let changed = false;
      for (const [tx, ty] of pts) {
        if (dragAutoTs) {
          if (placeAutoTileAt(tx, ty, dragAutoTs, true)) changed = true;
        } else if (placeTileAt(tx, ty, state.selectedSpriteId, true)) {
          changed = true;
        }
      }
      pointer.lastTx = pointer.tileX;
      pointer.lastTy = pointer.tileY;
      if (changed) scheduleWorldAutoSave();
    } else if (pointer.action === 'erase') {
      const pts = getWorldLineTiles(pointer.lastTx, pointer.lastTy, pointer.tileX, pointer.tileY);
      let changed = false;
      for (const [tx, ty] of pts) {
        if (eraseAndRetileAt(tx, ty, true)) changed = true;
      }
      pointer.lastTx = pointer.tileX;
      pointer.lastTy = pointer.tileY;
      if (changed) scheduleWorldAutoSave();
    }
  });
  worldCanvas.addEventListener('pointerup', finishWorldPointer);
  worldCanvas.addEventListener('pointercancel', finishWorldPointer);
  worldCanvas.addEventListener('pointerleave', () => {
    pointer.inWorld = false;
    pointer.hoverMediaBadge = false;
    pointer.hoverPeer = false;
    pointer.hoverPeerId = null;
    worldStage.classList.remove('play-media-ready', 'play-peer-ready');
  });
}

export function initGlobalInputEvents() {
  /* =========================================================================
     GLOBAL KEYBOARD CONTROLS
     ========================================================================= */
  window.addEventListener('keydown', e => {
    if (sessionLockOverlay.classList.contains('open')) return;
    if (loadingScreen && loadingScreen.classList.contains('open')) return;
    if (welcomeOverlay && welcomeOverlay.classList.contains('open')) return;
    SFX.unlock();
    pointer.shiftKey = Boolean(e.shiftKey);
    pointer.ctrlKey = Boolean(e.ctrlKey || e.metaKey);
    pointer.altKey = Boolean(e.altKey);

    const tag = document.activeElement && document.activeElement.tagName;
    const inpType = tag === 'INPUT' ? (document.activeElement.type || '').toLowerCase() : '';
    const isTextEdit = tag === 'TEXTAREA' || (tag === 'INPUT' && inpType !== 'checkbox' && inpType !== 'radio' && inpType !== 'range' && inpType !== 'button');
    const inTextField = isTextEdit || tag === 'SELECT';

    // Handle Media Watch modal (Esc keeps audio streaming cleanly in background)
    if (mediaWatchModal && mediaWatchModal.classList.contains('open')) {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeMediaWatchModal();
      }
      return;
    }

    // Handle Viewable Inspection modal first
    if (viewableModal.classList.contains('open')) {
      if (e.key === 'Escape' || e.code === 'Space') {
        e.preventDefault();
        closeViewable();
      }
      return;
    }

    // Handle Type Picker modal before Editor shortcuts
    if (typePickerModal.classList.contains('open')) {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeTypePicker();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyF') {
        e.preventDefault();
        tpSearchInput.focus();
        tpSearchInput.select();
        return;
      }
      return;
    }

    // Intercept Ctrl+S / Cmd+S inside any Create Editor sub-studio so it saves cleanly instead of browser Save Page
    const activeSubStudio =
      (sceneryModal && sceneryModal.classList.contains('open')) ? 'scenery'
      : isDynamicStudioOpen() ? 'dynamic'
      : isInteractingStudioOpen() ? 'interacting'
      : isSoundStudioOpen() ? 'sound'
      : isInstrumentStudioOpen() ? 'instrument'
      : isMusicStudioOpen() ? 'music'
      : isTextStudioOpen() ? 'text'
      : null;
    if (activeSubStudio && (e.ctrlKey || e.metaKey) && !e.altKey && e.code === 'KeyS') {
      e.preventDefault();
      if (isCustomSelectOpen()) closeOpenCustomSelect(true);
      if (!e.repeat) {
        if (activeSubStudio === 'scenery') closeSceneryModal(true);
        else if (activeSubStudio === 'dynamic') closeDynamicStudio(true);
        else if (activeSubStudio === 'interacting') closeInteractingStudio(true);
        else if (activeSubStudio === 'sound') closeSoundStudio(true);
        else if (activeSubStudio === 'instrument') closeInstrumentStudio(true);
        else if (activeSubStudio === 'music') closeMusicStudio(true);
        else if (activeSubStudio === 'text') closeTextStudio(true);
        if (editorModal.classList.contains('open')) {
          saveCurrentSprite(Boolean(e.shiftKey && editor.editingId));
        }
      }
      return;
    }

    // Handle Pop-Out Farback Studio, Tileset Studio, Dynamic Studio & Text Writer before Sprite Editor shortcuts
    if (sceneryModal && sceneryModal.classList.contains('open')) {
      handleSceneryKeydown(e, inTextField);
      return;
    }

    if (handleTilesetStudioKeydown(e)) return;

    if (isDynamicStudioOpen()) {
      if (isCustomSelectOpen()) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (closeOpenCustomSelect(true)) return;
        closeDynamicStudio();
      }
      return;
    }

    if (isInteractingStudioOpen()) {
      if (isCustomSelectOpen()) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (closeOpenCustomSelect(true)) return;
        closeInteractingStudio();
        return;
      }
      handleInteractingStudioKeydown(e, inTextField);
      return;
    }

    if (isSoundStudioOpen()) {
      if (isCustomSelectOpen()) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (closeOpenCustomSelect(true)) return;
        closeSoundStudio();
        return;
      }
      if (!inTextField) handleSoundStudioKeydown(e);
      return;
    }

    if (isInstrumentStudioOpen()) {
      if (isCustomSelectOpen()) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (closeOpenCustomSelect(true)) return;
        closeInstrumentStudio();
        return;
      }
      if (!inTextField) handleInstrumentStudioKeydown(e);
      return;
    }

    if (isMusicStudioOpen()) {
      if (isCustomSelectOpen()) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        const musMoreMenu = document.getElementById('musMoreMenu');
        if (musMoreMenu && musMoreMenu.open) { musMoreMenu.open = false; return; }
        if (closeOpenCustomSelect(true)) return;
        closeMusicStudio();
        return;
      }
      if (!inTextField) handleMusicStudioKeydown(e);
      return;
    }

    if (isTextStudioOpen()) {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeTextStudio();
      }
      return;
    }

    // Handle Sprite Editor shortcuts
    if (editorModal.classList.contains('open')) {
      // Allow Ctrl+S / Cmd+S anywhere inside Create Editor (even in name/text inputs) to save creation instead of browser Save Page
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.code === 'KeyS') {
        e.preventDefault();
        if (isCustomSelectOpen()) closeOpenCustomSelect(true);
        if (!e.repeat) {
          saveCurrentSprite(Boolean(e.shiftKey && editor.editingId));
        }
        return;
      }
      if (isCustomSelectOpen()) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        const edExportMenu = document.getElementById('edExportMenu');
        if (edExportMenu && edExportMenu.open) { edExportMenu.open = false; return; }
        if (closeOpenCustomSelect(true)) return;
        if (isEditorFxOpen()) {
          cancelEditorFx(false);
        } else if (editor.floating && isFloatingTransformed(editor.floating)) {
          cancelFloatingSelection(true);
        } else if (editorHasSelection()) {
          clearEditorSelection(true, true);
        } else {
          closeEditor(false);
        }
        return;
      }
      if (!inTextField && e.key === 'Enter' && isEditorFxOpen()) {
        e.preventDefault();
        applyEditorFx();
        return;
      }
      if (!inTextField && e.key === 'Enter' && editor.floating) {
        e.preventDefault();
        commitFloatingSelection(true);
        refreshEditorAll();
        setEditorMsg('APPLIED TRANSFORM');
        return;
      }
      // Allow Ctrl+V even when a select/checkbox/button inside the editor has focus
      if (!isTextEdit && (e.ctrlKey || e.metaKey) && !e.altKey && e.code === 'KeyV') {
        const tokenBefore = editor.pasteToken;
        setTimeout(async () => {
          if (!editorModal.classList.contains('open') || editor.pasteToken !== tokenBefore) return;
          const res = await readSystemClipboardIntoEditor(true);
          if (res.handled) {
            if (res.source === 'internal') pasteEditorClipboard();
          } else if (editor.clipboard) {
            pasteEditorClipboard();
          } else {
            setEditorMsg('NOTHING TO PASTE');
            SFX.playError();
          }
        }, 55);
        return;
      }
      if (!inTextField) {
        if (e.key === 'Shift' || e.key === 'Alt' || e.key === 'Control' || e.key === 'Meta') {
          if (e.key === 'Alt') e.preventDefault();
          editor.modShift = e.shiftKey;
          editor.modAlt = e.altKey;
          editor.modCtrl = e.ctrlKey || e.metaKey;
          syncEditorModifierUI();
          if (
            e.key === 'Shift' &&
            editor.drawing &&
            (editor.activeStrokeTool === 'line' || editor.activeStrokeTool === 'rect' || editor.activeStrokeTool === 'circle') &&
            editor.hoverX !== null &&
            editor.hoverY !== null
          ) {
            applyEditorStroke(editor.hoverX, editor.hoverY, false);
          }
        }
        if (e.key === 'Delete' || (e.key === 'Backspace' && editorHasSelection())) {
          e.preventDefault();
          if (!e.repeat) {
            if (editorHasSelection()) {
              if (isEditorFxOpen()) cancelEditorFx(true);
              deleteSelectedPixels();
            } else {
              clearEditorCanvas();
            }
          }
          return;
        }
        if ((e.ctrlKey || e.metaKey) && !e.altKey) {
          if (e.code === 'KeyC') {
            e.preventDefault();
            const stamp = copyEditorSelection(false);
            if (stamp) writeStampToSystemClipboard(stamp);
            return;
          }
          if (e.code === 'KeyX') {
            e.preventDefault();
            const stamp = copyEditorSelection(true);
            if (stamp) writeStampToSystemClipboard(stamp);
            return;
          }
          const nudgeStep = e.shiftKey ? 4 : 1;
          if (e.key === 'ArrowLeft') { e.preventDefault(); nudgeEditorFrame(-nudgeStep, 0); return; }
          if (e.key === 'ArrowRight') { e.preventDefault(); nudgeEditorFrame(nudgeStep, 0); return; }
          if (e.key === 'ArrowUp') { e.preventDefault(); nudgeEditorFrame(0, -nudgeStep); return; }
          if (e.key === 'ArrowDown') { e.preventDefault(); nudgeEditorFrame(0, nudgeStep); return; }
          if (e.code === 'KeyD') { e.preventDefault(); clearEditorSelection(true, true); return; }
          if (e.code === 'KeyA') { e.preventDefault(); selectAllEditorPixels(); return; }
          if (e.code === 'KeyT') { e.preventDefault(); beginFreeTransform(); return; }
          if (e.code === 'KeyU') { e.preventDefault(); openEditorFx('hsl'); return; }
        }
        if ((e.ctrlKey || e.metaKey) && e.altKey && e.code === 'KeyT') {
          e.preventDefault();
          beginFreeTransform();
          return;
        }
        if (!e.ctrlKey && !e.metaKey && !e.altKey && editorHasSelection()) {
          const step = e.shiftKey ? 4 : 1;
          if (e.key === 'ArrowLeft') { e.preventDefault(); nudgeEditorFrame(-step, 0); return; }
          if (e.key === 'ArrowRight') { e.preventDefault(); nudgeEditorFrame(step, 0); return; }
          if (e.key === 'ArrowUp') { e.preventDefault(); nudgeEditorFrame(0, -step); return; }
          if (e.key === 'ArrowDown') { e.preventDefault(); nudgeEditorFrame(0, step); return; }
        }
        if (!e.ctrlKey && !e.metaKey && !e.altKey && e.shiftKey) {
          if (e.code === 'KeyO') { e.preventDefault(); openEditorFx('outline'); return; }
          if (e.code === 'KeyR') { e.preventDefault(); openEditorFx('replace'); return; }
          if (e.code === 'KeyT') { e.preventDefault(); beginFreeTransform(); return; }
        }
        if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
          e.preventDefault();
          if (e.shiftKey) doRedo(); else doUndo();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') {
          e.preventDefault();
          doRedo();
          return;
        }
        if (!e.ctrlKey && !e.metaKey && !e.altKey) {
          if (e.code === 'Space') {
            e.preventDefault();
            if (!editor.spacePan) {
              editor.spacePan = true;
              editorStageScroll.classList.add('pan-ready');
            }
          } else if (e.key === '[') {
            e.preventDefault();
            setEditorBrushSize(editor.brushSize - 1, true);
          } else if (e.key === ']') {
            e.preventDefault();
            setEditorBrushSize(editor.brushSize + 1, true);
          } else if (e.key === '+' || e.key === '=' || e.code === 'NumpadAdd') {
            e.preventDefault();
            setEditorZoom(editor.zoom + (editor.zoom >= 24 ? 2 : 1));
          } else if (e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract') {
            e.preventDefault();
            setEditorZoom(editor.zoom - (editor.zoom >= 24 ? 2 : 1));
          } else if (e.key === '0' || e.code === 'Numpad0') {
            e.preventDefault();
            fitEditorZoom();
          } else if (e.code === 'KeyS') setEditorTool('marquee');
          else if (e.code === 'KeyQ') setEditorTool('lasso');
          else if (e.code === 'KeyW') setEditorTool('wand');
          else if (e.code === 'KeyV') setEditorTool('move');
          else if (e.code === 'KeyB') setEditorTool('pencil');
          else if (e.code === 'KeyE') setEditorTool('eraser');
          else if (e.code === 'KeyG') setEditorTool('fill');
          else if (e.code === 'KeyI') setEditorTool('eyedropper');
          else if (e.code === 'KeyL') setEditorTool('line');
          else if (e.code === 'KeyR') setEditorTool('rect');
          else if (e.code === 'KeyO') setEditorTool('circle');
          else if (e.code === 'KeyT') {
            e.preventDefault();
            beginFreeTransform();
          } else if (e.code === 'KeyM') {
            toggleSymmetryEnabled();
          }
        }
      }
      return;
    }

    if (creditsModal && creditsModal.classList.contains('open')) {
      if (e.key === 'Escape') {
        e.preventDefault();
        creditsModal.classList.remove('open');
      }
      return;
    }

    if (holderModal && holderModal.classList.contains('open')) {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeHolderModal();
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepHolderModalPage(-1);
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepHolderModalPage(1);
        return;
      }
      return;
    }

    if (worldMapModal && worldMapModal.classList.contains('open')) {
      if (isCustomSelectOpen()) return;
      if (e.key === 'Escape' || (e.code === 'KeyM' && !e.ctrlKey && !e.metaKey && !e.altKey && !inTextField)) {
        e.preventDefault();
        if (closeOpenCustomSelect(true)) return;
        closeWorldMap();
        return;
      }
      return;
    }

    if (profileModal && profileModal.classList.contains('open') && !profileModal.classList.contains('is-popout')) {
      if (e.key === 'Escape') {
        e.preventDefault();
        closePlayerProfile();
        return;
      }
      return;
    }

    if (discoverModal && discoverModal.classList.contains('open')) {
      if (isCustomSelectOpen()) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (closeOpenCustomSelect(true)) return;
        handleDiscoverEscape();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyF' && discoverSearchInput) {
        e.preventDefault();
        discoverSearchInput.focus();
        discoverSearchInput.select();
        return;
      }
      return;
    }

    if (worldsModal.classList.contains('open')) {
      if (isCustomSelectOpen()) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (closeOpenCustomSelect(true)) return;
        closeWorldsModal();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyF' && worldSearchInput) {
        e.preventDefault();
        worldSearchInput.focus();
        worldSearchInput.select();
        return;
      }
      return;
    }

    if (inTextField) return;

    // Live in-world playable Instrument Piano Dock takes priority in PLAY mode
    if (state.mode === 'PLAY' && isInstrumentDockOpen()) {
      if (handleInstrumentDockKeydown(e)) return;
    }

    // Live Alt-eyedropper & Ctrl-erase cursor feedback in PLAY and BUILD viewports
    if (e.key === 'Alt' && !pointer.action) {
      e.preventDefault();
      worldStage.classList.add('eyedrop-ready');
      return;
    }
    if ((e.key === 'Control' || e.key === 'Meta') && !pointer.action) {
      worldStage.classList.add('ctrl-erase-ready');
    }

    // World Undo / Redo (Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z) — works for both BUILD & live PLAY placements
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      const kLow = typeof e.key === 'string' ? e.key.toLowerCase() : '';
      if (e.code === 'KeyZ' || kLow === 'z') {
        e.preventDefault();
        if (e.shiftKey) redoWorldEdit(); else undoWorldEdit();
        return;
      }
      if (e.code === 'KeyY' || kLow === 'y') {
        e.preventDefault();
        redoWorldEdit();
        return;
      }
    }

    // TAB toggles full-screen UI hide/show (ignore key auto-repeat while held)
    if (e.key === 'Tab') {
      e.preventDefault();
      if (!e.repeat) toggleMenusHidden();
      return;
    }

    // Escape closes chat, motion bar, topbar popovers, cancels an active BUILD brush drag, closes dialogue, or deselects the held block
    if (e.key === 'Escape') {
      if (e.repeat) return;
      if (closeChatBar(true)) {
        e.preventDefault();
        return;
      }
      if (closeInstrumentDock(false)) {
        e.preventDefault();
        return;
      }
      if (isMotionPickerOpen()) {
        e.preventDefault();
        closeMotionPicker();
        return;
      }
      if (closeMotionBar()) {
        e.preventDefault();
        return;
      }
      if (isWorldProfilePopoutOpen()) {
        e.preventDefault();
        closePlayerProfile();
        return;
      }
      if (state.mode === 'PLAY' && state.activeMotionId && stopActiveMotion(true)) {
        e.preventDefault();
        return;
      }
      if (closeTopbarPopovers()) {
        e.preventDefault();
        return;
      }
      if (dialogueBox.classList.contains('show')) {
        e.preventDefault();
        hideDialogue();
        return;
      }
      if (pointer.action === 'rect' || pointer.action === 'line' || pointer.action === 'eraseBox' || pointer.action === 'captureBox') {
        e.preventDefault();
        worldHistory.activeBatch = null;
        pointer.action = null;
        updateCoordReadout();
        return;
      }
      if (state.mode === 'BUILD' && state.buildTool === 'CAPTURE') {
        e.preventDefault();
        setBuildTool('STAMP');
        return;
      }
      if (state.mode === 'BUILD' && state.buildTool === 'WIRE') {
        e.preventDefault();
        if (pointer.wireStartKey || pointer.wirePickKey) {
          pointer.wireStartKey = null;
          pointer.wirePickKey = null;
          pointer.action = null;
        } else {
          setBuildTool('STAMP');
        }
        return;
      }
      if (state.selectedStructureId) {
        e.preventDefault();
        state.selectedStructureId = null;
        state.structureFlipX = false;
        syncWorldToolCursorClass();
        SFX.playDeselect();
        renderSidebar();
        return;
      }
      if (state.selectedTilesetId && state.selectedTilesetSlot === -1) {
        e.preventDefault();
        deselectHeldTileset(true);
        return;
      }
      if (state.selectedSpriteId) {
        e.preventDefault();
        deselectHeldBlock(true);
        return;
      }
      if (state.mode === 'PLAY' && state.equippedHoldableId) {
        e.preventDefault();
        unequipHeldItem();
        return;
      }
    }

    // Mode toggle (B)
    if (e.code === 'KeyB' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      if (!e.repeat) setMode(state.mode === 'PLAY' ? 'BUILD' : 'PLAY');
      return;
    }

    // Interactive World Map & Click-to-Teleport (M)
    if (e.code === 'KeyM' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      if (!e.repeat) toggleWorldMap();
      return;
    }

    // Quick respawn (R) in PLAY mode (single press + cooldown so holding never spams or glitches the world)
    if (e.code === 'KeyR' && !e.ctrlKey && !e.metaKey && !e.altKey && state.mode === 'PLAY') {
      e.preventDefault();
      if (!e.repeat && (state.uiTime - lastManualRespawnUiTime) >= 1.0) {
        lastManualRespawnUiTime = state.uiTime;
        respawnPlayer(true, true);
      }
      return;
    }

    // Laptop-friendly keyboard rotate/flip for held block or saved structure (R in BUILD, or X in PLAY/BUILD)
    if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat && (state.selectedSpriteId || state.selectedStructureId)) {
      if ((e.code === 'KeyR' && state.mode === 'BUILD') || e.code === 'KeyX') {
        e.preventDefault();
        if (state.selectedStructureId) {
          state.structureFlipX = !state.structureFlipX;
          SFX.playRotate(true);
        } else {
          rotateHeldBrush();
        }
        return;
      }
    }

    // Laptop-friendly keyboard camera zoom (+/- to zoom, 0 to reset to 3x)
    if (!e.ctrlKey && !e.metaKey && !e.altKey) {
      if (e.key === '+' || e.key === '=' || e.code === 'NumpadAdd') {
        e.preventDefault();
        camera.targetZoom = clamp(camera.targetZoom * 1.18, 1.0, 5.0);
        notifyPixoEvent('zoom');
        savePrefsNow();
        return;
      }
      if (e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract') {
        e.preventDefault();
        camera.targetZoom = clamp(camera.targetZoom / 1.18, 1.0, 5.0);
        notifyPixoEvent('zoom');
        savePrefsNow();
        return;
      }
      if (e.key === '0' || e.code === 'Numpad0') {
        e.preventDefault();
        camera.targetZoom = 3.0;
        notifyPixoEvent('zoom');
        savePrefsNow();
        return;
      }
    }

    // Quick BUILD brush shortcuts (1-7 in BUILD mode) or PLAY Pocket Hotbar shortcuts (1-9 in PLAY mode)
    if (state.mode === 'BUILD') {
      if (e.key === '1') { setBuildTool('STAMP'); return; }
      if (e.key === '2') { setBuildTool('RECT'); return; }
      if (e.key === '3') { setBuildTool('LINE'); return; }
      if (e.key === '4') { setBuildTool('ERASE'); return; }
      if (e.key === '5') { setBuildTool('SPAWN'); return; }
      if (e.key === '6') { setBuildTool(state.buildTool === 'WIRE' ? 'STAMP' : 'WIRE'); return; }
      if (e.key === '7') { setBuildTool('LINK'); return; }
      if (e.key === '8') { setBuildTool('CAPTURE'); return; }
    } else if (state.mode === 'PLAY' && !e.ctrlKey && !e.metaKey && !e.altKey && !state.motionBarOpen && !state.chatOpen) {
      if (e.key >= '1' && e.key <= '9') {
        if (activatePocketSlot(parseInt(e.key, 10) - 1)) {
          e.preventDefault();
          return;
        }
      }
    }

    // Freeze / unfreeze grabbed or hovered PHYSICS block with F in PLAY mode (People Playground style!)
    if (e.code === 'KeyF' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && state.mode === 'PLAY') {
      const targetKey = (runtime.grabbedDyn && runtime.grabbedDyn.key) || runtime.hoverDynKey;
      if (targetKey) {
        const dyn = runtime.dynamics.get(targetKey);
        if (dyn && !dyn.exploded) {
          e.preventDefault();
          dyn.frozen = !dyn.frozen;
          if (dyn.frozen) { dyn.vx = 0; dyn.vy = 0; dyn.omega = 0; }
          SFX.playFreeze(dyn.frozen);
          return;
        }
      }
    }

    // In-World Speech Bar (Enter or T in PLAY mode) & Holdable Stow (Q)
    if (state.mode === 'PLAY' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (state.motionBarOpen) {
        const kLow = typeof e.key === 'string' ? e.key.toLowerCase() : '';
        if (e.code === 'ArrowLeft' || e.code === 'KeyA' || e.key === 'ArrowLeft' || kLow === 'a') {
          e.preventDefault();
          navigateMotionBar(-1);
          return;
        }
        if (e.code === 'ArrowRight' || e.code === 'KeyD' || e.key === 'ArrowRight' || kLow === 'd') {
          e.preventDefault();
          navigateMotionBar(1);
          return;
        }
        if (e.code === 'ArrowUp' || e.code === 'KeyW' || e.key === 'ArrowUp' || kLow === 'w') {
          e.preventDefault();
          closeMotionBar();
          return;
        }
        if (e.code === 'Space' || e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          if (!e.repeat) triggerSelectedMotionSlot();
          return;
        }
        if (e.key >= '1' && e.key <= '9') {
          e.preventDefault();
          if (!e.repeat) triggerSelectedMotionSlot(parseInt(e.key, 10) - 1);
          return;
        }
        if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          if (!e.repeat) removeSelectedMotionSlot();
          return;
        }
        if (e.code === 'KeyS' || e.code === 'ArrowDown' || e.key === 'ArrowDown' || kLow === 's') {
          e.preventDefault();
          if (!e.repeat) closeMotionBar();
          return;
        }
      }

      if ((e.key === 'Enter' || e.code === 'KeyT') && !e.repeat && !player.dead) {
        e.preventDefault();
        closeMotionBar(true);
        openChatBar();
        return;
      }

      if (e.code === 'KeyQ' && !e.repeat) {
        if (state.selectedStructureId) {
          e.preventDefault();
          state.selectedStructureId = null;
          state.structureFlipX = false;
          syncWorldToolCursorClass();
          SFX.playDeselect();
          renderSidebar();
          return;
        }
        if (state.selectedTilesetId && state.selectedTilesetSlot === -1) {
          e.preventDefault();
          deselectHeldTileset(true);
          return;
        }
        if (state.selectedSpriteId) {
          e.preventDefault();
          deselectHeldBlock(true);
          return;
        }
        if (!player.dead && state.equippedHoldableId) {
          e.preventDefault();
          unequipHeldItem();
          return;
        }
      }
    }

    if (state.mode === 'BUILD' && e.code === 'KeyQ' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (state.selectedStructureId) {
        e.preventDefault();
        state.selectedStructureId = null;
        state.structureFlipX = false;
        syncWorldToolCursorClass();
        SFX.playDeselect();
        renderSidebar();
        return;
      }
      if (state.selectedTilesetId && state.selectedTilesetSlot === -1) {
        e.preventDefault();
        deselectHeldTileset(true);
        return;
      }
      if (state.selectedSpriteId) {
        e.preventDefault();
        deselectHeldBlock(true);
        return;
      }
    }

    // Movement & Interact controls (PLAY character / BUILD camera)
    if (!e.ctrlKey && !e.metaKey && !e.altKey) {
      if (e.key === 'Shift' || e.shiftKey) {
        if (state.mode === 'PLAY') keys.run = true;
      }
      if (e.code === 'KeyA' || e.code === 'ArrowLeft') {
        if (e.code === 'ArrowLeft') e.preventDefault();
        keys.left = true;
      } else if (e.code === 'KeyD' || e.code === 'ArrowRight') {
        if (e.code === 'ArrowRight') e.preventDefault();
        keys.right = true;
      } else if (e.code === 'KeyW' || e.code === 'ArrowUp') {
        e.preventDefault();
        if (!keys.up && state.mode === 'PLAY') {
          player.jumpBufTimer = PHYS.jumpBufMax;
        }
        keys.up = true;
      } else if (e.code === 'KeyS' || e.code === 'ArrowDown') {
        e.preventDefault();
        // Press Down/S on solid ground in PLAY mode to open the per-Body Motion Bar
        // (unless diving, climbing, flying, swinging, dropping through a one-way ledge, or sitting on furniture)
        if (state.mode === 'PLAY' && !e.repeat && !keys.down && !player.dead && player.grounded) {
          if (!player.inLiquid && !player.climbing && !player.onWalkableBack && !(runtime.mount && runtime.mount.subType === 'FLYING') && !runtime.swingLine && !runtime.seated) {
            const world = getActiveWorld();
            const pLeft = Math.floor((player.x + 2) / TILE);
            const pRight = Math.floor((player.x + player.w - 3) / TILE);
            const footTy = Math.floor((player.y + player.h + 1) / TILE);
            const standingOneWay = isOneWaySupportAt(world, pLeft, footTy) || isOneWaySupportAt(world, pRight, footTy);
            const standingSolid = isFullSolidAt(world, pLeft, footTy) || isFullSolidAt(world, pRight, footTy);
            const onOneWayOnly = standingOneWay && !standingSolid;
            if (!onOneWayOnly && !findNearbySeat(world)) {
              openMotionBar();
              return;
            }
          }
        }
        keys.down = true;
      } else if (e.code === 'Space') {
        e.preventDefault();
        if (!keys.space) {
          keys.space = true;
          if (state.mode === 'PLAY') {
            if (!player.dead) interactNearby();
          } else {
            worldStage.classList.add('pan-ready');
          }
        }
      }
    }
  });

  window.addEventListener('keyup', e => {
    pointer.shiftKey = Boolean(e.shiftKey);
    pointer.ctrlKey = Boolean(e.ctrlKey || e.metaKey);
    pointer.altKey = Boolean(e.altKey);
    if (e.key === 'Shift' || !e.shiftKey) keys.run = false;
    if (handleSceneryKeyup(e)) return;
    if (handleInstrumentStudioKeyup(e)) return;
    if (handleInstrumentDockKeyup(e)) return;
    if (editorModal.classList.contains('open')) {
      if (e.code === 'Space') {
        editor.spacePan = false;
        editorStageScroll.classList.remove('pan-ready');
      }
      if (e.key === 'Shift' || e.key === 'Alt' || e.key === 'Control' || e.key === 'Meta') {
        editor.modShift = e.shiftKey;
        editor.modAlt = e.altKey;
        editor.modCtrl = e.ctrlKey || e.metaKey;
        syncEditorModifierUI();
        if (
          e.key === 'Shift' &&
          editor.drawing &&
          (editor.activeStrokeTool === 'line' || editor.activeStrokeTool === 'rect' || editor.activeStrokeTool === 'circle') &&
          editor.hoverX !== null &&
          editor.hoverY !== null
        ) {
          applyEditorStroke(editor.hoverX, editor.hoverY, false);
        }
      }
    }
    if (e.key === 'Alt') {
      worldStage.classList.remove('eyedrop-ready');
    }
    if (e.key === 'Control' || e.key === 'Meta' || !pointer.ctrlKey) {
      worldStage.classList.remove('ctrl-erase-ready');
    }
    if (e.code === 'KeyA' || e.code === 'ArrowLeft') keys.left = false;
    else if (e.code === 'KeyD' || e.code === 'ArrowRight') keys.right = false;
    else if (e.code === 'KeyW' || e.code === 'ArrowUp') keys.up = false;
    else if (e.code === 'KeyS' || e.code === 'ArrowDown') keys.down = false;
    else if (e.code === 'Space') {
      keys.space = false;
      worldStage.classList.remove('pan-ready');
    }
  });

  window.addEventListener('focus', () => {
    state.windowUnfocused = false;
  });

  document.addEventListener('visibilitychange', () => {
    state.windowUnfocused = document.hidden;
    if (document.hidden) {
      if (sessionGuard.isOwner()) {
        flushEditorDraftNow(false);
        sessionGuard.touchHeartbeat();
      }
    } else {
      sessionGuard.onVisibilityResume();
    }
  });

  window.addEventListener('storage', e => {
    sessionGuard.handleStorageEvent(e);
    if (e.key === KEY_EDITOR_DRAFT) renderDraftBar();
  });

  window.addEventListener('blur', () => {
    state.windowUnfocused = true;
    editor.clipboardPreferInternal = false;
    keys.left = keys.right = keys.up = keys.down = keys.space = keys.run = false;
    pointer.shiftKey = false;
    pointer.ctrlKey = false;
    clearInstrumentStudioShift();
    clearInstrumentDockShift();
    worldStage.classList.remove('pan-ready', 'panning', 'eyedrop-ready', 'ctrl-erase-ready', 'erasing');
    pointer.action = null;
    if (editorModal.classList.contains('open')) {
      editor.modShift = false;
      editor.modAlt = false;
      editor.modCtrl = false;
      editor.spacePan = false;
      editor.panning = false;
      editorStageScroll.classList.remove('panning', 'pan-ready');
      syncEditorModifierUI();
    }
  });
}
