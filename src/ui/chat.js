import { SFX } from '../audio.js';
import {
  chatBar,
  chatInput,
  chatSendBtn,
  isAnyModalOpen,
  showToast,
  speechLogClearBtn,
  speechLogHideBtn,
  speechLogList,
  speechLogPillBtn,
  speechLogSayBtn,
  speechLogUnreadBadge,
  speechLogWrap
} from '../dom.js';
import { emitWorldEvent, onWorldEvent } from '../events.js';
import { HUB_WORLD_ID } from '../hubworld.js';
import { isBrowserOnline, isCloudSignedIn } from '../integrity.js';
import { getHomePersonalWorld, keys, player, runtime, state } from '../state.js';
import { savePrefsNow } from '../storage.js';
import { clamp } from '../utils.js';

let bubbleSeq = 1;
const MAX_SPEECH_LOG = 60;
const speechLogEntries = [];
let speechLogUnread = 0;

function formatLogClock(ts) {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function updateSpeechLogBadge() {
  if (!speechLogUnreadBadge) return;
  if (!state.speechLogOpen && speechLogUnread > 0) {
    speechLogUnreadBadge.textContent = speechLogUnread > 99 ? '99+' : String(speechLogUnread);
    speechLogUnreadBadge.style.display = 'inline-flex';
  } else {
    speechLogUnreadBadge.style.display = 'none';
  }
}

function renderSpeechLogList(forceScrollBottom = false) {
  if (!speechLogList) return;
  const nearBottom = forceScrollBottom || (speechLogList.scrollHeight - speechLogList.scrollTop - speechLogList.clientHeight <= 24);
  speechLogList.innerHTML = '';

  if (speechLogEntries.length === 0) {
    const em = document.createElement('div');
    em.className = 'speech-log-empty';
    em.textContent = 'NO MESSAGES YET — PRESS ENTER IN PLAY MODE TO TALK';
    speechLogList.appendChild(em);
    return;
  }

  for (let i = 0; i < speechLogEntries.length; i++) {
    const item = speechLogEntries[i];
    const row = document.createElement('div');
    row.className = 'speech-log-row' + (item.kind === 'self' ? ' is-self' : (item.kind === 'npc' ? ' is-npc' : ''));
    if (item.kind === 'peer' && item.color) {
      row.style.borderLeftColor = item.color;
    }

    const timeEl = document.createElement('span');
    timeEl.className = 'speech-log-time';
    timeEl.textContent = formatLogClock(item.ts);

    const spkEl = document.createElement('span');
    spkEl.className = 'speech-log-speaker';
    spkEl.textContent = `${item.speaker}:`;
    if (item.color) spkEl.style.color = item.color;

    const txtEl = document.createElement('span');
    txtEl.className = 'speech-log-text';
    txtEl.textContent = item.text;

    row.appendChild(timeEl);
    row.appendChild(spkEl);
    row.appendChild(txtEl);
    speechLogList.appendChild(row);
  }

  if (nearBottom) {
    speechLogList.scrollTop = speechLogList.scrollHeight;
  }
}

export function appendSpeechLog({ speaker = 'PLAYER', text = '', color = '', kind = 'peer' } = {}) {
  const cleanText = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 140);
  if (!cleanText) return;
  const cleanSpeaker = String(speaker || 'PLAYER').trim().toUpperCase().slice(0, 20) || 'PLAYER';
  const now = Date.now();

  // Deduplicate rapid repeated NPC loops within 2.5s so looping props never flood the log
  const last = speechLogEntries[speechLogEntries.length - 1];
  if (kind === 'npc' && last && last.kind === 'npc' && last.speaker === cleanSpeaker && last.text === cleanText && (now - last.ts) < 2500) {
    return;
  }

  speechLogEntries.push({
    speaker: cleanSpeaker,
    text: cleanText,
    color: color || (kind === 'npc' ? '#8ec8f6' : (kind === 'self' ? '#ffd48c' : '#7be098')),
    kind,
    ts: now
  });
  if (speechLogEntries.length > MAX_SPEECH_LOG) {
    speechLogEntries.splice(0, speechLogEntries.length - MAX_SPEECH_LOG);
  }
  if (!state.speechLogOpen) {
    speechLogUnread = Math.min(99, speechLogUnread + 1);
  }
  updateSpeechLogBadge();
  renderSpeechLogList(kind === 'self');
}

export function setSpeechLogOpen(open, persist = true) {
  state.speechLogOpen = Boolean(open);
  if (speechLogWrap) {
    speechLogWrap.classList.toggle('open', state.speechLogOpen);
  }
  if (state.speechLogOpen) {
    speechLogUnread = 0;
    updateSpeechLogBadge();
    renderSpeechLogList(true);
  } else {
    updateSpeechLogBadge();
  }
  if (persist) savePrefsNow();
}

export function bumpSpeakerBubbles(key, bumpStepPx = 38, style = 'speech', onlyAnchored = false) {
  if (!key || !runtime.speechBubbles || runtime.speechBubbles.length === 0) return;
  const now = state.uiTime;
  const defaultDrift = 1.45;
  let speakerCount = 0;
  let requiredClearance = Math.max(0, Number(bumpStepPx) || 38);

  for (let i = runtime.speechBubbles.length - 1; i >= 0; i--) {
    const prev = runtime.speechBubbles[i];
    if (prev.key !== key || prev.style !== style) continue;
    const prevAge = Math.max(0, now - prev.createdAt);
    const prevHold = Number.isFinite(prev.holdDur) ? prev.holdDur : Math.max(1.2, (prev.duration || 3) - defaultDrift);
    const prevDriftDur = Number.isFinite(prev.driftDur) ? prev.driftDur : defaultDrift;
    const prevDriftT = prevAge > prevHold ? clamp((prevAge - prevHold) / Math.max(0.2, prevDriftDur), 0, 1) : 0;
    const curFloatY = -(1 - Math.pow(1 - prevDriftT, 2)) * 38;

    const prevBumpT = prev.bumpStartAt > 0 ? clamp((now - prev.bumpStartAt) / 0.22, 0, 1) : 1;
    const prevBumpEase = 1 - Math.pow(1 - prevBumpT, 3);
    const curBumpY = (prev.bumpStartY || 0) + ((prev.bumpTargetY || 0) - (prev.bumpStartY || 0)) * prevBumpEase;
    const curLift = -(curBumpY + curFloatY);

    const prevLines = Math.max(1, Math.min(4, Math.ceil(String(prev.text || '').length / 26)));
    const prevH = prevLines * 28 + 16;

    if (curLift < requiredClearance) {
      const extraLift = requiredClearance - curLift;
      prev.bumpStartY = curBumpY;
      prev.bumpTargetY = curBumpY - extraLift;
      prev.bumpStartAt = now;
    }

    if (!prev.detached) {
      prev.detached = true;
      if (prevAge < prevHold) {
        prev.holdDur = prevAge;
        prev.duration = prevAge + prevDriftDur;
      }
    }

    requiredClearance = Math.max(curLift, requiredClearance) + prevH + 8;
    speakerCount++;
    if (!onlyAnchored && speakerCount > 3) {
      runtime.speechBubbles.splice(i, 1);
    }
  }
}

/* =========================================================================
   FLOATING PIXEL SPEECH & THOUGHT BUBBLES + IN-WORLD PLAYER TEXTING
   Press Enter or T in PLAY mode to speak; emits `player:say` for Spoken
   Motions and Interactings (`hears ...`).
   ========================================================================= */
export function pushSpeechBubble(opts) {
  if (!opts || !opts.text) return null;
  const text = String(opts.text).replace(/\s+/g, ' ').trim().slice(0, 140);
  if (!text) return null;

  const target = opts.target === 'world' ? 'world' : (opts.target === 'peer' ? 'peer' : 'player');
  const key = opts.key || (target === 'player' ? '__player__' : null);
  const style = opts.style === 'thought' ? 'thought' : 'speech';
  const typeDur = clamp(text.length * 0.036, 0.25, 2.6);
  const driftDur = 1.45;
  const baseHold = Number.isFinite(opts.duration)
    ? clamp(opts.duration - driftDur, 1.0, 8.2)
    : clamp(2.1 + text.length * 0.045, 2.3, 4.8);
  const holdDur = Math.max(baseHold, typeDur + 1.65);
  const duration = holdDur + driftDur;
  const estLines = Math.max(1, Math.min(4, Math.ceil(text.length / 26)));
  const bumpStepPx = estLines * 28 + 22;
  const now = state.uiTime;

  // Smoothly bump & detach any currently visible bubble(s) from the same speaker so consecutive
  // messages stack cleanly above each other and float away without overlapping or teleporting
  if (key) {
    bumpSpeakerBubbles(key, bumpStepPx, style, false);
  }
  if (runtime.speechBubbles.length >= 16) {
    runtime.speechBubbles.shift();
  }

  const initWx = Number.isFinite(opts.wx) ? opts.wx : (player.x + player.w * 0.5);
  const initWy = Number.isFinite(opts.wy) ? opts.wy : player.y;
  const seq = bubbleSeq++;

  const bubble = {
    id: seq,
    target,
    peerId: opts.peerId || null,
    key,
    wx: initWx,
    wy: initWy,
    anchorWx: initWx,
    anchorWy: initWy - 8,
    anchorReady: target === 'world',
    text,
    style,
    font: opts.font || null,
    accentColor: opts.accentColor || null,
    createdAt: now,
    typeDur,
    holdDur,
    driftDur,
    duration,
    detached: false,
    bumpStartY: 0,
    bumpTargetY: 0,
    bumpStartAt: 0
  };
  runtime.speechBubbles.push(bubble);
  if (target === 'world' && opts.speaker && style !== 'thought') {
    appendSpeechLog({
      speaker: opts.speaker,
      text,
      color: '#8ec8f6',
      kind: 'npc'
    });
  }
  return bubble;
}

export function speakPlayerMessage(rawText) {
  const text = String(rawText || '').replace(/\s+/g, ' ').trim().slice(0, 220);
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
  if (!player.dead && !player.laying) {
    player.talkTimer = Math.max(0.55, clamp(text.length * 0.036, 0.25, 2.6));
  }
  const selfName = (runtime.onlineRoom && runtime.onlineRoom.active && runtime.onlineRoom.name)
    ? runtime.onlineRoom.name
    : 'YOU';
  const selfColor = (runtime.onlineRoom && runtime.onlineRoom.active && runtime.onlineRoom.color)
    ? runtime.onlineRoom.color
    : '#ffd48c';
  appendSpeechLog({
    speaker: selfName,
    text,
    color: selfColor,
    kind: 'self'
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
  keys.left = keys.right = keys.up = keys.down = keys.space = keys.run = false;
  // Lift any currently anchored speech bubble cleanly upward so the 3-dot box sits steadily right above the player
  bumpSpeakerBubbles('__player__', 38, 'speech', true);
  chatBar.classList.add('open');
  chatInput.value = initialText;
  emitWorldEvent('pocket:sync');
  emitWorldEvent('player:typing-change', { typing: true });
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
  if (wasOpen) {
    emitWorldEvent('pocket:sync');
    emitWorldEvent('player:typing-change', { typing: false });
  }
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

  onWorldEvent('peer:typing', payload => {
    if (!payload || !payload.peerId) return;
    bumpSpeakerBubbles('peer_' + payload.peerId, 38, 'speech', true);
  });

  onWorldEvent('peer:creating', payload => {
    if (!payload || !payload.peerId) return;
    bumpSpeakerBubbles('peer_' + payload.peerId, 96, 'speech', true);
  });

  onWorldEvent('peer:say', payload => {
    if (!payload || !payload.peerId || !payload.text) return;
    pushSpeechBubble({
      target: 'peer',
      peerId: payload.peerId,
      key: 'peer_' + payload.peerId,
      wx: payload.wx,
      wy: payload.wy,
      text: payload.text,
      style: 'speech',
      accentColor: payload.color || null
    });
    appendSpeechLog({
      speaker: payload.name || 'PLAYER',
      text: payload.text,
      color: payload.color || '#7be098',
      kind: 'peer'
    });
  });

  onWorldEvent('peer:interact-say', payload => {
    if (!payload || !payload.text) return;
    pushSpeechBubble({
      target: 'world',
      key: payload.key || 'int_remote',
      wx: Number(payload.wx) || 0,
      wy: Number(payload.wy) || 0,
      text: payload.text,
      speaker: payload.speaker || 'NPC',
      style: 'speech',
      font: payload.font || 'BLACKWHITE'
    });
  });

  if (speechLogWrap) {
    speechLogWrap.addEventListener('pointerdown', e => e.stopPropagation());
    speechLogWrap.addEventListener('wheel', e => e.stopPropagation(), { passive: true });
  }
  if (speechLogPillBtn) {
    speechLogPillBtn.addEventListener('click', () => {
      SFX.playButton('soft');
      setSpeechLogOpen(true, true);
    });
  }
  if (speechLogHideBtn) {
    speechLogHideBtn.addEventListener('click', () => {
      SFX.playButton('soft');
      setSpeechLogOpen(false, true);
    });
  }
  if (speechLogClearBtn) {
    speechLogClearBtn.addEventListener('click', () => {
      speechLogEntries.length = 0;
      speechLogUnread = 0;
      SFX.playButton('soft');
      updateSpeechLogBadge();
      renderSpeechLogList(true);
    });
  }
  if (speechLogSayBtn) {
    speechLogSayBtn.addEventListener('click', () => {
      if (state.mode !== 'PLAY') {
        showToast('SWITCH TO PLAY MODE TO TALK');
        return;
      }
      openChatBar('');
    });
  }

  setSpeechLogOpen(Boolean(state.speechLogOpen), false);
  renderSpeechLogList(true);
}
