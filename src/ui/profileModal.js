import { SFX } from '../audio.js';
import {
  defaultProfileCard,
  farbackHasArt,
  getTypeDef,
  sanitizeProfileCard
} from '../constants.js';
import {
  closeProfileX,
  discoverAccountPane,
  discoverBody,
  discoverModal,
  profBioCount,
  profBioInput,
  profColorChip,
  profColorCloseBtn,
  profColorHexInput,
  profColorPopover,
  profColorTrigger,
  profDrawIconBtn,
  profFeaturedTrigger,
  profFeaturedTriggerLabel,
  profFeaturedTriggerThumb,
  profHueCanvas,
  profHueCursor,
  profIconTrigger,
  profIconTriggerLabel,
  profIconTriggerThumb,
  profItemCloseBtn,
  profItemGrid,
  profItemPopover,
  profItemPopTitle,
  profItemSearch,
  profileActionsEl,
  profileAvatarCanvas,
  profileAvatarImg,
  profileBioEl,
  profileCreationsCount,
  profileCreationsGrid,
  profileCreationsWrap,
  profileLoadingEl,
  profileMetaEl,
  profileModal,
  profileModalBox,
  profileNameEl,
  profileOnlineDot,
  profilePinImg,
  profilePinName,
  profilePinWrap,
  profileRoleBadge,
  profileStatusEl,
  profileWorldsCount,
  profileWorldsGrid,
  profileWorldsWrap,
  profMiniCard,
  profPreviewAnimTag,
  profPreviewAvatarCanvas,
  profPreviewAvatarImg,
  profPreviewBtn,
  profPreviewName,
  profPreviewStatus,
  profSaveBtn,
  profSnapLookBtn,
  profStatusInput,
  profSvCanvas,
  profSvCursor,
  showToast
} from '../dom.js';
import {
  acceptFriendRequest,
  cancelFriendRequest,
  cloudState,
  cloudUpdateProfileCard,
  declineFriendRequest,
  fetchPublicPlayerProfile,
  getFriendRelation,
  joinOnlinePlayer,
  removeFriend,
  sendFriendRequest,
  sendPlayerInvite
} from '../cloud.js';
import { visitPublishedWorld } from '../discover.js';
import { openEditor } from '../editor/io.js';
import { emitWorldEvent, onWorldEvent } from '../events.js';
import { renderFarbackPreviewToCanvas } from '../farback.js';
import { isBuiltinHubSpriteId } from '../hubworld.js';
import { isOwnedByCurrentUser } from '../integrity.js';
import { renderCharacterPortraitToCanvas } from '../renderer.js';
import { getSpriteById, runtime, state } from '../state.js';
import { clamp, hexToRgb, hsvToRgb, normalizeHex, rgbToHex, rgbToHsv } from '../utils.js';

/* =========================================================================
   CLEAN MANYLAND / PICTORBIT-INSPIRED PLAYER PROFILE CARDS & CUSTOMIZER
   - Custom static OR animated creation/object icons (plays live!)
   - Freeform dark-studio HSV accent color picker + hex input
   - Add / Accept / Decline / Cancel / Unfriend right on any player's card
   ========================================================================= */
let activeProfileTarget = null;
let activeProfileData = null;
let profileFetchSeq = 0;

let draftCard = defaultProfileCard();
let customizerDirty = false;
let saveFeedbackTimer = null;

// Live HSV color picker state
let pickerH = 27;
let pickerS = 0.77;
let pickerV = 0.95;
let hueDrawn = false;

// Animated icon playback sources (drawn at fps in tickProfileAnimations)
let modalAnimSpec = null;   // { canvases?, urls?, fps, lastIdx }
let previewAnimSpec = null; // { canvases?, urls?, fps, lastIdx }
let popoutAnimTiles = [];   // [{ canvas, canvases, fps, lastIdx }]
let activeItemPopMode = null; // null | 'icon' | 'featured'
let activePopAnchor = null;
let lastProfAnimAt = 0;

const decodedIconCache = new Map(); // dataUrl -> { img, ready }

function getDecodedIconImage(url) {
  if (!url) return null;
  let entry = decodedIconCache.get(url);
  if (!entry) {
    const img = new Image();
    entry = { img, ready: false };
    img.onload = () => {
      entry.ready = true;
      if (modalAnimSpec) modalAnimSpec.lastIdx = -1;
      if (previewAnimSpec) previewAnimSpec.lastIdx = -1;
      tickProfileAnimations(true);
    };
    img.src = url;
    if (decodedIconCache.size > 160) decodedIconCache.clear();
    decodedIconCache.set(url, entry);
  }
  return entry.ready ? entry.img : null;
}

function drawPixelSourceCentered(canvas, src) {
  if (!canvas || !src) return false;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  const cw = canvas.width || 58;
  const ch = canvas.height || 58;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, cw, ch);

  const sw = src.naturalWidth || src.width || 19;
  const sh = src.naturalHeight || src.height || 19;
  if (sw <= 0 || sh <= 0) return false;
  const pad = 4;
  const availW = Math.max(1, cw - pad * 2);
  const availH = Math.max(1, ch - pad * 2);
  const maxScale = Math.min(availW / sw, availH / sh);
  const pxScale = maxScale >= 1 ? Math.floor(maxScale) : maxScale;
  const dw = Math.max(1, Math.round(sw * pxScale));
  const dh = Math.max(1, Math.round(sh * pxScale));
  const dx = Math.floor((cw - dw) * 0.5);
  const dy = Math.floor((ch - dh) * 0.5);
  ctx.drawImage(src, dx, dy, dw, dh);
  return true;
}

function getSpriteIconCanvases(sp) {
  if (!sp) return [];
  if (sp.type === 'FARBACK' && sp.farbackOpts && farbackHasArt(sp.farbackOpts)) {
    const c = document.createElement('canvas');
    c.width = 32;
    c.height = 32;
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.imageSmoothingEnabled = false;
      renderFarbackPreviewToCanvas(ctx, 32, 32, sp.farbackOpts.layers);
      return [c];
    }
    return [];
  }
  if (sp.type === 'BODY' && sp.subType !== 'MOTION' && sp._stateCanvases) {
    const stand = sp._stateCanvases.STAND;
    if (stand && stand.length > 0) return stand;
    const walk = sp._stateCanvases.WALK;
    if (walk && walk.length > 0) return walk;
  }
  return Array.isArray(sp._canvases) ? sp._canvases.filter(Boolean) : [];
}

function captureSpriteIconPayload(sp) {
  const srcList = getSpriteIconCanvases(sp);
  if (!srcList || srcList.length === 0) {
    return { iconFrames: [], iconFps: 6, avatar: '' };
  }
  const maxFrames = 8;
  const picked = [];
  if (srcList.length <= maxFrames) {
    for (let i = 0; i < srcList.length; i++) picked.push(srcList[i]);
  } else {
    for (let i = 0; i < maxFrames; i++) {
      const idx = Math.floor((i * srcList.length) / maxFrames);
      picked.push(srcList[idx]);
    }
  }

  const frames = [];
  let totalBytes = 0;
  for (let i = 0; i < picked.length; i++) {
    const src = picked[i];
    const sw = src.width || 19;
    const sh = src.height || 19;
    const outW = Math.min(32, sw);
    const outH = Math.min(32, sh);
    const c = document.createElement('canvas');
    c.width = outW;
    c.height = outH;
    const ctx = c.getContext('2d');
    if (!ctx) continue;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, outW, outH);
    ctx.drawImage(src, 0, 0, outW, outH);
    let url = '';
    try { url = c.toDataURL('image/png'); } catch (_) { url = ''; }
    if (!url || url.length > 6000) continue;
    if (totalBytes + url.length > 14000 && frames.length > 0) break;
    frames.push(url);
    totalBytes += url.length;
  }

  const fps = clamp(Math.round(Number(sp.fps) || 6), 1, 16);
  return {
    iconFrames: frames,
    iconFps: fps,
    avatar: frames[0] || ''
  };
}

export function captureLocalAvatarPng() {
  try {
    const c = document.createElement('canvas');
    c.width = 58;
    c.height = 58;
    renderCharacterPortraitToCanvas(c, { isSelf: true });
    const url = c.toDataURL('image/png');
    return url.length <= 16000 ? url : '';
  } catch (_) {
    return '';
  }
}

function drawSpriteToMiniCanvas(canvas, sp) {
  if (!canvas || !sp) return false;
  const list = getSpriteIconCanvases(sp);
  if (!list.length) return false;
  return drawPixelSourceCentered(canvas, list[0]);
}

function captureSpriteThumbPng(sp) {
  if (!sp) return '';
  try {
    const c = document.createElement('canvas');
    c.width = 32;
    c.height = 32;
    if (!drawSpriteToMiniCanvas(c, sp)) return '';
    const url = c.toDataURL('image/png');
    return url.length <= 6000 ? url : '';
  } catch (_) {
    return '';
  }
}

function renderAnimSpecFrame(canvas, spec, nowTime, force = false) {
  if (!canvas || !spec) return;
  const fps = Math.max(1, spec.fps || 6);
  if (spec.canvases && spec.canvases.length > 0) {
    const idx = spec.canvases.length > 1 ? (Math.floor(nowTime * fps) % spec.canvases.length) : 0;
    if (!force && idx === spec.lastIdx) return;
    spec.lastIdx = idx;
    drawPixelSourceCentered(canvas, spec.canvases[idx]);
    return;
  }
  if (spec.urls && spec.urls.length > 0) {
    const idx = spec.urls.length > 1 ? (Math.floor(nowTime * fps) % spec.urls.length) : 0;
    if (!force && idx === spec.lastIdx) return;
    const img = getDecodedIconImage(spec.urls[idx]) || getDecodedIconImage(spec.urls[0]);
    if (img) {
      spec.lastIdx = idx;
      drawPixelSourceCentered(canvas, img);
    }
  }
}

export function tickProfileAnimations(force = false) {
  const modalOpen = Boolean(profileModal && profileModal.classList.contains('open'));
  const accountOpen = Boolean(
    discoverModal &&
    discoverModal.classList.contains('open') &&
    discoverAccountPane &&
    discoverAccountPane.style.display !== 'none'
  );
  const popOpen = Boolean(profItemPopover && profItemPopover.style.display !== 'none' && popoutAnimTiles.length > 0);
  if (!modalOpen && !accountOpen && !popOpen) return;

  const nowMs = performance.now();
  if (!force && nowMs - lastProfAnimAt < 50) return;
  lastProfAnimAt = nowMs;
  const t = state.uiTime;

  if (modalOpen && modalAnimSpec && profileAvatarCanvas) {
    renderAnimSpecFrame(profileAvatarCanvas, modalAnimSpec, t, force);
  }
  if (accountOpen && previewAnimSpec && profPreviewAvatarCanvas) {
    renderAnimSpecFrame(profPreviewAvatarCanvas, previewAnimSpec, t, force);
  }
  if (popOpen) {
    for (let i = 0; i < popoutAnimTiles.length; i++) {
      const item = popoutAnimTiles[i];
      if (item && item.canvas) renderAnimSpecFrame(item.canvas, item, t, force);
    }
  }
}

function applyIconVisual(canvasEl, imgEl, { isSelf = false, peer = null, card = null, color = '', slot = 'modal' } = {}) {
  if (!canvasEl || !imgEl) return;
  const setSpec = spec => {
    if (slot === 'modal') modalAnimSpec = spec;
    else previewAnimSpec = spec;
  };
  setSpec(null);

  const c = card || defaultProfileCard();

  // 1. Custom object/animated icon chosen by player (takes precedence!)
  if (isSelf && c.iconSpriteId) {
    const localSp = getSpriteById(c.iconSpriteId);
    const liveCanvases = localSp ? getSpriteIconCanvases(localSp) : [];
    if (liveCanvases.length > 0) {
      imgEl.style.display = 'none';
      canvasEl.style.display = 'block';
      const spec = { canvases: liveCanvases, fps: clamp(Math.round(Number(localSp.fps) || c.iconFps || 6), 1, 16), lastIdx: -1 };
      setSpec(spec);
      renderAnimSpecFrame(canvasEl, spec, state.uiTime, true);
      return;
    }
  }
  if (Array.isArray(c.iconFrames) && c.iconFrames.length > 0) {
    imgEl.style.display = 'none';
    canvasEl.style.display = 'block';
    const spec = { urls: c.iconFrames.slice(), fps: c.iconFps || 6, lastIdx: -1 };
    setSpec(spec);
    // Warm up all frames immediately
    for (let i = 0; i < spec.urls.length; i++) getDecodedIconImage(spec.urls[i]);
    renderAnimSpecFrame(canvasEl, spec, state.uiTime, true);
    return;
  }

  // 2. Live in-room peer character outfit
  if (peer) {
    imgEl.style.display = 'none';
    canvasEl.style.display = 'block';
    renderCharacterPortraitToCanvas(canvasEl, { peer, color });
    return;
  }

  // 3. Saved static character portrait snapshot
  if (c.avatar && c.avatar.startsWith('data:image/png;base64,')) {
    canvasEl.style.display = 'none';
    imgEl.src = c.avatar;
    imgEl.style.display = 'block';
    return;
  }

  // 4. Live local character (self) or tinted wireframe fallback
  imgEl.style.display = 'none';
  canvasEl.style.display = 'block';
  renderCharacterPortraitToCanvas(canvasEl, { isSelf, color });
}

function formatJoinedDate(iso) {
  const ts = Date.parse(iso || '');
  if (!Number.isFinite(ts)) return '';
  try {
    const d = new Date(ts);
    return 'Joined ' + d.toLocaleDateString([], { month: 'short', year: 'numeric' });
  } catch (_) {
    return '';
  }
}

function findLivePeerForTarget(target) {
  if (!target) return null;
  if (target.peer) return target.peer;
  if (!runtime.remotePeers || runtime.remotePeers.size === 0) return null;
  if (target.peerId && runtime.remotePeers.has(target.peerId)) {
    return runtime.remotePeers.get(target.peerId);
  }
  if (target.userId) {
    for (const p of runtime.remotePeers.values()) {
      if (p && p.userId && p.userId === target.userId) return p;
    }
  }
  return null;
}

function findOnlineEntryForTarget(target) {
  if (!target) return null;
  const list = Array.isArray(cloudState.onlinePlayers) ? cloudState.onlinePlayers : [];
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    if (!p) continue;
    if (target.userId && p.userId === target.userId) return p;
    if (target.peerId && p.peerId === target.peerId) return p;
  }
  return null;
}

function renderProfileActions(target, isSelf, onlineMatch) {
  if (!profileActionsEl) return;
  profileActionsEl.innerHTML = '';

  if (isSelf) {
    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn primary';
    editBtn.textContent = 'Edit Profile';
    editBtn.addEventListener('click', () => {
      SFX.playButton('soft');
      closePlayerProfile();
      emitWorldEvent('discover:open-account', { focusProfile: true });
    });
    profileActionsEl.appendChild(editBtn);
    profileActionsEl.style.display = 'flex';
    return;
  }

  const uid = target && target.userId ? String(target.userId) : '';
  const displayName = (target && target.name) || 'PLAYER';

  if (uid && cloudState.user && uid !== cloudState.user.id) {
    const rel = getFriendRelation(uid);

    if (rel.kind === 'none') {
      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'btn primary';
      addBtn.textContent = '+ Add Friend';
      addBtn.addEventListener('click', async () => {
        addBtn.disabled = true;
        addBtn.textContent = '...';
        const res = await sendFriendRequest(uid, displayName);
        if (!res.ok) {
          addBtn.disabled = false;
          addBtn.textContent = '+ Add Friend';
          SFX.playError();
          showToast(res.message || 'COULD NOT ADD FRIEND');
        }
      });
      profileActionsEl.appendChild(addBtn);
    } else if (rel.kind === 'incoming' && rel.id) {
      const accBtn = document.createElement('button');
      accBtn.type = 'button';
      accBtn.className = 'btn primary';
      accBtn.textContent = 'Accept Friend';
      accBtn.addEventListener('click', async () => {
        accBtn.disabled = true;
        accBtn.textContent = '...';
        const res = await acceptFriendRequest(rel.id, displayName);
        if (!res.ok) {
          accBtn.disabled = false;
          accBtn.textContent = 'Accept Friend';
          SFX.playError();
          showToast(res.message || 'COULD NOT ACCEPT');
        }
      });
      profileActionsEl.appendChild(accBtn);

      const decBtn = document.createElement('button');
      decBtn.type = 'button';
      decBtn.className = 'btn';
      decBtn.textContent = 'Decline';
      decBtn.addEventListener('click', async () => {
        decBtn.disabled = true;
        decBtn.textContent = '...';
        const res = await declineFriendRequest(rel.id);
        if (!res.ok) {
          decBtn.disabled = false;
          decBtn.textContent = 'Decline';
          SFX.playError();
          showToast(res.message || 'COULD NOT DECLINE');
        }
      });
      profileActionsEl.appendChild(decBtn);
    } else if (rel.kind === 'outgoing' && rel.id) {
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn';
      cancelBtn.textContent = 'Cancel Request';
      cancelBtn.addEventListener('click', async () => {
        cancelBtn.disabled = true;
        cancelBtn.textContent = '...';
        const res = await cancelFriendRequest(rel.id);
        if (!res.ok) {
          cancelBtn.disabled = false;
          cancelBtn.textContent = 'Cancel Request';
          SFX.playError();
          showToast(res.message || 'COULD NOT CANCEL');
        }
      });
      profileActionsEl.appendChild(cancelBtn);
    } else if (rel.kind === 'friend' && rel.id) {
      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'btn danger';
      rmBtn.textContent = 'Unfriend';
      rmBtn.addEventListener('click', async () => {
        if (rmBtn.dataset.armed !== '1') {
          rmBtn.dataset.armed = '1';
          rmBtn.textContent = 'Confirm?';
          setTimeout(() => {
            if (rmBtn.isConnected && rmBtn.dataset.armed === '1') {
              rmBtn.dataset.armed = '';
              rmBtn.textContent = 'Unfriend';
            }
          }, 2600);
          return;
        }
        rmBtn.disabled = true;
        rmBtn.textContent = '...';
        const res = await removeFriend(rel.id, displayName);
        if (!res.ok) {
          rmBtn.disabled = false;
          rmBtn.dataset.armed = '';
          rmBtn.textContent = 'Unfriend';
          SFX.playError();
          showToast(res.message || 'COULD NOT REMOVE FRIEND');
        }
      });
      profileActionsEl.appendChild(rmBtn);
    }

    if (onlineMatch) {
      const sameInst = Boolean(
        cloudState.instanceTopic &&
        onlineMatch.instanceTopic &&
        onlineMatch.instanceTopic === cloudState.instanceTopic
      );
      if (!sameInst && onlineMatch.canJoinDirectly) {
        const joinBtn = document.createElement('button');
        joinBtn.type = 'button';
        joinBtn.className = 'btn primary';
        joinBtn.textContent = 'Join';
        joinBtn.addEventListener('click', async () => {
          joinBtn.disabled = true;
          joinBtn.textContent = '...';
          const res = await joinOnlinePlayer(onlineMatch);
          if (res.ok) {
            closePlayerProfile();
            emitWorldEvent('discover:close');
          } else {
            joinBtn.disabled = false;
            joinBtn.textContent = 'Join';
            SFX.playError();
            showToast(res.message || 'COULD NOT JOIN');
          }
        });
        profileActionsEl.appendChild(joinBtn);
      }
      if (!sameInst) {
        const sentUntil = (cloudState.sentInviteTargets && cloudState.sentInviteTargets[uid]) || 0;
        const recentlyInvited = sentUntil > Date.now();
        const invBtn = document.createElement('button');
        invBtn.type = 'button';
        invBtn.className = 'btn';
        invBtn.textContent = recentlyInvited ? 'Invited ✓' : 'Invite';
        invBtn.disabled = recentlyInvited;
        invBtn.addEventListener('click', async () => {
          invBtn.disabled = true;
          invBtn.textContent = '...';
          const res = await sendPlayerInvite(onlineMatch);
          if (res.ok) {
            invBtn.textContent = 'Invited ✓';
          } else {
            invBtn.disabled = false;
            invBtn.textContent = 'Invite';
            SFX.playError();
            showToast(res.message || 'COULD NOT SEND INVITE');
          }
        });
        profileActionsEl.appendChild(invBtn);
      }
    }
  }

  profileActionsEl.style.display = profileActionsEl.childNodes.length > 0 ? 'flex' : 'none';
}

function renderActiveProfileModal(loading = false) {
  if (!profileModal || !activeProfileTarget) return;

  const target = activeProfileTarget;
  const data = activeProfileData;
  const isSelf = Boolean(target.isSelf) || Boolean(cloudState.user && target.userId && target.userId === cloudState.user.id);
  const livePeer = isSelf ? null : findLivePeerForTarget(target);
  const onlineMatch = isSelf ? null : findOnlineEntryForTarget(target);

  const localCard = sanitizeProfileCard(target.previewCard || state.profileCard);
  let card = defaultProfileCard();
  if (isSelf) {
    if (target.previewCard) {
      card = localCard;
    } else if (data && data.profileCard && data.profileCard.updatedAt > (localCard.updatedAt || 0)) {
      card = sanitizeProfileCard(data.profileCard);
    } else {
      card = localCard;
    }
  } else if (data && data.profileCard) {
    card = sanitizeProfileCard(data.profileCard);
  } else if (target.color && /^#[0-9a-f]{6}$/i.test(target.color)) {
    card.accent = target.color.toLowerCase();
  }

  const displayName = (
    (isSelf ? cloudState.displayName : '') ||
    (data && data.displayName) ||
    (livePeer && livePeer.name) ||
    (onlineMatch && onlineMatch.name) ||
    target.name ||
    'PLAYER'
  ).toUpperCase().slice(0, 20);

  if (profileModalBox) {
    profileModalBox.style.setProperty('--prof-accent', card.accent);
  }

  applyIconVisual(profileAvatarCanvas, profileAvatarImg, {
    isSelf,
    peer: livePeer,
    card,
    color: (livePeer && livePeer.color) || (onlineMatch && onlineMatch.color) || target.color || card.accent,
    slot: 'modal'
  });

  const isOnline = isSelf || Boolean(livePeer) || Boolean(onlineMatch);
  if (profileOnlineDot) {
    profileOnlineDot.classList.toggle('is-online', isOnline);
  }
  if (profileNameEl) {
    profileNameEl.textContent = displayName;
  }

  if (profileRoleBadge) {
    const uid = target.userId || '';
    const rel = (!isSelf && uid && cloudState.user) ? getFriendRelation(uid) : { kind: 'none' };
    if (isSelf) {
      profileRoleBadge.style.display = 'inline-flex';
      profileRoleBadge.className = 'discover-badge is-online';
      profileRoleBadge.textContent = 'You';
    } else if (rel.kind === 'friend') {
      profileRoleBadge.style.display = 'inline-flex';
      profileRoleBadge.className = 'discover-badge is-friend';
      profileRoleBadge.textContent = 'Friend';
    } else {
      profileRoleBadge.style.display = 'none';
    }
  }

  if (profileStatusEl) {
    if (card.status) {
      profileStatusEl.textContent = card.status;
      profileStatusEl.style.display = 'block';
    } else {
      profileStatusEl.textContent = '';
      profileStatusEl.style.display = 'none';
    }
  }

  if (profileMetaEl) {
    const parts = [];
    if (livePeer) {
      parts.push('In this world');
    } else if (onlineMatch) {
      if (onlineMatch.worldKind === 'hub') parts.push('Online · Spritelab Hub');
      else if (onlineMatch.instanceMode === 'public' || onlineMatch.instanceMode === 'party') parts.push(`Online · ${onlineMatch.worldName}`);
      else parts.push('Online');
    } else if (isSelf) {
      parts.push(cloudState.user ? 'Online' : 'Local Profile');
    }
    const joinedIso = (data && data.createdAt) || (isSelf ? cloudState.profileCreatedAt : null);
    const joined = formatJoinedDate(joinedIso);
    if (joined) parts.push(joined);
    profileMetaEl.textContent = parts.join(' · ');
    profileMetaEl.style.display = parts.length > 0 ? 'block' : 'none';
  }

  renderProfileActions({ ...target, name: displayName }, isSelf, onlineMatch);

  if (profileBioEl) {
    if (card.bio) {
      profileBioEl.textContent = card.bio;
      profileBioEl.style.display = 'block';
    } else {
      profileBioEl.textContent = '';
      profileBioEl.style.display = 'none';
    }
  }

  const creations = (data && Array.isArray(data.creations)) ? data.creations : [];
  if (profilePinWrap) {
    let pinName = card.featuredName || '';
    let pinThumb = card.featuredThumb || '';
    if (isSelf && card.featuredSpriteId && (!pinThumb || !pinName)) {
      const localSp = getSpriteById(card.featuredSpriteId);
      if (localSp) {
        if (!pinName) pinName = String(localSp.name || '').toUpperCase().slice(0, 24);
        if (!pinThumb) pinThumb = captureSpriteThumbPng(localSp);
      }
    }
    if (pinName || pinThumb) {
      profilePinWrap.style.display = 'flex';
      if (profilePinName) profilePinName.textContent = pinName || 'CREATION';
      if (profilePinImg) {
        if (pinThumb) {
          profilePinImg.src = pinThumb;
          profilePinImg.style.display = 'block';
        } else {
          profilePinImg.style.display = 'none';
        }
      }
      const matchedPub = card.featuredSpriteId
        ? creations.find(c => c && c.sprite_id === card.featuredSpriteId)
        : null;
      profilePinWrap.classList.toggle('is-clickable', Boolean(matchedPub));
      profilePinWrap.onclick = matchedPub
        ? () => {
            SFX.playButton('soft');
            closePlayerProfile();
            emitWorldEvent('discover:inspect-creation', { row: matchedPub });
          }
        : null;
    } else {
      profilePinWrap.style.display = 'none';
      profilePinWrap.onclick = null;
    }
  }

  if (profileLoadingEl) {
    profileLoadingEl.style.display = loading ? 'block' : 'none';
  }

  const worlds = (data && Array.isArray(data.worlds)) ? data.worlds : [];
  if (profileWorldsWrap && profileWorldsGrid) {
    profileWorldsWrap.style.display = worlds.length > 0 ? 'flex' : 'none';
    if (profileWorldsCount) profileWorldsCount.textContent = String(worlds.length);
    profileWorldsGrid.innerHTML = '';
    for (let i = 0; i < worlds.length; i++) {
      const w = worlds[i];
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'profile-world-card';

      const thumb = document.createElement('div');
      thumb.className = 'profile-world-thumb';
      if (w.thumbnail) {
        const img = document.createElement('img');
        img.src = w.thumbnail;
        img.alt = w.name || 'World';
        img.loading = 'lazy';
        thumb.appendChild(img);
      }

      const meta = document.createElement('div');
      meta.className = 'profile-world-meta';
      const title = document.createElement('span');
      title.className = 'profile-world-name';
      title.textContent = w.name || 'WORLD';
      const stats = document.createElement('span');
      stats.className = 'profile-world-stats';
      stats.textContent = `♥ ${w.likes || 0} · ${w.visits || 0} visits`;
      meta.appendChild(title);
      meta.appendChild(stats);

      item.appendChild(thumb);
      item.appendChild(meta);
      item.addEventListener('click', async () => {
        item.disabled = true;
        SFX.playButton('soft');
        const mode = cloudState.user ? 'public' : 'private';
        const res = await visitPublishedWorld(w.id, mode);
        if (res.ok) {
          closePlayerProfile();
          emitWorldEvent('discover:close');
        } else {
          item.disabled = false;
          SFX.playError();
          showToast(res.message || 'COULD NOT VISIT WORLD');
        }
      });
      profileWorldsGrid.appendChild(item);
    }
  }

  if (profileCreationsWrap && profileCreationsGrid) {
    profileCreationsWrap.style.display = creations.length > 0 ? 'flex' : 'none';
    if (profileCreationsCount) profileCreationsCount.textContent = String(creations.length);
    profileCreationsGrid.innerHTML = '';
    for (let i = 0; i < creations.length; i++) {
      const row = creations[i];
      if (!row || !row.sprite) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'profile-creation-tile';
      const td = getTypeDef(row.sprite.type);
      btn.title = `${row.name || row.sprite.name}${td ? ' · ' + td.label : ''}`;

      const c = document.createElement('canvas');
      c.width = 48;
      c.height = 48;
      drawSpriteToMiniCanvas(c, row.sprite);

      const lbl = document.createElement('span');
      lbl.className = 'profile-creation-name';
      lbl.textContent = row.name || row.sprite.name || 'SPRITE';

      btn.appendChild(c);
      btn.appendChild(lbl);
      btn.addEventListener('click', () => {
        SFX.playButton('soft');
        closePlayerProfile();
        emitWorldEvent('discover:inspect-creation', { row });
      });
      profileCreationsGrid.appendChild(btn);
    }
  }

  if (profileBodyEl) {
    const hasAnyBody = Boolean(
      loading ||
      card.bio ||
      (profilePinWrap && profilePinWrap.style.display !== 'none') ||
      worlds.length > 0 ||
      creations.length > 0
    );
    profileBodyEl.style.display = hasAnyBody ? 'flex' : 'none';
  }
}

export async function openPlayerProfile(target) {
  if (!profileModal || !target) return;
  const uid = target.userId ? String(target.userId).trim() : '';
  const isSelf = Boolean(target.isSelf) || Boolean(cloudState.user && uid && uid === cloudState.user.id);

  activeProfileTarget = {
    userId: uid || (isSelf && cloudState.user ? cloudState.user.id : ''),
    peerId: target.peerId || (target.peer && target.peer.id) || '',
    name: target.name || (target.peer && target.peer.name) || (isSelf ? cloudState.displayName : 'PLAYER'),
    color: target.color || (target.peer && target.peer.color) || '',
    peer: target.peer || null,
    isSelf,
    previewCard: target.previewCard || null
  };
  activeProfileData = null;

  const seq = ++profileFetchSeq;
  const needsFetch = Boolean(activeProfileTarget.userId);
  profileModal.classList.add('open');
  renderActiveProfileModal(needsFetch);

  if (!needsFetch) return;

  const res = await fetchPublicPlayerProfile(activeProfileTarget.userId);
  if (seq !== profileFetchSeq || !profileModal.classList.contains('open')) return;
  if (res && res.ok) {
    activeProfileData = res;
  }
  renderActiveProfileModal(false);
}

export function closePlayerProfile() {
  profileFetchSeq++;
  activeProfileTarget = null;
  activeProfileData = null;
  modalAnimSpec = null;
  if (profileModal) profileModal.classList.remove('open');
}

/* =========================================================================
   NATIVE SPRITELAB HSV ACCENT COLOR PICKER
   ========================================================================= */
function drawHueBar() {
  if (!profHueCanvas || hueDrawn) return;
  const ctx = profHueCanvas.getContext('2d');
  if (!ctx) return;
  const w = profHueCanvas.width || 240;
  const h = profHueCanvas.height || 14;
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0.00, '#ff0000');
  grad.addColorStop(0.17, '#ffff00');
  grad.addColorStop(0.33, '#00ff00');
  grad.addColorStop(0.50, '#00ffff');
  grad.addColorStop(0.67, '#0000ff');
  grad.addColorStop(0.83, '#ff00ff');
  grad.addColorStop(1.00, '#ff0000');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  hueDrawn = true;
}

function drawSvSquare() {
  if (!profSvCanvas) return;
  const ctx = profSvCanvas.getContext('2d');
  if (!ctx) return;
  const w = profSvCanvas.width || 240;
  const h = profSvCanvas.height || 108;
  const pure = hsvToRgb(pickerH, 1, 1);
  ctx.fillStyle = rgbToHex(pure.r, pure.g, pure.b);
  ctx.fillRect(0, 0, w, h);

  const whiteGrad = ctx.createLinearGradient(0, 0, w, 0);
  whiteGrad.addColorStop(0, '#ffffff');
  whiteGrad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = whiteGrad;
  ctx.fillRect(0, 0, w, h);

  const blackGrad = ctx.createLinearGradient(0, 0, 0, h);
  blackGrad.addColorStop(0, 'rgba(0,0,0,0)');
  blackGrad.addColorStop(1, '#000000');
  ctx.fillStyle = blackGrad;
  ctx.fillRect(0, 0, w, h);
}

function updateHsvCursors() {
  if (profSvCursor) {
    profSvCursor.style.left = `${(clamp(pickerS, 0, 1) * 100).toFixed(2)}%`;
    profSvCursor.style.top = `${((1 - clamp(pickerV, 0, 1)) * 100).toFixed(2)}%`;
  }
  if (profHueCursor) {
    profHueCursor.style.left = `${((clamp(pickerH, 0, 360) / 360) * 100).toFixed(2)}%`;
  }
}

function syncHsvFromHex(hex) {
  const rgb = hexToRgb(hex || '#f28c38');
  const hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
  if (hsv.s > 0.001) pickerH = hsv.h;
  pickerS = hsv.s;
  pickerV = hsv.v;
  drawHueBar();
  drawSvSquare();
  updateHsvCursors();
}

function applyPickedHsv() {
  const rgb = hsvToRgb(pickerH, pickerS, pickerV);
  draftCard.accent = rgbToHex(rgb.r, rgb.g, rgb.b);
  customizerDirty = true;
  updateHsvCursors();
  renderCustomizerPreview();
}

/* =========================================================================
   FLOATING SIDE POPOUTS (ITEM VISUAL PICKER + HSV COLOR PICKER, ZERO SHIFT)
   ========================================================================= */
function positionFloatingPopout(popEl, anchorEl) {
  if (!popEl || !anchorEl) return;
  const rect = anchorEl.getBoundingClientRect();
  const rowEl = anchorEl.closest ? anchorEl.closest('.prof-field-row') : null;
  const rowRect = rowEl ? rowEl.getBoundingClientRect() : rect;
  const popW = popEl.offsetWidth || 260;
  const popH = popEl.offsetHeight || 220;
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 800;
  const gap = 10;
  const pad = 12;

  let left;
  if (rect.right + gap + popW <= vw - pad) {
    left = rect.right + gap;
  } else if (rowRect.left - gap - popW >= pad) {
    left = rowRect.left - gap - popW;
  } else if (rect.left - gap - popW >= pad) {
    left = rect.left - gap - popW;
  } else {
    left = clamp(rect.left, pad, Math.max(pad, vw - popW - pad));
  }

  let top = rect.top - 8;
  if (top + popH > vh - pad) {
    top = vh - popH - pad;
  }
  top = Math.max(pad, top);

  popEl.style.left = `${Math.round(left)}px`;
  popEl.style.top = `${Math.round(top)}px`;
}

export function isProfilePopoutOpen() {
  const colorOpen = Boolean(profColorPopover && profColorPopover.style.display !== 'none');
  const itemOpen = Boolean(profItemPopover && profItemPopover.style.display !== 'none');
  return colorOpen || itemOpen;
}

export function closeProfilePopouts() {
  if (profColorPopover) profColorPopover.style.display = 'none';
  if (profColorTrigger) {
    profColorTrigger.classList.remove('open');
    profColorTrigger.setAttribute('aria-expanded', 'false');
  }
  if (profItemPopover) profItemPopover.style.display = 'none';
  if (profIconTrigger) {
    profIconTrigger.classList.remove('open');
    profIconTrigger.setAttribute('aria-expanded', 'false');
  }
  if (profFeaturedTrigger) {
    profFeaturedTrigger.classList.remove('open');
    profFeaturedTrigger.setAttribute('aria-expanded', 'false');
  }
  activeItemPopMode = null;
  activePopAnchor = null;
  popoutAnimTiles = [];
}

function openColorPopout() {
  if (!profColorPopover || !profColorTrigger) return;
  const wasOpen = profColorPopover.style.display !== 'none';
  closeProfilePopouts();
  if (wasOpen) return;
  profColorPopover.style.display = 'flex';
  profColorTrigger.classList.add('open');
  profColorTrigger.setAttribute('aria-expanded', 'true');
  const colorAnchor = profColorHexInput || profColorTrigger;
  activePopAnchor = colorAnchor;
  syncHsvFromHex(draftCard.accent);
  positionFloatingPopout(profColorPopover, colorAnchor);
}

function getSelectableSpritesForMode(mode) {
  const out = [];
  const list = Array.isArray(state.sprites) ? state.sprites : [];
  for (let i = 0; i < list.length; i++) {
    const sp = list[i];
    if (!sp || isBuiltinHubSpriteId(sp.id) || sp._remoteLocked) continue;
    if (mode === 'featured') {
      if (sp.collected || !isOwnedByCurrentUser(sp)) continue;
    } else {
      if (!sp.collected && !isOwnedByCurrentUser(sp)) continue;
    }
    const frames = getSpriteIconCanvases(sp);
    if (!frames.length) continue;
    out.push({ sp, frames, frameCount: frames.length });
  }
  return out;
}

function renderItemPopoutGrid() {
  if (!profItemGrid || !activeItemPopMode) return;
  const mode = activeItemPopMode;
  const q = (profItemSearch ? profItemSearch.value : '').trim().toLowerCase();
  const curId = mode === 'icon' ? (draftCard.iconSpriteId || '') : (draftCard.featuredSpriteId || '');

  profItemGrid.innerHTML = '';
  popoutAnimTiles = [];

  // Leading default tile: Character Look (for Icon) or None (for Pinned)
  const defaultName = mode === 'icon' ? 'Character Look' : 'None';
  if (!q || defaultName.toLowerCase().includes(q)) {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'prof-item-tile' + (!curId ? ' active' : '');
    tile.title = defaultName;

    if (mode === 'icon') {
      const c = document.createElement('canvas');
      c.width = 40;
      c.height = 40;
      renderCharacterPortraitToCanvas(c, { isSelf: true, color: draftCard.accent });
      tile.appendChild(c);
    } else {
      const ico = document.createElement('div');
      ico.className = 'prof-item-none-ico';
      ico.textContent = '×';
      tile.appendChild(ico);
    }

    const lbl = document.createElement('span');
    lbl.className = 'prof-item-name';
    lbl.textContent = mode === 'icon' ? 'Character' : 'None';
    tile.appendChild(lbl);

    tile.addEventListener('click', () => {
      SFX.playButton('soft');
      if (mode === 'icon') {
        draftCard.iconSpriteId = '';
        draftCard.iconFrames = [];
        draftCard.iconFps = 6;
        draftCard.avatar = captureLocalAvatarPng();
      } else {
        draftCard.featuredSpriteId = '';
        draftCard.featuredName = '';
        draftCard.featuredThumb = '';
      }
      customizerDirty = true;
      renderCustomizerPreview();
      closeProfilePopouts();
    });
    profItemGrid.appendChild(tile);
  }

  const items = getSelectableSpritesForMode(mode);
  let shown = 0;
  for (let i = 0; i < items.length; i++) {
    const { sp, frames, frameCount } = items[i];
    const spName = String(sp.name || 'SPRITE');
    if (q && !spName.toLowerCase().includes(q)) continue;
    shown++;

    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'prof-item-tile' + (curId === sp.id ? ' active' : '');
    tile.title = frameCount > 1 ? `${spName} (${frameCount} frames)` : spName;

    const c = document.createElement('canvas');
    c.width = 40;
    c.height = 40;
    drawPixelSourceCentered(c, frames[0]);
    tile.appendChild(c);

    if (frameCount > 1) {
      const badge = document.createElement('span');
      badge.className = 'prof-item-frames';
      badge.textContent = `${frameCount}f`;
      tile.appendChild(badge);
      popoutAnimTiles.push({
        canvas: c,
        canvases: frames,
        fps: clamp(Math.round(Number(sp.fps) || 6), 1, 16),
        lastIdx: 0
      });
    }

    const lbl = document.createElement('span');
    lbl.className = 'prof-item-name';
    lbl.textContent = spName;
    tile.appendChild(lbl);

    tile.addEventListener('click', () => {
      SFX.playButton('soft');
      if (mode === 'icon') {
        draftCard.iconSpriteId = sp.id;
        const pay = captureSpriteIconPayload(sp);
        draftCard.iconFrames = pay.iconFrames;
        draftCard.iconFps = pay.iconFps;
        draftCard.avatar = pay.avatar;
      } else {
        draftCard.featuredSpriteId = sp.id;
        draftCard.featuredName = spName.trim().toUpperCase().slice(0, 24);
        draftCard.featuredThumb = captureSpriteThumbPng(sp);
      }
      customizerDirty = true;
      renderCustomizerPreview();
      closeProfilePopouts();
    });
    profItemGrid.appendChild(tile);
  }

  if (shown === 0 && q) {
    const empty = document.createElement('div');
    empty.className = 'prof-item-empty';
    empty.textContent = 'No matching creations';
    profItemGrid.appendChild(empty);
  } else if (shown === 0 && items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'prof-item-empty';
    empty.textContent = 'Draw a creation to pick it here';
    profItemGrid.appendChild(empty);
  }
}

function openItemPopout(mode, anchorEl) {
  if (!profItemPopover || !anchorEl) return;
  const wasSame = activeItemPopMode === mode && profItemPopover.style.display !== 'none';
  closeProfilePopouts();
  if (wasSame) return;

  activeItemPopMode = mode;
  activePopAnchor = anchorEl;
  if (profItemPopTitle) {
    profItemPopTitle.textContent = mode === 'icon' ? 'Choose Icon' : 'Pin Creation';
  }
  if (profItemSearch) {
    profItemSearch.value = '';
  }
  anchorEl.classList.add('open');
  anchorEl.setAttribute('aria-expanded', 'true');
  profItemPopover.style.display = 'flex';
  renderItemPopoutGrid();
  positionFloatingPopout(profItemPopover, anchorEl);
  if (profItemSearch) {
    setTimeout(() => { try { profItemSearch.focus(); } catch (_) {} }, 20);
  }
}

/* =========================================================================
   ACCOUNT PROFILE CARD CUSTOMIZER
   ========================================================================= */
function renderCustomizerTriggers() {
  // Icon trigger preview thumb & label
  if (profIconTriggerLabel) {
    if (draftCard.iconSpriteId) {
      const sp = getSpriteById(draftCard.iconSpriteId);
      const fc = sp ? getSpriteIconCanvases(sp).length : (draftCard.iconFrames ? draftCard.iconFrames.length : 0);
      const nm = sp ? (sp.name || 'SPRITE') : 'Custom Icon';
      profIconTriggerLabel.textContent = fc > 1 ? `${nm} (${fc}f)` : nm;
    } else {
      profIconTriggerLabel.textContent = 'Character Look';
    }
  }
  if (profIconTriggerThumb) {
    if (draftCard.iconSpriteId) {
      const sp = getSpriteById(draftCard.iconSpriteId);
      const frames = sp ? getSpriteIconCanvases(sp) : [];
      if (frames.length > 0) {
        drawPixelSourceCentered(profIconTriggerThumb, frames[0]);
      } else if (draftCard.iconFrames && draftCard.iconFrames[0]) {
        const img = getDecodedIconImage(draftCard.iconFrames[0]);
        if (img) drawPixelSourceCentered(profIconTriggerThumb, img);
      }
    } else {
      renderCharacterPortraitToCanvas(profIconTriggerThumb, { isSelf: true, color: draftCard.accent });
    }
  }

  // Pinned trigger preview thumb & label
  if (profFeaturedTriggerLabel) {
    if (draftCard.featuredSpriteId) {
      const sp = getSpriteById(draftCard.featuredSpriteId);
      profFeaturedTriggerLabel.textContent = (sp && sp.name) || draftCard.featuredName || 'Pinned Creation';
    } else {
      profFeaturedTriggerLabel.textContent = 'None';
    }
  }
  if (profFeaturedTriggerThumb) {
    if (draftCard.featuredSpriteId) {
      const sp = getSpriteById(draftCard.featuredSpriteId);
      const frames = sp ? getSpriteIconCanvases(sp) : [];
      if (frames.length > 0) {
        profFeaturedTriggerThumb.style.display = 'block';
        drawPixelSourceCentered(profFeaturedTriggerThumb, frames[0]);
      } else if (draftCard.featuredThumb) {
        const img = getDecodedIconImage(draftCard.featuredThumb);
        profFeaturedTriggerThumb.style.display = img ? 'block' : 'none';
        if (img) drawPixelSourceCentered(profFeaturedTriggerThumb, img);
      } else {
        profFeaturedTriggerThumb.style.display = 'none';
      }
    } else {
      profFeaturedTriggerThumb.style.display = 'none';
    }
  }
}

function renderCustomizerPreview() {
  if (profMiniCard) {
    profMiniCard.style.setProperty('--prof-accent', draftCard.accent);
  }
  applyIconVisual(profPreviewAvatarCanvas, profPreviewAvatarImg, {
    isSelf: true,
    card: draftCard,
    color: draftCard.accent,
    slot: 'preview'
  });

  if (profSnapLookBtn) {
    profSnapLookBtn.style.display = draftCard.iconSpriteId ? 'none' : '';
  }

  if (profPreviewAnimTag) {
    const liveSp = draftCard.iconSpriteId ? getSpriteById(draftCard.iconSpriteId) : null;
    const fCount = liveSp ? getSpriteIconCanvases(liveSp).length : (draftCard.iconFrames ? draftCard.iconFrames.length : 0);
    if (fCount > 1) {
      profPreviewAnimTag.textContent = `${fCount}f`;
      profPreviewAnimTag.style.display = 'inline-flex';
    } else {
      profPreviewAnimTag.style.display = 'none';
    }
  }

  if (profPreviewName) {
    profPreviewName.textContent = (cloudState.displayName || 'PLAYER').toUpperCase().slice(0, 20);
  }
  if (profPreviewStatus) {
    profPreviewStatus.textContent = draftCard.status || '';
    profPreviewStatus.style.display = draftCard.status ? 'block' : 'none';
  }
  if (profBioCount) {
    profBioCount.textContent = `${(draftCard.bio || '').length}/140`;
  }
  if (profColorChip) {
    profColorChip.style.background = draftCard.accent;
  }
  if (profColorHexInput && document.activeElement !== profColorHexInput) {
    profColorHexInput.value = draftCard.accent.toUpperCase();
  }
  renderCustomizerTriggers();
}

export function syncProfileCustomizerFromState(force = false) {
  if (customizerDirty && !force) {
    renderCustomizerPreview();
    return;
  }
  draftCard = sanitizeProfileCard(state.profileCard);
  customizerDirty = false;
  if (profStatusInput && document.activeElement !== profStatusInput) {
    profStatusInput.value = draftCard.status || '';
  }
  if (profBioInput && document.activeElement !== profBioInput) {
    profBioInput.value = draftCard.bio || '';
  }
  syncHsvFromHex(draftCard.accent);
  renderCustomizerPreview();
}

export function initProfileUI() {
  if (closeProfileX) {
    closeProfileX.addEventListener('click', () => {
      SFX.playButton('soft');
      closePlayerProfile();
    });
  }
  if (profileModal) {
    profileModal.addEventListener('click', e => {
      if (e.target === profileModal) {
        SFX.playButton('soft');
        closePlayerProfile();
      }
    });
  }

  // Floating side popout triggers (Icon, Pinned, Color)
  if (profIconTrigger) {
    profIconTrigger.addEventListener('click', e => {
      e.stopPropagation();
      SFX.playButton('soft');
      openItemPopout('icon', profIconTrigger);
    });
  }
  if (profFeaturedTrigger) {
    profFeaturedTrigger.addEventListener('click', e => {
      e.stopPropagation();
      SFX.playButton('soft');
      openItemPopout('featured', profFeaturedTrigger);
    });
  }
  if (profColorTrigger) {
    profColorTrigger.addEventListener('click', e => {
      e.stopPropagation();
      SFX.playButton('soft');
      openColorPopout();
    });
  }
  if (profColorCloseBtn) {
    profColorCloseBtn.addEventListener('click', () => {
      SFX.playButton('soft');
      closeProfilePopouts();
    });
  }
  if (profItemCloseBtn) {
    profItemCloseBtn.addEventListener('click', () => {
      SFX.playButton('soft');
      closeProfilePopouts();
    });
  }
  if (profItemSearch) {
    profItemSearch.addEventListener('input', () => {
      renderItemPopoutGrid();
    });
  }

  // Close floating popouts cleanly on outside click or viewport resize
  window.addEventListener('pointerdown', e => {
    if (!isProfilePopoutOpen()) return;
    const t = e.target;
    if (profColorPopover && profColorPopover.contains(t)) return;
    if (profItemPopover && profItemPopover.contains(t)) return;
    if (profColorTrigger && profColorTrigger.contains(t)) return;
    if (profIconTrigger && profIconTrigger.contains(t)) return;
    if (profFeaturedTrigger && profFeaturedTrigger.contains(t)) return;
    closeProfilePopouts();
  });
  window.addEventListener('resize', () => {
    if (!isProfilePopoutOpen() || !activePopAnchor) return;
    if (profColorPopover && profColorPopover.style.display !== 'none') {
      positionFloatingPopout(profColorPopover, activePopAnchor);
    } else if (profItemPopover && profItemPopover.style.display !== 'none') {
      positionFloatingPopout(profItemPopover, activePopAnchor);
    }
  });
  if (discoverBody) {
    discoverBody.addEventListener('scroll', () => {
      if (!isProfilePopoutOpen() || !activePopAnchor) return;
      if (profColorPopover && profColorPopover.style.display !== 'none') {
        positionFloatingPopout(profColorPopover, activePopAnchor);
      } else if (profItemPopover && profItemPopover.style.display !== 'none') {
        positionFloatingPopout(profItemPopover, activePopAnchor);
      }
    }, { passive: true });
  }

  if (profSvCanvas) {
    let svDrag = false;
    const pickSv = e => {
      const rect = profSvCanvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pickerS = clamp((e.clientX - rect.left) / rect.width, 0, 1);
      pickerV = clamp(1 - (e.clientY - rect.top) / rect.height, 0, 1);
      applyPickedHsv();
    };
    profSvCanvas.addEventListener('pointerdown', e => {
      svDrag = true;
      try { profSvCanvas.setPointerCapture(e.pointerId); } catch (_) {}
      pickSv(e);
    });
    profSvCanvas.addEventListener('pointermove', e => {
      if (svDrag) pickSv(e);
    });
    const endSv = e => {
      if (!svDrag) return;
      svDrag = false;
      try { profSvCanvas.releasePointerCapture(e.pointerId); } catch (_) {}
    };
    profSvCanvas.addEventListener('pointerup', endSv);
    profSvCanvas.addEventListener('pointercancel', endSv);
  }

  if (profHueCanvas) {
    let hueDrag = false;
    const pickHue = e => {
      const rect = profHueCanvas.getBoundingClientRect();
      if (rect.width <= 0) return;
      pickerH = clamp(((e.clientX - rect.left) / rect.width) * 360, 0, 359.9);
      drawSvSquare();
      applyPickedHsv();
    };
    profHueCanvas.addEventListener('pointerdown', e => {
      hueDrag = true;
      try { profHueCanvas.setPointerCapture(e.pointerId); } catch (_) {}
      pickHue(e);
    });
    profHueCanvas.addEventListener('pointermove', e => {
      if (hueDrag) pickHue(e);
    });
    const endHue = e => {
      if (!hueDrag) return;
      hueDrag = false;
      try { profHueCanvas.releasePointerCapture(e.pointerId); } catch (_) {}
    };
    profHueCanvas.addEventListener('pointerup', endHue);
    profHueCanvas.addEventListener('pointercancel', endHue);
  }

  if (profColorHexInput) {
    profColorHexInput.addEventListener('input', () => {
      const norm = normalizeHex(profColorHexInput.value);
      if (norm && norm.length === 7) {
        draftCard.accent = norm;
        customizerDirty = true;
        syncHsvFromHex(norm);
        renderCustomizerPreview();
      }
    });
    profColorHexInput.addEventListener('blur', () => {
      profColorHexInput.value = draftCard.accent.toUpperCase();
    });
  }

  if (profSnapLookBtn) {
    profSnapLookBtn.addEventListener('click', () => {
      SFX.playButton('soft');
      closeProfilePopouts();
      draftCard.iconSpriteId = '';
      draftCard.iconFrames = [];
      draftCard.iconFps = 6;
      draftCard.avatar = captureLocalAvatarPng();
      customizerDirty = true;
      renderCustomizerPreview();
    });
  }

  if (profDrawIconBtn) {
    profDrawIconBtn.addEventListener('click', () => {
      SFX.playButton('soft');
      closeProfilePopouts();
      emitWorldEvent('discover:close');
      openEditor(null);
    });
  }

  if (profStatusInput) {
    profStatusInput.addEventListener('input', () => {
      draftCard.status = profStatusInput.value.replace(/[\r\n]+/g, ' ').slice(0, 32);
      customizerDirty = true;
      renderCustomizerPreview();
    });
  }

  if (profBioInput) {
    profBioInput.addEventListener('input', () => {
      draftCard.bio = profBioInput.value.slice(0, 140);
      customizerDirty = true;
      if (profBioCount) profBioCount.textContent = `${draftCard.bio.length}/140`;
    });
  }

  if (profPreviewBtn) {
    profPreviewBtn.addEventListener('click', () => {
      SFX.playButton('soft');
      closeProfilePopouts();
      openPlayerProfile({
        userId: cloudState.user ? cloudState.user.id : '',
        name: cloudState.displayName || 'PLAYER',
        isSelf: true,
        previewCard: sanitizeProfileCard(draftCard)
      });
    });
  }

  if (profSaveBtn) {
    profSaveBtn.addEventListener('click', async () => {
      closeProfilePopouts();
      if (draftCard.iconSpriteId) {
        const sp = getSpriteById(draftCard.iconSpriteId);
        if (sp) {
          const pay = captureSpriteIconPayload(sp);
          draftCard.iconFrames = pay.iconFrames;
          draftCard.iconFps = pay.iconFps;
          draftCard.avatar = pay.avatar;
        }
      } else if (!draftCard.avatar) {
        draftCard.avatar = captureLocalAvatarPng();
      }
      if (draftCard.featuredSpriteId && !draftCard.featuredThumb) {
        const sp = getSpriteById(draftCard.featuredSpriteId);
        if (sp) {
          draftCard.featuredName = String(sp.name || '').trim().toUpperCase().slice(0, 24);
          draftCard.featuredThumb = captureSpriteThumbPng(sp);
        }
      }
      profSaveBtn.disabled = true;
      profSaveBtn.textContent = 'Saving...';
      const res = await cloudUpdateProfileCard(draftCard);
      profSaveBtn.disabled = false;
      customizerDirty = false;
      clearTimeout(saveFeedbackTimer);
      if (res && (res.ok || res.queued)) {
        SFX.playCollect();
        profSaveBtn.textContent = 'Saved ✓';
        saveFeedbackTimer = setTimeout(() => {
          if (profSaveBtn) profSaveBtn.textContent = 'Save Profile';
        }, 1600);
      } else {
        SFX.playError();
        profSaveBtn.textContent = 'Save Profile';
        showToast((res && res.message) || 'COULD NOT SAVE PROFILE');
      }
    });
  }

  onWorldEvent('cloud:profile-updated', () => {
    syncProfileCustomizerFromState(false);
    if (profileModal && profileModal.classList.contains('open')) {
      renderActiveProfileModal(false);
    }
  });
  onWorldEvent('cloud:status', () => {
    syncProfileCustomizerFromState(false);
    if (profileModal && profileModal.classList.contains('open')) {
      renderActiveProfileModal(false);
    }
  });
  onWorldEvent('cloud:friends', () => {
    if (profileModal && profileModal.classList.contains('open')) {
      renderActiveProfileModal(false);
    }
  });
  onWorldEvent('cloud:lobby', () => {
    if (profileModal && profileModal.classList.contains('open')) {
      renderActiveProfileModal(false);
    }
  });
  onWorldEvent('storage:sprites-saved', () => {
    renderCustomizerTriggers();
    if (activeItemPopMode && profItemPopover && profItemPopover.style.display !== 'none') {
      renderItemPopoutGrid();
    }
  });

  syncProfileCustomizerFromState(true);
}
