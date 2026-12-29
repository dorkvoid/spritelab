import { SFX } from '../audio.js';
import {
  defaultProfileCard,
  farbackHasArt,
  getTypeDef,
  PROFILE_ACCENTS,
  PROFILE_BANNERS,
  sanitizeProfileCard
} from '../constants.js';
import {
  closeProfileX,
  profAccentCustomInput,
  profAccentSwatches,
  profBannerSeg,
  profBioCount,
  profBioInput,
  profFeaturedSelect,
  profileActionsEl,
  profileAvatarCanvas,
  profileAvatarFrame,
  profileAvatarImg,
  profileBannerCanvas,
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
  profMiniAvatarBox,
  profMiniCard,
  profPreviewAvatarCanvas,
  profPreviewAvatarImg,
  profPreviewBannerCanvas,
  profPreviewBtn,
  profPreviewName,
  profPreviewStatus,
  profSaveBtn,
  profSnapLookBtn,
  profStatusInput,
  showToast
} from '../dom.js';
import {
  acceptFriendRequest,
  cloudState,
  cloudUpdateProfileCard,
  fetchPublicPlayerProfile,
  getFriendRelation,
  joinOnlinePlayer,
  sendFriendRequest,
  sendPlayerInvite
} from '../cloud.js';
import { visitPublishedWorld } from '../discover.js';
import { emitWorldEvent, onWorldEvent } from '../events.js';
import { renderFarbackPreviewToCanvas } from '../farback.js';
import { isBuiltinHubSpriteId } from '../hubworld.js';
import { isOwnedByCurrentUser } from '../integrity.js';
import { renderCharacterPortraitToCanvas } from '../renderer.js';
import { getSpriteById, runtime, state } from '../state.js';

/* =========================================================================
   CUSTOMIZABLE PLAYER PROFILE CARD MODAL & ACCOUNT CUSTOMIZER
   ========================================================================= */
let activeProfileTarget = null;
let activeProfileData = null;
let profileFetchSeq = 0;

let draftCard = defaultProfileCard();
let customizerDirty = false;
let saveFeedbackTimer = null;

function parseHexRgb(hex) {
  const s = String(hex || '#f28c38').replace('#', '');
  if (s.length !== 6) return { r: 242, g: 140, b: 56 };
  const n = parseInt(s, 16);
  if (!Number.isFinite(n)) return { r: 242, g: 140, b: 56 };
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function mixRgb(a, b, t) {
  const k = Math.max(0, Math.min(1, t));
  return {
    r: Math.round(a.r + (b.r - a.r) * k),
    g: Math.round(a.g + (b.g - a.g) * k),
    b: Math.round(a.b + (b.b - a.b) * k)
  };
}

function rgbCss(c, alpha = 1) {
  if (alpha >= 0.999) return `rgb(${c.r},${c.g},${c.b})`;
  return `rgba(${c.r},${c.g},${c.b},${alpha.toFixed(3)})`;
}

export function drawProfileBanner(canvas, bannerKey, accentHex) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width || 230;
  const h = canvas.height || 44;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = false;

  const pat = PROFILE_BANNERS.includes(String(bannerKey || '').toUpperCase())
    ? String(bannerKey).toUpperCase()
    : 'GRID';
  const acc = parseHexRgb(accentHex);
  const dark = { r: 16, g: 19, b: 26 };
  const deep = { r: 11, g: 13, b: 19 };
  const baseTop = mixRgb(deep, acc, 0.14);
  const baseMid = mixRgb(dark, acc, 0.22);
  const baseBot = mixRgb(dark, acc, 0.08);
  const lineSoft = mixRgb(dark, acc, 0.32);
  const lineBright = mixRgb(dark, acc, 0.62);
  const hi = mixRgb(acc, { r: 255, g: 255, b: 255 }, 0.35);

  // Crisp stepped pixel sky backdrop
  const bands = 4;
  for (let i = 0; i < bands; i++) {
    const t = i / (bands - 1);
    const col = t < 0.5 ? mixRgb(baseTop, baseMid, t * 2) : mixRgb(baseMid, baseBot, (t - 0.5) * 2);
    const y0 = Math.floor((i / bands) * h);
    const y1 = Math.ceil(((i + 1) / bands) * h);
    ctx.fillStyle = rgbCss(col);
    ctx.fillRect(0, y0, w, Math.max(1, y1 - y0));
  }

  if (pat === 'GRID') {
    ctx.fillStyle = rgbCss(lineSoft, 0.55);
    for (let x = 0; x < w; x += 8) ctx.fillRect(x, 0, 1, h);
    for (let y = 0; y < h; y += 8) ctx.fillRect(0, y, w, 1);
    ctx.fillStyle = rgbCss(lineBright, 0.65);
    for (let x = 0; x < w; x += 24) ctx.fillRect(x, 0, 1, h);
    for (let y = 0; y < h; y += 24) ctx.fillRect(0, y, w, 1);
    ctx.fillStyle = rgbCss(hi, 0.85);
    for (let x = 0; x < w; x += 24) {
      for (let y = 0; y < h; y += 24) {
        ctx.fillRect(x, y, 1, 1);
      }
    }
  } else if (pat === 'STARS') {
    let seed = (acc.r * 73 + acc.g * 151 + acc.b * 283) | 1;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 42; i++) {
      const sx = Math.floor(rand() * w);
      const sy = Math.floor(rand() * (h - 3));
      const big = i % 7 === 0;
      ctx.fillStyle = big ? rgbCss(hi, 0.92) : rgbCss(lineBright, 0.55 + rand() * 0.4);
      ctx.fillRect(sx, sy, 1, 1);
      if (big && sx > 1 && sx < w - 2 && sy > 1 && sy < h - 3) {
        ctx.fillStyle = rgbCss(lineBright, 0.52);
        ctx.fillRect(sx - 1, sy, 1, 1);
        ctx.fillRect(sx + 1, sy, 1, 1);
        ctx.fillRect(sx, sy - 1, 1, 1);
        ctx.fillRect(sx, sy + 1, 1, 1);
      }
    }
    // Crisp pixel crescent moon (positioned clear of the top-right close button)
    const mx = Math.round(w * 0.72);
    const my = 12;
    ctx.fillStyle = rgbCss(hi, 0.92);
    ctx.fillRect(mx, my - 3, 4, 1);
    ctx.fillRect(mx - 1, my - 2, 2, 1);
    ctx.fillRect(mx - 2, my - 1, 2, 3);
    ctx.fillRect(mx - 1, my + 2, 2, 1);
    ctx.fillRect(mx, my + 3, 4, 1);
  } else if (pat === 'CLOUDS') {
    const drawCloud = (cx, cy, cw, col) => {
      ctx.fillStyle = col;
      ctx.fillRect(cx, cy + 3, cw, 5);
      ctx.fillRect(cx + 3, cy + 1, Math.max(4, cw - 6), 3);
      ctx.fillRect(cx + Math.floor(cw * 0.28), cy - 1, Math.max(4, Math.floor(cw * 0.42)), 2);
    };
    drawCloud(12, 14, 34, rgbCss(lineSoft, 0.72));
    drawCloud(68, 9, 42, rgbCss(lineBright, 0.42));
    drawCloud(132, 16, 38, rgbCss(lineSoft, 0.78));
    drawCloud(184, 10, 32, rgbCss(lineBright, 0.46));
    drawCloud(36, 25, 48, rgbCss(lineBright, 0.34));
    drawCloud(102, 27, 52, rgbCss(lineBright, 0.3));
    drawCloud(166, 24, 42, rgbCss(lineSoft, 0.65));
  } else if (pat === 'STRIPES') {
    const step = 10;
    ctx.fillStyle = rgbCss(lineSoft, 0.52);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const m = (x + y) % step;
        if (m < 4) ctx.fillRect(x, y, 1, 1);
      }
    }
    ctx.fillStyle = rgbCss(lineBright, 0.35);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if ((x + y) % step === 0) ctx.fillRect(x, y, 1, 1);
      }
    }
  } else if (pat === 'CHECKER') {
    const sz = 6;
    ctx.fillStyle = rgbCss(lineSoft, 0.48);
    for (let y = 0; y < h; y += sz) {
      for (let x = 0; x < w; x += sz) {
        if (((x / sz) + (y / sz)) % 2 === 0) {
          ctx.fillRect(x, y, sz, sz);
        }
      }
    }
    ctx.fillStyle = rgbCss(deep, 0.38);
    ctx.fillRect(0, 0, w, Math.floor(h * 0.32));
  }

  // Crisp 1px accent trim along the bottom edge
  ctx.fillStyle = rgbCss(acc, 0.85);
  ctx.fillRect(0, h - 1, w, 1);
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
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  const cw = canvas.width;
  const ch = canvas.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, cw, ch);

  if (sp.type === 'FARBACK' && sp.farbackOpts && farbackHasArt(sp.farbackOpts)) {
    renderFarbackPreviewToCanvas(ctx, cw, ch, sp.farbackOpts.layers);
    return true;
  }

  let frames = sp._canvases || [];
  if (sp.type === 'BODY' && sp.subType !== 'MOTION' && sp._stateCanvases) {
    const stand = sp._stateCanvases.STAND || sp._stateCanvases.WALK;
    if (stand && stand.length > 0) frames = stand;
  }
  const src = frames && frames[0];
  if (!src) return false;

  const sw = src.width || 19;
  const sh = src.height || 19;
  const maxScale = Math.min(cw / sw, ch / sh);
  const pxScale = maxScale >= 1 ? Math.floor(maxScale) : maxScale;
  const dw = Math.max(1, Math.round(sw * pxScale));
  const dh = Math.max(1, Math.round(sh * pxScale));
  const dx = Math.floor((cw - dw) * 0.5);
  const dy = Math.floor((ch - dh) * 0.5);
  ctx.drawImage(src, dx, dy, dw, dh);
  return true;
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

function applyAvatarVisual(canvasEl, imgEl, { isSelf = false, peer = null, savedAvatar = '', color = '' } = {}) {
  if (!canvasEl || !imgEl) return;
  // Live in-room peer always renders their real-time equipped outfit!
  if (peer) {
    imgEl.style.display = 'none';
    canvasEl.style.display = 'block';
    renderCharacterPortraitToCanvas(canvasEl, { peer, color });
    return;
  }
  if (savedAvatar && savedAvatar.startsWith('data:image/png;base64,')) {
    canvasEl.style.display = 'none';
    imgEl.src = savedAvatar;
    imgEl.style.display = 'block';
    return;
  }
  imgEl.style.display = 'none';
  canvasEl.style.display = 'block';
  renderCharacterPortraitToCanvas(canvasEl, { isSelf, color });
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
    return;
  }

  const uid = target && target.userId ? String(target.userId) : '';
  const displayName = (target && target.name) || 'PLAYER';

  if (uid && cloudState.user && uid !== cloudState.user.id) {
    const rel = getFriendRelation(uid);
    if (rel.kind === 'none') {
      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'btn';
      addBtn.textContent = '+ Friend';
      addBtn.addEventListener('click', async () => {
        addBtn.disabled = true;
        addBtn.textContent = '...';
        const res = await sendFriendRequest(uid, displayName);
        if (!res.ok) {
          addBtn.disabled = false;
          addBtn.textContent = '+ Friend';
          SFX.playError();
          showToast(res.message || 'COULD NOT ADD FRIEND');
        }
      });
      profileActionsEl.appendChild(addBtn);
    } else if (rel.kind === 'incoming' && rel.id) {
      const accBtn = document.createElement('button');
      accBtn.type = 'button';
      accBtn.className = 'btn primary';
      accBtn.textContent = 'Accept';
      accBtn.addEventListener('click', async () => {
        accBtn.disabled = true;
        accBtn.textContent = '...';
        const res = await acceptFriendRequest(rel.id, displayName);
        if (!res.ok) {
          accBtn.disabled = false;
          accBtn.textContent = 'Accept';
          SFX.playError();
          showToast(res.message || 'COULD NOT ACCEPT');
        }
      });
      profileActionsEl.appendChild(accBtn);
    } else if (rel.kind === 'outgoing') {
      const sentBtn = document.createElement('button');
      sentBtn.type = 'button';
      sentBtn.className = 'btn';
      sentBtn.textContent = 'Req Sent';
      sentBtn.disabled = true;
      profileActionsEl.appendChild(sentBtn);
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
  drawProfileBanner(profileBannerCanvas, card.banner, card.accent);

  applyAvatarVisual(profileAvatarCanvas, profileAvatarImg, {
    isSelf,
    peer: livePeer,
    savedAvatar: isSelf ? (card.avatar || '') : (livePeer ? '' : (card.avatar || '')),
    color: (livePeer && livePeer.color) || (onlineMatch && onlineMatch.color) || target.color || card.accent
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
      else if (onlineMatch.instanceMode === 'public') parts.push(`Online · ${onlineMatch.worldName}`);
      else if (onlineMatch.instanceMode === 'party') parts.push(`Online · ${onlineMatch.worldName}`);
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

  // Bio (hidden completely when empty)
  if (profileBioEl) {
    if (card.bio) {
      profileBioEl.textContent = card.bio;
      profileBioEl.style.display = 'block';
    } else {
      profileBioEl.textContent = '';
      profileBioEl.style.display = 'none';
    }
  }

  // Pinned creation (hidden when unset)
  const creations = (data && Array.isArray(data.creations)) ? data.creations : [];
  if (profilePinWrap) {
    let pinName = card.featuredName || '';
    let pinThumb = card.featuredThumb || '';
    if (isSelf && card.featuredSpriteId && (!pinThumb || !pinName)) {
      const localSp = getSpriteById(card.featuredSpriteId);
      if (localSp) {
        if (!pinName) pinName = String(localSp.name || '').toUpperCase().slice(0, 32);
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

  // Published Worlds showcase (hidden if empty)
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

  // Published Creations showcase (hidden if empty)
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
  if (profileModal) profileModal.classList.remove('open');
}

/* =========================================================================
   ACCOUNT PROFILE CARD CUSTOMIZER
   ========================================================================= */
function populateFeaturedSelect() {
  if (!profFeaturedSelect) return;
  const curId = draftCard.featuredSpriteId || '';
  profFeaturedSelect.innerHTML = '';

  const noneOpt = document.createElement('option');
  noneOpt.value = '';
  noneOpt.textContent = 'None';
  profFeaturedSelect.appendChild(noneOpt);

  let foundCurrent = !curId;
  const list = Array.isArray(state.sprites) ? state.sprites : [];
  for (let i = 0; i < list.length; i++) {
    const sp = list[i];
    if (!sp || isBuiltinHubSpriteId(sp.id) || sp._remoteLocked || sp.collected) continue;
    if (!isOwnedByCurrentUser(sp)) continue;
    const opt = document.createElement('option');
    opt.value = sp.id;
    opt.textContent = sp.name || 'SPRITE';
    profFeaturedSelect.appendChild(opt);
    if (sp.id === curId) foundCurrent = true;
  }

  if (!foundCurrent && curId) {
    const opt = document.createElement('option');
    opt.value = curId;
    opt.textContent = draftCard.featuredName || 'Pinned Creation';
    profFeaturedSelect.appendChild(opt);
  }
  profFeaturedSelect.value = curId;
}

function renderCustomizerPreview() {
  if (profMiniCard) {
    profMiniCard.style.setProperty('--prof-accent', draftCard.accent);
  }
  drawProfileBanner(profPreviewBannerCanvas, draftCard.banner, draftCard.accent);
  applyAvatarVisual(profPreviewAvatarCanvas, profPreviewAvatarImg, {
    isSelf: true,
    savedAvatar: draftCard.avatar || '',
    color: draftCard.accent
  });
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
  if (profAccentSwatches) {
    const btns = profAccentSwatches.querySelectorAll('.prof-swatch');
    for (let i = 0; i < btns.length; i++) {
      const b = btns[i];
      b.classList.toggle('active', String(b.dataset.color || '').toLowerCase() === draftCard.accent.toLowerCase());
    }
  }
  if (profAccentCustomInput && profAccentCustomInput.value.toLowerCase() !== draftCard.accent.toLowerCase()) {
    profAccentCustomInput.value = draftCard.accent;
  }
  if (profBannerSeg) {
    const btns = profBannerSeg.querySelectorAll('button[data-banner]');
    for (let i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('active', btns[i].dataset.banner === draftCard.banner);
    }
  }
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
  populateFeaturedSelect();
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

  // Build accent palette swatches
  if (profAccentSwatches) {
    profAccentSwatches.innerHTML = '';
    for (let i = 0; i < PROFILE_ACCENTS.length; i++) {
      const hex = PROFILE_ACCENTS[i];
      const sw = document.createElement('button');
      sw.type = 'button';
      sw.className = 'prof-swatch';
      sw.dataset.color = hex;
      sw.style.background = hex;
      sw.setAttribute('aria-label', `Accent ${hex}`);
      sw.addEventListener('click', () => {
        SFX.playButton('soft');
        draftCard.accent = hex;
        customizerDirty = true;
        renderCustomizerPreview();
      });
      profAccentSwatches.appendChild(sw);
    }
  }

  if (profAccentCustomInput) {
    profAccentCustomInput.addEventListener('input', () => {
      const v = String(profAccentCustomInput.value || '').trim().toLowerCase();
      if (/^#[0-9a-f]{6}$/.test(v)) {
        draftCard.accent = v;
        customizerDirty = true;
        renderCustomizerPreview();
      }
    });
  }

  if (profBannerSeg) {
    profBannerSeg.addEventListener('click', e => {
      const btn = e.target.closest('button[data-banner]');
      if (!btn || !btn.dataset.banner) return;
      SFX.playButton('soft');
      draftCard.banner = btn.dataset.banner;
      customizerDirty = true;
      renderCustomizerPreview();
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

  if (profFeaturedSelect) {
    profFeaturedSelect.addEventListener('change', () => {
      const sid = profFeaturedSelect.value || '';
      draftCard.featuredSpriteId = sid;
      if (sid) {
        const sp = getSpriteById(sid);
        draftCard.featuredName = sp ? String(sp.name || '').trim().toUpperCase().slice(0, 32) : '';
        draftCard.featuredThumb = sp ? captureSpriteThumbPng(sp) : '';
      } else {
        draftCard.featuredName = '';
        draftCard.featuredThumb = '';
      }
      customizerDirty = true;
    });
  }

  if (profSnapLookBtn) {
    profSnapLookBtn.addEventListener('click', () => {
      SFX.playButton('soft');
      const png = captureLocalAvatarPng();
      if (png) {
        draftCard.avatar = png;
        customizerDirty = true;
        renderCustomizerPreview();
      }
    });
  }

  if (profPreviewBtn) {
    profPreviewBtn.addEventListener('click', () => {
      SFX.playButton('soft');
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
      if (!draftCard.avatar) {
        draftCard.avatar = captureLocalAvatarPng();
      }
      if (draftCard.featuredSpriteId && !draftCard.featuredThumb) {
        const sp = getSpriteById(draftCard.featuredSpriteId);
        if (sp) {
          draftCard.featuredName = String(sp.name || '').trim().toUpperCase().slice(0, 32);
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

  // Keep customizer & open profile modal synced with live app events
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
    populateFeaturedSelect();
  });

  syncProfileCustomizerFromState(true);
}
