import { SFX } from './audio.js';
import {
  getWearableSlot,
  isDynamicCompanion,
  isHoldableInstrument,
  sanitizeWorldGravity,
  STARTER_TILE_ID
} from './constants.js';
import { showToast } from './dom.js';
import { emitWorldEvent } from './events.js';
import { isBuiltinHubSpriteId, isHubWorld } from './hubworld.js';
import {
  getCurrentCreatorId,
  getCurrentCreatorName,
  isBrowserOnline,
  isOwnedByCurrentUser
} from './integrity.js';
import {
  captureCompanionVisual,
  captureCurrentCharVisual,
  triggerBodyAnim,
  triggerGearAnim
} from './renderer.js';
import {
  equipWearableSprite,
  getSpriteById,
  isVisitingWorld,
  rebuildSpriteIndex,
  runtime,
  state,
  VISITING_WORLD_ID
} from './state.js';
import {
  sanitizeSprite,
  sanitizeWorld,
  saveSpritesNow,
  serializeSprite
} from './storage.js';
import {
  cloudState,
  ensureSupabaseClient,
  leaveHangoutRoom,
  registerPublishedWorldOpener
} from './cloud.js';
import { renderSidebar } from './ui/sidebar.js';
import { setMode, updateTopUI } from './ui/topbar.js';
import { countWorldTiles, renderWorldPreviewCanvas } from './ui/worlds.js';
import { generateUniqueName } from './utils.js';

/* =========================================================================
   SPRITELAB DISCOVER — PUBLIC WORLDS & CREATIONS CATALOG (SUPABASE)
   - Anyone online (even signed-out guests) can browse, inspect, try on gear,
     collect CLONEABLE creations, and visit published worlds (view-only).
   - Signed-in creators can publish, update, unpublish, and like items.
   - Creation integrity is preserved: LOCKED creations cannot be cloned into
     another player's editable library.
   ========================================================================= */
export const discoverState = {
  worlds: [],
  creations: [],
  likedWorlds: new Set(),
  likedCreations: new Set(),
  myPublishedWorldIds: new Map(),   // local world_id -> { id, updated_at, description }
  myPublishedSpriteIds: new Map(),  // local sprite_id -> { id, updated_at, description, allow_clone }
  loading: false,
  error: ''
};

export const DISCOVER_CATEGORY_TYPES = {
  GEAR: ['BODY', 'WEARABLE', 'HOLDABLE', 'MOUNTABLE'],
  TERRAIN: ['SOLID', 'SLOPE', 'SLIDEY', 'BOUNCY', 'CRUMBLING', 'MOVING', 'CLIMBABLE', 'LIQUID', 'HARMFUL'],
  PROPS: ['BACK', 'THING', 'BIG_THING', 'CHANGING', 'LIVING', 'DYNAMIC', 'GATHERABLE', 'PUSHING', 'ACTIVATOR', 'TRANSPORTING', 'HOLDER', 'VIEWABLE', 'TEXTUAL', 'INTERACTING', 'PLACES'],
  FX: ['LIGHT', 'ENVIRONMENT', 'FARBACK'],
  AUDIO: ['SOUND', 'MUSIC', 'INSTRUMENT']
};

export function canTryOnCreation(sp) {
  if (!sp) return false;
  return (
    (sp.type === 'BODY' && sp.subType !== 'MOTION') ||
    sp.type === 'WEARABLE' ||
    sp.type === 'HOLDABLE' ||
    isHoldableInstrument(sp) ||
    isDynamicCompanion(sp)
  );
}

function collectWorldReferencedSpriteIds(world) {
  const used = new Set();
  if (!world) return used;
  const addId = id => {
    if (!id || id === STARTER_TILE_ID || isBuiltinHubSpriteId(id)) return;
    used.add(id);
  };
  for (const layerName of ['bg', 'main', 'fg']) {
    const map = (world.layers && world.layers[layerName]) || {};
    for (const k in map) addId(map[k]);
  }
  if (world.bgmSpriteId) addId(world.bgmSpriteId);

  // One-hop expansion for HOLDER items, BIG_THING rewards, and INTERACTING references
  const firstPass = Array.from(used);
  for (let i = 0; i < firstPass.length; i++) {
    const sp = getSpriteById(firstPass[i]);
    if (!sp) continue;
    if (sp.type === 'HOLDER' && sp.holderOpts && Array.isArray(sp.holderOpts.items)) {
      for (let j = 0; j < sp.holderOpts.items.length; j++) addId(sp.holderOpts.items[j]);
    }
    if (sp.type === 'BIG_THING' && sp.bigOpts && sp.bigOpts.giveItemId) {
      addId(sp.bigOpts.giveItemId);
    }
    if (sp.type === 'INTERACTING' && sp.interactOpts && Array.isArray(sp.interactOpts.refs)) {
      for (let j = 0; j < sp.interactOpts.refs.length; j++) {
        const ref = sp.interactOpts.refs[j];
        const refId = ref && (ref.id || ref.spriteId);
        if (refId) addId(refId);
      }
    }
  }
  return used;
}

function renderWorldThumbDataUrl(world) {
  try {
    const c = document.createElement('canvas');
    renderWorldPreviewCanvas(world, c);
    return c.toDataURL('image/png');
  } catch (_) {
    return '';
  }
}

export async function fetchMyDiscoverLikes() {
  if (!isBrowserOnline() || !cloudState.user) {
    discoverState.likedWorlds.clear();
    discoverState.likedCreations.clear();
    return;
  }
  const sb = await ensureSupabaseClient();
  if (!sb) return;
  try {
    const { data, error } = await sb
      .from('discover_likes')
      .select('target_kind, target_id')
      .eq('user_id', cloudState.user.id);
    if (error || !Array.isArray(data)) return;
    discoverState.likedWorlds.clear();
    discoverState.likedCreations.clear();
    for (let i = 0; i < data.length; i++) {
      const row = data[i];
      if (row.target_kind === 'world') discoverState.likedWorlds.add(row.target_id);
      else if (row.target_kind === 'creation') discoverState.likedCreations.add(row.target_id);
    }
  } catch (_) {}
}

export async function fetchMyPublishedIndex() {
  if (!isBrowserOnline() || !cloudState.user) {
    discoverState.myPublishedWorldIds.clear();
    discoverState.myPublishedSpriteIds.clear();
    return;
  }
  const sb = await ensureSupabaseClient();
  if (!sb) return;
  try {
    const uid = cloudState.user.id;
    const [wRes, cRes] = await Promise.all([
      sb.from('published_worlds').select('id, world_id, description, updated_at').eq('user_id', uid),
      sb.from('published_creations').select('id, sprite_id, description, allow_clone, updated_at').eq('user_id', uid)
    ]);
    discoverState.myPublishedWorldIds.clear();
    if (!wRes.error && Array.isArray(wRes.data)) {
      for (let i = 0; i < wRes.data.length; i++) {
        discoverState.myPublishedWorldIds.set(wRes.data[i].world_id, wRes.data[i]);
      }
    }
    discoverState.myPublishedSpriteIds.clear();
    if (!cRes.error && Array.isArray(cRes.data)) {
      for (let i = 0; i < cRes.data.length; i++) {
        discoverState.myPublishedSpriteIds.set(cRes.data[i].sprite_id, cRes.data[i]);
      }
    }
  } catch (_) {}
}

export async function fetchPublishedWorlds({ search = '', sort = 'NEWEST', mineOnly = false, limit = 36 } = {}) {
  if (!isBrowserOnline()) {
    return { ok: false, offline: true, items: [], message: 'NO INTERNET — DISCOVER NEEDS CONNECTION' };
  }
  const sb = await ensureSupabaseClient();
  if (!sb) return { ok: false, offline: true, items: [], message: 'COULD NOT REACH DISCOVER SERVER' };

  try {
    // Lightweight card query — never pulls heavy world_data / sprites_data until VISIT is clicked!
    let q = sb
      .from('published_worlds')
      .select('id, user_id, world_id, name, description, creator_name, tile_count, sprite_count, thumbnail, visits, likes, published_at, updated_at');

    if (mineOnly) {
      if (!cloudState.user) return { ok: true, items: [] };
      q = q.eq('user_id', cloudState.user.id);
    }

    const cleanSearch = String(search || '').trim();
    if (cleanSearch) {
      const esc = cleanSearch.replace(/[%_,()"'\\]/g, '');
      if (esc) {
        q = q.or(`name.ilike.%${esc}%,creator_name.ilike.%${esc}%,description.ilike.%${esc}%`);
      }
    }

    if (sort === 'POPULAR') {
      q = q.order('likes', { ascending: false }).order('visits', { ascending: false }).order('published_at', { ascending: false });
    } else {
      q = q.order('published_at', { ascending: false });
    }

    const { data, error } = await q.limit(limit);
    if (error) throw error;
    const items = Array.isArray(data) ? data : [];
    discoverState.worlds = items;
    return { ok: true, items };
  } catch (err) {
    return { ok: false, items: [], message: String((err && err.message) || 'FAILED TO LOAD WORLDS').toUpperCase() };
  }
}

export async function fetchPublishedCreations({ search = '', category = 'ALL', sort = 'NEWEST', mineOnly = false, limit = 48 } = {}) {
  if (!isBrowserOnline()) {
    return { ok: false, offline: true, items: [], message: 'NO INTERNET — DISCOVER NEEDS CONNECTION' };
  }
  const sb = await ensureSupabaseClient();
  if (!sb) return { ok: false, offline: true, items: [], message: 'COULD NOT REACH DISCOVER SERVER' };

  try {
    let q = sb
      .from('published_creations')
      .select('id, user_id, sprite_id, name, description, type, sub_type, size, creator_name, allow_clone, data, likes, collects, published_at, updated_at');

    if (mineOnly) {
      if (!cloudState.user) return { ok: true, items: [] };
      q = q.eq('user_id', cloudState.user.id);
    }

    if (category && category !== 'ALL' && DISCOVER_CATEGORY_TYPES[category]) {
      q = q.in('type', DISCOVER_CATEGORY_TYPES[category]);
    }

    const cleanSearch = String(search || '').trim();
    if (cleanSearch) {
      const esc = cleanSearch.replace(/[%_,()"'\\]/g, '');
      if (esc) {
        q = q.or(`name.ilike.%${esc}%,creator_name.ilike.%${esc}%,type.ilike.%${esc}%,sub_type.ilike.%${esc}%,description.ilike.%${esc}%`);
      }
    }

    if (sort === 'POPULAR') {
      q = q.order('likes', { ascending: false }).order('collects', { ascending: false }).order('published_at', { ascending: false });
    } else {
      q = q.order('published_at', { ascending: false });
    }

    const { data, error } = await q.limit(limit);
    if (error) throw error;
    const items = [];
    const rows = Array.isArray(data) ? data : [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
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
      items.push({ ...row, sprite: sp });
    }
    discoverState.creations = items;
    return { ok: true, items };
  } catch (err) {
    return { ok: false, items: [], message: String((err && err.message) || 'FAILED TO LOAD CREATIONS').toUpperCase() };
  }
}

export async function publishWorldToDiscover(world, description = '') {
  if (!isBrowserOnline()) return { ok: false, message: 'NO INTERNET — CANNOT PUBLISH' };
  if (!cloudState.user) return { ok: false, needsAuth: true, message: 'SIGN IN TO PUBLISH WORLDS' };
  if (!world || isHubWorld(world) || isVisitingWorld(world)) {
    return { ok: false, message: 'ONLY YOUR OWN WORLDS CAN BE PUBLISHED' };
  }

  const sb = await ensureSupabaseClient();
  if (!sb) return { ok: false, message: 'COULD NOT CONNECT TO SERVER' };

  const usedIds = collectWorldReferencedSpriteIds(world);
  const bundledSprites = [];
  let bytesBudget = 440000;
  for (const id of usedIds) {
    if (bundledSprites.length >= 90) break;
    const sp = getSpriteById(id);
    if (!sp || isBuiltinHubSpriteId(sp.id)) continue;
    // Never bundle someone else's remote-locked sprite from a visited room
    if (sp._remoteLocked) continue;
    const ser = serializeSprite(sp);
    if (!ser.creatorId) ser.creatorId = getCurrentCreatorId();
    if (!ser.creatorName) ser.creatorName = cloudState.displayName || getCurrentCreatorName();
    const len = JSON.stringify(ser).length;
    if (len > 70000 || bytesBudget - len < 0) continue;
    bytesBudget -= len;
    bundledSprites.push(ser);
  }

  const ly = world.layers || { bg: {}, main: {}, fg: {} };
  const worldCopy = {
    id: world.id,
    name: String(world.name || 'WORLD').trim().toUpperCase().slice(0, 40) || 'WORLD',
    spawn: world.spawn ? { x: world.spawn.x, y: world.spawn.y } : { x: 0, y: 0 },
    bgmSpriteId: world.bgmSpriteId || null,
    gravityScale: sanitizeWorldGravity(world.gravityScale),
    layers: ly,
    _layerOrder: {
      bg: Object.keys(ly.bg || {}),
      main: Object.keys(ly.main || {}),
      fg: Object.keys(ly.fg || {})
    },
    orient: world.orient || { bg: {}, main: {}, fg: {} },
    wires: Array.isArray(world.wires) ? world.wires : [],
    joints: Array.isArray(world.joints) ? world.joints : [],
    scenery: world.scenery || { layers: [] },
    updatedAt: Date.now()
  };
  if (JSON.stringify(worldCopy).length > 520000) {
    return { ok: false, message: 'WORLD IS TOO LARGE TO PUBLISH RIGHT NOW' };
  }

  const thumbnail = renderWorldThumbDataUrl(world);
  const cleanName = worldCopy.name;
  const cleanDesc = String(description || '').trim().slice(0, 180);
  const creatorName = String(cloudState.displayName || getCurrentCreatorName() || 'PLAYER').trim().toUpperCase().slice(0, 24);
  const tileCount = countWorldTiles(world);

  try {
    const { data, error } = await sb
      .from('published_worlds')
      .upsert({
        user_id: cloudState.user.id,
        world_id: world.id,
        name: cleanName,
        description: cleanDesc,
        creator_name: creatorName,
        tile_count: tileCount,
        sprite_count: bundledSprites.length,
        thumbnail: thumbnail.length <= 160000 ? thumbnail : '',
        world_data: worldCopy,
        sprites_data: bundledSprites
      }, { onConflict: 'user_id,world_id' })
      .select('id, world_id, description, updated_at')
      .single();
    if (error) throw error;
    if (data) discoverState.myPublishedWorldIds.set(data.world_id, data);
    SFX.playCollect();
    return { ok: true, row: data, message: `PUBLISHED ${cleanName}!` };
  } catch (err) {
    return { ok: false, message: String((err && err.message) || 'FAILED TO PUBLISH WORLD').toUpperCase() };
  }
}

export async function publishCreationToDiscover(sprite, description = '', allowCloneOverride = null) {
  if (!isBrowserOnline()) return { ok: false, message: 'NO INTERNET — CANNOT PUBLISH' };
  if (!cloudState.user) return { ok: false, needsAuth: true, message: 'SIGN IN TO PUBLISH CREATIONS' };
  if (!sprite || isBuiltinHubSpriteId(sprite.id)) {
    return { ok: false, message: 'INVALID CREATION' };
  }
  if (!isOwnedByCurrentUser(sprite)) {
    return { ok: false, message: 'YOU CAN ONLY PUBLISH YOUR OWN CREATIONS' };
  }

  const sb = await ensureSupabaseClient();
  if (!sb) return { ok: false, message: 'COULD NOT CONNECT TO SERVER' };

  if (typeof allowCloneOverride === 'boolean' && Boolean(sprite.allowClone) !== allowCloneOverride) {
    sprite.allowClone = allowCloneOverride;
    saveSpritesNow();
    renderSidebar();
  }

  const creatorName = String(cloudState.displayName || getCurrentCreatorName() || 'PLAYER').trim().toUpperCase().slice(0, 24);
  const ser = serializeSprite(sprite);
  ser.creatorId = cloudState.user.id;
  ser.creatorName = creatorName;
  ser.allowClone = Boolean(sprite.allowClone);
  if (JSON.stringify(ser).length > 180000) {
    return { ok: false, message: 'CREATION IS TOO LARGE TO PUBLISH' };
  }

  const cleanName = String(sprite.name || 'CREATION').trim().toUpperCase().slice(0, 32) || 'CREATION';
  const cleanDesc = String(description || '').trim().slice(0, 180);

  try {
    const { data, error } = await sb
      .from('published_creations')
      .upsert({
        user_id: cloudState.user.id,
        sprite_id: sprite.id,
        name: cleanName,
        description: cleanDesc,
        type: String(sprite.type || 'SOLID').toUpperCase().slice(0, 24),
        sub_type: String(sprite.subType || '').toUpperCase().slice(0, 32),
        size: Number(sprite.size) || 19,
        creator_name: creatorName,
        allow_clone: Boolean(sprite.allowClone),
        data: ser
      }, { onConflict: 'user_id,sprite_id' })
      .select('id, sprite_id, description, allow_clone, updated_at')
      .single();
    if (error) throw error;
    if (data) discoverState.myPublishedSpriteIds.set(data.sprite_id, data);
    SFX.playCollect();
    return { ok: true, row: data, message: `PUBLISHED ${cleanName}!` };
  } catch (err) {
    return { ok: false, message: String((err && err.message) || 'FAILED TO PUBLISH CREATION').toUpperCase() };
  }
}

export async function unpublishWorld(pubId, localWorldId = '') {
  if (!isBrowserOnline() || !cloudState.user) return { ok: false, message: 'SIGN IN REQUIRED' };
  const sb = await ensureSupabaseClient();
  if (!sb) return { ok: false, message: 'COULD NOT CONNECT' };
  try {
    const { error } = await sb
      .from('published_worlds')
      .delete()
      .eq('id', pubId)
      .eq('user_id', cloudState.user.id);
    if (error) throw error;
    if (localWorldId) discoverState.myPublishedWorldIds.delete(localWorldId);
    discoverState.worlds = discoverState.worlds.filter(w => w.id !== pubId);
    SFX.playDeselect();
    return { ok: true, message: 'UNPUBLISHED WORLD' };
  } catch (err) {
    return { ok: false, message: String((err && err.message) || 'FAILED TO UNPUBLISH').toUpperCase() };
  }
}

export async function unpublishCreation(pubId, localSpriteId = '') {
  if (!isBrowserOnline() || !cloudState.user) return { ok: false, message: 'SIGN IN REQUIRED' };
  const sb = await ensureSupabaseClient();
  if (!sb) return { ok: false, message: 'COULD NOT CONNECT' };
  try {
    const { error } = await sb
      .from('published_creations')
      .delete()
      .eq('id', pubId)
      .eq('user_id', cloudState.user.id);
    if (error) throw error;
    if (localSpriteId) discoverState.myPublishedSpriteIds.delete(localSpriteId);
    discoverState.creations = discoverState.creations.filter(c => c.id !== pubId);
    SFX.playDeselect();
    return { ok: true, message: 'UNPUBLISHED CREATION' };
  } catch (err) {
    return { ok: false, message: String((err && err.message) || 'FAILED TO UNPUBLISH').toUpperCase() };
  }
}

export async function toggleDiscoverLike(kind, targetId) {
  if (!isBrowserOnline()) return { ok: false, message: 'NO INTERNET' };
  if (!cloudState.user) return { ok: false, needsAuth: true, message: 'SIGN IN TO LIKE' };
  const sb = await ensureSupabaseClient();
  if (!sb) return { ok: false, message: 'COULD NOT CONNECT' };

  const set = kind === 'world' ? discoverState.likedWorlds : discoverState.likedCreations;
  const list = kind === 'world' ? discoverState.worlds : discoverState.creations;
  const wasLiked = set.has(targetId);
  const item = list.find(x => x.id === targetId);

  try {
    if (wasLiked) {
      const { error } = await sb
        .from('discover_likes')
        .delete()
        .eq('user_id', cloudState.user.id)
        .eq('target_kind', kind)
        .eq('target_id', targetId);
      if (error) throw error;
      set.delete(targetId);
      if (item) item.likes = Math.max(0, (Number(item.likes) || 0) - 1);
      SFX.playButton('soft');
      return { ok: true, liked: false, likes: item ? item.likes : 0 };
    } else {
      const { error } = await sb
        .from('discover_likes')
        .insert({
          user_id: cloudState.user.id,
          target_kind: kind,
          target_id: targetId
        });
      if (error) throw error;
      set.add(targetId);
      if (item) item.likes = (Number(item.likes) || 0) + 1;
      SFX.playPickup();
      return { ok: true, liked: true, likes: item ? item.likes : 0 };
    }
  } catch (err) {
    return { ok: false, message: String((err && err.message) || 'LIKE FAILED').toUpperCase() };
  }
}

export async function visitPublishedWorld(pubId, instanceMode = 'public', customTopic = '', asHost = false) {
  if (!isBrowserOnline()) return { ok: false, message: 'NO INTERNET — CANNOT VISIT WORLD' };
  const cleanMode = (instanceMode === 'private' || instanceMode === 'party') ? instanceMode : 'public';
  if ((cleanMode === 'public' || cleanMode === 'party') && !cloudState.user) {
    return { ok: false, needsAuth: true, message: 'SIGN IN TO JOIN ONLINE INSTANCES' };
  }
  const sb = await ensureSupabaseClient();
  if (!sb) return { ok: false, message: 'COULD NOT CONNECT TO SERVER' };

  try {
    const { data, error } = await sb
      .from('published_worlds')
      .select('id, user_id, name, creator_name, world_data, sprites_data')
      .eq('id', pubId)
      .single();
    if (error || !data || !data.world_data) {
      throw error || new Error('WORLD NOT FOUND');
    }

    // Determine target instance topic before warping
    let targetTopic = '';
    if (cleanMode === 'public') {
      targetTopic = `pub:${data.id}`;
    } else if (cleanMode === 'party') {
      targetTopic = customTopic || `party:${Math.random().toString(36).slice(2, 10)}`;
    }

    // Leave any unrelated room silently if switching to private or a different topic
    if ((cloudState.roomStatus === 'live' || cloudState.roomStatus === 'joining') && cloudState.instanceTopic !== targetTopic) {
      await leaveHangoutRoom(true);
    }

    // Mount all bundled sprites strictly ephemerally in runtime.remoteSprites (never saved to localStorage!)
    if (runtime.remoteSprites) runtime.remoteSprites.clear();
    const bundled = Array.isArray(data.sprites_data) ? data.sprites_data : [];
    for (let i = 0; i < bundled.length; i++) {
      const raw = bundled[i];
      if (!raw || !raw.id) continue;
      const sp = sanitizeSprite(raw);
      if (!sp) continue;
      sp._remoteLocked = !sp.allowClone;
      if (runtime.remoteSprites) runtime.remoteSprites.set(sp.id, sp);
    }

    const rawWorld = data.world_data || {};
    const sanitized = sanitizeWorld({
      ...rawWorld,
      orient: rawWorld.orient || rawWorld.orients || { bg: {}, main: {}, fg: {} },
      gravityScale: sanitizeWorldGravity(rawWorld.gravityScale),
      id: VISITING_WORLD_ID,
      name: data.name || rawWorld.name || 'PUBLISHED WORLD',
      parentWorldId: null
    }, 1);
    sanitized.id = VISITING_WORLD_ID;
    sanitized.isVisiting = true;
    sanitized.isPublishedVisit = true;
    sanitized.publishedId = data.id;
    sanitized.publishedOwnerId = data.user_id || '';
    sanitized.areaKey = 'pub:' + data.id;
    sanitized.hostName = String(data.creator_name || 'CREATOR').trim().toUpperCase().slice(0, 24);
    sanitized.preferredInstanceMode = cleanMode;
    sanitized.preferredInstanceTopic = targetTopic;
    sanitized.preferredAsHost = Boolean(asHost);
    runtime.visitingWorld = sanitized;

    if (state.mode === 'BUILD') setMode('PLAY', false);

    // Record visit asynchronously via RLS-validated discover_events insert
    sb.from('discover_events').insert({ event_kind: 'visit', target_id: data.id }).then(() => {}).catch(() => {});
    const cached = discoverState.worlds.find(w => w.id === data.id);
    if (cached) cached.visits = (Number(cached.visits) || 0) + 1;

    emitWorldEvent('world:warp-request', {
      worldId: VISITING_WORLD_ID,
      useSpawn: true,
      forceReload: true
    });
    return { ok: true, world: sanitized, instanceMode: cleanMode, instanceTopic: targetTopic };
  } catch (err) {
    return { ok: false, message: String((err && err.message) || 'FAILED TO LOAD WORLD').toUpperCase() };
  }
}

registerPublishedWorldOpener(visitPublishedWorld);

export async function collectPublishedCreation(pubRow) {
  if (!pubRow || !pubRow.sprite) return { ok: false, message: 'INVALID CREATION' };
  if (!pubRow.allow_clone) {
    SFX.playError();
    return { ok: false, message: `LOCKED BY ${pubRow.creator_name || 'CREATOR'}` };
  }

  const nextName = generateUniqueName(
    pubRow.name || pubRow.sprite.name || 'CREATION',
    state.sprites.map(s => s.name),
    24,
    false
  );
  const now = Date.now();
  const creatorLabel = pubRow.creator_name || pubRow.sprite.creatorName || 'CREATOR';
  const collectedByOther = !isOwnedByCurrentUser({
    id: pubRow.sprite_id || pubRow.id,
    creatorId: pubRow.user_id || pubRow.sprite.creatorId || ''
  });
  const copy = sanitizeSprite({
    ...(pubRow.data || serializeSprite(pubRow.sprite)),
    id: 'sp_' + now + '_' + Math.floor(Math.random() * 9999),
    createdAt: now,
    name: nextName,
    creatorId: pubRow.user_id || pubRow.sprite.creatorId || ('cr_ext_' + creatorLabel.toLowerCase().replace(/[^a-z0-9]+/g, '_')),
    creatorName: creatorLabel,
    collected: collectedByOther,
    collectedAt: collectedByOther ? now : undefined,
    originId: pubRow.sprite.originId || pubRow.sprite_id || pubRow.id,
    originName: pubRow.sprite.originName || pubRow.name || pubRow.sprite.name || 'CREATION',
    originCreatorId: pubRow.sprite.originCreatorId || pubRow.user_id || pubRow.sprite.creatorId || '',
    originCreatorName: pubRow.sprite.originCreatorName || creatorLabel,
    allowClone: true
  });
  if (!copy) return { ok: false, message: 'COULD NOT COLLECT CREATION' };

  state.sprites.push(copy);
  rebuildSpriteIndex();
  saveSpritesNow();
  renderSidebar();
  SFX.playCollect();
  showToast(`COLLECTED ${copy.name}`);

  // Record collect event asynchronously
  if (isBrowserOnline()) {
    ensureSupabaseClient().then(sb => {
      if (sb) sb.from('discover_events').insert({ event_kind: 'collect', target_id: pubRow.id }).then(() => {}).catch(() => {});
    }).catch(() => {});
  }
  pubRow.collects = (Number(pubRow.collects) || 0) + 1;
  return { ok: true, sprite: copy };
}

export function tryOnPublishedCreation(pubRow) {
  if (!pubRow || !pubRow.sprite || !canTryOnCreation(pubRow.sprite)) {
    return { ok: false, message: 'ONLY GEAR & BODIES CAN BE TRIED ON' };
  }
  const src = pubRow.sprite;
  const ephemId = '__discover_try_' + (pubRow.id || src.id);
  const sp = sanitizeSprite({
    ...(pubRow.data || serializeSprite(src)),
    id: ephemId,
    creatorId: pubRow.user_id || src.creatorId || '',
    creatorName: pubRow.creator_name || src.creatorName || 'CREATOR',
    allowClone: Boolean(pubRow.allow_clone)
  });
  if (!sp) return { ok: false, message: 'COULD NOT EQUIP PREVIEW' };
  sp._remoteLocked = !pubRow.allow_clone;

  // Store ephemerally in runtime.remoteSprites — never saved into state.sprites or localStorage!
  if (runtime.remoteSprites) runtime.remoteSprites.set(sp.id, sp);

  if (sp.type === 'BODY' && sp.subType !== 'MOTION') {
    const prevVis = captureCurrentCharVisual();
    const kind = state.equippedBodyId ? 'swap' : 'equip';
    state.equippedBodyId = sp.id;
    triggerBodyAnim(kind, prevVis, 'body', { sprite: sp });
  } else if (sp.type === 'WEARABLE') {
    const slot = getWearableSlot(sp);
    const prevId = state.equippedWearables && state.equippedWearables[slot];
    const prevSp = prevId ? getSpriteById(prevId) : null;
    equipWearableSprite(sp);
    triggerGearAnim(slot, prevSp && prevSp.id !== sp.id ? 'swap' : 'equip', {
      prevSprite: prevSp && prevSp.id !== sp.id ? prevSp : null,
      nextSprite: sp
    });
  } else if (sp.type === 'HOLDABLE' || isHoldableInstrument(sp)) {
    const prevHold = state.equippedHoldableId ? getSpriteById(state.equippedHoldableId) : null;
    state.equippedHoldableId = sp.id;
    triggerGearAnim('HOLD', prevHold && prevHold.id !== sp.id ? 'swap' : 'equip', {
      prevSprite: prevHold && prevHold.id !== sp.id ? prevHold : null,
      nextSprite: sp
    });
  } else if (isDynamicCompanion(sp)) {
    const prevComp = state.equippedDynamicId ? getSpriteById(state.equippedDynamicId) : null;
    const prevCompVis = prevComp ? captureCompanionVisual(prevComp) : null;
    state.equippedDynamicId = sp.id;
    runtime.companionDyn = null;
    triggerGearAnim('COMPANION', prevCompVis ? 'swap' : 'equip', {
      prevVis: prevCompVis,
      nextSprite: sp
    });
  }

  updateTopUI();
  renderSidebar();
  return { ok: true, sprite: sp };
}

export function getPublishableLocalWorlds() {
  return state.worlds.filter(w => w && !isHubWorld(w) && !isVisitingWorld(w));
}

export function getPublishableLocalCreations() {
  return state.sprites.filter(sp => sp && !isBuiltinHubSpriteId(sp.id) && isOwnedByCurrentUser(sp));
}
