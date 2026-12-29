import { SFX } from '../audio.js';
import {
  areaOccupancyBadge,
  areaOccupancyCount,
  cloudAuthMsg,
  cloudCopyInviteLinkBtn,
  cloudDisplayNameInput,
  cloudEmailInput,
  cloudFriendsCountBadge,
  cloudFriendsList,
  cloudFriendRequestsList,
  cloudFriendRequestsWrap,
  cloudFriendsReqBadge,
  cloudFriendSearchBtn,
  cloudFriendSearchClearBtn,
  cloudFriendSearchInput,
  cloudFriendSearchResults,
  cloudFriendSentList,
  cloudFriendSentWrap,
  cloudHangoutNameBtn,
  cloudHangoutNameVal,
  cloudHangoutPane,
  cloudInstPrivacyRow,
  cloudInstPrivacySeg,
  cloudInstStatusSub,
  cloudInstWorldName,
  cloudLeaveRoomBtn,
  cloudLinkedAccountsBox,
  cloudLinkedList,
  cloudLiveBadge,
  cloudOAuthDiscordBtn,
  cloudOfflineBanner,
  cloudOnlineCountBadge,
  cloudOnlinePlayersList,
  cloudPasswordInput,
  cloudPolicyBuildBtn,
  cloudPolicyEditorsBtn,
  cloudPolicySeg,
  cloudPolicyViewBtn,
  cloudPrivPartyBtn,
  cloudPrivPrivateBtn,
  cloudPrivPublicBtn,
  cloudPushAllBtn,
  cloudRefreshOnlineBtn,
  cloudResendBtn,
  cloudRoomActiveWrap,
  cloudRoomPeersList,
  cloudRoomPolicyBadge,
  cloudRoomPolicyRow,
  cloudSignedInView,
  cloudSignedOutView,
  cloudSignInBtn,
  cloudSignOutBtn,
  cloudSignUpBtn,
  cloudStatusDot,
  cloudStatusPill,
  cloudSyncNowBtn,
  cloudUserEmailEl,
  cloudWorldEditorsList,
  cloudWorldEditorsWrap,
  discoverHangoutAuthCallout,
  discoverModal,
  discoverTabHangout,
  openDiscoverBtn,
  showToast
} from '../dom.js';
import {
  acceptFriendRequest,
  cancelFriendRequest,
  canLocalGuestBuildInRoom,
  cloudLinkProvider,
  cloudResendConfirmation,
  cloudSignIn,
  cloudSignInWithOAuth,
  cloudSignOut,
  cloudSignUp,
  cloudState,
  cloudUnlinkProvider,
  cloudUpdateDisplayName,
  copyTextToClipboard,
  createCurrentInviteLink,
  declineFriendRequest,
  getActiveAreaOccupancy,
  getActiveWorldEditors,
  getCloudSummaryText,
  getFriendRelation,
  joinOnlinePlayer,
  kickPeerFromRoom,
  leaveHangoutRoom,
  refreshOnlineLobbyConnection,
  removeFriend,
  removeWorldEditor,
  searchPlayersByName,
  sendFriendRequest,
  sendPlayerInvite,
  setInstanceMode,
  setRoomBuildPolicy,
  showCopyLinkDialog,
  syncCloudNow,
  toggleWorldEditor
} from '../cloud.js';
import { emitWorldEvent, onWorldEvent } from '../events.js';
import { isHubWorld } from '../hubworld.js';
import { isBrowserOnline } from '../integrity.js';
import { getActiveWorld, getRootWorld, getWorldDisplayName, isVisitingWorld } from '../state.js';
import { openPlayerProfile } from './profileModal.js';

/* =========================================================================
   ONLINE INSTANCE PRIVACY, LIVE PLAYERS ROSTER & ACCOUNT UI (INSIDE DISCOVER)
   ========================================================================= */
let authBusy = false;
let friendSearchSeq = 0;
let friendSearchTimer = null;
let lastFriendSearchItems = null; // null = idle, [] = searched & empty

function updateOnlineTabLabel() {
  if (!discoverTabHangout) return;
  const all = Array.isArray(cloudState.onlinePlayers) ? cloudState.onlinePlayers : [];
  const othersCount = all.filter(p => p && !p.isSelf).length;
  const reqCount = Array.isArray(cloudState.incomingFriendRequests) ? cloudState.incomingFriendRequests.length : 0;
  if (reqCount > 0 && othersCount > 0) {
    discoverTabHangout.textContent = `Online (${othersCount}) · ${reqCount} req`;
  } else if (reqCount > 0) {
    discoverTabHangout.textContent = `Online · ${reqCount} req`;
  } else if (othersCount > 0) {
    discoverTabHangout.textContent = `Online (${othersCount})`;
  } else {
    discoverTabHangout.textContent = 'Online';
  }
}

function buildFriendActionButton(userId, displayName, opts = null) {
  if (!userId || !cloudState.user || userId === cloudState.user.id) return null;
  const compact = Boolean(opts && opts.compact);
  const rel = getFriendRelation(userId);
  if (rel.kind === 'friend') {
    if (opts && opts.showFriendBadge) {
      const b = document.createElement('span');
      b.className = 'discover-badge is-friend';
      b.textContent = 'Friend ✓';
      return b;
    }
    return null;
  }
  if (rel.kind === 'incoming' && rel.id) {
    const accBtn = document.createElement('button');
    accBtn.type = 'button';
    accBtn.className = compact ? 'btn primary cloud-peer-btn' : 'btn primary';
    accBtn.textContent = 'Accept';
    accBtn.dataset.tip = `Accept friend request from ${displayName || 'Player'}`;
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
    return accBtn;
  }
  if (rel.kind === 'outgoing') {
    const sentBtn = document.createElement('button');
    sentBtn.type = 'button';
    sentBtn.className = compact ? 'btn cloud-peer-btn' : 'btn';
    sentBtn.textContent = compact ? 'Sent' : 'Req Sent';
    sentBtn.disabled = true;
    sentBtn.dataset.tip = 'Friend request pending';
    return sentBtn;
  }
  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = compact ? 'btn cloud-peer-btn' : 'btn';
  addBtn.textContent = compact ? '+ Add' : '+ Friend';
  addBtn.dataset.tip = `Send friend request to ${displayName || 'Player'}`;
  addBtn.addEventListener('click', async () => {
    addBtn.disabled = true;
    addBtn.textContent = '...';
    const res = await sendFriendRequest(userId, displayName);
    if (!res.ok) {
      addBtn.disabled = false;
      addBtn.textContent = compact ? '+ Add' : '+ Friend';
      SFX.playError();
      showToast(res.message || 'COULD NOT ADD FRIEND');
    }
  });
  return addBtn;
}

function renderFriendSearchResults() {
  if (!cloudFriendSearchResults) return;
  const q = cloudFriendSearchInput ? cloudFriendSearchInput.value.trim() : '';
  if (cloudFriendSearchClearBtn) {
    cloudFriendSearchClearBtn.style.display = q ? 'inline-flex' : 'none';
  }
  if (!q || lastFriendSearchItems === null) {
    cloudFriendSearchResults.style.display = 'none';
    cloudFriendSearchResults.innerHTML = '';
    return;
  }

  cloudFriendSearchResults.style.display = 'flex';
  cloudFriendSearchResults.innerHTML = '';

  if (lastFriendSearchItems === 'loading') {
    const em = document.createElement('div');
    em.className = 'cloud-peer-empty';
    em.textContent = 'Searching players...';
    cloudFriendSearchResults.appendChild(em);
    return;
  }

  if (!Array.isArray(lastFriendSearchItems) || lastFriendSearchItems.length === 0) {
    const em = document.createElement('div');
    em.className = 'cloud-peer-empty';
    em.textContent = `No players matching "${q}"`;
    cloudFriendSearchResults.appendChild(em);
    return;
  }

  const onlineMap = new Map();
  const allOnline = Array.isArray(cloudState.onlinePlayers) ? cloudState.onlinePlayers : [];
  for (let i = 0; i < allOnline.length; i++) {
    const op = allOnline[i];
    if (op && op.userId) onlineMap.set(op.userId, op);
  }

  for (let i = 0; i < lastFriendSearchItems.length; i++) {
    const item = lastFriendSearchItems[i];
    if (!item || !item.userId) continue;
    const onlineMatch = onlineMap.get(item.userId) || null;

    const row = document.createElement('div');
    row.className = 'online-player-row is-compact';

    const info = document.createElement('div');
    info.className = 'online-player-info';
    const dot = document.createElement('span');
    dot.className = 'cloud-peer-dot' + (onlineMatch ? '' : ' is-offline');
    if (onlineMatch) dot.style.background = onlineMatch.color || '#7be098';

    const textCol = document.createElement('div');
    textCol.className = 'online-player-text';
    const nm = document.createElement('span');
    nm.className = 'online-player-name is-clickable';
    nm.textContent = item.name || 'PLAYER';
    nm.title = 'View profile';
    nm.addEventListener('click', e => {
      e.stopPropagation();
      SFX.playButton('soft');
      openPlayerProfile({
        userId: item.userId,
        name: item.name || 'PLAYER',
        color: onlineMatch ? onlineMatch.color : ''
      });
    });
    const loc = document.createElement('span');
    loc.className = 'online-player-loc' + (onlineMatch ? ' is-public' : '');
    loc.textContent = onlineMatch ? 'Online now' : 'Offline';
    textCol.appendChild(nm);
    textCol.appendChild(loc);
    info.appendChild(dot);
    info.appendChild(textCol);

    const acts = document.createElement('div');
    acts.className = 'online-player-acts';
    const actEl = buildFriendActionButton(item.userId, item.name, { showFriendBadge: true });
    if (actEl) acts.appendChild(actEl);

    row.appendChild(info);
    row.appendChild(acts);
    cloudFriendSearchResults.appendChild(row);
  }
}

function renderFriendsSection() {
  updateOnlineTabLabel();
  if (!discoverModal || !discoverModal.classList.contains('open')) return;

  const friends = Array.isArray(cloudState.friends) ? cloudState.friends : [];
  const incoming = Array.isArray(cloudState.incomingFriendRequests) ? cloudState.incomingFriendRequests : [];
  const outgoing = Array.isArray(cloudState.outgoingFriendRequests) ? cloudState.outgoingFriendRequests : [];

  if (cloudFriendsCountBadge) {
    cloudFriendsCountBadge.textContent = `${friends.length} ${friends.length === 1 ? 'friend' : 'friends'}`;
  }
  if (cloudFriendsReqBadge) {
    cloudFriendsReqBadge.style.display = incoming.length > 0 ? 'inline-flex' : 'none';
    cloudFriendsReqBadge.textContent = `${incoming.length} req`;
  }

  // Incoming friend requests
  if (cloudFriendRequestsWrap && cloudFriendRequestsList) {
    cloudFriendRequestsWrap.style.display = incoming.length > 0 ? 'block' : 'none';
    cloudFriendRequestsList.innerHTML = '';
    for (let i = 0; i < incoming.length; i++) {
      const req = incoming[i];
      const row = document.createElement('div');
      row.className = 'online-player-row is-compact is-friend-req';

      const info = document.createElement('div');
      info.className = 'online-player-info';
      const dot = document.createElement('span');
      dot.className = 'cloud-peer-dot';
      dot.style.background = '#f28c38';
      const textCol = document.createElement('div');
      textCol.className = 'online-player-text';
      const nm = document.createElement('span');
      nm.className = 'online-player-name is-clickable';
      nm.textContent = req.name || 'PLAYER';
      nm.title = 'View profile';
      nm.addEventListener('click', e => {
        e.stopPropagation();
        SFX.playButton('soft');
        openPlayerProfile({ userId: req.userId, name: req.name || 'PLAYER' });
      });
      const sub = document.createElement('span');
      sub.className = 'online-player-loc';
      sub.textContent = 'Friend request';
      textCol.appendChild(nm);
      textCol.appendChild(sub);
      info.appendChild(dot);
      info.appendChild(textCol);

      const acts = document.createElement('div');
      acts.className = 'online-player-acts';
      const accBtn = document.createElement('button');
      accBtn.type = 'button';
      accBtn.className = 'btn primary';
      accBtn.textContent = 'Accept';
      const decBtn = document.createElement('button');
      decBtn.type = 'button';
      decBtn.className = 'btn';
      decBtn.textContent = 'Decline';

      accBtn.addEventListener('click', async () => {
        accBtn.disabled = true;
        decBtn.disabled = true;
        accBtn.textContent = '...';
        const res = await acceptFriendRequest(req.id, req.name);
        if (!res.ok) {
          accBtn.disabled = false;
          decBtn.disabled = false;
          accBtn.textContent = 'Accept';
          SFX.playError();
          showToast(res.message || 'COULD NOT ACCEPT');
        }
      });
      decBtn.addEventListener('click', async () => {
        accBtn.disabled = true;
        decBtn.disabled = true;
        decBtn.textContent = '...';
        const res = await declineFriendRequest(req.id);
        if (!res.ok) {
          accBtn.disabled = false;
          decBtn.disabled = false;
          decBtn.textContent = 'Decline';
          SFX.playError();
          showToast(res.message || 'COULD NOT DECLINE');
        }
      });

      acts.appendChild(accBtn);
      acts.appendChild(decBtn);
      row.appendChild(info);
      row.appendChild(acts);
      cloudFriendRequestsList.appendChild(row);
    }
  }

  // Accepted friends list (online friends sorted to top!)
  if (cloudFriendsList) {
    cloudFriendsList.innerHTML = '';
    if (cloudState.friendsLoading && !cloudState.friendsLoaded && friends.length === 0) {
      const em = document.createElement('div');
      em.className = 'cloud-peer-empty';
      em.textContent = 'Loading friends...';
      cloudFriendsList.appendChild(em);
    } else if (friends.length === 0) {
      const em = document.createElement('div');
      em.className = 'cloud-peer-empty';
      em.textContent = 'No friends yet';
      cloudFriendsList.appendChild(em);
    } else {
      const onlineMap = new Map();
      const allOnline = Array.isArray(cloudState.onlinePlayers) ? cloudState.onlinePlayers : [];
      for (let i = 0; i < allOnline.length; i++) {
        const op = allOnline[i];
        if (op && op.userId) onlineMap.set(op.userId, op);
      }

      const sorted = friends.slice().sort((a, b) => {
        const aOn = onlineMap.has(a.userId) ? 1 : 0;
        const bOn = onlineMap.has(b.userId) ? 1 : 0;
        if (aOn !== bOn) return bOn - aOn;
        return String(a.name || '').localeCompare(String(b.name || ''));
      });

      const now = Date.now();
      for (let i = 0; i < sorted.length; i++) {
        const fr = sorted[i];
        const op = onlineMap.get(fr.userId) || null;
        const displayName = (op && op.name) || fr.name || 'PLAYER';

        const row = document.createElement('div');
        row.className = 'online-player-row is-compact' + (op ? '' : ' is-offline-row');

        const info = document.createElement('div');
        info.className = 'online-player-info';
        const dot = document.createElement('span');
        dot.className = 'cloud-peer-dot' + (op ? '' : ' is-offline');
        if (op) dot.style.background = op.color || '#7be098';

        const textCol = document.createElement('div');
        textCol.className = 'online-player-text';
        const nm = document.createElement('span');
        nm.className = 'online-player-name is-clickable';
        nm.textContent = displayName;
        nm.title = 'View profile';
        nm.addEventListener('click', e => {
          e.stopPropagation();
          SFX.playButton('soft');
          openPlayerProfile({
            userId: fr.userId,
            peerId: op ? op.peerId : '',
            name: displayName,
            color: op ? op.color : ''
          });
        });

        const loc = document.createElement('span');
        loc.className = 'online-player-loc';
        const sameInstance = Boolean(op && cloudState.instanceTopic && op.instanceTopic && op.instanceTopic === cloudState.instanceTopic);
        if (!op) {
          loc.textContent = 'Offline';
        } else if (sameInstance) {
          loc.textContent = `Here · ${op.worldName}`;
          loc.classList.add(op.instanceMode === 'public' ? 'is-public' : 'is-party');
        } else if (op.worldKind === 'hub') {
          loc.textContent = 'Spritelab Hub';
          loc.classList.add('is-public');
        } else if (op.instanceMode === 'public') {
          loc.textContent = `${op.worldName} · Public`;
          loc.classList.add('is-public');
        } else if (op.instanceMode === 'party') {
          loc.textContent = `${op.worldName} · Party`;
          loc.classList.add('is-party');
        } else {
          loc.textContent = 'Online · Private';
        }

        textCol.appendChild(nm);
        textCol.appendChild(loc);
        info.appendChild(dot);
        info.appendChild(textCol);

        const acts = document.createElement('div');
        acts.className = 'online-player-acts';

        if (op) {
          if (sameInstance) {
            const badge = document.createElement('span');
            badge.className = 'discover-badge is-online';
            badge.textContent = 'Here';
            acts.appendChild(badge);
          } else {
            if (op.canJoinDirectly) {
              const joinBtn = document.createElement('button');
              joinBtn.type = 'button';
              joinBtn.className = 'btn primary';
              joinBtn.textContent = 'Join';
              joinBtn.addEventListener('click', async () => {
                joinBtn.disabled = true;
                joinBtn.textContent = '...';
                const res = await joinOnlinePlayer(op);
                if (res.ok) {
                  emitWorldEvent('discover:close');
                } else {
                  joinBtn.disabled = false;
                  joinBtn.textContent = 'Join';
                  SFX.playError();
                  showToast(res.message || 'COULD NOT JOIN');
                }
              });
              acts.appendChild(joinBtn);
            }
            const sentUntil = (cloudState.sentInviteTargets && cloudState.sentInviteTargets[op.userId]) || 0;
            const recentlyInvited = sentUntil > now;
            const invBtn = document.createElement('button');
            invBtn.type = 'button';
            invBtn.className = 'btn';
            invBtn.textContent = recentlyInvited ? 'Invited ✓' : 'Invite';
            invBtn.disabled = recentlyInvited;
            invBtn.dataset.tip = 'Invite to your world';
            invBtn.addEventListener('click', async () => {
              invBtn.disabled = true;
              invBtn.textContent = '...';
              const res = await sendPlayerInvite(op);
              if (!res.ok) {
                invBtn.disabled = false;
                invBtn.textContent = 'Invite';
                SFX.playError();
                showToast(res.message || 'COULD NOT SEND INVITE');
              }
            });
            acts.appendChild(invBtn);
          }
        }

        const rmBtn = document.createElement('button');
        rmBtn.type = 'button';
        rmBtn.className = 'btn danger friend-rm-btn';
        rmBtn.textContent = '×';
        rmBtn.dataset.tip = `Remove ${displayName} from friends (click twice)`;
        rmBtn.addEventListener('click', async () => {
          if (rmBtn.dataset.armed !== '1') {
            rmBtn.dataset.armed = '1';
            rmBtn.textContent = 'SURE?';
            setTimeout(() => {
              if (rmBtn.isConnected && rmBtn.dataset.armed === '1') {
                rmBtn.dataset.armed = '';
                rmBtn.textContent = '×';
              }
            }, 2600);
            return;
          }
          rmBtn.disabled = true;
          rmBtn.textContent = '...';
          const res = await removeFriend(fr.id, displayName);
          if (!res.ok) {
            rmBtn.disabled = false;
            rmBtn.dataset.armed = '';
            rmBtn.textContent = '×';
            SFX.playError();
            showToast(res.message || 'COULD NOT REMOVE FRIEND');
          }
        });
        acts.appendChild(rmBtn);

        row.appendChild(info);
        row.appendChild(acts);
        cloudFriendsList.appendChild(row);
      }
    }
  }

  // Outgoing pending friend requests
  if (cloudFriendSentWrap && cloudFriendSentList) {
    cloudFriendSentWrap.style.display = outgoing.length > 0 ? 'block' : 'none';
    cloudFriendSentList.innerHTML = '';
    for (let i = 0; i < outgoing.length; i++) {
      const req = outgoing[i];
      const row = document.createElement('div');
      row.className = 'online-player-row is-compact';

      const info = document.createElement('div');
      info.className = 'online-player-info';
      const dot = document.createElement('span');
      dot.className = 'cloud-peer-dot is-offline';
      const textCol = document.createElement('div');
      textCol.className = 'online-player-text';
      const nm = document.createElement('span');
      nm.className = 'online-player-name is-clickable';
      nm.textContent = req.name || 'PLAYER';
      nm.title = 'View profile';
      nm.addEventListener('click', e => {
        e.stopPropagation();
        SFX.playButton('soft');
        openPlayerProfile({ userId: req.userId, name: req.name || 'PLAYER' });
      });
      const sub = document.createElement('span');
      sub.className = 'online-player-loc';
      sub.textContent = 'Pending';
      textCol.appendChild(nm);
      textCol.appendChild(sub);
      info.appendChild(dot);
      info.appendChild(textCol);

      const acts = document.createElement('div');
      acts.className = 'online-player-acts';
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn';
      cancelBtn.textContent = 'Cancel';
      cancelBtn.addEventListener('click', async () => {
        cancelBtn.disabled = true;
        cancelBtn.textContent = '...';
        const res = await cancelFriendRequest(req.id);
        if (!res.ok) {
          cancelBtn.disabled = false;
          cancelBtn.textContent = 'Cancel';
          SFX.playError();
          showToast(res.message || 'COULD NOT CANCEL');
        }
      });
      acts.appendChild(cancelBtn);
      row.appendChild(info);
      row.appendChild(acts);
      cloudFriendSentList.appendChild(row);
    }
  }

  renderFriendSearchResults();
}

export function setCloudAuthMessage(text, isError = false) {
  if (!cloudAuthMsg) return;
  cloudAuthMsg.textContent = text ? String(text).toUpperCase() : '';
  cloudAuthMsg.style.display = text ? 'block' : 'none';
  cloudAuthMsg.classList.toggle('is-error', Boolean(isError));
}

function renderOnlinePlayersRoster() {
  if (!cloudOnlinePlayersList) return;
  const all = Array.isArray(cloudState.onlinePlayers) ? cloudState.onlinePlayers : [];
  const others = all.filter(p => p && !p.isSelf);

  if (cloudOnlineCountBadge) {
    const total = all.length;
    cloudOnlineCountBadge.textContent = `${total} online`;
  }
  updateOnlineTabLabel();
  // Skip rebuilding hidden roster DOM while Discover modal is closed
  if (!discoverModal || !discoverModal.classList.contains('open')) return;

  cloudOnlinePlayersList.innerHTML = '';

  if (cloudState.lobbyStatus === 'joining' && all.length === 0) {
    const em = document.createElement('div');
    em.className = 'cloud-peer-empty';
    em.textContent = 'Connecting...';
    cloudOnlinePlayersList.appendChild(em);
    return;
  }

  if (others.length === 0) {
    const em = document.createElement('div');
    em.className = 'cloud-peer-empty';
    em.textContent = 'No other players online';
    cloudOnlinePlayersList.appendChild(em);
    return;
  }

  const now = Date.now();
  for (let i = 0; i < others.length; i++) {
    const p = others[i];
    const row = document.createElement('div');
    row.className = 'online-player-row';

    const info = document.createElement('div');
    info.className = 'online-player-info';

    const dot = document.createElement('span');
    dot.className = 'cloud-peer-dot';
    dot.style.background = p.color || '#7be098';

    const textCol = document.createElement('div');
    textCol.className = 'online-player-text';

    const nmRow = document.createElement('div');
    nmRow.className = 'online-player-name-row';
    const nm = document.createElement('span');
    nm.className = 'online-player-name is-clickable';
    nm.textContent = p.name || 'PLAYER';
    nm.title = 'View profile';
    nm.addEventListener('click', e => {
      e.stopPropagation();
      SFX.playButton('soft');
      openPlayerProfile({
        userId: p.userId || '',
        peerId: p.peerId || '',
        name: p.name || 'PLAYER',
        color: p.color || ''
      });
    });
    nmRow.appendChild(nm);

    const friendRel = getFriendRelation(p.userId);
    if (friendRel.kind === 'friend') {
      const frTag = document.createElement('span');
      frTag.className = 'discover-badge is-friend';
      frTag.textContent = 'Friend';
      nmRow.appendChild(frTag);
    }

    const loc = document.createElement('span');
    loc.className = 'online-player-loc';
    const sameInstance = Boolean(cloudState.instanceTopic && p.instanceTopic && p.instanceTopic === cloudState.instanceTopic);
    if (sameInstance) {
      loc.textContent = `Here · ${p.worldName}`;
      loc.classList.add(p.instanceMode === 'public' ? 'is-public' : 'is-party');
    } else if (p.worldKind === 'hub') {
      loc.textContent = 'Spritelab Hub';
      loc.classList.add('is-public');
    } else if (p.instanceMode === 'public') {
      loc.textContent = `${p.worldName} · Public`;
      loc.classList.add('is-public');
    } else if (p.instanceMode === 'party') {
      loc.textContent = `${p.worldName} · Party`;
      loc.classList.add('is-party');
    } else {
      loc.textContent = 'Private world';
    }

    textCol.appendChild(nmRow);
    textCol.appendChild(loc);
    info.appendChild(dot);
    info.appendChild(textCol);

    const acts = document.createElement('div');
    acts.className = 'online-player-acts';

    const friendBtn = buildFriendActionButton(p.userId, p.name, { showFriendBadge: false });
    if (friendBtn) acts.appendChild(friendBtn);

    if (sameInstance) {
      const badge = document.createElement('span');
      badge.className = 'discover-badge is-online';
      badge.textContent = 'Here';
      acts.appendChild(badge);
    } else {
      if (p.canJoinDirectly) {
        const joinBtn = document.createElement('button');
        joinBtn.type = 'button';
        joinBtn.className = 'btn primary';
        joinBtn.textContent = 'Join';
        joinBtn.addEventListener('click', async () => {
          joinBtn.disabled = true;
          joinBtn.textContent = '...';
          const res = await joinOnlinePlayer(p);
          if (res.ok) {
            emitWorldEvent('discover:close');
          } else {
            joinBtn.disabled = false;
            joinBtn.textContent = 'Join';
            SFX.playError();
            showToast(res.message || 'COULD NOT JOIN');
          }
        });
        acts.appendChild(joinBtn);
      }

      const sentUntil = (cloudState.sentInviteTargets && cloudState.sentInviteTargets[p.userId]) || 0;
      const recentlyInvited = sentUntil > now;
      const invBtn = document.createElement('button');
      invBtn.type = 'button';
      invBtn.className = 'btn';
      invBtn.textContent = recentlyInvited ? 'Invited ✓' : 'Invite';
      invBtn.disabled = recentlyInvited;
      invBtn.dataset.tip = 'Invite to your instance';
      invBtn.addEventListener('click', async () => {
        invBtn.disabled = true;
        invBtn.textContent = '...';
        const res = await sendPlayerInvite(p);
        if (!res.ok) {
          invBtn.disabled = false;
          invBtn.textContent = 'Invite';
          SFX.playError();
          showToast(res.message || 'COULD NOT SEND INVITE');
        }
      });
      acts.appendChild(invBtn);
    }

    row.appendChild(info);
    row.appendChild(acts);
    cloudOnlinePlayersList.appendChild(row);
  }
}

let lastWorldEditorsSig = '';
let lastRoomPeersSig = '';

export function updateCloudUI() {
  const isOnline = isBrowserOnline();
  const signedIn = Boolean(cloudState.user);
  const inRoom = isOnline && (cloudState.roomStatus === 'live' || cloudState.roomStatus === 'joining');
  const world = getActiveWorld();
  const inHub = isHubWorld(world);
  const inVisiting = isVisitingWorld(world);
  const inPublished = Boolean(inVisiting && world && world.isPublishedVisit);
  const inPersonalGuest = Boolean(inVisiting && !inPublished);

  const isModalOpen = Boolean(discoverModal && discoverModal.classList.contains('open'));
  if (openDiscoverBtn) {
    openDiscoverBtn.classList.toggle('active', isModalOpen || inRoom);
    openDiscoverBtn.classList.toggle('is-live', inRoom);
  }
  const areaCount = getActiveAreaOccupancy();
  if (cloudLiveBadge) {
    const peerCount = Math.max(1, Array.isArray(cloudState.roomPeers) ? cloudState.roomPeers.length : 1);
    cloudLiveBadge.style.display = inRoom ? 'inline' : 'none';
    cloudLiveBadge.textContent = cloudState.roomStatus === 'joining' ? '...' : String(peerCount);
  }
  if (areaOccupancyBadge && areaOccupancyCount) {
    areaOccupancyCount.textContent = String(areaCount);
    areaOccupancyBadge.classList.toggle('is-live', inRoom);
    const areaWord = areaCount === 1 ? 'PERSON' : 'PEOPLE';
    areaOccupancyBadge.title = inRoom
      ? `${areaCount} ${areaWord} IN THIS AREA`
      : 'SOLO (1 PERSON IN THIS AREA)';
  }

  // Skip all hidden modal DOM mutations & innerHTML rebuilds while Discover modal is closed
  if (!isModalOpen) return;

  if (cloudOfflineBanner) cloudOfflineBanner.style.display = isOnline ? 'none' : 'block';

  if (cloudStatusDot) {
    cloudStatusDot.className = 'cloud-status-dot';
    if (!isOnline) cloudStatusDot.classList.add('offline');
    else if (inRoom) cloudStatusDot.classList.add('live');
    else if (cloudState.status === 'syncing' || cloudState.status === 'connecting') cloudStatusDot.classList.add('syncing');
    else if (cloudState.status === 'synced') cloudStatusDot.classList.add('synced');
    else if (cloudState.status === 'offline' || cloudState.status === 'paused' || cloudState.status === 'error') {
      cloudStatusDot.classList.add('warn');
    }
  }

  if (cloudStatusPill) {
    cloudStatusPill.textContent = getCloudSummaryText();
    cloudStatusPill.className = 'cloud-status-pill';
    if (!isOnline) cloudStatusPill.classList.add('offline');
    else if (cloudState.status === 'synced') cloudStatusPill.classList.add('synced');
    else if (cloudState.status === 'offline' || cloudState.status === 'paused' || cloudState.status === 'error') {
      cloudStatusPill.classList.add('warn');
    }
  }

  if (cloudSignedOutView) cloudSignedOutView.style.display = signedIn ? 'none' : 'flex';
  if (cloudSignedInView) cloudSignedInView.style.display = signedIn ? 'flex' : 'none';
  if (discoverHangoutAuthCallout) discoverHangoutAuthCallout.style.display = signedIn ? 'none' : 'flex';
  if (cloudHangoutPane) cloudHangoutPane.style.display = signedIn ? 'grid' : 'none';

  if (cloudResendBtn) {
    cloudResendBtn.style.display = (!signedIn && Boolean(cloudState.pendingConfirmEmail)) ? 'inline-flex' : 'none';
  }

  if (signedIn && cloudUserEmailEl) {
    cloudUserEmailEl.textContent = String(cloudState.user.email || 'SIGNED IN').toUpperCase();
  }
  const activeName = cloudState.displayName || 'PLAYER';
  if (cloudDisplayNameInput && document.activeElement !== cloudDisplayNameInput) {
    cloudDisplayNameInput.value = activeName;
  }
  if (cloudHangoutNameVal) {
    cloudHangoutNameVal.textContent = activeName;
  }

  // Your Current Instance card
  if (cloudInstWorldName) {
    cloudInstWorldName.textContent = world ? getWorldDisplayName(world) : 'WORLD 1';
  }
  const curMode = inHub ? 'public' : (inRoom ? (cloudState.instanceMode || 'party') : 'private');
  if (cloudInstStatusSub) {
    const occLbl = `${areaCount} ${areaCount === 1 ? 'PERSON' : 'PEOPLE'} IN AREA`;
    cloudInstStatusSub.className = 'inst-location-sub';
    if (inHub) {
      cloudInstStatusSub.textContent = cloudState.roomStatus === 'joining' ? 'CONNECTING TO PUBLIC HUB...' : `PUBLIC HUB · ${occLbl}`;
      cloudInstStatusSub.classList.add('is-public');
    } else if (curMode === 'public') {
      cloudInstStatusSub.textContent = `${inPublished ? 'PUBLIC INSTANCE' : 'PUBLIC WORLD'} · ${occLbl}`;
      cloudInstStatusSub.classList.add('is-public');
    } else if (curMode === 'party') {
      cloudInstStatusSub.textContent = `${inPersonalGuest ? 'INVITED PARTY' : 'PARTY INSTANCE'} · ${occLbl}`;
      cloudInstStatusSub.classList.add('is-party');
    } else {
      cloudInstStatusSub.textContent = `${inPublished ? 'PRIVATE INSTANCE' : 'PRIVATE WORLD'} · SOLO (1)`;
    }
  }

  if (cloudCopyInviteLinkBtn) {
    cloudCopyInviteLinkBtn.disabled = !isOnline || !signedIn;
  }
  if (cloudRefreshOnlineBtn && cloudRefreshOnlineBtn.textContent !== '...') {
    cloudRefreshOnlineBtn.disabled = !isOnline;
  }
  if (cloudLeaveRoomBtn) {
    cloudLeaveRoomBtn.style.display = (inRoom && !inHub) ? '' : 'none';
    cloudLeaveRoomBtn.textContent = inPersonalGuest ? 'LEAVE WORLD' : 'GO PRIVATE';
  }

  const showPrivacySeg = !inHub && !inPersonalGuest;
  if (cloudInstPrivacyRow) {
    cloudInstPrivacyRow.style.display = showPrivacySeg ? 'flex' : 'none';
  }
  if (cloudInstPrivacySeg && showPrivacySeg) {
    if (cloudPrivPrivateBtn) cloudPrivPrivateBtn.classList.toggle('active', curMode === 'private');
    if (cloudPrivPartyBtn) cloudPrivPartyBtn.classList.toggle('active', curMode === 'party');
    if (cloudPrivPublicBtn) cloudPrivPublicBtn.classList.toggle('active', curMode === 'public');
  }

  const isOwnedPersonal = Boolean(world && !inHub && !inVisiting);
  const ownedRoot = isOwnedPersonal ? (getRootWorld(world) || world) : null;
  const activeRootEditors = isOwnedPersonal ? getActiveWorldEditors() : [];
  const activeEditorSet = new Set(
    isOwnedPersonal
      ? activeRootEditors.map(e => e && e.userId).filter(Boolean)
      : (Array.isArray(cloudState.roomEditorUserIds) ? cloudState.roomEditorUserIds : [])
  );

  if (cloudRoomPolicyRow) {
    const isPersonalHosted = inRoom && !inHub && !inPublished;
    const showForHost = isOwnedPersonal && (inRoom || activeRootEditors.length > 0);
    const isHost = isOwnedPersonal;
    const curPolicy = isOwnedPersonal
      ? ((ownedRoot && (ownedRoot.buildPolicy === 'open' || ownedRoot.buildPolicy === 'editors')) ? ownedRoot.buildPolicy : 'owner')
      : (cloudState.roomBuildPolicy || 'owner');
    const guestCanBuild = inPersonalGuest && canLocalGuestBuildInRoom(world);

    cloudRoomPolicyRow.style.display = (isPersonalHosted || showForHost) ? 'flex' : 'none';
    if (cloudPolicySeg) cloudPolicySeg.style.display = isHost ? 'flex' : 'none';
    if (cloudPolicyViewBtn) cloudPolicyViewBtn.classList.toggle('active', curPolicy === 'owner');
    if (cloudPolicyEditorsBtn) cloudPolicyEditorsBtn.classList.toggle('active', curPolicy === 'editors');
    if (cloudPolicyBuildBtn) cloudPolicyBuildBtn.classList.toggle('active', curPolicy === 'open');
    if (cloudRoomPolicyBadge) {
      cloudRoomPolicyBadge.style.display = isHost ? 'none' : 'inline-flex';
      if (!cloudState.hostPresent && inPersonalGuest) {
        cloudRoomPolicyBadge.textContent = 'HOST OFFLINE';
        cloudRoomPolicyBadge.className = 'cloud-policy-badge is-offline';
      } else if (guestCanBuild) {
        cloudRoomPolicyBadge.textContent = curPolicy === 'editors' ? 'EDITOR · BUILD' : 'OPEN BUILD';
        cloudRoomPolicyBadge.className = 'cloud-policy-badge is-build';
      } else {
        cloudRoomPolicyBadge.textContent = curPolicy === 'editors' ? 'EDITORS ONLY' : 'VIEW ONLY';
        cloudRoomPolicyBadge.className = 'cloud-policy-badge is-view';
      }
    }
  }

  if (cloudWorldEditorsWrap && cloudWorldEditorsList) {
    const showSavedEditors = isOwnedPersonal && activeRootEditors.length > 0;
    cloudWorldEditorsWrap.style.display = showSavedEditors ? 'block' : 'none';
    let edSig = showSavedEditors ? '1|' : '0|';
    if (showSavedEditors) {
      for (let i = 0; i < activeRootEditors.length; i++) {
        const ed = activeRootEditors[i];
        if (ed && ed.userId) edSig += `${ed.userId}:${ed.name || ''};`;
      }
    }
    if (edSig !== lastWorldEditorsSig) {
      lastWorldEditorsSig = edSig;
      cloudWorldEditorsList.innerHTML = '';
      if (showSavedEditors) {
        for (let i = 0; i < activeRootEditors.length; i++) {
          const ed = activeRootEditors[i];
          if (!ed || !ed.userId) continue;
          const chip = document.createElement('span');
          chip.className = 'cloud-editor-chip';
          const nm = document.createElement('span');
          nm.textContent = ed.name || 'EDITOR';
          const rm = document.createElement('button');
          rm.type = 'button';
          rm.className = 'cloud-editor-chip-x';
          rm.textContent = '×';
          rm.title = `Remove ${ed.name || 'editor'} from World Editors`;
          rm.addEventListener('click', () => {
            SFX.playButton('soft');
            removeWorldEditor(ed.userId);
          });
          chip.appendChild(nm);
          chip.appendChild(rm);
          cloudWorldEditorsList.appendChild(chip);
        }
      }
    }
  }

  if (cloudRoomActiveWrap) {
    cloudRoomActiveWrap.style.display = inRoom ? 'flex' : 'none';
  }

  if (cloudRoomPeersList) {
    const peers = Array.isArray(cloudState.roomPeers) ? cloudState.roomPeers : [];
    const canHostModerate = Boolean(cloudState.isRoomHost && inRoom && !inHub);
    const canHostPromoteEditors = Boolean(canHostModerate && isOwnedPersonal);
    let peersSig = `${cloudState.roomStatus}|${canHostModerate ? 1 : 0}|${canHostPromoteEditors ? 1 : 0}|`;
    for (let i = 0; i < peers.length; i++) {
      const p = peers[i];
      const isEd = Boolean(!p.isHost && p.userId && activeEditorSet.has(p.userId));
      const fRel = (!p.isSelf && p.userId) ? getFriendRelation(p.userId).kind : '';
      peersSig += `${p.id}:${p.userId || ''}:${p.name}:${p.color || ''}:${p.isSelf ? 1 : 0}:${p.isHost ? 1 : 0}:${isEd ? 1 : 0}:${fRel};`;
    }
    if (peersSig !== lastRoomPeersSig) {
      lastRoomPeersSig = peersSig;
      cloudRoomPeersList.innerHTML = '';
      if (peers.length === 0) {
        const em = document.createElement('div');
        em.className = 'cloud-peer-empty';
        em.textContent = cloudState.roomStatus === 'joining' ? 'CONNECTING...' : 'INVITE ONLINE PLAYERS OR COPY LINK!';
        cloudRoomPeersList.appendChild(em);
      } else {
        for (let i = 0; i < peers.length; i++) {
          const p = peers[i];
          const row = document.createElement('div');
          row.className = 'cloud-peer-row';
          const dot = document.createElement('span');
          dot.className = 'cloud-peer-dot';
          dot.style.background = p.color || '#7be098';
          const nm = document.createElement('span');
          nm.className = 'cloud-peer-name is-clickable';
          nm.textContent = p.isSelf ? `${p.name} (YOU)` : p.name;
          nm.title = 'View profile';
          nm.addEventListener('click', e => {
            e.stopPropagation();
            SFX.playButton('soft');
            openPlayerProfile({
              userId: p.userId || (p.isSelf && cloudState.user ? cloudState.user.id : ''),
              peerId: p.id || '',
              name: p.name || 'PLAYER',
              color: p.color || '',
              isSelf: Boolean(p.isSelf)
            });
          });
          const isPeerEditor = Boolean(!p.isHost && p.userId && activeEditorSet.has(p.userId));
          const peerFriendRel = (!p.isSelf && p.userId) ? getFriendRelation(p.userId) : { kind: 'none' };
          const role = document.createElement('span');
          role.className = 'cloud-peer-area' + (p.isHost ? ' is-host' : (isPeerEditor ? ' is-editor' : (peerFriendRel.kind === 'friend' ? ' is-friend' : '')));
          role.textContent = p.isHost ? 'HOST' : (isPeerEditor ? 'EDITOR' : (peerFriendRel.kind === 'friend' ? 'FRIEND' : 'LIVE'));
          row.appendChild(dot);
          row.appendChild(nm);
          row.appendChild(role);

          if (!p.isSelf) {
            const acts = document.createElement('div');
            acts.className = 'cloud-peer-acts';
            if (p.userId) {
              const peerFriendBtn = buildFriendActionButton(p.userId, p.name, { compact: true, showFriendBadge: false });
              if (peerFriendBtn) acts.appendChild(peerFriendBtn);
            }
            if (canHostModerate) {
              if (canHostPromoteEditors && p.userId) {
                const edBtn = document.createElement('button');
                edBtn.type = 'button';
                edBtn.className = 'btn cloud-peer-btn' + (isPeerEditor ? ' is-active' : '');
                edBtn.textContent = isPeerEditor ? 'EDITOR ✓' : '+ EDIT';
                edBtn.dataset.tip = isPeerEditor
                  ? 'Remove Editor build access for this player'
                  : 'Trust this player as a World Editor so they can build here';
                edBtn.addEventListener('click', () => {
                  SFX.playButton('soft');
                  toggleWorldEditor(p.userId, p.name);
                });
                acts.appendChild(edBtn);
              }
              const kickBtn = document.createElement('button');
              kickBtn.type = 'button';
              kickBtn.className = 'btn danger cloud-peer-btn';
              kickBtn.textContent = 'KICK';
              kickBtn.dataset.tip = 'Remove this player from your instance';
              kickBtn.addEventListener('click', () => {
                SFX.playButton('soft');
                kickPeerFromRoom(p.id, p.userId, p.name);
              });
              acts.appendChild(kickBtn);
            }
            if (acts.childNodes.length > 0) row.appendChild(acts);
          }

          cloudRoomPeersList.appendChild(row);
        }
      }
    }
  }

  renderLinkedAccounts();
  renderFriendsSection();
  renderOnlinePlayersRoster();
}

const PROVIDER_ICONS = {
  discord: '<svg class="oauth-ico" viewBox="0 0 24 24" width="14" height="14" style="color:#7984f5" aria-hidden="true"><path fill="currentColor" d="M20.32 4.37a19.8 19.8 0 0 0-4.89-1.52.07.07 0 0 0-.08.04c-.21.38-.44.87-.61 1.25a18.27 18.27 0 0 0-5.48 0c-.17-.39-.41-.87-.62-1.25a.08.08 0 0 0-.08-.04A19.74 19.74 0 0 0 3.67 4.37a.07.07 0 0 0-.03.03C.53 9.05-.32 13.58.1 18.06a.08.08 0 0 0 .03.06 19.9 19.9 0 0 0 6 3.03.08.08 0 0 0 .08-.03c.46-.63.87-1.3 1.22-2a.08.08 0 0 0-.04-.11 13.1 13.1 0 0 1-1.87-.89.08.08 0 0 1-.01-.13c.13-.09.25-.19.37-.29a.08.08 0 0 1 .08-.01c3.93 1.79 8.18 1.79 12.06 0a.08.08 0 0 1 .08.01c.12.1.25.2.37.29a.08.08 0 0 1-.01.13c-.6.35-1.22.65-1.87.89a.08.08 0 0 0-.04.11c.36.7.77 1.37 1.22 2a.08.08 0 0 0 .08.03 19.84 19.84 0 0 0 6.01-3.03.08.08 0 0 0 .03-.06c.5-5.18-.84-9.68-3.55-13.66a.06.06 0 0 0-.03-.03zM8.02 15.33c-1.18 0-2.16-1.08-2.16-2.42 0-1.33.96-2.42 2.16-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.34-.96 2.42-2.16 2.42zm7.97 0c-1.18 0-2.16-1.08-2.16-2.42 0-1.33.96-2.42 2.16-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.34-.95 2.42-2.16 2.42z"/></svg>',
  email: '<svg class="oauth-ico" viewBox="0 0 24 24" width="13" height="13" style="color:var(--accent-light)" aria-hidden="true"><path fill="currentColor" d="M2 5h20v14H2V5zm2 2v1.6l8 5.2 8-5.2V7H4zm16 10v-6.1l-8 5.2-8-5.2V17h16z"/></svg>'
};

function renderLinkedAccounts() {
  if (!cloudLinkedList || !cloudLinkedAccountsBox) return;
  if (!cloudState.user) {
    cloudLinkedList.innerHTML = '';
    return;
  }
  const ids = Array.isArray(cloudState.identities) ? cloudState.identities : [];
  const canUnlink = ids.length >= 2;
  const isOnline = isBrowserOnline();
  const defs = [
    { key: 'discord', name: 'DISCORD', linkable: true },
    { key: 'email', name: 'EMAIL', linkable: false }
  ];

  cloudLinkedList.innerHTML = '';
  for (let i = 0; i < defs.length; i++) {
    const d = defs[i];
    const match = ids.find(item => item.provider === d.key);
    const row = document.createElement('div');
    row.className = 'cloud-linked-row';

    const info = document.createElement('div');
    info.className = 'cloud-linked-info';
    const icoWrap = document.createElement('span');
    icoWrap.innerHTML = PROVIDER_ICONS[d.key] || '';

    const textCol = document.createElement('div');
    textCol.className = 'cloud-linked-text';
    const nm = document.createElement('span');
    nm.className = 'cloud-linked-name';
    nm.textContent = d.name;

    const sub = document.createElement('span');
    sub.className = 'cloud-linked-sub' + (match ? ' is-linked' : '');
    if (match) {
      sub.textContent = match.label ? `LINKED · ${match.label.toUpperCase()}` : 'LINKED';
    } else if (d.key === 'email' && cloudState.user && cloudState.user.email) {
      sub.textContent = cloudState.user.email.toUpperCase();
    } else {
      sub.textContent = 'NOT LINKED';
    }

    textCol.appendChild(nm);
    textCol.appendChild(sub);
    info.appendChild(icoWrap);
    info.appendChild(textCol);

    const acts = document.createElement('div');
    acts.className = 'cloud-linked-acts';

    if (d.linkable) {
      if (!match) {
        const linkBtn = document.createElement('button');
        linkBtn.type = 'button';
        linkBtn.className = 'btn primary';
        linkBtn.textContent = 'LINK';
        linkBtn.disabled = !isOnline || authBusy;
        linkBtn.addEventListener('click', async () => {
          if (authBusy) return;
          authBusy = true;
          linkBtn.disabled = true;
          linkBtn.textContent = '...';
          const res = await cloudLinkProvider(d.key);
          if (!res.ok) {
            authBusy = false;
            linkBtn.disabled = false;
            linkBtn.textContent = 'LINK';
            SFX.playError();
            showToast(res.message || `COULD NOT LINK ${d.name}`, { tone: 'error' });
          }
        });
        acts.appendChild(linkBtn);
      } else if (canUnlink) {
        const unBtn = document.createElement('button');
        unBtn.type = 'button';
        unBtn.className = 'btn danger';
        unBtn.textContent = 'UNLINK';
        unBtn.disabled = !isOnline || authBusy;
        unBtn.addEventListener('click', async () => {
          if (unBtn.dataset.armed !== '1') {
            unBtn.dataset.armed = '1';
            unBtn.textContent = 'SURE?';
            setTimeout(() => {
              if (unBtn.isConnected && unBtn.dataset.armed === '1') {
                unBtn.dataset.armed = '';
                unBtn.textContent = 'UNLINK';
              }
            }, 2500);
            return;
          }
          authBusy = true;
          unBtn.disabled = true;
          unBtn.textContent = '...';
          try {
            const res = await cloudUnlinkProvider(d.key);
            if (!res.ok) {
              SFX.playError();
              showToast(res.message || `COULD NOT UNLINK ${d.name}`, { tone: 'error' });
            }
          } finally {
            authBusy = false;
            updateCloudUI();
          }
        });
        acts.appendChild(unBtn);
      } else {
        const badge = document.createElement('span');
        badge.className = 'discover-badge is-online';
        badge.textContent = 'PRIMARY';
        acts.appendChild(badge);
      }
    } else if (match) {
      const badge = document.createElement('span');
      badge.className = 'discover-badge is-online';
      badge.textContent = 'LINKED';
      acts.appendChild(badge);
    }

    row.appendChild(info);
    row.appendChild(acts);
    cloudLinkedList.appendChild(row);
  }
}

export function openCloudSignInPopover(prompt = '') {
  emitWorldEvent('discover:open', { tab: 'account', prompt });
}

export function initCloudUI() {
  const runAuth = async mode => {
    if (authBusy) return;
    const email = cloudEmailInput ? cloudEmailInput.value : '';
    const pw = cloudPasswordInput ? cloudPasswordInput.value : '';
    authBusy = true;
    setCloudAuthMessage(mode === 'signup' ? 'CREATING ACCOUNT...' : 'SIGNING IN...', false);
    if (cloudSignInBtn) cloudSignInBtn.disabled = true;
    if (cloudSignUpBtn) cloudSignUpBtn.disabled = true;
    if (cloudOAuthDiscordBtn) cloudOAuthDiscordBtn.disabled = true;
    try {
      const res = mode === 'signup'
        ? await cloudSignUp(email, pw)
        : await cloudSignIn(email, pw);
      if (res.ok) {
        if (cloudPasswordInput) cloudPasswordInput.value = '';
        setCloudAuthMessage(res.confirmed === false ? res.message : '', false);
        if (res.confirmed === false) {
          showToast('CHECK EMAIL TO CONFIRM');
        } else {
          showToast(
            mode === 'signup'
              ? 'ACCOUNT CREATED — SIGNED IN'
              : `SIGNED IN AS ${cloudState.displayName || 'PLAYER'}`,
            { tone: 'success' }
          );
        }
      } else {
        SFX.playError();
        setCloudAuthMessage(res.message || 'AUTH FAILED', true);
      }
    } finally {
      authBusy = false;
      if (cloudSignInBtn) cloudSignInBtn.disabled = false;
      if (cloudSignUpBtn) cloudSignUpBtn.disabled = false;
      if (cloudOAuthDiscordBtn) cloudOAuthDiscordBtn.disabled = false;
      updateCloudUI();
    }
  };

  const runOAuth = async provider => {
    if (authBusy) return;
    authBusy = true;
    const label = String(provider || 'DISCORD').toUpperCase();
    setCloudAuthMessage(`OPENING ${label}...`, false);
    if (cloudSignInBtn) cloudSignInBtn.disabled = true;
    if (cloudSignUpBtn) cloudSignUpBtn.disabled = true;
    if (cloudOAuthDiscordBtn) cloudOAuthDiscordBtn.disabled = true;
    try {
      const res = await cloudSignInWithOAuth(provider);
      if (!res.ok) {
        SFX.playError();
        const msg = res.message || `${label} SIGN-IN FAILED`;
        setCloudAuthMessage(msg, true);
        showToast(msg, { tone: 'error' });
        authBusy = false;
        if (cloudSignInBtn) cloudSignInBtn.disabled = false;
        if (cloudSignUpBtn) cloudSignUpBtn.disabled = false;
        if (cloudOAuthDiscordBtn) cloudOAuthDiscordBtn.disabled = false;
        updateCloudUI();
      }
    } catch (_) {
      authBusy = false;
      if (cloudSignInBtn) cloudSignInBtn.disabled = false;
      if (cloudSignUpBtn) cloudSignUpBtn.disabled = false;
      if (cloudOAuthDiscordBtn) cloudOAuthDiscordBtn.disabled = false;
      updateCloudUI();
    }
  };

  if (cloudOAuthDiscordBtn) cloudOAuthDiscordBtn.addEventListener('click', () => runOAuth('discord'));
  if (cloudSignInBtn) cloudSignInBtn.addEventListener('click', () => runAuth('signin'));
  if (cloudSignUpBtn) cloudSignUpBtn.addEventListener('click', () => runAuth('signup'));
  if (cloudResendBtn) {
    cloudResendBtn.addEventListener('click', async () => {
      if (authBusy) return;
      const email = (cloudEmailInput && cloudEmailInput.value.trim()) || cloudState.pendingConfirmEmail || '';
      authBusy = true;
      cloudResendBtn.disabled = true;
      setCloudAuthMessage('RESENDING CONFIRMATION EMAIL...', false);
      try {
        const res = await cloudResendConfirmation(email);
        setCloudAuthMessage(res.message, !res.ok);
        if (res.ok) showToast('CONFIRMATION EMAIL RESENT');
        else SFX.playError();
      } finally {
        authBusy = false;
        cloudResendBtn.disabled = false;
        updateCloudUI();
      }
    });
  }
  if (cloudPasswordInput) {
    cloudPasswordInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        runAuth('signin');
      }
    });
  }

  if (cloudSyncNowBtn) {
    cloudSyncNowBtn.addEventListener('click', () => syncCloudNow({ silent: false, forcePush: false }));
  }
  if (cloudPushAllBtn) {
    cloudPushAllBtn.addEventListener('click', () => syncCloudNow({ silent: false, forcePush: true }));
  }
  if (cloudSignOutBtn) {
    cloudSignOutBtn.addEventListener('click', () => {
      setCloudAuthMessage('');
      cloudSignOut();
    });
  }

  if (cloudDisplayNameInput) {
    const commitName = () => {
      const val = (cloudDisplayNameInput.value || '').trim().toUpperCase().slice(0, 20);
      if (val && val !== cloudState.displayName) {
        cloudUpdateDisplayName(val);
        showToast(`DISPLAY NAME: ${val}`);
      } else {
        cloudDisplayNameInput.value = cloudState.displayName || 'PLAYER';
      }
    };
    cloudDisplayNameInput.addEventListener('blur', commitName);
    cloudDisplayNameInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        cloudDisplayNameInput.blur();
      }
    });
  }

  const switchPrivacy = async mode => {
    const prevMode = cloudState.instanceMode;
    const res = await setInstanceMode(mode);
    if (!res.ok) {
      SFX.playError();
      showToast(res.message || 'COULD NOT CHANGE INSTANCE', { tone: 'error' });
    } else {
      SFX.playButton('soft');
      if (mode !== prevMode) {
        const label = mode === 'public'
          ? 'INSTANCE: PUBLIC (OPEN TO JOIN)'
          : (mode === 'party' ? 'INSTANCE: PARTY (INVITE-ONLY)' : 'INSTANCE: PRIVATE');
        showToast(label);
      }
    }
    updateCloudUI();
  };

  if (cloudPrivPrivateBtn) cloudPrivPrivateBtn.addEventListener('click', () => switchPrivacy('private'));
  if (cloudPrivPartyBtn) cloudPrivPartyBtn.addEventListener('click', () => switchPrivacy('party'));
  if (cloudPrivPublicBtn) cloudPrivPublicBtn.addEventListener('click', () => switchPrivacy('public'));

  if (cloudPolicyViewBtn) cloudPolicyViewBtn.addEventListener('click', () => { SFX.playButton('soft'); setRoomBuildPolicy('owner'); });
  if (cloudPolicyEditorsBtn) cloudPolicyEditorsBtn.addEventListener('click', () => { SFX.playButton('soft'); setRoomBuildPolicy('editors'); });
  if (cloudPolicyBuildBtn) cloudPolicyBuildBtn.addEventListener('click', () => { SFX.playButton('soft'); setRoomBuildPolicy('open'); });

  if (cloudCopyInviteLinkBtn) {
    let copyResetTimer = null;
    cloudCopyInviteLinkBtn.addEventListener('click', async () => {
      if (cloudCopyInviteLinkBtn.disabled) return;
      cloudCopyInviteLinkBtn.disabled = true;
      cloudCopyInviteLinkBtn.textContent = '...';
      try {
        const res = await createCurrentInviteLink();
        if (!res.ok) {
          SFX.playError();
          showToast(res.message || 'COULD NOT COPY LINK', { tone: 'error' });
          cloudCopyInviteLinkBtn.textContent = 'COPY LINK';
          return;
        }
        const copied = await copyTextToClipboard(res.url);
        if (copied) {
          SFX.playButton('primary');
          showToast(res.label || 'INVITE LINK COPIED!', { tone: 'success' });
          cloudCopyInviteLinkBtn.textContent = 'COPIED ✓';
          clearTimeout(copyResetTimer);
          copyResetTimer = setTimeout(() => {
            if (cloudCopyInviteLinkBtn) cloudCopyInviteLinkBtn.textContent = 'COPY LINK';
          }, 1800);
        } else {
          showCopyLinkDialog(res.url, 'INVITE LINK');
          cloudCopyInviteLinkBtn.textContent = 'COPY LINK';
        }
      } finally {
        cloudCopyInviteLinkBtn.disabled = false;
        updateCloudUI();
      }
    });
  }

  if (cloudRefreshOnlineBtn) {
    cloudRefreshOnlineBtn.addEventListener('click', async () => {
      if (cloudRefreshOnlineBtn.disabled) return;
      cloudRefreshOnlineBtn.disabled = true;
      cloudRefreshOnlineBtn.textContent = '...';
      try {
        await refreshOnlineLobbyConnection();
        SFX.playButton('soft');
      } finally {
        cloudRefreshOnlineBtn.disabled = false;
        cloudRefreshOnlineBtn.textContent = '↻';
        renderOnlinePlayersRoster();
      }
    });
  }

  if (cloudLeaveRoomBtn) {
    cloudLeaveRoomBtn.addEventListener('click', async () => {
      const w = getActiveWorld();
      if (w && (w.isPublishedVisit || !isVisitingWorld(w))) {
        await setInstanceMode('private');
      } else {
        await leaveHangoutRoom(false);
      }
      updateCloudUI();
    });
  }

  const runFriendSearch = async () => {
    const q = cloudFriendSearchInput ? cloudFriendSearchInput.value.trim() : '';
    if (!q) {
      lastFriendSearchItems = null;
      renderFriendSearchResults();
      return;
    }
    const seq = ++friendSearchSeq;
    lastFriendSearchItems = 'loading';
    renderFriendSearchResults();
    const res = await searchPlayersByName(q);
    if (seq !== friendSearchSeq) return;
    if (res.ok) {
      lastFriendSearchItems = res.results || [];
    } else {
      lastFriendSearchItems = [];
      if (res.message) showToast(res.message);
    }
    renderFriendSearchResults();
  };

  if (cloudFriendSearchInput) {
    cloudFriendSearchInput.addEventListener('input', () => {
      const q = cloudFriendSearchInput.value.trim();
      if (cloudFriendSearchClearBtn) {
        cloudFriendSearchClearBtn.style.display = q ? 'inline-flex' : 'none';
      }
      clearTimeout(friendSearchTimer);
      if (!q) {
        friendSearchSeq++;
        lastFriendSearchItems = null;
        renderFriendSearchResults();
        return;
      }
      friendSearchTimer = setTimeout(() => runFriendSearch(), 260);
    });
    cloudFriendSearchInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        clearTimeout(friendSearchTimer);
        runFriendSearch();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cloudFriendSearchInput.value = '';
        friendSearchSeq++;
        lastFriendSearchItems = null;
        renderFriendSearchResults();
      }
    });
  }
  if (cloudFriendSearchBtn) {
    cloudFriendSearchBtn.addEventListener('click', () => {
      clearTimeout(friendSearchTimer);
      SFX.playButton('soft');
      runFriendSearch();
    });
  }
  if (cloudFriendSearchClearBtn) {
    cloudFriendSearchClearBtn.addEventListener('click', () => {
      if (cloudFriendSearchInput) {
        cloudFriendSearchInput.value = '';
        cloudFriendSearchInput.focus();
      }
      clearTimeout(friendSearchTimer);
      friendSearchSeq++;
      lastFriendSearchItems = null;
      renderFriendSearchResults();
    });
  }

  if (cloudHangoutNameBtn) {
    cloudHangoutNameBtn.addEventListener('click', () => {
      SFX.playButton('soft');
      openPlayerProfile({
        userId: cloudState.user ? cloudState.user.id : '',
        name: cloudState.displayName || 'PLAYER',
        isSelf: true
      });
    });
  }

  onWorldEvent('cloud:status', () => updateCloudUI());
  onWorldEvent('cloud:lobby', () => {
    renderFriendsSection();
    renderOnlinePlayersRoster();
  });
  onWorldEvent('cloud:friends', () => {
    updateCloudUI();
  });
  onWorldEvent('world:changed', () => updateCloudUI());
  updateCloudUI();
}
