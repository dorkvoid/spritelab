import { acceptPlayerInvite, cloudState, declinePlayerInvite } from '../cloud.js';
import { discoverModal, invitePingStack } from '../dom.js';
import { onWorldEvent } from '../events.js';
import { closeDiscoverModal } from './discoverUI.js';

/* =========================================================================
   IN-GAME CORNER INVITE PINGS (VRChat / Pictorbit / Steam style)
   ========================================================================= */
function renderInvitePings() {
  if (!invitePingStack) return;
  const list = Array.isArray(cloudState.incomingInvites) ? cloudState.incomingInvites : [];
  invitePingStack.innerHTML = '';
  if (list.length === 0) return;

  const now = Date.now();
  for (let i = 0; i < list.length; i++) {
    const inv = list[i];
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

    const bar = document.createElement('div');
    bar.className = 'invite-ping-bar';
    const fill = document.createElement('div');
    fill.className = 'invite-ping-bar-fill';
    const totalMs = Math.max(1000, (inv.expiresAt || now) - (inv.receivedAt || now));
    const startRatio = Math.max(0, Math.min(1, remMs / totalMs));
    fill.style.transform = `scaleX(${startRatio.toFixed(3)})`;
    fill.style.transition = `transform ${Math.max(0.2, remMs / 1000).toFixed(2)}s linear`;
    requestAnimationFrame(() => {
      fill.style.transform = 'scaleX(0)';
    });
    bar.appendChild(fill);

    card.appendChild(head);
    card.appendChild(sub);
    card.appendChild(acts);
    card.appendChild(bar);
    invitePingStack.appendChild(card);
  }
}

export function initInvitePingsUI() {
  onWorldEvent('cloud:invites', () => renderInvitePings());
  renderInvitePings();
}
