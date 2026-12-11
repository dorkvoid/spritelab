import { SFX } from '../audio.js';
import {
  cloudAuthMsg,
  cloudCopyRoomBtn,
  cloudDisplayNameInput,
  cloudEmailInput,
  cloudHangoutPane,
  cloudHostRoomBtn,
  cloudJoinHubBtn,
  cloudJoinRoomBtn,
  cloudLeaveRoomBtn,
  cloudLiveBadge,
  cloudMenuBtn,
  cloudOfflineBanner,
  cloudOnlineContent,
  cloudPasswordInput,
  cloudPolicyBuildBtn,
  cloudPolicySeg,
  cloudPolicyViewBtn,
  cloudPopover,
  cloudPushAllBtn,
  cloudResendBtn,
  cloudRoomActiveWrap,
  cloudRoomCodeBadge,
  cloudRoomInput,
  cloudRoomJoinWrap,
  cloudRoomPeersList,
  cloudRoomPolicyBadge,
  cloudRoomPolicyRow,
  cloudSavesPane,
  cloudShareAreaBtn,
  cloudSignedInView,
  cloudSignedOutView,
  cloudSignInBtn,
  cloudSignOutBtn,
  cloudSignUpBtn,
  cloudStatusDot,
  cloudStatusPill,
  cloudSyncNowBtn,
  cloudTabHangoutBtn,
  cloudTabSavesBtn,
  cloudUserEmailEl,
  showToast
} from '../dom.js';
import {
  cloudResendConfirmation,
  cloudSignIn,
  cloudSignOut,
  cloudSignUp,
  cloudState,
  cloudUpdateDisplayName,
  ensureSupabaseClient,
  getCloudSummaryText,
  hostHangoutRoom,
  joinHangoutRoom,
  joinPublicHubRoom,
  leaveHangoutRoom,
  setRoomBuildMode,
  shareActiveAreaToRoom,
  syncCloudNow
} from '../cloud.js';
import { isBrowserOnline } from '../integrity.js';
import { onWorldEvent } from '../events.js';
import { closeTopbarPopovers, positionTopbarPopover } from './topbar.js';

/* =========================================================================
   CLOUD SAVES & LIVE HANGOUT POPOVER UI (OFFLINE-FIRST)
   ========================================================================= */
let authBusy = false;
let activeCloudTab = 'hangout'; // 'hangout' | 'saves'

function setActiveCloudTab(tab) {
  activeCloudTab = tab === 'saves' ? 'saves' : 'hangout';
  if (cloudTabHangoutBtn) {
    const on = activeCloudTab === 'hangout';
    cloudTabHangoutBtn.classList.toggle('active', on);
    cloudTabHangoutBtn.setAttribute('aria-selected', on ? 'true' : 'false');
  }
  if (cloudTabSavesBtn) {
    const on = activeCloudTab === 'saves';
    cloudTabSavesBtn.classList.toggle('active', on);
    cloudTabSavesBtn.setAttribute('aria-selected', on ? 'true' : 'false');
  }
  if (cloudHangoutPane) cloudHangoutPane.style.display = activeCloudTab === 'hangout' ? 'flex' : 'none';
  if (cloudSavesPane) cloudSavesPane.style.display = activeCloudTab === 'saves' ? 'flex' : 'none';
}

function buildRoomInviteText(code) {
  try {
    if (window.location && (window.location.protocol === 'http:' || window.location.protocol === 'https:')) {
      const u = new URL(window.location.href);
      u.searchParams.set('room', code);
      return { text: u.toString(), isLink: true };
    }
  } catch (_) {}
  return { text: code, isLink: false };
}

function setAuthMessage(text, isError = false) {
  if (!cloudAuthMsg) return;
  cloudAuthMsg.textContent = text ? String(text).toUpperCase() : '';
  cloudAuthMsg.style.display = text ? 'block' : 'none';
  cloudAuthMsg.classList.toggle('is-error', Boolean(isError));
}

export function updateCloudUI() {
  if (!cloudMenuBtn || !cloudPopover) return;
  const isOnline = isBrowserOnline();
  const signedIn = Boolean(cloudState.user);
  const inRoom = isOnline && (cloudState.roomStatus === 'live' || cloudState.roomStatus === 'joining');

  cloudMenuBtn.classList.toggle('active', cloudPopover.classList.contains('open') || inRoom);
  cloudMenuBtn.classList.toggle('is-live', inRoom);
  if (cloudLiveBadge) {
    const peerCount = Math.max(1, Array.isArray(cloudState.roomPeers) ? cloudState.roomPeers.length : 1);
    cloudLiveBadge.style.display = inRoom ? 'inline' : 'none';
    cloudLiveBadge.textContent = cloudState.roomStatus === 'joining' ? '...' : String(peerCount);
  }

  if (cloudOfflineBanner) cloudOfflineBanner.style.display = isOnline ? 'none' : 'block';
  if (cloudOnlineContent) cloudOnlineContent.style.display = 'flex';
  setActiveCloudTab(activeCloudTab);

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
  if (cloudResendBtn) {
    cloudResendBtn.style.display = (!signedIn && Boolean(cloudState.pendingConfirmEmail)) ? 'inline-flex' : 'none';
  }

  if (signedIn && cloudUserEmailEl) {
    cloudUserEmailEl.textContent = String(cloudState.user.email || 'SIGNED IN').toUpperCase();
  }
  if (cloudDisplayNameInput && document.activeElement !== cloudDisplayNameInput) {
    cloudDisplayNameInput.value = cloudState.displayName || 'PLAYER';
  }

  if (cloudRoomJoinWrap) cloudRoomJoinWrap.style.display = inRoom ? 'none' : 'flex';
  if (cloudRoomActiveWrap) cloudRoomActiveWrap.style.display = inRoom ? 'flex' : 'none';
  if (cloudRoomCodeBadge) {
    if (cloudState.isPublicHub) {
      cloudRoomCodeBadge.textContent = cloudState.roomStatus === 'joining'
        ? 'JOINING PUBLIC HUB...'
        : 'PUBLIC HUB · LIVE';
    } else {
      cloudRoomCodeBadge.textContent = cloudState.roomStatus === 'joining'
        ? `JOINING ${cloudState.roomCode}...`
        : `CODE: ${cloudState.roomCode}`;
    }
  }
  if (cloudRoomPolicyRow) {
    const isHub = Boolean(cloudState.isPublicHub);
    const isHost = Boolean(cloudState.isRoomHost) && !isHub;
    const canBuild = cloudState.roomBuildMode === 'build' && !isHub;
    if (cloudPolicySeg) cloudPolicySeg.style.display = isHost ? 'flex' : 'none';
    if (cloudPolicyViewBtn) cloudPolicyViewBtn.classList.toggle('active', !canBuild);
    if (cloudPolicyBuildBtn) cloudPolicyBuildBtn.classList.toggle('active', canBuild);
    if (cloudRoomPolicyBadge) {
      cloudRoomPolicyBadge.style.display = isHost ? 'none' : 'inline-flex';
      if (isHub) {
        cloudRoomPolicyBadge.textContent = 'PROTECTED PLAZA';
        cloudRoomPolicyBadge.className = 'cloud-policy-badge is-hub';
      } else if (canBuild) {
        cloudRoomPolicyBadge.textContent = 'CO-OP BUILD';
        cloudRoomPolicyBadge.className = 'cloud-policy-badge is-build';
      } else {
        cloudRoomPolicyBadge.textContent = 'VIEW ONLY';
        cloudRoomPolicyBadge.className = 'cloud-policy-badge is-view';
      }
    }
    if (cloudShareAreaBtn) {
      cloudShareAreaBtn.style.display = (isHub || (!isHost && !canBuild)) ? 'none' : '';
    }
  }

  if (cloudRoomPeersList) {
    cloudRoomPeersList.innerHTML = '';
    const peers = Array.isArray(cloudState.roomPeers) ? cloudState.roomPeers : [];
    if (peers.length === 0) {
      const em = document.createElement('div');
      em.className = 'cloud-peer-empty';
      em.textContent = 'CLICK INVITE TO BRING FRIENDS!';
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
        const area = document.createElement('span');
        area.className = 'cloud-peer-area';
        area.textContent = p.areaName || 'WORLD';
        row.appendChild(dot);
        row.appendChild(nm);
        row.appendChild(area);
        cloudRoomPeersList.appendChild(row);
      }
    }
  }
}

export function initCloudUI() {
  if (!cloudMenuBtn || !cloudPopover) return;

  cloudMenuBtn.addEventListener('click', e => {
    e.stopPropagation();
    const wasOpen = cloudPopover.classList.contains('open');
    closeTopbarPopovers();
    if (!wasOpen) {
      positionTopbarPopover(cloudPopover, cloudMenuBtn, 'right');
      cloudPopover.classList.add('open');
      updateCloudUI();
      // Gently warm up Supabase client only when online
      if (isBrowserOnline()) ensureSupabaseClient();
    }
  });

  if (cloudTabHangoutBtn) cloudTabHangoutBtn.addEventListener('click', () => setActiveCloudTab('hangout'));
  if (cloudTabSavesBtn) cloudTabSavesBtn.addEventListener('click', () => setActiveCloudTab('saves'));

  cloudPopover.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (document.activeElement && cloudPopover.contains(document.activeElement) && typeof document.activeElement.blur === 'function') {
        document.activeElement.blur();
      }
      closeTopbarPopovers();
    }
  });

  const runAuth = async mode => {
    if (authBusy) return;
    const email = cloudEmailInput ? cloudEmailInput.value : '';
    const pw = cloudPasswordInput ? cloudPasswordInput.value : '';
    authBusy = true;
    setAuthMessage(mode === 'signup' ? 'CREATING ACCOUNT...' : 'SIGNING IN...', false);
    if (cloudSignInBtn) cloudSignInBtn.disabled = true;
    if (cloudSignUpBtn) cloudSignUpBtn.disabled = true;
    try {
      const res = mode === 'signup'
        ? await cloudSignUp(email, pw)
        : await cloudSignIn(email, pw);
      if (res.ok) {
        if (cloudPasswordInput) cloudPasswordInput.value = '';
        setAuthMessage(res.confirmed === false ? res.message : '', false);
        if (res.confirmed === false) showToast('CHECK EMAIL TO CONFIRM');
      } else {
        SFX.playError();
        setAuthMessage(res.message || 'AUTH FAILED', true);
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
      setAuthMessage('RESENDING CONFIRMATION EMAIL...', false);
      try {
        const res = await cloudResendConfirmation(email);
        setAuthMessage(res.message, !res.ok);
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
      setAuthMessage('');
      cloudSignOut();
    });
  }

  if (cloudDisplayNameInput) {
    const commitName = () => {
      const val = (cloudDisplayNameInput.value || '').trim().toUpperCase().slice(0, 20);
      if (val && val !== cloudState.displayName) {
        cloudUpdateDisplayName(val);
        showToast('NAME: ' + val);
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

  if (cloudJoinHubBtn) {
    cloudJoinHubBtn.addEventListener('click', async () => {
      const res = await joinPublicHubRoom();
      if (!res.ok) {
        SFX.playError();
        showToast(res.message || 'COULD NOT JOIN HUB');
      }
    });
  }
  if (cloudPolicyViewBtn) {
    cloudPolicyViewBtn.addEventListener('click', () => setRoomBuildMode('view'));
  }
  if (cloudPolicyBuildBtn) {
    cloudPolicyBuildBtn.addEventListener('click', () => setRoomBuildMode('build'));
  }
  if (cloudHostRoomBtn) {
    cloudHostRoomBtn.addEventListener('click', async () => {
      const res = await hostHangoutRoom();
      if (!res.ok) {
        SFX.playError();
        showToast(res.message || 'COULD NOT HOST ROOM');
      }
    });
  }
  if (cloudJoinRoomBtn) {
    cloudJoinRoomBtn.addEventListener('click', async () => {
      const res = await joinHangoutRoom(cloudRoomInput ? cloudRoomInput.value : '');
      if (!res.ok) {
        SFX.playError();
        showToast(res.message || 'INVALID ROOM CODE');
      }
    });
  }
  if (cloudRoomInput) {
    cloudRoomInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (cloudJoinRoomBtn) cloudJoinRoomBtn.click();
      }
    });
  }
  if (cloudCopyRoomBtn) {
    cloudCopyRoomBtn.addEventListener('click', async () => {
      if (!cloudState.roomCode) return;
      const inv = buildRoomInviteText(cloudState.roomCode);
      try {
        await navigator.clipboard.writeText(inv.text);
        showToast(inv.isLink ? `INVITE LINK COPIED (${cloudState.roomCode})` : `CODE COPIED: ${cloudState.roomCode}`);
      } catch (_) {
        showToast(`ROOM CODE: ${cloudState.roomCode}`);
      }
    });
  }
  if (cloudShareAreaBtn) {
    cloudShareAreaBtn.addEventListener('click', () => {
      const res = shareActiveAreaToRoom();
      if (!res.ok) {
        SFX.playError();
        showToast(res.message || 'COULD NOT SHARE AREA');
      }
    });
  }
  if (cloudLeaveRoomBtn) {
    cloudLeaveRoomBtn.addEventListener('click', () => leaveHangoutRoom(false));
  }

  onWorldEvent('cloud:status', () => updateCloudUI());
  updateCloudUI();
}
