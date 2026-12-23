import { SFX } from './audio.js';
import { showToast } from './dom.js';

/* =========================================================================
   SPRITELAB INTERACTING MEDIA & RADIO PLAYER
   Safely parses & plays YouTube, Spotify, and direct Audio / Video links
   triggered by INTERACTING objects (Radios, Jukeboxes, TVs, Boomboxes).
   - Strict origin & ID validation (no arbitrary iframes or unsafe schemes)
   - Zero corner/sidebar video widget! Visual indicator renders directly above
     the active INTERACTING tile on canvas (100% pixels, zero DOM/iframe over
     canvas -> zero Windows DirectComposition / MPO UI flickering!)
   - On-demand centered Watch Modal (#mediaWatchModal) parks off-screen while
     closed so YouTube/Spotify audio streams seamlessly with zero reload when
     opened or closed, and pauses background canvas rendering while open
   - Compact controls also appear inside the topbar Sound & Music popover
   ========================================================================= */

const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const YT_LIST_RE = /^[A-Za-z0-9_-]{10,64}$/;
const SPOTIFY_ID_RE = /^[A-Za-z0-9]{22}$/;
const SPOTIFY_KINDS = new Set(['track', 'album', 'playlist', 'episode', 'show']);
const DIRECT_AUDIO_EXT_RE = /\.(mp3|ogg|oga|wav|m4a|aac|flac|opus|weba)(?:$|[?#])/i;
const DIRECT_VIDEO_EXT_RE = /\.(mp4|webm|ogv|mov|m4v)(?:$|[?#])/i;
const STREAM_HINT_RE = /(\/stream\b|\/radio\b|\/live\b|icecast|shoutcast|\.pls(?:$|\?)|\.m3u8?(?:$|\?))/i;

function parseYouTubeTimestamp(raw) {
  if (!raw) return 0;
  const s = String(raw).trim();
  if (/^\d+$/.test(s)) return Math.max(0, Math.min(43200, parseInt(s, 10)));
  let total = 0;
  const hm = s.match(/(\d+)h/i);
  const mm = s.match(/(\d+)m/i);
  const sm = s.match(/(\d+)s/i);
  if (hm) total += parseInt(hm[1], 10) * 3600;
  if (mm) total += parseInt(mm[1], 10) * 60;
  if (sm) total += parseInt(sm[1], 10);
  return Math.max(0, Math.min(43200, total));
}

function getSafeWindowOrigin() {
  try {
    if (window.location && /^https?:$/i.test(window.location.protocol)) {
      return window.location.origin;
    }
  } catch (_) {}
  return '';
}

/* Extract the first HTTP(S), Spotify URI, or protocol-less YouTube/Spotify token from text or chat */
export function extractMediaUrlToken(rawText) {
  const str = String(rawText || '').trim();
  if (!str) return '';
  const m = str.match(/(https?:\/\/[^\s<>"'`]+|spotify:(?:track|album|playlist|episode|show):[A-Za-z0-9]{22}|(?:https?:\/\/)?(?:(?:www\.|m\.|music\.)?youtube\.com\/[^\s<>"'`]+|youtu\.be\/[^\s<>"'`]+|(?:open|play)\.spotify\.com\/[^\s<>"'`]+))/i);
  if (!m) return '';
  return m[1].replace(/[),.;!?\]]+$/, '');
}

/* Parse & strictly validate YouTube, Spotify, or direct Audio/Video link */
export function parseMediaLink(rawInput, opts = null) {
  let token = extractMediaUrlToken(rawInput);
  if (!token) return null;
  const preferAudio = Boolean(opts && opts.preferAudio);

  // 1. Spotify URI shorthand: spotify:track:<22-char-id>
  const spUri = token.match(/^spotify:(track|album|playlist|episode|show):([A-Za-z0-9]{22})$/i);
  if (spUri) {
    const subKind = spUri[1].toLowerCase();
    const id = spUri[2];
    const url = `https://open.spotify.com/${subKind}/${id}`;
    return {
      kind: 'spotify',
      provider: 'SPOTIFY',
      subKind,
      id,
      url,
      embedUrl: `https://open.spotify.com/embed/${subKind}/${id}?utm_source=generator&theme=0`,
      label: `SPOTIFY ${subKind.toUpperCase()}`
    };
  }

  if (!/^https?:\/\//i.test(token)) {
    token = 'https://' + token;
  }

  let parsed = null;
  try {
    parsed = new URL(token);
  } catch (_) {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const path = parsed.pathname || '/';
  const params = parsed.searchParams;

  // 2. YouTube (youtube.com, m.youtube.com, music.youtube.com, youtu.be, youtube-nocookie.com)
  const isYtHost =
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'music.youtube.com' ||
    host === 'youtu.be' ||
    host === 'youtube-nocookie.com';
  if (isYtHost) {
    let videoId = '';
    let listId = '';
    const rawList = params.get('list') || '';
    if (YT_LIST_RE.test(rawList)) listId = rawList;

    if (host === 'youtu.be') {
      const seg = path.split('/').filter(Boolean)[0] || '';
      if (YT_ID_RE.test(seg)) videoId = seg;
    } else {
      const vParam = params.get('v') || '';
      if (YT_ID_RE.test(vParam)) {
        videoId = vParam;
      } else {
        const segs = path.split('/').filter(Boolean);
        if (segs.length >= 2 && (segs[0] === 'embed' || segs[0] === 'shorts' || segs[0] === 'live' || segs[0] === 'v')) {
          if (YT_ID_RE.test(segs[1])) videoId = segs[1];
        }
      }
    }

    const startSec = parseYouTubeTimestamp(params.get('t') || params.get('start') || '');
    const pageOrigin = getSafeWindowOrigin();
    if (videoId) {
      const q = new URLSearchParams({
        autoplay: '1',
        rel: '0',
        modestbranding: '1',
        playsinline: '1',
        loop: '1',
        iv_load_policy: '3',
        cc_load_policy: '0',
        enablejsapi: '1',
        vq: 'small'
      });
      if (pageOrigin) q.set('origin', pageOrigin);
      if (startSec > 0) q.set('start', String(startSec));
      if (listId) q.set('list', listId);
      else q.set('playlist', videoId);
      const isYtMusic = host === 'music.youtube.com';
      const watchParams = `v=${videoId}${listId ? `&list=${listId}` : ''}${startSec > 0 ? `&t=${startSec}` : ''}`;
      return {
        kind: 'youtube',
        provider: isYtMusic ? 'YT MUSIC' : 'YOUTUBE',
        id: videoId,
        listId,
        startSec,
        url: `https://www.youtube.com/watch?${watchParams}`,
        embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?${q.toString()}`,
        label: isYtMusic ? `YT MUSIC · ${videoId}` : `YOUTUBE · ${videoId}`
      };
    }
    if (listId) {
      const q = new URLSearchParams({
        list: listId,
        autoplay: '1',
        rel: '0',
        modestbranding: '1',
        playsinline: '1',
        iv_load_policy: '3',
        cc_load_policy: '0',
        enablejsapi: '1',
        vq: 'small'
      });
      if (pageOrigin) q.set('origin', pageOrigin);
      return {
        kind: 'youtube',
        provider: 'YT PLAYLIST',
        id: '',
        listId,
        startSec: 0,
        url: `https://www.youtube.com/playlist?list=${listId}`,
        embedUrl: `https://www.youtube-nocookie.com/embed/videoseries?${q.toString()}`,
        label: 'YOUTUBE PLAYLIST'
      };
    }
    return null;
  }

  // 3. Spotify Web Links (open.spotify.com/[intl-xx/](track|album|playlist|episode|show)/<id>)
  if (host === 'open.spotify.com' || host === 'play.spotify.com') {
    const segs = path.split('/').filter(Boolean);
    let idx = 0;
    if (segs[0] && /^intl-[a-z-]+$/i.test(segs[0])) idx = 1;
    if (segs[idx] === 'embed') idx++;
    const subKind = (segs[idx] || '').toLowerCase();
    const spId = segs[idx + 1] || '';
    if (SPOTIFY_KINDS.has(subKind) && SPOTIFY_ID_RE.test(spId)) {
      return {
        kind: 'spotify',
        provider: 'SPOTIFY',
        subKind,
        id: spId,
        url: `https://open.spotify.com/${subKind}/${spId}`,
        embedUrl: `https://open.spotify.com/embed/${subKind}/${spId}?utm_source=generator&theme=0`,
        label: `SPOTIFY ${subKind.toUpperCase()}`
      };
    }
    return null;
  }

  // 4. Direct Video Links (.mp4, .webm, .ogv, .mov)
  if (DIRECT_VIDEO_EXT_RE.test(token)) {
    const cleanFile = decodeURIComponent((path.split('/').pop() || 'VIDEO').replace(/\.[^.]+$/, '')).slice(0, 26).toUpperCase();
    return {
      kind: 'video',
      provider: 'VIDEO',
      url: parsed.href,
      label: cleanFile || 'DIRECT VIDEO'
    };
  }

  // 5. Direct Audio Links (.mp3, .ogg, .wav, .m4a, .aac, .flac, .opus) or radio streams
  if (DIRECT_AUDIO_EXT_RE.test(token) || STREAM_HINT_RE.test(token) || preferAudio) {
    const cleanFile = decodeURIComponent((path.split('/').pop() || host).replace(/\.[^.]+$/, '')).slice(0, 26).toUpperCase();
    return {
      kind: 'audio',
      provider: 'AUDIO',
      url: parsed.href,
      label: cleanFile || host.toUpperCase()
    };
  }

  return null;
}

/* =========================================================================
   ZERO-FLICKER IN-WORLD MEDIA & ON-DEMAND WATCH MODAL RUNTIME
   ========================================================================= */
const mediaState = {
  initialized: false,
  active: false,
  watchOpen: false,
  media: null,        // Parsed media descriptor
  sourceName: 'RADIO',
  sourceKey: null,
  sourceTx: null,
  sourceTy: null,
  sourceWorldId: null,
  iframeEl: null,
  ytReady: false,
  ytState: -1,        // -1 unstarted, 0 ended, 1 playing, 2 paused, 3 buffering
  nativeEl: null,     // <audio> or <video> element when direct media is active
  nativePaused: false,
  nativeVol: 0.78,
  mountGen: 0,
  mountTimer: null,
  userInteracted: false
};

const dismissedMediaKeys = new Set();

/* Screen-space rect of the pure-canvas floating badge drawn above the active INTERACTING tile */
let activeBadgeRect = null;

// Watch Modal DOM
let watchModalEl = null;
let watchSourceEl = null;
let watchProviderEl = null;
let watchLabelEl = null;
let watchStatusEl = null;
let watchBodyEl = null;
let watchOpenLink = null;
let watchStopBtn = null;
let watchCloseBtn = null;
let watchCloseX = null;

// Topbar Audio Menu DOM
let audioDotEl = null;
let audioCardEl = null;
let audioSourceEl = null;
let audioProviderEl = null;
let audioLabelEl = null;
let audioNativeEl = null;
let audioWatchBtn = null;
let audioOpenLink = null;
let audioStopBtn = null;

function sendYouTubeCommand(func, args = []) {
  const frame = mediaState.iframeEl;
  if (!frame || !frame.contentWindow || !mediaState.media || mediaState.media.kind !== 'youtube') return;
  try {
    frame.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
  } catch (_) {}
}

function sendYouTubeListenHandshake() {
  const frame = mediaState.iframeEl;
  if (!frame || !frame.contentWindow || !mediaState.media || mediaState.media.kind !== 'youtube') return;
  try {
    frame.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: mediaState.mountGen }), '*');
  } catch (_) {}
}

function tryKickStartPlayback() {
  if (!mediaState.active || !mediaState.media) return;
  if (mediaState.media.kind === 'youtube' && mediaState.iframeEl && mediaState.ytState !== 1 && mediaState.ytState !== 2) {
    sendYouTubeListenHandshake();
    sendYouTubeCommand('playVideo');
  } else if (mediaState.media.kind === 'audio' && mediaState.nativeEl && mediaState.nativePaused) {
    mediaState.nativeEl.play().catch(() => {});
  }
}

function syncMediaUI() {
  const active = Boolean(mediaState.active && mediaState.media);
  const kind = active ? mediaState.media.kind : '';
  const provider = active ? mediaState.media.provider : '';

  if (watchModalEl) {
    const showWatch = active && mediaState.watchOpen;
    watchModalEl.classList.toggle('open', showWatch);
    watchModalEl.dataset.provider = kind;
    const isSpotifyTall = Boolean(
      active &&
      kind === 'spotify' &&
      (mediaState.media.subKind === 'playlist' || mediaState.media.subKind === 'album' || mediaState.media.subKind === 'show')
    );
    watchModalEl.classList.toggle('is-spotify-tall', isSpotifyTall);
  }

  if (watchSourceEl && active) watchSourceEl.textContent = mediaState.sourceName;
  if (watchProviderEl && active) watchProviderEl.textContent = provider;
  if (watchLabelEl && active) watchLabelEl.textContent = mediaState.media.label;
  if (watchOpenLink && active) watchOpenLink.href = mediaState.media.url;
  if (watchCloseBtn && active) {
    watchCloseBtn.textContent = kind === 'audio' ? 'CLOSE' : 'KEEP LISTENING';
  }

  if (audioDotEl) {
    audioDotEl.classList.toggle('active', active);
    audioDotEl.classList.toggle('provider-spotify', active && kind === 'spotify');
    audioDotEl.classList.toggle('provider-audio', active && (kind === 'audio' || kind === 'video'));
  }

  if (audioCardEl) {
    audioCardEl.classList.toggle('active', active);
    audioCardEl.dataset.provider = kind;
  }
  if (audioSourceEl && active) audioSourceEl.textContent = mediaState.sourceName;
  if (audioProviderEl && active) audioProviderEl.textContent = provider;
  if (audioLabelEl && active) audioLabelEl.textContent = mediaState.media.label;
  if (audioOpenLink && active) audioOpenLink.href = mediaState.media.url;

  if (audioWatchBtn && active) {
    if (kind === 'audio') {
      audioWatchBtn.style.display = 'none';
    } else {
      audioWatchBtn.style.display = '';
      audioWatchBtn.textContent = kind === 'spotify' ? 'PLAYER' : 'WATCH';
      audioWatchBtn.title = kind === 'spotify'
        ? 'Open Spotify player window'
        : 'Open video player window';
    }
  }
}

function clearMediaBody() {
  mediaState.mountGen++;
  if (mediaState.mountTimer !== null) {
    clearTimeout(mediaState.mountTimer);
    mediaState.mountTimer = null;
  }
  mediaState.iframeEl = null;
  mediaState.ytReady = false;
  mediaState.ytState = -1;
  if (mediaState.nativeEl) {
    try {
      mediaState.nativeEl.pause();
      mediaState.nativeEl.removeAttribute('src');
      mediaState.nativeEl.load();
    } catch (_) {}
    mediaState.nativeEl = null;
  }
  mediaState.nativePaused = false;
  if (watchBodyEl) watchBodyEl.innerHTML = '';
  if (audioNativeEl) audioNativeEl.innerHTML = '';
  activeBadgeRect = null;
}

function buildNativeAudioControls(audioEl) {
  const wrap = document.createElement('div');
  wrap.className = 'media-native-audio';

  const playBtn = document.createElement('button');
  playBtn.type = 'button';
  playBtn.className = 'btn media-ctrl-btn';
  playBtn.textContent = 'PAUSE';
  playBtn.addEventListener('click', () => {
    if (audioEl.paused) {
      audioEl.play().catch(() => {});
    } else {
      audioEl.pause();
    }
  });

  const progWrap = document.createElement('div');
  progWrap.className = 'media-prog-wrap';
  const progFill = document.createElement('div');
  progFill.className = 'media-prog-fill';
  progWrap.appendChild(progFill);
  progWrap.addEventListener('click', e => {
    if (!Number.isFinite(audioEl.duration) || audioEl.duration <= 0) return;
    const rect = progWrap.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    audioEl.currentTime = frac * audioEl.duration;
  });

  const timeEl = document.createElement('span');
  timeEl.className = 'media-time';
  timeEl.textContent = 'LIVE';

  const volInput = document.createElement('input');
  volInput.type = 'range';
  volInput.className = 'media-vol-slider';
  volInput.min = '0';
  volInput.max = '100';
  volInput.value = String(Math.round(mediaState.nativeVol * 100));
  volInput.title = 'Radio Volume';
  volInput.addEventListener('input', () => {
    mediaState.nativeVol = Number(volInput.value) / 100;
    audioEl.volume = mediaState.nativeVol;
  });

  const fmtTime = sec => {
    if (!Number.isFinite(sec) || sec < 0) return '0:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  audioEl.addEventListener('play', () => {
    mediaState.nativePaused = false;
    playBtn.textContent = 'PAUSE';
    if (watchStatusEl) watchStatusEl.textContent = 'STREAMING AUDIO';
    syncMediaUI();
  });
  audioEl.addEventListener('pause', () => {
    mediaState.nativePaused = true;
    playBtn.textContent = 'PLAY';
    if (watchStatusEl) watchStatusEl.textContent = 'PAUSED';
    syncMediaUI();
  });
  audioEl.addEventListener('timeupdate', () => {
    if (Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
      progFill.style.width = `${Math.min(100, (audioEl.currentTime / audioEl.duration) * 100).toFixed(1)}%`;
      timeEl.textContent = `${fmtTime(audioEl.currentTime)} / ${fmtTime(audioEl.duration)}`;
    } else {
      progFill.style.width = '100%';
      timeEl.textContent = `${fmtTime(audioEl.currentTime)} · LIVE`;
    }
  });
  audioEl.addEventListener('error', () => {
    mediaState.nativePaused = true;
    playBtn.textContent = 'RETRY';
    if (watchStatusEl) watchStatusEl.textContent = 'STREAM UNAVAILABLE OR BLOCKED';
    syncMediaUI();
  });

  wrap.appendChild(playBtn);
  wrap.appendChild(progWrap);
  wrap.appendChild(timeEl);
  wrap.appendChild(volInput);
  return wrap;
}

export function openMediaWatchModal() {
  if (!mediaState.initialized) initMediaPlayer();
  if (!mediaState.active || !mediaState.media) return false;
  if (mediaState.media.kind === 'audio') {
    // Direct audio lives cleanly in Sound & Music popover
    const audioPop = document.getElementById('audioPopover');
    const audioBtn = document.getElementById('audioMenuBtn');
    if (audioBtn && audioPop && !audioPop.classList.contains('open')) {
      audioBtn.click();
    }
    return true;
  }
  const audioPop = document.getElementById('audioPopover');
  if (audioPop) audioPop.classList.remove('open');
  mediaState.watchOpen = true;
  syncMediaUI();
  tryKickStartPlayback();
  return true;
}

export function closeMediaWatchModal() {
  if (!mediaState.watchOpen) return false;
  mediaState.watchOpen = false;
  syncMediaUI();
  return true;
}

export function isMediaWatchModalOpen() {
  return Boolean(mediaState.watchOpen && watchModalEl && watchModalEl.classList.contains('open'));
}

export function initMediaPlayer() {
  if (mediaState.initialized) return;
  mediaState.initialized = true;

  watchModalEl = document.getElementById('mediaWatchModal');
  watchSourceEl = document.getElementById('mediaWatchSource');
  watchProviderEl = document.getElementById('mediaWatchProvider');
  watchLabelEl = document.getElementById('mediaWatchLabel');
  watchStatusEl = document.getElementById('mediaWatchStatus');
  watchBodyEl = document.getElementById('mediaWatchBody');
  watchOpenLink = document.getElementById('mediaWatchOpenLink');
  watchStopBtn = document.getElementById('mediaWatchStopBtn');
  watchCloseBtn = document.getElementById('closeMediaWatchBtn');
  watchCloseX = document.getElementById('closeMediaWatchX');

  audioDotEl = document.getElementById('audioMediaDot');
  audioCardEl = document.getElementById('audioMediaCard');
  audioSourceEl = document.getElementById('audioMediaSource');
  audioProviderEl = document.getElementById('audioMediaProvider');
  audioLabelEl = document.getElementById('audioMediaLabel');
  audioNativeEl = document.getElementById('audioMediaNative');
  audioWatchBtn = document.getElementById('audioMediaWatchBtn');
  audioOpenLink = document.getElementById('audioMediaOpenLink');
  audioStopBtn = document.getElementById('audioMediaStopBtn');

  const handleCloseWatch = () => {
    SFX.playButton('soft');
    closeMediaWatchModal();
  };
  const handleStopAll = () => {
    SFX.playButton('soft');
    const closedKey = getMediaKey(mediaState.media);
    if (closedKey) dismissedMediaKeys.add(closedKey);
    stopMediaPlayer();
  };

  if (watchCloseBtn) watchCloseBtn.addEventListener('click', handleCloseWatch);
  if (watchCloseX) watchCloseX.addEventListener('click', handleCloseWatch);
  if (watchStopBtn) watchStopBtn.addEventListener('click', handleStopAll);
  if (watchModalEl) {
    watchModalEl.addEventListener('pointerdown', e => {
      if (e.target === watchModalEl) handleCloseWatch();
    });
  }

  if (audioWatchBtn) {
    audioWatchBtn.addEventListener('click', () => {
      SFX.playButton('soft');
      audioWatchBtn.blur();
      openMediaWatchModal();
    });
  }
  if (audioStopBtn) {
    audioStopBtn.addEventListener('click', () => {
      audioStopBtn.blur();
      handleStopAll();
    });
  }

  // Listen to YouTube IFrame postMessage state updates (playing / paused / ready)
  window.addEventListener('message', e => {
    if (!mediaState.active || !mediaState.media || mediaState.media.kind !== 'youtube') return;
    if (typeof e.origin !== 'string' || !/^https:\/\/(?:www\.)?youtube(?:-nocookie)?\.com$/i.test(e.origin)) return;
    let data = e.data;
    if (typeof data === 'string') {
      if (data.charAt(0) !== '{') return;
      try { data = JSON.parse(data); } catch (_) { return; }
    }
    if (!data || typeof data !== 'object') return;
    if (data.event === 'onReady') {
      mediaState.ytReady = true;
      if (mediaState.userInteracted && mediaState.ytState !== 1 && mediaState.ytState !== 2) {
        sendYouTubeCommand('playVideo');
      }
    } else if (data.event === 'infoDelivery' && data.info && typeof data.info.playerState === 'number') {
      mediaState.ytState = data.info.playerState;
      if (watchStatusEl) {
        watchStatusEl.textContent = mediaState.ytState === 1
          ? 'PLAYING YOUTUBE'
          : (mediaState.ytState === 2 ? 'PAUSED' : (mediaState.ytState === 3 ? 'BUFFERING...' : 'CLICK PLAY TO START'));
      }
    } else if (data.event === 'onStateChange' && typeof data.info === 'number') {
      mediaState.ytState = data.info;
    }
  });

  // On first user gesture, nudge YouTube / Audio if browser held unmuted autoplay before interaction
  const onFirstGesture = () => {
    mediaState.userInteracted = true;
    if (mediaState.active && mediaState.media && mediaState.media.kind === 'youtube' && mediaState.ytState === -1) {
      tryKickStartPlayback();
    }
  };
  document.addEventListener('pointerdown', onFirstGesture, { passive: true });
  document.addEventListener('keydown', onFirstGesture, { passive: true });
}

/* Canonical track identity so equivalent YouTube / Spotify / direct URLs never restart an already-playing link */
export function getMediaKey(media) {
  if (!media || typeof media !== 'object' || !media.kind) return '';
  if (media.kind === 'youtube') {
    if (media.id) return `yt:${media.id}`;
    if (media.listId) return `ytlist:${media.listId}`;
  } else if (media.kind === 'spotify') {
    if (media.id) return `sp:${media.subKind || 'track'}:${media.id}`;
  }
  return `${media.kind}:${String(media.url || '').split('#')[0]}`;
}

export function getActiveMediaKey() {
  if (!mediaState.active || !mediaState.media) return '';
  return getMediaKey(mediaState.media);
}

export function isMediaKeyDismissed(mediaKey) {
  return Boolean(mediaKey && dismissedMediaKeys.has(mediaKey));
}

export function isMediaDismissed(mediaOrRaw, opts = null) {
  const media = (mediaOrRaw && typeof mediaOrRaw === 'object' && mediaOrRaw.kind)
    ? mediaOrRaw
    : parseMediaLink(mediaOrRaw, { preferAudio: Boolean(opts && opts.preferAudio) });
  if (!media) return false;
  return isMediaKeyDismissed(getMediaKey(media));
}

export function clearDismissedMedia() {
  dismissedMediaKeys.clear();
}

export function isSameMediaPlaying(mediaOrRaw, opts = null) {
  if (!mediaState.active || !mediaState.media) return false;
  const media = (mediaOrRaw && typeof mediaOrRaw === 'object' && mediaOrRaw.kind)
    ? mediaOrRaw
    : parseMediaLink(mediaOrRaw, { preferAudio: Boolean(opts && opts.preferAudio) });
  if (!media) return false;
  const curKey = getMediaKey(mediaState.media);
  const nextKey = getMediaKey(media);
  return Boolean(curKey && nextKey && curKey === nextKey);
}

export function setMediaBadgeScreenRect(rect) {
  activeBadgeRect = rect || null;
}

export function hitTestMediaBadge(sx, sy) {
  if (!activeBadgeRect || !mediaState.active) return false;
  return (
    sx >= activeBadgeRect.x &&
    sx <= activeBadgeRect.x + activeBadgeRect.w &&
    sy >= activeBadgeRect.y &&
    sy <= activeBadgeRect.y + activeBadgeRect.h
  );
}

export function playMediaLink(mediaOrRaw, opts = null) {
  if (!mediaState.initialized) initMediaPlayer();
  const mode = (opts && opts.mode) || 'auto'; // 'auto' | 'radio' | 'video'
  const passive = Boolean(opts && opts.passive);
  const media = (mediaOrRaw && typeof mediaOrRaw === 'object' && mediaOrRaw.kind)
    ? mediaOrRaw
    : parseMediaLink(mediaOrRaw, { preferAudio: mode === 'radio' });
  if (!media || !watchBodyEl) return false;

  const nextKey = getMediaKey(media);
  if (passive && nextKey && dismissedMediaKeys.has(nextKey) && !(opts && opts.forceRestart)) {
    return false;
  }
  if (!passive && nextKey) {
    dismissedMediaKeys.delete(nextKey);
  }

  // Update anchor coords even if the exact same track is already playing (e.g. moving into a connected subarea with a matching radio)
  const hasCoords = Boolean(opts && Number.isFinite(Number(opts.tx)) && Number.isFinite(Number(opts.ty)));

  // Never tear down or restart the exact same link when it is already actively playing
  if (mediaState.active && mediaState.media && !(opts && opts.forceRestart)) {
    const curKey = getMediaKey(mediaState.media);
    if (curKey && curKey === nextKey) {
      if (hasCoords) {
        mediaState.sourceTx = Math.round(Number(opts.tx));
        mediaState.sourceTy = Math.round(Number(opts.ty));
        mediaState.sourceKey = (opts && opts.key) || `${mediaState.sourceTx},${mediaState.sourceTy}`;
        if (opts && opts.worldId) mediaState.sourceWorldId = opts.worldId;
      }
      if (!passive && ((media.kind === 'youtube' || media.kind === 'video') && mode === 'video' || media.kind === 'spotify')) {
        openMediaWatchModal();
      }
      if (mediaState.nativeEl && mediaState.nativeEl.paused && opts && opts.resumeIfPaused) {
        mediaState.nativeEl.play().catch(() => {});
      }
      return true;
    }
  }

  clearMediaBody();
  const gen = mediaState.mountGen;

  mediaState.active = true;
  mediaState.media = media;
  mediaState.sourceName = String((opts && opts.sourceName) || 'RADIO').trim().toUpperCase().slice(0, 20) || 'RADIO';
  mediaState.sourceKey = (opts && opts.key) || (hasCoords ? `${Math.round(Number(opts.tx))},${Math.round(Number(opts.ty))}` : null);
  mediaState.sourceTx = hasCoords ? Math.round(Number(opts.tx)) : null;
  mediaState.sourceTy = hasCoords ? Math.round(Number(opts.ty)) : null;
  mediaState.sourceWorldId = (opts && opts.worldId) || null;

  // Never hijack the screen on passive area arrival! Only open Watch Modal immediately for explicit /watch or explicit Spotify trigger
  mediaState.watchOpen = !passive && (
    (media.kind === 'youtube' && mode === 'video') ||
    (media.kind === 'video' && mode !== 'radio') ||
    media.kind === 'spotify'
  );

  const mountBody = () => {
    if (mediaState.mountGen !== gen || !mediaState.active || !watchBodyEl) return;
    if (media.kind === 'youtube') {
      const iframe = document.createElement('iframe');
      iframe.className = 'media-iframe media-iframe-yt';
      iframe.src = media.embedUrl;
      iframe.title = `${mediaState.sourceName} · YouTube`;
      iframe.allow = 'autoplay; encrypted-media; picture-in-picture';
      iframe.referrerPolicy = 'strict-origin-when-cross-origin';
      iframe.setAttribute('allowfullscreen', '');
      iframe.addEventListener('load', () => {
        if (mediaState.mountGen !== gen || !mediaState.active) return;
        sendYouTubeListenHandshake();
        setTimeout(() => {
          if (mediaState.mountGen !== gen || !mediaState.active) return;
          sendYouTubeListenHandshake();
          if (mediaState.ytState === -1) sendYouTubeCommand('playVideo');
        }, 420);
      });
      mediaState.iframeEl = iframe;
      watchBodyEl.appendChild(iframe);
      if (watchStatusEl) {
        watchStatusEl.textContent = 'TUNED IN · YOUTUBE';
      }
    } else if (media.kind === 'spotify') {
      const iframe = document.createElement('iframe');
      iframe.className = 'media-iframe media-iframe-spotify';
      iframe.src = media.embedUrl;
      iframe.title = `${mediaState.sourceName} · Spotify`;
      iframe.allow = 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture';
      iframe.loading = 'eager';
      mediaState.iframeEl = iframe;
      watchBodyEl.appendChild(iframe);
      if (watchStatusEl) {
        watchStatusEl.textContent = 'SPOTIFY EMBED · CLICK PLAY INSIDE PLAYER';
      }
    } else if (media.kind === 'video') {
      const videoEl = document.createElement('video');
      videoEl.className = 'media-native-video';
      videoEl.src = media.url;
      videoEl.controls = true;
      videoEl.autoplay = true;
      videoEl.playsInline = true;
      videoEl.volume = mediaState.nativeVol;
      videoEl.addEventListener('error', () => {
        if (watchStatusEl) watchStatusEl.textContent = 'VIDEO UNAVAILABLE OR BLOCKED';
      });
      mediaState.nativeEl = videoEl;
      watchBodyEl.appendChild(videoEl);
      videoEl.play().catch(() => {
        if (watchStatusEl) watchStatusEl.textContent = 'CLICK PLAY IN VIDEO CONTROLS';
      });
      if (watchStatusEl) watchStatusEl.textContent = 'PLAYING VIDEO';
    } else if (media.kind === 'audio') {
      const audioEl = document.createElement('audio');
      audioEl.src = media.url;
      audioEl.autoplay = true;
      audioEl.loop = Boolean(opts && opts.loop);
      audioEl.volume = mediaState.nativeVol;
      mediaState.nativeEl = audioEl;
      if (audioNativeEl) {
        audioNativeEl.appendChild(buildNativeAudioControls(audioEl));
        audioNativeEl.appendChild(audioEl);
      } else {
        watchBodyEl.appendChild(audioEl);
      }
      audioEl.play().catch(() => {
        mediaState.nativePaused = true;
        if (watchStatusEl) watchStatusEl.textContent = 'CLICK PLAY IN SOUND MENU';
        syncMediaUI();
      });
      if (watchStatusEl) watchStatusEl.textContent = 'TUNING AUDIO STREAM...';
    }
  };

  // Defer cross-origin iframe creation briefly on area arrival so world transitions finish at 60fps first
  const shouldDefer = Boolean(opts && opts.deferMount) && (media.kind === 'youtube' || media.kind === 'spotify');
  if (shouldDefer) {
    if (watchStatusEl) watchStatusEl.textContent = 'TUNING AREA AUDIO...';
    mediaState.mountTimer = setTimeout(() => {
      mediaState.mountTimer = null;
      mountBody();
    }, 450);
  } else {
    mountBody();
  }

  // Smoothly suspend SpriteLab's built-in ambient & area BGM while external media is active
  if (typeof SFX.setExternalMediaDuck === 'function') {
    SFX.setExternalMediaDuck(true);
  }
  syncMediaUI();
  if (!(opts && opts.silent)) {
    showToast(`${mediaState.sourceName}: ${media.provider}`);
  }
  return true;
}

export function stopMediaPlayer(opts = null) {
  if (!mediaState.active && !mediaState.media) return false;
  clearMediaBody();
  mediaState.active = false;
  mediaState.watchOpen = false;
  mediaState.media = null;
  mediaState.sourceKey = null;
  mediaState.sourceTx = null;
  mediaState.sourceTy = null;
  mediaState.sourceWorldId = null;
  if (typeof SFX.setExternalMediaDuck === 'function') {
    SFX.setExternalMediaDuck(false, opts);
  }
  syncMediaUI();
  return true;
}

export function isMediaPlayerActive() {
  return Boolean(mediaState.active && mediaState.media);
}

export function getActiveMediaInfo() {
  if (!mediaState.active || !mediaState.media) return null;
  return {
    mediaKey: getMediaKey(mediaState.media),
    provider: mediaState.media.provider,
    kind: mediaState.media.kind,
    url: mediaState.media.url,
    label: mediaState.media.label,
    sourceName: mediaState.sourceName,
    sourceKey: mediaState.sourceKey,
    sourceTx: mediaState.sourceTx,
    sourceTy: mediaState.sourceTy,
    sourceWorldId: mediaState.sourceWorldId,
    watchOpen: mediaState.watchOpen,
    ytState: mediaState.ytState,
    paused: Boolean(
      (mediaState.media.kind === 'audio' && mediaState.nativePaused) ||
      (mediaState.media.kind === 'youtube' && mediaState.ytState === 2)
    )
  };
}
