import { SFX } from '../audio.js';
import {
  editorModal,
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
  showToast
} from '../dom.js';
import { state } from '../state.js';
import { savePrefsNow } from '../storage.js';
import { closeTopbarPopovers, positionTopbarPopover, toggleMenusHidden } from './topbar.js';
import { hideUiTooltip } from './tooltips.js';

const PIXO_IDLE_SRC = 'assets/pixo_idle.png';
const PIXO_TALK_SRC = 'assets/pixo_talk.png';

/* =========================================================================
   PIXO INTERACTIVE GUIDED TOUR & CREATIVE TIP DECK
   Informative 7-step hands-on walkthrough covering movement, viewport tools,
   BUILD mode, Create Studio, stamping/quick-edit, PLAY testing, and Worlds /
   individual export-import. Non-blocking with BACK/NEXT, clickable dots, and
   comfortable post-typing pacing so players never feel rushed.
   ========================================================================= */
const TOUR_STEPS = [
  {
    id: 'move_act',
    title: 'MOVE & ACT',
    text: "HI, I'M PIXO! WALK WITH A/D AND JUMP WITH W TO EXPLORE. PRESS SPACE NEAR SIGNS, SWITCHES, DOORS, OR SEATS TO INTERACT, AND PRESS ENTER TO TALK IN A SPEECH BUBBLE!",
    hint: 'A/D MOVE · W JUMP · SPACE INTERACT · ENTER CHAT',
    tasks: [
      { id: 'walk', label: 'WALK (A/D)' },
      { id: 'jump', label: 'JUMP (W)' }
    ]
  },
  {
    id: 'view_controls',
    title: 'CAMERA & VIEW',
    text: 'SCROLL, PINCH, OR PRESS +/- TO ZOOM 1X-5X! HIT TAB ANYTIME TO HIDE ALL MENUS FOR FULL SCREEN, AND HOLD SPACE+DRAG (OR MIDDLE-DRAG) IN BUILD MODE TO PAN.',
    hint: 'SCROLL / +/- ZOOM · TAB FULL SCREEN · SPACE+DRAG PAN',
    tasks: [
      { id: 'view', label: 'ZOOM OR PRESS TAB' }
    ]
  },
  {
    id: 'build_mode',
    title: 'BUILD MODE',
    text: 'PRESS B (OR CLICK BUILD UP TOP) TO PAUSE PHYSICS AND OPEN BUILD TOOLS: STAMP, BOX, LINE, ERASE, PLUS MORE FOR SPAWN, BLUEPRINT WIRES (6), AND PHYSICS ROPES (7)!',
    hint: 'B BUILD · 1-4 DRAW · 6 WIRES · 7 ROPES · CTRL+Z UNDO',
    tasks: [
      { id: 'build', label: 'ENTER BUILD MODE (B)' }
    ]
  },
  {
    id: 'create_sprite',
    title: 'CREATE STUDIO',
    text: 'CLICK + CREATE ON THE RIGHT TO DRAW YOUR OWN PIXEL ART! PICK FROM 30+ TYPES - SOLIDS, WATER, LIGHTS, WEATHER, FARBACKS, CAMERAS, SIGNS, SWITCHES, OR BODIES - THEN HIT SAVE!',
    hint: 'B PENCIL · E ERASER · G FILL · I PICK · CTRL+C/V PASTE',
    tasks: [
      { id: 'editorOpen', label: 'OPEN + CREATE' },
      { id: 'editorSave', label: 'SAVE A CREATION' }
    ]
  },
  {
    id: 'stamp_edit',
    title: 'STAMP & EDIT',
    text: 'CLICK THE WORLD TO STAMP YOUR CREATION! PRESS R/X OR RIGHT-CLICK TO ROTATE OR FLIP IT, CTRL+CLICK ERASES INSTANTLY, Q PUTS IT AWAY, AND DOUBLE-CLICK ANY PLACED BLOCK TO PICK IT UP!',
    hint: 'CLICK STAMP · R/X/RMB TURN · CTRL+CLICK ERASE · Q STOW',
    tasks: [
      { id: 'placeTile', label: 'STAMP A BLOCK' }
    ]
  },
  {
    id: 'play_test',
    title: 'TEST IN PLAY',
    text: 'PRESS B TO JUMP BACK INTO PLAY MODE AND BRING PHYSICS, WATER, LIGHTS, CAMERAS, AND MACHINES TO LIFE! HOLD S WHILE IDLE FOR MOTIONS, OR OPEN THE TOP-RIGHT MENU FOR GRAVITY & SLOW-MO.',
    hint: 'B PLAY · S MOTIONS · SPACE ACT · MENU FOR WORLD RULES',
    tasks: [
      { id: 'play', label: 'RETURN TO PLAY (B)' }
    ]
  },
  {
    id: 'worlds_wrap',
    title: 'WORLDS & EXTRAS',
    text: 'CLICK WORLD 1 UP TOP TO CREATE, SWITCH, OR EXPORT & IMPORT INDIVIDUAL WORLDS! HOVER ANY BUTTON AND I WILL EXPLAIN IT - OR CLICK ? UP TOP ANYTIME FOR TIPS AND TO REPLAY THIS TOUR!',
    hint: 'WORLD MENU -> EXP / IMPORT WORLD · ? -> TIPS & GUIDE',
    tasks: []
  }
];

const PIXO_TIPS = [
  'FRAME CINEMATIC SHOTS WITH THE CAMERA TYPE! GAME CAMERA LOCKS & ZOOMS WHEN NEARBY, MOVIE CAMERA ADDS CINEMA BARS, AND YOU CAN WIRE EITHER TO SWITCHES OR SENSORS!',
  'SHARE SINGLE WORLDS! OPEN THE WORLD MENU UP TOP AND CLICK EXP ON ANY WORLD CARD TO EXPORT JUST THAT WORLD + ITS SPRITES, OR IMPORT WORLD TO ADD ONE SAFELY!',
  'DOUBLE-CLICK ANY BLOCK IN PLAY OR BUILD MODE TO PICK IT UP! PRESS Q TO PUT IT AWAY.',
  'MAKE ALIVE PROPS WITH THING SUBTYPES: FURRY BENDS & SHEDS PARTICLES ON LAND, DRIFTY FLOATS & GETS PUSHED AROUND, AND CLOTHY BILLOWS!',
  'CHANGING THING MAKES 2-CELL PROPS: LOOP, TRIGGER WITH SOUND ON TOUCH, LIVELY, CAMERA-GLIMMERING SPARKLING, OR AN ITEM THROWER!',
  'PAINT CUSTOM PARALLAX WORLDS WITH FARBACK! ZOOM THE CANVAS, HOLD ALT TO FILL, SHIFT TO PICK, CTRL TO MOVE, OR STAMP SAVED SPRITES.',
  'WEATHER OBJECTS LIKE RAIN, WIND, SNOW, AND STARS RENDER IN FRONT OF FARBACKS AND PLAY LIVE AMBIENT SOUNDS NEARBY!',
  'WIRE SWITCHES TO DOORS, PISTONS, OR CAMERAS! IN BUILD MODE, OPEN MORE -> WIRES (6) AND DRAG FROM SWITCH TO TARGET.',
  'TURN ANY BLOCK OR PROP INTO A CHAIR OR BED! PICK SIT OR LAY UNDER SEAT IN THE DRAWING EDITOR.',
  'MAKE YOUR OWN CHARACTER WITH THE BODY TYPE, THEN DRAW FUN POSES (MOTIONS) AND PRESS S TO USE THEM!',
  'TOSS CRATES, BOUNCY BALLS, AND BOMBS! USE PHYSICS PROP, AND TIE THEM TOGETHER WITH ROPES (7).',
  'TRY DYNAMIC OBJECTS FOR SPINNING SIGNS, SWAYING TREES, OR FLOATING PETS - JUST CLICK A 1-CLICK RECIPE!',
  'WHILE BUILDING: RIGHT-CLICK TURNS OR FLIPS BLOCKS, AND CTRL+CLICK ERASES WITHOUT SWITCHING TOOLS!',
  'WANT ZERO GRAVITY OR SLOW MOTION? OPEN THE MENU ICON AT THE TOP RIGHT TO PLAY WITH WORLD RULES!',
  'PRESS ENTER IN PLAY MODE TO SAY SOMETHING IN A SPEECH BUBBLE - YOU CAN EVEN TRIGGER POSES BY WORDS!',
  'PREFER A QUIET SCREEN? CLICK ? AT THE TOP RIGHT TO TOGGLE HOVER TIPS OFF OR ON ANYTIME!'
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
  highlightedEl: null,
  pointerEl: null
};

function ensurePixoPointerEl() {
  if (pixoState.pointerEl && pixoState.pointerEl.isConnected) return pixoState.pointerEl;
  const el = document.createElement('div');
  el.id = 'pixoTargetPointer';
  el.className = 'pixo-target-pointer';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '<span>CLICK + CREATE</span><svg class="pixo-target-pointer-arrow" viewBox="0 0 12 12"><path fill="currentColor" d="M2 5h5V3l4 3-4 3V7H2z"/></svg>';
  document.body.appendChild(el);
  pixoState.pointerEl = el;
  return el;
}

function clearPixoHighlight() {
  if (pixoState.highlightedEl) {
    pixoState.highlightedEl.classList.remove('pixo-tour-highlight');
    pixoState.highlightedEl = null;
  }
  if (pixoState.pointerEl) {
    pixoState.pointerEl.classList.remove('show');
  }
}

function positionPixoPointer(targetEl) {
  if (!targetEl || !targetEl.isConnected) {
    clearPixoHighlight();
    return;
  }
  const rect = targetEl.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0 || state.menusHidden) {
    if (pixoState.pointerEl) pixoState.pointerEl.classList.remove('show');
    return;
  }
  const ptr = ensurePixoPointerEl();
  const pw = ptr.offsetWidth || 148;
  const left = Math.max(8, Math.round(rect.left - pw - 12));
  const top = Math.round(rect.top + rect.height * 0.5);
  ptr.style.left = `${left}px`;
  ptr.style.top = `${top}px`;
  ptr.classList.add('show');
}

function syncPixoHighlight() {
  const step = (pixoState.open && pixoState.mode === 'tour') ? TOUR_STEPS[pixoState.stepIdx] : null;
  const editorIsOpen = Boolean(editorModal && editorModal.classList.contains('open'));
  const shouldHighlightCreate = Boolean(
    step &&
    step.id === 'create_sprite' &&
    !pixoState.completedTasks.has('editorOpen') &&
    !editorIsOpen &&
    openCreateBtn
  );

  if (!shouldHighlightCreate) {
    clearPixoHighlight();
    return;
  }

  if (state.menusHidden) {
    toggleMenusHidden();
  }

  if (pixoState.highlightedEl && pixoState.highlightedEl !== openCreateBtn) {
    pixoState.highlightedEl.classList.remove('pixo-tour-highlight');
  }
  pixoState.highlightedEl = openCreateBtn;
  openCreateBtn.classList.add('pixo-tour-highlight');
  positionPixoPointer(openCreateBtn);
  requestAnimationFrame(() => {
    if (pixoState.highlightedEl === openCreateBtn) {
      positionPixoPointer(openCreateBtn);
    }
  });
}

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
  // Force reflow when re-triggering one-shot animation classes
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

function scheduleClearedAdvance() {
  clearTimeout(pixoState.autoAdvanceTimer);
  pixoState.autoAdvanceTimer = setTimeout(() => {
    pixoState.autoAdvanceTimer = null;
    if (pixoState.open && pixoState.mode === 'tour' && pixoState.stepCleared) {
      goToStep(pixoState.stepIdx + 1);
    }
  }, 2200);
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
      // Swap between pixo_talk.png and pixo_idle.png cleanly every 2 characters while typing
      if (pixoState.mouthTick % 2 === 1) {
        pixoState.mouthOpen = !pixoState.mouthOpen;
        setAvatarSprite(pixoState.mouthOpen);
      }
      if (pixoState.typedCount % 2 === 1) {
        SFX.playPixoVoice(pixoState.typedCount);
      }
    } else {
      // Rest briefly with mouth closed on spaces & punctuation
      pixoState.mouthOpen = false;
      setAvatarSprite(false);
    }

    const delay = (ch === '!' || ch === '.' || ch === '?') ? 95 : (ch === ',' ? 62 : 22);
    pixoState.typeTimer = setTimeout(tick, delay);
  };

  pixoState.typeTimer = setTimeout(tick, 40);
}

function renderTipChrome() {
  if (pixoStepBadge) {
    pixoStepBadge.textContent = `TIP ${pixoState.tipIdx + 1}/${PIXO_TIPS.length}`;
  }
  if (pixoHintLine) pixoHintLine.textContent = '';
  if (pixoTasks) pixoTasks.innerHTML = '';
  if (pixoDots) {
    pixoDots.innerHTML = '';
    const dotCount = Math.min(7, PIXO_TIPS.length);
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
  if (pixoStepBadge) {
    pixoStepBadge.textContent = `${pixoState.stepIdx + 1}/${TOUR_STEPS.length} · ${step.title || ''}`.trim();
  }
  if (pixoHintLine) {
    pixoHintLine.textContent = step.hint || '';
  }

  if (pixoTasks) {
    pixoTasks.innerHTML = '';
    for (let i = 0; i < step.tasks.length; i++) {
      const task = step.tasks[i];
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
    pixoNextBtn.textContent = isLast ? "LET'S BUILD!" : 'NEXT';
  }
}

function goToStep(idx) {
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
  renderStepChrome();
  startTypewriter(step.text);
  syncPixoHighlight();

  // Cleanly acknowledge if the player is already in the target mode without skipping the explanation
  if (step.id === 'build_mode' && state.mode === 'BUILD') {
    markStepTaskDone('build');
  } else if (step.id === 'play_test' && state.mode === 'PLAY') {
    markStepTaskDone('play');
  }
}

function showPixoTipAt(idx) {
  clearTimers();
  clearPixoHighlight();
  pixoState.mode = 'tip';
  pixoState.tipIdx = ((idx % PIXO_TIPS.length) + PIXO_TIPS.length) % PIXO_TIPS.length;
  renderTipChrome();
  startTypewriter(PIXO_TIPS[pixoState.tipIdx]);
}

export function openPixoTips(advance = false) {
  if (!pixoBuddy) return;
  if (pixoPopover) pixoPopover.classList.remove('open');
  const nextIdx = (pixoState.open && pixoState.mode === 'tip' && advance)
    ? pixoState.tipIdx + 1
    : (advance ? pixoState.tipIdx + 1 : pixoState.tipIdx);
  pixoState.open = true;
  pixoState.mode = 'tip';
  pixoBuddy.classList.add('open');
  document.body.classList.add('pixo-open');
  setAvatarSprite(false);
  updatePixoUI();
  showPixoTipAt(nextIdx);
}

function markStepTaskDone(taskId) {
  if (!pixoState.open || pixoState.mode !== 'tour' || pixoState.stepCleared) return;
  const step = TOUR_STEPS[pixoState.stepIdx];
  if (!step || step.tasks.length === 0) return;
  if (!step.tasks.some(t => t.id === taskId)) return;
  if (pixoState.completedTasks.has(taskId)) return;

  pixoState.completedTasks.add(taskId);
  renderStepChrome();
  syncPixoHighlight();

  const allDone = step.tasks.every(t => pixoState.completedTasks.has(t.id));
  if (allDone) {
    pixoState.stepCleared = true;
    triggerPixoCheer(true);
    if (!pixoState.typing) {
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
  pixoState.open = true;
  pixoState.mode = 'tour';
  pixoBuddy.classList.add('open');
  document.body.classList.add('pixo-open');
  setAvatarSprite(false);
  updatePixoUI();
  goToStep(0);
}

export function closePixoTour(markDone = true, showHint = false) {
  clearTimers();
  clearPixoHighlight();
  const wasTour = pixoState.mode === 'tour';
  pixoState.open = false;
  pixoState.typing = false;
  setAvatarSprite(false);
  setAvatarPose('idle');
  if (pixoBuddy) pixoBuddy.classList.remove('open');
  document.body.classList.remove('pixo-open');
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

export function notifyPixoEvent(eventName) {
  if (!pixoState.open || pixoState.mode !== 'tour') return;
  if (eventName === 'tab' && pixoState.highlightedEl) {
    requestAnimationFrame(() => {
      if (pixoState.highlightedEl) positionPixoPointer(pixoState.highlightedEl);
    });
  }
  const step = TOUR_STEPS[pixoState.stepIdx];
  if (!step) return;

  if (step.id === 'move_act') {
    if (eventName === 'walk') markStepTaskDone('walk');
    else if (eventName === 'jump') markStepTaskDone('jump');
  } else if (step.id === 'view_controls') {
    if (eventName === 'zoom' || eventName === 'tab') markStepTaskDone('view');
  } else if (step.id === 'build_mode') {
    if (eventName === 'build') markStepTaskDone('build');
  } else if (step.id === 'create_sprite') {
    if (eventName === 'editorOpen') markStepTaskDone('editorOpen');
    else if (eventName === 'editorSave') {
      pixoState.completedTasks.add('editorOpen');
      markStepTaskDone('editorSave');
    }
  } else if (step.id === 'stamp_edit') {
    if (eventName === 'placeTile') markStepTaskDone('placeTile');
  } else if (step.id === 'play_test') {
    if (eventName === 'play') markStepTaskDone('play');
  }
}

export function initPixoUI(ownsSession = true) {
  preloadPixoSprites();
  updatePixoUI();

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

  // First-time visitors meet Pixo immediately after finishing the one-time Start Screen PLAY intro
  window.addEventListener('resize', () => {
    if (pixoState.highlightedEl) positionPixoPointer(pixoState.highlightedEl);
  });
}
