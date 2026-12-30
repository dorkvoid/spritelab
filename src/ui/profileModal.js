import { SFX } from '../audio.js';
import {
  defaultProfileCard,
  DYNAMIC_DEFAULT_SIZE,
  DYNAMIC_MAX_CELS,
  farbackHasArt,
  getTypeDef,
  sanitizeProfileCard,
  TILE
} from '../constants.js';
import {
  compileDynamicProgram,
  drawDynamicSpriteToCard,
  drawDynamicSpriteToThumb,
  getDynamicDuration,
  shouldAnimateDynamicThumb
} from '../dynamicEngine.js';
import {
  closeProfileX,
  discoverAccountPane,
  discoverBody,
  discoverModal,
  isAnyModalOpen,
  profBgColorChip,
  profBgColorTrigger,
  profBgModeCover,
  profBgModeTile,
  profBgOpacityInput,
  profBgOpacityVal,
  profBgScale1,
  profBgScale2,
  profBgScale3,
  profBgScaleGroup,
  profBgTileOptsRow,
  profBgTileTrigger,
  profBgTileTriggerLabel,
  profBgTileTriggerThumb,
  profBioCount,
  profBioInput,
  profColorChip,
  profColorCloseBtn,
  profColorHexInput,
  profColorPopover,
  profColorPopTitle,
  profColorResetBtn,
  profColorTrigger,
  profDrawDynBtn,
  profDrawIconBtn,
  profDrawTileBtn,
  profDynCenterBtn,
  profDynLayerBack,
  profDynLayerFront,
  profDynOptsRow,
  profDynScale1,
  profDynScale2,
  profDynScale3,
  profDynTrigger,
  profDynTriggerLabel,
  profDynTriggerThumb,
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
  profileBgLayer,
  profileBioEl,
  profileBodyEl,
  profileCreationsCount,
  profileCreationsGrid,
  profileCreationsWrap,
  profileDynCanvas,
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
  profMiniBgLayer,
  profMiniCard,
  profPreviewAnimTag,
  profPreviewAvatarCanvas,
  profPreviewAvatarImg,
  profPreviewBtn,
  profPreviewDynCanvas,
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
import { camera, getSpriteById, player, runtime, state, viewport } from '../state.js';
import { clamp, hexToRgb, hsvToRgb, normalizeHex, rgbToHex, rgbToHsv } from '../utils.js';
import { worldToScreen } from '../world.js';

/* =========================================================================
   MANYLAND / PICTORBIT-INSPIRED PLAYER PROFILE CARDS & CUSTOMIZER
   - Full-bleed square pixel icons (static, animated, or scripted Dynamic)
   - Custom Accent + Background Color (adaptive light/dark contrast)
   - Seamless pixel-art Background Tiling / Farback wallpaper (1x/2x/3x, Fill, Opacity)
   - Live animated Profile Dynamic (Header / Stage / Corner) synced across players
   - Floating side popouts with live pixel previews (zero layout shift)
   ========================================================================= */
const DEFAULT_ACCENT = '#f28c38';
const DEFAULT_DARK_BG = '#14161b';

let activeProfileTarget = null;
let activeProfileData = null;
let profileFetchSeq = 0;
let profilePopoutActive = false;
let popoutFixedLeft = null;
let popoutFixedTop = null;
let popoutDragState = null;

let draftCard = defaultProfileCard();
let customizerDirty = false;
let saveFeedbackTimer = null;

// Shared HSV floating color picker state ('accent' | 'bg')
let activeColorTarget = 'accent';
let pickerH = 27;
let pickerS = 0.77;
let pickerV = 0.95;
let hueDrawn = false;

// Live animation playback specs (driven in tickProfileAnimations)
let modalAnimSpec = null;     // { canvases?, urls?, dynSprite?, fps, lastIdx }
let previewAnimSpec = null;   // { canvases?, urls?, dynSprite?, fps, lastIdx }
let modalBgAnimSpec = null;   // { el, urls, fps, lastIdx }
let previewBgAnimSpec = null; // { el, urls, fps, lastIdx }
let modalDynSpec = null;      // { canvas, sp }
let previewDynSpec = null;    // { canvas, sp }
let popoutAnimTiles = [];     // [{ canvas, canvases?, dynSprite?, fps, lastIdx }]

let activeItemPopMode = null; // null | 'icon' | 'bgtile' | 'dynamic' | 'featured'
let activePopAnchor = null;
let lastProfAnimAt = 0;

const decodedIconCache = new Map();     // dataUrl -> { img, ready }
const localTileUrlCache = new WeakMap(); // sprite -> { framesRef, urls, size, fps }
const remoteDynCache = new Map();       // payloadKey -> hydrated sprite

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
    if (decodedIconCache.size > 180) decodedIconCache.clear();
    decodedIconCache.set(url, entry);
  }
  return entry.ready ? entry.img : null;
}

/* Draws a pixel source centered with comfortable padding (for picker tiles / thumbs) */
function drawPixelSourceCentered(canvas, src) {
  if (!canvas || !src) return false;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  const cw = canvas.width || 40;
  const ch = canvas.height || 40;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, cw, ch);

  const sw = src.naturalWidth || src.width || 19;
  const sh = src.naturalHeight || src.height || 19;
  if (sw <= 0 || sh <= 0) return false;
  const pad = cw >= 40 ? 3 : 1;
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

/* Draws a pixel source EDGE-TO-EDGE filling 100% of the square canvas with crisp pixels */
function drawPixelSourceFullSquare(canvas, src) {
  if (!canvas || !src) return false;
  const sw = src.naturalWidth || src.width || 19;
  const sh = src.naturalHeight || src.height || 19;
  if (sw <= 0 || sh <= 0) return false;

  if (sw === sh) {
    const side = clamp(sw, 8, 64);
    if (canvas.width !== side || canvas.height !== side) {
      canvas.width = side;
      canvas.height = side;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, side, side);
    ctx.drawImage(src, 0, 0, side, side);
    return true;
  }

  const side = clamp(Math.max(sw, sh), 16, 64);
  if (canvas.width !== side || canvas.height !== side) {
    canvas.width = side;
    canvas.height = side;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, side, side);
  const scale = Math.max(side / sw, side / sh);
  const dw = Math.round(sw * scale);
  const dh = Math.round(sh * scale);
  const dx = Math.round((side - dw) * 0.5);
  const dy = Math.round((side - dh) * 0.5);
  ctx.drawImage(src, dx, dy, dw, dh);
  return true;
}

function drawDynamicToStageCanvas(canvas, sp, tSec = 0, fullSquare = false) {
  if (!canvas || !sp || !sp._canvases || sp._canvases.length === 0) return false;
  const s = clamp(Number(sp.size) || DYNAMIC_DEFAULT_SIZE, 8, 57);
  const dim = fullSquare ? s : clamp(Math.round(s * 1.38), 28, 72);
  if (canvas.width !== dim || canvas.height !== dim) {
    canvas.width = dim;
    canvas.height = dim;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  drawDynamicSpriteToThumb(ctx, sp, tSec);
  return true;
}

function renderCardDynamicOverlay(canvas, hostEl, sp, card, tSec = 0, displayName = 'PLAYER', isMini = false) {
  if (!canvas || !hostEl || !sp || !sp._canvases || sp._canvases.length === 0) return false;
  const w = hostEl.clientWidth || (isMini ? 340 : 404);
  const h = hostEl.clientHeight || (isMini ? 76 : 240);
  const scaleSetting = clamp(Number(card && card.dynamicScale) || 2, 1, 3);
  const effScale = isMini
    ? Math.max(1, scaleSetting * clamp(w / 404, 0.55, 1))
    : scaleSetting;
  const cw = Math.max(48, Math.round(w / effScale));
  const ch = Math.max(32, Math.round(h / effScale));
  if (canvas.width !== cw || canvas.height !== ch) {
    canvas.width = cw;
    canvas.height = ch;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  const ox = cw * (clamp(Number.isFinite(Number(card && card.dynamicX)) ? Number(card.dynamicX) : 50, 0, 100) / 100);
  const oy = ch * (clamp(Number.isFinite(Number(card && card.dynamicY)) ? Number(card.dynamicY) : 50, 0, 100) / 100);
  drawDynamicSpriteToCard(ctx, sp, tSec, ox, oy, { name: displayName || 'PLAYER', area: 'PROFILE' });
  return true;
}

function getSpriteIconCanvases(sp, farbackDim = 32) {
  if (!sp) return [];
  if (sp.type === 'FARBACK' && sp.farbackOpts && farbackHasArt(sp.farbackOpts)) {
    const c = document.createElement('canvas');
    c.width = farbackDim;
    c.height = farbackDim;
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.imageSmoothingEnabled = false;
      renderFarbackPreviewToCanvas(ctx, farbackDim, farbackDim, sp.farbackOpts.layers);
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
  if (!sp) return { iconFrames: [], iconFps: 6, avatar: '' };

  // Scripted / animated Dynamic used as Icon: sample live rendered playback frames!
  if (sp.type === 'DYNAMIC' && sp._canvases && sp._canvases.length > 0) {
    const s = clamp(Number(sp.size) || DYNAMIC_DEFAULT_SIZE, 8, 32);
    const anim = shouldAnimateDynamicThumb(sp);
    const dOpts = sp.dynamicOpts || {};
    const prog = compileDynamicProgram(dOpts.script || '');
    const dur = Math.max(0.4, getDynamicDuration(prog, 'DEFAULT', dOpts.loopSec || 2));
    const count = anim ? 8 : 1;
    const frames = [];
    let totalBytes = 0;
    const c = document.createElement('canvas');
    c.width = s;
    c.height = s;
    const ctx = c.getContext('2d');
    if (ctx) {
      for (let i = 0; i < count; i++) {
        const t = anim ? (i / count) * dur : 0;
        drawDynamicSpriteToThumb(ctx, sp, t);
        let url = '';
        try { url = c.toDataURL('image/png'); } catch (_) { url = ''; }
        if (!url || url.length > 6000) continue;
        if (totalBytes + url.length > 14000 && frames.length > 0) break;
        frames.push(url);
        totalBytes += url.length;
      }
    }
    const fps = anim ? clamp(Math.round(count / dur), 2, 12) : 6;
    return { iconFrames: frames, iconFps: fps, avatar: frames[0] || '' };
  }

  const srcList = getSpriteIconCanvases(sp, 32);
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

function captureBgTilePayload(sp) {
  if (!sp) return { bgTileFrames: [], bgTileFps: 4, bgTileSize: 19 };
  const isFarback = sp.type === 'FARBACK';
  const srcList = getSpriteIconCanvases(sp, 64);
  if (!srcList || srcList.length === 0) {
    return { bgTileFrames: [], bgTileFps: 4, bgTileSize: 19 };
  }
  const maxFrames = isFarback ? 1 : 4;
  const picked = [];
  if (srcList.length <= maxFrames) {
    for (let i = 0; i < srcList.length; i++) picked.push(srcList[i]);
  } else {
    for (let i = 0; i < maxFrames; i++) {
      picked.push(srcList[Math.floor((i * srcList.length) / maxFrames)]);
    }
  }

  const frames = [];
  let totalBytes = 0;
  let outDim = isFarback ? 64 : clamp(Number(sp.size) || 19, 8, 32);
  for (let i = 0; i < picked.length; i++) {
    const src = picked[i];
    const sw = src.width || outDim;
    const sh = src.height || outDim;
    const maxDim = isFarback ? 64 : 32;
    const w = Math.min(maxDim, sw);
    const h = Math.min(maxDim, sh);
    outDim = Math.max(w, h);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) continue;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(src, 0, 0, w, h);
    let url = '';
    try { url = c.toDataURL('image/png'); } catch (_) { url = ''; }
    if (!url || url.length > 6000) continue;
    if (totalBytes + url.length > 12000 && frames.length > 0) break;
    frames.push(url);
    totalBytes += url.length;
  }

  const fps = clamp(Math.round(Number(sp.fps) || 4), 1, 12);
  return {
    bgTileFrames: frames,
    bgTileFps: fps,
    bgTileSize: clamp(outDim, 8, 64)
  };
}

function getLocalTileUrls(sp) {
  if (!sp) return null;
  const cached = localTileUrlCache.get(sp);
  const ref = sp._canvases || sp.farbackOpts;
  if (cached && cached.ref === ref && cached.urls.length > 0) return cached;
  const pay = captureBgTilePayload(sp);
  if (!pay.bgTileFrames.length) return null;
  const entry = { ref, urls: pay.bgTileFrames, size: pay.bgTileSize, fps: pay.bgTileFps };
  localTileUrlCache.set(sp, entry);
  return entry;
}

function captureDynamicPayload(sp) {
  if (!sp || sp.type !== 'DYNAMIC' || !Array.isArray(sp._canvases) || sp._canvases.length === 0) {
    return null;
  }
  const srcList = sp._canvases.filter(Boolean).slice(0, DYNAMIC_MAX_CELS);
  const size = clamp(Number(sp.size) || DYNAMIC_DEFAULT_SIZE, 8, 57);
  const cels = [];
  let totalBytes = 0;

  for (let i = 0; i < srcList.length; i++) {
    const src = srcList[i];
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    if (!ctx) continue;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(src, 0, 0, size, size);
    let url = '';
    try { url = c.toDataURL('image/png'); } catch (_) { url = ''; }
    if (!url || url.length > 6000) continue;
    if (totalBytes + url.length > 22000 && cels.length > 0) break;
    cels.push(url);
    totalBytes += url.length;
  }

  if (cels.length === 0) return null;
  const dOpts = sp.dynamicOpts || {};
  return {
    size,
    subType: sp.subType || 'WORLD',
    fps: clamp(Math.round(Number(sp.fps) || 6), 1, 16),
    dynamicOpts: {
      mode: dOpts.mode || sp.subType || 'WORLD',
      script: String(dOpts.script || '').slice(0, 2400),
      loopSec: Number.isFinite(Number(dOpts.loopSec)) ? Number(dOpts.loopSec) : 3,
      loop: typeof dOpts.loop === 'boolean' ? dOpts.loop : true,
      pivots: dOpts.pivots || {}
    },
    cels
  };
}

function hydrateRemoteDynamicSprite(payload) {
  if (!payload || !Array.isArray(payload.cels) || payload.cels.length === 0) return null;
  const key = `${payload.size}|${payload.fps}|${(payload.dynamicOpts && payload.dynamicOpts.script) || ''}|${payload.cels.join(',')}`;
  const cached = remoteDynCache.get(key);
  if (cached) return cached;

  const size = clamp(Number(payload.size) || DYNAMIC_DEFAULT_SIZE, 8, 57);
  const canvases = payload.cels.map(() => {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    return c;
  });

  const sp = {
    type: 'DYNAMIC',
    subType: payload.subType || 'WORLD',
    size,
    fps: clamp(Number(payload.fps) || 6, 1, 16),
    dynamicOpts: payload.dynamicOpts || {},
    _canvases: canvases
  };

  payload.cels.forEach((url, idx) => {
    const img = new Image();
    img.onload = () => {
      const c = canvases[idx];
      const ctx = c && c.getContext('2d');
      if (ctx) {
        ctx.imageSmoothingEnabled = false;
        ctx.clearRect(0, 0, size, size);
        ctx.drawImage(img, 0, 0, size, size);
      }
      tickProfileAnimations(true);
    };
    img.src = url;
  });

  if (remoteDynCache.size > 48) remoteDynCache.clear();
  remoteDynCache.set(key, sp);
  return sp;
}

function resolveCardDynamicSprite(card, isSelf) {
  if (!card) return null;
  if (isSelf && card.dynamicSpriteId) {
    const localSp = getSpriteById(card.dynamicSpriteId);
    if (localSp && localSp.type === 'DYNAMIC' && Array.isArray(localSp._canvases) && localSp._canvases.length > 0) {
      return localSp;
    }
  }
  if (card.dynamicPayload) {
    return hydrateRemoteDynamicSprite(card.dynamicPayload);
  }
  return null;
}

export function captureLocalAvatarPng() {
  try {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    renderCharacterPortraitToCanvas(c, { isSelf: true });
    const url = c.toDataURL('image/png');
    return url.length <= 16000 ? url : '';
  } catch (_) {
    return '';
  }
}

function drawSpriteToMiniCanvas(canvas, sp) {
  if (!canvas || !sp) return false;
  if (sp.type === 'DYNAMIC' && sp._canvases && sp._canvases.length > 0) {
    return drawDynamicToStageCanvas(canvas, sp, 0, false);
  }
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

function isLightHexColor(hex) {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return false;
  const rgb = hexToRgb(hex);
  if (!rgb) return false;
  const lum = (0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b) / 255;
  return lum > 0.58;
}

function applyCardSurfaceTheme(containerEl, bgLayerEl, card, isSelf, slot = 'modal') {
  if (!containerEl) return;
  const c = card || defaultProfileCard();

  containerEl.style.setProperty('--prof-accent', c.accent || DEFAULT_ACCENT);

  const hasCustomBg = Boolean(c.bgColor && /^#[0-9a-f]{6}$/i.test(c.bgColor));
  if (hasCustomBg) {
    containerEl.style.setProperty('--prof-bg', c.bgColor);
  } else {
    containerEl.style.removeProperty('--prof-bg');
  }
  containerEl.classList.toggle('has-custom-bg', hasCustomBg);
  containerEl.classList.toggle('is-light-bg', hasCustomBg && isLightHexColor(c.bgColor));

  let tileUrls = [];
  let tileSize = c.bgTileSize || 19;
  let tileFps = c.bgTileFps || 4;
  if (isSelf && c.bgTileSpriteId) {
    const localSp = getSpriteById(c.bgTileSpriteId);
    const local = localSp ? getLocalTileUrls(localSp) : null;
    if (local && local.urls.length > 0) {
      tileUrls = local.urls;
      tileSize = local.size;
      tileFps = local.fps;
    }
  }
  if (tileUrls.length === 0 && Array.isArray(c.bgTileFrames) && c.bgTileFrames.length > 0) {
    tileUrls = c.bgTileFrames;
  }

  const hasTile = tileUrls.length > 0;
  containerEl.classList.toggle('has-bg-tile', hasTile);

  if (bgLayerEl) {
    if (hasTile) {
      bgLayerEl.style.backgroundImage = `url("${tileUrls[0]}")`;
      bgLayerEl.style.opacity = String(clamp(Number(c.bgTileOpacity) || 0.55, 0.1, 1));
      if (c.bgTileMode === 'cover') {
        bgLayerEl.style.backgroundRepeat = 'no-repeat';
        bgLayerEl.style.backgroundSize = 'cover';
        bgLayerEl.style.backgroundPosition = 'center';
      } else {
        const scale = clamp(Number(c.bgTileScale) || 2, 1, 3);
        const px = Math.round(clamp(tileSize, 8, 64) * scale);
        bgLayerEl.style.backgroundRepeat = 'repeat';
        bgLayerEl.style.backgroundSize = `${px}px ${px}px`;
        bgLayerEl.style.backgroundPosition = 'top left';
      }
    } else {
      bgLayerEl.style.backgroundImage = 'none';
      bgLayerEl.style.opacity = '0';
    }
  }

  const bgSpec = (bgLayerEl && tileUrls.length > 1)
    ? { el: bgLayerEl, urls: tileUrls.slice(), fps: tileFps, lastIdx: 0 }
    : null;
  if (slot === 'modal') modalBgAnimSpec = bgSpec;
  else previewBgAnimSpec = bgSpec;
}

function renderAnimSpecFrame(canvas, spec, nowTime, force = false) {
  if (!canvas || !spec) return;
  if (spec.dynSprite) {
    drawDynamicToStageCanvas(canvas, spec.dynSprite, nowTime, Boolean(spec.fullSquare));
    return;
  }
  const drawFn = spec.fullSquare ? drawPixelSourceFullSquare : drawPixelSourceCentered;
  const fps = Math.max(1, spec.fps || 6);
  if (spec.canvases && spec.canvases.length > 0) {
    const idx = spec.canvases.length > 1 ? (Math.floor(nowTime * fps) % spec.canvases.length) : 0;
    if (!force && idx === spec.lastIdx) return;
    spec.lastIdx = idx;
    drawFn(canvas, spec.canvases[idx]);
    return;
  }
  if (spec.urls && spec.urls.length > 0) {
    const idx = spec.urls.length > 1 ? (Math.floor(nowTime * fps) % spec.urls.length) : 0;
    if (!force && idx === spec.lastIdx) return;
    const img = getDecodedIconImage(spec.urls[idx]) || getDecodedIconImage(spec.urls[0]);
    if (img) {
      spec.lastIdx = idx;
      drawFn(canvas, img);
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
  if (!force && nowMs - lastProfAnimAt < 33) return;
  lastProfAnimAt = nowMs;
  const t = state.uiTime;

  if (modalOpen) {
    if (modalAnimSpec && profileAvatarCanvas) {
      renderAnimSpecFrame(profileAvatarCanvas, modalAnimSpec, t, force);
    }
    if (modalDynSpec && modalDynSpec.canvas && modalDynSpec.sp) {
      if (force || modalDynSpec.animated !== false) {
        renderCardDynamicOverlay(modalDynSpec.canvas, modalDynSpec.hostEl, modalDynSpec.sp, modalDynSpec.card, t, modalDynSpec.displayName, false);
      }
    }
    if (modalBgAnimSpec && modalBgAnimSpec.el && modalBgAnimSpec.urls.length > 1) {
      const idx = Math.floor(t * Math.max(1, modalBgAnimSpec.fps)) % modalBgAnimSpec.urls.length;
      if (force || idx !== modalBgAnimSpec.lastIdx) {
        modalBgAnimSpec.lastIdx = idx;
        modalBgAnimSpec.el.style.backgroundImage = `url("${modalBgAnimSpec.urls[idx]}")`;
      }
    }
  }

  if (accountOpen) {
    if (previewAnimSpec && profPreviewAvatarCanvas) {
      renderAnimSpecFrame(profPreviewAvatarCanvas, previewAnimSpec, t, force);
    }
    if (previewDynSpec && previewDynSpec.canvas && previewDynSpec.sp) {
      if (force || previewDynSpec.animated !== false) {
        renderCardDynamicOverlay(previewDynSpec.canvas, previewDynSpec.hostEl, previewDynSpec.sp, previewDynSpec.card, t, previewDynSpec.displayName, true);
      }
    }
    if (previewBgAnimSpec && previewBgAnimSpec.el && previewBgAnimSpec.urls.length > 1) {
      const idx = Math.floor(t * Math.max(1, previewBgAnimSpec.fps)) % previewBgAnimSpec.urls.length;
      if (force || idx !== previewBgAnimSpec.lastIdx) {
        previewBgAnimSpec.lastIdx = idx;
        previewBgAnimSpec.el.style.backgroundImage = `url("${previewBgAnimSpec.urls[idx]}")`;
      }
    }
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

  // 1. Custom object / animated / Dynamic icon chosen by player (fills 100% of square!)
  if (isSelf && c.iconSpriteId) {
    const localSp = getSpriteById(c.iconSpriteId);
    if (localSp && localSp.type === 'DYNAMIC' && localSp._canvases && localSp._canvases.length > 0) {
      imgEl.style.display = 'none';
      canvasEl.style.display = 'block';
      const spec = { dynSprite: localSp, fullSquare: true, fps: 12, lastIdx: -1 };
      setSpec(spec);
      renderAnimSpecFrame(canvasEl, spec, state.uiTime, true);
      return;
    }
    const liveCanvases = localSp ? getSpriteIconCanvases(localSp) : [];
    if (liveCanvases.length > 0) {
      imgEl.style.display = 'none';
      canvasEl.style.display = 'block';
      const spec = {
        canvases: liveCanvases,
        fullSquare: true,
        fps: clamp(Math.round(Number(localSp.fps) || c.iconFps || 6), 1, 16),
        lastIdx: -1
      };
      setSpec(spec);
      renderAnimSpecFrame(canvasEl, spec, state.uiTime, true);
      return;
    }
  }
  if (Array.isArray(c.iconFrames) && c.iconFrames.length > 0) {
    imgEl.style.display = 'none';
    canvasEl.style.display = 'block';
    const spec = { urls: c.iconFrames.slice(), fullSquare: true, fps: c.iconFps || 6, lastIdx: -1 };
    setSpec(spec);
    for (let i = 0; i < spec.urls.length; i++) getDecodedIconImage(spec.urls[i]);
    renderAnimSpecFrame(canvasEl, spec, state.uiTime, true);
    return;
  }

  // 2. Live in-room peer character outfit
  if (peer) {
    imgEl.style.display = 'none';
    canvasEl.style.display = 'block';
    if (canvasEl.width !== 64 || canvasEl.height !== 64) {
      canvasEl.width = 64;
      canvasEl.height = 64;
    }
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
  if (canvasEl.width !== 64 || canvasEl.height !== 64) {
    canvasEl.width = 64;
    canvasEl.height = 64;
  }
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
    editBtn.addEventListener('click', e => {
      e.stopPropagation();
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

  applyCardSurfaceTheme(profileModalBox, profileBgLayer, card, isSelf, 'modal');

  applyIconVisual(profileAvatarCanvas, profileAvatarImg, {
    isSelf,
    peer: livePeer,
    card,
    color: (livePeer && livePeer.color) || (onlineMatch && onlineMatch.color) || target.color || card.accent,
    slot: 'modal'
  });

  // Freeform Full-Card Profile Dynamic Overlay (can span anywhere across the entire profile!)
  const dynSp = resolveCardDynamicSprite(card, isSelf);
  modalDynSpec = null;
  if (profileDynCanvas && profileModalBox) {
    if (dynSp) {
      const isBack = card.dynamicLayer === 'back';
      profileDynCanvas.classList.toggle('is-back', isBack);
      profileDynCanvas.classList.toggle('is-front', !isBack);
      profileDynCanvas.style.display = 'block';
      modalDynSpec = { canvas: profileDynCanvas, hostEl: profileModalBox, sp: dynSp, card, displayName, animated: shouldAnimateDynamicThumb(dynSp) };
      renderCardDynamicOverlay(profileDynCanvas, profileModalBox, dynSp, card, state.uiTime, displayName, false);
      requestAnimationFrame(() => {
        if (modalDynSpec && modalDynSpec.canvas === profileDynCanvas) {
          renderCardDynamicOverlay(profileDynCanvas, profileModalBox, dynSp, card, state.uiTime, displayName, false);
        }
      });
    } else {
      profileDynCanvas.style.display = 'none';
    }
  }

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
        ? e => {
            if (e) e.stopPropagation();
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
      item.addEventListener('click', async e => {
        e.stopPropagation();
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
      btn.addEventListener('click', e => {
        e.stopPropagation();
        SFX.playButton('soft');
        closePlayerProfile();
        emitWorldEvent('discover:inspect-creation', { row });
      });
      profileCreationsGrid.appendChild(btn);
    }
  }

  if (profilePopoutActive) {
    clampFixedProfilePopoutIntoView();
  }
}

export function isWorldProfilePopoutOpen() {
  return Boolean(
    profilePopoutActive &&
    profileModal &&
    profileModal.classList.contains('open') &&
    profileModal.classList.contains('is-popout')
  );
}

function isSameProfilePopoutTarget(target) {
  if (!activeProfileTarget || !target) return false;
  const uid = target.userId ? String(target.userId).trim() : '';
  const pid = target.peerId || (target.peer && target.peer.id) || '';
  if (target.isSelf && activeProfileTarget.isSelf) return true;
  if (pid && activeProfileTarget.peerId && pid === activeProfileTarget.peerId) return true;
  if (uid && activeProfileTarget.userId && uid === activeProfileTarget.userId) return true;
  return false;
}

function getProfilePopoutBounds() {
  const stageLeft = viewport.stageLeft || 0;
  const stageTop = viewport.stageTop || 0;
  const sideW = state.menusHidden ? 0 : viewport.sidebarW;
  const topH = state.menusHidden ? 0 : viewport.topbarH;
  return {
    stageLeft,
    stageTop,
    playLeft: stageLeft,
    playRight: stageLeft + Math.max(160, viewport.width - sideW),
    playTop: stageTop + topH,
    playBottom: stageTop + viewport.height
  };
}

function applyFixedProfilePopoutPos(left, top) {
  if (!profileModalBox) return;
  const rx = Math.round(left);
  const ry = Math.round(top);
  popoutFixedLeft = rx;
  popoutFixedTop = ry;
  profileModalBox.style.left = `${rx}px`;
  profileModalBox.style.top = `${ry}px`;
}

function clampFixedProfilePopoutIntoView() {
  if (!isWorldProfilePopoutOpen() || !profileModalBox) return;
  if (!Number.isFinite(popoutFixedLeft) || !Number.isFinite(popoutFixedTop)) return;
  const { playLeft, playRight, playTop, playBottom } = getProfilePopoutBounds();
  const boxW = profileModalBox.offsetWidth || 332;
  const boxH = profileModalBox.offsetHeight || 160;
  const minX = playLeft + 10;
  const maxX = Math.max(minX, playRight - boxW - 10);
  const minY = playTop + 10;
  const maxY = Math.max(minY, playBottom - boxH - 10);
  applyFixedProfilePopoutPos(
    clamp(popoutFixedLeft, minX, maxX),
    clamp(popoutFixedTop, minY, maxY)
  );
}

function placeInitialProfilePopout(target) {
  if (!isWorldProfilePopoutOpen() || !profileModalBox || !target) return;
  const { stageLeft, stageTop, playLeft, playRight, playTop, playBottom } = getProfilePopoutBounds();
  const boxW = profileModalBox.offsetWidth || 332;
  const boxH = profileModalBox.offsetHeight || 160;

  let wx = 0;
  let wy = 0;
  let drawDim = TILE;

  if (target.isSelf) {
    const bodySp = state.equippedBodyId ? getSpriteById(state.equippedBodyId) : null;
    drawDim = bodySp ? (bodySp.size || TILE) : TILE;
    wx = player.x + player.w * 0.5;
    wy = player.y + player.h - drawDim * 0.5;
  } else {
    const peer = findLivePeerForTarget(target);
    if (peer) {
      const bodySp = peer.bodyId ? getSpriteById(peer.bodyId) : null;
      drawDim = bodySp ? (bodySp.size || TILE) : TILE;
      wx = peer.x + TILE * 0.5;
      wy = peer.y + TILE - drawDim * 0.5;
    } else {
      wx = camera.x;
      wy = camera.y;
    }
  }

  const scr = worldToScreen(wx, wy);
  const anchorX = stageLeft + scr.sx;
  const anchorY = stageTop + scr.sy;
  const gapX = Math.round(clamp((drawDim * 0.5 + 8) * camera.zoom, 20, 48));
  const rightX = anchorX + gapX;
  const leftX = anchorX - gapX - boxW;

  let rawBx;
  if (rightX + boxW <= playRight - 10) {
    rawBx = rightX;
  } else if (leftX >= playLeft + 10) {
    rawBx = leftX;
  } else {
    rawBx = (playRight - anchorX) >= (anchorX - playLeft) ? rightX : leftX;
  }

  const minX = playLeft + 10;
  const maxX = Math.max(minX, playRight - boxW - 10);
  const minY = playTop + 10;
  const maxY = Math.max(minY, playBottom - boxH - 10);
  const rawBy = anchorY - Math.round(boxH * 0.36);

  applyFixedProfilePopoutPos(
    clamp(rawBx, minX, maxX),
    clamp(rawBy, minY, maxY)
  );
}

export function updateProfilePopoutPosition() {
  if (!isWorldProfilePopoutOpen()) return;
  // Unfocused popup stays pinned right where it opened; only dismiss if a blocking modal opens
  if (isAnyModalOpen()) {
    closePlayerProfile();
  }
}

export async function openPlayerProfile(target) {
  if (!profileModal || !target) return;
  const usePopout = Boolean(target.popout);

  if (usePopout && target.toggleIfSame && isWorldProfilePopoutOpen() && isSameProfilePopoutTarget(target)) {
    closePlayerProfile();
    return;
  }

  const uid = target.userId ? String(target.userId).trim() : '';
  const isSelf = Boolean(target.isSelf) || Boolean(cloudState.user && uid && uid === cloudState.user.id);

  activeProfileTarget = {
    userId: uid || (isSelf && cloudState.user ? cloudState.user.id : ''),
    peerId: target.peerId || (target.peer && target.peer.id) || '',
    name: target.name || (target.peer && target.peer.name) || (isSelf ? cloudState.displayName : 'PLAYER'),
    color: target.color || (target.peer && target.peer.color) || '',
    peer: target.peer || null,
    isSelf,
    previewCard: target.previewCard || null,
    popout: usePopout
  };
  activeProfileData = null;
  profilePopoutActive = usePopout;
  popoutFixedLeft = null;
  popoutFixedTop = null;
  popoutDragState = null;

  if (usePopout) {
    profileModal.classList.add('is-popout');
    profileModal.classList.toggle('is-menus-hidden', Boolean(state.menusHidden));
    profileModal.setAttribute('aria-modal', 'false');
    if (document.activeElement && profileModalBox && profileModalBox.contains(document.activeElement)) {
      try { document.activeElement.blur(); } catch (_) {}
    }
  } else {
    profileModal.classList.remove('is-popout', 'is-menus-hidden');
    profileModal.setAttribute('aria-modal', 'true');
    if (profileModalBox) {
      profileModalBox.classList.remove('is-dragging');
      profileModalBox.style.left = '';
      profileModalBox.style.top = '';
    }
  }

  const seq = ++profileFetchSeq;
  const needsFetch = Boolean(activeProfileTarget.userId);
  profileModal.classList.add('open');
  renderActiveProfileModal(needsFetch);
  if (usePopout) {
    placeInitialProfilePopout(activeProfileTarget);
    requestAnimationFrame(() => clampFixedProfilePopoutIntoView());
  }

  if (!needsFetch) return;

  const res = await fetchPublicPlayerProfile(activeProfileTarget.userId);
  if (seq !== profileFetchSeq || !profileModal.classList.contains('open')) return;
  if (res && res.ok) {
    activeProfileData = res;
  }
  renderActiveProfileModal(false);
  if (usePopout) {
    requestAnimationFrame(() => clampFixedProfilePopoutIntoView());
  }
}

export function closePlayerProfile() {
  profileFetchSeq++;
  activeProfileTarget = null;
  activeProfileData = null;
  profilePopoutActive = false;
  popoutFixedLeft = null;
  popoutFixedTop = null;
  popoutDragState = null;
  modalAnimSpec = null;
  modalBgAnimSpec = null;
  modalDynSpec = null;
  if (profileModalBox) profileModalBox.classList.remove('is-dragging');
  if (profileModal) profileModal.classList.remove('open');
}

/* =========================================================================
   SHARED NATIVE SPRITELAB HSV COLOR PICKER (ACCENT & BACKGROUND COLOR)
   ========================================================================= */
function drawHueBar() {
  if (!profHueCanvas || hueDrawn) return;
  const ctx = profHueCanvas.getContext('2d');
  if (!ctx) return;
  const w = profHueCanvas.width || 224;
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
  const w = profSvCanvas.width || 224;
  const h = profSvCanvas.height || 116;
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

function getActiveColorHex() {
  return activeColorTarget === 'bg'
    ? (draftCard.bgColor || DEFAULT_DARK_BG)
    : (draftCard.accent || DEFAULT_ACCENT);
}

function syncHsvFromHex(hex) {
  const rgb = hexToRgb(hex || DEFAULT_ACCENT);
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
  const hex = rgbToHex(rgb.r, rgb.g, rgb.b);
  if (activeColorTarget === 'bg') {
    draftCard.bgColor = hex;
  } else {
    draftCard.accent = hex;
  }
  customizerDirty = true;
  updateHsvCursors();
  if (profColorHexInput && document.activeElement !== profColorHexInput) {
    profColorHexInput.value = hex.toUpperCase();
  }
  renderCustomizerPreview();
}

/* =========================================================================
   FLOATING SIDE POPOUTS (ZERO LAYOUT SHIFT + LIVE PIXEL PREVIEWS)
   ========================================================================= */
function positionFloatingPopout(popEl, anchorEl) {
  if (!popEl || !anchorEl) return;
  const rect = anchorEl.getBoundingClientRect();
  const rowEl = anchorEl.closest ? anchorEl.closest('.prof-field-row') : null;
  const rowRect = rowEl ? rowEl.getBoundingClientRect() : rect;
  const popW = popEl.offsetWidth || 260;
  const popH = popEl.offsetHeight || 240;
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 800;
  const gap = 10;
  const pad = 12;

  let left;
  if (rowRect.right + gap + popW <= vw - pad) {
    left = rowRect.right + gap;
  } else if (rowRect.left - gap - popW >= pad) {
    left = rowRect.left - gap - popW;
  } else if (rect.right + gap + popW <= vw - pad) {
    left = rect.right + gap;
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
  if (profBgColorTrigger) {
    profBgColorTrigger.classList.remove('open');
    profBgColorTrigger.setAttribute('aria-expanded', 'false');
  }
  if (profItemPopover) profItemPopover.style.display = 'none';
  const itemTriggers = [profIconTrigger, profBgTileTrigger, profDynTrigger, profFeaturedTrigger];
  for (let i = 0; i < itemTriggers.length; i++) {
    if (itemTriggers[i]) {
      itemTriggers[i].classList.remove('open');
      itemTriggers[i].setAttribute('aria-expanded', 'false');
    }
  }
  activeItemPopMode = null;
  activePopAnchor = null;
  popoutAnimTiles = [];
}

function openColorPopout(targetKind, anchorEl) {
  if (!profColorPopover || !anchorEl) return;
  const wasSame = profColorPopover.style.display !== 'none' && activeColorTarget === targetKind;
  closeProfilePopouts();
  if (wasSame) return;

  activeColorTarget = targetKind === 'bg' ? 'bg' : 'accent';
  activePopAnchor = anchorEl;
  if (profColorPopTitle) {
    profColorPopTitle.textContent = activeColorTarget === 'bg' ? 'Background Color' : 'Accent Color';
  }
  const curHex = getActiveColorHex();
  if (profColorHexInput) {
    profColorHexInput.value = curHex.toUpperCase();
  }
  anchorEl.classList.add('open');
  anchorEl.setAttribute('aria-expanded', 'true');
  profColorPopover.style.display = 'flex';
  syncHsvFromHex(curHex);
  positionFloatingPopout(profColorPopover, anchorEl);
}

const TILE_PRIORITY_TYPES = new Set(['BACK', 'FARBACK', 'SOLID', 'CHANGING', 'LIQUID', 'SLIDEY', 'CRUMBLING']);

function getSelectableSpritesForMode(mode) {
  const out = [];
  const list = Array.isArray(state.sprites) ? state.sprites : [];
  for (let i = 0; i < list.length; i++) {
    const sp = list[i];
    if (!sp || isBuiltinHubSpriteId(sp.id) || sp._remoteLocked) continue;
    if (mode === 'featured') {
      if (sp.collected || !isOwnedByCurrentUser(sp)) continue;
    } else if (mode === 'dynamic') {
      if (sp.type !== 'DYNAMIC') continue;
      if (!sp.collected && !isOwnedByCurrentUser(sp)) continue;
    } else {
      if (!sp.collected && !isOwnedByCurrentUser(sp)) continue;
    }

    if (sp.type === 'DYNAMIC') {
      if (!Array.isArray(sp._canvases) || sp._canvases.length === 0) continue;
      out.push({ sp, frames: sp._canvases.filter(Boolean), frameCount: sp._canvases.length, isDynamic: true });
      continue;
    }

    if (sp.type === 'SOUND' || sp.type === 'MUSIC') continue;
    const frames = getSpriteIconCanvases(sp, mode === 'bgtile' ? 40 : 32);
    if (!frames.length) continue;
    out.push({ sp, frames, frameCount: frames.length, isDynamic: false });
  }

  if (mode === 'bgtile') {
    out.sort((a, b) => {
      const pa = TILE_PRIORITY_TYPES.has(a.sp.type) ? 0 : 1;
      const pb = TILE_PRIORITY_TYPES.has(b.sp.type) ? 0 : 1;
      return pa - pb;
    });
  }
  return out;
}

function getCurrentSelectedIdForMode(mode) {
  if (mode === 'icon') return draftCard.iconSpriteId || '';
  if (mode === 'bgtile') return draftCard.bgTileSpriteId || '';
  if (mode === 'dynamic') return draftCard.dynamicSpriteId || '';
  return draftCard.featuredSpriteId || '';
}

function renderItemPopoutGrid() {
  if (!profItemGrid || !activeItemPopMode) return;
  const mode = activeItemPopMode;
  const q = (profItemSearch ? profItemSearch.value : '').trim().toLowerCase();
  const curId = getCurrentSelectedIdForMode(mode);

  profItemGrid.innerHTML = '';
  popoutAnimTiles = [];

  // Leading default tile (Character Look for Icon, None for Tile/Dynamic/Pinned)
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
      } else if (mode === 'bgtile') {
        draftCard.bgTileSpriteId = '';
        draftCard.bgTileFrames = [];
      } else if (mode === 'dynamic') {
        draftCard.dynamicSpriteId = '';
        draftCard.dynamicName = '';
        draftCard.dynamicPayload = null;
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
    const { sp, frames, frameCount, isDynamic } = items[i];
    const spName = String(sp.name || 'SPRITE');
    if (q && !spName.toLowerCase().includes(q)) continue;
    shown++;

    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'prof-item-tile' + (curId === sp.id ? ' active' : '');
    tile.title = isDynamic
      ? `${spName} (Dynamic)`
      : (frameCount > 1 ? `${spName} (${frameCount} frames)` : spName);

    const c = document.createElement('canvas');
    c.width = 40;
    c.height = 40;
    if (isDynamic) {
      drawDynamicToStageCanvas(c, sp, state.uiTime, false);
    } else if (mode === 'icon' || mode === 'bgtile') {
      drawPixelSourceFullSquare(c, frames[0]);
    } else {
      drawPixelSourceCentered(c, frames[0]);
    }
    tile.appendChild(c);

    if (isDynamic && shouldAnimateDynamicThumb(sp)) {
      const badge = document.createElement('span');
      badge.className = 'prof-item-frames';
      badge.textContent = 'dyn';
      tile.appendChild(badge);
      popoutAnimTiles.push({ canvas: c, dynSprite: sp, fullSquare: false, fps: 12, lastIdx: -1 });
    } else if (frameCount > 1) {
      const badge = document.createElement('span');
      badge.className = 'prof-item-frames';
      badge.textContent = `${frameCount}f`;
      tile.appendChild(badge);
      popoutAnimTiles.push({
        canvas: c,
        canvases: frames,
        fullSquare: mode === 'icon' || mode === 'bgtile',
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
      } else if (mode === 'bgtile') {
        draftCard.bgTileSpriteId = sp.id;
        const pay = captureBgTilePayload(sp);
        draftCard.bgTileFrames = pay.bgTileFrames;
        draftCard.bgTileFps = pay.bgTileFps;
        draftCard.bgTileSize = pay.bgTileSize;
        draftCard.bgTileMode = sp.type === 'FARBACK' ? 'cover' : 'tile';
      } else if (mode === 'dynamic') {
        draftCard.dynamicSpriteId = sp.id;
        draftCard.dynamicName = spName.trim().toUpperCase().slice(0, 24);
        draftCard.dynamicPayload = captureDynamicPayload(sp);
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
    if (mode === 'dynamic') {
      empty.textContent = 'No Dynamics yet';
      const mkBtn = document.createElement('button');
      mkBtn.type = 'button';
      mkBtn.className = 'btn primary';
      mkBtn.style.marginTop = '8px';
      mkBtn.style.height = '24px';
      mkBtn.style.fontFamily = 'var(--font-px-sm)';
      mkBtn.style.fontSize = '12px';
      mkBtn.textContent = '+ Create Dynamic';
      mkBtn.addEventListener('click', () => {
        SFX.playButton('soft');
        closeProfilePopouts();
        emitWorldEvent('discover:close');
        openEditor(null, { initialType: 'DYNAMIC' });
      });
      empty.appendChild(document.createElement('br'));
      empty.appendChild(mkBtn);
    } else {
      empty.textContent = 'Draw a creation to pick it here';
    }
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
    const titles = {
      icon: 'Choose Icon',
      bgtile: 'Background Tile',
      dynamic: 'Profile Dynamic',
      featured: 'Pin Creation'
    };
    profItemPopTitle.textContent = titles[mode] || 'Choose Creation';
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
  // 1. Icon trigger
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
      if (sp && sp.type === 'DYNAMIC' && sp._canvases && sp._canvases.length > 0) {
        drawDynamicToStageCanvas(profIconTriggerThumb, sp, state.uiTime, true);
      } else {
        const frames = sp ? getSpriteIconCanvases(sp) : [];
        if (frames.length > 0) {
          drawPixelSourceFullSquare(profIconTriggerThumb, frames[0]);
        } else if (draftCard.iconFrames && draftCard.iconFrames[0]) {
          const img = getDecodedIconImage(draftCard.iconFrames[0]);
          if (img) drawPixelSourceFullSquare(profIconTriggerThumb, img);
        }
      }
    } else {
      profIconTriggerThumb.width = 24;
      profIconTriggerThumb.height = 24;
      renderCharacterPortraitToCanvas(profIconTriggerThumb, { isSelf: true, color: draftCard.accent });
    }
  }

  // 2. Background Tile trigger & sub-options
  const hasTile = Boolean(draftCard.bgTileSpriteId || (draftCard.bgTileFrames && draftCard.bgTileFrames.length > 0));
  if (profBgTileTriggerLabel) {
    if (draftCard.bgTileSpriteId) {
      const sp = getSpriteById(draftCard.bgTileSpriteId);
      profBgTileTriggerLabel.textContent = (sp && sp.name) || 'Custom Tile';
    } else if (hasTile) {
      profBgTileTriggerLabel.textContent = 'Custom Tile';
    } else {
      profBgTileTriggerLabel.textContent = 'None';
    }
  }
  if (profBgTileTriggerThumb) {
    if (hasTile) {
      const sp = draftCard.bgTileSpriteId ? getSpriteById(draftCard.bgTileSpriteId) : null;
      const frames = sp ? getSpriteIconCanvases(sp, 32) : [];
      if (frames.length > 0) {
        profBgTileTriggerThumb.style.display = 'block';
        drawPixelSourceFullSquare(profBgTileTriggerThumb, frames[0]);
      } else if (draftCard.bgTileFrames && draftCard.bgTileFrames[0]) {
        const img = getDecodedIconImage(draftCard.bgTileFrames[0]);
        profBgTileTriggerThumb.style.display = img ? 'block' : 'none';
        if (img) drawPixelSourceFullSquare(profBgTileTriggerThumb, img);
      } else {
        profBgTileTriggerThumb.style.display = 'none';
      }
    } else {
      profBgTileTriggerThumb.style.display = 'none';
    }
  }
  if (profBgTileOptsRow) {
    profBgTileOptsRow.style.display = hasTile ? 'flex' : 'none';
  }
  const isCover = draftCard.bgTileMode === 'cover';
  if (profBgModeTile) profBgModeTile.classList.toggle('active', !isCover);
  if (profBgModeCover) profBgModeCover.classList.toggle('active', isCover);
  if (profBgScaleGroup) profBgScaleGroup.style.display = isCover ? 'none' : 'inline-flex';
  const sc = clamp(Number(draftCard.bgTileScale) || 2, 1, 3);
  if (profBgScale1) profBgScale1.classList.toggle('active', sc === 1);
  if (profBgScale2) profBgScale2.classList.toggle('active', sc === 2);
  if (profBgScale3) profBgScale3.classList.toggle('active', sc === 3);
  const opPct = Math.round(clamp(Number(draftCard.bgTileOpacity) || 0.55, 0.1, 1) * 100);
  if (profBgOpacityInput && document.activeElement !== profBgOpacityInput) {
    profBgOpacityInput.value = String(opPct);
  }
  if (profBgOpacityVal) profBgOpacityVal.textContent = `${opPct}%`;

  // 3. Profile Dynamic trigger & full-card overlay controls (Front/Back, 1x/2x/3x, Center)
  const dynSp = resolveCardDynamicSprite(draftCard, true);
  const hasDyn = Boolean(dynSp);
  if (profDynTriggerLabel) {
    if (draftCard.dynamicSpriteId) {
      const sp = getSpriteById(draftCard.dynamicSpriteId);
      profDynTriggerLabel.textContent = (sp && sp.name) || draftCard.dynamicName || 'Dynamic';
    } else if (hasDyn) {
      profDynTriggerLabel.textContent = draftCard.dynamicName || 'Dynamic';
    } else {
      profDynTriggerLabel.textContent = 'None';
    }
  }
  if (profDynTriggerThumb) {
    if (hasDyn) {
      profDynTriggerThumb.style.display = 'block';
      drawDynamicToStageCanvas(profDynTriggerThumb, dynSp, state.uiTime, false);
    } else {
      profDynTriggerThumb.style.display = 'none';
    }
  }
  if (profDynOptsRow) {
    profDynOptsRow.style.display = hasDyn ? 'flex' : 'none';
  }
  const isDynBack = draftCard.dynamicLayer === 'back';
  if (profDynLayerFront) profDynLayerFront.classList.toggle('active', !isDynBack);
  if (profDynLayerBack) profDynLayerBack.classList.toggle('active', isDynBack);
  const dScale = clamp(Number(draftCard.dynamicScale) || 2, 1, 3);
  if (profDynScale1) profDynScale1.classList.toggle('active', dScale === 1);
  if (profDynScale2) profDynScale2.classList.toggle('active', dScale === 2);
  if (profDynScale3) profDynScale3.classList.toggle('active', dScale === 3);
  if (profDynCenterBtn) {
    const moved = (draftCard.dynamicX !== 50 || draftCard.dynamicY !== 50);
    profDynCenterBtn.classList.toggle('active', !moved);
  }

  // 4. Pinned trigger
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
  applyCardSurfaceTheme(profMiniCard, profMiniBgLayer, draftCard, true, 'preview');

  applyIconVisual(profPreviewAvatarCanvas, profPreviewAvatarImg, {
    isSelf: true,
    card: draftCard,
    color: draftCard.accent,
    slot: 'preview'
  });

  // Freeform Full-Card Dynamic inside mini preview (draggable anywhere on the card!)
  const dynSp = resolveCardDynamicSprite(draftCard, true);
  const dispName = (cloudState.displayName || 'PLAYER').toUpperCase().slice(0, 20);
  if (profMiniCard) {
    profMiniCard.classList.toggle('has-dyn-drag', Boolean(dynSp));
  }
  if (profPreviewDynCanvas && profMiniCard) {
    if (dynSp) {
      const isBack = draftCard.dynamicLayer === 'back';
      profPreviewDynCanvas.classList.toggle('is-back', isBack);
      profPreviewDynCanvas.classList.toggle('is-front', !isBack);
      profPreviewDynCanvas.style.display = 'block';
      previewDynSpec = { canvas: profPreviewDynCanvas, hostEl: profMiniCard, sp: dynSp, card: draftCard, displayName: dispName, animated: shouldAnimateDynamicThumb(dynSp) };
      renderCardDynamicOverlay(profPreviewDynCanvas, profMiniCard, dynSp, draftCard, state.uiTime, dispName, true);
    } else {
      profPreviewDynCanvas.style.display = 'none';
      previewDynSpec = null;
    }
  }

  if (profSnapLookBtn) {
    profSnapLookBtn.style.display = draftCard.iconSpriteId ? 'none' : '';
  }

  if (profPreviewAnimTag) {
    const liveSp = draftCard.iconSpriteId ? getSpriteById(draftCard.iconSpriteId) : null;
    const isDynIcon = Boolean(liveSp && liveSp.type === 'DYNAMIC' && shouldAnimateDynamicThumb(liveSp));
    const fCount = liveSp ? getSpriteIconCanvases(liveSp).length : (draftCard.iconFrames ? draftCard.iconFrames.length : 0);
    if (isDynIcon) {
      profPreviewAnimTag.textContent = 'dyn';
      profPreviewAnimTag.style.display = 'inline-flex';
    } else if (fCount > 1) {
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
    profColorChip.style.background = draftCard.accent || DEFAULT_ACCENT;
  }
  if (profBgColorChip) {
    profBgColorChip.style.background = draftCard.bgColor || DEFAULT_DARK_BG;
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
  syncHsvFromHex(getActiveColorHex());
  renderCustomizerPreview();
}

export function initProfileUI() {
  if (closeProfileX) {
    closeProfileX.addEventListener('click', e => {
      e.stopPropagation();
      SFX.playButton('soft');
      closePlayerProfile();
    });
  }
  if (profileModal) {
    profileModal.addEventListener('click', e => {
      if (e.target === profileModal && !profileModal.classList.contains('is-popout')) {
        SFX.playButton('soft');
        closePlayerProfile();
      }
    });
  }
  if (profileModalBox) {
    // Keep in-world profile pop-out strictly unfocused so WASD/Space/chat stay live after clicking buttons
    profileModalBox.addEventListener('mousedown', e => {
      if (!isWorldProfilePopoutOpen()) return;
      const t = e.target;
      if (t && t.closest && t.closest('button, a, .profile-pin-card')) {
        e.preventDefault();
      }
    });
    profileModalBox.addEventListener('focusin', e => {
      if (!isWorldProfilePopoutOpen()) return;
      const t = e.target;
      if (t && typeof t.blur === 'function') {
        try { t.blur(); } catch (_) {}
      }
    });
    // Allow dragging the unfocused popup by its header bar to tuck it anywhere on screen
    const cardHead = profileModalBox.querySelector('.profile-card-head');
    if (cardHead) {
      cardHead.addEventListener('pointerdown', e => {
        if (e.button !== 0 || !isWorldProfilePopoutOpen()) return;
        if (e.target && e.target.closest && e.target.closest('button, a')) return;
        e.preventDefault();
        popoutDragState = {
          pointerId: e.pointerId,
          startClientX: e.clientX,
          startClientY: e.clientY,
          startLeft: Number.isFinite(popoutFixedLeft) ? popoutFixedLeft : profileModalBox.offsetLeft,
          startTop: Number.isFinite(popoutFixedTop) ? popoutFixedTop : profileModalBox.offsetTop
        };
        profileModalBox.classList.add('is-dragging');
        try { cardHead.setPointerCapture(e.pointerId); } catch (_) {}
      });
      cardHead.addEventListener('pointermove', e => {
        if (!popoutDragState || popoutDragState.pointerId !== e.pointerId || !isWorldProfilePopoutOpen()) return;
        const { playLeft, playRight, playTop, playBottom } = getProfilePopoutBounds();
        const boxW = profileModalBox.offsetWidth || 332;
        const boxH = profileModalBox.offsetHeight || 160;
        const nx = popoutDragState.startLeft + (e.clientX - popoutDragState.startClientX);
        const ny = popoutDragState.startTop + (e.clientY - popoutDragState.startClientY);
        const minX = playLeft + 6;
        const maxX = Math.max(minX, playRight - boxW - 6);
        const minY = playTop + 6;
        const maxY = Math.max(minY, playBottom - boxH - 6);
        applyFixedProfilePopoutPos(clamp(nx, minX, maxX), clamp(ny, minY, maxY));
      });
      const endPopDrag = e => {
        if (!popoutDragState || popoutDragState.pointerId !== e.pointerId) return;
        popoutDragState = null;
        profileModalBox.classList.remove('is-dragging');
        try { cardHead.releasePointerCapture(e.pointerId); } catch (_) {}
      };
      cardHead.addEventListener('pointerup', endPopDrag);
      cardHead.addEventListener('pointercancel', endPopDrag);
    }
  }

  // Floating side popout triggers (Icon, Tile, Dynamic, Pinned, Accent Color, Back Color)
  if (profIconTrigger) {
    profIconTrigger.addEventListener('click', e => {
      e.stopPropagation();
      SFX.playButton('soft');
      openItemPopout('icon', profIconTrigger);
    });
  }
  if (profBgTileTrigger) {
    profBgTileTrigger.addEventListener('click', e => {
      e.stopPropagation();
      SFX.playButton('soft');
      openItemPopout('bgtile', profBgTileTrigger);
    });
  }
  if (profDynTrigger) {
    profDynTrigger.addEventListener('click', e => {
      e.stopPropagation();
      SFX.playButton('soft');
      openItemPopout('dynamic', profDynTrigger);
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
      openColorPopout('accent', profColorTrigger);
    });
  }
  if (profBgColorTrigger) {
    profBgColorTrigger.addEventListener('click', e => {
      e.stopPropagation();
      SFX.playButton('soft');
      openColorPopout('bg', profBgColorTrigger);
    });
  }
  if (profColorCloseBtn) {
    profColorCloseBtn.addEventListener('click', () => {
      SFX.playButton('soft');
      closeProfilePopouts();
    });
  }
  if (profColorResetBtn) {
    profColorResetBtn.addEventListener('click', () => {
      SFX.playButton('soft');
      if (activeColorTarget === 'bg') {
        draftCard.bgColor = '';
        syncHsvFromHex(DEFAULT_DARK_BG);
        if (profColorHexInput) profColorHexInput.value = DEFAULT_DARK_BG.toUpperCase();
      } else {
        draftCard.accent = DEFAULT_ACCENT;
        syncHsvFromHex(DEFAULT_ACCENT);
        if (profColorHexInput) profColorHexInput.value = DEFAULT_ACCENT.toUpperCase();
      }
      customizerDirty = true;
      renderCustomizerPreview();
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

  // Background Tile compact sub-options (Tile/Fill, 1x/2x/3x, Opacity)
  if (profBgModeTile) {
    profBgModeTile.addEventListener('click', () => {
      SFX.playButton('soft');
      draftCard.bgTileMode = 'tile';
      customizerDirty = true;
      renderCustomizerPreview();
    });
  }
  if (profBgModeCover) {
    profBgModeCover.addEventListener('click', () => {
      SFX.playButton('soft');
      draftCard.bgTileMode = 'cover';
      customizerDirty = true;
      renderCustomizerPreview();
    });
  }
  const bindScaleBtn = (btn, val) => {
    if (!btn) return;
    btn.addEventListener('click', () => {
      SFX.playButton('soft');
      draftCard.bgTileScale = val;
      customizerDirty = true;
      renderCustomizerPreview();
    });
  };
  bindScaleBtn(profBgScale1, 1);
  bindScaleBtn(profBgScale2, 2);
  bindScaleBtn(profBgScale3, 3);

  if (profBgOpacityInput) {
    profBgOpacityInput.addEventListener('input', () => {
      const pct = clamp(Number(profBgOpacityInput.value) || 55, 10, 100);
      draftCard.bgTileOpacity = Math.round(pct) / 100;
      if (profBgOpacityVal) profBgOpacityVal.textContent = `${Math.round(pct)}%`;
      customizerDirty = true;
      renderCustomizerPreview();
    });
  }

  // Full-card Dynamic overlay options (Front / Back, 1x / 2x / 3x, Center, Drag-to-place on mini preview)
  if (profDynLayerFront) {
    profDynLayerFront.addEventListener('click', () => {
      SFX.playButton('soft');
      draftCard.dynamicLayer = 'front';
      customizerDirty = true;
      renderCustomizerPreview();
    });
  }
  if (profDynLayerBack) {
    profDynLayerBack.addEventListener('click', () => {
      SFX.playButton('soft');
      draftCard.dynamicLayer = 'back';
      customizerDirty = true;
      renderCustomizerPreview();
    });
  }
  const bindDynScale = (btn, val) => {
    if (!btn) return;
    btn.addEventListener('click', () => {
      SFX.playButton('soft');
      draftCard.dynamicScale = val;
      customizerDirty = true;
      renderCustomizerPreview();
    });
  };
  bindDynScale(profDynScale1, 1);
  bindDynScale(profDynScale2, 2);
  bindDynScale(profDynScale3, 3);

  if (profDynCenterBtn) {
    profDynCenterBtn.addEventListener('click', () => {
      SFX.playButton('soft');
      draftCard.dynamicX = 50;
      draftCard.dynamicY = 50;
      customizerDirty = true;
      renderCustomizerPreview();
    });
  }

  // Drag directly anywhere on the live mini preview card to position the Dynamic origin freely!
  if (profMiniCard) {
    let draggingDyn = false;
    const updateDynPosFromPointer = e => {
      const rect = profMiniCard.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      draftCard.dynamicX = Math.round(clamp(((e.clientX - rect.left) / rect.width) * 100, 0, 100));
      draftCard.dynamicY = Math.round(clamp(((e.clientY - rect.top) / rect.height) * 100, 0, 100));
      customizerDirty = true;
      renderCustomizerPreview();
    };
    profMiniCard.addEventListener('pointerdown', e => {
      if (!resolveCardDynamicSprite(draftCard, true)) return;
      draggingDyn = true;
      profMiniCard.classList.add('is-dragging');
      try { profMiniCard.setPointerCapture(e.pointerId); } catch (_) {}
      updateDynPosFromPointer(e);
    });
    profMiniCard.addEventListener('pointermove', e => {
      if (draggingDyn) updateDynPosFromPointer(e);
    });
    const endDynDrag = e => {
      if (!draggingDyn) return;
      draggingDyn = false;
      profMiniCard.classList.remove('is-dragging');
      try { profMiniCard.releasePointerCapture(e.pointerId); } catch (_) {}
    };
    profMiniCard.addEventListener('pointerup', endDynDrag);
    profMiniCard.addEventListener('pointercancel', endDynDrag);
  }

  // Close floating popouts cleanly on outside click or viewport resize
  window.addEventListener('pointerdown', e => {
    if (!isProfilePopoutOpen()) return;
    const t = e.target;
    if (profColorPopover && profColorPopover.contains(t)) return;
    if (profItemPopover && profItemPopover.contains(t)) return;
    if (profColorTrigger && profColorTrigger.contains(t)) return;
    if (profBgColorTrigger && profBgColorTrigger.contains(t)) return;
    if (profIconTrigger && profIconTrigger.contains(t)) return;
    if (profBgTileTrigger && profBgTileTrigger.contains(t)) return;
    if (profDynTrigger && profDynTrigger.contains(t)) return;
    if (profFeaturedTrigger && profFeaturedTrigger.contains(t)) return;
    closeProfilePopouts();
  });
  window.addEventListener('resize', () => {
    if (isWorldProfilePopoutOpen()) {
      clampFixedProfilePopoutIntoView();
    }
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

  // HSV SV Square + Hue bar drag listeners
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
        if (activeColorTarget === 'bg') draftCard.bgColor = norm;
        else draftCard.accent = norm;
        customizerDirty = true;
        syncHsvFromHex(norm);
        renderCustomizerPreview();
      }
    });
    profColorHexInput.addEventListener('blur', () => {
      profColorHexInput.value = getActiveColorHex().toUpperCase();
    });
  }

  // Quick creation & refresh buttons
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

  if (profDrawTileBtn) {
    profDrawTileBtn.addEventListener('click', () => {
      SFX.playButton('soft');
      closeProfilePopouts();
      emitWorldEvent('discover:close');
      openEditor(null, { initialType: 'BACK', tilePreview: '3x3' });
    });
  }

  if (profDrawDynBtn) {
    profDrawDynBtn.addEventListener('click', () => {
      SFX.playButton('soft');
      closeProfilePopouts();
      emitWorldEvent('discover:close');
      openEditor(null, { initialType: 'DYNAMIC' });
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
      if (draftCard.bgTileSpriteId) {
        const sp = getSpriteById(draftCard.bgTileSpriteId);
        if (sp) {
          const pay = captureBgTilePayload(sp);
          draftCard.bgTileFrames = pay.bgTileFrames;
          draftCard.bgTileFps = pay.bgTileFps;
          draftCard.bgTileSize = pay.bgTileSize;
        }
      }
      if (draftCard.dynamicSpriteId) {
        const sp = getSpriteById(draftCard.dynamicSpriteId);
        if (sp && sp.type === 'DYNAMIC') {
          draftCard.dynamicName = String(sp.name || '').trim().toUpperCase().slice(0, 24);
          draftCard.dynamicPayload = captureDynamicPayload(sp);
        }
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
    renderCustomizerPreview();
    if (activeItemPopMode && profItemPopover && profItemPopover.style.display !== 'none') {
      renderItemPopoutGrid();
    }
  });
  onWorldEvent('ui:menus-toggled', payload => {
    if (!profileModal) return;
    const hidden = Boolean(payload && payload.hidden);
    if (isWorldProfilePopoutOpen()) {
      profileModal.classList.toggle('is-menus-hidden', hidden);
      if (!hidden) {
        requestAnimationFrame(() => clampFixedProfilePopoutIntoView());
      }
    } else {
      profileModal.classList.remove('is-menus-hidden');
    }
  });

  syncProfileCustomizerFromState(true);
}
