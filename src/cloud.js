import { SFX } from './audio.js';
import { defaultProfileCard, formatGravityLabel, isDynamicCompanion, MAX_SAVED_STRUCTURES, MAX_TILESETS, sanitizeMotionBarIds, sanitizeProfileCard, sanitizeStructuresList, sanitizeTilesetsList, sanitizeWorldGravity, STARTER_TILE_ID, TILE, WEARABLE_SLOTS } from './constants.js';
import { isAnyModalOpen, showToast } from './dom.js';
import { emitWorldEvent, onWorldEvent } from './events.js';
import {
  spawnBurstParticles,
  spawnLiquidSplash,
  spawnParticle,
  spawnRunDust,
  toggleActivatorSwitch,
  triggerTileAnim
} from './fx.js';
import { HUB_ROOM_CODE, HUB_WORLD_ID, isBuiltinHubSpriteId, isHubWorld } from './hubworld.js';
import { getCurrentCreatorId, getLocalCreatorId, getStoredCloudUserId, isBrowserOnline, setIntegrityIdentity, setRoomEditGuard } from './integrity.js';
import { isSameMediaPlaying, parseMediaLink, playMediaLink, stopMediaPlayer } from './mediaPlayer.js';
import { detonateExplosive, loadWorldPlayerPos } from './physics.js';
import {
  capturePeerVisualSnapshot,
  renderWorld,
  spawnCharDepartureGhost,
  triggerPeerArrivalAnim,
  triggerPlayerTransition
} from './renderer.js';
import {
  camera,
  clearAllWearables,
  equipWearableSprite,
  getActiveWorld,
  getHomePersonalWorld,
  getRootWorld,
  getSpriteById,
  getWorldCanonicalAreaKey,
  getWorldDisplayName,
  invalidateBgEffectIndex,
  isVisitingWorld,
  player,
  rebuildSpriteIndex,
  runtime,
  state,
  VISITING_WORLD_ID,
  worldFX
} from './state.js';
import {
  markWorldEdited,
  normalizeWorldHierarchy,
  sanitizeSprite,
  sanitizeWorld,
  savePrefsNow,
  saveSpritesNow,
  saveWorldsNow,
  scheduleWorldAutoSave,
  serializeSprite
} from './storage.js';
import { getMotionEffectCanvas, resolveMotionSoundPayload, tickMotionEmitter } from './motionEngine.js';
import { renderMotionBar } from './ui/motionBar.js';
import { renderSidebar } from './ui/sidebar.js';
import { updatePhysUI, updateTopUI } from './ui/topbar.js';
import { renderWorldsModal } from './ui/worlds.js';
import { captureEditorLivePreview } from './editor/render.js';
import { eraseTileAt, getMainTileInfo, placeTileAt, syncRuntimeEntities, syncWiredTargets, tileKey } from './world.js';
import { generateUniqueName, getSpriteStateFps, getTileFxColors } from './utils.js';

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
const CLOUD_SYNC_META_KEY = 'spritelab_cloud_sync_meta_v1';
const PENDING_OAUTH_KEY = 'spritelab_pending_oauth_v1';
const PENDING_JOIN_KEY = 'spritelab_pending_join_v1';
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
let consumingPendingJoin = false;
let promptedPendingJoinAuth = false;
let syncInFlight = null;
let cloudSyncedUserId = '';
let isApplyingCloud = false;
let isApplyingRemoteTile = false;
let autoSyncTimer = null;
let dirtySprites = false;
let dirtyWorlds = false;
let dirtyPrefs = false;

let hangoutChannel = null;
let lobbyChannel = null;
let lobbyIsObserver = false;
let lobbyTransitionSeq = 0;
let lobbyReconnectTimer = null;
let lobbyJoinedAt = Date.now();
let roomTransitionSeq = 0;
let roomReconnectTimer = null;
let roomLiveAt = 0;
const knownRoomPeerIds = new Set();
const recentBroadcastDepartures = new Map(); // peerId -> { kind, at }
const recentlyLeftLobbyUsers = new Map(); // userId -> { peerId, at }
let lastDepartureBroadcastAt = 0;
let unloadDisconnected = false;
let worldSyncRetryTimer = null;
let worldSyncTimeoutTimer = null;
let awaitingHostWorldSync = false;
let publishedWorldOpener = null;
let lastBroadcastPosAt = 0;
let lastBroadcastPayload = '';
let lastInvitePruneAt = 0;
const roomSentSpriteStamps = new Map(); // spriteId -> version stamp sent to current room
const roomSentAvatarSprites = new Map(); // spriteId -> version stamp sent to current room
const pendingAreaChunks = new Map(); // transferId -> { total, parts: [], received, ts }
const pendingAvatarChunks = new Map(); // transferId -> { total, parts: [], received, ts }
const pendingSpriteChunks = new Map(); // transferId -> { total, parts: [], received, ts }
const pendingRemoteTilesBySprite = new Map(); // spriteId -> [{ action, tx, ty, layer, spriteId, orient }]
const spriteReqAt = new Map(); // spriteId -> ms timestamp of last request_sprite
const peerAvatarReqAt = new Map(); // peerId -> ms timestamp of last request_avatars
const pendingOutgoingTileOps = new Map(); // 'layer:tx,ty' -> { action, tx, ty, layer, spriteId, orient }
let outgoingTileFlushTimer = null;
let spriteDeleteSyncTimer = null;
let hostWorldRev = 1;
let guestAppliedWorldRev = 0;
let guestRevDriftSince = 0;
let lastAutoWorldSyncReqAt = 0;
let lastLobbyTrackAt = 0;
let lastLobbyTrackSig = '';
let lobbyTrackTimer = null;
let lastHangoutTrackAt = 0;
let lastHangoutTrackSig = '';
let hangoutTrackTimer = null;
let lastHealthCheckAt = 0;
let lastRoomJoinSpec = null; // { topic, opts } for silent reconnect after tab wake
let myAvatarRev = 1;
let lastAvatarSig = '';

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
  profileCreatedAt: null,
  identities: [], // [{ id, identity_id, provider, email, label }]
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
  friendsLoaded: false,
  friendsLoading: false,
  friends: [], // [{ id, userId, name, createdAt, updatedAt }]
  incomingFriendRequests: [], // [{ id, userId, name, createdAt, updatedAt }]
  outgoingFriendRequests: [], // [{ id, userId, name, createdAt, updatedAt }]
  incomingFriendPings: [], // [{ pingId, friendshipId, fromUserId, fromName, fromColor, receivedAt, expiresAt }]
  roomCode: '',
  instanceTopic: '', // '' | 'hub:main' | 'pub:<id>' | 'party:<token>' | 'user:<uid>:<wid>'
  instanceMode: 'private', // 'private' | 'party' | 'public'
  instanceHostUserId: '',
  instanceHostName: '',
  roomStatus: 'idle', // 'idle' | 'joining' | 'live' | 'error'
  isRoomHost: false,
  isPublicHub: false,
  hostPresent: false,
  hostedRootWorldId: '',
  roomBuildPolicy: 'owner', // 'owner' | 'editors' | 'open'
  roomEditorUserIds: [],    // userIds explicitly granted Editor build permission on this world
  roomBuildMode: 'view',    // derived convenience mirror: 'view' | 'build'
  roomPeers: []             // [{ id, userId, name, color, areaName, isHost, isSelf }]
};

let hostSeenInRoom = false;
let hostMissingSince = 0;
const sessionKickedUserIds = new Set();

function getActivePersonalRootWorld() {
  const w = getActiveWorld();
  if (!w || isHubWorld(w) || isVisitingWorld(w)) return null;
  return getRootWorld(w) || w;
}

function normalizeBuildPolicy(raw) {
  if (raw === 'open' || raw === 'build') return 'open';
  if (raw === 'editors') return 'editors';
  return 'owner';
}

function syncHostedWorldPolicyFromRoot() {
  const rootW = getActivePersonalRootWorld();
  if (!rootW) {
    cloudState.hostedRootWorldId = '';
    cloudState.roomBuildPolicy = 'owner';
    cloudState.roomEditorUserIds = [];
    cloudState.roomBuildMode = 'view';
    return;
  }
  cloudState.hostedRootWorldId = rootW.id;
  cloudState.roomBuildPolicy = normalizeBuildPolicy(rootW.buildPolicy);
  cloudState.roomEditorUserIds = Array.isArray(rootW.editors)
    ? rootW.editors.map(e => (typeof e === 'string' ? e : (e && e.userId))).filter(Boolean)
    : [];
  cloudState.roomBuildMode = cloudState.roomBuildPolicy === 'owner' ? 'view' : 'build';
}

export function canLocalGuestBuildInRoom(world = getActiveWorld()) {
  if (!world || !isVisitingWorld(world) || world.isPublishedVisit) return false;
  if (cloudState.isPublicHub || !isBrowserOnline() || cloudState.roomStatus !== 'live') return false;
  if (!cloudState.hostPresent) return false;
  if (cloudState.roomBuildPolicy === 'open') return true;
  if (cloudState.roomBuildPolicy === 'editors') {
    const myUid = cloudState.user ? cloudState.user.id : '';
    return Boolean(myUid && Array.isArray(cloudState.roomEditorUserIds) && cloudState.roomEditorUserIds.includes(myUid));
  }
  return false;
}

function notifyEditAccessChanged(toast = '') {
  emitWorldEvent('room:edit-access-changed', { toast });
}

function isPeerAuthorizedToBuild(senderPeerId) {
  if (!senderPeerId) return false;
  const peers = Array.isArray(cloudState.roomPeers) ? cloudState.roomPeers : [];
  const p = peers.find(item => item && item.id === senderPeerId);
  if (!p) return false;
  if (p.isHost) return true;
  if (p.userId && sessionKickedUserIds.has(p.userId)) return false;
  if (!cloudState.isRoomHost && !cloudState.hostPresent) return false;
  if (cloudState.roomBuildPolicy === 'open') return true;
  if (cloudState.roomBuildPolicy === 'editors') {
    return Boolean(p.userId && Array.isArray(cloudState.roomEditorUserIds) && cloudState.roomEditorUserIds.includes(p.userId));
  }
  return false;
}

function applyCloudIdentity(userId, displayName) {
  const uidChanged = setIntegrityIdentity(userId || '', displayName);
  if (uidChanged) {
    renderSidebar();
    updateTopUI();
    emitWorldEvent('pocket:sync');
  }
}

setIntegrityIdentity(getStoredCloudUserId(), cloudState.displayName);
setRoomEditGuard(world => {
  if (isVisitingWorld(world)) {
    if (world.isPublishedVisit) {
      return { ok: false, reason: 'PUBLISHED WORLD IS VIEW ONLY' };
    }
    if (!isBrowserOnline() || cloudState.roomStatus !== 'live') {
      return { ok: false, reason: 'VISITING WORLD IS PROTECTED' };
    }
    if (!cloudState.hostPresent) {
      return { ok: false, reason: 'HOST LEFT — VIEW ONLY' };
    }
    if (!canLocalGuestBuildInRoom(world)) {
      return {
        ok: false,
        reason: cloudState.roomBuildPolicy === 'editors'
          ? 'ONLY WORLD EDITORS CAN BUILD'
          : 'HOST SET WORLD TO VIEW ONLY'
      };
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

function setPendingOAuth(action, provider) {
  try {
    sessionStorage.setItem(PENDING_OAUTH_KEY, JSON.stringify({
      action: action === 'link' ? 'link' : 'signin',
      provider: String(provider || '').toLowerCase(),
      ts: Date.now()
    }));
  } catch (_) {}
}

function peekPendingOAuth() {
  try {
    const raw = sessionStorage.getItem(PENDING_OAUTH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.provider || (Date.now() - Number(parsed.ts || 0)) > 600000) {
      sessionStorage.removeItem(PENDING_OAUTH_KEY);
      return null;
    }
    return parsed;
  } catch (_) {
    return null;
  }
}

function consumePendingOAuth() {
  const item = peekPendingOAuth();
  try { sessionStorage.removeItem(PENDING_OAUTH_KEY); } catch (_) {}
  return item;
}

function clearPendingOAuth() {
  try { sessionStorage.removeItem(PENDING_OAUTH_KEY); } catch (_) {}
}

function setPendingJoinLink(target) {
  try {
    if (!target || typeof target !== 'object') return;
    sessionStorage.setItem(PENDING_JOIN_KEY, JSON.stringify({
      ...target,
      ts: Date.now()
    }));
  } catch (_) {}
}

function peekPendingJoinLink() {
  try {
    const raw = sessionStorage.getItem(PENDING_JOIN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || (!parsed.instanceTopic && !parsed.publishedId) || (Date.now() - Number(parsed.ts || 0)) > 600000) {
      sessionStorage.removeItem(PENDING_JOIN_KEY);
      return null;
    }
    return parsed;
  } catch (_) {
    return null;
  }
}

function consumePendingJoinLink() {
  const item = peekPendingJoinLink();
  try { sessionStorage.removeItem(PENDING_JOIN_KEY); } catch (_) {}
  return item;
}

function clearPendingJoinLink() {
  try { sessionStorage.removeItem(PENDING_JOIN_KEY); } catch (_) {}
}

function parseJoinLinkFromUrl() {
  try {
    const loc = window.location;
    if (!loc) return null;
    const sp = new URLSearchParams(loc.search || '');
    const rawJoin = String(sp.get('join') || '').trim();
    const rawWorld = String(sp.get('world') || '').trim();
    const rawName = String(sp.get('w') || '').trim().toUpperCase().slice(0, 32);
    if (!rawJoin && !rawWorld) return null;

    if (rawJoin.toLowerCase() === 'hub' || rawJoin === HUB_INSTANCE_TOPIC) {
      return {
        worldKind: 'hub',
        worldName: 'SPRITELAB HUB',
        publishedId: '',
        instanceTopic: HUB_INSTANCE_TOPIC,
        instanceMode: 'public'
      };
    }
    if (rawWorld) {
      const isParty = rawJoin.startsWith('party:');
      return {
        worldKind: 'published',
        worldName: rawName || 'PUBLISHED WORLD',
        publishedId: rawWorld,
        instanceTopic: isParty ? rawJoin : `pub:${rawWorld}`,
        instanceMode: isParty ? 'party' : 'public'
      };
    }
    if (rawJoin.startsWith('party:') || rawJoin.startsWith('user:')) {
      return {
        worldKind: 'personal',
        worldName: rawName || 'INVITED WORLD',
        publishedId: '',
        instanceTopic: rawJoin,
        instanceMode: rawJoin.startsWith('user:') ? 'public' : 'party'
      };
    }
  } catch (_) {}
  return null;
}

function cleanJoinUrlParams() {
  try {
    const url = new URL(window.location.href);
    const joinKeys = ['join', 'world', 'w'];
    let changed = false;
    for (let i = 0; i < joinKeys.length; i++) {
      if (url.searchParams.has(joinKeys[i])) {
        url.searchParams.delete(joinKeys[i]);
        changed = true;
      }
    }
    if (changed) {
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    }
  } catch (_) {}
}

export function buildWorldShareUrl({
  worldKind = 'personal',
  publishedId = '',
  instanceTopic = '',
  instanceMode = 'party',
  worldName = ''
} = {}) {
  const base = getAuthRedirectUrl();
  if (!base) return '';
  try {
    const url = new URL(base);
    if (worldKind === 'hub' || instanceTopic === HUB_INSTANCE_TOPIC) {
      url.searchParams.set('join', 'hub');
      return url.toString();
    }
    if (worldKind === 'published' && publishedId) {
      url.searchParams.set('world', String(publishedId));
      if (instanceMode === 'party' && instanceTopic && instanceTopic.startsWith('party:')) {
        url.searchParams.set('join', String(instanceTopic));
      }
      return url.toString();
    }
    if (instanceTopic) {
      url.searchParams.set('join', String(instanceTopic));
      if (worldName) {
        url.searchParams.set('w', String(worldName).trim().slice(0, 32));
      }
      return url.toString();
    }
  } catch (_) {}
  return '';
}

export async function copyTextToClipboard(text) {
  if (!text) return false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (_) {}
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.pointerEvents = 'none';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return Boolean(ok);
  } catch (_) {
    return false;
  }
}

export function showCopyLinkDialog(url, title = 'COPY LINK') {
  if (!url || typeof document === 'undefined') return;
  const existing = document.getElementById('copyLinkFallbackOverlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'copyLinkFallbackOverlay';
  overlay.className = 'copy-link-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-label', title);

  const box = document.createElement('div');
  box.className = 'copy-link-box';

  const head = document.createElement('div');
  head.className = 'copy-link-head';
  const titleEl = document.createElement('span');
  titleEl.textContent = title;
  const xBtn = document.createElement('button');
  xBtn.type = 'button';
  xBtn.className = 'btn btn-icon copy-link-x';
  xBtn.textContent = '×';
  xBtn.setAttribute('aria-label', 'Close');
  head.appendChild(titleEl);
  head.appendChild(xBtn);

  const row = document.createElement('div');
  row.className = 'copy-link-row';
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'copy-link-input';
  input.readOnly = true;
  input.value = String(url);
  input.setAttribute('aria-label', title);

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'btn primary';
  copyBtn.textContent = 'Copy';

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn';
  closeBtn.textContent = 'Done';

  row.appendChild(input);
  row.appendChild(copyBtn);
  row.appendChild(closeBtn);

  box.appendChild(head);
  box.appendChild(row);
  overlay.appendChild(box);
  document.body.appendChild(overlay);

  const close = () => {
    window.removeEventListener('keydown', onKey, true);
    if (overlay.isConnected) overlay.remove();
  };
  const onKey = e => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  };
  window.addEventListener('keydown', onKey, true);
  overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
  xBtn.addEventListener('click', close);
  closeBtn.addEventListener('click', close);
  input.addEventListener('focus', () => input.select());
  input.addEventListener('click', () => input.select());
  copyBtn.addEventListener('click', async () => {
    input.focus();
    input.select();
    const ok = await copyTextToClipboard(String(url));
    if (ok) {
      SFX.playButton('primary');
      showToast('LINK COPIED!', { tone: 'success' });
      close();
    } else {
      showToast('PRESS CTRL+C TO COPY');
    }
  });

  requestAnimationFrame(() => {
    if (input.isConnected) {
      input.focus();
      input.select();
    }
  });
}

function promptSignInForPendingJoin() {
  if (promptedPendingJoinAuth) return;
  const target = peekPendingJoinLink();
  if (!target || cloudState.user) return;
  promptedPendingJoinAuth = true;
  const label = target.worldName || 'INVITED WORLD';
  emitWorldEvent('discover:open', {
    tab: 'account',
    prompt: `SIGN IN TO JOIN ${label}`
  });
  showToast(`SIGN IN TO JOIN ${label}`);
}

function schedulePendingJoinConsumption(delayMs = 180) {
  if (consumingPendingJoin) return;
  const target = peekPendingJoinLink();
  if (!target || !cloudState.user) return;
  consumingPendingJoin = true;
  setTimeout(async () => {
    try {
      if (!cloudState.user) {
        consumingPendingJoin = false;
        return;
      }
      const pending = peekPendingJoinLink();
      if (!pending) {
        consumingPendingJoin = false;
        return;
      }
      if (pending.worldKind === 'published' && !publishedWorldOpener) {
        consumingPendingJoin = false;
        setTimeout(() => schedulePendingJoinConsumption(240), 240);
        return;
      }
      const item = consumePendingJoinLink();
      if (!item) {
        consumingPendingJoin = false;
        return;
      }
      const res = await joinTargetLocation(item);
      if (res && res.ok) {
        emitWorldEvent('discover:close');
      } else {
        SFX.playError();
        showToast((res && res.message) || 'COULD NOT JOIN INVITE LINK', { tone: 'error' });
      }
    } finally {
      consumingPendingJoin = false;
    }
  }, delayMs);
}

function formatProviderName(provider) {
  const p = String(provider || '').toLowerCase();
  if (p === 'discord') return 'DISCORD';
  if (p === 'email') return 'EMAIL';
  return p ? p.toUpperCase() : 'ACCOUNT';
}

function extractDefaultDisplayName(user) {
  if (!user) return 'PLAYER';
  const meta = (user.user_metadata && typeof user.user_metadata === 'object') ? user.user_metadata : {};
  const claims = (meta.custom_claims && typeof meta.custom_claims === 'object') ? meta.custom_claims : {};
  const candidates = [
    claims.global_name,
    meta.preferred_username,
    meta.user_name,
    meta.full_name,
    meta.name,
    user.email ? String(user.email).split('@')[0] : ''
  ];
  for (let i = 0; i < candidates.length; i++) {
    const clean = String(candidates[i] || '').trim().toUpperCase().slice(0, 20);
    if (clean) return clean;
  }
  return 'PLAYER';
}

function syncIdentitiesFromUser(user) {
  if (!user || !Array.isArray(user.identities)) {
    cloudState.identities = [];
    return;
  }
  cloudState.identities = user.identities
    .filter(id => id && id.provider)
    .map(id => {
      const idData = (id.identity_data && typeof id.identity_data === 'object') ? id.identity_data : {};
      const claims = (idData.custom_claims && typeof idData.custom_claims === 'object') ? idData.custom_claims : {};
      const label = String(
        claims.global_name ||
        idData.preferred_username ||
        idData.user_name ||
        idData.full_name ||
        idData.name ||
        idData.email ||
        id.email ||
        ''
      ).trim().slice(0, 32);
      return {
        id: id.id || '',
        identity_id: id.identity_id || id.id || '',
        provider: String(id.provider || '').toLowerCase(),
        email: String(idData.email || id.email || '').trim(),
        label,
        raw: id
      };
    });
}

function formatAuthError(err, fallback = 'AUTH FAILED', provider = '') {
  const msg = String((err && err.message) || err || '').trim();
  const low = msg.toLowerCase();
  const prov = formatProviderName(provider);
  if (low.includes('unsupported provider') || low.includes('provider is not enabled')) {
    return `${prov} LOGIN NOT ENABLED YET — TURN ON IN SUPABASE AUTH`;
  }
  if (low.includes('manual linking is disabled') || low.includes('manual_linking')) {
    return 'ENABLE MANUAL LINKING IN SUPABASE AUTH SETTINGS';
  }
  if (low.includes('identity_already_exists') || low.includes('already linked') || low.includes('already associated') || low.includes('identity is already')) {
    return `${prov} IS ALREADY LINKED TO ANOTHER ACCOUNT`;
  }
  if (low.includes('access_denied') || low.includes('cancelled') || low.includes('canceled')) {
    return 'SIGN-IN CANCELLED';
  }
  if (low.includes('email not confirmed')) return 'CONFIRM YOUR EMAIL FIRST, THEN SIGN IN';
  if (low.includes('invalid login credentials')) return 'WRONG EMAIL OR PASSWORD';
  if (low.includes('user already registered') || low.includes('already been registered')) return 'ACCOUNT ALREADY EXISTS — CLICK SIGN IN';
  if (low.includes('rate limit') || low.includes('too many requests') || low.includes('for security purposes')) return 'TOO MANY REQUESTS — WAIT A MINUTE & TRY AGAIN';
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

      const completeUrlAuthCallback = (user, sbRef) => {
        if (!pendingUrlAuthCallback && !peekPendingOAuth()) return;
        pendingUrlAuthCallback = false;
        const pendingOAuth = consumePendingOAuth();
        cleanAuthUrlParams();
        if (pendingOAuth && pendingOAuth.action === 'link') {
          const prov = formatProviderName(pendingOAuth.provider);
          showToast(`${prov} LINKED TO YOUR ACCOUNT!`, { tone: 'success' });
          if (sbRef) {
            sbRef.auth.getUser().then(({ data: uData }) => {
              if (uData && uData.user) {
                cloudState.user = uData.user;
                syncIdentitiesFromUser(uData.user);
                notifyCloudUI();
              }
            }).catch(() => {});
          }
          setTimeout(() => emitWorldEvent('discover:open', { tab: 'account' }), 220);
        } else if (pendingOAuth && pendingOAuth.provider) {
          const prov = formatProviderName(pendingOAuth.provider);
          showToast(`SIGNED IN WITH ${prov}!`, { tone: 'success' });
        } else if (user) {
          showToast('EMAIL CONFIRMED — SIGNED IN!', { tone: 'success' });
        }
      };

      supabaseClient.auth.onAuthStateChange((event, session) => {
        const nextUser = (session && session.user) || null;
        const prevId = cloudState.user ? cloudState.user.id : null;
        const nextId = nextUser ? nextUser.id : null;
        if (session && session.access_token && supabaseClient.realtime && typeof supabaseClient.realtime.setAuth === 'function') {
          try { supabaseClient.realtime.setAuth(session.access_token); } catch (_) {}
        }
        cloudState.user = nextUser;
        syncIdentitiesFromUser(nextUser);
        applyCloudIdentity(nextUser ? nextUser.id : '', cloudState.displayName);
        if (nextUser) {
          cloudState.pendingConfirmEmail = '';
          if ((pendingUrlAuthCallback || peekPendingOAuth()) && (event === 'SIGNED_IN' || event === 'INITIAL_SESSION' || event === 'USER_UPDATED')) {
            completeUrlAuthCallback(nextUser, supabaseClient);
          }
          if (nextId !== prevId) {
            cloudSyncedUserId = '';
            const suggested = extractDefaultDisplayName(nextUser);
            if (!cloudState.displayName || cloudState.displayName.startsWith('PLAYER ')) {
              cloudState.displayName = suggested;
            }
            if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') {
              syncCloudNow({ silent: event === 'INITIAL_SESSION', fromSignIn: event === 'SIGNED_IN' });
            }
            connectOnlineLobby();
            loadFriendsList(true);
            if (peekPendingJoinLink()) {
              schedulePendingJoinConsumption(220);
            }
          }
        } else {
          cloudSyncedUserId = '';
          cloudState.identities = [];
          cloudState.lastSyncedAt = 0;
          clearFriendsState();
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
        syncIdentitiesFromUser(data.session.user);
        cloudState.pendingConfirmEmail = '';
        const suggested = extractDefaultDisplayName(data.session.user);
        if (!cloudState.displayName || cloudState.displayName.startsWith('PLAYER ')) {
          cloudState.displayName = suggested;
        }
        applyCloudIdentity(data.session.user.id, cloudState.displayName);
        if (pendingUrlAuthCallback || peekPendingOAuth()) {
          completeUrlAuthCallback(data.session.user, supabaseClient);
          await syncCloudNow({ silent: true, fromSignIn: true });
        } else {
          await syncCloudNow({ silent: true });
        }
        connectOnlineLobby();
        loadFriendsList(true);
        if (peekPendingJoinLink()) {
          schedulePendingJoinConsumption(220);
        } else if (isBrowserOnline() && isHubWorld(state.activeWorldId) && cloudState.roomStatus !== 'live' && cloudState.roomStatus !== 'joining') {
          joinInstanceRoom(HUB_INSTANCE_TOPIC, { mode: 'public', asHost: false, isHub: true });
        }
      } else {
        if (pendingUrlAuthCallback || peekPendingOAuth()) {
          pendingUrlAuthCallback = false;
          clearPendingOAuth();
          cleanAuthUrlParams();
        }
        cloudState.identities = [];
        applyCloudIdentity('', cloudState.displayName);
        setCloudStatus('local', 'SAVED LOCALLY');
        if (peekPendingJoinLink()) {
          setTimeout(() => promptSignInForPendingJoin(), 360);
        }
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

function isStarterOnlyWorld(w) {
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

function isUntouchedDefaultStarterOnly() {
  if (state.sprites.length > 0) return false;
  if (state.worlds.length !== 1) return false;
  return isStarterOnlyWorld(state.worlds[0]);
}

/* Deterministic content fingerprint for a world (ignores volatile playerPos / timestamps) */
function computeWorldContentHash(w) {
  if (!w || typeof w !== 'object') return '0';
  const parts = [
    String(w.name || ''),
    String(w.parentWorldId || ''),
    String(w.bgmSpriteId || ''),
    String(sanitizeWorldGravity(w.gravityScale)),
    String(w.buildPolicy || 'owner'),
    `${(w.spawn && w.spawn.x) || 0},${(w.spawn && w.spawn.y) || 0}`
  ];
  const eds = Array.isArray(w.editors) ? w.editors.map(e => (e && e.userId) || '').filter(Boolean).sort() : [];
  if (eds.length) parts.push('E:' + eds.join(','));
  const layers = (w.layers && typeof w.layers === 'object') ? w.layers : {};
  const orient = (w.orient && typeof w.orient === 'object') ? w.orient : {};
  for (const lname of ['bg', 'main', 'fg']) {
    const lmap = layers[lname] || {};
    const omap = orient[lname] || {};
    const keys = Object.keys(lmap).sort();
    parts.push(lname + ':');
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const o = omap[k] ? `@${omap[k]}` : '';
      parts.push(`${k}=${lmap[k]}${o}`);
    }
  }
  if (Array.isArray(w.wires) && w.wires.length > 0) {
    parts.push('W:' + w.wires.map(x => `${x.from}>${x.to}${x.invert ? '!' : ''}`).sort().join(','));
  }
  if (Array.isArray(w.joints) && w.joints.length > 0) {
    parts.push('J:' + w.joints.map(x => `${x.a}-${x.b}:${x.kind}:${Math.round(Number(x.len) || 0)}`).sort().join(','));
  }
  const str = parts.join('|');
  // 2x 32-bit FNV-1a mix for low-collision fast content fingerprint
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= (c + (i & 255));
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${str.length.toString(36)}_${(h1 >>> 0).toString(36)}_${(h2 >>> 0).toString(36)}`;
}

function loadCloudSyncMeta() {
  try {
    const raw = localStorage.getItem(CLOUD_SYNC_META_KEY);
    if (!raw) return { userId: '', syncedAt: 0, worlds: {} };
    const parsed = JSON.parse(raw);
    return {
      userId: (parsed && typeof parsed.userId === 'string') ? parsed.userId : '',
      syncedAt: (parsed && Number.isFinite(Number(parsed.syncedAt))) ? Number(parsed.syncedAt) : 0,
      worlds: (parsed && parsed.worlds && typeof parsed.worlds === 'object') ? parsed.worlds : {}
    };
  } catch (_) {
    return { userId: '', syncedAt: 0, worlds: {} };
  }
}

function saveCloudSyncMeta(userId, worldsList) {
  if (!userId) return;
  try {
    const worldsMap = {};
    const list = Array.isArray(worldsList) ? worldsList : [];
    for (let i = 0; i < list.length; i++) {
      const w = list[i];
      if (!w || !w.id || isHubWorld(w) || isVisitingWorld(w)) continue;
      worldsMap[w.id] = {
        hash: computeWorldContentHash(w),
        ts: Number(w.editedAt || w.updatedAt) || Date.now()
      };
    }
    localStorage.setItem(CLOUD_SYNC_META_KEY, JSON.stringify({
      userId,
      syncedAt: Date.now(),
      worlds: worldsMap
    }));
  } catch (_) {}
}

function buildCloudPrefsPayload() {
  const persistedWorldId = (isVisitingWorld(state.activeWorldId) || isHubWorld(state.activeWorldId))
    ? (state.lastPersonalWorldId || (state.worlds[0] && state.worlds[0].id) || null)
    : state.activeWorldId;
  return {
    activeWorldId: persistedWorldId,
    equippedBodyId: state.equippedBodyId,
    equippedWearableId: state.equippedWearableId,
    equippedWearables: state.equippedWearables,
    equippedHoldableId: state.equippedHoldableId,
    equippedDynamicId: state.equippedDynamicId,
    prefsUpdatedAt: Number(state.prefsUpdatedAt) || 0,
    bodyMotionBars: state.bodyMotionBars || {},
    structures: sanitizeStructuresList(state.structures),
    tilesets: sanitizeTilesetsList(state.tilesets),
    showLiveCreateView: Boolean(state.showLiveCreateView),
    shareLiveCreate: Boolean(state.shareLiveCreate),
    targetZoom: camera.targetZoom
  };
}

async function ensureUserProfile(sb, user) {
  const defaultFromUser = extractDefaultDisplayName(user);
  const preferUserMeta = !cloudState.displayName || cloudState.displayName.startsWith('PLAYER ');
  const fallbackName = ((preferUserMeta ? defaultFromUser : cloudState.displayName) || defaultFromUser || 'PLAYER')
    .trim()
    .toUpperCase()
    .slice(0, 20) || 'PLAYER';

  const { data: existing, error: selErr } = await sb
    .from('profiles')
    .select('display_name, prefs, profile_card, created_at, updated_at')
    .eq('user_id', user.id)
    .maybeSingle();

  if (selErr) throw selErr;
  if (existing) {
    cloudState.profileCreatedAt = existing.created_at || null;
    if (existing.display_name) {
      cloudState.displayName = String(existing.display_name).trim().toUpperCase().slice(0, 20);
      saveLocalGuestName(cloudState.displayName);
    }
    if (existing.profile_card && typeof existing.profile_card === 'object') {
      const cloudCard = sanitizeProfileCard(existing.profile_card);
      const localCard = sanitizeProfileCard(state.profileCard);
      const cloudHasContent = Boolean(
        cloudCard.bio ||
        cloudCard.status ||
        cloudCard.avatar ||
        cloudCard.iconFrames.length > 0 ||
        cloudCard.featuredSpriteId ||
        cloudCard.accent !== '#f28c38'
      );
      if (cloudCard.updatedAt > (localCard.updatedAt || 0) || (!localCard.updatedAt && cloudHasContent)) {
        state.profileCard = cloudCard;
        isApplyingCloud = true;
        try { savePrefsNow(); } finally { isApplyingCloud = false; }
        emitWorldEvent('cloud:profile-updated', { profileCard: state.profileCard });
      }
    }
    return existing;
  }

  const cleanCard = sanitizeProfileCard(state.profileCard);
  const { error: insErr } = await sb.from('profiles').upsert({
    user_id: user.id,
    display_name: fallbackName,
    prefs: buildCloudPrefsPayload(),
    profile_card: cleanCard
  }, { onConflict: 'user_id' });
  if (insErr) throw insErr;

  cloudState.profileCreatedAt = new Date().toISOString();
  cloudState.displayName = fallbackName;
  saveLocalGuestName(fallbackName);
  return { display_name: fallbackName, prefs: buildCloudPrefsPayload(), profile_card: cleanCard };
}

function shouldClaimPreSignInOwnership(sp, userId) {
  if (!sp || !userId) return false;
  if (sp._builtinHub || sp._remoteLocked || sp.collected) return false;
  const cid = typeof sp.creatorId === 'string' ? sp.creatorId.trim() : '';
  if (cid === userId) return false;
  const localCid = getLocalCreatorId();
  return !cid || cid === localCid || (cid.startsWith('cr_') && !cid.startsWith('cr_ext_'));
}

function claimPreSignInOwnership(sp, userId) {
  if (!shouldClaimPreSignInOwnership(sp, userId)) return false;
  sp.creatorId = userId;
  if (!sp.creatorName || sp.creatorName === 'PLAYER') {
    sp.creatorName = cloudState.displayName || sp.creatorName || 'PLAYER';
  }
  return true;
}

async function upsertSpritesBatch(sb, userId, spritesList) {
  if (!spritesList || spritesList.length === 0) return;
  const CHUNK = 25;
  for (let i = 0; i < spritesList.length; i += CHUNK) {
    const batch = spritesList.slice(i, i + CHUNK).map(sp => {
      claimPreSignInOwnership(sp, userId);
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
    const batch = worldsList.slice(i, i + CHUNK).map(w => {
      const payload = JSON.parse(JSON.stringify(w));
      const ly = (w && w.layers) || {};
      payload._layerOrder = {
        bg: Object.keys(ly.bg || {}),
        main: Object.keys(ly.main || {}),
        fg: Object.keys(ly.fg || {})
      };
      return {
        user_id: userId,
        world_id: w.id,
        parent_world_id: w.parentWorldId || null,
        name: w.name || 'WORLD 1',
        data: payload,
        client_updated_at: Number(w.editedAt || w.updatedAt) || Date.now()
      };
    });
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
  const fromSignIn = Boolean(opts && opts.fromSignIn);
  const sb = await ensureSupabaseClient();
  if (!sb || !cloudState.user) return false;

  const user = cloudState.user;
  const syncMeta = loadCloudSyncMeta();
  const isAccountSignIn = Boolean(fromSignIn || !syncMeta.userId || syncMeta.userId !== user.id);
  setCloudStatus('syncing', forcePush ? 'UPLOADING TO CLOUD...' : 'SYNCING CLOUD...');

  try {
    const profile = await ensureUserProfile(sb, user);
    await flushPendingDeletes(sb, user.id);

    if (forcePush) {
      let claimedLocal = false;
      for (let i = 0; i < state.sprites.length; i++) {
        if (claimPreSignInOwnership(state.sprites[i], user.id)) claimedLocal = true;
      }
      if (claimedLocal) {
        isApplyingCloud = true;
        try { saveSpritesNow(); } finally { isApplyingCloud = false; }
      }
      await upsertSpritesBatch(sb, user.id, state.sprites);
      await upsertWorldsBatch(sb, user.id, state.worlds);
      await sb.from('profiles').upsert({
        user_id: user.id,
        display_name: cloudState.displayName || 'PLAYER',
        prefs: buildCloudPrefsPayload(),
        profile_card: sanitizeProfileCard(state.profileCard)
      }, { onConflict: 'user_id' });

      cloudState.cloudSpriteCount = state.sprites.length;
      cloudState.cloudWorldCount = state.worlds.length;
      cloudState.lastSyncedAt = Date.now();
      cloudSyncedUserId = user.id;
      saveCloudSyncMeta(user.id, state.worlds);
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
    const migratedSpriteIds = new Set();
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
          if (claimPreSignInOwnership(sp, user.id)) {
            sp.updatedAt = Math.max(Number(sp.updatedAt) || 0, Date.now());
            migratedSpriteIds.add(sp.id);
          }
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
      const rawLocalTs = Number(sp.updatedAt || sp.createdAt) || 0;
      const cloudTs = cRow ? (Number(cRow.client_updated_at) || 0) : -1;
      const cloudDataCid = cRow && cRow.data && typeof cRow.data.creatorId === 'string'
        ? cRow.data.creatorId.trim()
        : '';
      const cloudAlreadyOwned = Boolean(cRow && cloudDataCid === user.id);
      if (claimPreSignInOwnership(sp, user.id)) {
        // Only bump timestamp & push if cloud didn't already have an owned copy at >= local timestamp
        if (!cloudAlreadyOwned || rawLocalTs > cloudTs) {
          sp.updatedAt = Math.max(rawLocalTs, Date.now());
          migratedSpriteIds.add(sp.id);
        }
        localChanged = true;
      }
      const localTs = Number(sp.updatedAt || sp.createdAt) || 0;
      const cloudNeedsOwnershipRepair = Boolean(
        cRow && !sp.collected && cloudDataCid !== user.id
        && (!cloudDataCid || (cloudDataCid.startsWith('cr_') && !cloudDataCid.startsWith('cr_ext_')))
      );
      if (!cRow || localTs > cloudTs || migratedSpriteIds.has(sp.id) || cloudNeedsOwnershipRepair) {
        spritesToPush.push(sp);
      }
    }

    if (localChanged) rebuildSpriteIndex();

    // 2. Merge Worlds & Subareas (Cloud-safe: stale setups NEVER overwrite newer cloud placements)
    let worldsChanged = false;
    let worldMetaUpgraded = false;
    let preservedLocalConflictCopies = 0;
    const worldsToPush = [];
    const cloudWonIds = new Set();
    const identicalWorldIds = new Set();

    if (wasFreshLocal && cloudWorlds.length > 0) {
      // Fresh device with untouched empty WORLD 1: cleanly adopt cloud worlds without duplicating WORLD 1
      const adopted = [];
      for (let i = 0; i < cloudWorlds.length; i++) {
        const row = cloudWorlds[i];
        const w = sanitizeWorld(row.data, i + 1);
        if (w) {
          const cTs = Math.max(Number(w.editedAt) || 0, Number(row.client_updated_at) || 0);
          if (cTs > 0) {
            w.editedAt = cTs;
            w.updatedAt = Math.max(Number(w.updatedAt) || 0, cTs);
          }
          adopted.push(w);
        }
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
      const blankLocalStarterId = (
        state.worlds.length === 1
        && state.worlds[0]
        && isStarterOnlyWorld(state.worlds[0])
        && !(Number(state.worlds[0].editedAt) > 0)
        && !cloudWMap.has(state.worlds[0].id)
      ) ? state.worlds[0].id : null;
      const syncedMap = (syncMeta.userId === user.id && syncMeta.worlds && typeof syncMeta.worlds === 'object')
        ? syncMeta.worlds
        : {};
      const conflictBackupCopies = [];

      for (let i = 0; i < cloudWorlds.length; i++) {
        const row = cloudWorlds[i];
        if (pendingDelWorlds.has(row.world_id)) continue;
        const local = localWMap.get(row.world_id);
        const cloudW = sanitizeWorld(row.data, state.worlds.length + 1);
        if (!cloudW) continue;
        const cloudEditTs = Math.max(Number(cloudW.editedAt) || 0, Number(row.client_updated_at) || 0);
        if (cloudEditTs > 0) {
          cloudW.editedAt = cloudEditTs;
          cloudW.updatedAt = Math.max(Number(cloudW.updatedAt) || 0, cloudEditTs);
        }

        if (!local) {
          state.worlds.push(cloudW);
          localWMap.set(cloudW.id, cloudW);
          cloudWonIds.add(cloudW.id);
          worldsChanged = true;
          continue;
        }

        const localHash = computeWorldContentHash(local);
        const cloudHash = computeWorldContentHash(cloudW);
        if (localHash === cloudHash) {
          // Already identical content: align timestamps silently without pushing back up
          if (cloudEditTs > (Number(local.editedAt) || 0)) {
            local.editedAt = cloudEditTs;
            worldMetaUpgraded = true;
          }
          if (cloudEditTs > (Number(local.updatedAt) || 0)) {
            local.updatedAt = cloudEditTs;
            worldMetaUpgraded = true;
          }
          identicalWorldIds.add(local.id);
          continue;
        }

        const localEditTs = Number(local.editedAt) || 0;
        const prevSync = syncedMap[row.world_id] || null;
        const localUntouchedSinceSync = Boolean(prevSync && prevSync.hash === localHash);
        const cloudHasRealContent = !isStarterOnlyWorld(cloudW);
        const localHasRealContent = !isStarterOnlyWorld(local);
        // Legacy pre-fix localStorage worlds had no editedAt (updatedAt could be bumped by pagehide/OAuth redirect)
        const legacyUntrustedLocal = localEditTs === 0 && cloudHasRealContent;
        const cloudIsNewerOrEqual = cloudEditTs >= localEditTs;
        // On fresh sign-in from another setup, never overwrite unseen cloud placements with local edits
        const divergedOnSignIn = isAccountSignIn && cloudHasRealContent && (!prevSync || prevSync.hash !== cloudHash);

        const cloudWins = localUntouchedSinceSync || legacyUntrustedLocal || cloudIsNewerOrEqual || divergedOnSignIn;
        if (cloudWins) {
          // If the user genuinely made newer offline edits during a sign-in conflict, preserve them safely as a copy
          if (divergedOnSignIn && !localUntouchedSinceSync && !legacyUntrustedLocal && localEditTs > cloudEditTs && localHasRealContent) {
            const copyId = 'w_' + Date.now() + '_' + Math.floor(Math.random() * 99999) + '_' + conflictBackupCopies.length;
            const takenNames = state.worlds.map(item => item && item.name).filter(Boolean);
            const baseCopyName = `${String(local.name || 'WORLD').slice(0, 16)} (LOCAL)`;
            const copyName = takenNames.includes(baseCopyName)
              ? generateUniqueName(baseCopyName, takenNames, 24, false)
              : baseCopyName;
            const copyWorld = sanitizeWorld({
              ...JSON.parse(JSON.stringify(local)),
              id: copyId,
              name: copyName,
              updatedAt: localEditTs,
              editedAt: localEditTs
            }, state.worlds.length + 1);
            if (copyWorld) {
              conflictBackupCopies.push(copyWorld);
              preservedLocalConflictCopies++;
            }
          }
          const idx = state.worlds.findIndex(item => item.id === cloudW.id);
          if (idx !== -1) state.worlds[idx] = cloudW;
          localWMap.set(cloudW.id, cloudW);
          cloudWonIds.add(cloudW.id);
          worldsChanged = true;
        }
      }

      if (conflictBackupCopies.length > 0) {
        for (let i = 0; i < conflictBackupCopies.length; i++) {
          state.worlds.push(conflictBackupCopies[i]);
          localWMap.set(conflictBackupCopies[i].id, conflictBackupCopies[i]);
        }
        worldsChanged = true;
      }

      if (blankLocalStarterId && state.worlds.length > 1) {
        state.worlds = state.worlds.filter(item => item && item.id !== blankLocalStarterId);
        if (state.activeWorldId === blankLocalStarterId) {
          const prefWorldId = profile && profile.prefs && profile.prefs.activeWorldId;
          const chosen = (prefWorldId && state.worlds.find(w => w.id === prefWorldId))
            || state.worlds.find(w => !w.parentWorldId)
            || state.worlds[0];
          if (chosen) state.activeWorldId = chosen.id;
        }
        worldsChanged = true;
      }

      normalizeWorldHierarchy(state.worlds);

      for (let i = 0; i < state.worlds.length; i++) {
        const w = state.worlds[i];
        if (!w || !w.id || isHubWorld(w) || isVisitingWorld(w)) continue;
        if (cloudWonIds.has(w.id) || identicalWorldIds.has(w.id)) continue;
        const cRow = cloudWMap.get(w.id);
        if (!cRow) {
          // Local-only world not yet in cloud -> push cleanly unless it's an unedited blank starter alongside existing cloud worlds
          if (cloudWorlds.length > 0 && isStarterOnlyWorld(w) && !(Number(w.editedAt) > 0)) continue;
          worldsToPush.push(w);
        } else {
          // Local won a verified newer edit on an already-synced world -> push up
          worldsToPush.push(w);
        }
      }
    }

    let prefsChanged = false;
    // Apply cloud equipped gear & preferences on fresh device OR when cloud prefs are newer / on sign-in with legacy prefs
    if (profile && profile.prefs) {
      const p = profile.prefs;
      const cloudPrefsTs = Number(p.prefsUpdatedAt) || 0;
      const localPrefsTs = Number(state.prefsUpdatedAt) || 0;
      const shouldAdoptCloudPrefs = wasFreshLocal
        || (cloudPrefsTs > localPrefsTs)
        || (isAccountSignIn && localPrefsTs === 0 && Boolean(p.equippedBodyId || p.equippedHoldableId || p.equippedDynamicId || (p.equippedWearables && Object.values(p.equippedWearables).some(Boolean))));

      if (shouldAdoptCloudPrefs) {
        if (p.equippedBodyId) {
          const bSp = getSpriteById(p.equippedBodyId);
          if (bSp && bSp.type === 'BODY' && bSp.subType !== 'MOTION' && state.equippedBodyId !== p.equippedBodyId) {
            state.equippedBodyId = p.equippedBodyId;
            prefsChanged = true;
          }
        } else if (cloudPrefsTs > localPrefsTs && state.equippedBodyId) {
          state.equippedBodyId = null;
          prefsChanged = true;
        }
        if (p.equippedHoldableId) {
          const hSp = getSpriteById(p.equippedHoldableId);
          if (hSp && (hSp.type === 'HOLDABLE' || (hSp.type === 'INSTRUMENT' && hSp.subType === 'HOLDABLE')) && state.equippedHoldableId !== p.equippedHoldableId) {
            state.equippedHoldableId = p.equippedHoldableId;
            prefsChanged = true;
          }
        } else if (cloudPrefsTs > localPrefsTs && state.equippedHoldableId) {
          state.equippedHoldableId = null;
          prefsChanged = true;
        }
        if (p.equippedDynamicId) {
          const dSp = getSpriteById(p.equippedDynamicId);
          if (dSp && isDynamicCompanion(dSp) && state.equippedDynamicId !== p.equippedDynamicId) {
            state.equippedDynamicId = p.equippedDynamicId;
            prefsChanged = true;
          }
        } else if (cloudPrefsTs > localPrefsTs && state.equippedDynamicId) {
          state.equippedDynamicId = null;
          prefsChanged = true;
        }
        if (p.equippedWearables && typeof p.equippedWearables === 'object') {
          clearAllWearables();
          for (let i = 0; i < WEARABLE_SLOTS.length; i++) {
            const wid = p.equippedWearables[WEARABLE_SLOTS[i]];
            const wsp = wid ? getSpriteById(wid) : null;
            if (wsp && wsp.type === 'WEARABLE') {
              equipWearableSprite(wsp);
              prefsChanged = true;
            }
          }
        }
        if (typeof p.showLiveCreateView === 'boolean' && state.showLiveCreateView !== p.showLiveCreateView) {
          state.showLiveCreateView = p.showLiveCreateView;
          prefsChanged = true;
        }
        if (typeof p.shareLiveCreate === 'boolean' && state.shareLiveCreate !== p.shareLiveCreate) {
          state.shareLiveCreate = p.shareLiveCreate;
          prefsChanged = true;
        }
        if (cloudPrefsTs > localPrefsTs) {
          state.prefsUpdatedAt = cloudPrefsTs;
        }
      }
    }

    // Safely merge cloud motion bar assignments per-body (unions local + cloud motions per body without duplicates or caps)
    if (profile && profile.prefs && profile.prefs.bodyMotionBars && typeof profile.prefs.bodyMotionBars === 'object') {
      const mergedBars = {};
      if (!wasFreshLocal && state.bodyMotionBars && typeof state.bodyMotionBars === 'object') {
        for (const [bKey, arr] of Object.entries(state.bodyMotionBars)) {
          const slots = sanitizeMotionBarIds(arr, sid => Boolean(getSpriteById(sid)));
          if (slots.length > 0) mergedBars[bKey] = slots;
        }
      }
      let addedFromCloud = false;
      for (const [bKey, arr] of Object.entries(profile.prefs.bodyMotionBars)) {
        const cloudSlots = sanitizeMotionBarIds(arr, sid => Boolean(getSpriteById(sid)));
        if (cloudSlots.length === 0) continue;
        if (!mergedBars[bKey]) {
          mergedBars[bKey] = cloudSlots;
          addedFromCloud = true;
        } else {
          const prevLen = mergedBars[bKey].length;
          const combined = sanitizeMotionBarIds([...mergedBars[bKey], ...cloudSlots], sid => Boolean(getSpriteById(sid)));
          if (combined.length > prevLen) {
            mergedBars[bKey] = combined;
            addedFromCloud = true;
          }
        }
      }
      if (addedFromCloud) {
        state.bodyMotionBars = mergedBars;
        prefsChanged = true;
      }
    }

    // Safely merge cloud saved structures (union by id + newest updatedAt wins on edits/renames)
    if (profile && profile.prefs && Array.isArray(profile.prefs.structures)) {
      const cloudStructs = sanitizeStructuresList(profile.prefs.structures);
      const localStructs = wasFreshLocal ? [] : sanitizeStructuresList(state.structures);
      const localById = new Map(localStructs.map((s, idx) => [s.id, idx]));
      let structChanged = false;
      for (let i = 0; i < cloudStructs.length; i++) {
        const cs = cloudStructs[i];
        if (localById.has(cs.id)) {
          const idx = localById.get(cs.id);
          const ls = localStructs[idx];
          const cUp = Number(cs.updatedAt || cs.createdAt) || 0;
          const lUp = Number(ls.updatedAt) || 0;
          if (cUp > lUp || (isAccountSignIn && lUp === 0 && JSON.stringify(cs) !== JSON.stringify(ls))) {
            localStructs[idx] = cs;
            structChanged = true;
          }
        } else if (localStructs.length < MAX_SAVED_STRUCTURES) {
          localById.set(cs.id, localStructs.length);
          localStructs.push(cs);
          structChanged = true;
        }
      }
      if (structChanged || (wasFreshLocal && cloudStructs.length > 0)) {
        state.structures = localStructs;
        prefsChanged = true;
      }
    }

    // Safely merge cloud tilesets (union by id + newest updatedAt wins so edited tilesets never revert)
    if (profile && profile.prefs && Array.isArray(profile.prefs.tilesets)) {
      const cloudSets = sanitizeTilesetsList(profile.prefs.tilesets);
      const localSets = wasFreshLocal ? [] : sanitizeTilesetsList(state.tilesets);
      const localById = new Map(localSets.map((t, idx) => [t.id, idx]));
      let tsChanged = false;
      for (let i = 0; i < cloudSets.length; i++) {
        const ct = cloudSets[i];
        if (localById.has(ct.id)) {
          const idx = localById.get(ct.id);
          const lt = localSets[idx];
          const cUp = Number(ct.updatedAt || ct.createdAt) || 0;
          const lUp = Number(lt.updatedAt) || 0;
          if (cUp > lUp || (isAccountSignIn && lUp === 0 && JSON.stringify(ct) !== JSON.stringify(lt))) {
            localSets[idx] = ct;
            tsChanged = true;
          }
        } else if (localSets.length < MAX_TILESETS) {
          localById.set(ct.id, localSets.length);
          localSets.push(ct);
          tsChanged = true;
        }
      }
      if (tsChanged || (wasFreshLocal && cloudSets.length > 0)) {
        state.tilesets = localSets;
        prefsChanged = true;
      }
    }

    // Persist any cloud-pulled changes straight to localStorage without bouncing back
    if (localChanged || worldsChanged || prefsChanged || worldMetaUpgraded) {
      isApplyingCloud = true;
      try {
        if (localChanged) saveSpritesNow();
        if (worldsChanged) {
          invalidateBgEffectIndex();
          loadWorldPlayerPos(getActiveWorld());
          saveWorldsNow(false);
        } else if (worldMetaUpgraded) {
          saveWorldsNow(false);
        }
        if (localChanged || worldsChanged || prefsChanged) savePrefsNow();
      } finally {
        isApplyingCloud = false;
      }
      if (localChanged || worldsChanged || prefsChanged) {
        renderSidebar();
        if (state.motionBarOpen) renderMotionBar();
        updateTopUI();
        if (prefsChanged) updatePhysUI();
        renderWorld(1);
        renderWorldsModal();
        emitWorldEvent('pocket:sync');
      }
    }

    // Push any local-only or newer local creations/worlds up to Supabase
    if (spritesToPush.length > 0) await upsertSpritesBatch(sb, user.id, spritesToPush);
    if (worldsToPush.length > 0) await upsertWorldsBatch(sb, user.id, worldsToPush);
    await sb.from('profiles').upsert({
      user_id: user.id,
      display_name: cloudState.displayName || 'PLAYER',
      prefs: buildCloudPrefsPayload(),
      profile_card: sanitizeProfileCard(state.profileCard)
    }, { onConflict: 'user_id' });

    cloudState.cloudSpriteCount = state.sprites.length;
    cloudState.cloudWorldCount = state.worlds.length;
    cloudState.lastSyncedAt = Date.now();
    cloudSyncedUserId = user.id;
    saveCloudSyncMeta(user.id, state.worlds);
    dirtySprites = false;
    dirtyWorlds = false;
    dirtyPrefs = false;
    setCloudStatus('synced', getCloudSummaryText());
    if (preservedLocalConflictCopies > 0) {
      showToast('SYNCED CLOUD · KEPT LOCAL COPY', { tone: 'success' });
    } else if (!silent) {
      showToast('CLOUD SYNCED', { tone: 'success' });
    }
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
    // Never blindly push local worlds before initial cloud merge has completed for this account!
    if (syncInFlight || cloudSyncedUserId !== cloudState.user.id) {
      if (!syncInFlight) syncCloudNow({ silent: true });
      return;
    }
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
      if (needW) {
        const meta = loadCloudSyncMeta();
        const prevMap = (meta.userId === cloudState.user.id && meta.worlds) ? meta.worlds : {};
        const changedWorlds = state.worlds.filter(w => {
          if (!w || !w.id || isHubWorld(w) || isVisitingWorld(w)) return false;
          const prev = prevMap[w.id];
          return !prev || prev.hash !== computeWorldContentHash(w);
        });
        if (changedWorlds.length > 0) {
          await upsertWorldsBatch(sb, cloudState.user.id, changedWorlds);
        }
        saveCloudSyncMeta(cloudState.user.id, state.worlds);
      }
      if (needP) {
        await sb.from('profiles').upsert({
          user_id: cloudState.user.id,
          display_name: cloudState.displayName || 'PLAYER',
          prefs: buildCloudPrefsPayload(),
          profile_card: sanitizeProfileCard(state.profileCard)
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
    applyCloudIdentity(data.user ? data.user.id : '', cloudState.displayName);
    await syncCloudNow({ silent: true, fromSignIn: true });
    connectOnlineLobby();
    loadFriendsList(true);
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
      applyCloudIdentity(data.user.id, cloudState.displayName);
      await syncCloudNow({ silent: true });
      connectOnlineLobby();
      loadFriendsList(true);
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
  const wasInRoom = isHangoutSocketLive();
  emitWorldEvent('discover:close');
  if (wasOnlineWorld) {
    triggerPlayerTransition('logoff', { holdHiddenAfter: true });
  } else {
    triggerPlayerTransition('logoff', {
      holdHiddenAfter: false,
      onComplete: () => {
        if (!player.dead) triggerPlayerTransition('enter', { silent: true });
      }
    });
  }
  sendLobbyLeaveBroadcast('logout');
  await leaveHangoutRoom(true, false, { departureKind: 'logoff', flushMs: 75 });
  await disconnectOnlineLobby();
  const sb = await ensureSupabaseClient();
  if (sb) {
    try { await sb.auth.signOut(); } catch (_) {}
  }
  cloudSyncedUserId = '';
  cloudState.user = null;
  cloudState.profileCreatedAt = null;
  cloudState.identities = [];
  cloudState.lastSyncedAt = 0;
  clearFriendsState();
  applyCloudIdentity('', cloudState.displayName);
  setCloudStatus('local', 'SAVED LOCALLY');
  showToast('SIGNED OUT — LOCAL SAVES KEPT');
  if (wasOnlineWorld) {
    // Let the player finish seeing their CRT logoff animation in the online world before warping home
    await new Promise(resolve => setTimeout(resolve, wasInRoom ? 260 : 320));
    const home = getHomePersonalWorld();
    if (home) {
      emitWorldEvent('world:warp-request', { worldId: home.id, skipDepartureAnim: true });
    } else if (worldFX.charTransition && worldFX.charTransition.holdHiddenAfter) {
      worldFX.charTransition = null;
    }
  }
}

async function checkOAuthProviderEnabled(provider) {
  try {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const tid = ctrl ? setTimeout(() => ctrl.abort(), 3500) : null;
    const res = await fetch(`${SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY },
      signal: ctrl ? ctrl.signal : undefined
    });
    if (tid) clearTimeout(tid);
    if (!res.ok) return null; // Unknown -> allow normal OAuth attempt
    const cfg = await res.json();
    if (cfg && cfg.external && typeof cfg.external[provider] === 'boolean') {
      return cfg.external[provider];
    }
    return null;
  } catch (_) {
    return null;
  }
}

export async function cloudSignInWithOAuth(rawProvider) {
  const provider = String(rawProvider || '').toLowerCase();
  if (provider !== 'discord') {
    return { ok: false, message: 'UNSUPPORTED SIGN-IN PROVIDER' };
  }
  if (!isBrowserOnline()) {
    return { ok: false, message: 'NO INTERNET — TRY AGAIN LATER' };
  }
  setCloudStatus('connecting', `CONNECTING ${formatProviderName(provider)}...`);
  const enabled = await checkOAuthProviderEnabled(provider);
  if (enabled === false) {
    setCloudStatus('local', 'SAVED LOCALLY');
    return {
      ok: false,
      message: `${formatProviderName(provider)} LOGIN NOT ENABLED YET — TURN ON IN SUPABASE AUTH`
    };
  }
  const sb = await ensureSupabaseClient();
  if (!sb) return { ok: false, message: 'OFFLINE — TRY AGAIN LATER' };

  try {
    setPendingOAuth('signin', provider);
    const redirectTo = getAuthRedirectUrl();
    const { data, error } = await sb.auth.signInWithOAuth({
      provider,
      options: { redirectTo }
    });
    if (error) {
      clearPendingOAuth();
      setCloudStatus('local', 'SAVED LOCALLY');
      return { ok: false, message: formatAuthError(error, `${formatProviderName(provider)} SIGN-IN FAILED`, provider) };
    }
    return { ok: true, redirecting: true, url: data && data.url };
  } catch (err) {
    clearPendingOAuth();
    const c = classifyCloudError(err);
    setCloudStatus(c.status, c.text);
    return { ok: false, message: formatAuthError(err, c.text, provider) };
  }
}

export async function cloudLinkProvider(rawProvider) {
  const provider = String(rawProvider || '').toLowerCase();
  if (provider !== 'discord') {
    return { ok: false, message: 'UNSUPPORTED PROVIDER' };
  }
  if (!isBrowserOnline()) return { ok: false, message: 'NO INTERNET' };
  if (!cloudState.user) return { ok: false, message: 'SIGN IN FIRST TO LINK ACCOUNTS' };
  const enabled = await checkOAuthProviderEnabled(provider);
  if (enabled === false) {
    return {
      ok: false,
      message: `${formatProviderName(provider)} LOGIN NOT ENABLED YET — TURN ON IN SUPABASE AUTH`
    };
  }
  const sb = await ensureSupabaseClient();
  if (!sb) return { ok: false, message: 'OFFLINE — TRY AGAIN LATER' };

  try {
    setPendingOAuth('link', provider);
    const redirectTo = getAuthRedirectUrl();
    const { data, error } = await sb.auth.linkIdentity({
      provider,
      options: { redirectTo }
    });
    if (error) {
      clearPendingOAuth();
      return { ok: false, message: formatAuthError(error, `COULD NOT LINK ${formatProviderName(provider)}`, provider) };
    }
    return { ok: true, redirecting: true, url: data && data.url };
  } catch (err) {
    clearPendingOAuth();
    return { ok: false, message: formatAuthError(err, `COULD NOT LINK ${formatProviderName(provider)}`, provider) };
  }
}

export async function cloudUnlinkProvider(rawProvider) {
  const provider = String(rawProvider || '').toLowerCase();
  if (!isBrowserOnline()) return { ok: false, message: 'NO INTERNET' };
  if (!cloudState.user) return { ok: false, message: 'SIGN IN FIRST' };
  const sb = await ensureSupabaseClient();
  if (!sb) return { ok: false, message: 'OFFLINE — TRY AGAIN LATER' };

  try {
    let identities = [];
    if (typeof sb.auth.getUserIdentities === 'function') {
      const { data: idData, error: idErr } = await sb.auth.getUserIdentities();
      if (!idErr && idData && Array.isArray(idData.identities)) {
        identities = idData.identities;
      }
    }
    if (identities.length === 0 && Array.isArray(cloudState.user.identities)) {
      identities = cloudState.user.identities;
    }
    if (identities.length < 2) {
      return { ok: false, message: 'NEED AT LEAST 2 LOGIN METHODS TO UNLINK' };
    }
    const target = identities.find(i => i && String(i.provider || '').toLowerCase() === provider);
    if (!target) {
      return { ok: false, message: `${formatProviderName(provider)} IS NOT LINKED` };
    }
    const { error } = await sb.auth.unlinkIdentity(target);
    if (error) {
      return { ok: false, message: formatAuthError(error, `COULD NOT UNLINK ${formatProviderName(provider)}`, provider) };
    }
    const { data: refreshed } = await sb.auth.getUser();
    if (refreshed && refreshed.user) {
      cloudState.user = refreshed.user;
      syncIdentitiesFromUser(refreshed.user);
    } else {
      cloudState.identities = cloudState.identities.filter(i => i.provider !== provider);
    }
    notifyCloudUI();
    showToast(`UNLINKED ${formatProviderName(provider)}`);
    return { ok: true };
  } catch (err) {
    return { ok: false, message: formatAuthError(err, `COULD NOT UNLINK ${formatProviderName(provider)}`, provider) };
  }
}

export async function cloudRefreshIdentities() {
  if (!cloudState.user || !isBrowserOnline()) return cloudState.identities;
  const sb = await ensureSupabaseClient();
  if (!sb) return cloudState.identities;
  try {
    const { data } = await sb.auth.getUser();
    if (data && data.user) {
      cloudState.user = data.user;
      syncIdentitiesFromUser(data.user);
      notifyCloudUI();
    }
  } catch (_) {}
  return cloudState.identities;
}

export async function cloudUpdateDisplayName(rawName) {
  const clean = String(rawName || '').trim().toUpperCase().slice(0, 20);
  if (!clean) return false;
  cloudState.displayName = clean;
  applyCloudIdentity(cloudState.user ? cloudState.user.id : getStoredCloudUserId(), clean);
  saveLocalGuestName(clean);
  if (cloudState.user) {
    invalidatePublicProfileCache(cloudState.user.id);
    dirtyPrefs = true;
    scheduleBackgroundPush();
  }
  if (hangoutChannel && cloudState.roomStatus === 'live') {
    trackHangoutPresence();
  }
  trackOnlineLobbyPresence();
  notifyCloudUI();
  emitWorldEvent('cloud:profile-updated', { profileCard: state.profileCard });
  return true;
}

/* =========================================================================
   CUSTOMIZABLE PLAYER PROFILES (LOCAL + SUPABASE `player_directory` CACHE)
   ========================================================================= */
const publicProfileCache = new Map(); // userId -> { data, ts }
const PUBLIC_PROFILE_TTL_MS = 30000;

export function invalidatePublicProfileCache(userId = null) {
  if (!userId) {
    publicProfileCache.clear();
  } else {
    publicProfileCache.delete(String(userId));
  }
}

export async function cloudUpdateProfileCard(patch) {
  const next = sanitizeProfileCard({
    ...(state.profileCard || defaultProfileCard()),
    ...(patch && typeof patch === 'object' ? patch : {}),
    updatedAt: Date.now()
  });
  state.profileCard = next;
  savePrefsNow();
  if (cloudState.user && cloudState.user.id) {
    invalidatePublicProfileCache(cloudState.user.id);
  }
  emitWorldEvent('cloud:profile-updated', { profileCard: next });

  if (!cloudState.user) {
    return { ok: true, localOnly: true, profileCard: next };
  }
  if (!isBrowserOnline()) {
    dirtyPrefs = true;
    return { ok: true, queued: true, profileCard: next };
  }
  const sb = await ensureSupabaseClient();
  if (!sb || !cloudState.user) {
    dirtyPrefs = true;
    return { ok: true, queued: true, profileCard: next };
  }
  try {
    const { error } = await sb.from('profiles').upsert({
      user_id: cloudState.user.id,
      display_name: cloudState.displayName || 'PLAYER',
      prefs: buildCloudPrefsPayload(),
      profile_card: next
    }, { onConflict: 'user_id' });
    if (error) throw error;
    return { ok: true, profileCard: next };
  } catch (err) {
    dirtyPrefs = true;
    scheduleBackgroundPush();
    const c = classifyCloudError(err);
    return { ok: false, queued: true, message: c.text, profileCard: next };
  }
}

export async function fetchPublicPlayerProfile(userId, opts = null) {
  const uid = String(userId || '').trim();
  if (!uid) return { ok: false, message: 'INVALID PLAYER' };

  const force = Boolean(opts && opts.force);
  const now = Date.now();
  if (!force) {
    const cached = publicProfileCache.get(uid);
    if (cached && (now - cached.ts) < PUBLIC_PROFILE_TTL_MS) {
      return cached.data;
    }
  }

  if (!isBrowserOnline()) {
    return { ok: false, offline: true, message: 'OFFLINE' };
  }
  const sb = await ensureSupabaseClient();
  if (!sb) {
    return { ok: false, offline: true, message: 'COULD NOT CONNECT' };
  }

  try {
    const [dirRes, wRes, cRes] = await Promise.all([
      sb
        .from('player_directory')
        .select('user_id, display_name, profile_card, created_at, updated_at')
        .eq('user_id', uid)
        .maybeSingle(),
      sb
        .from('published_worlds')
        .select('id, user_id, world_id, name, description, creator_name, tile_count, sprite_count, thumbnail, visits, likes, published_at')
        .eq('user_id', uid)
        .order('likes', { ascending: false })
        .order('published_at', { ascending: false })
        .limit(6),
      sb
        .from('published_creations')
        .select('id, user_id, sprite_id, name, description, type, sub_type, size, creator_name, allow_clone, data, likes, collects, published_at')
        .eq('user_id', uid)
        .order('likes', { ascending: false })
        .order('published_at', { ascending: false })
        .limit(8)
    ]);

    const dirRow = !dirRes.error && dirRes.data ? dirRes.data : null;
    const worlds = (!wRes.error && Array.isArray(wRes.data)) ? wRes.data : [];
    const creations = [];
    const rawCreations = (!cRes.error && Array.isArray(cRes.data)) ? cRes.data : [];
    for (let i = 0; i < rawCreations.length; i++) {
      const row = rawCreations[i];
      const sp = sanitizeSprite({
        ...(row.data || {}),
        id: row.sprite_id,
        creatorId: row.user_id,
        creatorName: row.creator_name,
        allowClone: Boolean(row.allow_clone)
      });
      if (!sp) continue;
      sp._publishedId = row.id;
      sp._remoteLocked = !row.allow_clone && (!cloudState.user || cloudState.user.id !== row.user_id);
      creations.push({ ...row, sprite: sp });
    }

    const displayName = (dirRow && dirRow.display_name)
      ? String(dirRow.display_name).trim().toUpperCase().slice(0, 20)
      : ((worlds[0] && worlds[0].creator_name) || (creations[0] && creations[0].creator_name) || '');

    const result = {
      ok: true,
      userId: uid,
      found: Boolean(dirRow || worlds.length || creations.length),
      displayName,
      profileCard: sanitizeProfileCard(dirRow ? dirRow.profile_card : null),
      createdAt: (dirRow && dirRow.created_at) || null,
      worlds,
      creations
    };
    publicProfileCache.set(uid, { data: result, ts: now });
    return result;
  } catch (err) {
    return { ok: false, message: formatAuthError(err, 'COULD NOT LOAD PROFILE') };
  }
}

/* =========================================================================
   GLOBAL ONLINE PRESENCE, PUBLIC / PARTY / PRIVATE INSTANCES & IN-GAME INVITES
   (Live online presence & direct in-game join/invite flow!)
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

function isLobbySocketLive() {
  if (!lobbyChannel || cloudState.lobbyStatus !== 'live') return false;
  if (lobbyChannel.state && lobbyChannel.state !== 'joined') return false;
  if (lobbyChannel.socket && typeof lobbyChannel.socket.isConnected === 'function' && !lobbyChannel.socket.isConnected()) {
    return false;
  }
  return true;
}

function hasMyLobbyPresence() {
  if (!isLobbySocketLive() || !cloudState.user || lobbyIsObserver) return true;
  try {
    const pres = lobbyChannel.presenceState() || {};
    const myUid = cloudState.user.id;
    const direct = pres[myUid];
    if (Array.isArray(direct) && direct.length > 0) return true;
    for (const k in pres) {
      const arr = pres[k];
      if (Array.isArray(arr) && arr.some(item => item && item.userId === myUid)) return true;
    }
  } catch (_) {}
  return false;
}

async function trackOnlineLobbyPresence(force = false) {
  if (!isLobbySocketLive() || !cloudState.user || lobbyIsObserver) return false;
  const payload = buildOnlineLobbyPayload();
  const sig = JSON.stringify(payload);
  if (!force && sig === lastLobbyTrackSig && hasMyLobbyPresence()) return true;
  const now = Date.now();
  const waitMs = 1200 - (now - lastLobbyTrackAt);
  if (!force && waitMs > 0) {
    if (!lobbyTrackTimer) {
      lobbyTrackTimer = setTimeout(() => {
        lobbyTrackTimer = null;
        trackOnlineLobbyPresence(false);
      }, waitMs + 40);
    }
    return false;
  }
  clearTimeout(lobbyTrackTimer);
  lobbyTrackTimer = null;
  lastLobbyTrackAt = now;
  try {
    const res = await lobbyChannel.track(payload);
    if (res === 'ok' || res === undefined) {
      lastLobbyTrackSig = sig;
      return true;
    }
    // Rate-limited or timed out — clear signature and retry automatically so we never vanish from friends' lists!
    lastLobbyTrackSig = '';
    if (!lobbyTrackTimer) {
      lobbyTrackTimer = setTimeout(() => {
        lobbyTrackTimer = null;
        trackOnlineLobbyPresence(true);
      }, 2500);
    }
    return false;
  } catch (_) {
    lastLobbyTrackSig = '';
    return false;
  }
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
  const nowMs = Date.now();
  for (const [uid, info] of recentlyLeftLobbyUsers.entries()) {
    if (!info || (nowMs - info.at) > 8000) recentlyLeftLobbyUsers.delete(uid);
  }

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
    const tomb = recentlyLeftLobbyUsers.get(best.userId);
    if (tomb && (!tomb.peerId || !best.peerId || best.peerId === tomb.peerId)) continue;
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
    } else if (entry.worldKind === 'published' && pubId) {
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

export function getActiveAreaOccupancy() {
  const isOnline = isBrowserOnline();
  const inRoom = isOnline && (cloudState.roomStatus === 'live' || cloudState.roomStatus === 'joining');
  if (!inRoom) return 1;
  const myArea = getCurrentAreaKey();
  const peers = Array.isArray(cloudState.roomPeers) ? cloudState.roomPeers : [];
  let count = 0;
  for (let i = 0; i < peers.length; i++) {
    const p = peers[i];
    if (p && p.areaName === myArea) count++;
  }
  return Math.max(1, count);
}

export function getHubOccupancy() {
  const lobbyHub = Number((cloudState.worldOnlineCounts && cloudState.worldOnlineCounts.hub) || 0);
  if (isHubWorld(state.activeWorldId) && isBrowserOnline() && (cloudState.roomStatus === 'live' || cloudState.roomStatus === 'joining')) {
    return Math.max(lobbyHub, getActiveAreaOccupancy());
  }
  return lobbyHub;
}

export function getPublishedWorldOccupancy(pubId) {
  if (!pubId) return 0;
  const lobbyCnt = Number((cloudState.worldOnlineCounts && cloudState.worldOnlineCounts.byPublishedId && cloudState.worldOnlineCounts.byPublishedId[pubId]) || 0);
  const w = getActiveWorld();
  if (w && w.isPublishedVisit && w.publishedId === pubId && isBrowserOnline() && (cloudState.roomStatus === 'live' || cloudState.roomStatus === 'joining')) {
    return Math.max(lobbyCnt, getActiveAreaOccupancy());
  }
  return lobbyCnt;
}

export async function disconnectOnlineLobby() {
  lobbyTransitionSeq++;
  lobbyIsObserver = false;
  clearTimeout(lobbyReconnectTimer);
  lobbyReconnectTimer = null;
  if (lobbyChannel && supabaseClient) {
    try {
      await lobbyChannel.untrack();
      await supabaseClient.removeChannel(lobbyChannel);
    } catch (_) {}
  }
  lobbyChannel = null;
  clearTimeout(lobbyTrackTimer);
  lobbyTrackTimer = null;
  lastLobbyTrackSig = '';
  cloudState.lobbyStatus = 'idle';
  cloudState.onlinePlayers = [];
  cloudState.worldOnlineCounts = { hub: 0, byPublishedId: {} };
  cloudState.incomingInvites = [];
  cloudState.sentInviteTargets = {};
  emitWorldEvent('cloud:lobby', { onlinePlayers: [], worldOnlineCounts: cloudState.worldOnlineCounts });
  emitWorldEvent('cloud:invites', { invites: [] });
}

export async function connectOnlineLobby(retryAttempt = 0, observerOnly = false, forceReconnect = false) {
  if (!isBrowserOnline()) return false;
  const wantObserver = Boolean(observerOnly) || !cloudState.user;
  if (wantObserver && !observerOnly) return false;
  if (!forceReconnect && lobbyChannel) {
    const upgradingFromObserver = !wantObserver && lobbyIsObserver;
    const isJoiningNow = cloudState.lobbyStatus === 'joining' && (!lobbyChannel.state || lobbyChannel.state === 'joining');
    if (!upgradingFromObserver && (isLobbySocketLive() || isJoiningNow)) {
      if (!wantObserver && isLobbySocketLive()) {
        if (!hasMyLobbyPresence()) {
          await trackOnlineLobbyPresence(true);
        } else {
          trackOnlineLobbyPresence(false);
        }
        refreshOnlineLobbyListFromPresence();
      }
      return true;
    }
  }

  const mySeq = ++lobbyTransitionSeq;
  clearTimeout(lobbyReconnectTimer);
  lobbyReconnectTimer = null;

  const sb = await ensureSupabaseClient();
  if (!sb || mySeq !== lobbyTransitionSeq) return false;
  if (!wantObserver && !cloudState.user) return false;

  if (lobbyChannel) {
    try {
      await lobbyChannel.untrack();
      await sb.removeChannel(lobbyChannel);
    } catch (_) {}
    lobbyChannel = null;
    clearTimeout(lobbyTrackTimer);
    lobbyTrackTimer = null;
    lastLobbyTrackSig = '';
    // Brief yield so Supabase Realtime processes phx_leave cleanly before phx_join on the exact same topic
    await new Promise(resolve => setTimeout(resolve, 90));
  }
  if (mySeq !== lobbyTransitionSeq) return false;

  lobbyIsObserver = wantObserver;
  cloudState.lobbyStatus = 'joining';
  lobbyJoinedAt = Date.now();

  try {
    const ch = sb.channel(ONLINE_LOBBY_TOPIC, {
      config: {
        broadcast: { self: false },
        presence: { key: wantObserver ? `obs_${clientPeerId}` : cloudState.user.id }
      }
    });

    ch.on('presence', { event: 'sync' }, () => {
      if (mySeq !== lobbyTransitionSeq) return;
      refreshOnlineLobbyListFromPresence();
    });
    ch.on('presence', { event: 'join' }, ({ newPresences }) => {
      if (mySeq !== lobbyTransitionSeq) return;
      if (Array.isArray(newPresences)) {
        for (let i = 0; i < newPresences.length; i++) {
          const np = newPresences[i];
          if (!np || !np.userId) continue;
          const tomb = recentlyLeftLobbyUsers.get(np.userId);
          if (tomb && np.peerId && tomb.peerId && np.peerId !== tomb.peerId) {
            recentlyLeftLobbyUsers.delete(np.userId);
          }
        }
      }
      refreshOnlineLobbyListFromPresence();
    });
    ch.on('presence', { event: 'leave' }, () => {
      if (mySeq !== lobbyTransitionSeq) return;
      refreshOnlineLobbyListFromPresence();
    });
    ch.on('broadcast', { event: 'lobby_leave' }, ({ payload }) => {
      if (mySeq !== lobbyTransitionSeq || !payload || !payload.userId) return;
      if (cloudState.user && payload.userId === cloudState.user.id && payload.peerId === clientPeerId) return;
      recentlyLeftLobbyUsers.set(String(payload.userId), {
        peerId: String(payload.peerId || ''),
        at: Date.now()
      });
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

    ch.on('broadcast', { event: 'friend_event' }, ({ payload }) => {
      if (mySeq !== lobbyTransitionSeq || !cloudState.user || !payload) return;
      if (payload.targetUserId !== cloudState.user.id) return;
      if (!payload.fromUserId || payload.fromUserId === cloudState.user.id) return;
      const kind = String(payload.kind || '');
      const fromUserId = String(payload.fromUserId);
      const fromName = String(payload.fromName || 'PLAYER').toUpperCase().slice(0, 20);
      const fromColor = payload.fromColor || '#7be098';
      const friendshipId = String(payload.friendshipId || '');

      if (kind === 'request') {
        const now = Date.now();
        const pingId = String(payload.pingId || ('fr_' + (friendshipId || now)));
        cloudState.incomingFriendPings = cloudState.incomingFriendPings.filter(p => p.fromUserId !== fromUserId);
        cloudState.incomingFriendPings.unshift({
          pingId,
          friendshipId,
          fromUserId,
          fromName,
          fromColor,
          receivedAt: now,
          expiresAt: now + INVITE_TTL_MS
        });
        if (cloudState.incomingFriendPings.length > 4) cloudState.incomingFriendPings.length = 4;
        SFX.playPickup();
        emitWorldEvent('cloud:invites', {
          invites: cloudState.incomingInvites.slice(),
          friendPings: cloudState.incomingFriendPings.slice()
        });
        loadFriendsList(true);
      } else if (kind === 'accepted') {
        cloudState.incomingFriendPings = cloudState.incomingFriendPings.filter(p => p.fromUserId !== fromUserId);
        SFX.playPickup();
        showToast(`${fromName} ACCEPTED YOUR FRIEND REQUEST!`, { tone: 'success' });
        emitWorldEvent('cloud:invites', {
          invites: cloudState.incomingInvites.slice(),
          friendPings: cloudState.incomingFriendPings.slice()
        });
        loadFriendsList(true);
      } else if (kind === 'removed') {
        const prevLen = cloudState.incomingFriendPings.length;
        cloudState.incomingFriendPings = cloudState.incomingFriendPings.filter(
          p => p.fromUserId !== fromUserId && (!friendshipId || p.friendshipId !== friendshipId)
        );
        if (cloudState.incomingFriendPings.length !== prevLen) {
          emitWorldEvent('cloud:invites', {
            invites: cloudState.incomingInvites.slice(),
            friendPings: cloudState.incomingFriendPings.slice()
          });
        }
        loadFriendsList(true);
      }
    });

    lobbyChannel = ch;
    ch.subscribe(async status => {
      if (mySeq !== lobbyTransitionSeq) return;
      if (status === 'SUBSCRIBED') {
        cloudState.lobbyStatus = 'live';
        if (!wantObserver && cloudState.user) {
          await trackOnlineLobbyPresence(true);
        }
        refreshOnlineLobbyListFromPresence();
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        if (lobbyChannel !== ch) return;
        cloudState.lobbyStatus = 'error';
        lobbyChannel = null;
        lobbyIsObserver = false;
        clearTimeout(lobbyTrackTimer);
        lobbyTrackTimer = null;
        lastLobbyTrackSig = '';
        try { await sb.removeChannel(ch); } catch (_) {}
        if (mySeq === lobbyTransitionSeq && isBrowserOnline() && (wantObserver || cloudState.user) && retryAttempt < 6) {
          const delay = Math.min(8000, 1400 * Math.pow(1.7, retryAttempt));
          lobbyReconnectTimer = setTimeout(() => {
            connectOnlineLobby(retryAttempt + 1, wantObserver);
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

export async function refreshOnlineLobbyConnection() {
  if (!isBrowserOnline()) return false;
  if (!cloudState.user) {
    return connectOnlineLobby(0, true, true);
  }
  loadFriendsList(true);
  return connectOnlineLobby(0, false, true);
}

function ensureRealtimeHealth(fromVisibilityWake = false) {
  if (!isBrowserOnline() || !cloudState.user) return;
  // 1. Online Lobby watchdog: reconnect if socket dropped, or re-track immediately if self presence vanished
  if (cloudState.lobbyStatus !== 'joining') {
    if (!isLobbySocketLive()) {
      connectOnlineLobby(0, false, true);
    } else if (!lobbyIsObserver) {
      if (!hasMyLobbyPresence()) {
        trackOnlineLobbyPresence(true);
      } else if (fromVisibilityWake) {
        refreshOnlineLobbyListFromPresence();
      }
    }
  }
  // 2. Active Instance Room watchdog: reconnect seamlessly if socket closed while tab was backgrounded
  if (lastRoomJoinSpec && cloudState.instanceTopic && cloudState.roomStatus !== 'idle' && cloudState.roomStatus !== 'joining') {
    if (!isHangoutSocketLive()) {
      const spec = lastRoomJoinSpec;
      const w = getActiveWorld();
      const needsSync = Boolean(!cloudState.isRoomHost && !cloudState.isPublicHub && w && isVisitingWorld(w) && !w.isPublishedVisit);
      joinInstanceRoom(spec.topic, { ...(spec.opts || {}), needsWorldSync: needsSync }, 0);
    }
  }
}

export function pruneExpiredInvites() {
  const now = Date.now();
  let pingsChanged = false;
  if (cloudState.incomingInvites.length > 0) {
    const before = cloudState.incomingInvites.length;
    cloudState.incomingInvites = cloudState.incomingInvites.filter(inv => inv && inv.expiresAt > now);
    if (cloudState.incomingInvites.length !== before) pingsChanged = true;
  }
  if (cloudState.incomingFriendPings.length > 0) {
    const before = cloudState.incomingFriendPings.length;
    cloudState.incomingFriendPings = cloudState.incomingFriendPings.filter(p => p && p.expiresAt > now);
    if (cloudState.incomingFriendPings.length !== before) pingsChanged = true;
  }
  if (pingsChanged) {
    emitWorldEvent('cloud:invites', {
      invites: cloudState.incomingInvites.slice(),
      friendPings: cloudState.incomingFriendPings.slice()
    });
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

/* =========================================================================
   FRIENDS SYSTEM (SUPABASE `public.friendships` + REALTIME LIVE PINGS)
   ========================================================================= */
function emitFriendsUpdated() {
  emitWorldEvent('cloud:friends', {
    friends: cloudState.friends.slice(),
    incoming: cloudState.incomingFriendRequests.slice(),
    outgoing: cloudState.outgoingFriendRequests.slice()
  });
}

function clearFriendsState() {
  const hadPings = cloudState.incomingFriendPings.length > 0;
  cloudState.friendsLoaded = false;
  cloudState.friendsLoading = false;
  cloudState.friends = [];
  cloudState.incomingFriendRequests = [];
  cloudState.outgoingFriendRequests = [];
  cloudState.incomingFriendPings = [];
  emitFriendsUpdated();
  if (hadPings) {
    emitWorldEvent('cloud:invites', {
      invites: cloudState.incomingInvites.slice(),
      friendPings: []
    });
  }
}

export function getFriendRelation(userId) {
  if (!userId) return { kind: 'none', id: null, item: null };
  const uid = String(userId);
  for (let i = 0; i < cloudState.friends.length; i++) {
    if (cloudState.friends[i].userId === uid) {
      return { kind: 'friend', id: cloudState.friends[i].id, item: cloudState.friends[i] };
    }
  }
  for (let i = 0; i < cloudState.incomingFriendRequests.length; i++) {
    if (cloudState.incomingFriendRequests[i].userId === uid) {
      return { kind: 'incoming', id: cloudState.incomingFriendRequests[i].id, item: cloudState.incomingFriendRequests[i] };
    }
  }
  for (let i = 0; i < cloudState.outgoingFriendRequests.length; i++) {
    if (cloudState.outgoingFriendRequests[i].userId === uid) {
      return { kind: 'outgoing', id: cloudState.outgoingFriendRequests[i].id, item: cloudState.outgoingFriendRequests[i] };
    }
  }
  return { kind: 'none', id: null, item: null };
}

export function isFriendUserId(userId) {
  return getFriendRelation(userId).kind === 'friend';
}

async function broadcastFriendEvent(payload) {
  if (!isBrowserOnline() || !cloudState.user || !payload || !payload.targetUserId) return;
  if (!lobbyChannel || cloudState.lobbyStatus !== 'live') {
    await connectOnlineLobby();
  }
  if (!lobbyChannel) return;
  try {
    await lobbyChannel.send({
      type: 'broadcast',
      event: 'friend_event',
      payload: {
        ...payload,
        fromUserId: cloudState.user.id,
        fromName: String(cloudState.displayName || 'PLAYER').toUpperCase().slice(0, 20),
        fromColor: clientColor
      }
    });
  } catch (_) {}
}

let friendsLoadSeq = 0;

export async function loadFriendsList(silent = true) {
  if (!isBrowserOnline() || !cloudState.user) {
    if (!cloudState.user) clearFriendsState();
    return { ok: false, message: !cloudState.user ? 'SIGN IN TO VIEW FRIENDS' : 'NO INTERNET' };
  }
  const sb = await ensureSupabaseClient();
  if (!sb || !cloudState.user) return { ok: false, message: 'OFFLINE' };

  const seq = ++friendsLoadSeq;
  cloudState.friendsLoading = true;
  if (!silent) emitFriendsUpdated();

  try {
    const { data, error } = await sb.rpc('get_my_friends');
    if (seq !== friendsLoadSeq) return { ok: true, stale: true };
    cloudState.friendsLoading = false;
    if (error) {
      return { ok: false, message: formatAuthError(error, 'COULD NOT LOAD FRIENDS') };
    }
    const accepted = [];
    const incoming = [];
    const outgoing = [];
    const rows = Array.isArray(data) ? data : [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!r || !r.id || !r.friend_user_id) continue;
      const entry = {
        id: String(r.id),
        userId: String(r.friend_user_id),
        name: String(r.friend_name || 'PLAYER').toUpperCase().slice(0, 20),
        createdAt: r.created_at || '',
        updatedAt: r.updated_at || ''
      };
      if (r.status === 'accepted') accepted.push(entry);
      else if (r.direction === 'incoming') incoming.push(entry);
      else outgoing.push(entry);
    }
    cloudState.friends = accepted;
    cloudState.incomingFriendRequests = incoming;
    cloudState.outgoingFriendRequests = outgoing;
    cloudState.friendsLoaded = true;
    emitFriendsUpdated();
    return { ok: true, friends: accepted, incoming, outgoing };
  } catch (err) {
    if (seq === friendsLoadSeq) cloudState.friendsLoading = false;
    return { ok: false, message: formatAuthError(err, 'COULD NOT LOAD FRIENDS') };
  }
}

export async function searchPlayersByName(rawQuery) {
  if (!isBrowserOnline()) return { ok: false, results: [], message: 'NO INTERNET' };
  if (!cloudState.user) return { ok: false, needsAuth: true, results: [], message: 'SIGN IN TO ADD FRIENDS' };
  const clean = String(rawQuery || '').trim();
  if (!clean) return { ok: true, results: [] };

  const sb = await ensureSupabaseClient();
  if (!sb) return { ok: false, results: [], message: 'OFFLINE' };

  const map = new Map();
  const qLower = clean.toLowerCase();

  try {
    const { data, error } = await sb.rpc('search_players_by_name', { p_query: clean });
    if (!error && Array.isArray(data)) {
      for (let i = 0; i < data.length; i++) {
        const row = data[i];
        if (!row || !row.user_id || row.user_id === cloudState.user.id) continue;
        map.set(String(row.user_id), {
          userId: String(row.user_id),
          name: String(row.display_name || 'PLAYER').toUpperCase().slice(0, 20)
        });
      }
    }
  } catch (_) {}

  // Also include matching live online players in case a brand-new account hasn't synced its profile yet
  const online = Array.isArray(cloudState.onlinePlayers) ? cloudState.onlinePlayers : [];
  for (let i = 0; i < online.length; i++) {
    const p = online[i];
    if (!p || p.isSelf || !p.userId || p.userId === cloudState.user.id) continue;
    const nm = String(p.name || 'PLAYER').toUpperCase().slice(0, 20);
    if (!nm.toLowerCase().includes(qLower)) continue;
    if (!map.has(p.userId)) {
      map.set(p.userId, { userId: p.userId, name: nm });
    }
  }

  const results = Array.from(map.values()).slice(0, 12);
  return { ok: true, results };
}

export async function sendFriendRequest(targetUserId, targetName = 'PLAYER') {
  if (!isBrowserOnline()) return { ok: false, message: 'NO INTERNET' };
  if (!cloudState.user) return { ok: false, needsAuth: true, message: 'SIGN IN TO ADD FRIENDS' };
  const uid = String(targetUserId || '').trim();
  if (!uid || uid === cloudState.user.id) return { ok: false, message: 'INVALID PLAYER' };

  const cleanName = String(targetName || 'PLAYER').toUpperCase().slice(0, 20);
  const rel = getFriendRelation(uid);
  if (rel.kind === 'friend') {
    return { ok: true, already: true, message: `ALREADY FRIENDS WITH ${cleanName}` };
  }
  if (rel.kind === 'outgoing') {
    return { ok: true, already: true, message: `REQUEST ALREADY SENT TO ${cleanName}` };
  }
  if (rel.kind === 'incoming' && rel.id) {
    return acceptFriendRequest(rel.id, cleanName);
  }

  const sb = await ensureSupabaseClient();
  if (!sb) return { ok: false, message: 'OFFLINE' };

  try {
    const { data, error } = await sb
      .from('friendships')
      .insert({
        requester_id: cloudState.user.id,
        addressee_id: uid,
        status: 'pending'
      })
      .select('id, created_at')
      .single();

    if (error) {
      // Unique pair conflict (race condition: they may have just sent us a request!)
      if (String(error.code || '') === '23505') {
        await loadFriendsList(true);
        const refreshed = getFriendRelation(uid);
        if (refreshed.kind === 'incoming' && refreshed.id) {
          return acceptFriendRequest(refreshed.id, cleanName);
        }
        if (refreshed.kind === 'friend') {
          return { ok: true, already: true, message: `ALREADY FRIENDS WITH ${cleanName}` };
        }
        return { ok: true, already: true, message: `REQUEST ALREADY SENT TO ${cleanName}` };
      }
      return { ok: false, message: formatAuthError(error, 'COULD NOT SEND REQUEST') };
    }

    const friendshipId = data && data.id ? String(data.id) : '';
    const entry = {
      id: friendshipId,
      userId: uid,
      name: cleanName,
      createdAt: (data && data.created_at) || new Date().toISOString(),
      updatedAt: (data && data.created_at) || new Date().toISOString()
    };
    cloudState.outgoingFriendRequests = [
      entry,
      ...cloudState.outgoingFriendRequests.filter(x => x.userId !== uid)
    ];
    SFX.playButton('primary');
    showToast(`FRIEND REQUEST SENT TO ${cleanName}`);
    emitFriendsUpdated();
    broadcastFriendEvent({
      kind: 'request',
      friendshipId,
      targetUserId: uid,
      pingId: 'fr_' + (friendshipId || Date.now().toString(36))
    });
    return { ok: true, friendshipId, message: `FRIEND REQUEST SENT TO ${cleanName}` };
  } catch (err) {
    return { ok: false, message: formatAuthError(err, 'COULD NOT SEND REQUEST') };
  }
}

export async function acceptFriendRequest(friendshipId, fallbackName = 'PLAYER') {
  if (!isBrowserOnline()) return { ok: false, message: 'NO INTERNET' };
  if (!cloudState.user) return { ok: false, needsAuth: true, message: 'SIGN IN TO ACCEPT' };
  let fid = String(friendshipId || '').trim();
  const sb = await ensureSupabaseClient();
  if (!sb) return { ok: false, message: 'OFFLINE' };

  const reqEntry = cloudState.incomingFriendRequests.find(r => r.id === fid) || null;
  const pingEntry = cloudState.incomingFriendPings.find(p => p.friendshipId === fid || p.pingId === fid) || null;
  if (!fid && pingEntry && pingEntry.friendshipId) fid = pingEntry.friendshipId;
  if (!fid) return { ok: false, message: 'REQUEST NOT FOUND' };

  const friendName = String((reqEntry && reqEntry.name) || (pingEntry && pingEntry.fromName) || fallbackName || 'PLAYER').toUpperCase().slice(0, 20);
  const friendUserId = (reqEntry && reqEntry.userId) || (pingEntry && pingEntry.fromUserId) || '';

  try {
    const { error } = await sb
      .from('friendships')
      .update({ status: 'accepted' })
      .eq('id', fid)
      .eq('addressee_id', cloudState.user.id);

    if (error) {
      return { ok: false, message: formatAuthError(error, 'COULD NOT ACCEPT REQUEST') };
    }

    cloudState.incomingFriendPings = cloudState.incomingFriendPings.filter(
      p => p.friendshipId !== fid && (!friendUserId || p.fromUserId !== friendUserId)
    );
    emitWorldEvent('cloud:invites', {
      invites: cloudState.incomingInvites.slice(),
      friendPings: cloudState.incomingFriendPings.slice()
    });
    await loadFriendsList(true);
    SFX.playPickup();
    showToast(`FRIENDS WITH ${friendName}!`, { tone: 'success' });
    if (friendUserId) {
      broadcastFriendEvent({
        kind: 'accepted',
        friendshipId: fid,
        targetUserId: friendUserId
      });
    }
    return { ok: true, message: `FRIENDS WITH ${friendName}!` };
  } catch (err) {
    return { ok: false, message: formatAuthError(err, 'COULD NOT ACCEPT REQUEST') };
  }
}

async function deleteFriendshipRow(friendshipId, toastText) {
  if (!isBrowserOnline()) return { ok: false, message: 'NO INTERNET' };
  if (!cloudState.user) return { ok: false, needsAuth: true, message: 'SIGN IN FIRST' };
  const fid = String(friendshipId || '').trim();
  if (!fid) return { ok: false, message: 'NOT FOUND' };

  const sb = await ensureSupabaseClient();
  if (!sb) return { ok: false, message: 'OFFLINE' };

  const existing =
    cloudState.friends.find(x => x.id === fid) ||
    cloudState.incomingFriendRequests.find(x => x.id === fid) ||
    cloudState.outgoingFriendRequests.find(x => x.id === fid) ||
    null;
  const pingMatch = cloudState.incomingFriendPings.find(p => p.friendshipId === fid) || null;
  const targetUserId = (existing && existing.userId) || (pingMatch && pingMatch.fromUserId) || '';

  try {
    const { error } = await sb.from('friendships').delete().eq('id', fid);
    if (error) {
      return { ok: false, message: formatAuthError(error, 'COULD NOT UPDATE FRIENDS') };
    }
    cloudState.friends = cloudState.friends.filter(x => x.id !== fid);
    cloudState.incomingFriendRequests = cloudState.incomingFriendRequests.filter(x => x.id !== fid);
    cloudState.outgoingFriendRequests = cloudState.outgoingFriendRequests.filter(x => x.id !== fid);
    const prevPings = cloudState.incomingFriendPings.length;
    cloudState.incomingFriendPings = cloudState.incomingFriendPings.filter(
      p => p.friendshipId !== fid && (!targetUserId || p.fromUserId !== targetUserId)
    );
    SFX.playButton('soft');
    if (toastText) showToast(toastText);
    emitFriendsUpdated();
    if (cloudState.incomingFriendPings.length !== prevPings) {
      emitWorldEvent('cloud:invites', {
        invites: cloudState.incomingInvites.slice(),
        friendPings: cloudState.incomingFriendPings.slice()
      });
    }
    if (targetUserId) {
      broadcastFriendEvent({
        kind: 'removed',
        friendshipId: fid,
        targetUserId
      });
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, message: formatAuthError(err, 'COULD NOT UPDATE FRIENDS') };
  }
}

export function declineFriendRequest(friendshipId) {
  return deleteFriendshipRow(friendshipId, 'FRIEND REQUEST DECLINED');
}

export function cancelFriendRequest(friendshipId) {
  return deleteFriendshipRow(friendshipId, 'FRIEND REQUEST CANCELLED');
}

export function removeFriend(friendshipId, friendName = '') {
  const label = friendName ? `REMOVED ${String(friendName).toUpperCase()}` : 'FRIEND REMOVED';
  return deleteFriendshipRow(friendshipId, label);
}

export function dismissFriendPing(pingId) {
  const before = cloudState.incomingFriendPings.length;
  cloudState.incomingFriendPings = cloudState.incomingFriendPings.filter(p => p.pingId !== pingId);
  if (cloudState.incomingFriendPings.length !== before) {
    SFX.playButton('soft');
    emitWorldEvent('cloud:invites', {
      invites: cloudState.incomingInvites.slice(),
      friendPings: cloudState.incomingFriendPings.slice()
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

  if (targetPlayer && targetPlayer.userId) {
    sessionKickedUserIds.delete(targetPlayer.userId);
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

export async function createCurrentInviteLink() {
  if (!isBrowserOnline()) return { ok: false, message: 'NO INTERNET' };
  if (!cloudState.user) return { ok: false, needsAuth: true, message: 'SIGN IN TO COPY AN INVITE LINK' };

  const worldKind = getActiveWorldKind();
  const publishedId = getActivePublishedId();
  const worldName = getActiveReadableWorldName();
  let targetTopic = cloudState.instanceTopic;
  let targetMode = cloudState.instanceMode;

  // Ensure a live shareable instance so anyone opening the link lands directly with you!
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
    if (cloudState.instanceMode === 'private' || !targetTopic) {
      const sw = await setInstanceMode('party');
      if (!sw.ok) return sw;
      targetTopic = cloudState.instanceTopic;
      targetMode = 'party';
    }
  }

  const url = buildWorldShareUrl({
    worldKind,
    publishedId,
    instanceTopic: targetTopic,
    instanceMode: targetMode,
    worldName
  });
  if (!url) return { ok: false, message: 'COULD NOT BUILD INVITE LINK' };

  const label = worldKind === 'hub'
    ? 'HUB LINK COPIED!'
    : (targetMode === 'public' ? 'PUBLIC WORLD LINK COPIED!' : 'PARTY INVITE LINK COPIED!');
  return { ok: true, url, mode: targetMode, worldKind, label };
}

async function joinTargetLocation(target) {
  if (!isBrowserOnline()) return { ok: false, message: 'NO INTERNET' };
  if (!cloudState.user) return { ok: false, needsAuth: true, message: 'SIGN IN TO JOIN' };
  if (!target) return { ok: false, message: 'INVALID DESTINATION' };

  if (
    target.instanceTopic &&
    target.instanceTopic === cloudState.instanceTopic &&
    (cloudState.roomStatus === 'live' || cloudState.roomStatus === 'joining')
  ) {
    showToast('ALREADY IN THIS INSTANCE');
    return { ok: true, alreadyThere: true };
  }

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

  // 3. Personal World (joins host's live room & receives full live world!)
  if (target.instanceTopic) {
    // If opening a link to your own public personal world, warp locally & host it cleanly
    const ownPrefix = `user:${cloudState.user.id}:`;
    if (target.instanceTopic.startsWith(ownPrefix)) {
      const ownWid = target.instanceTopic.slice(ownPrefix.length);
      const ownWorld = state.worlds.find(w => w.id === ownWid);
      if (ownWorld) {
        if (state.activeWorldId !== ownWorld.id) {
          emitWorldEvent('world:warp-request', { worldId: ownWorld.id, useSpawn: true });
        }
        return joinInstanceRoom(target.instanceTopic, { mode: 'public', asHost: true, isHub: false });
      }
    }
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
function createPeerRecord(src) {
  const sx = Number.isFinite(Number(src && src.x)) ? Number(src.x) : player.x;
  const sy = Number.isFinite(Number(src && src.y)) ? Number(src.y) : player.y;
  return {
    id: src.peerId,
    userId: src.userId || '',
    name: String(src.name || 'PLAYER').slice(0, 20),
    color: src.color || '#7be098',
    areaName: String(src.areaName || 'WORLD 1').slice(0, 48),
    x: sx,
    y: sy,
    targetX: sx,
    targetY: sy,
    vx: Number(src.vx) || 0,
    vy: Number(src.vy) || 0,
    facing: src.facing < 0 ? -1 : 1,
    pose: typeof src.pose === 'string' ? src.pose : 'STAND',
    grounded: src.grounded !== false,
    climbing: Boolean(src.climbing),
    sitting: Boolean(src.sitting),
    laying: Boolean(src.laying),
    swimming: Boolean(src.swimming),
    dead: Boolean(src.dead),
    blinking: Boolean(src.blinking),
    blinkStartedAt: src.blinking ? state.uiTime : 0,
    talking: Boolean(src.talking),
    typing: Boolean(src.typing),
    creating: Boolean(src.creating),
    createLiveOn: src.createLiveOn !== undefined ? Boolean(src.createLiveOn) : Boolean(src.creating),
    talkUntil: 0,
    hurt: Boolean(src.hurt),
    swingTimer: src.swinging ? 0.22 : 0,
    climbAnimAcc: 0,
    createAnimAcc: 0,
    createBoostUntil: 0,
    createLive: null,
    createLiveRev: 0,
    lastCreateSparkAt: 0,
    bodyId: src.bodyId || null,
    wear: {
      BACK: (src.wear && src.wear.BACK) || null,
      BODY: (src.wear && src.wear.BODY) || null,
      FACE: (src.wear && src.wear.FACE) || null,
      HAT: (src.wear && src.wear.HAT) || null
    },
    holdId: src.holdId || null,
    mountId: src.mountId || null,
    mountTx: Number.isFinite(Number(src.mountTx)) ? Number(src.mountTx) : null,
    mountTy: Number.isFinite(Number(src.mountTy)) ? Number(src.mountTy) : null,
    motionId: src.motionId || null,
    motionStartAt: state.uiTime,
    motionDuration: 0,
    motionEmitter: { started: false, fxTick: 0 },
    compId: src.compId || null,
    compX: Number.isFinite(Number(src.compX)) ? Number(src.compX) : sx,
    compY: Number.isFinite(Number(src.compY)) ? Number(src.compY) : sy,
    compTargetX: Number.isFinite(Number(src.compX)) ? Number(src.compX) : sx,
    compTargetY: Number.isFinite(Number(src.compY)) ? Number(src.compY) : sy,
    compFacing: src.compFacing < 0 ? -1 : 1,
    compMarker: typeof src.compMarker === 'string' ? src.compMarker : 'DEFAULT',
    compMarkerStart: state.uiTime,
    avatarRev: Number(src.avatarRev) || 0,
    hydratedAvatarRev: 0,
    chatText: '',
    chatUntil: 0,
    noteText: '',
    noteUntil: 0,
    lastSeen: state.uiTime,
    lastMoveAt: -99
  };
}

function getMyAvatarSpec() {
  const w = state.equippedWearables || {};
  const wear = {
    BACK: w.BACK || null,
    BODY: w.BODY || null,
    FACE: w.FACE || null,
    HAT: w.HAT || null
  };
  const bodyId = state.equippedBodyId || null;
  const holdId = state.equippedHoldableId || null;
  const mountId = (runtime.mount && runtime.mount.id) || null;
  const motionId = state.activeMotionId || null;
  const compId = state.equippedDynamicId || null;
  const verOf = id => {
    if (!id) return '';
    const sp = getSpriteById(id);
    return sp ? `${id}@${sp.updatedAt || sp.createdAt || 1}` : id;
  };
  const sig = `${verOf(bodyId)}|${verOf(wear.BACK)}|${verOf(wear.BODY)}|${verOf(wear.FACE)}|${verOf(wear.HAT)}|${verOf(holdId)}|${verOf(mountId)}|${verOf(motionId)}|${verOf(compId)}`;
  if (sig !== lastAvatarSig) {
    lastAvatarSig = sig;
    myAvatarRev++;
  }
  return { bodyId, wear, holdId, mountId, motionId, compId, avatarRev: myAvatarRev };
}

function requestPeerAvatar(targetPeerId) {
  if (!isHangoutSocketLive() || !targetPeerId) return;
  const nowMs = Date.now();
  const prevAt = peerAvatarReqAt.get(targetPeerId) || 0;
  if (nowMs - prevAt < 2000) return;
  peerAvatarReqAt.set(targetPeerId, nowMs);
  sendHangoutBroadcast('request_avatars', { fromPeerId: clientPeerId, targetPeerId });
}

function broadcastMyAvatar(forceAllSprites = false, targetPeerId = '') {
  if (!isHangoutSocketLive()) return;
  const spec = getMyAvatarSpec();
  const equipIds = [
    spec.bodyId,
    spec.wear.BACK,
    spec.wear.BODY,
    spec.wear.FACE,
    spec.wear.HAT,
    spec.holdId,
    spec.mountId,
    spec.motionId,
    spec.compId
  ].filter(Boolean);

  const uniqueIds = Array.from(new Set(equipIds));
  const bundledSprites = [];
  let bytesBudget = 520000;
  for (let i = 0; i < uniqueIds.length; i++) {
    const id = uniqueIds[i];
    if (isBuiltinHubSpriteId(id)) continue;
    const sp = getSpriteById(id);
    if (!sp) continue;
    const ver = Number(sp.updatedAt || sp.createdAt || 1);
    if (!forceAllSprites && !targetPeerId && roomSentAvatarSprites.get(id) === ver) continue;
    const ser = serializeSprite(sp);
    if (!ser.creatorId) ser.creatorId = getCurrentCreatorId();
    if (!ser.creatorName) ser.creatorName = cloudState.displayName || 'PLAYER';
    const est = JSON.stringify(ser).length;
    if (est <= bytesBudget) {
      bundledSprites.push(ser);
      bytesBudget -= est;
      if (!targetPeerId) roomSentAvatarSprites.set(id, ver);
    }
  }

  const fullPayload = {
    peerId: clientPeerId,
    targetPeerId: targetPeerId || '',
    areaName: getCurrentAreaKey(),
    avatarRev: spec.avatarRev,
    bodyId: spec.bodyId,
    wear: spec.wear,
    holdId: spec.holdId,
    mountId: spec.mountId,
    motionId: spec.motionId,
    compId: spec.compId,
    sprites: bundledSprites
  };

  const encoded = JSON.stringify(fullPayload);
  if (encoded.length <= SYNC_CHUNK_SIZE) {
    sendHangoutBroadcast('avatar', fullPayload);
  } else {
    const transferId = 'av_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
    const total = Math.ceil(encoded.length / SYNC_CHUNK_SIZE);
    if (total > 36) return;
    const chRef = hangoutChannel;
    for (let idx = 0; idx < total; idx++) {
      const part = encoded.slice(idx * SYNC_CHUNK_SIZE, (idx + 1) * SYNC_CHUNK_SIZE);
      setTimeout(() => {
        if (!chRef || hangoutChannel !== chRef || !isHangoutSocketLive()) return;
        sendHangoutBroadcast('avatar_chunk', {
          transferId,
          peerId: clientPeerId,
          targetPeerId: targetPeerId || '',
          idx,
          total,
          part
        });
      }, idx * 18);
    }
  }
}

function applyIncomingAvatarPayload(payload) {
  if (!payload || !payload.peerId || payload.peerId === clientPeerId) return;
  if (payload.targetPeerId && payload.targetPeerId !== clientPeerId) return;

  if (Array.isArray(payload.sprites) && runtime.peerSprites) {
    for (let i = 0; i < payload.sprites.length; i++) {
      const rawSp = payload.sprites[i];
      if (!rawSp || !rawSp.id || isBuiltinHubSpriteId(rawSp.id)) continue;
      if (state.sprites.some(s => s && s.id === rawSp.id)) continue;
      const hydrated = sanitizeSprite(rawSp);
      if (hydrated) {
        hydrated._remoteLocked = !hydrated.allowClone;
        hydrated._fromPeer = true;
        runtime.peerSprites.set(hydrated.id, hydrated);
      }
    }
  }

  let peer = runtime.remotePeers.get(payload.peerId);
  if (!peer) {
    peer = createPeerRecord(payload);
    runtime.remotePeers.set(payload.peerId, peer);
  }
  peer.lastSeen = state.uiTime;
  if (payload.areaName && (state.uiTime - (peer.lastMoveAt || -99)) > 2.5) {
    peer.areaName = String(payload.areaName).slice(0, 48);
  }

  const prevBodyId = peer.bodyId;
  const prevMountId = peer.mountId;
  const wasHydrated = peer.hydratedAvatarRev > 0;

  peer.bodyId = payload.bodyId || null;
  peer.wear = {
    BACK: (payload.wear && payload.wear.BACK) || null,
    BODY: (payload.wear && payload.wear.BODY) || null,
    FACE: (payload.wear && payload.wear.FACE) || null,
    HAT: (payload.wear && payload.wear.HAT) || null
  };
  peer.holdId = payload.holdId || null;
  peer.mountId = payload.mountId || null;
  if (peer.motionId !== (payload.motionId || null)) {
    peer.motionId = payload.motionId || null;
    peer.motionStartAt = state.uiTime;
    peer.motionDuration = 0;
    peer.motionEmitter = { started: false, fxTick: 0 };
  }
  peer.compId = payload.compId || null;
  peer.avatarRev = Math.max(peer.avatarRev || 0, Number(payload.avatarRev) || 1);

  const equippedList = [
    peer.bodyId,
    peer.wear.BACK,
    peer.wear.BODY,
    peer.wear.FACE,
    peer.wear.HAT,
    peer.holdId,
    peer.mountId,
    peer.motionId,
    peer.compId
  ].filter(Boolean);
  const allResolved = equippedList.every(id => Boolean(getSpriteById(id)));
  peer.hydratedAvatarRev = allResolved ? peer.avatarRev : 0;

  // Play deferred large-CLIP Motion activation sound once the chunked peer Motion sprite finishes hydrating
  if (peer.pendingMotionSoundId) {
    const pendingAge = Date.now() - (peer.pendingMotionSoundAt || 0);
    if (pendingAge > 4500) {
      peer.pendingMotionSoundId = null;
      peer.pendingMotionSoundAt = 0;
    } else {
      const mSp = getSpriteById(peer.pendingMotionSoundId);
      if (mSp) {
        peer.pendingMotionSoundId = null;
        peer.pendingMotionSoundAt = 0;
        if (canSpawnRemoteCosmeticFx() && peer.areaName === getCurrentAreaKey() && mSp.motionOpts && mSp.motionOpts.sound) {
          const soundDist = Math.hypot((peer.x + TILE * 0.5) - player.x, (peer.y + TILE) - player.y);
          if (soundDist < TILE * 36) {
            const fbSnd = resolveMotionSoundPayload(mSp.motionOpts, getSpriteById);
            if (fbSnd && fbSnd.kind === 'custom' && fbSnd.soundOpts) {
              SFX.playCustomSound(fbSnd.soundOpts);
            } else if (fbSnd && fbSnd.kind === 'builtin' && fbSnd.soundName) {
              SFX.playInteractSound(fbSnd.soundName);
            }
          }
        }
      }
    }
  }

  // Subtle visual transform poof when a visible peer changes Body or Mount right in front of you
  if (wasHydrated && canSpawnRemoteCosmeticFx() && peer.areaName === getCurrentAreaKey() && (prevBodyId !== peer.bodyId || prevMountId !== peer.mountId)) {
    const newSp = (peer.bodyId && getSpriteById(peer.bodyId)) || (peer.mountId && getSpriteById(peer.mountId)) || null;
    const fx = getTileFxColors(newSp, peer.color || '#ffd48c');
    spawnBurstParticles(peer.x + TILE * 0.5, peer.y + TILE * 0.5, fx.light || '#ffd48c', 8, 52, fx.main || peer.color);
  }
}

function canSpawnRemoteCosmeticFx() {
  return !document.hidden && !isAnyModalOpen();
}

function syncRoomWorldStateToPeer(targetPeerId) {
  if (!isHangoutSocketLive()) return;
  const switches = [];
  for (const [k, on] of runtime.activators.entries()) {
    if (!on) continue;
    const sep = k.indexOf(',');
    if (sep <= 0) continue;
    const tx = parseInt(k.slice(0, sep), 10);
    const ty = parseInt(k.slice(sep + 1), 10);
    if (Number.isFinite(tx) && Number.isFinite(ty)) switches.push([tx, ty]);
  }
  if (switches.length === 0) return;
  sendHangoutBroadcast('world_action', {
    peerId: clientPeerId,
    targetPeerId: targetPeerId || '',
    areaName: getCurrentAreaKey(),
    kind: 'switch_snapshot',
    switches: switches.slice(0, 64)
  });
}

function applyRemoteWorldAction(payload) {
  if (!payload || !payload.peerId || payload.peerId === clientPeerId) return;
  if (payload.targetPeerId && payload.targetPeerId !== clientPeerId) return;
  const world = getActiveWorld();
  if (!world) return;
  if (payload.areaName && payload.areaName !== getCurrentAreaKey()) return;

  const peer = runtime.remotePeers.get(payload.peerId);
  const kind = payload.kind;
  const allowCosmeticFx = canSpawnRemoteCosmeticFx();

  if (kind === 'switch') {
    const tx = Math.round(Number(payload.tx));
    const ty = Math.round(Number(payload.ty));
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) return;
    toggleActivatorSwitch(world, tx, ty, {
      fromRemote: true,
      silent: !allowCosmeticFx,
      forceState: typeof payload.on === 'boolean' ? payload.on : undefined
    });
    return;
  }

  if (kind === 'switch_snapshot' && Array.isArray(payload.switches)) {
    for (let i = 0; i < payload.switches.length; i++) {
      const pair = payload.switches[i];
      if (!Array.isArray(pair) || pair.length < 2) continue;
      const tx = Math.round(Number(pair[0]));
      const ty = Math.round(Number(pair[1]));
      const k = tileKey(tx, ty);
      if (Number.isFinite(tx) && Number.isFinite(ty) && !runtime.activators.get(k)) {
        toggleActivatorSwitch(world, tx, ty, { fromRemote: true, forceState: true, silent: true });
      }
    }
    return;
  }

  if (kind === 'projectile') {
    if (peer) peer.swingTimer = 0.22;
    if (!allowCosmeticFx || state.mode !== 'PLAY') return;
    if (runtime.projectiles.length >= 28) runtime.projectiles.shift();
    runtime.projectiles.push({
      x: Number(payload.x) || 0,
      y: Number(payload.y) || 0,
      vx: Number(payload.vx) || 0,
      vy: Number(payload.vy) || 0,
      life: Math.min(2.0, Math.max(0.2, Number(payload.life) || 1.4)),
      color: String(payload.color || '#f28c38').slice(0, 24),
      bounces: Math.min(3, Math.max(0, Math.round(Number(payload.bounces) || 1))),
      fromRemote: true
    });
    const dist = Math.hypot((Number(payload.x) || 0) - player.x, (Number(payload.y) || 0) - player.y);
    if (dist < TILE * 22) SFX.playEmit();
    return;
  }

  if (kind === 'swing') {
    if (peer) peer.swingTimer = 0.22;
    if (allowCosmeticFx && payload.burst && Number.isFinite(Number(payload.x)) && Number.isFinite(Number(payload.y))) {
      spawnBurstParticles(Number(payload.x), Number(payload.y), payload.color || '#f28c38', 7, 46, payload.light || '#ffd48c');
    }
    return;
  }

  if (kind === 'splash') {
    if (!allowCosmeticFx) return;
    const sx = Number(payload.x);
    const sy = Number(payload.y);
    if (!Number.isFinite(sx) || !Number.isFinite(sy)) return;
    const imp = Number(payload.impact) || 0.65;
    spawnLiquidSplash(sx, sy, Boolean(payload.exiting), imp, payload.mode || 'surface', payload.colors || null);
    const dist = Math.hypot(sx - player.x, sy - player.y);
    if (dist < TILE * 36) SFX.playSplash(Boolean(payload.exiting), Math.max(0.25, imp * 0.72));
    return;
  }

  if (kind === 'bounce') {
    if (!allowCosmeticFx) return;
    const tx = Math.round(Number(payload.tx));
    const ty = Math.round(Number(payload.ty));
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) return;
    worldFX.bounceTimers.set(tileKey(tx, ty), 0.24);
    spawnBurstParticles((tx + 0.5) * TILE, (ty + 0.5) * TILE, payload.color || '#f28c38', 7, 54, payload.light || '#ffd48c');
    const dist = Math.hypot(tx * TILE - player.x, ty * TILE - player.y);
    if (dist < TILE * 34) SFX.playBounce(Boolean(payload.boost));
    return;
  }

  if (kind === 'crumble') {
    if (!allowCosmeticFx || state.mode !== 'PLAY') return;
    const tx = Math.round(Number(payload.tx));
    const ty = Math.round(Number(payload.ty));
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) return;
    const key = tileKey(tx, ty);
    if (!runtime.crumbling.has(key)) {
      runtime.crumbling.set(key, { state: 'shake', timer: 0.52 });
      const dist = Math.hypot(tx * TILE - player.x, ty * TILE - player.y);
      if (dist < TILE * 28) SFX.playCrumbleShake();
    }
    return;
  }

  if (kind === 'tile_anim') {
    const tx = Math.round(Number(payload.tx));
    const ty = Math.round(Number(payload.ty));
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) return;
    triggerTileAnim(payload.layer || 'main', tx, ty, 'INTERACT', true);
    return;
  }

  if (kind === 'sound_tile') {
    if (!allowCosmeticFx) return;
    const tx = Math.round(Number(payload.tx));
    const ty = Math.round(Number(payload.ty));
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) return;
    const info = getMainTileInfo(world, tx, ty);
    const sp = info && info.sp;
    const sFx = getTileFxColors(sp, '#f28c38');
    worldFX.interactRings.push({ x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE, timer: 0, maxTimer: 0.28 });
    spawnBurstParticles((tx + 0.5) * TILE, (ty + 0.5) * TILE, sFx.main, 6, 44, sFx.light);
    const sOpts = (sp && sp.soundOpts) || payload.soundOpts;
    if (sOpts) SFX.playCustomSound(sOpts);
    return;
  }

  if (kind === 'music_tile') {
    const tx = Math.round(Number(payload.tx));
    const ty = Math.round(Number(payload.ty));
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) return;
    const info = getMainTileInfo(world, tx, ty);
    const sp = info && info.sp;
    const mKey = (info && info.key) || tileKey(tx, ty);
    const mFx = getTileFxColors(sp, '#8ec8f6');
    if (payload.playing === false) {
      if (SFX.isCustomMusicPlaying() && SFX.getCustomMusicId() === mKey) {
        SFX.stopCustomMusic();
      }
      if (runtime.activeWorldMusicKey === mKey) runtime.activeWorldMusicKey = null;
    } else {
      if (sp && sp.musicOpts) {
        SFX.startCustomMusic(sp.musicOpts, mKey);
        runtime.activeWorldMusicKey = mKey;
      }
      if (allowCosmeticFx) {
        worldFX.interactRings.push({ x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE, timer: 0, maxTimer: 0.34 });
        spawnBurstParticles((tx + 0.5) * TILE, (ty + 0.5) * TILE, mFx.light, 9, 52, mFx.main);
      }
    }
    return;
  }

  if (kind === 'holder_sound') {
    if (!allowCosmeticFx) return;
    if (payload.soundOpts && typeof payload.soundOpts === 'object') {
      SFX.playCustomSound(payload.soundOpts);
    }
    if (peer) {
      worldFX.interactRings.push({ x: peer.x + TILE * 0.5, y: peer.y + TILE * 0.5, timer: 0, maxTimer: 0.26 });
    }
    return;
  }

  if (kind === 'holder_music') {
    const trackKey = String(payload.trackKey || '__holder_remote');
    if (payload.playing === false) {
      if (SFX.isCustomMusicPlaying() && SFX.getCustomMusicId() === trackKey) {
        SFX.stopCustomMusic();
      }
    } else if (payload.musicOpts && typeof payload.musicOpts === 'object') {
      SFX.startCustomMusic(payload.musicOpts, trackKey);
    }
    return;
  }

  if (kind === 'interact_say') {
    const txt = String(payload.text || '').trim().slice(0, 120);
    if (!txt) return;
    emitWorldEvent('peer:interact-say', {
      key: String(payload.key || 'int_remote'),
      wx: Number(payload.wx) || 0,
      wy: Number(payload.wy) || 0,
      text: txt,
      speaker: String(payload.speaker || 'NPC').slice(0, 24),
      font: payload.font || 'BLACKWHITE'
    });
    if (allowCosmeticFx) SFX.playPixoVoice((txt.length + Math.floor(state.uiTime * 10)) % 12);
    return;
  }

  if (kind === 'interact_sound') {
    if (!allowCosmeticFx) return;
    if (payload.soundOpts && typeof payload.soundOpts === 'object') {
      SFX.playCustomSound(payload.soundOpts);
    } else if (payload.soundName) {
      SFX.playInteractSound(payload.soundName);
    }
    return;
  }

  if (kind === 'interact_music') {
    const trackKey = String(payload.trackKey || 'int_remote');
    if (payload.musicOpts && typeof payload.musicOpts === 'object') {
      SFX.startCustomMusic(payload.musicOpts, trackKey);
      runtime.activeWorldMusicKey = trackKey;
    }
    return;
  }

  if (kind === 'interact_media') {
    const rawUrl = String(payload.url || '').slice(0, 320);
    const mode = (payload.mode === 'radio' || payload.mode === 'video') ? payload.mode : 'auto';
    const media = parseMediaLink(rawUrl, { preferAudio: mode === 'radio' });
    if (media) {
      if (isSameMediaPlaying(media)) return;
      const tx = Math.round(Number(payload.tx));
      const ty = Math.round(Number(payload.ty));
      const hasTile = Number.isFinite(tx) && Number.isFinite(ty);
      const curW = getActiveWorld();
      playMediaLink(media, {
        sourceName: String(payload.sourceName || 'RADIO').slice(0, 24),
        tx: hasTile ? tx : undefined,
        ty: hasTile ? ty : undefined,
        key: hasTile ? tileKey(tx, ty) : null,
        worldId: curW && curW.id,
        mode,
        silent: true
      });
      if (allowCosmeticFx && hasTile) {
        spawnBurstParticles((tx + 0.5) * TILE, (ty + 0.25) * TILE, '#42b2e6', 6, 42, '#ffffff');
      }
    }
    return;
  }

  if (kind === 'interact_stop_music') {
    SFX.stopCustomMusic();
    stopMediaPlayer();
    runtime.activeWorldMusicKey = null;
    return;
  }

  if (kind === 'interact_wire') {
    const tx = Math.round(Number(payload.tx));
    const ty = Math.round(Number(payload.ty));
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) return;
    const key = tileKey(tx, ty);
    const nextOn = Boolean(payload.on);
    if (nextOn) runtime.interactWireActive.add(key);
    else runtime.interactWireActive.delete(key);
    if (allowCosmeticFx) {
      SFX.playSwitch(nextOn);
      spawnBurstParticles((tx + 0.5) * TILE, (ty + 0.5) * TILE, nextOn ? '#5ee6a0' : '#f28c38', 6, 42, '#ffffff');
    }
    return;
  }

  if (kind === 'interact_frame') {
    const tx = Math.round(Number(payload.tx));
    const ty = Math.round(Number(payload.ty));
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) return;
    const idx = Math.max(0, Math.round(Number(payload.frame) || 0));
    runtime.interactFrames.set(tileKey(tx, ty), idx);
    return;
  }

  if (kind === 'collect') {
    const tx = Math.round(Number(payload.tx));
    const ty = Math.round(Number(payload.ty));
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) return;
    const key = tileKey(tx, ty);
    if (!runtime.collected.has(key)) runtime.collected.add(key);
    if (allowCosmeticFx) {
      spawnBurstParticles((tx + 0.5) * TILE, (ty + 0.5) * TILE, payload.color || '#f28c38', 10, 62, payload.light || '#ffd48c');
      SFX.playCollect();
    }
    return;
  }

  if (kind === 'explode') {
    const dyn = payload.key && runtime.dynamics ? runtime.dynamics.get(payload.key) : null;
    if (dyn && !dyn.exploded) {
      if (allowCosmeticFx) {
        detonateExplosive(world, dyn, true);
      } else {
        dyn.exploded = true;
        dyn.vx = 0;
        dyn.vy = 0;
        runtime.exploded.add(dyn.key);
        runtime.explosiveFuses.delete(dyn.key);
      }
      return;
    }
    if (!allowCosmeticFx) return;
    const ex = Number(payload.x);
    const ey = Number(payload.y);
    if (!Number.isFinite(ex) || !Number.isFinite(ey)) return;
    SFX.playExplosion(0.85);
    runtime.screenShake = Math.min(0.4, (runtime.screenShake || 0) + 0.22);
    if (runtime.shockwaves.length >= 12) runtime.shockwaves.shift();
    runtime.shockwaves.push({
      x: ex,
      y: ey,
      r: 3,
      maxR: TILE * 4.8,
      timer: 0,
      maxTimer: 0.34,
      color: payload.bright || '#ffd48c'
    });
    spawnBurstParticles(ex, ey, '#fff4df', 8, 95, '#ffb44c');
    spawnBurstParticles(ex, ey, payload.color || '#f28c38', 12, 130, '#e85a34');
    return;
  }

  if (kind === 'comp_action') {
    if (peer) {
      peer.compMarker = 'ACTION';
      peer.compMarkerStart = state.uiTime;
      if (allowCosmeticFx) {
        worldFX.interactRings.push({ x: peer.compX || peer.x + TILE * 0.5, y: peer.compY || peer.y, timer: 0, maxTimer: 0.26 });
      }
    }
    return;
  }

  if (kind === 'portal_fx' || kind === 'burst') {
    if (!allowCosmeticFx) return;
    const x = Number(payload.x);
    const y = Number(payload.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    spawnBurstParticles(x, y, payload.color || '#f28c38', Math.min(12, Number(payload.count) || 8), Number(payload.speed) || 58, payload.light || '#ffd48c');
    if (kind === 'portal_fx') {
      worldFX.interactRings.push({ x, y, timer: 0, maxTimer: 0.32 });
      const dist = Math.hypot(x - player.x, y - player.y);
      if (dist < TILE * 36) SFX.playPortal();
    }
    return;
  }

  if (kind === 'motion_fx') {
    const sid = typeof payload.spriteId === 'string' ? payload.spriteId : null;
    const mSp = sid ? getSpriteById(sid) : null;
    const dur = Number(payload.duration);
    if (peer) {
      if (sid) peer.motionId = sid;
      peer.motionStartAt = state.uiTime;
      peer.motionDuration = (Number.isFinite(dur) && dur > 0) ? dur : 0;
      peer.motionEmitter = { started: false, fxTick: 0 };
      if (sid && !mSp) {
        requestPeerAvatar(peer.id);
      }
    }
    if (!allowCosmeticFx) return;
    const mx = peer ? (peer.x + TILE * 0.5) : Number(payload.x);
    const my = peer ? (peer.y + TILE) : Number(payload.y);
    if (!Number.isFinite(mx) || !Number.isFinite(my)) return;
    const dir = Number(payload.facing) < 0 ? -1 : (peer && peer.facing < 0 ? -1 : 1);
    if (mSp) {
      const effCanvas = getMotionEffectCanvas(mSp);
      if (effCanvas) {
        const em = (peer && peer.motionEmitter) || { started: false, fxTick: 0 };
        tickMotionEmitter(em, effCanvas, mSp.size, mSp.motionOpts, runtime.motionEffects, mx, my, dir, 0, 0);
      }
    }
    if (payload.equipAnim) {
      const fx = getTileFxColors(mSp, (peer && peer.color) || '#ffd48c');
      spawnBurstParticles(mx, my - TILE * 0.5, fx.light || '#ffd48c', 8, 52, fx.main || (peer && peer.color) || '#f28c38');
      const dist = Math.hypot(mx - player.x, my - player.y);
      if (dist < TILE * 26) SFX.playBodyEquip('equip');
    }
    // Same-area peer Motion activation sound (custom inline soundOpts, built-in soundName, or chunked avatar fallback)
    const soundDist = Math.hypot(mx - player.x, my - player.y);
    if (soundDist < TILE * 36) {
      if (payload.soundOpts && typeof payload.soundOpts === 'object') {
        SFX.playCustomSound(payload.soundOpts);
      } else if (typeof payload.soundName === 'string' && payload.soundName) {
        SFX.playInteractSound(payload.soundName);
      } else if (mSp && mSp.motionOpts && mSp.motionOpts.sound) {
        const fbSnd = resolveMotionSoundPayload(mSp.motionOpts, getSpriteById);
        if (fbSnd && fbSnd.kind === 'custom' && fbSnd.soundOpts) {
          SFX.playCustomSound(fbSnd.soundOpts);
        } else if (fbSnd && fbSnd.kind === 'builtin' && fbSnd.soundName) {
          SFX.playInteractSound(fbSnd.soundName);
        }
      } else if (payload.hasCustomSound && peer && sid && !mSp) {
        peer.pendingMotionSoundId = sid;
        peer.pendingMotionSoundAt = Date.now();
        requestPeerAvatar(peer.id);
      }
    }
    return;
  }

  if (kind === 'motion_stop') {
    if (peer) {
      peer.motionId = null;
      peer.motionDuration = 0;
      peer.motionEmitter = { started: false, fxTick: 0 };
    }
    return;
  }

  if (kind === 'jump_dust') {
    if (!allowCosmeticFx) return;
    const x = Number(payload.x);
    const y = Number(payload.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    let dustColor = (typeof payload.color === 'string' && payload.color) ? payload.color : null;
    if (!dustColor) {
      const belowInfo = getMainTileInfo(world, Math.floor(x / TILE), Math.floor((y + 2) / TILE));
      if (belowInfo) dustColor = getTileFxColors(belowInfo, '#8a94a8').main;
    }
    const moveDir = Number(payload.facing) < 0 ? -1 : (peer && peer.facing < 0 ? -1 : 1);
    const surfSound = typeof payload.surfaceSound === 'string' ? payload.surfaceSound : 'DEFAULT';
    spawnRunDust(x, y, moveDir, surfSound, true, dustColor);
    const dist = Math.hypot(x - player.x, y - player.y);
    if (dist < TILE * 22) SFX.playJump(false, surfSound);
  }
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
  const nowMs = Date.now();
  for (const [dpid, dinfo] of recentBroadcastDepartures.entries()) {
    if (!dinfo || (nowMs - dinfo.at) > 6000) recentBroadcastDepartures.delete(dpid);
  }

  const prevGuestCouldBuild = !cloudState.isRoomHost && canLocalGuestBuildInRoom();
  let hostFoundInPresence = false;

  for (const key in pres) {
    const arr = pres[key];
    if (!Array.isArray(arr) || arr.length === 0) continue;
    const latest = arr[arr.length - 1];
    if (!latest || !latest.peerId) continue;
    if (latest.peerId !== clientPeerId && recentBroadcastDepartures.has(latest.peerId)) continue;
    if (latest.isHost && !cloudState.isRoomHost && !cloudState.isPublicHub) {
      hostFoundInPresence = true;
      hostSeenInRoom = true;
      hostMissingSince = 0;
      cloudState.hostPresent = true;
      if (latest.buildPolicy === 'owner' || latest.buildPolicy === 'editors' || latest.buildPolicy === 'open') {
        cloudState.roomBuildPolicy = latest.buildPolicy;
      } else if (latest.buildMode === 'view' || latest.buildMode === 'build') {
        cloudState.roomBuildPolicy = latest.buildMode === 'build' ? 'open' : 'owner';
      }
      if (Array.isArray(latest.editorUserIds)) {
        cloudState.roomEditorUserIds = latest.editorUserIds.filter(id => typeof id === 'string' && id);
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
        peer = createPeerRecord(latest);
        runtime.remotePeers.set(latest.peerId, peer);
      } else {
        peer.name = String(latest.name || peer.name).slice(0, 20);
        peer.color = latest.color || peer.color;
        // Never clobber a fresher live move areaName with a lagged pre-warp Presence areaName!
        if ((state.uiTime - (peer.lastMoveAt || -99)) > 3.0) {
          peer.areaName = String(latest.areaName || peer.areaName).slice(0, 48);
        }
        if (latest.bodyId !== undefined && !peer.hydratedAvatarRev) {
          peer.bodyId = latest.bodyId || null;
          peer.holdId = latest.holdId || null;
          peer.mountId = latest.mountId || null;
          peer.compId = latest.compId || null;
        }
      }
      if (Number(latest.avatarRev) > (peer.hydratedAvatarRev || 0)) {
        requestPeerAvatar(peer.id);
      }
    }
  }

  for (const pid of Array.from(runtime.remotePeers.keys())) {
    if (!activeIds.has(pid)) {
      const p = runtime.remotePeers.get(pid);
      // Immediately drop any peer who already broadcast departure; short grace period only for brand-new joiners
      if (!p || recentBroadcastDepartures.has(pid) || (state.uiTime - (p.lastSeen || 0)) > 2.5) {
        runtime.remotePeers.delete(pid);
      }
    }
  }
  cloudState.roomPeers = list;
  // Guest Host-Presence Watchdog: the instant the host leaves presence, lock building immediately!
  const activeW = getActiveWorld();
  const isPersonalGuest = Boolean(!cloudState.isRoomHost && !cloudState.isPublicHub && isVisitingWorld(activeW) && !activeW.isPublishedVisit);
  if (isPersonalGuest) {
    if (!hostFoundInPresence && hostSeenInRoom) {
      cloudState.hostPresent = false;
      if (!hostMissingSince) hostMissingSince = Date.now();
    }
    const nextGuestCanBuild = canLocalGuestBuildInRoom(activeW);
    cloudState.roomBuildMode = nextGuestCanBuild ? 'build' : 'view';
    if (prevGuestCouldBuild && !nextGuestCanBuild) {
      pendingOutgoingTileOps.clear();
      notifyEditAccessChanged(!cloudState.hostPresent ? 'HOST DISCONNECTED — VIEW ONLY' : 'BUILDING DISABLED BY HOST');
    } else if (!prevGuestCouldBuild && nextGuestCanBuild) {
      notifyEditAccessChanged();
    }
  }
  notifyCloudUI();
}

function isHangoutSocketLive() {
  if (!hangoutChannel || cloudState.roomStatus !== 'live') return false;
  if (hangoutChannel.state && hangoutChannel.state !== 'joined') return false;
  if (hangoutChannel.socket && typeof hangoutChannel.socket.isConnected === 'function' && !hangoutChannel.socket.isConnected()) {
    return false;
  }
  return true;
}

function sendHangoutBroadcast(event, payload) {
  if (!isHangoutSocketLive()) return false;
  try {
    hangoutChannel.send({ type: 'broadcast', event, payload });
    return true;
  } catch (_) {
    return false;
  }
}

function sendLobbyLeaveBroadcast(reason = 'logoff') {
  if (!lobbyChannel || !cloudState.user) return false;
  if (lobbyChannel.state && lobbyChannel.state !== 'joined') return false;
  try {
    lobbyChannel.send({
      type: 'broadcast',
      event: 'lobby_leave',
      payload: {
        userId: cloudState.user.id,
        peerId: clientPeerId,
        name: cloudState.displayName || 'PLAYER',
        reason
      }
    });
    return true;
  } catch (_) {
    return false;
  }
}

function broadcastMyPeerTransition(kind = 'enter', extra = null, targetChannel = null) {
  const ch = targetChannel || hangoutChannel;
  if (!ch) return false;
  if (!targetChannel && !isHangoutSocketLive()) return false;
  if (ch.state && ch.state !== 'joined') return false;
  const av = getMyAvatarSpec();
  const payload = {
    peerId: clientPeerId,
    userId: cloudState.user ? cloudState.user.id : '',
    name: cloudState.displayName || 'PLAYER',
    color: clientColor,
    areaName: getCurrentAreaKey(),
    kind,
    x: Math.round(player.x * 10) / 10,
    y: Math.round(player.y * 10) / 10,
    facing: player.facing,
    bodyId: av.bodyId,
    wear: av.wear,
    holdId: av.holdId,
    mountId: av.mountId,
    ...(extra || {})
  };
  try {
    ch.send({ type: 'broadcast', event: 'peer_fx', payload });
    return true;
  } catch (_) {
    return false;
  }
}

function broadcastRoomClosedOnChannel(ch, reason = 'host_left', message = '') {
  if (!ch || !cloudState.isRoomHost || cloudState.isPublicHub) return false;
  const curW = getActiveWorld();
  if (!curW || isHubWorld(curW) || isVisitingWorld(curW)) return false;
  try {
    ch.send({
      type: 'broadcast',
      event: 'room_closed',
      payload: {
        hostPeerId: clientPeerId,
        hostUserId: cloudState.user ? cloudState.user.id : '',
        reason: String(reason || 'host_left'),
        message: String(message || 'HOST LEFT THE WORLD').toUpperCase().slice(0, 48)
      }
    });
    return true;
  } catch (_) {
    return false;
  }
}

/* Synchronous instant logoff & WebSocket teardown when closing/reloading browser tab */
export function handleBrowserUnloadDisconnect() {
  if (unloadDisconnected) return;
  unloadDisconnected = true;
  if (!hangoutChannel && !lobbyChannel) return;
  try {
    if (hangoutChannel && isHangoutSocketLive()) {
      broadcastRoomClosedOnChannel(hangoutChannel, 'host_left', 'HOST LEFT THE WORLD');
      broadcastMyPeerTransition('logoff', { leavingRoom: true, reason: 'browser_close' }, hangoutChannel);
    }
  } catch (_) {}
  try {
    if (lobbyChannel && cloudState.user) {
      sendLobbyLeaveBroadcast('browser_close');
    }
  } catch (_) {}
  try {
    if (hangoutChannel && typeof hangoutChannel.untrack === 'function') {
      hangoutChannel.untrack();
    }
  } catch (_) {}
  try {
    if (lobbyChannel && typeof lobbyChannel.untrack === 'function') {
      lobbyChannel.untrack();
    }
  } catch (_) {}
  try {
    if (hangoutChannel && typeof hangoutChannel.unsubscribe === 'function') {
      hangoutChannel.unsubscribe();
    }
  } catch (_) {}
  try {
    if (lobbyChannel && typeof lobbyChannel.unsubscribe === 'function') {
      lobbyChannel.unsubscribe();
    }
  } catch (_) {}
  // Send a clean WebSocket Close frame (1000) right behind queued frames so Supabase Realtime
  // drops presence immediately instead of waiting for a 30-60s heartbeat timeout!
  try {
    if (supabaseClient && supabaseClient.realtime && typeof supabaseClient.realtime.disconnect === 'function') {
      supabaseClient.realtime.disconnect(1000, 'page_unload');
    }
  } catch (_) {}
}

async function trackHangoutPresence(force = false) {
  if (!isHangoutSocketLive()) return;
  const av = getMyAvatarSpec();
  const payload = {
    peerId: clientPeerId,
    userId: cloudState.user ? cloudState.user.id : '',
    name: cloudState.displayName || 'PLAYER',
    color: clientColor,
    areaName: getCurrentAreaKey(),
    x: Math.round(player.x * 10) / 10,
    y: Math.round(player.y * 10) / 10,
    facing: player.facing,
    bodyId: av.bodyId,
    holdId: av.holdId,
    mountId: av.mountId,
    compId: av.compId,
    avatarRev: av.avatarRev,
    isHost: Boolean(cloudState.isRoomHost),
    buildPolicy: (cloudState.isPublicHub || getActiveWorldKind() === 'published') ? 'owner' : cloudState.roomBuildPolicy,
    editorUserIds: (cloudState.isPublicHub || getActiveWorldKind() === 'published' || !cloudState.isRoomHost) ? [] : cloudState.roomEditorUserIds.slice(0, 64),
    buildMode: (cloudState.isPublicHub || getActiveWorldKind() === 'published') ? 'view' : (cloudState.roomBuildPolicy === 'open' ? 'build' : 'view'),
    onlineAt: Date.now()
  };
  const sig = `${payload.name}|${payload.areaName}|${payload.bodyId}|${payload.holdId}|${payload.mountId}|${payload.compId}|${payload.avatarRev}|${payload.isHost ? 1 : 0}|${payload.buildPolicy}|${payload.editorUserIds.join(',')}`;
  if (!force && sig === lastHangoutTrackSig) return;
  const now = Date.now();
  const waitMs = 1200 - (now - lastHangoutTrackAt);
  if (!force && waitMs > 0) {
    if (!hangoutTrackTimer) {
      hangoutTrackTimer = setTimeout(() => {
        hangoutTrackTimer = null;
        trackHangoutPresence(false);
      }, waitMs + 40);
    }
    return;
  }
  clearTimeout(hangoutTrackTimer);
  hangoutTrackTimer = null;
  lastHangoutTrackAt = now;
  try {
    const res = await hangoutChannel.track(payload);
    if (res === 'ok' || res === undefined) {
      lastHangoutTrackSig = sig;
    } else {
      lastHangoutTrackSig = '';
      if (!hangoutTrackTimer) {
        hangoutTrackTimer = setTimeout(() => {
          hangoutTrackTimer = null;
          trackHangoutPresence(true);
        }, 2500);
      }
    }
  } catch (_) {
    lastHangoutTrackSig = '';
  }
}

function clearWorldSyncTimers() {
  clearTimeout(worldSyncRetryTimer);
  worldSyncRetryTimer = null;
  clearTimeout(worldSyncTimeoutTimer);
  worldSyncTimeoutTimer = null;
  awaitingHostWorldSync = false;
}

export async function leaveHangoutRoom(silent = false, keepPublishedWorld = false, opts = null) {
  roomTransitionSeq++;
  roomLiveAt = 0;
  knownRoomPeerIds.clear();
  recentBroadcastDepartures.clear();
  clearTimeout(roomReconnectTimer);
  roomReconnectTimer = null;
  clearWorldSyncTimers();
  pendingAreaChunks.clear();

  const o = opts || {};
  const depKind = o.departureKind || 'leave';
  const flushMs = Number.isFinite(o.flushMs) ? o.flushMs : 55;

  const curWorld = getActiveWorld();
  const wasPublishedVisit = Boolean(curWorld && curWorld.isPublishedVisit);
  const wasPersonalVisit = isVisitingWorld(curWorld) && !wasPublishedVisit;
  const wasPublicHub = Boolean(cloudState.isPublicHub);
  const wasPersonalHost = Boolean(cloudState.isRoomHost && !wasPublicHub && !wasPublishedVisit && !wasPersonalVisit);

  const chToRemove = hangoutChannel;
  const wasLive = Boolean(chToRemove && isHangoutSocketLive());
  if (wasLive && wasPersonalHost && !o.skipRoomClose) {
    broadcastRoomClosedOnChannel(chToRemove, o.closeReason || 'host_left', o.closeMessage || 'HOST LEFT THE WORLD');
  }
  if (wasLive && (Date.now() - lastDepartureBroadcastAt) > 900) {
    broadcastMyPeerTransition(depKind, {
      leavingRoom: true,
      color: o.color,
      light: o.light
    }, chToRemove);
    lastDepartureBroadcastAt = Date.now();
    const waitMs = wasPersonalHost && !o.skipRoomClose ? Math.max(flushMs, 75) : flushMs;
    if (waitMs > 0) {
      await new Promise(resolve => setTimeout(resolve, waitMs));
    }
  } else if (wasLive && wasPersonalHost && !o.skipRoomClose) {
    await new Promise(resolve => setTimeout(resolve, 75));
  }
  hangoutChannel = null;
  if (chToRemove && supabaseClient) {
    try {
      await chToRemove.untrack();
      await supabaseClient.removeChannel(chToRemove);
    } catch (_) {}
  }

  roomSentSpriteStamps.clear();
  roomSentAvatarSprites.clear();
  pendingAvatarChunks.clear();
  pendingSpriteChunks.clear();
  pendingRemoteTilesBySprite.clear();
  spriteReqAt.clear();
  peerAvatarReqAt.clear();
  pendingOutgoingTileOps.clear();
  clearTimeout(outgoingTileFlushTimer);
  outgoingTileFlushTimer = null;
  clearTimeout(spriteDeleteSyncTimer);
  spriteDeleteSyncTimer = null;
  clearTimeout(hangoutTrackTimer);
  hangoutTrackTimer = null;
  lastHangoutTrackSig = '';
  hostWorldRev = 1;
  guestAppliedWorldRev = 0;
  guestRevDriftSince = 0;
  lastAutoWorldSyncReqAt = 0;
  if (runtime.peerSprites) runtime.peerSprites.clear();
  cloudState.roomCode = '';
  cloudState.instanceTopic = '';
  lastRoomJoinSpec = null;
  cloudState.instanceMode = 'private';
  cloudState.instanceHostUserId = '';
  cloudState.instanceHostName = '';
  cloudState.roomStatus = 'idle';
  cloudState.isRoomHost = false;
  cloudState.isPublicHub = false;
  cloudState.hostPresent = false;
  cloudState.hostedRootWorldId = '';
  cloudState.roomBuildPolicy = 'owner';
  cloudState.roomEditorUserIds = [];
  cloudState.roomBuildMode = 'view';
  hostSeenInRoom = false;
  hostMissingSince = 0;
  sessionKickedUserIds.clear();
  cloudState.roomPeers = [];
  runtime.remotePeers.clear();
  peerCreateReqAt.clear();
  lastCreateLiveSig = '';
  clearTimeout(createLiveTrailingTimer);
  createLiveTrailingTimer = null;

  if (!keepPublishedWorld) {
    if (!wasPublishedVisit && runtime.remoteSprites) runtime.remoteSprites.clear();
    if (wasPersonalVisit) runtime.visitingWorld = null;
  }

  trackOnlineLobbyPresence();
  notifyEditAccessChanged();
  notifyCloudUI();

  if ((wasPersonalVisit && isVisitingWorld(state.activeWorldId)) || (!silent && wasPublicHub && isHubWorld(state.activeWorldId))) {
    const home = getHomePersonalWorld();
    if (home) {
      emitWorldEvent('world:warp-request', {
        worldId: home.id,
        toast: o.returnToast || (!silent ? 'RETURNED HOME' : undefined)
      });
    }
  }
}

function getRoomSpriteStamp(sp) {
  if (!sp) return '';
  const fc = Array.isArray(sp.frames) ? sp.frames.length : 0;
  return `${sp.updatedAt || 0}|${sp.type || ''}|${sp.subType || ''}|${sp.size || TILE}|${fc}|${sp.name || ''}|${sp.allowClone ? 1 : 0}`;
}

function canBroadcastWorldEdits() {
  if (!isHangoutSocketLive()) return false;
  const world = getActiveWorld();
  if (!world || cloudState.isPublicHub || isHubWorld(world) || world.isPublishedVisit) return false;
  if (cloudState.isRoomHost) return !isVisitingWorld(world);
  return canLocalGuestBuildInRoom(world);
}

function isSpriteUsedInWorld(world, spriteId) {
  if (!world || !spriteId) return false;
  if (world.bgmSpriteId === spriteId) return true;
  if (world.layers) {
    for (const layerName of ['bg', 'main', 'fg']) {
      const m = world.layers[layerName];
      if (!m) continue;
      for (const k in m) {
        if (m[k] === spriteId) return true;
      }
    }
  }
  return false;
}

function broadcastRoomSprite(spriteId, targetPeerId = '', force = false) {
  if (!isHangoutSocketLive() || !spriteId || spriteId === STARTER_TILE_ID || isBuiltinHubSpriteId(spriteId)) return false;
  const sp = getSpriteById(spriteId);
  if (!sp) return false;
  const stamp = getRoomSpriteStamp(sp);
  if (!force && !targetPeerId && roomSentSpriteStamps.get(spriteId) === stamp) return false;

  const ser = serializeSprite(sp);
  if (!ser.creatorId) ser.creatorId = getCurrentCreatorId();
  if (!ser.creatorName) ser.creatorName = cloudState.displayName || 'PLAYER';
  roomSentSpriteStamps.set(spriteId, stamp);

  const payload = {
    peerId: clientPeerId,
    targetPeerId: targetPeerId || '',
    spriteId,
    stamp,
    sprite: ser
  };
  const encoded = JSON.stringify(payload);
  if (encoded.length <= SYNC_CHUNK_SIZE) {
    return sendHangoutBroadcast('sprite_sync', payload);
  }
  const transferId = 'sp_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
  const total = Math.ceil(encoded.length / SYNC_CHUNK_SIZE);
  if (total > 32) return false;
  const chRef = hangoutChannel;
  for (let idx = 0; idx < total; idx++) {
    const part = encoded.slice(idx * SYNC_CHUNK_SIZE, (idx + 1) * SYNC_CHUNK_SIZE);
    setTimeout(() => {
      if (!chRef || hangoutChannel !== chRef || !isHangoutSocketLive()) return;
      sendHangoutBroadcast('sprite_chunk', {
        transferId,
        peerId: clientPeerId,
        targetPeerId: targetPeerId || '',
        idx,
        total,
        part
      });
    }, idx * 18);
  }
  return true;
}

function requestMissingRoomSprite(spriteId) {
  if (!isHangoutSocketLive() || !spriteId || spriteId === STARTER_TILE_ID || isBuiltinHubSpriteId(spriteId)) return;
  const now = Date.now();
  const prev = spriteReqAt.get(spriteId) || 0;
  if (now - prev < 1500) return;
  spriteReqAt.set(spriteId, now);
  sendHangoutBroadcast('request_sprite', {
    fromPeerId: clientPeerId,
    spriteId
  });
}

function hydrateRemoteRoomSprite(rawSp, stamp = '') {
  if (!rawSp || !rawSp.id || isBuiltinHubSpriteId(rawSp.id)) return null;
  // Never overwrite a local sprite the player owns in their own library
  if (state.sprites.some(s => s && s.id === rawSp.id)) return getSpriteById(rawSp.id);
  const hydrated = sanitizeSprite(rawSp);
  if (!hydrated) return null;
  hydrated._remoteLocked = !hydrated.allowClone;
  hydrated._fromRoom = true;
  hydrated._syncStamp = stamp || getRoomSpriteStamp(hydrated);
  runtime.remoteSprites.set(hydrated.id, hydrated);
  return hydrated;
}

function applyIncomingRoomSprite(payload) {
  if (!payload || !payload.peerId || payload.peerId === clientPeerId || !payload.sprite) return;
  if (payload.targetPeerId && payload.targetPeerId !== clientPeerId) return;
  const world = getActiveWorld();
  if (!world || isHubWorld(world) || cloudState.isPublicHub || world.isPublishedVisit) return;
  const hydrated = hydrateRemoteRoomSprite(payload.sprite, payload.stamp || '');
  if (!hydrated) return;

  const queued = pendingRemoteTilesBySprite.get(hydrated.id);
  if (queued && queued.length > 0) {
    pendingRemoteTilesBySprite.delete(hydrated.id);
    applyRemoteTileOps(queued, null, 0);
  }
  invalidateBgEffectIndex();
  syncRuntimeEntities(world, false);
}

function applyRemoteTileOps(ops, inlineSprites = null, incomingWorldRev = 0) {
  const world = getActiveWorld();
  if (!world || isHubWorld(world) || cloudState.isPublicHub || world.isPublishedVisit) return;
  if (!Array.isArray(ops) || ops.length === 0) return;

  let hydratedAny = false;
  if (inlineSprites && typeof inlineSprites === 'object') {
    for (const sid in inlineSprites) {
      const raw = inlineSprites[sid];
      if (!raw || !raw.id) continue;
      if (hydrateRemoteRoomSprite(raw)) hydratedAny = true;
    }
  }

  const allowTileFx = canSpawnRemoteCosmeticFx();
  const perTileFx = allowTileFx && ops.length <= 4;
  let placedCount = 0;
  let erasedCount = 0;
  let touchedBg = false;

  isApplyingRemoteTile = true;
  try {
    for (let i = 0; i < ops.length; i++) {
      const op = ops[i];
      if (!op) continue;
      const tx = Math.round(Number(op.tx));
      const ty = Math.round(Number(op.ty));
      if (!Number.isFinite(tx) || !Number.isFinite(ty)) continue;

      if (op.action === 'place' && op.spriteId) {
        const sid = op.spriteId;
        const existingSp = sid === STARTER_TILE_ID ? true : getSpriteById(sid);
        if (!existingSp) {
          let list = pendingRemoteTilesBySprite.get(sid);
          if (!list) {
            list = [];
            pendingRemoteTilesBySprite.set(sid, list);
          }
          if (list.length < 256) list.push(op);
          requestMissingRoomSprite(sid);
          continue;
        }
        if (
          sid !== STARTER_TILE_ID &&
          existingSp &&
          existingSp._fromRoom &&
          op.spriteStamp &&
          existingSp._syncStamp &&
          existingSp._syncStamp !== op.spriteStamp
        ) {
          requestMissingRoomSprite(sid);
        }
        if (placeTileAt(tx, ty, sid, perTileFx, Number(op.orient) || 0, true)) {
          placedCount++;
          if (op.layer === 'bg') touchedBg = true;
        }
      } else if (op.action === 'erase') {
        const forcedLayer = (op.layer === 'bg' || op.layer === 'main' || op.layer === 'fg') ? op.layer : null;
        if (eraseTileAt(tx, ty, perTileFx, true, forcedLayer)) {
          erasedCount++;
          if (forcedLayer === 'bg') touchedBg = true;
        }
      }
    }
  } finally {
    isApplyingRemoteTile = false;
  }

  if (allowTileFx && !perTileFx && (placedCount > 0 || erasedCount > 0)) {
    if (placedCount >= erasedCount) SFX.playPlaceBlock(touchedBg);
    else SFX.playCookieCrunch();
  }
  if (hydratedAny || placedCount > 0 || erasedCount > 0) {
    if (hydratedAny || !perTileFx) {
      if (touchedBg || hydratedAny) invalidateBgEffectIndex();
      syncRuntimeEntities(world, false);
    }
    if (!isVisitingWorld(world)) {
      if (cloudState.isRoomHost) hostWorldRev++;
      scheduleWorldAutoSave(false);
    }
  }
  if (!cloudState.isRoomHost && Number(incomingWorldRev) > 0) {
    guestAppliedWorldRev = Math.max(guestAppliedWorldRev, Number(incomingWorldRev));
    guestRevDriftSince = 0;
  }
}

function flushOutgoingTileOps() {
  clearTimeout(outgoingTileFlushTimer);
  outgoingTileFlushTimer = null;
  if (pendingOutgoingTileOps.size === 0) return;
  if (!canBroadcastWorldEdits()) {
    pendingOutgoingTileOps.clear();
    return;
  }
  const allOps = Array.from(pendingOutgoingTileOps.values());
  pendingOutgoingTileOps.clear();
  const areaName = getCurrentAreaKey();
  const myName = cloudState.displayName || 'PLAYER';
  const maxPerPacket = 48;

  for (let start = 0; start < allOps.length; start += maxPerPacket) {
    const slice = allOps.slice(start, start + maxPerPacket);
    const inlineSprites = {};
    let inlineBudget = 34000;
    const opsOut = [];

    for (let i = 0; i < slice.length; i++) {
      const op = slice[i];
      const out = {
        action: op.action,
        tx: op.tx,
        ty: op.ty,
        layer: op.layer || undefined,
        spriteId: op.spriteId || null,
        orient: op.orient || 0
      };
      if (op.action === 'place' && op.spriteId && op.spriteId !== STARTER_TILE_ID && !isBuiltinHubSpriteId(op.spriteId)) {
        const sp = getSpriteById(op.spriteId);
        if (sp) {
          const stamp = getRoomSpriteStamp(sp);
          out.spriteStamp = stamp;
          if (roomSentSpriteStamps.get(op.spriteId) !== stamp && !inlineSprites[op.spriteId]) {
            const ser = serializeSprite(sp);
            if (!ser.creatorId) ser.creatorId = getCurrentCreatorId();
            if (!ser.creatorName) ser.creatorName = myName;
            const est = JSON.stringify(ser).length;
            if (est <= 28000 && est <= inlineBudget) {
              inlineSprites[op.spriteId] = ser;
              inlineBudget -= est;
              roomSentSpriteStamps.set(op.spriteId, stamp);
            } else {
              // Large sprite (animated / 32px / big prop) -> stream via chunked sprite_sync!
              broadcastRoomSprite(op.spriteId, '', true);
            }
          }
        }
      }
      opsOut.push(out);
    }

    const hasSprites = Object.keys(inlineSprites).length > 0;
    sendHangoutBroadcast('tile_batch', {
      peerId: clientPeerId,
      userId: cloudState.user ? cloudState.user.id : '',
      name: myName,
      areaName,
      worldRev: cloudState.isRoomHost ? hostWorldRev : 0,
      ops: opsOut,
      sprites: hasSprites ? inlineSprites : undefined
    });
  }
}

function queueOutgoingTileOp(op) {
  if (isApplyingRemoteTile || !op) return;
  const world = getActiveWorld();
  if (!world || cloudState.isPublicHub || isHubWorld(world) || world.isPublishedVisit) return;
  if (cloudState.isRoomHost && !isVisitingWorld(world)) {
    hostWorldRev++;
  }
  if (!canBroadcastWorldEdits()) return;
  const tx = Math.round(Number(op.tx));
  const ty = Math.round(Number(op.ty));
  if (!Number.isFinite(tx) || !Number.isFinite(ty)) return;
  const layer = (op.layer === 'bg' || op.layer === 'main' || op.layer === 'fg') ? op.layer : 'main';
  pendingOutgoingTileOps.set(`${layer}:${tx},${ty}`, {
    action: op.action === 'erase' ? 'erase' : 'place',
    tx,
    ty,
    layer,
    spriteId: op.action === 'place' ? (op.spriteId || null) : null,
    orient: Number(op.orient) || 0
  });
  if (pendingOutgoingTileOps.size >= 48) {
    flushOutgoingTileOps();
  } else if (!outgoingTileFlushTimer) {
    outgoingTileFlushTimer = setTimeout(flushOutgoingTileOps, 22);
  }
}

function broadcastWorldMeta() {
  if (!cloudState.isRoomHost || cloudState.isPublicHub) return;
  const world = getActiveWorld();
  if (!world || isHubWorld(world) || isVisitingWorld(world)) return;
  hostWorldRev++;
  if (!isHangoutSocketLive()) return;
  if (world.bgmSpriteId) {
    broadcastRoomSprite(world.bgmSpriteId, '', false);
  }
  sendHangoutBroadcast('world_meta', {
    peerId: clientPeerId,
    worldLabel: String(world.name || 'WORLD').toUpperCase().slice(0, 24),
    areaKey: getCurrentAreaKey(),
    areaName: getCurrentAreaKey(),
    worldRev: hostWorldRev,
    wires: Array.isArray(world.wires) ? world.wires : [],
    joints: Array.isArray(world.joints) ? world.joints : [],
    spawn: world.spawn || { x: 0, y: 0 },
    bgmSpriteId: world.bgmSpriteId || null,
    gravityScale: sanitizeWorldGravity(world.gravityScale)
  });
}

function applyIncomingAreaSyncPayload(payload) {
  if (!payload || !payload.peerId || payload.peerId === clientPeerId) return;
  if (!payload.layers || typeof payload.layers !== 'object') return;
  if (cloudState.isRoomHost || cloudState.isPublicHub) return;
  if (payload.targetPeerId && payload.targetPeerId !== clientPeerId) return;

  clearWorldSyncTimers();

  // Hydrate all shared sprites into ephemeral runtime.remoteSprites — protects locked creations from theft!
  const prevVisiting = runtime.visitingWorld;
  const canonicalAreaKey = String(payload.areaKey || payload.areaName || payload.worldLabel || 'WORLD').trim().toUpperCase();
  const sameVisitingArea = Boolean(
    state.activeWorldId === VISITING_WORLD_ID &&
    prevVisiting &&
    !prevVisiting.isPublishedVisit &&
    prevVisiting.hostPeerId === payload.peerId &&
    prevVisiting.areaKey === canonicalAreaKey
  );
  if (runtime.remoteSprites && !sameVisitingArea) runtime.remoteSprites.clear();
  if (Array.isArray(payload.sprites)) {
    for (let i = 0; i < payload.sprites.length; i++) {
      const rawSp = payload.sprites[i];
      if (!rawSp || !rawSp.id) continue;
      hydrateRemoteRoomSprite(rawSp);
    }
  }
  pendingRemoteTilesBySprite.clear();

  const hostLabel = String(payload.name || 'FRIEND').trim().toUpperCase().slice(0, 18);
  const areaLabel = String(payload.worldLabel || payload.areaName || 'WORLD').trim().toUpperCase().slice(0, 24);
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

  sanitized.id = VISITING_WORLD_ID;
  sanitized.isVisiting = true;
  sanitized.isPublishedVisit = false;
  sanitized.hostPeerId = payload.peerId;
  sanitized.hostUserId = payload.hostUserId || cloudState.instanceHostUserId || '';
  sanitized.hostName = hostLabel;
  sanitized.areaKey = canonicalAreaKey;
  runtime.visitingWorld = sanitized;
  cloudState.hostPresent = true;
  hostSeenInRoom = true;
  hostMissingSince = 0;
  if (payload.buildPolicy === 'owner' || payload.buildPolicy === 'editors' || payload.buildPolicy === 'open') {
    cloudState.roomBuildPolicy = payload.buildPolicy;
  }
  if (Array.isArray(payload.editorUserIds)) {
    cloudState.roomEditorUserIds = payload.editorUserIds.filter(id => typeof id === 'string' && id);
  }
  cloudState.roomBuildMode = canLocalGuestBuildInRoom(sanitized) ? 'build' : 'view';
  state.gravityScale = hostGrav;
  guestAppliedWorldRev = Math.max(sameVisitingArea ? guestAppliedWorldRev : 0, Number(payload.worldRev) || 0);
  guestRevDriftSince = 0;
  notifyEditAccessChanged();
  notifyCloudUI();

  if (sameVisitingArea) {
    invalidateBgEffectIndex();
    syncWiredTargets(runtime.visitingWorld);
    syncRuntimeEntities(runtime.visitingWorld, true);
    updateTopUI();
    updatePhysUI();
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
  const isJoiningRoomNow = cloudState.roomStatus === 'joining' && (!hangoutChannel || !hangoutChannel.state || hangoutChannel.state === 'joining');
  if (
    retryAttempt === 0 &&
    hangoutChannel &&
    cloudState.instanceTopic === topic &&
    cloudState.isRoomHost === asHost &&
    (isHangoutSocketLive() || isJoiningRoomNow)
  ) {
    cloudState.instanceMode = mode;
    trackHangoutPresence();
    trackOnlineLobbyPresence();
    return { ok: true, topic };
  }

  const mySeq = ++roomTransitionSeq;
  roomLiveAt = 0;
  knownRoomPeerIds.clear();
  recentBroadcastDepartures.clear();
  clearTimeout(roomReconnectTimer);
  roomReconnectTimer = null;
  clearWorldSyncTimers();
  pendingAreaChunks.clear();

  const prevCh = hangoutChannel;
  const prevWasLive = Boolean(prevCh && isHangoutSocketLive());
  const prevWasPersonalHost = Boolean(cloudState.isRoomHost && !cloudState.isPublicHub && getActiveWorldKind() === 'personal');
  if (prevWasLive && prevWasPersonalHost && !o.skipPrevRoomClose) {
    broadcastRoomClosedOnChannel(prevCh, o.closeReason || 'host_left', o.closeMessage || 'HOST LEFT THE WORLD');
  }
  if (prevWasLive && (Date.now() - lastDepartureBroadcastAt) > 900) {
    broadcastMyPeerTransition(o.departureKind || 'leave', { leavingRoom: true }, prevCh);
    lastDepartureBroadcastAt = Date.now();
    await new Promise(resolve => setTimeout(resolve, prevWasPersonalHost && !o.skipPrevRoomClose ? 75 : 45));
  } else if (prevWasLive && prevWasPersonalHost && !o.skipPrevRoomClose) {
    await new Promise(resolve => setTimeout(resolve, 75));
  }
  hangoutChannel = null;
  if (prevCh && supabaseClient) {
    try {
      await prevCh.untrack();
      await supabaseClient.removeChannel(prevCh);
    } catch (_) {}
  }
  if (mySeq !== roomTransitionSeq) return { ok: false, cancelled: true };

  roomSentSpriteStamps.clear();
  roomSentAvatarSprites.clear();
  pendingAvatarChunks.clear();
  pendingSpriteChunks.clear();
  pendingRemoteTilesBySprite.clear();
  spriteReqAt.clear();
  peerAvatarReqAt.clear();
  pendingOutgoingTileOps.clear();
  clearTimeout(outgoingTileFlushTimer);
  outgoingTileFlushTimer = null;
  clearTimeout(spriteDeleteSyncTimer);
  spriteDeleteSyncTimer = null;
  clearTimeout(hangoutTrackTimer);
  hangoutTrackTimer = null;
  lastHangoutTrackSig = '';
  hostWorldRev = 1;
  guestAppliedWorldRev = 0;
  guestRevDriftSince = 0;
  lastAutoWorldSyncReqAt = 0;
  if (runtime.peerSprites) runtime.peerSprites.clear();
  runtime.remotePeers.clear();
  peerCreateReqAt.clear();
  lastCreateLiveSig = '';
  clearTimeout(createLiveTrailingTimer);
  createLiveTrailingTimer = null;
  cloudState.roomCode = topic;
  cloudState.instanceTopic = topic;
  lastRoomJoinSpec = { topic, opts: { ...o } };
  cloudState.instanceMode = mode;
  cloudState.instanceHostUserId = asHost ? cloudState.user.id : String(o.hostUserId || '');
  cloudState.instanceHostName = asHost ? String(cloudState.displayName || 'PLAYER').toUpperCase().slice(0, 20) : String(o.hostName || '').toUpperCase().slice(0, 20);
  cloudState.roomStatus = 'joining';
  cloudState.isPublicHub = isHubRoom;
  cloudState.isRoomHost = asHost;
  hostSeenInRoom = false;
  hostMissingSince = 0;
  if (retryAttempt === 0) sessionKickedUserIds.clear();
  if (asHost && !isHubRoom && getActiveWorldKind() === 'personal') {
    cloudState.hostPresent = true;
    syncHostedWorldPolicyFromRoot();
  } else {
    cloudState.hostPresent = false;
    cloudState.hostedRootWorldId = '';
    cloudState.roomBuildPolicy = 'owner';
    cloudState.roomEditorUserIds = [];
    cloudState.roomBuildMode = 'view';
  }
  cloudState.roomPeers = [];
  notifyEditAccessChanged();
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
      if (Array.isArray(newPresences)) {
        for (let i = 0; i < newPresences.length; i++) {
          const np = newPresences[i];
          if (np && np.peerId) recentBroadcastDepartures.delete(np.peerId);
        }
      }
      refreshRoomPeerListFromPresence();
      if (Array.isArray(newPresences)) {
        const other = newPresences.find(p => p && p.peerId && p.peerId !== clientPeerId);
        if (other) {
          // Immediately send our current exact position & full equipped avatar so newcomers see our Body & gear right away!
          broadcastMyPosition(true);
          setTimeout(() => {
            if (mySeq === roomTransitionSeq && cloudState.roomStatus === 'live') {
              broadcastMyAvatar(true, other.peerId);
              syncRoomWorldStateToPeer(other.peerId);
            }
          }, 120);
          if (cloudState.isRoomHost && !cloudState.isPublicHub && getActiveWorldKind() === 'personal') {
            setTimeout(() => {
              if (mySeq === roomTransitionSeq) {
                roomSentSpriteStamps.clear();
                shareActiveAreaToRoom(true, other.peerId);
              }
            }, 180);
          }
          const isNewAfterHydrate = roomLiveAt > 0 && (Date.now() - roomLiveAt) > 1500 && !knownRoomPeerIds.has(other.peerId);
          knownRoomPeerIds.add(other.peerId);
          if (isNewAfterHydrate) {
            const joinedPeer = runtime.remotePeers.get(other.peerId);
            if (!document.hidden && joinedPeer && joinedPeer.areaName === getCurrentAreaKey()) {
              triggerPeerArrivalAnim(joinedPeer, 'enter');
            }
            if (cloudState.roomPeers.length <= 16) {
              showToast(`${String(other.name || 'PLAYER').toUpperCase().slice(0, 20)} JOINED`);
            }
          }
        }
      }
    });
    ch.on('presence', { event: 'leave' }, ({ leftPresences }) => {
      if (mySeq !== roomTransitionSeq) return;
      // Snapshot departing peers' visual appearance & positions BEFORE refresh removes them!
      const departedSnaps = new Map();
      if (Array.isArray(leftPresences)) {
        for (let i = 0; i < leftPresences.length; i++) {
          const left = leftPresences[i];
          if (!left || !left.peerId || left.peerId === clientPeerId) continue;
          const existing = runtime.remotePeers.get(left.peerId);
          if (existing || left.name) {
            departedSnaps.set(left.peerId, capturePeerVisualSnapshot(existing, left));
          }
        }
      }
      refreshRoomPeerListFromPresence();
      if (Array.isArray(leftPresences) && roomLiveAt > 0 && (Date.now() - roomLiveAt) > 1500) {
        for (let i = 0; i < leftPresences.length; i++) {
          const left = leftPresences[i];
          if (!left || !left.peerId || left.peerId === clientPeerId) continue;
          if (!knownRoomPeerIds.has(left.peerId)) continue;
          const leftId = left.peerId;
          if (recentBroadcastDepartures.has(leftId)) continue;
          const leftName = String(left.name || 'PLAYER').toUpperCase().slice(0, 20);
          const snap = departedSnaps.get(leftId) || null;
          setTimeout(() => {
            if (mySeq !== roomTransitionSeq) return;
            if (recentBroadcastDepartures.has(leftId)) return; // Already handled via instant peer_fx broadcast
            // Confirm against live Presence state (ignore brief Presence re-tracks!)
            const curPres = hangoutChannel ? (hangoutChannel.presenceState() || {}) : {};
            let stillPresent = false;
            for (const pk in curPres) {
              const parr = curPres[pk];
              if (Array.isArray(parr) && parr.some(e => e && e.peerId === leftId)) {
                stillPresent = true;
                break;
              }
            }
            if (stillPresent) return;
            knownRoomPeerIds.delete(leftId);
            runtime.remotePeers.delete(leftId);
            cloudState.roomPeers = cloudState.roomPeers.filter(p => p && p.id !== leftId);
            notifyCloudUI();
            if (!document.hidden && snap && (!snap.areaName || snap.areaName === getCurrentAreaKey())) {
              spawnCharDepartureGhost('logoff', snap);
            }
            if (cloudState.roomPeers.length <= 16) {
              showToast(`${leftName} LOGGED OFF`);
            }
          }, 350);
        }
      }
    });

    ch.on('broadcast', { event: 'peer_fx' }, ({ payload }) => {
      if (mySeq !== roomTransitionSeq || !payload || !payload.peerId || payload.peerId === clientPeerId) return;
      const pid = payload.peerId;
      const kind = String(payload.kind || 'enter');
      const myArea = getCurrentAreaKey();
      let peer = runtime.remotePeers.get(pid);
      const sameArea = (!payload.areaName || payload.areaName === myArea) || (peer && peer.areaName === myArea);

      if (kind === 'warp') {
        if (sameArea) {
          const fromX = Number.isFinite(Number(payload.fromX)) ? Number(payload.fromX) : (peer ? peer.x : Number(payload.x) || 0);
          const fromY = Number.isFinite(Number(payload.fromY)) ? Number(payload.fromY) : (peer ? peer.y : Number(payload.y) || 0);
          if (!document.hidden) {
            const snap = capturePeerVisualSnapshot(peer ? { ...peer, x: fromX, y: fromY } : { ...payload, x: fromX, y: fromY }, payload);
            spawnCharDepartureGhost('warp_out', snap, {
              color: payload.color,
              light: payload.light,
              showNameplate: false
            });
          }
          if (peer && Number.isFinite(Number(payload.toX)) && Number.isFinite(Number(payload.toY))) {
            peer.x = peer.targetX = Number(payload.toX);
            peer.y = peer.targetY = Number(payload.toY);
            if (!document.hidden) {
              triggerPeerArrivalAnim(peer, 'warp_in', {
                color: payload.color,
                light: payload.light,
                force: true
              });
            }
          }
        }
        return;
      }

      if (kind === 'enter' || kind === 'warp_in') {
        recentBroadcastDepartures.delete(pid);
        if (!peer) {
          peer = createPeerRecord(payload);
          runtime.remotePeers.set(pid, peer);
        } else {
          if (Number.isFinite(Number(payload.x)) && Number.isFinite(Number(payload.y))) {
            peer.x = peer.targetX = Number(payload.x);
            peer.y = peer.targetY = Number(payload.y);
          }
          if (payload.areaName) peer.areaName = String(payload.areaName).slice(0, 48);
          peer.lastSeen = state.uiTime;
        }
        if (!document.hidden && (!payload.areaName || payload.areaName === myArea)) {
          triggerPeerArrivalAnim(peer, kind, {
            color: payload.color,
            light: payload.light
          });
        }
        return;
      }

      if (kind === 'logoff' || kind === 'leave' || kind === 'warp_out') {
        const leavingRoom = payload.leavingRoom !== false;
        const wasKnown = knownRoomPeerIds.has(pid) || Boolean(peer);
        if (leavingRoom) {
          recentBroadcastDepartures.set(pid, { kind, at: Date.now() });
        }
        if (!document.hidden && sameArea) {
          const snap = capturePeerVisualSnapshot(peer, payload);
          spawnCharDepartureGhost(kind, snap, {
            color: payload.color || (peer && peer.color),
            light: payload.light
          });
        }
        if (leavingRoom) {
          knownRoomPeerIds.delete(pid);
          runtime.remotePeers.delete(pid);
          cloudState.roomPeers = cloudState.roomPeers.filter(p => p && p.id !== pid);
          const curW = getActiveWorld();
          const isHostLeavingGuestRoom = Boolean(
            !cloudState.isRoomHost &&
            !cloudState.isPublicHub &&
            isVisitingWorld(curW) &&
            !curW.isPublishedVisit &&
            ((curW.hostPeerId && pid === curW.hostPeerId) || (payload.userId && cloudState.instanceHostUserId && payload.userId === cloudState.instanceHostUserId))
          );
          if (isHostLeavingGuestRoom) {
            cloudState.hostPresent = false;
            cloudState.roomBuildPolicy = 'owner';
            cloudState.roomEditorUserIds = [];
            cloudState.roomBuildMode = 'view';
            pendingOutgoingTileOps.clear();
            notifyEditAccessChanged('HOST LEFT THE WORLD');
            leaveHangoutRoom(true, false, { returnToast: 'HOST LEFT THE WORLD' });
            return;
          }
          notifyCloudUI();
          if (wasKnown && roomLiveAt > 0 && (Date.now() - roomLiveAt) > 1500 && cloudState.roomPeers.length <= 16) {
            const pName = String((peer && peer.name) || payload.name || 'PLAYER').toUpperCase().slice(0, 20);
            const verb = kind === 'logoff' ? 'LOGGED OFF' : (kind === 'warp_out' ? 'WARPED AWAY' : 'LEFT');
            showToast(`${pName} ${verb}`);
          }
        }
      }
    });

    ch.on('broadcast', { event: 'move' }, ({ payload }) => {
      if (mySeq !== roomTransitionSeq || !payload || !payload.peerId || payload.peerId === clientPeerId) return;
      const dep = recentBroadcastDepartures.get(payload.peerId);
      if (dep && (Date.now() - dep.at) < 1800) return;
      let peer = runtime.remotePeers.get(payload.peerId);
      if (!peer) {
        peer = createPeerRecord(payload);
        runtime.remotePeers.set(payload.peerId, peer);
      } else {
        const myArea = getCurrentAreaKey();
        const prevArea = peer.areaName;
        const nextArea = String(payload.areaName || peer.areaName).slice(0, 48);
        if (prevArea && nextArea && prevArea !== nextArea) {
          if (prevArea === myArea) {
            if (!document.hidden) {
              const snap = capturePeerVisualSnapshot(peer);
              spawnCharDepartureGhost('leave', snap);
            }
          } else if (nextArea === myArea) {
            peer.x = peer.targetX = Number(payload.x) || peer.x;
            peer.y = peer.targetY = Number(payload.y) || peer.y;
            peer.areaName = nextArea;
            if (!document.hidden) triggerPeerArrivalAnim(peer, 'enter');
          }
        }
        peer.name = String(payload.name || peer.name).slice(0, 20);
        peer.color = payload.color || peer.color;
        peer.areaName = nextArea;
        peer.targetX = Number(payload.x) || 0;
        peer.targetY = Number(payload.y) || 0;
        if (Math.hypot(peer.targetX - peer.x, peer.targetY - peer.y) > TILE * 12) {
          peer.x = peer.targetX;
          peer.y = peer.targetY;
        }
        peer.vx = Number(payload.vx) || 0;
        peer.vy = Number(payload.vy) || 0;
        peer.facing = payload.facing < 0 ? -1 : 1;
        peer.pose = typeof payload.pose === 'string' ? payload.pose : peer.pose;
        peer.grounded = payload.grounded !== false;
        peer.climbing = Boolean(payload.climbing);
        peer.sitting = Boolean(payload.sitting);
        peer.laying = Boolean(payload.laying);
        peer.swimming = Boolean(payload.swimming);
        const wasTyping = Boolean(peer.typing);
        const wasCreating = Boolean(peer.creating);
        const wasBlinking = Boolean(peer.blinking);
        peer.dead = Boolean(payload.dead);
        peer.blinking = Boolean(payload.blinking);
        if (peer.blinking && !wasBlinking) {
          peer.blinkStartedAt = state.uiTime;
        }
        const incomingLiveOn = payload.createLiveOn !== undefined ? Boolean(payload.createLiveOn) : Boolean(payload.creating);
        peer.talking = Boolean(payload.talking);
        peer.typing = Boolean(payload.typing);
        peer.creating = Boolean(payload.creating);
        peer.createLiveOn = Boolean(peer.creating && incomingLiveOn);
        peer.hurt = Boolean(payload.hurt);
        if (peer.typing && !wasTyping && (!payload.areaName || payload.areaName === getCurrentAreaKey())) {
          emitWorldEvent('peer:typing', { peerId: peer.id });
        }
        if (peer.creating) {
          if (!wasCreating && (!payload.areaName || payload.areaName === getCurrentAreaKey())) {
            emitWorldEvent('peer:creating', { peerId: peer.id });
          }
          if (peer.createLiveOn && state.showLiveCreateView !== false) {
            if (!peer.createLive) {
              peer.createLive = {
                active: true,
                imgUrl: '',
                canvas: null,
                w: TILE,
                h: TILE,
                type: '',
                name: '',
                hasPixels: false,
                rev: 0,
                receivedOnce: false,
                startedAt: state.uiTime,
                updatedAt: state.uiTime,
                _loadSeq: 0
              };
            }
          } else {
            peer.createLive = null;
            peer.createLiveRev = 0;
          }
        } else if (wasCreating || peer.createLive) {
          peer.createLive = null;
          peer.createLiveRev = 0;
        }
        if (payload.swinging && peer.swingTimer <= 0.04) peer.swingTimer = 0.22;
        if (payload.mountId !== undefined) peer.mountId = payload.mountId || null;
        peer.mountTx = Number.isFinite(Number(payload.mountTx)) ? Number(payload.mountTx) : null;
        peer.mountTy = Number.isFinite(Number(payload.mountTy)) ? Number(payload.mountTy) : null;
        if (payload.motionId !== undefined && peer.motionId !== (payload.motionId || null)) {
          peer.motionId = payload.motionId || null;
          peer.motionStartAt = state.uiTime;
          peer.motionDuration = 0;
          peer.motionEmitter = { started: false, fxTick: 0 };
        }
        if (Number.isFinite(Number(payload.compX)) && Number.isFinite(Number(payload.compY))) {
          peer.compTargetX = Number(payload.compX);
          peer.compTargetY = Number(payload.compY);
          if (Math.hypot(peer.compTargetX - peer.compX, peer.compTargetY - peer.compY) > TILE * 14) {
            peer.compX = peer.compTargetX;
            peer.compY = peer.compTargetY;
          }
        }
        if (payload.compFacing !== undefined) peer.compFacing = payload.compFacing < 0 ? -1 : 1;
        if (typeof payload.compMarker === 'string' && payload.compMarker !== peer.compMarker) {
          peer.compMarker = payload.compMarker;
          peer.compMarkerStart = state.uiTime;
        }
        peer.lastSeen = state.uiTime;
        peer.lastMoveAt = state.uiTime;
      }
      if (peer.lastMoveAt === -99) peer.lastMoveAt = state.uiTime;
      if (peer.creating && peer.createLiveOn && state.showLiveCreateView !== false) {
        const incomingCreateRev = Number(payload.createRev) || 0;
        if (!peer.createLive || !peer.createLive.receivedOnce || incomingCreateRev > (peer.createLiveRev || 0)) {
          requestPeerCreateLive(peer.id);
        }
      }
      const incomingRev = Number(payload.avatarRev) || 0;
      if (incomingRev > (peer.hydratedAvatarRev || 0)) {
        peer.avatarRev = incomingRev;
        requestPeerAvatar(peer.id);
      }
      // Self-healing world revision check: if any tile/edit broadcast dropped over Wi-Fi, quietly catch up!
      const incomingWorldRev = Number(payload.worldRev) || 0;
      if (
        incomingWorldRev > 0 &&
        !cloudState.isRoomHost &&
        !cloudState.isPublicHub &&
        isVisitingWorld(getActiveWorld()) &&
        !getActiveWorld().isPublishedVisit &&
        (!payload.areaName || payload.areaName === getCurrentAreaKey())
      ) {
        if (incomingWorldRev > guestAppliedWorldRev) {
          const nowMs = Date.now();
          if (guestRevDriftSince === 0) {
            guestRevDriftSince = nowMs;
          } else if (nowMs - guestRevDriftSince >= 1100 && nowMs - lastAutoWorldSyncReqAt >= 3500) {
            lastAutoWorldSyncReqAt = nowMs;
            guestRevDriftSince = 0;
            sendHangoutBroadcast('request_world_sync', { fromPeerId: clientPeerId });
          }
        } else {
          guestRevDriftSince = 0;
        }
      }
    });

    ch.on('broadcast', { event: 'avatar' }, ({ payload }) => {
      if (mySeq !== roomTransitionSeq) return;
      applyIncomingAvatarPayload(payload);
    });

    ch.on('broadcast', { event: 'avatar_chunk' }, ({ payload }) => {
      if (mySeq !== roomTransitionSeq || !payload || !payload.transferId || !payload.part) return;
      if (payload.peerId === clientPeerId) return;
      if (payload.targetPeerId && payload.targetPeerId !== clientPeerId) return;
      const total = Math.max(1, Math.min(36, Math.round(Number(payload.total) || 1)));
      const idx = Math.round(Number(payload.idx));
      if (!Number.isFinite(idx) || idx < 0 || idx >= total) return;
      let bucket = pendingAvatarChunks.get(payload.transferId);
      if (!bucket) {
        bucket = { total, parts: new Array(total), received: 0, ts: Date.now() };
        pendingAvatarChunks.set(payload.transferId, bucket);
      }
      if (bucket.parts[idx] === undefined) {
        bucket.parts[idx] = String(payload.part);
        bucket.received++;
      }
      if (bucket.received >= bucket.total) {
        pendingAvatarChunks.delete(payload.transferId);
        try {
          applyIncomingAvatarPayload(JSON.parse(bucket.parts.join('')));
        } catch (_) {}
      }
    });

    ch.on('broadcast', { event: 'request_avatars' }, ({ payload }) => {
      if (mySeq !== roomTransitionSeq || !payload || !payload.fromPeerId || payload.fromPeerId === clientPeerId) return;
      if (payload.targetPeerId && payload.targetPeerId !== clientPeerId) return;
      broadcastMyAvatar(true, payload.fromPeerId);
      if (state.editorOpen && state.shareLiveCreate !== false) broadcastMyCreateLive(true, payload.fromPeerId);
    });

    ch.on('broadcast', { event: 'create_live' }, ({ payload }) => {
      if (mySeq !== roomTransitionSeq) return;
      applyIncomingCreateLive(payload);
    });

    ch.on('broadcast', { event: 'request_create_live' }, ({ payload }) => {
      if (mySeq !== roomTransitionSeq || !payload || !payload.fromPeerId || payload.fromPeerId === clientPeerId) return;
      if (payload.targetPeerId && payload.targetPeerId !== clientPeerId) return;
      if (state.editorOpen && state.shareLiveCreate !== false) broadcastMyCreateLive(true, payload.fromPeerId);
    });

    ch.on('broadcast', { event: 'world_action' }, ({ payload }) => {
      if (mySeq !== roomTransitionSeq) return;
      applyRemoteWorldAction(payload);
    });

    ch.on('broadcast', { event: 'chat' }, ({ payload }) => {
      if (mySeq !== roomTransitionSeq || !payload || !payload.peerId || payload.peerId === clientPeerId) return;
      const peer = runtime.remotePeers.get(payload.peerId);
      const txt = String(payload.text || '').trim().slice(0, 96);
      if (peer && txt) {
        peer.chatText = txt;
        peer.chatUntil = state.uiTime + 5.5;
        peer.typing = false;
        peer.talkUntil = state.uiTime + Math.max(0.55, Math.min(2.6, txt.length * 0.036));
        if (!payload.areaName || payload.areaName === getCurrentAreaKey()) {
          emitWorldEvent('peer:say', {
            peerId: peer.id,
            name: peer.name || String(payload.name || 'PLAYER').slice(0, 20),
            text: txt,
            wx: peer.x + TILE * 0.5,
            wy: peer.y,
            color: peer.color || '#7be098'
          });
        }
        SFX.playButton('soft');
      }
    });

    ch.on('broadcast', { event: 'note' }, ({ payload }) => {
      if (mySeq !== roomTransitionSeq || !payload || !payload.peerId || payload.peerId === clientPeerId) return;
      const peer = runtime.remotePeers.get(payload.peerId);
      const midi = Number(payload.midi);
      if (peer) {
        peer.noteText = String(payload.fullNote || payload.note || '♪').slice(0, 6);
        peer.noteUntil = state.uiTime + 1.45;
      }
      if (Number.isFinite(midi) && canSpawnRemoteCosmeticFx() && (!payload.areaName || payload.areaName === getCurrentAreaKey())) {
        // Audible across the whole area with gentle presence attenuation when far away
        const distTiles = peer ? (Math.hypot(peer.x - player.x, peer.y - player.y) / TILE) : 0;
        const baseVol = Number.isFinite(Number(payload.volume)) ? Number(payload.volume) : 0.80;
        const atten = distTiles <= 16 ? 0.92 : Math.max(0.52, 0.92 - (distTiles - 16) * 0.012);
        SFX.playInstrumentNote(payload.voice || 'FELT_PIANO', midi, {
          volume: Math.min(0.88, Math.max(0.28, baseVol * atten)),
          sustain: Number.isFinite(Number(payload.sustain)) ? Number(payload.sustain) : 0.55,
          brightness: Number.isFinite(Number(payload.brightness)) ? Number(payload.brightness) : 0.72,
          reverb: Number.isFinite(Number(payload.reverb)) ? Number(payload.reverb) : 0.36
        });
        if (peer) {
          const cols = ['#ffd48c', '#8ec8f6', '#f09dc6', '#8ee6a8', '#f28c38'];
          const col = cols[Math.abs(Math.round(midi)) % cols.length];
          const px = peer.x + TILE * 0.5 + (Math.random() - 0.5) * 14;
          const py = peer.y - 4;
          spawnParticle(px, py, (Math.random() - 0.5) * 18, -32 - Math.random() * 18, 0.95, col, 2.4, -12, { glimmer: true });
          spawnParticle(px + 2, py - 2, (Math.random() - 0.5) * 14, -26 - Math.random() * 14, 0.75, '#ffffff', 1.6, -10);
        }
      }
    });

    ch.on('broadcast', { event: 'room_policy' }, ({ payload }) => {
      if (mySeq !== roomTransitionSeq || !payload || cloudState.isRoomHost || cloudState.isPublicHub || getActiveWorldKind() === 'published') return;
      const curW = getActiveWorld();
      if (curW && curW.hostPeerId && payload.hostPeerId && payload.hostPeerId !== curW.hostPeerId) return;
      const prevCanBuild = canLocalGuestBuildInRoom(curW);
      if (payload.buildPolicy === 'owner' || payload.buildPolicy === 'editors' || payload.buildPolicy === 'open') {
        cloudState.roomBuildPolicy = payload.buildPolicy;
      } else if (payload.buildMode === 'view' || payload.buildMode === 'build') {
        cloudState.roomBuildPolicy = payload.buildMode === 'build' ? 'open' : 'owner';
      }
      if (Array.isArray(payload.editorUserIds)) {
        cloudState.roomEditorUserIds = payload.editorUserIds.filter(id => typeof id === 'string' && id);
      }
      cloudState.hostPresent = true;
      hostSeenInRoom = true;
      hostMissingSince = 0;
      const nextCanBuild = canLocalGuestBuildInRoom(curW);
      cloudState.roomBuildMode = nextCanBuild ? 'build' : 'view';
      notifyCloudUI();
      if (prevCanBuild && !nextCanBuild) {
        pendingOutgoingTileOps.clear();
        notifyEditAccessChanged(
          cloudState.roomBuildPolicy === 'editors'
            ? 'EDITOR ACCESS REMOVED — VIEW ONLY'
            : 'HOST SET WORLD TO VIEW ONLY'
        );
      } else if (!prevCanBuild && nextCanBuild) {
        notifyEditAccessChanged();
        showToast(
          cloudState.roomBuildPolicy === 'editors'
            ? 'HOST MADE YOU AN EDITOR — YOU CAN BUILD!'
            : 'HOST ALLOWED EVERYONE TO BUILD'
        );
      } else {
        notifyEditAccessChanged();
      }
    });

    ch.on('broadcast', { event: 'room_closed' }, ({ payload }) => {
      if (mySeq !== roomTransitionSeq || !payload || cloudState.isRoomHost || cloudState.isPublicHub) return;
      const curW = getActiveWorld();
      if (!curW || !isVisitingWorld(curW) || curW.isPublishedVisit) return;
      if (curW.hostPeerId && payload.hostPeerId && payload.hostPeerId !== curW.hostPeerId) return;
      cloudState.hostPresent = false;
      cloudState.roomBuildPolicy = 'owner';
      cloudState.roomEditorUserIds = [];
      cloudState.roomBuildMode = 'view';
      pendingOutgoingTileOps.clear();
      const msg = String(payload.message || 'HOST CLOSED THIS WORLD').toUpperCase().slice(0, 48);
      notifyEditAccessChanged();
      leaveHangoutRoom(true, false, { returnToast: msg });
    });

    ch.on('broadcast', { event: 'room_migrate' }, ({ payload }) => {
      if (mySeq !== roomTransitionSeq || !payload || cloudState.isRoomHost || cloudState.isPublicHub) return;
      const curW = getActiveWorld();
      if (!curW || !isVisitingWorld(curW) || curW.isPublishedVisit) return;
      if (curW.hostPeerId && payload.hostPeerId && payload.hostPeerId !== curW.hostPeerId) return;
      const nextTopic = typeof payload.nextTopic === 'string' ? payload.nextTopic.trim() : '';
      if (!nextTopic || nextTopic === cloudState.instanceTopic) return;
      const nextMode = payload.nextMode === 'public' ? 'public' : 'party';
      showToast(nextMode === 'public' ? 'HOST MADE WORLD PUBLIC' : 'FOLLOWING HOST TO PARTY');
      joinInstanceRoom(nextTopic, {
        mode: nextMode,
        asHost: false,
        isHub: false,
        needsWorldSync: true,
        hostUserId: payload.hostUserId || cloudState.instanceHostUserId,
        hostName: payload.hostName || cloudState.instanceHostName
      });
    });

    ch.on('broadcast', { event: 'room_kick' }, ({ payload }) => {
      if (mySeq !== roomTransitionSeq || !payload || cloudState.isRoomHost || cloudState.isPublicHub) return;
      const myUid = cloudState.user ? cloudState.user.id : '';
      const isTarget =
        (payload.targetPeerId && payload.targetPeerId === clientPeerId) ||
        (myUid && payload.targetUserId && payload.targetUserId === myUid);
      if (!isTarget) return;
      cloudState.hostPresent = false;
      cloudState.roomBuildPolicy = 'owner';
      cloudState.roomEditorUserIds = [];
      cloudState.roomBuildMode = 'view';
      pendingOutgoingTileOps.clear();
      notifyEditAccessChanged();
      const curW = getActiveWorld();
      if (curW && isVisitingWorld(curW) && curW.isPublishedVisit) {
        leaveHangoutRoom(true, true);
        showToast('REMOVED FROM PARTY BY HOST');
      } else {
        leaveHangoutRoom(true, false, { returnToast: 'REMOVED FROM INSTANCE BY HOST' });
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
        if (payload.fromUserId && sessionKickedUserIds.has(payload.fromUserId)) {
          sendHangoutBroadcast('room_kick', {
            hostPeerId: clientPeerId,
            hostUserId: cloudState.user ? cloudState.user.id : '',
            targetPeerId: payload.fromPeerId,
            targetUserId: payload.fromUserId
          });
          return;
        }
        shareActiveAreaToRoom(true, payload.fromPeerId);
        sendHangoutBroadcast('room_policy', {
          hostPeerId: clientPeerId,
          hostUserId: cloudState.user ? cloudState.user.id : '',
          buildPolicy: cloudState.roomBuildPolicy,
          editorUserIds: cloudState.roomEditorUserIds.slice(0, 64),
          buildMode: cloudState.roomBuildPolicy === 'open' ? 'build' : 'view'
        });
      }
    });

    ch.on('broadcast', { event: 'request_sprite' }, ({ payload }) => {
      if (mySeq !== roomTransitionSeq || !payload || !payload.fromPeerId || payload.fromPeerId === clientPeerId || !payload.spriteId) return;
      if (!canBroadcastWorldEdits() && !cloudState.isRoomHost) return;
      if (getSpriteById(payload.spriteId)) {
        broadcastRoomSprite(payload.spriteId, payload.fromPeerId, true);
      }
    });

    ch.on('broadcast', { event: 'sprite_sync' }, ({ payload }) => {
      if (mySeq !== roomTransitionSeq) return;
      applyIncomingRoomSprite(payload);
    });

    ch.on('broadcast', { event: 'sprite_chunk' }, ({ payload }) => {
      if (mySeq !== roomTransitionSeq || !payload || !payload.transferId || !payload.part) return;
      if (payload.peerId === clientPeerId) return;
      if (payload.targetPeerId && payload.targetPeerId !== clientPeerId) return;
      const total = Math.max(1, Math.min(32, Math.round(Number(payload.total) || 1)));
      const idx = Math.round(Number(payload.idx));
      if (!Number.isFinite(idx) || idx < 0 || idx >= total) return;
      let bucket = pendingSpriteChunks.get(payload.transferId);
      if (!bucket) {
        bucket = { total, parts: new Array(total), received: 0, ts: Date.now() };
        pendingSpriteChunks.set(payload.transferId, bucket);
      }
      if (bucket.parts[idx] === undefined) {
        bucket.parts[idx] = String(payload.part);
        bucket.received++;
      }
      if (bucket.received >= bucket.total) {
        pendingSpriteChunks.delete(payload.transferId);
        try {
          applyIncomingRoomSprite(JSON.parse(bucket.parts.join('')));
        } catch (_) {}
      }
    });

    ch.on('broadcast', { event: 'world_meta' }, ({ payload }) => {
      if (mySeq !== roomTransitionSeq || !payload || !payload.peerId || payload.peerId === clientPeerId) return;
      if (cloudState.isRoomHost || cloudState.isPublicHub) return;
      const w = getActiveWorld();
      if (!w || !isVisitingWorld(w) || w.isPublishedVisit) return;
      if (w.hostPeerId && payload.peerId !== w.hostPeerId) return;

      if (payload.worldLabel) {
        w.name = String(payload.worldLabel).toUpperCase().slice(0, 24);
      }
      if (payload.areaKey) {
        w.areaKey = String(payload.areaKey).trim().toUpperCase();
      }
      if (Array.isArray(payload.wires)) w.wires = payload.wires;
      if (Array.isArray(payload.joints)) w.joints = payload.joints;
      if (payload.spawn && Number.isFinite(Number(payload.spawn.x)) && Number.isFinite(Number(payload.spawn.y))) {
        w.spawn = { x: Math.round(Number(payload.spawn.x)), y: Math.round(Number(payload.spawn.y)) };
      }
      if (payload.gravityScale !== undefined) {
        const g = sanitizeWorldGravity(payload.gravityScale);
        w.gravityScale = g;
        state.gravityScale = g;
        updatePhysUI();
      }
      if (payload.bgmSpriteId !== undefined) {
        const nextBgm = payload.bgmSpriteId || null;
        if (w.bgmSpriteId !== nextBgm) {
          w.bgmSpriteId = nextBgm;
          const curId = SFX.getCustomMusicId();
          if (curId && curId.startsWith('__area_bgm_')) SFX.stopCustomMusic();
          if (nextBgm && !getSpriteById(nextBgm)) requestMissingRoomSprite(nextBgm);
        }
      }
      if (Number(payload.worldRev) > 0) {
        guestAppliedWorldRev = Math.max(guestAppliedWorldRev, Number(payload.worldRev));
        guestRevDriftSince = 0;
      }
      syncWiredTargets(w);
      syncRuntimeEntities(w, false);
      updateTopUI();
    });

    ch.on('broadcast', { event: 'tile_batch' }, ({ payload }) => {
      if (mySeq !== roomTransitionSeq || !payload || !payload.peerId || payload.peerId === clientPeerId) return;
      const world = getActiveWorld();
      if (!world || isHubWorld(world) || cloudState.isPublicHub || world.isPublishedVisit) return;
      if (payload.areaName && payload.areaName !== getCurrentAreaKey()) return;
      if (cloudState.isRoomHost) {
        if (!isPeerAuthorizedToBuild(payload.peerId)) {
          // Reject unauthorized guest edit and gently correct their policy state
          sendHangoutBroadcast('room_policy', {
            hostPeerId: clientPeerId,
            hostUserId: cloudState.user ? cloudState.user.id : '',
            buildPolicy: cloudState.roomBuildPolicy,
            editorUserIds: cloudState.roomEditorUserIds.slice(0, 64),
            buildMode: cloudState.roomBuildPolicy === 'open' ? 'build' : 'view'
          });
          return;
        }
      } else {
        if (!isVisitingWorld(world)) return;
        const fromHost = Boolean(world.hostPeerId && payload.peerId === world.hostPeerId);
        if (!fromHost && !isPeerAuthorizedToBuild(payload.peerId)) return;
      }
      applyRemoteTileOps(payload.ops, payload.sprites || null, payload.worldRev || 0);
    });

    ch.on('broadcast', { event: 'tile' }, ({ payload }) => {
      if (mySeq !== roomTransitionSeq || !payload || !payload.peerId || payload.peerId === clientPeerId) return;
      const world = getActiveWorld();
      if (!world || isHubWorld(world) || cloudState.isPublicHub || world.isPublishedVisit) return;
      if (payload.areaName && payload.areaName !== getCurrentAreaKey()) return;
      if (cloudState.isRoomHost) {
        if (!isPeerAuthorizedToBuild(payload.peerId)) {
          sendHangoutBroadcast('room_policy', {
            hostPeerId: clientPeerId,
            hostUserId: cloudState.user ? cloudState.user.id : '',
            buildPolicy: cloudState.roomBuildPolicy,
            editorUserIds: cloudState.roomEditorUserIds.slice(0, 64),
            buildMode: cloudState.roomBuildPolicy === 'open' ? 'build' : 'view'
          });
          return;
        }
      } else {
        if (!isVisitingWorld(world)) return;
        const fromHost = Boolean(world.hostPeerId && payload.peerId === world.hostPeerId);
        if (!fromHost && !isPeerAuthorizedToBuild(payload.peerId)) return;
      }
      const inlineSprites = (payload.spriteData && payload.spriteId)
        ? { [payload.spriteId]: payload.spriteData }
        : null;
      applyRemoteTileOps([{
        action: payload.action,
        tx: payload.tx,
        ty: payload.ty,
        layer: payload.layer || null,
        spriteId: payload.spriteId || null,
        orient: Number(payload.orient) || 0
      }], inlineSprites, payload.worldRev || 0);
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
        await trackHangoutPresence(true);
        for (const pid of runtime.remotePeers.keys()) knownRoomPeerIds.add(pid);
        trackOnlineLobbyPresence(true);
        broadcastMyPosition(true);
        broadcastMyAvatar(true);
        broadcastMyPeerTransition(o.arrivalKind === 'warp_in' ? 'warp_in' : 'enter');
        // Request everyone else's current equipped avatars + send second ping once presence sync finishes
        sendHangoutBroadcast('request_avatars', { fromPeerId: clientPeerId });
        setTimeout(() => {
          if (mySeq === roomTransitionSeq && isHangoutSocketLive()) {
            broadcastMyPosition(true);
            broadcastMyAvatar(true);
          }
        }, 480);
        if (needsWorldSync) {
          awaitingHostWorldSync = true;
          const sendReq = () => {
            if (!isHangoutSocketLive() || mySeq !== roomTransitionSeq || !awaitingHostWorldSync) return;
            sendHangoutBroadcast('request_world_sync', {
              fromPeerId: clientPeerId,
              fromUserId: cloudState.user ? cloudState.user.id : ''
            });
          };
          sendReq();
          worldSyncRetryTimer = setTimeout(sendReq, 1100);
          worldSyncTimeoutTimer = setTimeout(() => {
            if (mySeq === roomTransitionSeq && awaitingHostWorldSync) {
              clearWorldSyncTimers();
              showToast('HOST IS NO LONGER IN THAT WORLD');
              leaveHangoutRoom(true);
            }
          }, 4200);
        }
        notifyCloudUI();
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        if (hangoutChannel !== ch) return;
        cloudState.roomStatus = 'error';
        hangoutChannel = null;
        try { await sb.removeChannel(ch); } catch (_) {}
        notifyCloudUI();
        if (mySeq === roomTransitionSeq && isBrowserOnline() && cloudState.user && retryAttempt < 6) {
          const delay = Math.min(6000, 1000 * Math.pow(1.7, retryAttempt));
          const reconnectOpts = (!asHost && !isHubRoom && isVisitingWorld(getActiveWorld()) && !getActiveWorld().isPublishedVisit)
            ? { ...o, needsWorldSync: true }
            : o;
          roomReconnectTimer = setTimeout(() => {
            if (mySeq === roomTransitionSeq && isBrowserOnline() && cloudState.user) {
              joinInstanceRoom(topic, reconnectOpts, retryAttempt + 1);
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
    await leaveHangoutRoom(true, false, {
      closeReason: 'private',
      closeMessage: 'HOST MADE THIS WORLD PRIVATE',
      flushMs: 85
    });
    return { ok: true, mode: 'private' };
  }
  if (clean === 'party') {
    const partyTopic = (cloudState.instanceMode === 'party' && cloudState.isRoomHost && cloudState.instanceTopic.startsWith('party:'))
      ? cloudState.instanceTopic
      : `party:${generateInstanceToken()}`;
    return joinInstanceRoom(partyTopic, {
      mode: 'party',
      asHost: true,
      isHub: false,
      closeReason: 'party_only',
      closeMessage: 'HOST SWITCHED TO AN INVITE-ONLY PARTY'
    });
  }
  const pubRootId = world.parentWorldId || world.id;
  const pubPersonalTopic = `user:${cloudState.user.id}:${pubRootId}`;
  // Opening a live Party up to Public: seamlessly bring existing party friends along!
  let migratedParty = false;
  if (
    cloudState.isRoomHost &&
    cloudState.instanceMode === 'party' &&
    isHangoutSocketLive() &&
    cloudState.instanceTopic !== pubPersonalTopic
  ) {
    sendHangoutBroadcast('room_migrate', {
      hostPeerId: clientPeerId,
      hostUserId: cloudState.user.id,
      hostName: String(cloudState.displayName || 'PLAYER').toUpperCase().slice(0, 20),
      nextTopic: pubPersonalTopic,
      nextMode: 'public'
    });
    migratedParty = true;
    await new Promise(resolve => setTimeout(resolve, 75));
  }
  return joinInstanceRoom(pubPersonalTopic, {
    mode: 'public',
    asHost: true,
    isHub: false,
    skipPrevRoomClose: migratedParty
  });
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

function broadcastCurrentRoomPolicy() {
  if (!cloudState.isRoomHost || cloudState.isPublicHub || getActiveWorldKind() !== 'personal') return;
  if (!isHangoutSocketLive()) return;
  trackHangoutPresence(true);
  sendHangoutBroadcast('room_policy', {
    hostPeerId: clientPeerId,
    hostUserId: cloudState.user ? cloudState.user.id : '',
    buildPolicy: cloudState.roomBuildPolicy,
    editorUserIds: cloudState.roomEditorUserIds.slice(0, 64),
    buildMode: cloudState.roomBuildPolicy === 'open' ? 'build' : 'view'
  });
}

export function setRoomBuildPolicy(policy) {
  const rootW = getActivePersonalRootWorld();
  if (!rootW) return false;
  const next = normalizeBuildPolicy(policy);
  const changed = rootW.buildPolicy !== next || cloudState.roomBuildPolicy !== next;
  rootW.buildPolicy = next;
  cloudState.roomBuildPolicy = next;
  cloudState.roomBuildMode = next === 'owner' ? 'view' : 'build';
  markWorldEdited(rootW);
  saveWorldsNow(false, { touchEdit: false, notifyCloud: true });
  if (cloudState.isRoomHost && !cloudState.isPublicHub && isHangoutSocketLive()) {
    broadcastCurrentRoomPolicy();
  }
  notifyCloudUI();
  if (changed) {
    const label = next === 'open'
      ? 'EVERYONE IN INSTANCE CAN BUILD'
      : (next === 'editors' ? 'ONLY WORLD EDITORS CAN BUILD' : 'ONLY YOU CAN BUILD (VIEW ONLY)');
    showToast(label);
  }
  return true;
}

export function setRoomBuildMode(mode) {
  return setRoomBuildPolicy(mode === 'build' ? 'open' : 'owner');
}

export function getActiveWorldEditors() {
  const rootW = getActivePersonalRootWorld();
  if (!rootW || !Array.isArray(rootW.editors)) return [];
  return rootW.editors;
}

export function toggleWorldEditor(userId, displayName = 'EDITOR') {
  const uid = typeof userId === 'string' ? userId.trim() : '';
  if (!uid || (cloudState.user && uid === cloudState.user.id)) return false;
  const rootW = getActivePersonalRootWorld();
  if (!rootW) return false;
  if (!Array.isArray(rootW.editors)) rootW.editors = [];
  const cleanName = String(displayName || 'EDITOR').trim().toUpperCase().slice(0, 20) || 'EDITOR';
  const idx = rootW.editors.findIndex(e => e && e.userId === uid);
  let added = false;
  if (idx >= 0) {
    rootW.editors.splice(idx, 1);
  } else {
    if (rootW.editors.length >= 64) {
      SFX.playError();
      showToast('MAX 64 EDITORS PER WORLD');
      return false;
    }
    rootW.editors.push({ userId: uid, name: cleanName });
    added = true;
    // Automatically enable EDITORS policy when promoting someone from ONLY ME so it works in 1 click!
    if (!rootW.buildPolicy || rootW.buildPolicy === 'owner') {
      rootW.buildPolicy = 'editors';
    }
  }
  syncHostedWorldPolicyFromRoot();
  markWorldEdited(rootW);
  saveWorldsNow(false, { touchEdit: false, notifyCloud: true });
  broadcastCurrentRoomPolicy();
  notifyCloudUI();
  showToast(added ? `${cleanName} IS NOW A WORLD EDITOR` : `REMOVED ${cleanName} AS EDITOR`);
  return true;
}

export function removeWorldEditor(userId) {
  const uid = typeof userId === 'string' ? userId.trim() : '';
  if (!uid) return false;
  const rootW = getActivePersonalRootWorld();
  if (!rootW || !Array.isArray(rootW.editors)) return false;
  const idx = rootW.editors.findIndex(e => e && e.userId === uid);
  if (idx < 0) return false;
  const removedName = (rootW.editors[idx] && rootW.editors[idx].name) || 'EDITOR';
  rootW.editors.splice(idx, 1);
  syncHostedWorldPolicyFromRoot();
  markWorldEdited(rootW);
  saveWorldsNow(false, { touchEdit: false, notifyCloud: true });
  broadcastCurrentRoomPolicy();
  notifyCloudUI();
  showToast(`REMOVED ${removedName} AS EDITOR`);
  return true;
}

export function kickPeerFromRoom(peerId, userId = '', displayName = 'PLAYER') {
  if (!cloudState.isRoomHost || cloudState.isPublicHub || !isHangoutSocketLive()) return false;
  const pid = typeof peerId === 'string' ? peerId.trim() : '';
  const uid = typeof userId === 'string' ? userId.trim() : '';
  if (!pid || pid === clientPeerId) return false;
  if (uid && cloudState.user && uid === cloudState.user.id) return false;
  if (uid) sessionKickedUserIds.add(uid);

  sendHangoutBroadcast('room_kick', {
    hostPeerId: clientPeerId,
    hostUserId: cloudState.user ? cloudState.user.id : '',
    targetPeerId: pid,
    targetUserId: uid
  });

  const peer = runtime.remotePeers.get(pid);
  if (peer && !document.hidden && peer.areaName === getCurrentAreaKey()) {
    const snap = capturePeerVisualSnapshot(peer);
    spawnCharDepartureGhost('leave', snap, { color: peer.color });
  }
  recentBroadcastDepartures.set(pid, { kind: 'leave', at: Date.now() });
  knownRoomPeerIds.delete(pid);
  runtime.remotePeers.delete(pid);
  cloudState.roomPeers = cloudState.roomPeers.filter(p => p && p.id !== pid);
  notifyCloudUI();
  showToast(`REMOVED ${String(displayName || 'PLAYER').toUpperCase().slice(0, 20)} FROM INSTANCE`);
  return true;
}

export function shareActiveAreaToRoom(silent = false, targetPeerId = '') {
  if (!isBrowserOnline() || !isHangoutSocketLive()) {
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
      roomSentSpriteStamps.set(id, getRoomSpriteStamp(sp));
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
    worldRev: hostWorldRev,
    buildPolicy: cloudState.roomBuildPolicy,
    editorUserIds: cloudState.roomEditorUserIds.slice(0, 64),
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
    sendHangoutBroadcast('area_sync', fullPayload);
  } else {
    const transferId = 'tr_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
    const total = Math.ceil(encoded.length / SYNC_CHUNK_SIZE);
    const chRef = hangoutChannel;
    for (let idx = 0; idx < total; idx++) {
      const part = encoded.slice(idx * SYNC_CHUNK_SIZE, (idx + 1) * SYNC_CHUNK_SIZE);
      setTimeout(() => {
        if (!chRef || hangoutChannel !== chRef || !isHangoutSocketLive()) return;
        sendHangoutBroadcast('area_sync_chunk', {
          transferId,
          peerId: clientPeerId,
          targetPeerId: targetPeerId || '',
          idx,
          total,
          part
        });
      }, idx * 24);
    }
  }
  if (!silent) SFX.playButton('soft');
  return { ok: true, totalTiles };
}

let myCreateLiveRev = 0;
let lastCreateLiveSentAt = 0;
let lastCreateLiveSig = '';
let createLiveTrailingTimer = null;
const peerCreateReqAt = new Map();

function requestPeerCreateLive(targetPeerId) {
  if (!isHangoutSocketLive() || !targetPeerId || targetPeerId === clientPeerId) return;
  const now = performance.now();
  const prev = peerCreateReqAt.get(targetPeerId) || 0;
  if (now - prev < 1600) return;
  peerCreateReqAt.set(targetPeerId, now);
  sendHangoutBroadcast('request_create_live', {
    fromPeerId: clientPeerId,
    targetPeerId
  });
}

function broadcastMyCreateLive(force = false, targetPeerId = '', saved = false) {
  if (!isHangoutSocketLive()) return;
  const shouldShare = Boolean(state.editorOpen && !player.dead && state.shareLiveCreate !== false);
  if (!shouldShare) {
    clearTimeout(createLiveTrailingTimer);
    createLiveTrailingTimer = null;
    if (force || lastCreateLiveSig !== '') {
      lastCreateLiveSig = '';
      myCreateLiveRev++;
      sendHangoutBroadcast('create_live', {
        peerId: clientPeerId,
        targetPeerId: targetPeerId || '',
        areaName: getCurrentAreaKey(),
        active: false,
        stillCreating: Boolean(state.editorOpen && !player.dead),
        saved: Boolean(saved),
        rev: myCreateLiveRev
      });
    }
    return;
  }

  const now = performance.now();
  if (!force && !targetPeerId) {
    const elapsed = now - lastCreateLiveSentAt;
    if (elapsed < 300) {
      if (!createLiveTrailingTimer) {
        createLiveTrailingTimer = setTimeout(() => {
          createLiveTrailingTimer = null;
          broadcastMyCreateLive(false);
        }, Math.max(24, 316 - elapsed));
      }
      return;
    }
  }
  clearTimeout(createLiveTrailingTimer);
  createLiveTrailingTimer = null;

  const snap = captureEditorLivePreview();
  if (!snap) return;
  const sig = `${snap.type}|${snap.name}|${snap.w}x${snap.h}|${snap.hasPixels ? 1 : 0}|${snap.img}`;
  if (!force && !targetPeerId && sig === lastCreateLiveSig) return;

  lastCreateLiveSentAt = now;
  lastCreateLiveSig = sig;
  if (!targetPeerId) myCreateLiveRev++;

  sendHangoutBroadcast('create_live', {
    peerId: clientPeerId,
    targetPeerId: targetPeerId || '',
    areaName: getCurrentAreaKey(),
    active: true,
    img: snap.img,
    w: snap.w,
    h: snap.h,
    type: snap.type,
    name: snap.name,
    hasPixels: Boolean(snap.hasPixels),
    rev: myCreateLiveRev
  });
}

function applyIncomingCreateLive(payload) {
  if (!payload || !payload.peerId || payload.peerId === clientPeerId) return;
  if (payload.targetPeerId && payload.targetPeerId !== clientPeerId) return;
  const peer = runtime.remotePeers.get(payload.peerId);
  if (!peer) return;

  const sameArea = !payload.areaName || payload.areaName === getCurrentAreaKey();
  if (!payload.active) {
    const wasCreating = Boolean(peer.creating);
    const stillCreating = Boolean(payload.stillCreating);
    peer.creating = stillCreating;
    peer.createLiveOn = false;
    peer.createLive = null;
    peer.createLiveRev = 0;
    if (wasCreating && !stillCreating && payload.saved && sameArea && canSpawnRemoteCosmeticFx()) {
      const cx = peer.x + TILE * 0.5;
      const cy = peer.y - 6;
      const cols = ['#ffd48c', '#f28c38', '#ffffff', '#ffe5b0'];
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2 + Math.random() * 0.4;
        const spd = 22 + Math.random() * 20;
        spawnParticle(cx, cy, Math.cos(ang) * spd, Math.sin(ang) * spd - 14, 0.55 + Math.random() * 0.2, cols[i % cols.length], 2.2, 24, { glimmer: true });
      }
    }
    return;
  }

  const wasCreating = Boolean(peer.creating);
  peer.creating = true;
  peer.createLiveOn = true;
  const rev = Number(payload.rev) || 0;
  const isNewStroke = rev > (peer.createLiveRev || 0);
  if (rev > (peer.createLiveRev || 0)) peer.createLiveRev = rev;
  if (isNewStroke) peer.createBoostUntil = state.uiTime + 0.85;
  if (!wasCreating && sameArea) {
    emitWorldEvent('peer:creating', { peerId: peer.id });
  }
  if (state.showLiveCreateView === false) {
    peer.createLive = null;
    return;
  }

  if (!peer.createLive) {
    peer.createLive = {
      active: true,
      imgUrl: '',
      canvas: null,
      w: TILE,
      h: TILE,
      type: '',
      name: '',
      hasPixels: false,
      rev: 0,
      receivedOnce: false,
      startedAt: state.uiTime,
      updatedAt: state.uiTime,
      _loadSeq: 0
    };
  }
  const live = peer.createLive;
  live.active = true;
  live.receivedOnce = true;
  live.w = Math.max(8, Math.min(57, Math.round(Number(payload.w) || TILE)));
  live.h = Math.max(8, Math.min(57, Math.round(Number(payload.h) || TILE)));
  live.type = String(payload.type || '').toUpperCase().slice(0, 14);
  live.name = String(payload.name || '').toUpperCase().slice(0, 16);
  live.hasPixels = Boolean(payload.hasPixels);
  live.rev = rev;
  if (isNewStroke || !wasCreating) live.updatedAt = state.uiTime;

  if (isNewStroke && live.hasPixels && sameArea && canSpawnRemoteCosmeticFx() && (state.uiTime - (peer.lastCreateSparkAt || 0) >= 0.45)) {
    peer.lastCreateSparkAt = state.uiTime;
    const cx = peer.x + TILE * 0.5 + (Math.random() - 0.5) * 12;
    const cy = peer.y - 2;
    spawnParticle(cx, cy, (Math.random() - 0.5) * 16, -24 - Math.random() * 14, 0.55, '#ffd48c', 1.8, -8, { glimmer: true });
    spawnParticle(cx + 2, cy - 2, (Math.random() - 0.5) * 12, -18 - Math.random() * 12, 0.45, '#ffffff', 1.4, -6);
  }

  const rawImg = typeof payload.img === 'string' ? payload.img : '';
  if (!live.hasPixels || !rawImg) {
    live.imgUrl = '';
    live.canvas = null;
    return;
  }
  if (!rawImg.startsWith('data:image/png;base64,') || rawImg.length > 12000) return;
  if (rawImg === live.imgUrl && live.canvas) return;

  live.imgUrl = rawImg;
  const seq = ++live._loadSeq;
  const im = new Image();
  im.onload = () => {
    if (!peer.createLive || peer.createLive !== live || live._loadSeq !== seq) return;
    const iw = Math.max(1, Math.min(64, im.naturalWidth || live.w));
    const ih = Math.max(1, Math.min(64, im.naturalHeight || live.h));
    const c = document.createElement('canvas');
    c.width = iw;
    c.height = ih;
    const cx2 = c.getContext('2d');
    cx2.imageSmoothingEnabled = false;
    cx2.clearRect(0, 0, iw, ih);
    cx2.drawImage(im, 0, 0, iw, ih);
    live.canvas = c;
    live.w = iw;
    live.h = ih;
  };
  im.src = rawImg;
}

function computeMyPoseCode() {
  if (player.dead) return 'DEAD';
  if (state.editorOpen) return 'CREATE';
  if (player.laying) return 'LAY';
  if (player.climbing) return 'CLIMB';
  if (player.inLiquid) return player.swimming ? 'SWIM' : 'STAND';
  if (player.sitting) return 'SIT';
  if (!(player.grounded || player.onWalkableBack)) return player.vy < 0 ? 'JUMP' : 'FALL';
  if ((player.onWalkableBack ? Math.hypot(player.vx, player.vy) : Math.abs(player.vx)) > 8) return player.running ? 'RUN' : 'WALK';
  return 'STAND';
}

function broadcastMyPosition(force = false) {
  if (!isHangoutSocketLive()) return;
  const now = performance.now();
  if (!force && (now - lastBroadcastPosAt) < 80) return;

  const prevRev = myAvatarRev;
  const av = getMyAvatarSpec();
  if (av.avatarRev !== prevRev) {
    broadcastMyAvatar(false);
  }

  const px = Math.round(player.x * 10) / 10;
  const py = Math.round(player.y * 10) / 10;
  const vx = Math.round(player.vx);
  const vy = Math.round(player.vy);
  const areaName = getCurrentAreaKey();
  const pose = computeMyPoseCode();
  const creating = Boolean(state.editorOpen && !player.dead);
  const createLiveOn = Boolean(creating && state.shareLiveCreate !== false);
  const createRev = createLiveOn ? myCreateLiveRev : 0;
  const blinking = Boolean(player.blinkDur > 0 || state.windowUnfocused);
  const talking = Boolean(!player.dead && !player.laying && !creating && player.talkTimer > 0);
  const typing = Boolean(!creating && state.chatOpen && state.mode === 'PLAY' && !player.dead);
  const hurt = Boolean(runtime.hurtFlash > 0 || player.damageFlashTimer > 0);
  const swinging = runtime.holdSwingTimer > 0;
  const mountTx = runtime.mount && Number.isFinite(runtime.mount.tx) ? runtime.mount.tx : null;
  const mountTy = runtime.mount && Number.isFinite(runtime.mount.ty) ? runtime.mount.ty : null;
  const comp = runtime.companionDyn;
  const compX = comp && Number.isFinite(comp.x) ? Math.round(comp.x * 10) / 10 : undefined;
  const compY = comp && Number.isFinite(comp.y) ? Math.round(comp.y * 10) / 10 : undefined;
  const compFacing = comp ? (comp.facing || player.facing) : undefined;
  const compMarker = comp ? (comp.marker || 'DEFAULT') : undefined;
  const myWorldRev = (cloudState.isRoomHost && !cloudState.isPublicHub && getActiveWorldKind() === 'personal') ? hostWorldRev : 0;

  const sig = `${px}|${py}|${player.facing}|${pose}|${blinking ? 1 : 0}|${talking ? 1 : 0}|${typing ? 1 : 0}|${creating ? 1 : 0}|${createLiveOn ? 1 : 0}|${createRev}|${hurt ? 1 : 0}|${swinging ? 1 : 0}|${av.avatarRev}|${myWorldRev}|${mountTx}|${mountTy}|${compX}|${compY}|${compMarker}|${areaName}`;
  if (!force && sig === lastBroadcastPayload && (now - lastBroadcastPosAt) < 2200) return;

  lastBroadcastPosAt = now;
  lastBroadcastPayload = sig;
  sendHangoutBroadcast('move', {
    peerId: clientPeerId,
    userId: cloudState.user ? cloudState.user.id : '',
    name: cloudState.displayName || 'PLAYER',
    color: clientColor,
    areaName,
    x: px,
    y: py,
    vx,
    vy,
    facing: player.facing,
    pose,
    grounded: Boolean(player.grounded || player.onWalkableBack),
    climbing: Boolean(player.climbing),
    sitting: Boolean(player.sitting),
    laying: Boolean(player.laying),
    swimming: Boolean(player.swimming),
    dead: Boolean(player.dead),
    blinking,
    talking,
    typing,
    creating,
    createLiveOn,
    createRev,
    hurt,
    swinging,
    mountId: av.mountId,
    mountTx,
    mountTy,
    motionId: av.motionId,
    compX,
    compY,
    compFacing,
    compMarker,
    avatarRev: av.avatarRev,
    worldRev: myWorldRev
  });
}

export function tickCloudHangout(dt) {
  const nowMs = Date.now();
  if (nowMs - lastInvitePruneAt >= 1000) {
    lastInvitePruneAt = nowMs;
    pruneExpiredInvites();
    // Self-heal any visible peer whose equipped Body/Wearable/Holdable sprite hasn't arrived yet (even while idle!)
    if (isHangoutSocketLive() && runtime.remotePeers.size > 0) {
      for (const peer of runtime.remotePeers.values()) {
        if (!peer) continue;
        const missingSprite =
          (peer.bodyId && !getSpriteById(peer.bodyId)) ||
          (peer.holdId && !getSpriteById(peer.holdId)) ||
          (peer.mountId && !getSpriteById(peer.mountId)) ||
          (peer.motionId && !getSpriteById(peer.motionId)) ||
          (peer.compId && !getSpriteById(peer.compId)) ||
          (peer.wear && (
            (peer.wear.BACK && !getSpriteById(peer.wear.BACK)) ||
            (peer.wear.BODY && !getSpriteById(peer.wear.BODY)) ||
            (peer.wear.FACE && !getSpriteById(peer.wear.FACE)) ||
            (peer.wear.HAT && !getSpriteById(peer.wear.HAT))
          ));
        if (missingSprite) {
          requestPeerAvatar(peer.id);
        }
      }
    }
  }
  if (nowMs - lastHealthCheckAt >= 12000) {
    lastHealthCheckAt = nowMs;
    ensureRealtimeHealth(false);
  }
  if (!hangoutChannel || cloudState.roomStatus !== 'live') return;
  // Guest Host-Presence Watchdog: auto-exit ghost personal instance if host stays disconnected for 4s
  if (!cloudState.isRoomHost && !cloudState.isPublicHub && hostSeenInRoom && hostMissingSince > 0) {
    const curW = getActiveWorld();
    if (curW && isVisitingWorld(curW) && !curW.isPublishedVisit && (nowMs - hostMissingSince) >= 4000) {
      hostMissingSince = 0;
      leaveHangoutRoom(true, false, { returnToast: 'HOST LEFT THE WORLD' });
      return;
    }
  }
  broadcastMyPosition(false);
  const lerp = Math.min(1, dt * 15);
  const myAreaKey = getCurrentAreaKey();
  const allowPeerFx = canSpawnRemoteCosmeticFx();
  for (const peer of runtime.remotePeers.values()) {
    const prevX = peer.x;
    const prevY = peer.y;
    peer.x += (peer.targetX - peer.x) * lerp;
    peer.y += (peer.targetY - peer.y) * lerp;
    if (peer.compTargetX !== undefined && peer.compTargetY !== undefined) {
      peer.compX += (peer.compTargetX - peer.compX) * lerp;
      peer.compY += (peer.compTargetY - peer.compY) * lerp;
    }
    if (peer.swingTimer > 0) peer.swingTimer = Math.max(0, peer.swingTimer - dt);
    if (peer.climbing) {
      const dClimb = Math.hypot(peer.x - prevX, peer.y - prevY);
      if (dClimb > 0.15) peer.climbAnimAcc = (peer.climbAnimAcc || 0) + dClimb * 0.16;
    }
    if (peer.creating && !peer.dead) {
      const cBodySp = peer.bodyId ? getSpriteById(peer.bodyId) : null;
      const cFps = cBodySp ? getSpriteStateFps(cBodySp, 'CREATE') : 4;
      const strokeActive = (peer.createBoostUntil || 0) > state.uiTime;
      const rate = strokeActive ? cFps : Math.max(1.6, cFps * 0.45);
      peer.createAnimAcc = (peer.createAnimAcc || 0) + dt * rate;
    }
    // Same-area remote peer Motion expiry & custom Cel-3 Effect emitter (never global!)
    if (peer.motionId && !peer.dead) {
      const elapsed = Math.max(0, state.uiTime - (peer.motionStartAt || 0));
      if (peer.motionDuration > 0 && elapsed >= peer.motionDuration) {
        peer.motionId = null;
        peer.motionDuration = 0;
        peer.motionEmitter = { started: false, fxTick: 0 };
      } else if (allowPeerFx && peer.areaName === myAreaKey) {
        const mSp = getSpriteById(peer.motionId);
        if (mSp) {
          if (!peer.motionEmitter) peer.motionEmitter = { started: false, fxTick: 0 };
          const effCanvas = getMotionEffectCanvas(mSp);
          if (effCanvas) {
            tickMotionEmitter(
              peer.motionEmitter,
              effCanvas,
              mSp.size,
              mSp.motionOpts,
              runtime.motionEffects,
              peer.x + TILE * 0.5,
              peer.y + TILE,
              peer.facing,
              dt,
              elapsed
            );
          }
        }
      }
    }
  }
}

export function initCloudSync() {
  onWorldEvent('storage:sprites-saved', () => {
    clearPendingDeletes('sprites', state.sprites.map(s => s && s.id).filter(Boolean));
    if (isHangoutSocketLive()) {
      // If the player created/edited their currently equipped Body/Wearable/Holdable, push updated art live to room!
      const prevRev = myAvatarRev;
      const spec = getMyAvatarSpec();
      if (spec.avatarRev !== prevRev) {
        broadcastMyAvatar(true);
        broadcastMyPosition(true);
      } else {
        broadcastMyAvatar(false);
      }
    }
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
    if (isHangoutSocketLive() && cloudState.isRoomHost && !cloudState.isPublicHub && getActiveWorldKind() === 'personal') {
      hostWorldRev++;
      clearTimeout(spriteDeleteSyncTimer);
      spriteDeleteSyncTimer = setTimeout(() => {
        spriteDeleteSyncTimer = null;
        shareActiveAreaToRoom(true);
      }, 120);
    }
  });
  onWorldEvent('storage:world-deleted', payload => {
    if (payload && Array.isArray(payload.worldIds)) deleteWorldsInCloud(payload.worldIds);
  });

  onWorldEvent('world:sprite-edited', payload => {
    if (!payload || !payload.spriteId) return;
    if (!isHangoutSocketLive() || !cloudState.isRoomHost || cloudState.isPublicHub || getActiveWorldKind() !== 'personal') return;
    const world = getActiveWorld();
    if (!world) return;
    const usedHere = isSpriteUsedInWorld(world, payload.spriteId) || roomSentSpriteStamps.has(payload.spriteId);
    if (!usedHere) return;
    hostWorldRev++;
    broadcastRoomSprite(payload.spriteId, '', true);
    if (payload.migrated) {
      setTimeout(() => shareActiveAreaToRoom(true), 120);
    }
  });

  onWorldEvent('world:meta-changed', () => {
    broadcastWorldMeta();
  });
  onWorldEvent('world:bgm-changed', () => {
    broadcastWorldMeta();
  });

  onWorldEvent('world:rules-changed', payload => {
    if (!isHangoutSocketLive() || !cloudState.isRoomHost || cloudState.isPublicHub) return;
    if (!payload || payload.gravityScale === undefined) return;
    hostWorldRev++;
    sendHangoutBroadcast('world_rules', {
      hostPeerId: clientPeerId,
      gravityScale: sanitizeWorldGravity(payload.gravityScale)
    });
  });

  const onLocalAvatarChanged = () => {
    if (!isHangoutSocketLive()) return;
    getMyAvatarSpec();
    broadcastMyAvatar(true);
    trackHangoutPresence(true);
    broadcastMyPosition(true);
  };
  onWorldEvent('player:body-change', onLocalAvatarChanged);
  onWorldEvent('player:gear-change', onLocalAvatarChanged);

  onWorldEvent('editor:state-changed', payload => {
    if (!isHangoutSocketLive()) return;
    if (payload && payload.open) {
      broadcastMyPosition(true);
      if (state.shareLiveCreate !== false) broadcastMyCreateLive(true);
    } else {
      broadcastMyCreateLive(true, '', Boolean(payload && payload.saved));
      broadcastMyPosition(true);
    }
  });
  onWorldEvent('editor:canvas-changed', () => {
    if (!isHangoutSocketLive() || !state.editorOpen || state.shareLiveCreate === false) return;
    broadcastMyCreateLive(false);
  });
  onWorldEvent('prefs:live-create-changed', payload => {
    if (payload && payload.shareChanged && isHangoutSocketLive() && state.editorOpen) {
      broadcastMyPosition(true);
      broadcastMyCreateLive(true);
    }
    if (payload && payload.showChanged) {
      if (state.showLiveCreateView === false) {
        for (const peer of runtime.remotePeers.values()) {
          if (peer) peer.createLive = null;
        }
      } else if (isHangoutSocketLive()) {
        for (const peer of runtime.remotePeers.values()) {
          if (peer && peer.creating && peer.createLiveOn && !peer.dead) {
            peerCreateReqAt.delete(peer.id);
            requestPeerCreateLive(peer.id);
          }
        }
      }
    }
  });
  onWorldEvent('player:motion', payload => {
    if (!isHangoutSocketLive()) return;
    getMyAvatarSpec();
    if (payload && payload.spriteId) {
      broadcastMyAvatar(false);
    }
    broadcastMyPosition(true);
  });
  onWorldEvent('player:dynamic-change', onLocalAvatarChanged);

  onWorldEvent('player:dynamic-action', () => {
    if (!isHangoutSocketLive()) return;
    sendHangoutBroadcast('world_action', { peerId: clientPeerId, areaName: getCurrentAreaKey(), kind: 'comp_action' });
  });

  onWorldEvent('player:jump', payload => {
    if (!isHangoutSocketLive() || !payload) return;
    const jx = Number.isFinite(Number(payload.x)) ? Number(payload.x) : player.x;
    const jy = Number.isFinite(Number(payload.y)) ? Number(payload.y) : player.y;
    sendHangoutBroadcast('world_action', {
      peerId: clientPeerId,
      areaName: getCurrentAreaKey(),
      kind: 'jump_dust',
      x: Math.round(jx + player.w * 0.5),
      y: Math.round(jy + player.h),
      facing: Number(payload.facing) < 0 ? -1 : 1,
      surfaceSound: typeof payload.surfaceSound === 'string' ? payload.surfaceSound : 'DEFAULT',
      color: typeof payload.color === 'string' ? payload.color : null
    });
  });

  onWorldEvent('player:death', payload => {
    if (!isHangoutSocketLive()) return;
    const cause = payload && payload.cause;
    const col = cause === 'drown' ? '#a8dff8' : (cause === 'abyss' ? '#d8a557' : '#cf5959');
    sendHangoutBroadcast('world_action', {
      peerId: clientPeerId,
      areaName: getCurrentAreaKey(),
      kind: 'burst',
      x: Math.round(player.x + player.w * 0.5),
      y: Math.round(player.y + player.h * 0.5),
      color: col,
      light: '#ffd48c',
      count: 10,
      speed: 68
    });
  });

  onWorldEvent('mp:action', payload => {
    if (!isHangoutSocketLive() || !payload || !payload.kind) return;
    sendHangoutBroadcast('world_action', {
      peerId: clientPeerId,
      areaName: getCurrentAreaKey(),
      ...payload
    });
  });

  onWorldEvent('mp:peer-fx', payload => {
    if (!isHangoutSocketLive() || !payload || !payload.kind) return;
    broadcastMyPeerTransition(payload.kind, payload);
  });

  onWorldEvent('world:will-leave', payload => {
    if (!isHangoutSocketLive()) return;
    const targetId = payload && payload.targetWorldId;
    const stayingSameHostedRoom = Boolean(
      cloudState.isRoomHost &&
      !cloudState.isPublicHub &&
      targetId &&
      !isHubWorld(targetId) &&
      !isVisitingWorld(targetId)
    );
    broadcastMyPeerTransition((payload && payload.kind) || 'leave', {
      leavingRoom: !stayingSameHostedRoom,
      color: payload && payload.color,
      light: payload && payload.light
    });
    if (!stayingSameHostedRoom) {
      lastDepartureBroadcastAt = Date.now();
    }
  });

  onWorldEvent('player:typing-change', () => {
    if (!isHangoutSocketLive()) return;
    broadcastMyPosition(true);
  });

  onWorldEvent('player:say', payload => {
    if (!isHangoutSocketLive() || !payload || !payload.text) return;
    sendHangoutBroadcast('chat', {
      peerId: clientPeerId,
      name: cloudState.displayName || 'PLAYER',
      areaName: getCurrentAreaKey(),
      text: String(payload.text).slice(0, 96)
    });
  });

  onWorldEvent('player:play-note', payload => {
    if (!isHangoutSocketLive() || !payload) return;
    const recent = Array.isArray(payload.recentNotes) ? payload.recentNotes : [];
    const last = recent[recent.length - 1];
    const midi = Number.isFinite(Number(payload.midi)) ? Number(payload.midi) : (last ? Number(last.midi) : NaN);
    if (!Number.isFinite(midi)) return;
    sendHangoutBroadcast('note', {
      peerId: clientPeerId,
      areaName: getCurrentAreaKey(),
      note: String(payload.note || (last && last.note) || '♪').slice(0, 6),
      fullNote: String(payload.fullNote || (last && last.fullNote) || payload.note || '♪').slice(0, 6),
      midi,
      voice: payload.voice || 'FELT_PIANO',
      sustain: Number.isFinite(Number(payload.sustain)) ? Number(payload.sustain) : 0.55,
      brightness: Number.isFinite(Number(payload.brightness)) ? Number(payload.brightness) : 0.72,
      reverb: Number.isFinite(Number(payload.reverb)) ? Number(payload.reverb) : 0.36,
      volume: Number.isFinite(Number(payload.volume)) ? Number(payload.volume) : 0.80
    });
  });

  onWorldEvent('world:changed', payload => {
    const nextId = (payload && payload.worldId) || state.activeWorldId;
    const arrivalKind = (payload && payload.arrivalKind) || 'enter';
    if (isHubWorld(nextId)) {
      if (isBrowserOnline() && cloudState.user) {
        if (!(cloudState.isPublicHub && (cloudState.roomStatus === 'live' || cloudState.roomStatus === 'joining'))) {
          joinInstanceRoom(HUB_INSTANCE_TOPIC, { mode: 'public', asHost: false, isHub: true, arrivalKind });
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
              isHub: false,
              arrivalKind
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
      // If hosting a live Party or Public personal instance:
      // - Subareas within the SAME root world stay synced seamlessly!
      // - Switching to a DIFFERENT root personal world closes the old instance so guests aren't stranded or pulled into another private world!
      if (cloudState.isRoomHost && cloudState.roomStatus === 'live') {
        const nextW = getActiveWorld();
        const nextRootId = (nextW && nextW.parentWorldId) ? nextW.parentWorldId : nextId;
        if (cloudState.hostedRootWorldId && nextRootId !== cloudState.hostedRootWorldId) {
          leaveHangoutRoom(true, false, {
            closeReason: 'host_switched_world',
            closeMessage: 'HOST SWITCHED TO ANOTHER WORLD',
            flushMs: 75
          });
          return;
        }
        pendingOutgoingTileOps.clear();
        clearTimeout(outgoingTileFlushTimer);
        outgoingTileFlushTimer = null;
        hostWorldRev++;
        roomSentSpriteStamps.clear();
        trackHangoutPresence();
        trackOnlineLobbyPresence();
        broadcastMyPosition(true);
        broadcastMyPeerTransition(arrivalKind, { color: payload && payload.color, light: payload && payload.light });
        shareActiveAreaToRoom(true);
        return;
      }
    }
    if (isHangoutSocketLive()) {
      // Force immediate presence + full avatar + position + arrival animation after warping into a visited/hub world!
      trackHangoutPresence(true);
      broadcastMyPosition(true);
      broadcastMyAvatar(true);
      broadcastMyPeerTransition(arrivalKind, { color: payload && payload.color, light: payload && payload.light });
      setTimeout(() => {
        if (isHangoutSocketLive()) {
          broadcastMyPosition(true);
          broadcastMyAvatar(true);
        }
      }, 650);
    }
    trackOnlineLobbyPresence();
  });

  onWorldEvent('world:tile-changed', payload => {
    if (isApplyingRemoteTile || !payload) return;
    queueOutgoingTileOp(payload);
  });

  onWorldEvent('world:tiles-batch-changed', payload => {
    if (isApplyingRemoteTile || !payload || !Array.isArray(payload.ops)) return;
    for (let i = 0; i < payload.ops.length; i++) {
      queueOutgoingTileOp(payload.ops[i]);
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      unloadDisconnected = false;
      ensureRealtimeHealth(true);
    }
  });

  // Immediately broadcast logoff animation + untrack presence + close WebSocket on tab/browser close or reload!
  window.addEventListener('pagehide', () => {
    handleBrowserUnloadDisconnect();
  });
  window.addEventListener('unload', () => {
    handleBrowserUnloadDisconnect();
  });
  window.addEventListener('pageshow', e => {
    if (e && e.persisted) {
      unloadDisconnected = false;
      ensureRealtimeHealth(true);
    }
  });

  window.addEventListener('online', () => {
    cloudState.isOnline = true;
    if (cloudState.user) {
      syncCloudNow({ silent: true });
      connectOnlineLobby();
      loadFriendsList(true);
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

  // Handle Supabase Auth OAuth / email confirmation / magic-link / error redirect callbacks on load!
  const urlAuth = parseAuthCallbackFromUrl();
  const pendingOAuthOnBoot = peekPendingOAuth();
  if (urlAuth && urlAuth.kind === 'error') {
    const failedOAuth = consumePendingOAuth();
    cleanAuthUrlParams();
    const rawDesc = String(urlAuth.description || urlAuth.error || '');
    const isExpired = String(urlAuth.code || '').toLowerCase() === 'otp_expired' ||
      rawDesc.toLowerCase().includes('expired');
    const msg = isExpired
      ? 'CONFIRM LINK EXPIRED — SIGN IN OR RESEND'
      : formatAuthError({ message: rawDesc || urlAuth.code || 'AUTH LINK ERROR' }, 'AUTH LINK ERROR', failedOAuth ? failedOAuth.provider : '');
    setCloudStatus('error', msg);
    setTimeout(() => showToast(msg, { tone: 'error' }), 350);
  }

  // Capture shareable world/instance invite links (?join=... or ?world=...) and clean the URL bar
  const urlJoin = parseJoinLinkFromUrl();
  if (urlJoin) {
    setPendingJoinLink(urlJoin);
    cleanJoinUrlParams();
  }
  const pendingJoinOnBoot = peekPendingJoinLink();

  // Warm up Supabase automatically if online AND (user previously signed in OR returning from OAuth/email redirect OR opening an invite link)
  let hasStoredAuth = false;
  try {
    hasStoredAuth = Boolean(localStorage.getItem('spritelab_supabase_auth_v1'));
  } catch (_) {}
  if (isBrowserOnline() && (hasStoredAuth || pendingOAuthOnBoot || (urlAuth && urlAuth.kind === 'callback'))) {
    if ((urlAuth && urlAuth.kind === 'callback') || pendingOAuthOnBoot) {
      pendingUrlAuthCallback = true;
      const bootLabel = pendingOAuthOnBoot
        ? (pendingOAuthOnBoot.action === 'link' ? `LINKING ${formatProviderName(pendingOAuthOnBoot.provider)}...` : `SIGNING IN WITH ${formatProviderName(pendingOAuthOnBoot.provider)}...`)
        : 'CONFIRMING EMAIL...';
      setCloudStatus('connecting', bootLabel);
      ensureSupabaseClient();
    } else if (pendingJoinOnBoot) {
      ensureSupabaseClient();
    } else {
      setTimeout(() => { ensureSupabaseClient(); }, 350);
    }
  } else if (pendingJoinOnBoot) {
    if (!isBrowserOnline()) {
      clearPendingJoinLink();
      setTimeout(() => showToast('NO INTERNET — CANNOT OPEN INVITE LINK', { tone: 'error' }), 420);
    } else {
      setTimeout(() => promptSignInForPendingJoin(), 480);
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
