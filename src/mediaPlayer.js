import { SFX } from './audio.js';
import { showToast } from './dom.js';

/* =========================================================================
   SPRITELAB INTERACTING MEDIA & RADIO PLAYER
   Safely parses & plays YouTube, Spotify, and direct Audio / Video links
   triggered by INTERACTING objects (Radios, Jukeboxes, TVs, Boomboxes).
   - Strict origin & ID validation (no arbitrary iframes or unsafe schemes)
   - Compact dark-studio Radio Bar mode (keeps YouTube audio streaming!)
   - Expandable 16:9 video / Spotify embed mode with 1-click toggle
   - Smoothly ducks SpriteLab's ambient/area music while playing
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

/* Extract the first HTTP(S), Spotify URI, or protocol-less YouTube/Spotify token from text or chat */
export function extractMediaUrlToken(rawText) {
  const str = String(rawText || '').trim();
  if (!str) return '';
  const m = str.match(/(https?:\/\/[^\s<>"'`]+|spotify:(?:track|album|playlist|episode|show):[A-Za-z0-9]{22}|(?:https?:\/\/)?(?:(?:www\.|m\.|music\.)?youtube\.com\/[^\s<>"'`]+|youtu\.be\/[^\s<>"'`]+|(?:open|play)\.spotify\.com\/[^\s<>"'`]+))/i);
  if (!m) return '';
  // Trim trailing sentence punctuation that users often attach in chat/scripts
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
    if (videoId) {
      const q = new URLSearchParams({
        autoplay: '1',
        rel: '0',
        modestbranding: '1',
        playsinline: '1',
        loop: '1',
        iv_load_policy: '3',
        cc_load_policy: '0',
        disablekb: '1',
        fs: '0',
        vq: 'small'
      });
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
        disablekb: '1',
        fs: '0',
        vq: 'small'
      });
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
   FLOATING RADIO / MEDIA DOCK RUNTIME
   ========================================================================= */
const dockState = {
  initialized: false,
  active: false,
  media: null,        // Parsed media descriptor
  sourceName: 'RADIO',
  sourceKey: null,
  compact: false,     // true = compact 1-line Radio bar (audio stays alive!)
  expanded: false,    // for Spotify playlists/albums tall view
  nativeEl: null,     // <audio> or <video> element when direct media is active
  nativePaused: false,
  nativeVol: 0.78,
  mountGen: 0,
  mountTimer: null
};

const dismissedMediaKeys = new Set();

let dockEl = null;
let dockSourceEl = null;
let dockProviderEl = null;
let dockLabelEl = null;
let dockToggleBtn = null;
let dockOpenLink = null;
let dockCloseBtn = null;
let dockBodyEl = null;
let dockEqEl = null;
let dockStatusEl = null;

function syncDockLayout() {
  if (!dockEl) return;
  dockEl.classList.toggle('open', dockState.active);
  dockEl.classList.toggle('is-compact', dockState.compact);
  dockEl.classList.toggle('is-expanded', dockState.expanded);
  dockEl.classList.toggle('is-paused', dockState.nativePaused);
  dockEl.dataset.provider = dockState.media ? dockState.media.kind : '';

  if (dockEqEl) {
    dockEqEl.classList.toggle('paused', !dockState.active || dockState.nativePaused);
  }
  if (dockToggleBtn && dockState.media) {
    const k = dockState.media.kind;
    if (k === 'youtube' || k === 'video') {
      dockToggleBtn.style.display = '';
      dockToggleBtn.textContent = dockState.compact ? 'VIDEO' : 'MINI';
      dockToggleBtn.title = dockState.compact ? 'Expand video player in sidebar' : 'Collapse to compact sidebar Radio bar';
      if (dockStatusEl && k === 'youtube') {
        dockStatusEl.textContent = dockState.compact ? 'RADIO · CLICK VIDEO' : 'PLAYING YOUTUBE';
      }
    } else if (k === 'spotify') {
      const canTall = dockState.media.subKind === 'playlist' || dockState.media.subKind === 'album' || dockState.media.subKind === 'show';
      dockToggleBtn.style.display = canTall ? '' : 'none';
      dockToggleBtn.textContent = dockState.expanded ? 'MINI' : 'LIST';
      dockToggleBtn.title = dockState.expanded ? 'Compact Spotify bar' : 'Expand Spotify tracklist';
    } else {
      dockToggleBtn.style.display = 'none';
    }
  }
}

function clearMediaBody() {
  dockState.mountGen++;
  if (dockState.mountTimer !== null) {
    clearTimeout(dockState.mountTimer);
    dockState.mountTimer = null;
  }
  if (dockState.nativeEl) {
    try {
      dockState.nativeEl.pause();
      dockState.nativeEl.removeAttribute('src');
      dockState.nativeEl.load();
    } catch (_) {}
    dockState.nativeEl = null;
  }
  dockState.nativePaused = false;
  if (dockBodyEl) dockBodyEl.innerHTML = '';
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
  volInput.value = String(Math.round(dockState.nativeVol * 100));
  volInput.title = 'Radio Volume';
  volInput.addEventListener('input', () => {
    dockState.nativeVol = Number(volInput.value) / 100;
    audioEl.volume = dockState.nativeVol;
  });

  const fmtTime = sec => {
    if (!Number.isFinite(sec) || sec < 0) return '0:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  audioEl.addEventListener('play', () => {
    dockState.nativePaused = false;
    playBtn.textContent = 'PAUSE';
    if (dockStatusEl) dockStatusEl.textContent = 'STREAMING AUDIO';
    syncDockLayout();
  });
  audioEl.addEventListener('pause', () => {
    dockState.nativePaused = true;
    playBtn.textContent = 'PLAY';
    if (dockStatusEl) dockStatusEl.textContent = 'PAUSED';
    syncDockLayout();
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
    dockState.nativePaused = true;
    playBtn.textContent = 'RETRY';
    if (dockStatusEl) dockStatusEl.textContent = 'STREAM UNAVAILABLE OR BLOCKED';
    syncDockLayout();
  });

  wrap.appendChild(playBtn);
  wrap.appendChild(progWrap);
  wrap.appendChild(timeEl);
  wrap.appendChild(volInput);
  return wrap;
}

export function initMediaPlayer() {
  if (dockState.initialized) return;
  dockState.initialized = true;

  dockEl = document.getElementById('mediaDock');
  dockSourceEl = document.getElementById('mediaDockSource');
  dockProviderEl = document.getElementById('mediaDockProvider');
  dockLabelEl = document.getElementById('mediaDockLabel');
  dockToggleBtn = document.getElementById('mediaDockToggleBtn');
  dockOpenLink = document.getElementById('mediaDockOpenLink');
  dockCloseBtn = document.getElementById('mediaDockCloseBtn');
  dockBodyEl = document.getElementById('mediaDockBody');
  dockEqEl = document.getElementById('mediaDockEq');
  dockStatusEl = document.getElementById('mediaDockStatus');

  if (dockToggleBtn) {
    dockToggleBtn.addEventListener('click', () => {
      if (!dockState.media) return;
      SFX.playButton('soft');
      dockToggleBtn.blur();
      if (dockState.media.kind === 'spotify') {
        dockState.expanded = !dockState.expanded;
      } else {
        dockState.compact = !dockState.compact;
      }
      syncDockLayout();
    });
  }
  if (dockCloseBtn) {
    dockCloseBtn.addEventListener('click', () => {
      SFX.playButton('soft');
      dockCloseBtn.blur();
      const closedKey = getMediaKey(dockState.media);
      if (closedKey) dismissedMediaKeys.add(closedKey);
      stopMediaPlayer();
    });
  }
}

/* Canonical track identity so equivalent YouTube / Spotify / direct URLs never restart an already-playing link */
export function getMediaKey(media) {
  if (!media || typeof media !== 'object' || !media.kind) return '';
  if (media.kind === 'youtube') {
    // Match by video ID alone so playlist/timestamp/domain variants (youtu.be, &list=, &t=, music.youtube.com) never falsely mismatch & reload
    if (media.id) return `yt:${media.id}`;
    if (media.listId) return `ytlist:${media.listId}`;
  } else if (media.kind === 'spotify') {
    if (media.id) return `sp:${media.subKind || 'track'}:${media.id}`;
  }
  return `${media.kind}:${String(media.url || '').split('#')[0]}`;
}

export function getActiveMediaKey() {
  if (!dockState.active || !dockState.media) return '';
  return getMediaKey(dockState.media);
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
  if (!dockState.active || !dockState.media) return false;
  const media = (mediaOrRaw && typeof mediaOrRaw === 'object' && mediaOrRaw.kind)
    ? mediaOrRaw
    : parseMediaLink(mediaOrRaw, { preferAudio: Boolean(opts && opts.preferAudio) });
  if (!media) return false;
  const curKey = getMediaKey(dockState.media);
  const nextKey = getMediaKey(media);
  return Boolean(curKey && nextKey && curKey === nextKey);
}

export function playMediaLink(mediaOrRaw, opts = null) {
  if (!dockState.initialized) initMediaPlayer();
  const mode = (opts && opts.mode) || 'auto'; // 'auto' | 'radio' | 'video'
  const passive = Boolean(opts && opts.passive);
  const media = (mediaOrRaw && typeof mediaOrRaw === 'object' && mediaOrRaw.kind)
    ? mediaOrRaw
    : parseMediaLink(mediaOrRaw, { preferAudio: mode === 'radio' });
  if (!media || !dockEl || !dockBodyEl) return false;

  const nextKey = getMediaKey(media);
  if (passive && nextKey && dismissedMediaKeys.has(nextKey) && !(opts && opts.forceRestart)) {
    return false;
  }
  if (!passive && nextKey) {
    dismissedMediaKeys.delete(nextKey);
  }

  // Never tear down or restart the exact same link when it is already actively playing (or queued to mount)
  if (dockState.active && dockState.media && !(opts && opts.forceRestart)) {
    const curKey = getMediaKey(dockState.media);
    if (curKey && curKey === nextKey) {
      if (!passive && (media.kind === 'youtube' || media.kind === 'video') && mode === 'video' && dockState.compact) {
        dockState.compact = false;
        syncDockLayout();
      }
      if (dockState.nativeEl && dockState.nativeEl.paused && opts && opts.resumeIfPaused) {
        dockState.nativeEl.play().catch(() => {});
      }
      return true;
    }
  }

  clearMediaBody();
  const gen = dockState.mountGen;

  dockState.active = true;
  dockState.media = media;
  dockState.sourceName = String((opts && opts.sourceName) || 'RADIO').trim().toUpperCase().slice(0, 20) || 'RADIO';
  dockState.sourceKey = (opts && opts.key) || null;
  dockState.expanded = false;
  // Default YouTube links to lightweight Compact Radio bar (lowest video decode / GPU cost, 1-click VIDEO expand) unless explicit /watch video mode
  dockState.compact = (media.kind === 'youtube' && mode !== 'video') || (media.kind === 'video' && mode === 'radio');

  if (dockSourceEl) dockSourceEl.textContent = dockState.sourceName;
  if (dockProviderEl) dockProviderEl.textContent = media.provider;
  if (dockLabelEl) dockLabelEl.textContent = media.label;
  if (dockOpenLink) dockOpenLink.href = media.url;

  const mountBody = () => {
    if (dockState.mountGen !== gen || !dockState.active || !dockBodyEl) return;
    if (media.kind === 'youtube') {
      const iframe = document.createElement('iframe');
      iframe.className = 'media-iframe media-iframe-yt';
      iframe.src = media.embedUrl;
      iframe.title = `${dockState.sourceName} · YouTube`;
      iframe.allow = 'autoplay; encrypted-media; picture-in-picture';
      iframe.referrerPolicy = 'strict-origin-when-cross-origin';
      iframe.setAttribute('allowfullscreen', '');
      dockBodyEl.appendChild(iframe);
      if (dockStatusEl) {
        dockStatusEl.textContent = dockState.compact ? 'RADIO · CLICK VIDEO' : 'PLAYING YOUTUBE';
      }
    } else if (media.kind === 'spotify') {
      const iframe = document.createElement('iframe');
      iframe.className = 'media-iframe media-iframe-spotify';
      iframe.src = media.embedUrl;
      iframe.title = `${dockState.sourceName} · Spotify`;
      iframe.allow = 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture';
      iframe.loading = 'eager';
      dockBodyEl.appendChild(iframe);
      if (dockStatusEl) {
        dockStatusEl.textContent = 'SPOTIFY EMBED · CLICK PLAY INSIDE PLAYER';
      }
    } else if (media.kind === 'video') {
      const videoEl = document.createElement('video');
      videoEl.className = 'media-native-video';
      videoEl.src = media.url;
      videoEl.controls = true;
      videoEl.autoplay = true;
      videoEl.playsInline = true;
      videoEl.volume = dockState.nativeVol;
      videoEl.addEventListener('error', () => {
        if (dockStatusEl) dockStatusEl.textContent = 'VIDEO UNAVAILABLE OR BLOCKED';
      });
      dockState.nativeEl = videoEl;
      dockBodyEl.appendChild(videoEl);
      videoEl.play().catch(() => {
        if (dockStatusEl) dockStatusEl.textContent = 'CLICK PLAY IN VIDEO CONTROLS';
      });
      if (dockStatusEl) dockStatusEl.textContent = 'PLAYING VIDEO';
    } else if (media.kind === 'audio') {
      const audioEl = document.createElement('audio');
      audioEl.src = media.url;
      audioEl.autoplay = true;
      audioEl.loop = Boolean(opts && opts.loop);
      audioEl.volume = dockState.nativeVol;
      dockState.nativeEl = audioEl;
      dockBodyEl.appendChild(buildNativeAudioControls(audioEl));
      dockBodyEl.appendChild(audioEl);
      audioEl.play().catch(() => {
        dockState.nativePaused = true;
        if (dockStatusEl) dockStatusEl.textContent = 'CLICK PLAY TO START STREAM';
        syncDockLayout();
      });
      if (dockStatusEl) dockStatusEl.textContent = 'TUNING AUDIO STREAM...';
    }
  };

  // Defer heavy cross-origin iframe DOM creation briefly on area arrival so world transitions finish at 60fps first
  const shouldDefer = Boolean(opts && opts.deferMount) && (media.kind === 'youtube' || media.kind === 'spotify');
  if (shouldDefer) {
    if (dockStatusEl) dockStatusEl.textContent = 'TUNING AREA AUDIO...';
    dockState.mountTimer = setTimeout(() => {
      dockState.mountTimer = null;
      mountBody();
    }, 450);
  } else {
    mountBody();
  }

  // Smoothly suspend SpriteLab's built-in ambient & area BGM so external media plays cleanly with zero double-audio CPU load
  if (typeof SFX.setExternalMediaDuck === 'function') {
    SFX.setExternalMediaDuck(true);
  }
  syncDockLayout();
  if (!(opts && opts.silent)) {
    showToast(`${dockState.sourceName}: ${media.provider}`);
  }
  return true;
}

export function stopMediaPlayer(opts = null) {
  if (!dockState.active && !dockState.media) return false;
  clearMediaBody();
  dockState.active = false;
  dockState.media = null;
  dockState.sourceKey = null;
  dockState.compact = false;
  dockState.expanded = false;
  if (typeof SFX.setExternalMediaDuck === 'function') {
    SFX.setExternalMediaDuck(false, opts);
  }
  syncDockLayout();
  return true;
}

export function isMediaPlayerActive() {
  return Boolean(dockState.active && dockState.media);
}

export function getActiveMediaInfo() {
  if (!dockState.active || !dockState.media) return null;
  return {
    provider: dockState.media.provider,
    kind: dockState.media.kind,
    url: dockState.media.url,
    label: dockState.media.label,
    sourceName: dockState.sourceName,
    sourceKey: dockState.sourceKey
  };
}
