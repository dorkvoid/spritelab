import { SFX } from './audio.js';
import { formatGravityLabel, sanitizeWorldGravity, STARTER_TILE_ID, TILE, WEARABLE_SLOTS } from './constants.js';
import { showToast } from './dom.js';
import { emitWorldEvent, onWorldEvent } from './events.js';
import { HUB_ROOM_CODE, HUB_WORLD_ID, isBuiltinHubSpriteId, isHubWorld } from './hubworld.js';
import { getCurrentCreatorId, isBrowserOnline, setIntegrityIdentity, setRoomEditGuard } from './integrity.js';
import { loadWorldPlayerPos } from './physics.js';
import { renderWorld } from './renderer.js';
import {
  camera,
  clearAllWearables,
  equipWearableSprite,
  getActiveWorld,
  getHomePersonalWorld,
  getSpriteById,
  getWorldCanonicalAreaKey,
  getWorldDisplayName,
  invalidateBgEffectIndex,
  isVisitingWorld,
  player,
  rebuildSpriteIndex,
  runtime,
  state,
  VISITING_WORLD_ID
} from './state.js';
import {
  normalizeWorldHierarchy,
  sanitizeSprite,
  sanitizeWorld,
  savePrefsNow,
  saveSpritesNow,
  saveWorldsNow,
  scheduleWorldAutoSave,
  serializeSprite
} from './storage.js';
import { renderSidebar } from './ui/sidebar.js';
import { updatePhysUI, updateTopUI } from './ui/topbar.js';
import { renderWorldsModal } from './ui/worlds.js';
import { eraseTileAt, placeTileAt, syncRuntimeEntities } from './world.js';

/* =========================================================================
   OFFLINE-FIRST SUPABASE CLOUD SAVES & REALTIME LIVE HANGOUTS
   - localStorage ALWAYS stays the primary, instant save store.
   - Supabase syncs cleanly in the background when signed in.
   - If offline or project is paused, SpriteLab keeps working 100% locally.
   ========================================================================= */
export const SUPABASE_URL = 'https://nswppevmjjzcwtdlqimi.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_apiCYkWgtKKuma8RrGTMRQ_v48kxc9E';
const SUPABASE_ESM_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm';
const GUEST_NAME_KEY = 'spritelab_guest_name_v1';
const PENDING_DELETES_KEY = 'spritelab_pending_deletes_v1';
const ONLINE_LOBBY_TOPIC = 'spritelab:lobby:online';
const HUB_INSTANCE_TOPIC = 'hub:main';
const SYNC_CHUNK_SIZE = 42000;
const INVITE_TTL_MS = 30000;

const PEER_COLORS = ['#7be098', '#6fd3ff', '#f09dc6', '#ffd48c', '#b79eff', '#ff9275'];

const clientPeerId = 'p_' + Math.random().toString(36).slice(2, 10) + '_' + Date.now().toString(36);
const clientColor = PEER_COLORS[Math.floor(Math.random() * PEER_COLORS.length)];

let supabaseClient = null;
let loadClientPromise = null;
let pendingUrlAuthCallback = false;
let syncInFlight = null;
let isApplyingCloud = false;
let isApplyingRemoteTile = false;
let autoSyncTimer = null;
let dirtySprites = false;
let dirtyWorlds = false;
let dirtyPrefs = false;

let hangoutChannel = null;
let lobbyChannel = null;
let lobbyTransitionSeq = 0;
let lobbyReconnectTimer = null;
let lobbyJoinedAt = Date.now();
let roomTransitionSeq = 0;
let roomReconnectTimer = null;
let roomLiveAt = 0;
const knownRoomPeerIds = new Set();
let worldSyncRetryTimer = null;
let worldSyncTimeoutTimer = null;
let awaitingHostWorldSync = false;
let publishedWorldOpener = null;
let lastBroadcastPosAt = 0;
let lastBroadcastPayload = '';
let lastInvitePruneAt = 0;
const roomSentSpriteIds = new Set();
const pendingAreaChunks = new Map(); // transferId -> { total, parts: [], received, ts }

export function registerPublishedWorldOpener(fn) {
  publishedWorldOpener = typeof fn === 'function' ? fn : null;
}

function loadPendingDeletes() {
  try {
    const raw = localStorage.getItem(PENDING_DELETES_KEY);
    if (!raw) return { sprites: [], worlds: [] };
    const parsed = JSON.parse(raw);
    return {
      sprites: Array.isArray(parsed && parsed.sprites) ? parsed.sprites.filter(Boolean) : [],
      worlds: Array.isArray(parsed && parsed.worlds) ? parsed.worlds.filter(Boolean) : []
    };
  } catch (_) {
    return { sprites: [], worlds: [] };
  }
}

function hasCloudAccountSession() {
  if (cloudState.user) return true;
  try {
    return Boolean(localStorage.getItem('spritelab_supabase_auth_v1'));
  } catch (_) {
    return false;
  }
}

function savePendingDeletes(q) {
  try {
    const clean = {
      sprites: Array.from(new Set(q.sprites || [])).slice(-250),
      worlds: Array.from(new Set(q.worlds || [])).slice(-250)
    };
    if (clean.sprites.length === 0 && clean.worlds.length === 0) {
      localStorage.removeItem(PENDING_DELETES_KEY);
    } else {
      localStorage.setItem(PENDING_DELETES_KEY, JSON.stringify(clean));
    }
  } catch (_) {}
}

function queuePendingDeletes(kind, ids) {
  if (!Array.isArray(ids) || ids.length === 0) return;
  const q = loadPendingDeletes();
  const list = kind === 'worlds' ? q.worlds : q.sprites;
  for (let i = 0; i < ids.length; i++) {
    if (ids[i] && !list.includes(ids[i])) list.push(ids[i]);
  }
  savePendingDeletes(q);
}

function clearPendingDeletes(kind, ids) {
  if (!Array.isArray(ids) || ids.length === 0) return;
  const rm = new Set(ids);
  const q = loadPendingDeletes();
  if (kind === 'worlds') q.worlds = q.worlds.filter(id => !rm.has(id));
  else q.sprites = q.sprites.filter(id => !rm.has(id));
  savePendingDeletes(q);
}

async function flushPendingDeletes(sb, userId) {
  const q = loadPendingDeletes();
  if (q.sprites.length > 0) {
    const { error } = await sb.from('user_sprites').delete().eq('user_id', userId).in('sprite_id', q.sprites);
    if (!error) clearPendingDeletes('sprites', q.sprites);
  }
  if (q.worlds.length > 0) {
    const { error } = await sb.from('user_worlds').delete().eq('user_id', userId).in('world_id', q.worlds);
    if (!error) clearPendingDeletes('worlds', q.worlds);
  }
}

export const cloudState = {
  isOnline: isBrowserOnline(),
  ready: false,
  status: isBrowserOnline() ? 'local' : 'offline', // 'local' | 'connecting' | 'syncing' | 'synced' | 'offline' | 'paused' | 'error'
  statusText: isBrowserOnline() ? 'SAVED LOCALLY' : 'NO INTERNET · SAVING LOCALLY',
  user: null,
  displayName: loadLocalGuestName(),
  lastSyncedAt: 0,
  cloudSpriteCount: 0,
  cloudWorldCount: 0,
  pendingConfirmEmail: '',
  lobbyStatus: 'idle', // 'idle' | 'joining' | 'live' | 'error'
  onlinePlayers: [], // [{ userId, peerId, name, color, worldName, worldKind, publishedId, instanceMode, instanceTopic, hostUserId, hostName, isSelf, canJoinDirectly }]
  worldOnlineCounts: { hub: 0, byPublishedId: {} },
  incomingInvites: [], // [{ inviteId, fromUserId, fromPeerId, fromName, fromColor, worldKind, worldName, publishedId, instanceTopic, instanceMode, receivedAt, expiresAt }]
  sentInviteTargets: {}, // { [targetUserId]: expiresAtMs }
  roomCode: '',
  instanceTopic: '', // '' | 'hub:main' | 'pub:<id>' | 'party:<token>' | 'user:<uid>:<wid>'
  instanceMode: 'private', // 'private' | 'party' | 'public'
  instanceHostUserId: '',
  instanceHostName: '',
  roomStatus: 'idle', // 'idle' | 'joining' | 'live' | 'error'
  isRoomHost: false,
  isPublicHub: false,
  roomBuildMode: 'view', // 'view' | 'build' (Hub & Published Worlds are always 'view')
  roomPeers: [] // [{ id, userId, name, color, areaName, isHost, isSelf }]
};

setIntegrityIdentity('', cloudState.displayName);
setRoomEditGuard(world => {
  if (isVisitingWorld(world)) {
    if (world.isPublishedVisit) {
      return { ok: false, reason: 'PUBLISHED WORLD IS VIEW ONLY' };
    }
    if (!isBrowserOnline() || cloudState.roomStatus !== 'live') {
      return { ok: false, reason: 'VISITING WORLD IS PROTECTED' };
    }
    if (cloudState.roomBuildMode !== 'build') {
      return { ok: false, reason: 'HOST SET ROOM TO VIEW ONLY' };
    }
    return { ok: true, reason: '' };
  }
  return { ok: true, reason: '' };
});

function loadLocalGuestName() {
  try {
    const saved = localStorage.getItem(GUEST_NAME_KEY);
    const clean = saved ? saved.trim().toUpperCase().slice(0, 20) : '';
    if (clean === 'FOCUSCHECK') {
      localStorage.removeItem(GUEST_NAME_KEY);
    } else if (clean) {
      return clean;
    }
  } catch (_) {}
  return 'PLAYER ' + clientPeerId.slice(2, 5).toUpperCase();
}

function saveLocalGuestName(name) {
  try {
    localStorage.setItem(GUEST_NAME_KEY, name);
  } catch (_) {}
}

function notifyCloudUI() {
  if (runtime.onlineRoom) {
    runtime.onlineRoom.active = Boolean(isBrowserOnline() && cloudState.roomStatus === 'live');
    runtime.onlineRoom.name = String(cloudState.displayName || 'PLAYER').toUpperCase().slice(0, 20);
    runtime.onlineRoom.color = clientColor;
  }
  emitWorldEvent('cloud:status', { ...cloudState });
}

function setCloudStatus(status, statusText) {
  cloudState.status = status;
  cloudState.statusText = statusText;
  notifyCloudUI();
}

function classifyCloudError(err) {
  const msg = String((err && (err.message || err.error_description || err)) || '').toLowerCase();
  if (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('load failed') ||
    msg.includes('offline') ||
    msg.includes('timeout')
  ) {
    return { status: 'offline', text: 'OFFLINE — SAVED LOCALLY' };
  }
  if (msg.includes('540') || msg.includes('paused') || msg.includes('project is paused')) {
    return { status: 'paused', text: 'CLOUD PAUSED — SAVED LOCALLY' };
  }
  return { status: 'error', text: 'CLOUD SYNC ISSUE — SAVED LOCALLY' };
}

function formatSyncTime(ts) {
  if (!ts) return '';
  const diff = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diff < 20) return 'JUST NOW';
  if (diff < 60) return `${diff}S AGO`;
  const m = Math.floor(diff / 60);
  if (m < 60) return `${m}M AGO`;
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function getCloudSummaryText() {
  if (!isBrowserOnline()) return 'NO INTERNET';
  if (cloudState.roomStatus === 'live') {
    const cnt = Math.max(1, Array.isArray(cloudState.roomPeers) ? cloudState.roomPeers.length : 1);
    return `LIVE · ${cnt}`;
  }
  if (!cloudState.user) return 'LOCAL SAVES';
  if (cloudState.status === 'synced' && cloudState.lastSyncedAt) {
    return `SYNCED ${formatSyncTime(cloudState.lastSyncedAt)}`;
  }
  return cloudState.statusText || 'ONLINE';
}

function getAuthRedirectUrl() {
  try {
    const loc = window.location;
    if (loc && (loc.protocol === 'http:' || loc.protocol === 'https:')) {
      return loc.origin + loc.pathname;
    }
  } catch (_) {}
  return undefined;
}

function parseAuthCallbackFromUrl() {
  try {
    const loc = window.location;
    if (!loc) return null;
    const rawHash = (loc.hash || '').replace(/^#/, '');
    const hashParams = new URLSearchParams(rawHash);
    const searchParams = new URLSearchParams(loc.search || '');

    const err = hashParams.get('error') || searchParams.get('error') || '';
    const errCode = hashParams.get('error_code') || searchParams.get('error_code') || '';
    const errDesc = hashParams.get('error_description') || searchParams.get('error_description') || '';
    if (err || errCode || errDesc) {
      return { kind: 'error', error: err, code: errCode, description: errDesc };
    }

    const type = (hashParams.get('type') || searchParams.get('type') || '').toLowerCase();
    const hasTokens = Boolean(hashParams.get('access_token') || hashParams.get('refresh_token'));
    const hasCode = Boolean(searchParams.get('code'));
    const isAuthType = type === 'signup' || type === 'email' || type === 'magiclink' || type === 'recovery' || type === 'email_change';
    if (hasTokens || hasCode || isAuthType) {
      return { kind: 'callback', type: type || (hasCode ? 'pkce' : 'signup') };
    }
  } catch (_) {}
  return null;
}

function cleanAuthUrlParams() {
  try {
    const url = new URL(window.location.href);
    const authKeys = ['code', 'type', 'error', 'error_code', 'error_description', 'token_hash'];
    let changed = false;
    for (let i = 0; i < authKeys.length; i++) {
      if (url.searchParams.has(authKeys[i])) {
        url.searchParams.delete(authKeys[i]);
        changed = true;
      }
    }
    const rawHash = (url.hash || '').replace(/^#/, '');
    if (rawHash && /(?:^|&)(?:access_token|refresh_token|expires_in|expires_at|token_type|type|error|error_code|error_description)=/.test(rawHash)) {
      url.hash = '';
      changed = true;
    }
    if (changed) {
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    }
  } catch (_) {}
}

function formatAuthError(err, fallback = 'AUTH FAILED') {
  const msg = String((err && err.message) || err || '').trim();
  const low = msg.toLowerCase();
  if (low.includes('email not confirmed')) return 'CONFIRM YOUR EMAIL FIRST, THEN SIGN IN';
  if (low.includes('invalid login credentials')) return 'WRONG EMAIL OR PASSWORD';
  if (low.includes('user already registered') || low.includes('already been registered')) return 'ACCOUNT ALREADY EXISTS — CLICK SIGN IN';
  if (low.includes('rate limit') || low.includes('too many requests') || low.includes('for security purposes')) return 'TOO MANY EMAILS — WAIT A MINUTE & TRY AGAIN';
  if (low.includes('invalid email') || low.includes('unable to validate email')) return 'ENTER A VALID EMAIL ADDRESS';
  return msg || fallback;
}

/* Lazy, timeout-protected dynamic import of pinned @supabase/supabase-js */
export async function ensureSupabaseClient() {
  if (!isBrowserOnline()) return null;
  if (supabaseClient) return supabaseClient;
  if (loadClientPromise) return loadClientPromise;

  loadClientPromise = (async () => {
    try {
      const mod = await Promise.race([
        import(SUPABASE_ESM_URL),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Supabase client load timeout')), 9000))
      ]);
      if (!mod || typeof mod.createClient !== 'function') {
        throw new Error('Supabase module invalid');
      }
      supabaseClient = mod.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
          storageKey: 'spritelab_supabase_auth_v1'
        }
      });
      cloudState.ready = true;

      supabaseClient.auth.onAuthStateChange((event, session) => {
        const nextUser = (session && session.user) || null;
        const prevId = cloudState.user ? cloudState.user.id : null;
        const nextId = nextUser ? nextUser.id : null;
        if (session && session.access_token && supabaseClient.realtime && typeof supabaseClient.realtime.setAuth === 'function') {
          try { supabaseClient.realtime.setAuth(session.access_token); } catch (_) {}
        }
        cloudState.user = nextUser;
        setIntegrityIdentity(nextUser ? nextUser.id : '', cloudState.displayName);
        if (nextUser) {
          cloudState.pendingConfirmEmail = '';
          if (pendingUrlAuthCallback && (event === 'SIGNED_IN' || event === 'INITIAL_SESSION')) {
            pendingUrlAuthCallback = false;
            cleanAuthUrlParams();
            showToast('EMAIL CONFIRMED — SIGNED IN!');
          }
          if (nextId !== prevId) {
            const emailPrefix = String(nextUser.email || 'PLAYER').split('@')[0].toUpperCase().slice(0, 18);
            if (!cloudState.displayName || cloudState.displayName.startsWith('PLAYER ')) {
              cloudState.displayName = emailPrefix || 'PLAYER';
            }
            if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') {
              syncCloudNow({ silent: event === 'INITIAL_SESSION' });
            }
            connectOnlineLobby();
          }
        } else {
          cloudState.lastSyncedAt = 0;
          disconnectOnlineLobby();
          setCloudStatus('local', 'SAVED LOCALLY');
        }
        notifyCloudUI();
      });

      const { data } = await supabaseClient.auth.getSession();
      if (data && data.session && data.session.user) {
        if (data.session.access_token && supabaseClient.realtime && typeof supabaseClient.realtime.setAuth === 'function') {
          try { supabaseClient.realtime.setAuth(data.session.access_token); } catch (_) {}
        }
        cloudState.user = data.session.user;
        cloudState.pendingConfirmEmail = '';
        setIntegrityIdentity(data.session.user.id, cloudState.displayName);
        if (pendingUrlAuthCallback) {
          pendingUrlAuthCallback = false;
          cleanAuthUrlParams();
          showToast('EMAIL CONFIRMED — SIGNED IN!');
          await syncCloudNow({ silent: false });
        } else {
          await syncCloudNow({ silent: true });
        }
        connectOnlineLobby();
        if (isBrowserOnline() && isHubWorld(state.activeWorldId) && cloudState.roomStatus !== 'live' && cloudState.roomStatus !== 'joining') {
          joinInstanceRoom(HUB_INSTANCE_TOPIC, { mode: 'public', asHost: false, isHub: true });
        }
      } else {
        if (pendingUrlAuthCallback) {
          pendingUrlAuthCallback = false;
          cleanAuthUrlParams();
        }
        setIntegrityIdentity('', cloudState.displayName);
        setCloudStatus('local', 'SAVED LOCALLY');
        if (isHubWorld(state.activeWorldId)) {
          const home = getHomePersonalWorld();
          if (home) {
            emitWorldEvent('world:warp-request', { worldId: home.id });
          }
        }
      }
      return supabaseClient;
    } catch (err) {
      const c = classifyCloudError(err);
      setCloudStatus(c.status, c.text);
      loadClientPromise = null;
      return null;
    }
  })();

  return loadClientPromise;
}

function isUntouchedDefaultStarterOnly() {
  if (state.sprites.length > 0) return false;
  if (state.worlds.length !== 1) return false;
  const w = state.worlds[0];
  if (!w || w.parentWorldId) return false;
  const bgKeys = Object.keys((w.layers && w.layers.bg) || {});
  const fgKeys = Object.keys((w.layers && w.layers.fg) || {});
  const main = (w.layers && w.layers.main) || {};
  const mainKeys = Object.keys(main);
  if (bgKeys.length > 0 || fgKeys.length > 0) return false;
  if (mainKeys.length > 11) return false;
  for (let i = 0; i < mainKeys.length; i++) {
    if (main[mainKeys[i]] !== STARTER_TILE_ID) return false;
  }
  return true;
}

function buildCloudPrefsPayload() {
  return {
    activeWorldId: state.activeWorldId,
    equippedBodyId: state.equippedBodyId,
    equippedWearableId: state.equippedWearableId,
    equippedWearables: state.equippedWearables,
    equippedHoldableId: state.equippedHoldableId,
    equippedDynamicId: state.equippedDynamicId,
    bodyMotionBars: state.bodyMotionBars || {},
    targetZoom: camera.targetZoom
  };
}

async function ensureUserProfile(sb, user) {
  const fallbackName = (cloudState.displayName || String(user.email || 'PLAYER').split('@')[0] || 'PLAYER')
    .trim()
    .toUpperCase()
    .slice(0, 20) || 'PLAYER';

  const { data: existing, error: selErr } = await sb
    .from('profiles')
    .select('display_name, prefs, updated_at')
    .eq('user_id', user.id)
    .maybeSingle();

  if (selErr) throw selErr;
  if (existing) {
    if (existing.display_name) {
      cloudState.displayName = String(existing.display_name).trim().toUpperCase().slice(0, 20);
      saveLocalGuestName(cloudState.displayName);
    }
    return existing;
  }

  const { error: insErr } = await sb.from('profiles').upsert({
    user_id: user.id,
    display_name: fallbackName,
    prefs: buildCloudPrefsPayload()
  }, { onConflict: 'user_id' });
  if (insErr) throw insErr;

  cloudState.displayName = fallbackName;
  saveLocalGuestName(fallbackName);
  return { display_name: fallbackName, prefs: buildCloudPrefsPayload() };
}

async function upsertSpritesBatch(sb, userId, spritesList) {
  if (!spritesList || spritesList.length === 0) return;
  const CHUNK = 25;
  for (let i = 0; i < spritesList.length; i += CHUNK) {
    const batch = spritesList.slice(i, i + CHUNK).map(sp => {
      const ser = serializeSprite(sp);
      return {
        user_id: userId,
        sprite_id: sp.id,
        name: sp.name || 'SPRITE',
        type: sp.type || 'SOLID',
        data: ser,
        creator_id: sp.creatorId || userId,
        creator_name: sp.creatorName || cloudState.displayName || 'PLAYER',
        allow_clone: Boolean(sp.allowClone),
        origin_id: sp.originId || null,
        client_updated_at: Number(sp.updatedAt || sp.createdAt) || Date.now()
      };
    });
    const { error } = await sb.from('user_sprites').upsert(batch, { onConflict: 'user_id,sprite_id' });
    if (error) throw error;
  }
}

async function upsertWorldsBatch(sb, userId, worldsList) {
  if (!worldsList || worldsList.length === 0) return;
  const CHUNK = 15;
  for (let i = 0; i < worldsList.length; i += CHUNK) {
    const batch = worldsList.slice(i, i + CHUNK).map(w => ({
      user_id: userId,
      world_id: w.id,
      parent_world_id: w.parentWorldId || null,
      name: w.name || 'WORLD 1',
      data: JSON.parse(JSON.stringify(w)),
      client_updated_at: Number(w.updatedAt) || Date.now()
    }));
    const { error } = await sb.from('user_worlds').upsert(batch, { onConflict: 'user_id,world_id' });
    if (error) throw error;
  }
}

/* Safe Offline-First Two-Way Cloud Merge (never deletes local creations!) */
export async function syncCloudNow(opts = null) {
  if (syncInFlight) return syncInFlight;
  syncInFlight = runSyncCloudNow(opts).finally(() => { syncInFlight = null; });
  return syncInFlight;
}

async function runSyncCloudNow(opts = null) {
  if (!isBrowserOnline()) return false;
  const silent = Boolean(opts && opts.silent);
  const forcePush = Boolean(opts && opts.forcePush);
  const sb = await ensureSupabaseClient();
  if (!sb || !cloudState.user) return false;

  const user = cloudState.user;
  setCloudStatus('syncing', forcePush ? 'UPLOADING TO CLOUD...' : 'SYNCING CLOUD...');

  try {
    const profile = await ensureUserProfile(sb, user);
    await flushPendingDeletes(sb, user.id);

    if (forcePush) {
      await upsertSpritesBatch(sb, user.id, state.sprites);
      await upsertWorldsBatch(sb, user.id, state.worlds);
      await sb.from('profiles').upsert({
        user_id: user.id,
        display_name: cloudState.displayName || 'PLAYER',
        prefs: buildCloudPrefsPayload()
      }, { onConflict: 'user_id' });

      cloudState.cloudSpriteCount = state.sprites.length;
      cloudState.cloudWorldCount = state.worlds.length;
      cloudState.lastSyncedAt = Date.now();
      dirtySprites = false;
      dirtyWorlds = false;
      dirtyPrefs = false;
      setCloudStatus('synced', getCloudSummaryText());
      if (!silent) showToast('PUSHED TO CLOUD', { tone: 'success' });
      return true;
    }

    const [spRes, wRes] = await Promise.all([
      sb.from('user_sprites').select('sprite_id, data, client_updated_at').eq('user_id', user.id),
      sb.from('user_worlds').select('world_id, data, client_updated_at').eq('user_id', user.id)
    ]);
    if (spRes.error) throw spRes.error;
    if (wRes.error) throw wRes.error;

    const cloudSprites = Array.isArray(spRes.data) ? spRes.data : [];
    const cloudWorlds = Array.isArray(wRes.data) ? wRes.data : [];
    const pendingDel = loadPendingDeletes();
    const pendingDelSprites = new Set(pendingDel.sprites);
    const pendingDelWorlds = new Set(pendingDel.worlds);
    const wasFreshLocal = isUntouchedDefaultStarterOnly();

    // 1. Merge Sprites (union by ID, newest timestamp wins)
    const localSpMap = new Map(state.sprites.map(s => [s.id, s]));
    const cloudSpMap = new Map(cloudSprites.map(r => [r.sprite_id, r]));
    const spritesToPush = [];
    let localChanged = false;

    for (let i = 0; i < cloudSprites.length; i++) {
      const row = cloudSprites[i];
      if (pendingDelSprites.has(row.sprite_id)) continue;
      const local = localSpMap.get(row.sprite_id);
      const cloudTs = Number(row.client_updated_at) || 0;
      const localTs = local ? (Number(local.updatedAt || local.createdAt) || 0) : -1;
      if (!local || cloudTs > localTs) {
        const sp = sanitizeSprite(row.data);
        if (sp) {
          sp.updatedAt = cloudTs || sp.createdAt;
          if (local) {
            const idx = state.sprites.findIndex(s => s.id === sp.id);
            if (idx !== -1) state.sprites[idx] = sp;
          } else {
            state.sprites.push(sp);
          }
          localSpMap.set(sp.id, sp);
          localChanged = true;
        }
      }
    }

    for (let i = 0; i < state.sprites.length; i++) {
      const sp = state.sprites[i];
      const cRow = cloudSpMap.get(sp.id);
      const localTs = Number(sp.updatedAt || sp.createdAt) || 0;
      const cloudTs = cRow ? (Number(cRow.client_updated_at) || 0) : -1;
      if (!cRow || localTs > cloudTs) {
        spritesToPush.push(sp);
      }
    }

    if (localChanged) rebuildSpriteIndex();

    // 2. Merge Worlds & Subareas
    let worldsChanged = false;
    const worldsToPush = [];

    if (wasFreshLocal && cloudWorlds.length > 0) {
      // Fresh device with untouched empty WORLD 1: cleanly adopt cloud worlds without duplicating WORLD 1
      const adopted = [];
      for (let i = 0; i < cloudWorlds.length; i++) {
        const w = sanitizeWorld(cloudWorlds[i].data, i + 1);
        if (w) adopted.push(w);
      }
      if (adopted.length > 0) {
        state.worlds = adopted;
        normalizeWorldHierarchy(state.worlds);
        const prefWorldId = profile && profile.prefs && profile.prefs.activeWorldId;
        const chosen = (prefWorldId && state.worlds.find(w => w.id === prefWorldId))
          || state.worlds.find(w => !w.parentWorldId)
          || state.worlds[0];
        state.activeWorldId = chosen.id;
        worldsChanged = true;
      }
    } else {
      const localWMap = new Map(state.worlds.map(w => [w.id, w]));
      const cloudWMap = new Map(cloudWorlds.map(r => [r.world_id, r]));

      for (let i = 0; i < cloudWorlds.length; i++) {
        const row = cloudWorlds[i];
        if (pendingDelWorlds.has(row.world_id)) continue;
        const local = localWMap.get(row.world_id);
        const cloudTs = Number(row.client_updated_at) || 0;
        const localTs = local ? (Number(local.updatedAt) || 0) : -1;
        if (!local || cloudTs > localTs) {
          const w = sanitizeWorld(row.data, state.worlds.length + 1);
          if (w) {
            if (local) {
              const idx = state.worlds.findIndex(item => item.id === w.id);
              if (idx !== -1) state.worlds[idx] = w;
            } else {
              state.worlds.push(w);
            }
            localWMap.set(w.id, w);
            worldsChanged = true;
          }
        }
      }

      normalizeWorldHierarchy(state.worlds);

      for (let i = 0; i < state.worlds.length; i++) {
        const w = state.worlds[i];
        const cRow = cloudWMap.get(w.id);
        const localTs = Number(w.updatedAt) || 0;
        const cloudTs = cRow ? (Number(cRow.client_updated_at) || 0) : -1;
        if (!cRow || localTs > cloudTs) {
          worldsToPush.push(w);
        }
      }
    }

    // Apply cloud equipped gear on fresh device if nothing equipped locally
    if (wasFreshLocal && profile && profile.prefs) {
      const p = profile.prefs;
      if (p.equippedBodyId && getSpriteById(p.equippedBodyId)) state.equippedBodyId = p.equippedBodyId;
      if (p.equippedHoldableId && getSpriteById(p.equippedHoldableId)) state.equippedHoldableId = p.equippedHoldableId;
      if (p.equippedDynamicId && getSpriteById(p.equippedDynamicId)) state.equippedDynamicId = p.equippedDynamicId;
      if (p.equippedWearables && typeof p.equippedWearables === 'object') {
        clearAllWearables();
        for (let i = 0; i < WEARABLE_SLOTS.length; i++) {
          const wid = p.equippedWearables[WEARABLE_SLOTS[i]];
          const wsp = wid ? getSpriteById(wid) : null;
          if (wsp && wsp.type === 'WEARABLE') equipWearableSprite(wsp);
        }
      }
    }

    // Persist any cloud-pulled changes straight to localStorage without bouncing back
    if (localChanged || worldsChanged) {
      isApplyingCloud = true;
      try {
        if (localChanged) saveSpritesNow();
        if (worldsChanged) {
          saveWorldsNow(false);
          invalidateBgEffectIndex();
          loadWorldPlayerPos(getActiveWorld());
        }
        savePrefsNow();
      } finally {
        isApplyingCloud = false;
      }
      renderSidebar();
      updateTopUI();
      renderWorld(1);
      renderWorldsModal();
      emitWorldEvent('pocket:sync');
    }

    // Push any local-only or newer local creations/worlds up to Supabase
    if (spritesToPush.length > 0) await upsertSpritesBatch(sb, user.id, spritesToPush);
    if (worldsToPush.length > 0) await upsertWorldsBatch(sb, user.id, worldsToPush);
    await sb.from('profiles').upsert({
      user_id: user.id,
      display_name: cloudState.displayName || 'PLAYER',
      prefs: buildCloudPrefsPayload()
    }, { onConflict: 'user_id' });

    cloudState.cloudSpriteCount = state.sprites.length;
    cloudState.cloudWorldCount = state.worlds.length;
    cloudState.lastSyncedAt = Date.now();
    dirtySprites = false;
    dirtyWorlds = false;
    dirtyPrefs = false;
    setCloudStatus('synced', getCloudSummaryText());
    if (!silent) showToast('CLOUD SYNCED', { tone: 'success' });
    return true;
  } catch (err) {
    const c = classifyCloudError(err);
    setCloudStatus(c.status, c.text);
    if (!silent) showToast(c.text);
    return false;
  }
}

function scheduleBackgroundPush() {
  if (!isBrowserOnline() || isApplyingCloud || !cloudState.user) return;
  clearTimeout(autoSyncTimer);
  autoSyncTimer = setTimeout(async () => {
    if (!cloudState.user || isApplyingCloud || !isBrowserOnline()) return;
    const sb = await ensureSupabaseClient();
    if (!sb || !cloudState.user) return;
    const needS = dirtySprites;
    const needW = dirtyWorlds;
    const needP = dirtyPrefs;
    if (!needS && !needW && !needP) return;
    dirtySprites = false;
    dirtyWorlds = false;
    dirtyPrefs = false;
    setCloudStatus('syncing', 'SYNCING...');
    try {
      if (needS) await upsertSpritesBatch(sb, cloudState.user.id, state.sprites);
      if (needW) await upsertWorldsBatch(sb, cloudState.user.id, state.worlds);
      if (needP) {
        await sb.from('profiles').upsert({
          user_id: cloudState.user.id,
          display_name: cloudState.displayName || 'PLAYER',
          prefs: buildCloudPrefsPayload()
        }, { onConflict: 'user_id' });
      }
      cloudState.cloudSpriteCount = state.sprites.length;
      cloudState.cloudWorldCount = state.worlds.length;
      cloudState.lastSyncedAt = Date.now();
      setCloudStatus('synced', getCloudSummaryText());
    } catch (err) {
      dirtySprites = dirtySprites || needS;
      dirtyWorlds = dirtyWorlds || needW;
      dirtyPrefs = dirtyPrefs || needP;
      const c = classifyCloudError(err);
      setCloudStatus(c.status, c.text);
    }
  }, 1400);
}

async function deleteSpritesInCloud(spriteIds) {
  if (!Array.isArray(spriteIds) || spriteIds.length === 0) return;
  if (!hasCloudAccountSession()) return;
  queuePendingDeletes('sprites', spriteIds);
  if (!cloudState.user || !isBrowserOnline()) return;
  const sb = await ensureSupabaseClient();
  if (!sb) return;
  try {
    const { error } = await sb.from('user_sprites').delete().eq('user_id', cloudState.user.id).in('sprite_id', spriteIds);
    if (error) throw error;
    clearPendingDeletes('sprites', spriteIds);
    cloudState.cloudSpriteCount = state.sprites.length;
    cloudState.lastSyncedAt = Date.now();
    setCloudStatus('synced', getCloudSummaryText());
  } catch (err) {
    const c = classifyCloudError(err);
    setCloudStatus(c.status, c.text);
  }
}

async function deleteWorldsInCloud(worldIds) {
  if (!Array.isArray(worldIds) || worldIds.length === 0) return;
  if (!hasCloudAccountSession()) return;
  queuePendingDeletes('worlds', worldIds);
  if (!cloudState.user || !isBrowserOnline()) return;
  const sb = await ensureSupabaseClient();
  if (!sb) return;
  try {
    const { error } = await sb.from('user_worlds').delete().eq('user_id', cloudState.user.id).in('world_id', worldIds);
    if (error) throw error;
    clearPendingDeletes('worlds', worldIds);
    cloudState.cloudWorldCount = state.worlds.length;
    cloudState.lastSyncedAt = Date.now();
    setCloudStatus('synced', getCloudSummaryText());
  } catch (err) {
    const c = classifyCloudError(err);
    setCloudStatus(c.status, c.text);
  }
}

/* =========================================================================
   AUTH ACTIONS (EMAIL + PASSWORD, OPTIONAL)
   ========================================================================= */
export async function cloudSignIn(email, password) {
  const cleanEmail = String(email || '').trim();
  const cleanPw = String(password || '');
  if (!cleanEmail || cleanPw.length < 6) {
    return { ok: false, message: 'ENTER EMAIL & 6+ CHAR PASSWORD' };
  }
  setCloudStatus('connecting', 'SIGNING IN...');
  const sb = await ensureSupabaseClient();
  if (!sb) return { ok: false, message: 'OFFLINE — TRY AGAIN LATER' };

  try {
    const { data, error } = await sb.auth.signInWithPassword({ email: cleanEmail, password: cleanPw });
    if (error) {
      if (String(error.message || '').toLowerCase().includes('email not confirmed')) {
        cloudState.pendingConfirmEmail = cleanEmail;
      }
      setCloudStatus('local', 'SAVED LOCALLY');
      return { ok: false, message: formatAuthError(error, 'SIGN IN FAILED') };
    }
    cloudState.user = data.user;
    cloudState.pendingConfirmEmail = '';
    if (data.session && data.session.access_token && sb.realtime && typeof sb.realtime.setAuth === 'function') {
      try { sb.realtime.setAuth(data.session.access_token); } catch (_) {}
    }
    setIntegrityIdentity(data.user ? data.user.id : '', cloudState.displayName);
    await syncCloudNow({ silent: true });
    connectOnlineLobby();
    return { ok: true, message: 'SIGNED IN' };
  } catch (err) {
    const c = classifyCloudError(err);
    setCloudStatus(c.status, c.text);
    return { ok: false, message: c.text };
  }
}

export async function cloudSignUp(email, password) {
  const cleanEmail = String(email || '').trim();
  const cleanPw = String(password || '');
  if (!cleanEmail || cleanPw.length < 6) {
    return { ok: false, message: 'USE VALID EMAIL & 6+ CHAR PASSWORD' };
  }
  setCloudStatus('connecting', 'CREATING ACCOUNT...');
  const sb = await ensureSupabaseClient();
  if (!sb) return { ok: false, message: 'OFFLINE — TRY AGAIN LATER' };

  try {
    const emailRedirectTo = getAuthRedirectUrl();
    const { data, error } = await sb.auth.signUp({
      email: cleanEmail,
      password: cleanPw,
      options: emailRedirectTo ? { emailRedirectTo } : undefined
    });
    if (error) {
      setCloudStatus('local', 'SAVED LOCALLY');
      return { ok: false, message: formatAuthError(error, 'SIGN UP FAILED') };
    }
    if (data && data.session && data.user) {
      cloudState.user = data.user;
      cloudState.pendingConfirmEmail = '';
      if (data.session.access_token && sb.realtime && typeof sb.realtime.setAuth === 'function') {
        try { sb.realtime.setAuth(data.session.access_token); } catch (_) {}
      }
      setIntegrityIdentity(data.user.id, cloudState.displayName);
      await syncCloudNow({ silent: true });
      connectOnlineLobby();
      return { ok: true, confirmed: true, message: 'ACCOUNT READY & SYNCED!' };
    }
    if (data && data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      setCloudStatus('local', 'SAVED LOCALLY');
      return { ok: false, message: 'ACCOUNT ALREADY EXISTS — CLICK SIGN IN' };
    }
    cloudState.pendingConfirmEmail = cleanEmail;
    setCloudStatus('local', 'CHECK EMAIL TO CONFIRM');
    return { ok: true, confirmed: false, message: 'CHECK YOUR EMAIL TO CONFIRM, THEN SIGN IN!' };
  } catch (err) {
    const c = classifyCloudError(err);
    setCloudStatus(c.status, c.text);
    return { ok: false, message: c.text };
  }
}

export async function cloudResendConfirmation(email) {
  const cleanEmail = String(email || cloudState.pendingConfirmEmail || '').trim();
  if (!cleanEmail) {
    return { ok: false, message: 'ENTER YOUR EMAIL FIRST' };
  }
  const sb = await ensureSupabaseClient();
  if (!sb) return { ok: false, message: 'OFFLINE — TRY AGAIN LATER' };
  try {
    const emailRedirectTo = getAuthRedirectUrl();
    const { error } = await sb.auth.resend({
      type: 'signup',
      email: cleanEmail,
      options: emailRedirectTo ? { emailRedirectTo } : undefined
    });
    if (error) {
      return { ok: false, message: formatAuthError(error, 'COULD NOT RESEND EMAIL') };
    }
    cloudState.pendingConfirmEmail = cleanEmail;
    return { ok: true, message: 'CONFIRMATION EMAIL RESENT!' };
  } catch (err) {
    const c = classifyCloudError(err);
    return { ok: false, message: c.text };
  }
}

export async function cloudSignOut() {
  clearTimeout(autoSyncTimer);
  const wasOnlineWorld = isHubWorld(state.activeWorldId) || isVisitingWorld(state.activeWorldId);
  await leaveHangoutRoom(true);
  await disconnectOnlineLobby();
  const sb = await ensureSupabaseClient();
  if (sb) {
    try { await sb.auth.signOut(); } catch (_) {}
  }
  cloudState.user = null;
  cloudState.lastSyncedAt = 0;
  setIntegrityIdentity('', cloudState.displayName);
  setCloudStatus('local', 'SAVED LOCALLY');
  showToast('SIGNED OUT — LOCAL SAVES KEPT');
  if (wasOnlineWorld) {
    const home = getHomePersonalWorld();
    if (home) {
      emitWorldEvent('world:warp-request', { worldId: home.id });
    }
  }
}

export async function cloudUpdateDisplayName(rawName) {
  const clean = String(rawName || '').trim().toUpperCase().slice(0, 20);
  if (!clean) return false;
  cloudState.displayName = clean;
  setIntegrityIdentity(cloudState.user ? cloudState.user.id : '', clean);
  saveLocalGuestName(clean);
  if (cloudState.user) {
    dirtyPrefs = true;
    scheduleBackgroundPush();
  }
  if (hangoutChannel && cloudState.roomStatus === 'live') {
    trackHangoutPresence();
  }
  trackOnlineLobbyPresence();
  notifyCloudUI();
  return true;
}

/* =========================================================================
   GLOBAL ONLINE PRESENCE, PUBLIC / PARTY / PRIVATE INSTANCES & IN-GAME INVITES
   (VRChat / Manyland / Pictorbit / Terraria style — zero tedious invite links!)
   ========================================================================= */
function generateInstanceToken() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function getCurrentAreaKey() {
  return getWorldCanonicalAreaKey(getActiveWorld());
}

function getActiveWorldKind() {
  const w = getActiveWorld();
  if (!w) return 'personal';
  if (isHubWorld(w)) return 'hub';
  if (isVisitingWorld(w) && w.isPublishedVisit) return 'published';
  return 'personal';
}

function getActivePublishedId() {
  const w = getActiveWorld();
  return (w && w.isPublishedVisit && w.publishedId) ? String(w.publishedId) : '';
}

function getActiveReadableWorldName() {
  const w = getActiveWorld();
  if (!w) return 'WORLD 1';
  if (isHubWorld(w)) return 'SPRITELAB HUB';
  if (isVisitingWorld(w)) return String(w.name || 'WORLD').trim().toUpperCase().slice(0, 28);
  return getWorldDisplayName(w).slice(0, 28);
}

function buildOnlineLobbyPayload() {
  const uid = cloudState.user ? cloudState.user.id : '';
  const w = getActiveWorld();
  const worldKind = getActiveWorldKind();
  const publishedId = getActivePublishedId();
  const isLive = cloudState.roomStatus === 'live' || cloudState.roomStatus === 'joining';
  const mode = worldKind === 'hub'
    ? 'public'
    : (isLive ? (cloudState.instanceMode || 'party') : 'private');
  const topic = worldKind === 'hub'
    ? HUB_INSTANCE_TOPIC
    : (isLive ? (cloudState.instanceTopic || '') : '');
  return {
    userId: uid,
    peerId: clientPeerId,
    name: String(cloudState.displayName || 'PLAYER').toUpperCase().slice(0, 20),
    color: clientColor,
    worldName: getActiveReadableWorldName(),
    worldKind,
    publishedId,
    instanceMode: mode,
    instanceTopic: topic,
    hostUserId: cloudState.instanceHostUserId || (cloudState.isRoomHost ? uid : ''),
    hostName: cloudState.instanceHostName || (cloudState.isRoomHost ? (cloudState.displayName || 'PLAYER') : (w && w.hostName) || ''),
    onlineAt: lobbyJoinedAt
  };
}

async function trackOnlineLobbyPresence() {
  if (!lobbyChannel || cloudState.lobbyStatus !== 'live' || !cloudState.user) return;
  try {
    await lobbyChannel.track(buildOnlineLobbyPayload());
  } catch (_) {}
}

function refreshOnlineLobbyListFromPresence() {
  if (!lobbyChannel) {
    cloudState.onlinePlayers = [];
    cloudState.worldOnlineCounts = { hub: 0, byPublishedId: {} };
    emitWorldEvent('cloud:lobby', { onlinePlayers: [], worldOnlineCounts: cloudState.worldOnlineCounts });
    notifyCloudUI();
    return;
  }
  const pres = lobbyChannel.presenceState() || {};
  const byUser = new Map();
  const myUid = cloudState.user ? cloudState.user.id : '';

  for (const key in pres) {
    const arr = pres[key];
    if (!Array.isArray(arr) || arr.length === 0) continue;
    // Keep freshest connection for each signed-in user
    let best = arr[arr.length - 1];
    for (let i = 0; i < arr.length; i++) {
      const cand = arr[i];
      if (cand && (!best || (Number(cand.onlineAt) || 0) >= (Number(best.onlineAt) || 0))) {
        best = cand;
      }
    }
    if (!best || !best.userId) continue;
    const prev = byUser.get(best.userId);
    if (!prev || (Number(best.onlineAt) || 0) >= (Number(prev.onlineAt) || 0)) {
      byUser.set(best.userId, best);
    }
  }

  let hubCount = 0;
  const byPub = {};
  const list = [];

  for (const entry of byUser.values()) {
    const isSelf = Boolean(myUid && entry.userId === myUid);
    const mode = entry.worldKind === 'hub'
      ? 'public'
      : (entry.instanceMode === 'public' || entry.instanceMode === 'party' ? entry.instanceMode : 'private');
    const topic = String(entry.instanceTopic || '');
    const pubId = String(entry.publishedId || '');

    if (entry.worldKind === 'hub') {
      hubCount++;
    } else if (entry.worldKind === 'published' && pubId && mode === 'public') {
      byPub[pubId] = (byPub[pubId] || 0) + 1;
    }

    const canJoinDirectly = !isSelf && Boolean(
      entry.worldKind === 'hub' ||
      (mode === 'public' && (topic || (entry.worldKind === 'published' && pubId)))
    );

    list.push({
      userId: entry.userId,
      peerId: entry.peerId || '',
      name: String(entry.name || 'PLAYER').toUpperCase().slice(0, 20),
      color: entry.color || '#7be098',
      worldName: String(entry.worldName || 'WORLD').toUpperCase().slice(0, 28),
      worldKind: entry.worldKind || 'personal',
      publishedId: pubId,
      instanceMode: mode,
      instanceTopic: topic,
      hostUserId: entry.hostUserId || '',
      hostName: String(entry.hostName || '').toUpperCase().slice(0, 20),
      isSelf,
      canJoinDirectly
    });
  }

  // Sort: other players in same instance first, then public joinable players, then others, self last
  list.sort((a, b) => {
    if (a.isSelf !== b.isSelf) return a.isSelf ? 1 : -1;
    const aSame = Boolean(cloudState.instanceTopic && a.instanceTopic === cloudState.instanceTopic);
    const bSame = Boolean(cloudState.instanceTopic && b.instanceTopic === cloudState.instanceTopic);
    if (aSame !== bSame) return aSame ? -1 : 1;
    if (a.canJoinDirectly !== b.canJoinDirectly) return a.canJoinDirectly ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  cloudState.onlinePlayers = list;
  cloudState.worldOnlineCounts = { hub: hubCount, byPublishedId: byPub };
  emitWorldEvent('cloud:lobby', {
    onlinePlayers: list,
    worldOnlineCounts: cloudState.worldOnlineCounts
  });
  notifyCloudUI();
}

export async function disconnectOnlineLobby() {
  lobbyTransitionSeq++;
  clearTimeout(lobbyReconnectTimer);
  lobbyReconnectTimer = null;
  if (lobbyChannel && supabaseClient) {
    try {
      await lobbyChannel.untrack();
      await supabaseClient.removeChannel(lobbyChannel);
    } catch (_) {}
  }
  lobbyChannel = null;
  cloudState.lobbyStatus = 'idle';
  cloudState.onlinePlayers = [];
  cloudState.worldOnlineCounts = { hub: 0, byPublishedId: {} };
  cloudState.incomingInvites = [];
  cloudState.sentInviteTargets = {};
  emitWorldEvent('cloud:lobby', { onlinePlayers: [], worldOnlineCounts: cloudState.worldOnlineCounts });
  emitWorldEvent('cloud:invites', { invites: [] });
}

export async function connectOnlineLobby(retryAttempt = 0) {
  if (!isBrowserOnline() || !cloudState.user) return false;
  if (lobbyChannel && (cloudState.lobbyStatus === 'live' || cloudState.lobbyStatus === 'joining')) {
    trackOnlineLobbyPresence();
    return true;
  }

  const mySeq = ++lobbyTransitionSeq;
  clearTimeout(lobbyReconnectTimer);
  lobbyReconnectTimer = null;

  const sb = await ensureSupabaseClient();
  if (!sb || !cloudState.user || mySeq !== lobbyTransitionSeq) return false;

  if (lobbyChannel) {
    try {
      await lobbyChannel.untrack();
      await sb.removeChannel(lobbyChannel);
    } catch (_) {}
    lobbyChannel = null;
  }
  if (mySeq !== lobbyTransitionSeq) return false;

  cloudState.lobbyStatus = 'joining';
  lobbyJoinedAt = Date.now();

  try {
    const ch = sb.channel(ONLINE_LOBBY_TOPIC, {
      config: {
        broadcast: { self: false },
        presence: { key: cloudState.user.id }
      }
    });

    ch.on('presence', { event: 'sync' }, () => {
      if (mySeq !== lobbyTransitionSeq) return;
      refreshOnlineLobbyListFromPresence();
    });
    ch.on('presence', { event: 'join' }, () => {
      if (mySeq !== lobbyTransitionSeq) return;
      refreshOnlineLobbyListFromPresence();
    });
    ch.on('presence', { event: 'leave' }, () => {
      if (mySeq !== lobbyTransitionSeq) return;
      refreshOnlineLobbyListFromPresence();
    });

    ch.on('broadcast', { event: 'invite' }, ({ payload }) => {
      if (mySeq !== lobbyTransitionSeq || !cloudState.user || !payload) return;
      if (payload.targetUserId !== cloudState.user.id) return;
      if (!payload.fromUserId || payload.fromUserId === cloudState.user.id) return;
      const now = Date.now();
      const inviteId = String(payload.inviteId || ('inv_' + now));
      if (cloudState.incomingInvites.some(inv => inv.inviteId === inviteId)) return;

      // Replace any older pending invite from the same sender so corner pings stay crisp
      cloudState.incomingInvites = cloudState.incomingInvites.filter(inv => inv.fromUserId !== payload.fromUserId);
      const item = {
        inviteId,
        fromUserId: String(payload.fromUserId),
        fromPeerId: String(payload.fromPeerId || ''),
        fromName: String(payload.fromName || 'PLAYER').toUpperCase().slice(0, 20),
        fromColor: payload.fromColor || '#7be098',
        worldKind: payload.worldKind === 'hub' || payload.worldKind === 'published' ? payload.worldKind : 'personal',
        worldName: String(payload.worldName || 'WORLD').toUpperCase().slice(0, 28),
        publishedId: String(payload.publishedId || ''),
        instanceTopic: String(payload.instanceTopic || ''),
        instanceMode: payload.instanceMode === 'public' ? 'public' : 'party',
        hostUserId: String(payload.hostUserId || payload.fromUserId),
        hostName: String(payload.hostName || payload.fromName || 'PLAYER').toUpperCase().slice(0, 20),
        receivedAt: now,
        expiresAt: now + INVITE_TTL_MS
      };
      cloudState.incomingInvites.unshift(item);
      if (cloudState.incomingInvites.length > 4) cloudState.incomingInvites.length = 4;
      SFX.playPickup();
      emitWorldEvent('cloud:invites', { invites: cloudState.incomingInvites.slice() });
    });

    lobbyChannel = ch;
    ch.subscribe(async status => {
      if (mySeq !== lobbyTransitionSeq) return;
      if (status === 'SUBSCRIBED') {
        cloudState.lobbyStatus = 'live';
        await trackOnlineLobbyPresence();
        refreshOnlineLobbyListFromPresence();
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        cloudState.lobbyStatus = 'error';
        lobbyChannel = null;
        try { await sb.removeChannel(ch); } catch (_) {}
        if (mySeq === lobbyTransitionSeq && isBrowserOnline() && cloudState.user && retryAttempt < 4) {
          const delay = Math.min(8000, 1500 * Math.pow(2, retryAttempt));
          lobbyReconnectTimer = setTimeout(() => {
            connectOnlineLobby(retryAttempt + 1);
          }, delay);
        }
      }
    });
    return true;
  } catch (_) {
    cloudState.lobbyStatus = 'error';
    return false;
  }
}

export function pruneExpiredInvites() {
  const now = Date.now();
  if (cloudState.incomingInvites.length > 0) {
    const before = cloudState.incomingInvites.length;
    cloudState.incomingInvites = cloudState.incomingInvites.filter(inv => inv && inv.expiresAt > now);
    if (cloudState.incomingInvites.length !== before) {
      emitWorldEvent('cloud:invites', { invites: cloudState.incomingInvites.slice() });
    }
  }
  let sentChanged = false;
  for (const uid in cloudState.sentInviteTargets) {
    if (cloudState.sentInviteTargets[uid] <= now) {
      delete cloudState.sentInviteTargets[uid];
      sentChanged = true;
    }
  }
  if (sentChanged) {
    emitWorldEvent('cloud:lobby', {
      onlinePlayers: cloudState.onlinePlayers,
      worldOnlineCounts: cloudState.worldOnlineCounts
    });
  }
}

export function declinePlayerInvite(inviteId) {
  const before = cloudState.incomingInvites.length;
  cloudState.incomingInvites = cloudState.incomingInvites.filter(inv => inv.inviteId !== inviteId);
  if (cloudState.incomingInvites.length !== before) {
    SFX.playButton('soft');
    emitWorldEvent('cloud:invites', { invites: cloudState.incomingInvites.slice() });
  }
}

export async function sendPlayerInvite(targetPlayer) {
  if (!isBrowserOnline()) return { ok: false, message: 'NO INTERNET' };
  if (!cloudState.user) return { ok: false, needsAuth: true, message: 'SIGN IN TO INVITE PLAYERS' };
  if (!targetPlayer || !targetPlayer.userId || targetPlayer.userId === cloudState.user.id) {
    return { ok: false, message: 'INVALID PLAYER' };
  }

  if (!lobbyChannel || cloudState.lobbyStatus !== 'live') {
    await connectOnlineLobby();
  }
  if (!lobbyChannel) {
    return { ok: false, message: 'CONNECTING TO ONLINE LOBBY — TRY AGAIN' };
  }

  const worldKind = getActiveWorldKind();
  const publishedId = getActivePublishedId();
  let targetTopic = cloudState.instanceTopic;
  let targetMode = cloudState.instanceMode;

  // Auto-create / ensure a live instance so the invited friend ALWAYS lands in our exact world & room!
  if (worldKind === 'hub') {
    targetTopic = HUB_INSTANCE_TOPIC;
    targetMode = 'public';
    if (cloudState.roomStatus !== 'live' || cloudState.instanceTopic !== HUB_INSTANCE_TOPIC) {
      await joinInstanceRoom(HUB_INSTANCE_TOPIC, { mode: 'public', asHost: false, isHub: true });
    }
  } else if (worldKind === 'published') {
    if (cloudState.instanceMode === 'private' || !targetTopic) {
      const sw = await setInstanceMode('party');
      if (!sw.ok) return sw;
      targetTopic = cloudState.instanceTopic;
      targetMode = 'party';
    }
  } else {
    // Personal world (either owned or already visiting someone else's personal world)
    if (cloudState.instanceMode === 'private' || !targetTopic) {
      const sw = await setInstanceMode('party');
      if (!sw.ok) return sw;
      targetTopic = cloudState.instanceTopic;
      targetMode = 'party';
    }
  }

  const invPayload = {
    inviteId: 'inv_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
    targetUserId: targetPlayer.userId,
    fromUserId: cloudState.user.id,
    fromPeerId: clientPeerId,
    fromName: String(cloudState.displayName || 'PLAYER').toUpperCase().slice(0, 20),
    fromColor: clientColor,
    worldKind,
    worldName: getActiveReadableWorldName(),
    publishedId,
    instanceTopic: targetTopic,
    instanceMode: targetMode === 'public' ? 'public' : 'party',
    hostUserId: cloudState.instanceHostUserId || cloudState.user.id,
    hostName: cloudState.instanceHostName || String(cloudState.displayName || 'PLAYER').toUpperCase().slice(0, 20)
  };

  try {
    await lobbyChannel.send({
      type: 'broadcast',
      event: 'invite',
      payload: invPayload
    });
    cloudState.sentInviteTargets[targetPlayer.userId] = Date.now() + 8000;
    SFX.playButton('primary');
    showToast(`INVITE SENT TO ${targetPlayer.name || 'PLAYER'}`);
    emitWorldEvent('cloud:lobby', {
      onlinePlayers: cloudState.onlinePlayers,
      worldOnlineCounts: cloudState.worldOnlineCounts
    });
    return { ok: true };
  } catch (_) {
    return { ok: false, message: 'COULD NOT SEND INVITE' };
  }
}

async function joinTargetLocation(target) {
  if (!isBrowserOnline()) return { ok: false, message: 'NO INTERNET' };
  if (!cloudState.user) return { ok: false, needsAuth: true, message: 'SIGN IN TO JOIN' };
  if (!target) return { ok: false, message: 'INVALID DESTINATION' };

  // 1. Hub
  if (target.worldKind === 'hub' || target.instanceTopic === HUB_INSTANCE_TOPIC) {
    return joinPublicHubRoom();
  }

  // 2. Published World (Public or Invited Party instance!)
  if (target.worldKind === 'published' && target.publishedId) {
    if (!publishedWorldOpener) return { ok: false, message: 'WORLD LOADER NOT READY' };
    const mode = target.instanceMode === 'party' ? 'party' : 'public';
    const topic = target.instanceTopic || (mode === 'public' ? `pub:${target.publishedId}` : '');
    const res = await publishedWorldOpener(target.publishedId, mode, topic, false);
    if (!res.ok) return res;
    return { ok: true };
  }

  // 3. Personal World (Terraria / Pictorbit style — joins host's exact room & receives full live world!)
  if (target.instanceTopic) {
    const mode = target.instanceMode === 'public' ? 'public' : 'party';
    const joinRes = await joinInstanceRoom(target.instanceTopic, {
      mode,
      asHost: false,
      isHub: false,
      needsWorldSync: true,
      hostUserId: target.hostUserId || target.fromUserId || '',
      hostName: target.hostName || target.fromName || 'FRIEND'
    });
    if (!joinRes.ok) return joinRes;
    showToast(`JOINING ${target.worldName || 'WORLD'}...`);
    return { ok: true };
  }

  return { ok: false, message: 'INSTANCE IS NO LONGER OPEN' };
}

export async function acceptPlayerInvite(inviteId) {
  const inv = cloudState.incomingInvites.find(x => x.inviteId === inviteId);
  if (!inv) {
    showToast('INVITE EXPIRED', { tone: 'error' });
    return { ok: false, message: 'INVITE EXPIRED' };
  }
  cloudState.incomingInvites = cloudState.incomingInvites.filter(x => x.inviteId !== inviteId);
  emitWorldEvent('cloud:invites', { invites: cloudState.incomingInvites.slice() });
  SFX.playPortal();
  const res = await joinTargetLocation(inv);
  if (!res.ok) {
    SFX.playError();
    showToast(res.message || 'COULD NOT JOIN INVITE');
  }
  return res;
}

export async function joinOnlinePlayer(playerEntry) {
  if (!playerEntry || !playerEntry.canJoinDirectly) {
    return { ok: false, message: 'THIS INSTANCE IS PRIVATE' };
  }
  return joinTargetLocation(playerEntry);
}

/* =========================================================================
   REALTIME INSTANCE ROOMS (PRESENCE + AVATAR POS + CHAT + MUSIC + CHUNKED WORLD SYNC)
   ========================================================================= */
function refreshRoomPeerListFromPresence() {
  if (!hangoutChannel) {
    cloudState.roomPeers = [];
    runtime.remotePeers.clear();
    notifyCloudUI();
    return;
  }
  const pres = hangoutChannel.presenceState() || {};
  const list = [];
  const activeIds = new Set();

  for (const key in pres) {
    const arr = pres[key];
    if (!Array.isArray(arr) || arr.length === 0) continue;
    const latest = arr[arr.length - 1];
    if (!latest || !latest.peerId) continue;
    if (latest.isHost && !cloudState.isRoomHost && !cloudState.isPublicHub) {
      if (latest.buildMode === 'view' || latest.buildMode === 'build') {
        cloudState.roomBuildMode = latest.buildMode;
      }
      if (latest.userId) cloudState.instanceHostUserId = latest.userId;
      if (latest.name) cloudState.instanceHostName = String(latest.name).slice(0, 20);
    }
    list.push({
      id: latest.peerId,
      userId: latest.userId || '',
      name: String(latest.name || 'PLAYER').slice(0, 20),
      color: latest.color || '#7be098',
      areaName: String(latest.areaName || 'WORLD 1').slice(0, 48),
      isHost: Boolean(latest.isHost),
      isSelf: latest.peerId === clientPeerId
    });
    if (latest.peerId !== clientPeerId) {
      activeIds.add(latest.peerId);
      let peer = runtime.remotePeers.get(latest.peerId);
      if (!peer) {
        peer = {
          id: latest.peerId,
          userId: latest.userId || '',
          name: String(latest.name || 'PLAYER').slice(0, 20),
          color: latest.color || '#7be098',
          areaName: String(latest.areaName || 'WORLD 1').slice(0, 48),
          x: Number.isFinite(Number(latest.x)) ? Number(latest.x) : player.x,
          y: Number.isFinite(Number(latest.y)) ? Number(latest.y) : player.y,
          targetX: Number.isFinite(Number(latest.x)) ? Number(latest.x) : player.x,
          targetY: Number.isFinite(Number(latest.y)) ? Number(latest.y) : player.y,
          facing: latest.facing < 0 ? -1 : 1,
          sitting: false,
          laying: false,
          swimming: false,
          chatText: '',
          chatUntil: 0,
          noteText: '',
          noteUntil: 0,
          lastSeen: state.uiTime
        };
        runtime.remotePeers.set(latest.peerId, peer);
      } else {
        peer.name = String(latest.name || peer.name).slice(0, 20);
        peer.color = latest.color || peer.color;
        peer.areaName = String(latest.areaName || peer.areaName).slice(0, 48);
      }
    }
  }

  for (const pid of Array.from(runtime.remotePeers.keys())) {
    if (!activeIds.has(pid)) runtime.remotePeers.delete(pid);
  }
  cloudState.roomPeers = list;
  notifyCloudUI();
}

async function trackHangoutPresence() {
  if (!hangoutChannel) return;
  try {
    await hangoutChannel.track({
      peerId: clientPeerId,
      userId: cloudState.user ? cloudState.user.id : '',
      name: cloudState.displayName || 'PLAYER',
      color: clientColor,
      areaName: getCurrentAreaKey(),
      x: Math.round(player.x * 10) / 10,
      y: Math.round(player.y * 10) / 10,
      facing: player.facing,
      isHost: Boolean(cloudState.isRoomHost),
      buildMode: (cloudState.isPublicHub || getActiveWorldKind() === 'published') ? 'view' : cloudState.roomBuildMode,
      onlineAt: Date.now()
    });
  } catch (_) {}
}

function clearWorldSyncTimers() {
  clearTimeout(worldSyncRetryTimer);
  worldSyncRetryTimer = null;
  clearTimeout(worldSyncTimeoutTimer);
  worldSyncTimeoutTimer = null;
  awaitingHostWorldSync = false;
}

export async function leaveHangoutRoom(silent = false, keepPublishedWorld = false) {
  roomTransitionSeq++;
  roomLiveAt = 0;
  knownRoomPeerIds.clear();
  clearTimeout(roomReconnectTimer);
  roomReconnectTimer = null;
  clearWorldSyncTimers();
  pendingAreaChunks.clear();

  const curWorld = getActiveWorld();
  const wasPublishedVisit = Boolean(curWorld && curWorld.isPublishedVisit);
  const wasPersonalVisit = isVisitingWorld(curWorld) && !wasPublishedVisit;
  const wasPublicHub = Boolean(cloudState.isPublicHub);

  const chToRemove = hangoutChannel;
  hangoutChannel = null;
  if (chToRemove && supabaseClient) {
    try {
      await chToRemove.untrack();
      await supabaseClient.removeChannel(chToRemove);
    } catch (_) {}
  }

  roomSentSpriteIds.clear();
  cloudState.roomCode = '';
  cloudState.instanceTopic = '';
  cloudState.instanceMode = 'private';
  cloudState.instanceHostUserId = '';
  cloudState.instanceHostName = '';
  cloudState.roomStatus = 'idle';
  cloudState.isRoomHost = false;
  cloudState.isPublicHub = false;
  cloudState.roomBuildMode = 'view';
  cloudState.roomPeers = [];
  runtime.remotePeers.clear();

  if (!keepPublishedWorld) {
    if (!wasPublishedVisit && runtime.remoteSprites) runtime.remoteSprites.clear();
    if (wasPersonalVisit) runtime.visitingWorld = null;
  }

  trackOnlineLobbyPresence();
  notifyCloudUI();

  if ((wasPersonalVisit && isVisitingWorld(state.activeWorldId)) || (!silent && wasPublicHub && isHubWorld(state.activeWorldId))) {
    const home = getHomePersonalWorld();
    if (home) {
      emitWorldEvent('world:warp-request', {
        worldId: home.id,
        toast: !silent ? 'RETURNED HOME' : undefined
      });
    }
  }
}

function applyIncomingAreaSyncPayload(payload) {
  if (!payload || !payload.peerId || payload.peerId === clientPeerId) return;
  if (!payload.layers || typeof payload.layers !== 'object') return;
  if (cloudState.isRoomHost || cloudState.isPublicHub) return;
  if (payload.targetPeerId && payload.targetPeerId !== clientPeerId) return;

  clearWorldSyncTimers();

  // Hydrate all shared sprites into ephemeral runtime.remoteSprites — protects locked creations from theft!
  if (runtime.remoteSprites) runtime.remoteSprites.clear();
  if (Array.isArray(payload.sprites)) {
    for (let i = 0; i < payload.sprites.length; i++) {
      const rawSp = payload.sprites[i];
      if (!rawSp || !rawSp.id || isBuiltinHubSpriteId(rawSp.id) || state.sprites.some(s => s && s.id === rawSp.id)) continue;
      const sp = sanitizeSprite(rawSp);
      if (sp) {
        sp._remoteLocked = !sp.allowClone;
        sp._fromRoom = true;
        runtime.remoteSprites.set(sp.id, sp);
      }
    }
  }

  const hostLabel = String(payload.name || 'FRIEND').trim().toUpperCase().slice(0, 18);
  const areaLabel = String(payload.worldLabel || payload.areaName || 'WORLD').trim().toUpperCase().slice(0, 24);
  const canonicalAreaKey = String(payload.areaKey || payload.areaName || areaLabel).trim().toUpperCase();
  const hostGrav = sanitizeWorldGravity(payload.gravityScale);

  const sanitized = sanitizeWorld({
    id: VISITING_WORLD_ID,
    name: areaLabel,
    parentWorldId: null,
    bgmSpriteId: payload.bgmSpriteId || null,
    gravityScale: hostGrav,
    spawn: payload.spawn || { x: 0, y: 0 },
    playerPos: payload.spawn ? { x: Math.round(payload.spawn.x) * TILE, y: Math.round(payload.spawn.y) * TILE } : { x: 0, y: 0 },
    layers: payload.layers,
    orient: payload.orient || { bg: {}, main: {}, fg: {} },
    wires: Array.isArray(payload.wires) ? payload.wires : [],
    joints: Array.isArray(payload.joints) ? payload.joints : [],
    scenery: payload.scenery || { layers: [] }
  }, 1);

  const prevVisiting = runtime.visitingWorld;
  const sameVisitingArea = Boolean(
    state.activeWorldId === VISITING_WORLD_ID &&
    prevVisiting &&
    !prevVisiting.isPublishedVisit &&
    prevVisiting.hostPeerId === payload.peerId &&
    prevVisiting.areaKey === canonicalAreaKey
  );

  sanitized.id = VISITING_WORLD_ID;
  sanitized.isVisiting = true;
  sanitized.isPublishedVisit = false;
  sanitized.hostPeerId = payload.peerId;
  sanitized.hostUserId = payload.hostUserId || cloudState.instanceHostUserId || '';
  sanitized.hostName = hostLabel;
  sanitized.areaKey = canonicalAreaKey;
  runtime.visitingWorld = sanitized;
  state.gravityScale = hostGrav;

  if (sameVisitingArea) {
    invalidateBgEffectIndex();
    syncRuntimeEntities(runtime.visitingWorld, true);
    updateTopUI();
    updatePhysUI();
    renderWorld(1);
    trackHangoutPresence();
    trackOnlineLobbyPresence();
    broadcastMyPosition(true);
  } else {
    emitWorldEvent('world:warp-request', {
      worldId: VISITING_WORLD_ID,
      useSpawn: true,
      forceReload: true
    });
  }
}

export async function joinInstanceRoom(rawTopic, opts = null, retryAttempt = 0) {
  if (!isBrowserOnline()) {
    return { ok: false, message: 'NO INTERNET — STILL SAVING LOCALLY' };
  }
  if (!cloudState.user) {
    return { ok: false, needsAuth: true, message: 'SIGN IN TO PLAY ONLINE' };
  }
  const topic = String(rawTopic || '').trim();
  if (topic.length < 3) {
    return { ok: false, message: 'INVALID INSTANCE' };
  }

  const o = opts || {};
  const isHubRoom = Boolean(o.isHub) || topic === HUB_INSTANCE_TOPIC || topic === HUB_ROOM_CODE;
  const mode = isHubRoom ? 'public' : (o.mode === 'public' ? 'public' : 'party');
  const asHost = Boolean(o.asHost) && !isHubRoom;
  const needsWorldSync = Boolean(o.needsWorldSync) && !asHost && !isHubRoom;

  // Already live or joining this exact topic with same host role -> no-op!
  if (
    retryAttempt === 0 &&
    hangoutChannel &&
    cloudState.instanceTopic === topic &&
    cloudState.isRoomHost === asHost &&
    (cloudState.roomStatus === 'live' || cloudState.roomStatus === 'joining')
  ) {
    cloudState.instanceMode = mode;
    trackHangoutPresence();
    trackOnlineLobbyPresence();
    return { ok: true, topic };
  }

  const mySeq = ++roomTransitionSeq;
  roomLiveAt = 0;
  knownRoomPeerIds.clear();
  clearTimeout(roomReconnectTimer);
  roomReconnectTimer = null;
  clearWorldSyncTimers();
  pendingAreaChunks.clear();

  const prevCh = hangoutChannel;
  hangoutChannel = null;
  if (prevCh && supabaseClient) {
    try {
      await prevCh.untrack();
      await supabaseClient.removeChannel(prevCh);
    } catch (_) {}
  }
  if (mySeq !== roomTransitionSeq) return { ok: false, cancelled: true };

  roomSentSpriteIds.clear();
  runtime.remotePeers.clear();
  cloudState.roomCode = topic;
  cloudState.instanceTopic = topic;
  cloudState.instanceMode = mode;
  cloudState.instanceHostUserId = asHost ? cloudState.user.id : String(o.hostUserId || '');
  cloudState.instanceHostName = asHost ? String(cloudState.displayName || 'PLAYER').toUpperCase().slice(0, 20) : String(o.hostName || '').toUpperCase().slice(0, 20);
  cloudState.roomStatus = 'joining';
  cloudState.isPublicHub = isHubRoom;
  cloudState.isRoomHost = asHost;
  cloudState.roomBuildMode = 'view';
  cloudState.roomPeers = [];
  notifyCloudUI();
  trackOnlineLobbyPresence();

  const sb = await ensureSupabaseClient();
  if (!sb || mySeq !== roomTransitionSeq) {
    if (mySeq === roomTransitionSeq) {
      cloudState.roomCode = '';
      cloudState.instanceTopic = '';
      cloudState.instanceMode = 'private';
      cloudState.roomStatus = 'error';
      notifyCloudUI();
    }
    return { ok: false, message: 'OFFLINE — CANNOT JOIN INSTANCE' };
  }

  try {
    const channelName = `spritelab:inst:${topic}`;
    const ch = sb.channel(channelName, {
      config: {
        broadcast: { self: false },
        presence: { key: clientPeerId }
      }
    });

    ch.on('presence', { event: 'sync' }, () => {
      if (mySeq !== roomTransitionSeq) return;
      refreshRoomPeerListFromPresence();
      if (roomLiveAt === 0 || (Date.now() - roomLiveAt) <= 1500) {
        for (const pid of runtime.remotePeers.keys()) knownRoomPeerIds.add(pid);
      }
    });
    ch.on('presence', { event: 'join' }, ({ newPresences }) => {
      if (mySeq !== roomTransitionSeq) return;
      refreshRoomPeerListFromPresence();
      if (Array.isArray(newPresences)) {
        const other = newPresences.find(p => p && p.peerId && p.peerId !== clientPeerId);
        if (other) {
          // Immediately send our current exact position so stationary players appear right away!
          broadcastMyPosition(true);
          if (cloudState.isRoomHost && !cloudState.isPublicHub && getActiveWorldKind() === 'personal') {
            setTimeout(() => {
              if (mySeq === roomTransitionSeq) shareActiveAreaToRoom(true, other.peerId);
            }, 180);
          }
          const isNewAfterHydrate = roomLiveAt > 0 && (Date.now() - roomLiveAt) > 1500 && !knownRoomPeerIds.has(other.peerId);
          knownRoomPeerIds.add(other.peerId);
          if (isNewAfterHydrate && cloudState.roomPeers.length <= 16) {
            showToast(`${String(other.name || 'PLAYER').toUpperCase().slice(0, 20)} JOINED`);
          }
        }
      }
    });
    ch.on('presence', { event: 'leave' }, ({ leftPresences }) => {
      if (mySeq !== roomTransitionSeq) return;
      refreshRoomPeerListFromPresence();
      if (Array.isArray(leftPresences) && roomLiveAt > 0 && (Date.now() - roomLiveAt) > 1500) {
        for (let i = 0; i < leftPresences.length; i++) {
          const left = leftPresences[i];
          if (!left || !left.peerId || left.peerId === clientPeerId) continue;
          if (!knownRoomPeerIds.has(left.peerId)) continue;
          const leftId = left.peerId;
          const leftName = String(left.name || 'PLAYER').toUpperCase().slice(0, 20);
          setTimeout(() => {
            if (mySeq !== roomTransitionSeq) return;
            if (runtime.remotePeers.has(leftId)) return; // Re-tracked presence, not a real leave
            knownRoomPeerIds.delete(leftId);
            if (cloudState.roomPeers.length <= 16) {
              showToast(`${leftName} LEFT`);
            }
          }, 350);
        }
      }
    });

    ch.on('broadcast', { event: 'move' }, ({ payload }) => {
      if (mySeq !== roomTransitionSeq || !payload || !payload.peerId || payload.peerId === clientPeerId) return;
      let peer = runtime.remotePeers.get(payload.peerId);
      if (!peer) {
        peer = {
          id: payload.peerId,
          userId: payload.userId || '',
          name: String(payload.name || 'PLAYER').slice(0, 20),
          color: payload.color || '#7be098',
          areaName: String(payload.areaName || 'WORLD 1').slice(0, 48),
          x: Number(payload.x) || 0,
          y: Number(payload.y) || 0,
          targetX: Number(payload.x) || 0,
          targetY: Number(payload.y) || 0,
          facing: payload.facing < 0 ? -1 : 1,
          sitting: Boolean(payload.sitting),
          laying: Boolean(payload.laying),
          swimming: Boolean(payload.swimming),
          chatText: '',
          chatUntil: 0,
          noteText: '',
          noteUntil: 0,
          lastSeen: state.uiTime
        };
        runtime.remotePeers.set(payload.peerId, peer);
      } else {
        peer.name = String(payload.name || peer.name).slice(0, 20);
        peer.areaName = String(payload.areaName || peer.areaName).slice(0, 48);
        peer.targetX = Number(payload.x) || 0;
        peer.targetY = Number(payload.y) || 0;
        if (Math.hypot(peer.targetX - peer.x, peer.targetY - peer.y) > TILE * 12) {
          peer.x = peer.targetX;
          peer.y = peer.targetY;
        }
        peer.facing = payload.facing < 0 ? -1 : 1;
        peer.sitting = Boolean(payload.sitting);
        peer.laying = Boolean(payload.laying);
        peer.swimming = Boolean(payload.swimming);
        peer.lastSeen = state.uiTime;
      }
    });

    ch.on('broadcast', { event: 'chat' }, ({ payload }) => {
      if (mySeq !== roomTransitionSeq || !payload || !payload.peerId || payload.peerId === clientPeerId) return;
      const peer = runtime.remotePeers.get(payload.peerId);
      const txt = String(payload.text || '').trim().slice(0, 96);
      if (peer && txt) {
        peer.chatText = txt;
        peer.chatUntil = state.uiTime + 5.5;
        SFX.playButton('soft');
      }
    });

    ch.on('broadcast', { event: 'note' }, ({ payload }) => {
      if (mySeq !== roomTransitionSeq || !payload || !payload.peerId || payload.peerId === clientPeerId) return;
      const peer = runtime.remotePeers.get(payload.peerId);
      if (peer) {
        peer.noteText = String(payload.note || '♪').slice(0, 6);
        peer.noteUntil = state.uiTime + 1.4;
      }
      if (Number.isFinite(payload.midi) && payload.areaName === getCurrentAreaKey()) {
        SFX.playInstrumentNote(payload.voice || 'FELT_PIANO', payload.midi, { volume: 0.6, sustain: 0.45 });
      }
    });

    ch.on('broadcast', { event: 'room_policy' }, ({ payload }) => {
      if (mySeq !== roomTransitionSeq || !payload || cloudState.isPublicHub || getActiveWorldKind() === 'published') return;
      if (payload.buildMode === 'view' || payload.buildMode === 'build') {
        const changed = cloudState.roomBuildMode !== payload.buildMode;
        cloudState.roomBuildMode = payload.buildMode;
        notifyCloudUI();
        if (changed) {
          showToast(payload.buildMode === 'build' ? 'HOST ALLOWED CO-OP BUILDING' : 'HOST SET WORLD TO VIEW ONLY');
        }
      }
    });

    ch.on('broadcast', { event: 'world_rules' }, ({ payload }) => {
      if (mySeq !== roomTransitionSeq || !payload || cloudState.isRoomHost || cloudState.isPublicHub) return;
      const w = getActiveWorld();
      if (!w || !isVisitingWorld(w) || w.isPublishedVisit) return;
      if (payload.gravityScale !== undefined) {
        const g = sanitizeWorldGravity(payload.gravityScale);
        const changed = Math.abs(sanitizeWorldGravity(w.gravityScale) - g) > 0.001;
        w.gravityScale = g;
        state.gravityScale = g;
        updatePhysUI();
        if (changed) showToast(`WORLD GRAVITY: ${formatGravityLabel(g)}`);
      }
    });

    ch.on('broadcast', { event: 'request_world_sync' }, ({ payload }) => {
      if (mySeq !== roomTransitionSeq || !payload || !payload.fromPeerId || payload.fromPeerId === clientPeerId) return;
      if (cloudState.isRoomHost && !cloudState.isPublicHub && getActiveWorldKind() === 'personal') {
        shareActiveAreaToRoom(true, payload.fromPeerId);
      }
    });

    ch.on('broadcast', { event: 'tile' }, ({ payload }) => {
      if (mySeq !== roomTransitionSeq || !payload || !payload.peerId || payload.peerId === clientPeerId) return;
      const world = getActiveWorld();
      if (!world || isHubWorld(world) || cloudState.isPublicHub || world.isPublishedVisit) return;
      if (cloudState.isRoomHost) {
        if (cloudState.roomBuildMode !== 'build') return;
        if (payload.areaName !== getCurrentAreaKey()) return;
      } else {
        if (!isVisitingWorld(world)) return;
      }
      const tx = Math.round(Number(payload.tx));
      const ty = Math.round(Number(payload.ty));
      if (!Number.isFinite(tx) || !Number.isFinite(ty)) return;

      isApplyingRemoteTile = true;
      try {
        if (payload.action === 'place' && payload.spriteId) {
          if (payload.spriteId !== STARTER_TILE_ID && !isBuiltinHubSpriteId(payload.spriteId) && !getSpriteById(payload.spriteId) && payload.spriteData) {
            const hydrated = sanitizeSprite(payload.spriteData);
            if (hydrated) {
              hydrated._remoteLocked = !hydrated.allowClone;
              hydrated._fromRoom = true;
              runtime.remoteSprites.set(hydrated.id, hydrated);
            }
          }
          if (payload.spriteId === STARTER_TILE_ID || getSpriteById(payload.spriteId)) {
            placeTileAt(tx, ty, payload.spriteId, true, Number(payload.orient) || 0, true);
            if (!isVisitingWorld(world)) scheduleWorldAutoSave(false);
          }
        } else if (payload.action === 'erase') {
          eraseTileAt(tx, ty, true, true);
          if (!isVisitingWorld(world)) scheduleWorldAutoSave(false);
        }
      } finally {
        isApplyingRemoteTile = false;
      }
    });

    ch.on('broadcast', { event: 'area_sync' }, ({ payload }) => {
      if (mySeq !== roomTransitionSeq) return;
      applyIncomingAreaSyncPayload(payload);
    });

    ch.on('broadcast', { event: 'area_sync_chunk' }, ({ payload }) => {
      if (mySeq !== roomTransitionSeq || !payload || !payload.transferId || !payload.part) return;
      if (payload.peerId === clientPeerId || cloudState.isRoomHost || cloudState.isPublicHub) return;
      if (payload.targetPeerId && payload.targetPeerId !== clientPeerId) return;
      const total = Math.max(1, Math.min(32, Math.round(Number(payload.total) || 1)));
      const idx = Math.round(Number(payload.idx));
      if (!Number.isFinite(idx) || idx < 0 || idx >= total) return;

      let bucket = pendingAreaChunks.get(payload.transferId);
      if (!bucket) {
        bucket = { total, parts: new Array(total), received: 0, ts: Date.now() };
        pendingAreaChunks.set(payload.transferId, bucket);
      }
      if (bucket.parts[idx] === undefined) {
        bucket.parts[idx] = String(payload.part);
        bucket.received++;
      }
      if (bucket.received >= bucket.total) {
        pendingAreaChunks.delete(payload.transferId);
        try {
          const parsed = JSON.parse(bucket.parts.join(''));
          applyIncomingAreaSyncPayload(parsed);
        } catch (_) {}
      }
    });

    hangoutChannel = ch;
    ch.subscribe(async status => {
      if (mySeq !== roomTransitionSeq) return;
      if (status === 'SUBSCRIBED') {
        cloudState.roomStatus = 'live';
        roomLiveAt = Date.now();
        await trackHangoutPresence();
        for (const pid of runtime.remotePeers.keys()) knownRoomPeerIds.add(pid);
        trackOnlineLobbyPresence();
        broadcastMyPosition(true);
        // Second quick position ping catches peers whose presence sync completes right after subscribe
        setTimeout(() => {
          if (mySeq === roomTransitionSeq && cloudState.roomStatus === 'live') {
            broadcastMyPosition(true);
          }
        }, 380);
        if (needsWorldSync) {
          awaitingHostWorldSync = true;
          const sendReq = () => {
            if (!hangoutChannel || mySeq !== roomTransitionSeq || !awaitingHostWorldSync) return;
            hangoutChannel.send({
              type: 'broadcast',
              event: 'request_world_sync',
              payload: { fromPeerId: clientPeerId }
            });
          };
          sendReq();
          worldSyncRetryTimer = setTimeout(sendReq, 1200);
          worldSyncTimeoutTimer = setTimeout(() => {
            if (mySeq === roomTransitionSeq && awaitingHostWorldSync) {
              clearWorldSyncTimers();
              showToast('HOST IS NO LONGER IN THAT WORLD');
              leaveHangoutRoom(true);
            }
          }, 5500);
        }
        notifyCloudUI();
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        cloudState.roomStatus = 'error';
        hangoutChannel = null;
        try { await sb.removeChannel(ch); } catch (_) {}
        notifyCloudUI();
        if (mySeq === roomTransitionSeq && isBrowserOnline() && cloudState.user && retryAttempt < 4) {
          const delay = Math.min(6000, 1200 * Math.pow(2, retryAttempt));
          roomReconnectTimer = setTimeout(() => {
            if (mySeq === roomTransitionSeq && isBrowserOnline() && cloudState.user) {
              joinInstanceRoom(topic, o, retryAttempt + 1);
            }
          }, delay);
        }
      }
    });

    return { ok: true, topic };
  } catch (_) {
    if (mySeq === roomTransitionSeq) {
      cloudState.roomCode = '';
      cloudState.instanceTopic = '';
      cloudState.instanceMode = 'private';
      cloudState.roomStatus = 'error';
      notifyCloudUI();
    }
    return { ok: false, message: 'COULD NOT JOIN INSTANCE' };
  }
}

export async function setInstanceMode(nextMode) {
  if (!isBrowserOnline()) return { ok: false, message: 'NO INTERNET' };
  if (!cloudState.user) return { ok: false, needsAuth: true, message: 'SIGN IN TO CHANGE INSTANCE' };
  const clean = (nextMode === 'public' || nextMode === 'party') ? nextMode : 'private';
  const world = getActiveWorld();
  if (!world) return { ok: false, message: 'NO ACTIVE WORLD' };

  if (isHubWorld(world)) {
    return joinInstanceRoom(HUB_INSTANCE_TOPIC, { mode: 'public', asHost: false, isHub: true });
  }

  // Visiting a Published World: switch freely between PRIVATE (solo), PARTY (invite-only), or PUBLIC (shared)
  if (isVisitingWorld(world) && world.isPublishedVisit && world.publishedId) {
    world.preferredInstanceMode = clean;
    if (clean === 'private') {
      world.preferredInstanceTopic = '';
      await leaveHangoutRoom(true, true);
      return { ok: true, mode: 'private' };
    }
    if (clean === 'party') {
      const partyTopic = (cloudState.instanceMode === 'party' && cloudState.instanceTopic && cloudState.instanceTopic.startsWith('party:'))
        ? cloudState.instanceTopic
        : `party:${generateInstanceToken()}`;
      world.preferredInstanceTopic = partyTopic;
      return joinInstanceRoom(partyTopic, { mode: 'party', asHost: true, isHub: false });
    }
    const pubTopic = `pub:${world.publishedId}`;
    world.preferredInstanceTopic = pubTopic;
    return joinInstanceRoom(pubTopic, { mode: 'public', asHost: false, isHub: false });
  }

  // Guest inside someone else's personal world: can only leave back home
  if (isVisitingWorld(world)) {
    if (clean === 'private') {
      await leaveHangoutRoom(false);
      return { ok: true, mode: 'private' };
    }
    return { ok: false, message: 'ONLY THE HOST CAN CHANGE THIS INSTANCE' };
  }

  // Owned Personal World: PRIVATE (solo) | PARTY (invite-only) | PUBLIC (open to anyone online)
  if (clean === 'private') {
    await leaveHangoutRoom(true);
    return { ok: true, mode: 'private' };
  }
  if (clean === 'party') {
    const partyTopic = (cloudState.instanceMode === 'party' && cloudState.isRoomHost && cloudState.instanceTopic.startsWith('party:'))
      ? cloudState.instanceTopic
      : `party:${generateInstanceToken()}`;
    return joinInstanceRoom(partyTopic, { mode: 'party', asHost: true, isHub: false });
  }
  const pubPersonalTopic = `user:${cloudState.user.id}:${world.id}`;
  return joinInstanceRoom(pubPersonalTopic, { mode: 'public', asHost: true, isHub: false });
}

export async function joinPublicHubRoom() {
  if (!isBrowserOnline()) {
    return { ok: false, message: 'NO INTERNET — HUB NEEDS CONNECTION' };
  }
  if (!cloudState.user) {
    return { ok: false, needsAuth: true, message: 'SIGN IN TO ENTER SPRITELAB HUB' };
  }
  if (isHubWorld(state.activeWorldId)) {
    if (cloudState.isPublicHub && (cloudState.roomStatus === 'live' || cloudState.roomStatus === 'joining')) {
      return { ok: true, topic: HUB_INSTANCE_TOPIC };
    }
    return joinInstanceRoom(HUB_INSTANCE_TOPIC, { mode: 'public', asHost: false, isHub: true });
  }
  emitWorldEvent('world:warp-request', { worldId: HUB_WORLD_ID, useSpawn: true });
  return { ok: true, topic: HUB_INSTANCE_TOPIC };
}

export function setRoomBuildMode(mode) {
  if (!cloudState.isRoomHost || cloudState.isPublicHub || getActiveWorldKind() !== 'personal') return false;
  const next = mode === 'build' ? 'build' : 'view';
  if (cloudState.roomBuildMode === next) return true;
  cloudState.roomBuildMode = next;
  if (hangoutChannel && cloudState.roomStatus === 'live') {
    trackHangoutPresence();
    hangoutChannel.send({
      type: 'broadcast',
      event: 'room_policy',
      payload: { hostPeerId: clientPeerId, buildMode: next }
    });
  }
  notifyCloudUI();
  showToast(next === 'build' ? 'VISITORS CAN BUILD' : 'VISITORS: VIEW ONLY');
  return true;
}

export function shareActiveAreaToRoom(silent = false, targetPeerId = '') {
  if (!isBrowserOnline() || !hangoutChannel || cloudState.roomStatus !== 'live') {
    return { ok: false, message: 'NOT IN AN ACTIVE INSTANCE' };
  }
  const world = getActiveWorld();
  if (!world) return { ok: false, message: 'NO ACTIVE WORLD' };
  if (isHubWorld(world) || cloudState.isPublicHub || world.isPublishedVisit) {
    return { ok: false, message: 'WORLD ALREADY SYNCED' };
  }
  if (isVisitingWorld(world) || !cloudState.isRoomHost) {
    return { ok: false, message: 'ONLY THE HOST CAN SHARE MAP' };
  }

  const usedIds = new Set();
  for (const layerName of ['bg', 'main', 'fg']) {
    const m = (world.layers && world.layers[layerName]) || {};
    for (const k in m) {
      const id = m[k];
      if (id && id !== STARTER_TILE_ID) usedIds.add(id);
    }
  }
  if (world.bgmSpriteId) usedIds.add(world.bgmSpriteId);

  const bundledSprites = [];
  let bytesBudget = 420000;
  for (const id of usedIds) {
    if (bundledSprites.length >= 64) break;
    const sp = getSpriteById(id);
    if (!sp || isBuiltinHubSpriteId(id)) continue;
    const ser = serializeSprite(sp);
    if (!ser.creatorId) ser.creatorId = getCurrentCreatorId();
    if (!ser.creatorName) ser.creatorName = cloudState.displayName || 'PLAYER';
    const est = JSON.stringify(ser).length;
    if (est <= bytesBudget) {
      bundledSprites.push(ser);
      bytesBudget -= est;
      roomSentSpriteIds.add(id);
    }
  }

  const totalTiles =
    Object.keys((world.layers && world.layers.bg) || {}).length +
    Object.keys((world.layers && world.layers.main) || {}).length +
    Object.keys((world.layers && world.layers.fg) || {}).length;

  const fullPayload = {
    peerId: clientPeerId,
    hostUserId: cloudState.user ? cloudState.user.id : '',
    targetPeerId: targetPeerId || '',
    name: cloudState.displayName || 'PLAYER',
    worldLabel: String(world.name || 'WORLD').toUpperCase().slice(0, 24),
    areaKey: getCurrentAreaKey(),
    areaName: getCurrentAreaKey(),
    gravityScale: sanitizeWorldGravity(world.gravityScale),
    bgmSpriteId: world.bgmSpriteId || null,
    layers: world.layers,
    orient: world.orient,
    wires: world.wires || [],
    joints: world.joints || [],
    scenery: world.scenery || { layers: [] },
    spawn: world.spawn || { x: 0, y: 0 },
    sprites: bundledSprites
  };

  const encoded = JSON.stringify(fullPayload);
  if (encoded.length <= SYNC_CHUNK_SIZE) {
    hangoutChannel.send({
      type: 'broadcast',
      event: 'area_sync',
      payload: fullPayload
    });
  } else {
    const transferId = 'tr_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
    const total = Math.ceil(encoded.length / SYNC_CHUNK_SIZE);
    const chRef = hangoutChannel;
    for (let idx = 0; idx < total; idx++) {
      const part = encoded.slice(idx * SYNC_CHUNK_SIZE, (idx + 1) * SYNC_CHUNK_SIZE);
      setTimeout(() => {
        if (!chRef || hangoutChannel !== chRef) return;
        chRef.send({
          type: 'broadcast',
          event: 'area_sync_chunk',
          payload: {
            transferId,
            peerId: clientPeerId,
            targetPeerId: targetPeerId || '',
            idx,
            total,
            part
          }
        });
      }, idx * 24);
    }
  }
  if (!silent) SFX.playButton('soft');
  return { ok: true, totalTiles };
}

function broadcastMyPosition(force = false) {
  if (!hangoutChannel || cloudState.roomStatus !== 'live') return;
  const now = performance.now();
  if (!force && (now - lastBroadcastPosAt) < 70) return;

  const px = Math.round(player.x * 10) / 10;
  const py = Math.round(player.y * 10) / 10;
  const areaName = getCurrentAreaKey();
  const sig = `${px}|${py}|${player.facing}|${player.sitting ? 1 : 0}|${player.laying ? 1 : 0}|${player.swimming ? 1 : 0}|${areaName}`;
  if (!force && sig === lastBroadcastPayload && (now - lastBroadcastPosAt) < 1600) return;

  lastBroadcastPosAt = now;
  lastBroadcastPayload = sig;
  hangoutChannel.send({
    type: 'broadcast',
    event: 'move',
    payload: {
      peerId: clientPeerId,
      userId: cloudState.user ? cloudState.user.id : '',
      name: cloudState.displayName || 'PLAYER',
      color: clientColor,
      areaName,
      x: px,
      y: py,
      facing: player.facing,
      sitting: Boolean(player.sitting),
      laying: Boolean(player.laying),
      swimming: Boolean(player.swimming)
    }
  });
}

export function tickCloudHangout(dt) {
  const nowMs = Date.now();
  if (nowMs - lastInvitePruneAt >= 1000) {
    lastInvitePruneAt = nowMs;
    pruneExpiredInvites();
  }
  if (!hangoutChannel || cloudState.roomStatus !== 'live') return;
  broadcastMyPosition(false);
  const lerp = Math.min(1, dt * 14);
  for (const peer of runtime.remotePeers.values()) {
    peer.x += (peer.targetX - peer.x) * lerp;
    peer.y += (peer.targetY - peer.y) * lerp;
  }
}

export function initCloudSync() {
  onWorldEvent('storage:sprites-saved', () => {
    clearPendingDeletes('sprites', state.sprites.map(s => s && s.id).filter(Boolean));
    if (isApplyingCloud || !cloudState.user) return;
    dirtySprites = true;
    scheduleBackgroundPush();
  });
  onWorldEvent('storage:worlds-saved', () => {
    clearPendingDeletes('worlds', state.worlds.map(w => w && w.id).filter(Boolean));
    if (isApplyingCloud || !cloudState.user) return;
    dirtyWorlds = true;
    scheduleBackgroundPush();
  });
  onWorldEvent('storage:prefs-saved', () => {
    if (isApplyingCloud || !cloudState.user) return;
    dirtyPrefs = true;
    scheduleBackgroundPush();
  });
  onWorldEvent('storage:sprite-deleted', payload => {
    if (payload && payload.spriteId) deleteSpritesInCloud([payload.spriteId]);
  });
  onWorldEvent('storage:world-deleted', payload => {
    if (payload && Array.isArray(payload.worldIds)) deleteWorldsInCloud(payload.worldIds);
  });

  onWorldEvent('world:rules-changed', payload => {
    if (!hangoutChannel || cloudState.roomStatus !== 'live' || !cloudState.isRoomHost || cloudState.isPublicHub) return;
    if (!payload || payload.gravityScale === undefined) return;
    hangoutChannel.send({
      type: 'broadcast',
      event: 'world_rules',
      payload: {
        hostPeerId: clientPeerId,
        gravityScale: sanitizeWorldGravity(payload.gravityScale)
      }
    });
  });

  onWorldEvent('player:say', payload => {
    if (!hangoutChannel || cloudState.roomStatus !== 'live' || !payload || !payload.text) return;
    hangoutChannel.send({
      type: 'broadcast',
      event: 'chat',
      payload: {
        peerId: clientPeerId,
        name: cloudState.displayName || 'PLAYER',
        areaName: getCurrentAreaKey(),
        text: String(payload.text).slice(0, 96)
      }
    });
  });

  onWorldEvent('player:play-note', payload => {
    if (!hangoutChannel || cloudState.roomStatus !== 'live' || !payload) return;
    const recent = Array.isArray(payload.recentNotes) ? payload.recentNotes : [];
    const last = recent[recent.length - 1];
    if (!last) return;
    hangoutChannel.send({
      type: 'broadcast',
      event: 'note',
      payload: {
        peerId: clientPeerId,
        areaName: getCurrentAreaKey(),
        note: last.note || '♪',
        midi: last.midi,
        voice: payload.voice || 'PIANO'
      }
    });
  });

  onWorldEvent('world:changed', payload => {
    const nextId = (payload && payload.worldId) || state.activeWorldId;
    if (isHubWorld(nextId)) {
      if (isBrowserOnline() && cloudState.user) {
        if (!(cloudState.isPublicHub && (cloudState.roomStatus === 'live' || cloudState.roomStatus === 'joining'))) {
          joinInstanceRoom(HUB_INSTANCE_TOPIC, { mode: 'public', asHost: false, isHub: true });
          return;
        }
      }
    } else if (isVisitingWorld(nextId)) {
      const vw = runtime.visitingWorld;
      if (vw && vw.isPublishedVisit && vw.publishedId) {
        const prefMode = vw.preferredInstanceMode || 'public';
        if (prefMode === 'private') {
          if (hangoutChannel || cloudState.roomStatus !== 'idle') {
            leaveHangoutRoom(true, true);
            return;
          }
        } else {
          const wantTopic = prefMode === 'party' && vw.preferredInstanceTopic
            ? vw.preferredInstanceTopic
            : `pub:${vw.publishedId}`;
          if (isBrowserOnline() && cloudState.user && cloudState.instanceTopic !== wantTopic) {
            joinInstanceRoom(wantTopic, {
              mode: prefMode,
              asHost: Boolean(vw.preferredAsHost),
              isHub: false
            });
            return;
          }
        }
      }
    } else {
      // Returned to one of our own personal worlds
      if (runtime.visitingWorld) {
        runtime.visitingWorld = null;
      }
      const inNonPersonalRoom =
        cloudState.isPublicHub ||
        cloudState.instanceTopic.startsWith('pub:') ||
        (!cloudState.isRoomHost && (cloudState.roomStatus === 'live' || cloudState.roomStatus === 'joining'));
      if (inNonPersonalRoom) {
        leaveHangoutRoom(true);
        return;
      }
      // If hosting a live Party or Public personal instance and switching subareas/worlds, keep guests synced!
      if (cloudState.isRoomHost && cloudState.roomStatus === 'live') {
        if (cloudState.instanceMode === 'public' && cloudState.user) {
          const nextPubTopic = `user:${cloudState.user.id}:${nextId}`;
          if (cloudState.instanceTopic !== nextPubTopic) {
            joinInstanceRoom(nextPubTopic, { mode: 'public', asHost: true, isHub: false });
            return;
          }
        }
        trackHangoutPresence();
        trackOnlineLobbyPresence();
        broadcastMyPosition(true);
        shareActiveAreaToRoom(true);
        return;
      }
    }
    if (hangoutChannel && cloudState.roomStatus === 'live') {
      trackHangoutPresence();
      broadcastMyPosition(true);
    }
    trackOnlineLobbyPresence();
  });

  onWorldEvent('world:tile-changed', payload => {
    if (isApplyingRemoteTile || !hangoutChannel || cloudState.roomStatus !== 'live' || !payload) return;
    const world = getActiveWorld();
    if (!world || cloudState.isPublicHub || isHubWorld(world) || world.isPublishedVisit) return;
    if (cloudState.isRoomHost) {
      if (isVisitingWorld(world)) return;
    } else {
      if (!isVisitingWorld(world) || cloudState.roomBuildMode !== 'build') return;
    }
    let spriteData;
    if (payload.action === 'place' && payload.spriteId && payload.spriteId !== STARTER_TILE_ID && !isBuiltinHubSpriteId(payload.spriteId) && !roomSentSpriteIds.has(payload.spriteId)) {
      const sp = getSpriteById(payload.spriteId);
      if (sp) {
        const ser = serializeSprite(sp);
        if (!ser.creatorId) ser.creatorId = getCurrentCreatorId();
        if (!ser.creatorName) ser.creatorName = cloudState.displayName || 'PLAYER';
        if (JSON.stringify(ser).length < 64000) {
          spriteData = ser;
          roomSentSpriteIds.add(payload.spriteId);
        }
      }
    }
    hangoutChannel.send({
      type: 'broadcast',
      event: 'tile',
      payload: {
        peerId: clientPeerId,
        name: cloudState.displayName || 'PLAYER',
        areaName: getCurrentAreaKey(),
        action: payload.action,
        tx: payload.tx,
        ty: payload.ty,
        spriteId: payload.spriteId || null,
        orient: payload.orient || 0,
        spriteData
      }
    });
  });

  window.addEventListener('online', () => {
    cloudState.isOnline = true;
    if (cloudState.user) {
      syncCloudNow({ silent: true });
      connectOnlineLobby();
    } else {
      setCloudStatus('local', 'SAVED LOCALLY');
    }
    if (isHubWorld(state.activeWorldId) && cloudState.user && !hangoutChannel) {
      joinInstanceRoom(HUB_INSTANCE_TOPIC, { mode: 'public', asHost: false, isHub: true });
    }
    updateTopUI();
    renderWorldsModal();
  });

  window.addEventListener('offline', async () => {
    cloudState.isOnline = false;
    const wasOnlineSpace = Boolean(hangoutChannel) || isVisitingWorld(state.activeWorldId) || isHubWorld(state.activeWorldId);
    await disconnectOnlineLobby();
    if (wasOnlineSpace) {
      await leaveHangoutRoom(true);
      if (isHubWorld(state.activeWorldId) || isVisitingWorld(state.activeWorldId)) {
        const home = getHomePersonalWorld();
        if (home) {
          emitWorldEvent('world:warp-request', {
            worldId: home.id,
            toast: 'NO INTERNET — RETURNED TO YOUR WORLD'
          });
        }
      } else {
        showToast('NO INTERNET — SAVING LOCALLY');
      }
    }
    setCloudStatus('offline', 'NO INTERNET · SAVING LOCALLY');
    updateTopUI();
    renderWorldsModal();
  });

  // Handle Supabase Auth email confirmation / magic-link / error redirect callbacks on load!
  const urlAuth = parseAuthCallbackFromUrl();
  if (urlAuth && urlAuth.kind === 'error') {
    cleanAuthUrlParams();
    const isExpired = String(urlAuth.code || '').toLowerCase() === 'otp_expired' ||
      String(urlAuth.description || '').toLowerCase().includes('expired');
    const msg = isExpired
      ? 'CONFIRM LINK EXPIRED — SIGN IN OR RESEND'
      : String(urlAuth.description || urlAuth.error || 'AUTH LINK ERROR').toUpperCase().slice(0, 72);
    setCloudStatus('error', msg);
    setTimeout(() => showToast(msg), 350);
  }

  // Warm up Supabase automatically if online AND (user previously signed in OR just returned from an email confirmation link)
  let hasStoredAuth = false;
  try {
    hasStoredAuth = Boolean(localStorage.getItem('spritelab_supabase_auth_v1'));
  } catch (_) {}
  if (isBrowserOnline() && (hasStoredAuth || (urlAuth && urlAuth.kind === 'callback'))) {
    if (urlAuth && urlAuth.kind === 'callback') {
      pendingUrlAuthCallback = true;
      setCloudStatus('connecting', 'CONFIRMING EMAIL...');
      ensureSupabaseClient();
    } else {
      setTimeout(() => { ensureSupabaseClient(); }, 350);
    }
  }
  if (isHubWorld(state.activeWorldId) && (!isBrowserOnline() || !hasStoredAuth)) {
    const home = getHomePersonalWorld();
    if (home) {
      state.activeWorldId = home.id;
      loadWorldPlayerPos(home);
      updateTopUI();
    }
  }
}
