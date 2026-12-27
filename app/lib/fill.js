'use strict';
/* Puts the planned items into Roblox's own trade page. This function runs inside that page.
   It taps item pictures, turns inventory pages and types the Robux amount. It never touches "Make Offer": that is always yours to press.
   If anything planned is missing, it takes everything back out, so a half-filled trade can never be sent by mistake. */
async function fill(job) {
  const wait = ms => new Promise(r => setTimeout(r, ms)), until = async (f, ms) => { const end = Date.now() + ms; let v; while (!(v = f()) && Date.now() < end) await wait(60); return v; };
  const here = () => location.pathname.replace(/\/$/, '').endsWith('/users/' + job.uid + '/trade');
  const panel = n => document.querySelectorAll('.trade-inventory-panel')[n], offer = n => document.querySelectorAll('.trade-request-window-offer')[n];
  const key = e => { for (const a of e.querySelectorAll('a[href]')) { const m = /\/(catalog|bundles)\/(\d+)/.exec(a.getAttribute('href')); if (m) return m[1] + '/' + m[2]; } return ''; };
  /* Match on the item's id. Where the page shows no link, match on its full name. */
  const norm = s => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase(), label = e => norm(e.querySelector('.item-card-name')?.getAttribute('title') || e.querySelector('.item-card-name, .item-name')?.textContent), is = (e, x) => { const k = key(e); return k ? x.keys.includes(k) : !!label(e) && label(e) === norm(x.name); };
  const cards = n => [...(panel(n)?.querySelectorAll('.trade-inventory-card') || [])], page = n => cards(n).map(c => key(c) || label(c)).join() + '|' + (panel(n)?.querySelector('.trade-inventory-pager-label')?.textContent || '');
  const slots = n => [...(offer(n)?.querySelectorAll('.trade-request-item') || [])].filter(e => !/blank-item|draggable-border/.test(e.className));
  const empty = async () => { for (const n of [0, 1]) for (let i = 0; i < 8 && slots(n).length; i++) { const c = slots(n).length; slots(n)[0].querySelector('.trade-request-item-remove')?.click(); await until(() => slots(n).length < c, 1500); } };
  const type = async (n, v) => { const i = offer(n)?.querySelector('input'); if (!i) return !v; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, v ? String(v) : ''); i.dispatchEvent(new Event('input', { bubbles: true })); await wait(150); return (+String(i.value).replace(/\D/g, '') || 0) === (v || 0); };
  /* While a tap is being made, a picture's link may never open the item's own page. */
  let tapping = false; const hold = e => { if (tapping) e.preventDefault(); }; window.addEventListener('click', hold);
  const tap = e => { tapping = true; try { e.click(); } finally { tapping = false; } };
  /* Taps the picture first. If Roblox does not take it, tries the other parts of the card. */
  const add = async (n, c) => { const had = slots(n).length, spots = [...new Set([c.querySelector('.item-card-thumb-container img'), c.querySelector('img'), c.querySelector('.item-card-thumb-container'), c.querySelector('.item-card-name'), c.querySelector('a.item-card-link'), c.firstElementChild, c])].filter(Boolean); for (const s of spots) { if (!c.isConnected || slots(n).length > had) break; tap(s); if (await until(() => slots(n).length > had, 1200)) return true; } return slots(n).length > had; };
  try { return await run(); } finally { window.removeEventListener('click', hold); }
  async function run() {
  if (!here()) return { state: 'elsewhere' };
  if (!await until(() => offer(1) && cards(0).length && cards(1).length, 20000)) return { state: 'failed', why: 'page' };
  await wait(250); await empty(); const missing = [];
  for (const n of [0, 1]) {
    const need = [...(n ? job.get : job.give)], end = Date.now() + 40000;
    for (let turn = 0; need.length && turn < 120 && Date.now() < end; turn++) {
      for (let i = need.length - 1; i >= 0; i--) {
        const c = cards(n).find(c => !c.classList.contains('is-unavailable') && is(c, need[i])); if (!c) continue; if (!here()) return { state: 'elsewhere' };
        if (await add(n, c)) need.splice(i, 1);
      }
      if (!need.length) break; const next = () => panel(n)?.querySelector('.trade-inventory-pager button[aria-label="Next"]:not([disabled])'); if (!await until(next, 900)) break;
      const was = page(n); next().click(); if (!await until(() => cards(n).length && page(n) !== was, 6000)) break;
    }
    missing.push(...need.map(x => ({ side: n ? 'get' : 'give', id: x.id })));
  }
  const robux = !missing.length && await type(0, job.giveR) && await type(1, job.getR);
  /* Read back what is really in the trade and compare it with the plan. */
  const same = n => { const want = [...(n ? job.get : job.give)], got = slots(n); if (want.length !== got.length) return false; for (const g of got) { const i = want.findIndex(x => is(g, x)); if (i < 0) return false; want.splice(i, 1); } return true; };
  if (missing.length || !robux || !same(0) || !same(1)) { await type(0, 0); await type(1, 0); await empty(); return { state: 'failed', why: missing.length ? 'gone' : 'mismatch', missing }; }
  const b = [...document.querySelectorAll('button')].find(b => /^make offer$/i.test(b.textContent.trim())); if (b) { b.style.outline = '3px solid #3BE386'; b.style.outlineOffset = '3px'; const show = () => { if (!moved && b.isConnected) b.scrollIntoView({ block: 'center' }); }; let moved = false; for (const n of ['wheel', 'pointerdown', 'keydown']) addEventListener(n, () => { moved = true; }, { once: true, passive: true }); show(); for (const t of [600, 1500, 3000]) setTimeout(show, t); } // extensions add rows late and push the button down
  return { state: 'ready' };
  }
}
if (typeof module === 'object') module.exports = job => `(${fill})(${JSON.stringify(job)})`;
