// Home: every stall, with a search box that filters as you type.  GET /api/stalls
import { get } from '../api.js';
import { html, icon, fmtTime, skeletonCards, emptyState } from '../ui.js';

export const title = 'Stalls';

function stallStatus(s) {
  if (s.isOpenNow) return html`<span class="badge badge-green"><span class="dot"></span>Open now</span>`;
  if (s.pausedUntil) return html`<span class="badge badge-amber">Busy until ${fmtTime(s.pausedUntil)}</span>`;
  return html`<span class="badge badge-gray">Closed</span>`;
}

export async function render(root, ctx) {
  root.innerHTML = html`
    <section class="hero">
      <div>
        <p class="eyebrow">PUP campus food stalls</p>
        <h1>Order ahead. Skip the line.</h1>
        <p class="lead">Choose a stall, add your food, pick a pickup time, and pay with GCash or cash.</p>
      </div>
      <div class="search">
        <label class="sr-only" for="stall-search">Search stalls</label>
        ${icon('search')}
        <input id="stall-search" type="search" placeholder="Search stalls or locations…" autocomplete="off">
      </div>
    </section>
    <h2 class="section-title">Stalls <span class="muted" id="stall-count"></span></h2>
    <div id="stall-list">${skeletonCards(6)}</div>`;

  const stalls = await get('/stalls');
  if (!ctx.alive()) return;

  const list = root.querySelector('#stall-list');
  const count = root.querySelector('#stall-count');

  function draw(filter = '') {
    const q = filter.trim().toLowerCase();
    const shown = stalls.filter((s) => !q || s.stallName.toLowerCase().includes(q) || s.location.toLowerCase().includes(q));
    count.textContent = `(${shown.length})`;
    if (!shown.length) {
      list.innerHTML = emptyState('No stalls found', `Nothing matches "${filter}".`);
      return;
    }
    list.innerHTML = html`<div class="grid-cards">${shown.map((s) => html`
      <a class="card stall-card${s.isOpenNow ? '' : ' is-closed'}" href="#/stall/${s.vendorId}">
        <span class="monogram" aria-hidden="true">${s.stallName.replace(/[^A-Za-z ]/g, '').split(' ').filter(Boolean).map((w) => w[0]).slice(0, 2).join('')}</span>
        <span class="stall-body">
          <strong class="stall-name">${s.stallName}</strong>
          <span class="meta">${icon('pin', 'icon-sm')}${s.location}</span>
          <span class="meta">${icon('clock', 'icon-sm')}${fmtTime(s.opensAt)} – ${fmtTime(s.closesAt)}</span>
        </span>
        <span class="stall-foot">${stallStatus(s)}<span class="muted small">${s.itemCount} item${s.itemCount === 1 ? '' : 's'}</span></span>
      </a>`)}</div>`;
  }

  draw();
  root.querySelector('#stall-search').addEventListener('input', (e) => draw(e.target.value));
}
