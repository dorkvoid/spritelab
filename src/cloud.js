import { SFX } from './audio.js';
import { STARTER_TILE_ID, TILE, WEARABLE_SLOTS } from './constants.js';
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
import { updateTopUI } from './ui/topbar.js';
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
let lastBroadcastPosAt = 0;
let lastBroadcastPayload = '';
const roomSentSpriteIds = new Set();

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
  roomCode: '',
  roomStatus: 'idle', // 'idle' | 'joining' | 'live' | 'error'
  isRoomHost: false,
  isPublicHub: false,
  roomBuildMode: 'view', // 'view' | 'build' (Hub is always 'view')
  roomPeers: [] // [{ id, name, color, areaName }]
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
          }
        } else {
          cloudState.lastSyncedAt = 0;
          setCloudStatus('local', 'SAVED LOCALLY');
        }
        notifyCloudUI();
      });

      const { data } = await supabaseClient.auth.getSession();
      if (data && data.session && data.session.user) {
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
        if (isBrowserOnline() && isHubWorld(state.activeWorldId) && !hangoutChannel) {
          joinHangoutRoom(HUB_ROOM_CODE, { asHost: false, silentToast: true });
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
  if (!cloudState.onlineMode) return false;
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
    setIntegrityIdentity(data.user ? data.user.id : '', cloudState.displayName);
    await syncCloudNow({ silent: false });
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
      setIntegrityIdentity(data.user.id, cloudState.displayName);
      await syncCloudNow({ silent: false });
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
  const sb = await ensureSupabaseClient();
  if (sb) {
    try { await sb.auth.signOut(); } catch (_) {}
  }
  cloudState.user = null;
  cloudState.lastSyncedAt = 0;
  setIntegrityIdentity('', cloudState.displayName);
  setCloudStatus('local', 'SAVED LOCALLY');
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
  notifyCloudUI();
  return true;
}

/* =========================================================================
   REALTIME LIVE HANGOUTS (PRESENCE + AVATAR POS + CHAT + LIVE MUSIC NOTES)
   ========================================================================= */
function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function normalizeRoomCode(raw) {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
}

function getCurrentAreaTag() {
  const w = getActiveWorld();
  return w ? getWorldDisplayName(w) : 'WORLD 1';
}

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
    if (latest.isHost && !cloudState.isRoomHost && !cloudState.isPublicHub && (latest.buildMode === 'view' || latest.buildMode === 'build')) {
      cloudState.roomBuildMode = latest.buildMode;
    }
    list.push({
      id: latest.peerId,
      name: String(latest.name || 'PLAYER').slice(0, 20),
      color: latest.color || '#7be098',
      areaName: String(latest.areaName || 'WORLD 1').slice(0, 32),
      isHost: Boolean(latest.isHost),
      isSelf: latest.peerId === clientPeerId
    });
    if (latest.peerId !== clientPeerId) {
      activeIds.add(latest.peerId);
      let peer = runtime.remotePeers.get(latest.peerId);
      if (!peer) {
        peer = {
          id: latest.peerId,
          name: String(latest.name || 'PLAYER').slice(0, 20),
          color: latest.color || '#7be098',
          areaName: String(latest.areaName || 'WORLD 1').slice(0, 32),
          x: player.x,
          y: player.y,
          targetX: player.x,
          targetY: player.y,
          facing: 1,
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
        peer.areaName = String(latest.areaName || peer.areaName).slice(0, 32);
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
      name: cloudState.displayName || 'PLAYER',
      color: clientColor,
      areaName: getCurrentAreaTag(),
      isHost: Boolean(cloudState.isRoomHost),
      buildMode: cloudState.isPublicHub ? 'view' : cloudState.roomBuildMode,
      onlineAt: Date.now()
    });
  } catch (_) {}
}

export async function leaveHangoutRoom(silent = false) {
  const wasVisiting = isVisitingWorld(state.activeWorldId) || Boolean(runtime.visitingWorld);
  const wasPublicHub = Boolean(cloudState.isPublicHub);
  if (hangoutChannel && supabaseClient) {
    try {
      await hangoutChannel.untrack();
      await supabaseClient.removeChannel(hangoutChannel);
    } catch (_) {}
  }
  hangoutChannel = null;
  roomSentSpriteIds.clear();
  cloudState.roomCode = '';
  cloudState.roomStatus = 'idle';
  cloudState.isRoomHost = false;
  cloudState.isPublicHub = false;
  cloudState.roomBuildMode = 'view';
  cloudState.roomPeers = [];
  runtime.remotePeers.clear();
  if (runtime.remoteSprites) runtime.remoteSprites.clear();
  runtime.visitingWorld = null;
  notifyCloudUI();
  if ((wasVisiting && isVisitingWorld(state.activeWorldId)) || (!silent && wasPublicHub && isHubWorld(state.activeWorldId))) {
    const home = getHomePersonalWorld();
    if (home) {
      emitWorldEvent('world:warp-request', {
        worldId: home.id
      });
    }
  }
}

export async function joinHangoutRoom(rawCode, opts = null) {
  if (!isBrowserOnline()) {
    return { ok: false, message: 'NO INTERNET — STILL SAVING LOCALLY' };
  }
  if (!cloudState.user) {
    return { ok: false, needsAuth: true, message: 'SIGN IN TO PLAY ONLINE' };
  }
  const code = normalizeRoomCode(rawCode);
  if (code.length < 3) {
    return { ok: false, message: 'ROOM CODE NEEDS 3+ CHARS' };
  }
  await leaveHangoutRoom(true);
  const isHubRoom = code === HUB_ROOM_CODE;
  cloudState.roomCode = code;
  cloudState.roomStatus = 'joining';
  cloudState.isPublicHub = isHubRoom;
  cloudState.isRoomHost = Boolean(opts && opts.asHost) && !isHubRoom;
  cloudState.roomBuildMode = 'view';
  notifyCloudUI();

  const sb = await ensureSupabaseClient();
  if (!sb) {
    cloudState.roomCode = '';
    cloudState.roomStatus = 'error';
    notifyCloudUI();
    return { ok: false, message: 'OFFLINE — CANNOT JOIN ROOM' };
  }

  try {
    const ch = sb.channel(`spritelab:hangout:${code}`, {
      config: {
        broadcast: { self: false },
        presence: { key: clientPeerId }
      }
    });

    ch.on('presence', { event: 'sync' }, () => refreshRoomPeerListFromPresence());
    ch.on('presence', { event: 'join' }, ({ newPresences }) => {
      refreshRoomPeerListFromPresence();
      if (Array.isArray(newPresences)) {
        const other = newPresences.find(p => p && p.peerId && p.peerId !== clientPeerId);
        if (other) {
          showToast(`${String(other.name || 'FRIEND').toUpperCase()} JOINED ROOM`);
          // Auto-share host's current map snapshot so visitors smoothly enter an ephemeral copy!
          if (cloudState.isRoomHost && !cloudState.isPublicHub) {
            setTimeout(() => shareActiveAreaToRoom(true), 250);
          }
        }
      }
    });
    ch.on('presence', { event: 'leave' }, () => refreshRoomPeerListFromPresence());

    ch.on('broadcast', { event: 'move' }, ({ payload }) => {
      if (!payload || !payload.peerId || payload.peerId === clientPeerId) return;
      let peer = runtime.remotePeers.get(payload.peerId);
      if (!peer) {
        peer = {
          id: payload.peerId,
          name: String(payload.name || 'PLAYER').slice(0, 20),
          color: payload.color || '#7be098',
          areaName: String(payload.areaName || 'WORLD 1').slice(0, 32),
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
        peer.areaName = String(payload.areaName || peer.areaName).slice(0, 32);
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
      if (!payload || !payload.peerId || payload.peerId === clientPeerId) return;
      const peer = runtime.remotePeers.get(payload.peerId);
      const txt = String(payload.text || '').trim().slice(0, 96);
      if (peer && txt) {
        peer.chatText = txt;
        peer.chatUntil = state.uiTime + 5.5;
        SFX.playButton('soft');
      }
    });

    ch.on('broadcast', { event: 'note' }, ({ payload }) => {
      if (!payload || !payload.peerId || payload.peerId === clientPeerId) return;
      const peer = runtime.remotePeers.get(payload.peerId);
      if (peer) {
        peer.noteText = String(payload.note || '♪').slice(0, 6);
        peer.noteUntil = state.uiTime + 1.4;
      }
      if (Number.isFinite(payload.midi) && payload.areaName === getCurrentAreaTag()) {
        SFX.playInstrumentNote(payload.voice || 'FELT_PIANO', payload.midi, { volume: 0.6, sustain: 0.45 });
      }
    });

    ch.on('broadcast', { event: 'room_policy' }, ({ payload }) => {
      if (!payload || cloudState.isPublicHub) return;
      if (payload.buildMode === 'view' || payload.buildMode === 'build') {
        cloudState.roomBuildMode = payload.buildMode;
        notifyCloudUI();
      }
    });

    ch.on('broadcast', { event: 'tile' }, ({ payload }) => {
      if (!payload || !payload.peerId || payload.peerId === clientPeerId) return;
      const world = getActiveWorld();
      if (!world || isHubWorld(world) || cloudState.isPublicHub) return;
      // Enforce Creator/Host room integrity:
      // - Host ignores guest writes unless roomBuildMode === 'build'
      // - Visitors only apply live tiles inside their ephemeral VISITING world (never overwriting their own personal worlds!)
      if (cloudState.isRoomHost) {
        if (cloudState.roomBuildMode !== 'build') return;
        if (payload.areaName !== getCurrentAreaTag()) return;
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
              // Keep foreign peer creations strictly ephemeral in runtime.remoteSprites (NEVER copied to local library!)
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
      if (!payload || !payload.peerId || payload.peerId === clientPeerId) return;
      if (!payload.layers || typeof payload.layers !== 'object') return;
      if (cloudState.isRoomHost || cloudState.isPublicHub) return;

      // Hydrate all shared sprites into ephemeral runtime.remoteSprites — protects locked creations from theft!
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
      const areaLabel = String(payload.areaName || 'WORLD').trim().toUpperCase().slice(0, 24);
      const spawnPt = (payload.spawn && Number.isFinite(payload.spawn.x) && Number.isFinite(payload.spawn.y))
        ? { x: Math.round(payload.spawn.x), y: Math.round(payload.spawn.y) }
        : { x: 0, y: 0 };

      // Load into ephemeral runtime.visitingWorld so the visitor's own local worlds are NEVER overwritten or saved!
      runtime.visitingWorld = {
        id: VISITING_WORLD_ID,
        isVisiting: true,
        hostPeerId: payload.peerId,
        hostName: hostLabel,
        name: areaLabel,
        spawn: spawnPt,
        playerPos: { x: spawnPt.x * TILE, y: spawnPt.y * TILE },
        layers: {
          bg: { ...(payload.layers.bg || {}) },
          main: { ...(payload.layers.main || {}) },
          fg: { ...(payload.layers.fg || {}) }
        },
        orient: {
          bg: { ...((payload.orient && payload.orient.bg) || {}) },
          main: { ...((payload.orient && payload.orient.main) || {}) },
          fg: { ...((payload.orient && payload.orient.fg) || {}) }
        },
        wires: Array.isArray(payload.wires) ? payload.wires.map(w => ({ ...w })) : [],
        joints: []
      };

      const totalTiles =
        Object.keys(runtime.visitingWorld.layers.bg).length +
        Object.keys(runtime.visitingWorld.layers.main).length +
        Object.keys(runtime.visitingWorld.layers.fg).length;

      if (state.activeWorldId === VISITING_WORLD_ID) {
        invalidateBgEffectIndex();
        syncRuntimeEntities(runtime.visitingWorld, true);
        updateTopUI();
        renderWorld(1);
      } else {
        emitWorldEvent('world:warp-request', {
          worldId: VISITING_WORLD_ID,
          useSpawn: true
        });
      }
    });

    hangoutChannel = ch;
    ch.subscribe(async status => {
      if (status === 'SUBSCRIBED') {
        cloudState.roomStatus = 'live';
        await trackHangoutPresence();
        broadcastMyPosition(true);
        notifyCloudUI();
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        cloudState.roomStatus = 'error';
        notifyCloudUI();
      }
    });

    return { ok: true, code };
  } catch (err) {
    cloudState.roomCode = '';
    cloudState.roomStatus = 'error';
    notifyCloudUI();
    return { ok: false, message: 'COULD NOT JOIN ROOM' };
  }
}

export async function hostHangoutRoom() {
  return joinHangoutRoom(generateRoomCode(), { asHost: true });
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
      return { ok: true, code: HUB_ROOM_CODE };
    }
    return joinHangoutRoom(HUB_ROOM_CODE, { asHost: false, silentToast: true });
  }
  emitWorldEvent('world:warp-request', { worldId: HUB_WORLD_ID, useSpawn: true });
  return { ok: true, code: HUB_ROOM_CODE };
}

export function setRoomBuildMode(mode) {
  if (!cloudState.isRoomHost || cloudState.isPublicHub) return false;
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
  return true;
}

export function shareActiveAreaToRoom(silent = false) {
  if (!isBrowserOnline() || !hangoutChannel || cloudState.roomStatus !== 'live') {
    return { ok: false, message: 'JOIN OR HOST A ROOM FIRST' };
  }
  const world = getActiveWorld();
  if (!world) return { ok: false, message: 'NO ACTIVE WORLD' };
  if (isHubWorld(world) || cloudState.isPublicHub) {
    return { ok: false, message: 'EVERYONE ALREADY SHARES HUB' };
  }
  if (isVisitingWorld(world) || !cloudState.isRoomHost) {
    return { ok: false, message: 'ONLY THE ROOM HOST CAN SHARE MAP' };
  }

  const usedIds = new Set();
  for (const layerName of ['bg', 'main', 'fg']) {
    const m = (world.layers && world.layers[layerName]) || {};
    for (const k in m) {
      const id = m[k];
      if (id && id !== STARTER_TILE_ID) usedIds.add(id);
    }
  }
  const bundledSprites = [];
  let bytesBudget = 165000;
  for (const id of usedIds) {
    if (bundledSprites.length >= 28) break;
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

  hangoutChannel.send({
    type: 'broadcast',
    event: 'area_sync',
    payload: {
      peerId: clientPeerId,
      name: cloudState.displayName || 'PLAYER',
      areaName: getCurrentAreaTag(),
      layers: world.layers,
      orient: world.orient,
      wires: world.wires || [],
      spawn: world.spawn || { x: 0, y: 0 },
      sprites: bundledSprites
    }
  });
  if (!silent) SFX.playButton('soft');
  return { ok: true, totalTiles };
}

function broadcastMyPosition(force = false) {
  if (!hangoutChannel || cloudState.roomStatus !== 'live') return;
  const now = performance.now();
  if (!force && (now - lastBroadcastPosAt) < 70) return;

  const px = Math.round(player.x * 10) / 10;
  const py = Math.round(player.y * 10) / 10;
  const areaName = getCurrentAreaTag();
  const sig = `${px}|${py}|${player.facing}|${player.sitting ? 1 : 0}|${player.laying ? 1 : 0}|${player.swimming ? 1 : 0}|${areaName}`;
  if (!force && sig === lastBroadcastPayload && (now - lastBroadcastPosAt) < 1600) return;

  lastBroadcastPosAt = now;
  lastBroadcastPayload = sig;
  hangoutChannel.send({
    type: 'broadcast',
    event: 'move',
    payload: {
      peerId: clientPeerId,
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

  onWorldEvent('player:say', payload => {
    if (!hangoutChannel || cloudState.roomStatus !== 'live' || !payload || !payload.text) return;
    hangoutChannel.send({
      type: 'broadcast',
      event: 'chat',
      payload: {
        peerId: clientPeerId,
        name: cloudState.displayName || 'PLAYER',
        areaName: getCurrentAreaTag(),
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
        areaName: getCurrentAreaTag(),
        note: last.note || '♪',
        midi: last.midi,
        voice: payload.voice || 'PIANO'
      }
    });
  });

  onWorldEvent('world:changed', payload => {
    const nextId = (payload && payload.worldId) || state.activeWorldId;
    if (isHubWorld(nextId)) {
      if (isBrowserOnline() && cloudState.user && !(cloudState.isPublicHub && (cloudState.roomStatus === 'live' || cloudState.roomStatus === 'joining'))) {
        joinHangoutRoom(HUB_ROOM_CODE, { asHost: false, silentToast: true });
        return;
      }
    } else {
      if (cloudState.isPublicHub && (cloudState.roomStatus === 'live' || cloudState.roomStatus === 'joining')) {
        leaveHangoutRoom(true);
        return;
      }
      if (!isVisitingWorld(nextId) && runtime.visitingWorld) {
        runtime.visitingWorld = null;
      }
    }
    if (hangoutChannel && cloudState.roomStatus === 'live') {
      trackHangoutPresence();
      broadcastMyPosition(true);
    }
  });

  onWorldEvent('world:tile-changed', payload => {
    if (isApplyingRemoteTile || !hangoutChannel || cloudState.roomStatus !== 'live' || !payload) return;
    const world = getActiveWorld();
    if (!world || cloudState.isPublicHub || isHubWorld(world)) return;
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
        areaName: getCurrentAreaTag(),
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
    } else {
      setCloudStatus('local', 'SAVED LOCALLY');
    }
    if (isHubWorld(state.activeWorldId) && cloudState.user && !hangoutChannel) {
      joinHangoutRoom(HUB_ROOM_CODE, { asHost: false, silentToast: true });
    }
    updateTopUI();
    renderWorldsModal();
  });

  window.addEventListener('offline', async () => {
    cloudState.isOnline = false;
    const wasOnlineSpace = Boolean(hangoutChannel) || isVisitingWorld(state.activeWorldId) || isHubWorld(state.activeWorldId);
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

  // 1-click Invite Link support (?room=ABCDEF): requires sign-in via Discover -> Account
  try {
    const url = new URL(window.location.href);
    const inviteCode = normalizeRoomCode(url.searchParams.get('room') || '');
    if (inviteCode.length >= 3) {
      url.searchParams.delete('room');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      setTimeout(() => {
        if (!isBrowserOnline()) {
          showToast('NO INTERNET — CANNOT JOIN ROOM');
          return;
        }
        if (cloudState.user) {
          showToast(`JOINING ROOM ${inviteCode}...`);
          joinHangoutRoom(inviteCode);
        } else {
          emitWorldEvent('discover:open', {
            tab: 'account',
            prompt: `SIGN IN TO JOIN ROOM ${inviteCode}`,
            afterAuth: { type: 'room', code: inviteCode }
          });
        }
      }, 650);
    }
  } catch (_) {}
}
