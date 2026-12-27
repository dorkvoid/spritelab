import { isBuiltinHubSpriteId, isHubWorld } from './hubworld.js';

/* =========================================================================
   CREATION INTEGRITY, ATTRIBUTION & ROOM PERMISSIONS
   - Every creation is stamped with creatorId + creatorName at creation time.
   - Creations are LOCKED by default (allowClone: false): only the creator can
     edit, clone, or export them unless the creator explicitly toggles CLONEABLE.
   - Foreign locked creations received in online rooms stay strictly ephemeral
     in runtime.remoteSprites and are NEVER saved into another user's library.
   ========================================================================= */
const LOCAL_CREATOR_ID_KEY = 'spritelab_creator_id_v1';
const GUEST_NAME_KEY = 'spritelab_guest_name_v1';
const SUPABASE_AUTH_STORAGE_KEY = 'spritelab_supabase_auth_v1';

function readStoredCloudUserId() {
  try {
    const raw = localStorage.getItem(SUPABASE_AUTH_STORAGE_KEY);
    if (!raw) return '';
    const parsed = JSON.parse(raw);
    let id = (parsed && parsed.user && parsed.user.id)
      || (parsed && parsed.currentSession && parsed.currentSession.user && parsed.currentSession.user.id)
      || '';
    if (!id && parsed && typeof parsed.access_token === 'string') {
      const parts = parsed.access_token.split('.');
      if (parts.length >= 2) {
        const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
        const payload = JSON.parse(atob(b64));
        if (payload && typeof payload.sub === 'string') id = payload.sub;
      }
    }
    return typeof id === 'string' ? id.trim() : '';
  } catch (_) {
    return '';
  }
}

let activeCloudUserId = readStoredCloudUserId();
let activeDisplayName = '';
let activeRoomEditGuard = null; // (world) => { ok, reason }

function getOrCreateLocalCreatorId() {
  try {
    const existing = localStorage.getItem(LOCAL_CREATOR_ID_KEY);
    if (existing && existing.trim()) return existing.trim();
    const fresh = 'cr_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 9);
    localStorage.setItem(LOCAL_CREATOR_ID_KEY, fresh);
    return fresh;
  } catch (_) {
    return 'cr_local';
  }
}

const localCreatorId = getOrCreateLocalCreatorId();

export function getLocalCreatorId() {
  return localCreatorId;
}

export function getStoredCloudUserId() {
  return readStoredCloudUserId();
}

export function setIntegrityIdentity(cloudUserId = '', displayName = '') {
  const prevUid = activeCloudUserId;
  activeCloudUserId = typeof cloudUserId === 'string' ? cloudUserId.trim() : '';
  activeDisplayName = typeof displayName === 'string' ? displayName.trim().toUpperCase().slice(0, 20) : '';
  return prevUid !== activeCloudUserId;
}

export function setRoomEditGuard(fn) {
  activeRoomEditGuard = typeof fn === 'function' ? fn : null;
}

export function isBrowserOnline() {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

export function isCloudSignedIn() {
  return Boolean(activeCloudUserId);
}

export function getCurrentCreatorId() {
  return activeCloudUserId || localCreatorId;
}

export function getCurrentCreatorName() {
  if (activeDisplayName) return activeDisplayName;
  try {
    const saved = localStorage.getItem(GUEST_NAME_KEY);
    if (saved && saved.trim()) return saved.trim().toUpperCase().slice(0, 20);
  } catch (_) {}
  return 'PLAYER';
}

export function isOwnedByCurrentUser(sp) {
  if (!sp) return false;
  if (sp._builtinHub || isBuiltinHubSpriteId(sp.id)) return false;
  if (sp._remoteLocked) return false;
  if (sp.collected) return false;
  const cid = typeof sp.creatorId === 'string' ? sp.creatorId.trim() : '';
  if (!cid) return true; // Legacy local creations before attribution belong to this user
  return cid === localCreatorId || (Boolean(activeCloudUserId) && cid === activeCloudUserId);
}

export function isCollectedSprite(sp) {
  if (!sp || sp._builtinHub || isBuiltinHubSpriteId(sp.id)) return false;
  return Boolean(sp.collected) || !isOwnedByCurrentUser(sp);
}

export function canEditSprite(sp) {
  return isOwnedByCurrentUser(sp);
}

export function canCloneSprite(sp) {
  if (!sp || sp._builtinHub || isBuiltinHubSpriteId(sp.id)) return false;
  if (isOwnedByCurrentUser(sp)) return true;
  return Boolean(sp.allowClone);
}

export function canExportSprite(sp) {
  if (!sp || sp._builtinHub || isBuiltinHubSpriteId(sp.id)) return false;
  if (isOwnedByCurrentUser(sp)) return true;
  return Boolean(sp.allowClone);
}

export function getSpriteCreatorLabel(sp) {
  if (!sp) return '';
  if (sp._builtinHub || isBuiltinHubSpriteId(sp.id)) return 'SPRITELAB';
  const name = typeof sp.creatorName === 'string' ? sp.creatorName.trim().toUpperCase().slice(0, 20) : '';
  return name || (isOwnedByCurrentUser(sp) ? getCurrentCreatorName() : 'CREATOR');
}

export function isRemixSprite(sp) {
  if (!sp || sp._builtinHub || isBuiltinHubSpriteId(sp.id)) return false;
  return Boolean(typeof sp.originCreatorName === 'string' && sp.originCreatorName.trim());
}

export function getRemixOriginLabel(sp, compact = false) {
  if (!isRemixSprite(sp)) return '';
  const origCreator = String(sp.originCreatorName || '').trim().toUpperCase().slice(0, 20);
  const origName = typeof sp.originName === 'string' ? sp.originName.trim().toUpperCase().slice(0, 20) : '';
  if (compact || !origName) {
    return `REMIX · BY ${origCreator}`;
  }
  return `REMIX OF ${origName} · BY ${origCreator}`;
}

export function canEditWorldNow(world) {
  if (!world) return { ok: false, allowed: false, reason: 'NO ACTIVE WORLD' };
  if (isHubWorld(world)) {
    return { ok: false, allowed: false, reason: 'HUB IS PROTECTED (PLAY ONLY)' };
  }
  if (activeRoomEditGuard) {
    const res = activeRoomEditGuard(world);
    if (res && typeof res.ok === 'boolean') {
      return { ok: res.ok, allowed: res.ok, reason: res.reason || (res.ok ? '' : 'WORLD IS PROTECTED') };
    }
  }
  if (world.isVisiting) {
    return { ok: false, allowed: false, reason: 'VISITING WORLD IS VIEW ONLY' };
  }
  return { ok: true, allowed: true, reason: '' };
}
