import { SFX } from '../audio.js';
import {
  cloudAuthMsg,
  cloudDisplayNameInput,
  cloudEmailInput,
  cloudHangoutEditNameBtn,
  cloudHangoutNameVal,
  cloudHangoutPane,
  cloudInstPrivacyRow,
  cloudInstPrivacySeg,
  cloudInstStatusSub,
  cloudInstWorldName,
  cloudLeaveRoomBtn,
  cloudLiveBadge,
  cloudOfflineBanner,
  cloudOnlineCountBadge,
  cloudOnlinePlayersList,
  cloudPasswordInput,
  cloudPolicyBuildBtn,
  cloudPolicySeg,
  cloudPolicyViewBtn,
  cloudPrivPartyBtn,
  cloudPrivPrivateBtn,
  cloudPrivPublicBtn,
  cloudPushAllBtn,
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
  discoverHangoutAuthCallout,
  discoverModal,
  discoverTabHangout,
  openDiscoverBtn,
  showToast
} from '../dom.js';
import {
  cloudResendConfirmation,
  cloudSignIn,
  cloudSignOut,
  cloudSignUp,
  cloudState,
  cloudUpdateDisplayName,
  getCloudSummaryText,
  joinOnlinePlayer,
  leaveHangoutRoom,
  sendPlayerInvite,
  setInstanceMode,
  setRoomBuildMode,
  syncCloudNow
} from '../cloud.js';
import { emitWorldEvent, onWorldEvent } from '../events.js';
import { isHubWorld } from '../hubworld.js';
import { isBrowserOnline } from '../integrity.js';
import { getActiveWorld, getWorldDisplayName, isVisitingWorld } from '../state.js';

/* =========================================================================
   ONLINE INSTANCE PRIVACY, LIVE PLAYERS ROSTER & ACCOUNT UI (INSIDE DISCOVER)
   ========================================================================= */
let authBusy = false;

export function setCloudAuthMessage(text, isError = false) {
  if (!cloudAuthMsg) return;
  cloudAuthMsg.textContent = text ? String(text).toUpperCase() : '';
  cloudAuthMsg.style.display = text ? 'block' : 'none';
  cloudAuthMsg.classList.toggle('is-error', Boolean(isError));
}

function renderOnlinePlayersRoster() {
  if (!cloudOnlinePlayersList) return;
  cloudOnlinePlayersList.innerHTML = '';

  const all = Array.isArray(cloudState.onlinePlayers) ? cloudState.onlinePlayers : [];
  const others = all.filter(p => p && !p.isSelf);

  if (cloudOnlineCountBadge) {
    const total = all.length;
    cloudOnlineCountBadge.textContent = `${total} ONLINE`;
  }
  if (discoverTabHangout) {
    discoverTabHangout.textContent = others.length > 0 ? `ONLINE (${others.length})` : 'ONLINE';
  }

  if (cloudState.lobbyStatus === 'joining' && all.length === 0) {
    const em = document.createElement('div');
    em.className = 'cloud-peer-empty';
    em.textContent = 'CONNECTING TO ONLINE LOBBY...';
    cloudOnlinePlayersList.appendChild(em);
    return;
  }

  if (others.length === 0) {
    const em = document.createElement('div');
    em.className = 'cloud-peer-empty';
    em.textContent = 'NO OTHER PLAYERS ONLINE RIGHT NOW — JOIN PUBLIC HUB OR EXPLORE WORLDS!';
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

    const nm = document.createElement('span');
    nm.className = 'online-player-name';
    nm.textContent = p.name || 'PLAYER';

    const loc = document.createElement('span');
    loc.className = 'online-player-loc';
    const sameInstance = Boolean(cloudState.instanceTopic && p.instanceTopic && p.instanceTopic === cloudState.instanceTopic);
    if (sameInstance) {
      loc.textContent = `IN YOUR INSTANCE · ${p.worldName}`;
      loc.classList.add(p.instanceMode === 'public' ? 'is-public' : 'is-party');
    } else if (p.worldKind === 'hub') {
      loc.textContent = 'SPRITELAB HUB · PUBLIC';
      loc.classList.add('is-public');
    } else if (p.instanceMode === 'public') {
      loc.textContent = `${p.worldName} · PUBLIC`;
      loc.classList.add('is-public');
    } else if (p.instanceMode === 'party') {
      loc.textContent = `${p.worldName} · PARTY`;
      loc.classList.add('is-party');
    } else {
      loc.textContent = 'PRIVATE WORLD';
    }

    textCol.appendChild(nm);
    textCol.appendChild(loc);
    info.appendChild(dot);
    info.appendChild(textCol);

    const acts = document.createElement('div');
    acts.className = 'online-player-acts';

    if (sameInstance) {
      const badge = document.createElement('span');
      badge.className = 'discover-badge is-online';
      badge.textContent = 'HERE';
      acts.appendChild(badge);
    } else {
      if (p.canJoinDirectly) {
        const joinBtn = document.createElement('button');
        joinBtn.type = 'button';
        joinBtn.className = 'btn primary';
        joinBtn.textContent = 'JOIN';
        joinBtn.addEventListener('click', async () => {
          joinBtn.disabled = true;
          joinBtn.textContent = 'JOINING...';
          const res = await joinOnlinePlayer(p);
          if (res.ok) {
            emitWorldEvent('discover:close');
          } else {
            joinBtn.disabled = false;
            joinBtn.textContent = 'JOIN';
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
      invBtn.textContent = recentlyInvited ? 'INVITED ✓' : 'INVITE';
      invBtn.disabled = recentlyInvited;
      invBtn.dataset.tip = 'Send an in-game corner invite ping to join your instance';
      invBtn.addEventListener('click', async () => {
        invBtn.disabled = true;
        invBtn.textContent = 'SENDING...';
        const res = await sendPlayerInvite(p);
        if (!res.ok) {
          invBtn.disabled = false;
          invBtn.textContent = 'INVITE';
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

export function updateCloudUI() {
  const isOnline = isBrowserOnline();
  const signedIn = Boolean(cloudState.user);
  const inRoom = isOnline && (cloudState.roomStatus === 'live' || cloudState.roomStatus === 'joining');
  const world = getActiveWorld();
  const inHub = isHubWorld(world);
  const inVisiting = isVisitingWorld(world);
  const inPublished = Boolean(inVisiting && world && world.isPublishedVisit);
  const inPersonalGuest = Boolean(inVisiting && !inPublished);

  if (openDiscoverBtn) {
    const isModalOpen = Boolean(discoverModal && discoverModal.classList.contains('open'));
    openDiscoverBtn.classList.toggle('active', isModalOpen || inRoom);
    openDiscoverBtn.classList.toggle('is-live', inRoom);
  }
  if (cloudLiveBadge) {
    const peerCount = Math.max(1, Array.isArray(cloudState.roomPeers) ? cloudState.roomPeers.length : 1);
    cloudLiveBadge.style.display = inRoom ? 'inline' : 'none';
    cloudLiveBadge.textContent = cloudState.roomStatus === 'joining' ? '...' : String(peerCount);
  }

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
    cloudInstStatusSub.className = 'inst-location-sub';
    if (inHub) {
      cloudInstStatusSub.textContent = cloudState.roomStatus === 'joining' ? 'CONNECTING TO PUBLIC HUB...' : 'PUBLIC PLAZA · OPEN TO ALL';
      cloudInstStatusSub.classList.add('is-public');
    } else if (curMode === 'public') {
      cloudInstStatusSub.textContent = inPublished ? 'PUBLIC INSTANCE · ANYONE CAN JOIN' : 'PUBLIC WORLD · ANYONE CAN JOIN';
      cloudInstStatusSub.classList.add('is-public');
    } else if (curMode === 'party') {
      cloudInstStatusSub.textContent = inPersonalGuest ? 'INVITED PARTY · VISITING' : 'PARTY INSTANCE · INVITE ONLY';
      cloudInstStatusSub.classList.add('is-party');
    } else {
      cloudInstStatusSub.textContent = inPublished ? 'PRIVATE INSTANCE · SOLO' : 'PRIVATE WORLD · SOLO';
    }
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

  if (cloudRoomPolicyRow) {
    const isPersonalHosted = inRoom && !inHub && !inPublished;
    const isHost = Boolean(cloudState.isRoomHost) && isPersonalHosted;
    const canBuild = cloudState.roomBuildMode === 'build' && isPersonalHosted;
    cloudRoomPolicyRow.style.display = isPersonalHosted ? 'flex' : 'none';
    if (cloudPolicySeg) cloudPolicySeg.style.display = isHost ? 'flex' : 'none';
    if (cloudPolicyViewBtn) cloudPolicyViewBtn.classList.toggle('active', !canBuild);
    if (cloudPolicyBuildBtn) cloudPolicyBuildBtn.classList.toggle('active', canBuild);
    if (cloudRoomPolicyBadge) {
      cloudRoomPolicyBadge.style.display = isHost ? 'none' : 'inline-flex';
      if (canBuild) {
        cloudRoomPolicyBadge.textContent = 'CO-OP BUILD';
        cloudRoomPolicyBadge.className = 'cloud-policy-badge is-build';
      } else {
        cloudRoomPolicyBadge.textContent = 'VIEW ONLY';
        cloudRoomPolicyBadge.className = 'cloud-policy-badge is-view';
      }
    }
  }

  if (cloudRoomActiveWrap) {
    cloudRoomActiveWrap.style.display = inRoom ? 'flex' : 'none';
  }

  if (cloudRoomPeersList) {
    cloudRoomPeersList.innerHTML = '';
    const peers = Array.isArray(cloudState.roomPeers) ? cloudState.roomPeers : [];
    if (peers.length === 0) {
      const em = document.createElement('div');
      em.className = 'cloud-peer-empty';
      em.textContent = cloudState.roomStatus === 'joining' ? 'CONNECTING...' : 'INVITE PLAYERS FROM THE ONLINE LIST!';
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
        nm.className = 'cloud-peer-name';
        nm.textContent = p.isSelf ? `${p.name} (YOU)` : p.name;
        const role = document.createElement('span');
        role.className = 'cloud-peer-area';
        role.textContent = p.isHost ? 'HOST' : 'LIVE';
        row.appendChild(dot);
        row.appendChild(nm);
        row.appendChild(role);
        cloudRoomPeersList.appendChild(row);
      }
    }
  }

  renderOnlinePlayersRoster();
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
      updateCloudUI();
    }
  };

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

  if (cloudHangoutEditNameBtn) {
    cloudHangoutEditNameBtn.addEventListener('click', () => {
      emitWorldEvent('discover:open', { tab: 'account', focusName: true });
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

  if (cloudPolicyViewBtn) cloudPolicyViewBtn.addEventListener('click', () => setRoomBuildMode('view'));
  if (cloudPolicyBuildBtn) cloudPolicyBuildBtn.addEventListener('click', () => setRoomBuildMode('build'));

  if (cloudLeaveRoomBtn) {
    cloudLeaveRoomBtn.addEventListener('click', async () => {
      const w = getActiveWorld();
      if (w && w.isPublishedVisit) {
        await setInstanceMode('private');
      } else {
        await leaveHangoutRoom(false);
      }
      updateCloudUI();
    });
  }

  onWorldEvent('cloud:status', () => updateCloudUI());
  onWorldEvent('cloud:lobby', () => renderOnlinePlayersRoster());
  onWorldEvent('world:changed', () => updateCloudUI());
  updateCloudUI();
}
