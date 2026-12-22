import {
  acceptFriendRequest,
  acceptPlayerInvite,
  cloudState,
  declineFriendRequest,
  declinePlayerInvite,
  dismissFriendPing,
  getFriendRelation,
  loadFriendsList
} from '../cloud.js';
import { discoverModal, invitePingStack } from '../dom.js';
import { onWorldEvent } from '../events.js';
import { closeDiscoverModal } from './discoverUI.js';

/* =========================================================================
   IN-GAME CORNER PINGS (LIVE ROOM INVITES & INCOMING FRIEND REQUESTS)
   ========================================================================= */
function buildExpiryBar(receivedAt, expiresAt, now) {
  const remMs = Math.max(0, (expiresAt || now) - now);
  const bar = document.createElement('div');
  bar.className = 'invite-ping-bar';
  const fill = document.createElement('div');
  fill.className = 'invite-ping-bar-fill';
  const totalMs = Math.max(1000, (expiresAt || now) - (receivedAt || now));
  const startRatio = Math.max(0, Math.min(1, remMs / totalMs));
  fill.style.transform = `scaleX(${startRatio.toFixed(3)})`;
  fill.style.transition = `transform ${Math.max(0.2, remMs / 1000).toFixed(2)}s linear`;
  requestAnimationFrame(() => {
    fill.style.transform = 'scaleX(0)';
  });
  bar.appendChild(fill);
  return bar;
}

function renderInvitePings() {
  if (!invitePingStack) return;
  const invites = Array.isArray(cloudState.incomingInvites) ? cloudState.incomingInvites : [];
  const friendPings = Array.isArray(cloudState.incomingFriendPings) ? cloudState.incomingFriendPings : [];
  invitePingStack.innerHTML = '';
  if (invites.length === 0 && friendPings.length === 0) return;

  const now = Date.now();

  // 1. Live Incoming Friend Request Pings
  for (let i = 0; i < friendPings.length; i++) {
    const fp = friendPings[i];
    const remMs = Math.max(0, (fp.expiresAt || now) - now);
    if (remMs <= 0) continue;

    const card = document.createElement('div');
    card.className = 'invite-ping-card is-friend-ping';

    const head = document.createElement('div');
    head.className = 'invite-ping-head';
    const dot = document.createElement('span');
    dot.className = 'cloud-peer-dot';
    dot.style.background = fp.fromColor || '#7be098';
    const title = document.createElement('span');
    title.textContent = `${fp.fromName || 'PLAYER'} ADDED YOU`;
    head.appendChild(dot);
    head.appendChild(title);

    const sub = document.createElement('div');
    sub.className = 'invite-ping-sub';
    const desc = document.createElement('span');
    desc.className = 'invite-ping-world';
    desc.textContent = 'WANTS TO BE FRIENDS';
    const badge = document.createElement('span');
    badge.className = 'discover-badge is-friend';
    badge.textContent = 'FRIEND REQ';
    sub.appendChild(desc);
    sub.appendChild(badge);

    const acts = document.createElement('div');
    acts.className = 'invite-ping-acts';

    const accBtn = document.createElement('button');
    accBtn.type = 'button';
    accBtn.className = 'btn primary';
    accBtn.textContent = 'ACCEPT';
    const decBtn = document.createElement('button');
    decBtn.type = 'button';
    decBtn.className = 'btn';
    decBtn.textContent = 'DECLINE';

    accBtn.addEventListener('click', async () => {
      accBtn.disabled = true;
      decBtn.disabled = true;
      accBtn.textContent = '...';
      let fid = fp.friendshipId || '';
      if (!fid && fp.fromUserId) {
        let rel = getFriendRelation(fp.fromUserId);
        if (rel.kind !== 'incoming') {
          await loadFriendsList(true);
          rel = getFriendRelation(fp.fromUserId);
        }
        if (rel.kind === 'incoming' && rel.id) fid = rel.id;
      }
      if (fid) {
        const res = await acceptFriendRequest(fid, fp.fromName);
        if (!res.ok) {
          accBtn.disabled = false;
          decBtn.disabled = false;
          accBtn.textContent = 'ACCEPT';
        }
      } else {
        dismissFriendPing(fp.pingId);
      }
    });

    decBtn.addEventListener('click', async () => {
      accBtn.disabled = true;
      decBtn.disabled = true;
      let fid = fp.friendshipId || '';
      if (!fid && fp.fromUserId) {
        const rel = getFriendRelation(fp.fromUserId);
        if (rel.kind === 'incoming' && rel.id) fid = rel.id;
      }
      if (fid) await declineFriendRequest(fid);
      else dismissFriendPing(fp.pingId);
    });

    acts.appendChild(accBtn);
    acts.appendChild(decBtn);

    card.appendChild(head);
    card.appendChild(sub);
    card.appendChild(acts);
    card.appendChild(buildExpiryBar(fp.receivedAt, fp.expiresAt, now));
    invitePingStack.appendChild(card);
  }

  // 2. Live World / Party Invite Pings
  for (let i = 0; i < invites.length; i++) {
    const inv = invites[i];
    const remMs = Math.max(0, (inv.expiresAt || now) - now);
    if (remMs <= 0) continue;

    const card = document.createElement('div');
    card.className = 'invite-ping-card';

    const head = document.createElement('div');
    head.className = 'invite-ping-head';
    const dot = document.createElement('span');
    dot.className = 'cloud-peer-dot';
    dot.style.background = inv.fromColor || '#7be098';
    const title = document.createElement('span');
    title.textContent = `${inv.fromName || 'PLAYER'} INVITED YOU`;
    head.appendChild(dot);
    head.appendChild(title);

    const sub = document.createElement('div');
    sub.className = 'invite-ping-sub';
    const worldEl = document.createElement('span');
    worldEl.className = 'invite-ping-world';
    worldEl.textContent = inv.worldName || 'WORLD';
    const modeEl = document.createElement('span');
    modeEl.className = 'discover-badge ' + (inv.instanceMode === 'public' ? 'is-online' : 'is-published');
    modeEl.textContent = inv.worldKind === 'hub'
      ? 'PUBLIC HUB'
      : (inv.instanceMode === 'public' ? 'PUBLIC' : 'PARTY');
    sub.appendChild(worldEl);
    sub.appendChild(modeEl);

    const acts = document.createElement('div');
    acts.className = 'invite-ping-acts';

    const accBtn = document.createElement('button');
    accBtn.type = 'button';
    accBtn.className = 'btn primary';
    accBtn.textContent = 'ACCEPT';
    accBtn.addEventListener('click', async () => {
      accBtn.disabled = true;
      decBtn.disabled = true;
      accBtn.textContent = 'JOINING...';
      if (discoverModal && discoverModal.classList.contains('open')) {
        closeDiscoverModal();
      }
      await acceptPlayerInvite(inv.inviteId);
    });

    const decBtn = document.createElement('button');
    decBtn.type = 'button';
    decBtn.className = 'btn';
    decBtn.textContent = 'DECLINE';
    decBtn.addEventListener('click', () => {
      declinePlayerInvite(inv.inviteId);
    });

    acts.appendChild(accBtn);
    acts.appendChild(decBtn);

    card.appendChild(head);
    card.appendChild(sub);
    card.appendChild(acts);
    card.appendChild(buildExpiryBar(inv.receivedAt, inv.expiresAt, now));
    invitePingStack.appendChild(card);
  }
}

export function initInvitePingsUI() {
  onWorldEvent('cloud:invites', () => renderInvitePings());
  renderInvitePings();
}
