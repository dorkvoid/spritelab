import { SFX } from '../audio.js';
import { farbackHasArt, getTypeDef } from '../constants.js';
import {
  closeDiscoverBtn,
  closeDiscoverX,
  cloudDisplayNameInput,
  cloudEmailInput,
  discoverAccountPane,
  discoverCatBar,
  discoverCountBadge,
  discoverGrid,
  discoverHangoutPane,
  discoverHangoutSignInBtn,
  discoverInspActions,
  discoverInspCanvas,
  discoverInspClone,
  discoverInspCloseBtn,
  discoverInspCreator,
  discoverInspDesc,
  discoverInspector,
  discoverInspStats,
  discoverInspTitle,
  discoverInspType,
  discoverModal,
  discoverMyPublishedGrid,
  discoverMyPublishedWrap,
  discoverOpenSignInBtn,
  discoverPubAuthCallout,
  discoverPublishBackBtn,
  discoverPublishDesc,
  discoverPublishList,
  discoverPublishPane,
  discoverPublishToggleBtn,
  discoverPubTabCreation,
  discoverPubTabWorld,
  discoverRefreshBtn,
  discoverSearchClearBtn,
  discoverSearchInput,
  discoverSortNewest,
  discoverSortPopular,
  discoverTabAccount,
  discoverTabCreations,
  discoverTabHangout,
  discoverTabWorlds,
  discoverToolbar,
  openDiscoverBtn,
  showToast
} from '../dom.js';
import {
  buildWorldShareUrl,
  cloudState,
  connectOnlineLobby,
  copyTextToClipboard,
  ensureSupabaseClient,
  getHubOccupancy,
  getPublishedWorldOccupancy,
  joinPublicHubRoom,
  loadFriendsList,
  showCopyLinkDialog
} from '../cloud.js';
import {
  canTryOnCreation,
  collectPublishedCreation,
  discoverState,
  fetchMyDiscoverLikes,
  fetchMyPublishedIndex,
  fetchPublishedCreations,
  fetchPublishedWorlds,
  getPublishableLocalCreations,
  getPublishableLocalWorlds,
  publishCreationToDiscover,
  publishWorldToDiscover,
  toggleDiscoverLike,
  tryOnPublishedCreation,
  unpublishCreation,
  unpublishWorld,
  visitPublishedWorld
} from '../discover.js';
import { openEditor } from '../editor/io.js';
import { emitWorldEvent, onWorldEvent } from '../events.js';
import { renderFarbackPreviewToCanvas } from '../farback.js';
import { getHubWorld, HUB_WORLD_ID } from '../hubworld.js';
import { getRemixOriginLabel, isBrowserOnline, isRemixSprite } from '../integrity.js';
import { getHomePersonalWorld, state } from '../state.js';
import { setCloudAuthMessage, updateCloudUI } from './cloudUI.js';
import { closeTopbarPopovers } from './topbar.js';
import { countWorldTiles, renderWorldPreviewCanvas } from './worlds.js';

/* =========================================================================
   SPRITELAB DISCOVER MODAL UI — UNIFIED ONLINE PORTAL
   (SPRITELAB HUB · WORLDS · CREATIONS · LIVE HANGOUTS · ACCOUNT & SYNC)
   ========================================================================= */
let activeTab = 'worlds';         // 'worlds' | 'creations' | 'hangout' | 'account'
let activeSort = 'NEWEST';        // 'NEWEST' | 'POPULAR'
let activeCategory = 'ALL';       // 'ALL' | 'GEAR' | 'TERRAIN' | 'PROPS' | 'FX' | 'AUDIO'
let searchQuery = '';
let publishMode = false;
let publishKind = 'world';        // 'world' | 'creation'
let inspectedRow = null;
let fetchSeq = 0;
let searchDebounceTimer = null;
let animatedThumbs = [];          // [{ canvas, sprite }]
let pendingAfterAuth = null;      // null | 'hub' | 'hangout' | { type: 'room', code }
let lastSeenCloudUserId = null;

function stopDiscoverAudioPreview() {
  const curId = SFX.getCustomMusicId();
  if (curId && curId.startsWith('__discover_preview_')) {
    SFX.stopCustomMusic();
  }
}

function formatDiscoverAge(iso) {
  const ts = Date.parse(iso || '');
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function drawCreationThumb(canvas, sp, nowTime = state.uiTime) {
  if (!canvas || !sp) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const cw = canvas.width;
  const ch = canvas.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, cw, ch);

  if (sp.type === 'FARBACK' && sp.farbackOpts && farbackHasArt(sp.farbackOpts)) {
    renderFarbackPreviewToCanvas(ctx, cw, ch, sp.farbackOpts.layers);
    return;
  }

  let frames = sp._canvases || [];
  if (sp.type === 'BODY' && sp.subType !== 'MOTION' && sp._stateCanvases) {
    const stand = sp._stateCanvases.STAND || sp._stateCanvases.WALK;
    if (stand && stand.length > 0) frames = stand;
  }
  if (!frames || frames.length === 0) return;

  const fps = Math.max(1, Number(sp.fps) || 6);
  const idx = frames.length > 1 ? (Math.floor(nowTime * fps) % frames.length) : 0;
  const src = frames[idx] || frames[0];
  if (!src) return;

  const sw = src.width || 19;
  const sh = src.height || 19;
  const maxScale = Math.min(cw / sw, ch / sh);
  const pxScale = maxScale >= 1 ? Math.floor(maxScale) : maxScale;
  const dw = Math.max(1, Math.round(sw * pxScale));
  const dh = Math.max(1, Math.round(sh * pxScale));
  const dx = Math.floor((cw - dw) * 0.5);
  const dy = Math.floor((ch - dh) * 0.5);
  ctx.drawImage(src, dx, dy, dw, dh);
}

let lastDiscoverAnimAt = 0;

export function tickDiscoverAnimations() {
  if (!discoverModal || !discoverModal.classList.contains('open')) return;
  const nowMs = performance.now();
  if (nowMs - lastDiscoverAnimAt < 50) return;
  lastDiscoverAnimAt = nowMs;
  const now = state.uiTime;
  for (let i = 0; i < animatedThumbs.length; i++) {
    const item = animatedThumbs[i];
    if (item && item.canvas && item.sprite) {
      drawCreationThumb(item.canvas, item.sprite, now);
    }
  }
  if (inspectedRow && inspectedRow.sprite && discoverInspector && discoverInspector.style.display !== 'none') {
    drawCreationThumb(discoverInspCanvas, inspectedRow.sprite, now);
  }
}

function updateHeaderTabsUI() {
  const isBrowseTab = activeTab === 'worlds' || activeTab === 'creations';
  if (discoverTabWorlds) {
    const on = !publishMode && activeTab === 'worlds';
    discoverTabWorlds.classList.toggle('active', on);
    discoverTabWorlds.setAttribute('aria-selected', on ? 'true' : 'false');
  }
  if (discoverTabCreations) {
    const on = !publishMode && activeTab === 'creations';
    discoverTabCreations.classList.toggle('active', on);
    discoverTabCreations.setAttribute('aria-selected', on ? 'true' : 'false');
  }
  if (discoverTabHangout) {
    const on = !publishMode && activeTab === 'hangout';
    discoverTabHangout.classList.toggle('active', on);
    discoverTabHangout.setAttribute('aria-selected', on ? 'true' : 'false');
  }
  if (discoverTabAccount) {
    const on = !publishMode && activeTab === 'account';
    discoverTabAccount.classList.toggle('active', on);
    discoverTabAccount.setAttribute('aria-selected', on ? 'true' : 'false');
  }
  if (discoverPublishToggleBtn) {
    discoverPublishToggleBtn.textContent = publishMode ? 'Browse' : '+ Publish';
  }
  if (discoverToolbar) {
    discoverToolbar.style.display = (!publishMode && isBrowseTab) ? 'flex' : 'none';
  }
  if (discoverCatBar) {
    discoverCatBar.style.display = (!publishMode && activeTab === 'creations') ? 'flex' : 'none';
  }
  if (discoverGrid) {
    discoverGrid.style.display = (!publishMode && isBrowseTab) ? 'grid' : 'none';
    discoverGrid.classList.toggle('is-creations', activeTab === 'creations');
  }
  if (discoverHangoutPane) {
    discoverHangoutPane.style.display = (!publishMode && activeTab === 'hangout') ? 'flex' : 'none';
  }
  if (discoverAccountPane) {
    discoverAccountPane.style.display = (!publishMode && activeTab === 'account') ? 'flex' : 'none';
  }
  if (discoverPublishPane) {
    discoverPublishPane.style.display = publishMode ? 'flex' : 'none';
  }
  if (discoverSortNewest) discoverSortNewest.classList.toggle('active', activeSort === 'NEWEST');
  if (discoverSortPopular) discoverSortPopular.classList.toggle('active', activeSort === 'POPULAR');
  if (discoverCatBar) {
    const pills = discoverCatBar.querySelectorAll('.discover-cat-pill');
    for (let i = 0; i < pills.length; i++) {
      pills[i].classList.toggle('active', pills[i].dataset.cat === activeCategory);
    }
  }
  if (discoverPubTabWorld) discoverPubTabWorld.classList.toggle('active', publishKind === 'world');
  if (discoverPubTabCreation) discoverPubTabCreation.classList.toggle('active', publishKind === 'creation');
  if (discoverSearchClearBtn) discoverSearchClearBtn.style.display = searchQuery ? 'block' : 'none';
}

function goToAccountSignIn(prompt = '', afterAuth = null) {
  publishMode = false;
  activeTab = 'account';
  pendingAfterAuth = afterAuth;
  closeInspector();
  updateHeaderTabsUI();
  updateCloudUI();
  if (prompt) setCloudAuthMessage(prompt, false);
  if (isBrowserOnline()) {
    ensureSupabaseClient();
    connectOnlineLobby(0, !cloudState.user);
  }
  if (discoverCountBadge) discoverCountBadge.textContent = 'Sign In';
  if (cloudEmailInput && !cloudState.user) {
    setTimeout(() => { try { cloudEmailInput.focus(); } catch (_) {} }, 35);
  }
}

function closeInspector() {
  inspectedRow = null;
  stopDiscoverAudioPreview();
  if (discoverInspector) discoverInspector.style.display = 'none';
}

function openInspector(row) {
  if (!row || !row.sprite || !discoverInspector) return;
  inspectedRow = row;
  const sp = row.sprite;
  const td = getTypeDef(sp.type);
  const typeText = sp.subType ? `${td ? td.label : sp.type} · ${sp.subType}` : (td ? td.label : sp.type);
  const isOwner = Boolean(cloudState.user && cloudState.user.id === row.user_id);

  if (discoverInspTitle) discoverInspTitle.textContent = row.name || sp.name;
  if (discoverInspType) discoverInspType.textContent = `${typeText} · ${sp.size || 19}px`;
  if (discoverInspClone) {
    discoverInspClone.textContent = row.allow_clone ? 'Remixable' : 'Locked';
    discoverInspClone.className = 'discover-badge ' + (row.allow_clone ? 'is-cloneable' : 'is-locked');
  }
  if (discoverInspCreator) {
    const baseBy = `by ${row.creator_name || 'Creator'}`;
    discoverInspCreator.textContent = isRemixSprite(sp)
      ? `${baseBy} · ${getRemixOriginLabel(sp)}`
      : baseBy;
  }
  if (discoverInspDesc) {
    discoverInspDesc.textContent = row.description || (row.allow_clone
      ? 'Free to pick up, place, and drag to + Create to remix with original creator credit.'
      : 'Protected original creation — can be placed or tried on, never remixed.');
  }
  if (discoverInspStats) {
    const age = formatDiscoverAge(row.published_at);
    discoverInspStats.textContent = `♥ ${row.likes || 0} likes · ${row.collects || 0} collects${age ? ' · ' + age : ''}`;
  }

  if (discoverInspActions) {
    discoverInspActions.innerHTML = '';

    // Audio preview for SOUND or MUSIC
    if (sp.type === 'SOUND' && sp.soundOpts) {
      const playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'btn';
      playBtn.style.height = '26px';
      playBtn.textContent = 'PLAY SOUND';
      playBtn.addEventListener('click', () => SFX.playCustomSound(sp.soundOpts));
      discoverInspActions.appendChild(playBtn);
    } else if (sp.type === 'MUSIC' && sp.musicOpts) {
      const trackId = '__discover_preview_' + row.id;
      const playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'btn';
      playBtn.style.height = '26px';
      const syncLabel = () => {
        const playing = SFX.isCustomMusicPlaying() && SFX.getCustomMusicId() === trackId;
        playBtn.textContent = playing ? 'STOP MUSIC' : 'PLAY MUSIC';
      };
      syncLabel();
      playBtn.addEventListener('click', () => {
        if (SFX.isCustomMusicPlaying() && SFX.getCustomMusicId() === trackId) {
          SFX.stopCustomMusic();
        } else {
          SFX.startCustomMusic(sp.musicOpts, trackId);
        }
        syncLabel();
      });
      discoverInspActions.appendChild(playBtn);
    }

    // Ephemeral Try On for gear / bodies / companions (even when LOCKED!)
    if (canTryOnCreation(sp)) {
      const tryBtn = document.createElement('button');
      tryBtn.type = 'button';
      tryBtn.className = 'btn';
      tryBtn.style.height = '26px';
      tryBtn.textContent = 'TRY ON';
      tryBtn.addEventListener('click', () => {
        const res = tryOnPublishedCreation(row);
        if (res.ok) closeDiscoverModal();
        else showToast(res.message);
      });
      discoverInspActions.appendChild(tryBtn);
    }

    // Collect or Remix directly into editor (only if REMIXABLE)
    if (row.allow_clone) {
      const colBtn = document.createElement('button');
      colBtn.type = 'button';
      colBtn.className = 'btn primary';
      colBtn.style.height = '26px';
      colBtn.textContent = 'COLLECT';
      colBtn.addEventListener('click', async () => {
        colBtn.disabled = true;
        const res = await collectPublishedCreation(row);
        colBtn.disabled = false;
        if (!res.ok) showToast(res.message);
        else openInspector(row);
      });
      discoverInspActions.appendChild(colBtn);

      if (!isOwner) {
        const remixBtn = document.createElement('button');
        remixBtn.type = 'button';
        remixBtn.className = 'btn';
        remixBtn.style.height = '26px';
        remixBtn.textContent = 'REMIX';
        remixBtn.title = 'Open an editable remix copy with permanent credit to the original creator';
        remixBtn.addEventListener('click', () => {
          closeDiscoverModal();
          openEditor(sp);
        });
        discoverInspActions.appendChild(remixBtn);
      }
    }

    // Like toggle
    const liked = discoverState.likedCreations.has(row.id);
    const likeBtn = document.createElement('button');
    likeBtn.type = 'button';
    likeBtn.className = 'btn discover-like-btn' + (liked ? ' liked' : '');
    likeBtn.style.height = '26px';
    likeBtn.textContent = `♥ ${row.likes || 0}`;
    likeBtn.addEventListener('click', async () => {
      const res = await toggleDiscoverLike('creation', row.id);
      if (!res.ok) {
        if (res.needsAuth) showToast('SIGN IN TO LIKE');
        else showToast(res.message);
        return;
      }
      openInspector(row);
      renderCurrentBrowseGrid();
    });
    discoverInspActions.appendChild(likeBtn);

    // Unpublish if creator (2-click safety confirm)
    if (isOwner) {
      const unpubBtn = document.createElement('button');
      unpubBtn.type = 'button';
      unpubBtn.className = 'btn danger';
      unpubBtn.style.height = '26px';
      unpubBtn.textContent = 'UNPUBLISH';
      unpubBtn.addEventListener('click', async () => {
        if (unpubBtn.dataset.armed !== '1') {
          unpubBtn.dataset.armed = '1';
          unpubBtn.textContent = 'CONFIRM?';
          setTimeout(() => {
            if (unpubBtn.isConnected && unpubBtn.dataset.armed === '1') {
              unpubBtn.dataset.armed = '';
              unpubBtn.textContent = 'UNPUBLISH';
            }
          }, 2600);
          return;
        }
        unpubBtn.disabled = true;
        unpubBtn.textContent = 'REMOVING...';
        const res = await unpublishCreation(row.id, row.sprite_id);
        if (res.ok) {
          showToast(res.message);
          closeInspector();
          renderCurrentBrowseGrid();
        } else {
          unpubBtn.disabled = false;
          unpubBtn.dataset.armed = '';
          unpubBtn.textContent = 'UNPUBLISH';
          showToast(res.message);
        }
      });
      discoverInspActions.appendChild(unpubBtn);
    }
  }

  drawCreationThumb(discoverInspCanvas, sp, state.uiTime);
  discoverInspector.style.display = 'block';
}

function createOccupancyPill(count, labelSuffix = '') {
  const pill = document.createElement('span');
  pill.className = 'discover-occ-pill' + (count > 0 ? ' is-live' : '');
  const word = count === 1 ? 'PERSON' : 'PEOPLE';
  pill.title = `${count} ${word} OCCUPYING${labelSuffix ? ' ' + labelSuffix : ''}`;
  pill.innerHTML = `<svg viewBox="0 0 10 10" aria-hidden="true"><rect x="3" y="1" width="4" height="3"/><rect x="2" y="5" width="6" height="4"/></svg><span>${count}${labelSuffix ? ' ' + labelSuffix : ''}</span>`;
  return pill;
}

function buildWorldCard(row) {
  const card = document.createElement('div');
  card.className = 'discover-card';
  const isOwner = Boolean(cloudState.user && cloudState.user.id === row.user_id);
  const liveCount = getPublishedWorldOccupancy(row.id);

  const thumb = document.createElement('div');
  thumb.className = 'discover-world-thumb';
  if (row.thumbnail) {
    const img = document.createElement('img');
    img.src = row.thumbnail;
    img.alt = row.name || 'World preview';
    img.loading = 'lazy';
    thumb.appendChild(img);
  } else {
    const empty = document.createElement('span');
    empty.className = 'discover-world-thumb-empty';
    empty.textContent = 'World preview';
    thumb.appendChild(empty);
  }

  const stageBadges = document.createElement('div');
  stageBadges.className = 'discover-stage-badges';
  stageBadges.appendChild(createOccupancyPill(liveCount));
  thumb.appendChild(stageBadges);

  const doVisit = async (mode, btn, idleText) => {
    if (mode === 'public' && !cloudState.user) {
      SFX.playButton('soft');
      goToAccountSignIn('SIGN IN TO JOIN PUBLIC WORLDS', { type: 'published', pubId: row.id, mode: 'public' });
      return;
    }
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'LOADING...';
    }
    const res = await visitPublishedWorld(row.id, mode);
    if (res.ok) {
      closeDiscoverModal();
    } else {
      if (btn) {
        btn.disabled = false;
        btn.textContent = idleText;
      }
      if (res.needsAuth) {
        goToAccountSignIn(res.message || 'SIGN IN TO JOIN PUBLIC WORLDS', { type: 'published', pubId: row.id, mode });
      } else {
        SFX.playError();
        showToast(res.message || 'COULD NOT VISIT WORLD');
      }
    }
  };
  thumb.addEventListener('click', () => doVisit(cloudState.user ? 'public' : 'private', joinBtn, 'JOIN'));

  const body = document.createElement('div');
  body.className = 'discover-card-body';

  const title = document.createElement('div');
  title.className = 'discover-card-title';
  title.textContent = row.name || 'WORLD';

  const sub = document.createElement('div');
  sub.className = 'discover-card-sub';
  const creator = document.createElement('span');
  creator.className = 'discover-creator-tag';
  creator.textContent = `by ${row.creator_name || 'Creator'}`;
  const age = document.createElement('span');
  age.textContent = formatDiscoverAge(row.published_at);
  sub.appendChild(creator);
  sub.appendChild(age);

  const desc = document.createElement('div');
  desc.className = 'discover-card-desc';
  desc.textContent = row.description || `${row.tile_count || 0} tiles · ${row.sprite_count || 0} custom sprites`;

  const foot = document.createElement('div');
  foot.className = 'discover-card-foot';

  const stats = document.createElement('span');
  stats.className = 'discover-stats';
  stats.textContent = `${row.visits || 0} visits`;

  const btns = document.createElement('div');
  btns.className = 'row-inline';
  btns.style.gap = '4px';

  const liked = discoverState.likedWorlds.has(row.id);
  const likeBtn = document.createElement('button');
  likeBtn.type = 'button';
  likeBtn.className = 'btn discover-like-btn' + (liked ? ' liked' : '');
  likeBtn.textContent = `♥ ${row.likes || 0}`;
  likeBtn.addEventListener('click', async e => {
    e.stopPropagation();
    const res = await toggleDiscoverLike('world', row.id);
    if (!res.ok) {
      if (res.needsAuth) showToast('SIGN IN TO LIKE');
      else showToast(res.message);
      return;
    }
    likeBtn.classList.toggle('liked', res.liked);
    likeBtn.textContent = `♥ ${res.likes}`;
  });
  btns.appendChild(likeBtn);

  const linkBtn = document.createElement('button');
  linkBtn.type = 'button';
  linkBtn.className = 'btn';
  linkBtn.style.height = '24px';
  linkBtn.style.padding = '0 6px';
  linkBtn.style.display = 'inline-flex';
  linkBtn.style.alignItems = 'center';
  linkBtn.style.justifyContent = 'center';
  linkBtn.setAttribute('aria-label', 'Copy direct link to this world');
  linkBtn.dataset.tip = 'Copy direct link to this world';
  const linkSvg = '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square" aria-hidden="true"><path d="M6.5 9.5l3-3"/><path d="M5 11a2.8 2.8 0 0 1 0-4l1.5-1.5a2.8 2.8 0 0 1 4 0"/><path d="M11 5a2.8 2.8 0 0 1 0 4L9.5 10.5a2.8 2.8 0 0 1-4 0"/></svg>';
  linkBtn.innerHTML = linkSvg;
  linkBtn.addEventListener('click', async e => {
    e.stopPropagation();
    const url = buildWorldShareUrl({ worldKind: 'published', publishedId: row.id });
    if (!url) return;
    const copied = await copyTextToClipboard(url);
    if (copied) {
      SFX.playButton('primary');
      showToast('WORLD LINK COPIED!', { tone: 'success' });
      linkBtn.textContent = '✓';
      setTimeout(() => {
        if (linkBtn.isConnected) linkBtn.innerHTML = linkSvg;
      }, 1500);
    } else {
      showCopyLinkDialog(url, 'WORLD LINK');
    }
  });
  btns.appendChild(linkBtn);

  if (isOwner) {
    const unpubBtn = document.createElement('button');
    unpubBtn.type = 'button';
    unpubBtn.className = 'btn danger';
    unpubBtn.style.height = '24px';
    unpubBtn.style.padding = '0 6px';
    unpubBtn.style.fontFamily = 'var(--font-px-sm)';
    unpubBtn.style.fontSize = '12px';
    unpubBtn.textContent = 'Remove';
    unpubBtn.dataset.tip = 'Take down your published world (click twice)';
    unpubBtn.addEventListener('click', async e => {
      e.stopPropagation();
      if (unpubBtn.dataset.armed !== '1') {
        unpubBtn.dataset.armed = '1';
        unpubBtn.textContent = 'Confirm?';
        setTimeout(() => {
          if (unpubBtn.isConnected && unpubBtn.dataset.armed === '1') {
            unpubBtn.dataset.armed = '';
            unpubBtn.textContent = 'Remove';
          }
        }, 2600);
        return;
      }
      unpubBtn.disabled = true;
      unpubBtn.textContent = '...';
      const res = await unpublishWorld(row.id, row.world_id);
      if (res.ok) {
        showToast(res.message);
        renderCurrentBrowseGrid();
      } else {
        unpubBtn.disabled = false;
        unpubBtn.dataset.armed = '';
        unpubBtn.textContent = 'Remove';
        showToast(res.message);
      }
    });
    btns.appendChild(unpubBtn);
  }

  const privBtn = document.createElement('button');
  privBtn.type = 'button';
  privBtn.className = 'btn';
  privBtn.style.height = '24px';
  privBtn.style.padding = '0 7px';
  privBtn.style.fontFamily = 'var(--font-px-sm)';
  privBtn.style.fontSize = '12px';
  privBtn.textContent = 'Private';
  privBtn.dataset.tip = 'Open a private solo instance (can switch to Party anytime)';
  privBtn.addEventListener('click', e => {
    e.stopPropagation();
    doVisit('private', privBtn, 'Private');
  });
  btns.appendChild(privBtn);

  const joinBtn = document.createElement('button');
  joinBtn.type = 'button';
  joinBtn.className = 'btn primary';
  joinBtn.style.height = '24px';
  joinBtn.style.padding = '0 9px';
  joinBtn.style.fontFamily = 'var(--font-px-sm)';
  joinBtn.style.fontSize = '12px';
  joinBtn.textContent = 'Join';
  joinBtn.dataset.tip = 'Join the shared public instance of this world';
  joinBtn.addEventListener('click', e => {
    e.stopPropagation();
    doVisit('public', joinBtn, 'Join');
  });
  btns.appendChild(joinBtn);

  foot.appendChild(stats);
  foot.appendChild(btns);

  body.appendChild(title);
  body.appendChild(sub);
  body.appendChild(desc);
  body.appendChild(foot);

  card.appendChild(thumb);
  card.appendChild(body);
  return card;
}

function buildCreationCard(row) {
  const sp = row.sprite;
  const card = document.createElement('div');
  card.className = 'discover-card';
  const isOwner = Boolean(cloudState.user && cloudState.user.id === row.user_id);

  const stage = document.createElement('div');
  stage.className = 'discover-creation-stage';
  const c = document.createElement('canvas');
  c.width = 76;
  c.height = 76;
  drawCreationThumb(c, sp, state.uiTime);
  if ((sp._canvases && sp._canvases.length > 1) || (sp.type === 'BODY' && sp._stateCanvases)) {
    animatedThumbs.push({ canvas: c, sprite: sp });
  }
  stage.appendChild(c);

  const badges = document.createElement('div');
  badges.className = 'discover-stage-badges';
  const typeB = document.createElement('span');
  typeB.className = 'discover-badge';
  const td = getTypeDef(sp.type);
  typeB.textContent = td ? td.label : sp.type;
  const cloneB = document.createElement('span');
  cloneB.className = 'discover-badge ' + (row.allow_clone ? 'is-cloneable' : 'is-locked');
  cloneB.textContent = row.allow_clone ? 'Remix' : 'Locked';
  badges.appendChild(typeB);
  badges.appendChild(cloneB);
  stage.appendChild(badges);

  stage.addEventListener('click', () => openInspector(row));

  const body = document.createElement('div');
  body.className = 'discover-card-body';

  const title = document.createElement('div');
  title.className = 'discover-card-title';
  title.textContent = row.name || sp.name;

  const creator = document.createElement('div');
  creator.className = 'discover-creator-tag';
  creator.textContent = `by ${row.creator_name || 'Creator'}`;

  const foot = document.createElement('div');
  foot.className = 'discover-card-foot';

  const liked = discoverState.likedCreations.has(row.id);
  const likeBtn = document.createElement('button');
  likeBtn.type = 'button';
  likeBtn.className = 'btn discover-like-btn' + (liked ? ' liked' : '');
  likeBtn.textContent = `♥ ${row.likes || 0}`;
  likeBtn.addEventListener('click', async e => {
    e.stopPropagation();
    const res = await toggleDiscoverLike('creation', row.id);
    if (!res.ok) {
      if (res.needsAuth) showToast('SIGN IN TO LIKE');
      else showToast(res.message);
      return;
    }
    likeBtn.classList.toggle('liked', res.liked);
    likeBtn.textContent = `♥ ${res.likes}`;
    if (inspectedRow && inspectedRow.id === row.id) openInspector(row);
  });
  foot.appendChild(likeBtn);

  const rightBtns = document.createElement('div');
  rightBtns.className = 'row-inline';
  rightBtns.style.gap = '4px';

  if (isOwner) {
    const unpubBtn = document.createElement('button');
    unpubBtn.type = 'button';
    unpubBtn.className = 'btn danger';
    unpubBtn.style.height = '24px';
    unpubBtn.style.padding = '0 6px';
    unpubBtn.style.fontFamily = 'var(--font-px-sm)';
    unpubBtn.style.fontSize = '12px';
    unpubBtn.textContent = 'Remove';
    unpubBtn.dataset.tip = 'Take down your published creation (click twice)';
    unpubBtn.addEventListener('click', async e => {
      e.stopPropagation();
      if (unpubBtn.dataset.armed !== '1') {
        unpubBtn.dataset.armed = '1';
        unpubBtn.textContent = 'Confirm?';
        setTimeout(() => {
          if (unpubBtn.isConnected && unpubBtn.dataset.armed === '1') {
            unpubBtn.dataset.armed = '';
            unpubBtn.textContent = 'Remove';
          }
        }, 2600);
        return;
      }
      unpubBtn.disabled = true;
      unpubBtn.textContent = '...';
      const res = await unpublishCreation(row.id, row.sprite_id);
      if (res.ok) {
        showToast(res.message);
        if (inspectedRow && inspectedRow.id === row.id) closeInspector();
        renderCurrentBrowseGrid();
      } else {
        unpubBtn.disabled = false;
        unpubBtn.dataset.armed = '';
        unpubBtn.textContent = 'Remove';
        showToast(res.message);
      }
    });
    rightBtns.appendChild(unpubBtn);
  } else if (row.allow_clone) {
    const colBtn = document.createElement('button');
    colBtn.type = 'button';
    colBtn.className = 'btn primary';
    colBtn.style.height = '24px';
    colBtn.style.padding = '0 7px';
    colBtn.style.fontFamily = 'var(--font-px-sm)';
    colBtn.style.fontSize = '12px';
    colBtn.textContent = 'Collect';
    colBtn.addEventListener('click', async e => {
      e.stopPropagation();
      colBtn.disabled = true;
      const res = await collectPublishedCreation(row);
      colBtn.disabled = false;
      if (!res.ok) showToast(res.message);
    });
    rightBtns.appendChild(colBtn);
  } else if (canTryOnCreation(sp)) {
    const tryBtn = document.createElement('button');
    tryBtn.type = 'button';
    tryBtn.className = 'btn';
    tryBtn.style.height = '24px';
    tryBtn.style.padding = '0 7px';
    tryBtn.style.fontFamily = 'var(--font-px-sm)';
    tryBtn.style.fontSize = '12px';
    tryBtn.textContent = 'Try On';
    tryBtn.addEventListener('click', e => {
      e.stopPropagation();
      const res = tryOnPublishedCreation(row);
      if (res.ok) closeDiscoverModal();
      else showToast(res.message);
    });
    rightBtns.appendChild(tryBtn);
  } else {
    const viewBtn = document.createElement('button');
    viewBtn.type = 'button';
    viewBtn.className = 'btn';
    viewBtn.style.height = '24px';
    viewBtn.style.padding = '0 7px';
    viewBtn.style.fontFamily = 'var(--font-px-sm)';
    viewBtn.style.fontSize = '12px';
    viewBtn.textContent = 'View';
    viewBtn.addEventListener('click', e => {
      e.stopPropagation();
      openInspector(row);
    });
    rightBtns.appendChild(viewBtn);
  }

  foot.appendChild(rightBtns);
  body.appendChild(title);
  body.appendChild(creator);
  body.appendChild(foot);
  card.appendChild(stage);
  card.appendChild(body);
  return card;
}

function renderEmptyBox(titleText, subText, ctaLabel = '', onCta = null) {
  const box = document.createElement('div');
  box.className = 'discover-empty';
  const t = document.createElement('div');
  t.className = 'discover-empty-title';
  t.textContent = titleText;
  const s = document.createElement('div');
  s.textContent = subText;
  box.appendChild(t);
  box.appendChild(s);
  if (ctaLabel && typeof onCta === 'function') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn primary';
    btn.style.height = '28px';
    btn.textContent = ctaLabel;
    btn.addEventListener('click', onCta);
    box.appendChild(btn);
  }
  return box;
}

function buildFeaturedHubCard() {
  const hubWorld = getHubWorld();
  if (!hubWorld) return null;
  const online = isBrowserOnline();
  const signedIn = Boolean(cloudState.user);
  const inHub = state.activeWorldId === HUB_WORLD_ID;

  const card = document.createElement('div');
  card.className = 'discover-hub-card' + (inHub ? ' is-here' : '');

  const preview = document.createElement('div');
  preview.className = 'discover-hub-preview';
  const c = document.createElement('canvas');
  renderWorldPreviewCanvas(hubWorld, c);
  preview.appendChild(c);

  const stageBadges = document.createElement('div');
  stageBadges.className = 'discover-stage-badges';
  const offB = document.createElement('span');
  offB.className = 'discover-badge is-published';
  offB.textContent = 'PUBLIC HUB';
  stageBadges.appendChild(offB);
  const hubOnline = getHubOccupancy();
  if (inHub) {
    const hereB = document.createElement('span');
    hereB.className = 'discover-badge is-cloneable';
    hereB.textContent = `HERE · ${hubOnline}`;
    stageBadges.appendChild(hereB);
  } else if (hubOnline > 0) {
    const onB = document.createElement('span');
    onB.className = 'discover-badge is-online';
    onB.textContent = `● ${hubOnline} IN HUB`;
    stageBadges.appendChild(onB);
  } else if (!signedIn && online) {
    const lockB = document.createElement('span');
    lockB.className = 'discover-badge is-locked';
    lockB.textContent = 'SIGN IN';
    stageBadges.appendChild(lockB);
  }
  preview.appendChild(stageBadges);

  const body = document.createElement('div');
  body.className = 'discover-hub-body';

  const head = document.createElement('div');
  head.className = 'discover-hub-head';
  const title = document.createElement('span');
  title.className = 'discover-hub-title';
  title.textContent = 'SPRITELAB HUB';
  head.appendChild(title);
  head.appendChild(createOccupancyPill(hubOnline, 'IN HUB'));

  const sub = document.createElement('div');
  sub.className = 'discover-hub-sub';
  sub.textContent = 'OPEN WHITE SPACE FOR ONLINE HANGOUTS & CHAT';

  const acts = document.createElement('div');
  acts.className = 'discover-hub-acts';

  const enterHubAction = async btn => {
    if (inHub) {
      const home = getHomePersonalWorld();
      closeDiscoverModal();
      if (home) emitWorldEvent('world:warp-request', { worldId: home.id });
      return;
    }
    if (!isBrowserOnline()) {
      SFX.playError();
      showToast('NO INTERNET — HUB NEEDS CONNECTION');
      return;
    }
    if (!cloudState.user) {
      SFX.playButton('soft');
      goToAccountSignIn('SIGN IN TO ENTER SPRITELAB HUB', 'hub');
      return;
    }
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'ENTERING...';
    }
    const res = await joinPublicHubRoom();
    if (res.ok) {
      closeDiscoverModal();
    } else {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'ENTER HUB';
      }
      if (res.needsAuth) {
        goToAccountSignIn(res.message || 'SIGN IN TO ENTER SPRITELAB HUB', 'hub');
      } else {
        SFX.playError();
        showToast(res.message || 'COULD NOT ENTER HUB');
      }
    }
  };

  const goBtn = document.createElement('button');
  goBtn.type = 'button';
  goBtn.className = 'btn primary';
  goBtn.style.height = '28px';
  goBtn.style.padding = '0 12px';
  if (inHub) {
    goBtn.textContent = 'RETURN HOME';
  } else if (!online) {
    goBtn.textContent = 'OFFLINE';
    goBtn.disabled = true;
  } else if (!signedIn) {
    goBtn.textContent = 'SIGN IN TO ENTER';
  } else {
    goBtn.textContent = 'ENTER HUB';
  }
  goBtn.addEventListener('click', e => {
    e.stopPropagation();
    enterHubAction(goBtn);
  });
  acts.appendChild(goBtn);

  if (inHub) {
    const mapBtn = document.createElement('button');
    mapBtn.type = 'button';
    mapBtn.className = 'btn';
    mapBtn.style.height = '28px';
    mapBtn.textContent = 'MAP';
    mapBtn.addEventListener('click', e => {
      e.stopPropagation();
      closeDiscoverModal();
      emitWorldEvent('world:open-map', { worldId: HUB_WORLD_ID });
    });
    acts.appendChild(mapBtn);
  }

  preview.addEventListener('click', () => enterHubAction(goBtn));

  body.appendChild(head);
  body.appendChild(sub);
  body.appendChild(acts);
  card.appendChild(preview);
  card.appendChild(body);
  return card;
}

function renderMyPublishedSection() {
  if (!discoverMyPublishedWrap || !discoverMyPublishedGrid) return;
  const signedIn = Boolean(cloudState.user);
  discoverMyPublishedWrap.style.display = signedIn ? 'flex' : 'none';
  discoverMyPublishedGrid.innerHTML = '';
  if (!signedIn) {
    if (discoverCountBadge) discoverCountBadge.textContent = 'Sign In';
    return;
  }
  if (!isBrowserOnline()) {
    if (discoverCountBadge) discoverCountBadge.textContent = 'OFFLINE';
    return;
  }
  if (discoverState.loading) {
    if (discoverCountBadge) discoverCountBadge.textContent = 'LOADING...';
    discoverMyPublishedGrid.appendChild(renderEmptyBox('LOADING PUBLISHED ITEMS...', 'Fetching your online worlds & creations...'));
    return;
  }
  const myW = discoverState.worlds || [];
  const myC = discoverState.creations || [];
  const total = myW.length + myC.length;
  if (discoverCountBadge) discoverCountBadge.textContent = `${total} PUBLISHED`;
  if (total === 0) {
    discoverMyPublishedGrid.appendChild(renderEmptyBox(
      'NO PUBLISHED WORLDS OR CREATIONS YET',
      'Share a world or creation to showcase it on Discover!',
      '+ PUBLISH NOW',
      () => openPublishDrawer('world')
    ));
    return;
  }
  if (myW.length > 0) {
    const h = document.createElement('div');
    h.className = 'discover-section-head';
    h.textContent = `MY PUBLISHED WORLDS (${myW.length})`;
    discoverMyPublishedGrid.appendChild(h);
    for (let i = 0; i < myW.length; i++) discoverMyPublishedGrid.appendChild(buildWorldCard(myW[i]));
  }
  if (myC.length > 0) {
    const h = document.createElement('div');
    h.className = 'discover-section-head';
    h.textContent = `MY PUBLISHED CREATIONS (${myC.length})`;
    discoverMyPublishedGrid.appendChild(h);
    for (let i = 0; i < myC.length; i++) discoverMyPublishedGrid.appendChild(buildCreationCard(myC[i]));
  }
}

function renderCurrentBrowseGrid() {
  animatedThumbs = [];

  if (activeTab === 'hangout') {
    updateCloudUI();
    if (discoverCountBadge) {
      if (!isBrowserOnline()) discoverCountBadge.textContent = 'OFFLINE';
      else if (!cloudState.user) {
        discoverCountBadge.textContent = 'SIGN IN';
      } else {
        const onlineCnt = Array.isArray(cloudState.onlinePlayers) ? cloudState.onlinePlayers.length : 0;
        discoverCountBadge.textContent = `${onlineCnt} ONLINE`;
      }
    }
    return;
  }

  if (activeTab === 'account') {
    updateCloudUI();
    renderMyPublishedSection();
    return;
  }

  if (!discoverGrid) return;
  discoverGrid.innerHTML = '';

  if (!isBrowserOnline()) {
    if (discoverCountBadge) discoverCountBadge.textContent = 'OFFLINE';
    discoverGrid.appendChild(renderEmptyBox(
      'NO INTERNET CONNECTION',
      'Discover needs an online connection to browse published worlds, enter Hub, or play live.'
    ));
    return;
  }

  if (discoverState.loading) {
    if (discoverCountBadge) discoverCountBadge.textContent = 'LOADING...';
    if (activeTab === 'worlds') {
      const qLower = searchQuery.trim().toLowerCase();
      if (!qLower || 'spritelab hub terminal plaza official sector 00'.includes(qLower)) {
        const hubCard = buildFeaturedHubCard();
        if (hubCard) discoverGrid.appendChild(hubCard);
      }
    }
    discoverGrid.appendChild(renderEmptyBox('LOADING DISCOVER...', 'Fetching published worlds & creations...'));
    return;
  }

  if (discoverState.error) {
    if (discoverCountBadge) discoverCountBadge.textContent = 'ERROR';
    if (activeTab === 'worlds') {
      const hubCard = buildFeaturedHubCard();
      if (hubCard) discoverGrid.appendChild(hubCard);
    }
    discoverGrid.appendChild(renderEmptyBox('COULD NOT LOAD DISCOVER', discoverState.error, 'RETRY', () => loadDiscoverData()));
    return;
  }

  if (activeTab === 'worlds') {
    const qLower = searchQuery.trim().toLowerCase();
    const showHub = !qLower || 'spritelab hub terminal plaza official sector 00'.includes(qLower);
    if (showHub) {
      const hubCard = buildFeaturedHubCard();
      if (hubCard) discoverGrid.appendChild(hubCard);
    }
    const list = discoverState.worlds || [];
    const totalShown = list.length + (showHub ? 1 : 0);
    if (discoverCountBadge) discoverCountBadge.textContent = `${totalShown} ${totalShown === 1 ? 'WORLD' : 'WORLDS'}`;
    if (list.length === 0) {
      discoverGrid.appendChild(renderEmptyBox(
        searchQuery ? 'NO MATCHING COMMUNITY WORLDS' : 'NO COMMUNITY WORLDS YET',
        searchQuery ? 'Try a different world or creator name.' : 'Be the first to share a world for others to visit!',
        searchQuery ? 'CLEAR SEARCH' : '+ PUBLISH A WORLD',
        () => {
          if (searchQuery) {
            searchQuery = '';
            if (discoverSearchInput) discoverSearchInput.value = '';
            updateHeaderTabsUI();
            loadDiscoverData();
          } else {
            openPublishDrawer('world');
          }
        }
      ));
      return;
    }
    if (showHub) {
      const h = document.createElement('div');
      h.className = 'discover-section-head';
      h.textContent = `COMMUNITY WORLDS (${list.length})`;
      discoverGrid.appendChild(h);
    }
    for (let i = 0; i < list.length; i++) {
      discoverGrid.appendChild(buildWorldCard(list[i]));
    }
    return;
  }

  if (activeTab === 'creations') {
    const list = discoverState.creations || [];
    if (discoverCountBadge) discoverCountBadge.textContent = `${list.length} ${list.length === 1 ? 'CREATION' : 'CREATIONS'}`;
    if (list.length === 0) {
      discoverGrid.appendChild(renderEmptyBox(
        searchQuery ? 'NO MATCHING CREATIONS' : 'NO PUBLISHED CREATIONS YET',
        searchQuery ? 'Try clearing your search or category filter.' : 'Publish a character, wearable, block, or track for everyone to view!',
        searchQuery ? 'CLEAR SEARCH' : '+ PUBLISH A CREATION',
        () => {
          if (searchQuery) {
            searchQuery = '';
            if (discoverSearchInput) discoverSearchInput.value = '';
            updateHeaderTabsUI();
            loadDiscoverData();
          } else {
            openPublishDrawer('creation');
          }
        }
      ));
      return;
    }
    for (let i = 0; i < list.length; i++) {
      discoverGrid.appendChild(buildCreationCard(list[i]));
    }
    return;
  }
}

function renderPublishList() {
  if (!discoverPublishList) return;
  discoverPublishList.innerHTML = '';

  const signedIn = Boolean(cloudState.user);
  if (discoverPubAuthCallout) {
    discoverPubAuthCallout.style.display = signedIn ? 'none' : 'flex';
  }

  if (publishKind === 'world') {
    const worlds = getPublishableLocalWorlds();
    if (worlds.length === 0) {
      discoverPublishList.appendChild(renderEmptyBox('NO PERSONAL WORLDS FOUND', 'Create a world first to publish it online.'));
      return;
    }
    for (let i = 0; i < worlds.length; i++) {
      const w = worlds[i];
      const existing = discoverState.myPublishedWorldIds.get(w.id);
      const row = document.createElement('div');
      row.className = 'discover-pub-row';

      const thumb = document.createElement('div');
      thumb.className = 'discover-pub-thumb is-world';
      const c = document.createElement('canvas');
      renderWorldPreviewCanvas(w, c);
      thumb.appendChild(c);

      const meta = document.createElement('div');
      meta.className = 'discover-pub-meta';
      const title = document.createElement('div');
      title.className = 'discover-card-title';
      title.textContent = w.name || 'WORLD';
      const info = document.createElement('div');
      info.className = 'discover-creator-tag';
      info.textContent = `${countWorldTiles(w)} tiles${existing ? ' · Online' : ''}`;
      meta.appendChild(title);
      meta.appendChild(info);

      const acts = document.createElement('div');
      acts.className = 'discover-pub-actions';
      if (existing) {
        const unpubBtn = document.createElement('button');
        unpubBtn.type = 'button';
        unpubBtn.className = 'btn danger';
        unpubBtn.style.height = '26px';
        unpubBtn.style.padding = '0 8px';
        unpubBtn.style.fontFamily = 'var(--font-px-sm)';
        unpubBtn.style.fontSize = '12px';
        unpubBtn.textContent = 'Remove';
        unpubBtn.disabled = !signedIn;
        unpubBtn.addEventListener('click', async () => {
          if (unpubBtn.dataset.armed !== '1') {
            unpubBtn.dataset.armed = '1';
            unpubBtn.textContent = 'Confirm?';
            setTimeout(() => {
              if (unpubBtn.isConnected && unpubBtn.dataset.armed === '1') {
                unpubBtn.dataset.armed = '';
                unpubBtn.textContent = 'Remove';
              }
            }, 2600);
            return;
          }
          unpubBtn.disabled = true;
          unpubBtn.textContent = '...';
          const res = await unpublishWorld(existing.id, w.id);
          if (res.ok) {
            showToast(res.message);
            renderPublishList();
          } else {
            unpubBtn.disabled = false;
            unpubBtn.dataset.armed = '';
            unpubBtn.textContent = 'Remove';
            SFX.playError();
            showToast(res.message);
          }
        });
        acts.appendChild(unpubBtn);
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn primary';
      btn.style.height = '26px';
      btn.textContent = existing ? 'Update' : 'Publish';
      btn.disabled = !signedIn;
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        btn.textContent = 'Saving...';
        const desc = (discoverPublishDesc && discoverPublishDesc.value) || (existing && existing.description) || '';
        const res = await publishWorldToDiscover(w, desc);
        if (res.ok) {
          showToast(res.message);
          publishMode = false;
          activeTab = 'worlds';
          updateHeaderTabsUI();
          loadDiscoverData();
        } else {
          btn.disabled = false;
          btn.textContent = existing ? 'Update' : 'Publish';
          SFX.playError();
          showToast(res.message);
        }
      });
      acts.appendChild(btn);

      row.appendChild(thumb);
      row.appendChild(meta);
      row.appendChild(acts);
      discoverPublishList.appendChild(row);
    }
    return;
  }

  // Publish Creations list
  const sprites = getPublishableLocalCreations();
  if (sprites.length === 0) {
    discoverPublishList.appendChild(renderEmptyBox('NO OWNED CREATIONS YET', 'Draw a sprite in + CREATE first, then publish it to Discover!'));
    return;
  }
  for (let i = 0; i < sprites.length; i++) {
    const sp = sprites[i];
    const existing = discoverState.myPublishedSpriteIds.get(sp.id);
    const row = document.createElement('div');
    row.className = 'discover-pub-row';

    const thumb = document.createElement('div');
    thumb.className = 'discover-pub-thumb';
    const c = document.createElement('canvas');
    c.width = 44;
    c.height = 44;
    drawCreationThumb(c, sp, state.uiTime);
    thumb.appendChild(c);

    const meta = document.createElement('div');
    meta.className = 'discover-pub-meta';
    const title = document.createElement('div');
    title.className = 'discover-card-title';
    title.textContent = sp.name || 'SPRITE';
    const td = getTypeDef(sp.type);
    const info = document.createElement('div');
    info.className = 'discover-creator-tag';
    info.textContent = `${td ? td.label : sp.type}${sp.subType ? ' · ' + sp.subType : ''}`;
    meta.appendChild(title);
    meta.appendChild(info);

    let cloneChoice = Boolean(sp.allowClone);
    const acts = document.createElement('div');
    acts.className = 'discover-pub-actions';

    const cloneToggle = document.createElement('button');
    cloneToggle.type = 'button';
    cloneToggle.className = 'discover-badge ' + (cloneChoice ? 'is-cloneable' : 'is-locked');
    cloneToggle.style.cursor = 'pointer';
    cloneToggle.title = 'Click to toggle whether other players can pick up and remix this creation';
    const syncCloneLabel = () => {
      cloneToggle.textContent = cloneChoice ? 'Remixable' : 'Locked';
      cloneToggle.className = 'discover-badge ' + (cloneChoice ? 'is-cloneable' : 'is-locked');
    };
    syncCloneLabel();
    cloneToggle.addEventListener('click', () => {
      cloneChoice = !cloneChoice;
      syncCloneLabel();
      SFX.playButton('soft');
    });
    acts.appendChild(cloneToggle);

    if (existing) {
      const unpubBtn = document.createElement('button');
      unpubBtn.type = 'button';
      unpubBtn.className = 'btn danger';
      unpubBtn.style.height = '24px';
      unpubBtn.style.padding = '0 7px';
      unpubBtn.style.fontFamily = 'var(--font-px-sm)';
      unpubBtn.style.fontSize = '12px';
      unpubBtn.textContent = 'Remove';
      unpubBtn.disabled = !signedIn;
      unpubBtn.addEventListener('click', async () => {
        if (unpubBtn.dataset.armed !== '1') {
          unpubBtn.dataset.armed = '1';
          unpubBtn.textContent = 'Confirm?';
          setTimeout(() => {
            if (unpubBtn.isConnected && unpubBtn.dataset.armed === '1') {
              unpubBtn.dataset.armed = '';
              unpubBtn.textContent = 'Remove';
            }
          }, 2600);
          return;
        }
        unpubBtn.disabled = true;
        unpubBtn.textContent = '...';
        const res = await unpublishCreation(existing.id, sp.id);
        if (res.ok) {
          showToast(res.message);
          renderPublishList();
        } else {
          unpubBtn.disabled = false;
          unpubBtn.dataset.armed = '';
          unpubBtn.textContent = 'Remove';
          SFX.playError();
          showToast(res.message);
        }
      });
      acts.appendChild(unpubBtn);
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn primary';
    btn.style.height = '24px';
    btn.style.fontFamily = 'var(--font-px-sm)';
    btn.style.fontSize = '12px';
    btn.textContent = existing ? 'Update' : 'Publish';
    btn.disabled = !signedIn;
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      btn.textContent = 'Saving...';
      const desc = (discoverPublishDesc && discoverPublishDesc.value) || (existing && existing.description) || '';
      const res = await publishCreationToDiscover(sp, desc, cloneChoice);
      if (res.ok) {
        showToast(res.message);
        publishMode = false;
        activeTab = 'creations';
        updateHeaderTabsUI();
        loadDiscoverData();
      } else {
        btn.disabled = false;
        btn.textContent = existing ? 'Update' : 'Publish';
        SFX.playError();
        showToast(res.message);
      }
    });
    acts.appendChild(btn);

    row.appendChild(thumb);
    row.appendChild(meta);
    row.appendChild(acts);
    discoverPublishList.appendChild(row);
  }
}

async function openPublishDrawer(kind = 'world') {
  closeInspector();
  publishMode = true;
  publishKind = kind === 'creation' ? 'creation' : 'world';
  updateHeaderTabsUI();
  if (cloudState.user) {
    await fetchMyPublishedIndex();
  }
  renderPublishList();
}

async function loadDiscoverData() {
  if (activeTab === 'hangout') {
    if (isBrowserOnline()) {
      ensureSupabaseClient();
      connectOnlineLobby(0, !cloudState.user);
      if (cloudState.user) loadFriendsList(true);
    }
    discoverState.loading = false;
    discoverState.error = '';
    renderCurrentBrowseGrid();
    return;
  }

  if (activeTab === 'account' && !cloudState.user) {
    if (isBrowserOnline()) {
    ensureSupabaseClient();
    connectOnlineLobby(0, !cloudState.user);
  }
    discoverState.loading = false;
    discoverState.error = '';
    discoverState.worlds = [];
    discoverState.creations = [];
    renderCurrentBrowseGrid();
    return;
  }

  const seq = ++fetchSeq;
  discoverState.loading = true;
  discoverState.error = '';
  renderCurrentBrowseGrid();

  if (!isBrowserOnline()) {
    discoverState.loading = false;
    renderCurrentBrowseGrid();
    return;
  }

  try {
    if (cloudState.user) {
      await Promise.all([fetchMyDiscoverLikes(), fetchMyPublishedIndex()]);
    }
    if (seq !== fetchSeq) return;

    if (activeTab === 'worlds') {
      const res = await fetchPublishedWorlds({ search: searchQuery, sort: activeSort, mineOnly: false });
      if (seq !== fetchSeq) return;
      if (!res.ok) discoverState.error = res.message;
    } else if (activeTab === 'creations') {
      const res = await fetchPublishedCreations({
        search: searchQuery,
        category: activeCategory,
        sort: activeSort,
        mineOnly: false
      });
      if (seq !== fetchSeq) return;
      if (!res.ok) discoverState.error = res.message;
    } else if (activeTab === 'account') {
      if (cloudState.user) {
        const [wRes, cRes] = await Promise.all([
          fetchPublishedWorlds({ search: '', sort: activeSort, mineOnly: true }),
          fetchPublishedCreations({ search: '', category: 'ALL', sort: activeSort, mineOnly: true })
        ]);
        if (seq !== fetchSeq) return;
        if (!wRes.ok) discoverState.error = wRes.message;
        else if (!cRes.ok) discoverState.error = cRes.message;
      } else {
        discoverState.worlds = [];
        discoverState.creations = [];
      }
    }
  } finally {
    if (seq === fetchSeq) {
      discoverState.loading = false;
      renderCurrentBrowseGrid();
    }
  }
}

export function openDiscoverModal(initialTab = null, opts = null) {
  if (!discoverModal) return;
  closeTopbarPopovers();
  const o = (initialTab && typeof initialTab === 'object') ? initialTab : (opts || {});
  const tabArg = typeof initialTab === 'string' ? initialTab : o.tab;
  if (tabArg === 'worlds' || tabArg === 'creations' || tabArg === 'hangout' || tabArg === 'account') {
    activeTab = tabArg;
  } else if (tabArg === 'mine') {
    activeTab = 'account';
  }
  if (o.afterAuth !== undefined) {
    pendingAfterAuth = o.afterAuth;
  }
  publishMode = false;
  closeInspector();
  discoverModal.classList.add('open');
  updateHeaderTabsUI();
  updateCloudUI();
  if (o.prompt) {
    setCloudAuthMessage(o.prompt, false);
  } else if (activeTab === 'account' && !cloudState.pendingConfirmEmail) {
    setCloudAuthMessage('', false);
  }
  if (isBrowserOnline()) {
    ensureSupabaseClient();
    connectOnlineLobby(0, !cloudState.user);
  }
  SFX.playButton('soft');
  loadDiscoverData();
  if (activeTab === 'account') {
    if (o.focusName && cloudDisplayNameInput && cloudState.user) {
      setTimeout(() => { try { cloudDisplayNameInput.focus(); cloudDisplayNameInput.select(); } catch (_) {} }, 35);
    } else if (cloudEmailInput && !cloudState.user) {
      setTimeout(() => { try { cloudEmailInput.focus(); } catch (_) {} }, 35);
    }
  }
}

export function closeDiscoverModal() {
  if (!discoverModal) return;
  if (document.activeElement && discoverModal.contains(document.activeElement) && typeof document.activeElement.blur === 'function') {
    document.activeElement.blur();
  }
  closeInspector();
  discoverModal.classList.remove('open');
  pendingAfterAuth = null;
  animatedThumbs = [];
  updateCloudUI();
}

export function initDiscoverUI() {
  if (!discoverModal) return;
  lastSeenCloudUserId = cloudState.user ? cloudState.user.id : null;

  onWorldEvent('discover:open', payload => {
    openDiscoverModal(payload || {});
  });
  onWorldEvent('discover:close', () => {
    closeDiscoverModal();
  });

  if (openDiscoverBtn) {
    openDiscoverBtn.addEventListener('click', () => openDiscoverModal());
  }
  if (closeDiscoverX) closeDiscoverX.addEventListener('click', closeDiscoverModal);
  if (closeDiscoverBtn) closeDiscoverBtn.addEventListener('click', closeDiscoverModal);
  discoverModal.addEventListener('click', e => {
    if (e.target === discoverModal) closeDiscoverModal();
  });

  if (discoverTabWorlds) {
    discoverTabWorlds.addEventListener('click', () => {
      publishMode = false;
      activeTab = 'worlds';
      pendingAfterAuth = null;
      closeInspector();
      updateHeaderTabsUI();
      loadDiscoverData();
    });
  }
  if (discoverTabCreations) {
    discoverTabCreations.addEventListener('click', () => {
      publishMode = false;
      activeTab = 'creations';
      pendingAfterAuth = null;
      closeInspector();
      updateHeaderTabsUI();
      loadDiscoverData();
    });
  }
  if (discoverTabHangout) {
    discoverTabHangout.addEventListener('click', () => {
      publishMode = false;
      activeTab = 'hangout';
      pendingAfterAuth = null;
      closeInspector();
      updateHeaderTabsUI();
      loadDiscoverData();
    });
  }
  if (discoverTabAccount) {
    discoverTabAccount.addEventListener('click', () => {
      publishMode = false;
      activeTab = 'account';
      closeInspector();
      updateHeaderTabsUI();
      loadDiscoverData();
    });
  }
  if (discoverHangoutSignInBtn) {
    discoverHangoutSignInBtn.addEventListener('click', () => {
      goToAccountSignIn('SIGN IN TO HANG OUT LIVE', 'hangout');
    });
  }

  if (discoverPublishToggleBtn) {
    discoverPublishToggleBtn.addEventListener('click', () => {
      if (publishMode) {
        publishMode = false;
        updateHeaderTabsUI();
        loadDiscoverData();
      } else {
        openPublishDrawer(activeTab === 'creations' ? 'creation' : 'world');
      }
    });
  }
  if (discoverPublishBackBtn) {
    discoverPublishBackBtn.addEventListener('click', () => {
      publishMode = false;
      updateHeaderTabsUI();
      loadDiscoverData();
    });
  }
  if (discoverPubTabWorld) {
    discoverPubTabWorld.addEventListener('click', () => {
      publishKind = 'world';
      updateHeaderTabsUI();
      renderPublishList();
    });
  }
  if (discoverPubTabCreation) {
    discoverPubTabCreation.addEventListener('click', () => {
      publishKind = 'creation';
      updateHeaderTabsUI();
      renderPublishList();
    });
  }
  if (discoverOpenSignInBtn) {
    discoverOpenSignInBtn.addEventListener('click', () => {
      goToAccountSignIn('SIGN IN TO PUBLISH YOUR WORLDS & CREATIONS', null);
    });
  }

  if (discoverSearchInput) {
    discoverSearchInput.addEventListener('input', () => {
      searchQuery = discoverSearchInput.value || '';
      updateHeaderTabsUI();
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = setTimeout(() => {
        if (!publishMode && (activeTab === 'worlds' || activeTab === 'creations')) loadDiscoverData();
      }, 220);
    });
  }
  if (discoverSearchClearBtn) {
    discoverSearchClearBtn.addEventListener('click', () => {
      searchQuery = '';
      if (discoverSearchInput) {
        discoverSearchInput.value = '';
        discoverSearchInput.focus();
      }
      updateHeaderTabsUI();
      loadDiscoverData();
    });
  }
  if (discoverSortNewest) {
    discoverSortNewest.addEventListener('click', () => {
      if (activeSort === 'NEWEST') return;
      activeSort = 'NEWEST';
      updateHeaderTabsUI();
      loadDiscoverData();
    });
  }
  if (discoverSortPopular) {
    discoverSortPopular.addEventListener('click', () => {
      if (activeSort === 'POPULAR') return;
      activeSort = 'POPULAR';
      updateHeaderTabsUI();
      loadDiscoverData();
    });
  }
  if (discoverRefreshBtn) {
    discoverRefreshBtn.addEventListener('click', () => {
      SFX.playButton('soft');
      loadDiscoverData();
    });
  }
  if (discoverCatBar) {
    discoverCatBar.addEventListener('click', e => {
      const btn = e.target.closest('.discover-cat-pill');
      if (!btn || !btn.dataset.cat) return;
      activeCategory = btn.dataset.cat;
      updateHeaderTabsUI();
      loadDiscoverData();
    });
  }
  if (discoverInspCloseBtn) {
    discoverInspCloseBtn.addEventListener('click', closeInspector);
  }

  // Refresh Discover automatically if user signs in/out or room state changes while modal is open
  onWorldEvent('cloud:status', async () => {
    const curUserId = cloudState.user ? cloudState.user.id : null;
    const justSignedIn = Boolean(curUserId) && curUserId !== lastSeenCloudUserId;
    const authChanged = curUserId !== lastSeenCloudUserId;
    lastSeenCloudUserId = curUserId;

    if (!discoverModal.classList.contains('open')) return;

    if (justSignedIn && pendingAfterAuth) {
      const action = pendingAfterAuth;
      pendingAfterAuth = null;
      if (action === 'hub') {
        const res = await joinPublicHubRoom();
        if (res.ok) closeDiscoverModal();
        return;
      }
      if (action === 'hangout') {
        publishMode = false;
        activeTab = 'hangout';
        updateHeaderTabsUI();
        renderCurrentBrowseGrid();
        return;
      }
      if (action && action.type === 'published' && action.pubId) {
        const res = await visitPublishedWorld(action.pubId, action.mode || 'public');
        if (res.ok) closeDiscoverModal();
        else showToast(res.message || 'COULD NOT JOIN WORLD');
        return;
      }
    }

    if (publishMode) {
      fetchMyPublishedIndex().then(() => renderPublishList());
    } else if (authChanged && (activeTab === 'account' || activeTab === 'worlds')) {
      loadDiscoverData();
    } else if (activeTab === 'hangout' || activeTab === 'account') {
      renderCurrentBrowseGrid();
    }
  });

  onWorldEvent('cloud:lobby', () => {
    if (!discoverModal.classList.contains('open') || publishMode) return;
    if (activeTab === 'hangout' || activeTab === 'worlds') {
      renderCurrentBrowseGrid();
    }
  });

  onWorldEvent('cloud:friends', () => {
    if (!discoverModal.classList.contains('open') || publishMode) return;
    if (activeTab === 'hangout') {
      renderCurrentBrowseGrid();
    }
  });
}
