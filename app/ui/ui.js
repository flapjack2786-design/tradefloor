'use strict';
const C = Core, $ = s => document.querySelector(s), esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n0 = n => Math.round(n || 0).toLocaleString('en-US'), short = n => { const a = Math.abs(n); return a >= 1e6 ? (n / 1e6).toFixed(a >= 1e7 ? 1 : 2).replace(/\.?0+$/, '') + 'M' : a >= 1e4 ? (n / 1e3).toFixed(a >= 1e5 ? 0 : 1).replace(/\.0$/, '') + 'K' : n0(n); };
const sg = n => (n > 0 ? '+' : '') + n0(n), sp = p => (p > 0 ? '+' : '') + (Math.abs(p) >= 100 ? p.toFixed(0) : p.toFixed(1)) + '%';
const ago = t => { if (!t) return 'unknown'; const s = (Date.now() - t) / 1000; return s < 60 ? 'just now' : s < 3600 ? Math.floor(s / 60) + 'm ago' : s < 86400 ? Math.floor(s / 3600) + 'h ago' : Math.floor(s / 86400) + 'd ago'; };
const WORD = { win: 'Win', fair: 'Fair', loss: 'Loss', check: 'Check', empty: 'Empty' };
let D = null, view = 'deck', busyThumb = null; const wantT = new Set();
const U = { sel: null, who: null, gone: new Set(), pin: null, dirty: false, quiet: false, edit: false, give: [], get: [], giveR: 0, getR: 0, them: null, whoErr: '', myQ: '', getQ: '', getTab: 'any' };
async function call(m, a, quiet) { const r = await tf.call(m, a); if (r.error) { if (!quiet) toast(r.error); throw Object.assign(new Error(r.error), r); } return r.ok; }
let tt; function toast(m) { if (!m) return; const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 3800); }
const it = id => D.items[id], ev = (g, r) => C.evaluate(D, g, r, D.settings);

/* pictures: each item lights its own tile. They load in batches after the screen is drawn. */
const imgs = u => `<img class="au" src="${esc(u)}" alt="" loading="lazy"><img src="${esc(u)}" alt="" loading="lazy">`;
function tile(id, cls = '', inner = '') { const i = it(id), u = D.thumbs[id]; if (i && !u) wantT.add(id); return `<span class="tile ${cls}"><span class="pic" data-pic="${esc(id)}">${u ? imgs(u) : esc((i?.acr || i?.name || '?').slice(0, 6))}</span>${inner}</span>`; }
async function loadPics() { if (busyThumb || !wantT.size) return; const ids = [...wantT].slice(0, 200); ids.forEach(i => wantT.delete(i)); busyThumb = 1; try { const r = await call('thumbs', ids, true); Object.assign(D.thumbs, r); document.querySelectorAll('[data-pic]').forEach(e => { const u = r[e.dataset.pic]; if (u && !e.querySelector('img')) e.innerHTML = imgs(u); }); } catch {} busyThumb = null; if (wantT.size) setTimeout(loadPics, 100); }
const ARW = '<svg class="arw" viewBox="0 0 16 12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 6h13M9.5 1.5 14 6l-4.5 4.5"/></svg>';
const stack = (ids, rob) => `<span class="stack">${ids.slice(0, 4).map(i => tile(i)).join('')}${rob ? `<span class="tile"><span class="pic">${short(rob)} R$</span></span>` : ''}</span>`;
const swap = (g, r, e, gR, rR) => `<span class="swap">${stack(g, gR)}${ARW}${stack(r, rR)}<span class="pc ${e.verdict}">${sp(e.pct)}</span></span>`;
const empty = (h, p, b = '') => `<div class="empty"><h2>${h}</h2><p>${p}</p>${b}</div>`, signBtn = '<button class="btn go" data-a="signin">Sign in to Roblox</button>';
const gv = () => ({ items: U.give, robux: U.giveR }), gt = () => ({ items: U.get, robux: U.getR }), cnt = (l, id) => l.filter(x => x === id).length;
const worthNow = () => D.inv ? C.side(D, { items: D.inv.copies }, D.settings) : null, copiesOf = (cs, id) => (cs || []).filter(c => c.id === id && !c.hold).length;

/* ---------- frame ---------- */
const health = () => { const bad = Object.values(D.health || {}).find(h => !h.ok && Date.now() - h.at < 120000), u = D.update || {}; return (bad ? `<span class="bad">${esc(bad.msg)}</span>` : D.inv ? `<span><i class="dot"></i>${D.moves.checked ? n0(D.moves.checked) + ' traders checked' : 'Looking for traders'}</span>` : '') + (u.state === 'ready' ? `<button class="lk" data-a="updnow">Version ${esc(u.version)} is ready. Restart now</button>` : '') + (D.problems?.length ? `<button class="lk bad" data-v="settings">${D.problems.length} problem${D.problems.length > 1 ? 's' : ''} logged</button>` : ''); };
let liveH = ''; const drawLive = () => { const h = health(); if (h !== liveH) $('#live').innerHTML = liveH = h; };
const week = () => C.ledgerStats(D.ledger.filter(x => !D.me || !x.me || x.me === D.me.id), Date.now() - 7 * 864e5).net;
function drawTop() { const w = worthNow(), g = week(), s = view !== 'deck'; $('#top').innerHTML = `${w ? `<b class="purse">${n0(w.value)}</b>` : '<b class="purse">Tradefloor</b>'}${w && D.me ? `<span class="${g > 0 ? 'win' : g < 0 ? 'loss' : 'soft'}">${sg(g)} this week</span>` : ''}<button class="prompt" data-a="palette">Check a trade, item or player</button>${D.me ? '' : '<button class="btn go" style="padding:9px 14px" data-a="signin">Sign in</button>'}<button class="lk" data-v="${s ? 'deck' : 'settings'}">${s ? 'Back to trades' : 'Settings'}</button>`; drawLive(); }
function go(v) { view = v; const d = v === 'deck'; $('#deck').hidden = !d; $('#view').hidden = d; drawTop(); if (d) { drawFeed(); weigh(); } else { $('#view').scrollTop = 0; V[v](); } loadPics(); }

const V = {
  settings() {
    const s = D.settings, tog = (k, l, d) => `<label class="set"><span><b>${l}</b><span class="soft">${d}</span></span><input type="checkbox" data-s="${k}" ${s[k] ? 'checked' : ''}></label>`, w = +s.winPct, keep = Object.keys(D.locked).filter(it);
    $('#view').innerHTML = `<div class="pg set1"><h1>Settings</h1><div class="set"><span><b>${D.me ? esc(D.me.name) : s.username ? esc(s.username) : 'No account yet'}</b><span class="soft">${D.me ? 'Signed in' : 'Sign in to see trades people sent you'}</span></span>${D.me ? '<button class="btn" data-a="signout">Sign out</button>' : signBtn}</div>
    <div class="set"><span><b>Smallest win to show</b><span class="soft">Lower finds more trades and more people say yes</span></span><span class="seg">${[[1, '1%'], [3, '3%'], [8, '8%']].map(([n, l]) => `<button class="pill" data-win="${n}" aria-pressed="${w === n}">${l}</button>`).join('')}</span></div>
    <div class="set"><span><b>Text size</b><span class="soft">Makes everything bigger and easier to read</span></span><span class="seg">${[[1, 'Normal'], [1.15, 'Large'], [1.3, 'Largest']].map(([n, l]) => `<button class="pill" data-zoom="${n}" aria-pressed="${(s.zoom || 1) === n}">${l}</button>`).join('')}</span></div>
    ${tog('notify', 'Alerts', 'Only when someone offers you a win')}${tog('autoUpdate', 'Update by itself', 'You never have to do anything')}
    ${tog('useExts', 'Use my Chrome extensions', D.exts.list.length ? D.exts.list.map(x => esc(x.name) + (x.ok ? '' : ' (cannot run here)')).join(', ') : s.useExts === false ? 'Off' : 'No Roblox extensions found in this Chrome profile')}
    ${D.exts.profiles.length > 1 && s.useExts !== false ? `<div class="set tall"><span><b>Chrome profile</b><span class="soft">Where the extensions come from</span></span><span class="seg">${D.exts.profiles.slice(0, 6).map(p => `<button class="pill" data-prof="${esc(p.dir)}" aria-pressed="${p.dir === D.exts.profile}">${esc(p.name)}</button>`).join('')}</span></div>` : ''}
    ${keep.length ? `<div class="set"><span><b>Items you are keeping</b><span class="soft">Tap one to allow trading it again</span></span><span class="row">${keep.slice(0, 8).map(i => `<button data-unlock="${esc(i)}" aria-label="Allow trading ${esc(it(i).name)}" class="keep">${tile(i)}</button>`).join('')}</span></div>` : ''}
    <div class="set"><span><b>Version ${esc(D.version)}</b><span class="soft" id="ups">${updText()}</span></span><button class="btn" data-a="checkupd">Check for updates</button></div>${D.problems?.length ? `<div class="set"><span><b>${D.problems.length} problem${D.problems.length > 1 ? 's' : ''} logged</b><span class="soft">Copy this and send it to Claude</span></span><button class="btn" data-a="report">Copy</button></div>` : ''}</div>`;
  },
};

/* ---------- the list: only things that make or protect profit, best first ---------- */
let feedMap = new Map(), known = null;
const wins = e => e.verdict === 'win' && e.diff > 0;
function feedList() {
  const L = [], T = k => (D.trades[k]?.list || []).filter(t => !t.error), min = D.settings.winPct;
  for (const t of T('Outbound')) { const e = ev(t.give, t.get); if (e.verdict === 'loss') L.push({ k: 't' + t.id, act: 'cancel', t, e, uid: t.partner.id, title: t.partner.display, sub: 'You sent this. Cancel it', why: ['Values changed since you sent this, so you would lose if they accept'], top: 3, at: Date.parse(t.created) }); }
  for (const t of T('Inbound')) { const e = ev(t.give, t.get); if (wins(e)) L.push({ k: 't' + t.id, act: 'accept', t, e, uid: t.partner.id, title: t.partner.display, sub: 'Sent you this', why: ['They already sent it. Accept it before they cancel'], top: 2, rate: e.diff, at: Date.parse(t.created) }); }
  const people = new Map(), put = x => { const o = people.get(x.uid); if (!D.done[x.uid] && (!o || x.rate > o.rate)) people.set(x.uid, x); };
  for (const h of D.ads.hits) { if (h.kind !== 'exact' && h.kind !== 'idea' || !wins(h.ev) || h.ev.pct < min) continue; const p = C.appeal(D, h.give.items, h.ad.offer.items, { want: h.ad.want.items, tags: h.ad.want.tags, src: 'ad', learn: D.brain.learn }), exact = h.kind === 'exact', odds = exact ? Math.max(.6, p.odds) : p.odds; put({ k: 'a' + h.ad.id, act: 'send', give: h.give.items, get: h.ad.offer.items.slice(0, 4), getR: h.ad.offer.robux, e: h.ev, uid: h.ad.uid, title: h.ad.name, sub: exact ? 'Asked for exactly this' : 'Offering these now', why: exact ? ['Their ad asks for exactly this trade'] : p.why, odds, rate: h.ev.diff * odds, at: h.ad.ts, know: { want: h.ad.want.items, tags: h.ad.want.tags, src: 'ad' } }); }
  for (const m of D.moves.list) if (m.pct >= min && m.give.every(it) && m.get.every(it)) put({ k: 'm' + m.uid, act: 'send', give: m.give, get: m.get, getR: 0, e: { verdict: 'win', pct: m.pct, diff: m.gain }, uid: m.uid, title: m.name, sub: m.src === 'sent' ? 'Counter their offer' : m.src === 'ad' ? 'Looking to trade now' : 'Online ' + ago(m.at), why: m.why, odds: m.odds, rate: m.rate, at: m.at, know: { want: m.want || [], tags: m.tags || [], src: m.src } });
  return L.concat([...people.values()]).filter(x => !U.gone.has(x.k)).sort((a, b) => (b.top || 0) - (a.top || 0) || heat(a) - heat(b) || (b.rate || 0) - (a.rate || 0)).slice(0, 60);
}
/* 0 is trading this minute, 3 has gone quiet. Being online now counts most, then how fresh their last ad is. */
const act = x => D.ads.act?.[x.uid] || [0, 0], isOn = x => (D.on?.[x.uid] || 0) > 0;
function heat(x) { const [t, n] = act(x), m = (Date.now() - Math.max(t, x.k[0] === 'm' ? x.at || 0 : t)) / 6e4, on = isOn(x); return on && m < 20 ? 0 : on || m < 4 || m < 10 && n >= 3 ? 1 : m < 20 ? 2 : 3; }
const activeText = x => { const [t, n] = act(x); return (isOn(x) ? 'Online now' : t ? 'Posted ' + ago(t) : x.sub) + (n >= 2 ? `, ${n} ads` : isOn(x) && t ? ', posted ' + ago(t) : ''); };
const oddsWord = o => o >= .5 ? 'Good odds' : o >= .22 ? 'Fair odds' : 'Long shot';
function drawFeed() {
  const box = $('#feed'), L = feedList(), sc = box.scrollTop, fresh = known ? new Set(L.filter(x => !known.has(x.k))) : new Set(); known ||= new Set(); L.forEach(x => known.add(x.k));
  /* Keep the trade you are working on in the list even if something better shows up. */
  const cur = feedMap.get(U.sel); if (cur && !L.some(x => x.k === U.sel) && !U.gone.has(U.sel) && !D.done[cur.uid]) L.push(cur); feedMap = new Map(L.map(x => [x.k, x]));
  $('#ftabs').innerHTML = `<h2>Your next trades</h2>${L.length ? `<span class="soft">${L.length}</span>` : ''}`;
  box.innerHTML = L.map(x => { const S = x.t ? [x.t.give.items.map(i => i.id), x.t.get.items.map(i => i.id), x.t.give.robux, x.t.get.robux] : [x.give, x.get, 0, x.getR]; return `<div class="fr ${fresh.has(x) && fresh.size < 12 ? 'new' : ''}" role="option" tabindex="-1" data-f="${esc(x.k)}" aria-selected="${x.k === U.sel}"><span class="swap">${stack(S[0], S[2])}${ARW}${stack(S[1], S[3])}<span class="pc ${x.e.verdict}">${sg(x.e.diff)}</span></span><span class="meta"><span class="nm cut">${esc(x.title)}</span><span class="soft cut">${x.top ? '' : isOn(x) ? '<i class="dot"></i>' : ''}${esc(x.top ? x.sub : activeText(x))}</span><span class="soft">${x.odds ? oddsWord(x.odds) : ago(x.at)}</span></span></div>`; }).join('') || (!D.inv ? '' : empty('Finding your first trade', `Tradefloor is checking traders against your items${D.moves.checked ? `. ${n0(D.moves.checked)} checked so far` : ''}. Wins show up here.`)); box.scrollTop = sc; loadPics();
}

let whoT; const people = new Map();
function setWho(w) { clearTimeout(whoT); U.who = w; U.them = w ? people.get(w.name.toLowerCase())?.p || null : null; U.whoErr = ''; U.getTab = w ? 'them' : 'any'; if (w && !U.them) whoT = setTimeout(() => loadPerson(w.name), 420); }
async function loadPerson(q) {
  const k = q.toLowerCase(), c = people.get(k), still = () => U.who?.name.toLowerCase() === k; let err = '', p = null;
  try { p = c && Date.now() - c.at < 300000 ? c.p : await call('person', q, true); people.set(k, { p, at: c?.p === p ? c.at : Date.now() }); people.set(p.name.toLowerCase(), people.get(k)); while (people.size > 40) people.delete(people.keys().next().value); } catch (e) { err = e.message; }
  if (!still()) return; if (p) { U.them = p; U.who = { id: p.id, name: p.name }; } U.whoErr = err; if (view === 'deck') weigh();
}
function pickRow(k) {
  const x = feedMap.get(k); if (!x) return; U.sel = k; U.edit = false; document.querySelectorAll('.fr').forEach(e => { const on = e.dataset.f === k; e.setAttribute('aria-selected', on); if (on) e.scrollIntoView({ block: 'nearest' }); });
  if (x.t) Object.assign(U, { give: x.t.give.items.map(i => i.id), get: x.t.get.items.map(i => i.id), giveR: x.t.give.robux, getR: x.t.get.robux, dirty: false }); else Object.assign(U, { give: [...x.give], get: [...x.get], giveR: 0, getR: x.getR || 0, dirty: false });
  setWho({ id: x.uid, name: x.t ? x.t.partner.name : x.title }); weigh();
}
/* Done with this one: straight on to the next best. */
function next() { const at = [...feedMap.keys()].indexOf(U.sel); drawFeed(); const n = [...feedMap.keys()], i = at < 0 ? Math.max(0, n.findIndex(k => feedMap.get(k).act === 'send')) : Math.min(at, n.length - 1); U.sel = null; if (n.length) pickRow(n[i]); else { A.clear(); U.quiet = false; } }


/* ---------- the trade ---------- */
let shownE = null;
const typing = () => /INPUT|SELECT/.test(document.activeElement.tagName) && document.activeElement.type !== 'checkbox';
function weigh() {
  const e = shownE = ev(gv(), gt()), on = e.verdict !== 'empty', x = feedMap.get(U.sel), any = U.give.length || U.get.length || U.giveR || U.getR, bad = e.notes.find(n => n.level === 'bad') || e.notes[0], w = U.them ? C.side(D, { items: U.them.inv.copies }, D.settings) : null;
  const todo = x && !U.dirty ? x.act : 'send', why = on ? (bad?.level === 'bad' ? bad.text : x && !U.dirty && x.why?.length ? (x.top ? '' : activeText(x) + '. ') + x.why.slice(0, 2).join('. ') + '.' : bad ? bad.text : '') : '';
  document.body.classList.toggle('edit', U.edit || !on);
  if (!($('#say').contains(document.activeElement) && typing())) $('#say').innerHTML = !D.inv && !any ? `<div class="grow"><h1>Put your items in</h1><p class="soft" style="margin:5px 0 12px">Sign in for everything, or type your username to start finding trades.</p><div class="row wrap"><input class="in" id="uname" placeholder="Roblox username" aria-label="Roblox username"><button class="btn" data-a="usename">Load items</button>${signBtn}</div></div>` : on ? `<span class="n ${e.verdict}">${sg(e.diff)}</span><div class="t"><b>${todo === 'cancel' ? 'Cancel this trade' : `${WORD[e.verdict]}, ${sp(e.pct)}${U.who ? ' with ' + esc(U.who.name) : ''}`}</b><p class="soft">${esc(why)}</p></div><div class="do"><button class="btn" data-a="edit" aria-pressed="${U.edit}">${U.edit ? 'Done' : 'Change'}</button>${x ? '<button class="btn" data-a="skip" title="Press S">Skip</button>' : '<button class="btn" data-a="clear">Clear</button>'}<button class="btn go" data-a="send" title="Press T" ${U.who?.id ? '' : 'disabled'}>${!U.who?.id ? 'Pick a player' : todo === 'cancel' ? 'Cancel on Roblox' : todo === 'accept' ? 'Accept on Roblox' : 'Trade'}</button></div>` : `<div><h1>${any ? 'Now add the other side' : 'Finding your next trade'}</h1><p class="soft" style="margin-top:4px">${any ? 'Tap items below to add them.' : 'Wins open here by themselves. You can also check a trade by tapping items below.'}</p></div>${any ? '<div class="do"><button class="btn" data-a="clear">Clear</button></div>' : ''}`;
  const side = (el, k, h, l, s, R) => { if (el.contains(document.activeElement) && typing()) return; el.innerHTML = `<header><span class="cut">${h}</span><label class="rb"><input class="in" type="number" min="0" id="${k}R" aria-label="Robux ${k === 'g' ? 'you' : 'they'} add" value="${R || ''}" placeholder="0">Robux${k === 'r' && R ? ', minus 30%' : ''}</label><b>${n0(s.value)}</b></header>${l.length ? `<div class="slots n${l.length}">${l.map((id, n) => { const i = it(id); return `<button class="tile big" data-rm="${k}${n}" data-ctx="${esc(id)}" aria-label="Remove ${esc(i?.name || 'item')}"><span class="pic" data-pic="${esc(id)}">${D.thumbs[id] ? imgs(D.thumbs[id]) : (i && wantT.add(id), esc((i?.acr || i?.name || '?').slice(0, 8)))}</span><span class="lb"><span class="nm cut">${esc(i?.name || 'Unknown item')}</span><b class="${i?.proj ? 'loss' : ''}">${i ? short(i.base) : '?'}</b></span></button>`; }).join('')}</div>` : `<div class="slots"><div class="none">${k === 'g' ? 'Tap one of your items' : 'Tap an item you want'}</div></div>`}`; };
  side($('#sideg'), 'g', 'You give', U.give, e.give, U.giveR); side($('#sider'), 'r', U.who ? esc(U.who.name) + ' gives' + (w ? ` <span class="soft">worth ${short(w.value)}</span>` : '') : 'You get', U.get, e.get, U.getR); drawOpts(); drawIntel(); hands(); loadPics();
}
/* ---------- better versions of the trade on screen ---------- */
const LO = 0, HI = 26; let dots = [], idx = new WeakMap(), anyI = null;
const indexOf = (cs, lock) => { const k = (lock ? JSON.stringify(D.locked) : '') + D.at; let o = idx.get(cs); if (!o || o.k !== k) idx.set(cs, o = { k, i: C.buildIndex(C.pool(D, cs, lock ? D.locked : null)) }); return o.i; }, anyIndex = () => anyI?.at === D.at ? anyI.i : (anyI = { at: D.at, i: C.buildIndex(Object.values(D.items).filter(i => !i.proj && i.demand >= 2)) }).i;
function findDots() {
  const out = [], seen = new Set(), mine = D.inv?.copies, their = U.getTab !== 'any' && U.them?.inv.copies, bad = U.give.concat(U.get).some(i => !it(i)), a = C.side(D, gv(), D.settings, false), b = C.side(D, gt(), D.settings, true); if (bad) return out;
  const add = (row, give, get) => { const k = [...give].sort() + '|' + [...get].sort(); if (seen.has(k) || give.length > 4 || get.length > 4 || !give.length || !get.length) return; seen.add(k); const e = ev({ items: give, robux: U.giveR }, { items: get, robux: U.getR }); if (e.verdict === 'check' || e.pct < LO || e.pct > HI) return; out.push({ row, give, get, p: e.pct, v: e.verdict, adj: e.adjPct, proj: e.get.proj.length }); };
  for (let p = LO; p < HI; p++) {
    if (a.value && (their || !U.get.length && !U.who)) for (const c of C.combos(null, a.value * (1 + p / 100) - b.robuxNet, a.value * (1 + (p + 1) / 100) - b.robuxNet, a.value * (1 + (p + .5) / 100) - b.robuxNet, { index: their ? indexOf(their) : anyIndex(), fast: true, limit: 3, max: their ? 4 : 2, skip: Object.fromEntries(U.give.map(i => [i, 1])) })) add(0, U.give, c.items.map(i => i.id));
    if (b.value && mine) for (const c of C.combos(null, b.value / (1 + (p + 1) / 100) - U.giveR, b.value / (1 + p / 100) - U.giveR, b.value / (1 + (p + .5) / 100) - U.giveR, { index: indexOf(mine, 1), fast: true, limit: 3, skip: Object.fromEntries(U.get.map(i => [i, 1])) })) add(1, c.items.map(i => i.id), U.get);
  }
  if (U.give.length && U.get.length) { const left = (cs, l, lock) => { const m = {}; for (const c of cs || []) if (!c.hold && it(c.id) && !(lock && D.locked[c.id])) m[c.id] = (m[c.id] || 0) + 1; for (const i of l) m[i]--; return Object.keys(m).filter(i => m[i] > 0); }; if (U.get.length < 4) for (const i of left(their, U.get)) add(0, U.give, [...U.get, i]); if (U.give.length < 4) for (const i of left(mine, U.give, 1)) add(1, [...U.give, i], U.get); if (U.get.length > 1) U.get.forEach((_, i) => add(0, U.give, U.get.filter((_, j) => j !== i))); if (U.give.length > 1) U.give.forEach((_, i) => add(1, U.give.filter((_, j) => j !== i), U.get)); }
  return out.sort((x, y) => x.p - y.p);
}

/* ---------- what the app thinks, and why ---------- */
const knows = () => { const x = feedMap.get(U.sel); return { ...(x && x.uid === U.who?.id ? x.know || {} : {}), learn: D.brain.learn }; }, read = (g, r) => C.appeal(D, g, r, knows());
const gainOf = d => d.get.reduce((t, i) => t + it(i).base, 0) - d.give.reduce((t, i) => t + it(i).base, 0);
const scans = []; let upgrade = null;
function ring(o) { const n = 2 * Math.PI * 42, a = n * .75; return `<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="42" class="r0" stroke-dasharray="${a} ${n}"/><circle cx="50" cy="50" r="42" class="r1 ${o >= .5 ? 'hi' : o >= .22 ? 'mid' : 'lo'}" stroke-dasharray="${a * o} ${n}"/></svg>`; }
function drawIntel() {
  const box = $('#intel'), sc = box.scrollTop, x = feedMap.get(U.sel), live = `<section class="card"><header><h3>Live scan</h3><span class="soft">${n0(D.moves.checked)} checked</span></header><div class="grid" id="scan"></div><p class="soft cut" id="scanp"></p></section>`;
  const log = D.brain.log, cnt = s => log.filter(l => l.state === s).length, ended = log.length - cnt('waiting'), mine = `<section class="card"><header><h3>Your offers</h3></header><div class="tri"><div><b>${cnt('waiting')}</b><span class="soft">Waiting</span></div><div><b class="win">${cnt('yes')}</b><span class="soft">Accepted</span></div><div><b>${ended - cnt('yes')}</b><span class="soft">Ended</span></div></div><p class="soft">${ended ? `The odds now use ${ended} of your real result${ended > 1 ? 's' : ''}.` : 'Send offers and the odds will learn from your real results.'}</p></section>`;
  const e = shownE, ok = e && U.give.length && U.get.length && U.give.concat(U.get).every(it); upgrade = null; if (!ok) { box.innerHTML = live + mine; drawScan(); box.scrollTop = sc; return; }
  const p = read(U.give, U.get), L = D.brain.learn[p.key], same = L?.n || 0, isIn = x?.t && !U.dirty, avg = l => { const d = l.map(it).filter(i => i.demand >= 0); return d.length ? d.reduce((t, i) => t + i.demand * i.base, 0) / d.reduce((t, i) => t + i.base, 0) : null; }, d0 = avg(U.give), d1 = avg(U.get);
  if (!isIn && U.them) { const now = e.diff * p.odds; let best = null; for (const d of dots) { if (d.v !== 'win' || d.proj) continue; const q = read(d.give, d.get), r = gainOf(d) * q.odds; if (r > now * 1.15 && r > (best?.r || 0)) best = { d, q, r }; } upgrade = best; }
  const mk = (good, t, v) => `<div class="fact"><i class="${good > 0 ? 'up' : good < 0 ? 'dn' : ''}"></i><span class="grow">${t}</span><b class="${good > 0 ? 'win' : good < 0 ? 'loss' : ''}">${v}</b></div>`, slow = U.get.map(it).filter(i => i.demand === 0 || i.demand === 1);
  const past = U.who?.id ? log.filter(l => l.uid === U.who.id) : [], k = knows(), W = U.them ? C.side(D, { items: U.them.inv.copies }, D.settings) : null, a = x ? act(x) : [0, 0], want = (k.want || []).filter(it).slice(0, 5);
  box.innerHTML = `${isIn ? '' : `<section class="card odds"><header><h3>Will they say yes?</h3></header><div class="gauge">${ring(p.odds)}<div><b>${same >= 10 ? Math.round(p.odds * 100) + '%' : oddsWord(p.odds)}</b><span class="soft">${same ? `Uses ${same} similar offer${same > 1 ? 's' : ''} of yours` : 'My estimate'}</span></div></div>
    <div class="bars">${[...p.parts].sort((m, n) => Math.abs(n.v) - Math.abs(m.v)).slice(0, 5).map(s => `<div class="bar"><span class="cut">${esc(s.text)}</span><i><u class="${s.v > 0 ? 'up' : 'dn'}" style="width:${Math.min(50, Math.abs(s.v) / 2.6 * 50)}%"></u></i></div>`).join('')}</div>
    ${upgrade ? `<button class="tip" data-a="smart"><b>Smarter version found</b><span class="soft">${sg(gainOf(upgrade.d))} for you, ${oddsWord(upgrade.q.odds).toLowerCase()}. Tap to use it</span></button>` : ''}</section>`}
  <section class="card"><header><h3>Is it good for you?</h3></header>${mk(e.diff, 'Value', sg(e.diff))}${mk(Math.abs(e.rapPct) < .5 ? 0 : e.rapPct, 'RAP', sg(e.get.rap - e.give.rap))}${d0 != null && d1 != null ? mk(Math.abs(d1 - d0) < .3 ? 0 : d1 - d0, 'Demand', Math.abs(d1 - d0) < .3 ? 'Same' : d1 > d0 ? 'Better' : 'Worse') : ''}${mk(e.get.proj.length ? -1 : 1, 'Inflated prices', e.get.proj.length ? e.get.proj.length + ' item' + (e.get.proj.length > 1 ? 's' : '') : 'None')}${slow.length ? mk(-1, 'Slow to trade on', slow.length + ' item' + (slow.length > 1 ? 's' : '')) : ''}</section>
  ${U.who ? `<section class="card"><header><h3 class="cut">${esc(U.who.name)}</h3>${x && isOn(x) ? '<span class="win">Online</span>' : ''}</header>${W ? `<div class="fact"><span class="grow">Inventory</span><b>${short(W.value)}, ${U.them.inv.copies.length} items</b></div>` : ''}${a[1] ? `<div class="fact"><span class="grow">Ads in the last 45 min</span><b>${a[1]}</b></div>` : ''}${past.length ? `<div class="fact"><span class="grow">Offers you sent them</span><b>${past.length}, ${past.filter(l => l.state === 'yes').length} accepted</b></div>` : ''}${want.length ? `<div class="fact"><span class="grow">Has asked for</span><span class="stack">${want.map(i => tile(i)).join('')}</span></div>` : ''}</section>` : ''}${mine}${live}`;
  drawScan(); box.scrollTop = sc; loadPics();
}
function drawScan() { const g = $('#scan'); if (!g) return; const L = scans.slice(-72); g.innerHTML = Array.from({ length: 72 }, (_, i) => { const s = L[i - (72 - L.length)]; return `<i class="${s ? s.hit ? 'hit' : 'no' : ''}"></i>`; }).join(''); const l = L[L.length - 1]; $('#scanp').textContent = l ? (l.hit ? 'Win found with ' : 'Checked ') + l.name : 'Starting…'; }
let optL = [];
function drawOpts() {
  dots = findDots(); const now = [...U.give].sort() + '|' + [...U.get].sort(), W = dots.filter(d => d.v === 'win' && !d.proj && [...d.give].sort() + '|' + [...d.get].sort() !== now);
  /* Three real choices: the likeliest yes, the best mix of profit and odds, and the biggest win. */
  const S = W.map(d => ({ d, gain: gainOf(d), o: read(d.give, d.get).odds })).filter(x => x.gain > 0), pick = f => { const b = S.filter(x => !optL.some(o => o.d === x.d)).reduce((m, x) => !m || f(x) > f(m) ? x : m, null); if (b) optL.push(b); };
  optL = []; pick(x => x.o + Math.min(x.gain, 1) * .001); pick(x => x.gain * x.o); pick(x => x.gain); const lab = ['Easiest yes', 'Best bet', 'Biggest win'];
  $('#opts').innerHTML = optL.length ? `<div class="optr">${optL.map((d, i) => `<button class="opt" data-opt="${i}"><p>${lab[i]}<span class="soft">${oddsWord(d.o)}</span></p><span class="swap">${stack(d.d.give)}${ARW}${stack(d.d.get)}</span><span class="pc win">${sg(d.gain)}</span></button>`).join('')}</div>` : (U.give.length || U.get.length) && U.who && !U.them && !U.whoErr ? `<p class="soft">Looking through ${esc(U.who.name)}'s items…</p>` : '';
}
function useDot(d) { if (!d) return; U.give = [...d.give]; U.get = [...d.get]; U.dirty = true; weigh(); }
function stepDot(n) { if (!dots.length) return; const cur = shownE?.pct ?? 0, L = n > 0 ? dots.filter(d => d.p > cur + .001) : dots.filter(d => d.p < cur - .001); const d = n > 0 ? L[0] : L[L.length - 1]; if (d) { useDot(d); } }
/* ---------- item trays ---------- */
const group = cs => { const m = new Map(); for (const c of cs) { const g = m.get(c.id) || { id: c.id, n: 0, hold: 0 }; g.n++; if (c.hold) g.hold++; m.set(c.id, g); } return [...m.values()].filter(g => it(g.id)).sort((a, b) => it(b.id).base - it(a.id).base); };
const sky = (gs, k, used) => gs.slice(0, 160).map(g => { const i = it(g.id), left = g.n - (g.hold || 0) - cnt(used, g.id); return `<button class="it" data-add="${k}${esc(g.id)}" data-ctx="${esc(g.id)}" title="${esc(i.name)}. Right-click for details" aria-disabled="${left <= 0}" aria-label="${esc(i.name)}, ${n0(i.base)}">${g.n > 1 && g.n < 90 ? `<sup>${Math.max(0, left)}</sup>` : ''}${tile(g.id)}${g.hold && left <= 0 && !cnt(used, g.id) ? 'On hold' : short(i.base)}</button>`; }).join('');
function hands() {
  const keep = (box, head, body) => { let s = box.querySelector('.sky'); const x = s?.scrollLeft || 0; if (!s || !(box.contains(document.activeElement) && typing())) { box.innerHTML = `<header>${head}</header><div class="sky"></div>`; s = box.querySelector('.sky'); } s.innerHTML = body; s.scrollLeft = x; }, f = (gs, q) => { if (!q) return gs; const s = new Set(C.search(D, q, 5000).map(i => i.id)); return gs.filter(g => s.has(g.id)); }, no = t => `<p class="soft">${t}</p>`;
  keep($('#handg'), `<span>Your items</span><input class="in" id="myQ" placeholder="Search" aria-label="Search your items" value="${esc(U.myQ)}">`, !D.inv ? no('Your items show here once they load.') : sky(f(group(D.inv.copies), U.myQ), 'g', U.give) || no(U.myQ ? 'Nothing matches.' : 'You have no limiteds.'));
  keep($('#handr'), `<button class="pill cut" style="max-width:150px" data-gt="them" aria-pressed="${U.getTab !== 'any'}">${U.who ? esc(U.who.name) : 'A player'}</button><button class="pill" data-gt="any" aria-pressed="${U.getTab === 'any'}">Any item</button>${U.getTab === 'any' ? `<input class="in" id="getQ" placeholder="Search" aria-label="Find an item" value="${esc(U.getQ)}">` : '<input class="in" id="pq" placeholder="Username" aria-label="Load a player">'}`, U.getTab !== 'any' ? (U.whoErr ? no(esc(U.whoErr)) : U.them ? sky(group(U.them.inv.copies), 'r', U.get) || no('They have no limiteds.') : no(U.who ? 'Loading their items…' : 'Type a username and press Enter.')) : sky((U.getQ ? C.search(D, U.getQ, 60) : Object.values(D.items).filter(i => i.demand >= 3 && !i.proj).sort((x, y) => y.demand - x.demand || y.base - x.base).slice(0, 60)).map(i => ({ id: i.id, n: 99 })), 'r', []) || no('Nothing matches.')); loadPics();
}
function addTo(k, id) {
  const l = k === 'g' ? U.give : U.get; if (!it(id)) return; if (l.length >= 4) return toast('Roblox allows 4 items on each side.');
  if (k === 'g') { const o = copiesOf(D.inv?.copies, id); if (cnt(l, id) >= o) return toast(o ? 'You added every copy you have.' : 'That item is on hold, or you don\'t own it.'); } else if (U.getTab !== 'any' && U.them && cnt(l, id) >= copiesOf(U.them.inv.copies, id)) return toast('They have no more copies they can trade.');
  l.push(id); U.dirty = true; view === 'deck' ? weigh() : go('deck');
}

/* ---------- one item: only what decides a trade ---------- */
function closeSheet() { U.pin = null; $('#insp').hidden = true; }
function pinItem(id) { if (!it(id)) return toast('No price data for that item.'); U.pin = id; sheet(); }
function sheet() {
  const b = $('#insp'), id = U.pin, i = it(id); if (!i) return closeSheet(); const own = copiesOf(D.inv?.copies, id), f = (l, v) => `<div><span class="soft">${l}</span><b>${v}</b></div>`; b.classList.toggle('still', !b.hidden); b.hidden = false;
  const say = i.proj ? 'Do not trade for this. Its price is inflated.' : i.trend === 0 ? 'It is losing value. Avoid getting it.' : i.demand >= 3 ? 'People want this. Easy to trade on for a win.' : i.demand === 0 || i.demand === 1 ? 'Few people want this. It is slow to trade on.' : 'Fine to trade for if you win.';
  b.innerHTML = `${tile(id, 'hd')}<div class="row" style="align-items:flex-start"><h1 class="grow">${esc(i.name)}</h1><button class="lk" data-a="closeitem">Close</button></div><p style="margin-top:10px" class="${i.proj || i.trend === 0 ? 'loss' : ''}">${say}</p><div class="facts">${f('Value', i.value ? n0(i.value) : 'Not set')}${f('RAP', n0(i.rap))}${f('Demand', i.demand >= 0 ? C.DEMAND[i.demand] : 'None')}${f('Trend', i.trend >= 0 ? C.TREND[i.trend] : 'None')}</div>${own ? `<label class="set"><span>Keep this. Never offer it</span><input type="checkbox" id="lOn" ${D.locked[id] ? 'checked' : ''}></label>` : ''}`; loadPics();
}

/* ---------- actions ---------- */
const A = {
  signin: () => call('signin'), signout: () => call('signout'), palette: () => pal(true), closeitem: closeSheet, report: async () => { await call('copy', JSON.stringify(D.problems, null, 1)); await call('clearProblems'); D.problems = []; toast('Copied. Paste it to Claude.'); V.settings(); },
  usename: async () => { const n = $('#uname')?.value.trim(); if (!n) return; toast('Loading ' + n + '…'); const r = await call('useName', n); D.inv = r.inv; D.settings.username = r.name; toast(`Loaded ${r.inv.copies.length} items.`); document.activeElement?.blur(); drawTop(); drawFeed(); if (view === 'deck') { auto(); weigh(); } },
  send: () => { if (!U.who?.id) return toast('Pick a player first.'); const x = feedMap.get(U.sel), rev = x?.t && !U.dirty; U.fill = null; U.pick = { give: [...U.give], get: [...U.get], giveR: U.giveR, getR: U.getR, uid: U.who.id, k: U.sel, rev }; const f = rev ? null : { uid: U.who.id, give: [...U.give], get: [...U.get], giveR: U.giveR, getR: U.getR }; return call('pane', { url: rev ? 'https://www.roblox.com/trades' : `https://www.roblox.com/users/${+U.who.id}/trade`, pick: { ids: U.give.concat(U.get), user: rev ? U.who.id : null, fill: f } }); },
  skip: () => { const x = feedMap.get(U.sel); if (!x) return A.clear(); U.gone.add(x.k); if (!x.t) { D.done[x.uid] = Date.now(); call('skip', x.uid, true).catch(() => {}); } next(); },
  smart: () => { if (upgrade) useDot(upgrade.d); }, edit: () => { U.edit = !U.edit; weigh(); }, clear: () => { Object.assign(U, { give: [], get: [], giveR: 0, getR: 0, sel: null, dirty: false, quiet: true, edit: false }); setWho(null); drawFeed(); weigh(); },
  checkupd: async b => { b.disabled = true; try { D.update = await call('updCheck'); toast({ current: 'You have the newest version.', ready: 'Update downloaded. Press Restart now.' }[D.update.state] || D.update.message || 'Checked.'); } finally { b.disabled = false; } keepView(); }, nexttrade: () => { U.fill = null; return A.send(); },
  gone: async () => { U.pick = null; await call('paneClose'); go('deck'); A.skip(); }, updnow: () => call('updApply'), dockback: () => call('paneBack'), dockreload: () => call('paneReload'),
  dockclose: async () => { const p = U.pick; await call('paneClose'); if (!p || !D.me) return; if (p.rev) return call('trades', { type: feedMap.get(p.k)?.act === 'cancel' ? 'Outbound' : 'Inbound' }, true).catch(() => {}); if (await call('sent', p.uid, true).catch(() => false)) { D.done[p.uid] = Date.now(); toast('Sent. Here is your next one.'); if (U.sel === p.k) next(); else drawFeed(); } },
};
const updText = () => { const u = D.update || {}; return { off: 'Updates are off.', checking: 'Checking for updates…', current: u.skipped ? `Version ${esc(u.skipped)} did not start properly, so it was undone.` : 'You have the newest version.', error: esc(u.message), engine: `Version ${esc(u.version)} needs the installer once.`, ready: `Version ${esc(u.version)} is ready. <button class="btn" data-a="updnow">Restart now</button>` }[u.state] || ''; };
const theme = () => document.body.classList.toggle('calm', D.settings.effects !== 'full'), keepView = () => { const v = $('#view'), s = v.scrollTop; V[view]?.(); v.scrollTop = s; loadPics(); };

document.addEventListener('wheel', e => { const s = e.target.closest?.('.sky'); if (s && s.scrollWidth > s.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); s.scrollLeft += e.deltaY; } }, { passive: false });
document.addEventListener('contextmenu', e => { const t = e.target.closest?.('[data-ctx]'); if (t && D) { e.preventDefault(); pinItem(t.dataset.ctx); } });
document.addEventListener('click', async e => {
  if (!D) return; if (e.target.id === 'palette') return pal(false); const b = e.target.closest('[data-a],[data-v],[data-add],[data-f],[data-gt],[data-pal],[data-rm],[data-opt],[data-win],[data-unlock],[data-prof],[data-zoom]'); if (!b) { if (U.pin && !e.target.closest('#insp')) closeSheet(); return; } if (b.disabled) return; const d = b.dataset; if (U.pin && !b.closest('#insp')) closeSheet();
  try {
    if (d.a) return await A[d.a]?.(b); if (d.v) return go(d.v); if (d.pal) return palRun(+d.pal);
    if (d.add) return addTo(d.add[0], d.add.slice(1)); if (d.rm) { const l = d.rm[0] === 'g' ? U.give : U.get; l.splice(+d.rm.slice(1), 1); U.dirty = true; U.quiet = true; U.edit = true; return weigh(); } if (d.opt) return useDot(optL[+d.opt]?.d); if (d.f) return pickRow(d.f);
    if (d.gt) { U.getTab = d.gt; hands(); return drawOpts(); } if (d.win) { D.settings = await call('settings', { winPct: +d.win, lossPct: -Math.min(3, +d.win) }); return keepView(); }
    if (d.prof) { D.settings = await call('settings', { chromeProfile: d.prof }); D.exts = await call('exts'); return keepView(); }
    if (d.zoom) { D.settings = await call('settings', { zoom: +d.zoom }); return keepView(); }
    if (d.unlock) { delete D.locked[d.unlock]; await call('locked', D.locked); return keepView(); }
  } catch (x) { if (!x.error) { __problem('click ' + JSON.stringify(d), x.stack || String(x)); toast('That did not work. It was logged in Settings.'); } if (b.isConnected) b.disabled = false; }
});
document.addEventListener('input', e => { if (!D) return; const t = e.target, v = t.value; if (t.id === 'palq') return palDraw(); if (t.id === 'myQ') { U.myQ = v; hands(); } if (t.id === 'getQ') { U.getQ = v; hands(); } });
document.addEventListener('change', async e => {
  if (!D) return; const t = e.target; try {
  if (t.id === 'gR' || t.id === 'rR') { U[t.id === 'gR' ? 'giveR' : 'getR'] = Math.max(0, Math.min(1e9, Math.floor(+t.value || 0))); U.dirty = true; setTimeout(weigh); return; }
  if (t.id === 'lOn' && U.pin) { if (t.checked) D.locked[U.pin] = 1; else delete D.locked[U.pin]; await call('locked', D.locked); return; }
  if (t.dataset.s) { D.settings = await call('settings', { [t.dataset.s]: t.checked }); if (t.dataset.s === 'useExts') { D.exts = await call('exts'); keepView(); } } } catch (x) { if (!x.error) throw x; }
});

/* ---------- search: start typing anywhere ---------- */
let miss = '';
function parseTrade(q) {
  miss = '';
  const m = q.split(/\s+for\s+|\s*(?:>|=>|->)\s*/i); if (m.length !== 2) return null; const side = s => { const o = { items: [], robux: 0 }; for (const raw of s.split(/\s*[+,&]\s*/)) { if (!raw.trim()) return null; const r = /^([\d.,]+)\s*([km])?\s*(?:r\$?|robux)$/i.exec(raw.trim()); if (r) { o.robux += Math.round(parseFloat(r[1].replace(/,/g, '')) * ({ k: 1e3, m: 1e6 }[r[2]?.toLowerCase()] || 1)); continue; } const x = /^(\d)\s*x\s+(.+)$/i.exec(raw.trim()), i = C.search(D, x ? x[2] : raw, 1)[0]; if (!i) { miss = raw.trim(); return null; } for (let n = 0; n < (x ? +x[1] : 1); n++) o.items.push(i.id); } return o.items.length <= 4 ? o : null; }; const g = side(m[0]), r = side(m[1]); return g && r ? { g, r, e: ev(g, r) } : null;
}


let pi = 0, pl = []; function pal(on, q = '') { $('#palette').hidden = !on; if (dockOn) sizeDock(on); if (on) { const i = $('#palq'); i.value = q; palDraw(); i.focus(); i.setSelectionRange(q.length, q.length); } }
function palDraw() {
  const q = $('#palq').value.trim(), t = parseTrade(q); pi = 0; const nm = l => l.items.map(i => it(i).acr || it(i).name).concat(l.robux ? [short(l.robux) + ' Robux'] : []).join(' + ');
  pl = [...(t ? [{ e: t.e, g: t.g, r: t.r, l: `${nm(t.g)} for ${nm(t.r)}`, f: () => { Object.assign(U, { give: t.g.items, get: t.r.items, giveR: t.g.robux, getR: t.r.robux, sel: null, dirty: true, quiet: true }); setWho(null); go('deck'); } }] : []), ...(q && !t ? C.search(D, q, 12).map(i => ({ id: i.id, l: i.name, s: short(i.base), f: () => pinItem(i.id) })) : []), ...(q && /^(\w{3,20}|https?:.*users\/\d+.*)$/.test(q) ? [{ l: 'Trade with ' + q, s: 'Player', f: () => { U.sel = null; U.quiet = true; setWho({ name: q }); go('deck'); } }] : [])]; palShow();
}
function palShow() { $('#pallist').innerHTML = pl.map((p, i) => `<button role="option" tabindex="-1" data-pal="${i}" aria-selected="${i === pi}">${p.e ? stack(p.g.items) + ARW + stack(p.r.items) : p.id ? tile(p.id) : ''}<span class="grow cut">${esc(p.l)}</span><span class="${p.e ? p.e.verdict : 'soft'}">${p.e ? WORD[p.e.verdict] + ' ' + sp(p.e.pct) : esc(p.s)}</span></button>`).join('') || `<p class="soft" style="padding:12px 8px">${miss ? `No item matches “${esc(miss)}”. Use a name or acronym, like bh, 2x bh or 5k robux.` : 'Type an item, a player, or a whole trade like cf for bh + 5k robux.'}</p>`; $('#pallist [aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); loadPics(); }
function palRun(i) { const p = pl[i]; pal(false); $('#palq').blur(); p?.f(); }
document.addEventListener('keydown', e => {
  if (!D || e.isComposing) return; if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); return pal($('#palette').hidden); }
  if (!$('#palette').hidden) { if (e.key === 'Escape') pal(false); if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (pl.length) { pi = (pi + (e.key === 'ArrowDown' ? 1 : -1) + pl.length) % pl.length; palShow(); } } if (e.key === 'Enter') { e.preventDefault(); palRun(pi); } return; }
  const ae = document.activeElement, f = /INPUT|SELECT|TEXTAREA/.test(ae.tagName) && ae.type !== 'checkbox'; if (e.key === 'Enter' && f) { const id = ae.id; if (id === 'uname') A.usename().catch(() => {}); if (id === 'pq' && ae.value.trim()) { const q = ae.value.trim(); ae.blur(); U.sel = null; setWho({ name: q }); weigh(); } if (['gR', 'rR', 'myQ', 'getQ'].includes(id)) ae.blur(); return; }
  if (e.key === 'Escape') { if (f) return ae.blur(); if (U.pin) return closeSheet(); if (dockOn) return A.dockclose(); } if (f || e.ctrlKey || e.metaKey || e.altKey) return;
  if (view === 'deck') {
    const K = [...feedMap.keys()], i = K.indexOf(U.sel), btn = ae.closest?.('button'); if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && K.length) { e.preventDefault(); return pickRow(K[Math.max(0, Math.min(K.length - 1, i < 0 ? 0 : i + (e.key === 'ArrowDown' ? 1 : -1)))]); }
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); return stepDot(e.key === 'ArrowRight' ? 1 : -1); } if (e.key === 'Enter' && !btn) { e.preventDefault(); Promise.resolve(A.send()).catch(() => {}); return; } if (e.key === 'Backspace') { e.preventDefault(); return A.clear(); }
    if ((e.key === 'Delete' || e.key.toLowerCase() === 's') && i >= 0) return A.skip(); if (e.key.toLowerCase() === 't' && U.who?.id) return void Promise.resolve(A.send()).catch(() => {});
  }
  if (e.key.length === 1 && e.key !== ' ') { e.preventDefault(); pal(true, e.key); }
});

/* docked Roblox page */
let dockOn = false; function sizeDock(hide) { const r = $('#dockhole').getBoundingClientRect(); call('paneBounds', hide ? { x: 0, y: 0, width: 0, height: 0 } : { x: r.x, y: r.y, width: r.width, height: r.height }, true); }
new ResizeObserver(() => dockOn && sizeDock(!$('#palette').hidden)).observe($('#dockhole'));
let dockP = null;
const fillText = () => { const f = U.fill, nm = f?.missing?.length ? f.missing.map(m => it(m.id)?.name).join(' and ') : ''; return U.pick?.rev && f?.state !== 'sent' ? '<span class="soft">Check it on the page, then Close for the next one.</span>' : f?.state === 'sent' ? `<b class="win">Sent.</b>${feedMap.get(U.sel)?.act === 'send' ? '<button class="btn go" data-a="nexttrade">Fill the next trade</button>' : ''}` : f?.state === 'ready' ? '<b class="win">Items are in. Check them, then press Make Offer.</b>' : f?.state === 'failed' ? `<b class="loss">${nm ? esc(nm) + (f.missing.length > 1 ? ' are' : ' is') + ' no longer available, so nothing was added.' : 'The items could not be added. Add the ones outlined in green yourself.'}</b><button class="btn" data-a="gone">Next trade</button>` : '<span class="soft">Putting your items in…</span>'; };
function dock(p) { dockP = p;
  const was = dockOn; dockOn = p.open; $('#dock').hidden = !p.open; document.body.classList.toggle('docked', p.open); if (!p.open) { U.pick = null; return; }
  const k = U.pick, L = k, onTrade = L && /\/trade/.test(p.url || ''), g = (l, a, r) => `<div class="row"><span class="soft" style="width:38px">${l}</span><span class="pics">${a.map(i => `<span class="row flag" style="gap:6px">${tile(i)}${esc(it(i)?.name || 'Unknown item')}</span>`).join('')}${r ? `<span class="flag">${n0(r)} Robux</span>` : ''}</span></div>`;
  let host = ''; try { host = new URL(p.url).host + new URL(p.url).pathname; } catch {}
  $('#dockbar').innerHTML = `<div class="row"><button class="btn" data-a="dockback">Back</button><button class="btn" data-a="dockreload">Reload</button><span class="grow cut soft">${p.error ? `<span class="loss">${esc(p.error)}</span>` : p.loading ? 'Loading…' : esc(host)}</span><button class="btn" data-a="dockclose">Close</button></div>${onTrade ? g('Give', L.give, L.giveR) + g('Get', L.get, L.getR) + fillText() : U.fill?.state === 'sent' ? `<div class="row">${fillText()}</div>` : ''}`;  requestAnimationFrame(() => sizeDock(!$('#palette').hidden)); loadPics();
}

/* ---------- live updates: redraw only what changed, never while you type ---------- */
const deckUp = (feed, trade) => { if (view !== 'deck') return; if (feed) drawFeed(); auto(); if (trade && !typing()) weigh(); };
function auto() { if (view === 'deck' && !U.quiet && !U.sel && !U.give.length && !U.get.length && !U.who && feedMap.size) pickRow([...feedMap.keys()][0]); }
tf.on((c, d) => {
  if (!D) return; try {
  if (c === 'items') { D.items = d.items; D.at = d.at; drawTop(); deckUp(1, 1); } if (c === 'inv') { D.inv = d; drawTop(); deckUp(1, 1); }
  if (c === 'me') { D.me = d; if (!d) D.trades = {}; drawTop(); deckUp(1); if (view === 'settings') keepView(); }
  if (c === 'trades') { D.trades[d.type] = d; if (!d.loading) deckUp(1); } if (c === 'ads') { D.ads = d; deckUp(1); }
  if (c === 'moves') { const n = JSON.stringify(d.list), same = n === D.movesKey; D.moves = d; D.movesKey = n; drawLive(); if (!same || !feedMap.size) deckUp(1); } if (c === 'done') D.done = d; if (c === 'brain') { D.brain = d; deckUp(1); if (view === 'deck') drawIntel(); } if (c === 'scan') { scans.push(d); if (scans.length > 72) scans.shift(); D.moves.checked++; if (view === 'deck') drawScan(); } if (c === 'exts') { D.exts = d; if (view === 'settings') keepView(); } if (c === 'sent') { D.done[d] = Date.now(); if (view === 'deck' && U.who?.id === d) next(); else deckUp(1); if (dockP?.open) { U.pick = null; U.fill = { state: 'sent' }; dock(dockP); } else toast('Sent. Here is your next one.'); } if (c === 'on') { D.on = d; deckUp(1, 1); } if (c === 'fill') { U.fill = d; if (dockP?.open) dock(dockP); }
  if (c === 'update') { D.update = d; drawLive(); const e = $('#ups'); if (e) e.innerHTML = updText(); } if (c === 'problems') { D.problems = d; drawLive(); }
  if (c === 'ledger') { D.ledger = d; drawTop(); } if (c === 'settings') { D.settings = d; theme(); deckUp(1, 1); }
  if (c === 'health') { D.health = d; drawLive(); } if (c === 'pane') dock(d); if (c === 'toast') toast(d);
  if (c === 'go' && d) { if (d.view === 'palette') pal(true); else { go('deck'); if (d.id) pickRow((d.view === 'radar' ? 'a' : 't') + d.id); } }
  } catch (x) { __problem('event ' + c, x.stack || String(x)); }
});
setInterval(() => { if (D && !document.hidden) drawLive(); }, 1000);
call('boot').then(b => { D = b; document.body.classList.add(b.platform === 'darwin' ? 'mac' : 'framed'); theme(); go('deck'); auto(); if (b.news) { toast(`Updated to version ${b.news.version}.`); call('newsSeen', null, true).catch(() => {}); } });
