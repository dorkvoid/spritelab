import { SFX } from '../audio.js';
import {
  editorCanvasFrame,
  editorModal,
  modeBuildBtn,
  modePlayBtn,
  openCreateBtn,
  pixoAvatarBtn,
  pixoBackBtn,
  pixoBubbleTipsBtn,
  pixoBuddy,
  pixoDots,
  pixoHintLine,
  pixoIdeaBtn,
  pixoMenuBtn,
  pixoNextBtn,
  pixoPopover,
  pixoReplayBtn,
  pixoSkipBtn,
  pixoSparks,
  pixoSpriteImg,
  pixoStepBadge,
  pixoTasks,
  pixoText,
  pixoTooltipsToggleBtn,
  saveSpriteBtn,
  spriteGrid,
  typePickerModal
} from '../dom.js';
import { onWorldEvent } from '../events.js';
import { state } from '../state.js';
import { savePrefsNow } from '../storage.js';
import { closeTopbarPopovers, positionTopbarPopover, toggleMenusHidden } from './topbar.js';
import { hideUiTooltip } from './tooltips.js';

const PIXO_IDLE_SRC = 'assets/pixo_idle.png';
const PIXO_TALK_SRC = 'assets/pixo_talk.png';

/* =========================================================================
   PIXO INTERACTIVE FLYING GUIDED TOUR & CREATIVE TIP DECK
   Light, hand-holding 8-step walkthrough: one clear action per step,
   glowing target button/area (no screen-size-shifting floating badge),
   and Pixo smoothly flies right next to whatever needs attention next.
   ========================================================================= */
const TOUR_STEPS = [
  {
    id: 'move',
    title: 'Move',
    text: "Hi, I'm Pixo! Press A and D to walk, and W to jump around.",
    hint: '',
    advanceMs: 1150,
    tasks: [
      { id: 'walk', label: 'Walk (A / D)' },
      { id: 'jump', label: 'Jump (W)' }
    ]
  },
  {
    id: 'build_mode',
    title: 'Build',
    text: 'Great! Now click Build up top (or press B) to start building.',
    hint: '',
    advanceMs: 900,
    tasks: [
      { id: 'build', label: 'Click Build' }
    ]
  },
  {
    id: 'open_create',
    title: 'Create',
    text: "Let's make your first block! Click this glowing + Create button.",
    hint: '',
    advanceMs: 520,
    fastOnClear: true,
    tasks: [
      { id: 'editorOpen', label: 'Click + Create' }
    ]
  },
  {
    id: 'draw_pixel',
    title: 'Draw',
    text: 'Click or drag on the grid to draw! Pick any color on the right.',
    hint: '',
    advanceMs: 900,
    tasks: [
      { id: 'editorDraw', label: 'Draw something' }
    ]
  },
  {
    id: 'save_sprite',
    title: 'Save',
    text: 'Looking good! Click Save down here to keep your creation.',
    hint: '',
    advanceMs: 650,
    fastOnClear: true,
    tasks: [
      { id: 'editorSave', label: 'Click Save' }
    ]
  },
  {
    id: 'place_block',
    title: 'Place',
    text: 'Your creation is ready! Click anywhere in the world to place it.',
    hint: 'Right-click to turn · Ctrl+Click to erase',
    advanceMs: 1100,
    tasks: [
      { id: 'placeTile', label: 'Place in world' }
    ]
  },
  {
    id: 'play_mode',
    title: 'Play',
    text: 'Awesome! Now click Play up top (or press B) to test it out.',
    hint: '',
    advanceMs: 1000,
    tasks: [
      { id: 'play', label: 'Click Play' }
    ]
  },
  {
    id: 'all_set',
    title: 'Ready!',
    text: 'You did it! Visit Discover for online worlds, or click ? anytime for more tips.',
    hint: 'Hover any button and I will explain it!',
    advanceMs: 1200,
    tasks: []
  }
];

const PIXO_TIPS = [
  'Frame cinematic shots with the Camera type! Game Camera locks and zooms when nearby, Movie Camera adds cinema bars, and you can wire either to switches or sensors.',
  'Share single worlds! Open the Worlds menu up top and click Exp on any world card to export just that world and its sprites, or Import to add one safely.',
  'Double-click any block in Play or Build mode to pick it up! Press Q to put it away.',
  'Make alive props with Thing subtypes: Furry bends and sheds particles on land, Drifty floats and gets pushed around, and Clothy billows!',
  'Changing Thing makes 2-cell props: Loop, trigger with sound on touch, Lively, camera-glimmering Sparkling, or an Item Thrower.',
  'Paint custom parallax worlds with Farback! Zoom the canvas, hold Alt to fill, Shift to pick, Ctrl to move, or stamp saved sprites.',
  'Weather objects like Rain, Wind, Snow, and Stars render in front of Farbacks and play live ambient sounds nearby.',
  'Wire switches to doors, pistons, or cameras! In Build mode, open More -> Wires (6) and drag from switch to target.',
  'Turn any block or prop into a chair or bed! Pick Sit or Lay under Seat in the drawing editor.',
  'Make your own character with the Body type, then draw fun poses (Motions) and press S to use them!',
  'Toss crates, bouncy balls, and bombs! Use Physics Prop, and tie them together with Ropes (7).',
  'Try Dynamic objects for spinning signs, swaying trees, or floating pets — just click a 1-click recipe!',
  'While building: right-click turns or flips blocks, and Ctrl+Click erases without switching tools.',
  'Want zero gravity or slow motion? Open the menu icon at the top right to play with World Rules!',
  'Press Enter in Play mode to say something in a speech bubble — you can even trigger poses by words!',
  'Prefer a quiet screen? Click ? at the top right to toggle hover tips off or on anytime.'
];

const pixoState = {
  open: false,
  mode: 'tour', // 'tour' | 'tip'
  stepIdx: 0,
  tipIdx: 0,
  completedTasks: new Set(),
  stepCleared: false,
  fullText: '',
  typedCount: 0,
  typing: false,
  mouthOpen: false,
  mouthTick: 0,
  typeTimer: null,
  autoAdvanceTimer: null,
  cheerTimer: null,
  pokeTimer: null,
  flyTimer: null,
  settleTimer: null,
  highlightedEl: null,
  posX: 14,
  posY: 14,
  hasPositioned: false,
  resizeObserver: null,
  observedTarget: null
};

function isElOpen(el) {
  return Boolean(el && el.classList.contains('open'));
}

function isRectVisible(rect) {
  return Boolean(rect && rect.width > 0 && rect.height > 0);
}

function getSidebarEl() {
  return document.getElementById('sidebar');
}

function getNewestSpriteCardEl() {
  if (!spriteGrid) return null;
  return spriteGrid.querySelector('.sprite-card');
}

function isGearOnlyPlaceStep() {
  return !state.selectedSpriteId && state.sprites.length > 0 && Boolean(getNewestSpriteCardEl());
}

/* =========================================================================
   DYNAMIC STEP TARGET & COPY RESOLVER
   Always inspects live UI state so Pixo NEVER points at a hidden button or
   gets stuck if the player closes/opens modals out of order.
   ========================================================================= */
function resolveStepCopy(step) {
  if (!step) return { text: '', hint: '', tasks: [] };
  const editorOpen = isElOpen(editorModal);

  if (step.id === 'draw_pixel' && !editorOpen) {
    return {
      text: 'Click + Create on the right to open the drawing grid first!',
      hint: '',
      tasks: step.tasks
    };
  }
  if (step.id === 'save_sprite' && !editorOpen) {
    return {
      text: 'Click + Create on the right to open your drawing and save it!',
      hint: '',
      tasks: step.tasks
    };
  }
  if (step.id === 'place_block') {
    if (editorOpen) {
      return {
        text: 'Click Save down here first, then we can place it in your world!',
        hint: '',
        tasks: step.tasks
      };
    }
    if (isGearOnlyPlaceStep()) {
      return {
        text: 'Click your new creation on the right to put it on!',
        hint: 'Click any saved creation to equip or select it',
        tasks: [{ id: 'placeTile', label: 'Equip or place it' }]
      };
    }
  }
  return {
    text: step.text || '',
    hint: step.hint || '',
    tasks: step.tasks || []
  };
}

function resolveStepFocus(step) {
  if (!step || pixoState.mode !== 'tour') {
    return { target: null, placement: 'stage-bottom-left', needsMenus: false };
  }

  const editorOpen = isElOpen(editorModal);
  const pickerOpen = isElOpen(typePickerModal);

  switch (step.id) {
    case 'move':
      return { target: null, placement: 'stage-bottom-left', needsMenus: false };

    case 'build_mode':
      return { target: modeBuildBtn, placement: 'below-left', needsMenus: true };

    case 'open_create':
      if (editorOpen) {
        return { target: editorCanvasFrame, placement: 'canvas-left', needsMenus: false };
      }
      return { target: openCreateBtn, placement: 'left-of', needsMenus: true };

    case 'draw_pixel':
      if (pickerOpen) {
        return { target: null, placement: 'stage-bottom-left', needsMenus: false };
      }
      if (editorOpen) {
        return { target: editorCanvasFrame, placement: 'canvas-left', needsMenus: false };
      }
      return { target: openCreateBtn, placement: 'left-of', needsMenus: true };

    case 'save_sprite':
      if (pickerOpen) {
        return { target: null, placement: 'stage-bottom-left', needsMenus: false };
      }
      if (editorOpen) {
        return { target: saveSpriteBtn, placement: 'above-right', needsMenus: false };
      }
      return { target: openCreateBtn, placement: 'left-of', needsMenus: true };

    case 'place_block': {
      if (editorOpen) {
        return { target: saveSpriteBtn, placement: 'above-right', needsMenus: false };
      }
      if (isGearOnlyPlaceStep()) {
        return { target: getNewestSpriteCardEl(), placement: 'left-of', needsMenus: true };
      }
      return { target: null, placement: 'stage-top-left', needsMenus: false };
    }

    case 'play_mode':
      return { target: modePlayBtn, placement: 'below-left', needsMenus: true };

    case 'all_set':
      return { target: pixoMenuBtn, placement: 'below-right', needsMenus: true };

    default:
      return { target: null, placement: 'stage-bottom-left', needsMenus: false };
  }
}

/* =========================================================================
   TARGET GLOW HIGHLIGHT (NO FLOATING WAVING BADGE) & PIXO FLIGHT ENGINE
   ========================================================================= */
function disconnectTargetObserver() {
  if (pixoState.resizeObserver) {
    pixoState.resizeObserver.disconnect();
    pixoState.observedTarget = null;
  }
}

function observeTargetEl(el) {
  if (typeof ResizeObserver === 'undefined') return;
  if (!pixoState.resizeObserver) {
    pixoState.resizeObserver = new ResizeObserver(() => {
      if (pixoState.open) {
        syncPixoPlacement(true);
      }
    });
  }
  if (pixoState.observedTarget === el) return;
  pixoState.resizeObserver.disconnect();
  pixoState.observedTarget = el || null;
  if (el) {
    pixoState.resizeObserver.observe(el);
  }
}

function clearPixoHighlight() {
  if (pixoState.highlightedEl) {
    pixoState.highlightedEl.classList.remove('pixo-tour-highlight');
    pixoState.highlightedEl = null;
  }
  disconnectTargetObserver();
}

function setHighlightedTarget(el) {
  if (pixoState.highlightedEl === el) return;
  if (pixoState.highlightedEl) {
    pixoState.highlightedEl.classList.remove('pixo-tour-highlight');
  }
  pixoState.highlightedEl = el || null;
  if (el && el.isConnected) {
    el.classList.add('pixo-tour-highlight');
  }
}

function overlapArea(ax, ay, aw, ah, bx, by, bw, bh) {
  const ox = Math.max(0, Math.min(ax + aw, bx + bw) - Math.max(ax, bx));
  const oy = Math.max(0, Math.min(ay + ah, by + bh) - Math.max(ay, by));
  return ox * oy;
}

function computePixoAnchor(targetEl, placement) {
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 720;
  const bw = (pixoBuddy && pixoBuddy.offsetWidth) || 388;
  const bh = (pixoBuddy && pixoBuddy.offsetHeight) || 146;
  const pad = 10;
  const gap = 14;
  const avatarHalf = 34;

  const clampPos = (x, y) => ({
    x: Math.max(pad, Math.min(vw - bw - pad, Math.round(x))),
    y: Math.max(pad, Math.min(vh - bh - pad, Math.round(y)))
  });

  if (!targetEl || !targetEl.isConnected) {
    if (placement === 'stage-top-left' && vw >= 880) {
      const pos = clampPos(66, 56);
      return { x: pos.x, y: pos.y, sideRight: false, alignTop: true, nearBottomLeft: false };
    }
    const pos = clampPos(14, vh - bh - 14);
    return { x: pos.x, y: pos.y, sideRight: false, alignTop: false, nearBottomLeft: true };
  }

  const rect = targetEl.getBoundingClientRect();
  if (!isRectVisible(rect)) {
    const pos = clampPos(14, vh - bh - 14);
    return { x: pos.x, y: pos.y, sideRight: false, alignTop: false, nearBottomLeft: true };
  }

  const tCx = rect.left + rect.width * 0.5;
  const tCy = rect.top + rect.height * 0.5;

  // If the target lives inside the right sidebar, anchor cleanly outside the sidebar's left edge
  const sidebarEl = getSidebarEl();
  const inSidebar = Boolean(sidebarEl && sidebarEl.contains(targetEl));
  const leftAnchorEdge = inSidebar
    ? Math.min(rect.left, sidebarEl.getBoundingClientRect().left)
    : rect.left;

  const inspectorEl = placement === 'canvas-left'
    ? document.querySelector('#editorModal .ed-inspector')
    : null;
  const inspectorRect = inspectorEl ? inspectorEl.getBoundingClientRect() : null;

  const makeCand = (rawX, rawY, sideRight, alignTop) => {
    const clamped = clampPos(rawX, rawY);
    const targetOverlap = overlapArea(
      clamped.x,
      clamped.y,
      bw,
      bh,
      rect.left - 8,
      rect.top - 8,
      rect.width + 16,
      rect.height + 16
    );
    const secondaryOverlap = (inspectorRect && isRectVisible(inspectorRect))
      ? overlapArea(
          clamped.x,
          clamped.y,
          bw,
          bh,
          inspectorRect.left - 6,
          inspectorRect.top - 6,
          inspectorRect.width + 12,
          inspectorRect.height + 12
        )
      : 0;
    return {
      x: clamped.x,
      y: clamped.y,
      sideRight,
      alignTop,
      overlap: targetOverlap * 10 + secondaryOverlap
    };
  };

  const candBelowLeft = () => makeCand(tCx - avatarHalf, rect.bottom + gap, false, true);
  const candBelowRight = () => makeCand(tCx + avatarHalf - bw, rect.bottom + gap, true, true);
  const candLeftOfTop = () => makeCand(leftAnchorEdge - bw - gap, Math.max(50, tCy - avatarHalf), true, true);
  const candLeftOfMid = () => makeCand(leftAnchorEdge - bw - gap, tCy - bh * 0.5, true, false);
  const candAboveRight = () => makeCand(tCx + avatarHalf - bw, rect.top - bh - gap, true, false);
  const candAboveLeft = () => makeCand(tCx - avatarHalf, rect.top - bh - gap, false, false);
  const candRightOf = () => makeCand(rect.right + gap, tCy - bh * 0.5, false, false);
  const candBottomLeft = () => makeCand(14, vh - bh - 14, false, false);

  let builders;
  switch (placement) {
    case 'below-left':
      builders = [candBelowLeft, candBelowRight, candRightOf, candBottomLeft];
      break;
    case 'below-right':
      builders = [candBelowRight, candBelowLeft, candLeftOfTop, candBottomLeft];
      break;
    case 'left-of':
      builders = [candLeftOfTop, candLeftOfMid, candBelowRight, candAboveRight, candBottomLeft];
      break;
    case 'canvas-left':
      builders = [candLeftOfMid, candBottomLeft, candBelowLeft, candAboveLeft, candRightOf];
      break;
    case 'above-right':
      builders = [candAboveRight, candLeftOfMid, candAboveLeft, candBottomLeft];
      break;
    default:
      builders = [candBottomLeft];
      break;
  }

  let best = null;
  for (let i = 0; i < builders.length; i++) {
    const c = builders[i]();
    if (c.overlap === 0) {
      best = c;
      break;
    }
    if (!best || c.overlap < best.overlap) {
      best = c;
    }
  }

  const chosen = best || candBottomLeft();
  const nearBottomLeft = chosen.x < 120 && (chosen.y + bh) > (vh - 120);
  return {
    x: chosen.x,
    y: chosen.y,
    sideRight: chosen.sideRight,
    alignTop: chosen.alignTop,
    nearBottomLeft
  };
}

function spawnFlightSparks() {
  if (!pixoSparks) return;
  pixoSparks.innerHTML = '';
  const count = 6;
  for (let i = 0; i < count; i++) {
    const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
    const dist = 16 + Math.random() * 14;
    const sx = Math.round(Math.cos(ang) * dist);
    const sy = Math.round(Math.sin(ang) * dist);
    const sp = document.createElement('span');
    sp.className = 'pixo-spark' + (i % 2 === 1 ? ' gold' : '');
    sp.style.setProperty('--sx', `${sx}px`);
    sp.style.setProperty('--sy', `${sy}px`);
    sp.style.animationDelay = `${i * 22}ms`;
    pixoSparks.appendChild(sp);
  }
  setTimeout(() => {
    if (pixoSparks && !pixoState.cheerTimer) pixoSparks.innerHTML = '';
  }, 620);
}

function applyPixoPosition(anchor, instant = false) {
  if (!pixoBuddy || !anchor) return;

  const dx = anchor.x - pixoState.posX;
  const dy = anchor.y - pixoState.posY;
  const dist = Math.hypot(dx, dy);

  pixoBuddy.classList.toggle('pixo-side-right', Boolean(anchor.sideRight));
  pixoBuddy.classList.toggle('pixo-align-top', Boolean(anchor.alignTop));
  document.body.classList.toggle('pixo-at-bottom-left', Boolean(anchor.nearBottomLeft));

  if (instant || !pixoState.hasPositioned) {
    clearTimeout(pixoState.flyTimer);
    pixoState.flyTimer = null;
    pixoBuddy.classList.remove('is-flying');
    pixoBuddy.classList.add('no-fly');
    pixoBuddy.style.setProperty('--pixo-x', `${anchor.x}px`);
    pixoBuddy.style.setProperty('--pixo-y', `${anchor.y}px`);
    void pixoBuddy.offsetWidth;
    pixoBuddy.classList.remove('no-fly');
  } else {
    pixoBuddy.style.setProperty('--pixo-x', `${anchor.x}px`);
    pixoBuddy.style.setProperty('--pixo-y', `${anchor.y}px`);
    if (dist > 26) {
      const tilt = Math.abs(dx) > 16
        ? Math.max(-13, Math.min(13, dx * 0.032))
        : (dy < 0 ? -7 : 7);
      pixoBuddy.style.setProperty('--pixo-fly-tilt', `${tilt.toFixed(1)}deg`);
      pixoBuddy.classList.add('is-flying');
      if (!pixoState.cheerTimer) spawnFlightSparks();
      clearTimeout(pixoState.flyTimer);
      pixoState.flyTimer = setTimeout(() => {
        pixoState.flyTimer = null;
        if (pixoBuddy) pixoBuddy.classList.remove('is-flying');
      }, 560);
    }
  }

  pixoState.posX = anchor.x;
  pixoState.posY = anchor.y;
  pixoState.hasPositioned = true;
}

function lockPixoTextHeight(fullText) {
  if (!pixoText) return;
  const savedTyped = pixoState.typing ? pixoState.typedCount : fullText.length;
  pixoText.style.minHeight = '';
  pixoText.textContent = fullText;
  const fullH = Math.ceil(pixoText.getBoundingClientRect().height);
  pixoText.style.minHeight = `${Math.max(40, fullH)}px`;
  pixoText.textContent = pixoState.typing ? fullText.slice(0, savedTyped) : fullText;
}

function syncPixoPlacement(instant = false) {
  if (!pixoState.open || !pixoBuddy) {
    clearPixoHighlight();
    return;
  }

  if (pixoState.mode !== 'tour') {
    clearPixoHighlight();
    const anchor = computePixoAnchor(null, 'stage-bottom-left');
    applyPixoPosition(anchor, instant);
    return;
  }

  const step = TOUR_STEPS[pixoState.stepIdx];
  const focus = resolveStepFocus(step);

  if (focus.needsMenus && state.menusHidden) {
    toggleMenusHidden();
  }

  const targetEl = (focus.target && focus.target.isConnected) ? focus.target : null;
  if (targetEl && !pixoState.stepCleared) {
    setHighlightedTarget(targetEl);
  } else if (targetEl && step && step.tasks.length === 0) {
    setHighlightedTarget(targetEl);
  } else {
    setHighlightedTarget(null);
  }

  observeTargetEl(targetEl);

  const anchor = computePixoAnchor(targetEl, focus.placement);
  applyPixoPosition(anchor, instant);
}

function schedulePlacementSettle(instant = false) {
  clearTimeout(pixoState.settleTimer);
  requestAnimationFrame(() => {
    if (!pixoState.open) return;
    syncPixoPlacement(instant);
  });
  pixoState.settleTimer = setTimeout(() => {
    pixoState.settleTimer = null;
    if (pixoState.open) syncPixoPlacement(false);
  }, 190);
}

/* =========================================================================
   PIXO AVATAR SPRITE & TYPEWRITER
   ========================================================================= */
function preloadPixoSprites() {
  const imgIdle = new Image();
  imgIdle.src = PIXO_IDLE_SRC;
  const imgTalk = new Image();
  imgTalk.src = PIXO_TALK_SRC;
}

function setAvatarSprite(talkingMouth) {
  if (!pixoSpriteImg) return;
  const target = talkingMouth ? PIXO_TALK_SRC : PIXO_IDLE_SRC;
  if (pixoSpriteImg.dataset.frame !== (talkingMouth ? 'talk' : 'idle')) {
    pixoSpriteImg.dataset.frame = talkingMouth ? 'talk' : 'idle';
    pixoSpriteImg.src = target;
  }
}

function setAvatarPose(pose) {
  if (!pixoAvatarBtn) return;
  pixoAvatarBtn.classList.remove('idle', 'talking', 'cheering', 'poked');
  if (pose === 'cheering' || pose === 'poked') {
    void pixoAvatarBtn.offsetWidth;
  }
  pixoAvatarBtn.classList.add(pose);
}

function clearTimers() {
  clearTimeout(pixoState.typeTimer);
  pixoState.typeTimer = null;
  clearTimeout(pixoState.autoAdvanceTimer);
  pixoState.autoAdvanceTimer = null;
  clearTimeout(pixoState.settleTimer);
  pixoState.settleTimer = null;
}

function spawnCheerSparkles() {
  if (!pixoSparks) return;
  pixoSparks.innerHTML = '';
  const count = 10;
  for (let i = 0; i < count; i++) {
    const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.32;
    const dist = 24 + Math.random() * 18;
    const sx = Math.round(Math.cos(ang) * dist);
    const sy = Math.round(Math.sin(ang) * dist - 8);
    const sp = document.createElement('span');
    sp.className = 'pixo-spark' + (i % 3 === 1 ? ' gold' : (i % 3 === 2 ? ' white' : ''));
    sp.style.setProperty('--sx', `${sx}px`);
    sp.style.setProperty('--sy', `${sy}px`);
    sp.style.animationDelay = `${(i % 3) * 24}ms`;
    pixoSparks.appendChild(sp);
  }
  setTimeout(() => {
    if (pixoSparks) pixoSparks.innerHTML = '';
  }, 660);
}

export function triggerPixoCheer(withSound = true) {
  clearTimeout(pixoState.cheerTimer);
  setAvatarSprite(false);
  setAvatarPose('cheering');
  spawnCheerSparkles();
  if (withSound) SFX.playPixoCheer();
  pixoState.cheerTimer = setTimeout(() => {
    pixoState.cheerTimer = null;
    if (pixoState.open) {
      setAvatarPose(pixoState.typing ? 'talking' : 'idle');
    }
  }, 560);
}

function scheduleClearedAdvance(customMs = null) {
  clearTimeout(pixoState.autoAdvanceTimer);
  const step = TOUR_STEPS[pixoState.stepIdx];
  const delay = customMs != null ? customMs : ((step && step.advanceMs) || 1100);
  pixoState.autoAdvanceTimer = setTimeout(() => {
    pixoState.autoAdvanceTimer = null;
    if (pixoState.open && pixoState.mode === 'tour' && pixoState.stepCleared) {
      goToStep(pixoState.stepIdx + 1);
    }
  }, delay);
}

function finishTypingNow() {
  clearTimeout(pixoState.typeTimer);
  pixoState.typeTimer = null;
  pixoState.typing = false;
  pixoState.typedCount = pixoState.fullText.length;
  pixoState.mouthOpen = false;
  if (pixoText) pixoText.textContent = pixoState.fullText;
  setAvatarSprite(false);
  if (!pixoState.cheerTimer) setAvatarPose('idle');
  if (pixoState.open && pixoState.mode === 'tour' && pixoState.stepCleared && !pixoState.autoAdvanceTimer) {
    scheduleClearedAdvance();
  }
}

function startTypewriter(text) {
  clearTimeout(pixoState.typeTimer);
  pixoState.fullText = String(text || '');
  pixoState.typedCount = 0;
  pixoState.typing = true;
  pixoState.mouthOpen = false;
  pixoState.mouthTick = 0;
  lockPixoTextHeight(pixoState.fullText);
  if (pixoText) pixoText.textContent = '';
  if (!pixoState.cheerTimer) setAvatarPose('talking');

  const tick = () => {
    if (!pixoState.open || !pixoState.typing) return;
    if (pixoState.typedCount >= pixoState.fullText.length) {
      finishTypingNow();
      return;
    }

    const ch = pixoState.fullText[pixoState.typedCount];
    pixoState.typedCount++;
    if (pixoText) pixoText.textContent = pixoState.fullText.slice(0, pixoState.typedCount);

    const isWordChar = /[A-Z0-9]/i.test(ch);
    if (isWordChar) {
      pixoState.mouthTick++;
      if (pixoState.mouthTick % 2 === 1) {
        pixoState.mouthOpen = !pixoState.mouthOpen;
        setAvatarSprite(pixoState.mouthOpen);
      }
      if (pixoState.typedCount % 2 === 1) {
        SFX.playPixoVoice(pixoState.typedCount);
      }
    } else {
      pixoState.mouthOpen = false;
      setAvatarSprite(false);
    }

    const delay = (ch === '!' || ch === '.' || ch === '?') ? 85 : (ch === ',' ? 54 : 20);
    pixoState.typeTimer = setTimeout(tick, delay);
  };

  pixoState.typeTimer = setTimeout(tick, 35);
}

/* =========================================================================
   BUBBLE CHROME RENDERING
   ========================================================================= */
function renderTipChrome() {
  if (pixoStepBadge) {
    pixoStepBadge.textContent = `TIP ${pixoState.tipIdx + 1}/${PIXO_TIPS.length}`;
  }
  if (pixoHintLine) pixoHintLine.textContent = '';
  if (pixoTasks) pixoTasks.innerHTML = '';
  if (pixoDots) {
    pixoDots.innerHTML = '';
    const dotCount = Math.min(8, PIXO_TIPS.length);
    const activeDot = pixoState.tipIdx % dotCount;
    for (let i = 0; i < dotCount; i++) {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'pixo-dot' + (i === activeDot ? ' active' : '');
      dot.setAttribute('aria-label', `Tip ${i + 1}`);
      dot.addEventListener('click', () => showPixoTipAt(i));
      pixoDots.appendChild(dot);
    }
  }
  if (pixoSkipBtn) pixoSkipBtn.textContent = 'CLOSE';
  if (pixoBackBtn) {
    pixoBackBtn.style.display = 'inline-flex';
    pixoBackBtn.textContent = 'PREV';
  }
  if (pixoNextBtn) pixoNextBtn.textContent = 'NEXT TIP';
}

function renderStepChrome() {
  if (pixoState.mode === 'tip') {
    renderTipChrome();
    return;
  }
  const step = TOUR_STEPS[pixoState.stepIdx] || TOUR_STEPS[0];
  const copy = resolveStepCopy(step);

  if (pixoStepBadge) {
    pixoStepBadge.textContent = `${pixoState.stepIdx + 1}/${TOUR_STEPS.length} · ${step.title || ''}`.trim();
  }
  if (pixoHintLine) {
    pixoHintLine.textContent = copy.hint || '';
  }

  if (pixoTasks) {
    pixoTasks.innerHTML = '';
    for (let i = 0; i < copy.tasks.length; i++) {
      const task = copy.tasks[i];
      const done = pixoState.completedTasks.has(task.id);
      const chip = document.createElement('span');
      chip.className = 'pixo-task-chip' + (done ? ' done' : '');
      const box = document.createElement('span');
      box.className = 'pixo-task-box';
      const lbl = document.createElement('span');
      lbl.textContent = task.label;
      chip.appendChild(box);
      chip.appendChild(lbl);
      pixoTasks.appendChild(chip);
    }
  }

  if (pixoDots) {
    pixoDots.innerHTML = '';
    for (let i = 0; i < TOUR_STEPS.length; i++) {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'pixo-dot' + (i < pixoState.stepIdx ? ' done' : (i === pixoState.stepIdx ? ' active' : ''));
      dot.title = `${i + 1}/${TOUR_STEPS.length} ${TOUR_STEPS[i].title || ''}`.trim();
      dot.setAttribute('aria-label', `Step ${i + 1}: ${TOUR_STEPS[i].title || ''}`);
      dot.addEventListener('click', () => goToStep(i));
      pixoDots.appendChild(dot);
    }
  }

  if (pixoSkipBtn) pixoSkipBtn.textContent = 'SKIP';
  if (pixoBackBtn) {
    pixoBackBtn.style.display = pixoState.stepIdx > 0 ? 'inline-flex' : 'none';
    pixoBackBtn.textContent = 'BACK';
  }
  if (pixoNextBtn) {
    const isLast = pixoState.stepIdx >= TOUR_STEPS.length - 1;
    pixoNextBtn.textContent = isLast ? "LET'S GO!" : 'NEXT';
  }
}

function goToStep(idx, instantPos = false) {
  clearTimers();
  if (idx >= TOUR_STEPS.length) {
    completeTour(true);
    return;
  }
  pixoState.mode = 'tour';
  pixoState.stepIdx = Math.max(0, idx);
  pixoState.completedTasks.clear();
  pixoState.stepCleared = false;

  const step = TOUR_STEPS[pixoState.stepIdx];
  const copy = resolveStepCopy(step);
  renderStepChrome();
  startTypewriter(copy.text);
  syncPixoPlacement(instantPos);
  schedulePlacementSettle(instantPos);

  // Gracefully recognize if the player is already in the target state
  if (step.id === 'build_mode' && state.mode === 'BUILD') {
    markStepTaskDone('build');
  } else if (step.id === 'open_create' && isElOpen(editorModal)) {
    markStepTaskDone('editorOpen');
  } else if (step.id === 'play_mode' && state.mode === 'PLAY') {
    markStepTaskDone('play');
  }
}

function refreshCurrentStepCopyAndPosition(instant = false) {
  if (!pixoState.open || pixoState.mode !== 'tour') return;
  const step = TOUR_STEPS[pixoState.stepIdx];
  if (!step) return;
  const copy = resolveStepCopy(step);
  renderStepChrome();
  if (copy.text !== pixoState.fullText) {
    startTypewriter(copy.text);
  }
  syncPixoPlacement(instant);
  schedulePlacementSettle(instant);
}

function showPixoTipAt(idx, instantPos = false) {
  clearTimers();
  clearPixoHighlight();
  pixoState.mode = 'tip';
  pixoState.tipIdx = ((idx % PIXO_TIPS.length) + PIXO_TIPS.length) % PIXO_TIPS.length;
  renderTipChrome();
  startTypewriter(PIXO_TIPS[pixoState.tipIdx]);
  syncPixoPlacement(instantPos);
}

export function openPixoTips(advance = false) {
  if (!pixoBuddy) return;
  if (pixoPopover) pixoPopover.classList.remove('open');
  const wasOpen = pixoState.open;
  const nextIdx = (pixoState.open && pixoState.mode === 'tip' && advance)
    ? pixoState.tipIdx + 1
    : (advance ? pixoState.tipIdx + 1 : pixoState.tipIdx);
  pixoState.open = true;
  pixoState.mode = 'tip';
  if (!wasOpen) pixoState.hasPositioned = false;
  pixoBuddy.classList.add('open');
  document.body.classList.add('pixo-open');
  setAvatarSprite(false);
  updatePixoUI();
  showPixoTipAt(nextIdx, !wasOpen);
}

function markStepTaskDone(taskId) {
  if (!pixoState.open || pixoState.mode !== 'tour' || pixoState.stepCleared) return;
  const step = TOUR_STEPS[pixoState.stepIdx];
  if (!step || step.tasks.length === 0) return;
  if (!step.tasks.some(t => t.id === taskId)) return;
  if (pixoState.completedTasks.has(taskId)) return;

  pixoState.completedTasks.add(taskId);
  renderStepChrome();

  const allDone = step.tasks.every(t => pixoState.completedTasks.has(t.id));
  if (allDone) {
    pixoState.stepCleared = true;
    setHighlightedTarget(null);
    triggerPixoCheer(true);
    if (step.fastOnClear) {
      finishTypingNow();
      scheduleClearedAdvance(step.advanceMs);
    } else if (!pixoState.typing) {
      scheduleClearedAdvance();
    }
  }
}

export function updatePixoUI() {
  const tipsOn = Boolean(state.pixoTooltips);
  if (pixoMenuBtn) {
    pixoMenuBtn.classList.toggle('tips-off', !tipsOn);
    pixoMenuBtn.classList.toggle('active', Boolean(pixoPopover && pixoPopover.classList.contains('open')));
  }
  if (pixoTooltipsToggleBtn) {
    pixoTooltipsToggleBtn.textContent = tipsOn ? 'ON' : 'OFF';
    pixoTooltipsToggleBtn.classList.toggle('active', tipsOn);
  }
  if (pixoBubbleTipsBtn) {
    pixoBubbleTipsBtn.textContent = tipsOn ? 'TIPS: ON' : 'TIPS: OFF';
    pixoBubbleTipsBtn.classList.toggle('off', !tipsOn);
  }
  if (pixoReplayBtn) {
    if (pixoState.open && pixoState.mode === 'tour') {
      pixoReplayBtn.textContent = 'HIDE PIXO';
    } else {
      pixoReplayBtn.textContent = 'GUIDED TOUR';
    }
  }
  if (pixoIdeaBtn) {
    pixoIdeaBtn.classList.toggle('active', pixoState.open && pixoState.mode === 'tip');
    pixoIdeaBtn.textContent = (pixoState.open && pixoState.mode === 'tip') ? 'NEXT TIP' : 'PIXO TIP';
  }
}

export function setPixoTooltipsEnabled(enabled, persist = true, toast = true) {
  state.pixoTooltips = Boolean(enabled);
  if (!state.pixoTooltips) {
    hideUiTooltip();
  }
  updatePixoUI();
  if (persist) savePrefsNow();
}

export function startPixoTour(fromReplay = false) {
  if (!pixoBuddy) return;
  if (pixoPopover) pixoPopover.classList.remove('open');
  const wasOpen = pixoState.open;
  pixoState.open = true;
  pixoState.mode = 'tour';
  if (!wasOpen) pixoState.hasPositioned = false;
  pixoBuddy.classList.add('open');
  document.body.classList.add('pixo-open');
  setAvatarSprite(false);
  updatePixoUI();
  goToStep(0, !wasOpen);
}

export function closePixoTour(markDone = true, showHint = false) {
  clearTimers();
  clearTimeout(pixoState.flyTimer);
  pixoState.flyTimer = null;
  clearPixoHighlight();
  const wasTour = pixoState.mode === 'tour';
  pixoState.open = false;
  pixoState.typing = false;
  pixoState.hasPositioned = false;
  setAvatarSprite(false);
  setAvatarPose('idle');
  if (pixoBuddy) {
    pixoBuddy.classList.remove('open', 'is-flying', 'pixo-side-right', 'pixo-align-top');
  }
  document.body.classList.remove('pixo-open', 'pixo-at-bottom-left');
  if (wasTour && markDone && !state.tutorialDone) {
    state.tutorialDone = true;
    savePrefsNow();
  }
  updatePixoUI();
}

function completeTour(withCheer = true) {
  state.tutorialDone = true;
  savePrefsNow();
  if (withCheer && pixoState.open) {
    finishTypingNow();
    triggerPixoCheer(true);
    clearTimeout(pixoState.autoAdvanceTimer);
    pixoState.autoAdvanceTimer = setTimeout(() => {
      closePixoTour(true, false);
    }, 640);
  } else {
    closePixoTour(true, false);
  }
}

function findStepIdxById(id) {
  return TOUR_STEPS.findIndex(s => s.id === id);
}

export function notifyPixoEvent(eventName) {
  if (!pixoState.open || pixoState.mode !== 'tour') return;

  if (eventName === 'tab' || eventName === 'typePickerToggle') {
    schedulePlacementSettle(false);
    return;
  }

  const step = TOUR_STEPS[pixoState.stepIdx];
  if (!step) return;

  if (eventName === 'editorClose') {
    // Player closed Create Editor early without saving — gently fly back to + CREATE
    if (step.id === 'draw_pixel' || step.id === 'save_sprite') {
      refreshCurrentStepCopyAndPosition(false);
    }
    return;
  }

  if (eventName === 'editorOpen') {
    if (step.id === 'open_create') {
      markStepTaskDone('editorOpen');
    } else if (step.id === 'build_mode') {
      // Player jumped straight into + CREATE — meet them right inside the editor!
      const drawIdx = findStepIdxById('draw_pixel');
      if (drawIdx >= 0) goToStep(drawIdx);
    } else if (step.id === 'draw_pixel' || step.id === 'save_sprite') {
      refreshCurrentStepCopyAndPosition(false);
    }
    return;
  }

  if (eventName === 'editorSave') {
    if (step.id === 'save_sprite') {
      markStepTaskDone('editorSave');
    } else if (step.id === 'draw_pixel' || step.id === 'open_create') {
      // Fast player saved directly — cheer and guide straight to placing their creation!
      const placeIdx = findStepIdxById('place_block');
      if (placeIdx >= 0) {
        triggerPixoCheer(true);
        goToStep(placeIdx);
      }
    } else if (step.id === 'place_block') {
      refreshCurrentStepCopyAndPosition(false);
    }
    return;
  }

  if (step.id === 'move') {
    if (eventName === 'walk') markStepTaskDone('walk');
    else if (eventName === 'jump') markStepTaskDone('jump');
  } else if (step.id === 'build_mode') {
    if (eventName === 'build') markStepTaskDone('build');
  } else if (step.id === 'draw_pixel') {
    if (eventName === 'editorDraw') markStepTaskDone('editorDraw');
  } else if (step.id === 'place_block') {
    if (eventName === 'placeTile' || eventName === 'equipGear') markStepTaskDone('placeTile');
  } else if (step.id === 'play_mode') {
    if (eventName === 'play') markStepTaskDone('play');
  }
}

export function initPixoUI(ownsSession = true) {
  preloadPixoSprites();
  updatePixoUI();

  // Also acknowledge equipping a newly made BODY / WEARABLE / HOLDABLE / COMPANION on the Place/Equip step
  const onGearEquipped = () => notifyPixoEvent('equipGear');
  onWorldEvent('player:body-change', onGearEquipped);
  onWorldEvent('player:gear-change', onGearEquipped);
  onWorldEvent('player:dynamic-change', onGearEquipped);

  if (spriteGrid) {
    spriteGrid.addEventListener('click', () => {
      if (pixoState.open && pixoState.mode === 'tour') {
        const cur = TOUR_STEPS[pixoState.stepIdx];
        if (cur && cur.id === 'place_block') {
          setTimeout(() => refreshCurrentStepCopyAndPosition(false), 30);
        }
      }
    });
  }

  if (pixoMenuBtn && pixoPopover) {
    pixoMenuBtn.addEventListener('click', e => {
      e.stopPropagation();
      SFX.unlock();
      hideUiTooltip();
      const wasOpen = pixoPopover.classList.contains('open');
      closeTopbarPopovers();
      if (!wasOpen) {
        positionTopbarPopover(pixoPopover, pixoMenuBtn, 'right');
        pixoPopover.classList.add('open');
        updatePixoUI();
      }
    });

    document.addEventListener('pointerdown', e => {
      if (
        pixoPopover.classList.contains('open') &&
        !pixoPopover.contains(e.target) &&
        !pixoMenuBtn.contains(e.target)
      ) {
        pixoPopover.classList.remove('open');
        updatePixoUI();
      }
    });
  }

  if (pixoTooltipsToggleBtn) {
    pixoTooltipsToggleBtn.addEventListener('click', () => {
      setPixoTooltipsEnabled(!state.pixoTooltips, true, true);
    });
  }

  if (pixoBubbleTipsBtn) {
    pixoBubbleTipsBtn.addEventListener('click', () => {
      setPixoTooltipsEnabled(!state.pixoTooltips, true, true);
    });
  }

  if (pixoReplayBtn) {
    pixoReplayBtn.addEventListener('click', () => {
      if (pixoState.open && pixoState.mode === 'tour') {
        closePixoTour(true, false);
        if (pixoPopover) pixoPopover.classList.remove('open');
        updatePixoUI();
      } else {
        startPixoTour(true);
      }
    });
  }

  if (pixoIdeaBtn) {
    pixoIdeaBtn.addEventListener('click', () => {
      SFX.unlock();
      openPixoTips(pixoState.open && pixoState.mode === 'tip');
    });
  }

  if (pixoSkipBtn) {
    pixoSkipBtn.addEventListener('click', () => {
      closePixoTour(pixoState.mode === 'tour', pixoState.mode === 'tour');
    });
  }

  if (pixoBackBtn) {
    pixoBackBtn.addEventListener('click', () => {
      if (pixoState.mode === 'tip') {
        showPixoTipAt(pixoState.tipIdx - 1);
      } else if (pixoState.stepIdx > 0) {
        goToStep(pixoState.stepIdx - 1);
      }
    });
  }

  if (pixoNextBtn) {
    pixoNextBtn.addEventListener('click', () => {
      if (pixoState.typing) {
        finishTypingNow();
        return;
      }
      if (pixoState.mode === 'tip') {
        showPixoTipAt(pixoState.tipIdx + 1);
      } else {
        goToStep(pixoState.stepIdx + 1);
      }
    });
  }

  if (pixoAvatarBtn) {
    pixoAvatarBtn.addEventListener('click', () => {
      SFX.unlock();
      clearTimeout(pixoState.pokeTimer);
      setAvatarSprite(true);
      setAvatarPose('poked');
      SFX.playPixoVoice(Math.floor(Math.random() * 8));
      if (pixoState.open && pixoState.mode === 'tip' && !pixoState.typing) {
        showPixoTipAt(pixoState.tipIdx + 1);
      }
      pixoState.pokeTimer = setTimeout(() => {
        pixoState.pokeTimer = null;
        if (pixoState.open) {
          setAvatarSprite(pixoState.typing ? pixoState.mouthOpen : false);
          if (!pixoState.cheerTimer) setAvatarPose(pixoState.typing ? 'talking' : 'idle');
        }
      }, 320);
    });
  }

  // Snap Pixo cleanly to her active target on every viewport resize
  window.addEventListener('resize', () => {
    if (!pixoState.open) return;
    if (pixoState.fullText) lockPixoTextHeight(pixoState.fullText);
    syncPixoPlacement(true);
  });
}
