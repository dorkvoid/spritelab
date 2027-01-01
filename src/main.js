import { SFX } from './audio.js';
import { FIXED_DT, isDynamicThingSubType, isEmergingHarmSubType, isMovingHarmSubType, MAX_FRAME_DT, PHYS, TILE } from './constants.js';
import {
  appRoot,
  discoverModal,
  edBrushHud,
  editorModal,
  isAnyModalOpen,
  loadingScreen,
  mediaWatchModal,
  sceneryModal,
  sessionLockOverlay,
  tilesetModal,
  welcomeOverlay,
  worldCanvas,
  worldMapModal,
  worldsModal,
  worldStage
} from './dom.js';
import { editorHasDraftableContent, flushEditorDraftNow, renderDraftBar } from './editor/draft.js';
import { isDynamicStudioOpen, renderDynamicStudioPreview } from './editor/dynamicUI.js';
import { isInteractingStudioOpen, renderInteractingStudioPreview } from './editor/interactingUI.js';
import { isSoundStudioOpen, renderSoundStudioPreview } from './editor/soundUI.js';
import { drawEditorCanvas, renderEditorPreview } from './editor/render.js';
import { editorHasSelection } from './editor/selection.js';
import { editor, getEditorActiveFps, isBodyRigMode, isLightGlowMode } from './editor/state.js';
import { initEditorStaticUI } from './editor/ui.js';
import { envSys } from './environment.js';
import { onWorldEvent } from './events.js';
import { updateWorldFX } from './fx.js';
import { preloadHubItemImages } from './hubworld.js';
import { initInteractingRuntime } from './interactingRuntime.js';
import { evaluateWireNetwork, loadWorldPlayerPos, stepPhysics } from './physics.js';
import { renderWorld, triggerPlayerTransition } from './renderer.js';
import { camera, getActiveWorld, player, pointer, runtime, state, viewport } from './state.js';
import { loadAllFromStorageAsync, savePrefsNow, saveWorldsNow, sessionGuard } from './storage.js';
import { initGlobalInputEvents, initWorldPointerEvents, refreshWorldHoverState } from './ui/input.js';
import { hideLoadingScreen, setLoadingProgress, yieldFrame } from './ui/loading.js';
import { initPixoUI } from './ui/pixo.js';
import { initChatUI } from './ui/chat.js';
import { initInstrumentPlayUI } from './ui/instrumentPlay.js';
import { initMotionBarUI } from './ui/motionBar.js';
import { initSceneryUI, tickSceneryStudioPreview } from './ui/scenery.js';
import { initTilesetStudioUI } from './ui/tilesetStudio.js';
import { initSidebarUI, renderSidebar, updateDockThumbAnimations } from './ui/sidebar.js';
import {
  initAudioUI,
  initTopbarUI,
  setBuildTool,
  setMode,
  updateAudioUI,
  updateTopUI
} from './ui/topbar.js';
import { initWorldsUI } from './ui/worlds.js';
import { initWorldMapUI, tickWorldMap } from './ui/worldMap.js';
import { initHolderModalUI } from './ui/holderModal.js';
import { initPocketBarUI } from './ui/pocketBar.js';
import { initCloudSync, tickCloudHangout } from './cloud.js';
import { initCloudUI } from './ui/cloudUI.js';
import { initDiscoverUI, tickDiscoverAnimations } from './ui/discoverUI.js';
import { initProfileUI, tickProfileAnimations, updateProfilePopoutPosition } from './ui/profileModal.js';
import { initInvitePingsUI } from './ui/invitePings.js';
import { initWelcomeUI, openFirstTimeStartScreen } from './ui/welcome.js';
import { clamp } from './utils.js';
import { updateCamera, updateDialoguePosition, updateViewableAnimation } from './world.js';

let lastFrameTime = performance.now();
let accumulator = 0;
let worldBackdropDirty = true;
let wasStudioModalOpen = false;
let mainLoopStarted = false;

/* =========================================================================
   CANVAS RESIZE & MAIN 60 HZ FIXED-TIMESTEP LOOP
   ========================================================================= */
function resizeWorldCanvas() {
  const rect = worldStage.getBoundingClientRect();
  viewport.stageLeft = rect.left;
  viewport.stageTop = rect.top;
  viewport.width = Math.max(1, Math.floor(rect.width));
  viewport.height = Math.max(1, Math.floor(rect.height));
  const rawDpr = window.devicePixelRatio || 1;
  const maxDpr = (viewport.width * viewport.height >= 1200000) ? 1.5 : 2;
  viewport.dpr = Math.min(rawDpr, maxDpr);
  const rootStyle = getComputedStyle(document.documentElement);
  const sw = parseFloat(rootStyle.getPropertyValue('--sidebar-w'));
  const th = parseFloat(rootStyle.getPropertyValue('--topbar-h'));
  viewport.sidebarW = Number.isFinite(sw) && sw > 0 ? Math.round(sw) : 312;
  viewport.topbarH = Number.isFinite(th) && th > 0 ? Math.round(th) : 42;
  const fullCanvas = state.menusHidden || appRoot.classList.contains('canvas-full');
  const canvasCssW = fullCanvas ? viewport.width : Math.max(1, viewport.width - viewport.sidebarW);
  const nextW = Math.max(1, Math.floor(canvasCssW * viewport.dpr));
  const nextH = Math.max(1, Math.floor(viewport.height * viewport.dpr));
  if (worldCanvas.width !== nextW || worldCanvas.height !== nextH) {
    worldCanvas.width = nextW;
    worldCanvas.height = nextH;
    worldBackdropDirty = true;
    // Immediately repaint after a real backing-store resize so ResizeObserver never flashes a blank frame
    if (mainLoopStarted) {
      renderWorld(state.mode === 'PLAY' ? clamp(accumulator / FIXED_DT, 0, 1) : 1);
      worldBackdropDirty = false;
    }
  }
}

function mainLoop(now) {
  mainLoopStarted = true;
  const rawDt = (now - lastFrameTime) / 1000;
  lastFrameTime = now;
  // Skip rendering & simulation work while the browser tab is hidden to save CPU/GPU/battery
  if (document.hidden) {
    SFX.updateEnvironmentAudio(envSys.levels, envSys.windX, 0.016, 0);
    SFX.updateFallWind(0, 0, 0, 0.016, 0);
    requestAnimationFrame(mainLoop);
    return;
  }
  const frameDt = clamp(rawDt, 0, MAX_FRAME_DT);

  state.uiTime += frameDt;

  const modalOpen = isAnyModalOpen();
  // Physics & simulation ONLY advance in PLAY mode when no modal is open (supports Slow-Mo timeScale)
  if (state.mode === 'PLAY' && !modalOpen) {
    const tScale = clamp(Number(state.timeScale) || 1.0, 0.1, 2.0);
    accumulator += frameDt * tScale;
    while (accumulator >= FIXED_DT) {
      stepPhysics(FIXED_DT);
      accumulator -= FIXED_DT;
    }
  } else {
    accumulator = 0;
    // Live Blueprint Wire schematic preview: propagate test switches, timers & logic gates without moving physics
    if (state.mode === 'BUILD' && state.buildTool === 'WIRE' && !modalOpen) {
      evaluateWireNetwork(getActiveWorld(), frameDt, true);
    }
    // Keep cosmetic world FX (particles, ripples, rings, bounce squashes, shockwaves) animating & expiring smoothly in BUILD mode
    if (!modalOpen) {
      updateWorldFX(frameDt);
    }
  }

  const heavyModalOpen =
    Boolean(welcomeOverlay && welcomeOverlay.classList.contains('open')) ||
    Boolean(loadingScreen && loadingScreen.classList.contains('open')) ||
    Boolean(sessionLockOverlay && sessionLockOverlay.classList.contains('open')) ||
    editorModal.classList.contains('open') ||
    Boolean(sceneryModal && sceneryModal.classList.contains('open')) ||
    Boolean(tilesetModal && tilesetModal.classList.contains('open')) ||
    worldsModal.classList.contains('open') ||
    Boolean(discoverModal && discoverModal.classList.contains('open')) ||
    Boolean(worldMapModal && worldMapModal.classList.contains('open')) ||
    Boolean(mediaWatchModal && mediaWatchModal.classList.contains('open'));
  if (heavyModalOpen !== wasStudioModalOpen) {
    wasStudioModalOpen = heavyModalOpen;
    worldBackdropDirty = true;
  }
  if (!heavyModalOpen) {
    updateCamera(frameDt);
  }
  if (!modalOpen) {
    envSys.update(getActiveWorld(), frameDt);
  }
  const envAudioScale = modalOpen
    ? 0
    : (state.mode === 'PLAY' ? 1.0 : 0.55);
  SFX.updateEnvironmentAudio(envSys.levels, envSys.windX, frameDt, envAudioScale);
  const fallWindActive = !modalOpen && state.mode === 'PLAY' && (
    (!player.dead && !player.grounded && !player.onWalkableBack && !player.climbing && !player.inLiquid && !runtime.seated && !(runtime.mount && runtime.mount.subType === 'FLYING') && player.vy > 20) ||
    (player.dead && player.deathFallRagdoll && player.vy > 20)
  );
  if (fallWindActive) {
    const fallTiles = (player.fallDist || 0) / TILE;
    const distNorm = clamp((fallTiles - 4.5) / 15.5, 0, 1.05);
    const spdNorm = clamp((player.vy - 105) / (PHYS.maxFall - 105), 0, 1.35);
    const depth = Math.pow(Math.max(0, distNorm), 0.88) * clamp(spdNorm, 0, 1.15);
    SFX.updateFallWind(depth, spdNorm, player.vx, frameDt, 1.0);
  } else {
    SFX.updateFallWind(0, 0, 0, frameDt, 0);
  }
  // Skip redundant background world & dock re-renders while full-backdrop modals (Editor, Scenery, Worlds, Discover, World Map) are open
  if (!heavyModalOpen || worldBackdropDirty) {
    renderWorld(state.mode === 'PLAY' ? clamp(accumulator / FIXED_DT, 0, 1) : 1);
    worldBackdropDirty = false;
  }
  if (!heavyModalOpen) {
    if (pointer.inWorld && state.mode === 'PLAY' && !pointer.action) {
      refreshWorldHoverState();
    }
    updateDialoguePosition();
    updateViewableAnimation();
    updateDockThumbAnimations();
  }
  tickSceneryStudioPreview(frameDt);
  tickWorldMap();
  tickDiscoverAnimations();
  updateProfilePopoutPosition();
  tickProfileAnimations();
  tickCloudHangout(frameDt);
  // Auto-clear brief on-canvas brush size indicator after timeout
  if (editorModal.classList.contains('open') && editor.brushPreviewUntil > 0 && state.uiTime >= editor.brushPreviewUntil) {
    editor.brushPreviewUntil = 0;
    if (edBrushHud) edBrushHud.classList.remove('show');
    drawEditorCanvas();
  }

  // Animate Create Editor selection marching ants
  if (editorModal.classList.contains('open') && editorHasSelection()) {
    editor.marchingAcc += frameDt;
    if (editor.marchingAcc >= 0.08) {
      editor.marchingAcc = 0;
      drawEditorCanvas();
    }
  }

  // Animate Sprite Editor preview when playing (using per-state FPS on Body rigs & live Light/Env FX)
  if (isDynamicStudioOpen()) {
    renderDynamicStudioPreview();
  }
  if (isInteractingStudioOpen()) {
    renderInteractingStudioPreview();
  }
  if (isSoundStudioOpen()) {
    renderSoundStudioPreview();
  }
  if (editorModal.classList.contains('open') && editor.playing) {
    if (editor.type === 'LIGHT') {
      const liveLight = isLightGlowMode() || (editor.subType === 'LIGHT' && editor.lightOpts.pulsating);
      if (liveLight) renderEditorPreview();
    } else if (editor.type === 'DYNAMIC') {
      renderEditorPreview();
    } else if (editor.type === 'ENVIRONMENT' || editor.type === 'FARBACK') {
      renderEditorPreview();
    } else if (editor.type === 'THING' && isDynamicThingSubType(editor.subType)) {
      renderEditorPreview();
    } else if (editor.type === 'CHANGING' && (editor.subType === 'SPARKLING' || editor.subType === 'LIVELY THING') && editor.frames.length > 1) {
      renderEditorPreview();
    } else if (editor.type === 'HARMFUL' && (isEmergingHarmSubType(editor.subType) || isMovingHarmSubType(editor.subType))) {
      renderEditorPreview();
    } else if (editor.type === 'BIG_THING') {
      const hasBigFx = editor.bigOpts && editor.bigOpts.fx && editor.bigOpts.fx !== 'NONE';
      if (editor.subType === 'TRANSFORMING' && editor.frames.length > 1) {
        editor.previewAcc += frameDt;
        const step = 1.1; // Smooth readable live preview speed for Transforming cells
        if (editor.previewAcc >= step) {
          editor.previewAcc %= step;
          editor.previewIdx = (editor.previewIdx + 1) % editor.frames.length;
          renderEditorPreview();
        } else if (hasBigFx) {
          renderEditorPreview();
        }
      } else if (hasBigFx) {
        renderEditorPreview();
      }
    } else if (editor.type === 'BODY' && editor.subType === 'MOTION') {
      renderEditorPreview();
    } else if (editor.type === 'INTERACTING') {
      renderEditorPreview();
    } else if (isBodyRigMode() && (editor.bodyState === 'BLINK' || editor.bodyState === 'TALK')) {
      renderEditorPreview();
    } else {
      const needsAnim = editor.frames.length > 1 || isBodyRigMode();
      if (needsAnim) {
        editor.previewAcc += frameDt;
        const step = 1 / getEditorActiveFps();
        if (editor.previewAcc >= step) {
          editor.previewAcc %= step;
          editor.previewTick++;
          if (editor.frames.length > 1) {
            editor.previewIdx = (editor.previewIdx + 1) % editor.frames.length;
          }
          renderEditorPreview();
        }
      }
    }
  }

  requestAnimationFrame(mainLoop);
}

/* =========================================================================
   INITIALIZATION & SPRITELAB BRAND ASSET FALLBACKS
   ========================================================================= */
function initBrandAssets() {
  // Crisp 60x10 pixel fallback canvas matching spritelab_logo.png
  const lc = document.createElement('canvas');
  lc.width = 60;
  lc.height = 10;
  const lctx = lc.getContext('2d');
  lctx.fillStyle = '#0d0e11';
  lctx.fillRect(0, 0, 60, 10);
  lctx.font = '8px "Pixellari", monospace';
  lctx.textBaseline = 'top';
  lctx.fillStyle = '#ffffff';
  lctx.fillText('SPRITELAB', 2, 1);
  lctx.fillStyle = '#f28c38';
  lctx.fillRect(18, 1, 2, 2);
  const fallbackLogoUrl = lc.toDataURL('image/png');

  const attachFallback = (imgEl, fallbackUrl) => {
    if (!imgEl) return;
    imgEl.addEventListener('error', () => {
      if (imgEl.dataset.fallbackApplied) return;
      imgEl.dataset.fallbackApplied = '1';
      imgEl.src = fallbackUrl;
    });
  };

  attachFallback(document.getElementById('topLogoImg'), fallbackLogoUrl);
  attachFallback(document.getElementById('loadingLogoImg'), fallbackLogoUrl);
  attachFallback(document.getElementById('welcomeHeroLogo'), fallbackLogoUrl);
  attachFallback(document.getElementById('mobileGateLogo'), fallbackLogoUrl);
}

/* Detect phones and touch-only tablets while never blocking laptops (including touchscreen Windows laptops) */
function isMobileDevice() {
  const ua = navigator.userAgent || '';
  if (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|Tablet/i.test(ua)) {
    return true;
  }
  const hasFinePointer = Boolean(window.matchMedia && window.matchMedia('(any-pointer: fine)').matches);
  const coarseOnly = Boolean(
    window.matchMedia &&
    window.matchMedia('(pointer: coarse)').matches &&
    window.matchMedia('(hover: none)').matches &&
    !hasFinePointer
  );
  if (coarseOnly) return true;
  // iPadOS Safari reporting as Macintosh desktop UA with multi-touch and no fine pointer
  if (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1 && !hasFinePointer) {
    return true;
  }
  return false;
}

async function waitForBootAssets() {
  const tasks = [];
  if (document.fonts) {
    if (typeof document.fonts.load === 'function') {
      tasks.push(document.fonts.load('16px "Pixellari"').catch(() => {}));
      tasks.push(document.fonts.load('12px "ArkPixel12"').catch(() => {}));
    }
    if (document.fonts.ready) {
      tasks.push(document.fonts.ready.catch(() => {}));
    }
  }
  const logoImg = document.getElementById('topLogoImg');
  if (logoImg && !logoImg.complete) {
    tasks.push(new Promise(resolve => {
      logoImg.addEventListener('load', resolve, { once: true });
      logoImg.addEventListener('error', resolve, { once: true });
    }));
  }
  tasks.push(preloadHubItemImages().catch(() => {}));
  if (!tasks.length) return;
  await Promise.race([
    Promise.all(tasks),
    new Promise(resolve => setTimeout(resolve, 900))
  ]);
}

async function init() {
  try {
    initBrandAssets();
    if (isMobileDevice()) {
      const gate = document.getElementById('mobileGateOverlay');
      if (gate) gate.classList.add('open');
      if (appRoot) appRoot.style.display = 'none';
      hideLoadingScreen(true);
      return;
    }

    // Disable browser context menus, middle-click tab opening, and image dragging globally
    document.addEventListener('contextmenu', e => e.preventDefault());
    document.addEventListener('auxclick', e => {
      if (e.button === 1 || e.button === 2) e.preventDefault();
    });
    document.addEventListener('mousedown', e => {
      if (e.button === 1) e.preventDefault();
    });
    document.addEventListener('dragstart', e => {
      if (e.target && e.target.tagName === 'IMG') e.preventDefault();
    });

    setLoadingProgress(8, 'LOADING...');
    const ownsSession = sessionGuard.init();
    if (!ownsSession) {
      hideLoadingScreen(true);
    }

    await yieldFrame();
    await loadAllFromStorageAsync(pct => {
      if (ownsSession) setLoadingProgress(pct, 'LOADING...');
    }, yieldFrame);

    // Prepare Switch-2 UI tuck cleanly behind the first-time Start Screen before revealing
    const isFirstTimeLaunch = ownsSession && !state.welcomeDone;
    if (isFirstTimeLaunch && appRoot) {
      appRoot.classList.add('ui-building');
    }

    if (ownsSession) setLoadingProgress(76, 'LOADING...');
    await yieldFrame();
    initTopbarUI();
    initSidebarUI();
    initWorldPointerEvents();
    initGlobalInputEvents();
    initAudioUI();
    if (ownsSession) {
      SFX.preloadAmbientTrack();
      SFX.tryAutoStart();
    }
    initEditorStaticUI();
    initWorldsUI();
    initWorldMapUI();
    initHolderModalUI();
    initPocketBarUI();
    initCloudSync();
    initCloudUI();
    initDiscoverUI();
    initProfileUI();
    initInvitePingsUI();
    initSceneryUI();
    initTilesetStudioUI();
    initChatUI();
    initInstrumentPlayUI();
    initInteractingRuntime();
    initMotionBarUI();
    initPixoUI(ownsSession);
    initWelcomeUI();

    const activeWorld = getActiveWorld();
    const tileCount =
      Object.keys(activeWorld.layers.bg).length +
      Object.keys(activeWorld.layers.main).length +
      Object.keys(activeWorld.layers.fg).length;
    if (ownsSession) {
      setLoadingProgress(86, 'LOADING...');
    }
    await yieldFrame();

    loadWorldPlayerPos(activeWorld);
    setMode(state.mode, false);
    setBuildTool('STAMP');

    resizeWorldCanvas();
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(resizeWorldCanvas).observe(worldStage);
    }
    window.addEventListener('resize', resizeWorldCanvas);
    onWorldEvent('ui:menus-toggled', () => resizeWorldCanvas());

    // Initialize visual offsets immediately without initial jump
    camera.offsetX = state.menusHidden ? 0 : viewport.sidebarW * 0.5;
    camera.offsetY = state.menusHidden ? 0 : Math.round(viewport.topbarH * 0.5);
    camera.gridAlpha = state.mode === 'BUILD' ? 1 : 0;

    if (ownsSession) setLoadingProgress(94, 'LOADING...');
    await yieldFrame();
    renderSidebar();
    renderDraftBar();
    updateTopUI();

    if (ownsSession) setLoadingProgress(98, 'LOADING...');
    await waitForBootAssets();
    renderWorld(1);

    if (ownsSession) setLoadingProgress(100, 'LOADING...');
    await yieldFrame();

    if (!ownsSession) {
      hideLoadingScreen(true);
    } else if (isFirstTimeLaunch) {
      // Absolutely first-time visitor: hand off cleanly to the one-time 3D cube Start Screen
      openFirstTimeStartScreen();
      hideLoadingScreen(false);
    } else {
      // Returning visitor: fade loading screen directly into the live world (no Start Screen / build-out)
      hideLoadingScreen(false);
      setTimeout(() => {
        if (!player.dead) triggerPlayerTransition('enter', { silent: true });
      }, 160);
      SFX.startGameMusic();
      updateAudioUI();
    }

    lastFrameTime = performance.now();
    requestAnimationFrame(mainLoop);
  } catch (err) {
    console.error('Init failed:', err);
    hideLoadingScreen(true);
  }
}

window.addEventListener('pagehide', () => {
  if (!sessionGuard.isOwner()) return;
  flushEditorDraftNow(false);
  saveWorldsNow(false);
  savePrefsNow({ silentCloud: true });
  sessionGuard.releaseOnUnload();
});

window.addEventListener('beforeunload', e => {
  if (!sessionGuard.isOwner()) return;
  const hasUnsavedDraft = editorModal.classList.contains('open') && editor.dirty && editorHasDraftableContent();
  if (hasUnsavedDraft) {
    flushEditorDraftNow(false);
    e.preventDefault();
    e.returnValue = '';
  }
  saveWorldsNow(false);
  savePrefsNow({ silentCloud: true });
});

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
