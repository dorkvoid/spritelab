import { SFX } from '../audio.js';
import {
  cloudAuthMsg,
  cloudCopyRoomBtn,
  cloudDisplayNameInput,
  cloudEmailInput,
  cloudHostRoomBtn,
  cloudJoinRoomBtn,
  cloudLeaveRoomBtn,
  cloudMenuBtn,
  cloudModeOfflineBtn,
  cloudModeOnlineBtn,
  cloudOfflineBanner,
  cloudOnlineContent,
  cloudPasswordInput,
  cloudPopover,
  cloudPushAllBtn,
  cloudRoomActiveWrap,
  cloudRoomCodeBadge,
  cloudRoomInput,
  cloudRoomJoinWrap,
  cloudRoomPeersList,
  cloudShareAreaBtn,
  cloudSignedInView,
  cloudSignedOutView,
  cloudSignInBtn,
  cloudSignOutBtn,
  cloudSignUpBtn,
  cloudStatusDot,
  cloudStatusPill,
  cloudSyncNowBtn,
  cloudUserEmailEl,
  showToast
} from '../dom.js';
import {
  cloudSignIn,
  cloudSignOut,
  cloudSignUp,
  cloudState,
  cloudUpdateDisplayName,
  ensureSupabaseClient,
  getCloudSummaryText,
  hostHangoutRoom,
  joinHangoutRoom,
  leaveHangoutRoom,
  setCloudOnlineMode,
  shareActiveAreaToRoom,
  syncCloudNow
} from '../cloud.js';
import { onWorldEvent } from '../events.js';
import { closeTopbarPopovers, positionTopbarPopover } from './topbar.js';

/* =========================================================================
   CLOUD SAVES & LIVE HANGOUT POPOVER UI (OFFLINE-FIRST)
   ========================================================================= */
let authBusy = false;

function setAuthMessage(text, isError = false) {
  if (!cloudAuthMsg) return;
  cloudAuthMsg.textContent = text ? String(text).toUpperCase() : '';
  cloudAuthMsg.style.display = text ? 'block' : 'none';
  cloudAuthMsg.classList.toggle('is-error', Boolean(isError));
}

export function updateCloudUI() {
  if (!cloudMenuBtn || !cloudPopover) return;
  const isOnline = Boolean(cloudState.onlineMode);
  const signedIn = isOnline && Boolean(cloudState.user);
  const inRoom = isOnline && (cloudState.roomStatus === 'live' || cloudState.roomStatus === 'joining');

  cloudMenuBtn.classList.toggle('active', cloudPopover.classList.contains('open') || inRoom);

  if (cloudModeOfflineBtn) cloudModeOfflineBtn.classList.toggle('active', !isOnline);
  if (cloudModeOnlineBtn) cloudModeOnlineBtn.classList.toggle('active', isOnline);
  if (cloudOfflineBanner) cloudOfflineBanner.style.display = isOnline ? 'none' : 'block';
  if (cloudOnlineContent) cloudOnlineContent.style.display = isOnline ? 'flex' : 'none';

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

  if (signedIn && cloudUserEmailEl) {
    cloudUserEmailEl.textContent = String(cloudState.user.email || 'SIGNED IN').toUpperCase();
  }
  if (cloudDisplayNameInput && document.activeElement !== cloudDisplayNameInput) {
    cloudDisplayNameInput.value = cloudState.displayName || 'PLAYER';
  }

  if (cloudRoomJoinWrap) cloudRoomJoinWrap.style.display = inRoom ? 'none' : 'flex';
  if (cloudRoomActiveWrap) cloudRoomActiveWrap.style.display = inRoom ? 'flex' : 'none';
  if (cloudRoomCodeBadge) {
    cloudRoomCodeBadge.textContent = cloudState.roomStatus === 'joining'
      ? `JOINING ${cloudState.roomCode}...`
      : `ROOM: ${cloudState.roomCode}`;
  }

  if (cloudRoomPeersList) {
    cloudRoomPeersList.innerHTML = '';
    const peers = Array.isArray(cloudState.roomPeers) ? cloudState.roomPeers : [];
    if (peers.length === 0) {
      const em = document.createElement('div');
      em.className = 'cloud-peer-empty';
      em.textContent = 'SHARE THIS CODE SO FRIENDS CAN JOIN!';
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
      // Gently warm up Supabase client only when in ONLINE mode
      if (cloudState.onlineMode) ensureSupabaseClient();
    }
  });

  if (cloudModeOfflineBtn) {
    cloudModeOfflineBtn.addEventListener('click', () => {
      setAuthMessage('');
      setCloudOnlineMode(false);
    });
  }
  if (cloudModeOnlineBtn) {
    cloudModeOnlineBtn.addEventListener('click', () => {
      setCloudOnlineMode(true);
    });
  }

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
      try {
        await navigator.clipboard.writeText(cloudState.roomCode);
        showToast(`COPIED ROOM: ${cloudState.roomCode}`);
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
