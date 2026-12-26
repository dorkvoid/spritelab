import { SFX } from '../audio.js';
import {
  defaultInteractOpts,
  INTERACT_DEFAULT_SIZE,
  INTERACT_MAX_REFS,
  isGearType,
  TILE
} from '../constants.js';
import {
  closeIntStudioBtn,
  closeIntStudioX,
  editorInteractOptsWrap,
  intAddRuleBtn,
  intAffectsBelowCheck,
  intBuilderPane,
  intClimbCheck,
  intCodeChips,
  interactAttrNote,
  interactCelTabs,
  interactingStudioModal,
  interactInspectorBelowCheck,
  interactInspectorBristlingCheck,
  interactInspectorBubblyCheck,
  interactInspectorDrippingCheck,
  interactInspectorFacesAwayCheck,
  interactInspectorHotCheck,
  interactInspectorNoAutoBackCheck,
  interactInspectorNonFlipCheck,
  interactInspectorShinyCheck,
  interactInspectorSlowCheck,
  interactInspectorSolidCheck,
  interactInspectorSteadyCheck,
  interactInspectorSteamyCheck,
  interactInspectorSummary,
  interactInspectorUnnamedCheck,
  intFacesAwayCheck,
  intFontSelect,
  intGuidePane,
  intLinkedRefsList,
  intNoAutoBackCheck,
  intNonFlipCheck,
  intRangeSelect,
  intRecipeGrid,
  intRecipeHint,
  intRedoBtn,
  intRefCatBar,
  intRefLibraryGrid,
  intRefSearchInput,
  intRefsPane,
  intRuleActSelect,
  intRuleActVal,
  intRuleActValField,
  intRuleActValLbl,
  intRuleRefField,
  intRuleRefLbl,
  intRuleRefSelect,
  intRuleSoundField,
  intRuleSoundPlayBtn,
  intRuleSoundSelect,
  intRulesList,
  intRuleSpeech,
  intRuleTrigSelect,
  intRuleTrigVal,
  intRuleTrigValField,
  intRuleTrigValLbl,
  intScriptInput,
  intScriptPane,
  intScriptStatus,
  intSimActBtn,
  intSimApproachBtn,
  intSimArrivesBtn,
  intSimChatInput,
  intSimGiveBtn,
  intSimGiveSelect,
  intSimMemoryBox,
  intSimNearBtn,
  intSimReachBtn,
  intSimResetBtn,
  intSimSayBtn,
  intSlowCheck,
  intSolidCheck,
  intSteadyCheck,
  intStudioNamePill,
  intStudioPreviewCanvas,
  intStudioRefsPill,
  intStudioRulesPill,
  intTabBuilderBtn,
  intTabGuideBtn,
  intTabRefsBtn,
  intTabScriptBtn,
  intUndoBtn,
  intUnnamedCheck,
  intVisualStatusBadge,
  openInteractStudioBtn,
  spriteNameInput
} from '../dom.js';
import { emitWorldEvent } from '../events.js';
import { compileDynamicProgram, drawDynamicSpriteToThumb, evaluateDynamicFrame } from '../dynamicEngine.js';
import {
  compileInteractingProgram,
  createInteractingMemory,
  deleteInteractScriptLine,
  drawInteractingAmbientPreviewFX,
  evalInteractingAutoFrame,
  evaluateInteractingEvent,
  extractVisualRuleSummaries,
  formatVisualInteractRule,
  INTERACT_RECIPES,
  INTERACT_SOUND_NAMES,
  resolveTextPlaceholders
} from '../interactingEngine.js';
import { extractMediaUrlToken, getActiveMediaInfo, parseMediaLink, playMediaLink, stopMediaPlayer } from '../mediaPlayer.js';
import { drawDefaultWireframe } from '../renderer.js';
import { getActiveWorld, getSpriteById, state } from '../state.js';
import { closeOpenCustomSelect, syncCustomSelect } from '../ui/selects.js';
import { clamp, hasAnyPixel, pixelsToCanvas } from '../utils.js';
import { markEditorDirty } from './draft.js';
import { refreshEditorAll, renderEditorPreview, syncInteractCelTabStates, updatePreviewHeaderUI } from './render.js';
import { clearEditorSelection, getCompositeFramePixels } from './selection.js';
import { editor, isInteractingFixedTwoMode, setEditorMsg } from './state.js';
import { createStudioHistory } from './studioHistory.js';

/* =========================================================================
   SPACIOUS POP-OUT INTERACTING STUDIO WORKSPACE
   Mirrors Dynamic Studio & Farback Studio with interactive logic
   rule building, scripting, sprite references, guide & live sandbox tester.
   ========================================================================= */

const intHistory = createStudioHistory(60);
let intScriptDebounceTimer = null;
let refFilterCat = 'ALL';

function snapInteractOpts() {
  const o = editor.interactOpts || defaultInteractOpts();
  return {
    script: String(o.script || ''),
    solid: Boolean(o.solid),
    affectsBelow: Boolean(o.affectsBelow),
    steadyChange: Boolean(o.steadyChange),
    slowChange: Boolean(o.slowChange),
    nonFlipping: Boolean(o.nonFlipping),
    facesAway: Boolean(o.facesAway),
    unnamed: Boolean(o.unnamed),
    climbable: Boolean(o.climbable),
    noAutoBack: Boolean(o.noAutoBack),
    fxHot: Boolean(o.fxHot),
    fxSteamy: Boolean(o.fxSteamy),
    fxBubbly: Boolean(o.fxBubbly),
    fxShiny: Boolean(o.fxShiny),
    fxBristling: Boolean(o.fxBristling),
    fxDripping: Boolean(o.fxDripping),
    font: o.font || 'BLACKWHITE',
    range: Number(o.range) || 4,
    refs: Array.isArray(o.refs) ? o.refs.map(r => ({ id: r.id, name: r.name })) : []
  };
}

function pushIntUndo() {
  if (intScriptDebounceTimer) {
    clearTimeout(intScriptDebounceTimer);
    intScriptDebounceTimer = null;
  }
  intHistory.push(snapInteractOpts());
  intHistory.syncButtons(intUndoBtn, intRedoBtn);
}

export function undoInteractingStudio() {
  if (!editor.interactOpts) return false;
  if (intScriptDebounceTimer) {
    clearTimeout(intScriptDebounceTimer);
    intScriptDebounceTimer = null;
  }
  const prev = intHistory.undo(snapInteractOpts());
  if (!prev) { SFX.playError(); return false; }
  editor.interactOpts = prev;
  if (intScriptInput) intScriptInput.value = prev.script || '';
  updateInteractingOptionsUI();
  renderReferencesUI();
  renderInteractingStudioPreview();
  markEditorDirty();
  SFX.playButton('soft');
  setEditorMsg('UNDO INTERACTING');
  return true;
}

export function redoInteractingStudio() {
  if (!editor.interactOpts) return false;
  if (intScriptDebounceTimer) {
    clearTimeout(intScriptDebounceTimer);
    intScriptDebounceTimer = null;
  }
  const next = intHistory.redo(snapInteractOpts());
  if (!next) { SFX.playError(); return false; }
  editor.interactOpts = next;
  if (intScriptInput) intScriptInput.value = next.script || '';
  updateInteractingOptionsUI();
  renderReferencesUI();
  renderInteractingStudioPreview();
  markEditorDirty();
  SFX.playButton('soft');
  setEditorMsg('REDO INTERACTING');
  return true;
}

export function handleInteractingStudioKeydown(e, inTextField = false) {
  if (!isInteractingStudioOpen()) return false;
  if (e.key === 'Escape') {
    e.preventDefault();
    closeInteractingStudio();
    return true;
  }
  if (inTextField) return false;
  if ((e.ctrlKey || e.metaKey) && !e.altKey) {
    if (e.code === 'KeyZ') {
      e.preventDefault();
      if (e.shiftKey) redoInteractingStudio(); else undoInteractingStudio();
      return true;
    }
    if (e.code === 'KeyY') {
      e.preventDefault();
      redoInteractingStudio();
      return true;
    }
    return false;
  }
  if (e.altKey || e.repeat) return false;
  if (e.key === '1') { e.preventDefault(); setInteractingStudioTab('builder'); SFX.playButton('soft'); return true; }
  if (e.key === '2') { e.preventDefault(); setInteractingStudioTab('script'); SFX.playButton('soft'); return true; }
  if (e.key === '3') { e.preventDefault(); setInteractingStudioTab('refs'); SFX.playButton('soft'); return true; }
  if (e.key === '4') { e.preventDefault(); setInteractingStudioTab('guide'); SFX.playButton('soft'); return true; }
  return false;
}

const sim = {
  memory: createInteractingMemory(),
  playerStates: new Set(),
  playerNumbers: Object.create(null),
  possessions: new Set(),
  holdName: '',
  wearName: '',
  frameIdx: 0,
  manualFrameSet: false,
  bubble: null,       // { text, thought, font, createdAt, duration }
  playerBubble: null, // { text, createdAt, duration }
  actionNote: '',
  actionNoteUntil: 0,
  rumbleUntil: 0,
  wireFlashUntil: 0,
  bumpOffset: { x: 0, y: 0, vx: 0, vy: 0 }
};

export function isInteractingStudioOpen() {
  return Boolean(interactingStudioModal && interactingStudioModal.classList.contains('open'));
}

function resetSandbox(silent = false) {
  sim.memory = createInteractingMemory();
  sim.playerStates.clear();
  sim.playerNumbers = Object.create(null);
  sim.possessions.clear();
  sim.holdName = '';
  sim.wearName = '';
  sim.frameIdx = 0;
  sim.manualFrameSet = false;
  sim.bubble = null;
  sim.playerBubble = null;
  sim.actionNote = '';
  sim.actionNoteUntil = 0;
  sim.rumbleUntil = 0;
  sim.wireFlashUntil = 0;
  sim.bumpOffset = { x: 0, y: 0, vx: 0, vy: 0 };
  const curMedia = getActiveMediaInfo();
  if (curMedia && curMedia.sourceKey === '__int_preview__') stopMediaPlayer();
  updateSimMemoryReadout();
  renderInteractingStudioPreview();
  if (!silent) SFX.playButton('soft');
}

export function openInteractingStudio(tab = null) {
  if (!interactingStudioModal || editor.type !== 'INTERACTING') return;
  closeOpenCustomSelect(false);
  if (tab) editor.interactStudioTab = tab;
  if (!editor.interactOpts) editor.interactOpts = defaultInteractOpts();
  intHistory.reset(snapInteractOpts());
  interactingStudioModal.classList.add('open');
  resetSandbox(true);
  updateInteractingOptionsUI();
  renderInteractingStudioPreview();
  SFX.playMenuSwipe(false);
}

export function closeInteractingStudio(silent = false) {
  if (!interactingStudioModal) return false;
  const wasOpen = interactingStudioModal.classList.contains('open');
  if (!wasOpen) return false;
  closeOpenCustomSelect(false);
  if (SFX.getCustomMusicId() === '__int_preview__') SFX.stopCustomMusic();
  const curMedia = getActiveMediaInfo();
  if (curMedia && curMedia.sourceKey === '__int_preview__') stopMediaPlayer();
  interactingStudioModal.classList.remove('open');
  updateInteractingOptionsUI();
  renderEditorPreview();
  if (!silent) SFX.playMenuSwipe(true);
  return true;
}

export function setInteractingStudioTab(tab) {
  const valid = tab === 'script' || tab === 'refs' || tab === 'guide' ? tab : 'builder';
  editor.interactStudioTab = valid;
  if (intTabBuilderBtn) intTabBuilderBtn.classList.toggle('active', valid === 'builder');
  if (intTabScriptBtn) intTabScriptBtn.classList.toggle('active', valid === 'script');
  if (intTabRefsBtn) intTabRefsBtn.classList.toggle('active', valid === 'refs');
  if (intTabGuideBtn) intTabGuideBtn.classList.toggle('active', valid === 'guide');
  if (intBuilderPane) intBuilderPane.classList.toggle('active', valid === 'builder');
  if (intScriptPane) intScriptPane.classList.toggle('active', valid === 'script');
  if (intRefsPane) intRefsPane.classList.toggle('active', valid === 'refs');
  if (intGuidePane) intGuidePane.classList.toggle('active', valid === 'guide');
  if (valid === 'script' && intScriptInput) {
    intScriptInput.value = (editor.interactOpts && editor.interactOpts.script) || '';
    syncInteractScriptStatus(intScriptInput.value);
  } else if (valid === 'refs') {
    renderReferencesUI();
  }
}

function getLinkedRefSprites() {
  const opts = editor.interactOpts || defaultInteractOpts();
  const list = [];
  for (let i = 0; i < (opts.refs || []).length; i++) {
    const r = opts.refs[i];
    const sp = getSpriteById(r.id);
    if (sp) list.push({ id: sp.id, name: sp.name, sprite: sp });
  }
  return list;
}

function findRefSpriteByName(needle) {
  const clean = String(needle || '').trim().toLowerCase();
  if (!clean) return null;
  const linked = getLinkedRefSprites();
  for (const r of linked) {
    if (r.name.toLowerCase() === clean) return r.sprite;
  }
  for (const r of linked) {
    if (r.name.toLowerCase().includes(clean)) return r.sprite;
  }
  // Friendly fallback across saved sprites
  for (const sp of state.sprites) {
    if (sp.name.toLowerCase() === clean) return sp;
  }
  return null;
}

function syncInteractScriptStatus(scriptStr) {
  const prog = compileInteractingProgram(scriptStr);
  const opts = editor.interactOpts || defaultInteractOpts();
  const refCount = (opts.refs && opts.refs.length) || 0;
  const isErr = prog.errors.length > 0;
  const ctxNote = prog.contextCount > 0 ? ` | ${prog.contextCount} CTX` : '';
  const mkNote = prog.markerCount > 0 ? ` | ${prog.markerCount} MARKER${prog.markerCount === 1 ? '' : 'S'}` : '';
  const okTxt = prog.ruleCount === 0
    ? 'EMPTY - DEFAULT TOGGLE/CYCLE MODE'
    : `OK - ${prog.ruleCount} RULE${prog.ruleCount === 1 ? '' : 'S'}${ctxNote}${mkNote}`;
  const msg = isErr ? prog.errors[0] : okTxt;
  const cls = isErr ? 'err' : 'ok';

  if (intScriptStatus) {
    intScriptStatus.textContent = msg;
    intScriptStatus.className = 'dyn-script-status ' + cls;
  }
  if (intVisualStatusBadge) {
    intVisualStatusBadge.textContent = isErr ? 'CHECK SCRIPT' : `${prog.ruleCount} RULE${prog.ruleCount === 1 ? '' : 'S'}`;
    intVisualStatusBadge.className = 'dyn-script-status-mini ' + cls;
  }
  if (intStudioRulesPill) {
    intStudioRulesPill.textContent = `${prog.ruleCount} RULE${prog.ruleCount === 1 ? '' : 'S'}`;
  }
  if (intStudioRefsPill) {
    intStudioRefsPill.textContent = `${refCount} REF${refCount === 1 ? '' : 'S'}`;
  }
  if (interactInspectorSummary) {
    if (isErr) {
      interactInspectorSummary.textContent = 'SCRIPT ISSUE · OPEN STUDIO';
    } else if (prog.ruleCount === 0) {
      const modeLbl = isInteractingFixedTwoMode()
        ? (opts.steadyChange ? '2-FRAME · STEADY' : '2-FRAME · LIVELY')
        : (editor.subType || 'TOGGLE');
      interactInspectorSummary.textContent = opts.solid ? `${modeLbl} · SOLID` : modeLbl;
    } else {
      const extras = [];
      if (refCount > 0) extras.push(`${refCount} REF${refCount === 1 ? '' : 'S'}`);
      if (opts.solid) extras.push('SOLID');
      interactInspectorSummary.textContent = `${prog.ruleCount} RULE${prog.ruleCount === 1 ? '' : 'S'}${extras.length ? ' · ' + extras.join(' · ') : ''}`;
    }
  }
  return prog;
}

function updateSimMemoryReadout() {
  if (!intSimMemoryBox) return;
  const parts = [];
  const ctx = sim.memory.contextId || '__global__';
  if (ctx === '__global__') parts.push('CTX: GLOBAL');
  else if (ctx.startsWith('marker:')) parts.push(`CTX: #${ctx.slice(7).toUpperCase()}`);
  else parts.push('CTX: SUB-TOPIC');

  if (sim.memory.states.size > 0) {
    parts.push('IS: ' + Array.from(sim.memory.states).slice(0, 3).join(', ').toUpperCase());
  }
  if (sim.playerStates.size > 0) {
    parts.push('THEY: ' + Array.from(sim.playerStates).slice(0, 3).join(', ').toUpperCase());
  }
  const pNums = Object.entries(sim.playerNumbers);
  if (pNums.length > 0) {
    parts.push(pNums.slice(0, 2).map(([k, v]) => `${k.toUpperCase()}=${v}`).join(' '));
  }
  if (sim.memory.has.size > 0) {
    parts.push('HAS: ' + Array.from(sim.memory.has).slice(0, 2).join(', ').toUpperCase());
  }
  intSimMemoryBox.textContent = parts.join(' | ');
}

function buildSimWorldCtx() {
  const w = getActiveWorld();
  return {
    now: state.uiTime,
    playerName: 'Player',
    areaName: (w && w.name) || 'WORLD',
    playerStates: sim.playerStates,
    playerNumbers: sim.playerNumbers,
    possessions: sim.possessions,
    holdName: sim.holdName,
    wearName: sim.wearName,
    mountName: '',
    bodyName: '',
    attachedName: '',
    sitting: false,
    lying: false,
    playerVx: 0,
    playerVy: 0
  };
}

function executeSimStep(step, opts) {
  const worldCtx = buildSimWorldCtx();
  let fontOverride = null;
  let playedMedia = false;

  for (const act of (step.actions || [])) {
    if (act.type === 'set-state') {
      if (act.state === '*') {
        if (!act.set) sim.memory.states.clear();
      } else if (act.set) {
        sim.memory.states.add(act.state);
      } else {
        sim.memory.states.delete(act.state);
      }
    } else if (act.type === 'clear-has') {
      if (act.item === '*') sim.memory.has.clear();
      else sim.memory.has.delete(act.item);
    } else if (act.type === 'they-are') {
      if (act.state === '*') {
        if (!act.set) sim.playerStates.clear();
      } else if (act.set) {
        sim.playerStates.add(act.state);
      } else {
        sim.playerStates.delete(act.state);
      }
    } else if (act.type === 'they-possess') {
      const nm = act.item.toLowerCase();
      if (nm === '*') {
        if (!act.set) sim.possessions.clear();
      } else if (act.set) {
        sim.possessions.add(nm);
      } else {
        sim.possessions.delete(nm);
      }
    } else if (act.type === 'math') {
      const rhsVal = Number(resolveTextPlaceholders(act.rhs, sim.memory, worldCtx));
      if (Number.isFinite(rhsVal)) {
        const bag = act.scope === 'player' ? sim.playerNumbers : sim.memory.numbers;
        const cur = Number(bag[act.varName] || 0);
        let next = cur;
        if (act.op === '+') next = cur + rhsVal;
        else if (act.op === '-') next = cur - rhsVal;
        else if (act.op === '*') next = cur * rhsVal;
        else if (act.op === '/') next = rhsVal !== 0 ? cur / rhsVal : cur;
        else if (act.op === '=') next = rhsVal;
        bag[act.varName] = Math.round(next);
      }
    } else if (act.type === 'gives') {
      const pick = act.items[Math.floor(Math.random() * act.items.length)] || '';
      const sp = findRefSpriteByName(pick);
      if (sp) {
        if (sp.type === 'HOLDABLE') sim.holdName = sp.name;
        else if (sp.type === 'WEARABLE') sim.wearName = sp.name;
        sim.possessions.add(sp.name.toLowerCase());
      }
      sim.actionNote = `GAVE ${pick.toUpperCase()}`;
      sim.actionNoteUntil = state.uiTime + 2.2;
      if (!act.silent) SFX.playPickup();
    } else if (act.type === 'removes') {
      if (act.target === 'holdable' || act.target === '*') sim.holdName = '';
      if (act.target === 'wearable' || act.target === '*') sim.wearName = '';
      sim.actionNote = `REMOVED ${act.target.toUpperCase()}`;
      sim.actionNoteUntil = state.uiTime + 1.8;
    } else if (act.type === 'plays') {
      const resolvedTarget = resolveTextPlaceholders(act.sound || '', sim.memory, worldCtx).trim();
      const mediaMode = act.mediaMode || 'auto';
      const media = parseMediaLink(resolvedTarget, { preferAudio: mediaMode === 'radio' });
      if (media) {
        playMediaLink(media, {
          sourceName: (spriteNameInput && spriteNameInput.value.trim()) || 'RADIO',
          key: '__int_preview__',
          mode: mediaMode,
          silent: true
        });
        playedMedia = true;
        sim.actionNote = `${mediaMode === 'radio' ? 'RADIO' : 'MEDIA'}: ${media.provider}`;
        sim.actionNoteUntil = state.uiTime + 2.4;
      } else if (mediaMode === 'radio' || mediaMode === 'video') {
        SFX.playError();
        sim.actionNote = 'INVALID MEDIA LINK';
        sim.actionNoteUntil = state.uiTime + 1.8;
      } else {
        const sndSp = findRefSpriteByName(resolvedTarget);
        if (sndSp && sndSp.type === 'SOUND' && sndSp.soundOpts) {
          SFX.playCustomSound(sndSp.soundOpts);
          sim.actionNote = `PLAYS SOUND: ${sndSp.name}`;
        } else if (sndSp && sndSp.type === 'MUSIC' && sndSp.musicOpts) {
          SFX.startCustomMusic(sndSp.musicOpts, '__int_preview__');
          sim.actionNote = `PLAYS MUSIC: ${sndSp.name}`;
        } else {
          SFX.playInteractSound(resolvedTarget);
          sim.actionNote = `SFX: ${resolvedTarget.toUpperCase()}`;
        }
        sim.actionNoteUntil = state.uiTime + 1.6;
      }
    } else if (act.type === 'stops') {
      SFX.stopCustomMusic();
      stopMediaPlayer();
      sim.actionNote = 'STOPPED MUSIC / RADIO';
      sim.actionNoteUntil = state.uiTime + 1.6;
    } else if (act.type === 'activates') {
      sim.memory.activatedWire = !sim.memory.activatedWire;
      sim.wireFlashUntil = state.uiTime + 1.4;
      SFX.playSwitch(sim.memory.activatedWire);
      sim.actionNote = `WIRE SIGNAL ${sim.memory.activatedWire ? 'ON' : 'OFF'}`;
      sim.actionNoteUntil = state.uiTime + 1.8;
    } else if (act.type === 'frame') {
      sim.frameIdx = act.index % Math.max(1, editor.frames.length);
      sim.manualFrameSet = true;
    } else if (act.type === 'frame-next') {
      sim.frameIdx = (sim.frameIdx + 1) % Math.max(1, editor.frames.length);
      sim.manualFrameSet = true;
    } else if (act.type === 'bumps') {
      const rad = (act.deg * Math.PI) / 180;
      const spd = (act.force / 100) * 140;
      sim.bumpOffset.vx = Math.cos(rad) * spd;
      sim.bumpOffset.vy = Math.sin(rad) * spd;
      SFX.playBounce(true);
      sim.actionNote = `BUMPS ${act.deg} DEG`;
      sim.actionNoteUntil = state.uiTime + 1.6;
    } else if (act.type === 'heals') {
      SFX.playInteractSound('heal');
      sim.actionNote = `HEALS +${act.amount} HP`;
      sim.actionNoteUntil = state.uiTime + 1.8;
    } else if (act.type === 'harms') {
      SFX.playInteractSound('hurt');
      sim.actionNote = `HARMS -${act.amount} HP`;
      sim.actionNoteUntil = state.uiTime + 1.8;
    } else if (act.type === 'rumbles') {
      sim.rumbleUntil = state.uiTime + Math.min(3, act.seconds);
      SFX.playInteractSound('rumble');
      sim.actionNote = `RUMBLES ${act.seconds}S`;
      sim.actionNoteUntil = state.uiTime + 1.8;
    } else if (act.type === 'timer') {
      sim.memory.timerStart = state.uiTime;
      sim.actionNote = 'TIMER STARTED';
      sim.actionNoteUntil = state.uiTime + 1.5;
    } else if (act.type === 'font') {
      if (act.once) fontOverride = act.font;
      else sim.memory.font = act.font;
    } else if (act.type === 'trigger-motion') {
      const dynSp = findRefSpriteByName(act.name);
      if (dynSp && dynSp.type === 'DYNAMIC') {
        const dur = (dynSp.dynamicOpts && dynSp.dynamicOpts.loopSec) || 2.5;
        sim.memory.activeDynamic = {
          id: dynSp.id,
          name: dynSp.name,
          startTime: state.uiTime,
          duration: dur,
          replaces: Boolean(dynSp.dynamicOpts && dynSp.dynamicOpts.replaces)
        };
        sim.actionNote = `PLAYS DYNAMIC: ${dynSp.name}`;
        sim.actionNoteUntil = state.uiTime + dur;
        SFX.playPickup();
      } else {
        sim.actionNote = `MOTION / TELL: /${act.name.toUpperCase()}`;
        sim.actionNoteUntil = state.uiTime + 1.8;
      }
    }
  }

  let spoken = resolveTextPlaceholders(step.text || '', sim.memory, worldCtx).trim();
  if (!playedMedia && spoken) {
    const urlToken = extractMediaUrlToken(spoken);
    if (urlToken) {
      const urlMedia = parseMediaLink(urlToken, { preferAudio: false });
      if (urlMedia) {
        playMediaLink(urlMedia, {
          sourceName: (spriteNameInput && spriteNameInput.value.trim()) || 'RADIO',
          key: '__int_preview__',
          mode: 'auto',
          silent: true
        });
        playedMedia = true;
        sim.actionNote = `MEDIA: ${urlMedia.provider}`;
        sim.actionNoteUntil = state.uiTime + 2.4;
        spoken = spoken.replace(urlToken, '').replace(/\s{2,}/g, ' ').trim();
      }
    }
  }
  if (spoken) {
    const fnt = fontOverride || sim.memory.font || opts.font || 'BLACKWHITE';
    sim.bubble = {
      text: spoken,
      thought: Boolean(step.thought),
      font: fnt,
      createdAt: state.uiTime,
      duration: 4.5
    };
    SFX.playPixoVoice((spoken.length + Math.floor(state.uiTime * 10)) % 12);
  }
  updateSimMemoryReadout();
}

function triggerSandboxEvent(ev) {
  const opts = editor.interactOpts || defaultInteractOpts();
  const prog = compileInteractingProgram(opts.script || '');
  if (prog.ruleCount === 0) {
    if (ev.type === 'act' || ev.type === 'touches') {
      const count = Math.max(1, editor.frames.length);
      sim.frameIdx = editor.subType === 'CYCLE' ? ((sim.frameIdx + 1) % count) : (count > 1 ? (sim.frameIdx === 0 ? 1 : 0) : 0);
      sim.actionNote = count > 1 ? `FRAME ${sim.frameIdx + 1} / ${count}` : 'NO SCRIPT YET (ADD RULES!)';
      sim.actionNoteUntil = state.uiTime + 2;
      SFX.playSwitch(sim.frameIdx > 0);
      renderInteractingStudioPreview();
    }
    return;
  }

  if (ev.type === 'hears') sim.memory.lastHeard = ev.text || '';
  if (ev.type === 'gets' && ev.itemName) {
    sim.memory.lastReceived = ev.itemName;
    sim.memory.has.add(ev.itemName.toLowerCase());
  }

  const worldCtx = buildSimWorldCtx();
  const res = evaluateInteractingEvent(prog, sim.memory, ev, worldCtx);
  if (!res || res.segments.length === 0) {
    if (ev.type === 'hears') {
      sim.actionNote = `NO MATCH FOR "${(ev.text || '').toUpperCase().slice(0, 16)}"`;
      sim.actionNoteUntil = state.uiTime + 1.6;
    } else if (ev.type === 'gets') {
      sim.actionNote = `NO GETS MATCH FOR ${(ev.itemName || '').toUpperCase()}`;
      sim.actionNoteUntil = state.uiTime + 1.6;
    } else if (ev.type === 'someone' && ev.sub === 'arrives') {
      sim.actionNote = 'NO ARRIVES RULE';
      sim.actionNoteUntil = state.uiTime + 1.4;
    } else {
      sim.actionNote = `NO RULE FOR ${ev.type.toUpperCase()}`;
      sim.actionNoteUntil = state.uiTime + 1.4;
    }
    updateSimMemoryReadout();
    renderInteractingStudioPreview();
    return;
  }

  // Clear pending steps and schedule sequence
  sim.memory.queue.length = 0;
  executeSimStep(res.segments[0], opts);
  let accDelay = res.segments[0].delayAfter || 2.0;
  for (let i = 1; i < res.segments.length; i++) {
    sim.memory.queue.push({
      dueAt: state.uiTime + accDelay,
      step: res.segments[i]
    });
    accDelay += res.segments[i].delayAfter || 2.0;
  }
  renderInteractingStudioPreview();
}

function getFontBubblePalette(fontName, isThought) {
  if (isThought) {
    return { bg: 'rgba(18, 28, 44, 0.95)', border: '#8ec8f6', fg: '#d6ecff', bold: '#ffffff' };
  }
  const f = String(fontName || 'BLACKWHITE').toUpperCase();
  if (f === 'ACTION' || f === 'WILD') {
    return { bg: 'rgba(26, 16, 14, 0.96)', border: '#f28c38', fg: '#ffe7c4', bold: '#ffb25c' };
  }
  if (f === 'BLACK' || f === 'INVERTED') {
    return { bg: 'rgba(240, 234, 224, 0.96)', border: '#1c2028', fg: '#14171d', bold: '#b84c14' };
  }
  if (f === 'CUTE' || f === 'MELODIC') {
    return { bg: 'rgba(32, 20, 34, 0.95)', border: '#f09dc6', fg: '#ffe6f3', bold: '#ffc6e3' };
  }
  if (f === 'FAINT') {
    return { bg: 'rgba(18, 20, 26, 0.72)', border: 'rgba(232, 223, 212, 0.5)', fg: '#b8c0cc', bold: '#e8dfd4' };
  }
  return { bg: 'rgba(18, 20, 26, 0.96)', border: '#e8dfd4', fg: '#f4eee6', bold: '#ffd48c' };
}

function drawPreviewBubble(ctx, cx, anchorY, maxW, rawText, fontName, isThought) {
  const cleanText = String(rawText || '').replace(/\*\*/g, '');
  if (!cleanText) return;
  const pal = getFontBubblePalette(fontName, isThought);
  ctx.save();
  ctx.font = '16px "Pixellari", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  // Simple 2-line wrap
  const words = cleanText.split(' ');
  const lines = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(test).width > maxW - 18 && cur) {
      lines.push(cur);
      cur = w;
      if (lines.length >= 2) break;
    } else {
      cur = test;
    }
  }
  if (cur && lines.length < 3) lines.push(cur);

  let mw = 0;
  for (const l of lines) mw = Math.max(mw, ctx.measureText(l).width);
  const bw = clamp(Math.ceil(mw) + 18, 46, maxW);
  const bh = lines.length * 17 + 10;
  const bx = Math.round(clamp(cx - bw * 0.5, 6, ctx.canvas.width - bw - 6));
  const by = Math.round(Math.max(6, anchorY - bh - 6));

  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(bx + 2, by + 2, bw, bh);
  ctx.fillStyle = pal.bg;
  ctx.fillRect(bx, by, bw, bh);
  ctx.strokeStyle = pal.border;
  ctx.lineWidth = 1;
  ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);

  if (isThought) {
    ctx.fillStyle = pal.border;
    ctx.fillRect(Math.round(cx) - 2, by + bh + 2, 4, 3);
  } else {
    ctx.fillStyle = pal.border;
    ctx.fillRect(Math.round(cx) - 3, by + bh, 6, 2);
    ctx.fillRect(Math.round(cx) - 1, by + bh + 2, 2, 2);
  }

  ctx.fillStyle = rawText.includes('**') ? pal.bold : pal.fg;
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], bx + bw * 0.5, by + 5 + i * 17);
  }
  ctx.restore();
}

export function renderInteractingStudioPreview() {
  if (!intStudioPreviewCanvas || !isInteractingStudioOpen() || editor.type !== 'INTERACTING') return;
  const opts = editor.interactOpts || defaultInteractOpts();

  // Process scheduled double-space / waits steps
  if (sim.memory.queue.length > 0 && state.uiTime >= sim.memory.queue[0].dueAt) {
    const nextItem = sim.memory.queue.shift();
    executeSimStep(nextItem.step, opts);
  }

  // Expire activeDynamic & fire ENDS <name>
  if (sim.memory.activeDynamic) {
    const elapsed = state.uiTime - sim.memory.activeDynamic.startTime;
    if (elapsed >= sim.memory.activeDynamic.duration) {
      const endedName = sim.memory.activeDynamic.name;
      sim.memory.activeDynamic = null;
      if (sim.memory.queue.length === 0) {
        triggerSandboxEvent({ type: 'ends', name: endedName });
      }
    }
  }

  // Step mini bounce simulation
  if (Math.abs(sim.bumpOffset.x) > 0.1 || Math.abs(sim.bumpOffset.y) > 0.1 || Math.abs(sim.bumpOffset.vx) > 0.5 || Math.abs(sim.bumpOffset.vy) > 0.5) {
    sim.bumpOffset.vy += 320 * (1 / 60);
    sim.bumpOffset.x += sim.bumpOffset.vx * (1 / 60);
    sim.bumpOffset.y += sim.bumpOffset.vy * (1 / 60);
    if (sim.bumpOffset.y > 0) {
      sim.bumpOffset.y = 0;
      sim.bumpOffset.vy = 0;
      sim.bumpOffset.vx *= 0.6;
      sim.bumpOffset.x *= 0.82;
    }
  }

  const w = intStudioPreviewCanvas.width;
  const h = intStudioPreviewCanvas.height;
  const ctx = intStudioPreviewCanvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, w, h);

  const shakeX = state.uiTime < sim.rumbleUntil ? Math.round((Math.random() - 0.5) * 5) : 0;
  const shakeY = state.uiTime < sim.rumbleUntil ? Math.round((Math.random() - 0.5) * 4) : 0;

  ctx.save();
  ctx.translate(shakeX, shakeY);
  ctx.fillStyle = '#0d0e11';
  ctx.fillRect(0, 0, w, h);

  const floorY = h - 22;
  // Subtle grid backdrop
  ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
  for (let gx = 18; gx < w; gx += 19) ctx.fillRect(gx, 0, 1, floorY);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.fillRect(10, floorY, w - 20, 2);

  // Draw mini player wireframe on left
  const pScale = 2;
  const pDim = TILE * pScale;
  const pX = Math.round(74 + clamp(sim.bumpOffset.x, -48, 48));
  const pY = Math.round(floorY - pDim + clamp(sim.bumpOffset.y, -70, 0));
  ctx.save();
  ctx.globalAlpha = 0.78;
  ctx.translate(pX - pDim * 0.5, pY);
  drawDefaultWireframe(ctx, pDim, pDim, 1, false, null, false);
  ctx.restore();

  // Draw Interacting sprite on right-center (or active REPLACES Dynamic!)
  const objCx = 196;
  const activeDyn = sim.memory.activeDynamic;
  const dynSp = activeDyn ? getSpriteById(activeDyn.id) : null;
  const replaced = Boolean(activeDyn && activeDyn.replaces && dynSp && dynSp.type === 'DYNAMIC');

  if (!replaced) {
    const getFr = idx => (idx === editor.frameIdx ? getCompositeFramePixels(editor.frames[idx]) : editor.frames[idx]);
    const f0 = getFr(0);
    const f1 = editor.frames.length > 1 ? getFr(1) : null;
    const hasF1 = Boolean(f1 && hasAnyPixel(f1));
    let fIdx = clamp(sim.frameIdx, 0, Math.max(0, editor.frames.length - 1));
    if (!sim.manualFrameSet && isInteractingFixedTwoMode() && hasF1) {
      const prog = compileInteractingProgram(opts.script || '');
      if (!prog.usesManualFrames || opts.steadyChange || opts.slowChange) {
        fIdx = evalInteractingAutoFrame(opts, state.uiTime, 0);
      }
    }
    const px = getFr(fIdx);
    const s = editor.size || INTERACT_DEFAULT_SIZE;
    const drawScale = s > 40 ? 1 : pScale;
    const drawDim = s * drawScale;
    const dx = Math.round(objCx - drawDim * 0.5);
    const dy = Math.round(floorY - drawDim);
    // Mini player is to the left (pX < objCx): flip left to face player by default, right if FACES AWAY, untouched if NON-FLIPPING
    const flipLeft = !opts.nonFlipping && !opts.facesAway;
    if (px && hasAnyPixel(px)) {
      const c = pixelsToCanvas(px, s);
      ctx.save();
      if (flipLeft) {
        ctx.translate(objCx, dy);
        ctx.scale(-1, 1);
        ctx.drawImage(c, -drawDim * 0.5, 0, drawDim, drawDim);
      } else {
        ctx.drawImage(c, dx, dy, drawDim, drawDim);
      }
      ctx.restore();
    } else {
      ctx.strokeStyle = 'rgba(242, 140, 56, 0.55)';
      ctx.strokeRect(dx + 0.5, dy + 0.5, drawDim - 1, drawDim - 1);
    }
    drawInteractingAmbientPreviewFX(ctx, opts, objCx, floorY, drawDim, state.uiTime);
    if (opts.solid) {
      ctx.fillStyle = 'rgba(242, 140, 56, 0.25)';
      ctx.fillRect(dx, floorY + 2, drawDim, 2);
    }
  }

  if (activeDyn && dynSp && dynSp.type === 'DYNAMIC') {
    const dOpts = dynSp.dynamicOpts || {};
    const prog = dynSp._dynProgram || compileDynamicProgram(dOpts.script || '');
    const t = Math.max(0, state.uiTime - activeDyn.startTime);
    const dSize = dynSp.size || 29;
    const evalRes = evaluateDynamicFrame(prog, 'DEFAULT', t, (dynSp._canvases && dynSp._canvases.length) || 1, dSize, dOpts.pivots, {
      name: 'Player',
      area: 'TEST'
    });
    const fitScale = clamp(Math.floor(62 / Math.max(19, dSize)), 1, 3);
    const drawDim = dSize * fitScale;
    const baseLeft = objCx - drawDim * 0.5;
    const baseTop = floorY - drawDim;
    for (const cState of evalRes.cels) {
      if (!cState || cState.opacity <= 0.004) continue;
      const cv = dynSp._canvases && dynSp._canvases[cState.idx];
      if (!cv) continue;
      ctx.save();
      ctx.globalAlpha = clamp(cState.opacity, 0, 1);
      ctx.translate(baseLeft + cState.pivotX * fitScale + cState.x * fitScale, baseTop + cState.pivotY * fitScale + cState.y * fitScale);
      if (Math.abs(cState.rot) > 0.01) ctx.rotate((cState.rot * Math.PI) / 180);
      ctx.scale((cState.flipH ? -1 : 1) * cState.scale, (cState.flipV ? -1 : 1) * cState.scale);
      ctx.drawImage(cv, -cState.pivotX * fitScale, -cState.pivotY * fitScale, drawDim, drawDim);
      ctx.restore();
    }
  }

  // Wire LED indicator if activated
  if (sim.memory.activatedWire || state.uiTime < sim.wireFlashUntil) {
    ctx.fillStyle = '#5ee6a0';
    ctx.fillRect(w - 14, 8, 6, 6);
  }

  // Player chat bubble (briefly shown when using Test Chat)
  if (sim.playerBubble && (state.uiTime - sim.playerBubble.createdAt) < sim.playerBubble.duration) {
    drawPreviewBubble(ctx, pX, pY - 2, 130, sim.playerBubble.text, 'WHITE', false);
  }

  // Interacting speech bubble (or `{thought}` above mini player!)
  if (sim.bubble && (state.uiTime - sim.bubble.createdAt) < sim.bubble.duration) {
    const bCx = sim.bubble.thought ? pX : objCx;
    const bAy = sim.bubble.thought ? pY - 2 : (floorY - 62);
    drawPreviewBubble(ctx, bCx, bAy, 224, sim.bubble.text, sim.bubble.font, sim.bubble.thought);
  }

  // Action feedback bar along bottom floor
  if (sim.actionNote && state.uiTime < sim.actionNoteUntil) {
    ctx.font = '12px "ArkPixel12", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f28c38';
    ctx.fillText(sim.actionNote.slice(0, 34), w * 0.5, floorY + 11);
  } else {
    ctx.font = '12px "ArkPixel12", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(200, 194, 186, 0.45)';
    ctx.fillText('PLAYER        INTERACTING', w * 0.5, floorY + 11);
  }

  ctx.restore();
}

function renderRecipeGrid() {
  if (!intRecipeGrid) return;
  intRecipeGrid.innerHTML = '';
  const curScript = (editor.interactOpts && editor.interactOpts.script || '').trim();
  let matchedHint = '';
  for (const rec of INTERACT_RECIPES) {
    const isActive = curScript === rec.script.trim();
    if (isActive && rec.tryHint) matchedHint = rec.tryHint;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn dyn-recipe-btn' + (isActive ? ' active' : '');
    btn.textContent = rec.label;
    btn.title = rec.desc;
    btn.addEventListener('click', () => {
      if (!editor.interactOpts) editor.interactOpts = defaultInteractOpts();
      pushIntUndo();
      editor.interactOpts.script = rec.script;
      if (typeof rec.solid === 'boolean') editor.interactOpts.solid = rec.solid;
      if (typeof rec.nonFlipping === 'boolean') editor.interactOpts.nonFlipping = rec.nonFlipping;
      resetSandbox(true);
      updateInteractingOptionsUI();
      SFX.playPickup();
      setEditorMsg('APPLIED RECIPE: ' + rec.label);
      markEditorDirty();
    });
    intRecipeGrid.appendChild(btn);
  }
  if (intRecipeHint) {
    intRecipeHint.style.display = matchedHint ? 'block' : 'none';
    intRecipeHint.textContent = matchedHint;
  }
}

function renderRulesList() {
  if (!intRulesList || editor.type !== 'INTERACTING') return;
  const script = (editor.interactOpts && editor.interactOpts.script) || '';
  const items = extractVisualRuleSummaries(script);
  intRulesList.innerHTML = '';

  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'dyn-steps-empty';
    empty.textContent = 'No rules yet - pick a Starter Recipe or click + ADD RULE above!';
    intRulesList.appendChild(empty);
    return;
  }

  for (const item of items) {
    const row = document.createElement('div');
    row.className = 'dyn-step-card';
    if (item.isSub) row.style.marginLeft = '14px';

    const badge = document.createElement('span');
    badge.className = 'dyn-step-time';
    badge.textContent = item.badge === 'DEFAULT' ? 'ON SPACE' : item.badge;
    row.appendChild(badge);

    const txt = document.createElement('span');
    txt.className = 'dyn-step-text';
    txt.textContent = item.text;
    row.appendChild(txt);

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'btn dyn-step-del';
    del.setAttribute('aria-label', 'Remove rule');
    del.innerHTML = '<svg class="px-ico px-ico-12" viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="2" width="2" height="2"/><rect x="4" y="4" width="4" height="4"/><rect x="8" y="2" width="2" height="2"/><rect x="2" y="8" width="2" height="2"/><rect x="8" y="8" width="2" height="2"/></svg>';
    del.addEventListener('click', () => {
      pushIntUndo();
      editor.interactOpts.script = deleteInteractScriptLine(editor.interactOpts.script || '', item.lineIdx);
      updateInteractingOptionsUI();
      markEditorDirty();
    });

    row.appendChild(del);
    intRulesList.appendChild(row);
  }
}

function insertIntoScript(snippet) {
  if (!editor.interactOpts) editor.interactOpts = defaultInteractOpts();
  pushIntUndo();
  const cur = editor.interactOpts.script || '';
  const next = cur.trim() ? `${cur.trimEnd()}\n${snippet}` : snippet;
  editor.interactOpts.script = next.slice(0, 6000);
  if (intScriptInput) intScriptInput.value = editor.interactOpts.script;
  updateInteractingOptionsUI();
  markEditorDirty();
  SFX.playPickup();
}

function toggleRefSprite(sp) {
  if (!sp || !editor.interactOpts) return;
  if (!Array.isArray(editor.interactOpts.refs)) editor.interactOpts.refs = [];
  const idx = editor.interactOpts.refs.findIndex(r => r.id === sp.id);
  if (idx < 0 && editor.interactOpts.refs.length >= INTERACT_MAX_REFS) {
    SFX.playError();
    setEditorMsg(`MAX ${INTERACT_MAX_REFS} REFERENCES`);
    return;
  }
  pushIntUndo();
  if (idx >= 0) {
    editor.interactOpts.refs.splice(idx, 1);
    SFX.playDeselect();
  } else {
    editor.interactOpts.refs.push({ id: sp.id, name: sp.name });
    SFX.playPickup();
  }
  updateInteractingOptionsUI();
  renderReferencesUI();
  markEditorDirty();
}

function syncSimGiveSelect() {
  if (!intSimGiveSelect) return;
  const prev = intSimGiveSelect.value;
  const linked = getLinkedRefSprites();
  intSimGiveSelect.innerHTML = '';

  const names = new Set();
  for (const r of linked) {
    const opt = document.createElement('option');
    opt.value = r.name;
    opt.textContent = `GIVE: ${r.name}`;
    intSimGiveSelect.appendChild(opt);
    names.add(r.name.toUpperCase());
  }
  // Always include a quick Coin / Key test option if not already in Refs
  for (const sample of ['COIN', 'KEY', 'APPLE']) {
    if (!names.has(sample)) {
      const opt = document.createElement('option');
      opt.value = sample;
      opt.textContent = `GIVE: ${sample} (TEST)`;
      intSimGiveSelect.appendChild(opt);
    }
  }
  if (prev && Array.from(intSimGiveSelect.options).some(o => o.value === prev)) {
    intSimGiveSelect.value = prev;
  }
  syncCustomSelect(intSimGiveSelect);
}

function ensureRefLinked(sp) {
  if (!sp || !editor.interactOpts) return;
  if (!Array.isArray(editor.interactOpts.refs)) editor.interactOpts.refs = [];
  if (editor.interactOpts.refs.some(r => r.id === sp.id)) return;
  if (editor.interactOpts.refs.length >= INTERACT_MAX_REFS) return;
  editor.interactOpts.refs.push({ id: sp.id, name: sp.name });
}

function syncComposerSoundSelect() {
  if (!intRuleSoundSelect) return;
  const prev = intRuleSoundSelect.value;
  intRuleSoundSelect.innerHTML = '';

  const customSounds = state.sprites.filter(sp => sp && sp.type === 'SOUND');
  for (const sp of customSounds) {
    const opt = document.createElement('option');
    opt.value = `custom:${sp.id}`;
    opt.textContent = `[SOUND] ${sp.name}`;
    intRuleSoundSelect.appendChild(opt);
  }
  const customMusic = state.sprites.filter(sp => sp && sp.type === 'MUSIC');
  for (const sp of customMusic) {
    const opt = document.createElement('option');
    opt.value = `custom:${sp.id}`;
    opt.textContent = `[MUSIC] ${sp.name}`;
    intRuleSoundSelect.appendChild(opt);
  }
  for (const name of INTERACT_SOUND_NAMES) {
    const opt = document.createElement('option');
    opt.value = `builtin:${name}`;
    opt.textContent = `SFX: ${name}`;
    intRuleSoundSelect.appendChild(opt);
  }
  if (prev && Array.from(intRuleSoundSelect.options).some(o => o.value === prev)) {
    intRuleSoundSelect.value = prev;
  }
  syncCustomSelect(intRuleSoundSelect);
}

function syncComposerRefSelect(kind) {
  if (!intRuleRefSelect) return;
  const prev = intRuleRefSelect.value;
  intRuleRefSelect.innerHTML = '';

  const matches = state.sprites.filter(sp => {
    if (!sp || sp.id === editor.editingId) return false;
    if (kind === 'dynamic') return sp.type === 'DYNAMIC';
    return sp.type !== 'SOUND';
  });
  for (const sp of matches) {
    const opt = document.createElement('option');
    opt.value = `sp:${sp.id}`;
    opt.textContent = `${sp.name} (${sp.type})`;
    intRuleRefSelect.appendChild(opt);
  }
  const customOpt = document.createElement('option');
  customOpt.value = '__custom__';
  customOpt.textContent = matches.length ? 'TYPE CUSTOM NAME...' : 'NO SAVED SPRITES - TYPE NAME';
  intRuleRefSelect.appendChild(customOpt);

  if (prev && Array.from(intRuleRefSelect.options).some(o => o.value === prev)) {
    intRuleRefSelect.value = prev;
  } else if (matches.length > 0) {
    intRuleRefSelect.value = `sp:${matches[0].id}`;
  } else {
    intRuleRefSelect.value = '__custom__';
  }
  syncCustomSelect(intRuleRefSelect);
}

function auditionSelectedComposerSound() {
  if (!intRuleSoundSelect) return;
  const v = intRuleSoundSelect.value || '';
  if (v.startsWith('custom:')) {
    const sp = getSpriteById(v.slice(7));
    if (sp && sp.type === 'SOUND' && sp.soundOpts) {
      SFX.playCustomSound(sp.soundOpts);
      return;
    }
    if (sp && sp.type === 'MUSIC' && sp.musicOpts) {
      if (SFX.isCustomMusicPlaying() && SFX.getCustomMusicId() === '__int_preview__') {
        SFX.stopCustomMusic();
      } else {
        SFX.startCustomMusic(sp.musicOpts, '__int_preview__');
      }
      return;
    }
  }
  const bName = v.startsWith('builtin:') ? v.slice(8) : v;
  SFX.playInteractSound(bName || 'CHIME');
}

function renderReferencesUI() {
  if (!intLinkedRefsList || !intRefLibraryGrid) return;
  const opts = editor.interactOpts || defaultInteractOpts();
  const linkedIds = new Set((opts.refs || []).map(r => r.id));

  // Linked References List
  intLinkedRefsList.innerHTML = '';
  const linked = getLinkedRefSprites();
  if (linked.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'dyn-steps-empty';
    empty.style.padding = '10px 6px';
    empty.textContent = 'No linked references yet - click any saved sprite below to link it!';
    intLinkedRefsList.appendChild(empty);
  } else {
    for (const item of linked) {
      const sp = item.sprite;
      const row = document.createElement('div');
      row.className = 'int-linked-row';

      const thumb = document.createElement('canvas');
      thumb.className = 'int-linked-thumb';
      thumb.width = sp.size || 19;
      thumb.height = sp.size || 19;
      const tCtx = thumb.getContext('2d');
      tCtx.imageSmoothingEnabled = false;
      if (sp.type === 'DYNAMIC' && sp._canvases && sp._canvases.length > 0) drawDynamicSpriteToThumb(tCtx, sp, 0);
      else if (sp._canvases && sp._canvases[0]) tCtx.drawImage(sp._canvases[0], 0, 0);
      row.appendChild(thumb);

      const meta = document.createElement('div');
      meta.className = 'int-linked-meta';
      const nm = document.createElement('span');
      nm.className = 'int-linked-name';
      nm.textContent = sp.name;
      const tp = document.createElement('span');
      tp.className = 'int-linked-type';
      tp.textContent = sp.type === 'DYNAMIC' && sp.dynamicOpts && sp.dynamicOpts.replaces ? 'DYN REPLACES' : sp.type;
      meta.appendChild(nm);
      meta.appendChild(tp);
      row.appendChild(meta);

      const acts = document.createElement('div');
      acts.className = 'int-linked-acts';

      if (sp.type === 'SOUND') {
        const playBtn = document.createElement('button');
        playBtn.type = 'button';
        playBtn.className = 'btn';
        playBtn.textContent = 'PLAY';
        playBtn.title = `Listen to ${sp.name}`;
        playBtn.addEventListener('click', () => {
          if (sp.soundOpts) SFX.playCustomSound(sp.soundOpts);
        });
        acts.appendChild(playBtn);

        const insBtn = document.createElement('button');
        insBtn.type = 'button';
        insBtn.className = 'btn';
        insBtn.textContent = '+/PLAYS';
        insBtn.title = `Insert /plays ${sp.name.toLowerCase()}`;
        insBtn.addEventListener('click', () => {
          insertIntoScript(`Touches: /plays ${sp.name.toLowerCase()}`);
          setInteractingStudioTab('script');
        });
        acts.appendChild(insBtn);
      } else if (sp.type === 'MUSIC') {
        const playBtn = document.createElement('button');
        playBtn.type = 'button';
        playBtn.className = 'btn';
        playBtn.textContent = 'PLAY';
        playBtn.title = `Preview ${sp.name}`;
        playBtn.addEventListener('click', () => {
          if (!sp.musicOpts) return;
          if (SFX.isCustomMusicPlaying() && SFX.getCustomMusicId() === '__int_preview__') {
            SFX.stopCustomMusic();
          } else {
            SFX.startCustomMusic(sp.musicOpts, '__int_preview__');
          }
        });
        acts.appendChild(playBtn);

        const insBtn = document.createElement('button');
        insBtn.type = 'button';
        insBtn.className = 'btn';
        insBtn.textContent = '+/PLAYS';
        insBtn.title = `Insert /plays ${sp.name.toLowerCase()}`;
        insBtn.addEventListener('click', () => {
          insertIntoScript(`Touches: Now playing ${sp.name}! /plays ${sp.name.toLowerCase()}`);
          setInteractingStudioTab('script');
        });
        acts.appendChild(insBtn);

        const stopBtn = document.createElement('button');
        stopBtn.type = 'button';
        stopBtn.className = 'btn';
        stopBtn.textContent = '+/STOPS';
        stopBtn.title = 'Insert /stops rule';
        stopBtn.addEventListener('click', () => {
          insertIntoScript('Hears stop: Stopping music! /stops');
          setInteractingStudioTab('script');
        });
        acts.appendChild(stopBtn);
      } else if (sp.type === 'INSTRUMENT') {
        const notesBtn = document.createElement('button');
        notesBtn.type = 'button';
        notesBtn.className = 'btn';
        notesBtn.textContent = '+NOTES';
        notesBtn.title = 'Insert Hears-notes melody trigger';
        notesBtn.addEventListener('click', () => {
          insertIntoScript('Hears-notes C E G C: Beautiful melody! /activates /plays fanfare');
          setInteractingStudioTab('script');
        });
        acts.appendChild(notesBtn);
      } else if (sp.type === 'DYNAMIC') {
        const runBtn = document.createElement('button');
        runBtn.type = 'button';
        runBtn.className = 'btn';
        runBtn.textContent = '+/RUN';
        runBtn.title = `Insert /${sp.name.toLowerCase()} rule`;
        runBtn.addEventListener('click', () => {
          insertIntoScript(`Touches: /${sp.name.toLowerCase()}`);
          setInteractingStudioTab('script');
        });
        acts.appendChild(runBtn);
      } else {
        const giveBtn = document.createElement('button');
        giveBtn.type = 'button';
        giveBtn.className = 'btn';
        giveBtn.textContent = '+/GIVES';
        giveBtn.title = `Insert /gives ${sp.name.toLowerCase()}`;
        giveBtn.addEventListener('click', () => {
          insertIntoScript(`Here is your ${sp.name.toLowerCase()}! /gives ${sp.name.toLowerCase()}`);
          setInteractingStudioTab('script');
        });
        acts.appendChild(giveBtn);

        const getsBtn = document.createElement('button');
        getsBtn.type = 'button';
        getsBtn.className = 'btn';
        getsBtn.textContent = '+GETS';
        getsBtn.title = `Insert Gets ${sp.name.toLowerCase()}:`;
        getsBtn.addEventListener('click', () => {
          insertIntoScript(`Gets ${sp.name.toLowerCase()}: Thanks for the ${sp.name.toLowerCase()}! /plays coin`);
          setInteractingStudioTab('script');
        });
        acts.appendChild(getsBtn);
      }

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn';
      delBtn.textContent = 'X';
      delBtn.title = 'Unlink reference';
      delBtn.addEventListener('click', () => toggleRefSprite(sp));
      acts.appendChild(delBtn);

      row.appendChild(acts);
      intLinkedRefsList.appendChild(row);
    }
  }

  // Saved Sprites Library Grid
  const q = (intRefSearchInput ? intRefSearchInput.value : '').trim().toLowerCase();
  intRefLibraryGrid.innerHTML = '';
  const candidates = state.sprites.filter(sp => {
    if (!sp || sp.id === editor.editingId) return false;
    if (refFilterCat === 'GEAR' && !isGearType(sp.type) && sp.type !== 'MOUNTABLE') return false;
    if (refFilterCat === 'AUDIO' && sp.type !== 'SOUND' && sp.type !== 'MUSIC' && sp.type !== 'INSTRUMENT') return false;
    if (refFilterCat === 'DYNAMIC' && sp.type !== 'DYNAMIC') return false;
    if (refFilterCat === 'TILES' && (isGearType(sp.type) || sp.type === 'DYNAMIC' || sp.type === 'SOUND' || sp.type === 'MUSIC')) return false;
    if (q && !sp.name.toLowerCase().includes(q) && !sp.type.toLowerCase().includes(q)) return false;
    return true;
  });

  if (candidates.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'dyn-steps-empty';
    empty.style.gridColumn = '1 / -1';
    empty.textContent = 'No matching sprites saved yet. Create Items, Wearables, Bodies, or Dynamics to link them here!';
    intRefLibraryGrid.appendChild(empty);
    return;
  }

  for (const sp of candidates) {
    const isLinked = linkedIds.has(sp.id);
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'int-ref-tile' + (isLinked ? ' linked' : '');
    tile.title = isLinked ? `Unlink ${sp.name}` : `Link ${sp.name} (${sp.type})`;

    const c = document.createElement('canvas');
    c.width = sp.size || 19;
    c.height = sp.size || 19;
    const cx = c.getContext('2d');
    cx.imageSmoothingEnabled = false;
    if (sp.type === 'DYNAMIC' && sp._canvases && sp._canvases.length > 0) drawDynamicSpriteToThumb(cx, sp, 0);
    else if (sp._canvases && sp._canvases[0]) cx.drawImage(sp._canvases[0], 0, 0);
    tile.appendChild(c);

    const nm = document.createElement('span');
    nm.className = 'int-ref-tile-name';
    nm.textContent = sp.name;
    tile.appendChild(nm);

    const sub = document.createElement('span');
    sub.className = 'int-ref-tile-sub';
    sub.textContent = isLinked ? 'LINKED' : sp.type;
    tile.appendChild(sub);

    tile.addEventListener('click', () => toggleRefSprite(sp));
    intRefLibraryGrid.appendChild(tile);
  }
}

function updateRuleComposerHints() {
  if (!intRuleTrigSelect || !intRuleActSelect) return;
  const tk = intRuleTrigSelect.value;
  const needsTrigVal = tk === 'hears' || tk === 'hears_notes' || tk === 'gets' || tk === 'touches' || tk === 'someone_says' || tk === 'is' || tk === 'isnt' || tk === 'they_are' || tk === 'they_arent';
  if (intRuleTrigValField) intRuleTrigValField.style.display = needsTrigVal ? 'flex' : 'none';
  if (intRuleTrigValLbl && intRuleTrigVal) {
    if (tk === 'hears' || tk === 'someone_says') {
      intRuleTrigValLbl.textContent = 'WORD(S)';
      intRuleTrigVal.placeholder = 'hi or hello';
    } else if (tk === 'hears_notes') {
      intRuleTrigValLbl.textContent = 'NOTES (C E G)';
      intRuleTrigVal.placeholder = 'C E G C';
    } else if (tk === 'gets' || tk === 'touches') {
      intRuleTrigValLbl.textContent = 'ITEM (OPT)';
      intRuleTrigVal.placeholder = 'coin';
    } else {
      intRuleTrigValLbl.textContent = 'STATE NAME';
      intRuleTrigVal.placeholder = 'friendly';
    }
  }

  const ak = intRuleActSelect.value;
  const isSoundPick = ak === 'plays';
  const isRefPick = ak === 'gives' || ak === 'dynamic';
  if (intRuleSoundField) intRuleSoundField.style.display = isSoundPick ? 'flex' : 'none';
  if (isSoundPick) syncComposerSoundSelect();
  if (isRefPick) {
    if (intRuleRefLbl) {
      intRuleRefLbl.textContent = ak === 'dynamic'
        ? 'PICK DYNAMIC (AUTO-LINKS)'
        : 'PICK ITEM (AUTO-LINKS)';
    }
    syncComposerRefSelect(ak);
  }
  const refChoice = (isRefPick && intRuleRefSelect) ? intRuleRefSelect.value : '';
  const showRefSelect = isRefPick;
  const showCustomText = (ak !== 'none' && ak !== 'activates' && ak !== 'stops' && !isSoundPick) && (!isRefPick || refChoice === '__custom__');

  if (intRuleRefField) intRuleRefField.style.display = showRefSelect ? 'flex' : 'none';
  if (intRuleActValField) intRuleActValField.style.display = showCustomText ? 'flex' : 'none';
  if (intRuleActValLbl && intRuleActVal) {
    if (ak === 'gives') { intRuleActValLbl.textContent = 'ITEM NAME'; intRuleActVal.placeholder = 'soda'; }
    else if (ak === 'play_media' || ak === 'radio_media') { intRuleActValLbl.textContent = 'YOUTUBE / SPOTIFY / AUDIO URL'; intRuleActVal.placeholder = 'https://youtu.be/... or [heard]'; }
    else if (ak === 'bumps') { intRuleActValLbl.textContent = 'DEG FORCE'; intRuleActVal.placeholder = '300 70'; }
    else if (ak === 'heals' || ak === 'harms') { intRuleActValLbl.textContent = 'HP (1-100)'; intRuleActVal.placeholder = '50'; }
    else if (ak === 'rumbles') { intRuleActValLbl.textContent = 'SECONDS'; intRuleActVal.placeholder = '2'; }
    else if (ak === 'frame') { intRuleActValLbl.textContent = 'CEL #'; intRuleActVal.placeholder = '2'; }
    else if (ak === 'dynamic') { intRuleActValLbl.textContent = 'DYNAMIC NAME'; intRuleActVal.placeholder = 'spinning wheel'; }
    else { intRuleActValLbl.textContent = 'STATE'; intRuleActVal.placeholder = 'unlocked'; }
  }
}

export function updateInteractingOptionsUI() {
  const isInt = editor.type === 'INTERACTING';
  if (editorInteractOptsWrap) editorInteractOptsWrap.classList.toggle('visible', isInt);
  if (!isInt) {
    closeInteractingStudio(true);
    return;
  }
  if (!editor.interactOpts) editor.interactOpts = defaultInteractOpts();
  const opts = editor.interactOpts;

  if (interactAttrNote) {
    interactAttrNote.textContent = 'Speaks, listens, trades items, tracks states & triggers Dynamics!';
  }
  if (intStudioNamePill) {
    intStudioNamePill.textContent = ((spriteNameInput && spriteNameInput.value.trim()) || 'INTERACTING').toUpperCase();
  }

  if (interactInspectorSolidCheck) interactInspectorSolidCheck.checked = Boolean(opts.solid);
  if (interactInspectorBelowCheck) interactInspectorBelowCheck.checked = Boolean(opts.affectsBelow);
  if (interactInspectorSteadyCheck) interactInspectorSteadyCheck.checked = Boolean(opts.steadyChange);
  if (interactInspectorSlowCheck) interactInspectorSlowCheck.checked = Boolean(opts.slowChange);
  if (interactInspectorNonFlipCheck) interactInspectorNonFlipCheck.checked = Boolean(opts.nonFlipping);
  if (interactInspectorFacesAwayCheck) interactInspectorFacesAwayCheck.checked = Boolean(opts.facesAway);
  if (interactInspectorUnnamedCheck) interactInspectorUnnamedCheck.checked = Boolean(opts.unnamed);
  if (interactInspectorClimbCheck) interactInspectorClimbCheck.checked = Boolean(opts.climbable);
  if (interactInspectorNoAutoBackCheck) interactInspectorNoAutoBackCheck.checked = Boolean(opts.noAutoBack);
  if (interactInspectorHotCheck) interactInspectorHotCheck.checked = Boolean(opts.fxHot);
  if (interactInspectorSteamyCheck) interactInspectorSteamyCheck.checked = Boolean(opts.fxSteamy);
  if (interactInspectorBubblyCheck) interactInspectorBubblyCheck.checked = Boolean(opts.fxBubbly);
  if (interactInspectorShinyCheck) interactInspectorShinyCheck.checked = Boolean(opts.fxShiny);
  if (interactInspectorBristlingCheck) interactInspectorBristlingCheck.checked = Boolean(opts.fxBristling);
  if (interactInspectorDrippingCheck) interactInspectorDrippingCheck.checked = Boolean(opts.fxDripping);

  if (intSolidCheck) intSolidCheck.checked = Boolean(opts.solid);
  if (intAffectsBelowCheck) intAffectsBelowCheck.checked = Boolean(opts.affectsBelow);
  if (intSteadyCheck) intSteadyCheck.checked = Boolean(opts.steadyChange);
  if (intSlowCheck) intSlowCheck.checked = Boolean(opts.slowChange);
  if (intNonFlipCheck) intNonFlipCheck.checked = Boolean(opts.nonFlipping);
  if (intFacesAwayCheck) intFacesAwayCheck.checked = Boolean(opts.facesAway);
  if (intUnnamedCheck) intUnnamedCheck.checked = Boolean(opts.unnamed);
  if (intClimbCheck) intClimbCheck.checked = Boolean(opts.climbable);
  if (intNoAutoBackCheck) intNoAutoBackCheck.checked = Boolean(opts.noAutoBack);

  syncInteractCelTabStates();
  if (intFontSelect) {
    intFontSelect.value = opts.font || 'BLACKWHITE';
    syncCustomSelect(intFontSelect);
  }
  if (intRangeSelect) {
    intRangeSelect.value = String(opts.range || 4);
    syncCustomSelect(intRangeSelect);
  }
  if (intScriptInput && document.activeElement !== intScriptInput) {
    intScriptInput.value = opts.script || '';
  }

  syncInteractScriptStatus(opts.script || '');
  renderRecipeGrid();
  renderRulesList();
  syncSimGiveSelect();
  updateRuleComposerHints();
  updateSimMemoryReadout();
  intHistory.syncButtons(intUndoBtn, intRedoBtn);
  setInteractingStudioTab(editor.interactStudioTab || 'builder');
}

export function initInteractingStudioUI() {
  if (openInteractStudioBtn) {
    openInteractStudioBtn.addEventListener('click', () => openInteractingStudio());
  }
  if (intUndoBtn) intUndoBtn.addEventListener('click', () => undoInteractingStudio());
  if (intRedoBtn) intRedoBtn.addEventListener('click', () => redoInteractingStudio());
  if (closeIntStudioX) closeIntStudioX.addEventListener('click', () => closeInteractingStudio());
  if (closeIntStudioBtn) closeIntStudioBtn.addEventListener('click', () => closeInteractingStudio());
  if (interactingStudioModal) {
    interactingStudioModal.addEventListener('click', e => {
      if (e.target === interactingStudioModal) closeInteractingStudio();
    });
  }

  if (intTabBuilderBtn) intTabBuilderBtn.addEventListener('click', () => setInteractingStudioTab('builder'));
  if (intTabScriptBtn) intTabScriptBtn.addEventListener('click', () => setInteractingStudioTab('script'));
  if (intTabRefsBtn) intTabRefsBtn.addEventListener('click', () => setInteractingStudioTab('refs'));
  if (intTabGuideBtn) intTabGuideBtn.addEventListener('click', () => setInteractingStudioTab('guide'));

  if (interactCelTabs) {
    interactCelTabs.addEventListener('click', e => {
      const btn = e.target.closest('button[data-icel]');
      if (!btn || !isInteractingFixedTwoMode()) return;
      const idx = clamp(parseInt(btn.dataset.icel, 10) || 0, 0, 1);
      clearEditorSelection(true);
      editor.frameIdx = idx;
      editor.previewIdx = idx;
      updatePreviewHeaderUI();
      emitWorldEvent('editor:fx-frame-switched');
      emitWorldEvent('editor:canvas-changed', { stroke: false });
      refreshEditorAll();
    });
  }

  const bindInteractFlag = (key, ...els) => {
    for (const el of els) {
      if (!el) continue;
      el.addEventListener('change', () => {
        if (!editor.interactOpts) editor.interactOpts = defaultInteractOpts();
        pushIntUndo();
        editor.interactOpts[key] = Boolean(el.checked);
        updateInteractingOptionsUI();
        updatePreviewHeaderUI();
        renderEditorPreview();
        renderInteractingStudioPreview();
        markEditorDirty();
      });
    }
  };

  bindInteractFlag('solid', interactInspectorSolidCheck, intSolidCheck);
  bindInteractFlag('affectsBelow', interactInspectorBelowCheck, intAffectsBelowCheck);
  bindInteractFlag('steadyChange', interactInspectorSteadyCheck, intSteadyCheck);
  bindInteractFlag('slowChange', interactInspectorSlowCheck, intSlowCheck);
  bindInteractFlag('nonFlipping', interactInspectorNonFlipCheck, intNonFlipCheck);
  bindInteractFlag('facesAway', interactInspectorFacesAwayCheck, intFacesAwayCheck);
  bindInteractFlag('unnamed', interactInspectorUnnamedCheck, intUnnamedCheck);
  bindInteractFlag('climbable', interactInspectorClimbCheck, intClimbCheck);
  bindInteractFlag('noAutoBack', interactInspectorNoAutoBackCheck, intNoAutoBackCheck);
  bindInteractFlag('fxHot', interactInspectorHotCheck);
  bindInteractFlag('fxSteamy', interactInspectorSteamyCheck);
  bindInteractFlag('fxBubbly', interactInspectorBubblyCheck);
  bindInteractFlag('fxShiny', interactInspectorShinyCheck);
  bindInteractFlag('fxBristling', interactInspectorBristlingCheck);
  bindInteractFlag('fxDripping', interactInspectorDrippingCheck);

  if (intFontSelect) {
    intFontSelect.addEventListener('change', () => {
      if (!editor.interactOpts) editor.interactOpts = defaultInteractOpts();
      pushIntUndo();
      editor.interactOpts.font = intFontSelect.value || 'BLACKWHITE';
      renderInteractingStudioPreview();
      markEditorDirty();
    });
  }
  if (intRangeSelect) {
    intRangeSelect.addEventListener('change', () => {
      if (!editor.interactOpts) editor.interactOpts = defaultInteractOpts();
      pushIntUndo();
      editor.interactOpts.range = clamp(parseInt(intRangeSelect.value, 10) || 4, 2, 10);
      markEditorDirty();
    });
  }

  // Visual Rule Composer
  if (intRuleTrigSelect) intRuleTrigSelect.addEventListener('change', updateRuleComposerHints);
  if (intRuleActSelect) intRuleActSelect.addEventListener('change', updateRuleComposerHints);
  if (intRuleRefSelect) intRuleRefSelect.addEventListener('change', updateRuleComposerHints);
  if (intRuleSoundPlayBtn) intRuleSoundPlayBtn.addEventListener('click', () => auditionSelectedComposerSound());
  if (intAddRuleBtn) {
    intAddRuleBtn.addEventListener('click', () => {
      const ak = intRuleActSelect ? intRuleActSelect.value : 'none';
      let resolvedActVal = intRuleActVal ? intRuleActVal.value : '';
      if (ak === 'plays' && intRuleSoundSelect) {
        const sv = intRuleSoundSelect.value || '';
        if (sv.startsWith('custom:')) {
          const sndSp = getSpriteById(sv.slice(7));
          if (sndSp) {
            ensureRefLinked(sndSp);
            resolvedActVal = sndSp.name.toLowerCase();
          }
        } else if (sv.startsWith('builtin:')) {
          resolvedActVal = sv.slice(8).toLowerCase();
        }
      } else if ((ak === 'gives' || ak === 'dynamic') && intRuleRefSelect) {
        const rv = intRuleRefSelect.value || '';
        if (rv.startsWith('sp:')) {
          const refSp = getSpriteById(rv.slice(3));
          if (refSp) {
            ensureRefLinked(refSp);
            resolvedActVal = refSp.name.toLowerCase();
          }
        }
      }
      const line = formatVisualInteractRule({
        triggerKind: intRuleTrigSelect ? intRuleTrigSelect.value : 'default',
        triggerVal: intRuleTrigVal ? intRuleTrigVal.value : '',
        speech: intRuleSpeech ? intRuleSpeech.value : '',
        actionKind: ak,
        actionVal: resolvedActVal
      });
      if (!line) {
        SFX.playError();
        return;
      }
      insertIntoScript(line);
      if (intRuleSpeech) intRuleSpeech.value = '';
    });
  }

  // Raw Script Editor & Quick-Insert Chips
  if (intScriptInput) {
    intScriptInput.addEventListener('input', () => {
      if (!editor.interactOpts) editor.interactOpts = defaultInteractOpts();
      editor.interactOpts.script = intScriptInput.value.slice(0, 6000);
      syncInteractScriptStatus(editor.interactOpts.script);
      renderRulesList();
      markEditorDirty();
      clearTimeout(intScriptDebounceTimer);
      intScriptDebounceTimer = setTimeout(() => {
        intHistory.commit(snapInteractOpts());
        intHistory.syncButtons(intUndoBtn, intRedoBtn);
      }, 450);
    });
  }
  if (intCodeChips) {
    intCodeChips.addEventListener('click', e => {
      const btn = e.target.closest('button[data-snippet]');
      if (!btn || !intScriptInput) return;
      pushIntUndo();
      const snip = btn.dataset.snippet || '';
      const start = intScriptInput.selectionStart ?? intScriptInput.value.length;
      const end = intScriptInput.selectionEnd ?? intScriptInput.value.length;
      const before = intScriptInput.value.slice(0, start);
      const after = intScriptInput.value.slice(end);
      const needsNl = !snip.startsWith(' ') && !snip.startsWith('[') && !snip.startsWith('{') && before.length > 0 && !before.endsWith('\n');
      const ins = (needsNl ? '\n' : '') + snip;
      intScriptInput.value = (before + ins + after).slice(0, 6000);
      const nextPos = before.length + ins.length;
      intScriptInput.focus();
      intScriptInput.setSelectionRange(nextPos, nextPos);
      if (!editor.interactOpts) editor.interactOpts = defaultInteractOpts();
      editor.interactOpts.script = intScriptInput.value;
      syncInteractScriptStatus(editor.interactOpts.script);
      renderRulesList();
      markEditorDirty();
      SFX.playButton('soft');
    });
  }

  // References search & filter
  if (intRefSearchInput) {
    intRefSearchInput.addEventListener('input', renderReferencesUI);
  }
  if (intRefCatBar) {
    intRefCatBar.addEventListener('click', e => {
      const btn = e.target.closest('button[data-refcat]');
      if (!btn) return;
      refFilterCat = btn.dataset.refcat || 'ALL';
      intRefCatBar.querySelectorAll('button[data-refcat]').forEach(b => b.classList.toggle('active', b === btn));
      renderReferencesUI();
    });
  }

  // Live Test Sandbox Controls
  if (intSimResetBtn) intSimResetBtn.addEventListener('click', () => resetSandbox(false));
  if (intSimActBtn) intSimActBtn.addEventListener('click', () => triggerSandboxEvent({ type: 'act' }));
  if (intSimArrivesBtn) intSimArrivesBtn.addEventListener('click', () => triggerSandboxEvent({ type: 'someone', sub: 'arrives', value: '' }));
  if (intSimApproachBtn) intSimApproachBtn.addEventListener('click', () => triggerSandboxEvent({ type: 'approaches' }));
  if (intSimNearBtn) intSimNearBtn.addEventListener('click', () => triggerSandboxEvent({ type: 'nears' }));
  if (intSimReachBtn) intSimReachBtn.addEventListener('click', () => triggerSandboxEvent({ type: 'reaches' }));

  const doSimSay = () => {
    if (!intSimChatInput) return;
    const text = intSimChatInput.value.trim();
    if (!text) return;
    intSimChatInput.value = '';
    sim.playerBubble = { text, createdAt: state.uiTime, duration: 2.2 };
    triggerSandboxEvent({ type: 'hears', text });
  };
  if (intSimSayBtn) intSimSayBtn.addEventListener('click', doSimSay);
  if (intSimChatInput) {
    intSimChatInput.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        doSimSay();
      }
    });
  }

  if (intSimGiveBtn) {
    intSimGiveBtn.addEventListener('click', () => {
      const itemName = (intSimGiveSelect && intSimGiveSelect.value) || 'COIN';
      triggerSandboxEvent({ type: 'gets', itemName });
    });
  }

  updateRuleComposerHints();
}
