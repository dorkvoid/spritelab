import { SFX } from '../audio.js';
import { chatBar, chatInput, chatSendBtn, isAnyModalOpen, showToast } from '../dom.js';
import { emitWorldEvent } from '../events.js';
import { HUB_WORLD_ID } from '../hubworld.js';
import { isBrowserOnline, isCloudSignedIn } from '../integrity.js';
import { getHomePersonalWorld, keys, player, runtime, state } from '../state.js';
import { clamp } from '../utils.js';

let bubbleSeq = 1;

/* =========================================================================
   FLOATING PIXEL SPEECH & THOUGHT BUBBLES + IN-WORLD PLAYER TEXTING
   Press Enter or T in PLAY mode to speak; emits `player:say` for Spoken
   Motions and Interactings (`hears ...`).
   ========================================================================= */
export function pushSpeechBubble(opts) {
  if (!opts || !opts.text) return null;
  const text = String(opts.text).replace(/\s+/g, ' ').trim().slice(0, 140);
  if (!text) return null;

  const target = opts.target === 'world' ? 'world' : 'player';
  const key = opts.key || (target === 'player' ? '__player__' : null);
  const style = opts.style === 'thought' ? 'thought' : 'speech';
  const driftDur = 1.65;
  const holdDur = Number.isFinite(opts.duration)
    ? clamp(opts.duration - driftDur, 1.0, 8.2)
    : clamp(2.2 + text.length * 0.04, 2.4, 4.4);
  const duration = holdDur + driftDur;

  // Gently detach any currently anchored bubble from the same speaker so it drifts away & fades
  // cleanly instead of vanishing abruptly when speaking multiple lines in a row
  if (key) {
    let driftingCount = 0;
    for (let i = runtime.speechBubbles.length - 1; i >= 0; i--) {
      const prev = runtime.speechBubbles[i];
      if (prev.key !== key || prev.style !== style) continue;
      const prevAge = Math.max(0, state.uiTime - prev.createdAt);
      if (!prev.drifting && prevAge < (prev.holdDur || 0)) {
        prev.drifting = true;
        prev.target = 'world';
        if (Number.isFinite(prev.anchorWx)) prev.wx = prev.anchorWx;
        if (Number.isFinite(prev.anchorWy)) prev.wy = prev.anchorWy;
        prev.holdDur = prevAge;
        prev.duration = prevAge + (prev.driftDur || driftDur);
      }
      driftingCount++;
      if (driftingCount > 3) {
        runtime.speechBubbles.splice(i, 1);
      }
    }
  }
  if (runtime.speechBubbles.length >= 16) {
    runtime.speechBubbles.shift();
  }

  const initWx = Number.isFinite(opts.wx) ? opts.wx : (player.x + player.w * 0.5);
  const initWy = Number.isFinite(opts.wy) ? opts.wy : player.y;
  const seq = bubbleSeq++;
  const driftDir = target === 'player'
    ? (-(player.facing || 1) * 0.72 + ((seq & 1) === 0 ? 0.34 : -0.34))
    : ((seq & 1) === 0 ? 0.85 : -0.85);

  const bubble = {
    id: seq,
    target,
    key,
    wx: initWx,
    wy: initWy,
    anchorWx: initWx,
    anchorWy: initWy,
    text,
    style,
    font: opts.font || null,
    createdAt: state.uiTime,
    holdDur,
    driftDur,
    duration,
    driftDir,
    seed: seq * 1.73,
    drifting: false
  };
  runtime.speechBubbles.push(bubble);
  return bubble;
}

export function speakPlayerMessage(rawText) {
  const text = String(rawText || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!text) return false;
  const cmd = text.toLowerCase();
  if (cmd === '/hub' || cmd === '/plaza') {
    if (!isBrowserOnline()) {
      SFX.playError();
      showToast('NO INTERNET — HUB NEEDS CONNECTION');
      return true;
    }
    if (!isCloudSignedIn()) {
      emitWorldEvent('discover:open', {
        tab: 'account',
        prompt: 'SIGN IN TO ENTER SPRITELAB HUB',
        afterAuth: 'hub'
      });
      return true;
    }
    emitWorldEvent('world:warp-request', {
      worldId: HUB_WORLD_ID,
      useSpawn: true
    });
    return true;
  }
  if (cmd === '/home') {
    const home = getHomePersonalWorld();
    if (home) {
      emitWorldEvent('world:warp-request', {
        worldId: home.id,
        toast: `RETURNED HOME · ${home.name}`
      });
    }
    return true;
  }
  pushSpeechBubble({
    target: 'player',
    key: '__player__',
    text,
    style: 'speech'
  });
  SFX.playPixoVoice((text.length + Math.floor(state.uiTime * 10)) % 12);
  emitWorldEvent('player:say', {
    text,
    normalized: text.toLowerCase()
  });
  return true;
}

export function openChatBar(initialText = '') {
  if (!chatBar || !chatInput) return false;
  if (state.mode !== 'PLAY' || isAnyModalOpen() || player.dead) return false;
  state.chatOpen = true;
  keys.left = keys.right = keys.up = keys.down = keys.space = false;
  chatBar.classList.add('open');
  chatInput.value = initialText;
  emitWorldEvent('pocket:sync');
  // Defer focus to next tick so the opening 'T' keystroke never leaks into #chatInput
  setTimeout(() => {
    if (!state.chatOpen || !chatInput) return;
    chatInput.value = initialText;
    chatInput.focus();
    chatInput.setSelectionRange(chatInput.value.length, chatInput.value.length);
  }, 0);
  return true;
}

export function closeChatBar(clearInput = true) {
  if (!chatBar) return false;
  const wasOpen = Boolean(state.chatOpen || chatBar.classList.contains('open'));
  state.chatOpen = false;
  chatBar.classList.remove('open');
  if (chatInput) {
    if (clearInput) chatInput.value = '';
    chatInput.blur();
  }
  if (document.activeElement && chatBar.contains(document.activeElement) && typeof document.activeElement.blur === 'function') {
    document.activeElement.blur();
  }
  if (wasOpen) emitWorldEvent('pocket:sync');
  return wasOpen;
}

export function initChatUI() {
  if (!chatBar || !chatInput) return;

  const submit = () => {
    const val = chatInput.value;
    closeChatBar(true);
    if (val && val.trim()) {
      speakPlayerMessage(val);
    }
  };

  if (chatSendBtn) {
    chatSendBtn.addEventListener('click', e => {
      e.stopPropagation();
      submit();
    });
  }

  chatInput.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      submit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeChatBar(true);
    }
  });

  document.addEventListener('pointerdown', e => {
    if (state.chatOpen && !chatBar.contains(e.target)) {
      closeChatBar(true);
    }
  });
}
